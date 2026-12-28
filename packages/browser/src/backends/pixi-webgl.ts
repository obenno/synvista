import type { GeometryRibbon, ParallelGeometry } from "@axonflux/synvista-core";
import {
  decomposeRibbonToPolygons,
  type Point2D,
  type RibbonLobeDecomposition,
} from "../geometry-math.js";
import type {
  RenderFrameState,
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
} from "../renderer-types.js";
import {
  BASE_STYLE_COLOR_KEYS,
  DEFAULT_CHART_COLORS,
  getRibbonFillHex,
  hexToNumber,
  type ResolvedChartStyle,
} from "../validation.js";
import { probeWebGL2Health, type WebGL2HealthProbe } from "./webgl-health.js";

/**
 * Minimal internal runtime surface of `pixi.js@8.23.0` so `@axonflux/synvista-browser`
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
  roundRect?(x: number, y: number, w: number, h: number, radius?: number): PixiGraphicsLike;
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
  context?: {
    webGLVersion?: number;
    supports?: { uint32Indices?: boolean };
    isLost?: boolean;
  };
  gl?: {
    isContextLost?: () => boolean;
  };
  init(options: Record<string, unknown>): Promise<void>;
  render(stage: PixiContainerLike): void;
  resize(width: number, height: number, resolution?: number): void;
  destroy(options?: Record<string, unknown>): void;
}

export interface PixiModuleLike {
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

export interface PixiWebGLAdapterOptions {
  readonly loadPixi?: () => Promise<PixiModuleLike>;
  readonly probeWebGL2?: WebGL2HealthProbe;
}

function styleSignature(style: ResolvedChartStyle): string {
  const c = style.colors;
  return [
    ...BASE_STYLE_COLOR_KEYS.map((key) => c[key]),
    style.opacity,
    style.trackCornerRadius,
    style.trackStrokeWidth,
    style.trackOpacity,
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

function destroyPendingRenderer(r: {
  canvas?: HTMLCanvasElement | null;
  destroy(options?: Record<string, unknown>): void;
}): void {
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = r.canvas ?? null;
  } catch {
    canvas = null;
  }
  try {
    r.destroy({ removeView: true });
  } catch {
    // Ignore cleanup errors
  }
  if (canvas) {
    try {
      canvas.width = 0;
      canvas.height = 0;
    } catch {
      // Ignore canvas teardown errors
    }
    if (canvas.parentNode) {
      canvas.parentNode.removeChild(canvas);
    }
  }
}

async function loadPixiModule(): Promise<PixiModuleLike> {
  // Literal dynamic import allows Vite/Rollup to bundle pixi.js as a lazy chunk
  // while keeping bare Node ESM import of @axonflux/synvista-browser free of PixiJS side effects.
  const mod = (await import("pixi.js")) as unknown as PixiModuleLike;
  return mod;
}

export function createPixiWebGLAdapter(options?: PixiWebGLAdapterOptions): RendererAdapter {
  const customLoadPixi = options?.loadPixi;
  const customProbe = options?.probeWebGL2;
  let pixi: PixiModuleLike | null = null;
  let renderer: PixiWebGLRendererLike | null = null;
  let stage: PixiContainerLike | null = null;
  let baseLayer: PixiContainerLike | null = null;
  let highlightLayer: PixiContainerLike | null = null;
  let trackLayer: PixiContainerLike | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let contextLostHandler: ((ev: Event) => void) | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let disposed = false;
  let contextLost = false;

  let lastGeometry: ParallelGeometry | null = null;
  let lastStyleSig: string | null = null;
  let lastFillOverrideSig = "";

  let cachedDecompositions = new Map<string, RibbonLobeDecomposition>();
  let ribbonById = new Map<string, GeometryRibbon>();
  // Explicitly track every MeshGeometry so GPU vertex/index buffers are destroyed via destroy(true).
  let trackedGeometries: PixiMeshGeometryLike[] = [];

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
    destroyContainerChildren(trackLayer);
    destroyTrackedGeometries();
    cachedDecompositions.clear();
    ribbonById.clear();
    lastStyleSig = null;
    lastFillOverrideSig = "";
  };

  const applyCanvasCssSize = (width: number, height: number): void => {
    if (!canvasEl) return;
    canvasEl.style.width = `${Math.max(0, width)}px`;
    canvasEl.style.height = `${Math.max(0, height)}px`;
    canvasEl.style.display = width <= 0 || height <= 0 ? "none" : "block";
  };

  const rebuildTrackLayer = (geometry: ParallelGeometry, style: ResolvedChartStyle): void => {
    if (!pixi || !trackLayer) return;
    destroyContainerChildren(trackLayer);

    const trackGraphics = new pixi.Graphics();
    const qFill = hexToNumber(style.colors.trackQueryFill);
    const sFill = hexToNumber(style.colors.trackSubjectFill);
    const tStroke = hexToNumber(style.colors.trackStroke);
    const trackAlpha = style.trackOpacity;
    const trackStrokeWidth = style.trackStrokeWidth;
    const trackCornerRadius = style.trackCornerRadius;

    for (const track of geometry.tracks) {
      const fill = track.side === "query" ? qFill : sFill;
      const w = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
      if (w > 0 && track.height > 0) {
        const radius = Math.min(trackCornerRadius, w / 2, track.height / 2);
        if (radius > 0 && typeof trackGraphics.roundRect === "function") {
          trackGraphics.roundRect(track.x, track.y, w, track.height, radius);
        } else {
          trackGraphics.rect(track.x, track.y, w, track.height);
        }
        trackGraphics.fill({ color: fill, alpha: trackAlpha });
        if (trackStrokeWidth > 0) {
          trackGraphics.stroke({ color: tStroke, width: trackStrokeWidth, alpha: trackAlpha });
        }
      }
    }
    trackLayer.addChild(trackGraphics);
  };

  const rebuildRibbonLayer = (
    geometry: ParallelGeometry,
    state: RenderFrameState,
    resetDecompositions: boolean,
  ): void => {
    if (!pixi || !baseLayer) return;
    destroyContainerChildren(baseLayer);
    destroyTrackedGeometries();
    const style = state.style;

    const ribbons = geometry.ribbons;
    if (resetDecompositions) {
      cachedDecompositions.clear();
      ribbonById.clear();
      for (const r of ribbons) {
        ribbonById.set(r.blockId, r);
      }
    }

    // Corrective winding-aware lobe meshes in painter order, flushing around dashed/subpixel outlines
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
      let dec = cachedDecompositions.get(ribbon.blockId);
      if (!dec) {
        dec = decomposeRibbonToPolygons(ribbon, 0.15);
        cachedDecompositions.set(ribbon.blockId, dec);
      }

      const isSelected = ribbon.blockId === state.selectedBlockId;
      const isHovered = !isSelected && ribbon.blockId === state.hoveredBlockId;
      const fillHex =
        isSelected && style.colors.selectedFill
          ? style.colors.selectedFill
          : isHovered && style.colors.hoverFill
            ? style.colors.hoverFill
            : getRibbonFillHex(ribbon, style);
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
    const colors = state.style.colors;
    const drawHoverStroke =
      Boolean(state.hoveredBlockId) &&
      state.hoveredBlockId !== state.selectedBlockId &&
      (!colors.hoverFill || colors.hoverStroke !== colors.hoverFill);
    const drawSelectedStroke =
      Boolean(state.selectedBlockId) &&
      (!colors.selectedFill || colors.selectedStroke !== colors.selectedFill);
    if (!drawHoverStroke && !drawSelectedStroke) return;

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

    if (drawHoverStroke && state.hoveredBlockId) {
      drawHighlightFor(state.hoveredBlockId, colors.hoverStroke, 2);
    }
    if (drawSelectedStroke && state.selectedBlockId) {
      drawHighlightFor(state.selectedBlockId, colors.selectedStroke, 2.5);
    }

    highlightLayer.addChild(g);
  };

  const adapter: RendererAdapter = {
    backendId: "pixi-webgl",

    async init(
      host: HTMLElement,
      size: { readonly width: number; readonly height: number },
      dpr: number,
      callbacks: RendererCallbacks,
    ): Promise<RendererInitResult> {
      curWidth = size.width;
      curHeight = size.height;
      disposed = false;
      contextLost = false;

      if (!customLoadPixi && typeof globalThis.document === "undefined") {
        return {
          supported: false,
          activeBackend: null,
          reason: "Browser document unavailable for PixiJS WebGL initialization.",
        };
      }

      if (!customLoadPixi || customProbe) {
        const health = (customProbe ?? probeWebGL2Health)(host.ownerDocument ?? undefined);
        if (!health.healthy) {
          return {
            supported: false,
            activeBackend: null,
            reason: health.reason ?? "WebGL2 unavailable",
          };
        }
      }

      const initW = Math.max(1, Math.round(size.width));
      const initH = Math.max(1, Math.round(size.height));

      let loaded: PixiModuleLike;
      try {
        loaded = await (customLoadPixi ? customLoadPixi() : loadPixiModule());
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
        destroyPendingRenderer(glRenderer);
        return {
          supported: false,
          activeBackend: null,
          reason: `PixiJS WebGLRenderer init failed: ${err instanceof Error ? err.message : String(err)}`,
        };
      }

      if (disposed) {
        destroyPendingRenderer(glRenderer);
        return { supported: false, activeBackend: null, reason: "Adapter disposed during init." };
      }

      const glCtx = glRenderer.context;
      if (glCtx?.webGLVersion !== 2 || glCtx.supports?.uint32Indices === false) {
        destroyPendingRenderer(glRenderer);
        return {
          supported: false,
          activeBackend: null,
          reason: "WebGL2 unavailable",
        };
      }

      const isGlContextLost = (): boolean =>
        contextLost ||
        Boolean(glRenderer.context?.isLost) ||
        Boolean(glRenderer.gl?.isContextLost?.());

      if (isGlContextLost()) {
        destroyPendingRenderer(glRenderer);
        return {
          supported: false,
          activeBackend: null,
          reason: "WebGL context lost during initialization.",
        };
      }

      pixi = loaded;
      renderer = glRenderer;
      canvasEl = glRenderer.canvas;
      applyCanvasCssSize(size.width, size.height);
      host.replaceChildren(canvasEl);

      let initCompleted = false;
      contextLostHandler = (ev: Event): void => {
        ev.preventDefault();
        if (contextLost || disposed) return;
        contextLost = true;
        clearSceneResources();
        if (initCompleted) {
          callbacks.onContextLost("WebGL context lost (webglcontextlost event).");
        }
      };
      canvasEl.addEventListener("webglcontextlost", contextLostHandler);

      stage = new pixi.Container();
      baseLayer = new pixi.Container();
      highlightLayer = new pixi.Container();
      trackLayer = new pixi.Container();
      stage.addChild(baseLayer, highlightLayer, trackLayer);
      glRenderer.render(stage);

      if (disposed || isGlContextLost()) {
        const wasDisposed = disposed;
        adapter.dispose();
        return {
          supported: false,
          activeBackend: null,
          reason: wasDisposed
            ? "Adapter disposed during init."
            : "WebGL context lost during initialization.",
        };
      }

      initCompleted = true;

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

      renderer.background.color = hexToNumber(state.style.colors.backgroundColor);

      if (geometry.status === "suspended" || curWidth <= 0 || curHeight <= 0) {
        lastGeometry = geometry;
        clearSceneResources();
        renderer.render(stage);
        return;
      }

      const nextStyleSig = styleSignature(state.style);
      const geomChanged = geometry !== lastGeometry;
      const baseStyleChanged = nextStyleSig !== lastStyleSig;
      const fillOverrideSig = [
        state.style.colors.hoverFill && state.hoveredBlockId
          ? `h:${state.hoveredBlockId}:${state.style.colors.hoverFill}`
          : "",
        state.style.colors.selectedFill && state.selectedBlockId
          ? `s:${state.selectedBlockId}:${state.style.colors.selectedFill}`
          : "",
      ].join("|");
      lastGeometry = geometry;

      if (geomChanged || baseStyleChanged) {
        rebuildTrackLayer(geometry, state.style);
        rebuildRibbonLayer(geometry, state, geomChanged);
        lastStyleSig = nextStyleSig;
        lastFillOverrideSig = fillOverrideSig;
      } else if (fillOverrideSig !== lastFillOverrideSig) {
        rebuildRibbonLayer(geometry, state, false);
        lastFillOverrideSig = fillOverrideSig;
      }

      rebuildHighlightLayer(state);
      renderer.render(stage);
    },

    resize(width: number, height: number, dpr: number): void {
      curWidth = width;
      curHeight = height;
      if (disposed || !renderer || contextLost) return;
      const safeW = Math.max(1, Math.round(width));
      const safeH = Math.max(1, Math.round(height));
      renderer.resize(safeW, safeH, dpr);
      applyCanvasCssSize(width, height);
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
      trackLayer = null;

      if (renderer) {
        try {
          renderer.destroy({ removeView: true });
        } catch {
          // Ignore destroy errors after context loss
        }
        renderer = null;
      }
      if (canvasEl) {
        try {
          canvasEl.width = 0;
          canvasEl.height = 0;
        } catch {
          // Ignore canvas teardown errors
        }
        if (canvasEl.parentNode) {
          canvasEl.parentNode.removeChild(canvasEl);
        }
      }
      canvasEl = null;
      lastGeometry = null;
    },
  };
  return adapter;
}
