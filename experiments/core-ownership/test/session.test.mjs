import assert from "node:assert/strict";
import test from "node:test";
import { tiny, unwrap } from "./fixtures.mjs";

test("host revision registry rejects conflicting reuse atomically and keeps only digests", async () => {
  const c = await import("../dist/index.js");
  const { createRevisionRegistry } = await import("../consumers/revisions.mjs");
  const registry = createRevisionRegistry(),
    data = tiny();
  const first = unwrap(c.prepareDataset(data));
  assert.equal(registry.commit(first).ok, true);
  data.features[0].end++;
  const conflict = unwrap(c.prepareDataset(data));
  assert.equal(registry.commit(conflict).diagnostics[0].code, "revision-conflict");
  assert.equal(registry.current, first);
  data.revision = "two";
  const second = unwrap(c.prepareDataset(data));
  assert.equal(registry.commit(second).ok, true);
  assert.equal(registry.size, 2);
  registry.dispose();
  registry.dispose();
  assert.equal(registry.size, 0);
  assert.equal(registry.commit(first).ok, false);
});
