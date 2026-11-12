import type { Feature, Fixture, Pair } from "./contract.js";
import type { Mode } from "./input.js";
import { attempt, fail } from "./shape.js";
import type { Result } from "./shape.js";
import { materialize } from "./rows.js";
import type { ResultArrayBuilder, Selection } from "./rows.js";
import { CoordinateAccess } from "./coordinate-batch.js";
import type { CoordinateBatch, CoordinateBatchReceipt } from "./coordinate-batch.js";
import type { NumericColumns } from "./numeric-columns.js";

export interface SelectionDescription {
  readonly datasetId: string;
  readonly revision: string;
  readonly queryMode: Mode;
  readonly subjectMode: Mode;
}

export interface SelectionCounts {
  readonly queryFeatures: number;
  readonly subjectFeatures: number;
  readonly anchorPairs: number;
}

export type SelectionRole = "query" | "subject";

function positionIn(position: number, length: number): void {
  if (!Number.isSafeInteger(position) || position < 0 || position >= length)
    fail("invalid-position", ["position"]);
}

interface State {
  readonly snapshot: Fixture;
  /** Already owned: fresh TS output or the retained Wasm-to-JS copy. Never exposed. */
  readonly raw: Uint32Array;
  readonly description: SelectionDescription;
  coordinates?: CoordinateAccess;
  readonly resultArrayBuilder: ResultArrayBuilder;
  readonly numericColumns: NumericColumns | undefined;
}

class SelectionHandle {
  #state: State | undefined;
  constructor(
    snapshot: Fixture,
    args: readonly number[],
    raw: Uint32Array,
    resultArrayBuilder: ResultArrayBuilder,
    numericColumns: NumericColumns | undefined,
  ) {
    this.#state = {
      snapshot,
      raw,
      resultArrayBuilder,
      numericColumns,
      description: Object.freeze({
        datasetId: snapshot.datasetId,
        revision: snapshot.revision,
        queryMode: args[3] ? "overlap" : "contained",
        subjectMode: args[7] ? "overlap" : "contained",
      }),
    };
    Object.freeze(this);
  }
  #live(): State {
    if (!this.#state) fail("disposed-selection", []);
    return this.#state;
  }
  describe(): Result<SelectionDescription> {
    return attempt(() => this.#live().description);
  }
  /** Constant-size read after ordinal selection, not a direct count-only query. */
  counts(): Result<SelectionCounts> {
    return attempt(() => {
      const { raw } = this.#live();
      return Object.freeze({
        queryFeatures: raw[0]!,
        subjectFeatures: raw[1]!,
        anchorPairs: raw[2]!,
      });
    });
  }
  featureAt(role: SelectionRole, position: number): Result<Feature> {
    return attempt(() => {
      const { snapshot, raw } = this.#live();
      if (role !== "query" && role !== "subject") fail("invalid-role", ["role"]);
      const count = raw[role === "query" ? 0 : 1]!;
      positionIn(position, count);
      const offset = role === "query" ? 3 : 3 + raw[0]!;
      return snapshot.features[raw[offset + position]!]!;
    });
  }
  pairAt(position: number): Result<Pair> {
    return attempt(() => {
      const { snapshot, raw } = this.#live();
      positionIn(position, raw[2]!);
      return snapshot.anchorPairs[raw[3 + raw[0]! + raw[1]! + position]!]!;
    });
  }
  /** Atomic caller-owned bounds/endpoint batches; no raw ordinals or internal views escape. */
  extractCoordinates(batch: CoordinateBatch): Result<CoordinateBatchReceipt> {
    return attempt(() => {
      const state = this.#live();
      state.coordinates ??= new CoordinateAccess(state.snapshot, state.raw, state.numericColumns);
      return state.coordinates.extract(batch);
    });
  }
  /** Fresh immutable row arrays on every call; no materialization cache. */
  materialize(): Result<Selection> {
    return attempt(() => {
      const { snapshot, description, raw, resultArrayBuilder } = this.#live();
      return materialize(
        snapshot,
        description.queryMode,
        description.subjectMode,
        raw,
        resultArrayBuilder,
      );
    });
  }
  dispose(): void {
    this.#state = undefined;
  }
}

/** Opaque handle type; package consumers cannot construct or supply ordinal buffers. */
export type CompactSelection = SelectionHandle;

export function compact(
  snapshot: Fixture,
  args: readonly number[],
  raw: Uint32Array,
  resultArrayBuilder: ResultArrayBuilder,
  numericColumns: NumericColumns | undefined,
): CompactSelection {
  return new SelectionHandle(snapshot, args, raw, resultArrayBuilder, numericColumns);
}
