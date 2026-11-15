import test from "node:test";
import assert from "node:assert/strict";
import * as core from "../dist/index.js";
import { generateDataset, generateRequests } from "../consumers/generate.mjs";
import { verifyCompletedSession } from "../consumers/completed-replay.mjs";
import { oracleRegions } from "./oracle.mjs";
import { deepFreeze } from "../dist/ownership.js";
const fixture = () => {
  const input = generateDataset({ features: 200, profile: "balanced", seed: 11 });
  return { input, requests: generateRequests(input) };
};
const counts = (v) =>
  ["queryFeatures", "subjectFeatures", "pairs", "observations"].map((k) => v[k].length);

test("generated retained history keeps three nonempty revisions and verifies all nine after final release", async () => {
  const { input, requests } = fixture();
  assert.deepEqual(counts(oracleRegions(input, requests[0])), [0, 0, 0, 0]);
  assert.deepEqual(counts(oracleRegions(input, requests[3])), [25, 23, 23, 46]);
  const replay = await verifyCompletedSession(
    core,
    input,
    requests,
    "Revisions10-retained",
    {},
    requests[3],
    true,
  );
  assert.equal(replay.actions, 200);
  assert.equal(replay.completedOutputs, 203);
  assert.equal(replay.outputsVerified, 203);
  assert.equal(replay.retainedVerified, 24);
  assert.equal(replay.postReleaseVerified, 9);
  assert.equal(replay.maximumHistory, 3);
  assert.equal(replay.livePreparedAtEnd, 0);
  assert.equal(replay.liveSelectionsAtEnd, 0);
  assert.deepEqual(
    replay.releaseWitnesses.map((w) => w.revision),
    [input.revision, ...Array.from({ length: 8 }, (_, i) => `session-${i + 1}`)],
  );
  assert.ok(
    replay.historyWitnesses.every(
      (w) => Object.values(w.counts).every((n) => n > 0) && w.fullEquality && w.deeplyFrozen,
    ),
  );
});
for (const mutation of ["score", "order", "revision", "mutable"]) {
  test(`nonempty history rejects count-preserving ${mutation} corruption`, async () => {
    const { input, requests } = fixture();
    const api = {
      ...core,
      materializeSelection(s) {
        const r = core.materializeSelection(s);
        if (!r.ok) return r;
        const value = structuredClone(r.value);
        if (mutation === "score") value.observations[0].scores[0].raw = "INVALID";
        if (mutation === "order") value.queryFeatures.reverse();
        if (mutation === "revision") value.revision = "WRONG";
        return { ...r, value: mutation === "mutable" ? value : deepFreeze(value) };
      },
    };
    await assert.rejects(
      () =>
        verifyCompletedSession(api, input, requests, "Revisions10-retained", {}, requests[3], true),
      /retained/,
    );
  });
}
test("history verification detects corruption visible only after the last old-revision selection release", async () => {
  const { input, requests } = fixture(),
    states = new WeakMap(),
    selections = new WeakMap();
  let afterRelease = 0;
  const api = {
    ...core,
    selectRegionHandle(p, r) {
      const result = core.selectRegionHandle(p, r);
      if (result.ok) {
        let state = states.get(p);
        if (!state) {
          state = { live: 0, released: false };
          states.set(p, state);
        }
        state.live++;
        selections.set(result.value, state);
      }
      return result;
    },
    materializeSelection(s) {
      const result = core.materializeSelection(s);
      if (!result.ok) return result;
      const state = selections.get(s),
        value = structuredClone(result.value),
        revision = value.revision;
      Object.defineProperty(value, "revision", {
        enumerable: true,
        get() {
          if (state.released) {
            afterRelease++;
            return "WRONG-AFTER-RELEASE";
          }
          return revision;
        },
      });
      return { ...result, value: deepFreeze(value) };
    },
    disposeSelection(s) {
      const state = selections.get(s);
      if (state) {
        selections.delete(s);
        state.live--;
        if (!state.live) state.released = true;
      }
      return core.disposeSelection(s);
    },
  };
  await assert.rejects(
    () =>
      verifyCompletedSession(api, input, requests, "Revisions10-retained", {}, requests[3], true),
    /retained full revision/,
  );
  assert.ok(afterRelease > 0);
});
