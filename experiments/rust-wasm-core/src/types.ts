export type * from "../contract/generated.js";
import type {
  BlockSelection,
  DatasetSummary,
  DetailTable,
  DiagnosticRecord,
  FeatureRef,
  Inspection,
  LayoutOptionsData,
  OperationFailure,
  ParallelGeometry,
  PrepareOptionsData,
  RegionRequestData,
  RegionSelection,
  SelectionCounts,
  SyntenyDataset,
} from "../contract/generated.js";

interface ReadonlyJsonArray extends ReadonlyArray<ReadonlyJsonValue> {}
interface ReadonlyJsonObject {
  readonly [key: string]: ReadonlyJsonValue;
}
export type ReadonlyJsonValue =
  string | number | boolean | null | ReadonlyJsonArray | ReadonlyJsonObject;
export type DeepReadonly<T> = T extends object
  ? T extends ReadonlyArray<infer U>
    ? ReadonlyArray<DeepReadonly<U>>
    : { readonly [K in keyof T]: DeepReadonly<T[K]> }
  : T;
export type ReadonlyDataset = DeepReadonly<SyntenyDataset>;
export type Diagnostic = DeepReadonly<DiagnosticRecord>;
export type Result<T> =
  | Readonly<{ ok: true; value: DeepReadonly<T>; diagnostics: readonly Diagnostic[] }>
  | DeepReadonly<OperationFailure>;

export interface PreparedDataset {
  readonly datasetId: string;
  readonly revision: string;
  readonly fingerprint: string;
}

export interface CompactSelection {
  readonly datasetId: string;
  readonly revision: string;
}

export interface Core {
  validateDataset(input: unknown): Result<ReadonlyDataset>;
  prepareDataset(input: unknown, options?: PrepareOptionsData): Result<PreparedDataset>;
  exportSnapshot(handle: PreparedDataset): Result<ReadonlyDataset>;
  lookupFeature(
    handle: PreparedDataset,
    ref: FeatureRef,
  ): Result<ReadonlyDataset["features"][number]>;
  summarizeDataset(handle: PreparedDataset): Result<DatasetSummary>;
  selectRegions(handle: PreparedDataset, request: RegionRequestData): Result<RegionSelection>;
  countRegions(handle: PreparedDataset, request: RegionRequestData): Result<SelectionCounts>;
  selectBlock(handle: PreparedDataset, blockId: string): Result<BlockSelection>;
  selectRegionHandle(handle: PreparedDataset, request: RegionRequestData): Result<CompactSelection>;
  selectBlockHandle(handle: PreparedDataset, blockId: string): Result<CompactSelection>;
  selectionCounts(handle: CompactSelection): Result<SelectionCounts>;
  materializeSelection(handle: CompactSelection): Result<RegionSelection>;
  materializeBlockSelection(handle: CompactSelection): Result<BlockSelection>;
  inspectSelection(handle: CompactSelection): Result<Inspection>;
  buildRegionDetailTable(
    handle: PreparedDataset,
    request: RegionRequestData,
  ): Result<{ table: DetailTable; probe: null }>;
  layoutParallel(handle: PreparedDataset, options: LayoutOptionsData): Result<ParallelGeometry>;
  allocationInventory(handle: PreparedDataset): Result<unknown>;
  disposePrepared(handle: PreparedDataset): Result<null>;
  disposeSelection(handle: CompactSelection): Result<null>;
}
