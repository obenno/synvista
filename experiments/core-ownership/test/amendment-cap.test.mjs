import assert from "node:assert/strict";
import test from "node:test";

test("run preflight rejects oversized logical datasets without constructing feature rows", async () => {
  const { planDataset } = await import("../consumers/benchmark-input.mjs");
  assert.throws(() => planDataset(200_001, "balanced"), /200000/);
  assert.throws(() => planDataset(1_000_000, "evidence-heavy"), /200000/);
  assert.deepEqual(planDataset(200_000, "evidence-heavy").counts, {
    features: 200_000,
    anchorPairs: 300_000,
    observations: 1_200_000,
    blocks: 4_000,
    memberships: 400_000,
  });
});

test("generator and completed-session entry points reject over-cap input before work", async () => {
  const { generateDataset } = await import("../consumers/generate.mjs");
  const { runCompletedSession } = await import("../consumers/completed-session.mjs");
  const { tiny, broad } = await import("./fixtures.mjs");
  assert.throws(() => generateDataset({ features: 200100, profile: "balanced" }), /200000/);
  const input = tiny();
  input.features.length = 200001; // Sparse shape only, no feature records allocated.
  let prepared = false;
  await assert.rejects(
    () =>
      runCompletedSession(
        {
          prepareDataset() {
            prepared = true;
            throw new Error("unexpected preparation");
          },
        },
        input,
        [broad],
        "Short",
      ),
    /200000/,
  );
  assert.equal(prepared, false);
});
