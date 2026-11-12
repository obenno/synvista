import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { completedFixture } from "./completed-fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";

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
  test(`${name}: compact selection describes the revision and separate role/pair totals`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact({ ...request, queryMode: "overlap" }));
    t.after(() => selection.dispose());
    const description = value(selection.describe());
    const counts = value(selection.counts());
    assert.deepEqual(description, {
      datasetId: "literal",
      revision: "r1",
      queryMode: "overlap",
      subjectMode: "contained",
    });
    assert.deepEqual(counts, { queryFeatures: 3, subjectFeatures: 3, anchorPairs: 3 });
    assert(Object.isFrozen(selection));
    assert(Object.isFrozen(description));
    assert(Object.isFrozen(counts));
    assert.throws(() => {
      counts.queryFeatures = 9;
    });
    assert.throws(() => {
      selection.extra = true;
    });
  });

  test(`${name}: selected-position inspection returns the original frozen records in role and pair order`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const query = [0, 1, 2].map((position) => value(selection.featureAt("query", position)));
    const subject = [0, 1, 2].map((position) => value(selection.featureAt("subject", position)));
    const pairs = [0, 1, 2].map((position) => value(selection.pairAt(position)));
    assert.deepEqual(
      query.map((row) => row.id),
      ["qA", "qU", "qB"],
    );
    assert.deepEqual(
      subject.map((row) => row.id),
      ["sA", "sU", "sB"],
    );
    assert.deepEqual(
      pairs.map((row) => row.id),
      ["pAlt", "pMain", "pB"],
    );
    assert.equal(
      query[0],
      value(prepared.lookupFeature({ annotationSetId: "query", featureId: "qA" })),
    );
    assert(Object.is(query[0].start, -0));
    assert.equal(subject[2].label, "δ\ud800");
    assert(Object.isFrozen(query[0]));
    assert(Object.isFrozen(query[0].sequence));
    assert(Object.isFrozen(pairs[0]));
    assert(Object.isFrozen(pairs[0].query));
    assert.throws(() => {
      pairs[0].query.featureId = "changed";
    });
  });

  test(`${name}: explicit materialization creates fresh frozen containers with control record identity`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const first = value(selection.materialize());
    const next = value(selection.materialize());
    const control = value(prepared.selectRegions(request));
    assert.deepEqual(first, oracle(data, request));
    assert.deepEqual(next, control);
    assert.notEqual(first, next);
    assert.notEqual(first.queryFeatures, next.queryFeatures);
    assert.notEqual(first.subjectFeatures, next.subjectFeatures);
    assert.notEqual(first.anchorPairs, next.anchorPairs);
    assert.equal(first.queryFeatures[0], value(selection.featureAt("query", 0)));
    assert.equal(first.queryFeatures[0], value(selection.featureAt("query", -0)));
    assert.equal(first.anchorPairs[0], value(selection.pairAt(-0)));
    assert.equal(first.subjectFeatures[2], control.subjectFeatures[2]);
    assert.equal(first.anchorPairs[1], control.anchorPairs[1]);
    assert(Object.isFrozen(first));
    assert(Object.isFrozen(first.queryFeatures));
    assert(Object.isFrozen(first.subjectFeatures));
    assert(Object.isFrozen(first.anchorPairs));
    assert.throws(() => {
      first.queryMode = "overlap";
    });
    assert.throws(() => {
      first.queryFeatures.push(first.queryFeatures[0]);
    });
    assert.throws(() => {
      first.subjectFeatures[0].sequence.sequenceId = "changed";
    });
    assert.equal(api.consumeFullRows(first).checksum, 2965249994);
  });

  test(`${name}: completed compact consumers preserve the frozen inspection positions, attributes and full-row checksums`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const expected = expectedConsumers(oracle(data, request));
    const inspection = value(api.consumeCompactInspection(selection));
    const full = value(api.consumeCompactFullRows(selection));
    assert.deepEqual(value(api.consumeCompactCount(selection)), expected.count);
    assert.deepEqual(inspection, expected.inspect);
    assert.deepEqual(full, expected["full-rows"]);
    assert.equal(inspection.checksum, 3334846882);
    assert.equal(full.checksum, 2965249994);
    assert.equal(inspection.queryFeatures[1], full.rows.queryFeatures[0]);
    assert(Object.isFrozen(inspection));
    assert(Object.isFrozen(inspection.positions));
    assert(Object.isFrozen(inspection.positions.query));
    assert(Object.isFrozen(inspection.positions.subject));
    assert(Object.isFrozen(inspection.positions.pairs));
    assert(Object.isFrozen(inspection.queryFeatures));
    assert(Object.isFrozen(inspection.subjectFeatures));
    assert(Object.isFrozen(inspection.anchorPairs));
    assert(Object.isFrozen(full));
    assert.notEqual(value(api.consumeCompactFullRows(selection)).rows, full.rows);
  });

  test(`${name}: diagnostic compact creation still completes the same public consumers`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const profile = value(prepared.profileCompactQuery(request));
    t.after(() => profile.value.dispose());
    assert.equal(value(api.consumeCompactInspection(profile.value)).checksum, 3334846882);
    assert.equal(value(api.consumeCompactFullRows(profile.value)).checksum, 2965249994);
    for (const duration of [
      profile.requestMs,
      profile.computeMs,
      profile.copyMs,
      profile.compactMs,
    ])
      assert(Number.isFinite(duration) && duration >= 0);
    prepared.dispose();
    assert.equal(prepared.profileCompactQuery(request).diagnostics[0].code, "disposed-instance");
  });

  for (const position of [
    -1,
    3,
    0.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    "0",
    null,
    undefined,
  ]) {
    test(`${name}: rejected selected position ${String(position)} leaves both record accessors usable`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const expected = {
        ok: false,
        diagnostics: [
          {
            code: "invalid-position",
            severity: "error",
            path: ["position"],
            message: "invalid-position",
          },
        ],
      };
      assert.deepEqual(selection.featureAt("query", position), expected);
      assert.deepEqual(selection.featureAt("subject", position), expected);
      assert.deepEqual(selection.pairAt(position), expected);
      assert.equal(value(selection.featureAt("query", 0)).id, "qA");
      assert.equal(value(selection.pairAt(0)).id, "pAlt");
    });
  }

  for (const role of ["pairs", "QUERY", "__proto__", null, undefined, 0, {}]) {
    test(`${name}: rejected selected role ${String(role)} leaves selection usable`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      assert.deepEqual(selection.featureAt(role, 0), {
        ok: false,
        diagnostics: [
          { code: "invalid-role", severity: "error", path: ["role"], message: "invalid-role" },
        ],
      });
      assert.equal(value(selection.featureAt("subject", 2)).id, "sB");
      assert.equal(value(selection.counts()).anchorPairs, 3);
    });
  }

  test(`${name}: earlier selections survive different queries and caller input mutation`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const first = value(prepared.selectCompact(request));
    t.after(() => first.dispose());
    const expected = structuredClone(oracle(data, request));
    const narrow = { query: { ...request.query, end: 4 }, subject: { ...request.subject, end: 4 } };
    const secondExpected = structuredClone(oracle(data, narrow));
    const second = value(prepared.selectCompact(narrow));
    t.after(() => second.dispose());
    data.features[2].id = "changed";
    data.features[2].sequence.sequenceId = "changed";
    data.anchorPairs.length = 0;
    data.features.length = 0;
    data.datasetId = "changed";
    data.revision = "changed";
    request.query.end = 1;
    assert.deepEqual(value(first.materialize()), expected);
    assert.deepEqual(value(second.materialize()), secondExpected);
    const next = value(prepared.selectCompact(narrow));
    t.after(() => next.dispose());
    assert.deepEqual(value(next.materialize()), secondExpected);
    assert.equal(value(first.featureAt("query", 0)).id, "qA");
    assert.equal(value(second.featureAt("query", 0)).id, "qU");
  });

  test(`${name}: identical dataset/revision labels on distinct prepared snapshots cannot alias`, (t) => {
    const original = completedFixture();
    const changed = completedFixture();
    changed.data.features[2].label = "different snapshot";
    const first = value(api.prepareFixture(original.data, backend, options));
    const second = value(api.prepareFixture(changed.data, backend, options));
    t.after(() => first.dispose());
    t.after(() => second.dispose());
    const a = value(first.selectCompact(original.request));
    const b = value(second.selectCompact(changed.request));
    t.after(() => a.dispose());
    t.after(() => b.dispose());
    assert.deepEqual(value(a.describe()), value(b.describe()));
    assert.equal(value(a.featureAt("query", 0)).label, "α");
    assert.equal(value(b.featureAt("query", 0)).label, "different snapshot");
    assert.notEqual(value(a.featureAt("query", 0)), value(b.featureAt("query", 0)));
    assert.equal(value(api.consumeCompactFullRows(a)).checksum, 2965249994);
    assert.notEqual(value(api.consumeCompactFullRows(b)).checksum, 2965249994);
  });

  test(`${name}: prepared-first disposal retains compact access and already returned rows`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const rows = value(selection.materialize());
    const feature = value(selection.featureAt("query", 0));
    prepared.dispose();
    prepared.dispose();
    assert.equal(prepared.selectCompact(request).diagnostics[0].code, "disposed-instance");
    assert.equal(prepared.selectRegions(request).diagnostics[0].code, "disposed-instance");
    assert.equal(
      prepared.lookupFeature({ annotationSetId: "query", featureId: "qA" }).diagnostics[0].code,
      "disposed-instance",
    );
    assert.deepEqual(value(selection.counts()), {
      queryFeatures: 3,
      subjectFeatures: 3,
      anchorPairs: 3,
    });
    assert.equal(value(selection.featureAt("query", 0)), feature);
    assert.equal(value(selection.pairAt(0)), rows.anchorPairs[0]);
    assert.deepEqual(value(selection.materialize()), rows);
    assert.equal(value(api.consumeCompactInspection(selection)).checksum, 3334846882);
    assert.equal(value(api.consumeCompactFullRows(selection)).checksum, 2965249994);
    selection.dispose();
    assert.equal(api.consumeFullRows(rows).checksum, 2965249994);
    assert.equal(feature.label, "α");
  });

  test(`${name}: selection-first disposal is permanent/idempotent and leaves prepared and sibling selection usable`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    const sibling = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    t.after(() => sibling.dispose());
    const rows = value(selection.materialize());
    selection.dispose();
    selection.dispose();
    const disposed = {
      ok: false,
      diagnostics: [
        { code: "disposed-selection", severity: "error", path: [], message: "disposed-selection" },
      ],
    };
    assert.deepEqual(selection.describe(), disposed);
    assert.deepEqual(selection.counts(), disposed);
    assert.deepEqual(selection.featureAt("query", 0), disposed);
    assert.deepEqual(selection.featureAt("invalid", -1), disposed);
    assert.deepEqual(selection.pairAt(0), disposed);
    assert.deepEqual(selection.materialize(), disposed);
    assert.deepEqual(api.consumeCompactCount(selection), disposed);
    assert.deepEqual(api.consumeCompactInspection(selection), disposed);
    assert.deepEqual(api.consumeCompactFullRows(selection), disposed);
    assert.deepEqual(value(sibling.materialize()), rows);
    assert.deepEqual(value(prepared.selectRegions(request)), rows);
    assert.equal(api.consumeFullRows(rows).checksum, 2965249994);
  });

  for (const [reason, badRequest] of [
    ["null mode", (request) => ({ ...request, queryMode: null })],
    ["undefined mode", (request) => ({ ...request, subjectMode: undefined })],
    ["unsupported mode", (request) => ({ ...request, queryMode: "invalid" })],
    [
      "empty interval",
      (request) => ({ ...request, query: { ...request.query, start: request.query.end } }),
    ],
    [
      "wrong role",
      (request) => ({
        ...request,
        query: { ...request.query, sequence: { assemblyId: "subject", sequenceId: "c0" } },
      }),
    ],
  ]) {
    test(`${name}: rejected ${reason} request has the row diagnostic and cannot corrupt a retained selection`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const invalid = badRequest(request);
      assert.deepEqual(prepared.selectCompact(invalid), prepared.selectRegions(invalid));
      assert.deepEqual(prepared.profileCompactQuery(invalid), prepared.selectRegions(invalid));
      assert.equal(prepared.selectCompact(invalid).ok, false);
      assert.equal(value(api.consumeCompactFullRows(selection)).checksum, 2965249994);
    });
  }
}
