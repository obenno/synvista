import assert from "node:assert/strict";
import test from "node:test";
import { writer, open, readAt, chunkBytes } from "../adapters/files-browser.mjs";

test("OPFS writer coalesces tiny IPC chunks into bounded writes and flushes the exact tail", async () => {
  const actual = new Uint8Array(chunkBytes * 2 + 17);
  let calls = 0,
    flushed = false,
    closed = false;
  const dir = {
    handle: {
      getFileHandle: async () => ({
        createSyncAccessHandle: async () => ({
          write(b, { at }) {
            calls++;
            actual.set(b, at);
            return b.length;
          },
          flush() {
            flushed = true;
          },
          close() {
            closed = true;
          },
        }),
      }),
    },
  };
  const w = await writer(dir, "test.arrow");
  const expected = Uint8Array.from({ length: actual.length }, (_, i) => i % 251);
  for (let i = 0; i < expected.length; i += 7) w.write(expected.subarray(i, i + 7));
  w.close();
  assert.deepEqual(actual, expected);
  assert.equal(calls, 3, "one native call per 64KiB chunk plus tail");
  assert.ok(flushed && closed);
});

test("locked OPFS reads preserve page boundaries, random access, EOF and bounds with one cached page", async () => {
  const expected = Uint8Array.from({ length: chunkBytes * 2 + 17 }, (_, i) => i % 251);
  const io = { readCalls: 0, readBytes: 0, maxReadBytes: 0 };
  let sizes = 0;
  const dir = {
    io,
    handle: {
      getFileHandle: async () => ({
        createSyncAccessHandle: async () => ({
          getSize() {
            sizes++;
            return expected.length;
          },
          read(b, { at }) {
            const n = Math.min(b.length, expected.length - at);
            b.set(expected.subarray(at, at + n));
            return n;
          },
          close() {},
        }),
      }),
    },
  };
  const { h } = await open(dir, "test.arrow");
  assert.deepEqual(readAt(h, 3, 7), expected.subarray(3, 10));
  assert.deepEqual(readAt(h, 11, 17), expected.subarray(11, 28));
  assert.equal(io.readCalls, 1);
  assert.deepEqual(readAt(h, chunkBytes - 3, chunkBytes + 20), expected.subarray(chunkBytes - 3));
  assert.deepEqual(readAt(h, 0, 10), expected.subarray(0, 10));
  assert.equal(sizes, 1);
  assert.equal(io.maxReadBytes, chunkBytes);
  assert.throws(() => readAt(h, expected.length, 1), /bounds/);
  assert.throws(() => readAt(h, -1, 1), /bounds/);
  h.close();
});

test("OPFS reader completes short native reads without losing the page tail", async () => {
  const expected = Uint8Array.from({ length: 47 }, (_, i) => i);
  const dir = {
    handle: {
      getFileHandle: async () => ({
        createSyncAccessHandle: async () => ({
          getSize: () => expected.length,
          read(b, { at }) {
            const n = Math.min(5, b.length, expected.length - at);
            b.set(expected.subarray(at, at + n));
            return n;
          },
          close() {},
        }),
      }),
    },
  };
  const { h } = await open(dir, "short.arrow");
  assert.deepEqual(readAt(h, 9, 38), expected.subarray(9));
  h.close();
});
