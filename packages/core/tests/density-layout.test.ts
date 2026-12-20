import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  densityBpToX,
  densityXToBp,
  interpolateDensityHexColor,
  layoutDensity,
  pickDensityBin,
  prepareDataset,
  type DensityLayoutOptions,
  type PreparedDataset,
  type SyntenyDataset,
} from "../src/index.js";
import { emptyDataset } from "./datasets.js";

function mustPrepare(dataset: SyntenyDataset): PreparedDataset {
  const res = prepareDataset(dataset);
  if (!res.ok) {
    throw new Error(`Unexpected prepare failure: ${JSON.stringify(res.diagnostics)}`);
  }
  return res.value;
}

function buildSyntheticDensityDataset(opts?: {
  readonly queryLength?: number | null;
  readonly subjectLength?: number | null;
  readonly queryFeatures?: Array<{
    id: string;
    start: number;
    end: number;
    strand?: "forward" | "reverse" | "unknown";
  }>;
  readonly subjectFeatures?: Array<{
    id: string;
    start: number;
    end: number;
    strand?: "forward" | "reverse" | "unknown";
  }>;
  readonly pairs?: Array<{ id: string; qId: string; sId: string }>;
}): SyntenyDataset {
  const base = emptyDataset();
  const queryLength = opts?.queryLength !== undefined ? opts.queryLength : 1000;
  const subjectLength = opts?.subjectLength !== undefined ? opts.subjectLength : 2000;
  const qFeats = opts?.queryFeatures ?? [];
  const sFeats = opts?.subjectFeatures ?? [];
  const pairs = opts?.pairs ?? [];

  return {
    ...base,
    sequences: [
      { assemblyId: "aq", id: "Q1", label: "Query Chr 1", length: queryLength },
      { assemblyId: "as", id: "S1", label: "Subject Chr 1", length: subjectLength },
    ],
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "nq", sequenceIds: ["Q1"] },
      subject: { assemblyId: "as", annotationSetId: "ns", sequenceIds: ["S1"] },
    },
    features: [
      ...qFeats.map((f) => ({
        annotationSetId: "nq",
        id: f.id,
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: f.start,
        end: f.end,
        kind: "gene",
        strand: f.strand ?? ("forward" as const),
      })),
      ...sFeats.map((f) => ({
        annotationSetId: "ns",
        id: f.id,
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: f.start,
        end: f.end,
        kind: "gene",
        strand: f.strand ?? ("forward" as const),
      })),
    ],
    anchorPairs: pairs.map((p) => ({
      id: p.id,
      query: { annotationSetId: "nq", featureId: p.qId },
      subject: { annotationSetId: "ns", featureId: p.sId },
    })),
    observations: [],
    blocks: [],
    memberships: [],
    sourceMappings: [],
  };
}

function loadM3ReferenceDataset(): {
  readonly prepared: PreparedDataset;
  readonly referenceResults: {
    readonly density: {
      readonly tiers: ReadonlyArray<{
        readonly label: string;
        readonly blockID: number;
        readonly queryFeatureCount: number;
        readonly densityRendered: boolean;
        readonly binCount: number;
        readonly bins: ReadonlyArray<{
          readonly index: number;
          readonly start: number;
          readonly end: number;
          readonly queryGeneCount: number;
          readonly anchorCount: number;
        }>;
        readonly initialMicroQueryBounds: {
          readonly chr: string;
          readonly start: number;
          readonly end: number;
        };
        readonly initialMicroSubjectBounds: {
          readonly chr: string;
          readonly start: number;
          readonly end: number;
        };
      }>;
    };
  };
} {
  const root = resolve(process.cwd(), "fixtures/reference/m3");
  const parseBed = (relPath: string, assemblyId: string, annotationSetId: string) =>
    readFileSync(resolve(root, relPath), "utf8")
      .trim()
      .split("\n")
      .map((line) => {
        const [chr, startStr, endStr, id, , strandRaw] = line.split("\t");
        const strand: "forward" | "reverse" | "unknown" =
          strandRaw === "+" ? "forward" : strandRaw === "-" ? "reverse" : "unknown";
        return {
          annotationSetId,
          id: id!,
          sequence: { assemblyId, sequenceId: chr! },
          start: Number(startStr),
          end: Number(endStr),
          kind: "gene",
          strand,
        };
      });

  const qFeatures = parseBed("inputs/query.bed", "aq", "nq");
  const sFeatures = parseBed("inputs/subject.bed", "as", "ns");
  const qById = new Set(qFeatures.map((f) => f.id));
  const sById = new Set(sFeatures.map((f) => f.id));

  const seenPairs = new Set<string>();
  const anchorPairs: SyntenyDataset["anchorPairs"] = [];
  for (const line of readFileSync(resolve(root, "inputs/lifted.anchors"), "utf8")
    .trim()
    .split("\n")) {
    if (line.startsWith("#")) continue;
    const [qId, sId] = line.split("\t");
    if (!qId || !sId || !qById.has(qId) || !sById.has(sId)) continue;
    const key = `${qId}\0${sId}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    anchorPairs.push({
      id: `pair-${anchorPairs.length + 1}`,
      query: { annotationSetId: "nq", featureId: qId },
      subject: { annotationSetId: "ns", featureId: sId },
    });
  }

  const base = emptyDataset();
  const dataset: SyntenyDataset = {
    ...base,
    datasetId: "m3-reference-density",
    revision: "rev-1",
    sequences: [
      { assemblyId: "aq", id: "Q1", length: null },
      { assemblyId: "aq", id: "Q2", length: null },
      { assemblyId: "as", id: "S1", length: null },
      { assemblyId: "as", id: "S2", length: null },
    ],
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "nq", sequenceIds: ["Q1", "Q2"] },
      subject: { assemblyId: "as", annotationSetId: "ns", sequenceIds: ["S1", "S2"] },
    },
    features: [...qFeatures, ...sFeatures],
    anchorPairs,
    observations: [],
    blocks: [],
    memberships: [],
    sourceMappings: [],
  };

  const referenceResults = JSON.parse(readFileSync(resolve(root, "raw/results.json"), "utf8"));
  return { prepared: mustPrepare(dataset), referenceResults };
}

describe("layoutDensity core contract", () => {
  it("never double-counts features touching or crossing half-open bin boundaries", () => {
    const prepared = mustPrepare(
      buildSyntheticDensityDataset({
        queryLength: 1000,
        queryFeatures: [
          { id: "f-touch-end", start: 0, end: 500 },
          { id: "f-touch-start", start: 500, end: 1000 },
          { id: "f-cross-boundary", start: 250, end: 750 },
          { id: "f-last-bp", start: 999, end: 1000 },
        ],
      }),
    );

    const res = layoutDensity(prepared, {
      width: 400,
      height: 100,
      binning: { mode: "fixed-count", count: 2 },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const g = res.value;
    expect(g.status).toBe("ready");
    expect(g.coordinateSystem).toBe("zero-based-half-open");
    expect(g.domain).toEqual({ start: 0, end: 1000 });
    expect(g.bins).toHaveLength(2);
    expect(g.bins[0]!.start).toBe(0);
    expect(g.bins[0]!.end).toBe(500);
    expect(g.bins[1]!.start).toBe(500);
    expect(g.bins[1]!.end).toBe(1000);
    // f-touch-end (start=0) + f-cross-boundary (start=250) => 2 in bin 0
    // f-touch-start (start=500) + f-last-bp (start=999) => 2 in bin 1
    expect(g.bins[0]!.count).toBe(2);
    expect(g.bins[1]!.count).toBe(2);
    expect(g.totalCount).toBe(4);
    expect(g.bins.reduce((acc, b) => acc + b.count, 0)).toBe(g.totalCount);
    expect(Object.isFrozen(g)).toBe(true);
    expect(Object.isFrozen(g.bins)).toBe(true);
  });

  it("matches M3-T01 ShinySyn density-bin reference counts and remains renderable for <100 features", () => {
    const { prepared, referenceResults } = loadM3ReferenceDataset();
    const block4 = referenceResults.density.tiers[2]!; // 1020 features on Q2 [100000, 609700)
    const block1 = referenceResults.density.tiers[3]!; // 120 features on Q1 [0, 119400)

    // 1. Exact fixed-size parity with ShinySyn's inclusive chunkSize (2389 on block1, 5098 on block4)
    const block1Exact = layoutDensity(prepared, {
      width: 800,
      height: 120,
      region: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 119400 },
      binning: { mode: "fixed-size", size: 2389 },
    });
    expect(block1Exact.ok).toBe(true);
    if (!block1Exact.ok) return;
    expect(block1Exact.value.bins.map((b) => b.count)).toEqual(
      block1.bins.map((b) => b.queryGeneCount),
    );
    expect(block1Exact.value.totalCount).toBe(120);

    const block4Exact = layoutDensity(prepared, {
      width: 800,
      height: 120,
      region: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 100000, end: 609700 },
      binning: { mode: "fixed-size", size: 5098 },
    });
    expect(block4Exact.ok).toBe(true);
    if (!block4Exact.ok) return;
    expect(block4Exact.value.bins.map((b) => b.count)).toEqual(
      block4.bins.map((b) => b.queryGeneCount),
    );
    expect(block4Exact.value.totalCount).toBe(1020);

    // 2. Exact anchor-count parity on block1 scoped to paired subject region S1 [0, 238800)
    const block1Anchors = layoutDensity(prepared, {
      width: 800,
      height: 120,
      metric: "anchor-count",
      region: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 119400 },
      pairedRegion: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 238800 },
      binning: { mode: "fixed-size", size: 2389 },
    });
    expect(block1Anchors.ok).toBe(true);
    if (!block1Anchors.ok) return;
    expect(block1Anchors.value.bins.map((b) => b.count)).toEqual(
      block1.bins.map((b) => b.anchorCount),
    );
    expect(block1Anchors.value.totalCount).toBe(130);

    // 3. Adaptive auto tiers under half-open semantics: >1000 => 100 bins, 101..1000 => 50 bins,
    //    51..100 => 10 bins (renderable!), <=50 => 5 bins (renderable!)
    const block4Auto = layoutDensity(prepared, {
      width: 800,
      height: 120,
      region: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 100000, end: 609700 },
    });
    expect(block4Auto.ok).toBe(true);
    if (block4Auto.ok) {
      expect(block4Auto.value.bins).toHaveLength(100);
      expect(block4Auto.value.totalCount).toBe(1020);
      expect(block4Auto.value.binSizeBp).toBe(5097);
    }

    const block1Auto = layoutDensity(prepared, {
      width: 800,
      height: 120,
      region: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 119400 },
    });
    expect(block1Auto.ok).toBe(true);
    if (block1Auto.ok) {
      expect(block1Auto.value.bins).toHaveLength(50);
      expect(block1Auto.value.totalCount).toBe(120);
      expect(block1Auto.value.binSizeBp).toBe(2388);
    }

    // Block 3 (65 features, suppressed in ShinySyn) -> renderable 10 bins in SynVista
    const block3Auto = layoutDensity(prepared, {
      width: 800,
      height: 120,
      region: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 0, end: 64400 },
    });
    expect(block3Auto.ok).toBe(true);
    if (block3Auto.ok) {
      expect(block3Auto.value.status).toBe("ready");
      expect(block3Auto.value.bins).toHaveLength(10);
      expect(block3Auto.value.totalCount).toBe(65);
    }

    // Block 2 (40 features, suppressed in ShinySyn) -> renderable 5 bins in SynVista
    const block2Auto = layoutDensity(prepared, {
      width: 800,
      height: 120,
      region: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 200000, end: 239400 },
    });
    expect(block2Auto.ok).toBe(true);
    if (block2Auto.ok) {
      expect(block2Auto.value.status).toBe("ready");
      expect(block2Auto.value.bins).toHaveLength(5);
      expect(block2Auto.value.totalCount).toBe(40);
    }
  });

  it("remains renderable for 0-feature intervals and clamps auto bins to >= 1 bp on tiny intervals", () => {
    const prepared = mustPrepare(
      buildSyntheticDensityDataset({
        queryLength: 500,
        queryFeatures: [],
      }),
    );

    // 0-feature interval in heatmap mode
    const zeroHeatmap = layoutDensity(prepared, {
      width: 400,
      height: 100,
      displayMode: "heatmap",
    });
    expect(zeroHeatmap.ok).toBe(true);
    if (!zeroHeatmap.ok) return;
    expect(zeroHeatmap.value.status).toBe("ready");
    expect(zeroHeatmap.value.emptyLabel).toBeNull();
    expect(zeroHeatmap.value.bins).toHaveLength(5);
    expect(zeroHeatmap.value.totalCount).toBe(0);
    expect(zeroHeatmap.value.maxCount).toBe(0);
    expect(zeroHeatmap.value.bins.every((b) => b.count === 0 && b.normalized === 0)).toBe(true);
    expect(
      zeroHeatmap.value.bins.every((b) => b.heatmapRect.width > 0 && b.heatmapRect.height > 0),
    ).toBe(true);

    // 0-feature interval in bars mode
    const zeroBars = layoutDensity(prepared, {
      width: 400,
      height: 100,
      displayMode: "bars",
    });
    expect(zeroBars.ok).toBe(true);
    if (!zeroBars.ok) return;
    expect(zeroBars.value.status).toBe("ready");
    expect(zeroBars.value.displayMode).toBe("bars");
    expect(zeroBars.value.bins).toHaveLength(5);
    expect(zeroBars.value.bins.every((b) => b.barRect.height === 0 && b.barRect.width > 0)).toBe(
      true,
    );

    // Tiny 2 bp interval -> clamped to 1 bp per bin (2 bins of 1 bp)
    const tiny = layoutDensity(prepared, {
      width: 400,
      height: 100,
      region: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 10, end: 12 },
    });
    expect(tiny.ok).toBe(true);
    if (!tiny.ok) return;
    expect(tiny.value.binSizeBp).toBe(1);
    expect(tiny.value.bins).toHaveLength(2);
    expect(tiny.value.bins[0]!.start).toBe(10);
    expect(tiny.value.bins[0]!.end).toBe(11);
    expect(tiny.value.bins[1]!.start).toBe(11);
    expect(tiny.value.bins[1]!.end).toBe(12);
  });

  it("supports subject side, anchor-count pairIds subset, bars geometry, and coordinate helpers", () => {
    const prepared = mustPrepare(
      buildSyntheticDensityDataset({
        queryLength: 1000,
        subjectLength: 2000,
        queryFeatures: [
          { id: "q1", start: 100, end: 200 },
          { id: "q2", start: 600, end: 700 },
        ],
        subjectFeatures: [
          { id: "s1", start: 100, end: 300 },
          { id: "s2", start: 1200, end: 1400 },
        ],
        pairs: [
          { id: "p1", qId: "q1", sId: "s1" },
          { id: "p2", qId: "q2", sId: "s1" },
          { id: "p3", qId: "q2", sId: "s2" },
        ],
      }),
    );

    const subjRes = layoutDensity(prepared, {
      width: 500,
      height: 120,
      side: "subject",
      metric: "anchor-count",
      displayMode: "bars",
      pairIds: ["p1", "p3"],
      binning: { mode: "fixed-count", count: 2 },
    });
    expect(subjRes.ok).toBe(true);
    if (!subjRes.ok) return;
    const g = subjRes.value;
    expect(g.side).toBe("subject");
    expect(g.sequence).toEqual({ assemblyId: "as", sequenceId: "S1" });
    expect(g.domain).toEqual({ start: 0, end: 2000 });
    expect(g.bins).toHaveLength(2);
    // p1 -> s1 (start 100 -> bin 0), p3 -> s2 (start 1200 -> bin 1); p2 excluded by pairIds
    expect(g.bins[0]!.count).toBe(1);
    expect(g.bins[1]!.count).toBe(1);
    expect(g.bins[0]!.barRect.height).toBeCloseTo(g.plotArea.height, 4);

    // Coordinate helpers & analytical bin picking
    const midX = densityBpToX(g, 500);
    expect(midX).not.toBeNull();
    expect(densityXToBp(g, midX!)).toBeCloseTo(500, 4);
    const hit = pickDensityBin(g, midX!, g.plotArea.y + g.plotArea.height / 2);
    expect(hit?.index).toBe(0);
    expect(pickDensityBin(g, -10, g.plotArea.y)).toBeNull();
  });

  it("reports structured diagnostics for invalid options, unknown pairIds, and insufficient size", () => {
    const prepared = mustPrepare(buildSyntheticDensityDataset({ queryLength: 1000 }));

    // Forged handle returns invalid-prepared
    const forged = layoutDensity({} as PreparedDataset, { width: 400, height: 100 });
    expect(forged.ok).toBe(false);
    if (!forged.ok) expect(forged.diagnostics[0]?.code).toBe("invalid-prepared");

    // Unknown pairId
    const badPair = layoutDensity(prepared, {
      width: 400,
      height: 100,
      metric: "anchor-count",
      pairIds: ["no-such-pair"],
    });
    expect(badPair.ok).toBe(false);
    if (!badPair.ok) expect(badPair.diagnostics[0]?.code).toBe("unresolved-reference");

    // Invalid binning combinations
    const badBinning = layoutDensity(prepared, {
      width: 400,
      height: 100,
      binning: { mode: "fixed-count" },
    });
    expect(badBinning.ok).toBe(false);
    if (!badBinning.ok) expect(badBinning.diagnostics[0]?.code).toBe("invalid-shape");

    // Zero-size / tiny container -> suspended with insufficient-size warning
    const suspended = layoutDensity(prepared, { width: 0, height: 100 });
    expect(suspended.ok).toBe(true);
    if (suspended.ok) {
      expect(suspended.value.status).toBe("suspended");
      expect(suspended.value.reason).toBe("insufficient-size");
      expect(suspended.diagnostics.some((d) => d.code === "insufficient-size")).toBe(true);
    }
  });

  it("never emits NaN hex strings from interpolateDensityHexColor on malformed hex inputs", () => {
    const validHex = /^#[0-9a-f]{6}$/;
    expect(interpolateDensityHexColor("#000000", "#ffffff", 0.5)).toMatch(validHex);
    expect(interpolateDensityHexColor("#09f", "#f90", 0.5)).toMatch(validHex);
    expect(interpolateDensityHexColor("not-a-color", "#ffffff", 0.5)).toMatch(validHex);
    expect(interpolateDensityHexColor("#zzzzzz", "", 0.5)).toMatch(validHex);
    expect(interpolateDensityHexColor("#12", "#1234567", Number.NaN)).toMatch(validHex);
    expect(interpolateDensityHexColor("not-a-color", "bad", 0.5)).not.toContain("NaN");
  });

  it("computes fixed-count bin boundaries accurately near Number.MAX_SAFE_INTEGER", () => {
    const nearMax = Number.MAX_SAFE_INTEGER - 2;
    const prepared = mustPrepare(buildSyntheticDensityDataset({ queryLength: nearMax }));
    const res = layoutDensity(prepared, {
      width: 400,
      height: 100,
      binning: { mode: "fixed-count", count: 7 },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.bins).toHaveLength(7);
    const spanBig = BigInt(nearMax);
    for (let i = 0; i < 7; i++) {
      expect(res.value.bins[i]!.start).toBe(Number((BigInt(i) * spanBig) / 7n));
      expect(res.value.bins[i]!.end).toBe(Number((BigInt(i + 1) * spanBig) / 7n));
    }
  });
});
