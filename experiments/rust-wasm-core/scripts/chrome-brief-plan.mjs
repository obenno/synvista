import assert from "node:assert/strict";
import { fixedSeeds } from "../../core-ownership/consumers/benchmark-input.mjs";
import { actionSequence, viewports } from "../../core-ownership/consumers/sessions.mjs";
import { isSha256 } from "./qualification-contract.mjs";

export function workloadPlan(smoke) {
  return {
    features: smoke ? 200 : 100_000,
    profile: "balanced",
    session: "Interactive100",
    setup: ["P", "S", "B", "L"],
    actions: actionSequence.join(""),
    viewports,
    maxVisibleBlocks: 1000,
    heldResults: "all completed public DTOs, until verified after timer",
  };
}

export function pairSchedule() {
  return [0, 1].flatMap((pass) =>
    fixedSeeds.map((seed, index) => ({
      block: 1 + pass * fixedSeeds.length + index,
      seed,
      order: (pass + index) % 2 ? ["rust", "ts"] : ["ts", "rust"],
    })),
  );
}

function assertOutputReceipt(receipt, kind) {
  assert(
    receipt && isSha256(receipt.sha256) && Number.isSafeInteger(receipt.bytes) && receipt.bytes > 0,
    `Invalid ${kind} output receipt`,
  );
}

export function readLatencyPairs(schedule, rows) {
  assert.equal(rows.length, 2 * schedule.length, "Need complete pairs");
  return schedule.map(({ block, seed, order }, index) => {
    const lanes = rows.slice(2 * index, 2 * index + 2);
    for (const [i, row] of lanes.entries()) {
      assert.deepEqual(
        [row.block, row.seed, row.candidate, row.ok],
        [block, seed, order[i], true],
        "Run did not pass in planned order",
      );
      assertOutputReceipt(row.verification?.exact, "exact");
      // Geometry was verified against the oracle with tolerances in the browser.
      assertOutputReceipt(row.verification?.geometry, "geometry");
    }
    const { ts, rust } = Object.fromEntries(lanes.map((row) => [row.candidate, row]));
    assert.equal(
      ts.verification.fingerprint,
      rust.verification.fingerprint,
      "Pair used different canonical inputs",
    );
    assert.deepEqual(
      ts.verification.exact,
      rust.verification.exact,
      "Pair produced different exact results",
    );
    return { block, seed, order, ts, rust };
  });
}

export function latencyMs({
  moduleStart,
  moduleReady,
  prepareStart,
  preparedAt,
  setupDone,
  actionEnds,
  actionsDone,
  releasedAt,
}) {
  assert.equal(actionEnds.length, 100, "Interactive100 requires 100 completed action markers");
  assert.equal(actionsDone, actionEnds.at(-1));
  const boundaries = [
    moduleStart,
    moduleReady,
    prepareStart,
    preparedAt,
    setupDone,
    ...actionEnds,
    releasedAt,
  ];
  assert(
    boundaries.every(
      (stamp, i) => Number.isSafeInteger(stamp) && stamp >= (boundaries[i - 1] ?? 0),
    ),
    "Expected monotonic browser markers",
  );
  const ms = (end, start) => (end - start) / 1000;
  return {
    module: ms(moduleReady, moduleStart),
    prepare: ms(preparedAt, prepareStart),
    setup: ms(setupDone, preparedAt),
    startup: ms(setupDone, moduleStart),
    actions: ms(actionsDone, setupDone),
    release: ms(releasedAt, actionsDone),
    total: ms(releasedAt, moduleStart),
  };
}
