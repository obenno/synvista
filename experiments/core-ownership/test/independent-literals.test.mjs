import assert from "node:assert/strict";
import test from "node:test";
import { tiny, unwrap } from "./fixtures.mjs";

// F from context/oracle-plan.md, independent of candidate implementation/indexes.
function crossBlock() {
  const d = tiny();
  d.datasetId = "example";
  d.revision = "r1";
  const rows = [
    ["q", "u", 2, 3],
    ["s", "v", 101, 102],
    ["q", "over", 9, 12],
    ["s", "over", 109, 112],
    ["q", "same", -0, 10],
    ["s", "same", 100, 110],
    ["q", "touch", 10, 11],
    ["s", "touch", 110, 111],
    ["q", "far", 20, 21],
    ["s", "far", 130, 131],
    ["s", "alt", 104, 108],
  ];
  d.features = rows.map(([annotationSetId, id, start, end]) => ({
    annotationSetId,
    id,
    start,
    end,
    sequence: { assemblyId: "a", sequenceId: "chr" },
    kind: "gene",
    strand: "unknown",
  }));
  d.anchorPairs = [
    ["pAlt", "same", "alt"],
    ["pOutside", "far", "far"],
    ["pContained", "same", "same"],
    ["pTouch", "touch", "touch"],
    ["pOverlap", "over", "over"],
  ].map(([id, q, s]) => ({
    id,
    query: { annotationSetId: "q", featureId: q },
    subject: { annotationSetId: "s", featureId: s },
  }));
  d.observations = [
    ["oAlt", "pAlt"],
    ["oContained", "pContained"],
    ["oOutside", "pOutside"],
    ["oExtra", "pContained"],
    ["oOverlap", "pOverlap"],
    ["oRepeat", "pContained"],
    ["oTouch", "pTouch"],
  ].map(([id, pairId], i) => ({
    id,
    pairId,
    sourceId: "seed",
    sourceGroup: null,
    sourceRecord: String(i),
    tags: [],
    scores: [{ raw: i % 2 ? "9L" : "7", definitionId: null, numericValue: null }],
  }));
  d.blocks = [
    {
      ...d.blocks[0],
      id: "b",
      query: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 0, end: 10 },
      subject: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 100, end: 110 },
      orientation: "unknown",
      membershipCoverage: "partial",
    },
    {
      ...d.blocks[1],
      id: "b2",
      query: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 20, end: 30 },
      subject: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 130, end: 140 },
      orientation: "reverse",
      membershipCoverage: "complete",
    },
  ];
  d.memberships = [
    ["b", "pOutside", ["oOutside"]],
    ["b2", "pContained", ["oContained"]],
    ["b", "pOverlap", ["oOverlap"]],
    ["b", "pContained", ["oRepeat", "oContained"]],
    ["b", "pTouch", ["oTouch"]],
  ].map(([blockId, pairId, observationIds]) => ({ blockId, pairId, observationIds }));
  d.sourceMappings = [];
  return d;
}

test("independent F literal distinguishes declared/shared/outside evidence from regional alternatives", async () => {
  const c = await import("../dist/index.js"),
    data = crossBlock();
  for (const ownership of ["rows", "compact"]) {
    const p = unwrap(c.prepareDataset(data, { ownership })),
      b = unwrap(c.selectBlock(p, "b"));
    assert.deepEqual(
      b.memberships.map((m) => m.pairId),
      ["pOutside", "pOverlap", "pContained", "pTouch"],
    );
    assert.deepEqual(
      b.pairs.map((r) => r.id),
      ["pOutside", "pContained", "pTouch", "pOverlap"],
    );
    assert.deepEqual(
      b.observations.map((r) => r.id),
      ["oContained", "oOutside", "oOverlap", "oRepeat", "oTouch"],
    );
    assert.deepEqual(
      b.queryFeatures.map((r) => r.id),
      ["same", "over", "touch", "far"],
    );
    assert.deepEqual(
      b.relations.map((r) => [r.query, r.subject]),
      [
        ["outside", "outside"],
        ["overlapping", "overlapping"],
        ["contained", "contained"],
        ["outside", "outside"],
      ],
    );
    const expected = [
      [
        "contained",
        "contained",
        ["same", "u"],
        ["same", "v", "alt"],
        ["pAlt", "pContained"],
        ["oAlt", "oContained", "oExtra", "oRepeat"],
      ],
      [
        "overlap",
        "contained",
        ["same", "u", "over"],
        ["same", "v", "alt"],
        ["pAlt", "pContained"],
        ["oAlt", "oContained", "oExtra", "oRepeat"],
      ],
      [
        "contained",
        "overlap",
        ["same", "u"],
        ["same", "v", "alt", "over"],
        ["pAlt", "pContained"],
        ["oAlt", "oContained", "oExtra", "oRepeat"],
      ],
      [
        "overlap",
        "overlap",
        ["same", "u", "over"],
        ["same", "v", "alt", "over"],
        ["pAlt", "pContained", "pOverlap"],
        ["oAlt", "oContained", "oExtra", "oOverlap", "oRepeat"],
      ],
    ];
    for (const [queryMode, subjectMode, q, s, pairs, obs] of expected) {
      const r = unwrap(
        c.selectRegions(p, {
          query: data.blocks[0].query,
          subject: data.blocks[0].subject,
          queryMode,
          subjectMode,
        }),
      );
      assert.deepEqual(
        r.queryFeatures.map((f) => f.id),
        q,
      );
      assert.deepEqual(
        r.subjectFeatures.map((f) => f.id),
        s,
      );
      assert.deepEqual(
        r.pairs.map((f) => f.id),
        pairs,
      );
      assert.deepEqual(
        r.observations.map((f) => f.id),
        obs,
      );
      assert.equal(Object.is(r.queryFeatures[0].start, -0), true);
    }
    const summary = unwrap(c.summarizeDataset(p));
    assert.deepEqual(summary.query[0].dataExtent, { start: -0, end: 30 });
    assert.deepEqual(summary.subject[0].dataExtent, { start: 100, end: 140 });
  }
});
