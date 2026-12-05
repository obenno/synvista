import assert from "node:assert/strict";
import test from "node:test";
import { broad, tiny } from "../../core-ownership/test/fixtures.mjs";
import { encodeJson, unpackWasmResponse, unsignedWasmPointer } from "../dist/src/wire.js";

const freshMemory = () => ({ buffer: new ArrayBuffer(128 * 1024) });

const stagedExports = (overrides = {}) => ({
  stage: () => 1,
  execute: () => 0n,
  commit_staged: () => 1,
  discard_staged: () => 1,
  release_response: () => 1,
  take_allocation_failure_bytes: () => 0n,
  ...overrides,
});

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

const preparedResult = (handle = 65536) =>
  encodeJson({
    ok: true,
    value: { handle, datasetId: "tiny", revision: "r1", fingerprint: "f".repeat(64) },
    diagnostics: [],
  }).bytes;

const selectionResult = (handle = 65536) =>
  encodeJson({
    ok: true,
    value: { handle, datasetId: "tiny", revision: "r1" },
    diagnostics: [],
  }).bytes;

test("bridge frees a successful input allocation when copying into Wasm memory fails", async () => {
  const deallocated = [];
  const core = await loadWithExports(
    stagedExports({
      memory: { buffer: new ArrayBuffer(0) },
      alloc: () => 8,
      dealloc: (pointer, length) => deallocated.push([pointer, length]),
    }),
  );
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
    /required memory\/alloc\/dealloc\/stage\/execute\/commit_staged\/discard_staged\/release_response\/take_allocation_failure_bytes ABI/,
  );
});

test("bridge records an explicit Rust allocation witness on execution traps", async () => {
  const memory = freshMemory();
  let allocationFailure = 0n;
  const trapped = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 16,
      dealloc: () => {},
      execute: () => {
        allocationFailure = 65536n;
        throw new Error("unreachable");
      },
      take_allocation_failure_bytes: () => {
        const bytes = allocationFailure;
        allocationFailure = 0n;
        return bytes;
      },
    }),
  );
  const result = trapped.validateDataset(tiny());
  assert.equal(result.ok, false);
  assert.match(
    result.diagnostics[0].message,
    /Rust\/Wasm trapped: unreachable; Rust allocator failed to reserve 65536 bytes/,
  );
});

test("bridge frees input after staging and releases staged requests after execution traps", async () => {
  const memory = freshMemory();
  const deallocated = [];
  const discarded = [];
  const trapped = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 16,
      dealloc: (pointer, length) => deallocated.push([pointer, length]),
      execute: () => {
        throw new Error("trap");
      },
      discard_staged: (handle) => {
        discarded.push(handle);
        return 1;
      },
    }),
  );
  assert.equal(trapped.validateDataset(tiny()).diagnostics[0].code, "transport-failure");
  assert.equal(deallocated.length, 1);
  assert.equal(deallocated[0][0], 16);
  assert.equal(deallocated[0][1] > 0, true);
  assert.deepEqual(discarded, [1]);
});

test("bridge frees caller input when staging traps", async () => {
  const memory = freshMemory();
  const deallocated = [];
  const trapped = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 20,
      dealloc: (pointer, length) => deallocated.push([pointer, length]),
      stage: () => {
        throw new Error("stage trap");
      },
    }),
  );
  const result = trapped.validateDataset(tiny());
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.match(result.diagnostics[0].message, /staging trapped: stage trap/);
  assert.equal(deallocated.length, 1);
  assert.equal(deallocated[0][0], 20);
  assert.equal(deallocated[0][1] > 0, true);
});

test("bridge skips untrusted response pointers after releasing input and staged request", async () => {
  const memory = freshMemory();
  const invalidDeallocated = [];
  const invalid = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 24,
      dealloc: (pointer, length) => invalidDeallocated.push([pointer, length]),
      execute: () => (BigInt(memory.buffer.byteLength + 1) << 32n) | 8n,
    }),
  );
  assert.equal(invalid.validateDataset(tiny()).diagnostics[0].code, "transport-failure");
  assert.equal(invalidDeallocated.length, 1);
  assert.equal(invalidDeallocated[0][0], 24);
  assert.equal(invalidDeallocated[0][1] > 0, true);
});

test("bridge does not release an unauthenticated in-range response pointer", async () => {
  const memory = freshMemory();
  const inputPointer = 8192;
  const responsePointer = 4096;
  const deallocated = [];
  const released = [];
  new Uint8Array(memory.buffer)[responsePointer] = 255;
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => inputPointer,
      dealloc: (pointer, length) => deallocated.push([pointer, length]),
      execute: () => (BigInt(responsePointer) << 32n) | 1n,
      release_response: (pointer, length) => {
        released.push([pointer, length]);
        return 0;
      },
    }),
  );
  const result = core.validateDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.match(result.diagnostics[0].message, /not a live Rust response allocation/);
  assert.deepEqual(deallocated, [[inputPointer, deallocated[0][1]]]);
  assert.equal(deallocated[0][1] > 0, true);
  assert.deepEqual(released, [[responsePointer, 1]]);
});

test("bridge frees a valid response allocation after decode failure", async () => {
  const memory = freshMemory();
  const deallocated = [];
  const responsePointer = 4096;
  const inputPointer = 8192;
  new Uint8Array(memory.buffer)[responsePointer] = 255;
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => inputPointer,
      dealloc: (pointer, length) => deallocated.push([pointer, length]),
      execute: () => (BigInt(responsePointer) << 32n) | 1n,
      release_response: (pointer, length) => {
        deallocated.push([pointer, length]);
        return 1;
      },
      commit_staged: (handle) => {
        committed.push(handle);
        return 1;
      },
    }),
  );
  const result = core.validateDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.equal(deallocated.length, 2);
  assert.equal(deallocated[0][0], inputPointer);
  assert.equal(deallocated[0][1] > 0, true);
  assert.deepEqual(deallocated[1], [responsePointer, 1]);
});

test("prepare response failure rolls back the Rust handle before returning", async () => {
  const memory = freshMemory();
  const responsePointer = 4096;
  const response = preparedResult();
  const discarded = [];
  new Uint8Array(memory.buffer, responsePointer, response.byteLength).set(response);
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 16384,
      dealloc: () => {},
      execute: () => (BigInt(responsePointer) << 32n) | BigInt(response.byteLength),
      release_response: () => 0,
      discard_staged: (handle) => {
        discarded.push(handle);
        return 1;
      },
    }),
  );
  const result = core.prepareDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.deepEqual(discarded, [1]);
});

test("selection response failure rolls back the Rust selection before returning", async () => {
  const memory = freshMemory();
  const preparePointer = 4096;
  const selectionPointer = 8192;
  const prepare = preparedResult();
  const selection = selectionResult();
  const discarded = [];
  let operationCount = 0;
  let nextStage = 0;
  new Uint8Array(memory.buffer, preparePointer, prepare.byteLength).set(prepare);
  new Uint8Array(memory.buffer, selectionPointer, selection.byteLength).set(selection);
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 32768 + ++operationCount * 4096,
      dealloc: () => {},
      stage: () => ++nextStage,
      execute: (operation) => {
        const bytes = operation === 1 ? prepare : selection;
        const pointer = operation === 1 ? preparePointer : selectionPointer;
        return (BigInt(pointer) << 32n) | BigInt(bytes.byteLength);
      },
      release_response: (pointer) => Number(pointer === preparePointer),
      discard_staged: (handle) => {
        discarded.push(handle);
        return 1;
      },
    }),
  );
  const prepared = core.prepareDataset(tiny());
  assert.equal(prepared.ok, true);
  const result = core.selectRegionHandle(prepared.value, broad);
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.deepEqual(discarded, [2]);
});

test("bridge decodes unsigned high-bit Wasm response pointers", () => {
  const responsePointer = 0x8000_1000;
  const responseLength = 4096;
  const packed = BigInt.asIntN(64, (BigInt(responsePointer) << 32n) | BigInt(responseLength));
  assert.deepEqual(unpackWasmResponse(packed), {
    pointer: responsePointer,
    length: responseLength,
  });
  assert.equal(unsignedWasmPointer(-2066313976), 0x84d6_8d08);
});

test("bridge reports input release failure and discards the staged request", async () => {
  const memory = freshMemory();
  const discarded = [];
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 16384,
      dealloc: () => {
        throw new Error("release failed");
      },
      discard_staged: (handle) => {
        discarded.push(handle);
        return 1;
      },
    }),
  );
  const result = core.validateDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.match(result.diagnostics[0].message, /input release failed: release failed/);
  assert.deepEqual(discarded, [1]);
});

test("bridge reports a failed staged discard after input release failure", async () => {
  const memory = freshMemory();
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 16384,
      dealloc: () => {
        throw new Error("release failed");
      },
      discard_staged: () => 0,
    }),
  );
  const result = core.validateDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.match(result.diagnostics[0].message, /input release failed: release failed/);
  assert.match(result.diagnostics[0].message, /did not release the staged request/);
});

test("bridge releases caller input and response before committing the staged request", async () => {
  const memory = freshMemory();
  const responsePointer = 4096;
  const inputPointer = 16384;
  const response = encodeJson({ ok: true, value: null, diagnostics: [] }).bytes;
  new Uint8Array(memory.buffer, responsePointer, response.byteLength).set(response);
  const deallocated = [];
  const discarded = [];
  const committed = [];
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => inputPointer,
      dealloc: (pointer, length) => deallocated.push([pointer, length]),
      execute: () => (BigInt(responsePointer) << 32n) | BigInt(response.byteLength),
      release_response: (pointer, length) => {
        deallocated.push([pointer, length]);
        return 1;
      },
      commit_staged: (handle) => {
        committed.push(handle);
        return 1;
      },
      discard_staged: (handle) => {
        discarded.push(handle);
        return 1;
      },
    }),
  );
  const result = core.validateDataset(tiny());
  assert.equal(result.ok, true);
  assert.equal(deallocated[0][0], inputPointer);
  assert.equal(deallocated[0][1] > 0, true);
  assert.deepEqual(deallocated[1], [responsePointer, response.byteLength]);
  assert.deepEqual(discarded, []);
  assert.deepEqual(committed, [1]);
});

test("bridge rolls back the staged effect when commit fails", async () => {
  const memory = freshMemory();
  const responsePointer = 4096;
  const response = preparedResult();
  const discarded = [];
  new Uint8Array(memory.buffer, responsePointer, response.byteLength).set(response);
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 16384,
      dealloc: () => {},
      execute: () => (BigInt(responsePointer) << 32n) | BigInt(response.byteLength),
      release_response: () => 1,
      commit_staged: () => 0,
      discard_staged: (handle) => {
        discarded.push(handle);
        return 1;
      },
    }),
  );
  const result = core.prepareDataset(tiny());
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "transport-failure");
  assert.match(result.diagnostics[0].message, /staged request commit failed/);
  assert.deepEqual(discarded, [1]);
});

test("dispose response failure keeps the wrapper handle retryable", async () => {
  const memory = freshMemory();
  const preparePointer = 1024;
  const disposePointer = 4096;
  const prepareResponse = preparedResult();
  const disposeResponse = encodeJson({ ok: true, value: null, diagnostics: [] }).bytes;
  let nextStage = 0;
  let disposeCalls = 0;
  let failRelease = true;
  new Uint8Array(memory.buffer, preparePointer, prepareResponse.byteLength).set(prepareResponse);
  new Uint8Array(memory.buffer, disposePointer, disposeResponse.byteLength).set(disposeResponse);
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => 16384 + nextStage * 4096,
      dealloc: () => {},
      stage: () => ++nextStage,
      execute: (operation) => {
        if (operation === 3) disposeCalls++;
        const bytes = operation === 1 ? prepareResponse : disposeResponse;
        const pointer = operation === 1 ? preparePointer : disposePointer;
        return (BigInt(pointer) << 32n) | BigInt(bytes.byteLength);
      },
      release_response: (pointer) => {
        if (pointer === disposePointer && failRelease) {
          failRelease = false;
          return 0;
        }
        return 1;
      },
    }),
  );
  const prepared = core.prepareDataset(tiny());
  assert.equal(prepared.ok, true);
  const first = core.disposePrepared(prepared.value);
  assert.equal(first.ok, false);
  assert.equal(first.diagnostics[0].code, "transport-failure");
  assert.equal(core.disposePrepared(prepared.value).ok, true);
  assert.equal(disposeCalls, 2);
});

test("dispose retains the wrapper handle after an ambiguous Wasm trap so release can retry", async () => {
  const memory = freshMemory();
  const prepareResponse = preparedResult();
  const disposeResponse = encodeJson({ ok: true, value: null, diagnostics: [] }).bytes;
  let nextInput = 8192;
  let failedOnce = false;
  let disposeCalls = 0;
  const deallocated = [];
  const core = await loadWithExports(
    stagedExports({
      memory,
      alloc: () => {
        nextInput += 4096;
        return nextInput;
      },
      dealloc: (pointer, length) => deallocated.push([pointer, length]),
      release_response: (pointer, length) => {
        deallocated.push([pointer, length]);
        return 1;
      },
      execute: (operation) => {
        if (operation === 3 && !failedOnce) {
          failedOnce = true;
          disposeCalls++;
          throw new Error("dispose trap");
        }
        const response = operation === 1 ? prepareResponse : disposeResponse;
        const responsePointer = operation === 1 ? 1024 : 4096;
        new Uint8Array(memory.buffer, responsePointer, response.byteLength).set(response);
        if (operation === 3) {
          disposeCalls++;
        }
        return (BigInt(responsePointer) << 32n) | BigInt(response.byteLength);
      },
    }),
  );
  const prepared = core.prepareDataset(tiny());
  assert.equal(prepared.ok, true);
  const disposed = core.disposePrepared(prepared.value);
  assert.equal(disposed.ok, false);
  assert.equal(disposed.diagnostics[0].code, "transport-failure");
  assert.match(disposed.diagnostics[0].message, /dispose trap/);
  assert.equal(core.disposePrepared(prepared.value).ok, true);
  assert.equal(disposeCalls, 2);
  assert.equal(core.summarizeDataset(prepared.value).diagnostics[0].code, "invalid-prepared");
  assert.deepEqual(
    deallocated.map(([pointer, length]) => [pointer, pointer < 8192 ? length : length > 0]),
    [
      [12288, true],
      [1024, prepareResponse.byteLength],
      [16384, true],
      [20480, true],
      [4096, disposeResponse.byteLength],
    ],
  );
});
