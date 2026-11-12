import type { Fixture } from "./contract.js";
import { fail } from "./shape.js";
import type { NumericColumns } from "./numeric-columns.js";

export interface FeatureCoordinateBatch {
  readonly start: number;
  readonly count: number;
  /** Interleaved [start, end] in base pairs; writes the first 2 * count elements. */
  readonly coordinates: Float64Array;
}
export interface PairEndpointBatch {
  readonly start: number;
  readonly count: number;
  /** Interleaved query/subject indices into the complete selected roles, not this batch. */
  readonly endpoints: Uint32Array;
}
export interface CoordinateBatch {
  readonly query: FeatureCoordinateBatch;
  readonly subject: FeatureCoordinateBatch;
  readonly pairs: PairEndpointBatch;
}
export interface CoordinateBatchReceipt {
  readonly queryFeatures: number;
  readonly subjectFeatures: number;
  readonly anchorPairs: number;
  /** Written bytes, not backing capacities or allocation/lookup overhead. */
  readonly outputBytes: number;
}

type Path = readonly (string | number)[];
const typed = Object.getPrototypeOf(Uint8Array.prototype) as object;
const getter = (prototype: object, key: PropertyKey): ((this: unknown) => unknown) =>
  Object.getOwnPropertyDescriptor(prototype, key)!.get!;
// Capture intrinsics once. Own/subclass shadows and foreign-realm prototypes do not
// establish brands, capacity, offsets or backing-storage policy.
const apply = Reflect.apply;
const brand = getter(typed, Symbol.toStringTag);
const bufferOf = getter(typed, "buffer");
const lengthOf = getter(typed, "length");
const offsetOf = getter(typed, "byteOffset");
const bufferLength = getter(ArrayBuffer.prototype, "byteLength");
const resizable = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "resizable")?.get;
const values = Uint8Array.prototype.values;

/** Accepted records have exactly these own enumerable data slots, never accessors. */
export function slots(
  input: unknown,
  keys: readonly string[],
  path: Path,
  role = false,
): unknown[] {
  if (
    input === null ||
    typeof input !== "object" ||
    (Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null)
  )
    fail("invalid-batch", path);
  for (const key of Reflect.ownKeys(input))
    if (typeof key !== "string" || !keys.includes(key))
      fail(role ? "invalid-role" : "invalid-batch", [...path, String(key)]);
  return keys.map((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable)
      fail("invalid-batch", [...path, key]);
    return descriptor.value as unknown;
  });
}

export interface CheckedView {
  readonly view: Float64Array | Uint32Array;
  readonly buffer: object;
  readonly begin: number;
  readonly end: number;
  readonly capacity: number;
}
interface Output extends CheckedView {
  readonly start: number;
  readonly count: number;
}

export function checkedView(
  view: unknown,
  expected: "Float64Array" | "Uint32Array",
  writes: number,
  path: Path,
): CheckedView {
  if (apply(brand, view, []) !== expected) fail("invalid-buffer", path);
  const buffer = apply(bufferOf, view, []) as object;
  try {
    apply(bufferLength, buffer, []); // Reject shared backing, even spoofed prototypes.
    if (resizable && apply(resizable, buffer, [])) fail("unsupported-storage", path);
  } catch {
    fail("unsupported-storage", path);
  }
  try {
    apply(values, view, []); // Attached empty is valid; detached empty is not.
  } catch {
    fail("unsupported-storage", path);
  }
  const capacity = apply(lengthOf, view, []) as number;
  if (capacity < writes) fail("insufficient-capacity", path);
  const begin = apply(offsetOf, view, []) as number;
  return {
    view: view as Float64Array | Uint32Array,
    buffer,
    begin,
    end: begin + writes * (expected === "Uint32Array" ? 4 : 8),
    capacity,
  };
}

export function disjoint(outputs: readonly CheckedView[], paths: readonly Path[]): void {
  for (let i = 0; i < outputs.length; i++)
    for (let j = i + 1; j < outputs.length; j++) {
      const a = outputs[i]!;
      const b = outputs[j]!;
      if (
        a.buffer === b.buffer &&
        a.begin < a.end &&
        b.begin < b.end &&
        a.begin < b.end &&
        b.begin < a.end
      )
        fail("overlapping-output", paths[j]!);
    }
}

function output(input: unknown, role: string, total: number, endpoints = false): Output {
  const slot = endpoints ? "endpoints" : "coordinates";
  const [start, count, view] = slots(input, ["start", "count", slot], [role]);
  if (!Number.isSafeInteger(start) || (start as number) < 0 || (start as number) > total)
    fail("invalid-range", [role, "start"]);
  if (
    !Number.isSafeInteger(count) ||
    (count as number) < 0 ||
    (count as number) > total - (start as number)
  )
    fail("invalid-range", [role, "count"]);
  return {
    ...checkedView(view, endpoints ? "Uint32Array" : "Float64Array", (count as number) * 2, [
      role,
      slot,
    ]),
    start: start as number,
    count: count as number,
  };
}

const key = (annotation: string, id: string): string => JSON.stringify([annotation, id]);

/** Private numeric access. Maps are selection-sized, lazy, and released with the handle. */
export class CoordinateAccess {
  #positions: readonly [Map<string | number, number>, Map<string | number, number>] | undefined;
  constructor(
    private readonly snapshot: Fixture,
    private readonly raw: Uint32Array,
    private readonly columns: NumericColumns | undefined,
  ) {}
  #maps(): readonly [Map<string | number, number>, Map<string | number, number>] {
    if (!this.#positions) {
      const maps: [Map<string | number, number>, Map<string | number, number>] = [
        new Map(),
        new Map(),
      ];
      for (let role = 0; role < 2; role++) {
        const offset = role === 0 ? 3 : 3 + this.raw[0]!;
        for (let i = 0; i < this.raw[role]!; i++) {
          const ordinal = this.raw[offset + i]!;
          if (this.columns) maps[role]!.set(ordinal, i);
          else {
            const row = this.snapshot.features[ordinal]!;
            maps[role]!.set(key(row.annotationSetId, row.id), i);
          }
        }
      }
      this.#positions = maps;
    }
    return this.#positions;
  }
  extract(batch: CoordinateBatch): CoordinateBatchReceipt {
    const [q, s, p] = slots(batch, ["query", "subject", "pairs"], [], true);
    const outputs = [
      output(q, "query", this.raw[0]!),
      output(s, "subject", this.raw[1]!),
      output(p, "pairs", this.raw[2]!, true),
    ];
    disjoint(outputs, [["query"], ["subject"], ["pairs"]]);
    const pairs = outputs[2]!;
    const pairOffset = 3 + this.raw[0]! + this.raw[1]!;
    const maps = pairs.count ? this.#maps() : undefined;
    const endpoints = (i: number): readonly [number, number] => {
      const ordinal = this.raw[pairOffset + i]!;
      const row = this.columns ? undefined : this.snapshot.anchorPairs[ordinal]!;
      const q = maps![0].get(
        this.columns
          ? this.columns.query(ordinal)
          : key(row!.query.annotationSetId, row!.query.featureId),
      );
      const s = maps![1].get(
        this.columns
          ? this.columns.subject(ordinal)
          : key(row!.subject.annotationSetId, row!.subject.featureId),
      );
      if (
        q === undefined ||
        s === undefined ||
        !Number.isSafeInteger(q) ||
        !Number.isSafeInteger(s) ||
        q < 0 ||
        s < 0 ||
        q > 0xffffffff ||
        s > 0xffffffff ||
        q >= this.raw[0]! ||
        s >= this.raw[1]!
      )
        fail("invalid-endpoint", ["pairs", i]);
      return [q, s];
    };
    // Establish the entire requested endpoint batch before the first output write.
    for (let i = 0; i < pairs.count; i++) endpoints(pairs.start + i);
    // No caller property/method reads or callbacks after preflight. All storage is
    // attached/fixed/nonshared; immutable rows and maps cannot change synchronously.
    for (let role = 0; role < 2; role++) {
      const target = outputs[role]!;
      const offset = role === 0 ? 3 : 3 + this.raw[0]!;
      for (let i = 0; i < target.count; i++) {
        const ordinal = this.raw[offset + target.start + i]!;
        if (this.columns) {
          target.view[i * 2] = this.columns.start(ordinal);
          target.view[i * 2 + 1] = this.columns.end(ordinal);
        } else {
          const row = this.snapshot.features[ordinal]!;
          target.view[i * 2] = row.start;
          target.view[i * 2 + 1] = row.end;
        }
      }
    }
    for (let i = 0; i < pairs.count; i++) {
      const [q, s] = endpoints(pairs.start + i);
      pairs.view[i * 2] = q;
      pairs.view[i * 2 + 1] = s;
    }
    return Object.freeze({
      queryFeatures: outputs[0]!.count,
      subjectFeatures: outputs[1]!.count,
      anchorPairs: pairs.count,
      outputBytes: outputs.reduce((bytes, target) => bytes + target.end - target.begin, 0),
    });
  }
}
