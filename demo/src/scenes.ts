import {
  listBlocks,
  schemaVersion,
  summarizeDataset,
  type AnnotationFeature,
  type AnchorObservation,
  type AnchorPair,
  type Membership,
  type PreparedDataset,
  type Region,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import type { ParallelChartUpdateInput } from "@axonflux/synvista-browser";
import compactDatasetsJson from "../../fixtures/canonical/compact/datasets.json" with { type: "json" };

interface CompactFixtureEntry {
  readonly unfiltered: SyntenyDataset;
  readonly referenceFiltered: SyntenyDataset | null;
}

const compactDatasets = compactDatasetsJson as unknown as Record<string, CompactFixtureEntry>;

export type DemoSceneCategory = "arabidopsis" | "reference" | "synthetic" | "empty" | "block-only";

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

function createArabidopsisSyntenyDataset(): SyntenyDataset {
  const sourceId = "source:demo-arabidopsis-synthetic";
  const qAsm = "athaliana-syn";
  const sAsm = "alyrata-syn";
  const qAnn = "at-genes";
  const sAnn = "al-genes";

  const features: AnnotationFeature[] = [];
  const anchorPairs: AnchorPair[] = [];
  const observations: AnchorObservation[] = [];
  const memberships: Membership[] = [];

  const addFeature = (
    annotationSetId: string,
    assemblyId: string,
    sequenceId: string,
    id: string,
    start: number,
    end: number,
    strand: "forward" | "reverse" | "unknown",
  ): void => {
    features.push({
      annotationSetId,
      id,
      sequence: { assemblyId, sequenceId },
      start,
      end,
      kind: "gene",
      strand,
    });
  };

  let obsCounter = 0;
  const addPair = (
    pairId: string,
    qId: string,
    sId: string,
    blockId: string | null,
    bitscore: number | null,
    tags: readonly string[],
  ): void => {
    anchorPairs.push({
      id: pairId,
      query: { annotationSetId: qAnn, featureId: qId },
      subject: { annotationSetId: sAnn, featureId: sId },
    });
    obsCounter += 1;
    const obsId = `obs-at-${obsCounter}`;
    observations.push({
      id: obsId,
      pairId,
      sourceId,
      sourceGroup: null,
      sourceRecord: String(obsCounter),
      tags: [...tags],
      scores:
        bitscore === null
          ? []
          : [{ raw: String(bitscore), definitionId: "bitscore", numericValue: bitscore }],
    });
    if (blockId !== null) {
      memberships.push({
        blockId,
        pairId,
        observationIds: [obsId],
      });
    }
  };

  // Block 1 (AtChr1 -> AlChr1 forward, 8 collinear gene pairs + 2 tandem multi-hit duplicates)
  for (let i = 0; i < 8; i += 1) {
    const qId = `AT1G010${i + 1}0`;
    const sId = `AL1G010${i + 1}0`;
    const strand = i % 3 === 0 ? "reverse" : "forward";
    addFeature(qAnn, qAsm, "AtChr1", qId, 6000 + i * 6400, 9200 + i * 6400, strand);
    addFeature(sAnn, sAsm, "AlChr1", sId, 7500 + i * 6800, 10800 + i * 6800, strand);
    addPair(`at-p-b1-${i + 1}`, qId, sId, "at-blk-chr1-fwd", 560 - i * 24, ["seed", "collinear"]);
  }
  // Unmatched flanking genes in AtChr1 for realistic density variation
  addFeature(qAnn, qAsm, "AtChr1", "AT1G01910", 14500, 16200, "forward");
  addFeature(qAnn, qAsm, "AtChr1", "AT1G01920", 29500, 31400, "unknown");
  // Tandem multi-hits on Block 1 so oneBestHit visibly drops lower-scoring secondary hits
  addPair("at-p-b1-tandem-1", "AT1G01020", "AL1G01030", "at-blk-chr1-fwd", 310, [
    "lifted",
    "tandem",
  ]);
  addPair("at-p-b1-tandem-2", "AT1G01050", "AL1G01060", "at-blk-chr1-fwd", 275, [
    "lifted",
    "tandem",
  ]);

  // Block 2 (AtChr1 -> AlChr1 reverse inversion, 6 inverted gene pairs + 1 tandem duplicate)
  for (let i = 0; i < 6; i += 1) {
    const qId = `AT1G020${i + 1}0`;
    const sId = `AL1G020${i + 1}0`;
    addFeature(qAnn, qAsm, "AtChr1", qId, 68000 + i * 7400, 71200 + i * 7400, "forward");
    addFeature(sAnn, sAsm, "AlChr1", sId, 72000 + i * 7800, 75600 + i * 7800, "reverse");
  }
  for (let i = 0; i < 6; i += 1) {
    const qId = `AT1G020${i + 1}0`;
    const sId = `AL1G020${6 - i}0`;
    addPair(`at-p-b2-${i + 1}`, qId, sId, "at-blk-chr1-rev", 495 - i * 28, ["seed", "inverted"]);
  }
  addPair("at-p-b2-tandem-1", "AT1G02020", "AL1G02040", "at-blk-chr1-rev", 220, [
    "lifted",
    "tandem",
  ]);

  // Block 3 (AtChr2 -> AlChr3 forward translocation, 5 pairs)
  for (let i = 0; i < 5; i += 1) {
    const qId = `AT2G010${i + 1}0`;
    const sId = `AL3G010${i + 1}0`;
    addFeature(qAnn, qAsm, "AtChr2", qId, 9000 + i * 8200, 12600 + i * 8200, "forward");
    addFeature(sAnn, sAsm, "AlChr3", sId, 11000 + i * 8600, 14800 + i * 8600, "forward");
    addPair(`at-p-b3-${i + 1}`, qId, sId, "at-blk-chr2-transloc", 440 - i * 32, [
      "seed",
      "translocation",
    ]);
  }

  // Block 4 (AtChr2 -> AlChr2 reverse, 4 inverted pairs)
  for (let i = 0; i < 4; i += 1) {
    const qId = `AT2G020${i + 1}0`;
    const sId = `AL2G010${i + 1}0`;
    addFeature(qAnn, qAsm, "AtChr2", qId, 59000 + i * 7400, 62200 + i * 7400, "reverse");
    addFeature(sAnn, sAsm, "AlChr2", sId, 14000 + i * 8200, 17400 + i * 8200, "forward");
  }
  for (let i = 0; i < 4; i += 1) {
    addPair(
      `at-p-b4-${i + 1}`,
      `AT2G020${i + 1}0`,
      `AL2G010${4 - i}0`,
      "at-blk-chr2-rev",
      390 - i * 25,
      ["seed", "inverted"],
    );
  }

  // Block 5 (AtChr3 -> AlChr2 unknown orientation, 3 pairs including unknown strand & unscored obs)
  for (let i = 0; i < 3; i += 1) {
    const qId = `AT3G010${i + 1}0`;
    const sId = `AL2G020${i + 1}0`;
    addFeature(
      qAnn,
      qAsm,
      "AtChr3",
      qId,
      14000 + i * 18000,
      19500 + i * 18000,
      i === 1 ? "unknown" : "forward",
    );
    addFeature(
      sAnn,
      sAsm,
      "AlChr2",
      sId,
      56000 + i * 12000,
      61000 + i * 12000,
      i === 1 ? "unknown" : "reverse",
    );
    addPair(`at-p-b5-${i + 1}`, qId, sId, "at-blk-chr3-unk", i === 2 ? null : 210 + i * 45, [
      "ambiguous-orientation",
    ]);
  }

  return {
    schemaVersion,
    datasetId: "arabidopsis-synteny",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: {
        assemblyId: qAsm,
        annotationSetId: qAnn,
        sequenceIds: ["AtChr1", "AtChr2", "AtChr3"],
      },
      subject: {
        assemblyId: sAsm,
        annotationSetId: sAnn,
        sequenceIds: ["AlChr1", "AlChr2", "AlChr3"],
      },
    },
    assemblies: [
      { id: qAsm, label: "A. thaliana (synthetic)", accession: null },
      { id: sAsm, label: "A. lyrata (synthetic)", accession: null },
    ],
    sequences: [
      { assemblyId: qAsm, id: "AtChr1", label: "At Chr1", length: 120000 },
      { assemblyId: qAsm, id: "AtChr2", label: "At Chr2", length: 95000 },
      { assemblyId: qAsm, id: "AtChr3", label: "At Chr3", length: 85000 },
      { assemblyId: sAsm, id: "AlChr1", label: "Al Chr1", length: 130000 },
      { assemblyId: sAsm, id: "AlChr2", label: "Al Chr2", length: 100000 },
      { assemblyId: sAsm, id: "AlChr3", label: "Al Chr3", length: 90000 },
    ],
    annotationSets: [
      { id: qAnn, assemblyId: qAsm, version: "synthetic-v1" },
      { id: sAnn, assemblyId: sAsm, version: "synthetic-v1" },
    ],
    features,
    anchorPairs,
    observations,
    blocks: [
      {
        id: "at-blk-chr1-fwd",
        query: { sequence: { assemblyId: qAsm, sequenceId: "AtChr1" }, start: 5000, end: 58000 },
        subject: { sequence: { assemblyId: sAsm, sequenceId: "AlChr1" }, start: 6000, end: 62000 },
        membershipCoverage: "complete",
        orientation: "forward",
        sourceIds: [sourceId],
        metrics: [],
      },
      {
        id: "at-blk-chr1-rev",
        query: {
          sequence: { assemblyId: qAsm, sequenceId: "AtChr1" },
          start: 66000,
          end: 114000,
        },
        subject: {
          sequence: { assemblyId: sAsm, sequenceId: "AlChr1" },
          start: 70000,
          end: 122000,
        },
        membershipCoverage: "complete",
        orientation: "reverse",
        sourceIds: [sourceId],
        metrics: [],
      },
      {
        id: "at-blk-chr2-transloc",
        query: { sequence: { assemblyId: qAsm, sequenceId: "AtChr2" }, start: 8000, end: 52000 },
        subject: {
          sequence: { assemblyId: sAsm, sequenceId: "AlChr3" },
          start: 10000,
          end: 56000,
        },
        membershipCoverage: "complete",
        orientation: "forward",
        sourceIds: [sourceId],
        metrics: [],
      },
      {
        id: "at-blk-chr2-rev",
        query: { sequence: { assemblyId: qAsm, sequenceId: "AtChr2" }, start: 58000, end: 90000 },
        subject: {
          sequence: { assemblyId: sAsm, sequenceId: "AlChr2" },
          start: 12000,
          end: 48000,
        },
        membershipCoverage: "complete",
        orientation: "reverse",
        sourceIds: [sourceId],
        metrics: [],
      },
      {
        id: "at-blk-chr3-unk",
        query: { sequence: { assemblyId: qAsm, sequenceId: "AtChr3" }, start: 10000, end: 68000 },
        subject: {
          sequence: { assemblyId: sAsm, sequenceId: "AlChr2" },
          start: 54000,
          end: 94000,
        },
        membershipCoverage: "partial",
        orientation: "unknown",
        sourceIds: [sourceId],
        metrics: [],
      },
    ],
    memberships,
    sources: [
      {
        id: sourceId,
        kind: "synthetic",
        label: "Self-authored Arabidopsis-style multi-chromosome canonical showcase",
        uri: null,
        sha256: null,
        producer: { name: "synvista-demo", version: "3.0.0" },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      {
        id: "bitscore",
        name: "Alignment bitscore",
        description: "Synthetic BLAST-like alignment score (higher is better).",
        units: "bits",
        direction: "higher",
      },
    ],
    provenance: {
      sourceIds: [sourceId],
      transformations: [
        {
          name: "demo-arabidopsis-synthetic-showcase",
          version: "1.0.0",
          inputSourceIds: [sourceId],
          description:
            "Self-authored 3x3 Arabidopsis-inspired canonical dataset with forward, inverted, translocated, unknown-orientation blocks and tandem multi-hit bitscores.",
          options: { purpose: "m3-multi-view-linked-demo" },
        },
      ],
    },
  };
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
    id: "arabidopsis-synteny",
    label: "Arabidopsis Showcase: Multi-Chromosome Synteny (5 blocks, bitscores & tandems)",
    category: "arabidopsis",
    summary:
      "Self-authored 3x3 Arabidopsis thaliana vs A. lyrata canonical showcase with forward/inverted/translocated/unknown blocks, tandem multi-hits for oneBestHit reduction, and numeric bitscores for scored dotplot coloring.",
    dataset: createArabidopsisSyntenyDataset(),
  },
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
 * Resolves a valid initial query region for Density/Microsynteny panels purely via `@axonflux/synvista-core`:
 * prefers the first declared block's query interval, falling back to the first query sequence display domain.
 */
export function getDefaultMicroQueryRegion(prepared: PreparedDataset): Region | null {
  const blocks = listBlocks(prepared);
  if (blocks.length > 0) {
    return blocks[0]!.query;
  }
  const summary = summarizeDataset(prepared);
  for (const seq of summary.query) {
    if (seq.displayDomain !== null && seq.displayDomain.end > seq.displayDomain.start) {
      return {
        sequence: seq.sequence,
        start: seq.displayDomain.start,
        end: seq.displayDomain.end,
      };
    }
  }
  return null;
}

/**
 * Returns the first numeric score definition ID with a directional ranking (`higher` or `lower`),
 * or falls back to the first score definition if present.
 */
export function getPrimaryScoreDefinitionId(dataset: SyntenyDataset): string | null {
  const directed = dataset.scoreDefinitions.find(
    (def) => def.direction === "higher" || def.direction === "lower",
  );
  if (directed) return directed.id;
  return dataset.scoreDefinitions[0]?.id ?? null;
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
