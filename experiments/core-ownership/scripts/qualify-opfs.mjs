// Real installed browser ESM. Consumers/oracles are external to the installed package.
import { build } from "vite";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, cp, readFile, writeFile, readdir, appendFile } from "node:fs/promises";
import { resolve, join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { resourcePolicy } from "./capacity-process.mjs";
import { treeSample, resourceSummary } from "./resource-observer.mjs";
import { createHash } from "node:crypto";
import { qualificationSource } from "./qualification-source.mjs";
import { treeIdentities } from "./execution-identities.mjs";
const root = fileURLToPath(new URL("../", import.meta.url)),
  dest = resolve(process.argv[2]);
const sha = (b) => createHash("sha256").update(b).digest("hex");
await mkdir(dest);
const receipts = [],
  hashes = {};
const save = (p, v) => writeFile(join(dest, p), JSON.stringify(v, null, 2));
const sourceBefore = await qualificationSource();
if (sourceBefore.status) throw new Error("Clean committed source required");
await save("source-before.json", sourceBefore);
const page = `<script>const {token,spec}=JSON.parse(decodeURIComponent(location.hash.slice(1)));const worker=new Worker('/bundle/worker.js',{type:'module'});let sending=Promise.resolve();const send=value=>{sending=sending.then(async()=>{await fetch('/receipt?token='+token,{method:'POST',body:JSON.stringify({...value,userAgent:navigator.userAgent})});if(!value.progress)worker.terminate();});};worker.onmessage=e=>send(e.data);worker.onerror=e=>send({ok:false,error:e.message});send({progress:'page-loaded'});worker.postMessage(spec);</script>`;
const installedInventory = async () => {
  const trees = {};
  for (const part of ["node_modules", "consumers", "test"])
    trees[part] = await treeIdentities(join(dest, part));
  const files = {};
  for (const name of [
    "index.html",
    "positive.ts",
    "negative.ts",
    "positive.json",
    "negative.json",
    "package.json",
    "package-lock.json",
  ])
    files[name] = sha(await readFile(join(dest, name)));
  return { trees, files };
};
function command(id, args, cwd) {
  const begin = new Date().toISOString();
  const r = spawnSync(args[0], args.slice(1), {
    cwd,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 8 * 1024 ** 2,
    timeout: 180000,
  });
  receipts.push({
    id,
    args,
    begin,
    end: new Date().toISOString(),
    exit: r.status,
    signal: r.signal,
    error: r.error?.message,
    stdout: r.stdout,
    stderr: r.stderr,
  });
  return r;
}
async function inventory(path, prefix) {
  for (const e of await readdir(path, { withFileTypes: true })) {
    const p = join(path, e.name),
      key = `${prefix}/${e.name}`;
    if (e.isDirectory()) await inventory(p, key);
    else if (e.isFile()) hashes[key] = sha(await readFile(p));
  }
}
try {
  const rebuilt = command("build", ["npm", "run", "build"], root);
  await save("build.json", receipts.pop());
  if (rebuilt.status !== 0) throw new Error("Frozen follow-up build failed");
  const packed = command("pack", ["npm", "pack", "--json", "--pack-destination", dest], root);
  if (packed.status !== 0) throw new Error("pack failed");
  const tar = join(dest, JSON.parse(packed.stdout)[0].filename);
  hashes.tarball = sha(await readFile(tar));
  await writeFile(join(dest, "package.json"), '{"private":true,"type":"module"}');
  if (
    command("install", ["npm", "install", "--offline", "--ignore-scripts", "--no-audit", tar], dest)
      .status !== 0
  )
    throw new Error("install failed");
  await cp(join(root, "consumers"), join(dest, "consumers"), { recursive: true });
  await mkdir(join(dest, "test"));
  for (const f of ["fixtures.mjs", "oracle.mjs", "session-oracle.mjs"])
    await cp(join(root, "test", f), join(dest, "test", f));
  const positive = `import {createArrowOPFSCandidate,createParquetOPFSCandidate,type OPFSManifest} from '@synvista-experiment/core-ownership/storage-browser';for(const a of [createArrowOPFSCandidate({onStage:e=>{const n:number=e.operationId;const t:string|null=e.table;}}),createParquetOPFSCandidate()]){const m=await a.persistFiles({});if(m.ok){const input:OPFSManifest=m.value;const p=await a.loadFiles(input);if(p.ok){const s=await a.exportSnapshot(p.value);if(s.ok){const n:number=s.value.features[0]!.start;}}}}`;
  for (const name of ["positive", "negative"]) {
    await writeFile(
      join(dest, `${name}.ts`),
      positive +
        (name === "negative"
          ? `const a=createArrowOPFSCandidate();const m=await a.persistFiles({});if(m.ok)m.value.files[0]!.rows=5;const bad:string=a;`
          : ""),
    );
    await save(`${name}.json`, {
      compilerOptions: {
        target: "ES2022",
        lib: ["ES2022"],
        types: [],
        module: "NodeNext",
        strict: true,
        exactOptionalPropertyTypes: true,
        skipLibCheck: false,
        noEmit: true,
      },
      files: [`${name}.ts`],
    });
  }
  await writeFile(join(dest, "index.html"), page);
  await save("setup-inputs-before.json", await installedInventory());
  for (const name of ["positive", "negative"]) {
    const r = command(
      `${name}-declarations`,
      [process.execPath, join(root, "node_modules/typescript/bin/tsc"), "-p", `${name}.json`],
      dest,
    );
    if (
      name === "positive"
        ? r.status !== 0
        : r.status !== 1 || (r.stdout.match(/error TS/g) ?? []).length !== 2
    )
      throw new Error(`${name} declarations failed`);
  }
  await build({
    configFile: false,
    root: dest,
    cacheDir: join(dest, "vite-cache"),
    build: {
      outDir: join(dest, "bundle"),
      emptyOutDir: false,
      target: "es2022",
      minify: false,
      lib: {
        entry: join(dest, "consumers/opfs-worker.mjs"),
        formats: ["es"],
        fileName: () => "worker.js",
      },
    },
  });
  for (const part of ["node_modules", "consumers", "test", "bundle"])
    await inventory(join(dest, part), part);
  hashes.runner = sha(await readFile(fileURLToPath(import.meta.url)));
  hashes.extension = sha(await readFile(join(root, ".local/extensions/wasm_eh.wasm")));
  for (const name of [
    "index.html",
    "positive.ts",
    "negative.ts",
    "positive.json",
    "negative.json",
    "package.json",
    "package-lock.json",
  ])
    hashes[name] = sha(await readFile(join(dest, name)));
  await save("identities.json", hashes);
  await save("installed-before.json", {
    ...(await installedInventory()),
    bundle: await treeIdentities(join(dest, "bundle")),
  });
} finally {
  await save("setup.json", receipts);
}
if (process.argv[3] === "--setup-only") {
  await save("installed-after.json", {
    ...(await installedInventory()),
    bundle: await treeIdentities(join(dest, "bundle")),
  });
  await save("source-after.json", await qualificationSource());
  process.exit(0);
}
const handlers = new Map(),
  missing = [],
  httpRequests = [],
  progress = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  httpRequests.push({ utc: new Date().toISOString(), path: url.pathname, method: req.method });
  if (url.pathname === "/receipt") {
    let b = "";
    for await (const c of req) {
      b += c;
      if (b.length > 8 * 1024 ** 2) {
        res.writeHead(413).end();
        return;
      }
    }
    try {
      handlers.get(url.searchParams.get("token"))?.(JSON.parse(b));
      res.end("ok");
    } catch {
      res.writeHead(400).end();
    }
    return;
  }
  let p = resolve(dest, "." + url.pathname);
  if (url.pathname.startsWith("/extensions/")) p = join(root, ".local/extensions/wasm_eh.wasm");
  else if (!p.startsWith(dest + "/")) {
    res.writeHead(403).end();
    return;
  }
  try {
    const b = await readFile(p);
    res.setHeader(
      "Content-Type",
      extname(p) === ".wasm"
        ? "application/wasm"
        : extname(p) === ".html"
          ? "text/html"
          : "text/javascript",
    );
    res.end(b);
  } catch {
    missing.push(url.pathname);
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const matrix = [];
for (const host of ["chrome", "firefox"])
  for (const format of ["arrow", "parquet"]) matrix.push({ host, format, mode: "fixture" });
if (process.argv[3] !== "--fixtures-only")
  for (const features of [10000, 100000, 200000])
    for (const profile of ["balanced", "evidence-heavy"])
      for (const host of ["chrome", "firefox"])
        for (const format of ["arrow", "parquet"])
          matrix.push({ host, format, mode: "capacity", features, profile, seed: 11 });
for (const host of ["chrome", "firefox"])
  for (const format of ["arrow", "parquet"])
    for (const control of [
      "identity",
      "bounds",
      "ordinal",
      "citation",
      "manifest",
      "prepared-operation",
      "region-acquisition",
      "block-acquisition",
      "selection-operation",
      ...(format === "arrow" ? ["prefix"] : []),
    ])
      matrix.push({ host, format, mode: "control", control });
if (process.argv[3] === "--controls-only")
  matrix.splice(
    0,
    matrix.findIndex((s) => s.mode === "control"),
  );
await save("plan.json", {
  utc: new Date().toISOString(),
  matrix,
  policy: resourcePolicy,
  browserRssScope:
    "conservative summed process-tree RSS includes shared pages; no main-process substitution",
  allSeeds: false,
  generation: "browser-followup-v1",
  attemptsPerCell: 1,
  retries: 0,
  telemetryLimits: { eventsPerCell: 200000, bytesPerCell: 64 * 1024 ** 2 },
});
const available = async () =>
  Number((await readFile("/proc/meminfo", "utf8")).match(/^MemAvailable:\s+(\d+)/m)[1]) * 1024;
const results = [];
try {
  for (const [index, spec] of matrix.entries()) {
    const token = String(index),
      name = `${String(index + 1).padStart(2, "0")}-${spec.host}-${spec.format}-${spec.features ?? spec.mode}-${spec.profile ?? spec.control ?? "full"}`,
      folder = join(dest, name);
    await mkdir(folder);
    const admission = {
      utc: new Date().toISOString(),
      availableBytes: await available(),
      requiredBytes: resourcePolicy.rssCeilingBytes + resourcePolicy.hostReserveBytes,
    };
    if (admission.availableBytes < admission.requiredBytes) {
      const r = { spec, ok: false, skipped: true, reason: "host-memory-preflight", admission };
      results.push(r);
      await save(`${name}/receipt.json`, r);
      continue;
    }
    const exe =
      spec.host === "chrome"
        ? "/opt/google/chrome/chrome"
        : (process.env.CO_FIREFOX ?? "/snap/firefox/current/usr/lib/firefox/firefox");
    const profile = join(folder, "profile");
    await mkdir(profile);
    // Unix-domain singleton sockets must fit sockaddr_un (108 bytes on Linux).
    const temp = join(
      resolve(process.env.CO_BROWSER_TMP_ROOT ?? join(resolve(root, "../.."), ".local")),
      `b${process.pid}-${index}`,
    );
    await mkdir(temp, { recursive: true });
    const args =
      spec.host === "chrome"
        ? ["--headless", "--no-sandbox", `--user-data-dir=${profile}`]
        : ["--headless", "--no-remote", "--profile", profile];
    args.push(
      `http://127.0.0.1:${server.address().port}/index.html#${encodeURIComponent(JSON.stringify({ token, spec }))}`,
    );
    const started = performance.now(),
      utc = new Date().toISOString(),
      samples = [];
    let stderr = "",
      pending = null,
      progressWrite = Promise.resolve(),
      finished = false,
      stop;
    let eventCount = 0,
      eventBytes = 0;
    const child = spawn(exe, args, {
      detached: true,
      env: { ...process.env, TMPDIR: temp },
      stdio: ["ignore", "ignore", "pipe"],
    });
    const closed = new Promise((r) => child.once("close", (code, signal) => r({ code, signal })));
    child.stderr.on("data", (b) => {
      if (stderr.length < 4 * 1024 ** 2) stderr += b;
    });
    const seconds = () => (performance.now() - started) / 1000;
    const result = await new Promise((r) => {
      stop = (v) => {
        if (v.progress) {
          const p = {
            token,
            utc: new Date().toISOString(),
            receivedProcessSeconds: seconds(),
            ...v,
          };
          const line = JSON.stringify(p) + "\n";
          eventCount++;
          eventBytes += Buffer.byteLength(line);
          if (eventCount > 200000 || eventBytes > 64 * 1024 ** 2) {
            if (!finished) {
              finished = true;
              r({ ok: false, error: "telemetry retention limit" });
            }
            return;
          }
          progressWrite = progressWrite.then(() =>
            appendFile(join(folder, "progress.jsonl"), line),
          );
          return;
        }
        if (!finished) {
          finished = true;
          r(v);
        }
      };
      handlers.set(token, stop);
      child.on("error", (e) => stop({ ok: false, error: String(e) }));
      child.on("exit", (code, signal) => stop({ ok: false, error: "browser exit", code, signal }));
      const timer = setTimeout(
        () => stop({ ok: false, error: "browser capacity timeout" }),
        resourcePolicy.timeoutMs,
      );
      const sample = () => {
        if (pending || finished || !child.pid) return;
        pending = (async () => {
          const startedSeconds = seconds();
          try {
            const processes = await treeSample(child.pid),
              availableBytes = await available();
            if (finished) return;
            samples.push({
              startedSeconds,
              completedSeconds: seconds(),
              utc: new Date().toISOString(),
              processes,
              availableBytes,
            });
            if (processes.reduce((n, p) => n + p.rssBytes, 0) > resourcePolicy.rssCeilingBytes)
              stop({ ok: false, error: "browser process-tree RSS ceiling" });
            else if (availableBytes < resourcePolicy.hostReserveBytes)
              stop({ ok: false, error: "host memory reserve" });
          } catch (e) {
            if (!finished)
              samples.push({
                startedSeconds,
                completedSeconds: seconds(),
                error: String(e),
                processes: [],
              });
          }
        })().finally(() => {
          pending = null;
        });
      };
      const sampler = setInterval(sample, 100);
      sample();
      const previous = stop;
      stop = (v) => {
        if (!v.progress) {
          clearTimeout(timer);
          clearInterval(sampler);
        }
        previous(v);
      };
      handlers.set(token, stop);
    });
    handlers.delete(token);
    await pending;
    await progressWrite;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      /* Exited. */
    }
    const termination = await closed,
      wall = seconds();
    const r = {
      spec,
      utc,
      endedUTC: new Date().toISOString(),
      command: [exe, ...args],
      executableSha256: sha(await readFile(exe)),
      version: spawnSync(exe, ["--version"], { encoding: "utf8", timeout: 10000 }).stdout?.trim(),
      resourcePolicy,
      processWallSeconds: wall,
      result,
      termination,
      stderr,
      resourceObservation: resourceSummary(samples, wall, admission),
      telemetry: {
        events: eventCount,
        bytes: eventBytes,
        maxEvents: 200000,
        maxBytes: 64 * 1024 ** 2,
        retention: "streamed per cell; no aggregate event mirror",
        sha256: sha(await readFile(join(folder, "progress.jsonl")).catch(() => Buffer.alloc(0))),
      },
    };
    progress.push({ token, path: `${name}/progress.jsonl`, ...r.telemetry });
    results.push(r);
    await save(`${name}/receipt.json`, r);
    console.log(JSON.stringify({ name, ok: result.ok, error: result.error, wall }));
  }
} finally {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await save("results.json", {
    results,
    missing,
    httpRequests,
    progress,
    nativeSafari: { status: "blocked", reason: "Linux; native macOS host not supplied" },
  });
  await save("installed-after.json", {
    ...(await installedInventory()),
    bundle: await treeIdentities(join(dest, "bundle")),
  });
  await save("source-after.json", await qualificationSource());
}
if (results.some((r) => !r.result?.ok)) process.exitCode = 1;
