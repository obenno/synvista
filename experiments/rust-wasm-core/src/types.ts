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

declare const preparedDatasetBrand: unique symbol;
export interface PreparedDataset {
  readonly [preparedDatasetBrand]: never;
  readonly datasetId: string;
  readonly revision: string;
  readonly fingerprint: string;
}

declare const compactSelectionBrand: unique symbol;
export interface CompactSelection {
  readonly [compactSelectionBrand]: never;
  readonly datasetId: string;
  readonly revision: string;
}

export interface RustAllocationInventory {
  readonly canonicalOwner: "rust-rows";
  readonly canonicalRowMirror: false;
  readonly construction: "dense";
  readonly stores: Readonly<{
    coordinates: Readonly<{
      backing: "typed";
      elementType: "f64";
      length: number;
      owner: "prepared";
      consumers: readonly ("P" | "S" | "Q" | "I" | "B" | "R" | "L")[];
    }>;
    indexes: Readonly<{
      backing: "typed";
      elementType: "f64 + u32";
      length: number;
      owner: "prepared";
      consumers: readonly ("P" | "Q" | "I" | "R")[];
    }>;
    lookups: Readonly<{
      backing: "hash-map";
      keyType: "utf16";
      entryType: "usize";
      entries: number;
      keyBytes: number;
      mapBytes: number;
      ownedBytes: number;
      owner: "prepared";
      consumers: readonly ("P" | "lookup" | "I" | "B")[];
    }>;
    adjacency: Readonly<{
      backing: "typed";
      elementType: "u32";
      length: number;
      owner: "prepared";
      membershipCitationOrdinals: number;
      consumers: readonly ("P" | "Q" | "I" | "B" | "R")[];
    }>;
    selections: Readonly<{
      backing: "typed";
      elementType: "u32";
      owner: "selection";
      length: "per selection";
      retention: "pins complete Rust prepared rows and typed stores until selection disposal";
      consumers: readonly ("I" | "B" | "R")[];
    }>;
  }>;
  readonly demand: Readonly<{
    counts: Readonly<{
      featureOrdinalArrays: true;
      subjectSet: true;
      selectedPairOrObservationArrays: false;
      selectionHandle: false;
    }>;
  }>;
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
  allocationInventory(handle: PreparedDataset): Result<RustAllocationInventory>;
  disposePrepared(handle: PreparedDataset): Result<null>;
  disposeSelection(handle: CompactSelection): Result<null>;
}
