import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  circularChordWindingNumber,
  decomposeCircularChord,
  distanceToCircularChordBoundary,
  hitTestCircularChord,
  layoutCircular,
  pickCircularChord,
  prepareDataset,
  type CircularChord,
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
 * Builds the exact M3 reference dataset (matching fixtures/reference/m3/raw/results.json
 * circular macro coordinates under canonical zero-based half-open [start, end) semantics
 * per fixtures/reference/m3/correction-ledger.json).
 */
function m3ReferenceDataset(): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: "m3-circular-ref",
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
      { assemblyId: "M3Query", id: "Q1", label: "Query Chr 1", length: 239400 },
      { assemblyId: "M3Query", id: "Q2", label: "Query Chr 2", length: 609700 },
      { assemblyId: "M3Subject", id: "S1", label: "Subject Chr 1", length: 428800 },
      { assemblyId: "M3Subject", id: "S2", label: "Subject Chr 2", length: 1219400 },
    ],
    annotationSets: [
      { id: "annQ", assemblyId: "M3Query", version: null },
      { id: "annS", assemblyId: "M3Subject", version: null },
    ],
    features: [],
    anchorPairs: [],
    observations: [],
    blocks: [
      {
        id: "block-1",
        query: { sequence: { assemblyId: "M3Query", sequenceId: "Q1" }, start: 0, end: 119400 },
        subject: { sequence: { assemblyId: "M3Subject", sequenceId: "S1" }, start: 0, end: 238800 },
        orientation: "forward",
        membershipCoverage: "unavailable",
        sourceIds: ["m3-ref"],
        metrics: [],
      },
      {
        id: "block-2",
        query: {
          sequence: { assemblyId: "M3Query", sequenceId: "Q1" },
          start: 200000,
          end: 239400,
        },
        subject: { sequence: { assemblyId: "M3Subject", sequenceId: "S2" }, start: 0, end: 78800 },
        orientation: "reverse",
        membershipCoverage: "unavailable",
        sourceIds: ["m3-ref"],
        metrics: [],
      },
      {
        id: "block-3",
        query: { sequence: { assemblyId: "M3Query", sequenceId: "Q2" }, start: 0, end: 64400 },
        subject: {
          sequence: { assemblyId: "M3Subject", sequenceId: "S1" },
          start: 300000,
          end: 428800,
        },
        orientation: "forward",
        membershipCoverage: "unavailable",
        sourceIds: ["m3-ref"],
        metrics: [],
      },
      {
        id: "block-4",
        query: {
          sequence: { assemblyId: "M3Query", sequenceId: "Q2" },
          start: 100000,
          end: 609700,
        },
        subject: {
          sequence: { assemblyId: "M3Subject", sequenceId: "S2" },
          start: 200000,
          end: 1219400,
        },
        orientation: "forward",
        membershipCoverage: "unavailable",
        sourceIds: ["m3-ref"],
        metrics: [],
      },
    ],
    memberships: [],
    sources: [
      {
        id: "m3-ref",
        kind: "synthetic",
        label: "M3 Reference Circular Fixture",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["m3-ref"], transformations: [] },
  };
}

function multiOrientationDataset(): SyntenyDataset {
  const ds = m3ReferenceDataset();
  ds.datasetId = "multi-orient-circular";
  ds.blocks.push({
    id: "block-unk",
    query: { sequence: { assemblyId: "M3Query", sequenceId: "Q1" }, start: 130000, end: 180000 },
    subject: {
      sequence: { assemblyId: "M3Subject", sequenceId: "S2" },
      start: 90000,
      end: 180000,
    },
    orientation: "unknown",
    membershipCoverage: "unavailable",
    sourceIds: ["m3-ref"],
    metrics: [],
  });
  return ds;
}

function crossDiameterDataset(): SyntenyDataset {
  return {
    ...emptyDataset(),
    datasetId: "cross-diameter",
    sequences: [
      { assemblyId: "aq", id: "chr1", length: 1000 },
      { assemblyId: "as", id: "chr1", length: 1000 },
    ],
    blocks: [
      {
        id: "diam-rev",
        query: { sequence: { assemblyId: "aq", sequenceId: "chr1" }, start: 200, end: 800 },
        subject: { sequence: { assemblyId: "as", sequenceId: "chr1" }, start: 200, end: 800 },
        orientation: "reverse",
        membershipCoverage: "unavailable",
        sourceIds: ["manual"],
        metrics: [],
      },
    ],
  };
}

function polygonSignedArea(
  points: ReadonlyArray<{ readonly x: number; readonly y: number }>,
): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return 0.5 * area;
}

function meshTriangleAreaSum(
  localVertices: Float32Array,
  indices: Uint32Array,
): { totalArea: number; minTriArea: number } {
  let totalArea = 0;
  let minTriArea = Number.POSITIVE_INFINITY;
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i]! * 2;
    const i1 = indices[i + 1]! * 2;
    const i2 = indices[i + 2]! * 2;
    const ax = localVertices[i0]!;
    const ay = localVertices[i0 + 1]!;
    const bx = localVertices[i1]!;
    const by = localVertices[i1 + 1]!;
    const cx = localVertices[i2]!;
    const cy = localVertices[i2 + 1]!;
    const triArea = 0.5 * ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    totalArea += triArea;
    if (triArea < minTriArea) minTriArea = triArea;
  }
  return { totalArea, minTriArea };
}

describe("layoutCircular — geometric conservation & arcAllocation modes", () => {
  it("conserves base-pair-to-angle proportionality across query and subject in shared-scale (default)", () => {
    const prepared = mustPrepare(m3ReferenceDataset());
    const res = layoutCircular(prepared, { width: 800, height: 800 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const g = res.value;

    expect(g.status).toBe("ready");
    expect(g.arcAllocation).toBe("shared-scale");
    expect(g.queryRadiansPerBp).toBeGreaterThan(0);
    expect(g.subjectRadiansPerBp).toBeCloseTo(g.queryRadiansPerBp, 12);
    expect(g.arcs).toHaveLength(4);
    expect(g.chords).toHaveLength(4);
    expect(g.emptyLabel).toBeNull();

    // Exact proportionality: equal bp -> equal arc length across query and subject
    const q1 = g.arcs.find((a) => a.side === "query" && a.sequence.sequenceId === "Q1")!;
    const q2 = g.arcs.find((a) => a.side === "query" && a.sequence.sequenceId === "Q2")!;
    const s1 = g.arcs.find((a) => a.side === "subject" && a.sequence.sequenceId === "S1")!;
    const s2 = g.arcs.find((a) => a.side === "subject" && a.sequence.sequenceId === "S2")!;

    expect((q2.endAngle - q2.startAngle) / (q1.endAngle - q1.startAngle)).toBeCloseTo(
      609700 / 239400,
      12,
    );
    expect((s1.endAngle - s1.startAngle) / (q1.endAngle - q1.startAngle)).toBeCloseTo(
      428800 / 239400,
      12,
    );
    expect((s2.endAngle - s2.startAngle) / (q2.endAngle - q2.startAngle)).toBeCloseTo(
      1219400 / 609700,
      12,
    );

    // Non-overlapping strictly increasing arcs summing with gaps to exactly 2*PI
    const sortedArcs = [...g.arcs].sort((a, b) => a.startAngle - b.startAngle);
    for (let i = 0; i < sortedArcs.length; i++) {
      const curr = sortedArcs[i]!;
      expect(curr.endAngle).toBeGreaterThan(curr.startAngle);
      if (i > 0) {
        expect(curr.startAngle).toBeGreaterThan(sortedArcs[i - 1]!.endAngle);
      }
    }
    const arcSpanSum = sortedArcs.reduce((acc, a) => acc + (a.endAngle - a.startAngle), 0);
    const totalGaps = 2 * g.effectiveRoleGapAngle + 2 * g.effectiveGapAngle;
    expect(arcSpanSum + totalGaps).toBeCloseTo(2 * Math.PI, 12);

    // Explicit sequence labels, extentBasis, radial ticks, and upright labels in [-90, 90]
    expect(q1.label).toBe("Query Chr 1");
    expect(q1.extentBasis).toBe("full-length");
    for (const arc of g.arcs) {
      expect(arc.labelAnchor.rotationDeg).toBeGreaterThanOrEqual(-90);
      expect(arc.labelAnchor.rotationDeg).toBeLessThanOrEqual(90);
      expect(arc.ticks.length).toBeGreaterThan(0);
      for (let i = 0; i < arc.ticks.length; i++) {
        const tick = arc.ticks[i]!;
        expect(tick.angle).toBeGreaterThanOrEqual(arc.startAngle - 1e-12);
        expect(tick.angle).toBeLessThanOrEqual(arc.endAngle + 1e-12);
        expect(tick.rotationDeg).toBeGreaterThanOrEqual(-90);
        expect(tick.rotationDeg).toBeLessThanOrEqual(90);
        if (i > 0) {
          expect(tick.position).toBeGreaterThan(arc.ticks[i - 1]!.position);
        }
      }
    }

    // Immutability: deep-frozen output
    expect(Object.isFrozen(g)).toBe(true);
    expect(Object.isFrozen(g.arcs)).toBe(true);
    expect(Object.isFrozen(g.chords)).toBe(true);
    expect(Object.isFrozen(g.chords[0]!.commands)).toBe(true);
    expect(Object.isFrozen(g.chords[0]!.lobes)).toBe(true);
  });

  it("matches M3-T01 ShinySyn circular reference fixture in half-circle mode (modulo half-open coordinate correction)", () => {
    const refPath = resolve(process.cwd(), "fixtures/reference/m3/raw/results.json");
    const ledgerPath = resolve(process.cwd(), "fixtures/reference/m3/correction-ledger.json");
    const refResults = JSON.parse(readFileSync(refPath, "utf8")) as {
      circular: {
        dom: {
          queryArcs: Array<{
            chr: string;
            startAngle: number;
            endAngle: number;
            padAngle: number;
            ticks: Array<{ value: number; angle: number }>;
          }>;
          subjectArcs: Array<{
            chr: string;
            startAngle: number;
            endAngle: number;
            padAngle: number;
            ticks: Array<{ value: number; angle: number }>;
          }>;
          chords: Array<{
            blockID: number;
            orientation: string;
            source: { startAngle: number; endAngle: number };
            target: { startAngle: number; endAngle: number };
          }>;
        };
      };
    };
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8")) as {
      entries: Record<
        string,
        { synvista: { queryDataExtents?: number[]; subjectDataExtents?: number[] } }
      >;
    };
    expect(ledger.entries["half-open-genomic-intervals"]?.synvista.queryDataExtents).toEqual([
      239400, 609700,
    ]);
    expect(ledger.entries["half-open-genomic-intervals"]?.synvista.subjectDataExtents).toEqual([
      428800, 1219400,
    ]);

    const prepared = mustPrepare(m3ReferenceDataset());
    // Match ShinySyn geometry parameters: 800x800, padding=60, ringThickness=10, half-circle
    const res = layoutCircular(prepared, {
      width: 800,
      height: 800,
      padding: 60,
      ringThickness: 10,
      arcAllocation: "half-circle",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const g = res.value;

    expect(g.outerRadius).toBe(340);
    expect(g.innerRadius).toBe(330);
    expect(g.chordRadius).toBe(329);
    expect(g.effectiveGapAngle).toBeCloseTo(5 / 330, 12);

    // Compare arcs against ShinySyn reference (drawn arc = slotStart + pad/2 .. slotEnd - pad/2)
    // Tolerance 1e-4 rad accounts strictly for the documented +1 inclusive bp vs half-open correction (1 / 849100 ~ 1.2e-6)
    for (const refQ of refResults.circular.dom.queryArcs) {
      const arc = g.arcs.find((a) => a.side === "query" && a.sequence.sequenceId === refQ.chr)!;
      expect(arc.startAngle).toBeCloseTo(refQ.startAngle + refQ.padAngle / 2, 4);
      expect(arc.endAngle).toBeCloseTo(refQ.endAngle - refQ.padAngle / 2, 4);
      expect(arc.ticks.length).toBe(refQ.ticks.length);
      expect(arc.ticks.map((t) => t.position)).toEqual(refQ.ticks.map((t) => t.value));
    }
    for (const refS of refResults.circular.dom.subjectArcs) {
      const arc = g.arcs.find((a) => a.side === "subject" && a.sequence.sequenceId === refS.chr)!;
      expect(arc.startAngle).toBeCloseTo(refS.startAngle + refS.padAngle / 2, 4);
      expect(arc.endAngle).toBeCloseTo(refS.endAngle - refS.padAngle / 2, 4);
      expect(arc.ticks.length).toBe(refS.ticks.length);
      expect(arc.ticks.map((t) => t.position)).toEqual(refS.ticks.map((t) => t.value));
    }

    // Compare chords (including reverse block-2 where target startAngle > target endAngle!)
    for (const refChord of refResults.circular.dom.chords) {
      const chord = g.chords.find((c) => c.blockId === `block-${refChord.blockID}`)!;
      expect(chord).toBeDefined();
      expect(chord.source.startAngle).toBeCloseTo(refChord.source.startAngle, 4);
      expect(chord.source.endAngle).toBeCloseTo(refChord.source.endAngle, 4);
      expect(chord.target.startAngle).toBeCloseTo(refChord.target.startAngle, 4);
      expect(chord.target.endAngle).toBeCloseTo(refChord.target.endAngle, 4);
      if (refChord.orientation === "-") {
        expect(chord.orientation).toBe("reverse");
        expect(chord.target.anticlockwise).toBe(true);
        expect(chord.target.startAngle).toBeGreaterThan(chord.target.endAngle);
        expect(chord.twisted).toBe(true);
        expect(chord.crossingPoint).not.toBeNull();
        expect(chord.lobes).toHaveLength(2);
      } else {
        expect(chord.orientation).toBe("forward");
        expect(chord.target.anticlockwise).toBe(false);
        expect(chord.twisted).toBe(false);
        expect(chord.crossingPoint).toBeNull();
        expect(chord.lobes).toHaveLength(1);
      }
    }
  });

  it("supports sequence filtering/ordering, visibleBlockIds, and returns structured diagnostics on invalid filters", () => {
    const prepared = mustPrepare(multiOrientationDataset());

    // Reorder sequences and filter to Q2 + S2 only
    const filtered = layoutCircular(prepared, {
      width: 600,
      height: 600,
      querySequenceIds: ["Q2"],
      subjectSequenceIds: ["S2"],
    });
    expect(filtered.ok).toBe(true);
    if (!filtered.ok) return;
    expect(filtered.value.arcs.map((a) => `${a.side}:${a.sequence.sequenceId}`)).toEqual([
      "subject:S2",
      "query:Q2",
    ]);
    // Only block-4 connects Q2 -> S2
    expect(filtered.value.chords.map((c) => c.blockId)).toEqual(["block-4"]);

    // Reverse sequence order preserved
    const reordered = layoutCircular(prepared, {
      width: 600,
      height: 600,
      querySequenceIds: ["Q2", "Q1"],
      subjectSequenceIds: ["S2", "S1"],
    });
    expect(reordered.ok).toBe(true);
    if (!reordered.ok) return;
    expect(reordered.value.arcs.map((a) => `${a.side}:${a.sequence.sequenceId}`)).toEqual([
      "subject:S2",
      "subject:S1",
      "query:Q2",
      "query:Q1",
    ]);

    // Unknown and duplicate sequence IDs return structured failures
    const badSeq = layoutCircular(prepared, {
      width: 600,
      height: 600,
      querySequenceIds: ["Q1", "Q1", "MISSING"],
    });
    expect(badSeq.ok).toBe(false);
    if (!badSeq.ok) {
      expect(badSeq.diagnostics.map((d) => d.code)).toEqual([
        "duplicate-id",
        "unresolved-reference",
      ]);
    }

    // Unknown and duplicate visibleBlockIds return structured failures
    const badBlk = layoutCircular(prepared, {
      width: 600,
      height: 600,
      visibleBlockIds: ["block-1", "block-1", "nope"],
    });
    expect(badBlk.ok).toBe(false);
    if (!badBlk.ok) {
      expect(badBlk.diagnostics.map((d) => d.code)).toEqual([
        "duplicate-id",
        "unresolved-reference",
      ]);
    }
  });

  it("handles empty, unavailable extents, insufficient-size, unknown orientation, and subpixel chords cleanly", () => {
    // 1. Unavailable extents (null length & no features/blocks)
    const emptyPrep = mustPrepare(emptyDataset());
    const emptyRes = layoutCircular(emptyPrep, { width: 500, height: 500 });
    expect(emptyRes.ok).toBe(true);
    if (!emptyRes.ok) return;
    expect(emptyRes.value.status).toBe("ready");
    expect(emptyRes.value.emptyLabel).toBe("No available extents");
    expect(emptyRes.value.unavailable.query).toHaveLength(1);
    expect(emptyRes.value.unavailable.subject).toHaveLength(1);

    // 2. Available extents with 0 blocks -> "No blocks"
    const noBlockDs = m3ReferenceDataset();
    noBlockDs.blocks = [];
    const noBlockRes = layoutCircular(mustPrepare(noBlockDs), { width: 500, height: 500 });
    expect(noBlockRes.ok).toBe(true);
    if (!noBlockRes.ok) return;
    expect(noBlockRes.value.emptyLabel).toBe("No blocks");
    expect(noBlockRes.value.arcs).toHaveLength(4);
    expect(noBlockRes.value.chords).toHaveLength(0);

    // 3. Insufficient size -> suspended + warning diagnostic
    const tinyRes = layoutCircular(mustPrepare(m3ReferenceDataset()), { width: 80, height: 80 });
    expect(tinyRes.ok).toBe(true);
    if (!tinyRes.ok) return;
    expect(tinyRes.value.status).toBe("suspended");
    expect(tinyRes.value.reason).toBe("insufficient-size");
    expect(tinyRes.value.arcs).toEqual([]);
    expect(tinyRes.value.chords).toEqual([]);
    expect(tinyRes.diagnostics[0]?.code).toBe("insufficient-size");
    expect(tinyRes.diagnostics[0]?.severity).toBe("warning");

    // 4. Unknown orientation & data-extent basis
    const evRes = layoutCircular(mustPrepare(evidenceDataset()), { width: 500, height: 500 });
    expect(evRes.ok).toBe(true);
    if (!evRes.ok) return;
    expect(evRes.value.arcs.every((a) => a.extentBasis === "data-extent")).toBe(true);
    const unkChord = evRes.value.chords[0]!;
    expect(unkChord.orientation).toBe("unknown");
    expect(unkChord.dashed).toBe(true);
    expect(unkChord.orientationLabel).toBe("orientation unknown");
    expect(unkChord.twisted).toBe(false);

    // 5. Subpixel chord & Number.MAX_SAFE_INTEGER safe scaling
    const hugeDs = emptyDataset();
    hugeDs.sequences = [
      { assemblyId: "aq", id: "chr1", length: Number.MAX_SAFE_INTEGER },
      { assemblyId: "as", id: "chr1", length: Number.MAX_SAFE_INTEGER },
    ];
    hugeDs.blocks = [
      {
        id: "tiny",
        query: {
          sequence: { assemblyId: "aq", sequenceId: "chr1" },
          start: Number.MAX_SAFE_INTEGER - 10,
          end: Number.MAX_SAFE_INTEGER,
        },
        subject: {
          sequence: { assemblyId: "as", sequenceId: "chr1" },
          start: 0,
          end: 10,
        },
        orientation: "forward",
        membershipCoverage: "unavailable",
        sourceIds: ["manual"],
        metrics: [],
      },
    ];
    const hugeRes = layoutCircular(mustPrepare(hugeDs), { width: 600, height: 600 });
    expect(hugeRes.ok).toBe(true);
    if (!hugeRes.ok) return;
    expect(hugeRes.value.status).toBe("ready");
    expect(hugeRes.value.chords[0]!.subpixel).toBe(true);
    expect(hugeRes.value.chords[0]!.displayTreatment).toBe("subpixel-outline");
  });
});

describe("circular analytical reverse-chord lobe decomposition & hit-testing", () => {
  it("decomposes forward, reverse, unknown, and exact cross-diameter chords into simple positive-area triangulated lobes", () => {
    const multiPrep = mustPrepare(multiOrientationDataset());
    const multiRes = layoutCircular(multiPrep, { width: 640, height: 640 });
    expect(multiRes.ok).toBe(true);
    if (!multiRes.ok) return;

    const diamPrep = mustPrepare(crossDiameterDataset());
    const diamRes = layoutCircular(diamPrep, {
      width: 640,
      height: 640,
      arcAllocation: "half-circle",
    });
    expect(diamRes.ok).toBe(true);
    if (!diamRes.ok) return;

    const verifyChordMesh = (
      chord: CircularChord,
      center: { readonly x: number; readonly y: number },
    ) => {
      const dec = decomposeCircularChord(chord, center, 0.15);
      if (chord.orientation === "reverse") {
        expect(dec.crossingPoint).not.toBeNull();
        expect(dec.lobes).toHaveLength(2);
      } else {
        expect(dec.crossingPoint).toBeNull();
        expect(dec.lobes).toHaveLength(1);
      }
      expect(dec.outlineChains.length).toBeGreaterThanOrEqual(1);

      for (const lobe of dec.lobes) {
        const polyArea = polygonSignedArea(lobe.points);
        expect(polyArea).toBeGreaterThan(0);
        const { totalArea, minTriArea } = meshTriangleAreaSum(lobe.localVertices, lobe.indices);
        expect(minTriArea).toBeGreaterThan(0);
        // localVertices are Float32Array (24-bit mantissa -> ~1e-7 relative precision)
        expect(Math.abs(totalArea - polyArea) / polyArea).toBeLessThan(1e-6);
      }
    };

    for (const chord of multiRes.value.chords) {
      verifyChordMesh(chord, multiRes.value.center);
    }

    // Exact cross-diameter reverse chord crosses right through the circle center!
    const diamChord = diamRes.value.chords[0]!;
    expect(diamChord.twisted).toBe(true);
    expect(diamChord.crossingPoint).not.toBeNull();
    expect(diamChord.crossingPoint!.x).toBeCloseTo(diamRes.value.center.x, 6);
    expect(diamChord.crossingPoint!.y).toBeCloseTo(diamRes.value.center.y, 6);
    verifyChordMesh(diamChord, diamRes.value.center);
  });

  it("computes exact analytical winding number and last-drawn hit-testing for forward, reverse, and cross-diameter chords", () => {
    const diamPrep = mustPrepare(crossDiameterDataset());
    const diamRes = layoutCircular(diamPrep, {
      width: 600,
      height: 600,
      arcAllocation: "half-circle",
    });
    expect(diamRes.ok).toBe(true);
    if (!diamRes.ok) return;
    const g = diamRes.value;
    const chord = g.chords[0]!;

    // Midpoint near source arc (left lobe) and near target arc (right lobe) must both have non-zero winding
    const srcMid = 0.5 * (chord.source.startAngle + chord.source.endAngle);
    const tgtMid = 0.5 * (chord.target.startAngle + chord.target.endAngle);
    const rTest = chord.radius * 0.7;
    const srcPt = {
      x: g.center.x + rTest * Math.sin(srcMid),
      y: g.center.y - rTest * Math.cos(srcMid),
    };
    const tgtPt = {
      x: g.center.x + rTest * Math.sin(tgtMid),
      y: g.center.y - rTest * Math.cos(tgtMid),
    };
    // Points outside both lobes (near top and bottom of circle) must have 0 winding
    const topOut = { x: g.center.x, y: g.center.y - chord.radius * 0.7 };
    const botOut = { x: g.center.x, y: g.center.y + chord.radius * 0.7 };

    expect(circularChordWindingNumber(srcPt.x, srcPt.y, chord, g.center)).not.toBe(0);
    expect(circularChordWindingNumber(tgtPt.x, tgtPt.y, chord, g.center)).not.toBe(0);
    expect(circularChordWindingNumber(topOut.x, topOut.y, chord, g.center)).toBe(0);
    expect(circularChordWindingNumber(botOut.x, botOut.y, chord, g.center)).toBe(0);

    expect(hitTestCircularChord(srcPt.x, srcPt.y, chord, g.center, 2)).toBe(true);
    expect(hitTestCircularChord(tgtPt.x, tgtPt.y, chord, g.center, 2)).toBe(true);
    expect(hitTestCircularChord(topOut.x, topOut.y, chord, g.center, 2)).toBe(false);
    expect(distanceToCircularChordBoundary(topOut.x, topOut.y, chord, g.center)).toBeGreaterThan(
      10,
    );
    expect(pickCircularChord(g, srcPt.x, srcPt.y)).toBe("diam-rev");
    expect(pickCircularChord(g, tgtPt.x, tgtPt.y)).toBe("diam-rev");
    expect(pickCircularChord(g, topOut.x, topOut.y)).toBeNull();
  });

  it("picks last-drawn chord when two chords overlap", () => {
    const ds = crossDiameterDataset();
    ds.blocks.push({
      id: "top-forward",
      query: { sequence: { assemblyId: "aq", sequenceId: "chr1" }, start: 200, end: 800 },
      subject: { sequence: { assemblyId: "as", sequenceId: "chr1" }, start: 200, end: 800 },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    });
    const res = layoutCircular(mustPrepare(ds), {
      width: 600,
      height: 600,
      arcAllocation: "half-circle",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const g = res.value;
    // Center is inside "top-forward" (drawn second) and on crossing of "diam-rev" (drawn first)
    expect(pickCircularChord(g, g.center.x, g.center.y)).toBe("top-forward");
  });

  it("separates outer sequence arc labels radially beyond radial tick labels", () => {
    const res = layoutCircular(mustPrepare(multiOrientationDataset()), {
      width: 560,
      height: 440,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const g = res.value;
    expect(g.arcs.length).toBeGreaterThan(0);
    for (const arc of g.arcs) {
      expect(arc.ticks.length).toBeGreaterThan(0);
      for (const tick of arc.ticks) {
        const tickLabelR = Math.hypot(
          tick.labelPoint.x - g.center.x,
          tick.labelPoint.y - g.center.y,
        );
        // Radial tick labels extend outward ~22-28 px; keep >=34 px radial clearance to arc label center
        expect(arc.labelAnchor.radius - tickLabelR).toBeGreaterThanOrEqual(34);
      }
      // Arc label stays within canvas bounds
      expect(arc.labelAnchor.radius).toBeLessThanOrEqual(Math.min(g.width, g.height) * 0.5 - 10);
    }
  });
});
