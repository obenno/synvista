import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cpus, platform, release, totalmem } from "node:os";
import { candidates } from "../../bench/qualified-candidates.mjs";
import { workloadInput } from "../../bench/qualified-workload.mjs";
import { oracle } from "../../bench/oracle.mjs";
import { scalableConsumers } from "../../bench/scalable-reference.mjs";
import { command, jsonHash, measuredFiles, read, sha, verifyArtifact, write } from "./io.mjs";
const args = process.argv.slice(2);
assert.equal(args[0], "--artifact");
assert.equal(args[2], "--pilot");
assert.equal(args[4], "--out");
assert.equal(args[6], "--previous");
assert.equal(args.length, 8);
const artifactDirectory = resolve(args[1]),
  pilotDirectory = resolve(args[3]),
  destination = resolve(args[5]),
  previousFile = resolve(args[7]);
const previous = read(previousFile);
assert.equal(previous.id, "so08-qualified-v1");
assert.equal(previous.revision, 2);
const artifact = verifyArtifact(artifactDirectory),
  pilot = read(join(pilotDirectory, "accepted.json"));
const accepted = read(join(artifactDirectory, "accepted.json"));
assert(accepted.node && accepted.chromium && accepted.firefox);
const pilotPlan = read(join(pilotDirectory, "plan.json"));
assert.equal(pilotPlan.revision, 3, "Fresh revision3 pilot required");
assert.equal(sha(readFileSync(join(pilotDirectory, "plan.json"))), pilot.planSha256);
const currentFiles = measuredFiles();
const pilotFilePaths = pilotPlan.measuredFiles.map((f) => f.path);
assert.deepEqual(
  currentFiles.map((f) => f.path),
  pilotFilePaths,
  "Pilot measured file set changed",
);
const pilotChanges = currentFiles.filter(
  (f, i) => jsonHash(f) !== jsonHash(pilotPlan.measuredFiles[i]),
);
assert.deepEqual(pilotChanges, [], "Revision3 freeze requires exact rerun pilot source bytes");
assert.equal(
  artifact.tarballSha256,
  previous.tarballSha256,
  "Retain the original physical package",
);
const changedSinceRevision2 = currentFiles.filter(
  (f) => jsonHash(f) !== jsonHash(previous.measuredFiles.find((old) => old.path === f.path)),
);
assert.equal(pilot.trialRuntimes, 84);
assert.equal(pilot.memoryRuntimes, 108);
assert.equal(pilot.gatherRuntimes, 6);
mkdirSync(dirname(destination), { recursive: true });
const sampling = {
  requests: 4,
  warmup: 2,
  individual: 8,
  batches: 2,
  batchSizes: { sparse: 8, medium: 4, broad: 2 },
  diagnostic: 2,
  repeated: 4,
};
const workloads = [];
for (const size of [10000, 100000, 1000000]) {
  const { input, workloads: kinds } = workloadInput(size, sampling.requests);
  workloads.push({
    size,
    fixtureSha256: jsonHash(input),
    requestsSha256: jsonHash(kinds),
    sparseMediumCoincide: JSON.stringify(kinds[0].requests) === JSON.stringify(kinds[1].requests),
    kinds: kinds.map((w) => ({
      ...w,
      expected: w.requests.map((r) => {
        const e = scalableConsumers(oracle(input, r));
        return {
          count: e.count,
          checksums: Object.fromEntries(
            ["count", "inspect", "coordinates", "full-rows"].map((t) => [t, e[t].checksum]),
          ),
          coordinateOutputBytes: e.coordinates.outputBytes,
          inspectionPositions: e.inspect.positions,
        };
      }),
    })),
  });
}
const schedule = [];
for (const engine of ["node", "chromium", "firefox"])
  for (const size of [10000, 100000, 1000000])
    for (let replica = 0; replica < 3; replica++) {
      const backends = replica % 2 ? ["rust-wasm", "typescript"] : ["typescript", "rust-wasm"];
      for (const backend of backends) {
        const offset =
          (replica * 3 +
            (backend === "rust-wasm" ? 1 : 0) +
            [10000, 100000, 1000000].indexOf(size)) %
          candidates.length;
        const rotated = [...candidates.slice(offset), ...candidates.slice(0, offset)];
        const order = replica % 2 ? rotated.reverse() : rotated;
        for (const [position, candidate] of order.entries()) {
          const spec = {
            label: "SO09 final fresh-query completed consumers",
            mode: "trial",
            engine,
            backend,
            size,
            replica,
            position,
            candidate,
            sampling,
            coordinateBatchCapacity: 64,
          };
          schedule.push({
            id: `trial-${engine}-${size}-${backend}-${replica}-${candidate.id}`,
            spec,
          });
        }
      }
    }
for (const engine of ["node", "chromium", "firefox"])
  for (const backend of ["typescript", "rust-wasm"])
    for (const candidate of candidates)
      for (const order of ["prepared-first", "selection-first"]) {
        const spec = {
          label: "SO09 isolated retention observations",
          mode: "memory",
          engine,
          backend,
          size: 10000,
          candidate,
          order,
          several: 4,
          coordinateBatchCapacity: 64,
        };
        schedule.push({ id: `memory-${engine}-${backend}-${candidate.id}-${order}`, spec });
      }
for (const engine of ["node", "chromium", "firefox"])
  for (const size of [10000, 100000, 1000000])
    for (const backend of ["typescript", "rust-wasm"])
      for (let replica = 0; replica < 3; replica++) {
        const spec = {
          label: "SO09 secondary LOCAL equal-value numeric gather",
          mode: "gather",
          engine,
          backend,
          size,
          replica,
          candidate: candidates.find((c) => c.id === "compact-row"),
          sampling,
          coordinateBatchCapacity: 64,
        };
        schedule.push({ id: `gather-${engine}-${size}-${backend}-${replica}`, spec });
      }
const versionDir = dirname(destination);
assert.deepEqual(schedule, previous.schedule, "Final runtime/task/replica matrix must not change");
assert.deepEqual(
  workloads,
  previous.workloads,
  "Final deterministic requests/expected outputs unchanged",
);
const versions = Object.fromEntries(
  [
    ["node", process.execPath, ["--version"]],
    ["npm", "npm", ["--version"]],
    ["typescript", "tsc", ["--version"]],
    ["rustc", "rustc", ["-Vv"]],
    ["cargo", "cargo", ["-V"]],
  ].map(([name, cmd, argv]) => [
    name,
    command(versionDir, `freeze-version-${name}`, cmd, argv).trim(),
  ]),
);
const protocol = {
  id: "so08-qualified-v1",
  status: "frozen",
  revision: 3,
  frozenAt: new Date().toISOString(),
  artifactDirectory,
  artifactManifestSha256: sha(readFileSync(join(artifactDirectory, "artifact.json"))),
  qualificationSha256: sha(readFileSync(join(artifactDirectory, "accepted.json"))),
  tarballSha256: artifact.tarballSha256,
  measuredFiles: currentFiles,
  revisions: [
    ...previous.revisions,
    {
      revision: 3,
      reason:
        "Parent reproduced upper-middle even-sample statistics and skipped orphan/gapped result attempts. Arithmetic median and whole-namespace preflight now apply. A unique verified completion is reused independently of base/gap existence; incomplete gaps, damaged/unknown/duplicate completions reject before work. Original package retained without repack; new installed/HTTP harness qualification and all198 fresh pilot runtimes replace no historical timings. Final648-runtime/5346-task-trial matrix unchanged.",
      previousProtocol: {
        path: previousFile,
        sha256: sha(readFileSync(previousFile)),
        revision: previous.revision,
      },
      affectedFiles: changedSinceRevision2.map((current) => ({
        path: current.path,
        previous: previous.measuredFiles.find((f) => f.path === current.path) ?? null,
        frozen: current,
      })),
      pilotToFreezeChanges: pilotChanges,
      requiredQualification:
        "New exact installed package/served harness Node+Chromium+Firefox qualification; full198-runtime pilot including memory/gather/actual1m; public frozen CLI namespace/fault/resume/no-earlier-work gates; final actual source checks. Final matrix not run in SO08.",
    },
  ],
  candidates,
  engines: ["node", "chromium", "firefox"],
  backends: ["typescript", "rust-wasm"],
  sizes: [10000, 100000, 1000000],
  replicas: 3,
  sampling,
  workloads,
  schedule,
  versions,
  executables: {
    node: { path: process.execPath, sha256: sha(readFileSync(process.execPath)) },
    ...Object.fromEntries(
      ["chromium", "firefox"].map((engine) => {
        const identity = read(join(artifactDirectory, `${engine}-qualification.json`)).identity;
        return [
          engine,
          { path: identity.executable, sha256: sha(readFileSync(identity.executable)) },
        ];
      }),
    ),
  },
  secondaryGather: {
    sizes: [10000, 100000, 1000000],
    replicas: 3,
    seed: 0x2907,
    batchOperations: 8,
    description:
      "Equal-value local row/typed copies, sequential/indexed layouts. Exact reference values outside timing, sum inside. Not package-private columns, primary selection or useful geometry; separate duplicated diagnostic payload.",
  },
  browserQualification: {
    chromium: read(join(artifactDirectory, "chromium-qualification.json")).identity,
    firefox: read(join(artifactDirectory, "firefox-qualification.json")).identity,
  },
  pilot: {
    directory: pilotDirectory,
    acceptedSha256: sha(readFileSync(join(pilotDirectory, "accepted.json"))),
    planSha256: pilot.planSha256,
    label: pilot.label,
  },
  hardwareAtFreeze: {
    platform: platform(),
    release: release(),
    totalmem: totalmem(),
    cpus: cpus().map((c) => c.model),
  },
  consumerProtocol: "completed-rows-v1",
  consumerSourceSha256: sha(readFileSync(new URL("../../src/consumers.ts", import.meta.url))),
  semantics: {
    fixtureSeed: 0x51ab29,
    requestSeed: 0x51ab2a,
    inspectSeed: 0x5eed1234,
    inspectDrawsPerNonemptyCollection: 4,
    checksum:
      "uint32 FNV1a UTF16 typed scalar text, separator65536; -0 explicit; exact IDs/absence; BigInt reference independently cross-checked",
    count: "consume all three separate totals",
    inspect: "fixed seeded selected positions; exact feature/pair declared attributes",
    fullRows:
      "read every row: header; feature annotationSetId,id,assemblyId,sequenceId,start,end,kind,strand,label including absence; pair id and exact scoped endpoints",
    coordinates:
      "base-pair [start,end,width,midpoint], all role features including unmatched; selected-local Uint32 pair endpoints + [queryMidpoint,subjectMidpoint,delta]; every value consumed; binary64 derived arithmetic",
    queryModeCorrection:
      "omitted contained, explicit null/undefined rejected uniformly; original historical controls not reused",
  },
  timing: {
    estimators: pilotPlan.estimators,
    primary:
      "fresh selection/query plus demanded completed consumer and checksum; dispose separately; success only branches on failed Result",
    initialization:
      "import and Wasm compile/fetch separate; Node new process and browsers new browser process+page per candidate/backend/size/replica; no global cold OS cache claim",
    reuse:
      "prepared candidate reused sequentially across three selectivities/four tasks; separate existing-selection scenario after first use; no cross-candidate handle reuse",
    coordinates:
      "row-control/result/snapshot/dense-indexed allocate output inside consumer; row-reuse and compact use per-request preallocated reusable output and64record scratch; allocation separate; row-reuse is not pure allocation-only estimate",
    batch:
      "retain receipts and selections until batch end; reusable outputs overwritten sequentially; batch p95 not individual latency p95; diagnostics nonadditive",
    uncertainty:
      "8 individual/2batch/2diagnostic small samples; p95 often max; timer quantization, shared-host noise, no manufactured CI/significance/precise break-even",
  },
  order: {
    actual:
      "schedule enumerates every cell; deterministic rotate/reverse across3replicas/sizes/backends; contemporaneous row-control each block",
    limitation:
      "9 candidates and3replicas not perfect position balance/Latin square; each candidate has3genuinely independent runtimes per applicable cell; tasks within runtime correlated",
  },
  memory: {
    sizes: [10000],
    selections: [0, 1, 4],
    orders: ["prepared-first", "selection-first"],
    gc: "two explicit Node GC requests per point; no forced browser GC, Firefox unavailable heap/RSS/external/arrayBuffers null",
    liveness:
      "input dropped/no oracle; same caller outputs/scratch roots including unused direct-count buffers; results0/1/4; row results nondisposable until dropped; constant count summary aliases first direct scalar result until final output/receipt/summary release, never snapshot",
    accounting:
      "columns add16N+8M,reused0,snapshot canonical rows retained; columns numeric ordinal map keys vs scoped-string row keys; compact ordinal4*(3+q+s+p) plus lazy maps; Wasm committed capacity not JS live/peak/reclamation",
  },
  limits:
    "SO08 pilot/qualification only. SO09 runs final matrix; shared host, no Safari/controlled-hardware/representative-data/paint/GPU/zero-copy/production/backend approval.",
};
write(destination, protocol);
writeFileSync(`${destination}.sha256`, sha(readFileSync(destination)) + "\n", { flag: "wx" });
console.log(
  JSON.stringify({
    frozen: true,
    id: protocol.id,
    sha256: sha(readFileSync(destination)),
    runtimeCells: schedule.length,
  }),
);
