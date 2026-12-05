import assert from "node:assert/strict";
import test from "node:test";
import { unwrap } from "./fixtures.mjs";

test("deterministic full-schema profiles carry real evidence, provenance and diverse requests", async () => {
  const { generateDataset, generateRequests, inventory } =
    await import("../consumers/generate.mjs");
  const c = await import("../dist/index.js");
  for (const profile of ["balanced", "evidence-heavy"])
    for (const seed of [11, 23, 37, 51, 71]) {
      const data = generateDataset({ features: 200, profile, seed });
      assert.deepEqual(data, generateDataset({ features: 200, profile, seed }));
      const prepared = unwrap(c.prepareDataset(data));
      const counts = inventory(data);
      assert.equal(counts.features, 200);
      assert.equal(counts.anchorPairs, profile === "balanced" ? 100 : 300);
      assert.equal(counts.observations, profile === "balanced" ? 200 : 1200);
      assert.equal(counts.blocks, profile === "balanced" ? 2 : 4);
      assert.equal(counts.memberships, profile === "balanced" ? 120 : 400);
      assert.ok(
        counts.sourceGroups > 0 && counts.sourceMappings > 0 && counts.scoreDefinitions > 0,
      );
      const requests = generateRequests(data);
      assert.equal(new Set(requests.map((r) => JSON.stringify(r))).size, 120);
      assert.equal(requests.length, 120);
      for (const request of requests) assert.equal(c.selectRegions(prepared, request).ok, true);
    }
});
