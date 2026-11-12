import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { fixture, requests } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";
import { completedFixture } from "./completed-fixture.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const backends = ["control", "dense"].flatMap((snapshotArrayBuilder) => [
  [`typescript/${snapshotArrayBuilder}`, "typescript", { snapshotArrayBuilder }],
  [`rust-wasm/${snapshotArrayBuilder}`, wasm, { snapshotArrayBuilder }],
]);
const value = (result) => {
  if (!result.ok) assert.fail(JSON.stringify(result.diagnostics));
  return result.value;
};

for (const [name, backend, options] of backends) {
  for (const seed of Array.from({ length: 12 }, (_, index) => index + 1)) {
    test(`${name}: compact completed outputs match the independent oracle across seeded requests (${seed})`, (t) => {
      const data = fixture(400 + seed * 20, seed);
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      for (const kind of ["sparse", "medium", "broad"]) {
        for (const request of requests(data, kind, 20, seed + 99)) {
          const expectedRows = oracle(data, request);
          const expected = expectedConsumers(expectedRows);
          const selection = value(prepared.selectCompact(request));
          try {
            assert.deepEqual(value(selection.materialize()), expectedRows);
            assert.deepEqual(value(api.consumeCompactCount(selection)), expected.count);
            assert.deepEqual(value(api.consumeCompactInspection(selection)), expected.inspect);
            assert.deepEqual(value(api.consumeCompactFullRows(selection)), expected["full-rows"]);
          } finally {
            selection.dispose();
          }
        }
      }
    });
  }

  test(`${name}: empty compact selection has zero counts, empty completed outputs and no valid position`, (t) => {
    const data = fixture(0);
    const request = requests(data, "sparse", 1)[0];
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const rows = value(selection.materialize());
    const expected = expectedConsumers(oracle(data, request));
    assert.deepEqual(value(selection.counts()), {
      queryFeatures: 0,
      subjectFeatures: 0,
      anchorPairs: 0,
    });
    assert.deepEqual(value(api.consumeCompactCount(selection)), expected.count);
    assert.deepEqual(value(api.consumeCompactInspection(selection)), expected.inspect);
    assert.deepEqual(value(api.consumeCompactFullRows(selection)), expected["full-rows"]);
    assert.notEqual(value(selection.materialize()).queryFeatures, rows.queryFeatures);
    assert.equal(selection.featureAt("query", 0).diagnostics[0].code, "invalid-position");
    assert.equal(selection.featureAt("subject", 0).diagnostics[0].code, "invalid-position");
    assert.equal(selection.pairAt(0).diagnostics[0].code, "invalid-position");
  });

  test(`${name}: exact UTF-16 tie ordering, half-open touching and long overlaps survive compact inspection at max-safe bounds`, (t) => {
    const data = fixture(0);
    data.sequences.forEach((sequence) => {
      sequence.length = null;
    });
    const max = Number.MAX_SAFE_INTEGER;
    for (const role of ["query", "subject"])
      for (const id of ["\ue000", "😀", "\ud800", "\udfff", "__proto__", "a\nb"])
        data.features.push({
          annotationSetId: role,
          id,
          sequence: { assemblyId: role, sequenceId: "c0" },
          start: max - 100,
          end: max - 99,
          kind: "gene",
          strand: "unknown",
        });
    data.features.push({
      annotationSetId: "query",
      id: "long",
      sequence: { assemblyId: "query", sequenceId: "c0" },
      start: -0,
      end: max,
      kind: "transcript",
      strand: "reverse",
      label: "",
    });
    data.anchorPairs = [
      {
        id: "pair",
        query: { annotationSetId: "query", featureId: "\ud800" },
        subject: { annotationSetId: "subject", featureId: "\udfff" },
      },
    ];
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const request = {
      query: {
        sequence: { assemblyId: "query", sequenceId: "c0" },
        start: max - 100,
        end: max - 99,
      },
      subject: {
        sequence: { assemblyId: "subject", sequenceId: "c0" },
        start: max - 100,
        end: max - 99,
      },
      queryMode: "overlap",
      subjectMode: "contained",
    };
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const rows = value(selection.materialize());
    assert.deepEqual(
      rows.queryFeatures.map((row) => row.id),
      ["long", "__proto__", "a\nb", "\ud800", "😀", "\udfff", "\ue000"],
    );
    assert.deepEqual(
      rows.subjectFeatures.map((row) => row.id),
      ["__proto__", "a\nb", "\ud800", "😀", "\udfff", "\ue000"],
    );
    assert(Object.is(value(selection.featureAt("query", 0)).start, -0));
    assert.equal(value(selection.featureAt("query", 6)).end, max - 99);
    assert.equal(value(selection.pairAt(0)).subject.featureId, "\udfff");
    assert.deepEqual(rows, oracle(data, request));
    assert.deepEqual(
      value(api.consumeCompactInspection(selection)),
      expectedConsumers(oracle(data, request)).inspect,
    );
    assert.deepEqual(
      value(api.consumeCompactFullRows(selection)),
      expectedConsumers(oracle(data, request))["full-rows"],
    );
    for (const offset of [101, 100, 99])
      for (const mode of ["contained", "overlap"]) {
        const nextRequest = {
          query: { ...request.query, start: max - offset, end: max - offset + 1 },
          subject: { ...request.subject, start: max - offset, end: max - offset + 1 },
          queryMode: mode,
          subjectMode: mode,
        };
        const next = value(prepared.selectCompact(nextRequest));
        try {
          assert.deepEqual(value(next.materialize()), oracle(data, nextRequest));
        } finally {
          next.dispose();
        }
      }
    assert.deepEqual(value(selection.materialize()), rows);
  });

  test(`${name}: same-annotation self-comparison preserves independent role order, signed-zero ties and swapped pairs`, (t) => {
    const { data, request } = completedFixture();
    data.comparison.subject = data.comparison.query;
    request.subject = request.query;
    data.anchorPairs = [
      {
        id: "self",
        query: { annotationSetId: "query", featureId: "qA" },
        subject: { annotationSetId: "query", featureId: "qA" },
      },
      {
        id: "forward",
        query: { annotationSetId: "query", featureId: "qA" },
        subject: { annotationSetId: "query", featureId: "qB" },
      },
      {
        id: "reverse",
        query: { annotationSetId: "query", featureId: "qB" },
        subject: { annotationSetId: "query", featureId: "qA" },
      },
    ];
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const expected = expectedConsumers(oracle(data, request));
    assert.deepEqual(value(api.consumeCompactFullRows(selection)), expected["full-rows"]);
    assert.deepEqual(value(api.consumeCompactInspection(selection)), expected.inspect);
    assert.equal(value(selection.featureAt("query", 0)), value(selection.featureAt("subject", 0)));
    assert(Object.is(value(selection.featureAt("subject", 0)).start, -0));
    assert.deepEqual(
      value(selection.materialize()).anchorPairs.map((row) => row.id),
      ["self", "forward", "reverse"],
    );
  });

  test(`${name}: different-annotation self-comparison keeps scoped identical IDs and negative-zero ties distinct`, (t) => {
    const data = fixture(0);
    data.comparison.subject.assemblyId = "query";
    data.annotationSets[1].assemblyId = "query";
    const row = (annotationSetId, id, start) => ({
      annotationSetId,
      id,
      sequence: { assemblyId: "query", sequenceId: "c0" },
      start,
      end: 1,
      kind: "gene",
      strand: "unknown",
    });
    data.features = [row("query", "z", -0), row("query", "a", 0), row("subject", "a", -0)];
    data.anchorPairs = [
      {
        id: "p",
        query: { annotationSetId: "query", featureId: "a" },
        subject: { annotationSetId: "subject", featureId: "a" },
      },
    ];
    const region = { sequence: { assemblyId: "query", sequenceId: "c0" }, start: 0, end: 1 };
    const request = { query: region, subject: region };
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    assert.deepEqual(
      value(selection.materialize()).queryFeatures.map((feature) => feature.id),
      ["a", "z"],
    );
    assert(Object.is(value(selection.featureAt("query", 1)).start, -0));
    assert(Object.is(value(selection.featureAt("subject", 0)).start, -0));
    assert.notEqual(
      value(selection.featureAt("query", 0)),
      value(selection.featureAt("subject", 0)),
    );
    assert.deepEqual(
      value(api.consumeCompactFullRows(selection)),
      expectedConsumers(oracle(data, request))["full-rows"],
    );
  });

  for (const queryEnd of [1, 4]) {
    test(`${name}: one empty or unmatched-only role preserves independent inspection draws and zero pairs (end ${queryEnd})`, (t) => {
      const { data, request } = completedFixture();
      request.query.end = queryEnd;
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const expected = expectedConsumers(oracle(data, request));
      assert.deepEqual(value(selection.counts()), {
        queryFeatures: queryEnd === 1 ? 0 : 1,
        subjectFeatures: 3,
        anchorPairs: 0,
      });
      assert.equal(selection.pairAt(0).diagnostics[0].code, "invalid-position");
      assert.deepEqual(value(api.consumeCompactInspection(selection)), expected.inspect);
      assert.deepEqual(value(api.consumeCompactFullRows(selection)), expected["full-rows"]);
    });
  }

  test(`${name}: compact full-row attributes distinguish absent labels from empty strings`, (t) => {
    const absent = completedFixture();
    const empty = completedFixture();
    empty.data.features[0].label = "";
    const first = value(api.prepareFixture(absent.data, backend, options));
    const second = value(api.prepareFixture(empty.data, backend, options));
    t.after(() => first.dispose());
    t.after(() => second.dispose());
    const a = value(first.selectCompact(absent.request));
    const b = value(second.selectCompact(empty.request));
    t.after(() => a.dispose());
    t.after(() => b.dispose());
    assert.equal(Object.hasOwn(value(a.featureAt("query", 1)), "label"), false);
    assert.equal(value(b.featureAt("query", 1)).label, "");
    assert.notEqual(
      value(api.consumeCompactFullRows(a)).checksum,
      value(api.consumeCompactFullRows(b)).checksum,
    );
  });
}
