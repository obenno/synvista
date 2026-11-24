import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  incrementalSHA256,
  browserIdentity,
  verifyBrowserHash,
} from "../consumers/browser-identity.mjs";
import { jsonIdentity, independentFingerprint } from "../scripts/json-identity.mjs";
import {
  decode,
  decodeBytes,
  encode,
  matchesEncoded,
  matchesEncodedBytes,
} from "../adapters/encoding.mjs";
import { tiny } from "./fixtures.mjs";

test("independent browser SHA256 matches known literals, Node crypto and arbitrary chunk boundaries", async () => {
  assert.equal(
    incrementalSHA256().digest(),
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
  assert.equal(
    incrementalSHA256().update(new TextEncoder().encode("abc")).digest(),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  let seed = 177;
  const bytes = Uint8Array.from({ length: 131131 }, () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed >>> 24;
  });
  const h = incrementalSHA256();
  for (let at = 0; at < bytes.length;) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    const n = 1 + (seed % 1031);
    h.update(bytes.subarray(at, at + n));
    at += n;
  }
  assert.equal(h.digest(), createHash("sha256").update(bytes).digest("hex"));
  assert.throws(() => h.update(bytes), /Invalid SHA256/);
  assert.equal((await verifyBrowserHash()).partitions, 42);
});

test("bounded browser serialization matches ordinary JSON and independent canonical identity for Unicode/order/mutations", () => {
  const data = tiny();
  data.features[0].label = "\ud800😀é";
  data.features[1].start = -0;
  assert.deepEqual(browserIdentity(data), jsonIdentity(data));
  assert.equal(browserIdentity(data, true).sha256, independentFingerprint(data));
  const nested = { z: [{ b: -0, a: "\udfff😀" }], a: null };
  assert.equal(
    browserIdentity(nested, true).sha256,
    createHash("sha256").update('{"a":null,"z":[{"a":"\\udfff😀","b":0}]}').digest("hex"),
  );
  const changed = structuredClone(data);
  changed.features.reverse();
  assert.notEqual(browserIdentity(changed, true).sha256, browserIdentity(data, true).sha256);
  changed.features = structuredClone(data.features);
  changed.features[0].label = "same cardinality changed value";
  assert.notEqual(browserIdentity(changed).sha256, browserIdentity(data).sha256);
});

test("incremental persisted payload matching is byte-identical to tagged encoding", () => {
  const legacyEncode = (value) => {
    const node = (item) => {
      if (item === null) return [0];
      if (typeof item === "boolean") return [1, item];
      if (typeof item === "number") return Object.is(item, -0) ? [2] : [3, item];
      if (typeof item === "string") return [4, item];
      if (Array.isArray(item)) return [5, item.map(node)];
      return [6, Object.entries(item).map(([key, child]) => [key, node(child)])];
    };
    return JSON.stringify(node(value));
  };
  const values = [
    null,
    true,
    false,
    -0,
    0,
    12.5,
    "text\ud800😀",
    [null, -0, "x"],
    { z: [1, { a: "b" }], numeric: { 2: "two", 10: "ten" }, __proto__: null },
  ];
  for (const value of values) {
    const text = encode(value);
    assert.equal(text, legacyEncode(value));
    assert.equal(encode(decode(text)), text);
    assert.equal(matchesEncoded(value, text), true);
    assert.equal(matchesEncodedBytes(value, new TextEncoder().encode(text)), true);
    assert.equal(matchesEncoded(value, text + " "), false);
    assert.equal(matchesEncodedBytes(value, new TextEncoder().encode(text + " ")), false);
    assert.equal(matchesEncoded(value, text.slice(0, -1)), false);
    assert.equal(matchesEncodedBytes(value, new TextEncoder().encode(text.slice(0, -1))), false);
    assert.equal(matchesEncoded(value, text.replace("[", "{")), false);
    assert.equal(
      matchesEncodedBytes(value, new TextEncoder().encode(text.replace("[", "{"))),
      false,
    );
  }
});

test("direct tagged decoding matches JSON parsing semantics without an intermediate tag tree", () => {
  const object = {};
  Object.defineProperty(object, "__proto__", {
    value: { escaped: '"\\\b\f\n\r\t', unicode: "é😀\ud800\udfff" },
    enumerable: true,
  });
  const values = [object, [null, true, false, -0, 0, -12.5, 1e100, "plain", "\ud800A", "A\udc00"]];
  for (const value of values) {
    const text = encode(value);
    assert.deepEqual(decode(text), value);
    assert.deepEqual(decodeBytes(new TextEncoder().encode(text)), value);
  }
  const decoded = decode(encode(object));
  assert.deepEqual(Object.getOwnPropertyDescriptor(decoded, "__proto__"), {
    value: object.__proto__,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  assert.equal(decode(' [ 4 , "escaped\\/slash" ] '), "escaped/slash");
  assert.equal(
    decodeBytes(new TextEncoder().encode(' [ 4 , "escaped\\/slash" ] ')),
    "escaped/slash",
  );
  assert.deepEqual(
    decodeBytes(
      new TextEncoder().encode(encode({ keep: 1, omit: { large: [1, 2] } })),
      new Set(["omit"]),
    ),
    { keep: 1, omit: undefined },
  );
  for (const text of ["", "[7]", "[3,01]", '[4,"\\u0xx0"]', "[5,[[0],]]"])
    assert.throws(() => decode(text), /Invalid lossless encoding/);
});

test("byte-level tagged matching follows native JSON string escaping for every UTF-16 unit", () => {
  const encoder = new TextEncoder();
  for (let code = 0; code <= 0xffff; code++) {
    const value = String.fromCharCode(code),
      text = encode(value);
    assert.equal(matchesEncodedBytes(value, encoder.encode(text)), true, `U+${code.toString(16)}`);
    assert.equal(decode(text), value, `decode U+${code.toString(16)}`);
    assert.equal(decodeBytes(encoder.encode(text)), value, `decode bytes U+${code.toString(16)}`);
  }
  for (const value of ["😀", "\ud800A", "A\udc00", "\udbff\udfff", '"\\\b\f\n\r\t']) {
    const text = encode(value);
    assert.equal(matchesEncodedBytes(value, encoder.encode(text)), true);
  }
});
