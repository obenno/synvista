import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const jsonHash = (object) => sha(JSON.stringify(object));
// Success is deliberately not serialized: useful consumer work alone belongs in timing.
const value = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
};
const write = (path, data) =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
function files(directory) {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? files(path) : [path];
  });
}
function measuredFiles() {
  return [
    ...["src", "contract", "rust", "bench", "scripts", "dist"].flatMap(files),
    "README.md",
    "package.json",
    "Cargo.toml",
    "Cargo.lock",
    "baseline.json",
    "generate-contract.py",
    "tsconfig.json",
    "tsconfig.tests.json",
    "../../tsconfig.base.json",
  ]
    .sort()
    .map((path) => {
      const bytes = readFileSync(join(root, path));
      return { path, bytes: bytes.length, sha256: sha(bytes) };
    });
}
const statistics = (samples) => {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    min: sorted[0],
    median: sorted[Math.floor(sorted.length / 2)],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    max: sorted.at(-1),
    samples: sorted.length,
  };
};
const args = process.argv.slice(2);

if (args[0] === "--trial") {
  const [, output, backend, trialText, manifestFile] = args;
  const trial = Number(trialText);
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(
    measuredFiles(),
    manifest.files,
    "Measured implementation changed before compact trial",
  );
  const startImport = performance.now();
  const api = await import("../dist/index.js");
  const importMs = performance.now() - startImport;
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
  assert.equal(jsonHash(data), manifest.fixtureHash);
  const workloads = manifest.protocol.kinds.map((kind) => ({
    kind,
    requests: requests(
      data,
      kind,
      manifest.protocol.requestsPerKind,
      manifest.protocol.requestSeed,
    ),
  }));
  assert.equal(jsonHash(workloads), manifest.workloadHash);
  const expected = workloads.map((workload) =>
    workload.requests.map((request) => expectedConsumers(oracle(data, request))),
  );
  const prepStart = performance.now();
  const prepared = value(api.prepareFixture(data, module));
  const preparationWallMs = performance.now() - prepStart;
  const rowConsumers = {
    count: api.consumeCount,
    inspect: api.consumeInspection,
    "full-rows": api.consumeFullRows,
  };
  const compactConsumers = {
    count: api.consumeCompactCount,
    inspect: api.consumeCompactInspection,
    "full-rows": api.consumeCompactFullRows,
  };
  // Independent exact-output preflight outside all timing.
  for (const [wi, workload] of workloads.entries())
    for (const [ri, request] of workload.requests.entries()) {
      const rows = value(prepared.selectRegions(request));
      const compact = value(prepared.selectCompact(request));
      try {
        assert.deepEqual(value(compact.materialize()), rows);
        for (const task of manifest.protocol.tasks) {
          assert.deepEqual(rowConsumers[task](rows), expected[wi][ri][task]);
          assert.deepEqual(value(compactConsumers[task](compact)), expected[wi][ri][task]);
        }
      } finally {
        compact.dispose();
      }
    }
  let sink = 0;
  const cells = [];
  const candidates =
    trial % 2 ? ["compact-v1", "row-control-v1"] : ["row-control-v1", "compact-v1"];
  for (const [wi, workload] of workloads.entries())
    for (const task of manifest.protocol.tasks)
      for (const candidate of candidates) {
        const compact = candidate === "compact-v1";
        const query = (request) =>
          value(compact ? prepared.selectCompact(request) : prepared.selectRegions(request));
        const consume = compact
          ? (selection) => value(compactConsumers[task](selection))
          : rowConsumers[task];
        const dispose = (selection) => {
          if (compact) selection.dispose();
        };
        function accepted(receipt, ri) {
          assert.equal(receipt.checksum, expected[wi][ri][task].checksum);
          sink = (sink + receipt.checksum) >>> 0;
        }
        for (let i = 0; i < manifest.protocol.warmupCalls; i++) {
          const ri = i % workload.requests.length;
          const selection = query(workload.requests[ri]);
          accepted(consume(selection), ri);
          dispose(selection);
        }
        const individual = workload.requests.map((request, ri) => {
          const start = performance.now();
          const selection = query(request);
          const receipt = consume(selection);
          const completed = performance.now();
          dispose(selection);
          const disposed = performance.now();
          accepted(receipt, ri);
          return {
            request: ri,
            queryPlusConsumerMs: completed - start,
            selectionDisposalMs: disposed - completed,
            checksum: receipt.checksum,
          };
        });
        const batchSize = manifest.protocol.batchSizes[workload.kind];
        const batches = [];
        for (let batch = 0; batch < manifest.protocol.batches; batch++) {
          const selections = [];
          const receipts = [];
          const start = performance.now();
          for (let i = 0; i < batchSize; i++) {
            const selection = query(workload.requests[i % workload.requests.length]);
            selections.push(selection);
            receipts.push(consume(selection));
          }
          const completed = performance.now();
          selections.forEach(dispose);
          const disposed = performance.now();
          receipts.forEach((receipt, i) => accepted(receipt, i % workload.requests.length));
          batches.push({
            operations: batchSize,
            elapsedMs: completed - start,
            perOperationMs: (completed - start) / batchSize,
            selectionDisposalMs: disposed - completed,
            checksums: receipts.map((receipt) => receipt.checksum),
          });
        }
        const diagnostics = workload.requests.map((request, ri) => {
          const start = performance.now();
          const profile = value(
            compact ? prepared.profileCompactQuery(request) : prepared.profileQuery(request),
          );
          const created = performance.now();
          const receipt = consume(profile.value);
          const completed = performance.now();
          dispose(profile.value);
          accepted(receipt, ri);
          return {
            request: ri,
            requestMs: profile.requestMs,
            computeMs: profile.computeMs,
            ordinalCopyMs: profile.copyMs,
            rowMaterializeMs: compact ? null : profile.materializeMs,
            compactHandleMs: compact ? profile.compactMs : null,
            creationWallMs: created - start,
            completedConsumerMs: completed - created,
            queryPlusConsumerMs: completed - start,
            checksum: receipt.checksum,
          };
        });
        cells.push({ kind: workload.kind, task, candidate, individual, batches, diagnostics });
      }
  const memoryBeforeDispose = process.memoryUsage();
  const kernelBytes = prepared.memoryBytes();
  const disposeStart = performance.now();
  prepared.dispose();
  const preparedDisposalMs = performance.now() - disposeStart;
  assert.equal(prepared.selectCompact(workloads[0].requests[0]).ok, false);
  assert.deepEqual(measuredFiles(), manifest.files);
  write(output, {
    backend,
    trial,
    manifestHash: sha(readFileSync(manifestFile)),
    importMs,
    moduleMs,
    preparationWallMs,
    preparation: prepared.metrics,
    cells,
    sink,
    kernelBytes,
    preparedDisposalMs,
    memoryBeforeDispose,
    memoryAfterDispose: process.memoryUsage(),
    memoryPolicy:
      "No forced GC during latency trial; dedicated retention processes use the fixed GC/liveness policy.",
  });
  console.log(JSON.stringify({ backend, trial, cells: cells.length, sink }));
} else if (args[0] === "--memory") {
  const [, output, backend, candidate, order, manifestFile] = args;
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(measuredFiles(), manifest.files);
  assert.equal(typeof global.gc, "function", "Run memory subprocess with --expose-gc");
  const api = await import("../dist/index.js");
  const { fixture, requests } = await import("../bench/fixture.mjs");
  const module =
    backend === "typescript"
      ? "typescript"
      : new WebAssembly.Module(readFileSync(join(root, "dist/kernel.wasm")));
  let input = fixture(manifest.protocol.features, manifest.protocol.fixtureSeed);
  const request = requests(input, "broad", 1, manifest.protocol.requestSeed)[0];
  let prepared = value(api.prepareFixture(input, module));
  input = undefined;
  const kernelBytes = prepared.memoryBytes();
  let retained = [];
  const compact = candidate === "compact-v1";
  const points = [];
  function observe(stage) {
    global.gc();
    global.gc();
    points.push({
      stage,
      retainedSelections: retained.length,
      preparedKernelBytes: prepared ? prepared.memoryBytes() : null,
      memory: process.memoryUsage(),
    });
  }
  const create = () =>
    value(compact ? prepared.selectCompact(request) : prepared.selectRegions(request));
  const consume = (selection) =>
    compact
      ? value(api.consumeCompactFullRows(selection)).checksum
      : api.consumeFullRows(selection).checksum;
  observe("prepared-zero-selections");
  retained.push(create());
  const expectedChecksum = consume(retained[0]);
  const counts = compact ? value(retained[0].counts()) : api.consumeCount(retained[0]);
  const selectedRecordsPerSelection =
    counts.queryFeatures + counts.subjectFeatures + counts.anchorPairs;
  observe("one-retained-selection");
  retained.push(create(), create(), create());
  retained.forEach((selection) => assert.equal(consume(selection), expectedChecksum));
  observe("four-retained-selections");
  if (order === "prepared-first") {
    prepared.dispose();
    prepared = undefined;
    retained.forEach((selection) => assert.equal(consume(selection), expectedChecksum));
    observe("prepared-disposed-four-selections-live");
    if (compact) retained.forEach((selection) => selection.dispose());
    observe(
      compact ? "all-selections-disposed-handles-retained" : "rows-retained-no-dispose-operation",
    );
    retained = [];
    observe("all-handles-dropped");
  } else {
    if (compact) retained.forEach((selection) => selection.dispose());
    observe(compact ? "selections-disposed-prepared-live" : "rows-still-retained-prepared-live");
    retained = [];
    observe("selections-dropped-prepared-live");
    prepared.dispose();
    prepared = undefined;
    observe("all-handles-dropped");
  }
  assert.deepEqual(measuredFiles(), manifest.files);
  write(output, {
    backend,
    candidate,
    order,
    points,
    expectedChecksum,
    kernelBytes,
    selectedRecordsPerSelection,
    compactOrdinalBytesPerSelection: compact ? 4 * (3 + selectedRecordsPerSelection) : 0,
    byteAccounting:
      "Compact private Uint32 ordinal payload including the 3-count header; inferred from public counts and fixed ABI, excludes JS overhead and whole immutable snapshot pinned by any live compact selection. Control has three frozen record-reference arrays, not copied records. kernelBytes: TS accounting estimate vs committed Wasm capacity, not equal RSS allocations.",
    policy:
      "Separate --expose-gc process for every backend/candidate/disposal order; two synchronous full GC requests at every observation; original input dropped after preparation. No exact live-object, reclamation, peak-memory, or OS return guarantee. Row control has no dispose: dropping rows is its release boundary.",
  });
  console.log(JSON.stringify({ backend, candidate, order, observations: points.length }));
} else {
  assert.equal(
    args[0],
    "--out",
    "Usage: flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/compact-smoke.mjs --out NEW_DIRECTORY",
  );
  const output = resolve(args[1]);
  const verify = spawnSync("python3", ["scripts/acquire-baseline.py"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(verify.status, 0, verify.stderr || verify.stdout);
  const { fixture, requests, seed } = await import("../bench/fixture.mjs");
  const protocol = {
    id: "so-04-compact-smoke-v2",
    consumerProtocol: "completed-rows-v1",
    candidates: ["row-control-v1", "compact-v1"],
    backends: ["typescript", "rust-wasm"],
    features: 10000,
    fixtureSeed: seed,
    requestSeed: seed + 1,
    kinds: ["sparse", "medium", "broad"],
    tasks: ["count", "inspect", "full-rows"],
    requestsPerKind: 8,
    warmupCalls: 4,
    batches: 2,
    batchSizes: { sparse: 16, medium: 16, broad: 4 },
    trials: 3,
    selectionPolicy:
      "Fresh query plus completed consumer per sample; selection disposal separately observed after completion; batch retains selections/receipts until batch end; no repeated-selection primary scenario.",
    order:
      "Backend order alternates per independent trial; candidate order alternates per trial. Sequential locked child processes. Same prepared snapshot and request set for candidates in each trial.",
    lock: "/data/tmp/opencode/synvista-so/measurement.lock (outer flock -x; retained in command receipt)",
    scope:
      "Small Node/shared-host smoke, not a final performance/winner/amortization/paint claim. Snapshot retention is not eliminated. Bulk extraction and direct counts are absent.",
  };
  const data = fixture(protocol.features, seed);
  const workloads = protocol.kinds.map((kind) => ({
    kind,
    requests: requests(data, kind, protocol.requestsPerKind, protocol.requestSeed),
  }));
  mkdirSync(output, { recursive: false });
  function version(command, arguments_) {
    const result = spawnSync(command, arguments_, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout.trim();
  }
  const manifest = {
    protocol,
    files: measuredFiles(),
    fixtureHash: jsonHash(data),
    workloadHash: jsonHash(workloads),
    workloads,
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
    sealVerification: JSON.parse(verify.stdout),
    sparseMediumCoincideAt10k:
      JSON.stringify(workloads[0].requests) === JSON.stringify(workloads[1].requests),
  };
  assert.equal(manifest.sparseMediumCoincideAt10k, true);
  const manifestFile = join(output, "manifest.json");
  write(manifestFile, manifest);
  const commands = [];
  function run(arguments_) {
    const result = spawnSync(process.execPath, arguments_, { cwd: root, encoding: "utf8" });
    commands.push({
      command: [process.execPath, ...arguments_],
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    });
    writeFileSync(join(output, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
    assert.equal(result.status, 0, result.stderr || result.stdout);
    console.log(result.stdout.trim());
  }
  const trials = [];
  for (let trial = 0; trial < protocol.trials; trial++)
    for (const backend of trial % 2 ? [...protocol.backends].reverse() : protocol.backends) {
      const path = join(output, `${backend}-${trial}.json`);
      run(["scripts/compact-smoke.mjs", "--trial", path, backend, String(trial), manifestFile]);
      trials.push(JSON.parse(readFileSync(path, "utf8")));
    }
  const memory = [];
  for (const backend of protocol.backends)
    for (const candidate of protocol.candidates)
      for (const order of ["prepared-first", "selection-first"]) {
        const path = join(output, `memory-${backend}-${candidate}-${order}.json`);
        run([
          "--expose-gc",
          "scripts/compact-smoke.mjs",
          "--memory",
          path,
          backend,
          candidate,
          order,
          manifestFile,
        ]);
        memory.push(path);
      }
  assert.deepEqual(measuredFiles(), manifest.files);
  write(join(output, "accepted.json"), {
    manifestHash: sha(readFileSync(manifestFile)),
    parity:
      "Exact preflight outputs and every completed checksum match independent SO01 oracles on both backends.",
    trials: trials.length,
    memoryProcesses: memory.length,
    memory,
    summary: trials.map((trial) => ({
      backend: trial.backend,
      trial: trial.trial,
      preparationWallMs: trial.preparationWallMs,
      cells: trial.cells.map((cell) => ({
        kind: cell.kind,
        task: cell.task,
        candidate: cell.candidate,
        individualLatencyMs: statistics(
          cell.individual.map((sample) => sample.queryPlusConsumerMs),
        ),
        batchAmortizedMs: statistics(cell.batches.map((sample) => sample.perOperationMs)),
        diagnosticCreationMs: statistics(cell.diagnostics.map((sample) => sample.creationWallMs)),
        diagnosticConsumerMs: statistics(
          cell.diagnostics.map((sample) => sample.completedConsumerMs),
        ),
      })),
    })),
  });
  console.log(
    JSON.stringify({
      accepted: true,
      trials: trials.length,
      memoryProcesses: memory.length,
      output,
    }),
  );
}
