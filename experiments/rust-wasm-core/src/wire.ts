import type { Diagnostic } from "./types.js";

export const unsignedWasmPointer = (pointer: number): number => pointer >>> 0;

export const unpackWasmResponse = (
  packed: bigint,
): Readonly<{ pointer: number; length: number }> => {
  const packedUnsigned = BigInt.asUintN(64, packed);
  return Object.freeze({
    pointer: Number((packedUnsigned >> 32n) & 0xffff_ffffn),
    length: Number(packedUnsigned & 0xffff_ffffn),
  });
};

export const resourceLimits = Object.freeze({
  depth: 128,
  nodes: 300_000_000,
  stringCodeUnits: 2_000_000_000,
  collectionRows: 8_000_000,
  totalRecords: 16_000_000,
  losslessValueBytes: 8_000_000_000,
  diagnostics: 1000,
  ordinal: 0xffff_fffe,
  wasm32WireBytes: 0xffff_fff0,
});

const bounded = (diagnostics: Diagnostic[]): Diagnostic[] =>
  diagnostics.length <= resourceLimits.diagnostics
    ? diagnostics
    : [
        ...diagnostics.slice(0, resourceLimits.diagnostics - 1),
        {
          code: "resource-limit",
          severity: "error",
          path: [],
          message: "Diagnostic count exceeds the explicit limit.",
        },
      ];

const rejectDiagnostic = (
  path: readonly (string | number)[],
  message: string,
  code = "invalid-shape",
): Diagnostic => ({ code, severity: "error", path: [...path], message });

type Entry = readonly [element: string | number, key: string, value: unknown];

const entriesFor = (
  value: object,
  path: readonly (string | number)[],
  diagnostics: Diagnostic[],
): { array: boolean; length: number; entries: Entry[] } | null => {
  const array = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if (
    array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null
  ) {
    diagnostics.push(rejectDiagnostic(path, "Only plain objects/arrays are accepted."));
    return null;
  }
  const length = array ? (Object.getOwnPropertyDescriptor(value, "length")?.value as number) : 0;
  if (array && (!Number.isInteger(length) || length < 0 || length > resourceLimits.ordinal)) {
    diagnostics.push(rejectDiagnostic(path, "Array exceeds ordinal limit.", "resource-limit"));
    return null;
  }
  const entries: Entry[] = [];
  for (const key of Reflect.ownKeys(value)) {
    if (array && key === "length") continue;
    if (typeof key === "symbol") {
      diagnostics.push(rejectDiagnostic(path, "Symbol keys are not JSON."));
      continue;
    }
    const numericElement = array ? Number(key) : undefined;
    const element: string | number = array ? numericElement! : key;
    if (
      array &&
      (String(numericElement) !== key ||
        !Number.isInteger(numericElement) ||
        numericElement! < 0 ||
        numericElement! >= length)
    ) {
      diagnostics.push(rejectDiagnostic([...path, key], "Extra array properties are invalid."));
      continue;
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      diagnostics.push(
        rejectDiagnostic(
          [...path, element],
          "Only enumerable data properties are allowed; accessors are not executed.",
        ),
      );
      continue;
    }
    entries.push([element, key, descriptor.value]);
  }
  if (array && entries.length !== length)
    diagnostics.push(rejectDiagnostic(path, "Sparse arrays are invalid."));
  return { array, length, entries };
};

const canonicalCollectionPath = (path: readonly (string | number)[]): boolean =>
  path.length === 1 || (path.length === 2 && path[0] === "input");

function inspectJson(input: unknown): { byteLength: number; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const ancestors = new Set<object>();
  const references = new WeakMap<object, { id: number; arrayLength: number | null }>();
  let nextReference = 0;
  let nodes = 0;
  let units = 0;
  let accountedBytes = 0;
  let wireBytes = 0;
  let records = 0;

  const reject = (path: readonly (string | number)[], message: string, code = "invalid-shape") => {
    if (diagnostics.length <= resourceLimits.diagnostics)
      diagnostics.push(rejectDiagnostic(path, message, code));
  };

  const addWire = (bytes: number, path: readonly (string | number)[]) => {
    wireBytes += bytes;
    if (!Number.isSafeInteger(wireBytes) || wireBytes > resourceLimits.wasm32WireBytes)
      reject(path, "Lossless wire exceeds Wasm32 transfer capacity.", "resource-limit");
  };

  const checkCollection = (path: readonly (string | number)[], length: number): boolean => {
    if (!canonicalCollectionPath(path)) return true;
    records += length;
    if (length > resourceLimits.collectionRows || records > resourceLimits.totalRecords) {
      reject(path, "Canonical collection/total record limit exceeded.", "resource-limit");
      return false;
    }
    return true;
  };

  const visit = (
    value: unknown,
    path: readonly (string | number)[],
    includeWireSize: boolean,
  ): void => {
    if (diagnostics.length > resourceLimits.diagnostics) return;
    if (++nodes > resourceLimits.nodes || path.length > resourceLimits.depth) {
      reject(path, "Input exceeds the explicit node/depth limit.", "resource-limit");
      return;
    }
    accountedBytes +=
      1 +
      (typeof value === "number"
        ? 8
        : typeof value === "string"
          ? 4 + 2 * value.length
          : value !== null && typeof value === "object"
            ? 4
            : 0);
    if (accountedBytes > resourceLimits.losslessValueBytes) {
      reject(path, "Lossless value byte budget exceeded.", "resource-limit");
      return;
    }
    if (value === null || typeof value === "boolean") {
      if (includeWireSize) addWire(1, path);
      return;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        reject(path, "JSON numbers must be finite.");
        return;
      }
      if (includeWireSize) addWire(9, path);
      return;
    }
    if (typeof value === "string") {
      units += value.length;
      if (units > resourceLimits.stringCodeUnits) {
        reject(path, "Input exceeds string limit.", "resource-limit");
        return;
      }
      if (includeWireSize) addWire(5 + 2 * value.length, path);
      return;
    }
    if (typeof value !== "object") {
      reject(path, "Expected JSON; undefined, symbols, bigint and functions are invalid.");
      return;
    }
    if (ancestors.has(value)) {
      reject(path, "Cycles are not JSON content.");
      return;
    }
    const priorReference = references.get(value);
    const firstReference = priorReference === undefined;
    if (!firstReference) {
      if (includeWireSize) addWire(5, path);
      if (priorReference.arrayLength !== null) checkCollection(path, priorReference.arrayLength);
      return;
    }
    const described = entriesFor(value, path, diagnostics);
    if (!described) return;
    references.set(value, {
      id: nextReference++,
      arrayLength: described.array ? described.length : null,
    });
    if (includeWireSize) addWire(5, path);
    if (described.array && !checkCollection(path, described.length)) return;
    ancestors.add(value);
    for (const [element, key, child] of described.entries) {
      if (!described.array) {
        units += key.length;
        accountedBytes += 4 + 2 * key.length;
        if (
          units > resourceLimits.stringCodeUnits ||
          accountedBytes > resourceLimits.losslessValueBytes
        ) {
          reject([...path, key], "Object-key byte/string budget exceeded.", "resource-limit");
          break;
        }
        if (includeWireSize && firstReference) addWire(4 + 2 * key.length, [...path, key]);
      }
      visit(child, [...path, element], includeWireSize);
    }
    ancestors.delete(value);
  };

  visit(input, [], true);
  return { byteLength: wireBytes, diagnostics: bounded(diagnostics) };
}

class Writer {
  readonly #bytes: Uint8Array;
  #at = 0;

  constructor(length: number) {
    this.#bytes = new Uint8Array(length);
  }

  u8(value: number) {
    this.#bytes[this.#at++] = value & 0xff;
  }

  u32(value: number) {
    new DataView(this.#bytes.buffer).setUint32(this.#at, value, true);
    this.#at += 4;
  }

  f64(value: number) {
    new DataView(this.#bytes.buffer).setFloat64(this.#at, value, true);
    this.#at += 8;
  }

  string(value: string) {
    this.u32(value.length);
    const view = new DataView(this.#bytes.buffer);
    for (let index = 0; index < value.length; index++) {
      view.setUint16(this.#at, value.charCodeAt(index), true);
      this.#at += 2;
    }
  }

  finish(): Uint8Array {
    if (this.#at !== this.#bytes.byteLength) throw new Error("Wire size calculation drifted.");
    return this.#bytes;
  }
}

export function encodeJson(input: unknown): { bytes?: Uint8Array; diagnostics: Diagnostic[] } {
  const inspected = inspectJson(input);
  if (inspected.diagnostics.length) return { diagnostics: inspected.diagnostics };
  let writer: Writer;
  try {
    writer = new Writer(inspected.byteLength);
  } catch {
    return {
      diagnostics: [rejectDiagnostic([], "Lossless wire allocation failed.", "resource-limit")],
    };
  }
  const references = new WeakMap<object, number>();
  const descriptions = new WeakMap<object, ReturnType<typeof entriesFor>>();
  let nextReference = 0;
  const describe = (object: object) => {
    const existing = descriptions.get(object);
    if (existing) return existing;
    const diagnostics: Diagnostic[] = [];
    const described = entriesFor(object, [], diagnostics);
    if (
      !described ||
      diagnostics.length ||
      described.entries.some(([, key, value]) => {
        const descriptor = Object.getOwnPropertyDescriptor(object, key);
        return (
          !descriptor ||
          !("value" in descriptor) ||
          !descriptor.enumerable ||
          descriptor.value !== value
        );
      })
    )
      throw new Error("Validated wire object changed before encoding.");
    descriptions.set(object, described);
    return described;
  };
  const visit = (value: unknown): void => {
    if (value === null) {
      writer.u8(0);
      return;
    }
    if (value === false) {
      writer.u8(1);
      return;
    }
    if (value === true) {
      writer.u8(2);
      return;
    }
    if (typeof value === "number") {
      writer.u8(3);
      writer.f64(value);
      return;
    }
    if (typeof value === "string") {
      writer.u8(4);
      writer.string(value);
      return;
    }
    const object = value as object;
    const existing = references.get(object);
    if (existing !== undefined) {
      writer.u8(7);
      writer.u32(existing);
      return;
    }
    references.set(object, nextReference++);
    const described = describe(object);
    writer.u8(described.array ? 5 : 6);
    writer.u32(described.entries.length);
    for (const [, key, child] of described.entries) {
      if (!described.array) writer.string(key);
      visit(child);
    }
  };
  try {
    visit(input);
    return { bytes: writer.finish(), diagnostics: [] };
  } catch (error) {
    return {
      diagnostics: [
        rejectDiagnostic(
          [],
          `Input changed during lossless encoding: ${
            error instanceof Error ? error.message : String(error)
          }`,
        ),
      ],
    };
  }
}

export function decodeWire(bytes: Uint8Array): unknown {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const references: unknown[] = [];
  let at = 0;
  const requireBytes = (length: number) => {
    if (length < 0 || at + length > view.byteLength)
      throw new Error("Rust response wire ended unexpectedly.");
  };
  const u8 = () => {
    requireBytes(1);
    return view.getUint8(at++);
  };
  const u32 = () => {
    requireBytes(4);
    const value = view.getUint32(at, true);
    at += 4;
    return value;
  };
  const f64 = () => {
    requireBytes(8);
    const value = view.getFloat64(at, true);
    at += 8;
    return value;
  };
  const string = () => {
    const length = u32();
    requireBytes(length * 2);
    let value = "";
    const chunk = 8192;
    for (let start = 0; start < length; start += chunk) {
      const units: number[] = [];
      for (let index = start; index < Math.min(start + chunk, length); index++) {
        units.push(view.getUint16(at, true));
        at += 2;
      }
      value += String.fromCharCode(...units);
    }
    return value;
  };
  const value = (): unknown => {
    switch (u8()) {
      case 0:
        return null;
      case 1:
        return false;
      case 2:
        return true;
      case 3:
        return f64();
      case 4:
        return string();
      case 5: {
        const length = u32();
        const result: unknown[] = [];
        references.push(result);
        for (let index = 0; index < length; index++) result.push(value());
        return result;
      }
      case 6: {
        const length = u32();
        const result: Record<string, unknown> = {};
        references.push(result);
        for (let index = 0; index < length; index++) {
          const key = string();
          if (Object.hasOwn(result, key))
            throw new Error("Rust response contains a duplicate key.");
          Object.defineProperty(result, key, {
            value: value(),
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
        return result;
      }
      case 7: {
        const reference = references[u32()];
        if (reference === undefined)
          throw new Error("Rust response contains an invalid object reference.");
        return reference;
      }
      default:
        throw new Error("Rust response contains an unknown wire tag.");
    }
  };
  const result = value();
  if (at !== view.byteLength) throw new Error("Rust response wire has trailing bytes.");
  return result;
}
