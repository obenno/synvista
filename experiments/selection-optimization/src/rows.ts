import type { Feature, Fixture, Pair } from "./contract.js";
import type { SelectionDescription } from "./compact.js";
import type { Mode } from "./input.js";

export interface Selection extends SelectionDescription {
  readonly queryFeatures: readonly Feature[];
  readonly subjectFeatures: readonly Feature[];
  readonly anchorPairs: readonly Pair[];
}

/** Shared legacy row construction; records belong to the exact immutable snapshot. */
export function materialize(
  snapshot: Fixture,
  queryMode: Mode,
  subjectMode: Mode,
  raw: Uint32Array,
): Selection {
  const nq = raw[0]!;
  const ns = raw[1]!;
  const np = raw[2]!;
  return Object.freeze({
    datasetId: snapshot.datasetId,
    revision: snapshot.revision,
    queryMode,
    subjectMode,
    queryFeatures: Object.freeze(Array.from(raw.subarray(3, 3 + nq), (i) => snapshot.features[i]!)),
    subjectFeatures: Object.freeze(
      Array.from(raw.subarray(3 + nq, 3 + nq + ns), (i) => snapshot.features[i]!),
    ),
    anchorPairs: Object.freeze(
      Array.from(raw.subarray(3 + nq + ns, 3 + nq + ns + np), (i) => snapshot.anchorPairs[i]!),
    ),
  });
}
