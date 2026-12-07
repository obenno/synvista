import type { GeometryRibbon, ParallelGeometry } from "@synvista/core";
import {
  decomposeRibbonToPolygons,
  pickRibbon,
  type Point2D,
  type RibbonLobeDecomposition,
} from "../geometry-math.js";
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
  DEFAULT_CHART_OPACITY,
  DEFAULT_HIT_TOLERANCE,
  DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  hexToNumber,
  type ResolvedChartStyle,
} from "../validation.js";

/**
 * Minimal internal runtime surface of `pixi.js@8.23.0` so `@synvista/browser`
 * never leaks third-party WebGPU/PixiJS types into public declarations and stays
 * strictly lazy-loaded on browser chart creation.
 */
interface PixiContainerLike {
  addChild(...children: unknown[]): void;
  removeChildren(): Array<{ destroy(options?: Record<string, unknown>): void }>;
  destroy(options?: Record<string, unknown>): void;
}

interface PixiGraphicsLike {
  rect(x: number, y: number, w: number, h: number): PixiGraphicsLike;
  moveTo(x: number, y: number): PixiGraphicsLike;
  lineTo(x: number, y: number): PixiGraphicsLike;
  fill(style: { color: number; alpha: number }): PixiGraphicsLike;
  stroke(style: { color: number; width: number; alpha: number }): PixiGraphicsLike;
  destroy(options?: Record<string, unknown>): void;
}

interface PixiMeshGeometryLike {
  destroy(destroyBuffers?: boolean): void;
}

interface PixiMeshLike {
  position: { set(x: number, y: number): void };
  tint: number;
  alpha: number;
  destroy(options?: Record<string, unknown>): void;
}

interface PixiWebGLRendererLike {
  canvas: HTMLCanvasElement;
  background: { color: number };
  init(options: Record<string, unknown>): Promise<void>;
  render(stage: PixiContainerLike): void;
  resize(width: number, height: number, resolution?: number): void;
  destroy(options?: Record<string, unknown>): void;
}

interface PixiModuleLike {
  WebGLRenderer: new () => PixiWebGLRendererLike;
  Container: new () => PixiContainerLike;
  Graphics: new () => PixiGraphicsLike;
  MeshGeometry: new (opts: {
    positions: Float32Array;
    uvs: Float32Array;
    indices: Uint32Array;
  }) => PixiMeshGeometryLike;
  Mesh: new (opts: { geometry: PixiMeshGeometryLike; texture: unknown }) => PixiMeshLike;
  Texture: { WHITE: unknown };
}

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

function styleSignature(style: ResolvedChartStyle): string {
  const c = style.colors;
  return [
    c.forwardFill,
    c.reverseFill,
    c.unknownFill,
    c.unknownStroke,
    c.trackQueryFill,
    c.trackSubjectFill,
    c.trackStroke,
    c.backgroundColor,
    style.opacity,
    style.subpixelOutlineWidth,
  ].join("|");
}

function drawDashedPolyline(
  g: PixiGraphicsLike,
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

function drawSolidPolyline(g: PixiGraphicsLike, pts: readonly Point2D[]): void {
  if (pts.length < 2) return;
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) {
    g.lineTo(pts[i]!.x, pts[i]!.y);
  }
}

async function loadPixiModule(): Promise<PixiModuleLike> {
  // Literal dynamic import allows Vite/Rollup to bundle pixi.js as a lazy chunk
  // while keeping bare Node ESM import of @synvista/browser free of PixiJS side effects.
  const mod = (await import("pixi.js")) as unknown as PixiModuleLike;
  return mod;
}

export function createPixiWebGLAdapter(): RendererAdapter {
  let pixi: PixiModuleLike | null = null;
  let renderer: PixiWebGLRendererLike | null = null;
  let stage: PixiContainerLike | null = null;
  let baseLayer: PixiContainerLike | null = null;
  let highlightLayer: PixiContainerLike | null = null;
  let hostContainer: HTMLElement | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let labelOverlay: HTMLElement | null = null;
  let contextLostHandler: ((ev: Event) => void) | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;
  let contextLost = false;

  let lastGeometry: ParallelGeometry | null = null;
  let lastStyleSig: string | null = null;
  let lastStyle: ResolvedChartStyle = FALLBACK_STYLE;
  let lastSequenceLabels: Readonly<Record<string, string>> | undefined;

  let cachedDecompositions = new Map<string, RibbonLobeDecomposition>();
  let ribbonById = new Map<string, GeometryRibbon>();
  let bboxCache = new Float64Array(0);
  // Explicitly track every MeshGeometry so GPU vertex/index buffers are destroyed via destroy(true).
  let trackedGeometries: PixiMeshGeometryLike[] = [];
  let listenerCount = 0;

  const destroyContainerChildren = (container: PixiContainerLike | null): void => {
    if (!container) return;
    const children = container.removeChildren();
    for (const child of children) {
      child.destroy({ children: true, context: true });
    }
  };

  const destroyTrackedGeometries = (): void => {
    for (const geom of trackedGeometries) {
      try {
        geom.destroy(true);
      } catch {
        // Ignore already-destroyed geometries after context loss
      }
    }
    trackedGeometries = [];
  };

  const clearSceneResources = (): void => {
    destroyContainerChildren(baseLayer);
    destroyContainerChildren(highlightLayer);
    destroyTrackedGeometries();
    cachedDecompositions.clear();
    ribbonById.clear();
    bboxCache = new Float64Array(0);
    lastStyleSig = null;
  };

  const applyCanvasCssSize = (width: number, height: number): void => {
    if (!canvasEl) return;
    canvasEl.style.width = `${Math.max(0, width)}px`;
    canvasEl.style.height = `${Math.max(0, height)}px`;
    canvasEl.style.display = width <= 0 || height <= 0 ? "none" : "block";
  };

  const rebuildBaseLayer = (geometry: ParallelGeometry, style: ResolvedChartStyle): void => {
    if (!pixi || !baseLayer) return;
    destroyContainerChildren(baseLayer);
    destroyTrackedGeometries();
    cachedDecompositions.clear();
    ribbonById.clear();

    const ribbons = geometry.ribbons;
    bboxCache = new Float64Array(ribbons.length * 4);
    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i]!;
      ribbonById.set(r.blockId, r);
      const off = i * 4;
      bboxCache[off] = r.bounds.x;
      bboxCache[off + 1] = r.bounds.y;
      bboxCache[off + 2] = r.bounds.x + r.bounds.width;
      bboxCache[off + 3] = r.bounds.y + r.bounds.height;
    }

    // 1. Sequence tracks
    const trackGraphics = new pixi.Graphics();
    const qFill = hexToNumber(style.colors.trackQueryFill);
    const sFill = hexToNumber(style.colors.trackSubjectFill);
    const tStroke = hexToNumber(style.colors.trackStroke);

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

    // 2. Corrective winding-aware lobe meshes in painter order, flushing around dashed/subpixel outlines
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
    const unkStrokeColor = hexToNumber(style.colors.unknownStroke);

    const flushPendingBatches = (): void => {
      if (!pixi || !baseLayer) return;
      for (const batch of pendingBatches) {
        if (batch.indices.length === 0) continue;
        const positions = new Float32Array(batch.positions);
        const uvs = new Float32Array(positions.length);
        uvs.fill(0.5);
        const indices = new Uint32Array(batch.indices);
        const meshGeom = new pixi.MeshGeometry({ positions, uvs, indices });
        trackedGeometries.push(meshGeom);
        const mesh = new pixi.Mesh({
          geometry: meshGeom,
          texture: pixi.Texture.WHITE,
        });
        mesh.position.set(batch.originX, batch.originY);
        mesh.tint = batch.colorNum;
        mesh.alpha = batch.alpha;
        baseLayer.addChild(mesh);
      }
      pendingBatches = [];
      currentBatch = null;
    };

    for (const ribbon of ribbons) {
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
        flushPendingBatches();
        const inlineOutline = new pixi.Graphics();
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
      }
    }

    flushPendingBatches();
  };

  const rebuildHighlightLayer = (state: RenderFrameState): void => {
    if (!pixi || !highlightLayer) return;
    destroyContainerChildren(highlightLayer);
    if (!state.hoveredBlockId && !state.selectedBlockId) return;

    const g = new pixi.Graphics();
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
      drawHighlightFor(state.hoveredBlockId, state.style.colors.hoverStroke, 2);
    }
    if (state.selectedBlockId) {
      drawHighlightFor(state.selectedBlockId, state.style.colors.selectedStroke, 2.5);
    }

    highlightLayer.addChild(g);
  };

  return {
    backendId: "pixi-webgl",

    async init(
      host: HTMLElement,
      size: { readonly width: number; readonly height: number },
      dpr: number,
      callbacks: RendererCallbacks,
    ): Promise<RendererInitResult> {
      curWidth = size.width;
      curHeight = size.height;
      curDpr = dpr;
      hostContainer = host;
      disposed = false;
      contextLost = false;

      if (typeof globalThis.document === "undefined") {
        return {
          supported: false,
          activeBackend: null,
          reason: "Browser document unavailable for PixiJS WebGL initialization.",
        };
      }

      const initW = Math.max(1, Math.round(size.width));
      const initH = Math.max(1, Math.round(size.height));

      let loaded: PixiModuleLike;
      try {
        loaded = await loadPixiModule();
      } catch (err) {
        return {
          supported: false,
          activeBackend: null,
          reason: `Failed to load pixi.js: ${err instanceof Error ? err.message : String(err)}`,
        };
      }

      if (disposed) {
        return { supported: false, activeBackend: null, reason: "Adapter disposed during init." };
      }

      const glRenderer = new loaded.WebGLRenderer();
      try {
        await glRenderer.init({
          width: initW,
          height: initH,
          resolution: dpr,
          autoDensity: true,
          antialias: true,
          preserveDrawingBuffer: true,
          backgroundColor: DEFAULT_CHART_COLORS.backgroundColor,
        });
      } catch (err) {
        try {
          glRenderer.destroy({ removeView: true });
        } catch {
          // Ignore cleanup errors on failed init
        }
        return {
          supported: false,
          activeBackend: null,
          reason: `PixiJS WebGLRenderer init failed: ${err instanceof Error ? err.message : String(err)}`,
        };
      }

      if (disposed) {
        try {
          glRenderer.destroy({ removeView: true });
        } catch {
          // Ignore cleanup errors
        }
        return { supported: false, activeBackend: null, reason: "Adapter disposed during init." };
      }

      pixi = loaded;
      renderer = glRenderer;
      canvasEl = glRenderer.canvas;
      applyCanvasCssSize(size.width, size.height);
      host.replaceChildren(canvasEl);

      contextLostHandler = (ev: Event): void => {
        ev.preventDefault();
        if (contextLost || disposed) return;
        contextLost = true;
        clearSceneResources();
        callbacks.onContextLost("WebGL context lost (webglcontextlost event).");
      };
      canvasEl.addEventListener("webglcontextlost", contextLostHandler);
      listenerCount = 1;

      stage = new pixi.Container();
      baseLayer = new pixi.Container();
      highlightLayer = new pixi.Container();
      stage.addChild(baseLayer, highlightLayer);
      glRenderer.render(stage);

      return {
        supported: true,
        activeBackend: "pixi-webgl",
        reason: null,
      };
    },

    async render(geometry: ParallelGeometry, state: RenderFrameState): Promise<void> {
      if (disposed || !renderer || !stage) return;
      if (contextLost) {
        throw new Error("WebGL context lost on pixi-webgl backend.");
      }

      lastStyle = state.style;
      lastSequenceLabels = state.sequenceLabels;
      renderer.background.color = hexToNumber(state.style.colors.backgroundColor);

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

      const nextStyleSig = styleSignature(state.style);
      const geometryChanged = geometry !== lastGeometry || nextStyleSig !== lastStyleSig;
      lastGeometry = geometry;

      if (geometryChanged) {
        rebuildBaseLayer(geometry, state.style);
        lastStyleSig = nextStyleSig;
      }

      rebuildHighlightLayer(state);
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

    resize(width: number, height: number, dpr: number): void {
      curWidth = width;
      curHeight = height;
      curDpr = dpr;
      if (disposed || !renderer || contextLost) return;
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

    async pick(cssX: number, cssY: number): Promise<string | null> {
      if (disposed || contextLost || !lastGeometry || lastGeometry.status !== "ready") {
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
      return {
        canvases: canvasEl ? 1 : 0,
        listeners: listenerCount,
        gpuBuffers: trackedGeometries.length * 3,
        disposed: false,
      };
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
        try {
          stage.destroy({ children: true, context: true });
        } catch {
          // Ignore destroy errors after context loss
        }
        stage = null;
      }
      baseLayer = null;
      highlightLayer = null;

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
