import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { tiny, broad, unwrap } from "./fixtures.mjs";
import { oracleRegions } from "./oracle.mjs";

test("indexed selections agree with independent scans across long overlaps, touching, modes and UTF-16 order", async () => {
  const c = await import("../dist/index.js"),
    data = tiny();
  data.features.push(
    ...["😀", "\ud800", "\ue000", "10", "2", "__proto__"].map((id) => ({
      ...data.features[0],
      id,
      start: 1,
      end: 13,
    })),
  );
  data.features.push({ ...data.features[0], id: "long", start: 0, end: 100000 });
  for (const ownership of ["rows", "compact"])
    for (const backing of ["ordinary", "typed"]) {
      const p = unwrap(
        c.prepareDataset(data, {
          ownership,
          stores: {
            coordinates: backing,
            indexes: backing,
            adjacency: backing,
            selections: backing,
          },
        }),
      );
      for (const queryMode of ["contained", "overlap"])
        for (const subjectMode of ["contained", "overlap"])
          for (const [start, end] of [
            [0, 14],
            [10, 11],
            [100, 101],
            [14, 15],
            [0, 1],
          ]) {
            const request = { ...structuredClone(broad), queryMode, subjectMode };
            request.query.start = start;
            request.query.end = end;
            assert.deepEqual(unwrap(c.selectRegions(p, request)), oracleRegions(data, request));
          }
    }
});

test("canonical fingerprints explicitly sort numeric keys and escape lone surrogates", async () => {
  const c = await import("../dist/index.js"),
    data = tiny();
  data.features[1].start = -0;
  data.provenance.transformations[0].options = JSON.parse(
    '{"2":1,"10":"\\ud800","__proto__":null}',
  );
  // Independent token emitter + platform SHA-256; no production hash helper.
  const emit = (value) =>
    value === null || typeof value !== "object"
      ? JSON.stringify(value)
      : Array.isArray(value)
        ? "[" + value.map(emit).join(",") + "]"
        : "{" +
          Object.keys(value)
            .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
            .map((k) => JSON.stringify(k) + ":" + emit(value[k]))
            .join(",") +
          "}";
  const expected = createHash("sha256").update(emit(data), "utf8").digest("hex");
  assert.equal(unwrap(c.prepareDataset(data)).fingerprint, expected);
  const zero = structuredClone(data);
  zero.features[1].start = 0;
  assert.equal(unwrap(c.prepareDataset(zero)).fingerprint, expected);
  assert.equal(
    Object.is(unwrap(c.exportSnapshot(unwrap(c.prepareDataset(data)))).features[1].start, -0),
    true,
  );
});
