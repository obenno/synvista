import { fingerprint } from "./fingerprint.js";
import { buildOperationIndexes, type OperationIndexes } from "./operation-indexes.js";
import { success } from "./ownership.js";
import type { SemanticIndexes } from "./semantics.js";
import { buildSummary } from "./summary.js";
import type { DatasetReference, DatasetSummary, ReadonlyDataset, Result } from "./types.js";
import { checkDataset } from "./validate.js";

declare const preparedDatasetBrand: unique symbol;
export interface PreparedDataset extends DatasetReference {
  readonly fingerprint: string;
  readonly [preparedDatasetBrand]: true;
}

export interface PreparedState {
  readonly data: ReadonlyDataset;
  readonly references: Pick<SemanticIndexes, "features" | "blocks">;
  readonly operations: OperationIndexes;
  readonly summary: DatasetSummary;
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
  const operations = buildOperationIndexes(data, indexes);
  // The other reference maps have been resolved into operation indexes and need not be retained.
  const { features, blocks } = indexes;
  states.set(handle, {
    data,
    references: { features, blocks },
    operations,
    summary: buildSummary(data, operations.roles),
  });
  return success(handle);
}
