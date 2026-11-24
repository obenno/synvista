import { type Backing, type Numeric } from "./numeric.js";
import { deepFreeze } from "./ownership.js";
import type { ReadonlyDataset } from "./types.js";

// Preorder JSON token store. No serialized JSON (negative zero must survive), row cache,
// or retained canonical object graph. All numeric containers use matched backing.
export function compactDataset(input: ReadonlyDataset, backing: Backing) {
  const strings: string[] = [],
    ids = new Map<string, number>();
  const intern = (s: string) => {
    let i = ids.get(s);
    if (i === undefined) {
      i = strings.length;
      strings.push(s);
      ids.set(s, i);
    }
    return i;
  };
  let tokens = 0;
  const counted = new WeakSet<object>();
  function scan(value: unknown, key = ""): void {
    tokens++;
    intern(key);
    if (typeof value === "string") intern(value);
    else if (value !== null && typeof value === "object") {
      if (counted.has(value)) return;
      counted.add(value);
      if (Array.isArray(value)) for (const child of value) scan(child);
      else
        for (const childKey in value as object)
          if (Object.hasOwn(value, childKey))
            scan((value as Record<string, unknown>)[childKey], childKey);
    }
  }
  scan(input);
  if (tokens > 0xffff_fffe) throw new RangeError("Compact token count exceeds qualified range.");
  const tags: Numeric = backing === "typed" ? new Uint32Array(tokens) : new Array(tokens),
    values: Numeric = backing === "typed" ? new Float64Array(tokens) : new Array(tokens),
    ends: Numeric = backing === "typed" ? new Uint32Array(tokens) : new Array(tokens),
    keys: Numeric = backing === "typed" ? new Uint32Array(tokens) : new Array(tokens);
  let cursor = 0;
  const encoded = new WeakMap<object, number>();
  function encode(value: unknown, key = ""): number {
    const i = cursor++;
    keys[i] = ids.get(key)!;
    values[i] = 0;
    if (value === null) tags[i] = 0;
    else if (typeof value === "boolean") {
      tags[i] = 1;
      values[i] = value ? 1 : 0;
    } else if (typeof value === "number") {
      tags[i] = 2;
      values[i] = value;
    } else if (typeof value === "string") {
      tags[i] = 3;
      values[i] = ids.get(value)!;
    } else {
      const previous = encoded.get(value as object);
      if (previous !== undefined) {
        tags[i] = 6;
        values[i] = previous;
      } else {
        encoded.set(value as object, i);
        if (Array.isArray(value)) {
          tags[i] = 4;
          for (const child of value) encode(child);
        } else {
          tags[i] = 5;
          const record = value as Record<string, unknown>;
          for (const childKey in record)
            if (Object.hasOwn(record, childKey)) encode(record[childKey], childKey);
        }
      }
    }
    ends[i] = cursor;
    return i;
  }
  encode(input);
  // Decoder closures live in a separate activation: neither caller rows nor the
  // builder's ordinary arrays/interning map can be captured by returned handles.
  return compactView(tags, values, ends, keys, strings, backing);
}

function compactView(
  type: Numeric,
  scalar: Numeric,
  end: Numeric,
  key: Numeric,
  strings: string[],
  backing: Backing,
) {
  function decode(i: number, decoded?: Map<number, unknown>): unknown {
    if (decoded?.has(i)) return decoded.get(i);
    switch (type[i]) {
      case 0:
        return null;
      case 1:
        return scalar[i] === 1;
      case 2:
        return scalar[i];
      case 3:
        return strings[scalar[i]!];
      case 4: {
        const out: unknown[] = [];
        decoded?.set(i, out);
        for (let j = i + 1; j < end[i]!; j = end[j]!) out.push(decode(j, decoded));
        return out;
      }
      case 5: {
        const out = {};
        decoded?.set(i, out);
        for (let j = i + 1; j < end[i]!; j = end[j]!)
          Object.defineProperty(out, strings[key[j]!]!, {
            value: decode(j, decoded),
            enumerable: true,
            writable: true,
            configurable: true,
          });
        return out;
      }
      case 6:
        return decode(scalar[i]!, decoded);
      default:
        throw new Error("Corrupt internal token store");
    }
  }
  const root: Record<string, unknown> = {};
  let collectionOrdinals = 0;
  for (let i = 1; i < end[0]!; i = end[i]!) {
    const property = strings[key[i]!]!,
      node = i;
    if (type[i] !== 4) {
      // Metadata is decoded on demand, without a persistent full metadata mirror.
      Object.defineProperty(root, property, {
        enumerable: true,
        get: () => deepFreeze(decode(node, new Map())),
      });
      continue;
    }
    let length = 0;
    for (let j = i + 1; j < end[i]!; j = end[j]!) length++;
    const addresses: Numeric = backing === "typed" ? new Uint32Array(length) : new Array(length);
    let at = 0;
    for (let j = i + 1; j < end[i]!; j = end[j]!) addresses[at++] = j;
    collectionOrdinals += addresses.length;
    const array = new Proxy(new Array(addresses.length), {
      has: (target, property) =>
        typeof property === "string" && /^(0|[1-9][0-9]*)$/.test(property)
          ? Number(property) < addresses.length
          : Reflect.has(target, property),
      get: (target, property, receiver) =>
        typeof property === "string" && /^(0|[1-9][0-9]*)$/.test(property)
          ? Number(property) < addresses.length
            ? deepFreeze(decode(addresses[Number(property)]!, new Map()))
            : undefined
          : Reflect.get(target, property, receiver),
    });
    Object.defineProperty(root, property, { enumerable: true, value: array });
  }
  return {
    data: root as unknown as ReadonlyDataset,
    snapshot: () => deepFreeze(decode(0, new Map())) as ReadonlyDataset,
    inventory: {
      tokens: type.length,
      strings: strings.length,
      stringCodeUnits: strings.reduce((n, s) => n + s.length, 0),
      numericElements: type.length * 4 + collectionOrdinals,
      backing,
      cacheEntries: 0,
      reconstruction: "on-demand rows; full snapshot explicit",
    },
  };
}
