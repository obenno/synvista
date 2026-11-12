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
function output(q, s, p) {
  return {
    query: new Float64Array(q * 4),
    subject: new Float64Array(s * 4),
    pairEndpoints: new Uint32Array(p * 2),
    pairGeometry: new Float64Array(p * 3),
  };
}
function workspace(capacity) {
  return {
    query: new Float64Array(capacity * 2),
    subject: new Float64Array(capacity * 2),
    pairEndpoints: new Uint32Array(capacity * 2),
  };
}
const outputBytes = (counts) =>
  (counts.queryFeatures + counts.subjectFeatures + counts.anchorPairs) * 32;

if (args[0] === "--trial") {
  const [, destination, backend, trialText, manifestFile] = args;
  const trial = Number(trialText);
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(
    measuredFiles(),
    manifest.files,
    "Measured code changed before coordinate trial",
  );
  const startImport = performance.now();
  const api = await import("../dist/index.js");
  const importMs = performance.now() - startImport;
  const { fixture, requests } = await import("../bench/fixture.mjs");
  const { oracle } = await import("../bench/oracle.mjs");
  const { expectedConsumers } = await import("../bench/consumer-oracle.mjs");
  const startModule = performance.now();
  const module =
    backend === "typescript"
      ? "typescript"
      : new WebAssembly.Module(readFileSync(join(root, "dist/kernel.wasm")));
  const moduleMs = performance.now() - startModule;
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
  const expected = workloads.map((w) =>
    w.requests.map((r) => expectedConsumers(oracle(data, r)).coordinates),
  );
  const prepStart = performance.now();
  const prepared = value(api.prepareFixture(data, module, manifest.protocol.preparationOptions));
  const preparationWallMs = performance.now() - prepStart;
  const scratchStart = performance.now();
  const scratch = workspace(manifest.protocol.coordinateBatchCapacity);
  const workspaceAllocationMs = performance.now() - scratchStart;
  const workspaceBytes = manifest.protocol.coordinateBatchCapacity * 40;
  const allocation = [];
  const destinations = expected.map((rows, wi) =>
    rows.map((receipt, ri) => {
      const q = receipt.query.length / 4;
      const s = receipt.subject.length / 4;
      const p = receipt.pairEndpoints.length / 2;
      const start = performance.now();
      const buffers = output(q, s, p);
      const completed = performance.now();
      allocation.push({
        kind: workloads[wi].kind,
        request: ri,
        allocationMs: completed - start,
        outputBytes: receipt.outputBytes,
        policy:
          "Four zero-initialized output buffers, once per request, separate from reused primary samples.",
      });
      return buffers;
    }),
  );
  for (const [wi, workload] of workloads.entries())
    for (const [ri, request] of workload.requests.entries()) {
      const rows = value(prepared.selectRegions(request));
      const compact = value(prepared.selectCompact(request));
      try {
        assert.deepEqual(api.consumeCoordinates(rows), expected[wi][ri]);
        assert.deepEqual(
          value(api.consumeRowCoordinatesInto(rows, destinations[wi][ri])),
          expected[wi][ri],
        );
        assert.deepEqual(
          value(api.consumeCompactCoordinates(compact, scratch, destinations[wi][ri])),
          expected[wi][ri],
        );
      } finally {
        compact.dispose();
      }
    }
  let sink = 0;
  const cells = [];
  const base = manifest.protocol.candidates;
  const candidates = [...base.slice(trial % base.length), ...base.slice(0, trial % base.length)];
  for (const [wi, workload] of workloads.entries())
    for (const candidate of candidates) {
      const compact = candidate === "compact-batches-v1";
      const query = (request) =>
        value(compact ? prepared.selectCompact(request) : prepared.selectRegions(request));
      const consume = (selection, ri) =>
        compact
          ? value(api.consumeCompactCoordinates(selection, scratch, destinations[wi][ri]))
          : candidate === "row-reuse-v1"
            ? value(api.consumeRowCoordinatesInto(selection, destinations[wi][ri]))
            : api.consumeCoordinates(selection);
      const dispose = (selection) => {
        if (compact) selection.dispose();
      };
      const accepted = (receipt, ri) => {
        assert.equal(receipt.checksum, expected[wi][ri].checksum);
        assert.equal(receipt.outputBytes, expected[wi][ri].outputBytes);
        sink = (sink + receipt.checksum) >>> 0;
      };
      for (let i = 0; i < manifest.protocol.warmupCalls; i++) {
        const ri = i % workload.requests.length;
        const selection = query(workload.requests[ri]);
        accepted(consume(selection, ri), ri);
        dispose(selection);
      }
      const individual = workload.requests.map((request, ri) => {
        const start = performance.now();
        const selection = query(request);
        const receipt = consume(selection, ri);
        const completed = performance.now();
        dispose(selection);
        const disposed = performance.now();
        accepted(receipt, ri);
        return {
          request: ri,
          queryPlusExtractionPlusConsumerMs: completed - start,
          selectionDisposalMs: disposed - completed,
          checksum: receipt.checksum,
          outputBytes: receipt.outputBytes,
        };
      });
      const batches = [];
      const batchSize = manifest.protocol.batchSizes[workload.kind];
      for (let batch = 0; batch < manifest.protocol.batches; batch++) {
        const selections = [];
        const receipts = [];
        const start = performance.now();
        for (let i = 0; i < batchSize; i++) {
          const ri = i % workload.requests.length;
          const selection = query(workload.requests[ri]);
          selections.push(selection);
          receipts.push(consume(selection, ri));
        }
        const completed = performance.now();
        selections.forEach(dispose);
        const disposed = performance.now();
        receipts.forEach((r, i) => accepted(r, i % workload.requests.length));
        batches.push({
          operations: batchSize,
          elapsedMs: completed - start,
          perOperationMs: (completed - start) / batchSize,
          selectionDisposalMs: disposed - completed,
          checksums: receipts.map((r) => r.checksum),
        });
      }
      const diagnostics = workload.requests.map((request, ri) => {
        const start = performance.now();
        const profile = value(
          compact ? prepared.profileCompactQuery(request) : prepared.profileQuery(request),
        );
        const created = performance.now();
        const receipt = consume(profile.value, ri);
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
          extractionPlusGeometryMs: completed - created,
          queryPlusExtractionPlusConsumerMs: completed - start,
          checksum: receipt.checksum,
          outputBytes: receipt.outputBytes,
        };
      });
      const repeatedSelection = query(workload.requests[0]);
      accepted(consume(repeatedSelection, 0), 0); // establish lazy maps, explicitly outside repeated timing
      const repeatedExistingSelection = Array.from({ length: 8 }, () => {
        const start = performance.now();
        const receipt = consume(repeatedSelection, 0);
        const completed = performance.now();
        accepted(receipt, 0);
        return { extractionPlusGeometryMs: completed - start, checksum: receipt.checksum };
      });
      dispose(repeatedSelection);
      cells.push({
        kind: workload.kind,
        candidate,
        individual,
        batches,
        diagnostics,
        repeatedExistingSelection,
        copying: compact
          ? "16*(q+s)+8*p raw bytes written into reusable batches, then 32*(q+s+p) geometry-output bytes; fresh selection builds two scoped local maps on first nonempty pair extraction. No full row arrays or retained columns."
          : "32*(q+s+p) geometry-output bytes; row query already copied selected references; two temporary scoped endpoint maps. SO01 allocating control also allocates fresh output buffers inside primary timing.",
      });
    }
  const memoryBeforeDispose = process.memoryUsage();
  const kernelBytes = prepared.memoryBytes();
  const startDispose = performance.now();
  prepared.dispose();
  const preparedDisposalMs = performance.now() - startDispose;
  assert.deepEqual(measuredFiles(), manifest.files);
  write(destination, {
    backend,
    trial,
    manifestHash: sha(readFileSync(manifestFile)),
    importMs,
    moduleMs,
    preparationWallMs,
    preparation: prepared.metrics,
    workspaceAllocationMs,
    workspaceBytes,
    allocation,
    cells,
    sink,
    kernelBytes,
    preparedDisposalMs,
    memoryBeforeDispose,
    memoryAfterDispose: process.memoryUsage(),
    memoryPolicy:
      "No forced GC during latency trials. Raw observations include untimed expected outputs/output pool. Dedicated processes isolate retained selections/maps/outputs.",
  });
  console.log(JSON.stringify({ backend, trial, cells: cells.length, sink }));
} else if (args[0] === "--memory") {
  const [, destination, backend, candidate, order, manifestFile] = args;
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(
    measuredFiles(),
    manifest.files,
    "Measured code changed before coordinate memory",
  );
  assert.equal(typeof global.gc, "function");
  const api = await import("../dist/index.js");
  const { fixture, requests } = await import("../bench/fixture.mjs");
  const module =
    backend === "typescript"
      ? "typescript"
      : new WebAssembly.Module(readFileSync(join(root, "dist/kernel.wasm")));
  let input = fixture(manifest.protocol.features, manifest.protocol.fixtureSeed);
  const request = requests(input, "broad", 1, manifest.protocol.requestSeed)[0];
  let prepared = value(api.prepareFixture(input, module, manifest.protocol.preparationOptions));
  input = undefined;
  const kernelBytes = prepared.memoryBytes();
  const compact = candidate === "compact-batches-v1";
  let retained = [];
  let scratch;
  let buffers;
  let receipt;
  let counts;
  const points = [];
  const create = () =>
    value(compact ? prepared.selectCompact(request) : prepared.selectRegions(request));
  const consume = (selection) =>
    compact
      ? value(api.consumeCompactCoordinates(selection, scratch, buffers))
      : candidate === "row-reuse-v1"
        ? value(api.consumeRowCoordinatesInto(selection, buffers))
        : api.consumeCoordinates(selection);
  function observe(stage) {
    global.gc();
    global.gc();
    points.push({
      stage,
      retainedSelections: retained.length,
      outputBytes: receipt?.outputBytes ?? 0,
      workspaceBytes: scratch ? manifest.protocol.coordinateBatchCapacity * 40 : 0,
      preparedKernelBytes: prepared ? prepared.memoryBytes() : null,
      memory: process.memoryUsage(),
    });
  }
  observe("prepared-zero-selections");
  retained.push(create());
  counts = compact ? value(retained[0].counts()) : api.consumeCount(retained[0]);
  observe("one-selection-before-extraction-maps");
  scratch = compact ? workspace(manifest.protocol.coordinateBatchCapacity) : undefined;
  buffers =
    candidate === "row-control-v1"
      ? undefined
      : output(counts.queryFeatures, counts.subjectFeatures, counts.anchorPairs);
  receipt = consume(retained[0]);
  const checksum = receipt.checksum;
  observe("one-extracted-selection-plus-output-and-workspace");
  retained.push(create(), create(), create());
  for (const selection of retained) {
    receipt = consume(selection);
    assert.equal(receipt.checksum, checksum);
  }
  observe("four-extracted-selections-one-output-and-workspace");
  if (order === "prepared-first") {
    prepared.dispose();
    prepared = undefined;
    for (const selection of retained) {
      receipt = consume(selection);
      assert.equal(receipt.checksum, checksum);
    }
    observe("prepared-disposed-selections-live");
    if (compact) retained.forEach((s) => s.dispose());
    observe(compact ? "selections-disposed-output-live" : "immutable-rows-live-no-dispose");
    retained = [];
  } else {
    if (compact) retained.forEach((s) => s.dispose());
    observe(compact ? "selections-disposed-prepared-output-live" : "immutable-rows-prepared-live");
    retained = [];
    observe("selections-dropped-prepared-output-live");
    prepared.dispose();
    prepared = undefined;
  }
  assert.equal(receipt.checksum, checksum);
  observe("all-handles-dropped-output-live");
  buffers = undefined;
  scratch = undefined;
  receipt = undefined;
  observe("all-outputs-dropped");
  assert.deepEqual(measuredFiles(), manifest.files);
  write(destination, {
    backend,
    candidate,
    order,
    points,
    checksum,
    counts,
    kernelBytes,
    geometryOutputBytes: outputBytes(counts),
    rawBatchWrittenBytes: compact
      ? (counts.queryFeatures + counts.subjectFeatures) * 16 + counts.anchorPairs * 8
      : 0,
    compactOrdinalBytesPerSelection: compact
      ? 4 * (3 + counts.queryFeatures + counts.subjectFeatures + counts.anchorPairs)
      : 0,
    compactMapEntriesPerExtractedSelection:
      compact && counts.anchorPairs ? counts.queryFeatures + counts.subjectFeatures : 0,
    policy:
      "Separate process per backend/candidate/order, input dropped after preparation, two GC requests per point, same liveness roots. Compact pins whole immutable snapshot; two scoped maps persist after first nonempty pair batch and release with selection. Map/string/object bytes are engine-dependent and not equated with heap deltas. One final geometry output/workspace reused; no independent oracle retained. No peak-size/reclamation/OS-return guarantee.",
  });
  console.log(JSON.stringify({ backend, candidate, order, observations: points.length }));
} else {
  assert.equal(
    args[0],
    "--out",
    "Use flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/coordinates-smoke.mjs --out NEW_DIRECTORY",
  );
  const destination = resolve(args[1]);
  const verify = spawnSync("python3", ["scripts/acquire-baseline.py"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(verify.status, 0, verify.stderr || verify.stdout);
  const { fixture, requests, seed } = await import("../bench/fixture.mjs");
  const protocol = {
    id: "so-05-coordinate-smoke-v2",
    consumerProtocol: "completed-rows-v1",
    candidates: ["row-control-v1", "row-reuse-v1", "compact-batches-v1"],
    backends: ["typescript", "rust-wasm"],
    preparationOptions: { snapshotArrayBuilder: "control" },
    features: 10000,
    fixtureSeed: seed,
    requestSeed: seed + 1,
    kinds: ["sparse", "medium", "broad"],
    requestsPerKind: 8,
    warmupCalls: 4,
    batches: 2,
    batchSizes: { sparse: 16, medium: 16, broad: 4 },
    trials: 3,
    coordinateBatchCapacity: 64,
    selectionPolicy:
      "Fresh query plus demanded extraction and complete geometry/checksum per primary call; disposal separate. Fixed-batch receipts/selections retained to batch end; reused outputs overwritten sequentially, no byte comparisons until untimed preflight. Repeated existing selection after first consumption is separate, never a primary sample.",
    allocations:
      "Output buffers per request and one compact workspace allocated outside reused-buffer primary cells, timed separately; SO01 row-control retains its original allocation inside consumption. Row-reuse-v1 is a like-for-like reused-output baseline with output preflight/indexed stores, not a pure allocation-only causal estimate against SO01 per-stride set. Private first-extraction map creation remains inside fresh compact consumer timing.",
    order:
      "Candidate blocks rotate by trial; backend order reverses on odd trials. Three independent processes per backend, all cells in each; sequential under outer lock.",
    lock: "/data/tmp/opencode/synvista-so/measurement.lock (outer flock -x in retained command receipt)",
    scope:
      "Node/shared-host 10k smoke only, no final winner/amortization/browser/rendering/production claim. No columns/direct count, existing Wasm ordinal copy retained.",
  };
  const data = fixture(protocol.features, seed);
  const workloads = protocol.kinds.map((kind) => ({
    kind,
    requests: requests(data, kind, protocol.requestsPerKind, protocol.requestSeed),
  }));
  mkdirSync(destination, { recursive: false });
  function version(command, args) {
    const result = spawnSync(command, args, { cwd: root, encoding: "utf8" });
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
  const manifestFile = join(destination, "manifest.json");
  write(manifestFile, manifest);
  const commands = [];
  function run(args) {
    const result = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
    commands.push({
      command: [process.execPath, ...args],
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    });
    writeFileSync(join(destination, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
    assert.equal(result.status, 0, result.stderr || result.stdout);
    console.log(result.stdout.trim());
  }
  const trials = [];
  for (let trial = 0; trial < protocol.trials; trial++)
    for (const backend of trial % 2 ? [...protocol.backends].reverse() : protocol.backends) {
      const path = join(destination, `${backend}-${trial}.json`);
      run(["scripts/coordinates-smoke.mjs", "--trial", path, backend, String(trial), manifestFile]);
      trials.push(JSON.parse(readFileSync(path, "utf8")));
    }
  const memory = [];
  for (const backend of protocol.backends)
    for (const candidate of protocol.candidates)
      for (const order of ["prepared-first", "selection-first"]) {
        const path = join(destination, `memory-${backend}-${candidate}-${order}.json`);
        run([
          "--expose-gc",
          "scripts/coordinates-smoke.mjs",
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
  write(join(destination, "accepted.json"), {
    manifestHash: sha(readFileSync(manifestFile)),
    parity:
      "All exact preflight outputs and completed checksums match independent SO01 oracles, both backends.",
    trials: trials.length,
    memoryProcesses: memory.length,
    memory,
    summary: trials.map((trial) => ({
      backend: trial.backend,
      trial: trial.trial,
      preparationWallMs: trial.preparationWallMs,
      workspaceAllocationMs: trial.workspaceAllocationMs,
      cells: trial.cells.map((cell) => ({
        kind: cell.kind,
        candidate: cell.candidate,
        individualLatencyMs: statistics(
          cell.individual.map((s) => s.queryPlusExtractionPlusConsumerMs),
        ),
        batchAmortizedMs: statistics(cell.batches.map((s) => s.perOperationMs)),
        diagnosticCreationMs: statistics(cell.diagnostics.map((s) => s.creationWallMs)),
        diagnosticExtractionGeometryMs: statistics(
          cell.diagnostics.map((s) => s.extractionPlusGeometryMs),
        ),
        repeatedExistingSelectionMs: statistics(
          cell.repeatedExistingSelection.map((s) => s.extractionPlusGeometryMs),
        ),
      })),
    })),
  });
  console.log(
    JSON.stringify({
      accepted: true,
      trials: trials.length,
      memoryProcesses: memory.length,
      destination,
    }),
  );
}
