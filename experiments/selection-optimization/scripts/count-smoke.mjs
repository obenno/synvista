import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const jsonHash = (value) => sha(JSON.stringify(value));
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
    "target/release/native-bench",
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
const consumeCompact = (api, selection) => value(api.consumeCompactCount(selection));
const disposeCompact = (selection) => selection.dispose();
const noDispose = () => {};
function routes(api, prepared, candidate) {
  if (candidate === "row-count-v1")
    return {
      query: (request) => value(prepared.selectRegions(request)),
      consume: api.consumeCount,
      dispose: noDispose,
      profile: (request) => value(prepared.profileQuery(request)),
    };
  if (candidate === "compact-count-v1")
    return {
      query: (request) => value(prepared.selectCompact(request)),
      consume: consumeCompact.bind(undefined, api),
      dispose: disposeCompact,
      profile: (request) => value(prepared.profileCompactQuery(request)),
    };
  assert.equal(candidate, "direct-count-v1");
  return {
    query: (request) => value(prepared.countRegions(request)),
    consume: api.consumeDirectCount,
    dispose: noDispose,
    profile: (request) => value(prepared.profileCountQuery(request)),
  };
}
const args = process.argv.slice(2);
if (args[0] === "--trial") {
  const [, output, backend, trialText, manifestFile] = args;
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(
    measuredFiles(),
    manifest.files,
    "Measured implementation changed before count trial",
  );
  const trial = Number(trialText);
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
  const expected = workloads.map((w) =>
    w.requests.map((r) => expectedConsumers(oracle(data, r)).count),
  );
  assert.equal(jsonHash(expected), manifest.outputHash);
  const prepStart = performance.now();
  const prepared = value(api.prepareFixture(data, module, manifest.protocol.preparationOptions));
  const preparationWallMs = performance.now() - prepStart;
  // Exact independent preflight outside all timing; count kernels cannot certify themselves.
  for (const [wi, workload] of workloads.entries())
    for (const [ri, request] of workload.requests.entries()) {
      const expectedRows = oracle(data, request);
      const rows = value(prepared.selectRegions(request));
      const compact = value(prepared.selectCompact(request));
      try {
        assert.deepEqual(rows, expectedRows);
        assert.deepEqual(value(compact.materialize()), expectedRows);
        assert.deepEqual(api.consumeCount(rows), expected[wi][ri]);
        assert.deepEqual(value(api.consumeCompactCount(compact)), expected[wi][ri]);
        assert.deepEqual(
          api.consumeDirectCount(value(prepared.countRegions(request))),
          expected[wi][ri],
        );
      } finally {
        compact.dispose();
      }
    }
  const candidates = manifest.protocol.candidates;
  const shift = (trial + manifest.protocol.backends.indexOf(backend)) % candidates.length;
  const order = [...candidates.slice(shift), ...candidates.slice(0, shift)];
  const cells = [];
  let sink = 0;
  for (const [wi, workload] of workloads.entries())
    for (const candidate of order) {
      const route = routes(api, prepared, candidate);
      function accepted(receipt, ri) {
        assert.deepEqual(receipt, expected[wi][ri]);
        sink = (sink + receipt.checksum) >>> 0;
      }
      for (let i = 0; i < manifest.protocol.warmupCalls; i++) {
        const ri = i % workload.requests.length;
        const selection = route.query(workload.requests[ri]);
        accepted(route.consume(selection), ri);
        route.dispose(selection);
      }
      const individual = workload.requests.map((request, ri) => {
        const start = performance.now();
        const selection = route.query(request);
        const receipt = route.consume(selection);
        const completed = performance.now();
        route.dispose(selection);
        const disposed = performance.now();
        accepted(receipt, ri);
        return {
          request: ri,
          queryPlusConsumerMs: completed - start,
          selectionDisposalMs: disposed - completed,
          ...receipt,
        };
      });
      const batches = [];
      const batchSize = manifest.protocol.batchSizes[workload.kind];
      for (let batch = 0; batch < manifest.protocol.batches; batch++) {
        const selections = [];
        const receipts = [];
        const start = performance.now();
        for (let i = 0; i < batchSize; i++) {
          const selection = route.query(workload.requests[i % workload.requests.length]);
          selections.push(selection);
          receipts.push(route.consume(selection));
        }
        const completed = performance.now();
        selections.forEach(route.dispose);
        const disposed = performance.now();
        receipts.forEach((receipt, i) => accepted(receipt, i % workload.requests.length));
        batches.push({
          operations: batchSize,
          elapsedMs: completed - start,
          perOperationMs: (completed - start) / batchSize,
          selectionDisposalMs: disposed - completed,
          receipts,
        });
      }
      const diagnostics = workload.requests.map((request, ri) => {
        const start = performance.now();
        const profile = route.profile(request);
        const created = performance.now();
        const receipt = route.consume(profile.value);
        const completed = performance.now();
        route.dispose(profile.value);
        accepted(receipt, ri);
        return {
          request: ri,
          requestMs: profile.requestMs,
          computeMs: profile.computeMs ?? null,
          ordinalCopyMs: profile.copyMs ?? null,
          directCountIncludingScalarReadMs: profile.countMs ?? null,
          directResultMs: profile.resultMs ?? null,
          rowMaterializeMs: profile.materializeMs ?? null,
          compactHandleMs: profile.compactMs ?? null,
          creationWallMs: created - start,
          completedConsumerMs: completed - created,
          queryPlusConsumerMs: completed - start,
          ...receipt,
        };
      });
      cells.push({
        kind: workload.kind,
        task: "count",
        candidate,
        individual,
        batches,
        diagnostics,
      });
    }
  const memoryBeforeDispose = process.memoryUsage();
  const kernelBytes = prepared.memoryBytes();
  const disposeStart = performance.now();
  prepared.dispose();
  const preparedDisposalMs = performance.now() - disposeStart;
  assert.equal(prepared.countRegions(workloads[0].requests[0]).ok, false);
  assert.deepEqual(measuredFiles(), manifest.files);
  write(output, {
    backend,
    trial,
    manifestHash: sha(readFileSync(manifestFile)),
    order,
    importMs,
    moduleMs,
    preparationWallMs,
    preparation: prepared.metrics,
    kernelBytes,
    preparedDisposalMs,
    memoryBeforeDispose,
    memoryAfterDispose: process.memoryUsage(),
    cells,
    sink,
    memoryPolicy: "No forced GC in latency trial; separate memory processes below.",
  });
  console.log(JSON.stringify({ backend, trial, cells: cells.length, sink }));
} else if (args[0] === "--memory") {
  const [, output, backend, candidate, order, manifestFile] = args;
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(
    measuredFiles(),
    manifest.files,
    "Measured implementation changed before count memory",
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
  let route = routes(api, prepared, candidate);
  const kernelBytes = prepared.memoryBytes();
  let retained = [];
  const points = [];
  const checksum = () => retained.map((s) => route.consume(s).checksum);
  function observe(stage, readable = true) {
    global.gc();
    global.gc();
    points.push({
      stage,
      retainedResults: retained.length,
      preparedKernelBytes: prepared ? prepared.memoryBytes() : null,
      memory: process.memoryUsage(),
    });
    if (readable) checksum().forEach((sum) => assert.equal(sum, expected.checksum));
  }
  // Empty roots at this stage; no oracle/full rows remain hidden in this process.
  let expected;
  observe("prepared-zero-results");
  retained.push(route.query(request));
  expected = route.consume(retained[0]);
  observe("one-retained-result");
  retained.push(route.query(request), route.query(request), route.query(request));
  observe("four-retained-results");
  for (let i = 0; i < 32; i++) {
    const next = route.query(request);
    assert.deepEqual(route.consume(next), expected);
    route.dispose(next);
  }
  observe("four-retained-after-32-fresh-queries");
  const ordinalTransition = [];
  if (candidate === "direct-count-v1") {
    let compact = value(prepared.selectCompact(request));
    assert.deepEqual(value(api.consumeCompactCount(compact)), expected);
    compact.dispose();
    compact = undefined;
    global.gc();
    global.gc();
    ordinalTransition.push({
      stage: "prior-ordinal-output-selection-released",
      memory: process.memoryUsage(),
      kernelBytes: prepared.memoryBytes(),
    });
    assert.deepEqual(api.consumeDirectCount(value(prepared.countRegions(request))), expected);
    global.gc();
    global.gc();
    ordinalTransition.push({
      stage: "count-dropped-prior-rust-output-capacity-does-not-shrink",
      memory: process.memoryUsage(),
      kernelBytes: prepared.memoryBytes(),
    });
  }
  if (order === "prepared-first") {
    prepared.dispose();
    prepared = undefined;
    // routes closes over prepared handle; drop it so scalar results cannot pin it.
    route = { consume: route.consume, dispose: route.dispose };
    observe("prepared-disposed-four-results-live");
    retained.forEach(route.dispose);
    observe(
      candidate === "compact-count-v1"
        ? "selections-disposed-handles-retained"
        : "immutable-results-retained-no-dispose",
      candidate !== "compact-count-v1",
    );
    retained = [];
    observe("all-handles-dropped");
  } else {
    retained.forEach(route.dispose);
    observe(
      candidate === "compact-count-v1"
        ? "selections-disposed-prepared-live"
        : "immutable-results-retained-prepared-live",
      candidate !== "compact-count-v1",
    );
    retained = [];
    observe("results-dropped-prepared-live");
    prepared.dispose();
    prepared = undefined;
    route = undefined;
    observe("all-handles-dropped", false);
  }
  assert.deepEqual(measuredFiles(), manifest.files);
  const n = expected.queryFeatures + expected.subjectFeatures + expected.anchorPairs;
  write(output, {
    backend,
    candidate,
    order,
    kernelBytes,
    expected,
    points,
    ordinalTransition,
    ordinalPayloadBytesPerResult: candidate === "compact-count-v1" ? 4 * (3 + n) : 0,
    directNumericResultPayloadBytes: candidate === "direct-count-v1" ? 12 : 0,
    rowReferencesPerResult: candidate === "row-count-v1" ? n : 0,
    byteAccounting:
      "Logical payload only, not heap allocations: compact owns 4(3+Q+S+P) ordinal bytes and pins whole snapshot; rows retain three reference arrays. Direct result has three numbers plus identity/mode scalar properties; 12 bytes describes fixed3count ABI counters, not JS object size. Existing O(N) marks/trees/CSR shared. TS kernelBytes is an estimate; Wasm kernelBytes is committed nonshrinking capacity, not live Rust payload.",
    policy:
      "Separate fresh --expose-gc process per backend/candidate/disposal order, identical input drop and two GC requests per observation. Retained results read after GC while live. No oracle rows, full compact materialization or consumer output buffers. Direct-only ordinal transition is separately labeled. Not exact live allocation/peak/reclamation/OS-return proof.",
  });
  console.log(JSON.stringify({ backend, candidate, order, points: points.length }));
} else {
  assert.equal(
    args[0],
    "--out",
    "Run under flock -x /data/tmp/opencode/synvista-so/measurement.lock with --out NEW_DIRECTORY",
  );
  const output = resolve(args[1]);
  const verify = spawnSync("python3", ["scripts/acquire-baseline.py"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(verify.status, 0, verify.stderr || verify.stdout);
  const { fixture, requests, seed } = await import("../bench/fixture.mjs");
  const { oracle } = await import("../bench/oracle.mjs");
  const { expectedConsumers } = await import("../bench/consumer-oracle.mjs");
  const protocol = {
    id: "so-06-direct-count-smoke-v1",
    consumerProtocol: "completed-rows-v1",
    candidates: ["row-count-v1", "compact-count-v1", "direct-count-v1"],
    backends: ["typescript", "rust-wasm"],
    preparationOptions: { snapshotArrayBuilder: "control", resultArrayBuilder: "control" },
    features: 10000,
    fixtureSeed: seed,
    requestSeed: seed + 1,
    kinds: ["sparse", "medium", "broad"],
    tasks: ["count"],
    requestsPerKind: 8,
    warmupCalls: 4,
    batches: 2,
    batchSizes: { sparse: 16, medium: 16, broad: 4 },
    trials: 3,
    selectionPolicy:
      "Fresh query plus same three totals and FNV checksum every sample. Disposal separate. Batches retain results and receipts until batch end; no cached/repeated-selection primary samples.",
    order:
      "Backend process order alternates; three-candidate cyclic start shifts by trial plus stable backend index, every candidate starts once within each backend. Sequential outer locked execution.",
    lock: "/data/tmp/opencode/synvista-so/measurement.lock (outer flock -x, command retained)",
    scope:
      "Small shared-host Node smoke; no constant-time, general speedup, amortization, browser, 100k/1m, final-matrix, biological, rendering or production acceptance.",
  };
  const data = fixture(protocol.features, seed);
  const workloads = protocol.kinds.map((kind) => ({
    kind,
    requests: requests(data, kind, protocol.requestsPerKind, protocol.requestSeed),
  }));
  const expected = workloads.map((w) =>
    w.requests.map((r) => expectedConsumers(oracle(data, r)).count),
  );
  function version(command, args) {
    const result = spawnSync(command, args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout.trim();
  }
  mkdirSync(output, { recursive: false });
  const manifest = {
    protocol,
    files: measuredFiles(),
    sourceHead: version("git", ["rev-parse", "HEAD"]),
    fixtureHash: jsonHash(data),
    workloadHash: jsonHash(workloads),
    outputHash: jsonHash(expected),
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
      cpus: cpus().map((c) => c.model),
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
  function run(args) {
    const result = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
    commands.push({
      command: [process.execPath, ...args],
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
      run(["scripts/count-smoke.mjs", "--trial", path, backend, String(trial), manifestFile]);
      trials.push(JSON.parse(readFileSync(path, "utf8")));
    }
  const memory = [];
  for (const backend of protocol.backends)
    for (const candidate of protocol.candidates)
      for (const order of ["prepared-first", "selection-first"]) {
        const path = join(output, `memory-${backend}-${candidate}-${order}.json`);
        run([
          "--expose-gc",
          "scripts/count-smoke.mjs",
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
      "Exact independent preflight and all row/compact/direct completed totals/checksums match.",
    trials: trials.length,
    memoryProcesses: memory.length,
    memory,
    summary: trials.map((t) => ({
      backend: t.backend,
      trial: t.trial,
      preparationWallMs: t.preparationWallMs,
      cells: t.cells.map((c) => ({
        kind: c.kind,
        candidate: c.candidate,
        individualLatencyMs: statistics(c.individual.map((s) => s.queryPlusConsumerMs)),
        batchAmortizedMs: statistics(c.batches.map((s) => s.perOperationMs)),
        diagnosticCreationMs: statistics(c.diagnostics.map((s) => s.creationWallMs)),
        diagnosticConsumerMs: statistics(c.diagnostics.map((s) => s.completedConsumerMs)),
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
