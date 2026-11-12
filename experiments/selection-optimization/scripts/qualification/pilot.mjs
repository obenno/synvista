import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cpus, freemem, loadavg, totalmem } from "node:os";
import { candidates } from "../../bench/qualified-candidates.mjs";
import { command, measuredFiles, root, sha, verifyArtifact, write, read } from "./io.mjs";
import { verifyResult } from "./runtime.mjs";
const args = process.argv.slice(2);
assert.equal(args[0], "--artifact");
assert.equal(args[2], "--out");
const artifactDirectory = resolve(args[1]),
  out = resolve(args[3]);
mkdirSync(out, { recursive: false });
verifyArtifact(artifactDirectory);
const sampling = {
  requests: 1,
  warmup: 1,
  individual: 2,
  batches: 1,
  batchSizes: { sparse: 4, medium: 4, broad: 1 },
  diagnostic: 1,
  repeated: 1,
};
const plan = {
  label:
    "SO08 revision3 PILOT - fresh arithmetic-median harness rerun; original v1/v2 timings remain historical, not final performance",
  revision: 3,
  estimators: {
    median:
      "Sorted central observation for odd n; arithmetic mean of the two central observations for even n; null for empty samples",
    p95: "Nearest rank: sorted[ceil(0.95*n)-1]; null for empty samples",
  },
  sampling,
  measuredFiles: measuredFiles(),
  artifactDirectory,
  artifactManifestSha256: sha(readFileSync(join(artifactDirectory, "artifact.json"))),
  host: {
    cpus: cpus().map((c) => c.model),
    totalmem: totalmem(),
    freemem: freemem(),
    load: loadavg(),
  },
  schedule: [],
};
for (const size of [10000, 100000, 1000000])
  for (const engine of ["node", "chromium", "firefox"])
    for (const backend of ["typescript", "rust-wasm"])
      for (const candidate of candidates.filter(
        (c) =>
          size === 10000 ||
          (size === 100000
            ? ["row-control", "compact-columns"].includes(c.id)
            : ["row-control", "compact-row", "compact-columns"].includes(c.id)),
      ))
        plan.schedule.push({
          mode: "trial",
          label: plan.label,
          engine,
          backend,
          size,
          candidate,
          sampling,
          coordinateBatchCapacity: 64,
        });
for (const engine of ["node", "chromium", "firefox"])
  for (const backend of ["typescript", "rust-wasm"])
    plan.schedule.push({
      mode: "gather",
      label: plan.label,
      engine,
      backend,
      size: 10000,
      candidate: candidates.find((c) => c.id === "compact-row"),
      replica: 0,
      sampling,
      coordinateBatchCapacity: 64,
    });
for (const engine of ["node", "chromium", "firefox"])
  for (const backend of ["typescript", "rust-wasm"])
    for (const candidate of candidates)
      for (const order of ["prepared-first", "selection-first"])
        plan.schedule.push({
          mode: "memory",
          label: plan.label,
          engine,
          backend,
          size: 10000,
          candidate,
          order,
          several: 4,
          coordinateBatchCapacity: 64,
        });
write(join(out, "plan.json"), plan);
const summary = [];
for (const [i, spec] of plan.schedule.entries()) {
  assert.deepEqual(measuredFiles(), plan.measuredFiles, "Pilot source changed");
  const id = `${String(i).padStart(3, "0")}-${spec.mode}-${spec.engine}-${spec.backend}-${spec.size}-${spec.candidate.id}${spec.order ? `-${spec.order}` : ""}`;
  const directory = join(out, id);
  mkdirSync(directory);
  write(join(directory, "spec.json"), spec);
  command(directory, "worker", process.execPath, [
    "--expose-gc",
    "--max-old-space-size=8192",
    "scripts/qualification/worker.mjs",
    artifactDirectory,
    join(directory, "spec.json"),
    join(directory, "result.json"),
  ]);
  const raw = read(join(directory, "result.json")),
    result = verifyResult(raw.runtime, spec);
  summary.push({
    id,
    spec,
    preparationWallMs: result.preparationWallMs ?? null,
    referenceMs: result.references?.map((r) => ({ kind: r.kind, ms: r.elapsedMs })) ?? null,
    cells:
      result.cells?.map((c) => ({
        kind: c.kind ?? null,
        task: c.task ?? null,
        source: c.source ?? null,
        access: c.access ?? null,
        stats: c.individualStats ?? c.stats,
      })) ?? null,
    resultSha256: sha(readFileSync(join(directory, "result.json"))),
  });
  console.log(JSON.stringify({ complete: i + 1, total: plan.schedule.length, id }));
}
verifyArtifact(artifactDirectory);
assert.deepEqual(measuredFiles(), plan.measuredFiles);
write(join(out, "accepted.json"), {
  label: plan.label,
  planSha256: sha(readFileSync(join(out, "plan.json"))),
  summary,
  memoryRuntimes: plan.schedule.filter((s) => s.mode === "memory").length,
  gatherRuntimes: plan.schedule.filter((s) => s.mode === "gather").length,
  trialRuntimes: plan.schedule.filter((s) => s.mode === "trial").length,
  scope:
    "One labeled pilot runtime/candidate, not three-replica final matrix. All named candidates/engines/backends exact at10k; 100k and actual1m budget includes independent reference and all useful consumers. Final required axes remain unchanged.",
});
