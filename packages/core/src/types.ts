import type {
  JsonValue,
  SyntenyDataset,
  AnnotationFeature,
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
