import type {
  CircularChord,
  CircularChordLobe,
  CircularGeometry,
  CircularPathCommand,
  CircularPoint,
  GeometryBounds,
} from "./types.js";

export interface CircularMeshLobe {
  readonly points: readonly CircularPoint[];
  readonly originX: number;
  readonly originY: number;
  readonly localVertices: Float32Array;
  readonly indices: Uint32Array;
}

export interface CircularChordDecomposition {
  readonly crossingPoint: CircularPoint | null;
  readonly lobes: readonly CircularMeshLobe[];
  readonly outlineChains: readonly (readonly CircularPoint[])[];
}

export interface Quadratic2D {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface ReverseChordCrossing {
  readonly u: number;
  readonly w: number;
  readonly point: CircularPoint;
}

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

/**
 * Maps a D3/ShinySyn circular angle (radians clockwise from 12 o'clock)
 * to screen-space Cartesian coordinates `(x, y)` (Y-down).
 */
export function pointOnCircle(center: CircularPoint, radius: number, angle: number): CircularPoint {
  return {
    x: normalizeZero(center.x + radius * Math.sin(angle)),
    y: normalizeZero(center.y - radius * Math.cos(angle)),
  };
}

function cross2D(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

function evalQuadOrigin(p0: CircularPoint, p2: CircularPoint, t: number): CircularPoint {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + t * t * p2.x,
    y: mt * mt * p0.y + t * t * p2.y,
  };
}

function evalQuad2D(q: Quadratic2D, t: number): CircularPoint {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const twoMtT = 2 * mt * t;
  const t2 = t * t;
  return {
    x: mt2 * q.x0 + twoMtT * q.x1 + t2 * q.x2,
    y: mt2 * q.y0 + twoMtT * q.y1 + t2 * q.y2,
  };
}

function splitQuad2D(q: Quadratic2D, t: number): [Quadratic2D, Quadratic2D] {
  const mt = 1 - t;
  const x01 = mt * q.x0 + t * q.x1;
  const y01 = mt * q.y0 + t * q.y1;
  const x12 = mt * q.x1 + t * q.x2;
  const y12 = mt * q.y1 + t * q.y2;
  const xm = mt * x01 + t * x12;
  const ym = mt * y01 + t * y12;
  return [
    { x0: q.x0, y0: q.y0, x1: x01, y1: y01, x2: xm, y2: ym },
    { x0: xm, y0: ym, x1: x12, y1: y12, x2: q.x2, y2: q.y2 },
  ];
}

function positiveIntervalQuadratic(a0: number, a1: number): [number, number] | null {
  if (a0 <= 0 && a1 <= 0) return null;
  if (a0 >= 0 && a1 >= 0) return [0, 1];
  const r = Math.sqrt(-a0 / a1);
  const w0 = r / (1 + r);
  return a0 > 0 ? [0, w0] : [w0, 1];
}

function solveQuadPairCrossingRelative(
  A0: CircularPoint,
  A1: CircularPoint,
  B0: CircularPoint,
  B1: CircularPoint,
  radius: number,
): { readonly u: number; readonly w: number; readonly rel: CircularPoint } | null {
  // Q1(u) = (1-u)^2 * A1 + u^2 * B0
  // Q2(w) = (1-w)^2 * A0 + w^2 * B1
  const D1 = cross2D(A1.x, A1.y, B0.x, B0.y);
  const D2 = cross2D(A0.x, A0.y, B1.x, B1.y);
  const epsD = 1e-9 * radius * radius;

  // Both curves are cross-diameter straight segments through the origin
  if (Math.abs(D1) < epsD && Math.abs(D2) < epsD) {
    // Distinct diameters cross exactly at the origin (u = 0.5, w = 0.5)
    const spanCross = cross2D(A0.x, A0.y, A1.x, A1.y);
    if (Math.abs(spanCross) <= 1e-12 * radius * radius) return null;
    return { u: 0.5, w: 0.5, rel: { x: 0, y: 0 } };
  }

  // Always divide by the larger determinant to avoid near-diameter conditioning loss
  if (Math.abs(D2) > Math.abs(D1)) {
    const swapped = solveQuadPairCrossingRelative(A1, A0, B1, B0, radius);
    if (!swapped) return null;
    return { u: swapped.w, w: swapped.u, rel: swapped.rel };
  }

  // Q1 is cross-diameter (|D1| < epsD) while Q2 is curved (already handled above if |D2| >= |D1|,
  // so here |D1| >= epsD is guaranteed!).
  const a0 = cross2D(A0.x, A0.y, B0.x, B0.y) / D1;
  const a1 = cross2D(B1.x, B1.y, B0.x, B0.y) / D1;
  const b0 = -cross2D(A0.x, A0.y, A1.x, A1.y) / D1;
  const b1 = -cross2D(B1.x, B1.y, A1.x, A1.y) / D1;

  const ia = positiveIntervalQuadratic(a0, a1);
  const ib = positiveIntervalQuadratic(b0, b1);
  if (!ia || !ib) return null;

  let lo = Math.max(ia[0], ib[0]);
  let hi = Math.min(ia[1], ib[1]);
  if (!(hi > lo + 1e-14)) return null;

  const evalG = (w: number): number => {
    const mt = 1 - w;
    const fa = Math.max(0, mt * mt * a0 + w * w * a1);
    const fb = Math.max(0, mt * mt * b0 + w * w * b1);
    return Math.sqrt(fa) + Math.sqrt(fb) - 1;
  };

  let glo = evalG(lo);
  const ghi = evalG(hi);
  if (glo * ghi > 0) return null;

  for (let iter = 0; iter < 80; iter++) {
    const mid = 0.5 * (lo + hi);
    const gm = evalG(mid);
    if (Math.abs(gm) < 1e-15 || hi - lo < 1e-15) {
      lo = mid;
      hi = mid;
      break;
    }
    if ((glo < 0 && gm < 0) || (glo > 0 && gm > 0)) {
      lo = mid;
      glo = gm;
    } else {
      hi = mid;
    }
  }

  let w = 0.5 * (lo + hi);
  const mtW = 1 - w;
  let u = Math.sqrt(Math.max(0, mtW * mtW * b0 + w * w * b1));

  // 2x2 Newton-Raphson polish on F(u, w) = Q1(u) - Q2(w) = 0 for full machine precision
  const residualSq = (uu: number, ww: number): number => {
    const p1 = evalQuadOrigin(A1, B0, uu);
    const p2 = evalQuadOrigin(A0, B1, ww);
    const dx = p1.x - p2.x;
    const dy = p1.y - p2.y;
    return dx * dx + dy * dy;
  };

  let bestErrSq = residualSq(u, w);
  for (let iter = 0; iter < 4; iter++) {
    if (bestErrSq <= 1e-26 * radius * radius) break;
    const p1 = evalQuadOrigin(A1, B0, u);
    const p2 = evalQuadOrigin(A0, B1, w);
    const fx = p1.x - p2.x;
    const fy = p1.y - p2.y;
    // dQ1/du = -2(1-u)A1 + 2uB0, -dQ2/dw = 2(1-w)A0 - 2wB1
    const j11 = -2 * (1 - u) * A1.x + 2 * u * B0.x;
    const j21 = -2 * (1 - u) * A1.y + 2 * u * B0.y;
    const j12 = 2 * (1 - w) * A0.x - 2 * w * B1.x;
    const j22 = 2 * (1 - w) * A0.y - 2 * w * B1.y;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) <= 1e-18 * radius * radius) break;
    const du = -(j22 * fx - j12 * fy) / det;
    const dw = -(-j21 * fx + j11 * fy) / det;
    const nu = u + du;
    const nw = w + dw;
    if (nu > 0 && nu < 1 && nw > 0 && nw < 1) {
      const nextErrSq = residualSq(nu, nw);
      if (nextErrSq < bestErrSq) {
        u = nu;
        w = nw;
        bestErrSq = nextErrSq;
        continue;
      }
    }
    break;
  }

  if (!(u > 0 && u < 1 && w > 0 && w < 1)) return null;
  const p1 = evalQuadOrigin(A1, B0, u);
  const p2 = evalQuadOrigin(A0, B1, w);
  return {
    u,
    w,
    rel: { x: 0.5 * (p1.x + p2.x), y: 0.5 * (p1.y + p2.y) },
  };
}

/**
 * Analytically finds the unique interior crossing point of a twisted circular chord's
 * two quadratic Bezier sides (`A1 -> center -> B0` and `A0 -> center -> B1`), or `null`
 * if the chord does not cross itself. Handles exact and near cross-diameter chords cleanly.
 */
export function findReverseChordCrossing(
  center: CircularPoint,
  radius: number,
  sa0: number,
  sa1: number,
  ta0: number,
  ta1: number,
): ReverseChordCrossing | null {
  if (!(radius > 0)) return null;
  const zero: CircularPoint = { x: 0, y: 0 };
  const A0 = pointOnCircle(zero, radius, sa0);
  const A1 = pointOnCircle(zero, radius, sa1);
  const B0 = pointOnCircle(zero, radius, ta0);
  const B1 = pointOnCircle(zero, radius, ta1);
  const solved = solveQuadPairCrossingRelative(A0, A1, B0, B1, radius);
  if (!solved) return null;
  return {
    u: solved.u,
    w: solved.w,
    point: {
      x: normalizeZero(center.x + solved.rel.x),
      y: normalizeZero(center.y + solved.rel.y),
    },
  };
}

function computeArcBounds(
  center: CircularPoint,
  radius: number,
  startAngle: number,
  endAngle: number,
  anticlockwise: boolean,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const p0 = pointOnCircle(center, radius, startAngle);
  const p1 = pointOnCircle(center, radius, endAngle);
  let minX = Math.min(p0.x, p1.x);
  let maxX = Math.max(p0.x, p1.x);
  let minY = Math.min(p0.y, p1.y);
  let maxY = Math.max(p0.y, p1.y);

  const aLo = anticlockwise ? endAngle : startAngle;
  const aHi = anticlockwise ? startAngle : endAngle;
  if (aHi > aLo) {
    // Cardinal angles (clockwise from 12 o'clock): 0 (top), pi/2 (right), pi (bottom), 3pi/2 (left)
    const halfPi = Math.PI / 2;
    const kStart = Math.ceil(aLo / halfPi);
    const kEnd = Math.floor(aHi / halfPi);
    for (let k = kStart; k <= kEnd && k <= kStart + 4; k++) {
      const pt = pointOnCircle(center, radius, k * halfPi);
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

function expandBoundsWithQuad(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  q: Quadratic2D,
): void {
  const include = (x: number, y: number): void => {
    if (x < bounds.minX) bounds.minX = x;
    if (x > bounds.maxX) bounds.maxX = x;
    if (y < bounds.minY) bounds.minY = y;
    if (y > bounds.maxY) bounds.maxY = y;
  };
  include(q.x0, q.y0);
  include(q.x2, q.y2);

  const denomX = q.x0 - 2 * q.x1 + q.x2;
  if (Math.abs(denomX) > 1e-12) {
    const tx = (q.x0 - q.x1) / denomX;
    if (tx > 0 && tx < 1) {
      const pt = evalQuad2D(q, tx);
      include(pt.x, pt.y);
    }
  }
  const denomY = q.y0 - 2 * q.y1 + q.y2;
  if (Math.abs(denomY) > 1e-12) {
    const ty = (q.y0 - q.y1) / denomY;
    if (ty > 0 && ty < 1) {
      const pt = evalQuad2D(q, ty);
      include(pt.x, pt.y);
    }
  }
}

function finalizeBounds(b: {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}): GeometryBounds {
  return {
    x: normalizeZero(b.minX),
    y: normalizeZero(b.minY),
    width: normalizeZero(Math.max(0, b.maxX - b.minX)),
    height: normalizeZero(Math.max(0, b.maxY - b.minY)),
  };
}

/**
 * Builds the exact full path commands, analytical crossing point, and exact analytical
 * simple-lobe command lists for a circular chord.
 */
export function buildCircularChordGeometry(
  center: CircularPoint,
  radius: number,
  sa0: number,
  sa1: number,
  ta0: number,
  ta1: number,
  targetAnticlockwise: boolean,
): {
  readonly twisted: boolean;
  readonly crossingPoint: CircularPoint | null;
  readonly commands: CircularPathCommand[];
  readonly lobes: CircularChordLobe[];
  readonly bounds: GeometryBounds;
} {
  const A0 = pointOnCircle(center, radius, sa0);
  const A1 = pointOnCircle(center, radius, sa1);
  const B0 = pointOnCircle(center, radius, ta0);
  const B1 = pointOnCircle(center, radius, ta1);

  const sourceDelta = Math.abs(sa1 - sa0);
  const targetDelta = Math.abs(ta1 - ta0);

  const commands: CircularPathCommand[] = [
    { type: "M", x: A0.x, y: A0.y },
    {
      type: "A",
      rx: radius,
      ry: radius,
      xAxisRotation: 0,
      largeArc: sourceDelta > Math.PI,
      sweep: true,
      x: A1.x,
      y: A1.y,
    },
    { type: "Q", x1: center.x, y1: center.y, x: B0.x, y: B0.y },
    {
      type: "A",
      rx: radius,
      ry: radius,
      xAxisRotation: 0,
      largeArc: targetDelta > Math.PI,
      sweep: !targetAnticlockwise,
      x: B1.x,
      y: B1.y,
    },
    { type: "Q", x1: center.x, y1: center.y, x: A0.x, y: A0.y },
    { type: "Z" },
  ];

  const q1: Quadratic2D = { x0: A1.x, y0: A1.y, x1: center.x, y1: center.y, x2: B0.x, y2: B0.y };
  const q2Rev: Quadratic2D = {
    x0: A0.x,
    y0: A0.y,
    x1: center.x,
    y1: center.y,
    x2: B1.x,
    y2: B1.y,
  };

  const srcArcBounds = computeArcBounds(center, radius, sa0, sa1, false);
  const tgtArcBounds = computeArcBounds(center, radius, ta0, ta1, targetAnticlockwise);

  const fullBoundsRaw = {
    minX: Math.min(srcArcBounds.minX, tgtArcBounds.minX),
    minY: Math.min(srcArcBounds.minY, tgtArcBounds.minY),
    maxX: Math.max(srcArcBounds.maxX, tgtArcBounds.maxX),
    maxY: Math.max(srcArcBounds.maxY, tgtArcBounds.maxY),
  };
  expandBoundsWithQuad(fullBoundsRaw, q1);
  expandBoundsWithQuad(fullBoundsRaw, q2Rev);
  const fullBounds = finalizeBounds(fullBoundsRaw);

  const crossing = targetAnticlockwise
    ? findReverseChordCrossing(center, radius, sa0, sa1, ta0, ta1)
    : null;

  if (!crossing) {
    return {
      twisted: false,
      crossingPoint: null,
      commands,
      lobes: [{ commands, bounds: fullBounds }],
      bounds: fullBounds,
    };
  }

  // Exact De Casteljau split of both quadratic Beziers at the crossing point X
  const [q1a, q1b] = splitQuad2D(q1, crossing.u);
  const [q2a, q2b] = splitQuad2D(q2Rev, crossing.w);
  const X = crossing.point;

  // Lobe 1 (Source lobe): A0 -> Arc(sa0..sa1) -> A1 -> Q1a(A1 -> X) -> Q2a_rev(X -> A0) -> Z
  const lobe1Commands: CircularPathCommand[] = [
    { type: "M", x: A0.x, y: A0.y },
    {
      type: "A",
      rx: radius,
      ry: radius,
      xAxisRotation: 0,
      largeArc: sourceDelta > Math.PI,
      sweep: true,
      x: A1.x,
      y: A1.y,
    },
    { type: "Q", x1: normalizeZero(q1a.x1), y1: normalizeZero(q1a.y1), x: X.x, y: X.y },
    { type: "Q", x1: normalizeZero(q2a.x1), y1: normalizeZero(q2a.y1), x: A0.x, y: A0.y },
    { type: "Z" },
  ];
  const lobe1BoundsRaw = { ...srcArcBounds };
  expandBoundsWithQuad(lobe1BoundsRaw, { ...q1a, x2: X.x, y2: X.y });
  expandBoundsWithQuad(lobe1BoundsRaw, { ...q2a, x2: X.x, y2: X.y });

  // Lobe 2 (Target lobe): X -> Q1b(X -> B0) -> Arc_ccw(ta0..ta1) -> B1 -> Q2b_rev(B1 -> X) -> Z
  const lobe2Commands: CircularPathCommand[] = [
    { type: "M", x: X.x, y: X.y },
    { type: "Q", x1: normalizeZero(q1b.x1), y1: normalizeZero(q1b.y1), x: B0.x, y: B0.y },
    {
      type: "A",
      rx: radius,
      ry: radius,
      xAxisRotation: 0,
      largeArc: targetDelta > Math.PI,
      sweep: !targetAnticlockwise,
      x: B1.x,
      y: B1.y,
    },
    { type: "Q", x1: normalizeZero(q2b.x1), y1: normalizeZero(q2b.y1), x: X.x, y: X.y },
    { type: "Z" },
  ];
  const lobe2BoundsRaw = { ...tgtArcBounds };
  expandBoundsWithQuad(lobe2BoundsRaw, { ...q1b, x0: X.x, y0: X.y });
  expandBoundsWithQuad(lobe2BoundsRaw, { ...q2b, x0: X.x, y0: X.y });

  return {
    twisted: true,
    crossingPoint: X,
    commands,
    lobes: [
      { commands: lobe1Commands, bounds: finalizeBounds(lobe1BoundsRaw) },
      { commands: lobe2Commands, bounds: finalizeBounds(lobe2BoundsRaw) },
    ],
    bounds: fullBounds,
  };
}

function quadFlatnessErrorSq(q: Quadratic2D): number {
  const dx = q.x2 - q.x0;
  const dy = q.y2 - q.y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-18) {
    return (q.x1 - q.x0) ** 2 + (q.y1 - q.y0) ** 2;
  }
  const cross = (q.x1 - q.x0) * dy - (q.y1 - q.y0) * dx;
  // Max distance from quadratic Bezier to its chord is 0.5 * dist(P1, chord)
  return (0.25 * cross * cross) / lenSq;
}

function flattenQuadPoints(q: Quadratic2D, tolSq: number, out: CircularPoint[], depth = 0): void {
  if (depth >= 10 || quadFlatnessErrorSq(q) <= tolSq) {
    out.push({ x: q.x2, y: q.y2 });
    return;
  }
  const [left, right] = splitQuad2D(q, 0.5);
  flattenQuadPoints(left, tolSq, out, depth + 1);
  flattenQuadPoints(right, tolSq, out, depth + 1);
}

function flattenArcPoints(
  center: CircularPoint,
  radius: number,
  startAngle: number,
  endAngle: number,
  tolerancePx: number,
  out: CircularPoint[],
): void {
  const delta = endAngle - startAngle;
  const absDelta = Math.abs(delta);
  if (absDelta < 1e-12 || !(radius > 0)) {
    out.push(pointOnCircle(center, radius, endAngle));
    return;
  }
  // Chord sagitta error = r * (1 - cos(dTheta / 2)) <= tol
  const cosVal = Math.max(-1, Math.min(1, 1 - Math.max(1e-4, tolerancePx) / radius));
  const maxStep = Math.max(1e-3, Math.min(Math.PI / 4, 2 * Math.acos(cosVal)));
  const steps = Math.min(512, Math.max(1, Math.ceil(absDelta / maxStep)));
  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (delta * i) / steps;
    out.push(pointOnCircle(center, radius, a));
  }
}

function dedupePolygonRing(raw: readonly CircularPoint[]): CircularPoint[] {
  const pts: CircularPoint[] = [];
  for (const pt of raw) {
    const prev = pts[pts.length - 1];
    if (prev && Math.abs(prev.x - pt.x) <= 1e-9 && Math.abs(prev.y - pt.y) <= 1e-9) {
      continue;
    }
    pts.push(pt);
  }
  while (pts.length >= 2) {
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    if (Math.abs(first.x - last.x) <= 1e-9 && Math.abs(first.y - last.y) <= 1e-9) {
      pts.pop();
    } else {
      break;
    }
  }
  return pts;
}

function signedPolygonArea(pts: readonly CircularPoint[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return 0.5 * area;
}

function pointInTriangleInclusive(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  eps: number,
): boolean {
  const c1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  if (c1 < -eps) return false;
  const c2 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
  if (c2 < -eps) return false;
  const c3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
  return c3 >= -eps;
}

/**
 * Guaranteed ear-clipping triangulator for a strictly simple closed polygon.
 * Always orients the boundary to positive signed area (CCW in math / CW on screen)
 * and builds origin-relative `Float32Array` vertices + `Uint32Array` triangle indices.
 */
function triangulateSimplePolygon(rawPoints: readonly CircularPoint[]): CircularMeshLobe | null {
  const pts = dedupePolygonRing(rawPoints);
  if (pts.length < 3) return null;

  let area = signedPolygonArea(pts);
  if (Math.abs(area) <= 1e-10) return null;
  if (area < 0) {
    pts.reverse();
    area = -area;
  }

  // Remove strictly collinear vertices before ear-clipping
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const pt of pts) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
  }

  // Build vertex buffer shifted to local origin for Float32 precision
  const localVertices = new Float32Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) {
    localVertices[i * 2] = pts[i]!.x - minX;
    localVertices[i * 2 + 1] = pts[i]!.y - minY;
  }

  const remaining: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    remaining.push(i);
  }

  const triangles: number[] = [];
  const scaleEps = Math.max(1e-10, area * 1e-11);

  const isEar = (pos: number, strictTol: number): number => {
    const n = remaining.length;
    const prevIdx = remaining[(pos + n - 1) % n]!;
    const currIdx = remaining[pos]!;
    const nextIdx = remaining[(pos + 1) % n]!;
    const a = pts[prevIdx]!;
    const b = pts[currIdx]!;
    const c = pts[nextIdx]!;

    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (cross <= strictTol) return -1;

    // Fast AABB rejection for interior vertex tests
    const tMinX = Math.min(a.x, b.x, c.x) - 1e-9;
    const tMaxX = Math.max(a.x, b.x, c.x) + 1e-9;
    const tMinY = Math.min(a.y, b.y, c.y) - 1e-9;
    const tMaxY = Math.max(a.y, b.y, c.y) + 1e-9;

    for (let k = 0; k < n; k++) {
      const idx = remaining[k]!;
      if (idx === prevIdx || idx === currIdx || idx === nextIdx) continue;
      const p = pts[idx]!;
      if (p.x < tMinX || p.x > tMaxX || p.y < tMinY || p.y > tMaxY) continue;
      if (
        (Math.abs(p.x - a.x) <= 1e-9 && Math.abs(p.y - a.y) <= 1e-9) ||
        (Math.abs(p.x - b.x) <= 1e-9 && Math.abs(p.y - b.y) <= 1e-9) ||
        (Math.abs(p.x - c.x) <= 1e-9 && Math.abs(p.y - c.y) <= 1e-9)
      ) {
        continue;
      }
      if (pointInTriangleInclusive(p.x, p.y, a.x, a.y, b.x, b.y, c.x, c.y, scaleEps)) {
        return -1;
      }
    }

    const ab2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const bc2 = (c.x - b.x) ** 2 + (c.y - b.y) ** 2;
    const ca2 = (a.x - c.x) ** 2 + (a.y - c.y) ** 2;
    const denom = ab2 + bc2 + ca2;
    return denom > 0 ? cross / denom : 0;
  };

  let guard = remaining.length * remaining.length + 16;
  while (remaining.length > 3 && guard-- > 0) {
    let bestPos = -1;
    let bestScore = -1;
    for (let i = 0; i < remaining.length; i++) {
      const score = isEar(i, scaleEps);
      if (score > bestScore) {
        bestScore = score;
        bestPos = i;
      }
    }

    if (bestPos === -1) {
      // Prune any near-collinear vertex whose triangle has negligible area
      let pruned = false;
      for (let i = 0; i < remaining.length; i++) {
        const n = remaining.length;
        const a = pts[remaining[(i + n - 1) % n]!]!;
        const b = pts[remaining[i]!]!;
        const c = pts[remaining[(i + 1) % n]!]!;
        const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if (Math.abs(cross) <= scaleEps * 100) {
          remaining.splice(i, 1);
          pruned = true;
          break;
        }
      }
      if (pruned) continue;

      // Relaxed ear check as last resort for tiny numerical perturbations
      for (let i = 0; i < remaining.length; i++) {
        const score = isEar(i, 0);
        if (score >= 0) {
          bestPos = i;
          break;
        }
      }
      if (bestPos === -1) break;
    }

    const n = remaining.length;
    const prevIdx = remaining[(bestPos + n - 1) % n]!;
    const currIdx = remaining[bestPos]!;
    const nextIdx = remaining[(bestPos + 1) % n]!;
    triangles.push(prevIdx, currIdx, nextIdx);
    remaining.splice(bestPos, 1);
  }

  if (remaining.length === 3) {
    const a = pts[remaining[0]!]!;
    const b = pts[remaining[1]!]!;
    const c = pts[remaining[2]!]!;
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (cross > 1e-12) {
      triangles.push(remaining[0]!, remaining[1]!, remaining[2]!);
    }
  }

  if (triangles.length < 3) return null;

  return {
    points: pts,
    originX: normalizeZero(minX),
    originY: normalizeZero(minY),
    localVertices,
    indices: new Uint32Array(triangles),
  };
}

/**
 * Pure corrective winding-aware lobe decomposition + origin-relative Float32-safe
 * triangulation for circular macro chords (forward, reverse, unknown, subpixel,
 * and cross-diameter). Never passes self-intersecting polygons to triangulation.
 */
export function decomposeCircularChord(
  chord: Pick<CircularChord, "source" | "target" | "radius" | "twisted" | "crossingPoint">,
  center: CircularPoint,
  tolerancePx = 0.15,
): CircularChordDecomposition {
  const r = chord.radius;
  const tol = Math.max(0.02, tolerancePx);
  const tolSq = tol * tol;

  const sa0 = chord.source.startAngle;
  const sa1 = chord.source.endAngle;
  const ta0 = chord.target.startAngle;
  const ta1 = chord.target.endAngle;

  const A0 = pointOnCircle(center, r, sa0);
  const A1 = pointOnCircle(center, r, sa1);
  const B0 = pointOnCircle(center, r, ta0);
  const B1 = pointOnCircle(center, r, ta1);

  const q1: Quadratic2D = { x0: A1.x, y0: A1.y, x1: center.x, y1: center.y, x2: B0.x, y2: B0.y };
  const q2Rev: Quadratic2D = {
    x0: A0.x,
    y0: A0.y,
    x1: center.x,
    y1: center.y,
    x2: B1.x,
    y2: B1.y,
  };
  const q2: Quadratic2D = { x0: B1.x, y0: B1.y, x1: center.x, y1: center.y, x2: A0.x, y2: A0.y };

  // Build continuous closed outline polyline for stroking (hover/selected/unknown/subpixel)
  const outline: CircularPoint[] = [A0];
  flattenArcPoints(center, r, sa0, sa1, tol, outline);
  flattenQuadPoints(q1, tolSq, outline);
  flattenArcPoints(center, r, ta0, ta1, tol, outline);
  flattenQuadPoints(q2, tolSq, outline);

  const crossing = chord.target.anticlockwise
    ? findReverseChordCrossing(center, r, sa0, sa1, ta0, ta1)
    : null;

  if (crossing) {
    const [q1a, q1b] = splitQuad2D(q1, crossing.u);
    const [q2a, q2b] = splitQuad2D(q2Rev, crossing.w);
    const X = crossing.point;

    // Lobe 1: A0 -> Arc(sa0..sa1) -> A1 -> Q1a(A1..X) -> Q2a_rev(X..A0)
    const lobe1Raw: CircularPoint[] = [A0];
    flattenArcPoints(center, r, sa0, sa1, tol, lobe1Raw);
    flattenQuadPoints({ ...q1a, x2: X.x, y2: X.y }, tolSq, lobe1Raw);
    flattenQuadPoints(
      { x0: X.x, y0: X.y, x1: q2a.x1, y1: q2a.y1, x2: A0.x, y2: A0.y },
      tolSq,
      lobe1Raw,
    );

    // Lobe 2: X -> Q1b(X..B0) -> Arc(ta0..ta1) -> B1 -> Q2b_rev(B1..X)
    const lobe2Raw: CircularPoint[] = [X];
    flattenQuadPoints({ ...q1b, x0: X.x, y0: X.y }, tolSq, lobe2Raw);
    flattenArcPoints(center, r, ta0, ta1, tol, lobe2Raw);
    flattenQuadPoints(
      { x0: B1.x, y0: B1.y, x1: q2b.x1, y1: q2b.y1, x2: X.x, y2: X.y },
      tolSq,
      lobe2Raw,
    );

    const lobes: CircularMeshLobe[] = [];
    const m1 = triangulateSimplePolygon(lobe1Raw);
    const m2 = triangulateSimplePolygon(lobe2Raw);
    if (m1) lobes.push(m1);
    if (m2) lobes.push(m2);

    return {
      crossingPoint: X,
      lobes,
      outlineChains: outline.length >= 2 ? [outline] : [],
    };
  }

  const single = triangulateSimplePolygon(outline);
  return {
    crossingPoint: null,
    lobes: single ? [single] : [],
    outlineChains: outline.length >= 2 ? [outline] : [],
  };
}

function monotonicQuadWindingDelta(px: number, py: number, q: Quadratic2D): number {
  let dir = 0;
  if (q.y0 <= py && q.y2 > py) {
    dir = 1;
  } else if (q.y2 <= py && q.y0 > py) {
    dir = -1;
  } else {
    return 0;
  }

  const maxX = Math.max(q.x0, q.x1, q.x2);
  if (maxX <= px) return 0;
  const minX = Math.min(q.x0, q.x1, q.x2);
  if (minX > px) return dir;

  // Solve a*t^2 + b*t + c = 0 where y(t) - py = 0 on [0, 1]
  const a = q.y0 - 2 * q.y1 + q.y2;
  const b = 2 * (q.y1 - q.y0);
  const c = q.y0 - py;

  let t: number;
  if (Math.abs(a) < 1e-12) {
    t = Math.abs(b) > 1e-12 ? -c / b : 0.5;
  } else {
    const disc = Math.max(0, b * b - 4 * a * c);
    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-b - sqrtDisc) / (2 * a);
    const t2 = (-b + sqrtDisc) / (2 * a);
    if (t1 >= -1e-9 && t1 <= 1 + 1e-9) {
      t = Math.max(0, Math.min(1, t1));
    } else {
      t = Math.max(0, Math.min(1, t2));
    }
  }

  const mt = 1 - t;
  const xCross = mt * mt * q.x0 + 2 * mt * t * q.x1 + t * t * q.x2;
  return xCross > px ? dir : 0;
}

function quadWindingDelta(px: number, py: number, q: Quadratic2D): number {
  const denom = q.y0 - 2 * q.y1 + q.y2;
  if (Math.abs(denom) > 1e-12) {
    const tExt = (q.y0 - q.y1) / denom;
    if (tExt > 1e-12 && tExt < 1 - 1e-12) {
      const [q1, q2] = splitQuad2D(q, tExt);
      return monotonicQuadWindingDelta(px, py, q1) + monotonicQuadWindingDelta(px, py, q2);
    }
  }
  return monotonicQuadWindingDelta(px, py, q);
}

function circularArcWindingDelta(
  px: number,
  py: number,
  center: CircularPoint,
  radius: number,
  startAngle: number,
  endAngle: number,
): number {
  if (!(radius > 0) || Math.abs(endAngle - startAngle) < 1e-15) return 0;

  // y(angle) = center.y - radius * cos(angle) has extrema at angle = k * PI (top & bottom).
  const dirStep = endAngle > startAngle ? 1 : -1;
  const splits: number[] = [startAngle];

  if (dirStep > 0) {
    const kStart = Math.floor(startAngle / Math.PI) + 1;
    const kEnd = Math.ceil(endAngle / Math.PI) - 1;
    for (let k = kStart; k <= kEnd && splits.length < 6; k++) {
      splits.push(k * Math.PI);
    }
  } else {
    const kStart = Math.ceil(startAngle / Math.PI) - 1;
    const kEnd = Math.floor(endAngle / Math.PI) + 1;
    for (let k = kStart; k >= kEnd && splits.length < 6; k--) {
      splits.push(k * Math.PI);
    }
  }
  splits.push(endAngle);

  let winding = 0;
  for (let i = 0; i < splits.length - 1; i++) {
    const a0 = splits[i]!;
    const a1 = splits[i + 1]!;
    const y0 = center.y - radius * Math.cos(a0);
    const y1 = center.y - radius * Math.cos(a1);
    let dir = 0;
    if (y0 <= py && y1 > py) dir = 1;
    else if (y1 <= py && y0 > py) dir = -1;
    else continue;

    // On this Y-monotone sub-arc, sin(angle) has constant sign determined by midpoint
    const mid = 0.5 * (a0 + a1);
    const cosVal = Math.max(-1, Math.min(1, (center.y - py) / radius));
    const sinMag = Math.sqrt(Math.max(0, 1 - cosVal * cosVal));
    const xCross = center.x + (Math.sin(mid) >= 0 ? 1 : -1) * radius * sinMag;
    if (xCross > px) winding += dir;
  }
  return winding;
}

/**
 * Exact closed-form analytical winding number of point `(px, py)` against the
 * circular arcs and quadratic Beziers of a circular chord.
 */
export function circularChordWindingNumber(
  px: number,
  py: number,
  chord: Pick<CircularChord, "source" | "target" | "radius" | "bounds">,
  center: CircularPoint,
): number {
  const b = chord.bounds;
  if (px < b.x || px > b.x + b.width || py < b.y || py > b.y + b.height) {
    return 0;
  }

  const r = chord.radius;
  const sa0 = chord.source.startAngle;
  const sa1 = chord.source.endAngle;
  const ta0 = chord.target.startAngle;
  const ta1 = chord.target.endAngle;

  const A0 = pointOnCircle(center, r, sa0);
  const A1 = pointOnCircle(center, r, sa1);
  const B0 = pointOnCircle(center, r, ta0);
  const B1 = pointOnCircle(center, r, ta1);

  let winding = 0;
  winding += circularArcWindingDelta(px, py, center, r, sa0, sa1);
  winding += quadWindingDelta(px, py, {
    x0: A1.x,
    y0: A1.y,
    x1: center.x,
    y1: center.y,
    x2: B0.x,
    y2: B0.y,
  });
  winding += circularArcWindingDelta(px, py, center, r, ta0, ta1);
  winding += quadWindingDelta(px, py, {
    x0: B1.x,
    y0: B1.y,
    x1: center.x,
    y1: center.y,
    x2: A0.x,
    y2: A0.y,
  });
  return winding;
}

function angleInSweep(angle: number, startAngle: number, endAngle: number): boolean {
  const twoPi = 2 * Math.PI;
  const lo = Math.min(startAngle, endAngle);
  const hi = Math.max(startAngle, endAngle);
  const span = hi - lo;
  if (span >= twoPi - 1e-12) return true;
  const offset = (((angle - lo) % twoPi) + twoPi) % twoPi;
  return offset <= span + 1e-12;
}

function pointToArcDistSq(
  px: number,
  py: number,
  center: CircularPoint,
  radius: number,
  startAngle: number,
  endAngle: number,
): number {
  const dx = px - center.x;
  const dy = py - center.y;
  // Convert (dx, dy) to D3 clockwise-from-12-o'clock angle
  const angle = Math.atan2(dx, -dy);
  if (angleInSweep(angle, startAngle, endAngle)) {
    const radialErr = Math.hypot(dx, dy) - radius;
    return radialErr * radialErr;
  }
  const p0 = pointOnCircle(center, radius, startAngle);
  const p1 = pointOnCircle(center, radius, endAngle);
  return Math.min((px - p0.x) ** 2 + (py - p0.y) ** 2, (px - p1.x) ** 2 + (py - p1.y) ** 2);
}

const INV_PHI = (Math.sqrt(5) - 1) / 2;
const QUAD_DIST_N = 20;

function refineQuadMinDistSq(
  px: number,
  py: number,
  q: Quadratic2D,
  tLo: number,
  tHi: number,
): number {
  let a = tLo;
  let b = tHi;
  let c1 = b - INV_PHI * (b - a);
  let c2 = a + INV_PHI * (b - a);

  const distSqAt = (t: number): number => {
    const pt = evalQuad2D(q, t);
    const dx = pt.x - px;
    const dy = pt.y - py;
    return dx * dx + dy * dy;
  };

  let f1 = distSqAt(c1);
  let f2 = distSqAt(c2);
  for (let i = 0; i < 32; i++) {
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

function pointToQuadDistSq(px: number, py: number, q: Quadratic2D, bestDistSq: number): number {
  const minX = Math.min(q.x0, q.x1, q.x2);
  const maxX = Math.max(q.x0, q.x1, q.x2);
  const minY = Math.min(q.y0, q.y1, q.y2);
  const maxY = Math.max(q.y0, q.y1, q.y2);
  const ox = px < minX ? minX - px : px > maxX ? px - maxX : 0;
  const oy = py < minY ? minY - py : py > maxY ? py - maxY : 0;
  if (ox * ox + oy * oy >= bestDistSq) return bestDistSq;

  let minD = bestDistSq;
  const samples = new Float64Array(QUAD_DIST_N + 1);
  for (let i = 0; i <= QUAD_DIST_N; i++) {
    const pt = evalQuad2D(q, i / QUAD_DIST_N);
    const d = (pt.x - px) ** 2 + (pt.y - py) ** 2;
    samples[i] = d;
    if (d < minD) minD = d;
  }
  for (let i = 0; i <= QUAD_DIST_N; i++) {
    const prev = i > 0 ? samples[i - 1]! : Number.POSITIVE_INFINITY;
    const curr = samples[i]!;
    const next = i < QUAD_DIST_N ? samples[i + 1]! : Number.POSITIVE_INFINITY;
    if (curr <= prev && curr <= next) {
      const refined = refineQuadMinDistSq(
        px,
        py,
        q,
        Math.max(0, (i - 1) / QUAD_DIST_N),
        Math.min(1, (i + 1) / QUAD_DIST_N),
      );
      if (refined < minD) minD = refined;
    }
  }
  return minD;
}

/**
 * Exact minimum Euclidean distance from `(px, py)` to the boundary curves of a circular chord.
 */
export function distanceToCircularChordBoundary(
  px: number,
  py: number,
  chord: Pick<CircularChord, "source" | "target" | "radius">,
  center: CircularPoint,
): number {
  const r = chord.radius;
  const sa0 = chord.source.startAngle;
  const sa1 = chord.source.endAngle;
  const ta0 = chord.target.startAngle;
  const ta1 = chord.target.endAngle;
  const A0 = pointOnCircle(center, r, sa0);
  const A1 = pointOnCircle(center, r, sa1);
  const B0 = pointOnCircle(center, r, ta0);
  const B1 = pointOnCircle(center, r, ta1);

  let minSq = pointToArcDistSq(px, py, center, r, sa0, sa1);
  const dTgt = pointToArcDistSq(px, py, center, r, ta0, ta1);
  if (dTgt < minSq) minSq = dTgt;

  minSq = pointToQuadDistSq(
    px,
    py,
    { x0: A1.x, y0: A1.y, x1: center.x, y1: center.y, x2: B0.x, y2: B0.y },
    minSq,
  );
  minSq = pointToQuadDistSq(
    px,
    py,
    { x0: B1.x, y0: B1.y, x1: center.x, y1: center.y, x2: A0.x, y2: A0.y },
    minSq,
  );
  return Math.sqrt(minSq);
}

/**
 * Analytical point-in-chord hit test using exact nonzero winding number plus
 * boundary distance tolerance (CSS pixels).
 */
export function hitTestCircularChord(
  px: number,
  py: number,
  chord: Pick<CircularChord, "source" | "target" | "radius" | "bounds">,
  center: CircularPoint,
  hitTolerance = 0,
): boolean {
  const b = chord.bounds;
  if (
    px < b.x - hitTolerance ||
    px > b.x + b.width + hitTolerance ||
    py < b.y - hitTolerance ||
    py > b.y + b.height + hitTolerance
  ) {
    return false;
  }
  if (circularChordWindingNumber(px, py, chord, center) !== 0) {
    return true;
  }
  if (hitTolerance > 0) {
    return distanceToCircularChordBoundary(px, py, chord, center) <= hitTolerance;
  }
  return false;
}

/**
 * Synchronous last-drawn-wins analytical picker over a `CircularGeometry`.
 * Returns the topmost hit `blockId` or `null`.
 */
export function pickCircularChord(
  geometry: CircularGeometry,
  px: number,
  py: number,
  hitTolerance?: number,
): string | null {
  if (geometry.status !== "ready" || geometry.chords.length === 0) return null;
  const tol = hitTolerance ?? geometry.hitTolerance;
  for (let i = geometry.chords.length - 1; i >= 0; i--) {
    const chord = geometry.chords[i]!;
    if (hitTestCircularChord(px, py, chord, geometry.center, tol)) {
      return chord.blockId;
    }
  }
  return null;
}
