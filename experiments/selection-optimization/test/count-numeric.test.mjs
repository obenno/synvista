import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { completedFixture } from "./completed-fixture.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const value = (result) => {
  if (!result.ok) assert.fail(JSON.stringify(result.diagnostics));
  return result.value;
};
const failure = (code, path) => ({
  ok: false,
  diagnostics: [{ code, severity: "error", path, message: code }],
});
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
const buffers = () => ({
  workspace: {
    query: new Float64Array(2),
    subject: new Float64Array(4),
    pairEndpoints: new Uint32Array(2),
  },
  output: {
    query: new Float64Array(12),
    subject: new Float64Array(12),
    pairEndpoints: new Uint32Array(6),
    pairGeometry: new Float64Array(9),
  },
});

for (const [name, backend, options] of cells) {
  test(`${name}: direct counts interleave with retained coordinates and recover from invalid calls`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const retained = value(prepared.selectCompact(request));
    t.after(() => retained.dispose());
    const totals = value(prepared.countRegions(request));
    assert.deepEqual(totals, {
      datasetId: "literal",
      revision: "r1",
      queryMode: "contained",
      subjectMode: "contained",
      queryFeatures: 3,
      subjectFeatures: 3,
      anchorPairs: 3,
    });
    assert(Object.isFrozen(totals));
    assert.deepEqual(value(prepared.profileCountQuery(request)).value, totals);
    assert.deepEqual(value(api.consumeCompactCount(retained)), api.consumeDirectCount(totals));
    assert.deepEqual(
      prepared.countRegions({ ...request, queryMode: null }),
      failure("invalid-shape", ["query", "mode"]),
    );
    const target = {
      query: { start: 0, count: 3, coordinates: new Float64Array(8).fill(71) },
      subject: { start: 0, count: 3, coordinates: new Float64Array(8).fill(73) },
      pairs: { start: 0, count: 3, endpoints: new Uint32Array(8).fill(79) },
    };
    // Capture actual supplied storage after replacement, not the discarded original view.
    target.pairs.endpoints = new Uint32Array(new ArrayBuffer(40), 4, 5).fill(83);
    const storage = [
      target.query.coordinates.buffer,
      target.subject.coordinates.buffer,
      target.pairs.endpoints.buffer,
    ];
    const before = storage.map((b) => new Uint8Array(b).slice());
    assert.deepEqual(
      retained.extractCoordinates(target),
      failure("insufficient-capacity", ["pairs", "endpoints"]),
    );
    storage.forEach((b, i) => assert.deepEqual(new Uint8Array(b), before[i]));
    const narrow = { ...request, query: { ...request.query, end: 4 } };
    assert.equal(value(prepared.countRegions(narrow)).anchorPairs, 0);
    const profiled = value(prepared.profileCompactQuery(narrow)).value;
    t.after(() => profiled.dispose());
    assert.equal(value(profiled.counts()).queryFeatures, 1);
    assert.deepEqual(value(prepared.countRegions(request)), totals);
    const { workspace, output } = buffers();
    assert.equal(
      value(api.consumeCompactCoordinates(retained, workspace, output)).checksum,
      944682682,
    );
    assert.deepEqual(Array.from(output.pairEndpoints), [0, 2, 0, 0, 2, 0]);
    assert(Object.is(output.query[0], -0));
  });
  for (const order of ["prepared-first", "selection-first"]) {
    test(`${name}: ${order} preserves lazy numeric siblings after count queries before first extraction`, (t) => {
      const { data, request } = completedFixture();
      const mutableOptions = { ...options };
      const prepared = value(api.Prepared.prepare(data, backend, mutableOptions));
      t.after(() => prepared.dispose());
      const first = value(prepared.selectCompact(request));
      const sibling = value(prepared.profileCompactQuery(request)).value;
      t.after(() => first.dispose());
      t.after(() => sibling.dispose());
      const rows = value(prepared.profileQuery(request)).value;
      const direct = value(prepared.countRegions(request));
      assert.deepEqual(value(prepared.profileCountQuery(request)).value, direct);
      assert.deepEqual(api.consumeDirectCount(direct), {
        queryFeatures: 3,
        subjectFeatures: 3,
        anchorPairs: 3,
        checksum: 1975886757,
      });
      mutableOptions.numericSource = "invalid";
      mutableOptions.resultArrayBuilder = "invalid";
      mutableOptions.snapshotArrayBuilder = "invalid";
      data.features.length = 0;
      data.anchorPairs.length = 0;
      if (order === "prepared-first") prepared.dispose();
      else {
        first.dispose();
        assert.deepEqual(first.extractCoordinates(null), failure("disposed-selection", []));
        assert.deepEqual(value(prepared.countRegions(request)), direct);
        prepared.dispose();
      }
      // Neither sibling has extracted yet: first column reads must survive kernel disposal.
      const { workspace, output } = buffers();
      const geometry = value(api.consumeCompactCoordinates(sibling, workspace, output));
      assert.equal(geometry.checksum, 944682682);
      assert.deepEqual(Array.from(geometry.pairEndpoints), [0, 2, 0, 0, 2, 0]);
      assert(Object.is(geometry.query[0], -0));
      assert.deepEqual(value(api.consumeCompactCount(sibling)), api.consumeCount(rows));
      assert.deepEqual(value(api.consumeCompactInspection(sibling)), api.consumeInspection(rows));
      const full = value(api.consumeCompactFullRows(sibling));
      assert.deepEqual(full, api.consumeFullRows(rows));
      assert.equal(full.rows.queryFeatures[0], rows.queryFeatures[0]);
      assert.notEqual(value(sibling.materialize()).queryFeatures, full.rows.queryFeatures);
      if (order === "prepared-first") {
        const other = buffers();
        assert.equal(
          value(api.consumeCompactCoordinates(first, other.workspace, other.output)).checksum,
          944682682,
        );
      }
      sibling.dispose();
      sibling.dispose();
      assert.deepEqual(sibling.extractCoordinates(null), failure("disposed-selection", []));
      assert.deepEqual(prepared.countRegions(null), failure("disposed-instance", []));
      assert.deepEqual(prepared.profileCountQuery(null), failure("disposed-instance", []));
      assert.equal(api.consumeDirectCount(direct).checksum, 1975886757);
      assert.equal(geometry.checksum, 944682682);
    });
  }
}
