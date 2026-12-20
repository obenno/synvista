import { fingerprint } from "./fingerprint.js";
import { checkDataset, parseOperationInput, type OperationArguments } from "./ingress.js";
import { buildPreparedIndex, type PreparedIndex } from "./prepared-index.js";
import { operationError, success } from "./results.js";
import type { DatasetReference, OperationFailure, ReadonlyDataset, Result } from "./types.js";

declare const preparedDatasetBrand: unique symbol;
export interface PreparedDataset extends DatasetReference {
  readonly fingerprint: string;
  readonly [preparedDatasetBrand]: true;
}

export interface PreparedState {
  readonly data: ReadonlyDataset;
  readonly index: PreparedIndex;
}

const handleMessage = "Expected a handle from prepareDataset.";

// State is keyed only by the live handle (no identity/revision registry).
const states = new WeakMap<PreparedDataset, PreparedState>();

/** Package-private throwing lookup for operations that throw TypeError on forged handles. */
export function requirePreparedState(handle: PreparedDataset): PreparedState {
  const state = states.get(handle);
  if (!state) throw new TypeError(handleMessage);
  return state;
}

/** Package-private handle + operation-argument ingress seam. */
export function checkPreparedOperation<Name extends keyof OperationArguments>(
  handle: PreparedDataset,
  input: unknown,
  schema: Name,
):
  | {
      readonly ok: true;
      readonly state: PreparedState;
      readonly value: OperationArguments[Name];
    }
  | OperationFailure {
  const state = states.get(handle);
  if (!state) return operationError("invalid-prepared", [], handleMessage);
  const parsed = parseOperationInput(input, schema);
  if (!parsed.ok) return parsed;
  return { ok: true, state, value: parsed.value };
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
