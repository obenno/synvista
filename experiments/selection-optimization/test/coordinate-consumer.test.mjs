import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as api from "../dist/index.js";
import { completedFixture } from "./completed-fixture.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const backends = ["rows", "columns"].flatMap((numericSource) =>
  ["control", "dense"].flatMap((snapshotArrayBuilder) =>
    ["control", "indexed-fill"].flatMap((resultArrayBuilder) => [
      [
        `typescript/${snapshotArrayBuilder}/${resultArrayBuilder}/${numericSource}`,
        "typescript",
        { snapshotArrayBuilder, resultArrayBuilder, numericSource },
      ],
      [
        `rust-wasm/${snapshotArrayBuilder}/${resultArrayBuilder}/${numericSource}`,
        wasm,
        { snapshotArrayBuilder, resultArrayBuilder, numericSource },
      ],
    ]),
  ),
);
const value = (result) => {
  if (!result.ok) assert.fail(JSON.stringify(result.diagnostics));
  return result.value;
};

function buffers(queryCount, subjectCount, pairCount, capacity = 2) {
  return {
    workspace: {
      query: new Float64Array(capacity * 2),
      subject: new Float64Array(capacity * 2),
      pairEndpoints: new Uint32Array(capacity * 2),
    },
    output: {
      query: new Float64Array(queryCount * 4),
      subject: new Float64Array(subjectCount * 4),
      pairEndpoints: new Uint32Array(pairCount * 2),
      pairGeometry: new Float64Array(pairCount * 3),
    },
  };
}

for (const [name, backend, options] of backends) {
  test(`${name}: row comparator fills preallocated geometry without changing the frozen SO01 control`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const rows = value(prepared.selectRegions(request));
    const { output } = buffers(3, 3, 3);
    const receipt = value(api.consumeRowCoordinatesInto(rows, output));
    assert.deepEqual(receipt, api.consumeCoordinates(rows));
    assert.equal(receipt.query, output.query);
    assert.equal(receipt.checksum, 944682682);
    assert(Object.is(receipt.query[0], -0));
  });

  test(`${name}: reusable two-feature batches complete the literal row geometry and checksum`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const { workspace, output } = buffers(3, 3, 3);
    const receipt = value(api.consumeCompactCoordinates(selection, workspace, output));
    assert.deepEqual(Array.from(receipt.query), [-0, 10, 10, 5, 2, 3, 1, 2.5, 4, 8, 4, 6]);
    assert.deepEqual(Array.from(receipt.subject), [0, 10, 10, 5, 1, 2, 1, 1.5, 5, 9, 4, 7]);
    assert.deepEqual(Array.from(receipt.pairEndpoints), [0, 2, 0, 0, 2, 0]);
    assert.deepEqual(Array.from(receipt.pairGeometry), [5, 7, 2, 5, 5, 0, 6, 5, -1]);
    assert.equal(receipt.outputBytes, 288);
    assert.equal(receipt.checksum, 944682682);
    assert.equal(receipt.query, output.query);
    assert.equal(receipt.subject, output.subject);
    assert.equal(receipt.pairEndpoints, output.pairEndpoints);
    assert.equal(receipt.pairGeometry, output.pairGeometry);
    assert(Object.isFrozen(receipt));
  });

  for (const [reason, change, code, path] of [
    [
      "late small output",
      (w, o) => {
        o.pairGeometry = new Float64Array(8);
      },
      "insufficient-capacity",
      ["output", "pairGeometry"],
    ],
    [
      "late wrong output type",
      (w, o) => {
        o.pairGeometry = new Float32Array(9);
      },
      "invalid-buffer",
      ["output", "pairGeometry"],
    ],
    [
      "shared workspace",
      (w) => {
        w.pairEndpoints = new Uint32Array(new SharedArrayBuffer(16));
      },
      "unsupported-storage",
      ["workspace", "pairEndpoints"],
    ],
    [
      "short workspace",
      (w) => {
        w.query = new Float64Array(1);
      },
      "insufficient-capacity",
      ["workspace", "query"],
    ],
    [
      "output overlap",
      (w, o) => {
        o.subject = o.query;
      },
      "overlapping-output",
      ["output", "subject"],
    ],
    [
      "scratch/output overlap",
      (w, o) => {
        w.query = o.query;
      },
      "overlapping-output",
      ["output", "query"],
    ],
    [
      "late accessor",
      (w, o) => {
        Object.defineProperty(o, "pairGeometry", {
          get() {
            throw Error("getter invoked");
          },
        });
      },
      "invalid-batch",
      ["output", "pairGeometry"],
    ],
  ]) {
    test(`${name}: completed consumer preflights ${reason} before mutating any caller storage`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const { workspace, output } = buffers(3, 3, 3);
      const original = [...Object.values(workspace), ...Object.values(output)].map(
        (view) => view.buffer,
      );
      change(workspace, output);
      // Keep replaced backings too; inspect descriptors without invoking the late accessor.
      const supplied = [workspace, output].flatMap((record) =>
        Object.values(Object.getOwnPropertyDescriptors(record)).flatMap((descriptor) =>
          "value" in descriptor && ArrayBuffer.isView(descriptor.value)
            ? [descriptor.value.buffer]
            : [],
        ),
      );
      const storage = [...new Set([...original, ...supplied])];
      storage.forEach((buffer) => new Uint8Array(buffer).fill(83));
      const before = storage.map((buffer) => new Uint8Array(buffer).slice());
      assert.deepEqual(api.consumeCompactCoordinates(selection, workspace, output), {
        ok: false,
        diagnostics: [{ code, severity: "error", path, message: code }],
      });
      storage.forEach((buffer, i) => assert.deepEqual(new Uint8Array(buffer), before[i]));
      const recovery = buffers(3, 3, 3, 1);
      assert.equal(
        value(api.consumeCompactCoordinates(selection, recovery.workspace, recovery.output))
          .checksum,
        944682682,
      );
    });
  }

  test(`${name}: larger offset output views preserve unwritten capacity and can be reused after caller mutation`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const { workspace } = buffers(3, 3, 3, 1);
    const output = {
      query: new Float64Array(new ArrayBuffer(144), 16, 14).fill(97),
      subject: new Float64Array(14).fill(97),
      pairEndpoints: new Uint32Array(8).fill(97),
      pairGeometry: new Float64Array(11).fill(97),
    };
    const receipt = value(api.consumeCompactCoordinates(selection, workspace, output));
    assert.equal(receipt.checksum, 944682682);
    assert.equal(receipt.outputBytes, 288);
    assert.deepEqual(Array.from(output.query.subarray(12)), [97, 97]);
    assert.deepEqual(Array.from(output.subject.subarray(12)), [97, 97]);
    assert.deepEqual(Array.from(output.pairEndpoints.subarray(6)), [97, 97]);
    assert.deepEqual(Array.from(output.pairGeometry.subarray(9)), [97, 97]);
    Object.values(output).forEach((view) => view.fill(91));
    assert.equal(
      value(api.consumeCompactCoordinates(selection, workspace, output)).checksum,
      944682682,
    );
    assert.equal(value(selection.featureAt("query", 0)).start, -0);
  });
}
