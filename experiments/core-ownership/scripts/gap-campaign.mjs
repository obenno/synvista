import { spawnSync, execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { readFile, writeFile, mkdir, readdir, statfs, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { campaignPlan } from "./gap-campaign-plan.mjs";
import { runBounded } from "./capacity-process.mjs";
import { cgroupCapability } from "./resource-observer.mjs";
import { storageRuntimeHashes } from "./storage-identities.mjs";
const root = fileURLToPath(new URL("../", import.meta.url)),
  repo = resolve(root, "../.."),
  dest = resolve(process.argv[2]),
  expectedHead = process.argv[3];
const plan = campaignPlan(),
  began = performance.now();
const controller = new AbortController();
const git = (...args) =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8", maxBuffer: 32 * 1024 ** 2 }).trim();
const save = (p, v) =>
  writeFile(join(dest, p), typeof v === "string" ? v : JSON.stringify(v, null, 2) + "\n", {
    flag: "wx",
  });
const sha = async (p) => {
  const h = createHash("sha256");
  for await (const b of createReadStream(p)) h.update(b);
  return h.digest("hex");
};
const must = (v, m) => {
  if (!v) throw new Error(m);
};
async function hashTree(path, prefix, hashes = {}) {
  for (const e of await readdir(path, { withFileTypes: true })) {
    const p = join(path, e.name),
      key = `${prefix}/${e.name}`;
    if (e.isDirectory()) await hashTree(p, key, hashes);
    else if (e.isFile()) hashes[key] = await sha(p);
    else throw new Error(`Unexpected artifact type ${p}`);
  }
  return hashes;
}
async function tracked() {
  const out = {};
  for (const p of git("ls-files", "-z").split("\0").filter(Boolean))
    out[p] = await sha(join(repo, p));
  return out;
}
async function host() {
  const out = { utc: new Date().toISOString(), disk: await statfs(dest) };
  for (const p of [
    "meminfo",
    "loadavg",
    "vmstat",
    "pressure/memory",
    "pressure/cpu",
    "pressure/io",
  ])
    out[p] = await readFile(`/proc/${p}`, "utf8").catch(() => null);
  return out;
}
async function residual(path) {
  const files = [];
  async function walk(p) {
    for (const e of await readdir(p, { withFileTypes: true })) {
      const f = join(p, e.name);
      if (e.isDirectory()) await walk(f);
      else if (e.isFile()) {
        const s = await stat(f);
        files.push({ path: f, bytes: s.size, sha256: await sha(f) });
      } else throw new Error("Unexpected residual symlink");
    }
  }
  await walk(path);
  return {
    files,
    bytes: files.reduce((n, f) => n + f.bytes, 0),
    scope: "failed attempt artifacts preserved; successful owned store must be removed",
  };
}
await mkdir(dest);
let stopped = false;
let caseTimer;
const overall = setTimeout(() => {
  stopped = true;
  controller.abort();
}, plan.supervision.overallWatchdogMs);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    stopped = true;
    controller.abort();
  });
try {
  must(/^[0-9a-f]{40}$/.test(expectedHead ?? ""), "Explicit full committed HEAD required");
  must(git("rev-parse", "HEAD") === expectedHead, "Unexpected HEAD");
  must(!git("status", "--porcelain"), "Clean checkout required");
  await save("plan.json", {
    ...plan,
    expectedHead,
    utc: new Date().toISOString(),
    baseline: "bb13baaa8be0e026e46d87697c325bafca8f0d98",
  });
  const before = await tracked();
  await save("tracked-before.json", before);
  const build = spawnSync("npm", ["run", "build"], {
    cwd: root,
    encoding: "utf8",
    timeout: plan.supervision.buildWatchdogMs,
    maxBuffer: 8 * 1024 ** 2,
  });
  await save("build.json", {
    status: build.status,
    signal: build.signal,
    error: build.error?.message,
    stdout: build.stdout,
    stderr: build.stderr,
  });
  must(build.status === 0 && !git("status", "--porcelain"), "Clean build failed");
  must(
    JSON.stringify(before) === JSON.stringify(await tracked()),
    "Tracked bytes changed during build",
  );
  const runtimeHashes = await storageRuntimeHashes(root),
    buildHashes = await hashTree(join(root, "dist"), "dist"),
    runtimes = {};
  for (const name of ["node", "bun"]) {
    const r = JSON.parse(
      execFileSync(
        name,
        [
          "-e",
          "console.log(JSON.stringify({execPath:process.execPath,versions:process.versions}))",
        ],
        { encoding: "utf8" },
      ),
    );
    runtimes[name] = { ...r, sha256: await sha(r.execPath) };
  }
  must(
    runtimeHashes["parquet-extension"] ===
      "22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55",
    "extension identity",
  );
  must(
    (await sha(join(root, "adapters/arrow-ipc.mjs"))) ===
      "b45f0de80b218c1d5e438059eff656d87230db4422b38bc9645ec783d2e6a110",
    "IPC safety validator identity",
  );
  await save("freeze.json", {
    expectedHead,
    utc: new Date().toISOString(),
    planSha256: await sha(join(dest, "plan.json")),
    trackedBeforeSha256: await sha(join(dest, "tracked-before.json")),
    buildHashes,
    runtimeHashes,
    runtimes,
    cgroup: await cgroupCapability(),
    host: await host(),
    exclusiveHost: false,
  });
  const cases = [];
  for (const spec of plan.cases) {
    must(!stopped, "Overall campaign watchdog exceeded");
    must(
      git("rev-parse", "HEAD") === expectedHead && !git("status", "--porcelain"),
      "Checkout changed during campaign",
    );
    const folder = join(dest, spec.id);
    await mkdir(folder);
    await save(`${spec.id}/before.json`, await host());
    const results = [],
      start = performance.now();
    caseTimer = setTimeout(() => controller.abort(), plan.supervision.caseWatchdogMs);
    for (const candidate of plan.candidateOrder) {
      must(!controller.signal.aborted, "Campaign interrupted");
      must(performance.now() - start < plan.supervision.caseWatchdogMs, "Case watchdog exceeded");
      const tmp = join(folder, `${candidate}-files`);
      await mkdir(tmp);
      const args = [
        ...(spec.runtime === "node" ? ["--max-old-space-size=5120"] : []),
        join(root, "scripts/qualify-capacity.mjs"),
        "--worker",
        String(spec.features),
        spec.profile,
        candidate,
        String(spec.seed),
      ];
      const environment = {
        CO_STORAGE_TEMP_ROOT: tmp,
        TMPDIR: tmp,
        CO_PARQUET_EXTENSION: join(root, ".local/extensions/wasm_eh.wasm"),
        LANG: "C.UTF-8",
        LC_ALL: "C.UTF-8",
        TZ: "UTC",
      };
      const utc = new Date().toISOString();
      const run = await runBounded(args, {
        cwd: root,
        executable: runtimes[spec.runtime].execPath,
        environment,
        signal: controller.signal,
      });
      const result = {
        spec,
        candidate,
        utc,
        endedUTC: new Date().toISOString(),
        command: [runtimes[spec.runtime].execPath, ...args],
        environment,
        ...run,
      };
      if (run.status === 0 && !run.error) result.output = JSON.parse(run.stdout);
      result.outcome =
        result.output?.ok && run.phaseTiming?.complete
          ? "pass"
          : run.error?.message === "host-memory-preflight"
            ? "skip"
            : "fail";
      result.residual = await residual(tmp);
      await save(`${spec.id}/${candidate}.json`, result);
      await save(`${spec.id}/${candidate}.stdout.log`, run.stdout);
      await save(`${spec.id}/${candidate}.stderr.log`, run.stderr);
      results.push({
        candidate,
        outcome: result.outcome,
        receipt: `${spec.id}/${candidate}.json`,
        sha256: await sha(join(folder, `${candidate}.json`)),
      });
      console.log(
        JSON.stringify({
          case: spec.id,
          candidate,
          outcome: result.outcome,
          error: run.error,
          wall: run.processWallSeconds,
          rss: run.observedPeakBytes,
        }),
      );
    }
    const record = { spec, results, wallSeconds: (performance.now() - start) / 1000 };
    clearTimeout(caseTimer);
    cases.push(record);
    await save(`${spec.id}/case.json`, record);
    await save(`${spec.id}/after.json`, await host());
  }
  const after = await tracked(),
    runtimeAfter = await storageRuntimeHashes(root),
    buildAfter = await hashTree(join(root, "dist"), "dist");
  await save("tracked-after.json", after);
  await save("runtime-after.json", runtimeAfter);
  await save("build-after.json", buildAfter);
  must(JSON.stringify(before) === JSON.stringify(after), "Tracked byte drift");
  must(JSON.stringify(runtimeHashes) === JSON.stringify(runtimeAfter), "Dependency drift");
  must(JSON.stringify(buildHashes) === JSON.stringify(buildAfter), "Build byte drift");
  for (const r of Object.values(runtimes))
    must((await sha(r.execPath)) === r.sha256, "Executable drift");
  must(!git("status", "--porcelain"), "Dirty final checkout");
  await save("suite.json", {
    cases,
    caseCount: cases.length,
    cellCount: cases.reduce((n, c) => n + c.results.length, 0),
    wallSeconds: (performance.now() - began) / 1000,
    complete: cases.length === 60,
  });
} catch (e) {
  await save("fatal.json", { error: String(e), stack: e.stack, utc: new Date().toISOString() });
  throw e;
} finally {
  clearTimeout(overall);
  clearTimeout(caseTimer);
}
