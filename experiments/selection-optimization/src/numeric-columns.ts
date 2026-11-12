import type { Context } from "./input.js";
import { scoped } from "./input.js";
import { fail } from "./shape.js";

export type NumericSource = "rows" | "columns";

/** Snapshot-owned consumer storage, independent of either kernel's mutable lifetime.
 * No array, buffer or view is returned, even to the extraction implementation.
 */
export class NumericColumns {
  #starts: Float64Array;
  #ends: Float64Array;
  #queries: Uint32Array;
  #subjects: Uint32Array;
  constructor(context: Context) {
    const { snapshot, features } = context;
    this.#starts = new Float64Array(snapshot.features.length);
    this.#ends = new Float64Array(snapshot.features.length);
    this.#queries = new Uint32Array(snapshot.anchorPairs.length);
    this.#subjects = new Uint32Array(snapshot.anchorPairs.length);
    // Coordinates have already passed the shared generated/biological contract.
    // Float64 assignment preserves every accepted integer, including negative zero.
    for (let i = 0; i < snapshot.features.length; i++) {
      this.#starts[i] = snapshot.features[i]!.start;
      this.#ends[i] = snapshot.features[i]!.end;
    }
    const checked = (ordinal: number | undefined, pair: number): number => {
      // Uint32 assignment alone would silently truncate. Check before narrowing.
      if (
        ordinal === undefined ||
        !Number.isSafeInteger(ordinal) ||
        ordinal < 0 ||
        ordinal > 0xffffffff ||
        ordinal >= snapshot.features.length
      )
        fail("invalid-endpoint", ["anchorPairs", pair]);
      return ordinal;
    };
    for (let i = 0; i < snapshot.anchorPairs.length; i++) {
      const pair = snapshot.anchorPairs[i]!;
      this.#queries[i] = checked(
        scoped(features, pair.query.annotationSetId, pair.query.featureId),
        i,
      );
      this.#subjects[i] = checked(
        scoped(features, pair.subject.annotationSetId, pair.subject.featureId),
        i,
      );
    }
  }
  start(ordinal: number): number {
    return this.#starts[ordinal]!;
  }
  end(ordinal: number): number {
    return this.#ends[ordinal]!;
  }
  query(ordinal: number): number {
    return this.#queries[ordinal]!;
  }
  subject(ordinal: number): number {
    return this.#subjects[ordinal]!;
  }
  bytes(): number {
    return (
      this.#starts.byteLength +
      this.#ends.byteLength +
      this.#queries.byteLength +
      this.#subjects.byteLength
    );
  }
}
