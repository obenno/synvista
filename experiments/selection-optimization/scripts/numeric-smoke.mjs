import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cpus, platform, release, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const jsonHash = (data) => sha(JSON.stringify(data));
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
const stats = (samples) => {
  const a = [...samples].sort((a, b) => a - b);
  return {
    min: a[0],
    median: a[Math.floor(a.length / 2)],
    p95: a[Math.ceil(a.length * 0.95) - 1],
    max: a.at(-1),
    samples: a.length,
  };
};
const output = (q, s, p) => ({
  query: new Float64Array(q * 4),
  subject: new Float64Array(s * 4),
  pairEndpoints: new Uint32Array(p * 2),
  pairGeometry: new Float64Array(p * 3),
});
const workspace = (capacity) => ({
  query: new Float64Array(capacity * 2),
  subject: new Float64Array(capacity * 2),
  pairEndpoints: new Uint32Array(capacity * 2),
});
const args = process.argv.slice(2);
async function installed(manifest, backend) {
  const { consumer, members } = manifest.artifact;
  assert.equal(
    sha(readFileSync(join(consumer, "measurement-import.mjs"))),
    manifest.artifact.measurementImportSha256,
  );
  const path = join(consumer, "node_modules/@synvista-experiment/selection-optimization");
  assert.equal(lstatSync(path).isSymbolicLink(), false);
  for (const file of members)
    assert.equal(
      sha(readFileSync(join(path, file.path))),
      file.sha256,
      `Installed ${file.path} changed`,
    );
  const startImport = performance.now();
  const {
    api,
    entry: resolved,
    wasm,
  } = await import(pathToFileURL(join(consumer, "measurement-import.mjs")));
  const importMs = performance.now() - startImport;
  const startModule = performance.now();
  const module =
    backend === "typescript" ? "typescript" : new WebAssembly.Module(readFileSync(new URL(wasm)));
  return { api, module, importMs, moduleMs: performance.now() - startModule, resolved };
}

if (["--trial", "--memory", "--gather"].includes(args[0])) {
  const [mode, destination, backend, numericSource, scenario, manifestFile] = args;
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(
    measuredFiles(),
    manifest.files,
    "Measured code changed before numeric workload",
  );
  const loaded = await installed(manifest, backend);
  const { api, module } = loaded;
  const { fixture, requests } = await import("../bench/fixture.mjs");
  const options = { ...manifest.protocol.preparationOptions, numericSource };
  let input = fixture(manifest.protocol.features, manifest.protocol.fixtureSeed);
  assert.equal(jsonHash(input), manifest.fixtureHash);
  const workloads = manifest.protocol.kinds.map((kind) => ({
    kind,
    requests: requests(
      input,
      kind,
      manifest.protocol.requestsPerKind,
      manifest.protocol.requestSeed,
    ),
  }));
  assert.equal(jsonHash(workloads), manifest.workloadHash);
  const prepStart = performance.now();
  let prepared = value(api.prepareFixture(input, module, options));
  const preparationWallMs = performance.now() - prepStart;
  const preparation = prepared.metrics;
  const kernelBytes = prepared.memoryBytes();
  assert.equal(preparation.numericSource, numericSource);
  assert.equal(
    preparation.consumerColumnBytes,
    numericSource === "columns" ? input.features.length * 16 + input.anchorPairs.length * 8 : 0,
  );
  assert.equal(preparation.consumerColumnReusedBytes, 0);
  const fixtureCounts = { features: input.features.length, pairs: input.anchorPairs.length };
  let result;
  if (mode === "--trial") {
    const { oracle } = await import("../bench/oracle.mjs");
    const { expectedConsumers } = await import("../bench/consumer-oracle.mjs");
    const expected = workloads.map((w) =>
      w.requests.map((r) => expectedConsumers(oracle(input, r))),
    );
    const allocation = [];
    const scratchStart = performance.now();
    const scratch = workspace(manifest.protocol.coordinateBatchCapacity);
    const workspaceAllocationMs = performance.now() - scratchStart;
    const outputs = expected.map((rows, wi) =>
      rows.map((e, ri) => {
        const start = performance.now();
        const buffers = output(e.count.queryFeatures, e.count.subjectFeatures, e.count.anchorPairs);
        allocation.push({
          kind: workloads[wi].kind,
          request: ri,
          allocationMs: performance.now() - start,
          outputBytes: e.coordinates.outputBytes,
        });
        return buffers;
      }),
    );
    const consume = (task, selection, wi, ri) =>
      task === "count"
        ? value(api.consumeCompactCount(selection))
        : task === "inspect"
          ? value(api.consumeCompactInspection(selection))
          : task === "full-rows"
            ? value(api.consumeCompactFullRows(selection))
            : value(api.consumeCompactCoordinates(selection, scratch, outputs[wi][ri]));
    // Exact independent oracle checks are outside all latency samples.
    for (const [wi, w] of workloads.entries())
      for (const [ri, request] of w.requests.entries()) {
        const selection = value(prepared.selectCompact(request));
        try {
          for (const task of manifest.protocol.tasks)
            assert.deepEqual(consume(task, selection, wi, ri), expected[wi][ri][task]);
        } finally {
          selection.dispose();
        }
      }
    let sink = 0;
    function accepted(receipt, task, wi, ri) {
      assert.equal(receipt.checksum, expected[wi][ri][task].checksum);
      sink = (sink + receipt.checksum) >>> 0;
    }
    const cells = [];
    for (const [wi, w] of workloads.entries())
      for (const task of manifest.protocol.tasks) {
        for (let i = 0; i < manifest.protocol.warmupCalls; i++) {
          const ri = i % w.requests.length;
          const selection = value(prepared.selectCompact(w.requests[ri]));
          accepted(consume(task, selection, wi, ri), task, wi, ri);
          selection.dispose();
        }
        const individual = w.requests.map((request, ri) => {
          const start = performance.now();
          const selection = value(prepared.selectCompact(request));
          const receipt = consume(task, selection, wi, ri);
          const completed = performance.now();
          selection.dispose();
          const disposed = performance.now();
          accepted(receipt, task, wi, ri);
          return {
            request: ri,
            queryPlusConsumerMs: completed - start,
            selectionDisposalMs: disposed - completed,
            checksum: receipt.checksum,
            outputBytes: receipt.outputBytes ?? 0,
          };
        });
        const batches = [];
        for (let batch = 0; batch < manifest.protocol.batches; batch++) {
          const selections = [],
            receipts = [];
          const operations = manifest.protocol.batchSizes[w.kind];
          const start = performance.now();
          for (let i = 0; i < operations; i++) {
            const ri = i % w.requests.length;
            const selection = value(prepared.selectCompact(w.requests[ri]));
            selections.push(selection);
            receipts.push(consume(task, selection, wi, ri));
          }
          const completed = performance.now();
          selections.forEach((s) => s.dispose());
          const disposed = performance.now();
          receipts.forEach((r, i) => accepted(r, task, wi, i % w.requests.length));
          batches.push({
            operations,
            elapsedMs: completed - start,
            perOperationMs: (completed - start) / operations,
            selectionDisposalMs: disposed - completed,
            checksums: receipts.map((r) => r.checksum),
          });
        }
        const diagnostics = w.requests.map((request, ri) => {
          const start = performance.now();
          const profile = value(prepared.profileCompactQuery(request));
          const created = performance.now();
          const receipt = consume(task, profile.value, wi, ri);
          const completed = performance.now();
          profile.value.dispose();
          accepted(receipt, task, wi, ri);
          return {
            request: ri,
            requestMs: profile.requestMs,
            computeMs: profile.computeMs,
            ordinalCopyMs: profile.copyMs,
            compactHandleMs: profile.compactMs,
            creationWallMs: created - start,
            consumerMs: completed - created,
            queryPlusConsumerMs: completed - start,
            checksum: receipt.checksum,
          };
        });
        const selection = value(prepared.selectCompact(w.requests[0]));
        accepted(consume(task, selection, wi, 0), task, wi, 0); // First-use state is outside repeated samples.
        const repeatedExistingSelection = Array.from(
          { length: manifest.protocol.requestsPerKind },
          () => {
            const start = performance.now();
            const receipt = consume(task, selection, wi, 0);
            const completed = performance.now();
            accepted(receipt, task, wi, 0);
            return { consumerMs: completed - start, checksum: receipt.checksum };
          },
        );
        selection.dispose();
        cells.push({
          kind: w.kind,
          task,
          individual,
          batches,
          diagnostics,
          repeatedExistingSelection,
        });
      }
    prepared.dispose();
    result = {
      backend,
      numericSource,
      trial: Number(scenario),
      candidate: manifest.protocol.candidates[numericSource],
      preparationWallMs,
      preparation,
      kernelBytes,
      allocation,
      workspaceAllocationMs,
      workspaceBytes: manifest.protocol.coordinateBatchCapacity * 40,
      cells,
      sink,
    };
  } else if (mode === "--memory") {
    assert.equal(typeof global.gc, "function");
    const request = workloads[2].requests[0];
    input = undefined; // No original input or oracle retained; same roots in each process.
    let selections = [],
      scratch,
      buffers,
      receipt;
    const points = [];
    let counts;
    const consume = (s) => value(api.consumeCompactCoordinates(s, scratch, buffers));
    function observe(stage, live) {
      global.gc();
      global.gc();
      points.push({
        stage,
        retainedHandles: selections.length,
        liveSelections: live,
        retainedConsumerColumnBytes:
          numericSource === "columns" && (prepared || live) ? preparation.consumerColumnBytes : 0,
        preparedKernelBytes: prepared ? prepared.memoryBytes() : null,
        geometryOutputBytes: receipt?.outputBytes ?? 0,
        workspaceBytes: scratch ? manifest.protocol.coordinateBatchCapacity * 40 : 0,
        memory: process.memoryUsage(),
      });
    }
    observe("prepared-zero-selections", 0);
    selections.push(value(prepared.selectCompact(request)));
    counts = value(selections[0].counts());
    observe("one-selection-before-first-extraction", 1);
    scratch = workspace(manifest.protocol.coordinateBatchCapacity);
    buffers = output(counts.queryFeatures, counts.subjectFeatures, counts.anchorPairs);
    receipt = consume(selections[0]);
    const checksum = receipt.checksum;
    observe("one-extracted-selection-plus-one-output", 1);
    for (let i = 1; i < 4; i++) selections.push(value(prepared.selectCompact(request)));
    selections.forEach((s) => {
      receipt = consume(s);
      assert.equal(receipt.checksum, checksum);
    });
    observe("four-extracted-selections-plus-one-output", 4);
    if (scenario === "prepared-first") {
      prepared.dispose();
      prepared = undefined;
      selections.forEach((s) => {
        receipt = consume(s);
        assert.equal(receipt.checksum, checksum);
      });
      observe("prepared-disposed-four-selections-live", 4);
      selections.forEach((s) => s.dispose());
      observe("selections-disposed-output-live", 0);
      selections = [];
    } else {
      assert.equal(scenario, "selection-first");
      selections.forEach((s) => s.dispose());
      observe("selections-disposed-prepared-output-live", 0);
      selections = [];
      observe("selections-dropped-prepared-output-live", 0);
      prepared.dispose();
      prepared = undefined;
    }
    observe("all-handles-dropped-output-live", 0);
    buffers = undefined;
    scratch = undefined;
    receipt = undefined;
    observe("all-outputs-dropped", 0);
    result = {
      backend,
      numericSource,
      order: scenario,
      preparationWallMs,
      preparation,
      fixtureCounts,
      kernelBytes,
      counts,
      checksum,
      points,
      ordinalBytesPerSelection:
        4 * (3 + counts.queryFeatures + counts.subjectFeatures + counts.anchorPairs),
      mapEntriesPerExtractedSelection: counts.anchorPairs
        ? counts.queryFeatures + counts.subjectFeatures
        : 0,
      rawWrittenBytes:
        16 * (counts.queryFeatures + counts.subjectFeatures) + 8 * counts.anchorPairs,
      geometryWrittenBytes:
        32 * (counts.queryFeatures + counts.subjectFeatures + counts.anchorPairs),
      policy:
        "One immutable snapshot plus optional shared consumer columns per prepared/retained selection group; no column copy per selection. Own ordinal payload/maps per selection. Input dropped, no oracle, one reused output/workspace, two GC requests per stage. Number vs scoped-string Map keys depend on numeric source; exact JS sizes/peaks/reclamation not measured. Kernel estimate and committed Wasm capacity are different quantities.",
    };
  } else {
    // Secondary LOCAL numeric-copy diagnostic, not an export/private-storage probe.
    // Build from canonical public rows. Sequential and indexed layouts yield the
    // exact same scalar sequence; indexing adds a permutation indirection only.
    const rows = value(prepared.selectRegions(workloads[2].requests[0]));
    const features = [...rows.queryFeatures, ...rows.subjectFeatures];
    const q = new Map(
      rows.queryFeatures.map((r, i) => [JSON.stringify([r.annotationSetId, r.id]), i]),
    );
    const s = new Map(
      rows.subjectFeatures.map((r, i) => [JSON.stringify([r.annotationSetId, r.id]), i]),
    );
    const pairs = rows.anchorPairs.map((r) => ({
      q: q.get(JSON.stringify([r.query.annotationSetId, r.query.featureId])),
      s: s.get(JSON.stringify([r.subject.annotationSetId, r.subject.featureId])),
    }));
    for (const p of pairs) assert(Number.isSafeInteger(p.q) && Number.isSafeInteger(p.s));
    const { random } = await import("../bench/fixture.mjs");
    const rand = random(manifest.protocol.gatherSeed);
    function layout(rows) {
      const permutation = Array.from({ length: rows.length }, (_, i) => i);
      for (let i = permutation.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [permutation[i], permutation[j]] = [permutation[j], permutation[i]];
      }
      const indexed = new Array(rows.length);
      const addresses = new Uint32Array(rows.length);
      permutation.forEach((source, physical) => {
        indexed[physical] = rows[source];
        addresses[source] = physical;
      });
      return { sequential: rows, indexed, addresses };
    }
    const f = layout(features),
      p = layout(pairs);
    const columnStart = performance.now();
    function columns(rows, first, second, Type) {
      return [Type.from(rows, (r) => r[first]), Type.from(rows, (r) => r[second])];
    }
    const featureColumns = {
      sequential: columns(f.sequential, "start", "end", Float64Array),
      indexed: columns(f.indexed, "start", "end", Float64Array),
    };
    const pairColumns = {
      sequential: columns(p.sequential, "q", "s", Uint32Array),
      indexed: columns(p.indexed, "q", "s", Uint32Array),
    };
    const diagnosticColumnBuildMs = performance.now() - columnStart;
    const target = {
      bounds: new Float64Array(features.length * 2),
      endpoints: new Uint32Array(pairs.length * 2),
    };
    const expectedBounds = Float64Array.from(features.flatMap((r) => [r.start, r.end]));
    const expectedEndpoints = Uint32Array.from(pairs.flatMap((r) => [r.q, r.s]));
    let expectedSum = 0;
    for (const v of [...expectedBounds, ...expectedEndpoints]) expectedSum += v;
    assert(Number.isSafeInteger(expectedSum));
    function gather(source, access) {
      for (let i = 0; i < features.length; i++) {
        const address = access === "indexed" ? f.addresses[i] : i;
        target.bounds[2 * i] =
          source === "rows" ? f[access][address].start : featureColumns[access][0][address];
        target.bounds[2 * i + 1] =
          source === "rows" ? f[access][address].end : featureColumns[access][1][address];
      }
      for (let i = 0; i < pairs.length; i++) {
        const address = access === "indexed" ? p.addresses[i] : i;
        target.endpoints[2 * i] =
          source === "rows" ? p[access][address].q : pairColumns[access][0][address];
        target.endpoints[2 * i + 1] =
          source === "rows" ? p[access][address].s : pairColumns[access][1][address];
      }
      let sum = 0;
      for (const v of target.bounds) sum += v;
      for (const v of target.endpoints) sum += v;
      return sum;
    }
    const base = [
      ["rows", "sequential"],
      ["columns", "sequential"],
      ["rows", "indexed"],
      ["columns", "indexed"],
    ];
    const offset = Number(scenario) % base.length;
    const order = [...base.slice(offset), ...base.slice(0, offset)];
    const cells = [];
    for (const [source, access] of order) {
      assert.equal(gather(source, access), expectedSum);
      assert.deepEqual(target.bounds, expectedBounds);
      assert.deepEqual(target.endpoints, expectedEndpoints);
      for (let i = 0; i < manifest.protocol.gatherWarmups; i++)
        assert.equal(gather(source, access), expectedSum);
      const individual = Array.from({ length: manifest.protocol.gatherSamples }, () => {
        const start = performance.now();
        const sum = gather(source, access);
        const end = performance.now();
        assert.equal(sum, expectedSum);
        return { elapsedMs: end - start, sum };
      });
      const batches = Array.from({ length: 2 }, () => {
        let sum = 0;
        const start = performance.now();
        for (let i = 0; i < manifest.protocol.gatherBatch; i++) sum += gather(source, access);
        const end = performance.now();
        assert.equal(sum, expectedSum * manifest.protocol.gatherBatch);
        return {
          operations: manifest.protocol.gatherBatch,
          elapsedMs: end - start,
          perOperationMs: (end - start) / manifest.protocol.gatherBatch,
          sum,
        };
      });
      cells.push({ source, access, individual, batches });
    }
    prepared.dispose();
    result = {
      backend,
      trial: Number(scenario),
      cells,
      expectedSum,
      features: features.length,
      pairs: pairs.length,
      diagnosticColumnBuildMs,
      diagnosticColumnBytes: features.length * 32 + pairs.length * 16,
      diagnosticAddressBytes: f.addresses.byteLength + p.addresses.byteLength,
      outputBytes: target.bounds.byteLength + target.endpoints.byteLength,
      exactBoundsHash: sha(new Uint8Array(expectedBounds.buffer)),
      exactEndpointHash: sha(new Uint8Array(expectedEndpoints.buffer)),
      policy:
        "Secondary standalone copies from installed public canonical rows, including pre-resolved numeric endpoint row objects. Both layouts consume the identical ordered values. Does NOT time package-private columns, request validation, kernels, lazy-map construction or useful geometry; primary completed consumer trials do. Two physical layouts duplicate diagnostic storage only; not dataset memory.",
    };
  }
  assert.deepEqual(measuredFiles(), manifest.files);
  await installed(manifest, backend); // Recheck physical artifact bytes, outside every sample.
  write(destination, {
    ...result,
    importMs: loaded.importMs,
    moduleMs: loaded.moduleMs,
    resolvedInstalledEntry: loaded.resolved,
    manifestHash: sha(readFileSync(manifestFile)),
  });
  console.log(
    JSON.stringify({
      mode,
      backend,
      numericSource,
      scenario,
      sink: result.sink ?? result.checksum ?? result.expectedSum,
    }),
  );
} else {
  assert.equal(
    args[0],
    "--out",
    "Use shared flock -x, --out NEW_DIRECTORY --packed NUMERIC_PACKED_DIRECTORY",
  );
  assert.equal(args[2], "--packed");
  const destination = resolve(args[1]);
  const packed = resolve(args[3]);
  const accepted = JSON.parse(readFileSync(join(packed, "accepted.json"), "utf8"));
  const members = JSON.parse(readFileSync(join(packed, "artifact-members.json"), "utf8"));
  assert.equal(sha(readFileSync(accepted.tarball)), accepted.tarballSha256);
  for (const member of members)
    assert.equal(sha(readFileSync(join(root, member.path))), member.sha256);
  const verify = spawnSync("python3", ["scripts/acquire-baseline.py"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(verify.status, 0, verify.stderr || verify.stdout);
  const { fixture, requests, seed } = await import("../bench/fixture.mjs");
  const protocol = {
    id: "so-07-numeric-smoke-v1",
    consumerProtocol: "completed-rows-v1",
    candidates: {
      rows: "compact-batches-rows-control-snapshot-control-result-v1",
      columns: "compact-batches-columns-control-snapshot-control-result-v1",
    },
    backends: ["typescript", "rust-wasm"],
    sources: ["rows", "columns"],
    preparationOptions: { snapshotArrayBuilder: "control", resultArrayBuilder: "control" },
    tasks: ["count", "inspect", "coordinates", "full-rows"],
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
    gatherSeed: 0x2907,
    gatherWarmups: 8,
    gatherSamples: 12,
    gatherBatch: 32,
    selectionPolicy:
      "Fresh compact selection plus completed task per primary sample; disposal separate. Coordinates use same reused output/workspace/all preflight/useful geometry/checksum. First extraction maps remain inside fresh samples. Fixed-batch handles/receipts live until batch end; reused outputs overwritten sequentially. Repeated existing selection after first use is separate.",
    order:
      "Independent process per backend/source/trial; source starts alternate by trial+backend, backend order reverses odd trials. Six separate gather and eight memory processes. All serial under outer shared flock.",
    memoryPolicy:
      "Input dropped after preparation; 0/1/4 selections, first extraction, both disposal orders; two requested GCs per point, same roots. Whole snapshot and added columns pinned while any handle is live, own ordinal/maps per selection. JS observations are not exact retained allocations or reclamation. Wasm capacity separate.",
    lock: "flock -x /data/tmp/opencode/synvista-so/measurement.lock (outer retained receipt)",
    scope:
      "Small installed-package Node shared-host smoke, not browser/100k/1m/final matrix/winner/amortization/production. Standalone equal-value gather copies are secondary only. Existing Wasm output copy retained; no row elimination/zero-copy.",
  };
  const data = fixture(protocol.features, seed);
  const workloads = protocol.kinds.map((kind) => ({
    kind,
    requests: requests(data, kind, protocol.requestsPerKind, protocol.requestSeed),
  }));
  mkdirSync(destination, { recursive: false });
  const version = (command, args) => {
    const r = spawnSync(command, args, { cwd: root, encoding: "utf8" });
    assert.equal(r.status, 0);
    return r.stdout.trim();
  };
  const manifest = {
    protocol,
    files: measuredFiles(),
    fixtureHash: jsonHash(data),
    workloadHash: jsonHash(workloads),
    workloads,
    artifact: { ...accepted, members },
    node: process.version,
    versions: process.versions,
    tools: {
      rustc: version("rustc", ["-Vv"]),
      cargo: version("cargo", ["-V"]),
      typescript: version("tsc", ["--version"]),
      npm: version("npm", ["--version"]),
    },
    git: {
      head: version("git", ["rev-parse", "HEAD"]),
      status: version("git", ["status", "--short"]),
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
  const manifestFile = join(destination, "manifest.json");
  write(manifestFile, manifest);
  const commands = [];
  function run(mode, backend, source, scenario) {
    const path = join(destination, `${mode.slice(2)}-${backend}-${source}-${scenario}.json`);
    const argv = [
      ...(mode === "--memory" ? ["--expose-gc"] : []),
      "scripts/numeric-smoke.mjs",
      mode,
      path,
      backend,
      source,
      String(scenario),
      manifestFile,
    ];
    const r = spawnSync(process.execPath, argv, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    commands.push({
      command: [process.execPath, ...argv],
      status: r.status,
      stdout: r.stdout,
      stderr: r.stderr,
    });
    writeFileSync(join(destination, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
    assert.equal(r.status, 0, r.stderr || r.stdout);
    console.log(r.stdout.trim());
    return JSON.parse(readFileSync(path, "utf8"));
  }
  const trials = [],
    gather = [],
    memory = [];
  for (let trial = 0; trial < protocol.trials; trial++)
    for (const backend of trial % 2 ? [...protocol.backends].reverse() : protocol.backends) {
      const sources =
        (trial + protocol.backends.indexOf(backend)) % 2
          ? [...protocol.sources].reverse()
          : protocol.sources;
      const matched = sources.map((source) => run("--trial", backend, source, trial));
      assert.equal(matched[0].sink, matched[1].sink);
      trials.push(...matched);
      gather.push(run("--gather", backend, "rows", trial));
    }
  for (const backend of protocol.backends)
    for (const source of protocol.sources)
      for (const order of ["prepared-first", "selection-first"])
        memory.push(run("--memory", backend, source, order));
  assert.deepEqual(measuredFiles(), manifest.files);
  write(join(destination, "accepted.json"), {
    manifestHash: sha(readFileSync(manifestFile)),
    trialProcesses: trials.length,
    gatherProcesses: gather.length,
    memoryProcesses: memory.length,
    summary: trials.map((t) => ({
      backend: t.backend,
      source: t.numericSource,
      trial: t.trial,
      preparationWallMs: t.preparationWallMs,
      preparation: t.preparation,
      sink: t.sink,
      cells: t.cells.map((c) => ({
        kind: c.kind,
        task: c.task,
        individualMs: stats(c.individual.map((s) => s.queryPlusConsumerMs)),
        batchAmortizedMs: stats(c.batches.map((s) => s.perOperationMs)),
        diagnosticConsumerMs: stats(c.diagnostics.map((s) => s.consumerMs)),
        repeatedExistingMs: stats(c.repeatedExistingSelection.map((s) => s.consumerMs)),
      })),
    })),
    gather: gather.map((g) => ({
      backend: g.backend,
      trial: g.trial,
      sum: g.expectedSum,
      cells: g.cells.map((c) => ({
        source: c.source,
        access: c.access,
        individualMs: stats(c.individual.map((s) => s.elapsedMs)),
        batchAmortizedMs: stats(c.batches.map((s) => s.perOperationMs)),
      })),
    })),
    memory: memory.map((m) => ({
      backend: m.backend,
      source: m.numericSource,
      order: m.order,
      counts: m.counts,
      consumerColumnBytes: m.preparation.consumerColumnBytes,
      kernelBytes: m.kernelBytes,
      points: m.points,
    })),
    limits:
      "Primary samples complete all four tasks; secondary local gather not a package column measurement. Diagnostics nonadditive, batch p95 not individual p95. Small Node/shared-host observations only; no speedup/winner/zero-copy/row-elimination/GC/OS-return claims.",
  });
  console.log(
    JSON.stringify({
      accepted: true,
      destination,
      trials: trials.length,
      gather: gather.length,
      memory: memory.length,
    }),
  );
}
