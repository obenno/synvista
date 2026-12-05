import assert from "node:assert/strict";
import test from "node:test";
import { createArrowFileCandidate, createParquetFileCandidate } from "../adapters/storage-node.mjs";
import { broad, tiny, unwrap } from "./fixtures.mjs";

test("persisted Arrow uses typed retained indexes and cached immutable summaries", async () => {
  const api = createArrowFileCandidate(),
    p = unwrap(await api.prepareDataset(tiny()));
  try {
    const inventory = unwrap(await api.allocationInventory(p));
    assert.equal(inventory.stores.indexes.backing, "typed");
    assert.equal(inventory.stores.adjacency.backing, "typed");
    assert.equal(inventory.stores.selections.backing, "typed");
    const first = unwrap(await api.summarizeDataset(p)),
      second = unwrap(await api.summarizeDataset(p));
    assert.strictEqual(first, second);
    assert.ok(Object.isFrozen(first.query[0].sequence));
  } finally {
    await api.disposePrepared(p);
  }
});

test("persisted Parquet caches immutable SQL summaries and declares bounded-memory ownership", async () => {
  const api = createParquetFileCandidate(),
    p = unwrap(await api.prepareDataset(tiny()));
  try {
    const before = unwrap(await api.allocationInventory(p)).timings.totalCalls;
    const first = unwrap(await api.summarizeDataset(p));
    const afterFirst = unwrap(await api.allocationInventory(p)).timings.totalCalls;
    const second = unwrap(await api.summarizeDataset(p));
    const afterSecond = unwrap(await api.allocationInventory(p)).timings.totalCalls;
    assert.strictEqual(first, second);
    assert.ok(Object.isFrozen(first.query[0].sequence));
    assert.ok(afterFirst > before + 1); // first summary executes scalar aggregates
    assert.equal(afterSecond, afterFirst + 1);
    const inventory = unwrap(await api.allocationInventory(p));
    assert.equal(inventory.indexes.kind, "persisted-relational");
    assert.equal(inventory.indexes.retainedBytes, 0);
    assert.equal(inventory.memoryContract.decodedCacheBytes, 0);
    assert.equal(inventory.memoryContract.duckdbWorkerWasmBytes, 300 * 1024 * 1024);
    assert.deepEqual(inventory.spill, {
      enabled: true,
      qualification: "fixed-width external sort",
      memoryLimitBytes: 300 * 1024 * 1024,
      maxTempDirectoryBytes: 1024 * 1024 * 1024,
      directory: "private per database; removed on close",
      io: "NODE_FS positional spill reads/writes are included in database memory inventory",
      admission:
        "qualified for bounded fixed-width intermediates; arbitrary wide-row external sorts are rejected by qualification",
    });
    assert.deepEqual(unwrap(await api.countRegions(p, broad)), {
      queryFeatures: 3,
      subjectFeatures: 2,
      pairs: 3,
      observations: 4,
    });
  } finally {
    await api.disposePrepared(p);
  }
});

test("persisted typed interval indexes retain long overlaps crossing the binary-search boundary", async () => {
  const input = tiny();
  input.features[0].start = 0;
  input.features[0].end = 100;
  input.features[1].start = 50;
  input.features[1].end = 60;
  const request = {
    query: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 90, end: 95 },
    subject: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 30, end: 35 },
    queryMode: "overlap",
    subjectMode: "overlap",
  };
  for (const api of [createArrowFileCandidate(), createParquetFileCandidate()]) {
    const p = unwrap(await api.prepareDataset(input));
    try {
      const result = unwrap(await api.selectRegions(p, request));
      assert.deepEqual(
        result.queryFeatures.map((feature) => feature.id),
        ["z"],
      );
      assert.deepEqual(
        result.subjectFeatures.map((feature) => feature.id),
        ["z"],
      );
      assert.deepEqual(
        result.pairs.map((pair) => pair.id),
        ["p2"],
      );
    } finally {
      await api.disposePrepared(p);
    }
  }
});
