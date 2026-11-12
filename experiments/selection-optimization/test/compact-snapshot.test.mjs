import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { completedFixture } from "./completed-fixture.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";
import { oracle } from "../bench/oracle.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const value = (result) => {
  if (!result.ok) assert.fail(JSON.stringify(result.diagnostics));
  return result.value;
};

for (const [name, backend] of [
  ["typescript", "typescript"],
  ["rust-wasm", wasm],
]) {
  for (const options of [undefined, {}])
    test(`${name}: omitted snapshot builder keeps existing compact callers usable (${options === undefined ? "omitted options" : "empty options"})`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      assert.equal(value(api.consumeCompactInspection(selection)).checksum, 3334846882);
      assert.equal(value(api.consumeCompactFullRows(selection)).checksum, 2965249994);
    });

  for (const snapshotArrayBuilder of ["invalid", null, undefined])
    test(`${name}: compact callers reject invalid snapshot builder ${String(snapshotArrayBuilder)}`, () => {
      const { data } = completedFixture();
      const rejected = api.prepareFixture(data, backend, { snapshotArrayBuilder });
      if (rejected.ok) rejected.value.dispose();
      assert.deepEqual(rejected, {
        ok: false,
        diagnostics: [
          {
            code: "invalid-shape",
            severity: "error",
            path: ["snapshotArrayBuilder"],
            message: "invalid-shape",
          },
        ],
      });
    });

  for (const snapshotArrayBuilder of ["control", "dense"])
    test(`${name}/${snapshotArrayBuilder}: static preparation keeps options detached and complete compact consumers after prepared disposal`, (t) => {
      const { data, request } = completedFixture();
      const expected = expectedConsumers(oracle(structuredClone(data), request));
      const options = { snapshotArrayBuilder };
      const prepared = value(api.Prepared.prepare(data, backend, options));
      t.after(() => prepared.dispose());
      options.snapshotArrayBuilder = "invalid";
      data.features.length = 0;
      data.anchorPairs.length = 0;
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      prepared.dispose();
      assert.deepEqual(value(api.consumeCompactCount(selection)), expected.count);
      assert.deepEqual(value(api.consumeCompactInspection(selection)), expected.inspect);
      const full = value(api.consumeCompactFullRows(selection));
      assert.deepEqual(full, expected["full-rows"]);
      selection.dispose();
      assert.equal(api.consumeFullRows(full.rows).checksum, 2965249994);
      assert.deepEqual(selection.materialize(), {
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
    });
}
