import assert from "node:assert/strict";
import test from "node:test";
import * as core from "../dist/index.js";
import { prepareStoredDataset, prepareValidatedStoredDataset } from "../dist/core.js";
import { tiny, unwrap } from "./fixtures.mjs";

const stored = (data) => ({
  data,
  snapshot: () => data,
  inventory: { kind: "test" },
});

test("trusted persisted preparation reuses an already validated immutable snapshot", () => {
  const input = tiny(),
    validated = unwrap(core.validateDataset(input, "dense"));
  Object.defineProperty(input, "datasetId", {
    enumerable: true,
    get() {
      throw new Error("source reread");
    },
  });
  const p = unwrap(prepareValidatedStoredDataset(validated, stored, { construction: "dense" }));
  try {
    assert.deepEqual(unwrap(core.exportSnapshot(p)), validated);
  } finally {
    unwrap(core.disposePrepared(p));
  }
});

test("untrusted persisted preparation still performs full canonical validation", () => {
  const input = tiny();
  input.blocks[0].query.end = -1;
  const result = prepareStoredDataset(input, stored, { construction: "dense" });
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.length > 0);
  assert.ok(
    result.diagnostics.some(
      (diagnostic) => diagnostic.path[0] === "blocks" && diagnostic.path[1] === 0,
    ),
  );
});
