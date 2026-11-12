import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { completedFixture } from "./completed-fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";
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
const builders = ["control", "indexed-fill"];

for (const [backendName, backend] of backends)
  test(`${backendName}: unsupported result-array construction is a structured preparation failure`, () => {
    const { data } = completedFixture();
    assert.deepEqual(api.prepareFixture(data, backend, { resultArrayBuilder: "unfrozen" }), {
      ok: false,
      diagnostics: [
        {
          code: "invalid-shape",
          severity: "error",
          path: ["resultArrayBuilder"],
          message: "invalid-shape",
        },
      ],
    });
  });

for (const [backendName, backend] of backends)
  for (const builder of builders)
    test(`${backendName}/${builder}: diagnostic query completes exact frozen rows and separates gathering from freezing`, () => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, { resultArrayBuilder: builder }));
      try {
        const profiled = value(prepared.profileQuery(request));
        const completed = api.consumeFullRows(profiled.value);
        assert.deepEqual(completed, expectedConsumers(oracle(data, request))["full-rows"]);
        assert.equal(completed.checksum, 2965249994);
        assert.equal(profiled.resultArrayBuilder, builder);
        assert.equal(profiled.returnedReferences, 9);
        assert(Number.isFinite(profiled.gatherMs) && profiled.gatherMs >= 0);
        assert(Number.isFinite(profiled.freezeArraysMs) && profiled.freezeArraysMs >= 0);
        assert(Number.isFinite(profiled.freezeContainerMs) && profiled.freezeContainerMs >= 0);
        assert(Object.isFrozen(profiled.value));
        assert(Object.isFrozen(profiled.value.queryFeatures));
        assert(Object.isFrozen(profiled.value.subjectFeatures));
        assert(Object.isFrozen(profiled.value.anchorPairs));
        assert.equal(
          profiled.value.queryFeatures[0],
          value(prepared.lookupFeature({ annotationSetId: "query", featureId: "qA" })),
        );
      } finally {
        prepared.dispose();
      }
    });

for (const [backendName, backend] of backends)
  for (const builder of builders) {
    test(`${backendName}/${builder}: complete immutable rows keep revision, modes, alternatives, unmatched records and exact snapshot identities`, () => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, { resultArrayBuilder: builder }));
      try {
        const selected = value(prepared.selectRegions({ ...request, subjectMode: "overlap" }));
        const next = value(prepared.selectRegions({ ...request, subjectMode: "overlap" }));
        assert.deepEqual(
          [selected.datasetId, selected.revision, selected.queryMode, selected.subjectMode],
          ["literal", "r1", "contained", "overlap"],
        );
        assert.deepEqual(
          selected.queryFeatures.map((row) => row.id),
          ["qA", "qU", "qB"],
        );
        assert.deepEqual(
          selected.subjectFeatures.map((row) => row.id),
          ["sA", "sU", "sB"],
        );
        assert.deepEqual(
          selected.anchorPairs.map((row) => row.id),
          ["pAlt", "pMain", "pB"],
        );
        assert.notEqual(selected, next);
        for (const key of ["queryFeatures", "subjectFeatures", "anchorPairs"]) {
          assert(Object.isFrozen(selected[key]));
          assert.notEqual(selected[key], next[key]);
          selected[key].forEach((row, position) => {
            assert(Object.isFrozen(row));
            assert.equal(row, next[key][position]);
          });
        }
        for (const row of [...selected.queryFeatures, ...selected.subjectFeatures])
          assert.equal(
            row,
            value(
              prepared.lookupFeature({ annotationSetId: row.annotationSetId, featureId: row.id }),
            ),
          );
        assert(Object.isFrozen(selected.queryFeatures[0].sequence));
        assert(Object.isFrozen(selected.anchorPairs[0].query));
        assert.notEqual(
          selected.queryFeatures[0],
          data.features.find((row) => row.id === "qA"),
        );
        assert(Object.is(selected.queryFeatures[0].start, -0));
        assert.equal(Object.hasOwn(selected.queryFeatures[1], "label"), false);
        assert.equal(selected.queryFeatures[2].label, "");
        assert.throws(() => {
          selected.revision = "changed";
        }, TypeError);
        assert.throws(() => selected.queryFeatures.push(selected.queryFeatures[0]), TypeError);
        assert.throws(() => {
          selected.queryFeatures[0].start = 999;
        }, TypeError);
        assert.throws(() => {
          selected.anchorPairs[0].query.featureId = "changed";
        }, TypeError);
      } finally {
        prepared.dispose();
      }
    });

    test(`${backendName}/${builder}: input mutation and later queries cannot change completed rows, including after disposal`, () => {
      const { data, request } = completedFixture();
      const expected = structuredClone(oracle(data, request));
      const prepared = value(api.prepareFixture(data, backend, { resultArrayBuilder: builder }));
      const selected = value(prepared.selectRegions(request));
      try {
        data.datasetId = "changed";
        data.features[0].id = "changed";
        data.features.length = 0;
        data.anchorPairs.length = 0;
        const emptyRequest = { ...request, query: { ...request.query, start: 20, end: 21 } };
        assert.equal(value(prepared.selectRegions(emptyRequest)).queryFeatures.length, 0);
        assert.deepEqual(value(prepared.selectRegions(request)), expected);
        assert.deepEqual(api.consumeFullRows(selected), expectedConsumers(expected)["full-rows"]);
      } finally {
        prepared.dispose();
      }
      assert.equal(api.consumeFullRows(selected).checksum, 2965249994);
      assert.deepEqual(prepared.selectRegions(request), {
        ok: false,
        diagnostics: [
          { code: "disposed-instance", severity: "error", path: [], message: "disposed-instance" },
        ],
      });
      assert.deepEqual(prepared.profileQuery(request), {
        ok: false,
        diagnostics: [
          { code: "disposed-instance", severity: "error", path: [], message: "disposed-instance" },
        ],
      });
    });

    test(`${backendName}/${builder}: long enclosing intervals overlap but touching boundaries never do`, () => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, { resultArrayBuilder: builder }));
      const narrow = {
        query: { ...request.query, start: 3, end: 4 },
        subject: { ...request.subject, start: 3, end: 4 },
        queryMode: "overlap",
        subjectMode: "overlap",
      };
      try {
        const selected = value(prepared.selectRegions(narrow));
        assert.deepEqual(
          selected.queryFeatures.map((row) => row.id),
          ["qA"],
        );
        assert.deepEqual(
          selected.subjectFeatures.map((row) => row.id),
          ["sA"],
        );
        assert.deepEqual(
          selected.anchorPairs.map((row) => row.id),
          ["pMain"],
        );
        assert.deepEqual(
          api.consumeFullRows(selected),
          expectedConsumers(oracle(data, narrow))["full-rows"],
        );
      } finally {
        prepared.dispose();
      }
    });

    test(`${backendName}/${builder}: empty selections still return fresh frozen role arrays and a completed zero-row receipt`, () => {
      const data = fixture(0);
      const request = requests(data, "sparse", 1)[0];
      const prepared = value(api.prepareFixture(data, backend, { resultArrayBuilder: builder }));
      try {
        const selected = value(prepared.selectRegions(request));
        const next = value(prepared.profileQuery(request));
        assert.deepEqual(selected.queryFeatures, []);
        assert.deepEqual(selected.subjectFeatures, []);
        assert.deepEqual(selected.anchorPairs, []);
        assert.equal(api.consumeFullRows(selected).consumedRows, 0);
        assert.deepEqual(
          api.consumeFullRows(selected),
          expectedConsumers(oracle(data, request))["full-rows"],
        );
        assert.equal(next.returnedReferences, 0);
        for (const key of ["queryFeatures", "subjectFeatures", "anchorPairs"]) {
          assert(Object.isFrozen(selected[key]));
          assert.notEqual(selected[key], next.value[key]);
        }
      } finally {
        prepared.dispose();
      }
    });

    test(`${backendName}/${builder}: same-annotation self comparison preserves separate roles and every ordered alternative`, () => {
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
      const prepared = value(api.prepareFixture(data, backend, { resultArrayBuilder: builder }));
      try {
        const selected = value(prepared.selectRegions(request));
        assert.deepEqual(
          selected.anchorPairs.map((row) => row.id),
          ["self", "forward", "reverse"],
        );
        assert.notEqual(selected.queryFeatures, selected.subjectFeatures);
        assert.equal(selected.queryFeatures[0], selected.subjectFeatures[0]);
        assert.deepEqual(
          api.consumeFullRows(selected),
          expectedConsumers(oracle(data, request))["full-rows"],
        );
      } finally {
        prepared.dispose();
      }
    });

    test(`${backendName}/${builder}: max-safe bounds and exact UTF-16 tie order survive full-row consumption`, () => {
      const data = fixture(0);
      const max = Number.MAX_SAFE_INTEGER;
      data.sequences.forEach((row) => {
        row.length = null;
      });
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
      const region = (side) => ({
        sequence: { assemblyId: side, sequenceId: "c0" },
        start: max - 2,
        end: max,
      });
      const request = { query: region("query"), subject: region("subject") };
      const prepared = value(api.prepareFixture(data, backend, { resultArrayBuilder: builder }));
      try {
        const selected = value(prepared.selectRegions(request));
        assert.deepEqual(
          selected.queryFeatures.map((row) => row.id),
          ["__proto__", "\ud800", "😀", "\udfff", "\ue000"],
        );
        assert.equal(selected.queryFeatures[0].start, max - 2);
        assert.equal(selected.queryFeatures[0].end, max);
        assert.deepEqual(
          api.consumeFullRows(selected),
          expectedConsumers(oracle(data, request))["full-rows"],
        );
      } finally {
        prepared.dispose();
      }
    });

    for (const [name, change, path, code] of [
      ["null mode", (r) => ({ ...r, queryMode: null }), ["query", "mode"], "invalid-shape"],
      [
        "undefined mode",
        (r) => ({ ...r, subjectMode: undefined }),
        ["subjectMode"],
        "invalid-shape",
      ],
      [
        "zero interval",
        (r) => ({ ...r, query: { ...r.query, end: r.query.start } }),
        ["query"],
        "invalid-interval",
      ],
      ["wrong role", (r) => ({ ...r, subject: r.query }), ["subject"], "role-mismatch"],
    ])
      test(`${backendName}/${builder}: ${name} rejects without poisoning subsequent full-row or diagnostic queries`, () => {
        const { data, request } = completedFixture();
        const prepared = value(api.prepareFixture(data, backend, { resultArrayBuilder: builder }));
        const expected = {
          ok: false,
          diagnostics: [{ code, severity: "error", path, message: code }],
        };
        try {
          assert.deepEqual(prepared.selectRegions(change(request)), expected);
          assert.deepEqual(prepared.profileQuery(change(request)), expected);
          assert.equal(
            api.consumeFullRows(value(prepared.selectRegions(request))).checksum,
            2965249994,
          );
          assert.equal(
            api.consumeFullRows(value(prepared.profileQuery(request)).value).checksum,
            2965249994,
          );
        } finally {
          prepared.dispose();
        }
      });

    test(`${backendName}/${builder}: seeded full-row outputs equal the independent brute-force and consumer oracles`, () => {
      for (let seed = 1; seed <= 6; seed++) {
        const data = fixture(400 + seed * 20, seed);
        const prepared = value(api.prepareFixture(data, backend, { resultArrayBuilder: builder }));
        try {
          for (const kind of ["sparse", "medium", "broad"])
            for (const request of requests(data, kind, 10, seed + 99)) {
              const expected = oracle(data, request);
              const selected = value(prepared.selectRegions(request));
              assert.deepEqual(selected, expected);
              assert.deepEqual(
                api.consumeFullRows(selected),
                expectedConsumers(expected)["full-rows"],
              );
            }
        } finally {
          prepared.dispose();
        }
      }
    });
  }

for (const [backendName, backend] of backends) {
  for (const snapshotArrayBuilder of ["control", "dense"])
    for (const resultArrayBuilder of builders)
      test(`${backendName}/${snapshotArrayBuilder}/${resultArrayBuilder}: snapshot and result builders remain independently selectable`, () => {
        const { data, request } = completedFixture();
        const prepared = value(
          api.prepareFixture(data, backend, { snapshotArrayBuilder, resultArrayBuilder }),
        );
        try {
          const rows = value(prepared.selectRegions(request));
          assert.equal(api.consumeFullRows(rows).checksum, 2965249994);
          assert.deepEqual(
            api.consumeFullRows(rows),
            expectedConsumers(oracle(data, request))["full-rows"],
          );
          assert.equal(
            value(prepared.profileQuery(request)).resultArrayBuilder,
            resultArrayBuilder,
          );
          assert.equal(
            rows.queryFeatures[0],
            value(prepared.lookupFeature({ annotationSetId: "query", featureId: "qA" })),
          );
        } finally {
          prepared.dispose();
        }
      });

  for (const builder of builders)
    test(`${backendName}/${builder}: unsupported snapshot options retain their own structured diagnostics`, () => {
      const { data } = completedFixture();
      assert.deepEqual(
        api.prepareFixture(data, backend, {
          resultArrayBuilder: builder,
          snapshotArrayBuilder: "bad",
        }),
        {
          ok: false,
          diagnostics: [
            {
              code: "invalid-shape",
              severity: "error",
              path: ["snapshotArrayBuilder"],
              message: "invalid-shape",
            },
          ],
        },
      );
    });

  for (const [name, options, path] of [
    ["null", null, []],
    ["array", [], []],
    ["unknown key", { resultBuilder: "control" }, ["resultBuilder"]],
    ["null builder", { resultArrayBuilder: null }, ["resultArrayBuilder"]],
    ["undefined builder", { resultArrayBuilder: undefined }, ["resultArrayBuilder"]],
  ])
    test(`${backendName}: invalid ${name} options produce exact structured failures`, () => {
      const { data } = completedFixture();
      assert.deepEqual(api.prepareFixture(data, backend, options), {
        ok: false,
        diagnostics: [{ code: "invalid-shape", severity: "error", path, message: "invalid-shape" }],
      });
    });

  test(`${backendName}: preparation never invokes a result-builder accessor`, () => {
    const { data } = completedFixture();
    let calls = 0;
    const options = Object.defineProperty({}, "resultArrayBuilder", {
      enumerable: true,
      get() {
        calls++;
        return "indexed-fill";
      },
    });
    assert.deepEqual(api.prepareFixture(data, backend, options), {
      ok: false,
      diagnostics: [
        {
          code: "invalid-shape",
          severity: "error",
          path: ["resultArrayBuilder"],
          message: "invalid-shape",
        },
      ],
    });
    assert.equal(calls, 0);
  });

  test(`${backendName}: default and explicit control options produce equal complete results`, () => {
    const { data, request } = completedFixture();
    const implicit = value(api.prepareFixture(data, backend));
    const explicit = value(api.prepareFixture(data, backend, { resultArrayBuilder: "control" }));
    try {
      assert.deepEqual(
        api.consumeFullRows(value(implicit.selectRegions(request))),
        api.consumeFullRows(value(explicit.selectRegions(request))),
      );
      assert.equal(value(implicit.profileQuery(request)).resultArrayBuilder, "control");
    } finally {
      implicit.dispose();
      explicit.dispose();
    }
  });

  test(`${backendName}: changing supplied options cannot change a prepared result builder`, () => {
    const { data, request } = completedFixture();
    const options = { resultArrayBuilder: "indexed-fill" };
    const prepared = value(api.prepareFixture(data, backend, options));
    try {
      options.resultArrayBuilder = "control";
      assert.equal(value(prepared.profileQuery(request)).resultArrayBuilder, "indexed-fill");
      assert.equal(
        api.consumeFullRows(value(prepared.selectRegions(request))).checksum,
        2965249994,
      );
    } finally {
      prepared.dispose();
    }
  });

  for (const [name, change] of [
    [
      "missing nullable field",
      (data) => {
        delete data.sequences[0].length;
      },
    ],
    [
      "undefined label",
      (data) => {
        data.features[0].label = undefined;
      },
    ],
    [
      "unresolved endpoint",
      (data) => {
        data.anchorPairs[0].query.featureId = "missing";
      },
    ],
    [
      "duplicate feature",
      (data) => {
        data.features.push({ ...data.features[0] });
      },
    ],
    [
      "cycle",
      (data) => {
        data.options.cycle = data.options;
      },
    ],
    [
      "custom array key",
      (data) => {
        data.features.extra = true;
      },
    ],
  ])
    test(`${backendName}: ${name} fixture diagnostics are identical across result builders`, () => {
      const { data } = completedFixture();
      change(data);
      const control = api.prepareFixture(data, backend, { resultArrayBuilder: "control" });
      const indexed = api.prepareFixture(data, backend, { resultArrayBuilder: "indexed-fill" });
      assert.equal(control.ok, false);
      assert.deepEqual(indexed, control);
    });
}
