import { expect, test } from "vitest";
import { validateDataset } from "../src/index.js";
import { emptyDataset, evidenceDataset, mappedDataset } from "./datasets.js";

test("an empty canonical envelope becomes a detached deeply frozen snapshot", () => {
  const input = emptyDataset();
  const result = validateDataset(input);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("valid envelope rejected");
  expect(result.value).toEqual(input);
  expect(result.diagnostics).toEqual([]);
  expect(result.value).not.toBe(input);
  expect(Object.isFrozen(result.value.comparison.query.sequenceIds)).toBe(true);
  input.comparison.query.sequenceIds.push("caller-only");
  expect(result.value.comparison.query.sequenceIds).toEqual(["chr1"]);
});

test("unknown schema versions fail before any reference interpretation", () => {
  const input = { ...emptyDataset(), schemaVersion: "future", assemblies: [] };
  expect(validateDataset(input)).toEqual({
    ok: false,
    diagnostics: [
      {
        code: "unsupported-schema",
        severity: "error",
        path: ["schemaVersion"],
        message: "Supported schemaVersion is 0.1.0.",
      },
    ],
  });
});

test("non-JSON accessors are rejected at their precise path without executing them", () => {
  const input = emptyDataset();
  let calls = 0;
  Object.defineProperty(input.sources[0], "label", {
    enumerable: true,
    get() {
      calls++;
      return "lost getter";
    },
  });
  const result = validateDataset(input);
  expect(calls).toBe(0);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-shape",
      path: ["sources", 0, "label"],
      record: { collection: "sources", index: 0, id: "manual" },
    }),
  );
});

test("duplicate scoped records identify the later row, without discarding either input row", () => {
  const input = emptyDataset();
  input.sequences.push({ assemblyId: "aq", id: "chr1", length: 50 });
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "duplicate-id",
      path: ["sequences", 2, "id"],
      record: { collection: "sequences", index: 2, id: "chr1" },
    }),
  );
  expect(input.sequences).toHaveLength(3);
});

test("unused sequence registry rows must still resolve their assembly", () => {
  const input = emptyDataset();
  input.sequences.push({ assemblyId: "missing", id: "unused", length: null });
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "unresolved-reference",
      path: ["sequences", 2, "assemblyId"],
      record: { collection: "sequences", index: 2, id: "unused" },
    }),
  );
});

test("positive half-open bounds are checked independently from known full lengths", () => {
  const input = evidenceDataset();
  input.features[0]!.end = 0;
  input.sequences[1]!.length = 105;
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid-interval", path: ["features", 0, "end"] }),
  );
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "out-of-bounds", path: ["features", 1, "end"] }),
  );
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "out-of-bounds", path: ["blocks", 0, "subject", "end"] }),
  );
});

test("distinct pair IDs cannot duplicate the same ordered fully qualified endpoints", () => {
  const input = evidenceDataset();
  input.anchorPairs.push({ ...input.anchorPairs[0]!, id: "copy" });
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "duplicate-pair",
      path: ["anchorPairs", 1],
      record: { collection: "anchorPairs", index: 1, id: "copy" },
    }),
  );
});

test("numeric score interpretations require a known definition; raw text stays uninterpreted", () => {
  const input = evidenceDataset();
  input.observations[0]!.scores[0]!.numericValue = 9;
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-score",
      path: ["observations", 0, "scores", 0, "definitionId"],
    }),
  );
  input.scoreDefinitions.push({
    id: "alignment",
    name: "Alignment",
    description: "Supplied score",
    units: null,
    direction: "higher",
  });
  input.observations[0]!.scores[0]!.definitionId = "alignment";
  expect(validateDataset(input).ok).toBe(true);
});

test("source references resolve even in metrics, transformations and dataset provenance", () => {
  const input = evidenceDataset();
  input.blocks[0]!.metrics.push({
    name: "count",
    value: 1,
    description: "Declared",
    sourceIds: ["absent"],
  });
  input.provenance.sourceIds = ["absent"];
  input.provenance.transformations.push({
    name: "manual",
    version: null,
    inputSourceIds: ["absent"],
    options: {},
    description: "Hand supplied",
  });
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  for (const path of [
    ["blocks", 0, "metrics", 0, "sourceIds", 0],
    ["provenance", "sourceIds", 0],
    ["provenance", "transformations", 0, "inputSourceIds", 0],
  ]) {
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "unresolved-reference", path }),
    );
  }
});

test("declared membership rejects unavailable coverage and observations of another pair", () => {
  const input = evidenceDataset();
  input.blocks[0]!.membershipCoverage = "unavailable";
  input.observations[0]!.pairId = "other";
  input.features.push({ ...input.features[0]!, id: "other" });
  input.anchorPairs.push({
    ...input.anchorPairs[0]!,
    id: "other",
    query: { annotationSetId: "nq", featureId: "other" },
  });
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid-membership", path: ["memberships", 0, "blockId"] }),
  );
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-membership",
      path: ["memberships", 0, "observationIds", 0],
    }),
  );
});

test("grouped support requires an explicit mapping to that block, not matching ordinals", () => {
  const input = evidenceDataset();
  input.sourceGroups = [{ sourceId: "manual", id: "g", rawHeader: null, ordinal: 1 }];
  input.observations[0]!.sourceGroup = { sourceId: "manual", groupId: "g" };
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-membership",
      path: ["memberships", 0, "observationIds", 0],
    }),
  );
  input.sourceMappings = [
    {
      id: "m",
      sourceGroup: { sourceId: "manual", groupId: "g" },
      blockIds: ["b"],
      basis: {
        kind: "explicit",
        observationIds: [],
        description: "Manual declaration from original source.",
      },
    },
  ];
  expect(validateDataset(input).ok).toBe(true);
});

test("shared-pairs mapping needs the same pair on both distinct source sides", () => {
  const input = mappedDataset();
  input.sourceMappings[1]!.basis.observationIds = ["lifted-o"];
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-mapping",
      path: ["sourceMappings", 1, "basis", "observationIds"],
    }),
  );
  input.sourceMappings[1]!.basis.observationIds = ["o", "lifted-o"];
  expect(validateDataset(input).ok).toBe(true);
});

test("ID-reference arrays reject repeated citations instead of silently deduplicating", () => {
  const input = mappedDataset();
  input.comparison.query.sequenceIds.push("chr1");
  input.blocks[0]!.sourceIds.push("manual");
  input.memberships[0]!.observationIds.push("o");
  input.sourceMappings[0]!.blockIds.push("b");
  input.provenance.sourceIds.push("manual");
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  for (const path of [
    ["comparison", "query", "sequenceIds", 1],
    ["blocks", 0, "sourceIds", 2],
    ["memberships", 0, "observationIds", 2],
    ["sourceMappings", 0, "blockIds", 1],
    ["provenance", "sourceIds", 1],
  ]) {
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "duplicate-id", path }),
    );
  }
});

test("strict structural diagnostics identify the exact unexpected row field", () => {
  const input = evidenceDataset();
  Object.assign(input.features[0]!, { invented: true });
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-shape",
      path: ["features", 0, "invented"],
      record: { collection: "features", index: 0, id: "same" },
    }),
  );
});
