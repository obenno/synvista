import { schemaVersion, type SyntenyDataset } from "@synvista/core";
import type { ParallelChartUpdateInput } from "@synvista/browser";
import compactDatasetsJson from "../../fixtures/canonical/compact/datasets.json" with { type: "json" };

interface CompactFixtureEntry {
  readonly unfiltered: SyntenyDataset;
  readonly referenceFiltered: SyntenyDataset | null;
}

const compactDatasets = compactDatasetsJson as unknown as Record<string, CompactFixtureEntry>;

export type DemoSceneCategory = "reference" | "synthetic" | "empty" | "block-only";

export interface DemoScene {
  readonly id: string;
  readonly label: string;
  readonly category: DemoSceneCategory;
  readonly summary: string;
  readonly dataset: SyntenyDataset;
}

function getCompactFixture(caseId: string): SyntenyDataset {
  const entry = compactDatasets[caseId];
  if (!entry) {
    throw new Error(`Missing committed canonical fixture case: ${caseId}`);
  }
  return entry.unfiltered;
}

function createSyntheticMixedDataset(): SyntenyDataset {
  const sourceId = "source:demo-synthetic-mixed";
  return {
    schemaVersion,
    datasetId: "demo-synthetic-mixed",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: {
        assemblyId: "syn-query",
        annotationSetId: "syn-query-genes",
        sequenceIds: ["QChr1", "QChr2", "QUnplaced"],
      },
      subject: {
        assemblyId: "syn-subject",
        annotationSetId: "syn-subject-genes",
        sequenceIds: ["SChr1", "SChr2", "SUnplaced"],
      },
    },
    assemblies: [
      { id: "syn-query", label: "Synthetic Query", accession: null },
      { id: "syn-subject", label: "Synthetic Subject", accession: null },
    ],
    sequences: [
      // Known full length -> full-length display domain [0, 1200)
      { assemblyId: "syn-query", id: "QChr1", label: "Query Chr 1", length: 1200 },
      // Unknown full length with data -> data-extent display domain
      { assemblyId: "syn-query", id: "QChr2", label: "Query Chr 2", length: null },
      // Unknown full length and no features/blocks -> unavailable extent (no fabricated track)
      { assemblyId: "syn-query", id: "QUnplaced", label: "Query Unplaced", length: null },
      // Known full length -> full-length display domain [0, 1500)
      { assemblyId: "syn-subject", id: "SChr1", label: "Subject Chr 1", length: 1500 },
      // Unknown full length with data -> data-extent display domain
      { assemblyId: "syn-subject", id: "SChr2", label: "Subject Chr 2", length: null },
      // Unknown full length and no features/blocks -> unavailable extent
      { assemblyId: "syn-subject", id: "SUnplaced", label: "Subject Unplaced", length: null },
    ],
    annotationSets: [
      { id: "syn-query-genes", assemblyId: "syn-query", version: null },
      { id: "syn-subject-genes", assemblyId: "syn-subject", version: null },
    ],
    features: [
      {
        annotationSetId: "syn-query-genes",
        id: "qg1",
        sequence: { assemblyId: "syn-query", sequenceId: "QChr1" },
        start: 100,
        end: 180,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "syn-query-genes",
        id: "qg2",
        sequence: { assemblyId: "syn-query", sequenceId: "QChr1" },
        start: 340,
        end: 420,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "syn-query-genes",
        id: "qg3",
        sequence: { assemblyId: "syn-query", sequenceId: "QChr1" },
        start: 620,
        end: 740,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "syn-query-genes",
        id: "qg4",
        sequence: { assemblyId: "syn-query", sequenceId: "QChr1" },
        start: 920,
        end: 1020,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "syn-query-genes",
        id: "qg5",
        sequence: { assemblyId: "syn-query", sequenceId: "QChr2" },
        start: 50,
        end: 210,
        kind: "gene",
        strand: "unknown",
      },
      {
        annotationSetId: "syn-subject-genes",
        id: "sg1",
        sequence: { assemblyId: "syn-subject", sequenceId: "SChr1" },
        start: 140,
        end: 230,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "syn-subject-genes",
        id: "sg2",
        sequence: { assemblyId: "syn-subject", sequenceId: "SChr1" },
        start: 400,
        end: 500,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "syn-subject-genes",
        id: "sg3",
        sequence: { assemblyId: "syn-subject", sequenceId: "SChr1" },
        start: 860,
        end: 980,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "syn-subject-genes",
        id: "sg4",
        sequence: { assemblyId: "syn-subject", sequenceId: "SChr1" },
        start: 1180,
        end: 1320,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "syn-subject-genes",
        id: "sg5",
        sequence: { assemblyId: "syn-subject", sequenceId: "SChr2" },
        start: 120,
        end: 360,
        kind: "gene",
        strand: "unknown",
      },
    ],
    anchorPairs: [
      {
        id: "pair-fwd-1",
        query: { annotationSetId: "syn-query-genes", featureId: "qg1" },
        subject: { annotationSetId: "syn-subject-genes", featureId: "sg1" },
      },
      {
        id: "pair-fwd-2",
        query: { annotationSetId: "syn-query-genes", featureId: "qg2" },
        subject: { annotationSetId: "syn-subject-genes", featureId: "sg2" },
      },
      {
        id: "pair-rev-1",
        query: { annotationSetId: "syn-query-genes", featureId: "qg3" },
        subject: { annotationSetId: "syn-subject-genes", featureId: "sg4" },
      },
      {
        id: "pair-rev-2",
        query: { annotationSetId: "syn-query-genes", featureId: "qg4" },
        subject: { annotationSetId: "syn-subject-genes", featureId: "sg3" },
      },
      {
        id: "pair-unk-1",
        query: { annotationSetId: "syn-query-genes", featureId: "qg5" },
        subject: { annotationSetId: "syn-subject-genes", featureId: "sg5" },
      },
    ],
    observations: [
      {
        id: "obs-fwd-1",
        pairId: "pair-fwd-1",
        sourceId,
        sourceGroup: null,
        sourceRecord: "1",
        tags: ["synthetic", "seed"],
        scores: [],
      },
      {
        id: "obs-fwd-2",
        pairId: "pair-fwd-2",
        sourceId,
        sourceGroup: null,
        sourceRecord: "2",
        tags: ["synthetic", "seed"],
        scores: [],
      },
      {
        id: "obs-rev-1",
        pairId: "pair-rev-1",
        sourceId,
        sourceGroup: null,
        sourceRecord: "3",
        tags: ["synthetic", "seed"],
        scores: [],
      },
      {
        id: "obs-rev-2",
        pairId: "pair-rev-2",
        sourceId,
        sourceGroup: null,
        sourceRecord: "4",
        tags: ["synthetic", "seed"],
        scores: [],
      },
      {
        id: "obs-unk-1",
        pairId: "pair-unk-1",
        sourceId,
        sourceGroup: null,
        sourceRecord: "5",
        tags: ["synthetic", "ambiguous-orientation"],
        scores: [],
      },
    ],
    blocks: [
      {
        id: "syn-block-forward",
        query: { sequence: { assemblyId: "syn-query", sequenceId: "QChr1" }, start: 80, end: 460 },
        subject: {
          sequence: { assemblyId: "syn-subject", sequenceId: "SChr1" },
          start: 120,
          end: 540,
        },
        membershipCoverage: "complete",
        orientation: "forward",
        sourceIds: [sourceId],
        metrics: [],
      },
      {
        id: "syn-block-reverse",
        query: {
          sequence: { assemblyId: "syn-query", sequenceId: "QChr1" },
          start: 560,
          end: 1080,
        },
        subject: {
          sequence: { assemblyId: "syn-subject", sequenceId: "SChr1" },
          start: 820,
          end: 1360,
        },
        membershipCoverage: "complete",
        orientation: "reverse",
        sourceIds: [sourceId],
        metrics: [],
      },
      {
        id: "syn-block-unknown",
        query: {
          sequence: { assemblyId: "syn-query", sequenceId: "QChr2" },
          start: 40,
          end: 240,
        },
        subject: {
          sequence: { assemblyId: "syn-subject", sequenceId: "SChr2" },
          start: 100,
          end: 400,
        },
        membershipCoverage: "partial",
        orientation: "unknown",
        sourceIds: [sourceId],
        metrics: [],
      },
    ],
    memberships: [
      { blockId: "syn-block-forward", pairId: "pair-fwd-1", observationIds: ["obs-fwd-1"] },
      { blockId: "syn-block-forward", pairId: "pair-fwd-2", observationIds: ["obs-fwd-2"] },
      { blockId: "syn-block-reverse", pairId: "pair-rev-1", observationIds: ["obs-rev-1"] },
      { blockId: "syn-block-reverse", pairId: "pair-rev-2", observationIds: ["obs-rev-2"] },
      { blockId: "syn-block-unknown", pairId: "pair-unk-1", observationIds: ["obs-unk-1"] },
    ],
    sources: [
      {
        id: sourceId,
        kind: "synthetic",
        label: "SynVista T12 demo synthetic multi-extent scene",
        uri: null,
        sha256: null,
        producer: { name: "synvista-demo", version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: {
      sourceIds: [sourceId],
      transformations: [
        {
          name: "demo-synthetic-scene",
          version: "1.0.0",
          inputSourceIds: [sourceId],
          description: "Synthetic multi-extent demo scene (full-length, data-extent, unavailable).",
          options: { purpose: "full-length, data-extent, unavailable-extent, mixed orientations" },
        },
      ],
    },
  };
}

export const DEMO_SCENES: readonly DemoScene[] = Object.freeze([
  {
    id: "reference-reverse",
    label: "Reference: Reverse Unequal (S2 shared scale 295:585)",
    category: "reference",
    summary:
      "Committed S2 reference fixture (eligible-reverse-unequal): shared base-pair scale with query [0, 295) vs subject [0, 585) and two-cubic reverse contour.",
    dataset: getCompactFixture("eligible-reverse-unequal"),
  },
  {
    id: "reference-scores",
    label: "Reference: Scores & Overlap (S2 outside members)",
    category: "reference",
    summary:
      "Committed S2 reference fixture (scores-overlap): half-open widths, multiple source observations, and an outside declared member (qTiny/sTiny).",
    dataset: getCompactFixture("scores-overlap"),
  },
  {
    id: "reference-unknown",
    label: "Reference: Unknown Orientation (S2 dashed envelope)",
    category: "reference",
    summary:
      "Committed S2 reference fixture (eligible-zero-covariance): zero covariance leaves orientation unknown with dashed uncrossed envelope.",
    dataset: getCompactFixture("eligible-zero-covariance"),
  },
  {
    id: "synthetic-mixed",
    label: "Synthetic: Multi-Block Mixed Extents & Orientations",
    category: "synthetic",
    summary:
      "Synthetic 3-block scene demonstrating full-length, data-extent, and unavailable-extent sequences alongside forward, reverse, and unknown blocks.",
    dataset: createSyntheticMixedDataset(),
  },
  {
    id: "empty-no-blocks",
    label: "Empty: No Blocks (valid tracks, 0 ribbons)",
    category: "empty",
    summary:
      "Committed S2 fixture (empty-anchors): valid annotation sequences render tracks while displaying the semantic 'No blocks' empty state.",
    dataset: getCompactFixture("empty-anchors"),
  },
  {
    id: "block-only",
    label: "Block-Only: Unavailable & Complete Coverage Without Features",
    category: "block-only",
    summary:
      "Committed S2 synthetic fixture (block-only): 0 features, data-extent domains derived from block spans, distinguishing unavailable from complete coverage.",
    dataset: getCompactFixture("block-only"),
  },
]);

export function getDemoSceneById(id: string): DemoScene | undefined {
  return DEMO_SCENES.find((scene) => scene.id === id);
}

/**
 * Produces a valid new immutable revision for the same `datasetId` with a distinct SHA-256
 * fingerprint while keeping all blocks intact so `revision-refresh` selection continuity can be verified.
 */
export function createNextRevisionDataset(
  baseDataset: SyntenyDataset,
  revisionStep: number,
): SyntenyDataset {
  const next = structuredClone(baseDataset);
  const nextRevision = `${baseDataset.revision}-rev${revisionStep}`;
  return {
    ...next,
    revision: nextRevision,
    provenance: {
      ...next.provenance,
      transformations: [
        ...next.provenance.transformations,
        {
          name: "demo-revision-update",
          version: "1.0.0",
          inputSourceIds: [...next.provenance.sourceIds],
          description: `Interactive demo revision step ${revisionStep} preserving block identities.`,
          options: { revisionStep },
        },
      ],
    },
  };
}

/**
 * Produces an intentionally invalid update input (invalid hex color + unknown visibleBlockIds)
 * so developers can verify atomic invalid-update diagnostics without corrupting committed state.
 */
export function createInvalidUpdateProbe(): ParallelChartUpdateInput {
  return {
    options: {
      colors: { forwardFill: "not-a-hex-color" },
      visibleBlockIds: ["__nonexistent_demo_block__"],
    },
  };
}
