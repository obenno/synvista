import assert from "node:assert/strict";
import test from "node:test";
import { qualifyLiterals } from "../../core-ownership/consumers/literals.mjs";
import { tiny } from "../../core-ownership/test/fixtures.mjs";
import { createNativeCore } from "./support/native-core.mjs";

test("native release matches the complete independent CO literal corpus", async (context) => {
  const native = await createNativeCore();
  context.after(() => native.close());
  qualifyLiterals(native.core, {
    construction: "dense",
    stores: {
      coordinates: "typed",
      indexes: "typed",
      adjacency: "typed",
      selections: "typed",
    },
  });
});

test("native release fingerprint matches Wasm and independently rejects invalid input", async (context) => {
  const native = await createNativeCore();
  context.after(() => native.close());
  const api = await import("../dist/src/index.js");
  const bytes = await import("node:fs/promises").then(({ readFile }) =>
    readFile(new URL("../dist/core.wasm", import.meta.url)),
  );
  const core = await api.createCore(bytes);
  const input = tiny();
  const prepared = core.prepareDataset(input);
  assert.equal(prepared.ok, true);
  const nativePrepared = native.core.prepareDataset(input);
  assert.equal(nativePrepared.ok, true);
  assert.equal(nativePrepared.value.fingerprint, prepared.value.fingerprint);
  core.disposePrepared(prepared.value);
  const invalid = tiny();
  invalid.schemaVersion = "0.2.0";
  const schema = native.core.validateDataset(invalid);
  assert.equal(schema.ok, false);
  assert.equal(schema.diagnostics[0].code, "unsupported-schema");

  const oversized = tiny();
  oversized.features = new Array(200_001).fill(oversized.features[0]);
  const cap = native.core.prepareDataset(oversized);
  assert.equal(cap.ok, false);
  assert.equal(cap.diagnostics[0].code, "resource-limit");
});

test("native release exposes allocator and process-memory instrumentation", async (context) => {
  const native = await createNativeCore();
  context.after(() => native.close());
  const before = native.memoryStats();
  assert.equal(before.ok, true);
  const prepared = native.core.prepareDataset(tiny());
  assert.equal(prepared.ok, true);
  const retained = native.memoryStats();
  assert.equal(retained.ok, true);
  assert.equal(retained.value.rustAllocatorLiveBytes > 0, true);
  assert.equal(
    retained.value.rustAllocatorPeakBytes >= retained.value.rustAllocatorLiveBytes,
    true,
  );
  assert.equal(retained.value.nativeProcessRssBytes > 0, true);
  assert.equal(
    retained.value.nativeProcessPeakRssBytes >= retained.value.nativeProcessRssBytes,
    true,
  );
  native.core.disposePrepared(prepared.value);
});
