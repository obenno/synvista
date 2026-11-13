import type {
  JsonValue,
  SyntenyDataset,
  DiagnosticRecord,
  OperationFailure,
  SuccessEnvelope,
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
export type Diagnostic = DeepReadonly<DiagnosticRecord>;
export type Result<T> =
  | Readonly<Omit<DeepReadonly<SuccessEnvelope>, "value"> & { value: DeepReadonly<T> }>
  | DeepReadonly<OperationFailure>;
