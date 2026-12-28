import type {
  GeometryPathCommand,
  GeometryRibbon,
  ParallelGeometry,
} from "@axonflux/synvista-core";

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface RibbonLobe {
  readonly points: readonly Point2D[];
  readonly originX: number;
  readonly originY: number;
  readonly localVertices: Float32Array;
  readonly indices: Uint32Array;
}

export interface RibbonLobeDecomposition {
  readonly crossingPoint: Point2D | null;
  readonly lobes: readonly RibbonLobe[];
  readonly outlineChains: readonly (readonly Point2D[])[];
}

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

interface ShiftedStandardRibbon {
  readonly baseX: number;
  readonly baseY: number;
  readonly yq: number;
  readonly ys: number;
  readonly down: Cubic2D;
  readonly up: Cubic2D;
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

function splitCubicAtYExtrema(c: Cubic2D): Cubic2D[] {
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
  if (depth >= 10 || cubicFlatnessErrorSq(c) <= tolSq) return;
  const [left, right] = splitCubicAt(c, 0.5);
  outY.push(left.y3);
  collectAdaptiveYBreakpoints(left, tolSq, outY, depth + 1);
  collectAdaptiveYBreakpoints(right, tolSq, outY, depth + 1);
}

function flattenCubicPoints(
  c: Cubic2D,
  tolSq: number,
  out: Point2D[],
  baseX: number,
  baseY: number,
  depth = 0,
): void {
  if (depth >= 10 || cubicFlatnessErrorSq(c) <= tolSq) {
    out.push({ x: baseX + c.x3, y: baseY + c.y3 });
    return;
  }
  const [left, right] = splitCubicAt(c, 0.5);
  flattenCubicPoints(left, tolSq, out, baseX, baseY, depth + 1);
  flattenCubicPoints(right, tolSq, out, baseX, baseY, depth + 1);
}

function tryParseShiftedStandardRibbon(ribbon: GeometryRibbon): ShiftedStandardRibbon | null {
  if (ribbon.commands.length !== 5) return null;
  const c0 = ribbon.commands[0]!;
  const c1 = ribbon.commands[1]!;
  const c2 = ribbon.commands[2]!;
  const c3 = ribbon.commands[3]!;
  const c4 = ribbon.commands[4]!;
  if (c0.type !== "M" || c1.type !== "C" || c2.type !== "L" || c3.type !== "C" || c4.type !== "Z") {
    return null;
  }
  const baseX = Math.min(c0.x, c1.x1, c1.x2, c1.x, c2.x, c3.x1, c3.x2, c3.x);
  const baseY = Math.min(c0.y, c1.y1, c1.y2, c1.y, c2.y, c3.y1, c3.y2, c3.y);

  const down: Cubic2D = {
    x0: c0.x - baseX,
    y0: c0.y - baseY,
    x1: c1.x1 - baseX,
    y1: c1.y1 - baseY,
    x2: c1.x2 - baseX,
    y2: c1.y2 - baseY,
    x3: c1.x - baseX,
    y3: c1.y - baseY,
  };
  const up: Cubic2D = {
    x0: c2.x - baseX,
    y0: c2.y - baseY,
    x1: c3.x1 - baseX,
    y1: c3.y1 - baseY,
    x2: c3.x2 - baseX,
    y2: c3.y2 - baseY,
    x3: c3.x - baseX,
    y3: c3.y - baseY,
  };
  return {
    baseX,
    baseY,
    yq: down.y0,
    ys: down.y3,
    down,
    up,
  };
}

function buildMonotoneLobe(
  cA: Cubic2D,
  cB: Cubic2D,
  yStart: number,
  yEnd: number,
  baseX: number,
  baseY: number,
  tolerancePx: number,
): RibbonLobe | null {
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
  let lobeMinX = Number.POSITIVE_INFINITY;
  const lobeMinY = yStart;
  let maxSpan = 0;

  for (let i = 0; i < rowCount; i++) {
    const y = ys[i]!;
    const xa = evalXAtY(cA, y);
    const xb = evalXAtY(cB, y);
    const xl = Math.min(xa, xb);
    const xr = Math.max(xa, xb);
    xLeft[i] = xl;
    xRight[i] = xr;
    if (xl < lobeMinX) lobeMinX = xl;
    if (xr - xl > maxSpan) maxSpan = xr - xl;
  }

  if (maxSpan <= 1e-12) return null;

  const points: Point2D[] = [];
  const pushUnique = (lx: number, ly: number): void => {
    const px = baseX + lx;
    const py = baseY + ly;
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

  const vertsList: number[] = [];
  const leftIdx = new Uint32Array(rowCount);
  const rightIdx = new Uint32Array(rowCount);

  const addVert = (lx: number, ly: number): number => {
    const idx = vertsList.length / 2;
    vertsList.push(lx - lobeMinX, ly - lobeMinY);
    return idx;
  };

  for (let i = 0; i < rowCount; i++) {
    const xl = xLeft[i]!;
    const xr = xRight[i]!;
    const y = ys[i]!;
    if (xr - xl <= 1e-9) {
      const idx = addVert(0.5 * (xl + xr), y);
      leftIdx[i] = idx;
      rightIdx[i] = idx;
    } else {
      leftIdx[i] = addVert(xl, y);
      rightIdx[i] = addVert(xr, y);
    }
  }

  const tris: number[] = [];
  for (let i = 0; i < rowCount - 1; i++) {
    const tl = leftIdx[i]!;
    const tr = rightIdx[i]!;
    const bl = leftIdx[i + 1]!;
    const br = rightIdx[i + 1]!;

    const topPinched = tl === tr;
    const botPinched = bl === br;
    if (topPinched && botPinched) continue;
    if (topPinched) {
      tris.push(tl, bl, br);
    } else if (botPinched) {
      tris.push(tl, bl, tr);
    } else {
      tris.push(tl, bl, br, tl, br, tr);
    }
  }

  if (tris.length < 3) return null;

  return {
    points,
    originX: baseX + lobeMinX,
    originY: baseY + lobeMinY,
    localVertices: new Float32Array(vertsList),
    indices: new Uint32Array(tris),
  };
}

function buildStandardOutlineChains(sr: ShiftedStandardRibbon, tolerancePx: number): Point2D[][] {
  const tolSq = Math.max(1e-6, tolerancePx * tolerancePx);
  const chain: Point2D[] = [{ x: sr.baseX + sr.down.x0, y: sr.baseY + sr.down.y0 }];
  flattenCubicPoints(sr.down, tolSq, chain, sr.baseX, sr.baseY);
  const lastDown = chain[chain.length - 1]!;
  const upStartX = sr.baseX + sr.up.x0;
  const upStartY = sr.baseY + sr.up.y0;
  if (Math.hypot(lastDown.x - upStartX, lastDown.y - upStartY) > 1e-9) {
    chain.push({ x: upStartX, y: upStartY });
  }
  flattenCubicPoints(sr.up, tolSq, chain, sr.baseX, sr.baseY);
  chain.push({ x: sr.baseX + sr.down.x0, y: sr.baseY + sr.down.y0 });
  return [chain];
}

function flattenGenericCommands(
  commands: readonly GeometryPathCommand[],
  tolerancePx: number,
): Point2D[] {
  const tolSq = Math.max(1e-6, tolerancePx * tolerancePx);
  const pts: Point2D[] = [];
  let sx = 0;
  let sy = 0;
  let cx = 0;
  let cy = 0;
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        sx = cmd.x;
        sy = cmd.y;
        cx = cmd.x;
        cy = cmd.y;
        pts.push({ x: cx, y: cy });
        break;
      case "L":
        cx = cmd.x;
        cy = cmd.y;
        pts.push({ x: cx, y: cy });
        break;
      case "C": {
        const c: Cubic2D = {
          x0: cx,
          y0: cy,
          x1: cmd.x1,
          y1: cmd.y1,
          x2: cmd.x2,
          y2: cmd.y2,
          x3: cmd.x,
          y3: cmd.y,
        };
        flattenCubicPoints(c, tolSq, pts, 0, 0);
        cx = cmd.x;
        cy = cmd.y;
        break;
      }
      case "Z":
        if (pts.length > 0 && (cx !== sx || cy !== sy)) {
          pts.push({ x: sx, y: sy });
        }
        cx = sx;
        cy = sy;
        break;
    }
  }
  return pts;
}

/**
 * Pure corrective winding-aware lobe decomposition + origin-relative Float32-safe
 * triangulation for S3 two-cubic synteny ribbons (ADR 0007).
 */
export function decomposeRibbonToPolygons(
  ribbon: GeometryRibbon,
  tolerancePx = 0.15,
): RibbonLobeDecomposition {
  const sr = tryParseShiftedStandardRibbon(ribbon);
  if (!sr) {
    const chain = flattenGenericCommands(ribbon.commands, tolerancePx);
    return {
      crossingPoint: null,
      lobes: [],
      outlineChains: chain.length >= 2 ? [chain] : [],
    };
  }

  const outlineChains = buildStandardOutlineChains(sr, tolerancePx);
  const diffTop = sr.down.x0 - sr.up.x3;
  const diffBot = sr.down.x3 - sr.up.x0;
  const eps = 1e-12;

  const strictlyCrosses = (diffTop < -eps && diffBot > eps) || (diffTop > eps && diffBot < -eps);

  if (strictlyCrosses && sr.ys > sr.yq + eps) {
    let loY = sr.yq;
    let hiY = sr.ys;
    const fLo = diffTop;
    for (let iter = 0; iter < 64; iter++) {
      const midY = 0.5 * (loY + hiY);
      const fMid = evalXAtY(sr.down, midY) - evalXAtY(sr.up, midY);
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
      { p0: sr.down.y0, p1: sr.down.y1, p2: sr.down.y2, p3: sr.down.y3 },
      yCrossLocal,
    );
    const tUpCross = solveMonotonicCubicY(
      { p0: sr.up.y0, p1: sr.up.y1, p2: sr.up.y2, p3: sr.up.y3 },
      yCrossLocal,
    );
    const xCrossLocal =
      0.5 *
      (evalCubic1D(sr.down.x0, sr.down.x1, sr.down.x2, sr.down.x3, tDownCross) +
        evalCubic1D(sr.up.x0, sr.up.x1, sr.up.x2, sr.up.x3, tUpCross));

    const [downUpper, downLower] = splitCubicAt(sr.down, tDownCross);
    const [upLower, upUpper] = splitCubicAt(sr.up, tUpCross);

    const upper = buildMonotoneLobe(
      downUpper,
      upUpper,
      sr.yq,
      yCrossLocal,
      sr.baseX,
      sr.baseY,
      tolerancePx,
    );
    const lower = buildMonotoneLobe(
      downLower,
      upLower,
      yCrossLocal,
      sr.ys,
      sr.baseX,
      sr.baseY,
      tolerancePx,
    );

    const lobes: RibbonLobe[] = [];
    if (upper) lobes.push(upper);
    if (lower) lobes.push(lower);

    return {
      crossingPoint: { x: sr.baseX + xCrossLocal, y: sr.baseY + yCrossLocal },
      lobes,
      outlineChains,
    };
  }

  const single = buildMonotoneLobe(sr.down, sr.up, sr.yq, sr.ys, sr.baseX, sr.baseY, tolerancePx);
  return {
    crossingPoint: null,
    lobes: single ? [single] : [],
    outlineChains,
  };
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

  const t = solveMonotonicCubicY({ p0: c.y0, p1: c.y1, p2: c.y2, p3: c.y3 }, py, 40);
  const xCross = evalCubic1D(c.x0, c.x1, c.x2, c.x3, t);
  return xCross > px ? dir : 0;
}

export function windingNumber(
  px: number,
  py: number,
  ribbon: Pick<GeometryRibbon, "commands" | "bounds">,
): number {
  const b = ribbon.bounds;
  if (px < b.x || px > b.x + b.width || py < b.y || py > b.y + b.height) {
    return 0;
  }

  let winding = 0;
  let startX = 0;
  let startY = 0;
  let curX = 0;
  let curY = 0;
  let hasStart = false;

  for (const cmd of ribbon.commands) {
    switch (cmd.type) {
      case "M":
        startX = cmd.x;
        startY = cmd.y;
        curX = cmd.x;
        curY = cmd.y;
        hasStart = true;
        break;
      case "L":
        winding += lineWindingDelta(px, py, curX, curY, cmd.x, cmd.y);
        curX = cmd.x;
        curY = cmd.y;
        break;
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
        for (const piece of splitCubicAtYExtrema(seg)) {
          winding += monotonicCubicWindingDelta(px, py, piece);
        }
        curX = cmd.x;
        curY = cmd.y;
        break;
      }
      case "Z":
        if (hasStart && (curX !== startX || curY !== startY)) {
          winding += lineWindingDelta(px, py, curX, curY, startX, startY);
          curX = startX;
          curY = startY;
        }
        break;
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
  const ex = px - (x0 + t * dx);
  const ey = py - (y0 + t * dy);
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
const CUBIC_DIST_N = 32;
const CUBIC_DIST_SAMPLES = new Float64Array(CUBIC_DIST_N + 1);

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

function pointToCubicDistSq(px: number, py: number, c: Cubic2D, bestDistSq: number): number {
  const minX = Math.min(c.x0, c.x1, c.x2, c.x3);
  const maxX = Math.max(c.x0, c.x1, c.x2, c.x3);
  const minY = Math.min(c.y0, c.y1, c.y2, c.y3);
  const maxY = Math.max(c.y0, c.y1, c.y2, c.y3);
  if (aabbLowerBoundDistSq(px, py, minX, minY, maxX, maxY) >= bestDistSq) {
    return bestDistSq;
  }

  let minD = bestDistSq;
  for (let i = 0; i <= CUBIC_DIST_N; i++) {
    const t = i / CUBIC_DIST_N;
    const x = evalCubic1D(c.x0, c.x1, c.x2, c.x3, t) - px;
    const y = evalCubic1D(c.y0, c.y1, c.y2, c.y3, t) - py;
    const d = x * x + y * y;
    CUBIC_DIST_SAMPLES[i] = d;
    if (d < minD) minD = d;
  }

  for (let i = 0; i <= CUBIC_DIST_N; i++) {
    const prev = i > 0 ? CUBIC_DIST_SAMPLES[i - 1]! : Number.POSITIVE_INFINITY;
    const curr = CUBIC_DIST_SAMPLES[i]!;
    const next = i < CUBIC_DIST_N ? CUBIC_DIST_SAMPLES[i + 1]! : Number.POSITIVE_INFINITY;
    if (curr <= prev && curr <= next) {
      const lo = Math.max(0, (i - 1) / CUBIC_DIST_N);
      const hi = Math.min(1, (i + 1) / CUBIC_DIST_N);
      const refined = refineCubicMinDistSq(px, py, c, lo, hi);
      if (refined < minD) minD = refined;
    }
  }
  return minD;
}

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
      case "M":
        startX = cmd.x;
        startY = cmd.y;
        curX = cmd.x;
        curY = cmd.y;
        hasStart = true;
        break;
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
      case "Z":
        if (hasStart) {
          const d = pointToSegmentDistSq(px, py, curX, curY, startX, startY);
          if (d < minDistSq) minDistSq = d;
          curX = startX;
          curY = startY;
        }
        break;
    }
  }
  return Math.sqrt(minDistSq);
}

/**
 * S3 analytical picking: reverse drawing order (last-drawn wins), nonzero-fill containment
 * or Euclidean distance to boundary <= hitTolerance (CSS px).
 */
export function pickRibbon(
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

export interface RibbonHitIndex {
  pick(cssX: number, cssY: number, hitTolerance: number): string | null;
}

/**
 * Synchronous bounding-box-accelerated analytical hit index built once per ParallelGeometry.
 * Evaluates ribbons in reverse drawing order (last-drawn wins) with zero per-pointer allocations.
 */
export function createRibbonHitIndex(geometry: ParallelGeometry | null): RibbonHitIndex {
  if (!geometry || geometry.status !== "ready" || geometry.ribbons.length === 0) {
    return {
      pick: () => null,
    };
  }
  const ribbons = geometry.ribbons;
  const bboxCache = new Float64Array(ribbons.length * 4);
  for (let i = 0; i < ribbons.length; i++) {
    const b = ribbons[i]!.bounds;
    const off = i * 4;
    bboxCache[off] = b.x;
    bboxCache[off + 1] = b.y;
    bboxCache[off + 2] = b.x + b.width;
    bboxCache[off + 3] = b.y + b.height;
  }

  return {
    pick(cssX: number, cssY: number, hitTolerance: number): string | null {
      for (let i = ribbons.length - 1; i >= 0; i--) {
        const off = i * 4;
        if (
          cssX < bboxCache[off]! - hitTolerance ||
          cssX > bboxCache[off + 2]! + hitTolerance ||
          cssY < bboxCache[off + 1]! - hitTolerance ||
          cssY > bboxCache[off + 3]! + hitTolerance
        ) {
          continue;
        }
        const ribbon = ribbons[i]!;
        if (
          windingNumber(cssX, cssY, ribbon) !== 0 ||
          distanceToRibbonBoundary(cssX, cssY, ribbon) <= hitTolerance
        ) {
          return ribbon.blockId;
        }
      }
      return null;
    },
  };
}
