// Dense JSON snapshot detachment and generated schema interpreter derived from CO-A (MIT).
import { schemaVersion, shapes } from "./generated.js";
import { datasetDiagnostic, diagnostic, failure, success } from "./results.js";
import { validateSemantics, type SemanticIndexes } from "./semantics.js";
import type {
  BlockId,
  CircularLayoutOptions,
  DensityLayoutOptions,
  Diagnostic,
  DotplotLayoutOptions,
  FeatureRef,
  LayoutOptions,
  MicroLayoutOptions,
  OneBestHitRequest,
  OperationFailure,
  ReadonlyDataset,
  RegionRequest,
  ValidationResult,
} from "./types.js";

type Row = Record<string, unknown>;
type DetachFrame = {
  source: object;
  target: Row | unknown[];
  keys: (string | symbol)[];
  next: number;
  length: number | undefined;
  elements: number;
  errorsBefore: number;
};

const functionSource = Function.prototype.toString;
const objectSource = functionSource.call(Object);
const arraySource = functionSource.call(Array);

function hasIntrinsicConstructor(prototype: object, source: string): boolean {
  // Read descriptors, not caller-supplied constructor or toString properties.
  const constructor: unknown = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  return (
    typeof constructor === "function" &&
    Object.getOwnPropertyDescriptor(constructor, "prototype")?.value === prototype &&
    functionSource.call(constructor) === source
  );
}

function isJsonPrototype(prototype: object | null, array: boolean): boolean {
  if (array)
    return (
      prototype === Array.prototype ||
      (Array.isArray(prototype) && hasIntrinsicConstructor(prototype, arraySource))
    );
  return (
    prototype === null ||
    prototype === Object.prototype ||
    (Object.getPrototypeOf(prototype) === null && hasIntrinsicConstructor(prototype, objectSource))
  );
}

function comparePaths(a: Diagnostic, b: Diagnostic): number {
  for (let i = 0; i < Math.min(a.path.length, b.path.length); ++i) {
    const left = a.path[i]!;
    const right = b.path[i]!;
    if (left === right) continue;
    if (typeof left === "number" && typeof right === "number") return left - right;
    if (typeof left !== typeof right) return typeof left === "number" ? -1 : 1;
    return left < right ? -1 : 1;
  }
  return (
    a.path.length - b.path.length || (a.message < b.message ? -1 : a.message > b.message ? 1 : 0)
  );
}

/** Copy only own enumerable JSON data; never use getters, toJSON, or input iterators. */
function detachJson(
  input: unknown,
  includeDatasetRecord: boolean,
): { value: unknown; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const copies = new WeakMap<object, DetachFrame["target"]>();
  const ancestors = new Set<object>();
  const stack: DetachFrame[] = [];
  const path: (string | number)[] = [];

  function reject(message: string): undefined {
    diagnostics.push(
      includeDatasetRecord
        ? datasetDiagnostic(input, "invalid-shape", path, message)
        : diagnostic("invalid-shape", path, message),
    );
    return undefined;
  }

  function start(value: unknown): unknown {
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number")
      return Number.isFinite(value) ? value : reject("JSON numbers must be finite.");
    if (typeof value !== "object") return reject("Expected a JSON value.");
    if (ancestors.has(value)) return reject("Cycles are not JSON content.");
    const existing = copies.get(value);
    if (existing) return existing;

    let frame: DetachFrame;
    try {
      const array = Array.isArray(value);
      if (!isJsonPrototype(Object.getPrototypeOf(value), array))
        return reject("Only plain objects and ordinary arrays are accepted.");
      const length: unknown = array
        ? Object.getOwnPropertyDescriptor(value, "length")?.value
        : undefined;
      if (
        array &&
        (typeof length !== "number" ||
          !Number.isInteger(length) ||
          length < 0 ||
          length > 0xffffffff)
      )
        return reject("Invalid array length.");
      frame = {
        source: value,
        target: array ? [] : {},
        keys: Reflect.ownKeys(value),
        next: 0,
        length: array ? (length as number) : undefined,
        elements: 0,
        errorsBefore: diagnostics.length,
      };
    } catch {
      return reject("Input object could not be inspected.");
    }
    ancestors.add(value);
    stack.push(frame);
    return frame.target;
  }

  const value = start(input);
  while (stack.length) {
    const frame = stack[stack.length - 1]!;
    const key = frame.keys[frame.next++];
    if (key === undefined) {
      if (frame.length !== undefined && frame.elements !== frame.length)
        reject("Sparse arrays are invalid.");
      Object.freeze(frame.target);
      // Reuse only valid copies. Invalid aliases need diagnostics at each path.
      if (diagnostics.length === frame.errorsBefore) copies.set(frame.source, frame.target);
      ancestors.delete(frame.source);
      stack.pop();
      path.pop();
      continue;
    }
    if (typeof key === "symbol") {
      reject("Symbol keys are not JSON.");
      continue;
    }
    let segment: string | number = key;
    if (frame.length !== undefined) {
      if (key === "length") continue;
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= frame.length || String(index) !== key) {
        path.push(key);
        reject("Extra array properties are invalid.");
        path.pop();
        continue;
      }
      frame.elements++;
      segment = index;
    }
    path.push(segment);
    let descriptor: PropertyDescriptor | undefined;
    try {
      descriptor = Object.getOwnPropertyDescriptor(frame.source, key);
    } catch {
      reject("Input property could not be inspected.");
      path.pop();
      continue;
    }
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      reject("Only enumerable data properties are allowed; accessors are not executed.");
      path.pop();
      continue;
    }

    const depth = stack.length;
    const copied = start(descriptor.value);
    // An inherited setter (including __proto__) is not a data field on our copy.
    if (key in frame.target)
      Object.defineProperty(frame.target, key, { value: copied, enumerable: true });
    else (frame.target as Row)[key] = copied; // Dense writes for ordinary row fields and array slots.
    if (stack.length === depth) path.pop();
  }
  // Copying retains object insertion order; error order does not depend on it.
  return { value, diagnostics: diagnostics.sort(comparePaths) };
}

type Shape = {
  readonly $ref?: string;
  readonly anyOf?: readonly Shape[];
  readonly const?: unknown;
  readonly enum?: readonly unknown[];
  readonly type?: string | readonly string[];
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minLength?: number;
  readonly pattern?: string;
  readonly minItems?: number;
  readonly items?: Shape;
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, Shape>>;
  readonly additionalProperties?: false | Shape;
};
type Path = { readonly key: string | number; readonly parent: Path | undefined };
type Visit = { value: unknown; shape: Shape; path: Path | undefined };
type ArrayFrame = { array: unknown[]; items: Shape; path: Visit["path"]; next: number };
type ObjectFrame = {
  record: Record<string, unknown>;
  keys: string[];
  shape: Shape;
  path: Visit["path"];
  next: number;
};

function hasType(value: unknown, type: Shape["type"]): boolean {
  const actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  const matches = (expected: string) =>
    expected === actual || (expected === "integer" && Number.isInteger(value));
  return type === undefined || (typeof type === "string" ? matches(type) : type.some(matches));
}

function hasLength(value: string, minimum: number): boolean {
  if (minimum <= 1) return value.length >= minimum;
  for (const _ of value) if (--minimum === 0) return true; // JSON Schema counts Unicode code points.
  return false;
}

/** Validate owned JSON (always detached first by this module) against the structural dialect. */
function structuralDiagnostics(
  input: unknown,
  name: keyof typeof shapes,
  includeDatasetRecord: boolean,
): Diagnostic[] {
  const root: Shape = shapes[name];
  const errors: Diagnostic[] = [];
  const references = new Map<string, Shape>();
  const patterns = new Map<string, RegExp>();
  const work: (Visit | ArrayFrame | ObjectFrame)[] = [
    { value: input, shape: root, path: undefined },
  ];

  function error(path: Path | undefined, message: string) {
    const segments: (string | number)[] = [];
    for (let at = path; at; at = at.parent) segments.push(at.key);
    const reversed = segments.reverse();
    errors.push(
      includeDatasetRecord
        ? datasetDiagnostic(input, "invalid-shape", reversed, message)
        : diagnostic("invalid-shape", reversed, message),
    );
  }

  function resolve(reference: string): Shape {
    const prior = references.get(reference);
    if (prior) return prior;
    let target: unknown = root;
    if (reference !== "#")
      for (const token of reference.slice(2).split("/"))
        target = (target as Record<string, unknown>)[token.replace(/~1/g, "/").replace(/~0/g, "~")];
    const resolved = target as Shape;
    references.set(reference, resolved);
    return resolved;
  }

  while (work.length) {
    const frame = work.pop()!;
    if ("array" in frame) {
      if (frame.next < frame.array.length) {
        const key = frame.next++;
        work.push(frame, {
          value: frame.array[key],
          shape: frame.items,
          path: { key, parent: frame.path },
        });
      }
      continue;
    }
    if ("record" in frame) {
      const key = frame.keys[frame.next++];
      if (key !== undefined) {
        work.push(frame);
        const { properties, additionalProperties } = frame.shape;
        const path = { key, parent: frame.path };
        const child =
          properties && Object.hasOwn(properties, key) ? properties[key] : additionalProperties;
        if (child === false) error(path, "Unknown field.");
        else if (child) work.push({ value: frame.record[key], shape: child, path });
      }
      continue;
    }

    let { shape } = frame;
    const { value, path } = frame;
    if (shape.$ref) shape = resolve(shape.$ref);
    // The generator checks that runtime union types are disjoint, so a branch
    // can be chosen without recursion, trial validation or losing the field path.
    if (shape.anyOf) {
      const branch = shape.anyOf.find((candidate) => hasType(value, candidate.type));
      if (!branch) {
        error(path, "Value does not match an allowed shape.");
        continue;
      }
      shape = branch;
    }
    if (!hasType(value, shape.type)) error(path, "Unexpected value type.");
    else if (Object.hasOwn(shape, "const") && value !== shape.const)
      error(path, "Unexpected literal.");
    else if (shape.enum && !shape.enum.includes(value)) error(path, "Unexpected enum value.");
    else if (typeof value === "number") {
      if (
        (shape.minimum !== undefined && value < shape.minimum) ||
        (shape.maximum !== undefined && value > shape.maximum)
      )
        error(path, "Number outside allowed bounds.");
    } else if (typeof value === "string") {
      if (shape.minLength !== undefined && !hasLength(value, shape.minLength))
        error(path, "String is too short.");
      else if (shape.pattern !== undefined) {
        const pattern = patterns.get(shape.pattern) ?? new RegExp(shape.pattern);
        patterns.set(shape.pattern, pattern);
        if (!pattern.test(value)) error(path, "String does not match the required pattern.");
      }
    } else if (Array.isArray(value)) {
      if (shape.minItems !== undefined && value.length < shape.minItems)
        error(path, "Array has too few members.");
      if (shape.items && value.length)
        work.push({ array: value, items: shape.items, path, next: 0 });
    } else if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      for (const key of shape.required ?? [])
        if (!Object.hasOwn(record, key)) error({ key, parent: path }, "Required field is absent.");
      const keys = Object.keys(record).sort();
      if (keys.length) work.push({ record, keys, shape, path, next: 0 });
    }
  }
  return errors;
}

export type OperationArguments = {
  BlockId: BlockId;
  FeatureRef: FeatureRef;
  RegionRequest: RegionRequest;
  OneBestHitRequest: OneBestHitRequest;
  LayoutOptions: LayoutOptions;
  CircularLayoutOptions: CircularLayoutOptions;
  DensityLayoutOptions: DensityLayoutOptions;
  MicroLayoutOptions: MicroLayoutOptions;
  DotplotLayoutOptions: DotplotLayoutOptions;
};

/** Enforces detachJson -> structuralDiagnostics ordering for operation arguments. */
export function parseOperationInput<Name extends keyof OperationArguments>(
  input: unknown,
  schema: Name,
): { readonly ok: true; readonly value: OperationArguments[Name] } | OperationFailure {
  const detached = detachJson(input, false);
  if (detached.diagnostics.length) return failure(detached.diagnostics);
  const errors = structuralDiagnostics(detached.value, schema, false);
  if (errors.length) return failure(errors);
  return { ok: true, value: detached.value as OperationArguments[Name] };
}

export type CheckedDataset =
  | { readonly ok: true; readonly data: ReadonlyDataset; readonly indexes: SemanticIndexes }
  | OperationFailure;

/** Shared validation path: detach -> schemaVersion gate -> structural -> semantic indexes. */
export function checkDataset(input: unknown): CheckedDataset {
  const detached = detachJson(input, true);
  const version =
    detached.value !== null && typeof detached.value === "object"
      ? Object.getOwnPropertyDescriptor(detached.value, "schemaVersion")?.value
      : undefined;
  if (typeof version === "string" && version !== schemaVersion)
    return failure([
      datasetDiagnostic(
        detached.value,
        "unsupported-schema",
        ["schemaVersion"],
        `Supported schemaVersion is ${schemaVersion}.`,
      ),
    ]);
  if (detached.diagnostics.length) return failure(detached.diagnostics);
  const shape = structuralDiagnostics(detached.value, "SyntenyDataset", true);
  if (shape.length) return failure(shape);
  // The interpreter consumes the generated schema; the authoring build proves
  // that the generated row types agree with the same source declarations.
  const data = detached.value as ReadonlyDataset;
  const semantic = validateSemantics(data);
  if (semantic.diagnostics.length) return failure(semantic.diagnostics);
  return { ok: true, data, indexes: semantic.indexes };
}

export function validateDataset(input: unknown): ValidationResult {
  const checked = checkDataset(input);
  return checked.ok ? success(checked.data) : checked;
}
