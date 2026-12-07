import type { GeometryPathCommand, GeometryRibbon, ParallelGeometry } from "@synvista/core";
import type { ProbePoint, RasterCheckResult, RasterSampleFailure, RenderStyle } from "./types.js";

export const DEFAULT_RENDER_STYLE: RenderStyle = Object.freeze({
  forwardFill: "#3b82f6",
  reverseFill: "#ef4444",
  unknownFill: "#8b5cf6",
  unknownStroke: "#4c1d95",
  trackQueryFill: "#cbd5e1",
  trackSubjectFill: "#94a3b8",
  trackStroke: "#334155",
  hoverStroke: "#0f172a",
  selectedStroke: "#f59e0b",
  highlightFill: "#fbbf24",
  backgroundColor: "#ffffff",
  opacity: 0.6,
  hitTolerance: 2,
  subpixelOutlineWidth: 1,
});

export function parseHexColor(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0]! + clean[0]!, 16);
    const g = Number.parseInt(clean[1]! + clean[1]!, 16);
    const b = Number.parseInt(clean[2]! + clean[2]!, 16);
    return [r, g, b];
  }
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    return [r, g, b];
  }
  throw new Error(`Unsupported hex color: ${hex}`);
}

export function compositeSourceOver(
  dstRgb: readonly [number, number, number],
  srcRgb: readonly [number, number, number],
  alpha: number,
): [number, number, number] {
  const inv = 1 - alpha;
  return [
    srcRgb[0] * alpha + dstRgb[0] * inv,
    srcRgb[1] * alpha + dstRgb[1] * inv,
    srcRgb[2] * alpha + dstRgb[2] * inv,
  ];
}

interface Cubic1D {
  readonly p0: number;
  readonly p1: number;
  readonly p2: number;
  readonly p3: number;
}

export interface Cubic2D {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly x3: number;
  readonly y3: number;
}

export function evalCubic1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return mt2 * mt * p0 + 3 * mt2 * t * p1 + 3 * mt * t2 * p2 + t2 * t * p3;
}

export function evalCubicDeriv1D(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number,
): number {
  const mt = 1 - t;
  return 3 * mt * mt * (p1 - p0) + 6 * mt * t * (p2 - p1) + 3 * t * t * (p3 - p2);
}

export function splitCubicAt(c: Cubic2D, t: number): [Cubic2D, Cubic2D] {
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

function splitCubicAtYExtrema(c: Cubic2D): Cubic2D[] {
  // y'(t) = 3*(a*t^2 + 2*b*t + d) where:
  // a = -y0 + 3*y1 - 3*y2 + y3, b = y0 - 2*y1 + y2, d = y1 - y0
  const a = -c.y0 + 3 * c.y1 - 3 * c.y2 + c.y3;
  const b = c.y0 - 2 * c.y1 + c.y2;
  const d = c.y1 - c.y0;
  const roots: number[] = [];
  const eps = 1e-12;

  if (Math.abs(a) < eps) {
    if (Math.abs(b) > eps) {
      const t = -d / (2 * b);
      if (t > eps && t < 1 - eps) roots.push(t);
    }
  } else {
    const disc = b * b - a * d;
    if (disc >= 0) {
      const sqrtDisc = Math.sqrt(disc);
      const t1 = (-b - sqrtDisc) / a;
      const t2 = (-b + sqrtDisc) / a;
      if (t1 > eps && t1 < 1 - eps) roots.push(t1);
      if (t2 > eps && t2 < 1 - eps && Math.abs(t2 - t1) > eps) roots.push(t2);
    }
  }

  if (roots.length === 0) return [c];
  roots.sort((u, v) => u - v);

  if (roots.length === 1) {
    return splitCubicAt(c, roots[0]!);
  }
  const [first, rest] = splitCubicAt(c, roots[0]!);
  const remT = (roots[1]! - roots[0]!) / (1 - roots[0]!);
  const [second, third] = splitCubicAt(rest, remT);
  return [first, second, third];
}

export function solveMonotonicCubicY(y: Cubic1D, targetY: number): number {
  const increasing = y.p3 >= y.p0;
  let lo = 0;
  let hi = 1;
  let t = y.p3 === y.p0 ? 0.5 : Math.min(1, Math.max(0, (targetY - y.p0) / (y.p3 - y.p0)));

  for (let iter = 0; iter < 48; iter++) {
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

function lineWindingDelta(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  if (y0 <= py) {
    if (y1 > py) {
      const xCross = x0 + ((py - y0) / (y1 - y0)) * (x1 - x0);
      if (xCross > px) return 1;
    }
  } else if (y1 <= py) {
    const xCross = x0 + ((py - y0) / (y1 - y0)) * (x1 - x0);
    if (xCross > px) return -1;
  }
  return 0;
}

function monotonicCubicWindingDelta(px: number, py: number, c: Cubic2D): number {
  let dir = 0;
  if (c.y0 <= py && c.y3 > py) {
    dir = 1;
  } else if (c.y3 <= py && c.y0 > py) {
    dir = -1;
  } else {
    return 0;
  }

  const maxX = Math.max(c.x0, c.x1, c.x2, c.x3);
  if (maxX <= px) return 0;
  const minX = Math.min(c.x0, c.x1, c.x2, c.x3);
  if (minX > px) return dir;

  const t = solveMonotonicCubicY({ p0: c.y0, p1: c.y1, p2: c.y2, p3: c.y3 }, py);
  const xCross = evalCubic1D(c.x0, c.x1, c.x2, c.x3, t);
  return xCross > px ? dir : 0;
}

/**
 * Exact analytical nonzero winding number for a closed GeometryRibbon contour.
 * Returns nonzero when (px, py) lies strictly inside the filled region.
 */
export function windingNumber(
  px: number,
  py: number,
  ribbon: Pick<GeometryRibbon, "commands" | "bounds">,
): number {
  const b = ribbon.bounds;
  if (px < b.x || px > b.x + b.width || py < b.y || py > b.y + b.height) {
    return 0;
  }
  return windingNumberCommands(px, py, ribbon.commands);
}

export function windingNumberCommands(
  px: number,
  py: number,
  commands: readonly GeometryPathCommand[],
): number {
  let winding = 0;
  let startX = 0;
  let startY = 0;
  let curX = 0;
  let curY = 0;
  let hasStart = false;

  for (const cmd of commands) {
    switch (cmd.type) {
      case "M": {
        startX = cmd.x;
        startY = cmd.y;
        curX = cmd.x;
        curY = cmd.y;
        hasStart = true;
        break;
      }
      case "L": {
        winding += lineWindingDelta(px, py, curX, curY, cmd.x, cmd.y);
        curX = cmd.x;
        curY = cmd.y;
        break;
      }
      case "C": {
        const seg: Cubic2D = {
          x0: curX,
          y0: curY,
          x1: cmd.x1,
          y1: cmd.y1,
          x2: cmd.x2,
          y2: cmd.y2,
          x3: cmd.x,
          y3: cmd.y,
        };
        const pieces = splitCubicAtYExtrema(seg);
        for (const piece of pieces) {
          winding += monotonicCubicWindingDelta(px, py, piece);
        }
        curX = cmd.x;
        curY = cmd.y;
        break;
      }
      case "Z": {
        if (hasStart && (curX !== startX || curY !== startY)) {
          winding += lineWindingDelta(px, py, curX, curY, startX, startY);
          curX = startX;
          curY = startY;
        }
        break;
      }
    }
  }
  return winding;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - x0;
    const ey = py - y0;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / lenSq));
  const projX = x0 + t * dx;
  const projY = y0 + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

function aabbLowerBoundDistSq(
  px: number,
  py: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): number {
  const dx = px < minX ? minX - px : px > maxX ? px - maxX : 0;
  const dy = py < minY ? minY - py : py > maxY ? py - maxY : 0;
  return dx * dx + dy * dy;
}

const INV_PHI = (Math.sqrt(5) - 1) / 2;

function refineCubicMinDistSq(
  px: number,
  py: number,
  c: Cubic2D,
  tLo: number,
  tHi: number,
): number {
  let a = tLo;
  let b = tHi;
  let c1 = b - INV_PHI * (b - a);
  let c2 = a + INV_PHI * (b - a);

  const distSqAt = (t: number): number => {
    const x = evalCubic1D(c.x0, c.x1, c.x2, c.x3, t) - px;
    const y = evalCubic1D(c.y0, c.y1, c.y2, c.y3, t) - py;
    return x * x + y * y;
  };

  let f1 = distSqAt(c1);
  let f2 = distSqAt(c2);

  for (let i = 0; i < 36; i++) {
    if (b - a < 1e-9) break;
    if (f1 < f2) {
      b = c2;
      c2 = c1;
      f2 = f1;
      c1 = b - INV_PHI * (b - a);
      f1 = distSqAt(c1);
    } else {
      a = c1;
      c1 = c2;
      f1 = f2;
      c2 = a + INV_PHI * (b - a);
      f2 = distSqAt(c2);
    }
  }
  return Math.min(f1, f2, distSqAt(0.5 * (a + b)));
}

const CUBIC_DIST_N = 32;
const CUBIC_DIST_SAMPLES = new Float64Array(CUBIC_DIST_N + 1);

function pointToCubicDistSq(px: number, py: number, c: Cubic2D, bestDistSq: number): number {
  const minX = Math.min(c.x0, c.x1, c.x2, c.x3);
  const maxX = Math.max(c.x0, c.x1, c.x2, c.x3);
  const minY = Math.min(c.y0, c.y1, c.y2, c.y3);
  const maxY = Math.max(c.y0, c.y1, c.y2, c.y3);
  if (aabbLowerBoundDistSq(px, py, minX, minY, maxX, maxY) >= bestDistSq) {
    return bestDistSq;
  }

  const N = CUBIC_DIST_N;
  const samples = CUBIC_DIST_SAMPLES;
  let minD = bestDistSq;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const x = evalCubic1D(c.x0, c.x1, c.x2, c.x3, t) - px;
    const y = evalCubic1D(c.y0, c.y1, c.y2, c.y3, t) - py;
    const d = x * x + y * y;
    samples[i] = d;
    if (d < minD) minD = d;
  }

  for (let i = 0; i <= N; i++) {
    const prev = i > 0 ? samples[i - 1]! : Number.POSITIVE_INFINITY;
    const curr = samples[i]!;
    const next = i < N ? samples[i + 1]! : Number.POSITIVE_INFINITY;
    if (curr <= prev && curr <= next) {
      const lo = Math.max(0, (i - 1) / N);
      const hi = Math.min(1, (i + 1) / N);
      const refined = refineCubicMinDistSq(px, py, c, lo, hi);
      if (refined < minD) minD = refined;
    }
  }
  return minD;
}

/**
 * Exact minimum Euclidean distance from (px, py) to the closed boundary of a ribbon.
 */
export function distanceToRibbonBoundary(
  px: number,
  py: number,
  ribbon: Pick<GeometryRibbon, "commands">,
): number {
  let minDistSq = Number.POSITIVE_INFINITY;
  let startX = 0;
  let startY = 0;
  let curX = 0;
  let curY = 0;
  let hasStart = false;

  for (const cmd of ribbon.commands) {
    switch (cmd.type) {
      case "M": {
        startX = cmd.x;
        startY = cmd.y;
        curX = cmd.x;
        curY = cmd.y;
        hasStart = true;
        break;
      }
      case "L": {
        const d = pointToSegmentDistSq(px, py, curX, curY, cmd.x, cmd.y);
        if (d < minDistSq) minDistSq = d;
        curX = cmd.x;
        curY = cmd.y;
        break;
      }
      case "C": {
        const seg: Cubic2D = {
          x0: curX,
          y0: curY,
          x1: cmd.x1,
          y1: cmd.y1,
          x2: cmd.x2,
          y2: cmd.y2,
          x3: cmd.x,
          y3: cmd.y,
        };
        const d = pointToCubicDistSq(px, py, seg, minDistSq);
        if (d < minDistSq) minDistSq = d;
        curX = cmd.x;
        curY = cmd.y;
        break;
      }
      case "Z": {
        if (hasStart) {
          const d = pointToSegmentDistSq(px, py, curX, curY, startX, startY);
          if (d < minDistSq) minDistSq = d;
          curX = startX;
          curY = startY;
        }
        break;
      }
    }
  }
  return Math.sqrt(minDistSq);
}

function isWithinRibbonBoundary(
  px: number,
  py: number,
  ribbon: Pick<GeometryRibbon, "commands">,
  threshold: number,
): boolean {
  const thresholdSq = threshold * threshold;
  let startX = 0;
  let startY = 0;
  let curX = 0;
  let curY = 0;
  let hasStart = false;
  let cubics: Cubic2D[] | null = null;

  for (const cmd of ribbon.commands) {
    switch (cmd.type) {
      case "M": {
        startX = cmd.x;
        startY = cmd.y;
        curX = cmd.x;
        curY = cmd.y;
        hasStart = true;
        break;
      }
      case "L": {
        if (pointToSegmentDistSq(px, py, curX, curY, cmd.x, cmd.y) <= thresholdSq) {
          return true;
        }
        curX = cmd.x;
        curY = cmd.y;
        break;
      }
      case "C": {
        const seg: Cubic2D = {
          x0: curX,
          y0: curY,
          x1: cmd.x1,
          y1: cmd.y1,
          x2: cmd.x2,
          y2: cmd.y2,
          x3: cmd.x,
          y3: cmd.y,
        };
        if (cubics === null) cubics = [seg];
        else cubics.push(seg);
        curX = cmd.x;
        curY = cmd.y;
        break;
      }
      case "Z": {
        if (hasStart) {
          if (pointToSegmentDistSq(px, py, curX, curY, startX, startY) <= thresholdSq) {
            return true;
          }
          curX = startX;
          curY = startY;
        }
        break;
      }
    }
  }

  if (cubics !== null) {
    // Allow tiny epsilon above thresholdSq so boundary equality matches Math.sqrt(d) <= threshold
    const limitSq = thresholdSq + 1e-12;
    for (let i = 0; i < cubics.length; i++) {
      const d = pointToCubicDistSq(px, py, cubics[i]!, limitSq);
      if (Math.sqrt(d) <= threshold) {
        return true;
      }
    }
  }
  return false;
}

function isCubicXYMonotonic(c: Cubic2D): boolean {
  const xMono =
    (c.x0 <= c.x1 && c.x1 <= c.x2 && c.x2 <= c.x3) ||
    (c.x0 >= c.x1 && c.x1 >= c.x2 && c.x2 >= c.x3);
  const yMono =
    (c.y0 <= c.y1 && c.y1 <= c.y2 && c.y2 <= c.y3) ||
    (c.y0 >= c.y1 && c.y1 >= c.y2 && c.y2 >= c.y3);
  return xMono && yMono;
}

export function cubicXAtY(c: Cubic2D, y: number): number {
  if (y <= Math.min(c.y0, c.y3)) {
    return c.y0 <= c.y3 ? c.x0 : c.x3;
  }
  if (y >= Math.max(c.y0, c.y3)) {
    return c.y0 >= c.y3 ? c.x0 : c.x3;
  }
  const t = solveMonotonicCubicY({ p0: c.y0, p1: c.y1, p2: c.y2, p3: c.y3 }, y);
  return evalCubic1D(c.x0, c.x1, c.x2, c.x3, t);
}

/**
 * S3 analytical picking oracle: scans eligible ribbons in reverse drawing order.
 * Hits if nonzero winding containment OR Euclidean distance to boundary <= hitTolerance.
 */
export function pickRibbonOracle(
  ribbons: readonly GeometryRibbon[],
  px: number,
  py: number,
  hitTolerance: number,
): string | null {
  for (let i = ribbons.length - 1; i >= 0; i--) {
    const ribbon = ribbons[i]!;
    const b = ribbon.bounds;
    if (
      px < b.x - hitTolerance ||
      px > b.x + b.width + hitTolerance ||
      py < b.y - hitTolerance ||
      py > b.y + b.height + hitTolerance
    ) {
      continue;
    }
    if (
      windingNumber(px, py, ribbon) !== 0 ||
      distanceToRibbonBoundary(px, py, ribbon) <= hitTolerance
    ) {
      return ribbon.blockId;
    }
  }
  return null;
}

/**
 * Returns all ribbons hit at (px, py) in ascending drawing order (last element wins).
 */
export function getRibbonHitsAtPoint(
  ribbons: readonly GeometryRibbon[],
  px: number,
  py: number,
  hitTolerance: number,
): string[] {
  const hits: string[] = [];
  for (const ribbon of ribbons) {
    const b = ribbon.bounds;
    if (
      px < b.x - hitTolerance ||
      px > b.x + b.width + hitTolerance ||
      py < b.y - hitTolerance ||
      py > b.y + b.height + hitTolerance
    ) {
      continue;
    }
    if (
      windingNumber(px, py, ribbon) !== 0 ||
      distanceToRibbonBoundary(px, py, ribbon) <= hitTolerance
    ) {
      hits.push(ribbon.blockId);
    }
  }
  return hits;
}

interface ParsedStandardRibbon {
  readonly ribbon: GeometryRibbon;
  readonly fillRgb: readonly [number, number, number];
  readonly downCubic: Cubic2D;
  readonly upCubic: Cubic2D;
  readonly yq: number;
  readonly ys: number;
}

function tryParseStandardRibbon(
  ribbon: GeometryRibbon,
  style: RenderStyle,
): ParsedStandardRibbon | null {
  if (ribbon.commands.length !== 5) return null;
  const c0 = ribbon.commands[0]!;
  const c1 = ribbon.commands[1]!;
  const c2 = ribbon.commands[2]!;
  const c3 = ribbon.commands[3]!;
  const c4 = ribbon.commands[4]!;
  if (c0.type !== "M" || c1.type !== "C" || c2.type !== "L" || c3.type !== "C" || c4.type !== "Z") {
    return null;
  }
  const fillHex =
    ribbon.orientation === "forward"
      ? style.forwardFill
      : ribbon.orientation === "reverse"
        ? style.reverseFill
        : style.unknownFill;
  return {
    ribbon,
    fillRgb: parseHexColor(fillHex),
    downCubic: {
      x0: c0.x,
      y0: c0.y,
      x1: c1.x1,
      y1: c1.y1,
      x2: c1.x2,
      y2: c1.y2,
      x3: c1.x,
      y3: c1.y,
    },
    upCubic: {
      x0: c2.x,
      y0: c2.y,
      x1: c3.x1,
      y1: c3.y1,
      x2: c3.x2,
      y2: c3.y2,
      x3: c3.x,
      y3: c3.y,
    },
    yq: c0.y,
    ys: c1.y,
  };
}

function ribbonSpanAtY(
  pr: ParsedStandardRibbon,
  y: number,
): {
  readonly xLeft: number;
  readonly xRight: number;
  readonly xDown: number;
  readonly xUp: number;
} | null {
  if (y <= pr.yq || y >= pr.ys) return null;
  const tDown = solveMonotonicCubicY(
    { p0: pr.downCubic.y0, p1: pr.downCubic.y1, p2: pr.downCubic.y2, p3: pr.downCubic.y3 },
    y,
  );
  const tUp = solveMonotonicCubicY(
    { p0: pr.upCubic.y0, p1: pr.upCubic.y1, p2: pr.upCubic.y2, p3: pr.upCubic.y3 },
    y,
  );
  const xDown = evalCubic1D(
    pr.downCubic.x0,
    pr.downCubic.x1,
    pr.downCubic.x2,
    pr.downCubic.x3,
    tDown,
  );
  const xUp = evalCubic1D(pr.upCubic.x0, pr.upCubic.x1, pr.upCubic.x2, pr.upCubic.x3, tUp);
  return {
    xLeft: Math.min(xDown, xUp),
    xRight: Math.max(xDown, xUp),
    xDown,
    xUp,
  };
}

function distanceToTrackBoundary(
  px: number,
  py: number,
  x: number,
  y: number,
  w: number,
  h: number,
): number {
  const x2 = x + w;
  const y2 = y + h;
  if (px >= x && px <= x2 && py >= y && py <= y2) {
    return Math.min(px - x, x2 - px, py - y, y2 - py);
  }
  const dx = px < x ? x - px : px > x2 ? px - x2 : 0;
  const dy = py < y ? y - py : py > y2 ? py - y2 : 0;
  return Math.hypot(dx, dy);
}

export interface RasterEvaluationOptions {
  readonly channelTolerance?: number;
  readonly edgeBandCssPx?: number;
  readonly contourDeviationToleranceCssPx?: number;
  readonly maxRecordedFailures?: number;
  readonly checkTracks?: boolean;
  readonly useSpatialGrid?: boolean;
}

interface SpatialGrid2D {
  readonly cellW: number;
  readonly cellH: number;
  readonly cols: number;
  readonly rows: number;
  readonly widthCss: number;
  readonly heightCss: number;
  readonly cells: Array<number[] | null>;
}

function createSpatialGrid2D(
  widthCss: number,
  heightCss: number,
  cellW: number,
  cellH: number,
): SpatialGrid2D {
  const cols = Math.max(1, Math.ceil(widthCss / cellW));
  const rows = Math.max(1, Math.ceil(heightCss / cellH));
  return {
    cellW,
    cellH,
    cols,
    rows,
    widthCss,
    heightCss,
    cells: new Array<number[] | null>(cols * rows).fill(null),
  };
}

function insertIntoSpatialGrid2D(
  grid: SpatialGrid2D,
  index: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): void {
  if (maxX < 0 || minX >= grid.widthCss || maxY < 0 || minY >= grid.heightCss) {
    return;
  }
  const c0 = Math.max(0, Math.floor(minX / grid.cellW));
  const c1 = Math.min(grid.cols - 1, Math.floor(maxX / grid.cellW));
  const r0 = Math.max(0, Math.floor(minY / grid.cellH));
  const r1 = Math.min(grid.rows - 1, Math.floor(maxY / grid.cellH));
  for (let r = r0; r <= r1; r++) {
    const rowOff = r * grid.cols;
    for (let c = c0; c <= c1; c++) {
      const idx = rowOff + c;
      let list = grid.cells[idx];
      if (!list) {
        list = [];
        grid.cells[idx] = list;
      }
      list.push(index);
    }
  }
}

function querySpatialGrid2D(
  grid: SpatialGrid2D,
  xCss: number,
  yCss: number,
): readonly number[] | null {
  const cx = Math.min(grid.cols - 1, Math.max(0, Math.floor(xCss / grid.cellW)));
  const cy = Math.min(grid.rows - 1, Math.max(0, Math.floor(yCss / grid.cellH)));
  return grid.cells[cy * grid.cols + cx] ?? null;
}

/**
 * Independent analytical raster & painter-order compositing oracle (S4).
 * Evaluates every non-edge pixel (> edgeBandCssPx from all boundaries), checks analytical
 * interior witnesses (including both lobes of reverse ribbons), detects seam holes inside
 * filled lobes, and measures edge-band contour deviation on unobstructed curve samples.
 */
export function evaluateRasterAgainstOracle(
  rgbaBuffer: Uint8Array | Uint8ClampedArray,
  widthPx: number,
  heightPx: number,
  dpr: number,
  geometry: ParallelGeometry,
  style: RenderStyle = DEFAULT_RENDER_STYLE,
  options?: RasterEvaluationOptions,
): RasterCheckResult {
  const channelTolerance = options?.channelTolerance ?? 3;
  const edgeBandCssPx = options?.edgeBandCssPx ?? 1.0;
  const contourDeviationTolerancePx = options?.contourDeviationToleranceCssPx ?? 0.5;
  const maxRecordedFailures = options?.maxRecordedFailures ?? 25;
  const checkTracks = options?.checkTracks ?? true;
  const useSpatialGrid = options?.useSpatialGrid ?? true;

  const expectedLength = widthPx * heightPx * 4;
  if (rgbaBuffer.length < expectedLength) {
    throw new Error(
      `RGBA buffer too small: got ${rgbaBuffer.length}, expected at least ${expectedLength}`,
    );
  }

  const bgRgb = parseHexColor(style.backgroundColor);
  const qTrackRgb = parseHexColor(style.trackQueryFill);
  const sTrackRgb = parseHexColor(style.trackSubjectFill);

  const parsedRibbons: ParsedStandardRibbon[] = [];
  let allStandard = true;
  for (const r of geometry.ribbons) {
    const parsed = tryParseStandardRibbon(r, style);
    if (parsed === null) {
      allStandard = false;
      break;
    }
    parsedRibbons.push(parsed);
  }

  const ribbonFillRgbs = geometry.ribbons.map((r) =>
    parseHexColor(
      r.orientation === "forward"
        ? style.forwardFill
        : r.orientation === "reverse"
          ? style.reverseFill
          : style.unknownFill,
    ),
  );

  // Build exact 2D spatial AABB grids (32x16 CSS px cells) when enabled
  const widthCss = widthPx / dpr;
  const heightCss = heightPx / dpr;
  const cellW = 32;
  const cellH = 16;
  let trackGrid: SpatialGrid2D | null = null;
  let ribbonGrid: SpatialGrid2D | null = null;

  if (useSpatialGrid && widthPx > 0 && heightPx > 0) {
    if (checkTracks && geometry.tracks.length > 0) {
      trackGrid = createSpatialGrid2D(widthCss, heightCss, cellW, cellH);
      for (let ti = 0; ti < geometry.tracks.length; ti++) {
        const track = geometry.tracks[ti]!;
        const trackW = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
        if (trackW <= 0 || track.height <= 0) continue;
        insertIntoSpatialGrid2D(
          trackGrid,
          ti,
          track.x - edgeBandCssPx,
          track.y - edgeBandCssPx,
          track.x + trackW + edgeBandCssPx,
          track.y + track.height + edgeBandCssPx,
        );
      }
    }
    if (geometry.ribbons.length > 0) {
      // Pad by max(edgeBandCssPx, 2.5) so the same grid accelerates pixels, interior witnesses,
      // and Section 4 unobstructed edge-band checks without ever missing a boundary.
      const ribbonPad = Math.max(edgeBandCssPx, 2.5);
      ribbonGrid = createSpatialGrid2D(widthCss, heightCss, cellW, cellH);
      for (let ri = 0; ri < geometry.ribbons.length; ri++) {
        const ribbon = geometry.ribbons[ri]!;
        const b = ribbon.bounds;
        if (allStandard) {
          const pr = parsedRibbons[ri]!;
          if (isCubicXYMonotonic(pr.downCubic) && isCubicXYMonotonic(pr.upCubic)) {
            const minY = Math.min(b.y, pr.yq) - ribbonPad;
            const maxY = Math.max(b.y + b.height, pr.ys) + ribbonPad;
            if (maxY < 0 || minY >= ribbonGrid.heightCss) continue;
            const r0 = Math.max(0, Math.floor(minY / ribbonGrid.cellH));
            const r1 = Math.min(ribbonGrid.rows - 1, Math.floor(maxY / ribbonGrid.cellH));
            for (let r = r0; r <= r1; r++) {
              const bandYLo = Math.max(pr.yq, r * ribbonGrid.cellH - ribbonPad);
              const bandYHi = Math.min(pr.ys, (r + 1) * ribbonGrid.cellH + ribbonPad);
              const dLo = cubicXAtY(pr.downCubic, bandYLo);
              const dHi = cubicXAtY(pr.downCubic, bandYHi);
              const uLo = cubicXAtY(pr.upCubic, bandYLo);
              const uHi = cubicXAtY(pr.upCubic, bandYHi);
              const minX = Math.min(dLo, dHi, uLo, uHi) - ribbonPad;
              const maxX = Math.max(dLo, dHi, uLo, uHi) + ribbonPad;
              if (maxX < 0 || minX >= ribbonGrid.widthCss) continue;
              const c0 = Math.max(0, Math.floor(minX / ribbonGrid.cellW));
              const c1 = Math.min(ribbonGrid.cols - 1, Math.floor(maxX / ribbonGrid.cellW));
              const rowOff = r * ribbonGrid.cols;
              for (let c = c0; c <= c1; c++) {
                const idx = rowOff + c;
                let list = ribbonGrid.cells[idx];
                if (!list) {
                  list = [];
                  ribbonGrid.cells[idx] = list;
                }
                list.push(ri);
              }
            }
            continue;
          }
        }
        const minY = allStandard ? Math.min(b.y, parsedRibbons[ri]!.yq) : b.y;
        const maxY = allStandard ? Math.max(b.y + b.height, parsedRibbons[ri]!.ys) : b.y + b.height;
        insertIntoSpatialGrid2D(
          ribbonGrid,
          ri,
          b.x - ribbonPad,
          minY - ribbonPad,
          b.x + b.width + ribbonPad,
          maxY + ribbonPad,
        );
      }
    }
  }

  // Horizontal margin multiplier on scanline X to safely decide when exact curve distance is needed
  const slopeGuardMultiplier = 4.0;
  const failingSamples: RasterSampleFailure[] = [];

  let totalNonEdgePixels = 0;
  let failedNonEdgePixels = 0;
  let maxChannelError = 0;
  let seamHoleCount = 0;

  const rowXLeft = new Float64Array(parsedRibbons.length);
  const rowXRight = new Float64Array(parsedRibbons.length);
  const rowDownMinX = new Float64Array(parsedRibbons.length);
  const rowDownMaxX = new Float64Array(parsedRibbons.length);
  const rowUpMinX = new Float64Array(parsedRibbons.length);
  const rowUpMaxX = new Float64Array(parsedRibbons.length);
  const rowSpanStamp = new Int32Array(parsedRibbons.length).fill(-1);
  const ribbonXYMonotonic = new Uint8Array(parsedRibbons.length);
  for (let ri = 0; ri < parsedRibbons.length; ri++) {
    const pr = parsedRibbons[ri]!;
    ribbonXYMonotonic[ri] =
      isCubicXYMonotonic(pr.downCubic) && isCubicXYMonotonic(pr.upCubic) ? 1 : 0;
  }
  const rowActiveIndices: number[] = [];

  const ensureRowSpan = (ri: number, iy: number, yCss: number, pr: ParsedStandardRibbon): void => {
    if (rowSpanStamp[ri] === iy) return;
    rowSpanStamp[ri] = iy;
    if (yCss > pr.yq && yCss < pr.ys) {
      const span = ribbonSpanAtY(pr, yCss)!;
      rowXLeft[ri] = span.xLeft;
      rowXRight[ri] = span.xRight;
    } else {
      rowXLeft[ri] = Number.NaN;
      rowXRight[ri] = Number.NaN;
    }
    if (ribbonXYMonotonic[ri] === 1) {
      const yLo = Math.max(pr.yq, yCss - edgeBandCssPx);
      const yHi = Math.min(pr.ys, yCss + edgeBandCssPx);
      const dLo = cubicXAtY(pr.downCubic, yLo);
      const dHi = cubicXAtY(pr.downCubic, yHi);
      const uLo = cubicXAtY(pr.upCubic, yLo);
      const uHi = cubicXAtY(pr.upCubic, yHi);
      rowDownMinX[ri] = Math.min(dLo, dHi) - edgeBandCssPx;
      rowDownMaxX[ri] = Math.max(dLo, dHi) + edgeBandCssPx;
      rowUpMinX[ri] = Math.min(uLo, uHi) - edgeBandCssPx;
      rowUpMaxX[ri] = Math.max(uLo, uHi) + edgeBandCssPx;
    }
  };

  for (let iy = 0; iy < heightPx; iy++) {
    const yCss = (iy + 0.5) / dpr;

    // Precompute active ribbons for brute-force path
    if (!ribbonGrid) {
      rowActiveIndices.length = 0;
      if (allStandard) {
        for (let ri = 0; ri < parsedRibbons.length; ri++) {
          const pr = parsedRibbons[ri]!;
          if (yCss < pr.yq - edgeBandCssPx || yCss > pr.ys + edgeBandCssPx) continue;
          rowActiveIndices.push(ri);
          ensureRowSpan(ri, iy, yCss, pr);
        }
      }
    }

    const trackRowOff =
      trackGrid !== null
        ? Math.min(trackGrid.rows - 1, Math.max(0, Math.floor(yCss / trackGrid.cellH))) *
          trackGrid.cols
        : 0;
    const ribbonRowOff =
      ribbonGrid !== null
        ? Math.min(ribbonGrid.rows - 1, Math.max(0, Math.floor(yCss / ribbonGrid.cellH))) *
          ribbonGrid.cols
        : 0;

    for (let ix = 0; ix < widthPx; ix++) {
      const xCss = (ix + 0.5) / dpr;

      // 1. Check track edge-band and fills
      let inEdgeBand = false;
      let expR = bgRgb[0];
      let expG = bgRgb[1];
      let expB = bgRgb[2];

      if (checkTracks && geometry.tracks.length > 0) {
        if (trackGrid !== null) {
          const tcx = Math.min(trackGrid.cols - 1, Math.max(0, Math.floor(xCss / trackGrid.cellW)));
          const cellTracks = trackGrid.cells[trackRowOff + tcx];
          if (cellTracks !== null && cellTracks !== undefined) {
            for (let ci = 0; ci < cellTracks.length; ci++) {
              const track = geometry.tracks[cellTracks[ci]!]!;
              const trackW = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
              if (trackW <= 0 || track.height <= 0) continue;
              if (
                xCss >= track.x - edgeBandCssPx &&
                xCss <= track.x + trackW + edgeBandCssPx &&
                yCss >= track.y - edgeBandCssPx &&
                yCss <= track.y + track.height + edgeBandCssPx
              ) {
                const distTrack = distanceToTrackBoundary(
                  xCss,
                  yCss,
                  track.x,
                  track.y,
                  trackW,
                  track.height,
                );
                if (distTrack <= edgeBandCssPx) {
                  inEdgeBand = true;
                  break;
                }
                if (
                  xCss >= track.x &&
                  xCss <= track.x + trackW &&
                  yCss >= track.y &&
                  yCss <= track.y + track.height
                ) {
                  const tc = track.side === "query" ? qTrackRgb : sTrackRgb;
                  expR = tc[0];
                  expG = tc[1];
                  expB = tc[2];
                }
              }
            }
          }
        } else {
          for (const track of geometry.tracks) {
            const trackW = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
            if (trackW <= 0 || track.height <= 0) continue;
            if (
              xCss >= track.x - edgeBandCssPx &&
              xCss <= track.x + trackW + edgeBandCssPx &&
              yCss >= track.y - edgeBandCssPx &&
              yCss <= track.y + track.height + edgeBandCssPx
            ) {
              const distTrack = distanceToTrackBoundary(
                xCss,
                yCss,
                track.x,
                track.y,
                trackW,
                track.height,
              );
              if (distTrack <= edgeBandCssPx) {
                inEdgeBand = true;
                break;
              }
              if (
                xCss >= track.x &&
                xCss <= track.x + trackW &&
                yCss >= track.y &&
                yCss <= track.y + track.height
              ) {
                const tc = track.side === "query" ? qTrackRgb : sTrackRgb;
                expR = tc[0];
                expG = tc[1];
                expB = tc[2];
              }
            }
          }
        }
      }
      if (inEdgeBand) continue;

      // 2. Evaluate ribbons in painter order
      let hitAnyRibbon = false;
      if (allStandard) {
        let candidateIndices: readonly number[] | null;
        if (ribbonGrid !== null) {
          const rcx = Math.min(
            ribbonGrid.cols - 1,
            Math.max(0, Math.floor(xCss / ribbonGrid.cellW)),
          );
          candidateIndices = ribbonGrid.cells[ribbonRowOff + rcx] ?? null;
        } else {
          candidateIndices = rowActiveIndices;
        }
        if (candidateIndices !== null) {
          const margin = edgeBandCssPx * slopeGuardMultiplier;
          for (let ai = 0; ai < candidateIndices.length; ai++) {
            const ri = candidateIndices[ai]!;
            const pr = parsedRibbons[ri]!;
            if (yCss < pr.yq - edgeBandCssPx || yCss > pr.ys + edgeBandCssPx) {
              continue;
            }
            const b = pr.ribbon.bounds;
            if (xCss < b.x - edgeBandCssPx || xCss > b.x + b.width + edgeBandCssPx) {
              continue;
            }

            ensureRowSpan(ri, iy, yCss, pr);
            const nearVerticalCap =
              Math.abs(yCss - pr.yq) <= edgeBandCssPx || Math.abs(yCss - pr.ys) <= edgeBandCssPx;
            const xL = rowXLeft[ri]!;
            const xR = rowXRight[ri]!;
            const distToL = Number.isNaN(xL) ? Number.POSITIVE_INFINITY : Math.abs(xCss - xL);
            const distToR = Number.isNaN(xR) ? Number.POSITIVE_INFINITY : Math.abs(xCss - xR);
            // Exact O(1) fast-accept: (xL, yCss) and (xR, yCss) lie on the ribbon boundary itself
            if (distToL <= edgeBandCssPx || distToR <= edgeBandCssPx) {
              inEdgeBand = true;
              break;
            }
            const nearCurveX =
              useSpatialGrid && ribbonXYMonotonic[ri] === 1
                ? (xCss >= rowDownMinX[ri]! && xCss <= rowDownMaxX[ri]!) ||
                  (xCss >= rowUpMinX[ri]! && xCss <= rowUpMaxX[ri]!)
                : Number.isNaN(xL) || distToL <= margin || distToR <= margin;

            if (nearVerticalCap || nearCurveX) {
              if (isWithinRibbonBoundary(xCss, yCss, pr.ribbon, edgeBandCssPx)) {
                inEdgeBand = true;
                break;
              }
            }

            if (!Number.isNaN(xL) && xCss > xL && xCss < xR) {
              hitAnyRibbon = true;
              const fc = pr.fillRgb;
              const alpha = pr.ribbon.opacity;
              const inv = 1 - alpha;
              expR = fc[0] * alpha + expR * inv;
              expG = fc[1] * alpha + expG * inv;
              expB = fc[2] * alpha + expB * inv;
            }
          }
        }
      } else {
        let candidateIndices: readonly number[] | null = null;
        if (ribbonGrid !== null) {
          const rcx = Math.min(
            ribbonGrid.cols - 1,
            Math.max(0, Math.floor(xCss / ribbonGrid.cellW)),
          );
          candidateIndices = ribbonGrid.cells[ribbonRowOff + rcx] ?? null;
        }
        const count =
          ribbonGrid !== null
            ? candidateIndices
              ? candidateIndices.length
              : 0
            : geometry.ribbons.length;
        for (let ci = 0; ci < count; ci++) {
          const ri = ribbonGrid !== null ? candidateIndices![ci]! : ci;
          const ribbon = geometry.ribbons[ri]!;
          const b = ribbon.bounds;
          if (
            xCss < b.x - edgeBandCssPx ||
            xCss > b.x + b.width + edgeBandCssPx ||
            yCss < b.y - edgeBandCssPx ||
            yCss > b.y + b.height + edgeBandCssPx
          ) {
            continue;
          }
          if (distanceToRibbonBoundary(xCss, yCss, ribbon) <= edgeBandCssPx) {
            inEdgeBand = true;
            break;
          }
          if (windingNumber(xCss, yCss, ribbon) !== 0) {
            hitAnyRibbon = true;
            const fc = ribbonFillRgbs[ri]!;
            const alpha = ribbon.opacity;
            const inv = 1 - alpha;
            expR = fc[0] * alpha + expR * inv;
            expG = fc[1] * alpha + expG * inv;
            expB = fc[2] * alpha + expB * inv;
          }
        }
      }
      if (inEdgeBand) continue;

      totalNonEdgePixels++;
      const idx = (iy * widthPx + ix) * 4;
      const actR = rgbaBuffer[idx]!;
      const actG = rgbaBuffer[idx + 1]!;
      const actB = rgbaBuffer[idx + 2]!;
      const actA = rgbaBuffer[idx + 3]!;

      const rExp = Math.round(expR);
      const gExp = Math.round(expG);
      const bExp = Math.round(expB);

      const err = Math.max(
        Math.abs(actR - rExp),
        Math.abs(actG - gExp),
        Math.abs(actB - bExp),
        Math.abs(actA - 255),
      );
      if (err > maxChannelError) maxChannelError = err;

      if (err > channelTolerance) {
        failedNonEdgePixels++;
        const matchesBg =
          Math.abs(actR - bgRgb[0]) <= channelTolerance &&
          Math.abs(actG - bgRgb[1]) <= channelTolerance &&
          Math.abs(actB - bgRgb[2]) <= channelTolerance;
        const expDiffersFromBg =
          Math.max(
            Math.abs(rExp - bgRgb[0]),
            Math.abs(gExp - bgRgb[1]),
            Math.abs(bExp - bgRgb[2]),
          ) > channelTolerance;

        let failKind: RasterSampleFailure["kind"] = "color-mismatch";
        if (hitAnyRibbon && matchesBg && expDiffersFromBg) {
          seamHoleCount++;
          failKind = "seam-hole";
        } else if (!hitAnyRibbon && !matchesBg) {
          failKind = "background-leak";
        }

        if (failingSamples.length < maxRecordedFailures) {
          failingSamples.push({
            xCss,
            yCss,
            kind: failKind,
            expectedRgba: [rExp, gExp, bExp, 255],
            actualRgba: [actR, actG, actB, actA],
            maxChannelError: err,
          });
        }
      }
    }
  }

  // 3. Explicit analytical interior witness checks (upper & lower lobes for every reverse ribbon)
  let interiorWitnessCount = 0;
  let interiorWitnessFailures = 0;

  if (allStandard) {
    for (const pr of parsedRibbons) {
      if (pr.ribbon.subpixel) continue;
      const bandH = pr.ys - pr.yq;
      const yFractions = pr.ribbon.orientation === "reverse" ? [0.18, 0.82] : [0.25, 0.5, 0.75];
      for (const yf of yFractions) {
        const yw = pr.yq + bandH * yf;
        const span = ribbonSpanAtY(pr, yw);
        if (!span || span.xRight - span.xLeft < edgeBandCssPx * 2.5) continue;
        const xw = 0.5 * (span.xLeft + span.xRight);
        const ix = Math.floor(xw * dpr);
        const iy = Math.floor(yw * dpr);
        if (ix < 0 || ix >= widthPx || iy < 0 || iy >= heightPx) continue;
        const pxCss = (ix + 0.5) / dpr;
        const pyCss = (iy + 0.5) / dpr;

        // Ensure witness point itself is outside all ribbon/track edge bands
        const witnessCandidates =
          ribbonGrid !== null ? querySpatialGrid2D(ribbonGrid, pxCss, pyCss) : null;
        let nearAnyEdge = false;
        for (const tr of geometry.tracks) {
          const tw = Math.max(tr.width, tr.subpixel ? style.subpixelOutlineWidth : 0);
          if (
            pxCss >= tr.x - edgeBandCssPx &&
            pxCss <= tr.x + tw + edgeBandCssPx &&
            pyCss >= tr.y - edgeBandCssPx &&
            pyCss <= tr.y + tr.height + edgeBandCssPx
          ) {
            nearAnyEdge = true;
            break;
          }
        }
        if (!nearAnyEdge && ribbonGrid !== null) {
          if (witnessCandidates !== null) {
            for (let ci = 0; ci < witnessCandidates.length; ci++) {
              const other = parsedRibbons[witnessCandidates[ci]!]!;
              const ob = other.ribbon.bounds;
              if (
                pxCss >= ob.x - edgeBandCssPx &&
                pxCss <= ob.x + ob.width + edgeBandCssPx &&
                pyCss >= ob.y - edgeBandCssPx &&
                pyCss <= ob.y + ob.height + edgeBandCssPx
              ) {
                if (distanceToRibbonBoundary(pxCss, pyCss, other.ribbon) <= edgeBandCssPx) {
                  nearAnyEdge = true;
                  break;
                }
              }
            }
          }
        } else if (!nearAnyEdge) {
          for (const other of parsedRibbons) {
            const ob = other.ribbon.bounds;
            if (
              pxCss >= ob.x - edgeBandCssPx &&
              pxCss <= ob.x + ob.width + edgeBandCssPx &&
              pyCss >= ob.y - edgeBandCssPx &&
              pyCss <= ob.y + ob.height + edgeBandCssPx
            ) {
              if (distanceToRibbonBoundary(pxCss, pyCss, other.ribbon) <= edgeBandCssPx) {
                nearAnyEdge = true;
                break;
              }
            }
          }
        }
        if (nearAnyEdge) continue;

        interiorWitnessCount++;
        let exp: [number, number, number] = [bgRgb[0], bgRgb[1], bgRgb[2]];
        if (ribbonGrid !== null) {
          if (witnessCandidates !== null) {
            for (let ci = 0; ci < witnessCandidates.length; ci++) {
              const other = parsedRibbons[witnessCandidates[ci]!]!;
              if (windingNumber(pxCss, pyCss, other.ribbon) !== 0) {
                exp = compositeSourceOver(exp, other.fillRgb, other.ribbon.opacity);
              }
            }
          }
        } else {
          for (const other of parsedRibbons) {
            if (windingNumber(pxCss, pyCss, other.ribbon) !== 0) {
              exp = compositeSourceOver(exp, other.fillRgb, other.ribbon.opacity);
            }
          }
        }
        const idx = (iy * widthPx + ix) * 4;
        const actR = rgbaBuffer[idx]!;
        const actG = rgbaBuffer[idx + 1]!;
        const actB = rgbaBuffer[idx + 2]!;
        const actA = rgbaBuffer[idx + 3]!;
        const rExp = Math.round(exp[0]);
        const gExp = Math.round(exp[1]);
        const bExp = Math.round(exp[2]);
        const err = Math.max(
          Math.abs(actR - rExp),
          Math.abs(actG - gExp),
          Math.abs(actB - bExp),
          Math.abs(actA - 255),
        );
        if (err > channelTolerance) {
          interiorWitnessFailures++;
          if (failingSamples.length < maxRecordedFailures) {
            failingSamples.push({
              xCss: pxCss,
              yCss: pyCss,
              kind: "interior-missing",
              expectedRgba: [rExp, gExp, bExp, 255],
              actualRgba: [actR, actG, actB, actA],
              maxChannelError: err,
            });
          }
        }
      }
    }
  }

  // 4. Edge-band contour deviation measurement on unobstructed curve samples
  // Scan ribbons thoroughly until up to 64 unobstructed samples are gathered so dense scenes (e.g. main-1000) get real edge coverage
  let edgeBandSamples = 0;
  let maxContourDeviationPx = 0;
  if (allStandard && parsedRibbons.length > 0) {
    const maxEdgeSamples = 64;
    const tSamples = [0.08, 0.22, 0.5, 0.78, 0.92];
    outerEdgeLoop: for (let ri = 0; ri < parsedRibbons.length; ri++) {
      const pr = parsedRibbons[ri]!;
      if (pr.ribbon.subpixel || pr.ribbon.dashed) continue;
      for (const cubic of [pr.downCubic, pr.upCubic]) {
        for (const t of tSamples) {
          if (edgeBandSamples >= maxEdgeSamples) break outerEdgeLoop;
          const cx = evalCubic1D(cubic.x0, cubic.x1, cubic.x2, cubic.x3, t);
          const cy = evalCubic1D(cubic.y0, cubic.y1, cubic.y2, cubic.y3, t);
          const dx = evalCubicDeriv1D(cubic.x0, cubic.x1, cubic.x2, cubic.x3, t);
          const dy = evalCubicDeriv1D(cubic.y0, cubic.y1, cubic.y2, cubic.y3, t);
          const len = Math.hypot(dx, dy);
          if (len < 1e-6) continue;
          // Unit normal; orient it so +n is OUTSIDE and -n is INSIDE
          let nx = -dy / len;
          let ny = dx / len;
          const probeDist = 1.5;
          const plusIn = windingNumber(cx + nx * probeDist, cy + ny * probeDist, pr.ribbon) !== 0;
          const minusIn = windingNumber(cx - nx * probeDist, cy - ny * probeDist, pr.ribbon) !== 0;
          if (plusIn === minusIn) continue; // too thin to sample cleanly
          if (plusIn) {
            nx = -nx;
            ny = -ny;
          }

          // Verify unobstructed by any track or other ribbon within 2.5 CSS px
          let obstructed = false;
          for (const tr of geometry.tracks) {
            const tw = Math.max(tr.width, tr.subpixel ? style.subpixelOutlineWidth : 0);
            if (
              cx >= tr.x - 2.5 &&
              cx <= tr.x + tw + 2.5 &&
              cy >= tr.y - 2.5 &&
              cy <= tr.y + tr.height + 2.5
            ) {
              obstructed = true;
              break;
            }
          }
          if (obstructed) continue;
          if (ribbonGrid !== null && cx >= 0 && cx < widthCss && cy >= 0 && cy < heightCss) {
            const obsCandidates = querySpatialGrid2D(ribbonGrid, cx, cy);
            if (obsCandidates !== null) {
              for (let ci = 0; ci < obsCandidates.length; ci++) {
                const oj = obsCandidates[ci]!;
                if (oj === ri) continue;
                const other = parsedRibbons[oj]!;
                const ob = other.ribbon.bounds;
                if (
                  cx >= ob.x - 2.5 &&
                  cx <= ob.x + ob.width + 2.5 &&
                  cy >= ob.y - 2.5 &&
                  cy <= ob.y + ob.height + 2.5
                ) {
                  if (
                    windingNumber(cx, cy, other.ribbon) !== 0 ||
                    distanceToRibbonBoundary(cx, cy, other.ribbon) <= 2.5
                  ) {
                    obstructed = true;
                    break;
                  }
                }
              }
            }
          } else {
            for (let oj = 0; oj < parsedRibbons.length; oj++) {
              if (oj === ri) continue;
              const other = parsedRibbons[oj]!;
              const ob = other.ribbon.bounds;
              if (
                cx >= ob.x - 2.5 &&
                cx <= ob.x + ob.width + 2.5 &&
                cy >= ob.y - 2.5 &&
                cy <= ob.y + ob.height + 2.5
              ) {
                if (
                  windingNumber(cx, cy, other.ribbon) !== 0 ||
                  distanceToRibbonBoundary(cx, cy, other.ribbon) <= 2.5
                ) {
                  obstructed = true;
                  break;
                }
              }
            }
          }
          if (obstructed) continue;

          // Sample pixel luminance/projection along the normal from s = -1.5 to +1.5 CSS px
          const inColor = compositeSourceOver(bgRgb, pr.fillRgb, pr.ribbon.opacity);
          const diffR = bgRgb[0] - inColor[0];
          const diffG = bgRgb[1] - inColor[1];
          const diffB = bgRgb[2] - inColor[2];
          const diffNormSq = diffR * diffR + diffG * diffG + diffB * diffB;
          if (diffNormSq < 100) continue;

          // Estimate edge crossing by integrating fraction of background color across [-1.5, +1.5]
          // For an antialiased or crisp step edge at offset delta in [-1.5, +1.5]:
          // integral_{-L}^{+L} alpha_bg(s) ds = L - delta  =>  delta = L - integral
          const halfRange = 1.5;
          const steps = 30;
          const ds = (2 * halfRange) / steps;
          let bgIntegral = 0;
          let validStrip = true;
          for (let k = 0; k < steps; k++) {
            const s = -halfRange + (k + 0.5) * ds;
            const sx = cx + nx * s;
            const sy = cy + ny * s;
            const ix = Math.floor(sx * dpr);
            const iy = Math.floor(sy * dpr);
            if (ix < 0 || ix >= widthPx || iy < 0 || iy >= heightPx) {
              validStrip = false;
              break;
            }
            const idx = (iy * widthPx + ix) * 4;
            const prR = rgbaBuffer[idx]!;
            const prG = rgbaBuffer[idx + 1]!;
            const prB = rgbaBuffer[idx + 2]!;
            const proj =
              ((prR - inColor[0]) * diffR +
                (prG - inColor[1]) * diffG +
                (prB - inColor[2]) * diffB) /
              diffNormSq;
            const clamped = Math.max(0, Math.min(1, proj));
            bgIntegral += clamped * ds;
          }
          if (!validStrip) continue;

          // Strict contour deviation measurement (no 0.5/dpr relaxation; enforces S4 <= 0.5 CSS px)
          const deviation = Math.abs(halfRange - bgIntegral);
          edgeBandSamples++;
          if (deviation > maxContourDeviationPx) {
            maxContourDeviationPx = deviation;
          }
          if (
            deviation > contourDeviationTolerancePx &&
            failingSamples.length < maxRecordedFailures
          ) {
            const ix = Math.min(widthPx - 1, Math.max(0, Math.floor(cx * dpr)));
            const iy = Math.min(heightPx - 1, Math.max(0, Math.floor(cy * dpr)));
            const idx = (iy * widthPx + ix) * 4;
            failingSamples.push({
              xCss: cx,
              yCss: cy,
              kind: "edge-deviation",
              expectedRgba: [
                Math.round(inColor[0]),
                Math.round(inColor[1]),
                Math.round(inColor[2]),
                255,
              ],
              actualRgba: [
                rgbaBuffer[idx]!,
                rgbaBuffer[idx + 1]!,
                rgbaBuffer[idx + 2]!,
                rgbaBuffer[idx + 3]!,
              ],
              maxChannelError: 0,
              contourDeviationPx: deviation,
            });
          }
        }
      }
    }
  }

  const pass =
    failedNonEdgePixels === 0 &&
    interiorWitnessFailures === 0 &&
    seamHoleCount === 0 &&
    maxContourDeviationPx <= contourDeviationTolerancePx;

  return {
    pass,
    widthPx,
    heightPx,
    dpr,
    totalNonEdgePixels,
    failedNonEdgePixels,
    maxChannelError,
    channelTolerance,
    interiorWitnessCount,
    interiorWitnessFailures,
    edgeBandSamples,
    maxContourDeviationPx,
    contourDeviationTolerancePx,
    seamHoleCount,
    failingSamples,
  };
}

function makeProbeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically builds verified representative probes for any ParallelGeometry:
 * interior (including both lobes of reverse ribbons), overlap, boundary-2px, miss,
 * and occluded-list-only.
 */
export function buildRepresentativeProbes(geometry: ParallelGeometry, seed = 1): ProbePoint[] {
  const probes: ProbePoint[] = [];
  if (geometry.status !== "ready") return probes;

  const { ribbons, hitTolerance, width, height } = geometry;
  const rng = makeProbeRng(seed);

  const parsed = ribbons
    .map((r) => tryParseStandardRibbon(r, DEFAULT_RENDER_STYLE))
    .filter((p): p is ParsedStandardRibbon => p !== null);

  let interiorCount = 0;
  let overlapCount = 0;
  let boundaryCount = 0;
  let occludedCount = 0;

  const maxInterior = 24;
  const maxOverlap = 24;
  const maxBoundary = 16;
  const maxOccluded = 8;

  // Always include indices 0..3 (which may hold reserved occluded/isolated probes) plus deterministic stride
  const stride = Math.max(1, Math.floor(parsed.length / 60));
  const candidateIndices: number[] = [];
  const seenIdx = new Set<number>();
  for (let k = 0; k < Math.min(4, parsed.length); k++) {
    candidateIndices.push(k);
    seenIdx.add(k);
  }
  for (let i = 0; i < parsed.length; i += stride) {
    if (!seenIdx.has(i)) {
      candidateIndices.push(i);
      seenIdx.add(i);
    }
  }

  for (const i of candidateIndices) {
    const pr = parsed[i]!;
    const bandH = pr.ys - pr.yq;
    const yFracs = pr.ribbon.orientation === "reverse" ? [0.18, 0.82] : [0.5];

    let ribbonVisibleSomewhere = false;
    let firstInteriorPoint: { x: number; y: number; hits: string[] } | null = null;

    for (const yf of yFracs) {
      const y = pr.yq + bandH * yf;
      const span = ribbonSpanAtY(pr, y);
      if (!span) continue;
      const x = 0.5 * (span.xLeft + span.xRight);
      const hits = getRibbonHitsAtPoint(ribbons, x, y, hitTolerance);
      const top = hits.length > 0 ? hits[hits.length - 1]! : null;
      if (firstInteriorPoint === null) {
        firstInteriorPoint = { x, y, hits };
      }
      if (top === pr.ribbon.blockId) {
        ribbonVisibleSomewhere = true;
        if (hits.length === 1 && interiorCount < maxInterior) {
          probes.push({
            kind: "interior",
            x,
            y,
            expectedBlockId: top,
            blockIdsAtPoint: hits,
          });
          interiorCount++;
        } else if (hits.length >= 2 && overlapCount < maxOverlap) {
          probes.push({
            kind: "overlap",
            x,
            y,
            expectedBlockId: top,
            blockIdsAtPoint: hits,
          });
          overlapCount++;
        }
      } else if (hits.length >= 2 && overlapCount < maxOverlap) {
        probes.push({
          kind: "overlap",
          x,
          y,
          expectedBlockId: top,
          blockIdsAtPoint: hits,
        });
        overlapCount++;
      }
    }

    // Check if this ribbon is occluded at all sampled points (list/API-only candidate)
    if (!ribbonVisibleSomewhere && firstInteriorPoint !== null && occludedCount < maxOccluded) {
      let fullyOccluded = true;
      for (const yf of [0.1, 0.25, 0.4, 0.6, 0.75, 0.9]) {
        const y = pr.yq + bandH * yf;
        const span = ribbonSpanAtY(pr, y);
        if (!span) continue;
        const x = 0.5 * (span.xLeft + span.xRight);
        const top = pickRibbonOracle(ribbons, x, y, hitTolerance);
        if (top === pr.ribbon.blockId) {
          fullyOccluded = false;
          break;
        }
      }
      if (fullyOccluded && firstInteriorPoint.hits.includes(pr.ribbon.blockId)) {
        const top = firstInteriorPoint.hits[firstInteriorPoint.hits.length - 1] ?? null;
        probes.push({
          kind: "occluded-list-only",
          x: firstInteriorPoint.x,
          y: firstInteriorPoint.y,
          expectedBlockId: top,
          blockIdsAtPoint: firstInteriorPoint.hits,
        });
        occludedCount++;
      }
    }

    // Boundary-2px probe: strictly outside all ribbons (winding === 0) yet <= hitTolerance
    if (boundaryCount < maxBoundary && hitTolerance > 0) {
      const y = pr.yq + bandH * 0.35;
      const span = ribbonSpanAtY(pr, y);
      if (span) {
        const offset = Math.min(hitTolerance * 0.65, Math.max(0.5, hitTolerance - 0.5));
        for (const candX of [span.xLeft - offset, span.xRight + offset]) {
          if (candX < 0 || candX > width) continue;
          const insideAny = ribbons.some((r) => windingNumber(candX, y, r) !== 0);
          if (insideAny) continue;
          const hits = getRibbonHitsAtPoint(ribbons, candX, y, hitTolerance);
          if (hits.length > 0) {
            probes.push({
              kind: "boundary-2px",
              x: candX,
              y,
              expectedBlockId: hits[hits.length - 1]!,
              blockIdsAtPoint: hits,
            });
            boundaryCount++;
            break;
          }
        }
      }
    }
  }

  // Fallback scan for occluded ribbons if stride missed them (e.g. small datasets)
  if (occludedCount === 0 && parsed.length > 1 && parsed.length <= 200) {
    for (const pr of parsed) {
      const bandH = pr.ys - pr.yq;
      let anyWin = false;
      let samplePt: { x: number; y: number; hits: string[] } | null = null;
      for (const yf of [0.15, 0.35, 0.5, 0.65, 0.85]) {
        const y = pr.yq + bandH * yf;
        const span = ribbonSpanAtY(pr, y);
        if (!span) continue;
        const x = 0.5 * (span.xLeft + span.xRight);
        const hits = getRibbonHitsAtPoint(ribbons, x, y, hitTolerance);
        if (samplePt === null && hits.includes(pr.ribbon.blockId)) {
          samplePt = { x, y, hits };
        }
        if (hits[hits.length - 1] === pr.ribbon.blockId) {
          anyWin = true;
          break;
        }
      }
      if (!anyWin && samplePt !== null) {
        probes.push({
          kind: "occluded-list-only",
          x: samplePt.x,
          y: samplePt.y,
          expectedBlockId: samplePt.hits[samplePt.hits.length - 1] ?? null,
          blockIdsAtPoint: samplePt.hits,
        });
        occludedCount++;
        if (occludedCount >= maxOccluded) break;
      }
    }
  }

  // Miss probes: deterministic points outside all ribbons + hitTolerance
  const missCandidates: Array<[number, number]> = [
    [4, 4],
    [width - 4, 4],
    [4, height - 4],
    [width - 4, height - 4],
    [width * 0.5, 6],
    [width * 0.5, height - 6],
  ];
  for (let k = 0; k < 40; k++) {
    missCandidates.push([rng() * width, rng() * height]);
  }
  let missCount = 0;
  for (const [mx, my] of missCandidates) {
    if (missCount >= 12) break;
    if (pickRibbonOracle(ribbons, mx, my, hitTolerance) === null) {
      probes.push({
        kind: "miss",
        x: mx,
        y: my,
        expectedBlockId: null,
        blockIdsAtPoint: [],
      });
      missCount++;
    }
  }

  return probes;
}
