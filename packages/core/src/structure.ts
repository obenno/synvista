// Derived from the CO-A generated JSON Schema interpreter (MIT).
import { shapes } from "./generated.js";
import { diagnostic } from "./ownership.js";
import type { Diagnostic } from "./types.js";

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

/** Validate owned JSON against the generated and qualified structural dialect. */
export function structuralDiagnostics(input: unknown, name: keyof typeof shapes): Diagnostic[] {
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
    errors.push(diagnostic(input, "invalid-shape", segments.reverse(), message));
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
