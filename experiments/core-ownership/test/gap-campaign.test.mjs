import assert from "node:assert/strict";
import test from "node:test";
import { campaignPlan } from "../scripts/gap-campaign-plan.mjs";
test("frozen Cartesian campaign admits exactly 300 unique sequential single attempts", () => {
  const p = campaignPlan();
  const cells = p.cases.flatMap((c) =>
    p.candidateOrder.map((id) => `${c.seed}:${c.runtime}:${c.features}:${c.profile}:${id}`),
  );
  assert.equal(cells.length, 300);
  assert.equal(new Set(cells).size, 300);
  assert.equal(p.retries, 0);
  assert.equal(p.concurrentCandidates, 1);
  assert.deepEqual([...new Set(p.cases.map((c) => c.seed))], [11, 23, 37, 51, 71]);
  assert.ok(
    p.supervision.overallWatchdogMs >=
      p.cases.length * (5 * 300000 + 120000) + p.supervision.buildWatchdogMs,
  );
});
