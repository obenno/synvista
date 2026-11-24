// Derived from reviewed T04 ownership/diagnostics; see provenance.json. MIT.
import type { Diagnostic, Result, DeepReadonly } from "./types.js";

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const key in value) if (Object.hasOwn(value, key)) deepFreeze(value[key as keyof T]);
    Object.freeze(value);
  }
  return value;
}
export function diagnostic(
  input: unknown,
  code: string,
  path: readonly (string | number)[],
  message: string,
): Diagnostic {
  const [collection, index] = path;
  let record: Diagnostic["record"];
  if (typeof collection === "string" && typeof index === "number") {
    record = { collection, index };
    const rows =
      input && typeof input === "object"
        ? Object.getOwnPropertyDescriptor(input, collection)?.value
        : undefined;
    const row = Array.isArray(rows)
      ? Object.getOwnPropertyDescriptor(rows, index)?.value
      : undefined;
    const id =
      row && typeof row === "object"
        ? Object.getOwnPropertyDescriptor(row, "id")?.value
        : undefined;
    if (typeof id === "string") record = { ...record, id };
  }
  return { code, severity: "error", path: [...path], ...(record ? { record } : {}), message };
}
export const success = <T>(value: T): Result<T> =>
  deepFreeze({ ok: true, value: value as DeepReadonly<T>, diagnostics: [] });
export const failure = (
  code: string,
  message: string,
  path: readonly (string | number)[] = [],
): Result<never> =>
  deepFreeze({ ok: false, diagnostics: [{ code, severity: "error", path: [...path], message }] });
