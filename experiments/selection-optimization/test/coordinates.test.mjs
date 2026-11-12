import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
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
const failure = (code, path) => ({
  ok: false,
  diagnostics: [{ code, severity: "error", path, message: code }],
});
const batch = () => ({
  query: { start: 0, count: 3, coordinates: new Float64Array(8).fill(71) },
  subject: { start: 0, count: 3, coordinates: new Float64Array(8).fill(73) },
  pairs: { start: 0, count: 3, endpoints: new Uint32Array(8).fill(79) },
});

for (const [name, backend, options] of backends) {
  for (const [reason, make, code] of [
    ["signed endpoint", () => new Int32Array(8).fill(83), "invalid-buffer"],
    ["floating endpoint", () => new Float64Array(8).fill(89), "invalid-buffer"],
    ["short endpoint", () => new Uint32Array(5).fill(97), "insufficient-capacity"],
    [
      "shared endpoint",
      () => new Uint32Array(new SharedArrayBuffer(32)).fill(101),
      "unsupported-storage",
    ],
    [
      "resizable endpoint",
      () => new Uint32Array(new ArrayBuffer(32, { maxByteLength: 64 })).fill(103),
      "unsupported-storage",
    ],
  ]) {
    test(`${name}: rejection preserves every actual replaced buffer byte for a late ${reason}`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const target = batch();
      target.pairs.endpoints = make();
      const storage = [
        target.query.coordinates.buffer,
        target.subject.coordinates.buffer,
        target.pairs.endpoints.buffer,
      ];
      const before = storage.map((buffer) => new Uint8Array(buffer).slice());
      assert.deepEqual(selection.extractCoordinates(target), failure(code, ["pairs", "endpoints"]));
      storage.forEach((buffer, i) => assert.deepEqual(new Uint8Array(buffer), before[i]));
      const recovery = batch();
      value(selection.extractCoordinates(recovery));
      assert.deepEqual(Array.from(recovery.pairs.endpoints), [0, 2, 0, 0, 2, 0, 79, 79]);
    });
  }

  test(`${name}: a late cross-output conflict leaves the entire backing buffer unchanged`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const storage = new ArrayBuffer(256);
    new Uint8Array(storage).fill(0x5d);
    const before = new Uint8Array(storage).slice();
    assert.deepEqual(
      selection.extractCoordinates({
        query: { start: 0, count: 3, coordinates: new Float64Array(storage, 16, 8) },
        subject: { start: 0, count: 3, coordinates: new Float64Array(storage, 64, 8) },
        pairs: { start: 0, count: 3, endpoints: new Uint32Array(storage, 104, 8) },
      }),
      failure("overlapping-output", ["pairs"]),
    );
    assert.deepEqual(new Uint8Array(storage), before);
  });

  for (const [reason, make, path] of [
    ["null root", () => null, []],
    ["array root", () => [], []],
    ["custom root prototype", () => Object.create({ query: null }), []],
    [
      "symbol root role",
      () => {
        const b = batch();
        b[Symbol("role")] = 1;
        return b;
      },
      ["Symbol(role)"],
    ],
    ["null role", () => ({ ...batch(), query: null }), ["query"]],
    [
      "extra role property",
      () => {
        const b = batch();
        b.query.extra = 1;
        return b;
      },
      ["query", "extra"],
    ],
    [
      "hidden output",
      () => {
        const b = batch();
        Object.defineProperty(b.pairs, "endpoints", { enumerable: false });
        return b;
      },
      ["pairs", "endpoints"],
    ],
  ]) {
    test(`${name}: ${reason} rejects without traversing caller accessors`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      assert.deepEqual(
        selection.extractCoordinates(make()),
        failure(reason === "symbol root role" ? "invalid-role" : "invalid-batch", path),
      );
      assert.equal(value(selection.counts()).anchorPairs, 3);
    });
  }

  for (const role of ["query", "subject", "pairs"]) {
    test(`${name}: ${role} count cannot extend past its selected end`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const target = batch();
      target[role].start = 3;
      target[role].count = 1;
      assert.deepEqual(
        selection.extractCoordinates(target),
        failure("invalid-range", [role, "count"]),
      );
      assert.deepEqual(Array.from(target.query.coordinates), Array(8).fill(71));
      assert.deepEqual(Array.from(target.subject.coordinates), Array(8).fill(73));
      assert.deepEqual(Array.from(target.pairs.endpoints), Array(8).fill(79));
    });
  }

  test(`${name}: extracting into fresh caller buffers each time never returns mutable internal storage`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    const sibling = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    t.after(() => sibling.dispose());
    const first = batch();
    value(selection.extractCoordinates(first));
    first.query.coordinates.fill(99);
    first.subject.coordinates.fill(98);
    first.pairs.endpoints.fill(97);
    const next = batch();
    value(selection.extractCoordinates(next));
    const other = batch();
    value(sibling.extractCoordinates(other));
    assert.deepEqual(Array.from(next.query.coordinates), [-0, 10, 2, 3, 4, 8, 71, 71]);
    assert.deepEqual(Array.from(other.subject.coordinates), [0, 10, 1, 2, 5, 9, 73, 73]);
    assert.deepEqual(Array.from(next.pairs.endpoints), [0, 2, 0, 0, 2, 0, 79, 79]);
    assert.equal(value(selection.featureAt("query", 0)), value(sibling.featureAt("query", 0)));
    assert(Object.is(value(selection.featureAt("query", 0)).start, -0));
  });
  test(`${name}: partial and end batches use selected positions and global per-role endpoints`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const target = batch();
    target.query.start = 1;
    target.query.count = 2;
    target.subject.start = 2;
    target.subject.count = 1;
    target.pairs.start = 1;
    target.pairs.count = 2;
    const receipt = value(selection.extractCoordinates(target));
    assert.deepEqual(Array.from(target.query.coordinates), [2, 3, 4, 8, 71, 71, 71, 71]);
    assert.deepEqual(Array.from(target.subject.coordinates), [5, 9, 73, 73, 73, 73, 73, 73]);
    assert.deepEqual(Array.from(target.pairs.endpoints), [0, 0, 2, 0, 79, 79, 79, 79]);
    assert.deepEqual(receipt, {
      queryFeatures: 2,
      subjectFeatures: 1,
      anchorPairs: 2,
      outputBytes: 64,
    });
  });

  test(`${name}: attached zero-length buffers accept end-empty batches including negative-zero ranges`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    assert.deepEqual(
      value(
        selection.extractCoordinates({
          query: { start: 3, count: -0, coordinates: new Float64Array(0) },
          subject: { start: -0, count: 0, coordinates: new Float64Array(0) },
          pairs: { start: 3, count: 0, endpoints: new Uint32Array(0) },
        }),
      ),
      { queryFeatures: -0, subjectFeatures: 0, anchorPairs: 0, outputBytes: 0 },
    );
  });

  test(`${name}: only written prefixes alias; touching ranges and unused overlapping capacity are allowed`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const storage = new ArrayBuffer(160);
    new Uint8Array(storage).fill(0x7f);
    const before = new Uint8Array(storage).slice();
    const query = new Float64Array(storage, 16, 12);
    const subject = new Float64Array(storage, 32, 8);
    const endpoints = new Uint32Array(storage, 48, 20);
    value(
      selection.extractCoordinates({
        query: { start: 0, count: 1, coordinates: query },
        subject: { start: 2, count: 1, coordinates: subject },
        pairs: { start: 2, count: 1, endpoints },
      }),
    );
    assert.deepEqual(Array.from(new Float64Array(storage, 16, 4)), [-0, 10, 5, 9]);
    assert.deepEqual(Array.from(new Uint32Array(storage, 48, 2)), [2, 0]);
    assert.deepEqual(new Uint8Array(storage, 0, 16), before.subarray(0, 16));
    assert.deepEqual(new Uint8Array(storage, 56), before.subarray(56));
  });

  test(`${name}: an empty written range may share a nonempty output view`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const shared = new Float64Array(2).fill(99);
    value(
      selection.extractCoordinates({
        query: { start: 0, count: 1, coordinates: shared },
        subject: { start: 3, count: 0, coordinates: shared },
        pairs: { start: 3, count: 0, endpoints: new Uint32Array(shared.buffer) },
      }),
    );
    assert.deepEqual(Array.from(shared), [-0, 10]);
  });

  for (const [reason, change, code, path] of [
    [
      "extra role",
      (b) => {
        b.other = b.query;
      },
      "invalid-role",
      ["other"],
    ],
    [
      "missing role",
      (b) => {
        delete b.pairs;
      },
      "invalid-batch",
      ["pairs"],
    ],
    [
      "accessor role",
      (b) => {
        Object.defineProperty(b, "pairs", {
          get() {
            throw Error("getter invoked");
          },
        });
      },
      "invalid-batch",
      ["pairs"],
    ],
    [
      "accessor range",
      (b) => {
        Object.defineProperty(b.subject, "count", {
          get() {
            throw Error("getter invoked");
          },
        });
      },
      "invalid-batch",
      ["subject", "count"],
    ],
    [
      "accessor output",
      (b) => {
        Object.defineProperty(b.pairs, "endpoints", {
          get() {
            throw Error("getter invoked");
          },
        });
      },
      "invalid-batch",
      ["pairs", "endpoints"],
    ],
    [
      "wrong coordinate brand",
      (b) => {
        b.subject.coordinates = new Float32Array(8);
      },
      "invalid-buffer",
      ["subject", "coordinates"],
    ],
    [
      "wrong endpoint brand",
      (b) => {
        b.pairs.endpoints = new Int32Array(8);
      },
      "invalid-buffer",
      ["pairs", "endpoints"],
    ],
    [
      "DataView",
      (b) => {
        b.pairs.endpoints = new DataView(new ArrayBuffer(64));
      },
      "invalid-buffer",
      ["pairs", "endpoints"],
    ],
    [
      "prototype fake",
      (b) => {
        b.query.coordinates = Object.create(Float64Array.prototype);
      },
      "invalid-buffer",
      ["query", "coordinates"],
    ],
    [
      "spoofed real brand",
      (b) => {
        const v = new Uint32Array(8);
        Object.setPrototypeOf(v, Float64Array.prototype);
        b.query.coordinates = v;
      },
      "invalid-buffer",
      ["query", "coordinates"],
    ],
    [
      "late undersized endpoint",
      (b) => {
        b.pairs.endpoints = new Uint32Array(5);
      },
      "insufficient-capacity",
      ["pairs", "endpoints"],
    ],
    [
      "small view large backing",
      (b) => {
        b.subject.coordinates = new Float64Array(new ArrayBuffer(4096), 16, 5);
      },
      "insufficient-capacity",
      ["subject", "coordinates"],
    ],
    [
      "identical role outputs",
      (b) => {
        b.subject.coordinates = b.query.coordinates;
      },
      "overlapping-output",
      ["subject"],
    ],
    [
      "mixed element overlap",
      (b) => {
        b.pairs.endpoints = new Uint32Array(b.query.coordinates.buffer, 8, 6);
      },
      "overlapping-output",
      ["pairs"],
    ],
    [
      "shared storage",
      (b) => {
        b.pairs.endpoints = new Uint32Array(new SharedArrayBuffer(32));
      },
      "unsupported-storage",
      ["pairs", "endpoints"],
    ],
    [
      "resizable storage",
      (b) => {
        b.subject.coordinates = new Float64Array(new ArrayBuffer(64, { maxByteLength: 64 }), 0, 8);
      },
      "unsupported-storage",
      ["subject", "coordinates"],
    ],
    [
      "detached storage",
      (b) => {
        const v = new Uint32Array(8);
        structuredClone(v.buffer, { transfer: [v.buffer] });
        b.pairs.endpoints = v;
      },
      "unsupported-storage",
      ["pairs", "endpoints"],
    ],
  ]) {
    test(`${name}: ${reason} rejects before any output write and permits recovery`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const target = batch();
      // Hold original buffers even when a later slot is replaced/accessor-poisoned.
      const original = [
        target.query.coordinates,
        target.subject.coordinates,
        target.pairs.endpoints,
      ];
      const before = original.map((view) => new Uint8Array(view.buffer).slice());
      change(target);
      assert.deepEqual(selection.extractCoordinates(target), failure(code, path));
      original.forEach((view, i) => assert.deepEqual(new Uint8Array(view.buffer), before[i]));
      const recovery = batch();
      value(selection.extractCoordinates(recovery));
      assert.deepEqual(Array.from(recovery.pairs.endpoints), [0, 2, 0, 0, 2, 0, 79, 79]);
      assert.equal(value(selection.featureAt("query", 0)).id, "qA");
    });
  }

  for (const [slot, invalid] of [
    ["start", -1],
    ["start", 4],
    ["start", 1.5],
    ["start", NaN],
    ["start", Infinity],
    ["start", Number.MAX_SAFE_INTEGER + 1],
    ["start", "0"],
    ["start", null],
    ["count", -1],
    ["count", 4],
    ["count", 0.5],
    ["count", NaN],
    ["count", undefined],
  ]) {
    test(`${name}: invalid late pair ${slot} ${String(invalid)} is atomic`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const target = batch();
      target.pairs[slot] = invalid;
      assert.deepEqual(
        selection.extractCoordinates(target),
        failure("invalid-range", ["pairs", slot]),
      );
      assert.deepEqual(Array.from(target.query.coordinates), Array(8).fill(71));
      assert.deepEqual(Array.from(target.subject.coordinates), Array(8).fill(73));
      assert.deepEqual(Array.from(target.pairs.endpoints), Array(8).fill(79));
    });
  }

  test(`${name}: genuine foreign views and subclasses ignore shadow getters and methods`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    class Bounds extends Float64Array {}
    const target = batch();
    target.query.coordinates = new Bounds(8);
    target.subject.coordinates = runInNewContext("new Float64Array(new ArrayBuffer(96), 16, 8)");
    target.pairs.endpoints = runInNewContext("new Uint32Array(8)");
    const poison = () => {
      throw Error("shadow getter/method invoked");
    };
    for (const view of [
      target.query.coordinates,
      target.subject.coordinates,
      target.pairs.endpoints,
    ]) {
      for (const key of [
        "length",
        "byteOffset",
        "byteLength",
        "buffer",
        "values",
        "set",
        Symbol.toStringTag,
        Symbol.iterator,
      ])
        Object.defineProperty(view, key, { get: poison });
    }
    value(selection.extractCoordinates(target));
    assert(Object.is(target.query.coordinates[0], -0));
    assert.equal(target.subject.coordinates[5], 9);
    assert.equal(target.pairs.endpoints[5], 0);
  });

  test(`${name}: zero-work calls still reject detached buffers without touching other outputs`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const endpoints = new Uint32Array(0);
    structuredClone(endpoints.buffer, { transfer: [endpoints.buffer] });
    const target = batch();
    target.pairs = { start: 3, count: 0, endpoints };
    assert.deepEqual(
      selection.extractCoordinates(target),
      failure("unsupported-storage", ["pairs", "endpoints"]),
    );
    assert.deepEqual(Array.from(target.query.coordinates), Array(8).fill(71));
    assert.deepEqual(Array.from(target.subject.coordinates), Array(8).fill(73));
  });

  for (const [reason, make] of [
    ["null", () => null],
    ["undefined", () => undefined],
    ["number", () => 3],
    ["string", () => "Float64Array"],
    ["symbol", () => Symbol("Float64Array")],
    ["array", () => [1, 2]],
    ["object tag", () => ({ [Symbol.toStringTag]: "Float64Array" })],
  ]) {
    test(`${name}: ${reason} is not a real output view and returns a structured failure`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const target = batch();
      target.subject.coordinates = make();
      assert.deepEqual(
        selection.extractCoordinates(target),
        failure("invalid-buffer", ["subject", "coordinates"]),
      );
      assert.deepEqual(Array.from(target.query.coordinates), Array(8).fill(71));
      assert.deepEqual(Array.from(target.pairs.endpoints), Array(8).fill(79));
    });
  }

  for (const [reason, make] of [
    ["shared empty", () => new Float64Array(new SharedArrayBuffer(0))],
    ["growable shared", () => new Float64Array(new SharedArrayBuffer(0, { maxByteLength: 64 }))],
    ["resizable empty", () => new Float64Array(new ArrayBuffer(0, { maxByteLength: 64 }))],
    [
      "out-of-bounds resizable",
      () => {
        const b = new ArrayBuffer(64, { maxByteLength: 64 });
        const v = new Float64Array(b, 16, 4);
        b.resize(0);
        return v;
      },
    ],
  ]) {
    test(`${name}: ${reason} rejects at zero count even with shadowed backing properties`, (t) => {
      const { data, request } = completedFixture();
      const prepared = value(api.prepareFixture(data, backend, options));
      t.after(() => prepared.dispose());
      const selection = value(prepared.selectCompact(request));
      t.after(() => selection.dispose());
      const coordinates = make();
      Object.defineProperties(coordinates.buffer, {
        byteLength: {
          get() {
            throw Error("backing getter invoked");
          },
        },
        resizable: {
          get() {
            throw Error("backing getter invoked");
          },
        },
      });
      const target = batch();
      target.subject = { start: 3, count: 0, coordinates };
      assert.deepEqual(
        selection.extractCoordinates(target),
        failure("unsupported-storage", ["subject", "coordinates"]),
      );
      assert.deepEqual(Array.from(target.query.coordinates), Array(8).fill(71));
      assert.deepEqual(Array.from(target.pairs.endpoints), Array(8).fill(79));
    });
  }

  test(`${name}: fixed backing shadows are ignored and null-prototype records are accepted`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const target = batch();
    Object.defineProperties(target.query.coordinates.buffer, {
      byteLength: {
        get() {
          throw Error("backing getter invoked");
        },
      },
      resizable: {
        get() {
          throw Error("backing getter invoked");
        },
      },
    });
    Object.setPrototypeOf(target, null);
    Object.setPrototypeOf(target.query, null);
    value(selection.extractCoordinates(target));
    assert.deepEqual(Array.from(target.query.coordinates), [-0, 10, 2, 3, 4, 8, 71, 71]);
  });

  test(`${name}: public selection and extraction receipts expose no private numeric storage`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    assert.deepEqual(Reflect.ownKeys(selection), []);
    assert.equal("CoordinateAccess" in api, false);
    const receipt = value(selection.extractCoordinates(batch()));
    assert.deepEqual(Reflect.ownKeys(receipt), [
      "queryFeatures",
      "subjectFeatures",
      "anchorPairs",
      "outputBytes",
    ]);
    assert.equal(
      Object.values(receipt).some(
        (field) => ArrayBuffer.isView(field) || field instanceof ArrayBuffer,
      ),
      false,
    );
  });

  test(`${name}: one coordinate batch includes unmatched role features and every canonical alternative`, (t) => {
    const { data, request } = completedFixture();
    const prepared = value(api.prepareFixture(data, backend, options));
    t.after(() => prepared.dispose());
    const selection = value(prepared.selectCompact(request));
    t.after(() => selection.dispose());
    const query = new Float64Array(8).fill(99);
    const subject = new Float64Array(8).fill(99);
    const endpoints = new Uint32Array(8).fill(99);
    const receipt = value(
      selection.extractCoordinates({
        query: { start: 0, count: 3, coordinates: query },
        subject: { start: 0, count: 3, coordinates: subject },
        pairs: { start: 0, count: 3, endpoints },
      }),
    );
    assert.deepEqual(Array.from(query), [-0, 10, 2, 3, 4, 8, 99, 99]);
    assert.deepEqual(Array.from(subject), [0, 10, 1, 2, 5, 9, 99, 99]);
    assert.deepEqual(Array.from(endpoints), [0, 2, 0, 0, 2, 0, 99, 99]);
    assert.deepEqual(receipt, {
      queryFeatures: 3,
      subjectFeatures: 3,
      anchorPairs: 3,
      outputBytes: 120,
    });
    assert(Object.isFrozen(receipt));
    assert(Object.is(query[0], -0));
  });
}
