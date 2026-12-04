import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { broad, tiny } from "../../core-ownership/test/fixtures.mjs";
import { oracleBlock, oracleRegions, oracleSummary } from "../../core-ownership/test/oracle.mjs";

const unwrap = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
};

const load = async () => {
  const api = await import("../dist/src/index.js");
  const bytes = await readFile(new URL("../dist/core.wasm", import.meta.url));
  return api.createCore(bytes);
};

const loadInstrumented = async () => {
  const api = await import("../dist/src/index.js");
  const bytes = await readFile(new URL("../dist/core.wasm", import.meta.url));
  return api.createCoreWithStats(bytes);
};

test("Rust indexes provide exact lookup, summary, region and block evidence", async () => {
  const core = await load();
  const input = tiny();
  const prepared = unwrap(core.prepareDataset(input));
  assert.deepEqual(unwrap(core.summarizeDataset(prepared)), oracleSummary(input));
  assert.deepEqual(
    unwrap(core.lookupFeature(prepared, { annotationSetId: "q", featureId: "a" })),
    input.features[1],
  );
  assert.deepEqual(unwrap(core.selectRegions(prepared, broad)), oracleRegions(input, broad));
  assert.deepEqual(unwrap(core.countRegions(prepared, broad)), {
    queryFeatures: 3,
    subjectFeatures: 2,
    pairs: 3,
    observations: 4,
  });
  assert.deepEqual(unwrap(core.selectBlock(prepared, "b")), oracleBlock(input, "b"));
});

test("region results preserve canonical observation order across interleaved pairs", async () => {
  const core = await load();
  const input = tiny();
  const [first, second, extra, alternative] = input.observations;
  input.observations = [first, second, alternative, extra];
  const prepared = unwrap(core.prepareDataset(input));
  const selection = unwrap(core.selectRegionHandle(prepared, broad));
  for (const [operation, result] of [
    ["full region", unwrap(core.selectRegions(prepared, broad))],
    ["materialized region", unwrap(core.materializeSelection(selection))],
    ["inspected region", unwrap(core.inspectSelection(selection))],
    ["detail table", unwrap(core.buildRegionDetailTable(prepared, broad)).table],
  ]) {
    assert.deepEqual(
      result.observations.map(({ id }) => id),
      ["o2", "o1", "alternative", "extra"],
      operation,
    );
  }
  unwrap(core.disposeSelection(selection));
  unwrap(core.disposePrepared(prepared));
});

test("Rust selections pin their exact revision through both disposal orders", async () => {
  const core = await load();
  const input = tiny();
  const prepared = unwrap(core.prepareDataset(input));
  const region = unwrap(core.selectRegionHandle(prepared, broad));
  const block = unwrap(core.selectBlockHandle(prepared, "b"));
  const expectedRegion = oracleRegions(input, broad);
  const expectedBlock = oracleBlock(input, "b");
  assert.deepEqual(unwrap(core.selectionCounts(region)), {
    queryFeatures: 3,
    subjectFeatures: 2,
    pairs: 3,
    observations: 4,
  });
  assert.equal(core.disposePrepared(prepared).ok, true);
  assert.equal(core.disposePrepared(prepared).ok, true);
  assert.equal(core.summarizeDataset(prepared).diagnostics[0].code, "invalid-prepared");
  assert.deepEqual(unwrap(core.materializeSelection(region)), expectedRegion);
  assert.deepEqual(unwrap(core.materializeBlockSelection(block)), expectedBlock);
  assert.equal(core.disposeSelection(region).ok, true);
  assert.equal(core.disposeSelection(region).ok, true);
  assert.equal(core.materializeSelection(region).diagnostics[0].code, "invalid-selection");
  assert.deepEqual(unwrap(core.materializeBlockSelection(block)), expectedBlock);
  assert.equal(core.disposeSelection(block).ok, true);
});

test("Rust reports factual typed store inventory and retained owners", async () => {
  const { core, memoryStats } = await loadInstrumented();
  const before = unwrap(memoryStats());
  const input = tiny();
  const prepared = unwrap(
    core.prepareDataset(input, {
      construction: "dense",
      stores: {
        coordinates: "typed",
        indexes: "typed",
        adjacency: "typed",
        selections: "typed",
      },
    }),
  );
  const inventory = unwrap(core.allocationInventory(prepared));
  assert.equal(inventory.canonicalOwner, "rust-rows");
  assert.equal(inventory.canonicalRowMirror, false);
  assert.equal(inventory.stores.coordinates.backing, "typed");
  assert.equal(inventory.stores.coordinates.length, 18);
  assert.equal(inventory.stores.indexes.backing, "typed");
  assert.equal(inventory.stores.indexes.length, 10);
  assert.equal(inventory.stores.lookups.backing, "hash-map");
  assert.equal(inventory.stores.lookups.entries, input.features.length + input.blocks.length);
  const expectedLookupKeyBytes =
    input.features.reduce(
      (bytes, feature) =>
        bytes +
        Uint16Array.BYTES_PER_ELEMENT *
          (Uint32Array.BYTES_PER_ELEMENT * 2 + feature.annotationSetId.length + feature.id.length),
      0,
    ) +
    input.blocks.reduce(
      (bytes, block) => bytes + Uint16Array.BYTES_PER_ELEMENT * block.id.length,
      0,
    );
  assert.equal(inventory.stores.lookups.keyBytes, expectedLookupKeyBytes);
  assert.equal(inventory.stores.lookups.mapBytes > 0, true);
  assert.equal(
    inventory.stores.lookups.ownedBytes,
    inventory.stores.lookups.keyBytes + inventory.stores.lookups.mapBytes,
  );
  assert.equal(inventory.stores.adjacency.backing, "typed");
  assert.equal(inventory.stores.adjacency.membershipCitationOrdinals, 4);
  assert.deepEqual(inventory.demand.counts, {
    featureOrdinalArrays: true,
    subjectSet: true,
    selectedPairOrObservationArrays: true,
    selectionHandle: false,
  });
  const selection = unwrap(core.selectRegionHandle(prepared, broad));
  const blockSelection = unwrap(core.selectBlockHandle(prepared, "b"));
  const retained = unwrap(memoryStats());
  assert.equal(retained.livePreparedHandles, before.livePreparedHandles + 1);
  assert.equal(retained.liveSelectionHandles, before.liveSelectionHandles + 2);
  assert.equal(retained.uniqueRevisionOwners, 1);
  assert.equal(retained.aggregateRetainedRevisionCopies, 3);
  assert.equal(retained.liveSelectionOrdinalElements, 18);
  assert.equal(retained.liveSelectionOrdinalBytes, 18 * Uint32Array.BYTES_PER_ELEMENT);
  assert.equal(retained.liveCanonicalWireBytes > 0, true);
  assert.equal(retained.liveCanonicalOwnedBytes >= retained.liveCanonicalWireBytes, true);
  assert.equal(retained.liveLookupIndexKeyBytes, inventory.stores.lookups.keyBytes);
  assert.equal(retained.liveLookupIndexMapBytes, inventory.stores.lookups.mapBytes);
  assert.equal(
    retained.liveLookupIndexBytes,
    retained.liveLookupIndexKeyBytes + retained.liveLookupIndexMapBytes,
  );
  assert.equal(retained.liveLookupIndexBytes, inventory.stores.lookups.ownedBytes);
  assert.equal(retained.liveTypedStoreBytes > 0, true);
  assert.equal(
    retained.estimatedLiveRustOwnedBytes,
    retained.liveCanonicalOwnedBytes +
      retained.liveLookupIndexBytes +
      retained.liveTypedStoreBytes +
      retained.liveSelectionOrdinalBytes,
  );
  assert.equal(retained.rustAllocatorLiveBytes >= retained.estimatedLiveRustOwnedBytes, true);
  assert.equal(retained.rustAllocatorPeakBytes >= retained.rustAllocatorLiveBytes, true);
  assert.equal(retained.rustAllocatorAllocationCalls > 0, true);
  assert.equal(
    retained.rustAllocatorCumulativeAllocatedBytes >= retained.rustAllocatorLiveBytes,
    true,
  );
  assert.equal(retained.wasmCommittedBytes >= 64 * 1024, true);
  core.disposePrepared(prepared);
  assert.equal(unwrap(memoryStats()).uniqueRevisionOwners, 1);
  core.disposeSelection(selection);
  core.disposeSelection(blockSelection);
  const disposed = unwrap(memoryStats());
  assert.equal(disposed.uniqueRevisionOwners, 0);
  assert.equal(disposed.liveLookupIndexKeyBytes, 0);
  assert.equal(disposed.liveLookupIndexMapBytes, 0);
  assert.equal(disposed.liveLookupIndexBytes, 0);
  assert.equal(disposed.estimatedLiveRustOwnedBytes, 0);
  assert.equal(disposed.rustAllocatorLiveBytes > 0, true);
});

test("multiple cores and repeated lifecycle cycles remain isolated and reclaim logical owners", async () => {
  const firstRuntime = await loadInstrumented();
  const secondRuntime = await loadInstrumented();
  const first = firstRuntime.core;
  const second = secondRuntime.core;
  const baseline = unwrap(firstRuntime.memoryStats());
  const secondBaseline = unwrap(secondRuntime.memoryStats());
  assert.equal(baseline.livePreparedHandles, 0);
  assert.equal(secondBaseline.livePreparedHandles, 0);

  const firstPrepared = unwrap(first.prepareDataset(tiny()));
  const secondPrepared = unwrap(second.prepareDataset(tiny()));
  assert.equal(unwrap(firstRuntime.memoryStats()).livePreparedHandles, 1);
  assert.equal(unwrap(secondRuntime.memoryStats()).livePreparedHandles, 1);
  first.disposePrepared(firstPrepared);
  assert.equal(unwrap(firstRuntime.memoryStats()).livePreparedHandles, 0);
  assert.equal(unwrap(secondRuntime.memoryStats()).livePreparedHandles, 1);
  second.disposePrepared(secondPrepared);

  const committed = [];
  for (let cycle = 0; cycle < 100; cycle++) {
    const prepared = unwrap(first.prepareDataset(tiny()));
    const selection = unwrap(first.selectRegionHandle(prepared, broad));
    first.disposePrepared(prepared);
    first.disposeSelection(selection);
    const stats = unwrap(firstRuntime.memoryStats());
    assert.equal(stats.livePreparedHandles, 0);
    assert.equal(stats.liveSelectionHandles, 0);
    assert.equal(stats.uniqueRevisionOwners, 0);
    committed.push(stats.wasmCommittedBytes);
  }
  assert.equal(
    committed.every((bytes) => bytes >= 64 * 1024),
    true,
  );
  assert.equal(committed.at(-1) >= committed[0], true);
});
