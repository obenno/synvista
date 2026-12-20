import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  layoutDotplot,
  prepareDataset,
  type AnnotationFeature,
  type AnchorObservation,
  type AnchorPair,
  type Membership,
  type SyntenyBlock,
  type SyntenyDataset,
} from "../src/index.js";
import { emptyDataset, evidenceDataset } from "./datasets.js";

function mustPrepare(dataset: SyntenyDataset) {
  const res = prepareDataset(dataset);
  expect(res.ok, JSON.stringify(res)).toBe(true);
  if (!res.ok) throw new Error("Failed to prepare dataset");
  return res.value;
}

/**
 * Loads the real M3-T01 ShinySyn reference inputs (`fixtures/reference/m3/inputs/`)
 * into a canonical 0.1.0 `SyntenyDataset` with zero-based half-open intervals,
 * seed + lifted provenance sources, and block memberships.
 */
function buildM3DotplotReferenceDataset(): SyntenyDataset {
  const inputDir = resolve(process.cwd(), "fixtures/reference/m3/inputs");
  const parseBed = (
    filename: string,
    assemblyId: string,
    annotationSetId: string,
  ): AnnotationFeature[] => {
    const lines = readFileSync(resolve(inputDir, filename), "utf8")
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);
    return lines.map((line) => {
      const [seqId, startStr, endStr, id, , strandRaw] = line.split("\t");
      const strand =
        strandRaw === "+" ? "forward" : strandRaw === "-" ? "reverse" : ("unknown" as const);
      return {
        annotationSetId,
        id: id!,
        sequence: { assemblyId, sequenceId: seqId! },
        start: Number(startStr),
        end: Number(endStr),
        kind: "gene",
        strand,
      };
    });
  };

  const queryFeatures = parseBed("query.bed", "M3Query", "annQ");
  const subjectFeatures = parseBed("subject.bed", "M3Subject", "annS");
  const featureById = new Map<string, AnnotationFeature>();
  for (const f of [...queryFeatures, ...subjectFeatures]) {
    featureById.set(`${f.annotationSetId}:${f.id}`, f);
  }

  const pairMap = new Map<string, AnchorPair>();
  const observations: AnchorObservation[] = [];
  const blocks: SyntenyBlock[] = [];
  const memberships: Membership[] = [];
  let obsSeq = 0;

  const parseAnchors = (filename: string, sourceId: string, buildBlocks: boolean) => {
    const lines = readFileSync(resolve(inputDir, filename), "utf8")
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);
    let blockIndex = 0;
    const blockGroups: Array<Array<{ pairId: string; obsId: string }>> = [];
    let currentGroup: Array<{ pairId: string; obsId: string }> | null = null;

    for (const line of lines) {
      if (line.startsWith("###")) {
        blockIndex++;
        currentGroup = [];
        blockGroups.push(currentGroup);
        continue;
      }
      const [qId, sId, scoreRaw] = line.split("\t");
      const pairId = `pair:${qId}:${sId}`;
      if (!pairMap.has(pairId)) {
        pairMap.set(pairId, {
          id: pairId,
          query: { annotationSetId: "annQ", featureId: qId! },
          subject: { annotationSetId: "annS", featureId: sId! },
        });
      }
      obsSeq++;
      const obsId = `obs-${obsSeq}`;
      const numeric = Number(scoreRaw);
      observations.push({
        id: obsId,
        pairId,
        sourceId,
        sourceGroup: null,
        sourceRecord: `${filename}:${obsSeq}`,
        tags: [sourceId],
        scores: [
          {
            raw: scoreRaw!,
            definitionId: "mcscan-score",
            numericValue: Number.isFinite(numeric) ? numeric : null,
          },
        ],
      });
      if (buildBlocks && currentGroup) {
        currentGroup.push({ pairId, obsId });
      }
    }

    if (buildBlocks) {
      blockGroups.forEach((group, idx) => {
        if (group.length === 0) return;
        const blockId = `seed-block-${idx + 1}`;
        const firstPair = pairMap.get(group[0]!.pairId)!;
        const lastPair = pairMap.get(group[group.length - 1]!.pairId)!;
        const qFirst = featureById.get(`annQ:${firstPair.query.featureId}`)!;
        const sFirst = featureById.get(`annS:${firstPair.subject.featureId}`)!;
        const sLast = featureById.get(`annS:${lastPair.subject.featureId}`)!;
        let qMin = Infinity;
        let qMax = -Infinity;
        let sMin = Infinity;
        let sMax = -Infinity;
        const seenPairs = new Map<string, string[]>();
        for (const item of group) {
          const p = pairMap.get(item.pairId)!;
          const qf = featureById.get(`annQ:${p.query.featureId}`)!;
          const sf = featureById.get(`annS:${p.subject.featureId}`)!;
          qMin = Math.min(qMin, qf.start);
          qMax = Math.max(qMax, qf.end);
          sMin = Math.min(sMin, sf.start);
          sMax = Math.max(sMax, sf.end);
          const list = seenPairs.get(item.pairId) ?? [];
          list.push(item.obsId);
          seenPairs.set(item.pairId, list);
        }
        const orientation = sLast.start < sFirst.start ? "reverse" : "forward";
        blocks.push({
          id: blockId,
          query: { sequence: qFirst.sequence, start: qMin, end: qMax },
          subject: { sequence: sFirst.sequence, start: sMin, end: sMax },
          orientation,
          membershipCoverage: "complete",
          sourceIds: [sourceId],
          metrics: [],
        });
        for (const [pairId, obsIds] of seenPairs) {
          memberships.push({ blockId, pairId, observationIds: obsIds });
        }
      });
    }
  };

  parseAnchors("seed.anchors", "seed", true);
  parseAnchors("lifted.anchors", "lifted", false);

  return {
    schemaVersion: "0.1.0",
    datasetId: "m3-dotplot-ref",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "M3Query", annotationSetId: "annQ", sequenceIds: ["Q1", "Q2"] },
      subject: { assemblyId: "M3Subject", annotationSetId: "annS", sequenceIds: ["S1", "S2"] },
    },
    assemblies: [
      { id: "M3Query", accession: null },
      { id: "M3Subject", accession: null },
    ],
    sequences: [
      { assemblyId: "M3Query", id: "Q1", label: "Query Chr 1", length: null },
      { assemblyId: "M3Query", id: "Q2", label: "Query Chr 2", length: null },
      { assemblyId: "M3Subject", id: "S1", label: "Subject Chr 1", length: null },
      { assemblyId: "M3Subject", id: "S2", label: "Subject Chr 2", length: null },
    ],
    annotationSets: [
      { id: "annQ", assemblyId: "M3Query", version: null },
      { id: "annS", assemblyId: "M3Subject", version: null },
    ],
    features: [...queryFeatures, ...subjectFeatures],
    anchorPairs: [...pairMap.values()],
    observations,
    blocks,
    memberships,
    sources: [
      {
        id: "seed",
        kind: "synthetic",
        label: "M3 Seed Anchors",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
      {
        id: "lifted",
        kind: "synthetic",
        label: "M3 Lifted Anchors",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      {
        id: "mcscan-score",
        name: "MCscan score",
        description: "Synthetic MCscan anchor score",
        units: null,
        direction: "higher",
      },
    ],
    provenance: { sourceIds: ["seed", "lifted"], transformations: [] },
  };
}

function multiEvidenceDotplotDataset(): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: "dotplot-rich",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1", "Q2", "Q3"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1", "S2"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", label: "Chr Q1", length: 1000 },
      { assemblyId: "aq", id: "Q2", length: null },
      { assemblyId: "aq", id: "Q3", length: null }, // unavailable extent (no features or blocks)
      { assemblyId: "as", id: "S1", label: "Chr S1", length: 2000 },
      { assemblyId: "as", id: "S2", length: 1000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "q1",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 100,
        end: 200,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "annq",
        id: "q2",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 400,
        end: 500,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "annq",
        id: "q3",
        sequence: { assemblyId: "aq", sequenceId: "Q2" },
        start: 1000,
        end: 1500,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "anns",
        id: "s1",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 200,
        end: 400,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "s2",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 800,
        end: 1000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "s3",
        sequence: { assemblyId: "as", sequenceId: "S2" },
        start: 100,
        end: 300,
        kind: "gene",
        strand: "reverse",
      },
    ],
    anchorPairs: [
      {
        id: "p-fwd",
        query: { annotationSetId: "annq", featureId: "q1" },
        subject: { annotationSetId: "anns", featureId: "s1" },
      },
      {
        id: "p-fwd-alt",
        query: { annotationSetId: "annq", featureId: "q1" },
        subject: { annotationSetId: "anns", featureId: "s2" },
      },
      {
        id: "p-rev",
        query: { annotationSetId: "annq", featureId: "q2" },
        subject: { annotationSetId: "anns", featureId: "s3" },
      },
      {
        id: "p-unblocked",
        query: { annotationSetId: "annq", featureId: "q3" },
        subject: { annotationSetId: "anns", featureId: "s2" },
      },
    ],
    observations: [
      {
        id: "o1",
        pairId: "p-fwd",
        sourceId: "src-a",
        sourceGroup: null,
        sourceRecord: "1",
        tags: ["seed", "gold"],
        scores: [
          { raw: "100", definitionId: "bitscore", numericValue: 100 },
          { raw: "1e-50", definitionId: "evalue", numericValue: 1e-50 },
        ],
      },
      {
        id: "o2",
        pairId: "p-fwd-alt",
        sourceId: "src-a",
        sourceGroup: null,
        sourceRecord: "2",
        tags: ["seed"],
        scores: [
          { raw: "250", definitionId: "bitscore", numericValue: 250 },
          { raw: "1e-10", definitionId: "evalue", numericValue: 1e-10 },
        ],
      },
      {
        id: "o3",
        pairId: "p-rev",
        sourceId: "src-b",
        sourceGroup: null,
        sourceRecord: "3",
        tags: ["lifted", "gold"],
        scores: [{ raw: "50", definitionId: "bitscore", numericValue: 50 }],
      },
      {
        id: "o4",
        pairId: "p-unblocked",
        sourceId: "src-b",
        sourceGroup: null,
        sourceRecord: "4",
        tags: ["lifted"],
        scores: [{ raw: "NA", definitionId: "bitscore", numericValue: null }],
      },
    ],
    blocks: [
      {
        id: "blk-fwd",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 100, end: 300 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 200, end: 1000 },
        orientation: "forward",
        membershipCoverage: "complete",
        sourceIds: ["src-a"],
        metrics: [],
      },
      {
        id: "blk-rev",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 400, end: 500 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S2" }, start: 100, end: 300 },
        orientation: "reverse",
        membershipCoverage: "complete",
        sourceIds: ["src-b"],
        metrics: [],
      },
    ],
    memberships: [
      { blockId: "blk-fwd", pairId: "p-fwd", observationIds: ["o1"] },
      { blockId: "blk-fwd", pairId: "p-fwd-alt", observationIds: ["o2"] },
      { blockId: "blk-rev", pairId: "p-rev", observationIds: ["o3"] },
    ],
    sources: [
      {
        id: "src-a",
        kind: "synthetic",
        label: "Source A",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
      {
        id: "src-b",
        kind: "synthetic",
        label: "Source B",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      {
        id: "bitscore",
        name: "Bitscore",
        description: "Higher is better",
        units: "bits",
        direction: "higher",
      },
      {
        id: "evalue",
        name: "E-value",
        description: "Lower is better",
        units: null,
        direction: "lower",
      },
      {
        id: "raw-metric",
        name: "Raw metric",
        description: "Direction unspecified",
        units: null,
        direction: "unspecified",
      },
    ],
    provenance: { sourceIds: ["src-a", "src-b"], transformations: [] },
  };
}

describe("layoutDotplot — M3-T01 ShinySyn reference fixture parity", () => {
  it("matches accumulated half-open extents, dashed boundary gridlines, clipped zoom labels, and post-zoom visible pair counts", () => {
    const rawRef = JSON.parse(
      readFileSync(resolve(process.cwd(), "fixtures/reference/m3/raw/results.json"), "utf8"),
    ) as {
      dotplot: {
        brushedDomain: { x: [number, number]; y: [number, number] };
        initialSelectedAnchors: { queryGene: string[] };
        zoomedSelectedAnchors: { queryGene: string[]; subjectGene: string[] };
        domAfter: {
          queryAxes: Array<{ labelX: number }>;
          subjectAxes: Array<{ transform: string }>;
        };
      };
    };
    const ledger = JSON.parse(
      readFileSync(resolve(process.cwd(), "fixtures/reference/m3/correction-ledger.json"), "utf8"),
    ) as {
      entries: {
        "half-open-genomic-intervals": {
          synvista: { dotplotAccumulatedHalfOpenSpans: { query: number; subject: number } };
        };
      };
    };

    const prepared = mustPrepare(buildM3DotplotReferenceDataset());

    // 1. Full genome dotplot on seed source with ShinySyn 660x660 plot box (50, 10, 600, 600)
    const fullRes = layoutDotplot(prepared, {
      width: 660,
      height: 660,
      paddingLeft: 50,
      paddingRight: 10,
      paddingTop: 10,
      paddingBottom: 50,
      sourceId: "seed",
    });
    expect(fullRes.ok).toBe(true);
    if (!fullRes.ok) return;
    const full = fullRes.value;

    expect(full.status).toBe("ready");
    expect(full.isZoomed).toBe(false);
    expect(full.fullXDomain).toEqual({
      start: 0,
      end: ledger.entries["half-open-genomic-intervals"].synvista.dotplotAccumulatedHalfOpenSpans
        .query,
    });
    expect(full.fullYDomain).toEqual({
      start: 0,
      end: ledger.entries["half-open-genomic-intervals"].synvista.dotplotAccumulatedHalfOpenSpans
        .subject,
    });
    expect(
      full.querySequences.map((s) => [
        s.sequence.sequenceId,
        s.accumulatedStart,
        s.accumulatedEnd,
        s.extentBasis,
      ]),
    ).toEqual([
      ["Q1", 0, 239400, "data-extent"],
      ["Q2", 239400, 849100, "data-extent"],
    ]);
    expect(
      full.subjectSequences.map((s) => [
        s.sequence.sequenceId,
        s.accumulatedStart,
        s.accumulatedEnd,
        s.extentBasis,
      ]),
    ).toEqual([
      ["S1", 0, 428800, "data-extent"],
      ["S2", 428800, 1648200, "data-extent"],
    ]);

    // Dashed internal sequence boundary gridlines (1 vertical Q1|Q2, 1 horizontal S1|S2)
    expect(full.gridlines).toHaveLength(2);
    expect(full.gridlines[0]).toMatchObject({
      axis: "x",
      accumulatedPosition: 239400,
      dashed: true,
      beforeSequence: { sequenceId: "Q1" },
      afterSequence: { sequenceId: "Q2" },
    });
    expect(full.gridlines[1]).toMatchObject({
      axis: "y",
      accumulatedPosition: 428800,
      dashed: true,
      beforeSequence: { sequenceId: "S1" },
      afterSequence: { sequenceId: "S2" },
    });

    // Initial seed pair count matches M3 reference (74)
    expect(full.totalFilteredPoints).toBe(rawRef.dotplot.initialSelectedAnchors.queryGene.length);
    expect(full.visiblePointCount).toBe(74);
    expect(full.points).toHaveLength(74);
    // Midpoint coordinate check for q1_001 [0, 400) -> 200 and s1_001 [0, 800) -> 400
    expect(full.points[0]).toMatchObject({
      queryFeatureId: "q1_001",
      subjectFeatureId: "s1_001",
      queryMidpoint: 200,
      subjectMidpoint: 400,
      accumulatedX: 200,
      accumulatedY: 400,
    });

    // 2. Zoomed to exact ShinySyn brushedDomain inside Q1 x S1
    const [x0, x1] = rawRef.dotplot.brushedDomain.x;
    const [y0, y1] = rawRef.dotplot.brushedDomain.y;
    const zoomedRes = layoutDotplot(prepared, {
      width: 660,
      height: 660,
      paddingLeft: 50,
      paddingRight: 10,
      paddingTop: 10,
      paddingBottom: 50,
      sourceId: "seed",
      xDomain: { start: x0, end: x1 },
      yDomain: { start: y0, end: y1 },
    });
    expect(zoomedRes.ok).toBe(true);
    if (!zoomedRes.ok) return;
    const zoomed = zoomedRes.value;

    expect(zoomed.status).toBe("ready");
    expect(zoomed.isZoomed).toBe(true);
    expect(zoomed.gridlines).toHaveLength(0);

    // Clipped sequence labels re-centered to exact plot center (350 on X, 310 on Y)
    expect(zoomed.querySequences[0]!.visible).toBe(true);
    expect(zoomed.querySequences[0]!.labelVisible).toBe(true);
    expect(zoomed.querySequences[0]!.labelPositionPx).toBeCloseTo(
      rawRef.dotplot.domAfter.queryAxes[0]!.labelX,
      6,
    );
    expect(zoomed.querySequences[1]!.visible).toBe(false);
    expect(zoomed.querySequences[1]!.labelVisible).toBe(false);

    expect(zoomed.subjectSequences[0]!.visible).toBe(true);
    expect(zoomed.subjectSequences[0]!.labelVisible).toBe(true);
    expect(zoomed.subjectSequences[0]!.labelPositionPx).toBeCloseTo(310, 6);
    expect(zoomed.subjectSequences[1]!.visible).toBe(false);
    expect(zoomed.subjectSequences[1]!.labelVisible).toBe(false);

    // Post-zoom visible pair count & identity match ShinySyn's 21 zoomed seed anchors
    expect(zoomed.totalFilteredPoints).toBe(74);
    expect(zoomed.visiblePointCount).toBe(rawRef.dotplot.zoomedSelectedAnchors.queryGene.length);
    expect(zoomed.points.map((p) => p.queryFeatureId)).toEqual(
      rawRef.dotplot.zoomedSelectedAnchors.queryGene,
    );
    expect(zoomed.points.map((p) => p.subjectFeatureId)).toEqual(
      rawRef.dotplot.zoomedSelectedAnchors.subjectGene,
    );
  });
});

describe("layoutDotplot — display domains, filters, colorBy, and diagnostics", () => {
  it("handles mixed full-length, non-zero data-extent, and unavailable sequences", () => {
    const prepared = mustPrepare(multiEvidenceDotplotDataset());
    const res = layoutDotplot(prepared, { width: 500, height: 400 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const geom = res.value;

    expect(geom.unavailable.query).toEqual([{ assemblyId: "aq", sequenceId: "Q3" }]);
    expect(geom.unavailable.subject).toEqual([]);
    // Q1 full-length [0, 1000) -> acc [0, 1000); Q2 data-extent [1000, 1500) -> acc [1000, 1500)
    expect(
      geom.querySequences.map((s) => [
        s.sequence.sequenceId,
        s.extentBasis,
        s.accumulatedStart,
        s.accumulatedEnd,
      ]),
    ).toEqual([
      ["Q1", "full-length", 0, 1000],
      ["Q2", "data-extent", 1000, 1500],
    ]);
    // q3 is [1000, 1500) with midpoint 1250 on Q2 whose displayDomain starts at 1000 -> accX = 1000 + (1250 - 1000) = 1250
    const pUnblocked = geom.points.find((p) => p.pairId === "p-unblocked")!;
    expect(pUnblocked.queryMidpoint).toBe(1250);
    expect(pUnblocked.accumulatedX).toBe(1250);
    expect(pUnblocked.orientation).toBe("unknown");
    expect(pUnblocked.blockId).toBeNull();
  });

  it("filters by sourceId, tag, blockIds, inBlockOnly, sequence IDs, and oneBestHit", () => {
    const prepared = mustPrepare(multiEvidenceDotplotDataset());

    const bySource = layoutDotplot(prepared, { width: 500, height: 400, sourceId: "src-a" });
    expect(bySource.ok).toBe(true);
    if (bySource.ok) {
      expect(bySource.value.points.map((p) => p.pairId)).toEqual(["p-fwd", "p-fwd-alt"]);
    }

    const byTag = layoutDotplot(prepared, { width: 500, height: 400, tag: "gold" });
    expect(byTag.ok).toBe(true);
    if (byTag.ok) {
      expect(byTag.value.points.map((p) => p.pairId)).toEqual(["p-fwd", "p-rev"]);
    }

    const bySourceAndTag = layoutDotplot(prepared, {
      width: 500,
      height: 400,
      sourceId: "src-a",
      tag: "gold",
    });
    expect(bySourceAndTag.ok).toBe(true);
    if (bySourceAndTag.ok) {
      expect(bySourceAndTag.value.points.map((p) => p.pairId)).toEqual(["p-fwd"]);
    }

    const inBlockOnly = layoutDotplot(prepared, { width: 500, height: 400, inBlockOnly: true });
    expect(inBlockOnly.ok).toBe(true);
    if (inBlockOnly.ok) {
      expect(inBlockOnly.value.points.map((p) => p.pairId)).toEqual([
        "p-fwd",
        "p-fwd-alt",
        "p-rev",
      ]);
    }

    const byBlock = layoutDotplot(prepared, { width: 500, height: 400, blockIds: ["blk-rev"] });
    expect(byBlock.ok).toBe(true);
    if (byBlock.ok) {
      expect(byBlock.value.points.map((p) => p.pairId)).toEqual(["p-rev"]);
    }

    const bySeqSubset = layoutDotplot(prepared, {
      width: 500,
      height: 400,
      querySequenceIds: ["Q1"],
      subjectSequenceIds: ["S1"],
    });
    expect(bySeqSubset.ok).toBe(true);
    if (bySeqSubset.ok) {
      expect(bySeqSubset.value.querySequences.map((s) => s.sequence.sequenceId)).toEqual(["Q1"]);
      expect(bySeqSubset.value.subjectSequences.map((s) => s.sequence.sequenceId)).toEqual(["S1"]);
      expect(bySeqSubset.value.points.map((p) => p.pairId)).toEqual(["p-fwd", "p-fwd-alt"]);
    }

    // oneBestHit using higher-is-better bitscore picks p-fwd-alt (250) over p-fwd (100) for q1
    const obhHigher = layoutDotplot(prepared, {
      width: 500,
      height: 400,
      oneBestHit: { scoreDefinitionId: "bitscore" },
    });
    expect(obhHigher.ok).toBe(true);
    if (obhHigher.ok) {
      expect(obhHigher.value.points.map((p) => p.pairId)).toEqual([
        "p-fwd-alt",
        "p-rev",
        "p-unblocked",
      ]);
      expect(obhHigher.value.oneBestHitCounts).toMatchObject({
        inputPairs: 4,
        retainedPairs: 3,
        droppedPairs: 1,
        unscoredPairs: 1,
      });
    }

    // oneBestHit using lower-is-better evalue + exclude unscored keeps only p-fwd (1e-50)
    const obhLower = layoutDotplot(prepared, {
      width: 500,
      height: 400,
      oneBestHit: { scoreDefinitionId: "evalue", missingScore: "exclude" },
    });
    expect(obhLower.ok).toBe(true);
    if (obhLower.ok) {
      expect(obhLower.value.points.map((p) => p.pairId)).toEqual(["p-fwd"]);
      expect(obhLower.value.oneBestHitCounts?.excludedUnscoredPairs).toBe(2);
    }
  });

  it("supports colorBy uniform, orientation, and score with explicit scoreRange and diagnostics", () => {
    const prepared = mustPrepare(multiEvidenceDotplotDataset());

    const uniformRes = layoutDotplot(prepared, { width: 500, height: 400 });
    expect(uniformRes.ok).toBe(true);
    if (uniformRes.ok) {
      expect(uniformRes.value.colorBy).toBe("uniform");
      expect(uniformRes.value.scoreDefinitionId).toBeNull();
      expect(uniformRes.value.scoreRange).toBeNull();
    }

    const orientRes = layoutDotplot(prepared, {
      width: 500,
      height: 400,
      colorBy: "orientation",
    });
    expect(orientRes.ok).toBe(true);
    if (orientRes.ok) {
      expect(orientRes.value.colorBy).toBe("orientation");
      expect(orientRes.value.points.map((p) => [p.pairId, p.orientation, p.blockId])).toEqual([
        ["p-fwd", "forward", "blk-fwd"],
        ["p-fwd-alt", "forward", "blk-fwd"],
        ["p-rev", "reverse", "blk-rev"],
        ["p-unblocked", "unknown", null],
      ]);
    }

    // colorBy="score" without scoreDefinitionId returns invalid-score diagnostic
    const missingDef = layoutDotplot(prepared, { width: 500, height: 400, colorBy: "score" });
    expect(missingDef.ok).toBe(false);
    if (!missingDef.ok) {
      expect(missingDef.diagnostics[0]?.code).toBe("invalid-score");
      expect(missingDef.diagnostics[0]?.path).toEqual(["scoreDefinitionId"]);
    }

    // colorBy="score" auto-derives range [50, 250] across finite scores, leaves unscored null
    const scoreAuto = layoutDotplot(prepared, {
      width: 500,
      height: 400,
      colorBy: "score",
      scoreDefinitionId: "bitscore",
    });
    expect(scoreAuto.ok).toBe(true);
    if (scoreAuto.ok) {
      expect(scoreAuto.value.scoreDirection).toBe("higher");
      expect(scoreAuto.value.scoreRange).toEqual({ min: 50, max: 250 });
      const byId = new Map(scoreAuto.value.points.map((p) => [p.pairId, p]));
      expect(byId.get("p-rev")?.normalizedScore).toBeCloseTo(0, 6);
      expect(byId.get("p-fwd")?.normalizedScore).toBeCloseTo(0.25, 6);
      expect(byId.get("p-fwd-alt")?.normalizedScore).toBeCloseTo(1, 6);
      expect(byId.get("p-unblocked")?.score).toBeNull();
      expect(byId.get("p-unblocked")?.normalizedScore).toBeNull();
    }

    // Explicit scoreRange clamps normalizedScore to [0, 1]
    const scoreExplicit = layoutDotplot(prepared, {
      width: 500,
      height: 400,
      colorBy: "score",
      scoreDefinitionId: "bitscore",
      scoreRange: { min: 100, max: 200 },
    });
    expect(scoreExplicit.ok).toBe(true);
    if (scoreExplicit.ok) {
      expect(scoreExplicit.value.scoreRange).toEqual({ min: 100, max: 200 });
      const byId = new Map(scoreExplicit.value.points.map((p) => [p.pairId, p]));
      expect(byId.get("p-rev")?.normalizedScore).toBe(0);
      expect(byId.get("p-fwd")?.normalizedScore).toBe(0);
      expect(byId.get("p-fwd-alt")?.normalizedScore).toBe(1);
    }

    // Invalid scoreRange (min > max)
    const badRange = layoutDotplot(prepared, {
      width: 500,
      height: 400,
      colorBy: "score",
      scoreDefinitionId: "bitscore",
      scoreRange: { min: 200, max: 100 },
    });
    expect(badRange.ok).toBe(false);
    if (!badRange.ok) {
      expect(badRange.diagnostics[0]?.code).toBe("invalid-interval");
    }
  });

  it("handles suspension, empty states, validation diagnostics, immutability, and forged handles", () => {
    const prepared = mustPrepare(evidenceDataset());

    // Insufficient size -> suspended with warning
    const suspended = layoutDotplot(prepared, { width: 20, height: 20 });
    expect(suspended.ok).toBe(true);
    if (suspended.ok) {
      expect(suspended.value.status).toBe("suspended");
      expect(suspended.value.reason).toBe("insufficient-size");
      expect(suspended.value.points).toEqual([]);
      expect(suspended.diagnostics[0]?.code).toBe("insufficient-size");
      expect(suspended.diagnostics[0]?.severity).toBe("warning");
    }

    // Empty dataset (no sequence extents) -> "No available extents"
    const emptyPrep = mustPrepare(emptyDataset());
    const emptyRes = layoutDotplot(emptyPrep, { width: 400, height: 400 });
    expect(emptyRes.ok).toBe(true);
    if (emptyRes.ok) {
      expect(emptyRes.value.status).toBe("ready");
      expect(emptyRes.value.emptyLabel).toBe("No available extents");
    }

    // Filtered out all pairs -> "No anchor pairs"
    const noPairsRes = layoutDotplot(prepared, { width: 400, height: 400, blockIds: [] });
    expect(noPairsRes.ok).toBe(true);
    if (noPairsRes.ok) {
      expect(noPairsRes.value.status).toBe("ready");
      expect(noPairsRes.value.emptyLabel).toBe("No anchor pairs");
    }

    // Zoomed into empty region -> "No visible pairs"
    const noVisibleRes = layoutDotplot(prepared, {
      width: 400,
      height: 400,
      xDomain: { start: 0, end: 1 },
      yDomain: { start: 0, end: 1 },
    });
    expect(noVisibleRes.ok).toBe(true);
    if (noVisibleRes.ok) {
      expect(noVisibleRes.value.status).toBe("ready");
      expect(noVisibleRes.value.emptyLabel).toBe("No visible pairs");
    }

    // Invalid xDomain / out-of-bounds
    const badInterval = layoutDotplot(prepared, {
      width: 400,
      height: 400,
      xDomain: { start: 100, end: 100 },
    });
    expect(badInterval.ok).toBe(false);
    if (!badInterval.ok) expect(badInterval.diagnostics[0]?.code).toBe("invalid-interval");

    const oob = layoutDotplot(prepared, {
      width: 400,
      height: 400,
      xDomain: { start: 0, end: 999_999_999 },
    });
    expect(oob.ok).toBe(false);
    if (!oob.ok) expect(oob.diagnostics[0]?.code).toBe("out-of-bounds");

    // Unknown filter references
    const badSource = layoutDotplot(prepared, { width: 400, height: 400, sourceId: "nope" });
    expect(badSource.ok).toBe(false);
    if (!badSource.ok) expect(badSource.diagnostics[0]?.code).toBe("unresolved-reference");

    const badBlock = layoutDotplot(prepared, { width: 400, height: 400, blockIds: ["nope"] });
    expect(badBlock.ok).toBe(false);
    if (!badBlock.ok) expect(badBlock.diagnostics[0]?.code).toBe("unresolved-reference");

    // Immutability
    const readyRes = layoutDotplot(prepared, { width: 400, height: 400 });
    expect(readyRes.ok).toBe(true);
    if (readyRes.ok) {
      expect(Object.isFrozen(readyRes.value)).toBe(true);
      expect(Object.isFrozen(readyRes.value.points)).toBe(true);
      expect(() => {
        (readyRes.value.points as unknown[]).push({});
      }).toThrow(TypeError);
    }

    // Forged handle -> invalid-prepared
    const forged = layoutDotplot({} as unknown as typeof prepared, { width: 400, height: 400 });
    expect(forged.ok).toBe(false);
    if (!forged.ok) expect(forged.diagnostics[0]?.code).toBe("invalid-prepared");
  });

  it("computes feature midpoints without overflow near Number.MAX_SAFE_INTEGER", () => {
    const start = Number.MAX_SAFE_INTEGER - 3;
    const end = Number.MAX_SAFE_INTEGER - 1;
    const ds: SyntenyDataset = {
      ...emptyDataset(),
      sequences: [
        { assemblyId: "aq", id: "Q1", label: "Q1", length: end },
        { assemblyId: "as", id: "S1", label: "S1", length: end },
      ],
      comparison: {
        query: { assemblyId: "aq", annotationSetId: "nq", sequenceIds: ["Q1"] },
        subject: { assemblyId: "as", annotationSetId: "ns", sequenceIds: ["S1"] },
      },
      features: [
        {
          annotationSetId: "nq",
          id: "q1",
          sequence: { assemblyId: "aq", sequenceId: "Q1" },
          start,
          end,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "ns",
          id: "s1",
          sequence: { assemblyId: "as", sequenceId: "S1" },
          start,
          end,
          kind: "gene",
          strand: "forward",
        },
      ],
      anchorPairs: [
        {
          id: "p1",
          query: { annotationSetId: "nq", featureId: "q1" },
          subject: { annotationSetId: "ns", featureId: "s1" },
        },
      ],
    };
    const prepared = mustPrepare(ds);
    const res = layoutDotplot(prepared, { width: 400, height: 400 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Exact midpoint is start + 1 = Number.MAX_SAFE_INTEGER - 2; 0.5 * (start + end) overflows and rounds to start + 2
    expect(res.value.points[0]!.queryMidpoint).toBe(start + 1);
    expect(res.value.points[0]!.subjectMidpoint).toBe(start + 1);
  });
});
