import assert from "node:assert/strict";
import test from "node:test";
import * as core from "../dist/index.js";
import { qualify } from "../consumers/corpus.mjs";
test("portable qualification corpus exercises all candidates and independent request oracles", () => {
  const receipt = qualify(core);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.candidates.length, 18);
  assert.equal(receipt.oracleRequests, 480);
});
