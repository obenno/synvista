import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { expect, test } from "vitest";
import {
  layoutParallel,
  prepareDataset,
  selectBlock,
  summarizeDataset,
  type Diagnostic,
  type GeometryPathCommand,
  type LayoutOptions,
  type ParallelGeometry,
  type PreparedDataset,
  type SyntenyDataset,
} from "../src/index.js";
import { emptyDataset } from "./datasets.js";

function unwrap<T>(
  result: { ok: true; value: T } | { ok: false; diagnostics: readonly Diagnostic[] },
): T {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

function assertDeepFrozen(value: unknown, seen = new Set<unknown>()): void {
  if (value === null || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) assertDeepFrozen(child, seen);
}

function assertNoNegativeZero(value: unknown, path = ""): void {
  if (typeof value === "number") {
    expect(Number.isFinite(value), `${path} must be finite`).toBe(true);
    expect(Object.is(value, -0), `${path} must not be -0`).toBe(false);
    return;
  }
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoNegativeZero(item, `${path}[${index}]`));
    return;
  }
  for (const [key, child] of Object.entries(value))
    assertNoNegativeZero(child, path ? `${path}.${key}` : key);
}

function evalCubic(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function makeAnalyticDataset(): SyntenyDataset {
  const data = emptyDataset();
  data.comparison.query.sequenceIds = ["q1"];
  data.comparison.subject.sequenceIds = ["s1", "s2"];
  data.sequences = [
    { assemblyId: "aq", id: "q1", length: 200 },
    { assemblyId: "as", id: "s1", length: 200 },
    { assemblyId: "as", id: "s2", length: 200 },
  ];
  data.blocks = [
    {
      id: "b-fwd",
      query: { sequence: { assemblyId: "aq", sequenceId: "q1" }, start: 0, end: 100 },
      subject: { sequence: { assemblyId: "as", sequenceId: "s1" }, start: 50, end: 150 },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
    {
      id: "b-rev",
      query: { sequence: { assemblyId: "aq", sequenceId: "q1" }, start: 100, end: 200 },
      subject: { sequence: { assemblyId: "as", sequenceId: "s2" }, start: 0, end: 100 },
      orientation: "reverse",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
    {
      id: "b-unk",
      query: { sequence: { assemblyId: "aq", sequenceId: "q1" }, start: 20, end: 60 },
      subject: { sequence: { assemblyId: "as", sequenceId: "s1" }, start: 100, end: 180 },
      orientation: "unknown",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
  ];
  return data;
}

test("shared base-pair scale left-aligns shorter rows and computes hand-calculated forward, reverse, and unknown contours", () => {
  const prepared = unwrap(prepareDataset(makeAnalyticDataset()));
  // Viewport: width = 444, height = 400.
  // Default padding: horizontalPadding = 16 => usableWidth = 444 - 32 = 412.
  // Default verticalPadding = 32, trackHeight = 12 => queryY = 32, yq = 44, ys = 400 - 32 - 12 = 356.
  // Default gap = 12. Query has 1 seq (L = 200), subject has 2 seqs (L = 400, 1 gap = 12).
  // Query row scale = 412 / 200 = 2.06.
  // Subject row scale = (412 - 12) / 400 = 400 / 400 = 1.0 (exact!).
  // Shared scale = min(2.06, 1.0) = 1.0.
  // Query q1: x = 16, y = 32, width = 200 (NOT stretched to 412!), height = 12.
  // Subject s1: x = 16, y = 356, width = 200, height = 12.
  // Subject s2: x = 16 + 200 + 12 = 228, y = 356, width = 200, height = 12.
  // Control y-values with c = 0.45, yq = 44, ys = 356 (span = 312):
  // downY1 = 44 + 0.45 * 312 = 184.4, downY2 = 44 + 0.55 * 312 = 215.6.
  // upY1 = 356 + 0.45 * (-312) = 215.6, upY2 = 356 + 0.55 * (-312) = 184.4.
  const geom = unwrap(layoutParallel(prepared, { width: 444, height: 400 }));

  expect(geom.status).toBe("ready");
  expect(geom.reason).toBeNull();
  expect(geom.emptyLabel).toBeNull();
  expect(geom.datasetId).toBe("example");
  expect(geom.revision).toBe("r1");
  expect(geom.coordinateSystem).toBe("zero-based-half-open");
  expect(geom.scale).toBe(1);
  expect(geom.effectiveGap).toBe(12);
  expect(geom.curvature).toBe(0.45);
  expect(geom.opacity).toBe(0.6);
  expect(geom.hitTolerance).toBe(2);
  expect(geom.unavailable).toEqual({ query: [], subject: [] });

  expect(geom.tracks).toEqual([
    {
      side: "query",
      sequence: { assemblyId: "aq", sequenceId: "q1" },
      domain: { start: 0, end: 200 },
      extentBasis: "full-length",
      x: 16,
      y: 32,
      width: 200,
      height: 12,
      subpixel: false,
    },
    {
      side: "subject",
      sequence: { assemblyId: "as", sequenceId: "s1" },
      domain: { start: 0, end: 200 },
      extentBasis: "full-length",
      x: 16,
      y: 356,
      width: 200,
      height: 12,
      subpixel: false,
    },
    {
      side: "subject",
      sequence: { assemblyId: "as", sequenceId: "s2" },
      domain: { start: 0, end: 200 },
      extentBasis: "full-length",
      x: 228,
      y: 356,
      width: 200,
      height: 12,
      subpixel: false,
    },
  ]);

  expect(geom.ribbons).toEqual([
    {
      blockId: "b-fwd",
      order: 0,
      orientation: "forward",
      dashed: false,
      orientationLabel: null,
      commands: [
        { type: "M", x: 16, y: 44 },
        {
          type: "C",
          x1: 16,
          y1: expect.closeTo(184.4, 12),
          x2: 66,
          y2: expect.closeTo(215.6, 12),
          x: 66,
          y: 356,
        },
        { type: "L", x: 166, y: 356 },
        {
          type: "C",
          x1: 166,
          y1: expect.closeTo(215.6, 12),
          x2: 116,
          y2: expect.closeTo(184.4, 12),
          x: 116,
          y: 44,
        },
        { type: "Z" },
      ],
      bounds: { x: 16, y: 44, width: 150, height: 312 },
      fillRule: "nonzero",
      opacity: 0.6,
      subpixel: false,
      displayTreatment: "none",
    },
    {
      blockId: "b-rev",
      order: 1,
      orientation: "reverse",
      dashed: false,
      orientationLabel: null,
      commands: [
        { type: "M", x: 116, y: 44 },
        {
          type: "C",
          x1: 116,
          y1: expect.closeTo(184.4, 12),
          x2: 328,
          y2: expect.closeTo(215.6, 12),
          x: 328,
          y: 356,
        },
        { type: "L", x: 228, y: 356 },
        {
          type: "C",
          x1: 228,
          y1: expect.closeTo(215.6, 12),
          x2: 216,
          y2: expect.closeTo(184.4, 12),
          x: 216,
          y: 44,
        },
        { type: "Z" },
      ],
      bounds: { x: 116, y: 44, width: 212, height: 312 },
      fillRule: "nonzero",
      opacity: 0.6,
      subpixel: false,
      displayTreatment: "none",
    },
    {
      blockId: "b-unk",
      order: 2,
      orientation: "unknown",
      dashed: true,
      orientationLabel: "orientation unknown",
      commands: [
        { type: "M", x: 36, y: 44 },
        {
          type: "C",
          x1: 36,
          y1: expect.closeTo(184.4, 12),
          x2: 116,
          y2: expect.closeTo(215.6, 12),
          x: 116,
          y: 356,
        },
        { type: "L", x: 196, y: 356 },
        {
          type: "C",
          x1: 196,
          y1: expect.closeTo(215.6, 12),
          x2: 76,
          y2: expect.closeTo(184.4, 12),
          x: 76,
          y: 44,
        },
        { type: "Z" },
      ],
      bounds: { x: 36, y: 44, width: 160, height: 312 },
      fillRule: "nonzero",
      opacity: 0.6,
      subpixel: false,
      displayTreatment: "none",
    },
  ]);

  // Fixed S3 curvature c = 0.45 with height = 288 (yq = 44, ys = 244, span = 200):
  // downY1 = 44 + 0.45 * 200 = 134 (exact), upY1 = 244 + 0.45 * (-200) = 154 (exact).
  const fixedC = unwrap(layoutParallel(prepared, { width: 444, height: 288 }));
  expect(fixedC.curvature).toBe(0.45);
  expect(fixedC.ribbons[0]!.commands).toEqual([
    { type: "M", x: 16, y: 44 },
    { type: "C", x1: 16, y1: 134, x2: 66, y2: expect.closeTo(154, 12), x: 66, y: 244 },
    { type: "L", x: 166, y: 244 },
    { type: "C", x1: 166, y1: 154, x2: 116, y2: expect.closeTo(134, 12), x: 116, y: 44 },
    { type: "Z" },
  ]);
});

test("gap reduction handles exact threshold, floating-point cancellation, and huge requested gaps", () => {
  const data = emptyDataset();
  // 4 query sequences (3 gaps), 1 subject sequence (0 gaps).
  data.comparison.query.sequenceIds = ["q1", "q2", "q3", "q4"];
  data.comparison.subject.sequenceIds = ["s1"];
  data.sequences = [
    { assemblyId: "aq", id: "q1", length: 10 },
    { assemblyId: "aq", id: "q2", length: 10 },
    { assemblyId: "aq", id: "q3", length: 10 },
    { assemblyId: "aq", id: "q4", length: 10 },
    { assemblyId: "as", id: "s1", length: 10 },
  ];
  const prepared = unwrap(prepareDataset(data));

  // usableWidth = 100 (width = 100, horizontalPadding = 0), maxGaps = 3.
  // Below threshold: gap = 20 => 3 * 20 = 60 < 100 => kept at 20, scale = 40 / 40 = 1.
  const below = unwrap(
    layoutParallel(prepared, { width: 100, height: 200, horizontalPadding: 0, gap: 20 }),
  );
  expect(below.effectiveGap).toBe(20);
  expect(below.scale).toBe(1);

  // Exact float-cancellation threshold: gap = 100 / 3 => 3 * gap === 100 => reduced to 100 / 6.
  const exactCancel = unwrap(
    layoutParallel(prepared, { width: 100, height: 200, horizontalPadding: 0, gap: 100 / 3 }),
  );
  expect(exactCancel.effectiveGap).toBe(100 / 6);
  expect(exactCancel.scale).toBeCloseTo(50 / 40, 12);

  // Above threshold: gap = 50 => reduced to 100 / 6.
  const above = unwrap(
    layoutParallel(prepared, { width: 100, height: 200, horizontalPadding: 0, gap: 50 }),
  );
  expect(above.effectiveGap).toBe(100 / 6);
  expect(above.scale).toBeCloseTo(50 / 40, 12);

  // Huge gap (overflows gap * maxGaps to Infinity): reduced cleanly to 100 / 6.
  const huge = unwrap(
    layoutParallel(prepared, { width: 100, height: 200, horizontalPadding: 0, gap: 1e308 }),
  );
  expect(huge.effectiveGap).toBe(100 / 6);
  expect(huge.scale).toBeCloseTo(50 / 40, 12);

  // Exact integer equality threshold with 2 sequences (maxGaps = 1): gap = 100, W = 100 => 50.
  const twoSeq = emptyDataset();
  twoSeq.comparison.query.sequenceIds = ["q1", "q2"];
  twoSeq.comparison.subject.sequenceIds = ["s1"];
  twoSeq.sequences = [
    { assemblyId: "aq", id: "q1", length: 25 },
    { assemblyId: "aq", id: "q2", length: 25 },
    { assemblyId: "as", id: "s1", length: 25 },
  ];
  const twoPrepared = unwrap(prepareDataset(twoSeq));
  const atEq = unwrap(
    layoutParallel(twoPrepared, { width: 100, height: 200, horizontalPadding: 0, gap: 100 }),
  );
  expect(atEq.effectiveGap).toBe(50);
  expect(atEq.scale).toBe(1);
});

test("overflow-safe summed domains (> MAX_SAFE_INTEGER) and origin-relative tiny spans preserve exact biological bounds and subpixel flags", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const data = emptyDataset();
  data.comparison.query.sequenceIds = ["q1", "q2", "q3"];
  data.comparison.subject.sequenceIds = ["s1"];
  data.sequences = [
    { assemblyId: "aq", id: "q1", length: max },
    { assemblyId: "aq", id: "q2", length: max },
    { assemblyId: "aq", id: "q3", length: max },
    { assemblyId: "as", id: "s1", length: max },
  ];
  data.blocks = [
    {
      // Tiny 1-bp diagonal block at the very end of q3 -> very start of s1:
      // diagonal bbox is wide (~600 px), yet BOTH screen span widths are subpixel (< 1 px)!
      id: "tiny-diagonal",
      query: { sequence: { assemblyId: "aq", sequenceId: "q3" }, start: max - 1, end: max },
      subject: { sequence: { assemblyId: "as", sequenceId: "s1" }, start: 0, end: 1 },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
  ];
  const prepared = unwrap(prepareDataset(data));
  // usableWidth = 924 (width = 956, horizontalPadding = 16), 2 gaps * 12 = 24 => 900 px for 3 * max.
  // Each sequence track should get exactly 300 px (even though 3 * max >> MAX_SAFE_INTEGER!).
  const geom = unwrap(layoutParallel(prepared, { width: 956, height: 300 }));

  expect(geom.status).toBe("ready");
  expect(geom.scale).toBeCloseTo(300 / max, 25);
  expect(geom.tracks.map((t) => ({ id: t.sequence.sequenceId, x: t.x, w: t.width }))).toEqual([
    { id: "q1", x: 16, w: expect.closeTo(300, 10) },
    { id: "q2", x: expect.closeTo(328, 10), w: expect.closeTo(300, 10) },
    { id: "q3", x: expect.closeTo(640, 10), w: expect.closeTo(300, 10) },
    { id: "s1", x: 16, w: expect.closeTo(300, 10) },
  ]);

  const ribbon = geom.ribbons[0]!;
  expect(ribbon.bounds.width).toBeGreaterThan(900);
  expect(ribbon.subpixel).toBe(true);
  expect(ribbon.displayTreatment).toBe("subpixel-outline");

  // Exact biological coordinates stay untouched in selectBlock and summarizeDataset.
  const selected = unwrap(selectBlock(prepared, "tiny-diagonal"));
  expect(selected.block.query).toMatchObject({ start: max - 1, end: max });
  expect(selected.block.subject).toMatchObject({ start: 0, end: 1 });
  expect(summarizeDataset(prepared).query[2]!.displayDomain).toEqual({ start: 0, end: max });

  // Origin-relative subtraction before scaling: data-extent 1-bp span at huge safe offset 2^40
  // and at MAX_SAFE_INTEGER - 1..MAX_SAFE_INTEGER maps cleanly to full usable width (not 0 from cancellation!).
  const hugeOffset = emptyDataset();
  const base40 = 2 ** 40;
  hugeOffset.sequences = [
    { assemblyId: "aq", id: "chr1", length: null },
    { assemblyId: "as", id: "chr1", length: null },
  ];
  hugeOffset.blocks = [
    {
      id: "offset-1bp",
      query: { sequence: { assemblyId: "aq", sequenceId: "chr1" }, start: base40, end: base40 + 1 },
      subject: { sequence: { assemblyId: "as", sequenceId: "chr1" }, start: max - 1, end: max },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
  ];
  const offsetPrepared = unwrap(prepareDataset(hugeOffset));
  const offsetGeom = unwrap(
    layoutParallel(offsetPrepared, { width: 232, height: 200, horizontalPadding: 16 }),
  );
  // Both display domains have exact length 1 => scale = 200 px/bp, ribbon spans [16, 216] on both rows!
  expect(offsetGeom.scale).toBe(200);
  expect(offsetGeom.ribbons[0]!.subpixel).toBe(false);
  expect(offsetGeom.ribbons[0]!.displayTreatment).toBe("none");
  expect(offsetGeom.ribbons[0]!.commands[0]).toEqual({ type: "M", x: 16, y: 44 });
  expect(offsetGeom.ribbons[0]!.commands[2]).toEqual({ type: "L", x: 216, y: 156 });
  expect(offsetGeom.ribbons[0]!.bounds).toEqual({ x: 16, y: 44, width: 200, height: 112 });
});

test("mixed full-length, data-extent, unavailable sequences, one-row-empty, and entirely-unavailable scenes behave per S3", () => {
  // Mixed: query has [full, unavailable, data-extent]; subject has [unavailable].
  const mixed = emptyDataset();
  mixed.comparison.query.sequenceIds = ["full", "missing-q", "derived"];
  mixed.comparison.subject.sequenceIds = ["missing-s"];
  mixed.sequences = [
    { assemblyId: "aq", id: "full", length: 100 },
    { assemblyId: "aq", id: "missing-q", length: null },
    { assemblyId: "aq", id: "derived", length: null },
    { assemblyId: "as", id: "missing-s", length: null },
  ];
  mixed.features = [
    {
      annotationSetId: "nq",
      id: "f1",
      sequence: { assemblyId: "aq", sequenceId: "derived" },
      start: 50,
      end: 100,
      kind: "gene",
      strand: "forward",
    },
  ];
  const mixedGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(mixed)), { width: 194, height: 200 }),
  );
  // usableWidth = 194 - 32 = 162, 2 available query seqs => 1 gap = 12 => 150 px / (100 + 50) = 1 px/bp.
  expect(mixedGeom.status).toBe("ready");
  expect(mixedGeom.emptyLabel).toBe("No blocks");
  expect(mixedGeom.scale).toBe(1);
  expect(mixedGeom.tracks).toEqual([
    {
      side: "query",
      sequence: { assemblyId: "aq", sequenceId: "full" },
      domain: { start: 0, end: 100 },
      extentBasis: "full-length",
      x: 16,
      y: 32,
      width: 100,
      height: 12,
      subpixel: false,
    },
    {
      side: "query",
      sequence: { assemblyId: "aq", sequenceId: "derived" },
      domain: { start: 50, end: 100 },
      extentBasis: "data-extent",
      x: 128,
      y: 32,
      width: 50,
      height: 12,
      subpixel: false,
    },
  ]);
  expect(mixedGeom.unavailable).toEqual({
    query: [{ assemblyId: "aq", sequenceId: "missing-q" }],
    subject: [{ assemblyId: "as", sequenceId: "missing-s" }],
  });
  expect(mixedGeom.ribbons).toEqual([]);

  // Entirely unavailable scene (default emptyDataset has null lengths and no features/blocks).
  const unavailableGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(emptyDataset())), { width: 400, height: 300 }),
  );
  expect(unavailableGeom.status).toBe("ready");
  expect(unavailableGeom.emptyLabel).toBe("No available extents");
  expect(unavailableGeom.scale).toBe(0);
  expect(unavailableGeom.tracks).toEqual([]);
  expect(unavailableGeom.ribbons).toEqual([]);
  expect(unavailableGeom.unavailable).toEqual({
    query: [{ assemblyId: "aq", sequenceId: "chr1" }],
    subject: [{ assemblyId: "as", sequenceId: "chr1" }],
  });

  // Zero-sequence comparison roles also produce an empty unavailable-extents scene.
  const zeroRoles = emptyDataset();
  zeroRoles.comparison.query.sequenceIds = [];
  zeroRoles.comparison.subject.sequenceIds = [];
  const zeroRolesGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(zeroRoles)), { width: 400, height: 300 }),
  );
  expect(zeroRolesGeom.status).toBe("ready");
  expect(zeroRolesGeom.emptyLabel).toBe("No available extents");
  expect(zeroRolesGeom.scale).toBe(0);
  expect(zeroRolesGeom.tracks).toEqual([]);
  expect(zeroRolesGeom.unavailable).toEqual({ query: [], subject: [] });
});

test("asymmetric subpixel ribbon spans, subpixel tracks, and distinct self-comparison data-extent domains", () => {
  // Asymmetric subpixel ribbon + subpixel track witness.
  const sub = emptyDataset();
  sub.comparison.query.sequenceIds = ["tiny", "big"];
  sub.comparison.subject.sequenceIds = ["s1"];
  sub.sequences = [
    { assemblyId: "aq", id: "tiny", length: 1 },
    { assemblyId: "aq", id: "big", length: 999 },
    { assemblyId: "as", id: "s1", length: 1000 },
  ];
  sub.blocks = [
    {
      // scale = 0.5 => query width = 0.5 (< 1), subject width = 5 (>= 1) => subpixel = true.
      id: "one-side-subpixel",
      query: { sequence: { assemblyId: "aq", sequenceId: "tiny" }, start: 0, end: 1 },
      subject: { sequence: { assemblyId: "as", sequenceId: "s1" }, start: 0, end: 10 },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
    {
      // scale = 0.5 => query width = 1.0 (>= 1), subject width = 1.0 (>= 1) => subpixel = false.
      id: "exact-1px",
      query: { sequence: { assemblyId: "aq", sequenceId: "big" }, start: 0, end: 2 },
      subject: { sequence: { assemblyId: "as", sequenceId: "s1" }, start: 10, end: 12 },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
  ];
  // usableWidth = 512 (width = 544, pad = 16), 1 gap = 12 => 500 px / 1000 bp = 0.5 px/bp.
  const subGeom = unwrap(layoutParallel(unwrap(prepareDataset(sub)), { width: 544, height: 200 }));
  expect(subGeom.scale).toBe(0.5);
  expect(subGeom.tracks.map((t) => [t.sequence.sequenceId, t.width, t.subpixel])).toEqual([
    ["tiny", 0.5, true],
    ["big", 499.5, false],
    ["s1", 500, false],
  ]);
  expect(subGeom.ribbons.map((r) => [r.blockId, r.subpixel, r.displayTreatment])).toEqual([
    ["one-side-subpixel", true, "subpixel-outline"],
    ["exact-1px", false, "none"],
  ]);

  // Position-independent subpixel classification: identical 10-bp (1.0 px) blocks at [0, 10)
  // and [153, 163) on a 1000-bp sequence (scale = 0.1) must not suffer endpoint cancellation
  // (32.3 - 31.3 === 0.9999999999999964 < 1), while a < 1 px span at offset 0 stays subpixel.
  const translated = emptyDataset();
  translated.comparison.query.sequenceIds = ["q1"];
  translated.comparison.subject.sequenceIds = ["s1"];
  translated.sequences = [
    { assemblyId: "aq", id: "q1", length: 1000 },
    { assemblyId: "as", id: "s1", length: 1000 },
  ];
  translated.blocks = [
    {
      id: "origin-1px",
      query: { sequence: { assemblyId: "aq", sequenceId: "q1" }, start: 0, end: 10 },
      subject: { sequence: { assemblyId: "as", sequenceId: "s1" }, start: 0, end: 10 },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
    {
      id: "offset-1px",
      query: { sequence: { assemblyId: "aq", sequenceId: "q1" }, start: 153, end: 163 },
      subject: { sequence: { assemblyId: "as", sequenceId: "s1" }, start: 153, end: 163 },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
    {
      id: "origin-subpixel",
      query: { sequence: { assemblyId: "aq", sequenceId: "q1" }, start: 0, end: 9 },
      subject: { sequence: { assemblyId: "as", sequenceId: "s1" }, start: 0, end: 10 },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
  ];
  const translatedGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(translated)), {
      width: 132,
      height: 200,
      horizontalPadding: 16,
    }),
  );
  expect(translatedGeom.scale).toBe(0.1);
  expect(translatedGeom.ribbons.map((r) => [r.blockId, r.subpixel, r.displayTreatment])).toEqual([
    ["origin-1px", false, "none"],
    ["offset-1px", false, "none"],
    ["origin-subpixel", true, "subpixel-outline"],
  ]);

  // Same sequence in query & subject with different annotation sets producing different data-extents.
  const selfDiff = emptyDataset();
  selfDiff.assemblies = [{ id: "a", accession: null }];
  selfDiff.sequences = [{ assemblyId: "a", id: "chr", length: null }];
  selfDiff.annotationSets = [
    { id: "genes", assemblyId: "a", version: null },
    { id: "transcripts", assemblyId: "a", version: null },
  ];
  selfDiff.comparison = {
    query: { assemblyId: "a", annotationSetId: "genes", sequenceIds: ["chr"] },
    subject: { assemblyId: "a", annotationSetId: "transcripts", sequenceIds: ["chr"] },
  };
  selfDiff.features = [
    {
      annotationSetId: "genes",
      id: "g1",
      sequence: { assemblyId: "a", sequenceId: "chr" },
      start: 0,
      end: 100,
      kind: "gene",
      strand: "forward",
    },
    {
      annotationSetId: "transcripts",
      id: "t1",
      sequence: { assemblyId: "a", sequenceId: "chr" },
      start: 20,
      end: 220,
      kind: "transcript",
      strand: "forward",
    },
  ];
  selfDiff.blocks = [
    {
      id: "b-self",
      query: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 10, end: 50 },
      subject: { sequence: { assemblyId: "a", sequenceId: "chr" }, start: 40, end: 120 },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: ["manual"],
      metrics: [],
    },
  ];
  // query domain [0, 100) (L=100), subject domain [20, 220) (L=200); usableWidth = 200 => scale = 1.
  const selfDiffGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(selfDiff)), { width: 232, height: 200 }),
  );
  expect(selfDiffGeom.scale).toBe(1);
  expect(selfDiffGeom.tracks.map((t) => [t.side, t.domain, t.width])).toEqual([
    ["query", { start: 0, end: 100 }, 100],
    ["subject", { start: 20, end: 220 }, 200],
  ]);
  // query [10, 50) relative to 0 => [26, 66]; subject [40, 120) relative to 20 => [36, 116].
  expect(selfDiffGeom.ribbons[0]!.commands[0]).toEqual({ type: "M", x: 26, y: 44 });
  expect(selfDiffGeom.ribbons[0]!.commands[2]).toEqual({ type: "L", x: 116, y: 156 });
});

test("asymmetric top/bottom padding and suspended insufficient-size boundaries", () => {
  const prepared = unwrap(prepareDataset(makeAnalyticDataset()));

  // Independent topPadding/bottomPadding override verticalPadding.
  const asym = unwrap(
    layoutParallel(prepared, {
      width: 444,
      height: 300,
      verticalPadding: 200, // would fail if not overridden
      topPadding: 50,
      bottomPadding: 20,
      trackHeight: 10,
    }),
  );
  expect(asym.status).toBe("ready");
  // queryY = 50, yq = 60; ys = 300 - 20 - 10 = 270.
  expect(asym.tracks[0]!.y).toBe(50);
  expect(asym.tracks[1]!.y).toBe(270);
  expect(asym.ribbons[0]!.bounds.y).toBe(60);
  expect(asym.ribbons[0]!.bounds.height).toBe(210);

  // Partial vertical-padding override: topPadding alone falls back to verticalPadding on bottom.
  const topOnly = unwrap(
    layoutParallel(prepared, {
      width: 444,
      height: 300,
      verticalPadding: 40,
      topPadding: 10,
      trackHeight: 10,
    }),
  );
  expect(topOnly.status).toBe("ready");
  // queryY = 10, yq = 20; ys = 300 - 40 - 10 = 250.
  expect(topOnly.tracks[0]!.y).toBe(10);
  expect(topOnly.tracks[1]!.y).toBe(250);
  expect(topOnly.ribbons[0]!.bounds.y).toBe(20);
  expect(topOnly.ribbons[0]!.bounds.height).toBe(230);

  // Partial vertical-padding override: bottomPadding alone falls back to verticalPadding on top.
  const bottomOnly = unwrap(
    layoutParallel(prepared, {
      width: 444,
      height: 300,
      verticalPadding: 40,
      bottomPadding: 15,
      trackHeight: 10,
    }),
  );
  expect(bottomOnly.status).toBe("ready");
  // queryY = 40, yq = 50; ys = 300 - 15 - 10 = 275.
  expect(bottomOnly.tracks[0]!.y).toBe(40);
  expect(bottomOnly.tracks[1]!.y).toBe(275);
  expect(bottomOnly.ribbons[0]!.bounds.y).toBe(50);
  expect(bottomOnly.ribbons[0]!.bounds.height).toBe(225);

  // Zero-sized and exact boundary insufficient-size viewports return suspended (not error)
  // along with a frozen non-error insufficient-size diagnostic.
  for (const opts of [
    { width: 0, height: 0 },
    { width: 32, height: 400 }, // usableWidth === 0 with default horizontalPadding = 16
    { width: 400, height: 88 }, // ys === yq === 44 with default verticalPadding = 32, trackHeight = 12
    { width: 100, height: 200, horizontalPadding: Number.MAX_VALUE }, // padding overflow
  ]) {
    const result = layoutParallel(prepared, opts);
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([
      {
        code: "insufficient-size",
        severity: "warning",
        path: [],
        message: "Viewport lacks positive usable width or row separation.",
      },
    ]);
    assertDeepFrozen(result);
    if (result.ok) {
      expect(result.value.status).toBe("suspended");
      expect(result.value.reason).toBe("insufficient-size");
      expect(result.value.emptyLabel).toBeNull();
      expect(result.value.scale).toBe(0);
      expect(result.value.effectiveGap).toBe(0);
      expect(result.value.tracks).toEqual([]);
      expect(result.value.ribbons).toEqual([]);
    }
  }

  // Just above boundary resumes cleanly with no diagnostics.
  const resumedResult = layoutParallel(prepared, { width: 33, height: 89 });
  expect(resumedResult.ok).toBe(true);
  expect(resumedResult.diagnostics).toEqual([]);
  if (resumedResult.ok) {
    expect(resumedResult.value.status).toBe("ready");
    expect(resumedResult.value.ribbons).toHaveLength(3);
  }
});

test("visibleBlockIds filtering preserves S1 extents and original drawing order, and rejects invalid/duplicate IDs even on 0x0 viewport", () => {
  const prepared = unwrap(prepareDataset(makeAnalyticDataset()));

  // Null and omitted include all blocks.
  const allOmitted = unwrap(layoutParallel(prepared, { width: 444, height: 400 }));
  const allNull = unwrap(
    layoutParallel(prepared, { width: 444, height: 400, visibleBlockIds: null }),
  );
  expect(allNull).toEqual(allOmitted);

  // Empty array shows zero ribbons, retains S1 tracks/scale, and reports "No blocks".
  const none = unwrap(layoutParallel(prepared, { width: 444, height: 400, visibleBlockIds: [] }));
  expect(none.status).toBe("ready");
  expect(none.emptyLabel).toBe("No blocks");
  expect(none.scale).toBe(1);
  expect(none.tracks).toEqual(allOmitted.tracks);
  expect(none.ribbons).toEqual([]);

  // Reversed subset preserves canonical drawing order (0, 2) and identical geometry to unfiltered.
  const subset = unwrap(
    layoutParallel(prepared, {
      width: 444,
      height: 400,
      visibleBlockIds: ["b-unk", "b-fwd"],
    }),
  );
  expect(subset.tracks).toEqual(allOmitted.tracks);
  expect(subset.ribbons).toEqual([allOmitted.ribbons[0]!, allOmitted.ribbons[2]!]);
  expect(subset.ribbons.map((r) => [r.blockId, r.order])).toEqual([
    ["b-fwd", 0],
    ["b-unk", 2],
  ]);

  // Unknown and duplicate IDs fail even when viewport is 0x0 (never masked by insufficient-size).
  const badFilter = layoutParallel(prepared, {
    width: 0,
    height: 0,
    visibleBlockIds: ["b-fwd", "missing-id", "b-fwd"],
  });
  expect(badFilter).toMatchObject({
    ok: false,
    diagnostics: [
      { code: "unresolved-reference", path: ["visibleBlockIds", 1] },
      { code: "duplicate-id", path: ["visibleBlockIds", 2] },
    ],
  });
  if (!badFilter.ok) {
    for (const d of badFilter.diagnostics) {
      expect("record" in d).toBe(false);
    }
  }
});

test("option validation, forged handles, resource-limit underflow, -0 normalization, immutability, determinism, and cross-realm options", () => {
  const prepared = unwrap(prepareDataset(makeAnalyticDataset()));

  // Forged handle returns invalid-prepared (never throws).
  const forged = {
    datasetId: prepared.datasetId,
    revision: prepared.revision,
    fingerprint: prepared.fingerprint,
  } as PreparedDataset;
  expect(layoutParallel(forged, { width: 400, height: 300 })).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalid-prepared", path: [] }],
  });

  // Invalid options return invalid-shape diagnostics.
  const badCases: unknown[] = [
    null,
    "not-an-object",
    { width: 400 },
    { width: -1, height: 300 },
    { width: Number.NaN, height: 300 },
    { width: Number.POSITIVE_INFINITY, height: 300 },
    { width: 400, height: 300, gap: -0.1 },
    { width: 400, height: 300, curvature: 0.5 },
    { width: 400, height: 300, opacity: -0.01 },
    { width: 400, height: 300, opacity: 1.01 },
    { width: 400, height: 300, unknownKey: 1 },
    { width: 400, height: 300, gap: undefined },
    { width: 400, height: 300, visibleBlockIds: undefined },
    { width: 400, height: 300, visibleBlockIds: [""] },
    Object.defineProperty({ width: 400, height: 300 }, "gap", {
      enumerable: true,
      get() {
        throw new Error("getter must not be invoked");
      },
    }),
  ];
  for (const invalid of badCases) {
    const res = layoutParallel(prepared, invalid as LayoutOptions);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics[0]!.code).toBe("invalid-shape");
      for (const d of res.diagnostics) {
        expect("record" in d).toBe(false);
      }
    }
  }

  // Binary64 scale underflow returns resource-limit.
  const underflow = layoutParallel(prepared, {
    width: Number.MIN_VALUE,
    height: 200,
    horizontalPadding: 0,
  });
  expect(underflow).toMatchObject({
    ok: false,
    diagnostics: [{ code: "resource-limit", path: [] }],
  });

  // Final track right edge (x + trackWidth) overflowing to Infinity returns resource-limit
  // even when x and trackWidth are individually finite and no ribbon touches that edge.
  const rightEdgeData = emptyDataset();
  rightEdgeData.comparison.query.sequenceIds = ["q1", "q2"];
  rightEdgeData.comparison.subject.sequenceIds = ["s1"];
  rightEdgeData.sequences = [
    { assemblyId: "aq", id: "q1", length: 1 },
    { assemblyId: "aq", id: "q2", length: 2 },
    { assemblyId: "as", id: "s1", length: 1 },
  ];
  const rightEdgeOverflow = layoutParallel(unwrap(prepareDataset(rightEdgeData)), {
    width: Number.MAX_VALUE,
    height: 200,
    horizontalPadding: 0,
    gap: 0,
  });
  expect(rightEdgeOverflow).toMatchObject({
    ok: false,
    diagnostics: [{ code: "resource-limit", path: [] }],
  });

  // -0 inputs never leak -0 into output (including topPadding/bottomPadding and suspended viewports).
  const negZero = unwrap(
    layoutParallel(prepared, {
      width: 444,
      height: 400,
      horizontalPadding: -0,
      verticalPadding: -0,
      gap: -0,
      trackHeight: -0,
      opacity: -0,
      hitTolerance: -0,
    }),
  );
  assertNoNegativeZero(negZero);

  const negZeroEdgePadding = unwrap(
    layoutParallel(prepared, {
      width: 444,
      height: 400,
      topPadding: -0,
      bottomPadding: -0,
      trackHeight: -0,
    }),
  );
  assertNoNegativeZero(negZeroEdgePadding);
  expect(Object.is(negZeroEdgePadding.tracks[0]!.y, 0)).toBe(true);

  const negZeroSuspended = unwrap(layoutParallel(prepared, { width: -0, height: -0 }));
  expect(negZeroSuspended.status).toBe("suspended");
  assertNoNegativeZero(negZeroSuspended);
  expect(Object.is(negZeroSuspended.width, 0)).toBe(true);
  expect(Object.is(negZeroSuspended.height, 0)).toBe(true);

  // Determinism, deep immutability, caller option mutation isolation, and cross-realm plain objects.
  const callerIds = ["b-fwd"];
  const callerOpts: LayoutOptions = { width: 444, height: 400, visibleBlockIds: callerIds };
  const first = unwrap(layoutParallel(prepared, callerOpts));
  callerIds.push("b-rev");
  const second = unwrap(
    layoutParallel(prepared, { width: 444, height: 400, visibleBlockIds: ["b-fwd"] }),
  );
  expect(first).toEqual(second);
  assertDeepFrozen(first);
  expect(() => {
    (first.ribbons as unknown[]).push({});
  }).toThrow(TypeError);
  expect(() => {
    (first.ribbons[0]!.commands[0] as { x: number }).x = 999;
  }).toThrow(TypeError);

  const crossRealmOpts = runInNewContext(
    '({ width: 444, height: 400, visibleBlockIds: ["b-fwd"] })',
  ) as LayoutOptions;
  expect(unwrap(layoutParallel(prepared, crossRealmOpts))).toEqual(first);
});

test("canonical compact fixtures satisfy S3 shared-scale, self-comparison ordering, block-only, empty, and unknown-orientation invariants", () => {
  const fixturesPath = fileURLToPath(
    new URL("../../../fixtures/canonical/compact/datasets.json", import.meta.url),
  );
  const expectedPath = fileURLToPath(
    new URL("../../../fixtures/canonical/expected.json", import.meta.url),
  );
  const compact = JSON.parse(readFileSync(fixturesPath, "utf8")) as Record<
    string,
    { unfiltered: SyntenyDataset }
  >;
  const expected = JSON.parse(readFileSync(expectedPath, "utf8")) as {
    assertions: {
      "shared-row-scale": { canonical: { queryToSubjectWidthRatio: [number, number] } };
    };
  };

  // 1. eligible-reverse-unequal: exact shared-row-scale ratio 295 / 585 and reverse contour.
  const revPrepared = unwrap(prepareDataset(compact["eligible-reverse-unequal"]!.unfiltered));
  const revGeom = unwrap(layoutParallel(revPrepared, { width: 617, height: 400 }));
  // usableWidth = 617 - 32 = 585 => scale = 585 / 585 = 1.0 exactly!
  const [qRatio, sRatio] =
    expected.assertions["shared-row-scale"].canonical.queryToSubjectWidthRatio;
  expect(revGeom.scale).toBe(1);
  expect(revGeom.tracks[0]!.width).toBe(qRatio);
  expect(revGeom.tracks[1]!.width).toBe(sRatio);
  expect(revGeom.tracks[0]!.width / revGeom.tracks[1]!.width).toBeCloseTo(qRatio / sRatio, 12);
  expect(revGeom.ribbons).toHaveLength(1);
  expect(revGeom.ribbons[0]!.orientation).toBe("reverse");
  expect(revGeom.ribbons[0]!.dashed).toBe(false);
  expect(revGeom.ribbons[0]!.orientationLabel).toBeNull();
  // Reverse connects q0 (16) -> s1 (16 + 585 = 601) and s0 (16) -> q1 (16 + 295 = 311).
  const revC1 = revGeom.ribbons[0]!.commands[1] as Extract<GeometryPathCommand, { type: "C" }>;
  const revC2 = revGeom.ribbons[0]!.commands[3] as Extract<GeometryPathCommand, { type: "C" }>;
  expect([revC1.x1, revC1.x, revC2.x1, revC2.x]).toEqual([16, 601, 16, 311]);

  // 2. self-comparison: query order [Q2, Q1] vs subject order [Q1, Q2]; block Q1->Q1 maps from 2nd top track to 1st bottom track.
  const selfGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(compact["self-comparison"]!.unfiltered)), {
      width: 600,
      height: 400,
    }),
  );
  const queryTrackIds = selfGeom.tracks
    .filter((t) => t.side === "query")
    .map((t) => t.sequence.sequenceId);
  const subjectTrackIds = selfGeom.tracks
    .filter((t) => t.side === "subject")
    .map((t) => t.sequence.sequenceId);
  expect(queryTrackIds).toEqual(["Q2", "Q1"]);
  expect(subjectTrackIds).toEqual(["Q1", "Q2"]);
  const q1Top = selfGeom.tracks.find((t) => t.side === "query" && t.sequence.sequenceId === "Q1")!;
  const q1Bot = selfGeom.tracks.find(
    (t) => t.side === "subject" && t.sequence.sequenceId === "Q1",
  )!;
  expect(q1Top.x).toBeGreaterThan(q1Bot.x);
  expect(q1Top.width).toBeCloseTo(q1Bot.width, 12);
  expect(
    (selfGeom.ribbons[0]!.commands[0] as Extract<GeometryPathCommand, { type: "M" }>).x,
  ).toBeGreaterThanOrEqual(q1Top.x);
  expect(
    (selfGeom.ribbons[0]!.commands[1] as Extract<GeometryPathCommand, { type: "C" }>).x,
  ).toBeLessThan(q1Top.x);

  // 3. different-annotations-self: same sequence Chr with distinct annotation sets, unknown orientation.
  const diffAnnGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(compact["different-annotations-self"]!.unfiltered)), {
      width: 500,
      height: 300,
    }),
  );
  expect(diffAnnGeom.tracks).toHaveLength(2);
  expect(diffAnnGeom.ribbons).toHaveLength(1);
  expect(diffAnnGeom.ribbons[0]!.orientation).toBe("unknown");
  expect(diffAnnGeom.ribbons[0]!.dashed).toBe(true);
  expect(diffAnnGeom.ribbons[0]!.orientationLabel).toBe("orientation unknown");

  // 4. block-only: zero features, data-extent domains [5, 11) and [10, 22), two ribbons.
  const blockOnlyGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(compact["block-only"]!.unfiltered)), {
      width: 152,
      height: 300,
    }),
  );
  // usableWidth = 120, subject length = 12 => scale = 10, query width = 60, subject width = 120.
  expect(blockOnlyGeom.scale).toBe(10);
  expect(blockOnlyGeom.tracks.map((t) => [t.extentBasis, t.domain, t.width])).toEqual([
    ["data-extent", { start: 5, end: 11 }, 60],
    ["data-extent", { start: 10, end: 22 }, 120],
  ]);
  expect(blockOnlyGeom.ribbons.map((r) => [r.blockId, r.order])).toEqual([
    ["explicit-unavailable", 0],
    ["explicit-complete-empty", 1],
  ]);

  // 5. empty-anchors: tracks rendered, 0 blocks => "No blocks".
  const emptyAnchorsGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(compact["empty-anchors"]!.unfiltered)), {
      width: 500,
      height: 300,
    }),
  );
  expect(emptyAnchorsGeom.tracks).toHaveLength(4);
  expect(emptyAnchorsGeom.ribbons).toEqual([]);
  expect(emptyAnchorsGeom.emptyLabel).toBe("No blocks");

  // 6. eligible-zero-covariance: unknown orientation => uncrossed envelope, dashed, explicit label.
  const zeroCovGeom = unwrap(
    layoutParallel(unwrap(prepareDataset(compact["eligible-zero-covariance"]!.unfiltered)), {
      width: 500,
      height: 300,
    }),
  );
  expect(zeroCovGeom.ribbons).toHaveLength(1);
  expect(zeroCovGeom.ribbons[0]!.orientation).toBe("unknown");
  expect(zeroCovGeom.ribbons[0]!.dashed).toBe(true);
  expect(zeroCovGeom.ribbons[0]!.orientationLabel).toBe("orientation unknown");
  const zM = zeroCovGeom.ribbons[0]!.commands[0] as Extract<GeometryPathCommand, { type: "M" }>;
  const zC1 = zeroCovGeom.ribbons[0]!.commands[1] as Extract<GeometryPathCommand, { type: "C" }>;
  const zL = zeroCovGeom.ribbons[0]!.commands[2] as Extract<GeometryPathCommand, { type: "L" }>;
  const zC2 = zeroCovGeom.ribbons[0]!.commands[3] as Extract<GeometryPathCommand, { type: "C" }>;
  expect(zM.x).toBeLessThanOrEqual(zC2.x);
  expect(zC1.x).toBeLessThanOrEqual(zL.x); // uncrossed: s0 <= s1
});

test("geometry property invariants hold across parameterized viewports, gaps, padding, and orientations", () => {
  const prepared = unwrap(prepareDataset(makeAnalyticDataset()));
  const cases: LayoutOptions[] = [
    { width: 100, height: 120, gap: 0 },
    { width: 250, height: 180, gap: 40 },
    { width: 600, height: 400, gap: 12 },
    {
      width: 42,
      height: 100,
      horizontalPadding: 4,
      topPadding: 10,
      bottomPadding: 15,
      gap: 500,
    },
    { width: 1200, height: 800, trackHeight: 0, opacity: 0.85, hitTolerance: 4 },
  ];

  for (const opts of cases) {
    const geom: ParallelGeometry = unwrap(layoutParallel(prepared, opts));
    expect(geom.status).toBe("ready");
    assertDeepFrozen(geom);
    assertNoNegativeZero(geom);

    // Equal genomic span => equal CSS width across query & subject rows.
    const widths = geom.tracks.map((t) => t.width);
    for (const w of widths) expect(w).toBeCloseTo(200 * geom.scale, 10);

    // Within each row, tracks are strictly left-aligned and separated by effectiveGap.
    for (const side of ["query", "subject"] as const) {
      const rowTracks = geom.tracks.filter((t) => t.side === side);
      const pad = opts.horizontalPadding ?? 16;
      expect(rowTracks[0]!.x).toBe(pad);
      for (let i = 1; i < rowTracks.length; i++) {
        const prev = rowTracks[i - 1]!;
        const curr = rowTracks[i]!;
        expect(curr.x).toBeCloseTo(prev.x + prev.width + geom.effectiveGap, 10);
      }
      const last = rowTracks[rowTracks.length - 1]!;
      expect(last.x + last.width).toBeLessThanOrEqual(opts.width - pad + 1e-9);
    }

    // Every sampled Bézier point along both cubics stays inside ribbon.bounds, and bounds are tight.
    for (const ribbon of geom.ribbons) {
      const [m, c1, l, c2, z] = ribbon.commands as [
        Extract<GeometryPathCommand, { type: "M" }>,
        Extract<GeometryPathCommand, { type: "C" }>,
        Extract<GeometryPathCommand, { type: "L" }>,
        Extract<GeometryPathCommand, { type: "C" }>,
        Extract<GeometryPathCommand, { type: "Z" }>,
      ];
      expect([m.type, c1.type, l.type, c2.type, z.type]).toEqual(["M", "C", "L", "C", "Z"]);
      const eps = 1e-9;
      let minX = Math.min(m.x, c1.x, l.x, c2.x);
      let maxX = Math.max(m.x, c1.x, l.x, c2.x);
      let minY = Math.min(m.y, c1.y, l.y, c2.y);
      let maxY = Math.max(m.y, c1.y, l.y, c2.y);
      for (let step = 0; step <= 20; step++) {
        const t = step / 20;
        const x1 = evalCubic(m.x, c1.x1, c1.x2, c1.x, t);
        const y1 = evalCubic(m.y, c1.y1, c1.y2, c1.y, t);
        const x2 = evalCubic(l.x, c2.x1, c2.x2, c2.x, t);
        const y2 = evalCubic(l.y, c2.y1, c2.y2, c2.y, t);
        for (const x of [x1, x2]) {
          expect(x).toBeGreaterThanOrEqual(ribbon.bounds.x - eps);
          expect(x).toBeLessThanOrEqual(ribbon.bounds.x + ribbon.bounds.width + eps);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
        for (const y of [y1, y2]) {
          expect(y).toBeGreaterThanOrEqual(ribbon.bounds.y - eps);
          expect(y).toBeLessThanOrEqual(ribbon.bounds.y + ribbon.bounds.height + eps);
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      expect(minX).toBeCloseTo(ribbon.bounds.x, 9);
      expect(maxX).toBeCloseTo(ribbon.bounds.x + ribbon.bounds.width, 9);
      expect(minY).toBeCloseTo(ribbon.bounds.y, 9);
      expect(maxY).toBeCloseTo(ribbon.bounds.y + ribbon.bounds.height, 9);
    }
  }
});
