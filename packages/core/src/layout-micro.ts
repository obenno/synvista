// Pure host-neutral microsynteny layout geometry and analytical cubic ribbon lobe decomposition.
import { reduceOneBestHit } from "./operations.js";
import { checkPreparedOperation, type PreparedDataset } from "./prepare.js";
import { diagnostic, failure, operationError, success } from "./results.js";
import type {
  Diagnostic,
  GeometryBounds,
  GeometryPathCommand,
  GeometrySide,
  MicroFeatureGlyph,
  MicroGeometry,
  MicroGlyphKind,
  MicroLayoutOptions,
  MicroPoint,
  MicroRibbon,
  MicroRibbonLobe,
  MicroScaleMode,
  MicroTick,
  MicroTrack,
  OneBestHitCounts,
  ReadonlyFeature,
  Region,
  RegionMode,
  Result,
  SequenceRef,
} from "./types.js";

const DEFAULT_HORIZONTAL_PADDING = 24;
const DEFAULT_TOP_PADDING = 54;
const DEFAULT_BOTTOM_PADDING = 54;
const DEFAULT_TRACK_HEIGHT = 16;
const DEFAULT_DOMAIN_PADDING_FRACTION = 0.02;
const DEFAULT_MIN_ARROW_WIDTH = 8;
const DEFAULT_TICK_TARGET_COUNT = 6;
const DEFAULT_OPACITY = 0.35;
const DEFAULT_HIT_TOLERANCE = 2;
const DEFAULT_CURVATURE = 0.45;
const DEFAULT_TICK_LENGTH = 5;
const DEFAULT_TICK_LABEL_GAP = 4;
const MAX_TICKS_PER_TRACK = 120;
const LOBE_TOLERANCE_PX = 0.25;

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

const resourceLimit = (message: string) => operationError("resource-limit", [], message);

interface Cubic1D {
  readonly p0: number;
  readonly p1: number;
  readonly p2: number;
  readonly p3: number;
}

interface Cubic2D {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly x3: number;
  readonly y3: number;
}

function evalCubic1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return mt2 * mt * p0 + 3 * mt2 * t * p1 + 3 * mt * t2 * p2 + t2 * t * p3;
}

function evalCubicDeriv1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const mt = 1 - t;
  return 3 * mt * mt * (p1 - p0) + 6 * mt * t * (p2 - p1) + 3 * t * t * (p3 - p2);
}

function splitCubicAt(c: Cubic2D, t: number): [Cubic2D, Cubic2D] {
  const mt = 1 - t;
  const x01 = mt * c.x0 + t * c.x1;
  const y01 = mt * c.y0 + t * c.y1;
  const x12 = mt * c.x1 + t * c.x2;
  const y12 = mt * c.y1 + t * c.y2;
  const x23 = mt * c.x2 + t * c.x3;
  const y23 = mt * c.y2 + t * c.y3;

  const x012 = mt * x01 + t * x12;
  const y012 = mt * y01 + t * y12;
  const x123 = mt * x12 + t * x23;
  const y123 = mt * y12 + t * y23;

  const xm = mt * x012 + t * x123;
  const ym = mt * y012 + t * y123;

  return [
    { x0: c.x0, y0: c.y0, x1: x01, y1: y01, x2: x012, y2: y012, x3: xm, y3: ym },
    { x0: xm, y0: ym, x1: x123, y1: y123, x2: x23, y2: y23, x3: c.x3, y3: c.y3 },
  ];
}

function solveMonotonicCubicY(y: Cubic1D, targetY: number, maxIter = 48): number {
  const increasing = y.p3 >= y.p0;
  let lo = 0;
  let hi = 1;
  let t = y.p3 === y.p0 ? 0.5 : Math.min(1, Math.max(0, (targetY - y.p0) / (y.p3 - y.p0)));

  for (let iter = 0; iter < maxIter; iter++) {
    const val = evalCubic1D(y.p0, y.p1, y.p2, y.p3, t) - targetY;
    if (Math.abs(val) < 1e-13) return t;
    if ((increasing && val < 0) || (!increasing && val > 0)) {
      lo = t;
    } else {
      hi = t;
    }
    if (hi - lo < 1e-14) return 0.5 * (lo + hi);
    const deriv = evalCubicDeriv1D(y.p0, y.p1, y.p2, y.p3, t);
    if (Math.abs(deriv) > 1e-12) {
      const next = t - val / deriv;
      t = next > lo && next < hi ? next : 0.5 * (lo + hi);
    } else {
      t = 0.5 * (lo + hi);
    }
  }
  return 0.5 * (lo + hi);
}

function evalXAtY(c: Cubic2D, y: number): number {
  const t = solveMonotonicCubicY({ p0: c.y0, p1: c.y1, p2: c.y2, p3: c.y3 }, y);
  return evalCubic1D(c.x0, c.x1, c.x2, c.x3, t);
}

function cubicFlatnessErrorSq(c: Cubic2D): number {
  const dx = c.x3 - c.x0;
  const dy = c.y3 - c.y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-18) {
    const d1 = (c.x1 - c.x0) ** 2 + (c.y1 - c.y0) ** 2;
    const d2 = (c.x2 - c.x0) ** 2 + (c.y2 - c.y0) ** 2;
    return Math.max(d1, d2);
  }
  const cross1 = (c.x1 - c.x0) * dy - (c.y1 - c.y0) * dx;
  const cross2 = (c.x2 - c.x0) * dy - (c.y2 - c.y0) * dx;
  return (0.5625 * Math.max(cross1 * cross1, cross2 * cross2)) / lenSq;
}

function collectAdaptiveYBreakpoints(c: Cubic2D, tolSq: number, outY: number[], depth = 0): void {
  if (depth >= 9 || cubicFlatnessErrorSq(c) <= tolSq) return;
  const [left, right] = splitCubicAt(c, 0.5);
  outY.push(left.y3);
  collectAdaptiveYBreakpoints(left, tolSq, outY, depth + 1);
  collectAdaptiveYBreakpoints(right, tolSq, outY, depth + 1);
}

function polygonBounds(points: readonly MicroPoint[]): GeometryBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return {
    x: normalizeZero(minX),
    y: normalizeZero(minY),
    width: normalizeZero(Math.max(0, maxX - minX)),
    height: normalizeZero(Math.max(0, maxY - minY)),
  };
}

function buildMonotoneRibbonLobe(
  cA: Cubic2D,
  cB: Cubic2D,
  yStart: number,
  yEnd: number,
  baseX: number,
  baseY: number,
  tolerancePx: number,
): MicroRibbonLobe | null {
  if (yEnd - yStart <= 1e-12) return null;

  const tolSq = Math.max(1e-6, tolerancePx * tolerancePx);
  const ysRaw: number[] = [yStart, yEnd];
  collectAdaptiveYBreakpoints(cA, tolSq, ysRaw);
  collectAdaptiveYBreakpoints(cB, tolSq, ysRaw);
  ysRaw.sort((a, b) => a - b);

  const ys: number[] = [yStart];
  const minYStep = Math.max(1e-7, (yEnd - yStart) * 1e-6);
  for (let i = 1; i < ysRaw.length - 1; i++) {
    const y = ysRaw[i]!;
    if (y > ys[ys.length - 1]! + minYStep && y < yEnd - minYStep) {
      ys.push(y);
    }
  }
  ys.push(yEnd);

  const rowCount = ys.length;
  const xLeft = new Float64Array(rowCount);
  const xRight = new Float64Array(rowCount);
  let maxSpan = 0;

  for (let i = 0; i < rowCount; i++) {
    const y = ys[i]!;
    const xa = evalXAtY(cA, y);
    const xb = evalXAtY(cB, y);
    const xl = Math.min(xa, xb);
    const xr = Math.max(xa, xb);
    xLeft[i] = xl;
    xRight[i] = xr;
    if (xr - xl > maxSpan) maxSpan = xr - xl;
  }

  if (maxSpan <= 1e-12) return null;

  const points: MicroPoint[] = [];
  const pushUnique = (lx: number, ly: number): void => {
    const px = normalizeZero(baseX + lx);
    const py = normalizeZero(baseY + ly);
    const prev = points[points.length - 1];
    if (prev && Math.abs(prev.x - px) <= 1e-9 && Math.abs(prev.y - py) <= 1e-9) {
      return;
    }
    points.push({ x: px, y: py });
  };

  for (let i = 0; i < rowCount; i++) {
    pushUnique(xLeft[i]!, ys[i]!);
  }
  for (let i = rowCount - 1; i >= 0; i--) {
    pushUnique(xRight[i]!, ys[i]!);
  }
  if (points.length >= 2) {
    const first = points[0]!;
    const last = points[points.length - 1]!;
    if (Math.abs(first.x - last.x) <= 1e-9 && Math.abs(first.y - last.y) <= 1e-9) {
      points.pop();
    }
  }
  if (points.length < 3) return null;

  return {
    points,
    bounds: polygonBounds(points),
  };
}

function decomposeCubicRibbon(
  q0: number,
  q1: number,
  bottomFirst: number,
  bottomSecond: number,
  yq: number,
  ys: number,
  curvature: number,
): {
  readonly commands: GeometryPathCommand[];
  readonly twisted: boolean;
  readonly crossingPoint: MicroPoint | null;
  readonly lobes: MicroRibbonLobe[];
} {
  const downY1 = normalizeZero(yq + curvature * (ys - yq));
  const downY2 = normalizeZero(yq + (1 - curvature) * (ys - yq));
  const upY1 = normalizeZero(ys + curvature * (yq - ys));
  const upY2 = normalizeZero(ys + (1 - curvature) * (yq - ys));

  const commands: GeometryPathCommand[] = [
    { type: "M", x: q0, y: yq },
    { type: "C", x1: q0, y1: downY1, x2: bottomFirst, y2: downY2, x: bottomFirst, y: ys },
    { type: "L", x: bottomSecond, y: ys },
    { type: "C", x1: bottomSecond, y1: upY1, x2: q1, y2: upY2, x: q1, y: yq },
    { type: "Z" },
  ];

  const baseX = Math.min(q0, q1, bottomFirst, bottomSecond);
  const baseY = Math.min(yq, ys);
  const down: Cubic2D = {
    x0: q0 - baseX,
    y0: yq - baseY,
    x1: q0 - baseX,
    y1: downY1 - baseY,
    x2: bottomFirst - baseX,
    y2: downY2 - baseY,
    x3: bottomFirst - baseX,
    y3: ys - baseY,
  };
  const up: Cubic2D = {
    x0: bottomSecond - baseX,
    y0: ys - baseY,
    x1: bottomSecond - baseX,
    y1: upY1 - baseY,
    x2: q1 - baseX,
    y2: upY2 - baseY,
    x3: q1 - baseX,
    y3: yq - baseY,
  };

  const diffTop = down.x0 - up.x3;
  const diffBot = down.x3 - up.x0;
  const eps = 1e-12;
  const localYq = down.y0;
  const localYs = down.y3;
  const strictlyCrosses = (diffTop < -eps && diffBot > eps) || (diffTop > eps && diffBot < -eps);

  if (strictlyCrosses && localYs > localYq + eps) {
    let loY = localYq;
    let hiY = localYs;
    const fLo = diffTop;
    for (let iter = 0; iter < 64; iter++) {
      const midY = 0.5 * (loY + hiY);
      const fMid = evalXAtY(down, midY) - evalXAtY(up, midY);
      if (Math.abs(fMid) < 1e-13 || hiY - loY < 1e-13) {
        loY = midY;
        hiY = midY;
        break;
      }
      if ((fLo < 0 && fMid < 0) || (fLo > 0 && fMid > 0)) {
        loY = midY;
      } else {
        hiY = midY;
      }
    }

    const yCrossLocal = 0.5 * (loY + hiY);
    const tDownCross = solveMonotonicCubicY(
      { p0: down.y0, p1: down.y1, p2: down.y2, p3: down.y3 },
      yCrossLocal,
    );
    const tUpCross = solveMonotonicCubicY(
      { p0: up.y0, p1: up.y1, p2: up.y2, p3: up.y3 },
      yCrossLocal,
    );
    const xCrossLocal =
      0.5 *
      (evalCubic1D(down.x0, down.x1, down.x2, down.x3, tDownCross) +
        evalCubic1D(up.x0, up.x1, up.x2, up.x3, tUpCross));

    const [downUpper, downLower] = splitCubicAt(down, tDownCross);
    const [upLower, upUpper] = splitCubicAt(up, tUpCross);

    const lobes: MicroRibbonLobe[] = [];
    const upper = buildMonotoneRibbonLobe(
      downUpper,
      upUpper,
      localYq,
      yCrossLocal,
      baseX,
      baseY,
      LOBE_TOLERANCE_PX,
    );
    const lower = buildMonotoneRibbonLobe(
      downLower,
      upLower,
      yCrossLocal,
      localYs,
      baseX,
      baseY,
      LOBE_TOLERANCE_PX,
    );
    if (upper) lobes.push(upper);
    if (lower) lobes.push(lower);

    return {
      commands,
      twisted: true,
      crossingPoint: {
        x: normalizeZero(baseX + xCrossLocal),
        y: normalizeZero(baseY + yCrossLocal),
      },
      lobes,
    };
  }

  const single = buildMonotoneRibbonLobe(
    down,
    up,
    localYq,
    localYs,
    baseX,
    baseY,
    LOBE_TOLERANCE_PX,
  );
  return {
    commands,
    twisted: false,
    crossingPoint: null,
    lobes: single ? [single] : [],
  };
}

function formatCompactBp(bp: number): string {
  if (bp === 0) return "0 bp";
  const abs = Math.abs(bp);
  const trim = (val: number, suffix: string): string => {
    const fixed = val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2);
    const cleaned = fixed.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
    return `${cleaned} ${suffix}`;
  };
  if (abs >= 1e9) return trim(bp / 1e9, "Gb");
  if (abs >= 1e6) return trim(bp / 1e6, "Mb");
  if (abs >= 1e3) return trim(bp / 1e3, "kb");
  return `${bp} bp`;
}

function niceTickStep(span: number, targetCount: number): number {
  if (!(span > 0) || !(targetCount > 0)) return 0;
  const step0 = span / targetCount;
  if (!Number.isFinite(step0) || step0 <= 0) return 0;
  let step1 = Math.pow(10, Math.floor(Math.log10(step0)));
  const error = step0 / step1;
  if (error >= Math.SQRT2 * 5) step1 *= 10;
  else if (error >= Math.sqrt(10)) step1 *= 5;
  else if (error >= Math.SQRT2) step1 *= 2;
  const rounded = Math.round(step1);
  return Math.max(1, Number.isFinite(rounded) && rounded > 0 ? rounded : Math.ceil(step0));
}

function buildTrackTicks(
  side: GeometrySide,
  region: Region,
  domainStart: number,
  trackX: number,
  scale: number,
  axisY: number,
  tickTargetCount: number,
): MicroTick[] {
  if (tickTargetCount <= 0 || !(scale > 0)) return [];
  const span = region.end - region.start;
  if (!(span > 0)) return [];
  const step = niceTickStep(span, tickTargetCount);
  if (!(step > 0)) return [];

  const firstTick = Math.ceil(region.start / step) * step;
  const ticks: MicroTick[] = [];
  const tickDir = side === "query" ? -1 : 1;
  const y1 = normalizeZero(axisY);
  const y2 = normalizeZero(axisY + tickDir * DEFAULT_TICK_LENGTH);
  const labelY = normalizeZero(axisY + tickDir * (DEFAULT_TICK_LENGTH + DEFAULT_TICK_LABEL_GAP));

  for (let pos = firstTick; pos <= region.end && ticks.length < MAX_TICKS_PER_TRACK; pos += step) {
    if (!Number.isSafeInteger(pos) || pos < 0) continue;
    const x = normalizeZero(trackX + (pos - domainStart) * scale);
    if (!Number.isFinite(x)) continue;
    ticks.push({
      position: pos,
      label: formatCompactBp(pos),
      x,
      y1,
      y2,
      labelY,
    });
  }
  return ticks;
}

function buildFeatureGlyph(
  side: GeometrySide,
  feature: ReadonlyFeature,
  track: MicroTrack,
  requestedGlyph: MicroGlyphKind,
  minArrowWidth: number,
): MicroFeatureGlyph {
  const x0 = normalizeZero(track.x + (feature.start - track.domainStart) * track.scale);
  const x1 = normalizeZero(track.x + (feature.end - track.domainStart) * track.scale);
  const width = normalizeZero(Math.max(0, x1 - x0));
  const y = track.y;
  const height = track.height;
  const subpixel = width < 1;

  const isUnknown = feature.strand === "unknown";
  const useArrow = requestedGlyph === "arrow" && !isUnknown && width >= minArrowWidth && height > 0;
  const glyphKind: MicroGlyphKind = useArrow ? "arrow" : "rect";
  const fallbackToRect = requestedGlyph === "arrow" && !useArrow;

  let points: MicroPoint[];
  if (glyphKind === "arrow") {
    const headLen = Math.min(width * 0.4, height * 0.6);
    const midY = normalizeZero(y + height / 2);
    if (feature.strand === "forward") {
      points = [
        { x: x0, y },
        { x: normalizeZero(x1 - headLen), y },
        { x: x1, y: midY },
        { x: normalizeZero(x1 - headLen), y: normalizeZero(y + height) },
        { x: x0, y: normalizeZero(y + height) },
      ];
    } else {
      points = [
        { x: normalizeZero(x0 + headLen), y },
        { x: x1, y },
        { x: x1, y: normalizeZero(y + height) },
        { x: normalizeZero(x0 + headLen), y: normalizeZero(y + height) },
        { x: x0, y: midY },
      ];
    }
  } else {
    points = [
      { x: x0, y },
      { x: x1, y },
      { x: x1, y: normalizeZero(y + height) },
      { x: x0, y: normalizeZero(y + height) },
    ];
  }

  return {
    side,
    annotationSetId: feature.annotationSetId,
    featureId: feature.id,
    sequence: feature.sequence,
    start: feature.start,
    end: feature.end,
    strand: feature.strand,
    kind: feature.kind,
    label: feature.label ?? null,
    glyphKind,
    fallbackToRect,
    x: x0,
    y,
    width,
    height,
    points,
    bounds: { x: x0, y, width, height },
    subpixel,
  };
}

function ribbonAttachmentSpan(glyph: MicroFeatureGlyph): {
  readonly x0: number;
  readonly x1: number;
} {
  if (glyph.glyphKind === "arrow" && glyph.points.length === 5) {
    // Attach flush to the arrow's flat horizontal shaft edge so ribbon corners
    // never overhang into empty space below/above the sloped arrowhead.
    if (glyph.strand === "forward") {
      return { x0: glyph.points[0]!.x, x1: glyph.points[1]!.x };
    }
    if (glyph.strand === "reverse") {
      return { x0: glyph.points[0]!.x, x1: glyph.points[1]!.x };
    }
  }
  return { x0: glyph.x, x1: normalizeZero(glyph.x + glyph.width) };
}

function relativeOrientation(
  queryStrand: ReadonlyFeature["strand"],
  subjectStrand: ReadonlyFeature["strand"],
): "forward" | "reverse" | "unknown" {
  if (queryStrand === "unknown" || subjectStrand === "unknown") return "unknown";
  return queryStrand === subjectStrand ? "forward" : "reverse";
}

function findSequenceLabel(
  summaryRows: ReadonlyArray<{ readonly sequence: SequenceRef; readonly label?: string }>,
  seq: SequenceRef,
): string | null {
  for (const row of summaryRows) {
    if (row.sequence.assemblyId === seq.assemblyId && row.sequence.sequenceId === seq.sequenceId) {
      return row.label ?? null;
    }
  }
  return null;
}

export function layoutMicro(
  handle: PreparedDataset,
  options: MicroLayoutOptions,
): Result<MicroGeometry> {
  const checked = checkPreparedOperation(handle, options, "MicroLayoutOptions");
  if (!checked.ok) return checked;
  const { state, value: opts } = checked;
  const { index } = state;

  // Validate queryRegion
  const qRegion = opts.queryRegion;
  if (qRegion.start >= qRegion.end) {
    return operationError(
      "invalid-interval",
      ["queryRegion", "end"],
      "Query region requires positive length.",
    );
  }
  const qSeqInfo = index.roleSequence("query", qRegion.sequence);
  if (!qSeqInfo.found) {
    return operationError(
      "role-mismatch",
      ["queryRegion", "sequence"],
      "Query region sequence is absent from the query role.",
    );
  }
  if (qSeqInfo.length !== null && qRegion.end > qSeqInfo.length) {
    return operationError(
      "out-of-bounds",
      ["queryRegion", "end"],
      "Query region exceeds known sequence length.",
    );
  }

  // Validate explicit subjectRegion when provided
  const explicitSubjectRegion = opts.subjectRegion ?? null;
  if (explicitSubjectRegion !== null) {
    if (explicitSubjectRegion.start >= explicitSubjectRegion.end) {
      return operationError(
        "invalid-interval",
        ["subjectRegion", "end"],
        "Subject region requires positive length.",
      );
    }
    const sSeqInfo = index.roleSequence("subject", explicitSubjectRegion.sequence);
    if (!sSeqInfo.found) {
      return operationError(
        "role-mismatch",
        ["subjectRegion", "sequence"],
        "Subject region sequence is absent from the subject role.",
      );
    }
    if (sSeqInfo.length !== null && explicitSubjectRegion.end > sSeqInfo.length) {
      return operationError(
        "out-of-bounds",
        ["subjectRegion", "end"],
        "Subject region exceeds known sequence length.",
      );
    }
  }

  // Validate optional pairIds filter
  let pairIdFilter: ReadonlySet<string> | null = null;
  if (opts.pairIds !== undefined && opts.pairIds !== null) {
    const filterErrors: Diagnostic[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < opts.pairIds.length; i++) {
      const pairId = opts.pairIds[i]!;
      if (seen.has(pairId)) {
        filterErrors.push(diagnostic("duplicate-id", ["pairIds", i], "Duplicate anchor pair ID."));
      } else {
        seen.add(pairId);
        if (!index.hasPair(pairId)) {
          filterErrors.push(
            diagnostic("unresolved-reference", ["pairIds", i], "Anchor pair does not exist."),
          );
        }
      }
    }
    if (filterErrors.length) return failure(filterErrors);
    pairIdFilter = seen;
  }

  const width = normalizeZero(opts.width);
  const height = normalizeZero(opts.height);
  const regionMode: RegionMode = opts.regionMode ?? "contained";
  const scaleMode: MicroScaleMode = opts.scaleMode ?? "independent";
  const glyph: MicroGlyphKind = opts.glyph ?? "arrow";
  const domainPaddingFraction = normalizeZero(
    opts.domainPaddingFraction ?? DEFAULT_DOMAIN_PADDING_FRACTION,
  );
  const minArrowWidth = normalizeZero(opts.minArrowWidth ?? DEFAULT_MIN_ARROW_WIDTH);
  const horizontalPadding = normalizeZero(opts.horizontalPadding ?? DEFAULT_HORIZONTAL_PADDING);
  const topPadding = normalizeZero(opts.topPadding ?? DEFAULT_TOP_PADDING);
  const bottomPadding = normalizeZero(opts.bottomPadding ?? DEFAULT_BOTTOM_PADDING);
  const trackHeight = normalizeZero(opts.trackHeight ?? DEFAULT_TRACK_HEIGHT);
  const tickTargetCount = opts.tickTargetCount ?? DEFAULT_TICK_TARGET_COUNT;
  const opacity = normalizeZero(opts.opacity ?? DEFAULT_OPACITY);
  const hitTolerance = normalizeZero(opts.hitTolerance ?? DEFAULT_HIT_TOLERANCE);
  const curvature = normalizeZero(opts.curvature ?? DEFAULT_CURVATURE);

  // Query features + candidate pairs from queryRegion
  const queryMatch = index.queryPairsFromQueryRegion(qRegion, regionMode);

  interface CandidatePairEntry {
    readonly pairId: string;
    readonly queryFeature: ReadonlyFeature;
    readonly subjectFeature: ReadonlyFeature;
  }

  let candidatePairs: CandidatePairEntry[] = [];
  for (let i = 0; i < queryMatch.pairs.length; i++) {
    const pair = queryMatch.pairs[i]!;
    if (pairIdFilter !== null && !pairIdFilter.has(pair.id)) continue;
    const subjectFeature = queryMatch.pairSubjectFeatures[i]!;
    if (explicitSubjectRegion !== null) {
      if (
        subjectFeature.sequence.assemblyId !== explicitSubjectRegion.sequence.assemblyId ||
        subjectFeature.sequence.sequenceId !== explicitSubjectRegion.sequence.sequenceId
      ) {
        continue;
      }
      const inSubjectRegion =
        regionMode === "contained"
          ? subjectFeature.start >= explicitSubjectRegion.start &&
            subjectFeature.end <= explicitSubjectRegion.end
          : subjectFeature.start < explicitSubjectRegion.end &&
            subjectFeature.end > explicitSubjectRegion.start;
      if (!inSubjectRegion) continue;
    }
    candidatePairs.push({
      pairId: pair.id,
      queryFeature: queryMatch.pairQueryFeatures[i]!,
      subjectFeature,
    });
  }

  // Optional oneBestHit delegation before auto-deriving subjectRegion
  let oneBestHitApplied = false;
  let oneBestHitCounts: OneBestHitCounts | null = null;
  if (opts.oneBestHit !== undefined && opts.oneBestHit !== null) {
    const obhReq =
      opts.oneBestHit.pairIds !== undefined
        ? opts.oneBestHit
        : { ...opts.oneBestHit, pairIds: candidatePairs.map((c) => c.pairId) };
    const reduced = reduceOneBestHit(handle, obhReq);
    if (!reduced.ok) {
      return failure(
        reduced.diagnostics.map((d) => ({
          ...d,
          path: ["oneBestHit", ...d.path],
        })),
      );
    }
    oneBestHitApplied = true;
    oneBestHitCounts = reduced.value.counts;
    const retained = new Set(reduced.value.retainedPairIds);
    candidatePairs = candidatePairs.filter((c) => retained.has(c.pairId));
  }

  // Resolve subjectRegion (explicit or auto-derived from matched subject features)
  const warnings: Diagnostic[] = [];
  const matchedSubjectSeqOrder = state.data.comparison.subject.sequenceIds;
  const matchedBySubjectSeq = new Map<
    string,
    {
      readonly sequence: SequenceRef;
      count: number;
      minStart: number;
      maxEnd: number;
    }
  >();

  for (const entry of candidatePairs) {
    const sf = entry.subjectFeature;
    const seqId = sf.sequence.sequenceId;
    let bucket = matchedBySubjectSeq.get(seqId);
    if (!bucket) {
      bucket = {
        sequence: sf.sequence,
        count: 0,
        minStart: sf.start,
        maxEnd: sf.end,
      };
      matchedBySubjectSeq.set(seqId, bucket);
    }
    bucket.count++;
    if (sf.start < bucket.minStart) bucket.minStart = sf.start;
    if (sf.end > bucket.maxEnd) bucket.maxEnd = sf.end;
  }

  const matchedSubjectSequences: SequenceRef[] = [];
  for (const seqId of matchedSubjectSeqOrder) {
    const bucket = matchedBySubjectSeq.get(seqId);
    if (bucket) matchedSubjectSequences.push(bucket.sequence);
  }

  let resolvedSubjectRegion: Region | null = explicitSubjectRegion;
  const subjectRegionDerived = explicitSubjectRegion === null;

  if (subjectRegionDerived && matchedSubjectSequences.length > 0) {
    // Select primary subject sequence by highest matched pair count, tie-breaking by canonical sequence order
    let bestBucket = matchedBySubjectSeq.get(matchedSubjectSequences[0]!.sequenceId)!;
    for (let i = 1; i < matchedSubjectSequences.length; i++) {
      const candidate = matchedBySubjectSeq.get(matchedSubjectSequences[i]!.sequenceId)!;
      if (candidate.count > bestBucket.count) {
        bestBucket = candidate;
      }
    }
    resolvedSubjectRegion = {
      sequence: bestBucket.sequence,
      start: bestBucket.minStart,
      end: bestBucket.maxEnd,
    };

    if (matchedSubjectSequences.length > 1) {
      const allIds = matchedSubjectSequences.map((s) => s.sequenceId).join(", ");
      warnings.push(
        diagnostic(
          "invalid-mapping",
          ["subjectRegion"],
          `Matched subject features span multiple reference sequences (${allIds}); auto-derived subjectRegion uses primary sequence "${bestBucket.sequence.sequenceId}".`,
          "warning",
        ),
      );
    }
  }

  const base = {
    datasetId: handle.datasetId,
    revision: handle.revision,
    coordinateSystem: "zero-based-half-open" as const,
    width,
    height,
    scaleMode,
    glyph,
    regionMode,
    domainPaddingFraction,
    curvature,
    opacity,
    hitTolerance,
    queryRegion: qRegion,
    subjectRegion: resolvedSubjectRegion,
    subjectRegionDerived,
    matchedSubjectSequences,
    oneBestHitApplied,
    oneBestHitCounts,
  };

  // Check viewport geometry feasibility
  const usableWidth = width - 2 * horizontalPadding;
  const queryY = topPadding;
  const yq = normalizeZero(topPadding + trackHeight);
  const ys = normalizeZero(height - bottomPadding - trackHeight);

  if (!(usableWidth > 0 && ys > yq)) {
    return success<MicroGeometry>(
      {
        ...base,
        status: "suspended",
        reason: "insufficient-size",
        emptyLabel: null,
        queryTrack: null,
        subjectTrack: null,
        queryFeatures: [],
        subjectFeatures: [],
        ribbons: [],
      },
      [
        ...warnings,
        diagnostic(
          "insufficient-size",
          [],
          "Viewport lacks positive usable width or track separation.",
          "warning",
        ),
      ],
    );
  }

  // Compute genomic domains and scales
  const qSpan = qRegion.end - qRegion.start;
  const qPad = qSpan * domainPaddingFraction;
  const qDomainStart = normalizeZero(qRegion.start - qPad);
  const qDomainEnd = normalizeZero(qRegion.end + qPad);
  const qDomainSpan = qDomainEnd - qDomainStart;

  let sDomainStart = 0;
  let sDomainEnd = 0;
  let sDomainSpan = 0;
  if (resolvedSubjectRegion !== null) {
    const sSpan = resolvedSubjectRegion.end - resolvedSubjectRegion.start;
    const sPad = sSpan * domainPaddingFraction;
    sDomainStart = normalizeZero(resolvedSubjectRegion.start - sPad);
    sDomainEnd = normalizeZero(resolvedSubjectRegion.end + sPad);
    sDomainSpan = sDomainEnd - sDomainStart;
  }

  let qScale: number;
  let sScale: number;
  if (scaleMode === "shared" && resolvedSubjectRegion !== null) {
    const sharedScale = Math.min(usableWidth / qDomainSpan, usableWidth / sDomainSpan);
    qScale = sharedScale;
    sScale = sharedScale;
  } else {
    qScale = usableWidth / qDomainSpan;
    sScale = resolvedSubjectRegion !== null ? usableWidth / sDomainSpan : 0;
  }

  if (
    !Number.isFinite(qScale) ||
    qScale <= 0 ||
    (resolvedSubjectRegion !== null && (!Number.isFinite(sScale) || sScale <= 0))
  ) {
    return resourceLimit("Microsynteny track scale exceeds finite binary64 representation.");
  }

  const qTrackWidth = normalizeZero(qDomainSpan * qScale);
  const qAxisY = normalizeZero(queryY);
  const queryTrack: MicroTrack = {
    side: "query",
    sequence: qRegion.sequence,
    label: findSequenceLabel(index.summary.query, qRegion.sequence),
    region: qRegion,
    domainStart: qDomainStart,
    domainEnd: qDomainEnd,
    scale: normalizeZero(qScale),
    x: horizontalPadding,
    y: normalizeZero(queryY),
    width: qTrackWidth,
    height: trackHeight,
    axisY: qAxisY,
    ticks: buildTrackTicks(
      "query",
      qRegion,
      qDomainStart,
      horizontalPadding,
      qScale,
      qAxisY,
      tickTargetCount,
    ),
  };

  let subjectTrack: MicroTrack | null = null;
  let subjectRawFeatures: readonly ReadonlyFeature[] = [];
  if (resolvedSubjectRegion !== null) {
    const sTrackWidth = normalizeZero(sDomainSpan * sScale);
    const sAxisY = normalizeZero(ys + trackHeight);
    subjectTrack = {
      side: "subject",
      sequence: resolvedSubjectRegion.sequence,
      label: findSequenceLabel(index.summary.subject, resolvedSubjectRegion.sequence),
      region: resolvedSubjectRegion,
      domainStart: sDomainStart,
      domainEnd: sDomainEnd,
      scale: normalizeZero(sScale),
      x: horizontalPadding,
      y: ys,
      width: sTrackWidth,
      height: trackHeight,
      axisY: sAxisY,
      ticks: buildTrackTicks(
        "subject",
        resolvedSubjectRegion,
        sDomainStart,
        horizontalPadding,
        sScale,
        sAxisY,
        tickTargetCount,
      ),
    };
    subjectRawFeatures = index.querySideFeatures("subject", resolvedSubjectRegion, regionMode);
  }

  const queryFeatures: MicroFeatureGlyph[] = [];
  const queryGlyphById = new Map<string, MicroFeatureGlyph>();
  for (const feature of queryMatch.queryFeatures) {
    const g = buildFeatureGlyph("query", feature, queryTrack, glyph, minArrowWidth);
    queryFeatures.push(g);
    queryGlyphById.set(feature.id, g);
  }

  const subjectFeatures: MicroFeatureGlyph[] = [];
  const subjectGlyphById = new Map<string, MicroFeatureGlyph>();
  if (subjectTrack !== null) {
    for (const feature of subjectRawFeatures) {
      const g = buildFeatureGlyph("subject", feature, subjectTrack, glyph, minArrowWidth);
      subjectFeatures.push(g);
      subjectGlyphById.set(feature.id, g);
    }
  }

  const ribbons: MicroRibbon[] = [];
  const bandHeight = normalizeZero(ys - yq);
  if (subjectTrack !== null) {
    for (const entry of candidatePairs) {
      const qGlyph = queryGlyphById.get(entry.queryFeature.id);
      const sGlyph = subjectGlyphById.get(entry.subjectFeature.id);
      if (!qGlyph || !sGlyph) continue;

      const qAttach = ribbonAttachmentSpan(qGlyph);
      const sAttach = ribbonAttachmentSpan(sGlyph);
      const q0 = qAttach.x0;
      const q1 = qAttach.x1;
      const s0 = sAttach.x0;
      const s1 = sAttach.x1;

      if (
        !Number.isFinite(q0) ||
        !Number.isFinite(q1) ||
        !Number.isFinite(s0) ||
        !Number.isFinite(s1)
      ) {
        return resourceLimit(
          "Microsynteny ribbon coordinates exceed finite binary64 representation.",
        );
      }

      const orientation = relativeOrientation(qGlyph.strand, sGlyph.strand);
      const reverse = orientation === "reverse";
      const unknown = orientation === "unknown";
      const bottomFirst = reverse ? s1 : s0;
      const bottomSecond = reverse ? s0 : s1;

      const decomp = decomposeCubicRibbon(q0, q1, bottomFirst, bottomSecond, yq, ys, curvature);

      const minX = normalizeZero(Math.min(q0, q1, s0, s1));
      const maxX = normalizeZero(Math.max(q0, q1, s0, s1));
      const boundsWidth = normalizeZero(maxX - minX);
      const subpixel = qGlyph.subpixel || sGlyph.subpixel;

      ribbons.push({
        pairId: entry.pairId,
        order: ribbons.length,
        queryFeature: {
          annotationSetId: entry.queryFeature.annotationSetId,
          featureId: entry.queryFeature.id,
        },
        subjectFeature: {
          annotationSetId: entry.subjectFeature.annotationSetId,
          featureId: entry.subjectFeature.id,
        },
        queryStrand: qGlyph.strand,
        subjectStrand: sGlyph.strand,
        orientation,
        twisted: decomp.twisted,
        dashed: unknown,
        crossingPoint: decomp.crossingPoint,
        commands: decomp.commands,
        lobes: decomp.lobes,
        bounds: { x: minX, y: yq, width: boundsWidth, height: bandHeight },
        fillRule: "nonzero",
        opacity,
        subpixel,
        displayTreatment: subpixel ? "subpixel-outline" : "none",
      });
    }
  }

  const emptyLabel =
    queryFeatures.length === 0 && subjectFeatures.length === 0
      ? "No features"
      : ribbons.length === 0
        ? "No anchor pairs"
        : null;

  return success<MicroGeometry>(
    {
      ...base,
      status: "ready",
      reason: null,
      emptyLabel,
      queryTrack,
      subjectTrack,
      queryFeatures,
      subjectFeatures,
      ribbons,
    },
    warnings,
  );
}
