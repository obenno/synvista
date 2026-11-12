import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { completedFixture } from "./completed-fixture.mjs";
import { fixture, requests } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const value = (result) => {
  if (!result.ok) assert.fail(JSON.stringify(result.diagnostics));
  return result.value;
};

for (const [name, backend] of [
  ["typescript", "typescript"],
  ["rust-wasm", wasm],
]) {
  test(`${name}: direct counts identify the checked revision and modes with immutable separate totals`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend));
    t.after(() => prepared.dispose());
    const counts = value(prepared.countRegions({ ...request, queryMode: "overlap" }));
    assert.deepEqual(counts, {
      datasetId: "literal",
      revision: "r1",
      queryMode: "overlap",
      subjectMode: "contained",
      queryFeatures: 3,
      subjectFeatures: 3,
      anchorPairs: 3,
    });
    assert(Object.isFrozen(counts));
    assert.throws(() => {
      counts.anchorPairs = 0;
    });
    assert.throws(() => {
      counts.datasetId = "changed";
    });
    assert.throws(() => {
      counts.extra = [];
    });
  });
  test(`${name}: direct completed count consumes the same literal totals and checksum as rows and compact`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend));
    t.after(() => prepared.dispose());
    const compact = value(prepared.selectCompact(request));
    t.after(() => compact.dispose());
    const receipt = api.consumeDirectCount(value(prepared.countRegions(request)));
    assert.deepEqual(receipt, api.consumeCount(value(prepared.selectRegions(request))));
    assert.deepEqual(receipt, value(api.consumeCompactCount(compact)));
    assert.deepEqual(receipt, {
      queryFeatures: 3,
      subjectFeatures: 3,
      anchorPairs: 3,
      checksum: 1975886757,
    });
    assert(Object.isFrozen(receipt));
  });
  test(`${name}: diagnostic count query completes the same immutable result and rejects disposed work`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend));
    t.after(() => prepared.dispose());
    const profile = value(prepared.profileCountQuery(request));
    assert.deepEqual(profile.value, value(prepared.countRegions(request)));
    assert.equal(api.consumeDirectCount(profile.value).checksum, 1975886757);
    for (const ms of [profile.requestMs, profile.countMs, profile.resultMs])
      assert(Number.isFinite(ms) && ms >= 0);
    assert.deepEqual(
      prepared.profileCountQuery({ ...request, queryMode: null }),
      prepared.countRegions({ ...request, queryMode: null }),
    );
    prepared.dispose();
    assert.deepEqual(prepared.profileCountQuery(request), failure("disposed-instance"));
  });
}

const cells = ["control", "dense"].flatMap((snapshotArrayBuilder) =>
  ["control", "indexed-fill"].flatMap((resultArrayBuilder) =>
    [
      ["typescript", "typescript"],
      ["rust-wasm", wasm],
    ].map(([backendName, backend]) => [
      `${backendName}/${snapshotArrayBuilder}/${resultArrayBuilder}`,
      backend,
      { snapshotArrayBuilder, resultArrayBuilder },
    ]),
  ),
);
const failure = (code, path = []) => ({
  ok: false,
  diagnostics: [{ code, severity: "error", path, message: code }],
});

function compare(prepared, data, request, literal) {
  const expectedRows = oracle(data, request);
  const expected = expectedConsumers(expectedRows).count;
  if (literal)
    assert.deepEqual(
      [expected.queryFeatures, expected.subjectFeatures, expected.anchorPairs],
      literal,
    );
  // Alternate direct/row/compact operations so stale membership marks are observable.
  const direct = value(prepared.countRegions(request));
  assert.deepEqual(direct, {
    datasetId: data.datasetId,
    revision: data.revision,
    queryMode: request.queryMode ?? "contained",
    subjectMode: request.subjectMode ?? "contained",
    queryFeatures: expected.queryFeatures,
    subjectFeatures: expected.subjectFeatures,
    anchorPairs: expected.anchorPairs,
  });
  const compact = value(prepared.selectCompact(request));
  try {
    const rows = value(prepared.selectRegions(request));
    assert.deepEqual(rows, expectedRows);
    assert.deepEqual(value(compact.materialize()), expectedRows);
    assert.deepEqual(api.consumeDirectCount(direct), expected);
    assert.deepEqual(api.consumeCount(rows), expected);
    assert.deepEqual(value(api.consumeCompactCount(compact)), expected);
    assert.deepEqual(value(prepared.countRegions(request)), direct);
  } finally {
    compact.dispose();
  }
  return direct;
}

for (const [name, backend, options] of cells) {
  test(`${name}: exact literal empty, unmatched, alternatives and half-open counts survive interleaving`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const region = (start, end) => ({
      query: { ...request.query, start, end },
      subject: { ...request.subject, start, end },
    });
    for (const [next, expected] of [
      [request, [3, 3, 3]],
      [region(0, 1), [0, 0, 0]],
      [region(1, 4), [1, 1, 0]],
      [region(10, 12), [1, 1, 1]],
      [{ ...region(10, 12), queryMode: "overlap", subjectMode: "overlap" }, [1, 1, 1]],
      [{ ...region(8, 10), queryMode: "overlap", subjectMode: "overlap" }, [1, 2, 2]],
      [{ ...region(8, 10), queryMode: "contained", subjectMode: "overlap" }, [0, 2, 0]],
      [{ ...request, query: { ...request.query, end: 1 } }, [0, 3, 0]],
      [{ ...request, subject: { ...request.subject, end: 1 } }, [3, 0, 0]],
      [region(-0, 12), [4, 4, 4]],
      [request, [3, 3, 3]],
    ])
      compare(prepared, data, next, expected);
    const empty = fixture(0);
    const emptyPrepared = value(api.prepareFixture(empty, backend, options));
    t.after(() => emptyPrepared.dispose());
    compare(emptyPrepared, empty, requests(empty, "sparse", 1)[0], [0, 0, 0]);
  });

  test(`${name}: max-safe one-base spans and long overlap retain exact UTF-16 selector order and all alternatives`, (t) => {
    const data = fixture(0);
    data.sequences.forEach((s) => {
      s.length = null;
    });
    const max = Number.MAX_SAFE_INTEGER;
    for (const role of ["query", "subject"])
      for (const id of ["\ue000", "😀", "\ud800", "\udfff", "__proto__", "a\nb"])
        data.features.push({
          annotationSetId: role,
          id,
          sequence: { assemblyId: role, sequenceId: "c0" },
          start: max - 1,
          end: max,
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
      strand: "unknown",
    });
    data.anchorPairs = ["\udfff", "\ud800"].map((id, i) => ({
      id: `alternative-${i}`,
      query: { annotationSetId: "query", featureId: "\ud800" },
      subject: { annotationSetId: "subject", featureId: id },
    }));
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const request = (start, end, queryMode, subjectMode) => ({
      query: { sequence: { assemblyId: "query", sequenceId: "c0" }, start, end },
      subject: { sequence: { assemblyId: "subject", sequenceId: "c0" }, start, end },
      queryMode,
      subjectMode,
    });
    compare(prepared, data, request(max - 1, max, "contained", "contained"), [6, 6, 2]);
    compare(prepared, data, request(max - 1, max, "overlap", "contained"), [7, 6, 2]);
    compare(prepared, data, request(max - 2, max - 1, "contained", "overlap"), [0, 0, 0]);
    compare(prepared, data, request(max - 2, max - 1, "overlap", "overlap"), [1, 0, 0]);
    const rows = value(prepared.selectRegions(request(max - 1, max, "overlap", "contained")));
    assert.deepEqual(
      rows.queryFeatures.map((f) => f.id),
      ["long", "__proto__", "a\nb", "\ud800", "😀", "\udfff", "\ue000"],
    );
    assert(Object.is(rows.queryFeatures[0].start, -0));
    assert.deepEqual(
      rows.anchorPairs.map((p) => p.id),
      ["alternative-0", "alternative-1"],
    );
  });

  test(`${name}: self-comparison roles count independently including self, forward, reverse and unmatched`, (t) => {
    const { data, request } = completedFixture();
    data.comparison.subject = {
      ...data.comparison.query,
      sequenceIds: [...data.comparison.query.sequenceIds].reverse(),
    };
    request.subject = request.query;
    data.anchorPairs = [
      ["self", "qA", "qA"],
      ["forward", "qA", "qB"],
      ["reverse", "qB", "qA"],
    ].map(([id, q, s]) => ({
      id,
      query: { annotationSetId: "query", featureId: q },
      subject: { annotationSetId: "query", featureId: s },
    }));
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    compare(prepared, data, request, [3, 3, 3]);
    compare(prepared, data, { ...request, query: { ...request.query, end: 4 } }, [1, 3, 0]);
    compare(
      prepared,
      data,
      { ...request, subject: { ...request.subject, start: 4, end: 8 } },
      [3, 1, 1],
    );
  });

  test(`${name}: different-annotation self roles keep scoped identical IDs and signed-zero ties separate`, (t) => {
    const data = fixture(0);
    data.comparison.subject.assemblyId = "query";
    data.annotationSets[1].assemblyId = "query";
    data.features = [
      ["query", "z", -0],
      ["query", "a", 0],
      ["subject", "a", -0],
    ].map(([annotationSetId, id, start]) => ({
      annotationSetId,
      id,
      sequence: { assemblyId: "query", sequenceId: "c0" },
      start,
      end: 1,
      kind: "gene",
      strand: "unknown",
    }));
    data.anchorPairs = [
      {
        id: "p",
        query: { annotationSetId: "query", featureId: "a" },
        subject: { annotationSetId: "subject", featureId: "a" },
      },
    ];
    const region = { sequence: { assemblyId: "query", sequenceId: "c0" }, start: -0, end: 1 };
    const request = { query: region, subject: region };
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    compare(prepared, data, request, [2, 1, 1]);
    const rows = value(prepared.selectRegions(request));
    assert.deepEqual(
      rows.queryFeatures.map((f) => f.id),
      ["a", "z"],
    );
    assert(Object.is(rows.queryFeatures[1].start, -0));
    assert(Object.is(rows.subjectFeatures[0].start, -0));
    assert.notEqual(rows.queryFeatures[0], rows.subjectFeatures[0]);
  });

  test(`${name}: count rejection shares exact diagnostics and recovers without altering retained selections`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const retained = value(prepared.selectCompact(request));
    t.after(() => retained.dispose());
    const previousRows = value(retained.materialize());
    const bad = [
      [{ ...request, queryMode: null }, "invalid-shape", ["query", "mode"]],
      [{ ...request, queryMode: undefined }, "invalid-shape", ["queryMode"]],
      [{ ...request, subjectMode: null }, "invalid-shape", ["subject", "mode"]],
      [{ ...request, subjectMode: undefined }, "invalid-shape", ["subjectMode"]],
      [{ ...request, subjectMode: "unsupported" }, "invalid-shape", ["subject", "mode"]],
      [{ ...request, extra: 1 }, "invalid-shape", []],
      [{ ...request, query: { ...request.query, start: 10 } }, "invalid-interval", ["query"]],
      [{ ...request, query: { ...request.query, start: 0.5 } }, "invalid-interval", ["query"]],
      [
        { ...request, subject: { ...request.subject, end: Number.MAX_SAFE_INTEGER + 1 } },
        "invalid-interval",
        ["subject"],
      ],
      [
        { ...request, subject: { ...request.subject, end: Number.MAX_SAFE_INTEGER } },
        "out-of-bounds",
        ["subject"],
      ],
      [
        { ...request, query: { ...request.query, sequence: request.subject.sequence } },
        "role-mismatch",
        ["query"],
      ],
    ];
    let reads = 0;
    const accessor = { ...request };
    Object.defineProperty(accessor, "queryMode", {
      enumerable: true,
      get() {
        reads++;
        return "overlap";
      },
    });
    bad.push([accessor, "invalid-shape", ["queryMode"]]);
    for (const [invalid, code, path] of bad) {
      const expected = failure(code, path);
      assert.deepEqual(prepared.countRegions(invalid), expected);
      assert.deepEqual(prepared.selectRegions(invalid), expected);
      assert.deepEqual(prepared.selectCompact(invalid), expected);
      assert.deepEqual(prepared.profileCountQuery(invalid), expected);
      compare(prepared, data, request, [3, 3, 3]);
      assert.deepEqual(value(retained.materialize()), previousRows);
    }
    assert.equal(reads, 0);
  });

  for (const order of ["prepared-first", "selection-first"]) {
    test(`${name}: ${order} disposal preserves scalar counts, earlier rows and captured compact builder`, (t) => {
      const { data, request } = completedFixture();
      const expectedRows = structuredClone(oracle(data, request));
      const mutableOptions = { ...options };
      const prepared = value(api.Prepared.prepare(data, backend, mutableOptions));
      t.after(() => prepared.dispose());
      const old = value(prepared.selectCompact(request));
      const profiled = value(prepared.profileCompactQuery(request)).value;
      t.after(() => old.dispose());
      t.after(() => profiled.dispose());
      const rows = value(prepared.selectRegions(request));
      const counts = value(prepared.countRegions(request));
      assert.deepEqual(value(prepared.profileCountQuery(request)).value, counts);
      const expectedReceipt = api.consumeDirectCount(counts);
      mutableOptions.resultArrayBuilder = "unsupported";
      mutableOptions.snapshotArrayBuilder = "unsupported";
      data.features.length = 0;
      data.anchorPairs.length = 0;
      data.datasetId = "changed";
      const narrow = { ...request, query: { ...request.query, end: 1 } };
      assert.equal(value(prepared.countRegions(narrow)).queryFeatures, 0);
      assert.deepEqual(value(old.materialize()), expectedRows);
      assert.equal(value(prepared.countRegions(request)).queryFeatures, 3);
      if (order === "selection-first") {
        old.dispose();
        old.dispose();
        assert.deepEqual(old.counts(), failure("disposed-selection"));
        assert.deepEqual(
          api.consumeDirectCount(value(prepared.countRegions(request))),
          expectedReceipt,
        );
      }
      prepared.dispose();
      prepared.dispose();
      for (const operation of [
        "countRegions",
        "profileCountQuery",
        "selectRegions",
        "selectCompact",
        "profileCompactQuery",
      ])
        assert.deepEqual(prepared[operation](null), failure("disposed-instance"));
      for (const compact of order === "prepared-first" ? [old, profiled] : [profiled]) {
        const first = value(compact.materialize());
        const second = value(compact.materialize());
        assert.deepEqual(first, expectedRows);
        assert.deepEqual(second, rows);
        assert.notEqual(first.queryFeatures, second.queryFeatures);
        assert.equal(first.queryFeatures[0], rows.queryFeatures[0]);
        assert.deepEqual(value(api.consumeCompactCount(compact)), expectedReceipt);
        compact.dispose();
        compact.dispose();
        assert.deepEqual(compact.materialize(), failure("disposed-selection"));
      }
      assert.deepEqual(api.consumeCount(rows), expectedReceipt);
      assert.deepEqual(api.consumeDirectCount(counts), expectedReceipt);
      assert.equal(counts.datasetId, "literal");
      assert.equal(api.consumeFullRows(rows).checksum, 2965249994);
    });
  }

  test(`${name}: same identity labels do not conflate distinct snapshots' counts`, (t) => {
    const first = completedFixture();
    const second = completedFixture();
    second.data.anchorPairs.length = 0;
    const a = value(api.prepareFixture(first.data, backend, options));
    const b = value(api.prepareFixture(second.data, backend, options));
    t.after(() => a.dispose());
    t.after(() => b.dispose());
    compare(a, first.data, first.request, [3, 3, 3]);
    compare(b, second.data, second.request, [3, 3, 0]);
    compare(a, first.data, first.request, [3, 3, 3]);
  });

  test(`${name}: seeded sparse, medium and broad direct counts match independent brute force and both retained routes`, (t) => {
    for (let seed = 1; seed <= 12; seed++) {
      const data = fixture(400 + seed * 20, seed);
      const prepared = value(api.prepareFixture(data, backend, options));
      try {
        for (const kind of ["sparse", "medium", "broad"])
          for (const request of requests(data, kind, 20, seed + 99))
            compare(prepared, data, request);
      } finally {
        prepared.dispose();
      }
    }
  });
}
