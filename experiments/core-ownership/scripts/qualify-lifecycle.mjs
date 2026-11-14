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
const root = fileURLToPath(new URL("../", import.meta.url));
const names = ["Short", "Interactive100", "Reuse1000", "Revisions10", "Revisions10-retained"];
if (process.argv[2] === "--worker") {
  const [id, n, name] = process.argv.slice(3);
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
    loaded.runCompletedSession(loaded.api, input, requests, name, loaded.options),
  );
  const replay = await timer.phase("independent-replay", "oracle", () =>
    loaded.verifyCompletedSession(loaded.api, input, requests, name, loaded.options),
  );
  if (
    run.completedOutputs !== replay.completedOutputs ||
    run.actions !== replay.actions ||
    run.livePreparedAtEnd ||
    run.liveSelectionsAtEnd
  )
    throw new Error("Incomplete lifecycle");
  console.log(
    JSON.stringify({
      ok: true,
      id,
      features: Number(n),
      name,
      run,
      replay,
      timing: timer.finish(),
      memory: process.memoryUsage(),
      exactPeakQualified: false,
    }),
  );
} else {
  const dest = resolve(process.argv[2]);
  await mkdir(dest);
  const plan = [];
  for (const runtime of ["node", "bun"])
    for (const features of [10000, 100000, 200000])
      for (const candidate of candidateOrder)
        for (const name of names) plan.push({ runtime, features, candidate, name });
  const save = (p, v) =>
    writeFile(join(dest, p), JSON.stringify(v, null, 2) + "\n", { flag: "wx" });
  await save("plan.json", {
    plan,
    resourcePolicy,
    profile: "balanced",
    seed: 11,
    scope: "unshortened sessions then independent replay; failures preserved, no retries",
  });
  const results = [];
  await save("source.json", await qualificationSource());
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
  await save("results.json", { results, complete: results.length === 150 });
}
