import test from "node:test";
import assert from "node:assert/strict";
import * as core from "../dist/index.js";
import { tiny } from "./fixtures.mjs";
import { qualifyRepresentative } from "../consumers/representative.mjs";

test("representative consumer checks independently recorded relations and detects stale conversion evidence", () => {
  const data = tiny();
  const report = {
    endpointRelations: [
      { blockId: "b", pairId: "p1", query: "contained", subject: "contained" },
      { blockId: "b", pairId: "p2", query: "overlapping", subject: "outside" },
      { blockId: "shared", pairId: "p1", query: "contained", subject: "contained" },
    ],
    referenceComparison: { regional: [], macro: [], halfOpenWidths: [] },
  };
  for (const options of [{}, { ownership: "compact" }]) {
    const result = qualifyRepresentative(core, data, report, options);
    assert.equal(result.ok, true);
    assert.equal(result.checkedBlocks, 2);
    assert.equal(result.checkedRelations, 3);
  }
  report.endpointRelations[1].query = "contained";
  assert.throws(() => qualifyRepresentative(core, data, report), /recorded block relations/);
});
