import { fixture, requests, random } from "./fixture.mjs";
import { oracle } from "./oracle.mjs";
import { scalableConsumers } from "./scalable-reference.mjs";
import { value } from "./qualified-candidates.mjs";
import { exact, summarize } from "./qualified-workload.mjs";

/** Secondary local copies ONLY. Public prepared rows are the source; package
 * private columns/kernels are not exposed or timed as a gather stand-in. */
export function runGather(api, backend, spec) {
  const input = fixture(spec.size),
    request = requests(input, "broad", 1)[0];
  const reference = scalableConsumers(oracle(input, request));
  const prepared = value(api.prepareFixture(input, backend, spec.candidate.options));
  try {
    const rows = value(prepared.selectRegions(request));
    exact(rows, reference["full-rows"].rows);
    const features = [...rows.queryFeatures, ...rows.subjectFeatures];
    const q = new Map(
      rows.queryFeatures.map((r, i) => [JSON.stringify([r.annotationSetId, r.id]), i]),
    );
    const s = new Map(
      rows.subjectFeatures.map((r, i) => [JSON.stringify([r.annotationSetId, r.id]), i]),
    );
    const pairs = rows.anchorPairs.map((p) => ({
      q: q.get(JSON.stringify([p.query.annotationSetId, p.query.featureId])),
      s: s.get(JSON.stringify([p.subject.annotationSetId, p.subject.featureId])),
    }));
    const expectedBounds = new Float64Array(features.length * 2);
    let position = 0;
    for (const geometry of [reference.coordinates.query, reference.coordinates.subject])
      for (let i = 0; i < geometry.length; i += 4) {
        expectedBounds[position++] = geometry[i];
        expectedBounds[position++] = geometry[i + 1];
      }
    const expectedEndpoints = reference.coordinates.pairEndpoints;
    const rand = random(0x2907);
    function layout(records) {
      const permutation = Array.from({ length: records.length }, (_, i) => i);
      for (let i = permutation.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [permutation[i], permutation[j]] = [permutation[j], permutation[i]];
      }
      const indexed = new Array(records.length),
        addresses = new Uint32Array(records.length);
      permutation.forEach((logical, physical) => {
        indexed[physical] = records[logical];
        addresses[logical] = physical;
      });
      return { sequential: records, indexed, addresses };
    }
    const f = layout(features),
      p = layout(pairs),
      columnStarted = performance.now();
    const columns = (records, first, second, Type) => [
      Type.from(records, (r) => r[first]),
      Type.from(records, (r) => r[second]),
    ];
    const featureColumns = {
      sequential: columns(f.sequential, "start", "end", Float64Array),
      indexed: columns(f.indexed, "start", "end", Float64Array),
    };
    const pairColumns = {
      sequential: columns(p.sequential, "q", "s", Uint32Array),
      indexed: columns(p.indexed, "q", "s", Uint32Array),
    };
    const diagnosticColumnBuildMs = performance.now() - columnStarted;
    const target = {
      bounds: new Float64Array(expectedBounds.length),
      endpoints: new Uint32Array(expectedEndpoints.length),
    };
    let expectedSum = 0;
    for (const v of expectedBounds) expectedSum += v;
    for (const v of expectedEndpoints) expectedSum += v;
    if (!Number.isSafeInteger(expectedSum))
      throw new Error("Secondary sum outside exact integer range");
    const gather = (source, access) => {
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
    };
    const base = [
      ["rows", "sequential"],
      ["columns", "sequential"],
      ["rows", "indexed"],
      ["columns", "indexed"],
    ];
    const offset = (spec.replica ?? 0) % 4,
      order = [...base.slice(offset), ...base.slice(0, offset)];
    const cells = [];
    for (const [source, access] of order) {
      if (gather(source, access) !== expectedSum) throw new Error("Secondary sum mismatch");
      exact(target.bounds, expectedBounds);
      exact(target.endpoints, expectedEndpoints);
      for (let i = 0; i < spec.sampling.warmup; i++)
        if (gather(source, access) !== expectedSum) throw new Error("Gather warmup mismatch");
      const individual = [];
      for (let i = 0; i < spec.sampling.individual; i++) {
        const start = performance.now(),
          sum = gather(source, access),
          elapsedMs = performance.now() - start;
        if (sum !== expectedSum) throw new Error("Gather sample mismatch");
        individual.push({ elapsedMs, sum });
      }
      const batches = [];
      for (let i = 0; i < spec.sampling.batches; i++) {
        const start = performance.now();
        let sum = 0;
        for (let j = 0; j < 8; j++) sum += gather(source, access);
        const elapsedMs = performance.now() - start;
        if (sum !== expectedSum * 8) throw new Error("Gather batch mismatch");
        batches.push({ operations: 8, elapsedMs, perOperationMs: elapsedMs / 8, sum });
      }
      cells.push({
        source,
        access,
        individual,
        batches,
        stats: summarize(individual.map((s) => s.elapsedMs)),
      });
    }
    return {
      candidate: spec.candidate,
      size: spec.size,
      cells,
      expectedSum,
      features: features.length,
      pairs: pairs.length,
      diagnosticColumnBuildMs,
      diagnosticColumnBytes: features.length * 32 + pairs.length * 16,
      diagnosticAddressBytes: f.addresses.byteLength + p.addresses.byteLength,
      outputBytes: target.bounds.byteLength + target.endpoints.byteLength,
      policy:
        "Secondary standalone local copies from installed public canonical rows, pair endpoints pre-resolved. Both layouts produce exactly independently verified values. Not private-column/request/kernel/lazy-map/completed-geometry timing, not primary or dataset-memory evidence.",
    };
  } finally {
    prepared.dispose();
  }
}
