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
    ...["src", "dist", "contract", "rust", "bench", "scripts"].flatMap(files),
    "package.json",
    "Cargo.toml",
    "Cargo.lock",
    "generate-contract.py",
    "baseline.json",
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
const stats = (samples) => {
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
if (args[0] === "--trial" || args[0] === "--memory") {
  const [mode, output, backend, builder, trial, manifestPath] = args;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.deepEqual(measuredFiles(), manifest.files, "Measured code changed before trial");
  assert.equal(
    typeof global.gc,
    "function",
    "Use --expose-gc for identical explicit-GC observation policy",
  );
  const setupStart = performance.now();
  const api = await import("../dist/index.js");
  const imported = performance.now();
  const { fixture } = await import("../bench/fixture.mjs");
  const { oracle } = await import("../bench/oracle.mjs");
  const { expectedConsumers } = await import("../bench/consumer-oracle.mjs");
  const moduleStart = performance.now();
  const module =
    backend === "typescript"
      ? "typescript"
      : new WebAssembly.Module(readFileSync(join(root, "dist/kernel.wasm")));
  const moduleMs = performance.now() - moduleStart;
  const collect = () => {
    global.gc();
    global.gc();
  };
  const options = { snapshotArrayBuilder: builder };
  const common = {
    backend,
    builder,
    trial: Number(trial),
    candidate: manifest.protocol.candidates[builder],
    manifestHash: sha(readFileSync(manifestPath)),
    fixtureHash: manifest.fixtureHash,
    workloadHash: manifest.workloadHash,
    node: process.version,
    importMs: imported - setupStart,
    moduleMs,
  };
  if (mode === "--memory") {
    // Separate fresh process from timings: no oracle rows or receipt buffers can pin input.
    const observations = [];
    const observe = (stage, input, prepared, rows) => {
      collect();
      const usage = process.memoryUsage();
      // Read the passed roots after GC so each stated liveness point is genuine.
      if (input) assert.equal(input.features.length, manifest.protocol.features);
      const kernelBytes = prepared ? prepared.memoryBytes() : 0;
      observations.push({
        stage,
        inputLive: !!input,
        preparedLive: !!prepared,
        retainedRows: rows?.length ?? 0,
        kernelBytes,
        usage,
      });
    };
    observe("module-only");
    let data = fixture(manifest.protocol.features, manifest.protocol.fixtureSeed);
    assert.equal(jsonHash(data), manifest.fixtureHash);
    observe("input-only", data);
    let prepared = value(api.prepareFixture(data, module, options));
    const kernelBytes = prepared.memoryBytes();
    observe("input-and-prepared-zero-rows", data, prepared);
    let rows = [];
    const workload = manifest.workloads.find((workload) => workload.kind === "broad");
    const retained = [];
    const retain = (index) => {
      const selection = value(prepared.selectRegions(workload.requests[index]));
      const receipt = api.consumeFullRows(selection);
      assert.equal(
        receipt.checksum,
        manifest.outputs.find((output) => output.kind === "broad").requests[index].checksums[
          "full-rows"
        ],
      );
      retained.push({ references: receipt.consumedRows, checksum: receipt.checksum });
      rows.push(selection);
    };
    retain(0);
    observe("input-prepared-one-row-result", data, prepared, rows);
    for (let index = 1; index < manifest.protocol.retainedRows; index++) retain(index);
    observe("input-prepared-several-row-results", data, prepared, rows);
    data = undefined;
    observe("input-released-prepared-and-rows", data, prepared, rows);
    prepared.dispose();
    rows.forEach((selection, index) =>
      assert.equal(api.consumeFullRows(selection).checksum, retained[index].checksum),
    );
    observe("prepared-disposed-rows-retained", data, undefined, rows);
    rows = undefined;
    prepared = undefined;
    observe("input-prepared-rows-released");
    assert.deepEqual(
      measuredFiles(),
      manifest.files,
      "Measured code changed during memory observation",
    );
    write(output, {
      ...common,
      observations,
      retained,
      kernelBytes,
      policy: manifest.protocol.memoryPolicy,
    });
  } else {
    const data = fixture(manifest.protocol.features, manifest.protocol.fixtureSeed);
    assert.equal(jsonHash(data), manifest.fixtureHash);
    const expected = manifest.workloads.map((workload) =>
      workload.requests.map((request) => expectedConsumers(oracle(data, request))),
    );
    collect();
    const prepStart = performance.now();
    const prepared = value(api.prepareFixture(data, module, options));
    const preparationWallMs = performance.now() - prepStart;
    const consumers = {
      count: api.consumeCount,
      inspect: api.consumeInspection,
      coordinates: api.consumeCoordinates,
      "full-rows": api.consumeFullRows,
    };
    for (const [wi, workload] of manifest.workloads.entries())
      for (const [ri, request] of workload.requests.entries()) {
        const selection = value(prepared.selectRegions(request));
        assert.deepEqual(selection, oracle(data, request));
        assert.equal(jsonHash(selection), manifest.outputs[wi].requests[ri].rowsHash);
        for (const [task, consume] of Object.entries(consumers))
          assert.deepEqual(consume(selection), expected[wi][ri][task]);
      }
    let sink = 0;
    const cells = [];
    for (const [wi, workload] of manifest.workloads.entries())
      for (const [task, consume] of Object.entries(consumers)) {
        const operation = (ri) => consume(value(prepared.selectRegions(workload.requests[ri])));
        const accept = (receipt, ri) => {
          assert.equal(receipt.checksum, expected[wi][ri][task].checksum);
          sink = (sink + receipt.checksum) >>> 0;
        };
        for (let i = 0; i < manifest.protocol.warmupCalls; i++)
          accept(operation(i % workload.requests.length), i % workload.requests.length);
        const individual = workload.requests.map((request, ri) => {
          const start = performance.now();
          const receipt = operation(ri);
          const elapsedMs = performance.now() - start;
          accept(receipt, ri);
          return { request: ri, elapsedMs, checksum: receipt.checksum };
        });
        const batches = [];
        const batchSize = manifest.protocol.batchSizes[workload.kind];
        for (let batch = 0; batch < manifest.protocol.batches; batch++) {
          const receipts = [];
          const start = performance.now();
          for (let i = 0; i < batchSize; i++)
            receipts.push(operation(i % workload.requests.length));
          const elapsedMs = performance.now() - start;
          receipts.forEach((receipt, i) => accept(receipt, i % workload.requests.length));
          batches.push({
            operations: batchSize,
            elapsedMs,
            perOperationMs: elapsedMs / batchSize,
            checksums: receipts.map((receipt) => receipt.checksum),
          });
        }
        const diagnostics = workload.requests.map((request, ri) => {
          const start = performance.now();
          const profiled = value(prepared.profileQuery(request));
          const queried = performance.now();
          const receipt = consume(profiled.value);
          const done = performance.now();
          accept(receipt, ri);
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
        cells.push({ task, kind: workload.kind, individual, batches, diagnostics });
      }
    const kernelBytes = prepared.memoryBytes();
    const disposalStart = performance.now();
    prepared.dispose();
    const disposalMs = performance.now() - disposalStart;
    assert.deepEqual(measuredFiles(), manifest.files, "Measured code changed during timed trial");
    write(output, {
      ...common,
      preparationWallMs,
      preparation: prepared.metrics,
      cells,
      sink,
      kernelBytes,
      disposalMs,
      liveness: manifest.protocol.timingLiveness,
    });
  }
  console.log(JSON.stringify({ mode, backend, builder, trial, accepted: true }));
} else {
  assert.equal(
    args[0],
    "--out",
    "Usage: flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/snapshot-smoke.mjs --out NEW_DIRECTORY",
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
    candidates: {
      control: "snapshot-control-row-control-v1",
      dense: "snapshot-dense-row-control-v1",
    },
    snapshotAxis:
      "Accepted-array population only; control immutable row builder, original kernels, no compact selections or numeric columns.",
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
    retainedRows: 3,
    order:
      "Alternate backend order each trial; reverse candidate order by backend/trial parity. All processes sequential under outer exclusive measurement.lock.",
    timingLiveness:
      "Original input and independent expected rows/consumer receipts remain live in both builders; two explicit GC calls before first measured preparation; fresh selectRegions+completed task; no timed parity/hash serialization or cached selections.",
    memoryPolicy:
      "Separate fresh --expose-gc processes per backend/builder/trial; two GC calls before each observation; same original input/snapshot/0,1,3 frozen broad row-result liveness, then input release, prepared disposal with rows retained, all release. No oracle rows or coordinate buffers retained. Kernel bytes (TS estimate/Wasm committed capacity) separate from JS heap/RSS. Not peak memory, reclamation guarantee, compact-retention or whole-snapshot pinning proof.",
    scope:
      "Shared-host small Node smoke only; sparse/medium coincide at 10k. No browser/final matrix, speedup, representative biology, amortization, or peak-memory acceptance.",
  };
  const data = fixture(protocol.features, protocol.fixtureSeed);
  const workloads = protocol.kinds.map((kind) => ({
    kind,
    requests: requests(data, kind, protocol.requestsPerKind, protocol.requestSeed),
  }));
  const outputs = workloads.map((workload) => ({
    kind: workload.kind,
    requests: workload.requests.map((request) => {
      const rows = oracle(data, request);
      const receipts = expectedConsumers(rows);
      return {
        rowsHash: jsonHash(rows),
        receiptsHash: jsonHash(receipts),
        checksums: Object.fromEntries(
          Object.entries(receipts).map(([task, receipt]) => [task, receipt.checksum]),
        ),
      };
    }),
  }));
  const version = (command, arguments_) => {
    const result = spawnSync(command, arguments_, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  mkdirSync(output, { recursive: false });
  const manifest = {
    protocol,
    workloads,
    outputs,
    files: measuredFiles(),
    fixtureHash: jsonHash(data),
    workloadHash: jsonHash(workloads),
    outputHash: jsonHash(outputs),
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
  const manifestPath = join(output, "manifest.json");
  write(manifestPath, manifest);
  const commands = [];
  const results = [];
  const memory = [];
  for (let trial = 0; trial < protocol.trials; trial++)
    for (const [bi, backend] of (trial % 2
      ? ["rust-wasm", "typescript"]
      : ["typescript", "rust-wasm"]
    ).entries())
      for (const builder of (trial + bi) % 2 ? ["dense", "control"] : ["control", "dense"])
        for (const mode of ["--trial", "--memory"]) {
          const path = join(
            output,
            `${backend}-${builder}-${trial}${mode === "--memory" ? "-memory" : ""}.json`,
          );
          const command = [
            process.execPath,
            "--expose-gc",
            "scripts/snapshot-smoke.mjs",
            mode,
            path,
            backend,
            builder,
            String(trial),
            manifestPath,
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
          (mode === "--trial" ? results : memory).push(JSON.parse(readFileSync(path, "utf8")));
          console.log(result.stdout.trim());
        }
  assert.deepEqual(measuredFiles(), manifest.files);
  assert.equal(new Set(results.map((trial) => trial.sink)).size, 1);
  write(join(output, "accepted.json"), {
    manifestHash: sha(readFileSync(manifestPath)),
    fixtureHash: manifest.fixtureHash,
    workloadHash: manifest.workloadHash,
    outputHash: manifest.outputHash,
    parity:
      "Every complete preflight output equals independent oracle; every timed/diagnostic checksum matched. Source/artifact hashes unchanged.",
    timedTrials: results.length,
    memoryTrials: memory.length,
    summary: results.map((trial) => ({
      backend: trial.backend,
      builder: trial.builder,
      trial: trial.trial,
      preparationWallMs: trial.preparationWallMs,
      preparation: trial.preparation,
      cells: trial.cells.map((cell) => ({
        kind: cell.kind,
        task: cell.task,
        individualLatencyMs: stats(cell.individual.map((sample) => sample.elapsedMs)),
        batchAmortizedMs: stats(cell.batches.map((sample) => sample.perOperationMs)),
        diagnosticQueryPlusConsumerMs: stats(
          cell.diagnostics.map((sample) => sample.queryPlusConsumerMs),
        ),
      })),
    })),
    memory: memory.map((trial) => ({
      backend: trial.backend,
      builder: trial.builder,
      trial: trial.trial,
      kernelBytes: trial.kernelBytes,
      observations: trial.observations,
    })),
    limits: [
      protocol.scope,
      "Diagnostic phase medians are not additive; batch-amortized p95 is not individual latency p95.",
      protocol.memoryPolicy,
    ],
  });
  console.log(
    JSON.stringify({
      accepted: true,
      timedTrials: results.length,
      memoryTrials: memory.length,
      output,
    }),
  );
}
