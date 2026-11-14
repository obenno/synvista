import assert from "node:assert/strict";
import test from "node:test";
import * as core from "../dist/index.js";
import { generateDataset, generateRequests } from "../consumers/generate.mjs";

test("session dry runs complete all consumers with bounded sinks and explicit revision lifetimes", async () => {
  const { runSession } = await import("../consumers/sessions.mjs");
  const data = generateDataset({ features: 200, seed: 11 }),
    requests = generateRequests(data);
  for (const name of [
    "Short",
    "Interactive100",
    "Reuse1000",
    "Revisions10",
    "Revisions10-retained",
  ]) {
    const receipt = runSession(core, data, requests, name, {}, () => 0);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.finalMeasurement, false);
    assert.equal(receipt.livePreparedAtEnd, 0);
    assert.equal(receipt.liveSelectionsAtEnd, 0);
    assert.ok(receipt.maximumSinkEntries <= 1);
    assert.ok(receipt.completedOutputs > 0);
    assert.equal(receipt.sinkLiveAtTimerEnd, true);
    if (name === "Interactive100") assert.equal(receipt.actions, 100);
    if (name === "Reuse1000") assert.equal(receipt.actions, 1000);
    if (name.startsWith("Revisions10")) {
      assert.equal(receipt.revisions, 10);
      assert.equal(receipt.actions, 200);
      assert.deepEqual(receipt.actionsByConsumer, [100, 100]);
    }
  }
});
