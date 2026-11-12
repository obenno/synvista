import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { fixture, requests } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";
import { completedFixture } from "./completed-fixture.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const backends = ["rows", "columns"].flatMap((numericSource) =>
  ["control", "dense"].flatMap((snapshotArrayBuilder) =>
    ["control", "indexed-fill"].flatMap((resultArrayBuilder) => [
      [
        `typescript/${snapshotArrayBuilder}/${resultArrayBuilder}/${numericSource}`,
        "typescript",
        { snapshotArrayBuilder, resultArrayBuilder, numericSource },
      ],
      [
        `rust-wasm/${snapshotArrayBuilder}/${resultArrayBuilder}/${numericSource}`,
        wasm,
        { snapshotArrayBuilder, resultArrayBuilder, numericSource },
      ],
    ]),
  ),
);
const value = (result) => {
  if (!result.ok) assert.fail(JSON.stringify(result.diagnostics));
  return result.value;
};
function output(q, s, p) {
  return {
    query: new Float64Array(q * 4),
    subject: new Float64Array(s * 4),
    pairEndpoints: new Uint32Array(p * 2),
    pairGeometry: new Float64Array(p * 3),
  };
}
function complete(selection, size = 2) {
  const c = value(selection.counts());
  return value(
    api.consumeCompactCoordinates(
      selection,
      {
        query: new Float64Array(size * 2),
        subject: new Float64Array((size + 1) * 2),
        pairEndpoints: new Uint32Array(size * 2),
      },
      output(c.queryFeatures, c.subjectFeatures, c.anchorPairs),
    ),
  );
}
function batches(selection, counts, size) {
  const target = {
    query: new Float64Array(size * 2),
    subject: new Float64Array(size * 2),
    pairs: new Uint32Array(size * 2),
  };
  const actual = { query: [], subject: [], pairs: [] };
  for (let start = 0; start < Math.max(...counts); start += size) {
    const count = counts.map((total) => Math.min(size, Math.max(0, total - start)));
    value(
      selection.extractCoordinates({
        query: { start: Math.min(start, counts[0]), count: count[0], coordinates: target.query },
        subject: {
          start: Math.min(start, counts[1]),
          count: count[1],
          coordinates: target.subject,
        },
        pairs: { start: Math.min(start, counts[2]), count: count[2], endpoints: target.pairs },
      }),
    );
    actual.query.push(...target.query.subarray(0, count[0] * 2));
    actual.subject.push(...target.subject.subarray(0, count[1] * 2));
    actual.pairs.push(...target.pairs.subarray(0, count[2] * 2));
  }
  return actual;
}

for (const [name, backend, options] of backends) {
  test(`${name}: profiled coordinate selection retains complete full-row semantics and captured axes after prepared disposal`, (t) => {
    const { data, request } = completedFixture();
    const ownedOptions = { ...options };
    const expected = expectedConsumers(oracle(data, request));
    const prepared = value(api.Prepared.prepare(data, backend, ownedOptions));
    t.after(() => prepared.dispose());
    const profiled = value(prepared.profileCompactQuery(request));
    const regular = value(prepared.selectCompact(request));
    t.after(() => profiled.value.dispose());
    t.after(() => regular.dispose());
    const canonical = value(prepared.lookupFeature({ annotationSetId: "query", featureId: "qA" }));
    ownedOptions.snapshotArrayBuilder = "invalid";
    ownedOptions.resultArrayBuilder = "invalid";
    prepared.dispose();
    assert.deepEqual(complete(profiled.value, 1), expected.coordinates);
    assert.deepEqual(complete(regular, 1), expected.coordinates);
    const rows = value(profiled.value.materialize());
    const next = value(profiled.value.materialize());
    assert.deepEqual(rows, expected["full-rows"].rows);
    assert.notEqual(rows, next);
    assert.notEqual(rows.queryFeatures, next.queryFeatures);
    assert.equal(rows.queryFeatures[0], canonical);
    assert.equal(next.queryFeatures[0], canonical);
    assert.deepEqual(value(api.consumeCompactFullRows(profiled.value)), expected["full-rows"]);
    assert(Object.isFrozen(rows.queryFeatures));
    assert.equal(value(regular.featureAt("query", 0)), canonical);
  });

  for (const seed of [1, 17, 31, 111]) {
    test(`${name}: bounded raw and completed geometry match independent oracle selections (seed ${seed})`, (t) => {
      const data = fixture(600 + seed, seed);
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      for (const kind of ["sparse", "medium", "broad"])
        for (const request of requests(data, kind, 12, seed + 91)) {
          const expectedRows = oracle(data, request);
          const expectedTasks = expectedConsumers(expectedRows);
          const expected = expectedTasks.coordinates;
          const selection = value(prepared.selectCompact(request));
          try {
            const raw = batches(
              selection,
              [
                expectedRows.queryFeatures.length,
                expectedRows.subjectFeatures.length,
                expectedRows.anchorPairs.length,
              ],
              7,
            );
            assert.deepEqual(
              raw.query,
              expectedRows.queryFeatures.flatMap((r) => [r.start, r.end]),
            );
            assert.deepEqual(
              raw.subject,
              expectedRows.subjectFeatures.flatMap((r) => [r.start, r.end]),
            );
            assert.deepEqual(raw.pairs, Array.from(expected.pairEndpoints));
            assert.deepEqual(complete(selection, 7), expected);
            assert.deepEqual(value(api.consumeCompactCount(selection)), expectedTasks.count);
            assert.deepEqual(value(api.consumeCompactInspection(selection)), expectedTasks.inspect);
            assert.deepEqual(
              value(api.consumeCompactFullRows(selection)),
              expectedTasks["full-rows"],
            );
            assert.deepEqual(
              value(
                api.consumeRowCoordinatesInto(
                  value(prepared.selectRegions(request)),
                  output(
                    expectedRows.queryFeatures.length,
                    expectedRows.subjectFeatures.length,
                    expectedRows.anchorPairs.length,
                  ),
                ),
              ),
              expected,
            );
          } finally {
            selection.dispose();
          }
        }
    });
  }

  for (const queryEnd of [1, 4, 10]) {
    test(`${name}: empty or unmatched-only query role retains all subject coordinates (end ${queryEnd})`, (t) => {
      const { data, request } = completedFixture();
      request.query.end = queryEnd;
      if (queryEnd === 10)
        data.features = data.features.filter((row) => row.annotationSetId === "subject");
      if (queryEnd === 10) data.anchorPairs = [];
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      assert.deepEqual(
        complete(selection, 1),
        expectedConsumers(oracle(data, request)).coordinates,
      );
    });
  }

  test(`${name}: all-empty selection accepts zero-capacity workspace/output and completes the frozen checksum`, (t) => {
    const data = fixture(0);
    const request = requests(data, "sparse", 1)[0];
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    assert.deepEqual(complete(selection, 0), expectedConsumers(oracle(data, request)).coordinates);
  });

  test(`${name}: Float64 extraction preserves literal 32-bit, 40-bit and one-base max-safe bounds`, (t) => {
    const data = fixture(0);
    data.sequences.forEach((sequence) => {
      sequence.length = null;
    });
    const max = Number.MAX_SAFE_INTEGER;
    data.features = [
      {
        annotationSetId: "query",
        id: "large32",
        sequence: { assemblyId: "query", sequenceId: "c0" },
        start: 2 ** 32 + 1,
        end: 2 ** 32 + 3,
        kind: "gene",
        strand: "unknown",
      },
      {
        annotationSetId: "query",
        id: "large40",
        sequence: { assemblyId: "query", sequenceId: "c0" },
        start: 2 ** 40 + 1,
        end: 2 ** 40 + 2,
        kind: "gene",
        strand: "unknown",
      },
      {
        annotationSetId: "query",
        id: "max",
        sequence: { assemblyId: "query", sequenceId: "c0" },
        start: max - 1,
        end: max,
        kind: "gene",
        strand: "unknown",
      },
    ];
    const request = {
      query: { sequence: { assemblyId: "query", sequenceId: "c0" }, start: 0, end: max },
      subject: { sequence: { assemblyId: "subject", sequenceId: "c0" }, start: 0, end: max },
    };
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    assert.deepEqual(
      batches(selection, [3, 0, 0], 1).query,
      [4294967297, 4294967299, 1099511627777, 1099511627778, 9007199254740990, 9007199254740991],
    );
    assert.deepEqual(complete(selection, 1), expectedConsumers(oracle(data, request)).coordinates);
  });

  test(`${name}: long positive overlap excludes touching features and preserves exact max-safe/signed-zero coordinates`, (t) => {
    const data = fixture(0);
    data.sequences.forEach((sequence) => {
      sequence.length = null;
    });
    const max = Number.MAX_SAFE_INTEGER;
    for (const role of ["query", "subject"])
      for (const [id, start, end] of [
        ["long", -0, max],
        ["above32", 2 ** 32 + 1, 2 ** 32 + 3],
        ["leftTouch", max - 20, max - 10],
        ["safe", max - 10, max],
        ["unit", max - 1, max],
      ])
        data.features.push({
          annotationSetId: role,
          id,
          sequence: { assemblyId: role, sequenceId: "c0" },
          start,
          end,
          kind: "gene",
          strand: "unknown",
        });
    data.anchorPairs = [
      {
        id: "alternative",
        query: { annotationSetId: "query", featureId: "safe" },
        subject: { annotationSetId: "subject", featureId: "long" },
      },
      {
        id: "main",
        query: { annotationSetId: "query", featureId: "safe" },
        subject: { annotationSetId: "subject", featureId: "safe" },
      },
    ];
    const region = (role) => ({
      sequence: { assemblyId: role, sequenceId: "c0" },
      start: max - 10,
      end: max,
    });
    const request = {
      query: region("query"),
      subject: region("subject"),
      queryMode: "overlap",
      subjectMode: "overlap",
    };
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const actual = batches(selection, [3, 3, 2], 2);
    assert.deepEqual(actual.query, [-0, max, max - 10, max, max - 1, max]);
    assert.deepEqual(actual.subject, [-0, max, max - 10, max, max - 1, max]);
    assert.deepEqual(actual.pairs, [1, 0, 1, 1]);
    assert(Object.is(actual.query[0], -0));
    assert.deepEqual(complete(selection, 1), expectedConsumers(oracle(data, request)).coordinates);
  });

  test(`${name}: scoped UTF-16 identities and same-assembly roles map to independent selected indices`, (t) => {
    const data = fixture(0);
    data.comparison.subject.assemblyId = "query";
    data.annotationSets[1].assemblyId = "query";
    const row = (annotationSetId, id, start) => ({
      annotationSetId,
      id,
      sequence: { assemblyId: "query", sequenceId: "c0" },
      start,
      end: 10,
      kind: "gene",
      strand: "unknown",
    });
    data.features = [
      row("query", "\ud800", -0),
      row("query", "😀", 0),
      row("query", "__proto__", 0),
      row("subject", "😀", -0),
      row("subject", "\ud800", 1),
    ];
    data.anchorPairs = [
      {
        id: "a",
        query: { annotationSetId: "query", featureId: "😀" },
        subject: { annotationSetId: "subject", featureId: "😀" },
      },
      {
        id: "b",
        query: { annotationSetId: "query", featureId: "\ud800" },
        subject: { annotationSetId: "subject", featureId: "\ud800" },
      },
    ];
    const region = { sequence: { assemblyId: "query", sequenceId: "c0" }, start: 0, end: 10 };
    const request = { query: region, subject: region };
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const actual = batches(selection, [3, 2, 2], 1);
    // Canonical pair order is the supplied a,b order, not endpoint sort order.
    assert.deepEqual(actual.pairs, [2, 0, 1, 1]);
    assert.deepEqual(actual.query, [0, 10, -0, 10, 0, 10]);
    assert.deepEqual(complete(selection, 1), expectedConsumers(oracle(data, request)).coordinates);
  });

  test(`${name}: same-annotation self-comparison maps differing selected-role subsets, not snapshot ordinals`, (t) => {
    const { data, request } = completedFixture();
    data.comparison.subject = data.comparison.query;
    request.subject = { ...request.query, start: 2, end: 8 };
    data.anchorPairs = [
      {
        id: "self",
        query: { annotationSetId: "query", featureId: "qU" },
        subject: { annotationSetId: "query", featureId: "qU" },
      },
      {
        id: "cross",
        query: { annotationSetId: "query", featureId: "qA" },
        subject: { annotationSetId: "query", featureId: "qB" },
      },
    ];
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    assert.deepEqual(batches(selection, [3, 2, 2], 1).pairs, [1, 0, 0, 1]);
    assert.deepEqual(complete(selection, 1), expectedConsumers(oracle(data, request)).coordinates);
  });

  test(`${name}: input/output mutation and interleaved queries cannot alter retained geometry`, (t) => {
    const { data, request } = completedFixture();
    const expected = expectedConsumers(oracle(data, request)).coordinates;
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const first = value(prepared.selectCompact(request));
    const sibling = value(prepared.selectCompact(request));
    const narrow = value(
      prepared.selectCompact({ ...request, query: { ...request.query, end: 4 } }),
    );
    t.after(() => first.dispose());
    t.after(() => sibling.dispose());
    t.after(() => narrow.dispose());
    const mutated = complete(first);
    mutated.query.fill(900);
    mutated.subject.fill(901);
    mutated.pairEndpoints.fill(902);
    mutated.pairGeometry.fill(903);
    data.features.length = 0;
    data.anchorPairs.length = 0;
    assert.deepEqual(complete(first), expected);
    assert.deepEqual(complete(sibling), expected);
    const next = value(prepared.selectCompact(request));
    t.after(() => next.dispose());
    assert.deepEqual(complete(next), expected);
    assert.equal(value(narrow.counts()).queryFeatures, 1);
    assert.equal(value(first.featureAt("query", 0)).start, -0);
  });

  test(`${name}: equal dataset/revision labels cannot redirect coordinate extraction to a different snapshot`, (t) => {
    const a = completedFixture();
    const b = completedFixture();
    b.data.features.find((row) => row.id === "qU").start = 1;
    const first = value(api.prepareFixture(a.data, backend, options));
    const second = value(api.prepareFixture(b.data, backend, options));
    t.after(() => first.dispose());
    t.after(() => second.dispose());
    const s1 = value(first.selectCompact(a.request));
    const s2 = value(second.selectCompact(b.request));
    t.after(() => s1.dispose());
    t.after(() => s2.dispose());
    first.dispose();
    second.dispose();
    const g1 = complete(s1, 1);
    const g2 = complete(s2, 1);
    assert.equal(g1.query[4], 2);
    assert.equal(g2.query[4], 1);
    assert.notEqual(g1.checksum, g2.checksum);
    assert.deepEqual(g1, expectedConsumers(oracle(a.data, a.request)).coordinates);
    assert.deepEqual(g2, expectedConsumers(oracle(b.data, b.request)).coordinates);
  });

  for (const order of ["prepared-first", "selection-first"]) {
    test(`${name}: coordinate access obeys ${order} disposal and leaves returned outputs owned`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      const sibling = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      t.after(() => sibling.dispose());
      const expected = expectedConsumers(oracle(data, request)).coordinates;
      const retained = complete(selection, 1);
      if (order === "prepared-first") prepared.dispose();
      else selection.dispose();
      assert.deepEqual(complete(sibling, 1), expected);
      if (order === "prepared-first") assert.deepEqual(complete(selection, 1), expected);
      selection.dispose();
      selection.dispose();
      assert.deepEqual(selection.extractCoordinates(null), {
        ok: false,
        diagnostics: [
          {
            code: "disposed-selection",
            severity: "error",
            path: [],
            message: "disposed-selection",
          },
        ],
      });
      assert.equal(
        api.consumeCompactCoordinates(selection, null, null).diagnostics[0].code,
        "disposed-selection",
      );
      assert.deepEqual(retained, expected);
      prepared.dispose();
      assert.deepEqual(complete(sibling, 1), expected);
    });
  }
}
