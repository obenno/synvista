import type { SyntenyDataset } from "../src/index.js";

/** Hand-authored S1 envelope. No production parser/generator builds expectations. */
export function emptyDataset(): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: "example",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "nq", sequenceIds: ["chr1"] },
      subject: { assemblyId: "as", annotationSetId: "ns", sequenceIds: ["chr1"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "chr1", length: null },
      { assemblyId: "as", id: "chr1", length: null },
    ],
    annotationSets: [
      { id: "nq", assemblyId: "aq", version: null },
      { id: "ns", assemblyId: "as", version: null },
    ],
    features: [],
    anchorPairs: [],
    observations: [],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "manual",
        kind: "manual",
        label: "Hand supplied",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["manual"], transformations: [] },
  };
}

export function evidenceDataset(): SyntenyDataset {
  const data = emptyDataset();
  data.features = [
    {
      annotationSetId: "nq",
      id: "same",
      sequence: { assemblyId: "aq", sequenceId: "chr1" },
      start: 0,
      end: 10,
      kind: "transcript",
      strand: "forward",
    },
    {
      annotationSetId: "ns",
      id: "same",
      sequence: { assemblyId: "as", sequenceId: "chr1" },
      start: 100,
      end: 110,
      kind: "gene",
      strand: "unknown",
    },
  ];
  data.anchorPairs = [
    {
      id: "p",
      query: { annotationSetId: "nq", featureId: "same" },
      subject: { annotationSetId: "ns", featureId: "same" },
    },
  ];
  data.observations = [
    {
      id: "o",
      pairId: "p",
      sourceId: "manual",
      sourceGroup: null,
      sourceRecord: "row 1",
      tags: ["L"],
      scores: [{ raw: "9L", numericValue: null, definitionId: null }],
    },
  ];
  data.blocks = [
    {
      id: "b",
      query: { sequence: { assemblyId: "aq", sequenceId: "chr1" }, start: 0, end: 10 },
      subject: { sequence: { assemblyId: "as", sequenceId: "chr1" }, start: 100, end: 110 },
      orientation: "unknown",
      membershipCoverage: "partial",
      sourceIds: ["manual"],
      metrics: [],
    },
  ];
  data.memberships = [{ blockId: "b", pairId: "p", observationIds: ["o"] }];
  return data;
}

export function mappedDataset(): SyntenyDataset {
  const data = evidenceDataset();
  data.sources.push({ ...data.sources[0]!, id: "lifted", kind: "file" });
  data.sourceGroups = [
    { sourceId: "manual", id: "g", rawHeader: null, ordinal: 1 },
    { sourceId: "lifted", id: "g", rawHeader: null, ordinal: 1 },
  ];
  data.observations[0]!.sourceGroup = { sourceId: "manual", groupId: "g" };
  data.observations.push({
    ...data.observations[0]!,
    id: "lifted-o",
    sourceId: "lifted",
    sourceGroup: { sourceId: "lifted", groupId: "g" },
  });
  data.sourceMappings = [
    {
      id: "seed",
      sourceGroup: { sourceId: "manual", groupId: "g" },
      blockIds: ["b"],
      basis: { kind: "explicit", observationIds: ["o"], description: "Seed sequence partition." },
    },
    {
      id: "lift",
      sourceGroup: { sourceId: "lifted", groupId: "g" },
      blockIds: ["b"],
      basis: {
        kind: "shared-pairs",
        observationIds: ["o", "lifted-o"],
        description: "Qualified shared-pair correspondence v1.",
      },
    },
  ];
  data.blocks[0]!.sourceIds.push("lifted");
  data.memberships[0]!.observationIds.push("lifted-o");
  return data;
}
