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
function write(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
}
const args = process.argv.slice(2);
if (args[0] === "--trial") {
  const [, output, backend, trial, manifestFile] = args;
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(measuredFiles(), manifest.files, "Measured implementation changed before trial");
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
  const consumers = {
    count: api.consumeCount,
    inspect: api.consumeInspection,
    coordinates: api.consumeCoordinates,
    "full-rows": api.consumeFullRows,
  };
  const expected = workloads.map((workload) =>
    workload.requests.map((request) => expectedConsumers(oracle(data, request))),
  );
  const prepStart = performance.now();
  const prepared = value(api.prepareFixture(data, module));
  const preparationWallMs = performance.now() - prepStart;
  // Exact outputs before any warm-up or measurement. A failure prevents accepted output.
  for (const [wi, workload] of workloads.entries())
    for (const [ri, request] of workload.requests.entries()) {
      const selection = value(prepared.selectRegions(request));
      assert.deepEqual(selection, oracle(data, request));
      for (const [task, consume] of Object.entries(consumers))
        assert.deepEqual(consume(selection), expected[wi][ri][task]);
    }
  let sink = 0;
  const cells = [];
  for (const [wi, workload] of workloads.entries())
    for (const [task, consume] of Object.entries(consumers)) {
      function operation(ri) {
        return consume(value(prepared.selectRegions(workload.requests[ri])));
      }
      function accepted(receipt, ri) {
        assert.equal(receipt.checksum, expected[wi][ri][task].checksum);
        sink = (sink + receipt.checksum) >>> 0;
      }
      for (let i = 0; i < manifest.protocol.warmupCalls; i++)
        accepted(operation(i % workload.requests.length), i % workload.requests.length);
      const individual = workload.requests.map((request, ri) => {
        const start = performance.now();
        const receipt = operation(ri);
        const elapsedMs = performance.now() - start;
        accepted(receipt, ri);
        return { request: ri, elapsedMs, checksum: receipt.checksum };
      });
      const batchSize = manifest.protocol.batchSizes[workload.kind];
      const batches = [];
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
      // Separate instrumented pass. Phase medians are not assumed additive.
      const diagnostics = workload.requests.map((request, ri) => {
        const start = performance.now();
        const profiled = value(prepared.profileQuery(request));
        const queried = performance.now();
        const receipt = consume(profiled.value);
        const done = performance.now();
        accepted(receipt, ri);
        return {
          request: ri,
          requestMs: profiled.requestMs,
          computeMs: profiled.computeMs,
          ordinalCopyMs: profiled.copyMs,
          materializeMs: profiled.materializeMs,
          queryWallMs: queried - start,
          consumerMs: done - queried,
          queryPlusConsumerMs: done - start,
          checksum: receipt.checksum,
          returnedReferences: expected[wi][ri]["full-rows"].consumedRows,
          outputBytes: task === "coordinates" ? receipt.outputBytes : null,
        };
      });
      cells.push({ kind: workload.kind, task, individual, batches, diagnostics });
    }
  const memoryBeforeDispose = process.memoryUsage();
  const kernelBytes = prepared.memoryBytes();
  const disposalStart = performance.now();
  prepared.dispose();
  const disposalMs = performance.now() - disposalStart;
  assert.equal(prepared.selectRegions(workloads[0].requests[0]).ok, false);
  assert.deepEqual(measuredFiles(), manifest.files, "Measured implementation changed during trial");
  write(output, {
    candidate: manifest.protocol.candidate,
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
    memoryBeforeDispose,
    memoryAfterDispose: process.memoryUsage(),
    memoryPolicy:
      "No forced GC; observations only, not retained-selection or peak-memory comparison.",
  });
  console.log(JSON.stringify({ backend, trial, cells: cells.length, sink }));
} else {
  assert.equal(args[0], "--out", "Usage: node scripts/smoke.mjs --out NEW_EVIDENCE_DIRECTORY");
  const output = resolve(args[1]);
  const verify = spawnSync("python3", ["scripts/acquire-baseline.py"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(verify.status, 0, verify.stderr || verify.stdout);
  const { fixture, requests, seed } = await import("../bench/fixture.mjs");
  const protocol = {
    candidate: "row-control-v1",
    consumerProtocol: "completed-rows-v1",
    features: 10000,
    fixtureSeed: seed,
    requestSeed: seed + 1,
    kinds: ["sparse", "medium", "broad"],
    tasks: ["count", "inspect", "coordinates", "full-rows"],
    requestsPerKind: 8,
    warmupCalls: 4,
    batches: 2,
    batchSizes: { sparse: 16, medium: 16, broad: 4 },
    trials: 3,
    selectionPolicy:
      "Fresh selectRegions call and completed consumer per operation; no cached/repeated-selection primary scenario.",
    timingPolicy:
      "Individual elapsed samples and fixed-batch amortized throughput retained separately; batch p95 is not individual p95.",
    scope:
      "Small Node/shared-machine smoke only; no final matrix, speedup, rendering, peak-memory, or hardware acceptance claim.",
  };
  const data = fixture(protocol.features, seed);
  const workloads = protocol.kinds.map((kind) => ({
    kind,
    requests: requests(data, kind, protocol.requestsPerKind, protocol.requestSeed),
  }));
  const version = (command, arguments_) => {
    const result = spawnSync(command, arguments_, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  mkdirSync(output, { recursive: false });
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
  const manifestFile = join(output, "manifest.json");
  write(manifestFile, manifest);
  const commands = [];
  const paths = [];
  for (let trial = 0; trial < protocol.trials; trial++)
    for (const backend of trial % 2 ? ["rust-wasm", "typescript"] : ["typescript", "rust-wasm"]) {
      const path = join(output, `${backend}-${trial}.json`);
      const command = [
        process.execPath,
        "scripts/smoke.mjs",
        "--trial",
        path,
        backend,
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
      writeFileSync(join(output, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
      assert.equal(result.status, 0, result.stderr || result.stdout);
      paths.push(path);
      console.log(result.stdout.trim());
    }
  assert.deepEqual(measuredFiles(), manifest.files);
  const stats = (samples) => {
    const ordered = [...samples].sort((a, b) => a - b);
    return {
      min: ordered[0],
      median: ordered[Math.floor(ordered.length / 2)],
      p95: ordered[Math.ceil(ordered.length * 0.95) - 1],
      max: ordered.at(-1),
      samples: ordered.length,
    };
  };
  const results = paths.map((path) => JSON.parse(readFileSync(path, "utf8")));
  const summary = results.map((trial) => ({
    backend: trial.backend,
    trial: trial.trial,
    preparationWallMs: trial.preparationWallMs,
    cells: trial.cells.map((cell) => ({
      kind: cell.kind,
      task: cell.task,
      individualLatencyMs: stats(cell.individual.map((sample) => sample.elapsedMs)),
      batchAmortizedMs: stats(cell.batches.map((sample) => sample.perOperationMs)),
      diagnosticQueryPlusConsumerMs: stats(
        cell.diagnostics.map((sample) => sample.queryPlusConsumerMs),
      ),
    })),
  }));
  write(join(output, "accepted.json"), {
    manifestHash: sha(readFileSync(manifestFile)),
    parity:
      "Exact preflight outputs plus every measured checksum matched independent oracle outputs.",
    trials: results.length,
    summary,
  });
  console.log(JSON.stringify({ accepted: true, trials: results.length, output }));
}
