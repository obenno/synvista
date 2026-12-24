// Derived from CO-A and reviewed T04 ownership/diagnostics (MIT).
import type { DeepReadonly, Diagnostic, Result } from "./types.js";

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) deepFreeze(value[i]);
    } else {
      for (const key in value) if (Object.hasOwn(value, key)) deepFreeze(value[key as keyof T]);
    }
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

/** Diagnostic for operation/option errors (never fabricates dataset collection records). */
export function diagnostic(
  code: Diagnostic["code"],
  path: readonly (string | number)[],
  message: string,
  severity: Diagnostic["severity"] = "error",
): Diagnostic {
  return { code, severity, path: [...path], message };
}

export function missingFilterId(
  field: "visibleBlockIds" | "blockIds" | "pairIds",
  index: number,
  id: string,
): Diagnostic {
  const kind = field === "pairIds" ? "anchor pair" : "block";
  return diagnostic(
    "unresolved-reference",
    [field, index],
    `Unknown ${kind} ID "${id}". Choose an existing ${kind} ID from the current revision or remove this entry.`,
  );
}

/** Diagnostic for canonical dataset ingress/semantics, attaching `{ collection, index, id? }` when applicable. */
export function datasetDiagnostic(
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

export function operationError(
  code: Diagnostic["code"],
  path: readonly (string | number)[],
  message: string,
): Extract<Result<never>, { ok: false }> {
  return failure([diagnostic(code, path, message)]);
}
