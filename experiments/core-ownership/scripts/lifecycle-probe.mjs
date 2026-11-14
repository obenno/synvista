import { writeSync } from "node:fs";
import { createPhaseTimer } from "./capacity-timing.mjs";
import { runBounded, resourcePolicy } from "./capacity-process.mjs";
import { candidateOrder } from "./gap-campaign-plan.mjs";
import { mkdir, writeFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { qualificationSource } from "./qualification-source.mjs";
if (process.argv[2] === "--worker") {
  const [id, size] = process.argv.slice(3),
    n = Number(size);
  if (!candidateOrder.includes(id) || ![200, 10000, 100000, 200000].includes(n))
    throw new Error("Unsupported probe");
  const timing = createPhaseTimer((e) => writeSync(3, JSON.stringify(e) + "\n")),
    checkpoints = [];
  const point = (stage) =>
    checkpoints.push({
      stage,
      utc: new Date().toISOString(),
      memory: process.memoryUsage(),
      cpu: process.cpuUsage(),
      scope:
        "overlapping counters, no summation; no forced GC; released roots do not establish allocator reclamation",
    });
  point("before-candidate-import");
  const core = await import("../dist/index.js"),
    storage = await import("../adapters/storage-node.mjs");
  const { candidates } = await import("../consumers/corpus.mjs"),
    { generateDataset, generateRequests } = await import("../consumers/generate.mjs");
  const { oracleRegions } = await import("../test/oracle.mjs"),
    { equal, unwrap, check } = await import("../consumers/assert.mjs");
  const api =
    id === "TS-arrow"
      ? storage.createArrowFileCandidate()
      : id === "TS-parquet-db"
        ? storage.createParquetFileCandidate()
        : core;
  const options = candidates.find((c) => c.id === id)?.options ?? {};
  point("modules-ready");
  let touched = new Uint8Array(16 * 1024 ** 2);
  for (let i = 0; i < touched.length; i += 4096) touched[i] = 7;
  point("16MiB-touched-live");
  touched = null;
  point("touched-root-released");
  const cycles = n === 200 ? 100 : 1;
  for (let cycle = 0; cycle < cycles; cycle++)
    await timing.phase(`lifecycle-${cycle}`, "processing", async () => {
      let data = generateDataset({ features: n, profile: "balanced", seed: 11 });
      const requests = generateRequests(data),
        expected = oracleRegions(data, requests[3]);
      if (!cycle) point("caller-input-live");
      const p = unwrap(await api.prepareDataset(data, options));
      if (!cycle) point("prepared-input-live");
      data = null;
      if (!cycle) point("caller-input-root-released-expectation-retains-selected-original-rows");
      const selected = [];
      for (let i = 0; i < 4; i++) {
        selected.push(unwrap(await api.selectRegionHandle(p, requests[3])));
        if (!cycle && i === 0) point("one-selection-live");
      }
      if (!cycle) point("four-selections-live");
      let full = unwrap(await api.materializeSelection(selected[0]));
      equal(full, expected, "full independent result");
      if (!cycle) point("full-result-live");
      unwrap(await api.disposePrepared(p));
      if (!cycle) point("prepared-disposed-four-selections-pin");
      equal(unwrap(await api.materializeSelection(selected[0])), expected, "pinned original");
      for (const s of selected) unwrap(await api.disposeSelection(s));
      equal(full, expected, "full after final release");
      const deeplyFrozen = (v) => {
        if (v && typeof v === "object") {
          check(Object.isFrozen(v), "deeply frozen retained result");
          Object.values(v).forEach(deeplyFrozen);
        }
      };
      deeplyFrozen(full);
      if (!cycle) point("all-handles-released-full-result-live");
      full = null;
    });
  point("all-roots-released-no-forced-gc");
  console.log(
    JSON.stringify({
      ok: true,
      id,
      features: n,
      cycles,
      checkpoints,
      timing: timing.finish(),
      exactPeakQualified: false,
      retainedMemoryQualified: false,
      independentEquality: true,
    }),
  );
} else {
  const dest = resolve(process.argv[2]);
  await mkdir(dest);
  await writeFile(join(dest, "source.json"), JSON.stringify(await qualificationSource(), null, 2));
  const results = [];
  for (const runtime of ["node", "bun"])
    for (const n of [200, 10000, 100000, 200000])
      for (const id of candidateOrder) {
        const folder = join(dest, `${runtime}-${n}-${id}`);
        await mkdir(folder);
        const args = [
          ...(runtime === "node" ? ["--max-old-space-size=5120"] : []),
          fileURLToPath(import.meta.url),
          "--worker",
          id,
          String(n),
        ];
        const utc = new Date().toISOString();
        const r = await runBounded(args, {
          executable: runtime,
          environment: { TMPDIR: folder, CO_STORAGE_TEMP_ROOT: folder },
        });
        const result = {
          utc,
          endedUTC: new Date().toISOString(),
          command: [runtime, ...args],
          runtime,
          features: n,
          candidate: id,
          ...r,
          residualEntries: await readdir(folder),
        };
        if (r.status === 0 && !r.error) result.output = JSON.parse(r.stdout);
        result.outcome =
          result.output?.ok && r.phaseTiming?.complete && result.residualEntries.length === 0
            ? "pass"
            : r.error?.message === "host-memory-preflight"
              ? "skip"
              : "fail";
        await writeFile(join(folder, "receipt.json"), JSON.stringify(result, null, 2));
        results.push({
          runtime,
          features: n,
          candidate: id,
          outcome: result.outcome,
          status: r.status,
          error: r.error,
        });
        console.log(JSON.stringify(results.at(-1)));
      }
  await writeFile(join(dest, "results.json"), JSON.stringify(results, null, 2));
}
