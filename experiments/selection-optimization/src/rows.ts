import type { Feature, Fixture, Pair } from "./contract.js";
import type { Mode } from "./input.js";

export interface Selection {
  readonly datasetId: string;
  readonly revision: string;
  readonly queryMode: Mode;
  readonly subjectMode: Mode;
  readonly queryFeatures: readonly Feature[];
  readonly subjectFeatures: readonly Feature[];
  readonly anchorPairs: readonly Pair[];
}

export type ResultArrayBuilder = "control" | "indexed-fill";

export interface RowMaterializationProfile {
  readonly value: Selection;
  readonly resultArrayBuilder: ResultArrayBuilder;
  readonly returnedReferences: number;
  readonly gatherMs: number;
  readonly freezeArraysMs: number;
  /** Includes allocating the result wrapper as well as freezing it. */
  readonly freezeContainerMs: number;
}

function gather<T>(
  rows: readonly T[],
  raw: Uint32Array,
  start: number,
  count: number,
  builder: ResultArrayBuilder,
): T[] {
  if (builder === "control") return Array.from(raw.subarray(start, start + count), (i) => rows[i]!);
  const output = new Array<T>(count);
  for (let position = 0; position < count; position++)
    output[position] = rows[raw[start + position]!]!;
  return output;
}

/** Only reference gathering varies; every result keeps frozen arrays and snapshot records. */
export function materialize(
  snapshot: Fixture,
  queryMode: Mode,
  subjectMode: Mode,
  raw: Uint32Array,
  builder: ResultArrayBuilder = "control",
): Selection {
  const nq = raw[0]!;
  const ns = raw[1]!;
  const np = raw[2]!;
  return Object.freeze({
    datasetId: snapshot.datasetId,
    revision: snapshot.revision,
    queryMode,
    subjectMode,
    queryFeatures: Object.freeze(gather(snapshot.features, raw, 3, nq, builder)),
    subjectFeatures: Object.freeze(gather(snapshot.features, raw, 3 + nq, ns, builder)),
    anchorPairs: Object.freeze(gather(snapshot.anchorPairs, raw, 3 + nq + ns, np, builder)),
  });
}

/** Separate instrumented pass; never substitutes for primary query-plus-consumer timing. */
export function profileMaterialize(
  snapshot: Fixture,
  queryMode: Mode,
  subjectMode: Mode,
  raw: Uint32Array,
  builder: ResultArrayBuilder,
): RowMaterializationProfile {
  const nq = raw[0]!;
  const ns = raw[1]!;
  const np = raw[2]!;
  const start = performance.now();
  const queryFeatures = gather(snapshot.features, raw, 3, nq, builder);
  const subjectFeatures = gather(snapshot.features, raw, 3 + nq, ns, builder);
  const anchorPairs = gather(snapshot.anchorPairs, raw, 3 + nq + ns, np, builder);
  const gathered = performance.now();
  Object.freeze(queryFeatures);
  Object.freeze(subjectFeatures);
  Object.freeze(anchorPairs);
  const frozen = performance.now();
  const value = Object.freeze({
    datasetId: snapshot.datasetId,
    revision: snapshot.revision,
    queryMode,
    subjectMode,
    queryFeatures,
    subjectFeatures,
    anchorPairs,
  });
  const done = performance.now();
  return {
    value,
    resultArrayBuilder: builder,
    returnedReferences: nq + ns + np,
    gatherMs: gathered - start,
    freezeArraysMs: frozen - gathered,
    freezeContainerMs: done - frozen,
  };
}
