import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  incrementalSHA256,
  browserIdentity,
  verifyBrowserHash,
} from "../consumers/browser-identity.mjs";
import { jsonIdentity, independentFingerprint } from "../scripts/json-identity.mjs";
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
