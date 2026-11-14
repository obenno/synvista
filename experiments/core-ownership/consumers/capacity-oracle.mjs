// Expectations depend exclusively on the original input/request. No candidate imports.
import { oracleRegions, oracleSummary } from "../test/oracle.mjs";
import { oracleSessionLayout } from "../test/session-oracle.mjs";
import { check, equal, pixel, scale } from "./assert.mjs";

export function verifyRetained(actual, input, request) {
  const expected = oracleRegions(input, request);
  equal(actual, expected, "retained original revision/request");
  const frozen = (v) => {
    if (!v || typeof v !== "object") return;
    check(Object.isFrozen(v), "retained result must remain deeply immutable");
    for (const k of Object.keys(v)) frozen(v[k]);
  };
  frozen(actual);
  return {
    datasetId: input.datasetId,
    revision: input.revision,
    request,
    fullEquality: true,
    deeplyFrozen: true,
    counts: Object.fromEntries(
      ["queryFeatures", "subjectFeatures", "pairs", "observations"].map((k) => [
        k,
        expected[k].length,
      ]),
    ),
  };
}

export function verifyCapacitySummaryCounts(summary, counts, input, requests) {
  equal(summary, oracleSummary(input), "capacity summary");
  equal(counts.length, requests.length, "capacity request count");
  for (let i = 0; i < requests.length; i++) {
    const expected = oracleRegions(input, requests[i]);
    equal(
      counts[i],
      Object.fromEntries(
        ["queryFeatures", "subjectFeatures", "pairs", "observations"].map((k) => [
          k,
          expected[k].length,
        ]),
      ),
      `capacity counts ${i}`,
    );
  }
  return { summary: true, countRequests: requests.length };
}

export function verifyCapacityGeometry(actual, input, viewport, visibleBlockIds) {
  const expected = oracleSessionLayout(input, viewport, visibleBlockIds);
  const total = Math.max(
    ...["query", "subject"].map((side) =>
      expected.tracks
        .filter((t) => t.side === side)
        .reduce((n, t) => n + t.domain.end - t.domain.start, 0),
    ),
  );
  scale(actual.scale, expected.scale, total, viewport.width - 32, "capacity scale");
  let exactLeaves = 0,
    pixelLeaves = 0;
  function walk(a, e, path = "geometry") {
    if (path === "geometry.scale") return;
    if (
      typeof e === "number" &&
      /\.(x|y|width|height|effectiveGap)$|\.commands\.\d+\.[1-6]$/.test(path)
    ) {
      pixel(a, e, path);
      pixelLeaves++;
      return;
    }
    if (e === null || typeof e !== "object") {
      equal(a, e, path);
      exactLeaves++;
      return;
    }
    check(
      a !== null && typeof a === "object" && Array.isArray(a) === Array.isArray(e),
      `${path} shape`,
    );
    equal(Object.keys(a).sort(), Object.keys(e).sort(), `${path} keys`);
    if (Array.isArray(e)) equal(a.length, e.length, `${path} length`);
    for (const k of Object.keys(e)) walk(a[k], e[k], `${path}.${k}`);
  }
  walk(actual, expected);
  return {
    fullDTO: true,
    tracks: expected.tracks.length,
    ribbons: expected.ribbons.length,
    commands: expected.ribbons.reduce((n, r) => n + r.commands.length, 0),
    exactLeaves,
    pixelLeaves,
    scaleChecked: true,
    maximumRowLength: total,
    viewport,
    visibleBlockIds,
    pixelTolerance: "1e-9 + 1e-12*max(abs(a),abs(e))",
    scaleTolerance: "1e-30 + 1e-12*abs(e), plus accumulated pixel bound",
  };
}
