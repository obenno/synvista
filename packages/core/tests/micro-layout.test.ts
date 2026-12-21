import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  layoutMicro,
  prepareDataset,
  schemaVersion,
  type MicroPoint,
  type SyntenyDataset,
} from "../src/index.js";

function makeMicroDataset(overrides?: Partial<SyntenyDataset>): SyntenyDataset {
  return {
    schemaVersion,
    datasetId: "micro-test",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1", "S2"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", label: "Query Chr1", length: 50000 },
      { assemblyId: "as", id: "S1", label: "Subject Chr1", length: 100000 },
      { assemblyId: "as", id: "S2", label: "Subject Chr2", length: 100000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "qf1",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 3000,
        kind: "gene",
        strand: "forward",
        label: "GeneA",
      },
      {
        annotationSetId: "annq",
        id: "qf2",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 4000,
        end: 6000,
        kind: "gene",
        strand: "reverse",
        label: "GeneB",
      },
      {
        annotationSetId: "annq",
        id: "qf3",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 7000,
        end: 7020,
        kind: "gene",
        strand: "forward",
        label: "NarrowGene",
      },
      {
        annotationSetId: "annq",
        id: "qf4",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 8000,
        end: 9500,
        kind: "gene",
        strand: "unknown",
        label: "UnknownGene",
      },
      {
        annotationSetId: "annq",
        id: "qf_overlap",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 9800,
        end: 10500,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf1",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 10000,
        end: 14000,
        kind: "gene",
        strand: "forward",
        label: "SubjA",
      },
      {
        annotationSetId: "anns",
        id: "sf2",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 16000,
        end: 20000,
        kind: "gene",
        strand: "forward",
        label: "SubjB",
      },
      {
        annotationSetId: "anns",
        id: "sf3",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 22000,
        end: 25000,
        kind: "gene",
        strand: "unknown",
        label: "SubjU",
      },
      {
        annotationSetId: "anns",
        id: "sf_alt",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 28000,
        end: 30000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf_s2",
        sequence: { assemblyId: "as", sequenceId: "S2" },
        start: 5000,
        end: 7000,
        kind: "gene",
        strand: "reverse",
      },
    ],
    anchorPairs: [
      {
        id: "p_fwd",
        query: { annotationSetId: "annq", featureId: "qf1" },
        subject: { annotationSetId: "anns", featureId: "sf1" },
      },
      {
        id: "p_rev",
        query: { annotationSetId: "annq", featureId: "qf2" },
        subject: { annotationSetId: "anns", featureId: "sf2" },
      },
      {
        id: "p_unk",
        query: { annotationSetId: "annq", featureId: "qf4" },
        subject: { annotationSetId: "anns", featureId: "sf3" },
      },
      {
        id: "p_fwd_low",
        query: { annotationSetId: "annq", featureId: "qf1" },
        subject: { annotationSetId: "anns", featureId: "sf_alt" },
      },
    ],
    observations: [
      {
        id: "o1",
        pairId: "p_fwd",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "1",
        tags: [],
        scores: [{ raw: "900", definitionId: "score", numericValue: 900 }],
      },
      {
        id: "o2",
        pairId: "p_rev",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "2",
        tags: [],
        scores: [{ raw: "800", definitionId: "score", numericValue: 800 }],
      },
      {
        id: "o3",
        pairId: "p_unk",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "3",
        tags: [],
        scores: [{ raw: "700", definitionId: "score", numericValue: 700 }],
      },
      {
        id: "o4",
        pairId: "p_fwd_low",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "4",
        tags: [],
        scores: [{ raw: "300", definitionId: "score", numericValue: 300 }],
      },
    ],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "Synthetic Micro",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      { id: "score", name: "score", description: "Anchor score", units: null, direction: "higher" },
    ],
    provenance: { sourceIds: ["src1"], transformations: [] },
    ...overrides,
  };
}

function segmentsProperlyIntersect(
  a: MicroPoint,
  b: MicroPoint,
  c: MicroPoint,
  d: MicroPoint,
): boolean {
  const cross = (u: MicroPoint, v: MicroPoint, w: MicroPoint) =>
    (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  const eps = 1e-9;
  return (
    ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
    ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))
  );
}

function isSimplePolygon(points: readonly MicroPoint[]): boolean {
  const n = points.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = points[j]!;
      const d = points[(j + 1) % n]!;
      if (segmentsProperlyIntersect(a, b, c, d)) return false;
    }
  }
  return true;
}

function loadM3ReferenceDataset(): SyntenyDataset {
  const root = resolve(process.cwd(), "fixtures/reference/m3/inputs");
  const parseBed = (file: string, assemblyId: string, annotationSetId: string) => {
    const lines = readFileSync(resolve(root, file), "utf8").trim().split(/\r?\n/);
    const seqMax = new Map<string, number>();
    const features = lines.map((line) => {
      const [chr, s, e, gene, _score, strandRaw] = line.split("\t");
      const start = Number(s);
      const end = Number(e);
      seqMax.set(chr!, Math.max(seqMax.get(chr!) ?? 0, end));
      const strand: "forward" | "reverse" | "unknown" =
        strandRaw === "+" ? "forward" : strandRaw === "-" ? "reverse" : "unknown";
      return {
        annotationSetId,
        id: gene!,
        sequence: { assemblyId, sequenceId: chr! },
        start,
        end,
        kind: "gene",
        strand,
      };
    });
    return { features, seqMax };
  };

  const q = parseBed("query.bed", "aq", "annq");
  const s = parseBed("subject.bed", "as", "anns");
  const liftedLines = readFileSync(resolve(root, "lifted.anchors"), "utf8")
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.length > 0 && !l.startsWith("#"));

  const seenPairs = new Map<string, string>();
  const anchorPairs: SyntenyDataset["anchorPairs"] = [];
  const observations: SyntenyDataset["observations"] = [];
  liftedLines.forEach((line, idx) => {
    const [qGene, sGene, rawScore] = line.split("\t");
    const key = `${qGene}\0${sGene}`;
    let pairId = seenPairs.get(key);
    if (!pairId) {
      pairId = `pair_${anchorPairs.length + 1}`;
      seenPairs.set(key, pairId);
      anchorPairs.push({
        id: pairId,
        query: { annotationSetId: "annq", featureId: qGene! },
        subject: { annotationSetId: "anns", featureId: sGene! },
      });
    }
    observations.push({
      id: `obs_${idx + 1}`,
      pairId,
      sourceId: "lifted",
      sourceGroup: null,
      sourceRecord: String(idx + 1),
      tags: ["lifted"],
      scores: [{ raw: rawScore!, definitionId: "score", numericValue: Number(rawScore) }],
    });
  });

  const qSeqIds = [...q.seqMax.keys()];
  const sSeqIds = [...s.seqMax.keys()];

  return {
    schemaVersion,
    datasetId: "m3-reference-micro",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: qSeqIds },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: sSeqIds },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      ...qSeqIds.map((id) => ({ assemblyId: "aq", id, length: q.seqMax.get(id)! })),
      ...sSeqIds.map((id) => ({ assemblyId: "as", id, length: s.seqMax.get(id)! })),
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [...q.features, ...s.features],
    anchorPairs,
    observations,
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "lifted",
        kind: "file",
        label: "M3 Reference Lifted Anchors",
        uri: null,
        sha256: null,
        producer: { name: "ShinySyn", version: "0d48d7b" },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      { id: "score", name: "score", description: "Anchor score", units: null, direction: "higher" },
    ],
    provenance: { sourceIds: ["lifted"], transformations: [] },
  };
}

describe("layoutMicro", () => {
  it("lays out independent vs shared scale modes with configurable domain padding and per-track ticks", () => {
    const prepared = prepareDataset(makeMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const queryRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 };
    const subjectRegion = {
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 10000,
      end: 30000,
    };

    const indep = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion,
      subjectRegion,
      domainPaddingFraction: 0.05,
    });
    expect(indep.ok).toBe(true);
    if (!indep.ok || indep.value.status !== "ready") return;

    expect(indep.value.scaleMode).toBe("independent");
    expect(indep.value.subjectRegionDerived).toBe(false);
    expect(indep.value.queryTrack).not.toBeNull();
    expect(indep.value.subjectTrack).not.toBeNull();
    // Both tracks independently fit usable width (800 - 2*24 = 752)
    expect(indep.value.queryTrack!.width).toBeCloseTo(752, 6);
    expect(indep.value.subjectTrack!.width).toBeCloseTo(752, 6);
    // Subject span is 2x query span -> query scale is 2x subject scale
    expect(indep.value.queryTrack!.scale).toBeCloseTo(indep.value.subjectTrack!.scale * 2, 8);
    expect(indep.value.queryTrack!.ticks.length).toBeGreaterThan(0);
    expect(indep.value.subjectTrack!.ticks.length).toBeGreaterThan(0);
    expect(Object.isFrozen(indep.value)).toBe(true);
    expect(Object.isFrozen(indep.value.ribbons)).toBe(true);

    const shared = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion,
      subjectRegion,
      scaleMode: "shared",
      domainPaddingFraction: 0.05,
    });
    expect(shared.ok).toBe(true);
    if (!shared.ok || shared.value.status !== "ready") return;
    expect(shared.value.scaleMode).toBe("shared");
    expect(shared.value.queryTrack!.scale).toBeCloseTo(shared.value.subjectTrack!.scale, 10);
    expect(shared.value.queryTrack!.width).toBeCloseTo(shared.value.subjectTrack!.width / 2, 6);
  });

  it("renders arrow polygons by default with clean rect fallback for narrow and unknown-strand features, plus explicit rect mode", () => {
    const prepared = prepareDataset(makeMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const queryRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 };
    const res = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion,
      minArrowWidth: 10,
    });
    expect(res.ok).toBe(true);
    if (!res.ok || res.value.status !== "ready") return;

    const byId = new Map(res.value.queryFeatures.map((f) => [f.featureId, f]));
    // qf1: forward, wide -> 5-vertex arrow pointing right
    const qf1 = byId.get("qf1")!;
    expect(qf1.glyphKind).toBe("arrow");
    expect(qf1.fallbackToRect).toBe(false);
    expect(qf1.points).toHaveLength(5);
    expect(qf1.points[2]!.x).toBeCloseTo(qf1.x + qf1.width, 6);

    // qf2: reverse, wide -> 5-vertex arrow pointing left
    const qf2 = byId.get("qf2")!;
    expect(qf2.glyphKind).toBe("arrow");
    expect(qf2.fallbackToRect).toBe(false);
    expect(qf2.points).toHaveLength(5);
    expect(qf2.points[4]!.x).toBeCloseTo(qf2.x, 6);

    // qf3: narrow (20 bp out of ~10400 bp ~ 1.4 px < 10 px) -> rect fallback
    const qf3 = byId.get("qf3")!;
    expect(qf3.glyphKind).toBe("rect");
    expect(qf3.fallbackToRect).toBe(true);
    expect(qf3.points).toHaveLength(4);

    // qf4: unknown strand -> rect fallback even when wide
    const qf4 = byId.get("qf4")!;
    expect(qf4.strand).toBe("unknown");
    expect(qf4.glyphKind).toBe("rect");
    expect(qf4.fallbackToRect).toBe(true);
    expect(qf4.points).toHaveLength(4);

    // Explicit glyph: "rect"
    const rectMode = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion,
      glyph: "rect",
    });
    expect(rectMode.ok).toBe(true);
    if (!rectMode.ok || rectMode.value.status !== "ready") return;
    for (const f of rectMode.value.queryFeatures) {
      expect(f.glyphKind).toBe("rect");
      expect(f.fallbackToRect).toBe(false);
      expect(f.points).toHaveLength(4);
    }
  });

  it("respects regionMode contained (default) vs overlap", () => {
    const prepared = prepareDataset(makeMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const queryRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 };

    const contained = layoutMicro(prepared.value, { width: 800, height: 300, queryRegion });
    expect(contained.ok).toBe(true);
    if (!contained.ok) return;
    expect(contained.value.queryFeatures.map((f) => f.featureId)).not.toContain("qf_overlap");

    const overlap = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion,
      regionMode: "overlap",
    });
    expect(overlap.ok).toBe(true);
    if (!overlap.ok) return;
    expect(overlap.value.queryFeatures.map((f) => f.featureId)).toContain("qf_overlap");
  });

  it("auto-derives subjectRegion when omitted and emits structured warning when multiple subject sequences match", () => {
    const base = makeMicroDataset();
    const withMultiSubj: SyntenyDataset = {
      ...base,
      anchorPairs: [
        ...base.anchorPairs,
        {
          id: "p_s2",
          query: { annotationSetId: "annq", featureId: "qf2" },
          subject: { annotationSetId: "anns", featureId: "sf_s2" },
        },
      ],
    };
    const prepared = prepareDataset(withMultiSubj);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const res = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
    });
    expect(res.ok).toBe(true);
    if (!res.ok || res.value.status !== "ready") return;

    expect(res.value.subjectRegionDerived).toBe(true);
    expect(res.value.subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 10000,
      end: 30000,
    });
    expect(res.value.matchedSubjectSequences.map((s) => s.sequenceId)).toEqual(["S1", "S2"]);
    expect(
      res.diagnostics.some(
        (d) =>
          d.severity === "warning" &&
          d.path.join(".") === "subjectRegion" &&
          d.message.includes("multiple"),
      ),
    ).toBe(true);
  });

  it("decomposes twisted opposite-strand ribbons into 2 simple non-self-intersecting lobes with analytical crossing point", () => {
    const prepared = prepareDataset(makeMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const res = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
    });
    expect(res.ok).toBe(true);
    if (!res.ok || res.value.status !== "ready") return;

    const byPair = new Map(res.value.ribbons.map((r) => [r.pairId, r]));
    const fwd = byPair.get("p_fwd")!;
    expect(fwd.orientation).toBe("forward");
    expect(fwd.twisted).toBe(false);
    expect(fwd.dashed).toBe(false);
    expect(fwd.crossingPoint).toBeNull();
    expect(fwd.lobes).toHaveLength(1);
    expect(isSimplePolygon(fwd.lobes[0]!.points)).toBe(true);

    const rev = byPair.get("p_rev")!;
    expect(rev.orientation).toBe("reverse");
    expect(rev.twisted).toBe(true);
    expect(rev.dashed).toBe(false);
    expect(rev.crossingPoint).not.toBeNull();
    expect(rev.crossingPoint!.y).toBeGreaterThan(rev.bounds.y);
    expect(rev.crossingPoint!.y).toBeLessThan(rev.bounds.y + rev.bounds.height);
    expect(rev.lobes).toHaveLength(2);
    expect(isSimplePolygon(rev.lobes[0]!.points)).toBe(true);
    expect(isSimplePolygon(rev.lobes[1]!.points)).toBe(true);

    const unk = byPair.get("p_unk")!;
    expect(unk.orientation).toBe("unknown");
    expect(unk.twisted).toBe(false);
    expect(unk.dashed).toBe(true);
    expect(unk.crossingPoint).toBeNull();
    expect(unk.lobes).toHaveLength(1);
  });

  it("supports pairIds and opt-in oneBestHit delegation before auto-deriving subjectRegion", () => {
    const prepared = prepareDataset(makeMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const reduced = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
      oneBestHit: { scoreDefinitionId: "score" },
    });
    expect(reduced.ok).toBe(true);
    if (!reduced.ok || reduced.value.status !== "ready") return;

    expect(reduced.value.oneBestHitApplied).toBe(true);
    expect(reduced.value.oneBestHitCounts).toEqual({
      inputPairs: 4,
      retainedPairs: 3,
      droppedPairs: 1,
      queryFeatures: 3,
      tiedQueries: 0,
      unscoredPairs: 0,
      excludedUnscoredPairs: 0,
    });
    // p_fwd_low (sf_alt 28000..30000) was dropped before auto-deriving subjectRegion -> ends at 25000!
    expect(reduced.value.subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 10000,
      end: 25000,
    });
    expect(reduced.value.ribbons.map((r) => r.pairId)).toEqual(["p_fwd", "p_rev", "p_unk"]);

    const filtered = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
      pairIds: ["p_rev"],
    });
    expect(filtered.ok).toBe(true);
    if (!filtered.ok || filtered.value.status !== "ready") return;
    expect(filtered.value.ribbons.map((r) => r.pairId)).toEqual(["p_rev"]);
    expect(filtered.value.subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 16000,
      end: 20000,
    });
  });

  it("suspends cleanly on insufficient size and validates invalid inputs", () => {
    const prepared = prepareDataset(makeMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const queryRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 };
    const suspended = layoutMicro(prepared.value, { width: 20, height: 20, queryRegion });
    expect(suspended.ok).toBe(true);
    if (!suspended.ok) return;
    expect(suspended.value.status).toBe("suspended");
    expect(suspended.value.reason).toBe("insufficient-size");
    expect(suspended.diagnostics[0]?.code).toBe("insufficient-size");

    const badInterval = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 500, end: 500 },
    });
    expect(badInterval.ok).toBe(false);
    if (!badInterval.ok) expect(badInterval.diagnostics[0]?.code).toBe("invalid-interval");

    const badSeq = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "MISSING" }, start: 0, end: 100 },
    });
    expect(badSeq.ok).toBe(false);
    if (!badSeq.ok) expect(badSeq.diagnostics[0]?.code).toBe("role-mismatch");
  });

  it("matches M3-T01 ShinySyn microsynteny reference fixtures (oneBestHit OFF/ON, brush, center, unknown strand correction)", () => {
    const dataset = loadM3ReferenceDataset();
    const prepared = prepareDataset(dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    // 1. Click 3: block 1 initial micro window Q1 [110000, 119400), oneBestHit OFF
    const offRes = layoutMicro(prepared.value, {
      width: 800,
      height: 320,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 110000, end: 119400 },
    });
    expect(offRes.ok).toBe(true);
    if (!offRes.ok || offRes.value.status !== "ready") return;
    expect(offRes.value.queryFeatures).toHaveLength(10);
    expect(offRes.value.subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 218000,
      end: 238800,
    });
    expect(offRes.value.subjectFeatures).toHaveLength(11);
    expect(offRes.value.ribbons).toHaveLength(14);
    // Documented M3 correction: q1_111 has '.' strand -> explicit "unknown" strand + rect fallback
    const q111 = offRes.value.queryFeatures.find((f) => f.featureId === "q1_111")!;
    expect(q111.strand).toBe("unknown");
    expect(q111.glyphKind).toBe("rect");
    expect(q111.fallbackToRect).toBe(true);

    // 2. Click 4: block 1 initial micro window Q1 [110000, 119400), oneBestHit ON
    const onRes = layoutMicro(prepared.value, {
      width: 800,
      height: 320,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 110000, end: 119400 },
      oneBestHit: { scoreDefinitionId: "score", sourceId: "lifted" },
    });
    expect(onRes.ok).toBe(true);
    if (!onRes.ok || onRes.value.status !== "ready") return;
    expect(onRes.value.queryFeatures).toHaveLength(10);
    expect(onRes.value.subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 220000,
      end: 238800,
    });
    expect(onRes.value.subjectFeatures).toHaveLength(10);
    expect(onRes.value.ribbons).toHaveLength(10);
    const byQuery = new Map(
      onRes.value.ribbons.map((r) => [r.queryFeature.featureId, r.subjectFeature.featureId]),
    );
    expect(byQuery.get("q1_114")).toBe("s1_115");
    expect(byQuery.get("q1_116")).toBe("s1_116");

    // 3. Density brush window Q1 [22000, 33400) -> auto-derived S1 [44000, 66800)
    const brushRes = layoutMicro(prepared.value, {
      width: 800,
      height: 320,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 22000, end: 33400 },
    });
    expect(brushRes.ok).toBe(true);
    if (!brushRes.ok || brushRes.value.status !== "ready") return;
    expect(brushRes.value.queryFeatures.map((f) => f.featureId)).toEqual([
      "q1_023",
      "q1_024",
      "q1_025",
      "q1_026",
      "q1_027",
      "q1_028",
      "q1_029",
      "q1_030",
      "q1_031",
      "q1_032",
      "q1_033",
      "q1_034",
    ]);
    expect(brushRes.value.subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 44000,
      end: 66800,
    });
    expect(brushRes.value.ribbons).toHaveLength(12);

    // 4. Center window Q1 [3000, 14400) with oneBestHit ON -> auto-derived S1 [6000, 28800), 12 ribbons
    const centerRes = layoutMicro(prepared.value, {
      width: 800,
      height: 320,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 3000, end: 14400 },
      oneBestHit: { scoreDefinitionId: "score", sourceId: "lifted" },
    });
    expect(centerRes.ok).toBe(true);
    if (!centerRes.ok || centerRes.value.status !== "ready") return;
    expect(centerRes.value.queryFeatures.map((f) => f.featureId)).toEqual([
      "q1_004",
      "q1_005",
      "q1_006",
      "q1_007",
      "q1_008",
      "q1_009",
      "q1_010",
      "q1_011",
      "q1_012",
      "q1_013",
      "q1_014",
      "q1_015",
    ]);
    expect(centerRes.value.subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 6000,
      end: 28800,
    });
    expect(centerRes.value.ribbons).toHaveLength(12);
  });

  it("filters candidates to explicit subjectRegion under regionMode before reduceOneBestHit", () => {
    const ds: SyntenyDataset = {
      schemaVersion,
      datasetId: "micro-explicit-subject-obh",
      revision: "r1",
      coordinateSystem: "zero-based-half-open",
      comparison: {
        query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1"] },
        subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1", "S2"] },
      },
      assemblies: [
        { id: "aq", accession: null },
        { id: "as", accession: null },
      ],
      sequences: [
        { assemblyId: "aq", id: "Q1", label: "Q1", length: 20000 },
        { assemblyId: "as", id: "S1", label: "S1", length: 20000 },
        { assemblyId: "as", id: "S2", label: "S2", length: 20000 },
      ],
      annotationSets: [
        { id: "annq", assemblyId: "aq", version: null },
        { id: "anns", assemblyId: "as", version: null },
      ],
      features: [
        {
          annotationSetId: "annq",
          id: "qf1",
          sequence: { assemblyId: "aq", sequenceId: "Q1" },
          start: 1000,
          end: 3000,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "anns",
          id: "sf_in",
          sequence: { assemblyId: "as", sequenceId: "S1" },
          start: 1000,
          end: 3000,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "anns",
          id: "sf_edge",
          sequence: { assemblyId: "as", sequenceId: "S1" },
          start: 9500,
          end: 10500,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "anns",
          id: "sf_out",
          sequence: { assemblyId: "as", sequenceId: "S2" },
          start: 1000,
          end: 3000,
          kind: "gene",
          strand: "forward",
        },
      ],
      anchorPairs: [
        {
          id: "p_in",
          query: { annotationSetId: "annq", featureId: "qf1" },
          subject: { annotationSetId: "anns", featureId: "sf_in" },
        },
        {
          id: "p_edge",
          query: { annotationSetId: "annq", featureId: "qf1" },
          subject: { annotationSetId: "anns", featureId: "sf_edge" },
        },
        {
          id: "p_out",
          query: { annotationSetId: "annq", featureId: "qf1" },
          subject: { annotationSetId: "anns", featureId: "sf_out" },
        },
      ],
      observations: [
        {
          id: "obs_in",
          pairId: "p_in",
          sourceId: "src1",
          sourceGroup: null,
          sourceRecord: null,
          tags: [],
          scores: [{ raw: "50", definitionId: "score", numericValue: 50 }],
        },
        {
          id: "obs_edge",
          pairId: "p_edge",
          sourceId: "src1",
          sourceGroup: null,
          sourceRecord: null,
          tags: [],
          scores: [{ raw: "80", definitionId: "score", numericValue: 80 }],
        },
        {
          id: "obs_out",
          pairId: "p_out",
          sourceId: "src1",
          sourceGroup: null,
          sourceRecord: null,
          tags: [],
          scores: [{ raw: "99", definitionId: "score", numericValue: 99 }],
        },
      ],
      blocks: [],
      memberships: [],
      sources: [
        {
          id: "src1",
          kind: "synthetic",
          label: "Test",
          uri: null,
          sha256: null,
          producer: { name: null, version: null },
        },
      ],
      sourceGroups: [],
      sourceMappings: [],
      scoreDefinitions: [
        {
          id: "score",
          name: "Score",
          description: "Anchor score",
          units: null,
          direction: "higher",
        },
      ],
      provenance: { sourceIds: ["src1"], transformations: [] },
    };

    const prepared = prepareDataset(ds);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const queryRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 };
    const subjectRegion = {
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 0,
      end: 10000,
    };

    // contained: only p_in lies within S1 [0, 10000); higher-scoring p_out (S2) & p_edge (partially outside) must not drop p_in
    const containedRes = layoutMicro(prepared.value, {
      width: 640,
      height: 300,
      queryRegion,
      subjectRegion,
      regionMode: "contained",
      oneBestHit: { scoreDefinitionId: "score" },
    });
    expect(containedRes.ok).toBe(true);
    if (!containedRes.ok || containedRes.value.status !== "ready") return;
    expect(containedRes.value.ribbons.map((r) => r.pairId)).toEqual(["p_in"]);
    expect(containedRes.value.oneBestHitCounts).toEqual({
      inputPairs: 1,
      retainedPairs: 1,
      droppedPairs: 0,
      queryFeatures: 1,
      tiedQueries: 0,
      unscoredPairs: 0,
      excludedUnscoredPairs: 0,
    });

    // overlap: p_in (50) and p_edge (80) overlap S1 [0, 10000); p_out (99, S2) is still excluded
    const overlapRes = layoutMicro(prepared.value, {
      width: 640,
      height: 300,
      queryRegion,
      subjectRegion,
      regionMode: "overlap",
      oneBestHit: { scoreDefinitionId: "score" },
    });
    expect(overlapRes.ok).toBe(true);
    if (!overlapRes.ok || overlapRes.value.status !== "ready") return;
    expect(overlapRes.value.ribbons.map((r) => r.pairId)).toEqual(["p_edge"]);
    expect(overlapRes.value.oneBestHitCounts).toEqual({
      inputPairs: 2,
      retainedPairs: 1,
      droppedPairs: 1,
      queryFeatures: 1,
      tiedQueries: 0,
      unscoredPairs: 0,
      excludedUnscoredPairs: 0,
    });

    // Explicit caller-supplied oneBestHit.pairIds is still honored verbatim
    const explicitPairIdsRes = layoutMicro(prepared.value, {
      width: 640,
      height: 300,
      queryRegion,
      subjectRegion,
      regionMode: "contained",
      oneBestHit: { scoreDefinitionId: "score", pairIds: ["p_in", "p_out"] },
    });
    expect(explicitPairIdsRes.ok).toBe(true);
    if (!explicitPairIdsRes.ok || explicitPairIdsRes.value.status !== "ready") return;
    expect(explicitPairIdsRes.value.ribbons).toHaveLength(0);
    expect(explicitPairIdsRes.value.oneBestHitCounts?.inputPairs).toBe(2);
  });

  it("attaches microsynteny ribbon edges flush to arrow shaft vertices without overhanging sloped arrowheads", () => {
    const prepared = prepareDataset(makeMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const queryRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 };
    const arrowRes = layoutMicro(prepared.value, {
      width: 800,
      height: 300,
      queryRegion,
      glyph: "arrow",
    });
    expect(arrowRes.ok).toBe(true);
    if (!arrowRes.ok || arrowRes.value.status !== "ready") return;

    const qById = new Map(arrowRes.value.queryFeatures.map((f) => [f.featureId, f]));
    const sById = new Map(arrowRes.value.subjectFeatures.map((f) => [f.featureId, f]));
    const rById = new Map(arrowRes.value.ribbons.map((r) => [r.pairId, r]));

    // Forward arrow (qf1 -> sf1): top edge attaches to [points[0].x, points[1].x] (x1 - headLen), not full x1 tip
    const qf1 = qById.get("qf1")!;
    const sf1 = sById.get("sf1")!;
    const fwd = rById.get("p_fwd")!;
    expect(qf1.glyphKind).toBe("arrow");
    expect(sf1.glyphKind).toBe("arrow");
    const fwdM = fwd.commands[0]!;
    const fwdC1 = fwd.commands[1]!;
    const fwdL = fwd.commands[2]!;
    const fwdC2 = fwd.commands[3]!;
    expect(fwdM.type === "M" && fwdM.x).toBeCloseTo(qf1.points[0]!.x, 6);
    expect(fwdC2.type === "C" && fwdC2.x).toBeCloseTo(qf1.points[1]!.x, 6);
    expect(qf1.points[1]!.x).toBeLessThan(qf1.x + qf1.width);
    expect(fwdC1.type === "C" && fwdC1.x).toBeCloseTo(sf1.points[0]!.x, 6);
    expect(fwdL.type === "L" && fwdL.x).toBeCloseTo(sf1.points[1]!.x, 6);

    // Reverse arrow (qf2 reverse -> sf2 forward, twisted): query attaches to [x0 + headLen, x1]
    const qf2 = qById.get("qf2")!;
    const sf2 = sById.get("sf2")!;
    const rev = rById.get("p_rev")!;
    expect(qf2.glyphKind).toBe("arrow");
    expect(qf2.points[0]!.x).toBeGreaterThan(qf2.x);
    const revM = rev.commands[0]!;
    const revC1 = rev.commands[1]!;
    const revL = rev.commands[2]!;
    const revC2 = rev.commands[3]!;
    expect(revM.type === "M" && revM.x).toBeCloseTo(qf2.points[0]!.x, 6);
    expect(revC2.type === "C" && revC2.x).toBeCloseTo(qf2.points[1]!.x, 6);
    // Twisted bottom swaps subject attachment endpoints [sf2.points[1].x, sf2.points[0].x]
    expect(revC1.type === "C" && revC1.x).toBeCloseTo(sf2.points[1]!.x, 6);
    expect(revL.type === "L" && revL.x).toBeCloseTo(sf2.points[0]!.x, 6);

    // Rect glyph (unknown strand qf4 -> sf3): attaches across full [x, x + width]
    const qf4 = qById.get("qf4")!;
    const unk = rById.get("p_unk")!;
    expect(qf4.glyphKind).toBe("rect");
    const unkM = unk.commands[0]!;
    const unkC2 = unk.commands[3]!;
    expect(unkM.type === "M" && unkM.x).toBeCloseTo(qf4.x, 6);
    expect(unkC2.type === "C" && unkC2.x).toBeCloseTo(qf4.x + qf4.width, 6);
  });
});
