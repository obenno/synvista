import assert from "node:assert/strict";
import test from "node:test";
import { tiny } from "../../core-ownership/test/fixtures.mjs";
import { encodeJson } from "../dist/src/wire.js";

const freshMemory = () => ({ buffer: new ArrayBuffer(128 * 1024) });

const loadWithExports = async (exports) => {
  const original = globalThis.WebAssembly.instantiate;
  globalThis.WebAssembly.instantiate = async () => ({ instance: { exports } });
  try {
    const api = await import(`../dist/src/index.js?transport=${Date.now()}-${Math.random()}`);
    return await api.createCore(new Uint8Array([0]));
  } finally {
    globalThis.WebAssembly.instantiate = original;
  }
};

test("bridge frees a successful input allocation when copying into Wasm memory fails", async () => {
  const deallocated = [];
  const core = await loadWithExports({
    memory: { buffer: new ArrayBuffer(0) },
    alloc: () => 8,
    dealloc: (pointer, length) => deallocated.push([pointer, length]),
    process: () => 0n,
  });
  const result = core.validateDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.equal(deallocated.length, 1);
  assert.equal(deallocated[0][0], 8);
  assert.equal(deallocated[0][1] > 0, true);
});

test("factory rejects modules without the required raw Wasm ABI", async () => {
  await assert.rejects(
    loadWithExports({ memory: freshMemory() }),
    /required memory\/alloc\/dealloc\/process ABI/,
  );
});

test("bridge frees input allocations after traps and skips untrusted response pointers", async () => {
  const memory = freshMemory();
  const trapDeallocated = [];
  const trapped = await loadWithExports({
    memory,
    alloc: () => 16,
    dealloc: (pointer, length) => trapDeallocated.push([pointer, length]),
    process: () => {
      throw new Error("trap");
    },
  });
  assert.equal(trapped.validateDataset(tiny()).diagnostics[0].code, "transport-failure");
  assert.equal(trapDeallocated.length, 1);

  const invalidDeallocated = [];
  const invalid = await loadWithExports({
    memory,
    alloc: () => 24,
    dealloc: (pointer, length) => invalidDeallocated.push([pointer, length]),
    process: () => (BigInt(memory.buffer.byteLength + 1) << 32n) | 8n,
  });
  assert.equal(invalid.validateDataset(tiny()).diagnostics[0].code, "transport-failure");
  assert.equal(invalidDeallocated.length, 1);
  assert.equal(invalidDeallocated[0][0], 24);
  assert.equal(invalidDeallocated[0][1] > 0, true);
});

test("bridge frees a valid response allocation after decode failure", async () => {
  const memory = freshMemory();
  const deallocated = [];
  const responsePointer = 4096;
  const inputPointer = 8192;
  new Uint8Array(memory.buffer)[responsePointer] = 255;
  const core = await loadWithExports({
    memory,
    alloc: () => inputPointer,
    dealloc: (pointer, length) => deallocated.push([pointer, length]),
    process: () => (BigInt(responsePointer) << 32n) | 1n,
  });
  const result = core.validateDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.equal(deallocated.length, 2);
  assert.deepEqual(deallocated[1], [responsePointer, 1]);
});

test("bridge reports deallocation failures instead of throwing through the public API", async () => {
  const memory = freshMemory();
  const core = await loadWithExports({
    memory,
    alloc: () => 16384,
    dealloc: () => {
      throw new Error("release failed");
    },
    process: () => 0n,
  });
  const result = core.validateDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.match(result.diagnostics[0].message, /input release failed/);
});

test("bridge releases a successful response even when input deallocation fails", async () => {
  const memory = freshMemory();
  const responsePointer = 4096;
  const inputPointer = 16384;
  const response = encodeJson({ ok: true, value: null, diagnostics: [] }).bytes;
  new Uint8Array(memory.buffer, responsePointer, response.byteLength).set(response);
  const deallocated = [];
  const core = await loadWithExports({
    memory,
    alloc: () => inputPointer,
    dealloc: (pointer, length) => {
      if (pointer === inputPointer) throw new Error("input release failed");
      deallocated.push([pointer, length]);
    },
    process: () => (BigInt(responsePointer) << 32n) | BigInt(response.byteLength),
  });
  const result = core.validateDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.match(result.diagnostics[0].message, /input release failed/);
  assert.deepEqual(deallocated, [[responsePointer, response.byteLength]]);
});

test("dispose propagates transport failure while permanently retiring the wrapper handle", async () => {
  const memory = freshMemory();
  const prepareResponse = encodeJson({
    ok: true,
    value: { handle: 65536, datasetId: "tiny", revision: "r1", fingerprint: "f".repeat(64) },
    diagnostics: [],
  }).bytes;
  const disposeResponse = encodeJson({ ok: true, value: null, diagnostics: [] }).bytes;
  let nextInput = 8192;
  let failingInput;
  const releasedResponses = [];
  const core = await loadWithExports({
    memory,
    alloc: () => {
      nextInput += 4096;
      return nextInput;
    },
    dealloc: (pointer, length) => {
      if (pointer === failingInput) throw new Error("dispose input release failed");
      if (pointer < 8192) releasedResponses.push([pointer, length]);
    },
    process: (operation, pointer) => {
      const response = operation === 1 ? prepareResponse : disposeResponse;
      const responsePointer = operation === 1 ? 1024 : 4096;
      new Uint8Array(memory.buffer, responsePointer, response.byteLength).set(response);
      if (operation === 3) failingInput = pointer;
      return (BigInt(responsePointer) << 32n) | BigInt(response.byteLength);
    },
  });
  const prepared = core.prepareDataset(tiny());
  assert.equal(prepared.ok, true);
  const disposed = core.disposePrepared(prepared.value);
  assert.equal(disposed.ok, false);
  assert.equal(disposed.diagnostics[0].code, "transport-failure");
  assert.match(disposed.diagnostics[0].message, /dispose input release failed/);
  assert.equal(core.disposePrepared(prepared.value).ok, true);
  assert.equal(core.summarizeDataset(prepared.value).diagnostics[0].code, "invalid-prepared");
  assert.deepEqual(releasedResponses, [
    [1024, prepareResponse.byteLength],
    [4096, disposeResponse.byteLength],
  ]);
});
