import { fingerprint } from "./fingerprint.js";
import { success } from "./ownership.js";
import type { SemanticIndexes } from "./semantics.js";
import type { DatasetReference, ReadonlyDataset, Result } from "./types.js";
import { checkDataset } from "./validate.js";

declare const preparedDatasetBrand: unique symbol;
export interface PreparedDataset extends DatasetReference {
  readonly fingerprint: string;
  readonly [preparedDatasetBrand]: true;
}

interface PreparedState {
  readonly data: ReadonlyDataset;
  readonly indexes: SemanticIndexes;
}

// State is keyed only by the live handle (no identity/revision registry).
const states = new WeakMap<PreparedDataset, PreparedState>();

/** Private lookup for core operations added by T06. */
export function getPreparedState(handle: PreparedDataset): PreparedState | undefined {
  return states.get(handle);
}

export function prepareDataset(input: unknown): Result<PreparedDataset> {
  const checked = checkDataset(input);
  if (!checked.ok) return checked;
  const { data, indexes } = checked;
  const handle = Object.freeze({
    datasetId: data.datasetId,
    revision: data.revision,
    fingerprint: fingerprint(data),
  }) as PreparedDataset;
  states.set(handle, { data, indexes });
  return success(handle);
}
