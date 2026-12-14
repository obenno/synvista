import { fingerprint } from "./fingerprint.js";
import { success } from "./ownership.js";
import { buildPreparedIndex, type PreparedIndex } from "./prepared-index.js";
import type { DatasetReference, ReadonlyDataset, Result } from "./types.js";
import { checkDataset } from "./validate.js";

declare const preparedDatasetBrand: unique symbol;
export interface PreparedDataset extends DatasetReference {
  readonly fingerprint: string;
  readonly [preparedDatasetBrand]: true;
}

export interface PreparedState {
  readonly data: ReadonlyDataset;
  readonly index: PreparedIndex;
}

// State is keyed only by the live handle (no identity/revision registry).
const states = new WeakMap<PreparedDataset, PreparedState>();

/** Package-private lookup; only handles created here have state. */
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
  states.set(handle, {
    data,
    index: buildPreparedIndex(data, indexes),
  });
  return success(handle);
}
