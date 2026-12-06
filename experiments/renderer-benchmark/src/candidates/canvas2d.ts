import type { GeometryPathCommand, GeometryRibbon, ParallelGeometry } from "@synvista/core";
import { DEFAULT_RENDER_STYLE, pickRibbonOracle } from "../oracle.js";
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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function buildPath2D(commands: readonly GeometryPathCommand[]): Path2D {
  const path = new Path2D();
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

export interface Canvas2DAdapter extends RendererAdapter {
  getLastGeometryPrepMs(): number;
}

export function createCanvas2DAdapter(): Canvas2DAdapter {
  let hostContainer: HTMLElement | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let labelOverlay: HTMLElement | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;
  let contextLost = false;
  let hooks: FailureInjectionHooks | undefined;

  let lastGeometry: ParallelGeometry | null = null;
  let lastRenderState: RenderState | null = null;
  let lastStyle: RenderStyle = DEFAULT_RENDER_STYLE;
  let lastGeometryPrepMs = 0;

  let cachedPaths: Path2D[] = [];
  let pathByBlockId = new Map<string, Path2D>();
  let bboxCache = new Float64Array(0);

  let panTx = 0;
  let panTy = 0;
  let panScale = 1;

  let capabilities: RendererCapabilities = {
    candidateId: "canvas2d",
    requestedBackend: "canvas2d",
    activeBackend: null,
    hardwareAccelerated: null,
    webglRenderer: null,
    webglVendor: null,
    webgpuAdapterInfo: null,
    supported: false,
    unsupportedReason: "Not initialized",
  };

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
    const start = performance.now();
    const ribbons = geometry.ribbons;
    cachedPaths = new Array<Path2D>(ribbons.length);
    pathByBlockId = new Map<string, Path2D>();
    bboxCache = new Float64Array(ribbons.length * 4);

    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i]!;
      const p = buildPath2D(r.commands);
      cachedPaths[i] = p;
      pathByBlockId.set(r.blockId, p);
      const off = i * 4;
      bboxCache[off] = r.bounds.x;
      bboxCache[off + 1] = r.bounds.y;
      bboxCache[off + 2] = r.bounds.x + r.bounds.width;
      bboxCache[off + 3] = r.bounds.y + r.bounds.height;
    }
    lastGeometryPrepMs = performance.now() - start;
  };

  const drawCurrent = (geometry: ParallelGeometry, state: RenderState): void => {
    if (!ctx || !canvasEl || curWidth <= 0 || curHeight <= 0) return;
    const style = state.style;

    ctx.setTransform(curDpr, 0, 0, curDpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(0, 0, curWidth, curHeight);

    if (geometry.status !== "ready") {
      return;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, curWidth, curHeight);
    ctx.clip();

    if (panTx !== 0 || panTy !== 0 || panScale !== 1) {
      ctx.translate(panTx, panTy);
      ctx.scale(panScale, panScale);
    }

    // 1. Sequence tracks
    for (const track of geometry.tracks) {
      const w = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
      if (w <= 0 || track.height <= 0) continue;
      ctx.fillStyle = track.side === "query" ? style.trackQueryFill : style.trackSubjectFill;
      ctx.fillRect(track.x, track.y, w, track.height);
      ctx.strokeStyle = style.trackStroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(track.x, track.y, w, track.height);
    }

    // 2. Ribbons in exact painter order with nonzero fill and opacity = ribbon.opacity (0.6)
    const ribbons = geometry.ribbons;
    for (let i = 0; i < ribbons.length; i++) {
      const ribbon = ribbons[i]!;
      const path = cachedPaths[i]!;
      const fillHex = getRibbonFillHex(ribbon, style);

      ctx.globalAlpha = ribbon.opacity;
      ctx.fillStyle = fillHex;
      ctx.fill(path, "nonzero");

      if (ribbon.dashed) {
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = style.unknownStroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.stroke(path);
        ctx.restore();
      } else if (ribbon.displayTreatment === "subpixel-outline") {
        ctx.save();
        ctx.globalAlpha = Math.min(1, ribbon.opacity + 0.35);
        ctx.strokeStyle = fillHex;
        ctx.lineWidth = Math.max(1, style.subpixelOutlineWidth);
        ctx.stroke(path);
        ctx.restore();
      }
    }

    // 3. Hover and selected highlight overlays (never alter draw order or hit priority)
    ctx.globalAlpha = 1;
    if (state.hoveredBlockId && state.hoveredBlockId !== state.selectedBlockId) {
      const hp = pathByBlockId.get(state.hoveredBlockId);
      if (hp) {
        ctx.strokeStyle = style.hoverStroke;
        ctx.lineWidth = 2;
        ctx.stroke(hp);
      }
    }
    if (state.selectedBlockId) {
      const sp = pathByBlockId.get(state.selectedBlockId);
      if (sp) {
        ctx.strokeStyle = style.selectedStroke;
        ctx.lineWidth = 2.5;
        ctx.stroke(sp);
      }
    }

    ctx.restore();
  };

  return {
    candidateId: "canvas2d",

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
      panTx = 0;
      panTy = 0;
      panScale = 1;

      if (hooks?.failInit) {
        capabilities = {
          candidateId: "canvas2d",
          requestedBackend: "canvas2d",
          activeBackend: null,
          hardwareAccelerated: null,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: false,
          unsupportedReason: "Injected init failure on canvas2d",
        };
        throw new Error(capabilities.unsupportedReason!);
      }

      const doc =
        container?.ownerDocument ??
        (typeof globalThis.document !== "undefined" ? globalThis.document : null);
      if (!doc || typeof doc.createElement !== "function") {
        capabilities = {
          candidateId: "canvas2d",
          requestedBackend: "canvas2d",
          activeBackend: null,
          hardwareAccelerated: null,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: false,
          unsupportedReason: "DOM document unavailable for Canvas 2D initialization",
        };
        return capabilities;
      }

      const canvas = doc.createElement("canvas") as HTMLCanvasElement;
      const context = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
      if (!context) {
        capabilities = {
          candidateId: "canvas2d",
          requestedBackend: "canvas2d",
          activeBackend: null,
          hardwareAccelerated: null,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: false,
          unsupportedReason: "CanvasRenderingContext2D unavailable",
        };
        return capabilities;
      }

      canvasEl = canvas;
      ctx = context;
      applyBackingSize(curWidth, curHeight, curDpr);
      if (container) {
        container.replaceChildren(canvasEl);
      }

      capabilities = {
        candidateId: "canvas2d",
        requestedBackend: "canvas2d",
        activeBackend: "canvas2d",
        hardwareAccelerated: null,
        webglRenderer: null,
        webglVendor: null,
        webgpuAdapterInfo: null,
        supported: true,
        unsupportedReason: null,
      };
      return capabilities;
    },

    async render(geometry: ParallelGeometry, state: RenderState): Promise<void> {
      if (disposed || !ctx) return;
      if (hooks?.delayRenderMs && hooks.delayRenderMs > 0) {
        await delay(hooks.delayRenderMs);
        if (disposed || !ctx) return;
      }
      if (contextLost) {
        throw new Error("Canvas 2D context lost");
      }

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

    async pick(cssX: number, cssY: number): Promise<string | null> {
      if (hooks?.delayPickMs && hooks.delayPickMs > 0) {
        await delay(hooks.delayPickMs);
      }
      if (disposed || !lastGeometry || lastGeometry.status !== "ready") {
        return null;
      }
      const tol = lastStyle.hitTolerance;
      const ribbons = lastGeometry.ribbons;

      // Spatial bounding-box shortlist (reverse draw order) -> exact S3 oracle test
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
      return pickRibbonOracle(shortlist, cssX, cssY, tol);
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

    simulateContextLoss(): void {
      contextLost = true;
    },

    renderDots(points: DotCloudData, width: number, height: number, dpr: number): void {
      if (disposed || !ctx || !canvasEl) return;
      if (width !== curWidth || height !== curHeight || dpr !== curDpr) {
        curWidth = width;
        curHeight = height;
        curDpr = dpr;
        applyBackingSize(width, height, dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = DEFAULT_RENDER_STYLE.backgroundColor;
      ctx.fillRect(0, 0, width, height);

      const colors = [
        DEFAULT_RENDER_STYLE.forwardFill,
        DEFAULT_RENDER_STYLE.reverseFill,
        DEFAULT_RENDER_STYLE.unknownFill,
      ];
      ctx.globalAlpha = 0.7;
      for (let cat = 0; cat < 3; cat++) {
        ctx.fillStyle = colors[cat]!;
        for (let i = 0; i < points.count; i++) {
          if (points.category[i]! % 3 !== cat) continue;
          const x = points.x[i]! * width;
          const y = points.y[i]! * height;
          ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
        }
      }
      ctx.globalAlpha = 1;
    },

    setTransform(tx: number, ty: number, scale: number): void {
      panTx = tx;
      panTy = ty;
      panScale = scale;
      if (disposed || !lastGeometry || !lastRenderState) return;
      drawCurrent(lastGeometry, lastRenderState);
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
        listeners: 0,
        observers: 0,
        gpuBuffers: 0,
        textures: 0,
        graphicsObjects: cachedPaths.length,
        estimatedGpuBytes: 0,
        disposed: false,
      };
    },

    getCanvas(): HTMLCanvasElement | null {
      return disposed ? null : canvasEl;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      cachedPaths = [];
      pathByBlockId.clear();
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
