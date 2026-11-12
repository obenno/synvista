import { fixture, requests, seed } from "./fixture.mjs";
import { oracle } from "./oracle.mjs";
import { scalableConsumers } from "./scalable-reference.mjs";
import { value, select, consume, dispose, output, workspace } from "./qualified-candidates.mjs";

export function exact(actual, expected, path = "result") {
  if (Object.is(actual, expected)) return;
  if (!actual || !expected || typeof actual !== "object" || typeof expected !== "object")
    throw new Error(`Exact mismatch ${path}: ${String(actual)} / ${String(expected)}`);
  if (ArrayBuffer.isView(actual) || ArrayBuffer.isView(expected)) {
    if (
      Object.prototype.toString.call(actual) !== Object.prototype.toString.call(expected) ||
      actual.length !== expected.length
    )
      throw new Error(`Typed shape ${path}`);
    for (let i = 0; i < actual.length; i++)
      if (!Object.is(actual[i], expected[i])) throw new Error(`Typed mismatch ${path}[${i}]`);
    return;
  }
  const a = Object.keys(actual),
    b = Object.keys(expected);
  if (a.length !== b.length || a.some((k) => !Object.hasOwn(expected, k)))
    throw new Error(`Keys ${path}`);
  if (
    Array.isArray(actual) !== Array.isArray(expected) ||
    (Array.isArray(actual) && actual.length !== expected.length)
  )
    throw new Error(`Array ${path}`);
  for (const k of a) exact(actual[k], expected[k], `${path}.${k}`);
}
export const summarize = (samples) => {
  const a = [...samples].sort((a, b) => a - b);
  return {
    n: a.length,
    min: a[0] ?? null,
    median: a.length
      ? a.length % 2
        ? a[Math.floor(a.length / 2)]
        : (a[a.length / 2 - 1] + a[a.length / 2]) / 2
      : null,
    p95: a[Math.ceil(a.length * 0.95) - 1] ?? null,
    max: a.at(-1) ?? null,
  };
};
export function workloadInput(size, count) {
  const input = fixture(size, seed);
  return {
    input,
    workloads: ["sparse", "medium", "broad"].map((kind) => ({
      kind,
      requests: requests(input, kind, count, seed + 1),
    })),
  };
}
export async function runTrial(api, backend, spec, hooks = {}) {
  const { candidate, size, sampling } = spec;
  const generated = performance.now();
  let { input, workloads } = workloadInput(size, sampling.requests);
  const fixtureGenerationMs = performance.now() - generated;
  if (hooks.identify) await hooks.identify(input, workloads);
  const started = performance.now();
  const prepared = value(api.prepareFixture(input, backend, candidate.options));
  const preparationWallMs = performance.now() - started,
    preparation = prepared.metrics;
  const expectedBytes =
    candidate.options.numericSource === "columns"
      ? input.features.length * 16 + input.anchorPairs.length * 8
      : 0;
  if (
    preparation.consumerColumnBytes !== expectedBytes ||
    preparation.consumerColumnReusedBytes !== 0
  )
    throw new Error("Column accounting mismatch");
  const references = [],
    cells = [],
    allocations = [];
  let sink = 0;
  let preparedDisposalMs;
  const accept = (receipt, expected) => {
    if (receipt.checksum !== expected.checksum) throw new Error("Completed checksum mismatch");
    sink = (sink + receipt.checksum) >>> 0;
  };
  try {
    // Scope exact oracle arrays to one selectivity; do not retain all broad rows.
    for (const { kind, requests } of workloads) {
      const referenceStart = performance.now();
      const expected = requests.map((request) => scalableConsumers(oracle(input, request)));
      const referenceMs = performance.now() - referenceStart;
      references.push({
        kind,
        elapsedMs: referenceMs,
        outputs: expected.map((e) => ({
          count: e.count,
          checksums: Object.fromEntries(candidate.tasks.map((t) => [t, e[t].checksum])),
          coordinateBytes: e.coordinates.outputBytes,
        })),
      });
      const allocationStart = performance.now();
      const scratch =
        candidate.representation === "compact"
          ? workspace(spec.coordinateBatchCapacity)
          : undefined;
      const buffers = candidate.reuse
        ? expected.map((e) =>
            output(e.count.queryFeatures, e.count.subjectFeatures, e.count.anchorPairs),
          )
        : [];
      allocations.push({
        kind,
        elapsedMs: performance.now() - allocationStart,
        outputBytes: candidate.reuse
          ? expected.reduce((n, e) => n + e.coordinates.outputBytes, 0)
          : 0,
        scratchCapacityBytes:
          candidate.representation === "compact" ? spec.coordinateBatchCapacity * 40 : 0,
        unusedHarnessBuffers: false,
      });
      // Full exact attributes/typed outputs/order preflight, never only checksum.
      for (let ri = 0; ri < requests.length; ri++) {
        const selected = select(api, prepared, candidate, requests[ri]);
        try {
          for (const task of candidate.tasks)
            exact(
              consume(api, candidate, task, selected, scratch, buffers[ri]),
              expected[ri][task],
            );
        } finally {
          dispose(candidate, selected);
        }
      }
      for (const task of candidate.tasks) {
        const operation = (ri) => {
          const selection = select(api, prepared, candidate, requests[ri]);
          const receipt = consume(api, candidate, task, selection, scratch, buffers[ri]);
          return { selection, receipt };
        };
        for (let i = 0; i < sampling.warmup; i++) {
          const ri = i % requests.length,
            op = operation(ri);
          accept(op.receipt, expected[ri][task]);
          dispose(candidate, op.selection);
        }
        const individual = [];
        for (let i = 0; i < sampling.individual; i++) {
          const ri = i % requests.length,
            start = performance.now(),
            op = operation(ri),
            completed = performance.now();
          dispose(candidate, op.selection);
          const disposed = performance.now();
          accept(op.receipt, expected[ri][task]);
          individual.push({
            request: ri,
            queryPlusConsumerMs: completed - start,
            disposalMs: disposed - completed,
            checksum: op.receipt.checksum,
            outputBytes: op.receipt.outputBytes ?? 0,
          });
        }
        const batches = [];
        for (let i = 0; i < sampling.batches; i++) {
          const held = [],
            operations = sampling.batchSizes[kind],
            start = performance.now();
          for (let j = 0; j < operations; j++) held.push(operation(j % requests.length));
          const completed = performance.now();
          for (const op of held) dispose(candidate, op.selection);
          const disposed = performance.now();
          held.forEach((op, j) => accept(op.receipt, expected[j % requests.length][task]));
          batches.push({
            operations,
            elapsedMs: completed - start,
            perOperationMs: (completed - start) / operations,
            disposalMs: disposed - completed,
            checksums: held.map((op) => op.receipt.checksum),
          });
        }
        const diagnostics = [];
        for (let i = 0; i < sampling.diagnostic; i++) {
          const ri = i % requests.length,
            start = performance.now();
          const profile = value(
            prepared[
              candidate.representation === "compact"
                ? "profileCompactQuery"
                : candidate.representation === "direct"
                  ? "profileCountQuery"
                  : "profileQuery"
            ](requests[ri]),
          );
          const queried = performance.now(),
            receipt = consume(api, candidate, task, profile.value, scratch, buffers[ri]),
            done = performance.now();
          dispose(candidate, profile.value);
          accept(receipt, expected[ri][task]);
          const { value: ignored, ...phases } = profile;
          diagnostics.push({
            request: ri,
            ...phases,
            queryWallMs: queried - start,
            consumerMs: done - queried,
            checksum: receipt.checksum,
          });
        }
        const repeatedExistingSelection = [];
        if (candidate.representation !== "direct") {
          const selected = select(api, prepared, candidate, requests[0]);
          try {
            accept(consume(api, candidate, task, selected, scratch, buffers[0]), expected[0][task]);
            for (let i = 0; i < sampling.repeated; i++) {
              const start = performance.now(),
                receipt = consume(api, candidate, task, selected, scratch, buffers[0]),
                done = performance.now();
              accept(receipt, expected[0][task]);
              repeatedExistingSelection.push({
                consumerMs: done - start,
                checksum: receipt.checksum,
              });
            }
          } finally {
            dispose(candidate, selected);
          }
        }
        cells.push({
          kind,
          task,
          individual,
          batches,
          diagnostics,
          repeatedExistingSelection,
          individualStats: summarize(individual.map((s) => s.queryPlusConsumerMs)),
          batchAmortizedStats: summarize(batches.map((s) => s.perOperationMs)),
        });
        if (hooks.progress)
          await hooks.progress({
            label: spec.label,
            kind,
            task,
            candidate: candidate.id,
            preparationWallMs,
            preparation,
            reference: references.at(-1),
            allocation: allocations.at(-1),
            cell: cells.at(-1),
          });
      }
    }
  } finally {
    const disposalStarted = performance.now();
    prepared.dispose();
    preparedDisposalMs = performance.now() - disposalStarted;
    input = undefined;
  }
  return {
    label: spec.label,
    size,
    candidate,
    fixtureGenerationMs,
    preparationWallMs,
    preparation,
    preparedDisposalMs,
    references,
    allocations,
    cells,
    sink,
    policy:
      "Fresh selections for primary; fixed-batch selections and receipts live through batch. Existing-selection samples separate after first use. Exact preflight outside timing; useful consumers inside. Reused geometry buffers overwritten sequentially. Diagnostics nonadditive.",
  };
}

export function runMemory(api, backend, spec, memory, gc) {
  const { candidate, order, several, size } = spec;
  let { input, workloads } = workloadInput(size, 1);
  let prepared = value(api.prepareFixture(input, backend, candidate.options));
  const preparation = prepared.metrics,
    featureCount = input.features.length,
    pairCount = input.anchorPairs.length;
  const request = workloads[2].requests[0];
  input = undefined;
  workloads = undefined;
  let results = [],
    scratch,
    buffers,
    receipt,
    count;
  const points = [];
  const compact = candidate.representation === "compact",
    direct = candidate.representation === "direct";
  const observe = (stage, live) => {
    gc();
    gc();
    points.push({
      stage,
      inputLive: false,
      oracleLive: false,
      preparedLive: !!prepared,
      resultReferences: results.length,
      liveSelectionsOrResults: live,
      outputLive: !!buffers,
      receiptLive: !!receipt,
      countSummaryLive: !!count,
      canonicalSnapshotPinned: !!prepared || (compact && live > 0),
      canonicalRowsRetained: !!prepared || (compact && live > 0) ? featureCount + pairCount : null,
      retainedCanonicalSelectedReferences:
        !compact && !direct && count
          ? live * (count.queryFeatures + count.subjectFeatures + count.anchorPairs)
          : 0,
      consumerColumnBytes: !!prepared || (compact && live) ? preparation.consumerColumnBytes : 0,
      consumerColumnReusedBytes: 0,
      kernelBytes: prepared ? prepared.memoryBytes() : null,
      ordinalPayloadBytes:
        compact && count
          ? live * 4 * (3 + count.queryFeatures + count.subjectFeatures + count.anchorPairs)
          : 0,
      mapEntries:
        compact && buffers && count?.anchorPairs
          ? live * (count.queryFeatures + count.subjectFeatures)
          : 0,
      mapKeyKind:
        candidate.options.numericSource === "columns" ? "numeric ordinal" : "scoped exact string",
      outputCapacityBytes: buffers
        ? Object.values(buffers).reduce((n, b) => n + b.byteLength, 0)
        : 0,
      scratchCapacityBytes: scratch
        ? Object.values(scratch).reduce((n, b) => n + b.byteLength, 0)
        : 0,
      memory: memory(),
      livenessReadback: results.length + (buffers?.query.length ?? 0),
    });
  };
  observe("zero-results", 0);
  results.push(select(api, prepared, candidate, request));
  count = compact ? value(results[0].counts()) : direct ? results[0] : api.consumeCount(results[0]);
  observe("one-before-consumer", 1);
  // Identical caller-owned output/workspace liveness across representations, even
  // direct counts. Rows use the matched Into consumer for retention observations.
  buffers = output(count.queryFeatures, count.subjectFeatures, count.anchorPairs);
  scratch = workspace(spec.coordinateBatchCapacity);
  const retentionCandidate = { ...candidate, reuse: true };
  const finish = (s) =>
    consume(api, retentionCandidate, direct ? "count" : "coordinates", s, scratch, buffers);
  receipt = finish(results[0]);
  const checksum = receipt.checksum;
  const rawWrittenBytes = !compact
    ? 0
    : 16 * (count.queryFeatures + count.subjectFeatures) + 8 * count.anchorPairs;
  const geometryWrittenBytes = direct
    ? 0
    : 32 * (count.queryFeatures + count.subjectFeatures + count.anchorPairs);
  observe("one-after-consumer-one-output", 1);
  for (let i = 1; i < several; i++) results.push(select(api, prepared, candidate, request));
  for (const r of results) {
    receipt = finish(r);
    if (receipt.checksum !== checksum) throw new Error("Memory parity mismatch");
  }
  observe("several-after-consumer-one-output", several);
  if (order === "prepared-first") {
    prepared.dispose();
    prepared = undefined;
    for (const r of results) {
      receipt = finish(r);
      if (receipt.checksum !== checksum) throw new Error("Post-disposal parity");
    }
    observe("prepared-disposed-results-live", several);
    for (const r of results) dispose(candidate, r);
    observe("selections-disposed-row-results-still-live", compact ? 0 : several);
    results = [];
  } else {
    for (const r of results) dispose(candidate, r);
    observe("selections-disposed-prepared-live", compact ? 0 : several);
    results = [];
    observe("results-released-prepared-live", 0);
    prepared.dispose();
    prepared = undefined;
  }
  observe("all-handles-released-output-live", 0);
  buffers = undefined;
  scratch = undefined;
  receipt = undefined;
  count = undefined;
  observe("all-references-released", 0);
  return {
    candidate,
    order,
    size,
    several,
    checksum,
    preparation,
    featureCount,
    pairCount,
    points,
    rawWrittenBytes,
    geometryWrittenBytes,
    policy:
      "Input dropped/no oracle; same explicit outputs/scratch roots including direct-count unused buffers. Constant-sized count summary (aliases first direct-count scalar result) stays until final output release; never pins snapshot. Two GC requests per Node point; browser calls no-op and reports unavailable metrics null. Both disposal orders; row results have no dispose and remain live until released. Compact pins whole snapshot plus columns; canonical rows not eliminated. Kernel estimate/committed capacity != JS live bytes/peak/reclamation.",
  };
}
