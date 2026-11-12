import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { oracle } from "../bench/oracle.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";
import { completedFixture } from "./completed-fixture.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const value = (result) => {
  if (!result.ok) assert.fail(JSON.stringify(result.diagnostics));
  return result.value;
};

const cells = ["rows", "columns"].flatMap((numericSource) =>
  ["control", "dense"].flatMap((snapshotArrayBuilder) =>
    ["control", "indexed-fill"].flatMap((resultArrayBuilder) =>
      [
        ["typescript", "typescript"],
        ["rust-wasm", wasm],
      ].map(([backendName, backend]) => [
        `${backendName}/${numericSource}/${snapshotArrayBuilder}/${resultArrayBuilder}`,
        backend,
        { numericSource, snapshotArrayBuilder, resultArrayBuilder },
      ]),
    ),
  ),
);

for (const [name, backend, options] of cells) {
  test(`${name}: all four literal consumers retain canonical records after prepared disposal before first extraction`, (t) => {
    const { data, request } = completedFixture();
    const expected = expectedConsumers(oracle(data, request));
    const originalOptions = { ...options };
    const prepared = value(api.prepareFixture(data, backend, originalOptions));
    t.after(() => prepared.dispose());
    const canonical = value(prepared.lookupFeature({ annotationSetId: "query", featureId: "qA" }));
    const selection = value(prepared.selectCompact(request));
    const profiled = value(prepared.profileCompactQuery(request)).value;
    t.after(() => selection.dispose());
    t.after(() => profiled.dispose());
    originalOptions.numericSource = "invalid";
    originalOptions.resultArrayBuilder = "invalid";
    prepared.dispose(); // No extraction has happened: columns must outlive the kernel independently.
    assert.deepEqual(value(api.consumeCompactCount(selection)), expected.count);
    assert.deepEqual(value(api.consumeCompactInspection(selection)), expected.inspect);
    const full = value(api.consumeCompactFullRows(selection));
    assert.deepEqual(full, expected["full-rows"]);
    assert.equal(full.rows.queryFeatures[0], canonical);
    assert.equal(value(profiled.materialize()).queryFeatures[0], canonical);
    assert.notEqual(value(selection.materialize()).queryFeatures, full.rows.queryFeatures);
    const coordinates = value(
      api.consumeCompactCoordinates(
        selection,
        {
          query: new Float64Array(2),
          subject: new Float64Array(4),
          pairEndpoints: new Uint32Array(2),
        },
        {
          query: new Float64Array(12),
          subject: new Float64Array(12),
          pairEndpoints: new Uint32Array(6),
          pairGeometry: new Float64Array(9),
        },
      ),
    );
    assert.deepEqual(coordinates, expected.coordinates);
    assert(Object.is(coordinates.query[0], -0));
    assert.equal(coordinates.checksum, 944682682);
    assert.deepEqual(value(api.consumeCompactFullRows(profiled)), expected["full-rows"]);
  });

  for (const [reason, change, code, path] of [
    [
      "unsafe coordinate",
      (d) => {
        d.features[0].end = Number.MAX_SAFE_INTEGER + 1;
      },
      "invalid-shape",
      ["features", 0, "end"],
    ],
    [
      "negative coordinate",
      (d) => {
        d.features[0].start = -1;
      },
      "invalid-shape",
      ["features", 0, "start"],
    ],
    [
      "fractional coordinate",
      (d) => {
        d.features[0].start = 1.5;
      },
      "invalid-shape",
      ["features", 0, "start"],
    ],
    [
      "missing pair endpoint",
      (d) => {
        d.anchorPairs[0].query.featureId = "absent";
      },
      "unresolved-reference",
      ["anchorPairs", 0],
    ],
    [
      "wrong endpoint role",
      (d) => {
        d.anchorPairs[0].query = { annotationSetId: "subject", featureId: "sA" };
      },
      "role-mismatch",
      ["anchorPairs", 0],
    ],
  ]) {
    test(`${name}: ${reason} rejects through the unchanged shared contract before narrowing`, () => {
      const { data } = completedFixture();
      change(data);
      assert.deepEqual(api.prepareFixture(data, backend, options), {
        ok: false,
        diagnostics: [{ code, severity: "error", path, message: code }],
      });
    });
  }
}

for (const [name, backend] of [
  ["typescript", "typescript"],
  ["rust-wasm", wasm],
]) {
  test(`${name}: omitted numeric source remains row-backed with no added consumer payload`, (t) => {
    const { data } = completedFixture();
    const prepared = value(api.Prepared.prepare(data, backend));
    t.after(() => prepared.dispose());
    assert.equal(prepared.metrics.numericSource, "rows");
    assert.equal(prepared.metrics.consumerColumnBytes, 0);
    assert.equal(prepared.metrics.consumerColumnReusedBytes, 0);
    assert(Object.isFrozen(prepared.metrics));
  });
  for (const numericSource of [null, undefined, "column", "control", 1, {}, []]) {
    test(`${name}: invalid numeric source ${JSON.stringify(numericSource)} is not silently defaulted`, () => {
      const { data } = completedFixture();
      for (const prepare of [api.prepareFixture, api.Prepared.prepare])
        assert.deepEqual(prepare(data, backend, { numericSource }), {
          ok: false,
          diagnostics: [
            {
              code: "invalid-shape",
              severity: "error",
              path: ["numericSource"],
              message: "invalid-shape",
            },
          ],
        });
    });
  }
  test(`${name}: option accessors are rejected without invoking them`, () => {
    let reads = 0;
    const options = Object.defineProperty({}, "numericSource", {
      enumerable: true,
      get() {
        reads++;
        return "columns";
      },
    });
    assert.equal(api.prepareFixture(completedFixture().data, backend, options).ok, false);
    assert.equal(reads, 0);
  });
}
