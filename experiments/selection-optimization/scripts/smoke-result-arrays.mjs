import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = "scripts/smoke-result-arrays.mjs";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const jsonHash = (object) => sha(JSON.stringify(object));
const value = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
};
const write = (path, data) =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
function files(directory) {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${directory}/${entry.name}`;
    return entry.isDirectory() ? files(relative) : [relative];
  });
}
function measuredFiles() {
  return [
    ...["src", "contract", "rust", "bench", "scripts", "dist"].flatMap(files),
    "package.json",
    "Cargo.toml",
    "Cargo.lock",
    "generate-contract.py",
    "tsconfig.json",
    "tsconfig.tests.json",
    "baseline.json",
    "../../tsconfig.base.json",
  ]
    .sort()
    .map((path) => {
      const bytes = readFileSync(join(root, path));
      return { path, bytes: bytes.length, sha256: sha(bytes) };
    });
}
function stats(samples) {
  const ordered = [...samples].sort((a, b) => a - b);
  return {
    min: ordered[0],
    median: ordered[Math.floor(ordered.length / 2)],
    p95: ordered[Math.ceil(ordered.length * 0.95) - 1],
    max: ordered.at(-1),
    samples: ordered.length,
  };
}

const args = process.argv.slice(2);
if (args[0] === "--trial") {
  const [, output, backend, builder, trial, manifestFile] = args;
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(measuredFiles(), manifest.files, "Measured implementation changed before trial");
  const candidate = manifest.protocol.candidates.find((candidate) => candidate.builder === builder);
  assert(candidate);
  assert(["typescript", "rust-wasm"].includes(backend));
  const setupStart = performance.now();
  const api = await import("../dist/index.js");
  const imported = performance.now();
  const { fixture, requests } = await import("../bench/fixture.mjs");
  const { oracle } = await import("../bench/oracle.mjs");
  const { expectedConsumers } = await import("../bench/consumer-oracle.mjs");
  const moduleStart = performance.now();
  const module =
    backend === "typescript"
      ? "typescript"
      : new WebAssembly.Module(readFileSync(join(root, "dist/kernel.wasm")));
  const moduleMs = performance.now() - moduleStart;
  const data = fixture(manifest.protocol.features, manifest.protocol.fixtureSeed);
  const workloads = manifest.protocol.kinds.map((kind) => ({
    kind,
    requests: requests(
      data,
      kind,
      manifest.protocol.requestsPerKind,
      manifest.protocol.requestSeed,
    ),
  }));
  assert.equal(jsonHash(data), manifest.fixtureHash);
  assert.equal(jsonHash(workloads), manifest.workloadHash);
  const expected = workloads.map((workload) =>
    workload.requests.map((request) => expectedConsumers(oracle(data, request))["full-rows"]),
  );
  const memoryBeforePrepare = process.memoryUsage();
  const prepStart = performance.now();
  const prepared = value(api.prepareFixture(data, module, { resultArrayBuilder: builder }));
  const preparationWallMs = performance.now() - prepStart;
  for (const [wi, workload] of workloads.entries())
    for (const [ri, request] of workload.requests.entries()) {
      const rows = value(prepared.selectRegions(request));
      assert.deepEqual(rows, oracle(data, request));
      assert.deepEqual(api.consumeFullRows(rows), expected[wi][ri]);
      const profile = value(prepared.profileQuery(request));
      assert.deepEqual(api.consumeFullRows(profile.value), expected[wi][ri]);
      assert.equal(profile.resultArrayBuilder, builder);
      assert.equal(profile.returnedReferences, expected[wi][ri].consumedRows);
    }
  let sink = 0;
  const cells = [];
  for (const [wi, workload] of workloads.entries()) {
    const operation = (ri) =>
      api.consumeFullRows(value(prepared.selectRegions(workload.requests[ri])));
    const accepted = (receipt, ri) => {
      assert.equal(receipt.checksum, expected[wi][ri].checksum);
      assert.equal(receipt.consumedRows, expected[wi][ri].consumedRows);
      sink = (sink + receipt.checksum) >>> 0;
    };
    for (let i = 0; i < manifest.protocol.warmupCalls; i++)
      accepted(operation(i % workload.requests.length), i % workload.requests.length);
    const individual = workload.requests.map((request, ri) => {
      const start = performance.now();
      const receipt = operation(ri);
      const elapsedMs = performance.now() - start;
      accepted(receipt, ri);
      return {
        request: ri,
        elapsedMs,
        checksum: receipt.checksum,
        returnedReferences: receipt.consumedRows,
      };
    });
    const batches = [];
    const batchSize = manifest.protocol.batchSizes[workload.kind];
    for (let batch = 0; batch < manifest.protocol.batches; batch++) {
      const receipts = [];
      const start = performance.now();
      for (let i = 0; i < batchSize; i++) receipts.push(operation(i % workload.requests.length));
      const elapsedMs = performance.now() - start;
      receipts.forEach((receipt, i) => accepted(receipt, i % workload.requests.length));
      batches.push({
        operations: batchSize,
        elapsedMs,
        perOperationMs: elapsedMs / batchSize,
        checksums: receipts.map((receipt) => receipt.checksum),
      });
    }
    // Gathering, three array freezes, wrapper allocation/freeze and consumer are separate.
    // Gathering all three before freezing changes sequencing only in this diagnostic pass.
    const diagnostics = workload.requests.map((request, ri) => {
      const start = performance.now();
      const profile = value(prepared.profileQuery(request));
      const queried = performance.now();
      const receipt = api.consumeFullRows(profile.value);
      const done = performance.now();
      accepted(receipt, ri);
      assert.equal(profile.returnedReferences, receipt.consumedRows);
      return {
        request: ri,
        requestMs: profile.requestMs,
        computeMs: profile.computeMs,
        ordinalCopyMs: profile.copyMs,
        materializeMs: profile.materializeMs,
        gatherMs: profile.gatherMs,
        freezeArraysMs: profile.freezeArraysMs,
        freezeContainerMs: profile.freezeContainerMs,
        queryWallMs: queried - start,
        consumerMs: done - queried,
        queryPlusConsumerMs: done - start,
        checksum: receipt.checksum,
        returnedReferences: receipt.consumedRows,
        returnedArrayLengths: [
          profile.value.queryFeatures.length,
          profile.value.subjectFeatures.length,
          profile.value.anchorPairs.length,
        ],
        logicalAllocationAccounting: candidate.logicalAllocationAccounting,
      };
    });
    cells.push({ kind: workload.kind, task: "full-rows", individual, batches, diagnostics });
  }
  const memoryBeforeDispose = process.memoryUsage();
  const kernelBytes = prepared.memoryBytes();
  const disposeStart = performance.now();
  prepared.dispose();
  const disposalMs = performance.now() - disposeStart;
  assert.equal(prepared.selectRegions(workloads[0].requests[0]).ok, false);
  assert.deepEqual(measuredFiles(), manifest.files, "Measured implementation changed during trial");
  write(output, {
    candidate: candidate.id,
    builder,
    backend,
    trial: Number(trial),
    node: process.version,
    manifestHash: sha(readFileSync(manifestFile)),
    fixtureHash: manifest.fixtureHash,
    workloadHash: manifest.workloadHash,
    importMs: imported - setupStart,
    moduleMs,
    preparationWallMs,
    preparation: prepared.metrics,
    cells,
    sink,
    kernelBytes,
    disposalMs,
    memoryBeforePrepare,
    memoryBeforeDispose,
    memoryAfterDispose: process.memoryUsage(),
    memoryPolicy:
      "Same live source fixture and expected output references; no forced GC. Heap/RSS are point observations, not allocation totals, peaks or reclamation evidence.",
  });
  console.log(JSON.stringify({ backend, builder, trial, cells: cells.length, sink }));
} else {
  assert.equal(
    args[0],
    "--out",
    "Usage: flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/smoke-result-arrays.mjs --out NEW_DIRECTORY",
  );
  const out = resolve(args[1]);
  const verify = spawnSync("python3", ["scripts/acquire-baseline.py"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(verify.status, 0, verify.stderr || verify.stdout);
  const { fixture, requests, seed } = await import("../bench/fixture.mjs");
  const protocol = {
    id: "so-02-result-arrays-smoke-v1",
    consumerProtocol: "completed-rows-v1",
    candidates: [
      {
        id: "row-result-control-v1",
        builder: "control",
        logicalAllocationAccounting: {
          returnedRowArrays: 3,
          returnedRowContainers: 1,
          clonedRecords: 0,
          temporaryOrdinalSubviewObjects: 3,
        },
      },
      {
        id: "row-result-indexed-fill-v1",
        builder: "indexed-fill",
        logicalAllocationAccounting: {
          returnedRowArrays: 3,
          returnedRowContainers: 1,
          clonedRecords: 0,
          temporaryOrdinalSubviewObjects: 0,
        },
      },
    ],
    fixedAxes:
      "Control snapshot preparation; identical request validation, TS/Wasm kernels, output ordinal copy and completed full-row consumer. No compact or retained numeric columns in these primary cells.",
    allocationPolicy:
      "Source-accounted logical objects only, not observed engine allocations or backing-store bytes. Three returned arrays hold returnedReferences slots of existing records; no deep clones. Control Array.from growth/callback/iterator and indexed array element kinds/engine internals unmeasured. Typed subviews share ordinal backing store. Result/receipt wrappers and kernel working/output storage are shared costs, not eliminated.",
    features: 10000,
    fixtureSeed: seed,
    requestSeed: seed + 1,
    kinds: ["sparse", "medium", "broad"],
    tasks: ["full-rows"],
    requestsPerKind: 8,
    warmupCalls: 4,
    batches: 2,
    batchSizes: { sparse: 16, medium: 16, broad: 4 },
    trials: 3,
    selectionPolicy:
      "Fresh selectRegions plus consumeFullRows per primary operation. Entire immutable rows/checksum completed; no lazy handle or cached result. Batches retain receipts until batch end.",
    timingPolicy:
      "Individual latency and batch-amortized throughput distinct. Separate diagnostic pass gathers all arrays then freezes them; diagnostic phase medians are not additive and instrumentation/sequencing differs from primary path.",
    orderPolicy:
      "Three independent processes/backend/builder; alternate backend order and counterbalance builder order per backend/trial. Every process measures only its declared builder.",
    lock: "flock -x /data/tmp/opencode/synvista-so/measurement.lock",
    scope:
      "Small shared-host Node smoke only, not final matrix, speedup/winner, allocation profiler, hardware or browser acceptance.",
  };
  const data = fixture(protocol.features, seed);
  const workloads = protocol.kinds.map((kind) => ({
    kind,
    requests: requests(data, kind, protocol.requestsPerKind, protocol.requestSeed),
  }));
  const version = (command, args) => {
    const result = spawnSync(command, args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  mkdirSync(out, { recursive: false });
  const manifest = {
    protocol,
    files: measuredFiles(),
    fixtureHash: jsonHash(data),
    workloadHash: jsonHash(workloads),
    workloads,
    sourceIdentity: JSON.parse(readFileSync(join(root, "baseline.json"), "utf8")),
    sealVerification: JSON.parse(verify.stdout),
    node: process.version,
    versions: process.versions,
    tools: {
      rustc: version("rustc", ["-Vv"]),
      cargo: version("cargo", ["-V"]),
      typescript: version("tsc", ["--version"]),
      npm: version("npm", ["--version"]),
    },
    hardware: {
      platform: platform(),
      release: release(),
      cpus: cpus().map((cpu) => cpu.model),
      totalmem: totalmem(),
    },
    sparseMediumCoincideAt10k:
      JSON.stringify(workloads[0].requests) === JSON.stringify(workloads[1].requests),
  };
  assert.equal(manifest.sparseMediumCoincideAt10k, true);
  const manifestFile = join(out, "manifest.json");
  write(manifestFile, manifest);
  const commands = [];
  const paths = [];
  for (let trial = 0; trial < protocol.trials; trial++)
    for (const [bi, backend] of (trial % 2
      ? ["rust-wasm", "typescript"]
      : ["typescript", "rust-wasm"]
    ).entries())
      for (const builder of (trial + bi) % 2
        ? ["indexed-fill", "control"]
        : ["control", "indexed-fill"]) {
        const output = join(out, `${backend}-${builder}-${trial}.json`);
        const command = [
          process.execPath,
          script,
          "--trial",
          output,
          backend,
          builder,
          String(trial),
          manifestFile,
        ];
        const result = spawnSync(command[0], command.slice(1), { cwd: root, encoding: "utf8" });
        commands.push({
          command,
          status: result.status,
          stdout: result.stdout,
          stderr: result.stderr,
        });
        writeFileSync(join(out, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
        assert.equal(result.status, 0, result.stderr || result.stdout);
        paths.push(output);
        console.log(result.stdout.trim());
      }
  assert.deepEqual(measuredFiles(), manifest.files);
  const results = paths.map((path) => JSON.parse(readFileSync(path, "utf8")));
  write(join(out, "accepted.json"), {
    manifestHash: sha(readFileSync(manifestFile)),
    parity:
      "Exact complete preflight outputs and all primary/diagnostic full-row checksums match the independent brute-force/BigInt consumer oracles.",
    trials: results.length,
    summary: results.map((trial) => ({
      candidate: trial.candidate,
      backend: trial.backend,
      trial: trial.trial,
      preparationWallMs: trial.preparationWallMs,
      cells: trial.cells.map((cell) => ({
        kind: cell.kind,
        task: cell.task,
        individualLatencyMs: stats(cell.individual.map((sample) => sample.elapsedMs)),
        batchAmortizedMs: stats(cell.batches.map((sample) => sample.perOperationMs)),
        diagnostics: Object.fromEntries(
          [
            "gatherMs",
            "freezeArraysMs",
            "freezeContainerMs",
            "materializeMs",
            "consumerMs",
            "queryPlusConsumerMs",
          ].map((phase) => [phase, stats(cell.diagnostics.map((sample) => sample[phase]))]),
        ),
      })),
    })),
  });
  console.log(JSON.stringify({ accepted: true, trials: results.length, out }));
}
