// Host-side correctness only. Complete verification and hashing run outside timers.
import { createHash } from "node:crypto";
import { equal, check, unwrap, pixel, scale } from "./assert.mjs";
import { replaySession, viewports } from "./sessions.mjs";
import { oracleRegions, oracleSummary, oracleBlock } from "../test/oracle.mjs";
import { oracleSessionLayout } from "../test/session-oracle.mjs";

export const digest = (value) => createHash("sha256").update(value).digest("hex");
// Independent canonical-byte implementation; deliberately not the core streaming encoder.
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
    .join(",")}}`;
}
export const expectedFingerprint = (data) => digest(canonical(data));
export const regionCounts = (region) => ({
  queryFeatures: region.queryFeatures.length,
  subjectFeatures: region.subjectFeatures.length,
  pairs: region.pairs.length,
  observations: region.observations.length,
});
function inspection(region) {
  const pairs = region.pairs.slice(0, 25),
    ids = new Set(pairs.map((p) => p.id));
  const observations = region.observations.filter((o) => ids.has(o.pairId)).slice(0, 50);
  const truncation = {
    queryFeatures: region.queryFeatures.length > 25,
    subjectFeatures: region.subjectFeatures.length > 25,
    pairs: region.pairs.length > 25,
    observations: observations.length < region.observations.length,
  };
  return {
    ...region,
    queryFeatures: region.queryFeatures.slice(0, 25),
    subjectFeatures: region.subjectFeatures.slice(0, 25),
    pairs,
    observations,
    totals: regionCounts(region),
    truncated: Object.values(truncation).some(Boolean),
    truncation,
  };
}
function geometryEqual(actual, expected, path = "geometry") {
  if (typeof expected === "number") {
    if (/\.(x|y|width|height|effectiveGap)$|\.commands\.\d+\.[1-6]$/.test(path))
      return pixel(actual, expected, path);
    return equal(actual, expected, path);
  }
  if (!expected || typeof expected !== "object") return equal(actual, expected, path);
  equal(Object.keys(actual), Object.keys(expected), `${path} keys`);
  for (const key of Object.keys(expected))
    geometryEqual(actual[key], expected[key], `${path}.${key}`);
}

export function verifySession(core, data, requests, name, options) {
  const inputs = new WeakMap(),
    selections = new WeakMap(),
    cache = new WeakMap();
  const preparations = [],
    outputHash = createHash("sha256");
  let retainedSelectionsVerified = 0;
  const region = (input, request) => {
    let entries = cache.get(input);
    if (!entries) cache.set(input, (entries = new Map()));
    const key = JSON.stringify(request);
    if (!entries.has(key)) entries.set(key, oracleRegions(input, request));
    return entries.get(key);
  };
  const receipt = replaySession(core, data, requests, name, options, (event) => {
    if (event.type === "prepare") {
      const index = preparations.length,
        expectedRevision = index === 0 ? data.revision : `session-${index}`;
      // Expected deltas specified independently of the session's producer.
      equal(
        event.input,
        index === 0
          ? data
          : {
              ...data,
              revision: expectedRevision,
              provenance: {
                ...data.provenance,
                transformations: [
                  ...data.provenance.transformations,
                  {
                    name: "revision",
                    version: "1",
                    inputSourceIds: [data.sources[0].id],
                    options: { revision: index },
                    description: "Frozen revision delta",
                  },
                ],
              },
            },
        "revision delta",
      );
      equal(unwrap(core.exportSnapshot(event.prepared)), event.input, "replay prepared snapshot");
      equal(
        event.prepared.fingerprint,
        expectedFingerprint(event.input),
        "independent revision fingerprint",
      );
      equal(event.prepared.revision, expectedRevision, "prepared revision");
      const inventory = unwrap(core.allocationInventory(event.prepared));
      equal(
        inventory.canonicalOwner,
        options.ownership === "compact" ? "compact-token-store" : "rows",
        "replay ownership",
      );
      equal(inventory.construction, options.construction ?? "descriptor", "replay construction");
      for (const family of ["coordinates", "indexes", "adjacency", "selections"])
        equal(
          inventory.stores[family].backing,
          options.stores?.[family] ?? "ordinary",
          `replay ${family}`,
        );
      inputs.set(event.prepared, event.input);
      const preparation = {
        datasetId: event.prepared.datasetId,
        revision: expectedRevision,
        fingerprint: event.prepared.fingerprint,
        configurationVerified: true,
      };
      preparations.push(preparation);
      outputHash.update(JSON.stringify({ type: "prepare", ...preparation }));
    } else if (event.type === "selection") {
      selections.set(event.selection, region(inputs.get(event.prepared), event.request));
    } else if (event.type === "retained") {
      const expected = selections.get(event.selection);
      equal(event.value, expected, "retained compact revision after prepared disposal");
      equal(event.materialized, expected, "retained materialized revision");
      retainedSelectionsVerified++;
      outputHash.update(
        JSON.stringify({ type: "retained", value: event.value, materialized: event.materialized }),
      );
    } else {
      const { prepared, task, argument, value } = event,
        input = inputs.get(prepared);
      check(input, "output must belong to a replay preparation");
      if (task === "S") equal(value, oracleSummary(input), "replay summary");
      else if (task === "B") equal(value, oracleBlock(input, argument), "replay block");
      else if (task === "L") {
        equal(value.length, 2, "both viewports demanded");
        value.forEach((g, i) => {
          const expected = oracleSessionLayout(input, viewports[i], argument);
          const total = Math.max(
            ...["query", "subject"].map((side) =>
              expected.tracks
                .filter((t) => t.side === side)
                .reduce((n, t) => n + t.domain.end - t.domain.start, 0),
            ),
          );
          scale(g.scale, expected.scale, total, viewports[i].width - 32, "replay shared scale");
          geometryEqual({ ...g, scale: expected.scale }, expected);
        });
      } else {
        const expected = region(input, argument);
        equal(
          value,
          task === "Q" ? regionCounts(expected) : task === "I" ? inspection(expected) : expected,
          `replay ${task}`,
        );
      }
      outputHash.update(JSON.stringify({ task, revision: prepared.revision, argument, value }));
    }
  });
  return {
    name,
    timed: false,
    actions: receipt.actions,
    completedOutputs: receipt.completedOutputs,
    preparations,
    retainedSelectionsVerified,
    completeOutputSha256: outputHash.digest("hex"),
    independentOracle: true,
  };
}
