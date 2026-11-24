import type * as Core from "../dist/index.js";
export interface PersistedTable {
  readonly name: string;
  readonly rows: number;
  readonly collection: boolean;
  readonly auxiliary: boolean;
  readonly bytes: Uint8Array;
}
export type Operations = Pick<
  typeof Core,
  | "validateDataset"
  | "prepareDataset"
  | "exportSnapshot"
  | "lookupFeature"
  | "summarizeDataset"
  | "selectRegionHandle"
  | "selectBlockHandle"
  | "selectionCounts"
  | "materializeSelection"
  | "materializeBlockSelection"
  | "inspectSelection"
  | "selectRegions"
  | "selectBlock"
  | "countRegions"
  | "layoutParallel"
  | "disposePrepared"
  | "disposeSelection"
  | "buildRegionDetailTable"
>;
export type StorageOperations = Omit<Operations, "prepareDataset"> & {
  prepareDataset(
    input: unknown,
    options?: Readonly<Record<string, never>>,
  ): ReturnType<Operations["prepareDataset"]>;
};
export type CompletedOperations = {
  [K in keyof StorageOperations]: (
    ...args: Parameters<StorageOperations[K]>
  ) => Promise<ReturnType<StorageOperations[K]>>;
};
export interface StreamPage {
  readonly collection: "queryFeatures" | "subjectFeatures" | "pairs" | "observations";
  readonly rows: readonly unknown[];
}
export interface PersistedResult {
  readonly ok: true;
  readonly diagnostics: readonly Core.Diagnostic[];
  readonly value: readonly PersistedTable[];
}
export type PersistenceResult = PersistedResult | Core.OperationFailure;
