import type {
  JsonValue,
  SyntenyDataset,
  AnnotationFeature,
  DatasetSummary as DatasetSummaryShape,
  SequenceSummary as SequenceSummaryShape,
  RegionSelection as RegionSelectionShape,
  BlockSelection as BlockSelectionShape,
  DatasetReferenceData,
  DiagnosticRecord,
  OperationFailure,
  ValidationSuccess,
} from "./generated.js";
export type * from "./generated.js";

interface ReadonlyJsonArray extends ReadonlyArray<ReadonlyJsonValue> {}
interface ReadonlyJsonObject {
  readonly [key: string]: ReadonlyJsonValue;
}
export type ReadonlyJsonValue = Exclude<JsonValue, object> | ReadonlyJsonArray | ReadonlyJsonObject;
export type DeepReadonly<T> = [JsonValue] extends [T]
  ? ReadonlyJsonValue
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;
export type ReadonlyDataset = DeepReadonly<SyntenyDataset>;
export type ReadonlyFeature = DeepReadonly<AnnotationFeature>;
export type DatasetSummary = DeepReadonly<DatasetSummaryShape>;
export type SequenceSummary = DeepReadonly<SequenceSummaryShape>;
export type RegionSelection = DeepReadonly<RegionSelectionShape>;
export type BlockSelection = DeepReadonly<BlockSelectionShape>;
export type DatasetReference = DeepReadonly<DatasetReferenceData>;
export type Diagnostic = DeepReadonly<DiagnosticRecord>;
export type Result<T> =
  | Readonly<
      Omit<ValidationSuccess, "value" | "diagnostics"> & {
        value: DeepReadonly<T>;
        diagnostics: readonly Diagnostic[];
      }
    >
  | DeepReadonly<OperationFailure>;
