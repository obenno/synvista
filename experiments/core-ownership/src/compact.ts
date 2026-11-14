import { numeric, type Backing, type Numeric } from "./numeric.js";
import { deepFreeze } from "./ownership.js";
import type { ReadonlyDataset } from "./types.js";

// Preorder JSON token store. No serialized JSON (negative zero must survive), row cache,
// or retained canonical object graph. All numeric containers use matched backing.
export function compactDataset(input: ReadonlyDataset, backing: Backing) {
  const tags: number[] = [],
    values: number[] = [],
    ends: number[] = [],
    keys: number[] = [];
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
  function encode(value: unknown, key = ""): number {
    const i = tags.length;
    keys.push(intern(key));
    values.push(0);
    ends.push(0);
    if (value === null) tags.push(0);
    else if (typeof value === "boolean") {
      tags.push(1);
      values[i] = value ? 1 : 0;
    } else if (typeof value === "number") {
      tags.push(2);
      values[i] = value;
    } else if (typeof value === "string") {
      tags.push(3);
      values[i] = intern(value);
    } else if (Array.isArray(value)) {
      tags.push(4);
      for (const child of value) encode(child);
    } else {
      tags.push(5);
      for (const [key, child] of Object.entries(value as object)) encode(child, key);
    }
    ends[i] = tags.length;
    return i;
  }
  encode(input);
  const type = numeric(tags, backing, true),
    scalar = numeric(values, backing),
    end = numeric(ends, backing, true),
    key = numeric(keys, backing, true);
  // Decoder closures live in a separate activation: neither caller rows nor the
  // builder's ordinary arrays/interning map can be captured by returned handles.
  return compactView(type, scalar, end, key, strings, backing);
}

function compactView(
  type: Numeric,
  scalar: Numeric,
  end: Numeric,
  key: Numeric,
  strings: string[],
  backing: Backing,
) {
  function decode(i: number): unknown {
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
        const out = [];
        for (let j = i + 1; j < end[i]!; j = end[j]!) out.push(decode(j));
        return out;
      }
      case 5: {
        const out = {};
        for (let j = i + 1; j < end[i]!; j = end[j]!)
          Object.defineProperty(out, strings[key[j]!]!, {
            value: decode(j),
            enumerable: true,
            writable: true,
            configurable: true,
          });
        return out;
      }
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
        get: () => deepFreeze(decode(node)),
      });
      continue;
    }
    const offsets: number[] = [];
    for (let j = i + 1; j < end[i]!; j = end[j]!) offsets.push(j);
    const addresses = numeric(offsets, backing, true);
    collectionOrdinals += addresses.length;
    const array = new Proxy(new Array(addresses.length), {
      has: (target, property) =>
        typeof property === "string" && /^(0|[1-9][0-9]*)$/.test(property)
          ? Number(property) < addresses.length
          : Reflect.has(target, property),
      get: (target, property, receiver) =>
        typeof property === "string" && /^(0|[1-9][0-9]*)$/.test(property)
          ? Number(property) < addresses.length
            ? deepFreeze(decode(addresses[Number(property)]!))
            : undefined
          : Reflect.get(target, property, receiver),
    });
    Object.defineProperty(root, property, { enumerable: true, value: array });
  }
  return {
    data: root as unknown as ReadonlyDataset,
    snapshot: () => deepFreeze(decode(0)) as ReadonlyDataset,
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
