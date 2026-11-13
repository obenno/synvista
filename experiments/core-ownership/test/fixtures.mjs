// Independent literal S1 input. No production parser, schema or generator constructs it.
export function tiny() {
  return {
    schemaVersion: "0.1.0",
    datasetId: "literal",
    revision: "one",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "a", annotationSetId: "q", sequenceIds: ["chr"] },
      subject: { assemblyId: "a", annotationSetId: "s", sequenceIds: ["chr"] },
    },
    assemblies: [{ id: "a", accession: null }],
    sequences: [{ assemblyId: "a", id: "chr", length: null }],
    annotationSets: [
      { id: "q", assemblyId: "a", version: null },
      { id: "s", assemblyId: "a", version: "v1" },
    ],
    features: [
      {
        annotationSetId: "q",
        id: "z",
        sequence: { assemblyId: "a", sequenceId: "chr" },
        start: 8,
        end: 14,
        kind: "transcript",
        strand: "reverse",
      },
      {
        annotationSetId: "q",
        id: "a",
        sequence: { assemblyId: "a", sequenceId: "chr" },
        start: 0,
        end: 10,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "s",
        id: "a",
        sequence: { assemblyId: "a", sequenceId: "chr" },
        start: 20,
        end: 30,
        kind: "gene",
        strand: "unknown",
      },
      {
        annotationSetId: "s",
        id: "z",
        sequence: { assemblyId: "a", sequenceId: "chr" },
        start: 30,
        end: 40,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "q",
        id: "unmatched",
        sequence: { assemblyId: "a", sequenceId: "chr" },
        start: 1,
        end: 2,
        kind: "custom",
        strand: "unknown",
      },
    ],
    anchorPairs: [
      {
        id: "p2",
        query: { annotationSetId: "q", featureId: "z" },
        subject: { annotationSetId: "s", featureId: "z" },
      },
      {
        id: "p1",
        query: { annotationSetId: "q", featureId: "a" },
        subject: { annotationSetId: "s", featureId: "a" },
      },
      {
        id: "alt",
        query: { annotationSetId: "q", featureId: "a" },
        subject: { annotationSetId: "s", featureId: "z" },
      },
    ],
    observations: [
      {
        id: "o2",
        pairId: "p2",
        sourceId: "seed",
        sourceGroup: { sourceId: "seed", groupId: "g" },
        sourceRecord: "2",
        tags: ["seed"],
        scores: [{ raw: "9", definitionId: "score", numericValue: 9 }],
      },
      {
        id: "o1",
        pairId: "p1",
        sourceId: "seed",
        sourceGroup: { sourceId: "seed", groupId: "g" },
        sourceRecord: "1",
        tags: [],
        scores: [{ raw: "9L", definitionId: null, numericValue: null }],
      },
      {
        id: "extra",
        pairId: "p1",
        sourceId: "lift",
        sourceGroup: null,
        sourceRecord: null,
        tags: ["L"],
        scores: [{ raw: "7", definitionId: "score", numericValue: 7 }],
      },
      {
        id: "alternative",
        pairId: "alt",
        sourceId: "lift",
        sourceGroup: null,
        sourceRecord: "repeat",
        tags: [],
        scores: [],
      },
    ],
    blocks: [
      {
        id: "b",
        query: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 0, end: 10 },
        subject: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 20, end: 30 },
        orientation: "reverse",
        membershipCoverage: "partial",
        sourceIds: ["seed"],
        metrics: [{ name: "count", value: 2, description: "declared", sourceIds: ["seed"] }],
      },
      {
        id: "shared",
        query: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 0, end: 14 },
        subject: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 20, end: 40 },
        orientation: "unknown",
        membershipCoverage: "complete",
        sourceIds: ["seed", "lift"],
        metrics: [],
      },
    ],
    memberships: [
      { blockId: "b", pairId: "p1", observationIds: ["o1"] },
      { blockId: "b", pairId: "p2", observationIds: ["o2"] },
      { blockId: "shared", pairId: "p1", observationIds: ["extra", "o1"] },
    ],
    sources: [
      {
        id: "seed",
        kind: "synthetic",
        label: "literal",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
      {
        id: "lift",
        kind: "manual",
        label: "evidence",
        uri: null,
        sha256: null,
        producer: { name: "fixture", version: null },
      },
    ],
    sourceGroups: [{ sourceId: "seed", id: "g", rawHeader: "# group", ordinal: 1 }],
    sourceMappings: [
      {
        id: "map",
        sourceGroup: { sourceId: "seed", groupId: "g" },
        blockIds: ["b", "shared"],
        basis: {
          kind: "explicit",
          observationIds: ["o1", "o2"],
          description: "Hand-declared literal memberships",
        },
      },
    ],
    scoreDefinitions: [
      {
        id: "score",
        name: "explicit score",
        description: "not comparable to unknown",
        units: null,
        direction: "higher",
      },
    ],
    provenance: {
      sourceIds: ["seed", "lift"],
      transformations: [
        {
          name: "fixture",
          version: null,
          inputSourceIds: ["seed"],
          options: { nested: [null, true, { 10: "ten", 2: "two" }] },
          description: "Literal hand-authored S1 evidence",
        },
      ],
    },
  };
}

export const broad = {
  query: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 0, end: 14 },
  subject: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 20, end: 40 },
};

export function unwrap(result) {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}
