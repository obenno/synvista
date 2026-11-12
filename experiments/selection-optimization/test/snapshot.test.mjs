import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { completedFixture } from "./completed-fixture.mjs";
import { fixture, requests } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const backends = ["typescript", wasm];
const value = (result) => {
  if (!result.ok) assert.fail(JSON.stringify(result.diagnostics));
  return result.value;
};
const rejected = (code, path) => ({
  ok: false,
  diagnostics: [{ code, severity: "error", path, message: code }],
});

test("snapshot construction is explicitly selectable without changing completed row results", () => {
  const { data, request } = completedFixture();
  for (const backend of backends) {
    for (const options of [
      undefined,
      {},
      { snapshotArrayBuilder: "control" },
      { snapshotArrayBuilder: "dense" },
    ]) {
      const prepared = value(api.prepareFixture(data, backend, options));
      try {
        const rows = value(prepared.selectRegions(request));
        assert.deepEqual(
          rows.queryFeatures.map((row) => row.id),
          ["qA", "qU", "qB"],
        );
        assert.deepEqual(
          rows.subjectFeatures.map((row) => row.id),
          ["sA", "sU", "sB"],
        );
        assert.deepEqual(
          rows.anchorPairs.map((row) => row.id),
          ["pAlt", "pMain", "pB"],
        );
        assert.equal(api.consumeFullRows(rows).checksum, 2965249994);
        assert.equal(api.consumeCoordinates(rows).checksum, 944682682);
      } finally {
        prepared.dispose();
      }
    }
    for (const snapshotArrayBuilder of ["unknown", null, undefined, 0])
      assert.deepEqual(
        api.prepareFixture(data, backend, { snapshotArrayBuilder }),
        rejected("invalid-shape", ["snapshotArrayBuilder"]),
      );
  }
});

test("input mutations before selection cannot change rows, nested record fields or independent prepared revisions", () => {
  for (const backend of backends)
    for (const snapshotArrayBuilder of ["control", "dense"]) {
      const { data, request } = completedFixture();
      const expected = oracle(structuredClone(data), request);
      const expectedReceipts = expectedConsumers(expected);
      // JSON metadata may repeat DAG references; those are not ancestor cycles.
      const shared = Object.assign(Object.create(null), { nested: [-0, null, "δ\ud800", true] });
      Object.defineProperty(shared, "__proto__", {
        value: { constructor: [1, 2] },
        enumerable: true,
      });
      data.options.dag = [shared, shared];
      Object.setPrototypeOf(data.features[2], null);
      Object.freeze(data.comparison.query.sequenceIds);
      const options = { snapshotArrayBuilder };
      const first = value(api.prepareFixture(data, backend, options));
      data.features[2].label = "later revision";
      const later = value(api.prepareFixture(data, backend, { snapshotArrayBuilder }));
      const laterExpected = oracle(structuredClone(data), request);
      try {
        options.snapshotArrayBuilder = "unknown";
        data.datasetId = "changed";
        data.revision = "changed";
        data.features[2].sequence.sequenceId = "missing";
        data.features[2].start = 99;
        data.features[2].label = undefined;
        data.anchorPairs[0].query.featureId = "missing";
        data.comparison.query.sequenceIds = [];
        shared.nested.splice(0, 4, undefined);
        shared.__proto__.constructor.push("changed");
        data.options.dag.length = 0;
        data.features.length = 0;
        data.anchorPairs.length = 0;
        data.sequences.length = 0;
        const rows = value(first.selectRegions(request));
        assert.deepEqual(rows, expected);
        assert.deepEqual(api.consumeCount(rows), expectedReceipts.count);
        assert.deepEqual(api.consumeInspection(rows), expectedReceipts.inspect);
        assert.deepEqual(api.consumeCoordinates(rows), expectedReceipts.coordinates);
        assert.deepEqual(api.consumeFullRows(rows), expectedReceipts["full-rows"]);
        const next = value(first.selectRegions(request));
        const laterRows = value(later.selectRegions(request));
        assert.deepEqual(laterRows, laterExpected);
        assert.notEqual(laterRows.queryFeatures[0], rows.queryFeatures[0]);
        assert.equal(next.queryFeatures[0], rows.queryFeatures[0]);
        assert.notEqual(next.queryFeatures, rows.queryFeatures);
        assert.equal(
          value(first.lookupFeature({ annotationSetId: "query", featureId: "qA" })),
          rows.queryFeatures[0],
        );
        assert(Object.is(rows.queryFeatures[0].start, -0));
        assert.equal(Object.getPrototypeOf(rows.queryFeatures[0]), Object.prototype);
        assert.equal(Object.hasOwn(rows.queryFeatures[1], "label"), false);
        assert.equal(rows.queryFeatures[2].label, "");
        for (const output of [
          rows,
          rows.queryFeatures,
          rows.subjectFeatures,
          rows.anchorPairs,
          rows.queryFeatures[0],
          rows.queryFeatures[0].sequence,
          rows.anchorPairs[0].query,
        ])
          assert(Object.isFrozen(output));
        assert.throws(() => rows.queryFeatures.push({}), TypeError);
        assert.throws(() => {
          rows.queryFeatures[0].sequence.sequenceId = "mutated";
        }, TypeError);
        first.dispose();
        assert.deepEqual(value(later.selectRegions(request)), laterExpected);
        assert.equal(api.consumeFullRows(rows).checksum, 2965249994);
      } finally {
        first.dispose();
        later.dispose();
      }
    }
});

test("dense and control accept special own metadata keys, repeated DAG references and frozen descriptors", () => {
  for (const backend of backends)
    for (const snapshotArrayBuilder of ["control", "dense"]) {
      const { data, request } = completedFixture();
      const metadata = Object.create(null);
      for (const [key, item] of [
        ["__proto__", [-0, null]],
        ["constructor", "δ\ud800"],
        ["10", false],
        ["2", 0.125],
        ["empty", []],
        ["object", Object.create(null)],
      ])
        Object.defineProperty(metadata, key, { value: item, enumerable: true });
      data.options = { metadata, null: null, empty: [], repeated: [metadata, metadata] };
      const prototype = Object.create(null);
      Object.defineProperty(prototype, "inherited", {
        get() {
          throw new Error("Inherited property must not run");
        },
      });
      Object.setPrototypeOf(data.options.empty, prototype);
      Object.freeze(data.options.repeated);
      Object.freeze(data.features[2]);
      const prepared = value(api.prepareFixture(data, backend, { snapshotArrayBuilder }));
      try {
        assert.equal(
          api.consumeFullRows(value(prepared.selectRegions(request))).checksum,
          2965249994,
        );
      } finally {
        prepared.dispose();
      }
    }
});

test("snapshot builders retain exact safe bounds, signed-zero ties and UTF-16/scoped identity ordering", () => {
  const data = fixture(0);
  data.sequences.forEach((sequence) => {
    sequence.length = null;
  });
  const max = Number.MAX_SAFE_INTEGER;
  const ids = ["\ue000", "😀", "\ud800", "\udfff", "__proto__", "constructor", "a\nb"];
  for (const side of ["query", "subject"])
    for (const [i, id] of ids.entries())
      data.features.push({
        annotationSetId: side,
        id,
        sequence: { assemblyId: side, sequenceId: "c0" },
        start: i % 2 ? 0 : -0,
        end: max,
        kind: "gene",
        strand: "unknown",
      });
  data.anchorPairs = [
    {
      id: "all-safe",
      query: { annotationSetId: "query", featureId: "\ud800" },
      subject: { annotationSetId: "subject", featureId: "\udfff" },
    },
  ];
  const request = {
    query: { sequence: { assemblyId: "query", sequenceId: "c0" }, start: 0, end: max },
    subject: { sequence: { assemblyId: "subject", sequenceId: "c0" }, start: 0, end: max },
  };
  for (const backend of backends)
    for (const snapshotArrayBuilder of ["control", "dense"]) {
      const prepared = value(api.prepareFixture(data, backend, { snapshotArrayBuilder }));
      try {
        const rows = value(prepared.selectRegions(request));
        assert.deepEqual(rows, oracle(data, request));
        assert.deepEqual(
          rows.queryFeatures.map((row) => row.id),
          ["__proto__", "a\nb", "constructor", "\ud800", "😀", "\udfff", "\ue000"],
        );
        assert(Object.is(rows.queryFeatures[0].start, -0));
        assert(rows.queryFeatures.every((row) => row.end === max));
        assert.deepEqual(
          api.consumeCoordinates(rows),
          expectedConsumers(oracle(data, request)).coordinates,
        );
      } finally {
        prepared.dispose();
      }
    }
});

test("both snapshot builders retain half-open touches and one-base max-safe differences with enclosing overlaps", () => {
  const data = fixture(0);
  const max = Number.MAX_SAFE_INTEGER;
  data.sequences.forEach((sequence) => {
    sequence.length = null;
  });
  for (const side of ["query", "subject"])
    for (const [id, start, end] of [
      ["left-touch", max - 4, max - 3],
      ["inside", max - 3, max - 2],
      ["right-touch", max - 2, max - 1],
      ["enclosing", -0, max],
    ])
      data.features.push({
        annotationSetId: side,
        id,
        sequence: { assemblyId: side, sequenceId: "c0" },
        start,
        end,
        kind: "gene",
        strand: "unknown",
      });
  const request = {
    query: { sequence: { assemblyId: "query", sequenceId: "c0" }, start: max - 3, end: max - 2 },
    subject: {
      sequence: { assemblyId: "subject", sequenceId: "c0" },
      start: max - 3,
      end: max - 2,
    },
  };
  for (const backend of backends)
    for (const snapshotArrayBuilder of ["control", "dense"]) {
      const prepared = value(api.prepareFixture(data, backend, { snapshotArrayBuilder }));
      try {
        const contained = value(prepared.selectRegions(request));
        assert.deepEqual(
          contained.queryFeatures.map((row) => row.id),
          ["inside"],
        );
        assert.equal(contained.queryFeatures[0].start, 9007199254740988);
        assert.equal(contained.queryFeatures[0].end, 9007199254740989);
        const overlapping = value(
          prepared.selectRegions({ ...request, queryMode: "overlap", subjectMode: "overlap" }),
        );
        assert.deepEqual(
          overlapping.queryFeatures.map((row) => row.id),
          ["enclosing", "inside"],
        );
        assert.deepEqual(
          overlapping.subjectFeatures.map((row) => row.id),
          ["enclosing", "inside"],
        );
        assert(Object.is(overlapping.queryFeatures[0].start, -0));
      } finally {
        prepared.dispose();
      }
    }
});

test("each snapshot builder completes the independent oracle consumers for empty, randomized and self-role fixtures", () => {
  const inputs = [fixture(0), ...[1, 2, 3, 4].map((seed) => fixture(300 + seed * 20, seed))];
  const self = completedFixture();
  self.data.comparison.subject = self.data.comparison.query;
  self.request.subject = self.request.query;
  self.data.anchorPairs = [
    ["self", "qA", "qA"],
    ["forward", "qA", "qB"],
    ["reverse", "qB", "qA"],
  ].map(([id, q, s]) => ({
    id,
    query: { annotationSetId: "query", featureId: q },
    subject: { annotationSetId: "query", featureId: s },
  }));
  for (const data of [...inputs, self.data]) {
    const queries =
      data === self.data
        ? [self.request]
        : (data.features.length ? ["sparse", "medium", "broad"] : ["sparse"]).flatMap((kind) =>
            requests(data, kind, 5, 931),
          );
    for (const backend of backends)
      for (const snapshotArrayBuilder of ["control", "dense"]) {
        const prepared = value(api.prepareFixture(data, backend, { snapshotArrayBuilder }));
        try {
          for (const request of queries) {
            const expected = oracle(data, request);
            const receipts = expectedConsumers(expected);
            const rows = value(prepared.selectRegions(request));
            assert.deepEqual(rows, expected);
            assert.deepEqual(api.consumeCount(rows), receipts.count);
            assert.deepEqual(api.consumeInspection(rows), receipts.inspect);
            assert.deepEqual(api.consumeCoordinates(rows), receipts.coordinates);
            assert.deepEqual(api.consumeFullRows(rows), receipts["full-rows"]);
          }
        } finally {
          prepared.dispose();
        }
      }
  }
});

test("snapshot builders reject descriptor, shape and resource failures with literal diagnostic precedence and no getter calls", () => {
  let getterCalls = 0;
  const accessor = {
    enumerable: true,
    get() {
      getterCalls++;
      throw new Error("Getter must not run");
    },
  };
  const cases = [
    [
      "object accessor",
      (d) => Object.defineProperty(d.features[0], "label", accessor),
      "invalid-shape",
      ["features", 0, "label"],
    ],
    [
      "object hidden",
      (d) => Object.defineProperty(d.options, "hidden", { value: 1 }),
      "invalid-shape",
      ["options", "hidden"],
    ],
    [
      "special own key remains a schema property",
      (d) =>
        Object.defineProperty(d.features[0], "__proto__", {
          value: { polluted: true },
          enumerable: true,
        }),
      "invalid-shape",
      ["features", 0, "__proto__"],
    ],
    [
      "own constructor remains a schema property",
      (d) => Object.defineProperty(d.features[0], "constructor", { value: [], enumerable: true }),
      "invalid-shape",
      ["features", 0, "constructor"],
    ],
    [
      "object symbol preempts accessor",
      (d) => {
        Object.defineProperty(d.options, "getter", accessor);
        d.options[Symbol()] = 1;
      },
      "invalid-shape",
      ["options"],
    ],
    [
      "array hole",
      (d) => {
        delete d.features[0];
      },
      "resource-limit",
      ["features"],
    ],
    [
      "array custom key preempts accessor",
      (d) => {
        Object.defineProperty(d.features, "0", accessor);
        d.features.extra = 1;
      },
      "resource-limit",
      ["features"],
    ],
    [
      "array hidden extra key",
      (d) => Object.defineProperty(d.features, "hidden", { value: 1 }),
      "resource-limit",
      ["features"],
    ],
    [
      "array indexed accessor",
      (d) => Object.defineProperty(d.features, "0", accessor),
      "invalid-shape",
      ["features", "0"],
    ],
    [
      "array hidden index",
      (d) => Object.defineProperty(d.features, "0", { value: d.features[0], enumerable: false }),
      "invalid-shape",
      ["features", "0"],
    ],
    [
      "array symbol preempts length",
      (d) => {
        d.features[Symbol()] = 1;
        d.features.length = 2_000_001;
      },
      "invalid-shape",
      ["features"],
    ],
    [
      "hole and balanced custom key",
      (d) => {
        delete d.features[0];
        d.features.extra = 1;
      },
      "invalid-shape",
      ["features"],
    ],
    ...["01", "-0", "1.0", "-1", "4294967295"].map((key) => [
      "noncanonical index " + key,
      (d) => {
        const array = [1];
        delete array[0];
        array[key] = 1;
        d.options.array = array;
      },
      "invalid-shape",
      ["options", "array"],
    ]),
    [
      "oversized array",
      (d) => {
        d.options.large = new Array(2_000_001);
      },
      "resource-limit",
      ["options", "large"],
    ],
    [
      "metadata array child numeric path",
      (d) => {
        d.options.bad = [undefined];
      },
      "invalid-shape",
      ["options", "bad", 0],
    ],
    [
      "metadata array child accessor string path",
      (d) => {
        const array = [1];
        Object.defineProperty(array, "0", accessor);
        d.options.bad = array;
      },
      "invalid-shape",
      ["options", "bad", "0"],
    ],
    [
      "cycle",
      (d) => {
        d.options.loop = [d.options];
      },
      "invalid-shape",
      ["options", "loop", 0],
    ],
    [
      "nonordinary object",
      (d) => {
        d.options.bad = new Date(0);
      },
      "invalid-shape",
      ["options", "bad"],
    ],
    ...[undefined, () => 1, Symbol(), 1n, Infinity, -Infinity, NaN].map((bad) => [
      "non-JSON " + typeof bad + ":" + String(bad),
      (d) => {
        d.options.bad = bad;
      },
      "invalid-shape",
      ["options", "bad"],
    ]),
    [
      "absent required nullable",
      (d) => {
        delete d.sequences[0].length;
      },
      "invalid-shape",
      ["sequences", 0, "length"],
    ],
    [
      "null optional label",
      (d) => {
        d.features[0].label = null;
      },
      "invalid-shape",
      ["features", 0, "label"],
    ],
    [
      "undefined optional label",
      (d) => {
        d.features[0].label = undefined;
      },
      "invalid-shape",
      ["features", 0, "label"],
    ],
    [
      "unsupported version after ownership",
      (d) => {
        d.schemaVersion = "future";
        d.options.bad = undefined;
      },
      "invalid-shape",
      ["options", "bad"],
    ],
    [
      "unsupported version",
      (d) => {
        d.schemaVersion = "future";
      },
      "unsupported-schema",
      ["schemaVersion"],
    ],
    [
      "missing required accession",
      (d) => {
        delete d.assemblies[0].accession;
      },
      "invalid-shape",
      ["assemblies", 0, "accession"],
    ],
    [
      "undefined required nullable accession",
      (d) => {
        d.assemblies[0].accession = undefined;
      },
      "invalid-shape",
      ["assemblies", 0, "accession"],
    ],
    [
      "unsafe coordinate",
      (d) => {
        d.features[0].end = 2 ** 53;
      },
      "invalid-shape",
      ["features", 0, "end"],
    ],
    [
      "zero interval",
      (d) => {
        d.features[0].end = d.features[0].start;
      },
      "invalid-interval",
      ["features", 0],
    ],
    [
      "unresolved pair",
      (d) => {
        d.anchorPairs[0].query.featureId = "missing";
      },
      "unresolved-reference",
      ["anchorPairs", 0],
    ],
    [
      "duplicate pair",
      (d) => {
        d.anchorPairs.push({ ...d.anchorPairs[0], id: "duplicate" });
      },
      "duplicate-pair",
      ["anchorPairs", 4],
    ],
    [
      "role mismatch",
      (d) => {
        d.comparison.query.assemblyId = "subject";
      },
      "role-mismatch",
      ["comparison", "query"],
    ],
  ];
  const deep = (d) => {
    let node = d.options;
    for (let i = 0; i < 64; i++) {
      node.next = {};
      node = node.next;
    }
  };
  cases.push([
    "depth limit before schema",
    deep,
    "resource-limit",
    ["options", ...new Array(64).fill("next")],
  ]);
  for (const [name, mutate, code, path] of cases) {
    const { data } = completedFixture();
    mutate(data);
    for (const backend of backends)
      for (const snapshotArrayBuilder of ["control", "dense"])
        assert.deepEqual(
          api.prepareFixture(data, backend, { snapshotArrayBuilder }),
          rejected(code, path),
          name,
        );
  }
  assert.equal(getterCalls, 0);
});

test("snapshot option descriptors reject without reads, and bad requests preserve valid prepared state", () => {
  let getterCalls = 0;
  const options = {};
  Object.defineProperty(options, "snapshotArrayBuilder", {
    enumerable: true,
    get() {
      getterCalls++;
      throw new Error("Getter must not run");
    },
  });
  for (const backend of backends) {
    const { data, request } = completedFixture();
    for (const bad of [null, [], 0, "dense"])
      assert.deepEqual(api.prepareFixture(data, backend, bad), rejected("invalid-shape", []));
    assert.deepEqual(
      api.prepareFixture(data, backend, { unexpected: "dense" }),
      rejected("invalid-shape", ["unexpected"]),
    );
    assert.deepEqual(
      api.prepareFixture(data, backend, options),
      rejected("invalid-shape", ["snapshotArrayBuilder"]),
    );
    for (const snapshotArrayBuilder of ["control", "dense"]) {
      const prepared = value(api.prepareFixture(data, backend, { snapshotArrayBuilder }));
      try {
        for (const [key, role] of [
          ["queryMode", "query"],
          ["subjectMode", "subject"],
        ])
          for (const bad of [null, undefined, "bad"])
            assert.deepEqual(
              prepared.selectRegions({ ...request, [key]: bad }),
              rejected("invalid-shape", bad === undefined ? [key] : [role, "mode"]),
            );
        assert.equal(
          api.consumeFullRows(value(prepared.selectRegions(request))).checksum,
          2965249994,
        );
        prepared.dispose();
        assert.deepEqual(prepared.selectRegions(request), rejected("disposed-instance", []));
      } finally {
        prepared.dispose();
      }
    }
  }
  assert.equal(getterCalls, 0);
});
