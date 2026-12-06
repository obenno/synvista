import type { GeometryPathCommand, GeometryRibbon, ParallelGeometry } from "@synvista/core";
import type * as PixiNS from "pixi.js";
import {
  DEFAULT_RENDER_STYLE,
  distanceToRibbonBoundary,
  evalCubic1D,
  evalCubicDeriv1D,
  pickRibbonOracle,
  windingNumber,
} from "../oracle.js";
import type {
  DotCloudData,
  FailureInjectionHooks,
  RenderState,
  RenderStyle,
  RendererAdapter,
  RendererCapabilities,
  ResourceCounts,
} from "../types.js";
import { syncTrackLabelOverlay } from "./track-labels.js";

export const SOFTWARE_RENDERER_RE =
  /\bsoftware\b|subzero|swiftshader|llvmpipe|softpipe|mesa offscreen|basic render/i;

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

function solveMonotonicY(c: Cubic2D, targetY: number): number {
  const increasing = c.y3 >= c.y0;
  let lo = 0;
  let hi = 1;
  let t = c.y3 === c.y0 ? 0.5 : Math.min(1, Math.max(0, (targetY - c.y0) / (c.y3 - c.y0)));

  for (let iter = 0; iter < 48; iter++) {
    const val = evalCubic1D(c.y0, c.y1, c.y2, c.y3, t) - targetY;
    if (Math.abs(val) < 1e-13) return t;
    if ((increasing && val < 0) || (!increasing && val > 0)) {
      lo = t;
    } else {
      hi = t;
    }
    if (hi - lo < 1e-14) return 0.5 * (lo + hi);
    const deriv = evalCubicDeriv1D(c.y0, c.y1, c.y2, c.y3, t);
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
  const t = solveMonotonicY(c, y);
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
  // Exact max distance of control points from the chord P0->P3 scaled by 0.75 (Cubic Bezier hull bound)
  const cross1 = (c.x1 - c.x0) * dy - (c.y1 - c.y0) * dx;
  const cross2 = (c.x2 - c.x0) * dy - (c.y2 - c.y0) * dx;
  return (0.5625 * Math.max(cross1 * cross1, cross2 * cross2)) / lenSq;
}

function collectAdaptiveYBreakpoints(c: Cubic2D, tolSq: number, outY: number[], depth = 0): void {
  if (depth >= 10 || cubicFlatnessErrorSq(c) <= tolSq) {
    return;
  }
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

  // Deduplicate Y values while strictly preserving yStart and yEnd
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
  let lobeMinY = yStart;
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

  // Build simple closed CCW polygon (down left chain, up right chain, deduplicating pinched apices)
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

  // Direct Y-monotone trapezoid-strip triangulation with origin-relative Float32 vertices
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
 * triangulation for S3 two-cubic synteny ribbons.
 *
 * - Non-crossing (`forward`, `unknown`, or pinched reverse) ribbons produce 1 simple lobe.
 * - Self-crossing (`reverse`) ribbons split analytically at the exact intersection point
 *   `(xCross, yCross)` into 2 non-self-intersecting closed lobes (upper and lower) that meet
 *   at `(xCross, yCross)` with zero gap and zero overlapping double-blending seam.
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
    // Bisect f(y) = x_down(y) - x_up(y) = 0 on (yq, ys)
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
    const tDownCross = solveMonotonicY(sr.down, yCrossLocal);
    const tUpCross = solveMonotonicY(sr.up, yCrossLocal);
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

export function classifyHardwareAcceleration(rendererString: string | null): boolean | null {
  if (!rendererString) return null;
  return !SOFTWARE_RENDERER_RE.test(rendererString);
}

function hexToNumber(hex: string): number {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length === 3) {
    const expanded = clean[0]! + clean[0]! + clean[1]! + clean[1]! + clean[2]! + clean[2]!;
    return Number.parseInt(expanded, 16);
  }
  return Number.parseInt(clean, 16);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function drawDashedPolyline(
  g: PixiNS.Graphics,
  pts: readonly Point2D[],
  dashLen: number,
  gapLen: number,
): void {
  if (pts.length < 2) return;
  const patternLen = dashLen + gapLen;
  let distAcc = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1e-9) continue;

    let pos = 0;
    while (pos < segLen) {
      const phase = distAcc % patternLen;
      if (phase < dashLen) {
        const remainDash = dashLen - phase;
        const step = Math.min(remainDash, segLen - pos);
        const t0 = pos / segLen;
        const t1 = (pos + step) / segLen;
        g.moveTo(a.x + dx * t0, a.y + dy * t0);
        g.lineTo(a.x + dx * t1, a.y + dy * t1);
        pos += step;
        distAcc += step;
      } else {
        const remainGap = patternLen - phase;
        const step = Math.min(remainGap, segLen - pos);
        pos += step;
        distAcc += step;
      }
    }
  }
}

function drawSolidPolyline(g: PixiNS.Graphics, pts: readonly Point2D[]): void {
  if (pts.length < 2) return;
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) {
    g.lineTo(pts[i]!.x, pts[i]!.y);
  }
}

function traceRawRibbonCommands(
  g: PixiNS.Graphics,
  commands: readonly GeometryPathCommand[],
): void {
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        g.moveTo(cmd.x, cmd.y);
        break;
      case "L":
        g.lineTo(cmd.x, cmd.y);
        break;
      case "C":
        g.bezierCurveTo(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.x, cmd.y);
        break;
      case "Z":
        g.closePath();
        break;
    }
  }
}

function getRibbonFillHex(ribbon: GeometryRibbon, style: RenderStyle): string {
  switch (ribbon.orientation) {
    case "forward":
      return style.forwardFill;
    case "reverse":
      return style.reverseFill;
    default:
      return style.unknownFill;
  }
}

function styleKey(style: RenderStyle): string {
  return [
    style.forwardFill,
    style.reverseFill,
    style.unknownFill,
    style.unknownStroke,
    style.trackQueryFill,
    style.trackSubjectFill,
    style.trackStroke,
    style.backgroundColor,
    style.opacity,
    style.subpixelOutlineWidth,
  ].join("|");
}

interface GpuAdapterProbe {
  readonly info?: Record<string, unknown>;
  readonly isFallbackAdapter?: boolean;
  requestAdapterInfo?: () => Promise<Record<string, unknown>>;
}

interface GpuNavigatorProbe {
  readonly gpu?: {
    requestAdapter(): Promise<GpuAdapterProbe | null>;
  };
}

export type PixiCandidateId = "pixi-webgl" | "pixi-webgl-corrective" | "pixi-webgpu";

export interface PixiGpuAdapter extends RendererAdapter {
  getLastGeometryPrepMs(): number;
}

export function createPixiGpuAdapter(candidateId: PixiCandidateId): PixiGpuAdapter {
  const isWebGpu = candidateId === "pixi-webgpu";
  const useCorrective = candidateId === "pixi-webgl-corrective" || candidateId === "pixi-webgpu";

  let pixiMod: typeof PixiNS | null = null;
  let renderer:
    PixiNS.WebGLRenderer<HTMLCanvasElement> | PixiNS.WebGPURenderer<HTMLCanvasElement> | null =
    null;
  let stage: PixiNS.Container | null = null;
  let sceneLayer: PixiNS.Container | null = null;
  let baseLayer: PixiNS.Container | null = null;
  let highlightLayer: PixiNS.Container | null = null;
  let dotLayer: PixiNS.Container | null = null;
  let hostContainer: HTMLElement | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let labelOverlay: HTMLElement | null = null;
  let contextLostHandler: ((ev: Event) => void) | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;
  let contextLost = false;
  let hooks: FailureInjectionHooks | undefined;

  let lastGeometry: ParallelGeometry | null = null;
  let lastStyleKey: string | null = null;
  let lastStyle: RenderStyle = DEFAULT_RENDER_STYLE;
  let lastSequenceLabels: Readonly<Record<string, string>> | undefined;
  let lastGeometryPrepMs = 0;

  let cachedDecompositions = new Map<string, RibbonLobeDecomposition>();
  let ribbonById = new Map<string, GeometryRibbon>();
  let rawPickContextCache = new Map<string, PixiNS.GraphicsContext>();
  let webgpuDevice: { lost?: Promise<unknown>; destroy?: () => void } | null = null;
  let nativeContainHits = 0;
  let nativeDiscrepancies = 0;
  let analyticalToleranceFallbackHits = 0;
  let trackedGpuBuffers = 0;
  let trackedTextures = 0;
  let trackedGraphicsObjects = 0;
  let estimatedGpuBytes = 0;
  let listenerCount = 0;

  let capabilities: RendererCapabilities = {
    candidateId,
    requestedBackend: candidateId,
    activeBackend: null,
    hardwareAccelerated: null,
    webglRenderer: null,
    webglVendor: null,
    webgpuAdapterInfo: null,
    supported: false,
    unsupportedReason: "Not initialized",
  };

  const destroyContainerChildren = (container: PixiNS.Container | null): void => {
    if (!container) return;
    const children = container.removeChildren();
    for (const child of children) {
      child.destroy({ children: true, context: true });
    }
  };

  const clearSceneResources = (): void => {
    destroyContainerChildren(baseLayer);
    destroyContainerChildren(highlightLayer);
    destroyContainerChildren(dotLayer);
    cachedDecompositions.clear();
    ribbonById.clear();
    for (const ctx of rawPickContextCache.values()) {
      try {
        ctx.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
    rawPickContextCache.clear();
    trackedGpuBuffers = 0;
    trackedTextures = 0;
    trackedGraphicsObjects = 0;
    estimatedGpuBytes = 0;
    lastStyleKey = null;
  };

  const rebuildBaseLayer = (geometry: ParallelGeometry, style: RenderStyle): void => {
    if (!pixiMod || !baseLayer) return;
    destroyContainerChildren(baseLayer);
    cachedDecompositions.clear();
    ribbonById.clear();
    for (const ctx of rawPickContextCache.values()) {
      try {
        ctx.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
    rawPickContextCache.clear();
    for (const ribbon of geometry.ribbons) {
      ribbonById.set(ribbon.blockId, ribbon);
    }
    trackedGpuBuffers = 0;
    trackedTextures = 0;
    trackedGraphicsObjects = 0;
    estimatedGpuBytes = 0;

    const prepStart = performance.now();

    // 1. Sequence tracks
    const trackGraphics = new pixiMod.Graphics();
    const qFill = hexToNumber(style.trackQueryFill);
    const sFill = hexToNumber(style.trackSubjectFill);
    const tStroke = hexToNumber(style.trackStroke);

    for (const track of geometry.tracks) {
      const fill = track.side === "query" ? qFill : sFill;
      const w = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
      if (w > 0 && track.height > 0) {
        trackGraphics
          .rect(track.x, track.y, w, track.height)
          .fill({ color: fill, alpha: 1 })
          .stroke({ color: tStroke, width: 1, alpha: 1 });
      }
    }
    baseLayer.addChild(trackGraphics);
    trackedGraphicsObjects += 1;

    if (!useCorrective) {
      // Uncorrected raw PixiJS WebGL Graphics cubic Bézier contour path with inline painter-order outlines
      const ribbonGraphics = new pixiMod.Graphics();
      const unkStrokeColor = hexToNumber(style.unknownStroke);

      for (const ribbon of geometry.ribbons) {
        const fillHex = getRibbonFillHex(ribbon, style);
        const fillNum = hexToNumber(fillHex);

        traceRawRibbonCommands(ribbonGraphics, ribbon.commands);
        ribbonGraphics.fill({ color: fillNum, alpha: ribbon.opacity });

        if (ribbon.dashed) {
          const dec = decomposeRibbonToPolygons(ribbon, 0.25);
          cachedDecompositions.set(ribbon.blockId, dec);
          for (const chain of dec.outlineChains) {
            drawDashedPolyline(ribbonGraphics, chain, 4, 3);
          }
          ribbonGraphics.stroke({ color: unkStrokeColor, width: 1, alpha: 1 });
        } else if (ribbon.displayTreatment === "subpixel-outline") {
          traceRawRibbonCommands(ribbonGraphics, ribbon.commands);
          ribbonGraphics.stroke({
            color: fillNum,
            width: Math.max(1, style.subpixelOutlineWidth),
            alpha: Math.min(1, ribbon.opacity + 0.35),
          });
        }
      }

      baseLayer.addChild(ribbonGraphics);
      trackedGraphicsObjects += 1;
      trackedGpuBuffers += 2;
      estimatedGpuBytes += geometry.ribbons.length * 1024;
      lastGeometryPrepMs = performance.now() - prepStart;
      return;
    }

    // Corrective winding-aware lobe decomposition + origin-relative Float32-safe mesh triangulation
    // Flush fill mesh batches around dashed/subpixel outlines to preserve exact painter order
    interface MeshBatch {
      colorNum: number;
      alpha: number;
      originX: number;
      originY: number;
      positions: number[];
      indices: number[];
    }

    let pendingBatches: MeshBatch[] = [];
    let currentBatch: MeshBatch | null = null;
    const unkStrokeColor = hexToNumber(style.unknownStroke);

    const flushPendingBatches = (): void => {
      for (const batch of pendingBatches) {
        if (batch.indices.length === 0) continue;
        const positions = new Float32Array(batch.positions);
        const uvs = new Float32Array(positions.length);
        uvs.fill(0.5);
        const indices = new Uint32Array(batch.indices);
        const meshGeom = new pixiMod!.MeshGeometry({ positions, uvs, indices });
        const mesh = new pixiMod!.Mesh({
          geometry: meshGeom,
          texture: pixiMod!.Texture.WHITE,
        });
        mesh.position.set(batch.originX, batch.originY);
        mesh.tint = batch.colorNum;
        mesh.alpha = batch.alpha;
        baseLayer!.addChild(mesh);
        trackedGpuBuffers += 3;
        trackedGraphicsObjects += 1;
        estimatedGpuBytes += positions.byteLength + uvs.byteLength + indices.byteLength;
      }
      pendingBatches = [];
      currentBatch = null;
    };

    for (const ribbon of geometry.ribbons) {
      const dec = decomposeRibbonToPolygons(ribbon, 0.15);
      cachedDecompositions.set(ribbon.blockId, dec);

      const fillHex = getRibbonFillHex(ribbon, style);
      const fillNum = hexToNumber(fillHex);
      const alpha = ribbon.opacity;

      for (const lobe of dec.lobes) {
        const canReuseBatch =
          currentBatch !== null &&
          currentBatch.colorNum === fillNum &&
          currentBatch.alpha === alpha &&
          Math.abs(lobe.originX - currentBatch.originX) < 1e5 &&
          Math.abs(lobe.originY - currentBatch.originY) < 1e5 &&
          currentBatch.positions.length / 2 + lobe.localVertices.length / 2 < 200_000;

        if (!canReuseBatch) {
          currentBatch = {
            colorNum: fillNum,
            alpha,
            originX: lobe.originX,
            originY: lobe.originY,
            positions: [],
            indices: [],
          };
          pendingBatches.push(currentBatch);
        }

        const batch = currentBatch!;
        const baseVertexIndex = batch.positions.length / 2;
        const dx = lobe.originX - batch.originX;
        const dy = lobe.originY - batch.originY;
        const lv = lobe.localVertices;
        for (let i = 0; i < lv.length; i += 2) {
          batch.positions.push(lv[i]! + dx, lv[i + 1]! + dy);
        }
        const li = lobe.indices;
        for (let i = 0; i < li.length; i++) {
          batch.indices.push(baseVertexIndex + li[i]!);
        }
      }

      if (ribbon.dashed || ribbon.displayTreatment === "subpixel-outline") {
        // Flush fills drawn up to this ribbon, then emit this ribbon's outline inline in painter order
        flushPendingBatches();
        const inlineOutline = new pixiMod.Graphics();
        if (ribbon.dashed) {
          for (const chain of dec.outlineChains) {
            drawDashedPolyline(inlineOutline, chain, 4, 3);
          }
          inlineOutline.stroke({ color: unkStrokeColor, width: 1, alpha: 1 });
        } else {
          for (const chain of dec.outlineChains) {
            drawSolidPolyline(inlineOutline, chain);
          }
          inlineOutline.stroke({
            color: fillNum,
            width: Math.max(1, style.subpixelOutlineWidth),
            alpha: Math.min(1, ribbon.opacity + 0.35),
          });
        }
        baseLayer.addChild(inlineOutline);
        trackedGraphicsObjects += 1;
        trackedGpuBuffers += 2;
      }
    }

    flushPendingBatches();
    lastGeometryPrepMs = performance.now() - prepStart;
  };

  const rebuildHighlightLayer = (_geometry: ParallelGeometry, state: RenderState): void => {
    if (!pixiMod || !highlightLayer) return;
    destroyContainerChildren(highlightLayer);
    if (!state.hoveredBlockId && !state.selectedBlockId) return;

    const g = new pixiMod.Graphics();
    const drawHighlightFor = (blockId: string, strokeHex: string, widthPx: number): void => {
      const ribbon = ribbonById.get(blockId);
      if (!ribbon) return;
      const strokeColor = hexToNumber(strokeHex);
      let dec = cachedDecompositions.get(blockId);
      if (!dec) {
        dec = decomposeRibbonToPolygons(ribbon, 0.2);
        cachedDecompositions.set(blockId, dec);
      }
      for (const chain of dec.outlineChains) {
        drawSolidPolyline(g, chain);
      }
      g.stroke({ color: strokeColor, width: widthPx, alpha: 1 });
    };

    if (state.hoveredBlockId && state.hoveredBlockId !== state.selectedBlockId) {
      drawHighlightFor(state.hoveredBlockId, state.style.hoverStroke, 2);
    }
    if (state.selectedBlockId) {
      drawHighlightFor(state.selectedBlockId, state.style.selectedStroke, 2.5);
    }

    highlightLayer.addChild(g);
  };

  const applyCanvasCssSize = (width: number, height: number): void => {
    if (!canvasEl) return;
    canvasEl.style.width = `${Math.max(0, width)}px`;
    canvasEl.style.height = `${Math.max(0, height)}px`;
    canvasEl.style.display = width <= 0 || height <= 0 ? "none" : "block";
  };

  return {
    candidateId,

    getLastGeometryPrepMs(): number {
      return lastGeometryPrepMs;
    },

    async init(
      container: HTMLElement | null,
      size: { width: number; height: number },
      dpr: number,
      initHooks?: FailureInjectionHooks,
    ): Promise<RendererCapabilities> {
      hooks = initHooks;
      curWidth = size.width;
      curHeight = size.height;
      curDpr = dpr;
      hostContainer = container;
      disposed = false;
      contextLost = false;

      if (hooks?.failInit) {
        capabilities = {
          candidateId,
          requestedBackend: candidateId,
          activeBackend: null,
          hardwareAccelerated: null,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: false,
          unsupportedReason: `Injected init failure on ${candidateId}`,
        };
        throw new Error(capabilities.unsupportedReason!);
      }

      if (typeof globalThis.document === "undefined") {
        capabilities = {
          candidateId,
          requestedBackend: candidateId,
          activeBackend: null,
          hardwareAccelerated: null,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: false,
          unsupportedReason: "DOM document unavailable for GPU canvas initialization",
        };
        return capabilities;
      }

      const initW = Math.max(1, Math.round(size.width));
      const initH = Math.max(1, Math.round(size.height));

      if (isWebGpu) {
        const nav = globalThis.navigator as unknown as GpuNavigatorProbe | undefined;
        if (!nav?.gpu) {
          capabilities = {
            candidateId,
            requestedBackend: candidateId,
            activeBackend: null,
            hardwareAccelerated: null,
            webglRenderer: null,
            webglVendor: null,
            webgpuAdapterInfo: null,
            supported: false,
            unsupportedReason: "navigator.gpu is unavailable without experimental flags",
          };
          return capabilities;
        }

        const gpuAdapter = await nav.gpu.requestAdapter();
        if (!gpuAdapter) {
          capabilities = {
            candidateId,
            requestedBackend: candidateId,
            activeBackend: null,
            hardwareAccelerated: null,
            webglRenderer: null,
            webglVendor: null,
            webgpuAdapterInfo: null,
            supported: false,
            unsupportedReason: "navigator.gpu.requestAdapter() returned null",
          };
          return capabilities;
        }

        let adapterInfo: Record<string, unknown> = {};
        if (gpuAdapter.info && typeof gpuAdapter.info === "object") {
          const infoObj = gpuAdapter.info as Record<string, unknown>;
          adapterInfo = {
            vendor: infoObj["vendor"] ?? null,
            architecture: infoObj["architecture"] ?? null,
            device: infoObj["device"] ?? null,
            description: infoObj["description"] ?? null,
            isFallbackAdapter: Boolean(
              infoObj["isFallbackAdapter"] ?? gpuAdapter.isFallbackAdapter,
            ),
          };
        } else if (typeof gpuAdapter.requestAdapterInfo === "function") {
          try {
            const raw = await gpuAdapter.requestAdapterInfo();
            adapterInfo = { ...raw };
          } catch {
            adapterInfo = { isFallbackAdapter: Boolean(gpuAdapter.isFallbackAdapter) };
          }
        }

        const descStr = String(
          adapterInfo["description"] ?? adapterInfo["device"] ?? adapterInfo["vendor"] ?? "",
        );
        const hwAccel =
          !Boolean(adapterInfo["isFallbackAdapter"]) && !SOFTWARE_RENDERER_RE.test(descStr);

        pixiMod = await import("pixi.js");
        const gpuRenderer = new pixiMod.WebGPURenderer<HTMLCanvasElement>();
        try {
          await gpuRenderer.init({
            width: initW,
            height: initH,
            resolution: dpr,
            autoDensity: true,
            antialias: true,
            backgroundColor: DEFAULT_RENDER_STYLE.backgroundColor,
          });
        } catch (err) {
          try {
            gpuRenderer.destroy({ removeView: true });
          } catch {
            // Ignore cleanup errors on failed init
          }
          capabilities = {
            candidateId,
            requestedBackend: candidateId,
            activeBackend: null,
            hardwareAccelerated: hwAccel,
            webglRenderer: null,
            webglVendor: null,
            webgpuAdapterInfo: adapterInfo,
            supported: false,
            unsupportedReason: `PixiJS WebGPURenderer init failed: ${err instanceof Error ? err.message : String(err)}`,
          };
          return capabilities;
        }

        renderer = gpuRenderer;
        canvasEl = gpuRenderer.canvas;
        const internalDevice = (
          gpuRenderer as unknown as {
            gpu?: { device?: { lost?: Promise<unknown>; destroy?: () => void } };
          }
        ).gpu?.device;
        webgpuDevice = internalDevice ?? null;
        if (webgpuDevice?.lost && typeof webgpuDevice.lost.then === "function") {
          void webgpuDevice.lost.then(() => {
            if (!disposed) {
              contextLost = true;
            }
          });
        }
        applyCanvasCssSize(size.width, size.height);
        if (container) {
          container.replaceChildren(canvasEl);
        }

        stage = new pixiMod.Container();
        sceneLayer = new pixiMod.Container();
        baseLayer = new pixiMod.Container();
        highlightLayer = new pixiMod.Container();
        dotLayer = new pixiMod.Container();
        sceneLayer.addChild(baseLayer, highlightLayer, dotLayer);
        stage.addChild(sceneLayer);
        gpuRenderer.render(stage);

        capabilities = {
          candidateId,
          requestedBackend: candidateId,
          activeBackend: "pixi-webgpu",
          hardwareAccelerated: hwAccel,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: adapterInfo,
          supported: true,
          unsupportedReason: null,
        };
        return capabilities;
      }

      // WebGL path (pixi-webgl or pixi-webgl-corrective)
      pixiMod = await import("pixi.js");
      const glRenderer = new pixiMod.WebGLRenderer<HTMLCanvasElement>();
      try {
        await glRenderer.init({
          width: initW,
          height: initH,
          resolution: dpr,
          autoDensity: true,
          antialias: true,
          preserveDrawingBuffer: true,
          backgroundColor: DEFAULT_RENDER_STYLE.backgroundColor,
        });
      } catch (err) {
        try {
          glRenderer.destroy({ removeView: true });
        } catch {
          // Ignore cleanup errors on failed init
        }
        capabilities = {
          candidateId,
          requestedBackend: candidateId,
          activeBackend: null,
          hardwareAccelerated: null,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: false,
          unsupportedReason: `PixiJS WebGLRenderer init failed: ${err instanceof Error ? err.message : String(err)}`,
        };
        return capabilities;
      }

      renderer = glRenderer;
      canvasEl = glRenderer.canvas;
      applyCanvasCssSize(size.width, size.height);
      if (container) {
        container.replaceChildren(canvasEl);
      }

      contextLostHandler = (ev: Event) => {
        ev.preventDefault();
        contextLost = true;
      };
      canvasEl.addEventListener("webglcontextlost", contextLostHandler);
      listenerCount = 1;

      const gl = glRenderer.gl;
      const debugExt = gl.getExtension("WEBGL_debug_renderer_info");
      const webglVendor = debugExt
        ? String(gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL))
        : String(gl.getParameter(gl.VENDOR));
      const webglRenderer = debugExt
        ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL))
        : String(gl.getParameter(gl.RENDERER));
      const hwAccel = classifyHardwareAcceleration(webglRenderer);

      stage = new pixiMod.Container();
      sceneLayer = new pixiMod.Container();
      baseLayer = new pixiMod.Container();
      highlightLayer = new pixiMod.Container();
      dotLayer = new pixiMod.Container();
      sceneLayer.addChild(baseLayer, highlightLayer, dotLayer);
      stage.addChild(sceneLayer);
      glRenderer.render(stage);

      capabilities = {
        candidateId,
        requestedBackend: candidateId,
        activeBackend: candidateId,
        hardwareAccelerated: hwAccel,
        webglRenderer,
        webglVendor,
        webgpuAdapterInfo: null,
        supported: true,
        unsupportedReason: null,
      };
      return capabilities;
    },

    async render(geometry: ParallelGeometry, state: RenderState): Promise<void> {
      if (disposed || !renderer || !stage) return;
      if (hooks?.delayRenderMs && hooks.delayRenderMs > 0) {
        await delay(hooks.delayRenderMs);
        if (disposed || !renderer || !stage) return;
      }
      if (contextLost) {
        throw new Error(`GPU context lost on ${candidateId}`);
      }

      lastStyle = state.style;
      lastSequenceLabels = state.sequenceLabels;
      renderer.background.color = hexToNumber(state.style.backgroundColor);

      if (geometry.status === "suspended" || curWidth <= 0 || curHeight <= 0) {
        lastGeometry = geometry;
        clearSceneResources();
        renderer.render(stage);
        labelOverlay = syncTrackLabelOverlay(
          hostContainer,
          labelOverlay,
          geometry,
          curWidth,
          curHeight,
          lastSequenceLabels,
        );
        return;
      }

      const nextStyleKey = styleKey(state.style);
      const geometryChanged = geometry !== lastGeometry || nextStyleKey !== lastStyleKey;
      lastGeometry = geometry;

      if (geometryChanged) {
        destroyContainerChildren(dotLayer);
        rebuildBaseLayer(geometry, state.style);
        lastStyleKey = nextStyleKey;
      }

      rebuildHighlightLayer(geometry, state);
      renderer.render(stage);
      labelOverlay = syncTrackLabelOverlay(
        hostContainer,
        labelOverlay,
        geometry,
        curWidth,
        curHeight,
        lastSequenceLabels,
      );
    },

    async pick(cssX: number, cssY: number): Promise<string | null> {
      if (hooks?.delayPickMs && hooks.delayPickMs > 0) {
        await delay(hooks.delayPickMs);
      }
      if (disposed || !lastGeometry || lastGeometry.status !== "ready") {
        return null;
      }
      if (!useCorrective && pixiMod) {
        // Measure native PixiJS GraphicsContext.containsPoint parity behavior on candidate ribbons
        const tol = lastStyle.hitTolerance;
        const ribbons = lastGeometry.ribbons;
        const pt = new pixiMod.Point(cssX, cssY);
        for (let i = ribbons.length - 1; i >= 0; i--) {
          const r = ribbons[i]!;
          const b = r.bounds;
          if (
            cssX < b.x - tol ||
            cssX > b.x + b.width + tol ||
            cssY < b.y - tol ||
            cssY > b.y + b.height + tol
          ) {
            continue;
          }
          let ctx = rawPickContextCache.get(r.blockId);
          if (!ctx) {
            ctx = new pixiMod.GraphicsContext();
            traceRawRibbonCommands(ctx as unknown as PixiNS.Graphics, r.commands);
            ctx.fill({ color: 0xffffff, alpha: 1 });
            rawPickContextCache.set(r.blockId, ctx);
          }
          let pixiHit = false;
          try {
            pixiHit = ctx.containsPoint(pt);
          } catch {
            pixiHit = false;
          }
          const exactInterior = windingNumber(cssX, cssY, r) !== 0;
          if (pixiHit !== exactInterior && !r.dashed && r.displayTreatment !== "subpixel-outline") {
            nativeDiscrepancies++;
          }
          if (exactInterior) {
            if (pixiHit) nativeContainHits++;
            return r.blockId;
          }
          if (distanceToRibbonBoundary(cssX, cssY, r) <= tol) {
            analyticalToleranceFallbackHits++;
            return r.blockId;
          }
        }
        return null;
      }
      return pickRibbonOracle(lastGeometry.ribbons, cssX, cssY, lastStyle.hitTolerance);
    },

    getPickingDiagnostics() {
      return {
        nativeContainHits,
        nativeDiscrepancies,
        analyticalToleranceFallbackHits,
      };
    },

    resize(width: number, height: number, dpr: number): void {
      curWidth = width;
      curHeight = height;
      curDpr = dpr;
      if (disposed || !renderer) return;
      const safeW = Math.max(1, Math.round(width));
      const safeH = Math.max(1, Math.round(height));
      renderer.resize(safeW, safeH, dpr);
      applyCanvasCssSize(width, height);
      if (stage) {
        renderer.render(stage);
      }
      labelOverlay = syncTrackLabelOverlay(
        hostContainer,
        labelOverlay,
        lastGeometry,
        curWidth,
        curHeight,
        lastSequenceLabels,
      );
    },

    simulateContextLoss(): void {
      contextLost = true;
      if (renderer && !isWebGpu) {
        const gl = (renderer as PixiNS.WebGLRenderer<HTMLCanvasElement>).gl;
        const loseExt = gl?.getExtension("WEBGL_lose_context");
        if (loseExt) {
          loseExt.loseContext();
        }
      } else if (isWebGpu && webgpuDevice?.destroy) {
        try {
          webgpuDevice.destroy();
        } catch {
          // Ignore already-destroyed device
        }
      }
      clearSceneResources();
    },

    renderDots(points: DotCloudData, width: number, height: number, dpr: number): void {
      if (disposed || !pixiMod || !renderer || !stage || !dotLayer) return;
      if (width !== curWidth || height !== curHeight || dpr !== curDpr) {
        curWidth = width;
        curHeight = height;
        curDpr = dpr;
        renderer.resize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), dpr);
        applyCanvasCssSize(width, height);
      }
      destroyContainerChildren(baseLayer);
      destroyContainerChildren(highlightLayer);
      destroyContainerChildren(dotLayer);
      trackedGpuBuffers = 0;
      trackedGraphicsObjects = 0;
      estimatedGpuBytes = 0;

      const catCounts = [0, 0, 0];
      for (let i = 0; i < points.count; i++) {
        const c = points.category[i]! % 3;
        catCounts[c]!++;
      }

      const catColors = [
        hexToNumber(DEFAULT_RENDER_STYLE.forwardFill),
        hexToNumber(DEFAULT_RENDER_STYLE.reverseFill),
        hexToNumber(DEFAULT_RENDER_STYLE.unknownFill),
      ];

      const half = 0.75;
      for (let cat = 0; cat < 3; cat++) {
        const count = catCounts[cat]!;
        if (count === 0) continue;
        const positions = new Float32Array(count * 8);
        const uvs = new Float32Array(count * 8);
        uvs.fill(0.5);
        const indices = new Uint32Array(count * 6);
        let vi = 0;
        let ii = 0;
        let vertBase = 0;

        for (let i = 0; i < points.count; i++) {
          if (points.category[i]! % 3 !== cat) continue;
          const px = points.x[i]! * width;
          const py = points.y[i]! * height;
          positions[vi++] = px - half;
          positions[vi++] = py - half;
          positions[vi++] = px + half;
          positions[vi++] = py - half;
          positions[vi++] = px + half;
          positions[vi++] = py + half;
          positions[vi++] = px - half;
          positions[vi++] = py + half;

          indices[ii++] = vertBase;
          indices[ii++] = vertBase + 1;
          indices[ii++] = vertBase + 2;
          indices[ii++] = vertBase;
          indices[ii++] = vertBase + 2;
          indices[ii++] = vertBase + 3;
          vertBase += 4;
        }

        const geom = new pixiMod.MeshGeometry({ positions, uvs, indices });
        const mesh = new pixiMod.Mesh({ geometry: geom, texture: pixiMod.Texture.WHITE });
        mesh.tint = catColors[cat]!;
        mesh.alpha = 0.7;
        dotLayer.addChild(mesh);
        trackedGpuBuffers += 3;
        trackedGraphicsObjects += 1;
        estimatedGpuBytes += positions.byteLength + uvs.byteLength + indices.byteLength;
      }

      renderer.render(stage);
    },

    setTransform(tx: number, ty: number, scale: number): void {
      if (disposed || !renderer || !stage || !sceneLayer) return;
      sceneLayer.position.set(tx, ty);
      sceneLayer.scale.set(scale, scale);
      renderer.render(stage);
    },

    getCapabilities(): RendererCapabilities {
      return capabilities;
    },

    getResourceCounts(): ResourceCounts {
      if (disposed) {
        return {
          canvases: 0,
          listeners: 0,
          observers: 0,
          gpuBuffers: 0,
          textures: 0,
          graphicsObjects: 0,
          estimatedGpuBytes: 0,
          disposed: true,
        };
      }
      return {
        canvases: canvasEl ? 1 : 0,
        listeners: listenerCount,
        observers: 0,
        gpuBuffers: trackedGpuBuffers,
        textures: trackedTextures + (renderer ? 1 : 0),
        graphicsObjects: trackedGraphicsObjects,
        estimatedGpuBytes,
        disposed: false,
      };
    },

    getCanvas(): HTMLCanvasElement | null {
      return disposed ? null : canvasEl;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearSceneResources();
      if (canvasEl && contextLostHandler) {
        canvasEl.removeEventListener("webglcontextlost", contextLostHandler);
      }
      contextLostHandler = null;
      listenerCount = 0;

      if (stage) {
        stage.destroy({ children: true, context: true });
        stage = null;
      }
      sceneLayer = null;
      baseLayer = null;
      highlightLayer = null;
      dotLayer = null;

      if (renderer) {
        try {
          renderer.destroy({ removeView: true });
        } catch {
          // Ignore destroy errors after context loss
        }
        renderer = null;
      }
      if (canvasEl && canvasEl.parentNode) {
        canvasEl.parentNode.removeChild(canvasEl);
      }
      if (labelOverlay && labelOverlay.parentNode) {
        labelOverlay.parentNode.removeChild(labelOverlay);
      }
      labelOverlay = null;
      canvasEl = null;
      hostContainer = null;
      lastGeometry = null;
    },
  };
}
