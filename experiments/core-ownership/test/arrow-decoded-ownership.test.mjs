import assert from "node:assert/strict";
import test from "node:test";
import { createArrowFileCandidate } from "../adapters/storage-node.mjs";
import { ownDecodedBuffer } from "../adapters/arrow-ipc.mjs";
import { tiny, unwrap } from "./fixtures.mjs";
import { RecordBatchReader } from "apache-arrow-ipc";

test("decoded Arrow working set does not pin compressed IPC bodies through -1 fallback buffers", async () => {
  // Observe the third-party reader boundary. Expected values remain canonical
  // literals; this one ownership test instruments the serialized buffer owner.
  const original = RecordBatchReader.from;
  const bodies = new Set();
  RecordBatchReader.from = async function (...args) {
    const reader = await original.apply(this, args);
    const impl = reader._impl,
      load = impl._loadRecordBatch;
    impl._loadRecordBatch = function (header, body, ...rest) {
      bodies.add(body.buffer);
      return load.call(this, header, body, ...rest);
    };
    return reader;
  };
  const api = createArrowFileCandidate();
  let p;
  try {
    p = unwrap(await api.prepareDataset(tiny()));
    for (const body of bodies) new Uint8Array(body).fill(0);
    assert.deepEqual(unwrap(await api.exportSnapshot(p)), tiny());
  } finally {
    RecordBatchReader.from = original;
    if (p) await api.disposePrepared(p);
  }
});

test("decoded Arrow ownership reuses exact buffers and detaches sliced views", async () => {
  const exact = new Uint8Array([1, 2, 3]),
    backing = new Uint8Array([9, 4, 5, 6, 9]),
    sliced = backing.subarray(1, 4),
    ownedExact = ownDecodedBuffer(exact),
    ownedSlice = ownDecodedBuffer(sliced);
  assert.strictEqual(ownedExact, exact);
  assert.notStrictEqual(ownedSlice.buffer, backing.buffer);
  assert.deepEqual([...ownedSlice], [4, 5, 6]);
});
