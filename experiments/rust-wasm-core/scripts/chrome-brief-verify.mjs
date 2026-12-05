import { check, equal } from "../../core-ownership/consumers/assert.mjs";
import { verifyCapacityGeometry } from "../../core-ownership/consumers/capacity-oracle.mjs";
import { browserIdentity } from "../../core-ownership/consumers/browser-identity.mjs";
import { oracleBlock, oracleRegions, oracleSummary } from "../../core-ownership/test/oracle.mjs";
import { actionSequence, viewports } from "../../core-ownership/consumers/sessions.mjs";

export function verifyReleasedHandle(result, code) {
  const label = `Expected ${code} after release`;
  equal(result?.ok, false, label);
  equal(
    result.diagnostics?.map((diagnostic) => diagnostic.code),
    [code],
    label,
  );
}

// Use the existing independent input-side oracles on the actual measured DTOs.
export function verifyUsefulOutput(data, task, argument, value) {
  if (task === "L") {
    equal(value.length, viewports.length, "both viewports completed");
    for (const [i, viewport] of viewports.entries())
      verifyCapacityGeometry(value[i], data, viewport, argument);
    return;
  }
  let expected;
  if (task === "S") expected = oracleSummary(data);
  else if (task === "B") expected = oracleBlock(data, argument);
  else {
    check(["Q", "I", "R"].includes(task), `Unknown output: ${task}`);
    const region = oracleRegions(data, argument);
    const totals = Object.fromEntries(
      ["queryFeatures", "subjectFeatures", "pairs", "observations"].map((key) => [
        key,
        region[key].length,
      ]),
    );
    expected = region;
    if (task === "Q") expected = totals;
    if (task === "I") {
      const pairs = region.pairs.slice(0, 25);
      const pairIds = new Set(pairs.map(({ id }) => id));
      const observations = region.observations
        .filter(({ pairId }) => pairIds.has(pairId))
        .slice(0, 50);
      const truncation = {
        queryFeatures: totals.queryFeatures > 25,
        subjectFeatures: totals.subjectFeatures > 25,
        pairs: totals.pairs > 25,
        observations: totals.observations > observations.length,
      };
      expected = {
        ...region,
        queryFeatures: region.queryFeatures.slice(0, 25),
        subjectFeatures: region.subjectFeatures.slice(0, 25),
        pairs,
        observations,
        totals,
        truncation,
        truncated: Object.values(truncation).some(Boolean),
      };
    }
  }
  equal(value, expected, `Interactive100 ${task}`);
}

export function verifyMeasuredOutputs(core, data, requests, measured, fingerprint) {
  const { prepared, outputs, releasedSelections } = measured;
  equal(prepared.datasetId, data.datasetId, "prepared dataset ID");
  equal(prepared.revision, data.revision, "prepared revision");
  equal(prepared.fingerprint, fingerprint, "independent canonical fingerprint");
  verifyReleasedHandle(core.summarizeDataset(prepared), "invalid-prepared");
  equal(releasedSelections.length, 25, "Interactive100 compact selection releases");
  for (const selection of releasedSelections)
    verifyReleasedHandle(core.inspectSelection(selection), "invalid-selection");
  const schedule = ["S", "B", "L", ...actionSequence];
  equal(
    outputs.map(({ task }) => task),
    schedule,
    "completed trace",
  );
  const visible = data.blocks.slice(0, 1000).map(({ id }) => id);
  const exact = [],
    geometry = [];
  for (const [index, { task, argument, value }] of outputs.entries()) {
    const action = index - 3;
    const expectedArgument =
      task === "S"
        ? undefined
        : task === "L"
          ? visible
          : task === "B"
            ? data.blocks[Math.max(0, action) % data.blocks.length].id
            : requests[action % requests.length];
    equal(argument, expectedArgument, `Interactive100 ${task} request ${index}`);
    verifyUsefulOutput(data, task, expectedArgument, value);
    (task === "L" ? geometry : exact).push({ task, value });
  }
  return {
    fingerprint,
    exact: browserIdentity(exact, true),
    geometry: browserIdentity(geometry, true),
    outputs: outputs.length,
    viewports: geometry.length * viewports.length,
    preparedReleased: true,
    releasedSelections: releasedSelections.length,
  };
}
