import { runCompletedSession } from "./completed-session.mjs";
import { oracleRegions, oracleBlock, oracleSummary } from "../test/oracle.mjs";
import { oracleSessionLayout } from "../test/session-oracle.mjs";
import { equal, pixel, scale, unwrap } from "./assert.mjs";
import { viewports } from "./sessions.mjs";
import { verifyRetained } from "./capacity-oracle.mjs";

function geometry(actual, expected, path = "geometry") {
  if (typeof expected === "number") {
    if (/\.(x|y|width|height|effectiveGap)$|\.commands\.\d+\.[1-6]$/.test(path))
      return pixel(actual, expected, path);
    return equal(actual, expected, path);
  }
  if (!expected || typeof expected !== "object") return equal(actual, expected, path);
  equal(Object.keys(actual), Object.keys(expected), `${path} keys`);
  for (const key of Object.keys(expected)) geometry(actual[key], expected[key], `${path}.${key}`);
}
export async function verifyCompletedSession(candidate, data, requests, name, options = {}) {
  const inputs = new WeakMap(),
    expectedSelections = new WeakMap();
  let checked = 0,
    retained = 0;
  const receipt = await runCompletedSession(
    candidate,
    data,
    requests,
    name,
    options,
    async (event) => {
      if (event.type === "prepare") {
        equal(
          unwrap(await candidate.exportSnapshot(event.prepared)),
          event.input,
          "session owned snapshot",
        );
        inputs.set(event.prepared, event.input);
        return;
      }
      if (event.type === "selection") {
        expectedSelections.set(event.selection, {
          input: inputs.get(event.prepared),
          request: event.request,
        });
        return;
      }
      if (event.type === "retained") {
        const { input, request } = expectedSelections.get(event.selection);
        const expected = oracleRegions(input, request);
        equal(event.value, expected, "retained pinned revision");
        equal(event.materialized, expected, "retained full revision");
        verifyRetained(event.value, input, request);
        verifyRetained(event.materialized, input, request);
        retained++;
        return;
      }
      const input = inputs.get(event.prepared),
        { task, value, argument } = event;
      if (task === "S") equal(value, oracleSummary(input), "session summary");
      else if (task === "B") equal(value, oracleBlock(input, argument), "session block");
      else if (task === "L") {
        equal(value.length, 2, "two completed viewports");
        for (const [i, view] of viewports.entries()) {
          const expected = oracleSessionLayout(input, view, argument);
          const total = Math.max(
            ...["query", "subject"].map((side) =>
              expected.tracks
                .filter((t) => t.side === side)
                .reduce((n, t) => n + t.domain.end - t.domain.start, 0),
            ),
          );
          scale(value[i].scale, expected.scale, total, view.width - 32, "session scale");
          geometry({ ...value[i], scale: expected.scale }, expected);
        }
      } else {
        const region = oracleRegions(input, argument);
        const totals = {
          queryFeatures: region.queryFeatures.length,
          subjectFeatures: region.subjectFeatures.length,
          pairs: region.pairs.length,
          observations: region.observations.length,
        };
        if (task === "R") equal(value, region, "session region");
        else if (task === "Q") equal(value, totals, "session counts");
        else {
          const pairs = region.pairs.slice(0, 25),
            ids = new Set(pairs.map((p) => p.id));
          const observations = region.observations.filter((o) => ids.has(o.pairId)).slice(0, 50);
          const truncation = {
            queryFeatures: totals.queryFeatures > 25,
            subjectFeatures: totals.subjectFeatures > 25,
            pairs: totals.pairs > 25,
            observations: observations.length < totals.observations,
          };
          equal(
            value,
            {
              ...region,
              queryFeatures: region.queryFeatures.slice(0, 25),
              subjectFeatures: region.subjectFeatures.slice(0, 25),
              pairs,
              observations,
              totals,
              truncation,
              truncated: Object.values(truncation).some(Boolean),
            },
            "session bounded inspection",
          );
        }
      }
      checked++;
    },
  );
  return {
    ...receipt,
    outputsVerified: checked,
    retainedVerified: retained,
    independentOracle: true,
  };
}
