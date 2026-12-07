import type { GeometryPathCommand, GeometryRibbon, ParallelGeometry } from "@synvista/core";
import { pickRibbon } from "../geometry-math.js";
import type {
  InternalResourceCounts,
  RenderFrameState,
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
} from "../renderer-types.js";
import { syncTrackLabelOverlay } from "../track-labels.js";
import {
  DEFAULT_CHART_COLORS,
  DEFAULT_HIT_TOLERANCE,
  DEFAULT_CHART_OPACITY,
  DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  type ResolvedChartStyle,
} from "../validation.js";

const FALLBACK_STYLE: ResolvedChartStyle = {
  colors: DEFAULT_CHART_COLORS,
  opacity: DEFAULT_CHART_OPACITY,
  hitTolerance: DEFAULT_HIT_TOLERANCE,
  subpixelOutlineWidth: DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
};

function getRibbonFillHex(ribbon: GeometryRibbon, style: ResolvedChartStyle): string {
  switch (ribbon.orientation) {
    case "forward":
      return style.colors.forwardFill;
    case "reverse":
      return style.colors.reverseFill;
    default:
      return style.colors.unknownFill;
  }
}

function buildPath2D(commands: readonly GeometryPathCommand[]): Path2D | null {
  if (typeof globalThis.Path2D === "undefined") return null;
  const path = new globalThis.Path2D();
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        path.moveTo(cmd.x, cmd.y);
        break;
      case "L":
        path.lineTo(cmd.x, cmd.y);
        break;
      case "C":
        path.bezierCurveTo(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.x, cmd.y);
        break;
      case "Z":
        path.closePath();
        break;
    }
  }
  return path;
}

function traceCommandsOnContext(
  ctx: CanvasRenderingContext2D,
  commands: readonly GeometryPathCommand[],
): void {
  ctx.beginPath();
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        ctx.moveTo(cmd.x, cmd.y);
        break;
      case "L":
        ctx.lineTo(cmd.x, cmd.y);
        break;
      case "C":
        ctx.bezierCurveTo(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.x, cmd.y);
        break;
      case "Z":
        ctx.closePath();
        break;
    }
  }
}

export function createCanvas2DAdapter(): RendererAdapter {
  let hostContainer: HTMLElement | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let labelOverlay: HTMLElement | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;

  let lastGeometry: ParallelGeometry | null = null;
  let lastRenderState: RenderFrameState | null = null;
  let lastStyle: ResolvedChartStyle = FALLBACK_STYLE;

  let cachedPaths: Array<Path2D | null> = [];
  let pathByBlockId = new Map<string, Path2D | null>();
  let ribbonByBlockId = new Map<string, GeometryRibbon>();
  let bboxCache = new Float64Array(0);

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

  const rebuildPathCache = (geometry: ParallelGeometry): void => {
    const ribbons = geometry.ribbons;
    cachedPaths = new Array<Path2D | null>(ribbons.length);
    pathByBlockId = new Map<string, Path2D | null>();
    ribbonByBlockId = new Map<string, GeometryRibbon>();
    bboxCache = new Float64Array(ribbons.length * 4);

    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i]!;
      const p = buildPath2D(r.commands);
      cachedPaths[i] = p;
      pathByBlockId.set(r.blockId, p);
      ribbonByBlockId.set(r.blockId, r);
      const off = i * 4;
      bboxCache[off] = r.bounds.x;
      bboxCache[off + 1] = r.bounds.y;
      bboxCache[off + 2] = r.bounds.x + r.bounds.width;
      bboxCache[off + 3] = r.bounds.y + r.bounds.height;
    }
  };

  const fillRibbonPath = (path: Path2D | null, ribbon: GeometryRibbon): void => {
    if (!ctx) return;
    if (path) {
      ctx.fill(path, "nonzero");
    } else {
      traceCommandsOnContext(ctx, ribbon.commands);
      ctx.fill("nonzero");
    }
  };

  const strokeRibbonPath = (path: Path2D | null, ribbon: GeometryRibbon): void => {
    if (!ctx) return;
    if (path) {
      ctx.stroke(path);
    } else {
      traceCommandsOnContext(ctx, ribbon.commands);
      ctx.stroke();
    }
  };

  const drawCurrent = (geometry: ParallelGeometry, state: RenderFrameState): void => {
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

    // 1. Sequence tracks
    for (const track of geometry.tracks) {
      const w = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
      if (w <= 0 || track.height <= 0) continue;
      ctx.fillStyle =
        track.side === "query" ? style.colors.trackQueryFill : style.colors.trackSubjectFill;
      ctx.fillRect(track.x, track.y, w, track.height);
      ctx.strokeStyle = style.colors.trackStroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(track.x, track.y, w, track.height);
    }

    // 2. Ribbons in supplied drawing order with nonzero winding and configured opacity
    const ribbons = geometry.ribbons;
    for (let i = 0; i < ribbons.length; i++) {
      const ribbon = ribbons[i]!;
      const path = cachedPaths[i] ?? null;
      const fillHex = getRibbonFillHex(ribbon, style);

      ctx.globalAlpha = ribbon.opacity;
      ctx.fillStyle = fillHex;
      fillRibbonPath(path, ribbon);

      if (ribbon.dashed) {
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = style.colors.unknownStroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        strokeRibbonPath(path, ribbon);
        ctx.restore();
      } else if (ribbon.displayTreatment === "subpixel-outline") {
        ctx.save();
        ctx.globalAlpha = Math.min(1, ribbon.opacity + 0.35);
        ctx.strokeStyle = fillHex;
        ctx.lineWidth = Math.max(1, style.subpixelOutlineWidth);
        strokeRibbonPath(path, ribbon);
        ctx.restore();
      }
    }

    // 3. Hover and selection highlight overlays (never alter draw order or hit priority)
    ctx.globalAlpha = 1;
    if (state.hoveredBlockId && state.hoveredBlockId !== state.selectedBlockId) {
      const hr = ribbonByBlockId.get(state.hoveredBlockId);
      if (hr) {
        ctx.strokeStyle = style.colors.hoverStroke;
        ctx.lineWidth = 2;
        strokeRibbonPath(pathByBlockId.get(state.hoveredBlockId) ?? null, hr);
      }
    }
    if (state.selectedBlockId) {
      const sr = ribbonByBlockId.get(state.selectedBlockId);
      if (sr) {
        ctx.strokeStyle = style.colors.selectedStroke;
        ctx.lineWidth = 2.5;
        strokeRibbonPath(pathByBlockId.get(state.selectedBlockId) ?? null, sr);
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
      hostContainer = host;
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

    async render(geometry: ParallelGeometry, state: RenderFrameState): Promise<void> {
      if (disposed || !ctx) return;
      lastStyle = state.style;
      lastRenderState = state;
      if (geometry !== lastGeometry) {
        lastGeometry = geometry;
        rebuildPathCache(geometry);
      }
      drawCurrent(geometry, state);
      labelOverlay = syncTrackLabelOverlay(
        hostContainer,
        labelOverlay,
        geometry,
        curWidth,
        curHeight,
        state.sequenceLabels,
      );
    },

    resize(width: number, height: number, dpr: number): void {
      curWidth = width;
      curHeight = height;
      curDpr = dpr;
      if (disposed || !canvasEl) return;
      applyBackingSize(width, height, dpr);
      if (lastGeometry && lastRenderState && width > 0 && height > 0) {
        drawCurrent(lastGeometry, lastRenderState);
      }
      labelOverlay = syncTrackLabelOverlay(
        hostContainer,
        labelOverlay,
        lastGeometry,
        curWidth,
        curHeight,
        lastRenderState?.sequenceLabels,
      );
    },

    async pick(cssX: number, cssY: number): Promise<string | null> {
      if (disposed || !lastGeometry || lastGeometry.status !== "ready") {
        return null;
      }
      const tol = lastStyle.hitTolerance;
      const ribbons = lastGeometry.ribbons;
      const shortlist: GeometryRibbon[] = [];
      for (let i = 0; i < ribbons.length; i++) {
        const off = i * 4;
        if (
          cssX >= bboxCache[off]! - tol &&
          cssX <= bboxCache[off + 2]! + tol &&
          cssY >= bboxCache[off + 1]! - tol &&
          cssY <= bboxCache[off + 3]! + tol
        ) {
          shortlist.push(ribbons[i]!);
        }
      }
      if (shortlist.length === 0) return null;
      return pickRibbon(shortlist, cssX, cssY, tol);
    },

    getCanvas(): HTMLCanvasElement | null {
      return disposed ? null : canvasEl;
    },

    getResourceCounts(): InternalResourceCounts {
      if (disposed) {
        return { canvases: 0, listeners: 0, gpuBuffers: 0, disposed: true };
      }
      return { canvases: canvasEl ? 1 : 0, listeners: 0, gpuBuffers: 0, disposed: false };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      cachedPaths = [];
      pathByBlockId.clear();
      ribbonByBlockId.clear();
      bboxCache = new Float64Array(0);
      lastGeometry = null;
      lastRenderState = null;
      ctx = null;
      if (labelOverlay && labelOverlay.parentNode) {
        labelOverlay.parentNode.removeChild(labelOverlay);
      }
      labelOverlay = null;
      if (canvasEl) {
        canvasEl.width = 0;
        canvasEl.height = 0;
        if (canvasEl.parentNode) {
          canvasEl.parentNode.removeChild(canvasEl);
        }
      }
      canvasEl = null;
      hostContainer = null;
    },
  };
}
