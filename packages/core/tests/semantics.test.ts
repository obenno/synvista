import { expect, test } from "vitest";
import { prepareDataset, validateDataset, type SyntenyDataset } from "../src/index.js";
import { emptyDataset, evidenceDataset, mappedDataset } from "./datasets.js";

test("empty, block-only, outside/overlapping, conflicting observations and unassigned pairs remain canonical", () => {
  const blockOnly = evidenceDataset();
  blockOnly.features = [];
  blockOnly.anchorPairs = [];
  blockOnly.observations = [];
  blockOnly.memberships = [];
  blockOnly.blocks[0]!.membershipCoverage = "unavailable";
  const input = evidenceDataset();
  input.features[0]!.start = 10;
  input.features[0]!.end = 11; // boundary touching: outside, not invalid
  input.features.push({ ...input.features[0]!, id: "overlap", start: 9, end: 12 });
  input.anchorPairs.push({
    ...input.anchorPairs[0]!,
    id: "unassigned",
    query: { annotationSetId: "nq", featureId: "overlap" },
  });
  input.observations.push({
    ...input.observations[0]!,
    id: "different",
    scores: [{ raw: "7", definitionId: null, numericValue: null }],
  });
  input.blocks.push({ ...input.blocks[0]!, id: "shared" });
  input.memberships.push({ ...input.memberships[0]!, blockId: "shared" });
  input.sourceGroups.push({
    sourceId: "manual",
    id: "unmapped",
    rawHeader: "ambiguous",
    ordinal: 2,
  });
  input.observations.push({
    ...input.observations[0]!,
    id: "unmapped",
    sourceGroup: { sourceId: "manual", groupId: "unmapped" },
  });
  for (const dataset of [emptyDataset(), blockOnly, input]) {
    const result = validateDataset(dataset);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("valid fixture rejected");
    expect(result.value).toEqual(dataset);
  }
});

test("self-comparisons preserve distinct annotations, exact self-pairs and swapped ordered pairs", () => {
  const differentAnnotations = evidenceDataset();
  differentAnnotations.annotationSets[1]!.assemblyId = "aq";
  differentAnnotations.comparison.subject.assemblyId = "aq";
  differentAnnotations.features[1]!.sequence.assemblyId = "aq";
  differentAnnotations.blocks[0]!.subject.sequence.assemblyId = "aq";
  expect(validateDataset(differentAnnotations).ok).toBe(true);
  const sameAnnotation = evidenceDataset();
  sameAnnotation.comparison.subject = { ...sameAnnotation.comparison.query };
  sameAnnotation.features[1] = { ...sameAnnotation.features[0]!, id: "second", start: 0, end: 1 };
  sameAnnotation.blocks[0]!.subject = { ...sameAnnotation.blocks[0]!.query };
  sameAnnotation.anchorPairs = [
    {
      id: "self",
      query: { annotationSetId: "nq", featureId: "same" },
      subject: { annotationSetId: "nq", featureId: "same" },
    },
    {
      id: "a-b",
      query: { annotationSetId: "nq", featureId: "same" },
      subject: { annotationSetId: "nq", featureId: "second" },
    },
    {
      id: "b-a",
      query: { annotationSetId: "nq", featureId: "second" },
      subject: { annotationSetId: "nq", featureId: "same" },
    },
  ];
  sameAnnotation.observations = [];
  sameAnnotation.memberships = [];
  expect(validateDataset(sameAnnotation).ok).toBe(true);
});

test("scoped identifiers containing separators cannot collide and role sequence order stays supplied", () => {
  const input = emptyDataset();
  input.annotationSets.push(
    { id: "a|b", assemblyId: "aq", version: null },
    { id: "a", assemblyId: "aq", version: null },
  );
  input.features.push(
    {
      annotationSetId: "a|b",
      id: "c",
      sequence: { assemblyId: "aq", sequenceId: "chr1" },
      start: 0,
      end: 1,
      kind: "custom",
      strand: "unknown",
    },
    {
      annotationSetId: "a",
      id: "b|c",
      sequence: { assemblyId: "aq", sequenceId: "chr1" },
      start: Number.MAX_SAFE_INTEGER - 1,
      end: Number.MAX_SAFE_INTEGER,
      kind: "custom",
      strand: "unknown",
    },
  );
  input.sequences.push({ assemblyId: "aq", id: "chr0", length: null });
  input.comparison.query.sequenceIds = ["chr1", "chr0"];
  const result = validateDataset(input);
  if (!result.ok) throw new Error("scoped identities collided");
  expect(result.value.comparison.query.sequenceIds).toEqual(["chr1", "chr0"]);
  expect(result.value.features[1]!.end).toBe(9007199254740991);
});

const duplicates = [
  "assemblies",
  "annotationSets",
  "features",
  "anchorPairs",
  "observations",
  "blocks",
  "sources",
  "sourceGroups",
  "sourceMappings",
  "scoreDefinitions",
] as const;
test.each(duplicates)("%s duplicate IDs identify the later row in its namespace", (collection) => {
  const input = mappedDataset();
  input.scoreDefinitions = [
    { id: "score", name: "score", description: "explicit", units: null, direction: "unspecified" },
  ];
  const rows = input[collection];
  rows.push(rows[0]! as never);
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "duplicate-id", path: [collection, rows.length - 1, "id"] }),
  );
});

type InvalidCase = [string, (d: SyntenyDataset) => void, (string | number)[]];
const references: InvalidCase[] = [
  [
    "annotation assembly",
    (d) => {
      d.annotationSets[0]!.assemblyId = "absent";
    },
    ["annotationSets", 0, "assemblyId"],
  ],
  [
    "role assembly",
    (d) => {
      d.comparison.query.assemblyId = "absent";
    },
    ["comparison", "query", "assemblyId"],
  ],
  [
    "role annotation",
    (d) => {
      d.comparison.query.annotationSetId = "absent";
    },
    ["comparison", "query", "annotationSetId"],
  ],
  [
    "role sequence",
    (d) => {
      d.comparison.query.sequenceIds = ["absent"];
    },
    ["comparison", "query", "sequenceIds", 0],
  ],
  [
    "feature annotation",
    (d) => {
      d.features[0]!.annotationSetId = "absent";
    },
    ["features", 0, "annotationSetId"],
  ],
  [
    "feature sequence",
    (d) => {
      d.features[0]!.sequence.sequenceId = "absent";
    },
    ["features", 0, "sequence"],
  ],
  [
    "pair query feature",
    (d) => {
      d.anchorPairs[0]!.query.featureId = "absent";
    },
    ["anchorPairs", 0, "query"],
  ],
  [
    "pair subject feature",
    (d) => {
      d.anchorPairs[0]!.subject.featureId = "absent";
    },
    ["anchorPairs", 0, "subject"],
  ],
  [
    "observation pair",
    (d) => {
      d.observations[0]!.pairId = "absent";
    },
    ["observations", 0, "pairId"],
  ],
  [
    "observation source",
    (d) => {
      d.observations[0]!.sourceId = "absent";
    },
    ["observations", 0, "sourceId"],
  ],
  [
    "observation group",
    (d) => {
      d.observations[0]!.sourceGroup!.groupId = "absent";
    },
    ["observations", 0, "sourceGroup"],
  ],
  [
    "score definition",
    (d) => {
      d.observations[0]!.scores[0]!.definitionId = "absent";
    },
    ["observations", 0, "scores", 0, "definitionId"],
  ],
  [
    "block query sequence",
    (d) => {
      d.blocks[0]!.query.sequence.sequenceId = "absent";
    },
    ["blocks", 0, "query", "sequence"],
  ],
  [
    "block subject sequence",
    (d) => {
      d.blocks[0]!.subject.sequence.sequenceId = "absent";
    },
    ["blocks", 0, "subject", "sequence"],
  ],
  [
    "block source",
    (d) => {
      d.blocks[0]!.sourceIds = ["absent"];
    },
    ["blocks", 0, "sourceIds", 0],
  ],
  [
    "membership block",
    (d) => {
      d.memberships[0]!.blockId = "absent";
    },
    ["memberships", 0, "blockId"],
  ],
  [
    "membership pair",
    (d) => {
      d.memberships[0]!.pairId = "absent";
    },
    ["memberships", 0, "pairId"],
  ],
  [
    "membership observation",
    (d) => {
      d.memberships[0]!.observationIds = ["absent"];
    },
    ["memberships", 0, "observationIds", 0],
  ],
  [
    "group source",
    (d) => {
      d.sourceGroups[0]!.sourceId = "absent";
    },
    ["sourceGroups", 0, "sourceId"],
  ],
  [
    "mapping group",
    (d) => {
      d.sourceMappings[0]!.sourceGroup.groupId = "absent";
    },
    ["sourceMappings", 0, "sourceGroup"],
  ],
  [
    "mapping block",
    (d) => {
      d.sourceMappings[0]!.blockIds = ["absent"];
    },
    ["sourceMappings", 0, "blockIds", 0],
  ],
  [
    "mapping observation",
    (d) => {
      d.sourceMappings[0]!.basis.observationIds = ["absent"];
    },
    ["sourceMappings", 0, "basis", "observationIds", 0],
  ],
];
test.each(references)("unresolved %s has an exact reference path", (_name, mutate, path) => {
  const input = mappedDataset();
  mutate(input);
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "unresolved-reference", path }),
  );
});

const roles: InvalidCase[] = [
  [
    "role annotation assembly",
    (d) => {
      d.comparison.query.annotationSetId = "ns";
    },
    ["comparison", "query", "annotationSetId"],
  ],
  [
    "feature annotation assembly",
    (d) => {
      d.features[0]!.sequence.assemblyId = "as";
    },
    ["features", 0, "sequence", "assemblyId"],
  ],
  [
    "feature missing from role order",
    (d) => {
      d.comparison.query.sequenceIds = [];
    },
    ["features", 0, "sequence"],
  ],
  [
    "query block role",
    (d) => {
      d.blocks[0]!.query.sequence.assemblyId = "as";
    },
    ["blocks", 0, "query", "sequence"],
  ],
  [
    "subject block role",
    (d) => {
      d.blocks[0]!.subject.sequence.assemblyId = "aq";
    },
    ["blocks", 0, "subject", "sequence"],
  ],
  [
    "query pair role",
    (d) => {
      d.anchorPairs[0]!.query = { annotationSetId: "ns", featureId: "same" };
    },
    ["anchorPairs", 0, "query", "annotationSetId"],
  ],
  [
    "subject pair role",
    (d) => {
      d.anchorPairs[0]!.subject = { annotationSetId: "nq", featureId: "same" };
    },
    ["anchorPairs", 0, "subject", "annotationSetId"],
  ],
];
test.each(roles)("inconsistent %s fails, not auto-repaired", (_name, mutate, path) => {
  const input = mappedDataset();
  mutate(input);
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "role-mismatch", path }),
  );
});

test("a registered sequence listed only by the other role cannot host a role's feature or block", () => {
  const input = evidenceDataset();
  input.sequences.push(
    { assemblyId: "aq", id: "chr2", length: null },
    { assemblyId: "as", id: "chr2", length: null },
  );
  input.comparison.query.sequenceIds.unshift("chr2");
  const sequence = { assemblyId: "as", sequenceId: "chr2" };
  input.features[1]!.sequence = sequence;
  input.blocks[0]!.subject.sequence = sequence;
  expect(validateDataset(input)).toMatchObject({
    ok: false,
    diagnostics: [
      { code: "role-mismatch", path: ["features", 1, "sequence"] },
      { code: "role-mismatch", path: ["blocks", 0, "subject", "sequence"] },
    ],
  });
  input.comparison.subject.sequenceIds.push("chr2");
  const result = validateDataset(input);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  expect(result.value.comparison.query.sequenceIds).toEqual(["chr2", "chr1"]);
  expect(result.value.comparison.subject.sequenceIds).toEqual(["chr1", "chr2"]);
});

test.each(["query", "subject"] as const)(
  "membership endpoints must use the block's %s sequence, but need not fit its bounds",
  (side) => {
    const input = evidenceDataset();
    const role = input.comparison[side];
    input.sequences.push({ assemblyId: role.assemblyId, id: "other", length: null });
    role.sequenceIds.push("other");
    input.blocks[0]![side].sequence.sequenceId = "other";
    const result = validateDataset(input);
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "invalid-membership", path: ["memberships", 0, "pairId"] }),
    );
  },
);

test("memberships are unique by (block,pair), not observation citation list", () => {
  const input = evidenceDataset();
  input.memberships.push({ ...input.memberships[0]! });
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "duplicate-id", path: ["memberships", 1, "pairId"] }),
  );
});

test.each(["complete", "partial"] as const)(
  "%s coverage permits zero declared members without inventing evidence",
  (coverage) => {
    const input = evidenceDataset();
    input.memberships = [];
    input.blocks[0]!.membershipCoverage = coverage;
    const result = validateDataset(input);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("valid empty account rejected");
    expect(result.value.memberships).toEqual([]);
  },
);

test("observation group source must agree, even when both sources and groups resolve", () => {
  const input = mappedDataset();
  input.observations[0]!.sourceGroup = { sourceId: "lifted", groupId: "g" };
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-membership",
      path: ["observations", 0, "sourceGroup", "sourceId"],
    }),
  );
});

test("an explicit mapping may cite consistent ungrouped evidence from the same source", () => {
  const input = mappedDataset();
  input.observations.push({ ...input.observations[0]!, id: "ungrouped", sourceGroup: null });
  input.sourceMappings[0]!.basis.observationIds.push("ungrouped");
  const result = validateDataset(input);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  expect(result.value.sourceMappings[0]!.basis.observationIds).toEqual(["o", "ungrouped"]);
});

test.each([
  ["explicit", 0, "manual", 0],
  ["shared-pairs", 1, "lifted", 1],
] as const)(
  "%s mapping evidence from the mapped source cannot cite a different group",
  (_kind, index, sourceId, citation) => {
    const input = mappedDataset();
    input.sourceGroups.push({ sourceId, id: "other", rawHeader: null, ordinal: null });
    input.sourceMappings[index]!.sourceGroup.groupId = "other";
    const result = validateDataset(input);
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "invalid-mapping",
        path: ["sourceMappings", index, "basis", "observationIds", citation],
      }),
    );
  },
);

test("shared-pairs proof cannot combine unrelated pairs from its two sources", () => {
  const input = mappedDataset();
  input.features.push({ ...input.features[0]!, id: "other" });
  input.anchorPairs.push({
    ...input.anchorPairs[0]!,
    id: "other",
    query: { annotationSetId: "nq", featureId: "other" },
  });
  input.observations[1]!.pairId = "other";
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-mapping",
      path: ["sourceMappings", 1, "basis", "observationIds"],
    }),
  );
});

test("a shared-pairs mapping must name its derivation rule without rewriting the description", () => {
  const input = mappedDataset();
  const { basis } = input.sourceMappings[1]!;
  basis.description = " \t\n ";
  expect(validateDataset(input)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalid-mapping", path: ["sourceMappings", 1, "basis", "description"] }],
  });
  basis.description = "  Qualified shared-pair correspondence v1.\n";
  const result = validateDataset(input);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  expect(result.value.sourceMappings[1]!.basis.description).toBe(
    "  Qualified shared-pair correspondence v1.\n",
  );
});

test("an explicit mapping without citations must document its basis", () => {
  const input = mappedDataset();
  const { basis } = input.sourceMappings[0]!;
  basis.description = " \t\n ";
  expect(validateDataset(input).ok).toBe(true); // The observation still supports this mapping.

  basis.observationIds = [];
  expect(validateDataset(input)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalid-mapping", path: ["sourceMappings", 0, "basis", "description"] }],
  });

  basis.description = "  Manual declaration from original source.\n";
  const result = validateDataset(input);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  expect(result.value.sourceMappings[0]!.basis).toEqual(basis);
});

test("a mapping does not invent pair membership, even with valid shared evidence", () => {
  const input = mappedDataset();
  input.memberships = [];
  const result = validateDataset(input);
  if (!result.ok) throw new Error("declared correspondence rejected");
  expect(result.value.memberships).toEqual([]);
  expect(result.value.observations).toHaveLength(2);
});

function splitMappingDataset() {
  const input = mappedDataset();
  input.memberships = [];
  input.sequences.push({ assemblyId: "aq", id: "chr2", length: null });
  input.comparison.query.sequenceIds.push("chr2");
  const block = input.blocks[0]!;
  input.blocks.push({
    ...block,
    id: "split",
    query: { ...block.query, sequence: { assemblyId: "aq", sequenceId: "chr2" } },
  });
  return input;
}

test.each([
  { blockIds: ["split"], invalidTarget: 0 },
  { blockIds: ["b", "split"], invalidTarget: 1 },
])("shared-pairs targets $blockIds reject a block with no sequence witness", (example) => {
  const input = splitMappingDataset();
  input.sourceMappings[1]!.blockIds = example.blockIds;
  input.sources.push({ ...input.sources[0]!, id: "external" });
  input.sourceGroups.push({ ...input.sourceGroups[0]!, sourceId: "external" });
  input.sourceMappings.push({
    id: "external-split",
    sourceGroup: { sourceId: "external", groupId: "g" },
    blockIds: ["split"],
    basis: { kind: "explicit", observationIds: [], description: "Independent provenance." },
  });
  expect(prepareDataset(input)).toMatchObject({
    ok: false,
    diagnostics: [
      {
        code: "invalid-mapping",
        path: ["sourceMappings", 1, "blockIds", example.invalidTarget],
        record: { id: "lift" },
      },
    ],
  });
});

function addSeedObservationOnSplit(input: SyntenyDataset) {
  input.features.push({
    ...input.features[0]!,
    id: "other-feature",
    sequence: { assemblyId: "aq", sequenceId: "chr2" },
    start: 20,
    end: 21,
  });
  input.anchorPairs.push({
    ...input.anchorPairs[0]!,
    id: "other-pair",
    query: { annotationSetId: "nq", featureId: "other-feature" },
  });
  input.observations.push({ ...input.observations[0]!, id: "seed-split", pairId: "other-pair" });
}

test("shared pairs can witness separate targets and need not be within their bounds or membership", () => {
  const input = splitMappingDataset();
  input.features[0]!.start = 10;
  input.features[0]!.end = 11;
  addSeedObservationOnSplit(input);
  input.observations.push({ ...input.observations[1]!, id: "lifted-split", pairId: "other-pair" });
  const lifted = input.sourceMappings[1]!;
  lifted.blockIds.push("split");
  lifted.basis.observationIds.push("seed-split", "lifted-split");
  const result = validateDataset(input);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  expect(result.value.sourceMappings[1]).toEqual(lifted);
  expect(result.value.memberships).toEqual([]);
});

test.each([false, true])(
  "a cited remote group's explicit mapping supports its split partition (filtered: %s)",
  (filtered) => {
    const input = splitMappingDataset();
    addSeedObservationOnSplit(input);
    const [seed, lifted] = input.sourceMappings;
    seed!.basis.observationIds.push("seed-split");
    for (const mapping of [seed!, lifted!])
      mapping.blockIds = filtered ? ["split"] : ["b", "split"];
    if (filtered) input.blocks.shift();
    input.sourceMappings.reverse(); // The explicitly recorded connection may appear later.

    const result = validateDataset(input);
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    expect(result.value.sourceMappings).toEqual([lifted, seed]);
    expect(result.value.memberships).toEqual([]);
  },
);

test.each<InvalidCase>([
  [
    "metric sources",
    (d) => {
      d.blocks[0]!.metrics = [
        { name: "m", value: 1, description: "m", sourceIds: ["manual", "manual"] },
      ];
    },
    ["blocks", 0, "metrics", 0, "sourceIds", 1],
  ],
  [
    "mapping observations",
    (d) => {
      d.sourceMappings[0]!.basis.observationIds = ["o", "o"];
    },
    ["sourceMappings", 0, "basis", "observationIds", 1],
  ],
  [
    "transformation inputs",
    (d) => {
      d.provenance.transformations = [
        {
          name: "x",
          version: null,
          inputSourceIds: ["manual", "manual"],
          options: {},
          description: "x",
        },
      ];
    },
    ["provenance", "transformations", 0, "inputSourceIds", 1],
  ],
])("%s reference arrays require uniqueness", (_name, mutate, path) => {
  const input = mappedDataset();
  mutate(input);
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "duplicate-id", path }),
  );
});

test("roles may have empty sequence lists when no feature or block refers to them", () => {
  const input = emptyDataset();
  input.comparison.query.sequenceIds = [];
  input.comparison.subject.sequenceIds = [];
  input.sequences = [];
  const result = validateDataset(input);
  if (!result.ok) throw new Error("valid empty role rejected");
  expect(result.value.features).toEqual([]);
  expect(result.value.comparison.query.sequenceIds).toEqual([]);
});

test.each([
  ["contained", 1, 9],
  ["overlapping", 9, 11],
  ["outside-touching", 10, 11],
  ["outside-distant", 20, 21],
] as const)(
  "declared %s endpoints remain valid independently on both block sides",
  (_relation, start, end) => {
    const input = evidenceDataset();
    input.features[0]!.start = start;
    input.features[0]!.end = end;
    input.features[1]!.start = 100 + start;
    input.features[1]!.end = 100 + end;
    const result = validateDataset(input);
    if (!result.ok) throw new Error("valid supporting member rejected");
    expect(result.value.blocks[0]!.query).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "chr1" },
      start: 0,
      end: 10,
    });
    expect(result.value.blocks[0]!.subject).toEqual({
      sequence: { assemblyId: "as", sequenceId: "chr1" },
      start: 100,
      end: 110,
    });
    expect(result.value.memberships).toEqual([
      { blockId: "b", pairId: "p", observationIds: ["o"] },
    ]);
  },
);

test("one-to-many pairs, equal scores and repeated physical observations are not reduced", () => {
  const input = evidenceDataset();
  input.features.push({ ...input.features[1]!, id: "alternative" });
  input.anchorPairs.push({
    ...input.anchorPairs[0]!,
    id: "alternative",
    subject: { annotationSetId: "ns", featureId: "alternative" },
  });
  input.observations.push(
    { ...input.observations[0]!, id: "repeat", sourceRecord: "row 2" },
    { ...input.observations[0]!, id: "alternative", pairId: "alternative" },
  );
  const result = validateDataset(input);
  if (!result.ok) throw new Error("valid alternatives rejected");
  expect(result.value.anchorPairs.map((p) => p.id)).toEqual(["p", "alternative"]);
  expect(result.value.observations.map((o) => o.id)).toEqual(["o", "repeat", "alternative"]);
});

test.each<InvalidCase>([
  [
    "feature",
    (d) => {
      d.features[0]!.start = 10;
      d.features[0]!.end = 9;
    },
    ["features", 0, "end"],
  ],
  [
    "reverse query block",
    (d) => {
      d.blocks[0]!.orientation = "reverse";
      d.blocks[0]!.query.start = 10;
      d.blocks[0]!.query.end = 0;
    },
    ["blocks", 0, "query", "end"],
  ],
  [
    "zero subject block",
    (d) => {
      d.blocks[0]!.subject.end = d.blocks[0]!.subject.start;
    },
    ["blocks", 0, "subject", "end"],
  ],
])("%s invalid half-open bounds identify the end field", (_name, mutate, path) => {
  const input = evidenceDataset();
  mutate(input);
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid-interval", path }),
  );
});
