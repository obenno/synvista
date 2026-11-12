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
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.value;
};
function eachSelection(check) {
  for (const backend of ["typescript", wasm]) {
    const { data, request } = completedFixture();
    const handle = value(api.prepareFixture(data, backend));
    try {
      check(value(handle.selectRegions(request)), handle, data, request);
    } finally {
      handle.dispose();
    }
  }
}

test("completed row count consumes all three totals including unmatched features and alternatives", () => {
  eachSelection((selection) => {
    assert.deepEqual(api.consumeCount(selection), {
      queryFeatures: 3,
      subjectFeatures: 3,
      anchorPairs: 3,
      checksum: 1975886757,
    });
  });
});

test("seeded inspection returns fixed selected positions and exact sampled attributes", () => {
  eachSelection((selection) => {
    const receipt = api.consumeInspection(selection);
    assert.deepEqual(receipt, {
      positions: { query: [1, 0, 0, 1], subject: [1, 1, 1, 0], pairs: [1, 1, 1, 0] },
      queryFeatures: [
        selection.queryFeatures[1],
        selection.queryFeatures[0],
        selection.queryFeatures[0],
        selection.queryFeatures[1],
      ],
      subjectFeatures: [
        selection.subjectFeatures[1],
        selection.subjectFeatures[1],
        selection.subjectFeatures[1],
        selection.subjectFeatures[0],
      ],
      anchorPairs: [
        selection.anchorPairs[1],
        selection.anchorPairs[1],
        selection.anchorPairs[1],
        selection.anchorPairs[0],
      ],
      checksum: 3334846882,
    });
    assert.deepEqual(
      receipt.queryFeatures.map((row) => row.id),
      ["qU", "qA", "qA", "qU"],
    );
    assert.deepEqual(
      receipt.subjectFeatures.map((row) => row.id),
      ["sU", "sU", "sU", "sA"],
    );
    assert.deepEqual(
      receipt.anchorPairs.map((row) => row.id),
      ["pMain", "pMain", "pMain", "pAlt"],
    );
    assert.equal(receipt.queryFeatures[1], selection.queryFeatures[0]);
    assert(Object.isFrozen(receipt.positions.query));
    assert(Object.isFrozen(receipt.queryFeatures));
  });
});

test("coordinate consumption completes geometry with exact base-pair bounds and selection-local pair endpoints", () => {
  eachSelection((selection, handle, data, request) => {
    const receipt = api.consumeCoordinates(selection);
    assert.deepEqual(Array.from(receipt.query), [-0, 10, 10, 5, 2, 3, 1, 2.5, 4, 8, 4, 6]);
    assert.deepEqual(Array.from(receipt.subject), [0, 10, 10, 5, 1, 2, 1, 1.5, 5, 9, 4, 7]);
    assert.deepEqual(Array.from(receipt.pairEndpoints), [0, 2, 0, 0, 2, 0]);
    assert.deepEqual(Array.from(receipt.pairGeometry), [5, 7, 2, 5, 5, 0, 6, 5, -1]);
    assert.equal(receipt.outputBytes, 288);
    assert.equal(receipt.checksum, 944682682);
    receipt.query.fill(99);
    receipt.pairEndpoints.fill(99);
    data.features.length = 0;
    assert.equal(api.consumeCoordinates(selection).checksum, 944682682);
    assert.equal(api.consumeCoordinates(value(handle.selectRegions(request))).checksum, 944682682);
    handle.dispose();
    assert.equal(api.consumeCoordinates(selection).checksum, 944682682);
  });
});

test("full-row consumer reads every frozen record and all declared attributes without changing identities", () => {
  eachSelection((selection, handle, data, request) => {
    const receipt = api.consumeFullRows(selection);
    assert.deepEqual(receipt, { rows: selection, consumedRows: 9, checksum: 2965249994 });
    assert.equal(receipt.rows, selection);
    const next = value(handle.selectRegions(request));
    assert.notEqual(next.queryFeatures, selection.queryFeatures);
    assert.equal(next.queryFeatures[0], selection.queryFeatures[0]);
    assert.throws(() => {
      receipt.rows.queryFeatures[0].label = "changed";
    });
    handle.dispose();
    assert.equal(api.consumeFullRows(selection).checksum, 2965249994);
  });
});

test("every completed task equals independent brute-force outputs for empty and seeded selections", () => {
  for (const size of [0, 180, 420]) {
    const data = fixture(size, 711);
    for (const backend of ["typescript", wasm]) {
      const handle = value(api.prepareFixture(data, backend));
      // The preserved generator has zero-width broad requests at size zero.
      for (const kind of size ? ["sparse", "medium", "broad"] : ["sparse"])
        for (const request of requests(data, kind, 4, 517)) {
          const expected = expectedConsumers(oracle(data, request));
          const selection = value(handle.selectRegions(request));
          assert.deepEqual(api.consumeCount(selection), expected.count);
          assert.deepEqual(api.consumeInspection(selection), expected.inspect);
          assert.deepEqual(api.consumeCoordinates(selection), expected.coordinates);
          assert.deepEqual(api.consumeFullRows(selection), expected["full-rows"]);
        }
      handle.dispose();
    }
  }
});

test("coordinates preserve maximum safe bounds and negative zero, and self-comparison role indices remain distinct", () => {
  const { data, request } = completedFixture();
  data.sequences.forEach((row) => {
    row.length = null;
  });
  const max = Number.MAX_SAFE_INTEGER;
  for (const row of data.features) {
    row.start = max - 10;
    row.end = max;
  }
  request.query.start = request.subject.start = max - 10;
  request.query.end = request.subject.end = max;
  for (const backend of ["typescript", wasm]) {
    const handle = value(api.prepareFixture(data, backend));
    const geometry = api.consumeCoordinates(value(handle.selectRegions(request)));
    assert.deepEqual(Array.from(geometry.query.subarray(0, 4)), [max - 10, max, 10, max - 5]);
    assert.deepEqual(geometry, expectedConsumers(oracle(data, request)).coordinates);
    handle.dispose();
  }
  const self = completedFixture();
  self.data.comparison.subject = self.data.comparison.query;
  self.request.subject = self.request.query;
  self.data.anchorPairs = [
    {
      id: "same",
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
  for (const backend of ["typescript", wasm]) {
    const handle = value(api.prepareFixture(self.data, backend));
    const geometry = api.consumeCoordinates(value(handle.selectRegions(self.request)));
    assert.deepEqual(Array.from(geometry.pairEndpoints), [0, 0, 0, 2, 2, 0]);
    assert(Object.is(geometry.query[0], -0));
    assert(Object.is(geometry.subject[0], -0));
    handle.dispose();
  }
});

test("the completed full-row receipt distinguishes absent labels from empty strings", () => {
  const absent = completedFixture();
  const empty = completedFixture();
  empty.data.features.find((row) => row.id === "qU").label = "";
  for (const backend of ["typescript", wasm]) {
    const first = value(api.prepareFixture(absent.data, backend));
    const second = value(api.prepareFixture(empty.data, backend));
    const original = api.consumeFullRows(value(first.selectRegions(absent.request)));
    const changed = api.consumeFullRows(value(second.selectRegions(empty.request)));
    assert.notEqual(changed.checksum, original.checksum);
    assert.equal(Object.hasOwn(original.rows.queryFeatures[1], "label"), false);
    assert.equal(changed.rows.queryFeatures[1].label, "");
    first.dispose();
    second.dispose();
  }
});
