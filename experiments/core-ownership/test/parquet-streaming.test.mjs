import assert from "node:assert/strict";
import test from "node:test";
import { createParquetFileCandidate } from "../adapters/storage-node.mjs";
import { broad, tiny, unwrap } from "./fixtures.mjs";

test("Parquet streams result batches with pull-based backpressure", async () => {
  const api = createParquetFileCandidate(),
    p = unwrap(await api.prepareDataset(tiny()));
  try {
    const selected = unwrap(await api.selectRegionHandle(p, broad)),
      pages = [];
    let active = 0,
      maxActive = 0;
    try {
      const receipt = unwrap(
        await api.streamSelection(selected, async (page) => {
          active++;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setImmediate(resolve));
          pages.push(page);
          active--;
        }),
      );
      assert.equal(maxActive, 1);
      assert.equal(receipt.complete, true);
      assert.equal(receipt.rows, 12);
      assert.deepEqual(
        Object.fromEntries(
          ["queryFeatures", "subjectFeatures", "pairs", "observations"].map((name) => [
            name,
            pages
              .filter((page) => page.collection === name)
              .reduce((rows, page) => rows + page.rows.length, 0),
          ]),
        ),
        { queryFeatures: 3, subjectFeatures: 2, pairs: 3, observations: 4 },
      );
      const inventory = unwrap(await api.allocationInventory(p));
      assert.ok(inventory.timings.byKind.STREAM.calls >= 4);
    } finally {
      await api.disposeSelection(selected);
    }
  } finally {
    await api.disposePrepared(p);
  }
});

test("Parquet stops the worker when a streamed consumer rejects", async () => {
  const api = createParquetFileCandidate(),
    p = unwrap(await api.prepareDataset(tiny()));
  const selected = unwrap(await api.selectRegionHandle(p, broad));
  try {
    await assert.rejects(
      () =>
        api.streamSelection(selected, async () => {
          throw new Error("consumer stopped");
        }),
      /consumer stopped/,
    );
  } finally {
    await api.disposeSelection(selected);
    await api.disposePrepared(p);
  }
});

test("Parquet enforces the streamed Arrow-buffer budget", async () => {
  const api = createParquetFileCandidate({
      memoryBudget: { arrowBufferBytes: 1, inFlightBytes: 4 * 1024 * 1024 },
    }),
    p = unwrap(await api.prepareDataset(tiny())),
    selected = unwrap(await api.selectRegionHandle(p, broad));
  try {
    await assert.rejects(() => api.streamSelection(selected, async () => {}), /Arrow-buffer/);
  } finally {
    await api.disposeSelection(selected);
    await api.disposePrepared(p);
  }
});
