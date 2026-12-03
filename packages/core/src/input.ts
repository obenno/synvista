// Dense snapshot construction derived from CO-A input.ts (MIT).
import { diagnostic } from "./ownership.js";
import type { Diagnostic } from "./types.js";

type Row = Record<string, unknown>;
type Frame = {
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

/** Copy only own enumerable JSON data; never use getters, toJSON, or input iterators. */
export function detachJson(input: unknown): { value: unknown; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const copies = new WeakMap<object, Frame["target"]>();
  const ancestors = new Set<object>();
  const stack: Frame[] = [];
  const path: (string | number)[] = [];

  function reject(message: string): undefined {
    diagnostics.push(diagnostic(input, "invalid-shape", path, message));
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

    let frame: Frame;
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
