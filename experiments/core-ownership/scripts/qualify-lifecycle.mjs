// Full named sessions, fresh bounded processes. A timeout is a failed session,
// never a shorter replacement; independent replay completes before a pass.
import { mkdir, writeFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeSync } from "node:fs";
import { runBounded, resourcePolicy } from "./capacity-process.mjs";
import { createPhaseTimer } from "./capacity-timing.mjs";
import { candidateOrder } from "./gap-campaign-plan.mjs";
import { qualificationSource } from "./qualification-source.mjs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
const root = fileURLToPath(new URL("../", import.meta.url));
const names = ["Short", "Interactive100", "Reuse1000", "Revisions10", "Revisions10-retained"];
if (process.argv[2] === "--worker") {
  const [id, n, name, generation] = process.argv.slice(3);
  const nonempty = generation === "nonempty-v1";
  if (
    !candidateOrder.includes(id) ||
    ![10000, 100000, 200000].includes(Number(n)) ||
    !names.includes(name)
  )
    throw new Error("Unsupported lifecycle cell");
  const timer = createPhaseTimer((e) => writeSync(3, JSON.stringify(e) + "\n"));
  const loaded = await timer.phase("module-import", "overhead", async () => {
    const core = await import("../dist/index.js");
    const { createArrowFileCandidate, createParquetFileCandidate } =
      await import("../adapters/storage-node.mjs");
    const { candidates } = await import("../consumers/corpus.mjs");
    const { generateDataset, generateRequests } = await import("../consumers/generate.mjs");
    const { runCompletedSession } = await import("../consumers/completed-session.mjs");
    const { verifyCompletedSession } = await import("../consumers/completed-replay.mjs");
    const api =
      id === "TS-arrow"
        ? createArrowFileCandidate()
        : id === "TS-parquet-db"
          ? createParquetFileCandidate()
          : core;
    return {
      api,
      options: candidates.find((c) => c.id === id)?.options ?? {},
      generateDataset,
      generateRequests,
      runCompletedSession,
      verifyCompletedSession,
    };
  });
  const input = await timer.phase("input", "overhead", () =>
      loaded.generateDataset({ features: Number(n), profile: "balanced", seed: 11 }),
    ),
    requests = loaded.generateRequests(input);
  const run = await timer.phase("completed-session", "processing", () =>
    loaded.runCompletedSession(
      loaded.api,
      input,
      requests,
      name,
      loaded.options,
      null,
      requests[nonempty ? 3 : 0],
    ),
  );
  const replay = await timer.phase("independent-replay", "oracle", () =>
    loaded.verifyCompletedSession(
      loaded.api,
      input,
      requests,
      name,
      loaded.options,
      requests[nonempty ? 3 : 0],
      nonempty,
    ),
  );
  if (
    run.completedOutputs !== replay.completedOutputs ||
    run.actions !== replay.actions ||
    run.livePreparedAtEnd ||
    run.liveSelectionsAtEnd
  )
    throw new Error("Incomplete lifecycle");
  if (
    nonempty &&
    (run.actions !== 200 ||
      run.completedOutputs !== 203 ||
      replay.retainedVerified !== 24 ||
      replay.postReleaseVerified !== 9 ||
      run.maximumHistory !== 3)
  )
    throw new Error("Incomplete nonempty history contract");
  console.log(
    JSON.stringify({
      ok: true,
      id,
      features: Number(n),
      name,
      generation: nonempty ? "nonempty-v1" : "legacy-default",
      retainedRequestSha256: createHash("sha256")
        .update(JSON.stringify(requests[nonempty ? 3 : 0]))
        .digest("hex"),
      run,
      replay,
      timing: timer.finish(),
      memory: process.memoryUsage(),
      exactPeakQualified: false,
    }),
  );
} else {
  const dest = resolve(process.argv[2]);
  const nonempty = process.argv[3] === "--nonempty-history";
  await mkdir(dest);
  const plan = [];
  for (const runtime of ["node", "bun"])
    for (const features of [10000, 100000, 200000])
      for (const candidate of candidateOrder)
        for (const name of nonempty ? ["Revisions10-retained"] : names)
          plan.push({ runtime, features, candidate, name });
  const save = (p, v) =>
    writeFile(join(dest, p), JSON.stringify(v, null, 2) + "\n", { flag: "wx" });
  await save("plan.json", {
    plan,
    resourcePolicy,
    profile: "balanced",
    seed: 11,
    generation: nonempty ? "nonempty-v1" : "legacy-default",
    retainedRequestIndex: nonempty ? 3 : 0,
    attemptsPerCell: 1,
    retries: 0,
    scope: "unshortened sessions then independent replay; failures preserved, no retries",
  });
  const results = [];
  const before = await qualificationSource();
  if (before.status) throw new Error("Clean committed source required");
  await save("source.json", before);
  const build = spawnSync("npm", ["run", "build"], {
    cwd: root,
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 8 * 1024 ** 2,
  });
  await save("build.json", {
    command: ["npm", "run", "build"],
    status: build.status,
    signal: build.signal,
    stdout: build.stdout,
    stderr: build.stderr,
    error: build.error?.message ?? null,
  });
  if (build.status !== 0) throw new Error("Frozen follow-up build failed");
  for (const [i, s] of plan.entries()) {
    const folder = `${String(i + 1).padStart(3, "0")}-${s.runtime}-${s.features}-${s.candidate}-${s.name}`,
      tmp = join(dest, folder);
    await mkdir(tmp);
    const args = [
      ...(s.runtime === "node" ? ["--max-old-space-size=5120"] : []),
      fileURLToPath(import.meta.url),
      "--worker",
      s.candidate,
      String(s.features),
      s.name,
      ...(nonempty ? ["nonempty-v1"] : []),
    ];
    const utc = new Date().toISOString();
    const environment = { TMPDIR: tmp, CO_STORAGE_TEMP_ROOT: tmp };
    const r = await runBounded(args, {
      cwd: root,
      executable: s.runtime,
      environment,
    });
    const result = {
      spec: s,
      utc,
      endedUTC: new Date().toISOString(),
      command: [s.runtime, ...args],
      environment,
      ...r,
      residualEntries: await readdir(tmp),
    };
    if (r.status === 0 && !r.error) result.output = JSON.parse(r.stdout);
    result.outcome =
      result.output?.ok && r.phaseTiming?.complete && result.residualEntries.length === 0
        ? "pass"
        : r.error?.message === "host-memory-preflight"
          ? "skip"
          : "fail";
    await save(`${folder}/receipt.json`, result);
    results.push({
      spec: s,
      outcome: result.outcome,
      status: r.status,
      error: r.error,
      path: `${folder}/receipt.json`,
    });
    console.log(JSON.stringify(results.at(-1)));
  }
  await save("source-after.json", await qualificationSource());
  await save("results.json", { results, complete: results.length === plan.length });
}
