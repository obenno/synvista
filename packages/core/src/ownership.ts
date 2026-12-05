// Derived from CO-A and reviewed T04 ownership/diagnostics (MIT).
import type { Diagnostic, Result, DeepReadonly } from "./types.js";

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
export const success = <T>(value: T, diagnostics: Diagnostic[] = []): Result<T> =>
  deepFreeze({ ok: true, value: value as DeepReadonly<T>, diagnostics });
export const failure = (diagnostics: Diagnostic[]): Extract<Result<never>, { ok: false }> =>
  deepFreeze({ ok: false, diagnostics });
