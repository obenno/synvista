import assert from "node:assert/strict";
import test from "node:test";
import * as core from "../dist/index.js";
import { tiny, broad } from "./fixtures.mjs";

test("completed sessions await every operation and release resources only after useful results", async () => {
  const { runCompletedSession } = await import("../consumers/completed-session.mjs");
  let active = 0,
    maxActive = 0;
  const delayed = Object.fromEntries(
    Object.entries(core).map(([key, value]) => [
      key,
      typeof value !== "function"
        ? value
        : async (...args) => {
            active++;
            maxActive = Math.max(active, maxActive);
            await Promise.resolve();
            try {
              return value(...args);
            } finally {
              active--;
            }
          },
    ]),
  );
  const result = await runCompletedSession(delayed, tiny(), [broad], "Interactive100");
  assert.equal(result.actions, 100);
  assert.equal(result.completedOutputs, 103);
  assert.equal(result.sinkLiveAtTimerEnd, true);
  assert.equal(active, 0);
  assert.equal(maxActive, 1);
});

test("retained replay rejects matching but wrong candidate-produced revisions", async () => {
  const { verifyCompletedSession } = await import("../consumers/completed-replay.mjs");
  const corrupt = {
    ...core,
    materializeSelection(handle) {
      const r = core.materializeSelection(handle);
      return r.ok ? { ...r, value: { ...r.value, revision: "WRONG-REVISION" } } : r;
    },
  };
  await assert.rejects(
    () => verifyCompletedSession(corrupt, tiny(), [broad], "Revisions10-retained"),
    /retained.*revision/,
  );
});

test("completed revision sessions apply content deltas and share 200 actions equally", async () => {
  const { runCompletedSession } = await import("../consumers/completed-session.mjs");
  const inputs = [],
    retained = [];
  const result = await runCompletedSession(
    core,
    tiny(),
    [broad],
    "Revisions10-retained",
    {},
    (event) => {
      if (event.type === "prepare") inputs.push(core.exportSnapshot(event.prepared).value);
      if (event.type === "retained") {
        assert.deepEqual(event.value, event.materialized);
        retained.push(event.value.revision);
      }
    },
  );
  assert.equal(inputs.length, 10);
  assert.equal(inputs[1].provenance.transformations.at(-1).name, "revision");
  assert.deepEqual(inputs[9].provenance.transformations.at(-1).options, { revision: 9 });
  assert.deepEqual(result.actionsByConsumer, [100, 100]);
  assert.equal(result.completedOutputs, 203);
  assert.equal(result.livePreparedAtEnd, 0);
  assert.equal(result.liveSelectionsAtEnd, 0);
  assert.ok(retained.length > 0);
});
