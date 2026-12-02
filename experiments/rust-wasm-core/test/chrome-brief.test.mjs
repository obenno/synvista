import assert from "node:assert/strict";
import test from "node:test";
import { generateDataset, generateRequests } from "../../core-ownership/consumers/generate.mjs";
import { oracleSessionLayout } from "../../core-ownership/test/session-oracle.mjs";
import { pairSchedule } from "../scripts/chrome-brief-plan.mjs";

test("each fixed seed runs once in each order, with ten serial pair slots", () => {
  assert.deepEqual(
    pairSchedule().map(({ seed, order }) => [seed, order[0]]),
    [
      [11, "ts"],
      [23, "rust"],
      [37, "ts"],
      [51, "rust"],
      [71, "ts"],
      [11, "rust"],
      [23, "ts"],
      [37, "rust"],
      [51, "ts"],
      [71, "rust"],
    ],
  );
  for (const { order } of pairSchedule()) assert.deepEqual([...order].sort(), ["rust", "ts"]);
  assert.equal(new Set(pairSchedule().map(({ block }) => block)).size, 10);
});

test("a failed compact-selection release invalidates the session and still releases preparation", async () => {
  const { measureInteractive } = await import("../scripts/chrome-brief-session.mjs");
  const data = generateDataset({ features: 200 });
  const ok = (value) => ({ ok: true, value });
  let preparedReleased = false;
  const core = {
    prepareDataset: () => ok({ datasetId: "fixture", revision: "r1", fingerprint: "fixture" }),
    summarizeDataset: () => ok({}),
    selectBlock: () => ok({}),
    layoutParallel: () => ok({}),
    countRegions: () => ok({}),
    selectRegionHandle: () => ok({}),
    inspectSelection: () => ok({}),
    disposeSelection: () => ({ ok: false, diagnostics: [{ code: "selection-release-failed" }] }),
    disposePrepared: () => {
      preparedReleased = true;
      return ok(undefined);
    },
  };
  assert.throws(
    () => measureInteractive(core, data, generateRequests(data)),
    /selection-release-failed/,
  );
  assert.equal(preparedReleased, true);
});

test("the full-output verifier accepts contract-sized pixel noise and rejects changed evidence", async () => {
  const { verifyUsefulOutput } = await import("../scripts/chrome-brief-verify.mjs");
  const data = generateDataset({ features: 200 });
  const visible = ["b0", "b1"];
  const layout = [
    oracleSessionLayout(data, { width: 1024, height: 400 }, visible),
    oracleSessionLayout(data, { width: 640, height: 320 }, visible),
  ];
  layout[0].ribbons[0].commands[0][1] += 5e-10;
  verifyUsefulOutput(data, "L", visible, layout);
  layout[0].ribbons[0].commands[0][1] += 5e-7;
  assert.throws(() => verifyUsefulOutput(data, "L", visible, layout), /commands/);

  const request = generateRequests(data)[0]; // Empty interval beyond the generated features.
  const empty = { queryFeatures: 0, subjectFeatures: 0, pairs: 0, observations: 0 };
  verifyUsefulOutput(data, "Q", request, empty);
  assert.throws(
    () => verifyUsefulOutput(data, "Q", request, { ...empty, observations: 1 }),
    /observations/,
  );
});

test("raw readback requires the planned order and the same verified exact public results", async () => {
  const { readLatencyPairs } = await import("../scripts/chrome-brief-plan.mjs");
  const plan = [{ block: 1, seed: 11, order: ["rust", "ts"] }];
  const common = {
    block: 1,
    seed: 11,
    ok: true,
    verification: { fingerprint: "same-input", exact: { sha256: "same-values", bytes: 500 } },
  };
  const rust = { ...common, candidate: "rust" };
  const ts = { ...common, candidate: "ts" };
  assert.deepEqual(readLatencyPairs(plan, [rust, ts]), [
    { block: 1, seed: 11, order: plan[0].order, rust, ts },
  ]);
  assert.throws(() => readLatencyPairs(plan, [ts, rust]), /planned order/);
  assert.throws(() => readLatencyPairs(plan, [rust]), /complete pairs/);
  assert.throws(
    () =>
      readLatencyPairs(plan, [
        rust,
        { ...ts, verification: { ...ts.verification, exact: { sha256: "different" } } },
      ]),
    /exact results/,
  );
});

test("readback distinguishes cold setup from completed actions and includes release in total", async () => {
  const { latencyMs } = await import("../scripts/chrome-brief-plan.mjs");
  const clocks = {
    moduleStart: 1000,
    moduleReady: 3000,
    prepareStart: 3500,
    preparedAt: 7500,
    setupDone: 9500,
    actionEnds: Array.from({ length: 100 }, (_, i) => 9500 + 100 * (i + 1)),
    actionsDone: 19500,
    releasedAt: 20500,
  };
  const { module, prepare, setup, startup, actions, release, total } = latencyMs(clocks);
  assert.deepEqual(
    [module, prepare, setup, startup, actions, release, total],
    [2, 4, 2, 8.5, 10, 1, 19.5],
  );
  assert.throws(() => latencyMs({ ...clocks, releasedAt: 19500 - 1 }), /monotonic/);
});
