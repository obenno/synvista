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
const failure = (code, path = []) => ({
  ok: false,
  diagnostics: [{ code, severity: "error", path, message: code }],
});
const batch = () => ({
  query: { start: 0, count: 3, coordinates: new Float64Array(8).fill(71) },
  subject: { start: 0, count: 3, coordinates: new Float64Array(8).fill(73) },
  pairs: { start: 0, count: 3, endpoints: new Uint32Array(8).fill(79) },
});

for (const snapshotArrayBuilder of ["control", "dense"])
  for (const resultArrayBuilder of ["control", "indexed-fill"])
    for (const [backendName, backend] of [
      ["typescript", "typescript"],
      ["rust-wasm", wasm],
    ]) {
      const name = `${backendName}/${snapshotArrayBuilder}/${resultArrayBuilder}`;
      test(`${name}: direct queries preserve literal coordinate selections and captured builders through disposal`, (t) => {
        const { data, request } = completedFixture();
        const options = { snapshotArrayBuilder, resultArrayBuilder };
        const prepared = value(api.prepareFixture(data, backend, options));
        t.after(() => prepared.dispose());
        const regular = value(prepared.selectCompact(request));
        const profiled = value(prepared.profileCompactQuery(request)).value;
        t.after(() => regular.dispose());
        t.after(() => profiled.dispose());
        const rows = value(prepared.selectRegions(request));
        const counts = value(prepared.countRegions(request));
        const expected = {
          queryFeatures: 3,
          subjectFeatures: 3,
          anchorPairs: 3,
          checksum: 1975886757,
        };
        assert.deepEqual(api.consumeDirectCount(counts), expected);
        const target = batch();
        value(regular.extractCoordinates(target));
        assert.deepEqual(Array.from(target.query.coordinates), [-0, 10, 2, 3, 4, 8, 71, 71]);
        assert.deepEqual(Array.from(target.subject.coordinates), [0, 10, 1, 2, 5, 9, 73, 73]);
        assert.deepEqual(Array.from(target.pairs.endpoints), [0, 2, 0, 0, 2, 0, 79, 79]);
        for (const end of [1, 12, 4, 10, 1, 10]) {
          const next = { ...request, query: { ...request.query, end } };
          const direct = value(prepared.countRegions(next));
          const selected = value(prepared.selectCompact(next));
          try {
            assert.deepEqual(
              api.consumeDirectCount(direct),
              value(api.consumeCompactCount(selected)),
            );
            assert.deepEqual(value(prepared.profileCountQuery(next)).value, direct);
          } finally {
            selected.dispose();
          }
        }
        assert.deepEqual(
          prepared.countRegions({ ...request, queryMode: null }),
          failure("invalid-shape", ["query", "mode"]),
        );
        const invalid = batch();
        invalid.pairs.endpoints = new Uint32Array(5).fill(83);
        const before = Object.values(invalid).map((role) =>
          new Uint8Array((role.coordinates ?? role.endpoints).buffer).slice(),
        );
        assert.deepEqual(
          regular.extractCoordinates(invalid),
          failure("insufficient-capacity", ["pairs", "endpoints"]),
        );
        Object.values(invalid).forEach((role, i) =>
          assert.deepEqual(new Uint8Array((role.coordinates ?? role.endpoints).buffer), before[i]),
        );
        assert.deepEqual(api.consumeDirectCount(value(prepared.countRegions(request))), expected);
        options.snapshotArrayBuilder = "unsupported";
        options.resultArrayBuilder = "unsupported";
        data.features.length = 0;
        data.anchorPairs.length = 0;
        prepared.dispose();
        for (const selection of [regular, profiled]) {
          const fresh = batch();
          value(selection.extractCoordinates(fresh));
          assert.deepEqual(fresh, target);
          const first = value(selection.materialize());
          const second = value(selection.materialize());
          assert.deepEqual(first, rows);
          assert.notEqual(first.queryFeatures, second.queryFeatures);
          assert.equal(first.queryFeatures[0], rows.queryFeatures[0]);
          assert(Object.isFrozen(first.queryFeatures));
          assert.deepEqual(value(api.consumeCompactCount(selection)), expected);
          selection.dispose();
          assert.deepEqual(selection.extractCoordinates(null), failure("disposed-selection"));
        }
        assert.deepEqual(prepared.countRegions(null), failure("disposed-instance"));
        assert.deepEqual(api.consumeDirectCount(counts), expected);
        assert.deepEqual(api.consumeCount(rows), expected);
      });
      test(`${name}: disposing one coordinate selection leaves counts and a lazy sibling independent`, (t) => {
        const { data, request } = completedFixture();
        const prepared = value(
          api.prepareFixture(data, backend, { snapshotArrayBuilder, resultArrayBuilder }),
        );
        t.after(() => prepared.dispose());
        const first = value(prepared.selectCompact(request));
        const sibling = value(prepared.profileCompactQuery(request)).value;
        t.after(() => first.dispose());
        t.after(() => sibling.dispose());
        const output = {
          query: new Float64Array(12),
          subject: new Float64Array(12),
          pairEndpoints: new Uint32Array(6),
          pairGeometry: new Float64Array(9),
        };
        const workspace = {
          query: new Float64Array(2),
          subject: new Float64Array(4),
          pairEndpoints: new Uint32Array(2),
        };
        const geometry = value(api.consumeCompactCoordinates(first, workspace, output));
        assert.equal(geometry.checksum, 944682682);
        assert.deepEqual(Array.from(geometry.pairEndpoints), [0, 2, 0, 0, 2, 0]);
        first.dispose();
        first.dispose();
        assert.deepEqual(first.extractCoordinates(null), failure("disposed-selection"));
        const counts = value(prepared.countRegions(request));
        assert.deepEqual(api.consumeDirectCount(counts), {
          queryFeatures: 3,
          subjectFeatures: 3,
          anchorPairs: 3,
          checksum: 1975886757,
        });
        assert.equal(
          value(prepared.countRegions({ ...request, subject: { ...request.subject, end: 1 } }))
            .anchorPairs,
          0,
        );
        assert.deepEqual(
          prepared.countRegions({ ...request, subjectMode: null }),
          failure("invalid-shape", ["subject", "mode"]),
        );
        assert.deepEqual(value(prepared.profileCountQuery(request)).value, counts);
        prepared.dispose();
        const raw = batch();
        value(sibling.extractCoordinates(raw));
        assert.deepEqual(Array.from(raw.query.coordinates), [-0, 10, 2, 3, 4, 8, 71, 71]);
        assert.deepEqual(Array.from(raw.subject.coordinates), [0, 10, 1, 2, 5, 9, 73, 73]);
        assert.deepEqual(Array.from(raw.pairs.endpoints), [0, 2, 0, 0, 2, 0, 79, 79]);
        assert.deepEqual(Array.from(geometry.query), [-0, 10, 10, 5, 2, 3, 1, 2.5, 4, 8, 4, 6]);
        assert.deepEqual(Array.from(geometry.subject), [0, 10, 10, 5, 1, 2, 1, 1.5, 5, 9, 4, 7]);
        assert.deepEqual(Array.from(geometry.pairGeometry), [5, 7, 2, 5, 5, 0, 6, 5, -1]);
        assert.equal(geometry.checksum, 944682682);
        assert.equal(api.consumeDirectCount(counts).checksum, 1975886757);
        assert.equal(value(api.consumeCompactFullRows(sibling)).checksum, 2965249994);
        sibling.dispose();
        assert.deepEqual(sibling.materialize(), failure("disposed-selection"));
      });
    }
