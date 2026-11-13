import assert from "node:assert/strict";
import test from "node:test";
import { tiny, broad, unwrap } from "./fixtures.mjs";

test("public ownership inventory accounts for citation indexes and the direct-count demand path", async () => {
  const c = await import("../dist/index.js");
  const p = unwrap(c.prepareDataset(tiny(), { stores: { adjacency: "typed" } }));
  const inventory = unwrap(c.allocationInventory(p));
  assert.equal(inventory.stores.adjacency.membershipCitationOrdinals, 4);
  assert.equal(inventory.demand.counts.selectedPairOrObservationArrays, false);
  assert.deepEqual(unwrap(c.countRegions(p, broad)), {
    queryFeatures: 3,
    subjectFeatures: 2,
    pairs: 3,
    observations: 4,
  });
});

test("matched core numeric backings feed preparation, evidence queries, summaries and real layout", async () => {
  const c = await import("../dist/index.js");
  const data = tiny(),
    baseline = unwrap(c.prepareDataset(data));
  const expected = {
    region: unwrap(c.selectRegions(baseline, broad)),
    block: unwrap(c.selectBlock(baseline, "b")),
    summary: unwrap(c.summarizeDataset(baseline)),
    geometry: unwrap(c.layoutParallel(baseline, { width: 232, height: 200 })),
  };
  for (const stores of [
    { coordinates: "typed" },
    { indexes: "typed" },
    { adjacency: "typed" },
    { selections: "typed" },
    { coordinates: "typed", indexes: "typed", adjacency: "typed", selections: "typed" },
  ]) {
    const p = unwrap(c.prepareDataset(data, { stores }));
    assert.deepEqual(
      {
        region: unwrap(c.selectRegions(p, broad)),
        block: unwrap(c.selectBlock(p, "b")),
        summary: unwrap(c.summarizeDataset(p)),
        geometry: unwrap(c.layoutParallel(p, { width: 232, height: 200 })),
      },
      expected,
    );
    const inventory = unwrap(c.allocationInventory(p));
    for (const family of Object.keys(stores))
      assert.equal(inventory.stores[family].backing, "typed");
    assert.equal(inventory.canonicalOwner, "rows");
    assert.equal(p.fingerprint, baseline.fingerprint);
    c.disposePrepared(p);
  }
});

test("nine coordinate/key cells construct identical complete endpoint-bearing detail tables", async () => {
  const c = await import("../dist/index.js");
  let expected;
  for (const coordinates of ["rows", "ordinary", "typed"])
    for (const keys of ["serialized", "cached", "ordinal"]) {
      const p = unwrap(c.prepareDataset(tiny(), { detail: { coordinates, keys } }));
      const model = unwrap(c.buildRegionDetailTable(p, broad, true));
      if (!expected) expected = model.table;
      assert.deepEqual(model.table, expected);
      assert.deepEqual(
        model.table.pairs.map((p) => [p.id, p.query.start, p.subject.start]),
        [
          ["p2", 8, 30],
          ["p1", 0, 20],
          ["alt", 0, 30],
        ],
      );
      assert.deepEqual(model.table.pairs[1].observationIds, ["o1", "extra"]);
      assert.equal(model.probe.coordinateReads[coordinates], 22);
      assert.equal(model.probe.keyReads[keys], 6);
      assert.equal(model.probe.serializations, keys === "serialized" ? 6 : 0);
      assert.equal(model.probe.canonicalRowsRetained, true);
    }
});

test("authoritative compact ownership round-trips every field without a full-row mirror", async () => {
  const c = await import("../dist/index.js");
  const data = tiny();
  data.features[1].start = -0;
  data.provenance.transformations[0].options = JSON.parse(
    '{"__proto__":{"x":null},"constructor":["\\ud800",{"z":false}]}',
  );
  data.provenance.transformations[0].options.negativeZero = -0;
  const row = unwrap(c.prepareDataset(data));
  for (const backing of ["ordinary", "typed"]) {
    const p = unwrap(
      c.prepareDataset(data, {
        ownership: "compact",
        stores: { coordinates: backing, indexes: backing, adjacency: backing, selections: backing },
      }),
    );
    assert.deepEqual(unwrap(c.exportSnapshot(p)), data);
    assert.deepEqual(unwrap(c.selectRegions(p, broad)), unwrap(c.selectRegions(row, broad)));
    assert.deepEqual(unwrap(c.selectBlock(p, "b")), unwrap(c.selectBlock(row, "b")));
    assert.deepEqual(unwrap(c.summarizeDataset(p)), unwrap(c.summarizeDataset(row)));
    assert.deepEqual(
      unwrap(c.layoutParallel(p, { width: 232, height: 200 })),
      unwrap(c.layoutParallel(row, { width: 232, height: 200 })),
    );
    assert.equal(p.fingerprint, row.fingerprint);
    assert.equal(unwrap(c.allocationInventory(p)).canonicalOwner, "compact-token-store");
    assert.equal(unwrap(c.allocationInventory(p)).canonicalRowMirror, false);
    const retained = unwrap(c.selectRegionHandle(p, broad));
    c.disposePrepared(p);
    assert.equal(
      Object.is(unwrap(c.materializeSelection(retained)).queryFeatures[0].start, -0),
      true,
    );
    c.disposeSelection(retained);
  }
});

test("dense and descriptor snapshot constructors have identical values, descriptors and ingress rejection", async () => {
  const c = await import("../dist/index.js"),
    data = tiny();
  const descriptor = unwrap(c.prepareDataset(data, { construction: "descriptor" }));
  const dense = unwrap(c.prepareDataset(data, { construction: "dense" }));
  assert.deepEqual(unwrap(c.exportSnapshot(dense)), unwrap(c.exportSnapshot(descriptor)));
  assert.deepEqual(
    Object.getOwnPropertyDescriptors(unwrap(c.exportSnapshot(dense)).features[0]),
    Object.getOwnPropertyDescriptors(unwrap(c.exportSnapshot(descriptor)).features[0]),
  );
  assert.equal(unwrap(c.allocationInventory(dense)).construction, "dense");
  assert.equal(dense.fingerprint, descriptor.fingerprint);
  data.features[0].label = undefined;
  assert.deepEqual(
    c.prepareDataset(data, { construction: "dense" }),
    c.prepareDataset(data, { construction: "descriptor" }),
  );
});
