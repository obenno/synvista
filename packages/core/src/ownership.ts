// Derived from CO-A and reviewed T04 ownership/diagnostics (MIT).
import { detachJson } from "./input.js";
import { getPreparedState, type PreparedDataset, type PreparedState } from "./prepare.js";
import { structuralDiagnostics } from "./structure.js";
import type {
  BlockId,
  DeepReadonly,
  Diagnostic,
  FeatureRef,
  LayoutOptions,
  RegionRequest,
  Result,
} from "./types.js";

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const key in value) if (Object.hasOwn(value, key)) deepFreeze(value[key as keyof T]);
    Object.freeze(value);
  }
  return value;
}
/** Keep a diagnostic even when host objects refuse descriptor inspection. */
function ownValue(input: unknown, key: string | number): unknown {
  try {
    if (input !== null && typeof input === "object")
      return Object.getOwnPropertyDescriptor(input, key)?.value;
  } catch {
    return undefined;
  }
  return undefined;
}

export function diagnostic(
  input: unknown,
  code: Diagnostic["code"],
  path: readonly (string | number)[],
  message: string,
  severity: Diagnostic["severity"] = "error",
): Diagnostic {
  const [collection, index] = path;
  let record: Diagnostic["record"];
  if (typeof collection === "string" && typeof index === "number") {
    record = { collection, index };
    const id = ownValue(ownValue(ownValue(input, collection), index), "id");
    if (typeof id === "string") record = { ...record, id };
  }
  return { code, severity, path: [...path], ...(record ? { record } : {}), message };
}

export function success<T>(value: T, diagnostics: Diagnostic[] = []): Result<T> {
  return deepFreeze({ ok: true, value: value as DeepReadonly<T>, diagnostics });
}

export function failure(diagnostics: Diagnostic[]): Extract<Result<never>, { ok: false }> {
  return deepFreeze({ ok: false, diagnostics });
}

export const handleMessage = "Expected a handle from prepareDataset.";

export function operationError(
  code: Diagnostic["code"],
  path: readonly (string | number)[],
  message: string,
): Extract<Result<never>, { ok: false }> {
  return failure([diagnostic(undefined, code, path, message)]);
}

export type OperationArguments = {
  BlockId: BlockId;
  FeatureRef: FeatureRef;
  RegionRequest: RegionRequest;
  LayoutOptions: LayoutOptions;
};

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
  | ReturnType<typeof failure> {
  const state = getPreparedState(handle);
  if (!state) return operationError("invalid-prepared", [], handleMessage);
  const detached = detachJson(input);
  if (detached.diagnostics.length) return failure(detached.diagnostics);
  const errors = structuralDiagnostics(detached.value, schema);
  if (errors.length) return failure(errors);
  return { ok: true, state, value: detached.value as OperationArguments[Name] };
}
