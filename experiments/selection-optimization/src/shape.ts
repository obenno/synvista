export interface Schema {
  readonly $schema?: string;
  readonly $defs?: Readonly<Record<string, Schema>>;
  readonly $ref?: string;
  readonly title?: string;
  readonly description?: string;
  readonly type?: string | readonly string[];
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean | Schema;
  readonly propertyNames?: Schema;
  readonly items?: Schema;
  readonly anyOf?: readonly Schema[];
  readonly const?: unknown;
  readonly enum?: readonly unknown[];
  readonly minLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minItems?: number;
}

export interface Diagnostic {
  readonly code: string;
  readonly severity: "error";
  readonly path: readonly (string | number)[];
  readonly message: string;
}
export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

export class Invalid extends Error {
  constructor(
    readonly code: string,
    readonly path: readonly (string | number)[],
  ) {
    super(code);
  }
}
export function fail(code: string, path: readonly (string | number)[]): never {
  throw new Invalid(code, path);
}
export function attempt<T>(fn: () => T): Result<T> {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    return Object.freeze({
      ok: false,
      diagnostics: Object.freeze([
        Object.freeze({
          code: error.code,
          severity: "error",
          path: Object.freeze([...error.path]),
          message: error.message,
        }),
      ]),
    });
  }
}

export type SnapshotArrayBuilder = "control" | "dense";

/** One descriptor-based traversal owns the snapshot; no user getter is invoked. */
export function detach(input: unknown, arrayBuilder: SnapshotArrayBuilder = "control"): unknown {
  const active = new Set<object>();
  let nodes = 0;
  function visit(value: unknown, path: (string | number)[]): unknown {
    if (++nodes > 40_000_000 || path.length > 64) fail("resource-limit", path);
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) fail("invalid-shape", path);
      return value;
    }
    if (typeof value !== "object") fail("invalid-shape", path);
    if (active.has(value)) fail("invalid-shape", path);
    const array = Array.isArray(value);
    if (
      !array &&
      Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null
    )
      fail("invalid-shape", path);
    active.add(value);
    const keys = Reflect.ownKeys(value);
    if (keys.some((k) => typeof k !== "string")) fail("invalid-shape", path);
    const output: unknown[] | Record<string, unknown> = array ? [] : {};
    if (array && (value.length > 2_000_000 || keys.length !== value.length + 1))
      fail("resource-limit", path);
    for (const key of keys) {
      if (typeof key !== "string" || (array && key === "length")) continue;
      if (array && (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length))
        fail("invalid-shape", path);
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      if (!("value" in descriptor) || !descriptor.enumerable) fail("invalid-shape", [...path, key]);
      const child: unknown = descriptor.value;
      // Accepted array indices arrive in ascending order. Keep all inspection above
      // identical; only population changes, and freezing restores immutable indices.
      if (array && arrayBuilder === "dense")
        (output as unknown[]).push(visit(child, [...path, Number(key)]));
      else
        Object.defineProperty(output, key, {
          value: visit(child, [...path, array ? Number(key) : key]),
          enumerable: true,
        });
    }
    active.delete(value);
    return Object.freeze(output);
  }
  return visit(input, []);
}

export function checkShape(
  value: unknown,
  schema: Schema,
  root: Schema = schema,
  path: (string | number)[] = [],
): void {
  if (schema.$ref) return checkShape(value, root.$defs!.__schema0!, root, path);
  if (schema.anyOf) {
    for (const option of schema.anyOf) {
      try {
        checkShape(value, option, root, path);
        return;
      } catch (error) {
        if (!(error instanceof Invalid)) throw error;
      }
    }
    fail("invalid-shape", path);
  }
  if (Object.hasOwn(schema, "const") && value !== schema.const) fail("invalid-shape", path);
  if (schema.enum && !schema.enum.includes(value)) fail("invalid-shape", path);
  const actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  const types = typeof schema.type === "string" ? [schema.type] : schema.type;
  if (
    types &&
    !types.includes(actual) &&
    !(types.includes("integer") && actual === "number" && Number.isSafeInteger(value))
  )
    fail("invalid-shape", path);
  if (
    typeof value === "number" &&
    (!Number.isFinite(value) ||
      value < (schema.minimum ?? -Infinity) ||
      value > (schema.maximum ?? Infinity))
  )
    fail("invalid-shape", path);
  if (typeof value === "string" && schema.minLength && value.length < schema.minLength)
    fail("invalid-shape", path);
  if (Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0)) fail("invalid-shape", path);
    for (let i = 0; i < value.length; i++) checkShape(value[i], schema.items!, root, [...path, i]);
  } else if (value !== null && typeof value === "object") {
    for (const key of schema.required ?? [])
      if (!Object.hasOwn(value, key)) fail("invalid-shape", [...path, key]);
    for (const [key, child] of Object.entries(value)) {
      const next =
        schema.properties && Object.hasOwn(schema.properties, key)
          ? schema.properties[key]
          : schema.additionalProperties;
      if (next === false || next === undefined) fail("invalid-shape", [...path, key]);
      if (next !== true) checkShape(child, next, root, [...path, key]);
    }
  }
}
