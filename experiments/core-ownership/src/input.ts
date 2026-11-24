// Derivative of T04 json-input.ts; deterministic limits and resource diagnostics added.
import { diagnostic } from "./ownership.js";
import type { Diagnostic } from "./types.js";
import { resourceLimits, boundedDiagnostics } from "./limits.js";
export { resourceLimits } from "./limits.js";

export function detachJson(
  input: unknown,
  construction: "descriptor" | "dense" = "descriptor",
): { value: unknown; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const ancestors = new Set<object>(),
    copies = new WeakMap<object, unknown>();
  let nodes = 0,
    units = 0,
    bytes = 0,
    records = 0;
  function reject(path: (string | number)[], message: string, code = "invalid-shape"): null {
    if (diagnostics.length <= resourceLimits.diagnostics)
      diagnostics.push(diagnostic(input, code, path, message));
    return null;
  }
  function visit(value: unknown, path: (string | number)[]): unknown {
    if (diagnostics.length > resourceLimits.diagnostics) return null;
    if (++nodes > resourceLimits.nodes || path.length > resourceLimits.depth)
      return reject(path, "Input exceeds the explicit node/depth limit.", "resource-limit");
    // Defined lossless value-accounting budget: one tag per node, Float64 numbers,
    // UTF-16 strings/keys plus Uint32 lengths, container count per object/array.
    bytes +=
      1 +
      (typeof value === "number"
        ? 8
        : typeof value === "string"
          ? 4 + 2 * value.length
          : value !== null && typeof value === "object"
            ? 4
            : 0);
    if (bytes > resourceLimits.losslessValueBytes)
      return reject(path, "Lossless value byte budget exceeded.", "resource-limit");
    if (typeof value === "string") {
      units += value.length;
      return units <= resourceLimits.stringCodeUnits
        ? value
        : reject(path, "Input exceeds string limit.", "resource-limit");
    }
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number")
      return Number.isFinite(value) ? value : reject(path, "JSON numbers must be finite.");
    if (typeof value !== "object")
      return reject(path, "Expected JSON; undefined, symbols, bigint and functions are invalid.");
    if (ancestors.has(value)) return reject(path, "Cycles are not JSON content.");
    const array = Array.isArray(value),
      prototype = Object.getPrototypeOf(value);
    if (
      array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null
    )
      return reject(path, "Only plain objects/arrays are accepted.");
    const length = array ? (Object.getOwnPropertyDescriptor(value, "length")!.value as number) : 0;
    if (length > resourceLimits.ordinal)
      return reject(path, "Array exceeds ordinal limit.", "resource-limit");
    if (array && path.length === 1) {
      records += length;
      if (length > resourceLimits.collectionRows || records > resourceLimits.totalRecords)
        return reject(path, "Canonical collection/total record limit exceeded.", "resource-limit");
    }
    const existing = copies.get(value),
      result: unknown[] | Record<string, unknown> =
        (existing as unknown[] | Record<string, unknown> | undefined) ?? (array ? [] : {});
    if (existing === undefined) copies.set(value, result);
    ancestors.add(value);
    for (const key of Reflect.ownKeys(value)) {
      if (array && key === "length") continue;
      if (typeof key === "symbol") {
        reject(path, "Symbol keys are not JSON.");
        continue;
      }
      if (!array) {
        units += key.length;
        bytes += 4 + 2 * key.length;
        if (units > resourceLimits.stringCodeUnits || bytes > resourceLimits.losslessValueBytes) {
          reject([...path, key], "Object-key byte/string budget exceeded.", "resource-limit");
          break;
        }
      }
      const element = array ? Number(key) : key;
      if (
        array &&
        (String(element) !== key ||
          typeof element !== "number" ||
          !Number.isInteger(element) ||
          element < 0 ||
          element >= length)
      ) {
        reject([...path, key], "Extra array properties are invalid.");
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      if (!("value" in descriptor) || !descriptor.enumerable) {
        reject(
          [...path, element],
          "Only enumerable data properties are allowed; accessors are not executed.",
        );
        continue;
      }
      const copied = visit(descriptor.value, [...path, element]);
      if (construction === "dense" && key !== "__proto__")
        (result as Record<string, unknown>)[key] = copied;
      else
        Object.defineProperty(result, key, {
          value: copied,
          enumerable: true,
          writable: true,
          configurable: true,
        });
    }
    if (array && Object.keys(result).length !== length) reject(path, "Sparse arrays are invalid.");
    ancestors.delete(value);
    return result;
  }
  const value = visit(input, []);
  return { value, diagnostics: boundedDiagnostics(diagnostics) };
}
