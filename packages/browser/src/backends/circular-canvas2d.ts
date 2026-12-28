import {
  pointOnCircle,
  type CircularChord,
  type CircularGeometry,
  type CircularPoint,
} from "@axonflux/synvista-core";
import type {
  RenderFrameState,
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
} from "../renderer-types.js";
import { getOrientationFillHex } from "../validation.js";

const HALF_PI = Math.PI / 2;

interface CircularCanvasPathTarget {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean,
  ): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
}

/**
 * Traces the exact circular chord boundary (`M -> Arc -> Q -> Arc -> Q -> Z`)
 * onto a Canvas 2D path or `Path2D`. Using exact arcs & quadratic Beziers under
 * `nonzero` winding fills both lobes of twisted reverse chords in a single composite pass.
 */
function traceCircularChord(
  target: CircularCanvasPathTarget,
  chord: CircularChord,
  center: CircularPoint,
): void {
  const r = chord.radius;
  const sa0 = chord.source.startAngle;
  const sa1 = chord.source.endAngle;
  const ta0 = chord.target.startAngle;
  const ta1 = chord.target.endAngle;

  const A0 = pointOnCircle(center, r, sa0);
  const B0 = pointOnCircle(center, r, ta0);

  target.moveTo(A0.x, A0.y);
  target.arc(center.x, center.y, r, sa0 - HALF_PI, sa1 - HALF_PI, false);
  target.quadraticCurveTo(center.x, center.y, B0.x, B0.y);
  target.arc(center.x, center.y, r, ta0 - HALF_PI, ta1 - HALF_PI, chord.target.anticlockwise);
  target.quadraticCurveTo(center.x, center.y, A0.x, A0.y);
  target.closePath();
}

function buildChordPath2D(chord: CircularChord, center: CircularPoint): Path2D | null {
  if (typeof globalThis.Path2D === "undefined") return null;
  const path = new globalThis.Path2D();
  traceCircularChord(path, chord, center);
  return path;
}

export function createCircularCanvas2DAdapter(): RendererAdapter<
  CircularGeometry,
  RenderFrameState
> {
  let canvasEl: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;

  let lastGeometry: CircularGeometry | null = null;
  let cachedPaths: Array<Path2D | null> = [];
  let pathByBlockId = new Map<string, Path2D | null>();
  let chordByBlockId = new Map<string, CircularChord>();

  const applyBackingSize = (width: number, height: number, dpr: number): void => {
    if (!canvasEl) return;
    const cssW = Math.max(0, width);
    const cssH = Math.max(0, height);
    canvasEl.style.width = `${cssW}px`;
    canvasEl.style.height = `${cssH}px`;
    canvasEl.style.display = cssW <= 0 || cssH <= 0 ? "none" : "block";
    canvasEl.width = cssW > 0 ? Math.max(1, Math.round(cssW * dpr)) : 0;
    canvasEl.height = cssH > 0 ? Math.max(1, Math.round(cssH * dpr)) : 0;
  };

  const rebuildPathCache = (geometry: CircularGeometry): void => {
    const chords = geometry.chords;
    cachedPaths = new Array<Path2D | null>(chords.length);
    pathByBlockId = new Map<string, Path2D | null>();
    chordByBlockId = new Map<string, CircularChord>();

    for (let i = 0; i < chords.length; i++) {
      const c = chords[i]!;
      const p = buildChordPath2D(c, geometry.center);
      cachedPaths[i] = p;
      pathByBlockId.set(c.blockId, p);
      chordByBlockId.set(c.blockId, c);
    }
  };

  const fillChordPath = (
    path: Path2D | null,
    chord: CircularChord,
    center: CircularPoint,
  ): void => {
    if (!ctx) return;
    if (path) {
      ctx.fill(path, "nonzero");
    } else {
      ctx.beginPath();
      traceCircularChord(ctx, chord, center);
      ctx.fill("nonzero");
    }
  };

  const strokeChordPath = (
    path: Path2D | null,
    chord: CircularChord,
    center: CircularPoint,
  ): void => {
    if (!ctx) return;
    if (path) {
      ctx.stroke(path);
    } else {
      ctx.beginPath();
      traceCircularChord(ctx, chord, center);
      ctx.stroke();
    }
  };

  const drawCurrent = (geometry: CircularGeometry, state: RenderFrameState): void => {
    if (!ctx || !canvasEl || curWidth <= 0 || curHeight <= 0) return;
    const style = state.style;

    ctx.setTransform(curDpr, 0, 0, curDpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = style.colors.backgroundColor;
    ctx.fillRect(0, 0, curWidth, curHeight);

    if (geometry.status !== "ready") {
      return;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, curWidth, curHeight);
    ctx.clip();

    // 1. Chords in drawing order with nonzero winding fill
    const chords = geometry.chords;
    for (let i = 0; i < chords.length; i++) {
      const chord = chords[i]!;
      const path = cachedPaths[i] ?? null;
      const isSelected = chord.blockId === state.selectedBlockId;
      const isHovered = !isSelected && chord.blockId === state.hoveredBlockId;
      const fillHex =
        isSelected && style.colors.selectedFill
          ? style.colors.selectedFill
          : isHovered && style.colors.hoverFill
            ? style.colors.hoverFill
            : getOrientationFillHex(chord.orientation, style);

      ctx.globalAlpha = chord.opacity;
      ctx.fillStyle = fillHex;
      fillChordPath(path, chord, geometry.center);

      if (chord.dashed) {
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = style.colors.unknownStroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        strokeChordPath(path, chord, geometry.center);
        ctx.restore();
      } else if (chord.displayTreatment === "subpixel-outline") {
        ctx.save();
        ctx.globalAlpha = Math.min(1, chord.opacity + 0.35);
        ctx.strokeStyle = fillHex;
        ctx.lineWidth = Math.max(1, style.subpixelOutlineWidth);
        strokeChordPath(path, chord, geometry.center);
        ctx.restore();
      }
    }

    // 2. Hover & selection stroke overlays
    ctx.globalAlpha = 1;
    if (state.hoveredBlockId && state.hoveredBlockId !== state.selectedBlockId) {
      const hc = chordByBlockId.get(state.hoveredBlockId);
      if (hc && (!style.colors.hoverFill || style.colors.hoverStroke !== style.colors.hoverFill)) {
        ctx.strokeStyle = style.colors.hoverStroke;
        ctx.lineWidth = 2;
        strokeChordPath(pathByBlockId.get(state.hoveredBlockId) ?? null, hc, geometry.center);
      }
    }
    if (state.selectedBlockId) {
      const sc = chordByBlockId.get(state.selectedBlockId);
      if (
        sc &&
        (!style.colors.selectedFill || style.colors.selectedStroke !== style.colors.selectedFill)
      ) {
        ctx.strokeStyle = style.colors.selectedStroke;
        ctx.lineWidth = 2.5;
        strokeChordPath(pathByBlockId.get(state.selectedBlockId) ?? null, sc, geometry.center);
      }
    }

    // 3. Sequence arcs & radial tick marks drawn on top
    const { x: cx, y: cy } = geometry.center;
    for (const arc of geometry.arcs) {
      let a0 = arc.startAngle;
      let a1 = arc.endAngle;
      if (arc.subpixel && arc.outerRadius > 0) {
        const minSpan = Math.max(1, style.subpixelOutlineWidth) / arc.outerRadius;
        if (a1 - a0 < minSpan) {
          const mid = 0.5 * (a0 + a1);
          a0 = mid - 0.5 * minSpan;
          a1 = mid + 0.5 * minSpan;
        }
      }

      ctx.globalAlpha = style.trackOpacity;
      ctx.fillStyle =
        arc.side === "query" ? style.colors.trackQueryFill : style.colors.trackSubjectFill;
      ctx.beginPath();
      ctx.arc(cx, cy, arc.outerRadius, a0 - HALF_PI, a1 - HALF_PI, false);
      ctx.arc(cx, cy, arc.innerRadius, a1 - HALF_PI, a0 - HALF_PI, true);
      ctx.closePath();
      ctx.fill();

      if (style.trackStrokeWidth > 0) {
        ctx.strokeStyle = style.colors.trackStroke;
        ctx.lineWidth = style.trackStrokeWidth;
        ctx.stroke();
      }

      if (arc.ticks.length > 0) {
        ctx.beginPath();
        for (const tick of arc.ticks) {
          ctx.moveTo(tick.innerPoint.x, tick.innerPoint.y);
          ctx.lineTo(tick.outerPoint.x, tick.outerPoint.y);
        }
        ctx.strokeStyle = style.colors.trackStroke;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    ctx.restore();
  };

  return {
    backendId: "canvas2d",

    async init(
      host: HTMLElement,
      size: { readonly width: number; readonly height: number },
      dpr: number,
      _callbacks: RendererCallbacks,
    ): Promise<RendererInitResult> {
      curWidth = size.width;
      curHeight = size.height;
      curDpr = dpr;
      disposed = false;

      const doc = host.ownerDocument;
      if (!doc || typeof doc.createElement !== "function") {
        return {
          supported: false,
          activeBackend: null,
          reason: "DOM document unavailable for Canvas 2D initialization.",
        };
      }

      const canvas = doc.createElement("canvas") as HTMLCanvasElement;
      const context = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
      if (!context) {
        return {
          supported: false,
          activeBackend: null,
          reason: "CanvasRenderingContext2D unavailable.",
        };
      }

      canvasEl = canvas;
      ctx = context;
      applyBackingSize(curWidth, curHeight, curDpr);
      host.replaceChildren(canvasEl);

      return {
        supported: true,
        activeBackend: "canvas2d",
        reason: null,
      };
    },

    async render(geometry: CircularGeometry, state: RenderFrameState): Promise<void> {
      if (disposed || !ctx) return;
      if (geometry !== lastGeometry) {
        lastGeometry = geometry;
        rebuildPathCache(geometry);
      }
      drawCurrent(geometry, state);
    },

    resize(width: number, height: number, dpr: number): void {
      curWidth = width;
      curHeight = height;
      curDpr = dpr;
      if (disposed || !canvasEl) return;
      applyBackingSize(width, height, dpr);
    },

    getCanvas(): HTMLCanvasElement | null {
      return disposed ? null : canvasEl;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      cachedPaths = [];
      pathByBlockId.clear();
      chordByBlockId.clear();
      lastGeometry = null;
      ctx = null;
      if (canvasEl) {
        canvasEl.width = 0;
        canvasEl.height = 0;
        if (canvasEl.parentNode) {
          canvasEl.parentNode.removeChild(canvasEl);
        }
      }
      canvasEl = null;
    },
  };
}
