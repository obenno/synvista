import { generateDataset, generateRequests, inventory } from "./generate.mjs";
import { oracleRegions, oracleBlock, oracleSummary, oracleDetail } from "../test/oracle.mjs";
import { equal, unwrap } from "./assert.mjs";
import { runCompletedSession } from "./completed-session.mjs";
import { verifyCompletedSession } from "./completed-replay.mjs";

// Instrumented capability probe, never a comparative performance sample. Memory
// counters have different scopes; retain each independently rather than summing.
export async function calibrateStorage(candidate, sampleMemory, options = {}) {
  const timer = [];
  for (let i = 0; i < 1000; i++) {
    const start = performance.now();
    timer.push(performance.now() - start);
  }
  const stages = [],
    tasks = [];
  const sample = async (stage) => stages.push({ stage, counters: await sampleMemory() });
  await sample("module-ready-after-corpus");
  let buffer = new Uint8Array(16 * 1024 * 1024);
  for (let i = 0; i < buffer.length; i += 4096) buffer[i] = 1;
  await sample("16MiB-touched-buffer-live");
  const touchedBytes = buffer.byteLength;
  buffer = null;
  await sample("probe-buffer-released-no-forced-gc");
  let data = generateDataset({ features: 200, profile: "evidence-heavy", seed: 11 });
  const counts = inventory(data),
    requests = generateRequests(data);
  await sample("caller-input-live");
  const measure = async (id, operation, verify) => {
    const start = performance.now(),
      result = unwrap(await operation());
    const elapsedMs = performance.now() - start;
    if (verify) verify(result);
    tasks.push({ id, elapsedMs, complete: true, verificationOutsideTimer: true });
    return result;
  };
  const p = await measure("P-canonical", () => candidate.prepareDataset(data, options));
  let retained = null;
  const selected = [];
  let allocation;
  try {
    await sample("prepared-input-live");
    await measure(
      "V",
      () => candidate.validateDataset(data),
      (value) => equal(value, data, "V"),
    );
    const feature = data.features[0],
      ref = { annotationSetId: feature.annotationSetId, featureId: feature.id };
    for (const id of ["lookup-cold", "lookup-warm"])
      await measure(
        id,
        () => candidate.lookupFeature(p, ref),
        (value) => equal(value, feature, id),
      );
    await measure(
      "S",
      () => candidate.summarizeDataset(p),
      (value) => equal(value, oracleSummary(data), "S"),
    );
    await measure(
      "R",
      () => candidate.selectRegions(p, requests[3]),
      (value) => equal(value, oracleRegions(data, requests[3]), "R"),
    );
    await measure(
      "B",
      () => candidate.selectBlock(p, data.blocks[0].id),
      (value) => equal(value, oracleBlock(data, data.blocks[0].id), "B"),
    );
    await measure(
      "detail",
      () => candidate.buildRegionDetailTable(p, requests[3]),
      (value) => equal(value.table, oracleDetail(data, requests[3]), "detail"),
    );
    allocation = unwrap(await candidate.allocationInventory(p));
    data = null;
    await sample("caller-root-released-no-forced-gc");
    selected.push(unwrap(await candidate.selectRegionHandle(p, requests[3])));
    await sample("one-selection-live");
    while (selected.length < 4)
      selected.push(unwrap(await candidate.selectRegionHandle(p, requests[3])));
    await sample("four-selections-live");
    await measure("I", () => candidate.inspectSelection(selected[0]));
    retained = unwrap(await candidate.materializeSelection(selected[0]));
    await sample("full-result-live");
    unwrap(await candidate.disposePrepared(p));
    await sample("prepared-disposed-selections-pin-engine");
    equal(
      unwrap(await candidate.materializeSelection(selected[0])),
      retained,
      "pinned after disposal",
    );
  } finally {
    for (const s of selected) unwrap(await candidate.disposeSelection(s));
    unwrap(await candidate.disposePrepared(p));
  }
  await sample("all-handles-disposed-result-live");
  const retainedResultSurvives = retained !== null;
  retained = null;
  await sample("all-roots-released-no-forced-gc");
  const sessions = [];
  for (const name of [
    "Short",
    "Interactive100",
    "Reuse1000",
    "Revisions10",
    "Revisions10-retained",
  ]) {
    const input = generateDataset({ features: 200, profile: "balanced", seed: 11 });
    const session = await runCompletedSession(
      candidate,
      input,
      generateRequests(input),
      name,
      options,
    );
    const replay = await verifyCompletedSession(
      candidate,
      input,
      generateRequests(input),
      name,
      options,
    );
    equal(session.completedOutputs, replay.completedOutputs, "calibration replay output count");
    sessions.push({ ...session, replay });
  }
  const persisted = [];
  if (candidate.persist) {
    const source = generateDataset({ features: 200, profile: "balanced", seed: 11 });
    const start = performance.now(),
      files = unwrap(await candidate.persist(source)),
      generationMs = performance.now() - start;
    const loadStart = performance.now(),
      loaded = unwrap(await candidate.load(files)),
      loadMs = performance.now() - loadStart;
    try {
      equal(unwrap(await candidate.exportSnapshot(loaded)), source, "persisted calibration");
    } finally {
      unwrap(await candidate.disposePrepared(loaded));
    }
    persisted.push({
      generationMs,
      loadMs,
      bytes: files.reduce((n, f) => n + f.bytes.byteLength, 0),
      delivery: "caller-owned memory; local artifact generation separate from load",
      cache: "warm module/engine bytes; fresh database; OS cache uncontrolled",
    });
  }
  return {
    counts,
    tasks,
    sessions,
    persisted,
    allocation,
    stages,
    retainedResultSurvives,
    touchedBytes,
    timer: {
      name: "performance.now",
      deltas: timer,
      minPositiveMs: Math.min(...timer.filter((x) => x > 0)),
    },
    concurrency: 1,
    finalMeasurement: false,
    applicationPeakQualified: false,
    missing: [
      "controlled pre-module baseline",
      "process-tree peak and error bounds",
      "native live allocations",
      "100k/200k lifecycle probes",
      "100-cycle growth probe",
    ],
    scope:
      "200-feature instrumentation capability and completed-output calibration; startup/module loading excluded; no speed/memory ranking",
  };
}
