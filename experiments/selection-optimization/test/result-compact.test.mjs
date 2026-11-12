import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { completedFixture } from "./completed-fixture.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";
import { oracle } from "../bench/oracle.mjs";
import { fixture, requests } from "../bench/fixture.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const value = (result) => {
  if (!result.ok) assert.fail(JSON.stringify(result.diagnostics));
  return result.value;
};
const backends = [
  ["typescript", "typescript"],
  ["rust-wasm", wasm],
];

for (const [name, backend] of backends)
  test(`${name}: independent dense snapshot and indexed result options complete compact and eager consumers identically`, (t) => {
    const { data, request } = completedFixture();
    const expected = expectedConsumers(oracle(data, request));
    const prepared = value(
      api.prepareFixture(data, backend, {
        snapshotArrayBuilder: "dense",
        resultArrayBuilder: "indexed-fill",
      }),
    );
    t.after(() => prepared.dispose());
    const compact = value(prepared.selectCompact(request));
    t.after(() => compact.dispose());
    const eager = value(prepared.selectRegions(request));
    assert.deepEqual(api.consumeFullRows(eager), expected["full-rows"]);
    assert.deepEqual(value(api.consumeCompactFullRows(compact)), expected["full-rows"]);
    assert.deepEqual(value(api.consumeCompactCount(compact)), expected.count);
    assert.deepEqual(value(api.consumeCompactInspection(compact)), expected.inspect);
    assert.equal(value(prepared.profileQuery(request)).resultArrayBuilder, "indexed-fill");
    assert.equal(value(compact.materialize()).queryFeatures[0], eager.queryFeatures[0]);
  });

const failure = (code, path = []) => ({
  ok: false,
  diagnostics: [{ code, severity: "error", path, message: code }],
});
const cells = backends.flatMap(([backendName, backend]) =>
  ["control", "dense"].flatMap((snapshotArrayBuilder) =>
    ["control", "indexed-fill"].map((resultArrayBuilder) => ({
      name: `${backendName}/${snapshotArrayBuilder}/${resultArrayBuilder}`,
      backend,
      options: { snapshotArrayBuilder, resultArrayBuilder },
    })),
  ),
);

for (const { name, backend, options } of cells) {
  test(`${name}: all eager and compact completed tasks preserve literal rows, independent outputs and every record identity`, (t) => {
    const { data, request } = completedFixture();
    const expected = expectedConsumers(oracle(data, request));
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const compact = value(prepared.selectCompact(request));
    t.after(() => compact.dispose());
    const eager = value(prepared.selectRegions(request));
    const materialized = value(compact.materialize());
    const completed = value(api.consumeCompactFullRows(compact));
    const repeated = value(compact.materialize());
    assert.deepEqual(value(compact.describe()), {
      datasetId: "literal",
      revision: "r1",
      queryMode: "contained",
      subjectMode: "contained",
    });
    assert.deepEqual(
      eager.queryFeatures.map((row) => row.id),
      ["qA", "qU", "qB"],
    );
    assert.deepEqual(
      eager.subjectFeatures.map((row) => row.id),
      ["sA", "sU", "sB"],
    );
    assert.deepEqual(
      eager.anchorPairs.map((row) => row.id),
      ["pAlt", "pMain", "pB"],
    );
    assert.deepEqual(api.consumeCount(eager), expected.count);
    assert.deepEqual(api.consumeInspection(eager), expected.inspect);
    assert.deepEqual(api.consumeCoordinates(eager), expected.coordinates);
    assert.deepEqual(api.consumeFullRows(eager), expected["full-rows"]);
    assert.deepEqual(value(api.consumeCompactCount(compact)), expected.count);
    assert.deepEqual(value(api.consumeCompactInspection(compact)), expected.inspect);
    assert.deepEqual(completed, expected["full-rows"]);
    assert.deepEqual(api.consumeFullRows(materialized), expected["full-rows"]);
    // Compatibility geometry from explicit full rows, not SO05 compact extraction.
    assert.deepEqual(api.consumeCoordinates(materialized), expected.coordinates);
    assert.equal(completed.checksum, 2965249994);
    assert.equal(value(api.consumeCompactInspection(compact)).checksum, 3334846882);
    for (const rows of [eager, materialized, completed.rows, repeated]) {
      assert(Object.isFrozen(rows));
      for (const key of ["queryFeatures", "subjectFeatures", "anchorPairs"]) {
        assert(Object.isFrozen(rows[key]));
        rows[key].forEach((row, position) => {
          assert(Object.isFrozen(row));
          assert.equal(row, eager[key][position]);
        });
      }
    }
    assert.notEqual(materialized, completed.rows);
    assert.notEqual(materialized, repeated);
    for (const key of ["queryFeatures", "subjectFeatures", "anchorPairs"]) {
      assert.notEqual(materialized[key], eager[key]);
      assert.notEqual(materialized[key], completed.rows[key]);
      assert.notEqual(materialized[key], repeated[key]);
    }
    eager.queryFeatures.forEach((row, position) => {
      assert.equal(row, value(compact.featureAt("query", position)));
      assert.equal(
        row,
        value(prepared.lookupFeature({ annotationSetId: row.annotationSetId, featureId: row.id })),
      );
    });
    eager.subjectFeatures.forEach((row, position) =>
      assert.equal(row, value(compact.featureAt("subject", position))),
    );
    eager.anchorPairs.forEach((row, position) =>
      assert.equal(row, value(compact.pairAt(position))),
    );
    assert(Object.is(materialized.queryFeatures[0].start, -0));
    assert.equal(Object.hasOwn(materialized.queryFeatures[1], "label"), false);
    assert.equal(materialized.queryFeatures[2].label, "");
    assert(Object.isFrozen(materialized.queryFeatures[0].sequence));
    assert(Object.isFrozen(materialized.anchorPairs[0].query));
    assert.throws(() => {
      materialized.revision = "changed";
    }, TypeError);
    assert.throws(() => materialized.queryFeatures.push(materialized.queryFeatures[0]), TypeError);
    assert.throws(() => {
      materialized.anchorPairs[0].query.featureId = "changed";
    }, TypeError);
    assert.equal(value(api.consumeCompactFullRows(compact)).checksum, 2965249994);
  });

  test(`${name}: input and option mutation cannot change captured builders or completed compact rows after prepared disposal`, (t) => {
    const { data, request } = completedFixture();
    const expected = expectedConsumers(oracle(structuredClone(data), request));
    const supplied = { ...options };
    const prepared = value(api.Prepared.prepare(data, backend, supplied));
    t.after(() => prepared.dispose());
    supplied.resultArrayBuilder = "bad";
    supplied.snapshotArrayBuilder = "bad";
    data.features[0].id = "changed";
    data.features.length = 0;
    data.anchorPairs.length = 0;
    const compact = value(prepared.selectCompact(request));
    t.after(() => compact.dispose());
    const profile = value(prepared.profileQuery(request));
    const eager = profile.value;
    assert.equal(profile.resultArrayBuilder, options.resultArrayBuilder);
    prepared.dispose();
    prepared.dispose();
    assert.deepEqual(prepared.selectRegions(request), failure("disposed-instance"));
    assert.deepEqual(prepared.selectCompact(request), failure("disposed-instance"));
    assert.deepEqual(prepared.profileQuery(request), failure("disposed-instance"));
    assert.deepEqual(prepared.profileCompactQuery(request), failure("disposed-instance"));
    assert.deepEqual(value(api.consumeCompactCount(compact)), expected.count);
    assert.deepEqual(value(api.consumeCompactInspection(compact)), expected.inspect);
    const full = value(api.consumeCompactFullRows(compact));
    assert.deepEqual(full, expected["full-rows"]);
    assert.equal(full.rows.queryFeatures[0], eager.queryFeatures[0]);
    assert.equal(full.rows.anchorPairs[2], eager.anchorPairs[2]);
    compact.dispose();
    compact.dispose();
    assert.deepEqual(compact.materialize(), failure("disposed-selection"));
    assert.deepEqual(api.consumeCompactFullRows(compact), failure("disposed-selection"));
    assert.equal(api.consumeFullRows(full.rows).checksum, 2965249994);
    assert.equal(api.consumeFullRows(eager).checksum, 2965249994);
  });

  test(`${name}: selection-first disposal is permanent but leaves another selection, prepared handle and returned rows usable`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const first = value(prepared.selectCompact(request));
    const other = value(prepared.selectCompact(request));
    t.after(() => first.dispose());
    t.after(() => other.dispose());
    const full = value(api.consumeCompactFullRows(first));
    first.dispose();
    first.dispose();
    const disposed = failure("disposed-selection");
    assert.deepEqual(first.describe(), disposed);
    assert.deepEqual(first.counts(), disposed);
    assert.deepEqual(first.featureAt("invalid", -1), disposed);
    assert.deepEqual(first.pairAt(-1), disposed);
    assert.deepEqual(first.materialize(), disposed);
    assert.deepEqual(api.consumeCompactCount(first), disposed);
    assert.deepEqual(api.consumeCompactInspection(first), disposed);
    assert.deepEqual(api.consumeCompactFullRows(first), disposed);
    assert.equal(value(api.consumeCompactFullRows(other)).checksum, 2965249994);
    assert.equal(api.consumeFullRows(value(prepared.selectRegions(request))).checksum, 2965249994);
    prepared.dispose();
    assert.equal(value(api.consumeCompactFullRows(other)).checksum, 2965249994);
    other.dispose();
    assert.equal(api.consumeFullRows(full.rows).checksum, 2965249994);
  });

  test(`${name}: rejected roles and positions leave compact and eager completed consumers usable`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const compact = value(prepared.selectCompact(request));
    t.after(() => compact.dispose());
    assert.deepEqual(compact.featureAt("pairs", 0), failure("invalid-role", ["role"]));
    assert.deepEqual(compact.featureAt("query", 3), failure("invalid-position", ["position"]));
    assert.deepEqual(compact.featureAt("subject", -1), failure("invalid-position", ["position"]));
    assert.deepEqual(compact.pairAt(0.5), failure("invalid-position", ["position"]));
    assert.deepEqual(
      compact.pairAt(Number.MAX_SAFE_INTEGER + 1),
      failure("invalid-position", ["position"]),
    );
    assert.equal(value(compact.featureAt("query", -0)).id, "qA");
    assert.equal(value(compact.pairAt(0)).id, "pAlt");
    assert.equal(value(api.consumeCompactFullRows(compact)).checksum, 2965249994);
    assert.equal(api.consumeFullRows(value(prepared.selectRegions(request))).checksum, 2965249994);
  });

  for (const [label, change, code, path] of [
    ["null mode", (r) => ({ ...r, queryMode: null }), "invalid-shape", ["query", "mode"]],
    ["undefined mode", (r) => ({ ...r, subjectMode: undefined }), "invalid-shape", ["subjectMode"]],
    [
      "zero span",
      (r) => ({ ...r, query: { ...r.query, end: r.query.start } }),
      "invalid-interval",
      ["query"],
    ],
    ["wrong role", (r) => ({ ...r, subject: r.query }), "role-mismatch", ["subject"]],
  ])
    test(`${name}: ${label} rejects uniformly then full eager and compact completion recovers`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const invalid = change(request);
      const rejected = failure(code, path);
      assert.deepEqual(prepared.selectRegions(invalid), rejected);
      assert.deepEqual(prepared.selectCompact(invalid), rejected);
      assert.deepEqual(prepared.profileQuery(invalid), rejected);
      assert.deepEqual(prepared.profileCompactQuery(invalid), rejected);
      const compact = value(prepared.selectCompact(request));
      t.after(() => compact.dispose());
      assert.equal(
        api.consumeFullRows(value(prepared.selectRegions(request))).checksum,
        2965249994,
      );
      assert.equal(value(api.consumeCompactFullRows(compact)).checksum, 2965249994);
    });

  test(`${name}: profiled compact creation and later interleaved queries keep exact original records and modes`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const overlap = { ...request, queryMode: "overlap", subjectMode: "overlap" };
    const expected = expectedConsumers(oracle(data, overlap));
    const profiled = value(prepared.profileCompactQuery(overlap));
    t.after(() => profiled.value.dispose());
    const eager = value(prepared.selectRegions(overlap));
    const narrow = {
      ...request,
      query: { ...request.query, start: 3, end: 4 },
      subject: { ...request.subject, start: 3, end: 4 },
    };
    const second = value(prepared.selectCompact(narrow));
    t.after(() => second.dispose());
    request.query.end = 1;
    assert.deepEqual(value(second.counts()), {
      queryFeatures: 0,
      subjectFeatures: 0,
      anchorPairs: 0,
    });
    assert.deepEqual(value(profiled.value.describe()), {
      datasetId: "literal",
      revision: "r1",
      queryMode: "overlap",
      subjectMode: "overlap",
    });
    assert.deepEqual(value(api.consumeCompactFullRows(profiled.value)), expected["full-rows"]);
    assert.equal(value(profiled.value.materialize()).queryFeatures[0], eager.queryFeatures[0]);
    prepared.dispose();
    assert.deepEqual(value(api.consumeCompactInspection(profiled.value)), expected.inspect);
    assert.deepEqual(value(api.consumeCompactFullRows(profiled.value)), expected["full-rows"]);
  });

  test(`${name}: touching boundaries exclude both endpoints but long enclosing rows still overlap`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const region = {
      query: { ...request.query, start: 3, end: 4 },
      subject: { ...request.subject, start: 3, end: 4 },
      queryMode: "overlap",
      subjectMode: "overlap",
    };
    const compact = value(prepared.selectCompact(region));
    t.after(() => compact.dispose());
    const expected = expectedConsumers(oracle(data, region));
    const full = value(api.consumeCompactFullRows(compact));
    assert.deepEqual(
      full.rows.queryFeatures.map((row) => row.id),
      ["qA"],
    );
    assert.deepEqual(
      full.rows.subjectFeatures.map((row) => row.id),
      ["sA"],
    );
    assert.deepEqual(
      full.rows.anchorPairs.map((row) => row.id),
      ["pMain"],
    );
    assert.deepEqual(full, expected["full-rows"]);
    assert.deepEqual(
      api.consumeFullRows(value(prepared.selectRegions(region))),
      expected["full-rows"],
    );
  });

  test(`${name}: empty eager and compact completions still own fresh frozen role collections`, (t) => {
    const data = fixture(0);
    const request = requests(data, "sparse", 1)[0];
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const compact = value(prepared.selectCompact(request));
    t.after(() => compact.dispose());
    const expected = expectedConsumers(oracle(data, request));
    const eager = value(prepared.selectRegions(request));
    const first = value(compact.materialize());
    const next = value(compact.materialize());
    assert.deepEqual(value(api.consumeCompactCount(compact)), expected.count);
    assert.deepEqual(value(api.consumeCompactInspection(compact)), expected.inspect);
    assert.deepEqual(value(api.consumeCompactFullRows(compact)), expected["full-rows"]);
    assert.deepEqual(api.consumeFullRows(eager), expected["full-rows"]);
    for (const key of ["queryFeatures", "subjectFeatures", "anchorPairs"]) {
      assert.deepEqual(first[key], []);
      assert(Object.isFrozen(first[key]));
      assert.notEqual(first[key], next[key]);
      assert.notEqual(first[key], eager[key]);
    }
    assert.deepEqual(compact.featureAt("query", 0), failure("invalid-position", ["position"]));
  });

  test(`${name}: same-annotation self-comparison keeps separate roles and every exact/swapped ordered alternative`, (t) => {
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
    const compact = value(prepared.selectCompact(request));
    t.after(() => compact.dispose());
    const full = value(api.consumeCompactFullRows(compact));
    const expected = expectedConsumers(oracle(data, request));
    assert.deepEqual(
      full.rows.anchorPairs.map((row) => row.id),
      ["self", "forward", "reverse"],
    );
    assert.notEqual(full.rows.queryFeatures, full.rows.subjectFeatures);
    assert.equal(full.rows.queryFeatures[0], full.rows.subjectFeatures[0]);
    assert.deepEqual(full, expected["full-rows"]);
    assert.deepEqual(
      api.consumeFullRows(value(prepared.selectRegions(request))),
      expected["full-rows"],
    );
  });

  test(`${name}: independent snapshots with the same labels cannot alias compact materialization`, (t) => {
    const original = completedFixture();
    const changed = completedFixture();
    changed.data.features.find((row) => row.id === "qA").label = "different";
    const first = value(api.prepareFixture(original.data, backend, options));
    const second = value(api.prepareFixture(changed.data, backend, options));
    t.after(() => first.dispose());
    t.after(() => second.dispose());
    const a = value(first.selectCompact(original.request));
    const b = value(second.selectCompact(changed.request));
    t.after(() => a.dispose());
    t.after(() => b.dispose());
    first.dispose();
    second.dispose();
    const rowsA = value(a.materialize());
    const rowsB = value(b.materialize());
    assert.deepEqual(value(a.describe()), value(b.describe()));
    assert.notEqual(rowsA.queryFeatures[0], rowsB.queryFeatures[0]);
    assert.equal(rowsA.queryFeatures[0].label, "α");
    assert.equal(rowsB.queryFeatures[0].label, "different");
    assert.notEqual(api.consumeFullRows(rowsA).checksum, api.consumeFullRows(rowsB).checksum);
    assert.deepEqual(
      api.consumeFullRows(rowsA),
      expectedConsumers(oracle(original.data, original.request))["full-rows"],
    );
    assert.deepEqual(
      api.consumeFullRows(rowsB),
      expectedConsumers(oracle(changed.data, changed.request))["full-rows"],
    );
  });

  test(`${name}: maximum-safe coordinates and exact UTF-16 identifier order survive eager and compact completion`, (t) => {
    const { data, request } = completedFixture();
    const max = Number.MAX_SAFE_INTEGER;
    data.sequences.forEach((row) => {
      row.length = null;
    });
    data.features = [];
    for (const side of ["query", "subject"])
      for (const id of ["\ue000", "😀", "\udfff", "\ud800", "__proto__"])
        data.features.push({
          annotationSetId: side,
          id,
          sequence: { assemblyId: side, sequenceId: "c0" },
          start: max - 2,
          end: max,
          kind: "gene",
          strand: "unknown",
        });
    data.anchorPairs = [
      {
        id: "exact",
        query: { annotationSetId: "query", featureId: "\ud800" },
        subject: { annotationSetId: "subject", featureId: "\udfff" },
      },
    ];
    request.query.start = request.subject.start = max - 2;
    request.query.end = request.subject.end = max;
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const compact = value(prepared.selectCompact(request));
    t.after(() => compact.dispose());
    const full = value(api.consumeCompactFullRows(compact));
    const expected = expectedConsumers(oracle(data, request));
    assert.deepEqual(
      full.rows.queryFeatures.map((row) => row.id),
      ["__proto__", "\ud800", "😀", "\udfff", "\ue000"],
    );
    assert.equal(full.rows.queryFeatures[0].start, max - 2);
    assert.equal(full.rows.queryFeatures[0].end, max);
    assert.deepEqual(full, expected["full-rows"]);
    assert.deepEqual(
      api.consumeFullRows(value(prepared.selectRegions(request))),
      expected["full-rows"],
    );
  });
}

for (const [name, backend] of backends) {
  for (const snapshotArrayBuilder of ["control", "dense"])
    for (const resultArrayBuilder of ["bad", null, undefined])
      test(`${name}/${snapshotArrayBuilder}: invalid result builder ${String(resultArrayBuilder)} does not prevent later valid eager/compact preparation`, (t) => {
        const { data, request } = completedFixture();
        assert.deepEqual(
          api.prepareFixture(data, backend, { snapshotArrayBuilder, resultArrayBuilder }),
          failure("invalid-shape", ["resultArrayBuilder"]),
        );
        assert.deepEqual(
          api.Prepared.prepare(data, backend, { snapshotArrayBuilder, resultArrayBuilder }),
          failure("invalid-shape", ["resultArrayBuilder"]),
        );
        const prepared = value(
          api.prepareFixture(data, backend, {
            snapshotArrayBuilder,
            resultArrayBuilder: "indexed-fill",
          }),
        );
        t.after(() => prepared.dispose());
        const compact = value(prepared.selectCompact(request));
        t.after(() => compact.dispose());
        assert.equal(value(api.consumeCompactFullRows(compact)).checksum, 2965249994);
        assert.equal(
          api.consumeFullRows(value(prepared.selectRegions(request))).checksum,
          2965249994,
        );
      });

  for (const resultArrayBuilder of ["control", "indexed-fill"])
    test(`${name}/${resultArrayBuilder}: invalid snapshot option keeps its own diagnostic and later valid compact completion`, (t) => {
      const { data, request } = completedFixture();
      assert.deepEqual(
        api.prepareFixture(data, backend, { resultArrayBuilder, snapshotArrayBuilder: null }),
        failure("invalid-shape", ["snapshotArrayBuilder"]),
      );
      const prepared = value(
        api.Prepared.prepare(data, backend, { resultArrayBuilder, snapshotArrayBuilder: "dense" }),
      );
      t.after(() => prepared.dispose());
      const compact = value(prepared.selectCompact(request));
      t.after(() => compact.dispose());
      assert.equal(value(api.consumeCompactFullRows(compact)).checksum, 2965249994);
    });
}
