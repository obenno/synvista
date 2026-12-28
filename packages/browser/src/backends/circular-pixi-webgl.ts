import {
  decomposeCircularChord,
  pointOnCircle,
  type CircularArc,
  type CircularChord,
  type CircularChordDecomposition,
  type CircularGeometry,
  type CircularPoint,
} from "@axonflux/synvista-core";
import type {
  RenderFrameState,
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
} from "../renderer-types.js";
import {
  BASE_STYLE_COLOR_KEYS,
  DEFAULT_CHART_COLORS,
  getOrientationFillHex,
  hexToNumber,
  type ResolvedChartStyle,
} from "../validation.js";
import type { PixiModuleLike, PixiWebGLAdapterOptions } from "./pixi-webgl.js";
import { probeWebGL2Health } from "./webgl-health.js";

interface PixiContainerLike {
  addChild(...children: unknown[]): void;
  removeChildren(): Array<{ destroy(options?: Record<string, unknown>): void }>;
  destroy(options?: Record<string, unknown>): void;
}

interface PixiGraphicsLike {
  moveTo(x: number, y: number): PixiGraphicsLike;
  lineTo(x: number, y: number): PixiGraphicsLike;
  stroke(style: { color: number; width: number; alpha: number }): PixiGraphicsLike;
  destroy(options?: Record<string, unknown>): void;
}

interface PixiMeshGeometryLike {
  destroy(destroyBuffers?: boolean): void;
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

function styleSignature(style: ResolvedChartStyle): string {
  const c = style.colors;
  return [
    ...BASE_STYLE_COLOR_KEYS.map((key) => c[key]),
    style.opacity,
    style.trackStrokeWidth,
    style.trackOpacity,
    style.subpixelOutlineWidth,
  ].join("|");
}

function drawSolidPolyline(g: PixiGraphicsLike, pts: readonly CircularPoint[]): void {
  if (pts.length < 2) return;
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) {
    g.lineTo(pts[i]!.x, pts[i]!.y);
  }
}

function drawDashedPolyline(
  g: PixiGraphicsLike,
  pts: readonly CircularPoint[],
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
        const step = Math.min(dashLen - phase, segLen - pos);
        const t0 = pos / segLen;
        const t1 = (pos + step) / segLen;
        g.moveTo(a.x + dx * t0, a.y + dy * t0);
        g.lineTo(a.x + dx * t1, a.y + dy * t1);
        pos += step;
        distAcc += step;
      } else {
        const step = Math.min(patternLen - phase, segLen - pos);
        pos += step;
        distAcc += step;
      }
    }
  }
}

function buildAnnularSectorMesh(
  center: CircularPoint,
  arc: CircularArc,
  minArcPx: number,
): {
  readonly originX: number;
  readonly originY: number;
  readonly localVertices: Float32Array;
  readonly indices: Uint32Array;
  readonly outline: CircularPoint[];
} | null {
  const outerR = arc.outerRadius;
  const innerR = arc.innerRadius;
  if (!(outerR > innerR && innerR > 0)) return null;

  let a0 = arc.startAngle;
  let a1 = arc.endAngle;
  const span = a1 - a0;
  const minSpan = minArcPx / outerR;
  if (span < minSpan && minSpan > 0) {
    const mid = 0.5 * (a0 + a1);
    a0 = mid - 0.5 * minSpan;
    a1 = mid + 0.5 * minSpan;
  }
  const effSpan = a1 - a0;
  if (!(effSpan > 1e-12)) return null;

  const cosVal = Math.max(-1, Math.min(1, 1 - 0.15 / outerR));
  const maxStep = Math.max(1e-3, Math.min(Math.PI / 4, 2 * Math.acos(cosVal)));
  const steps = Math.min(256, Math.max(1, Math.ceil(effSpan / maxStep)));

  const innerPts: CircularPoint[] = [];
  const outerPts: CircularPoint[] = [];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;

  for (let i = 0; i <= steps; i++) {
    const a = a0 + (effSpan * i) / steps;
    const ip = pointOnCircle(center, innerR, a);
    const op = pointOnCircle(center, outerR, a);
    innerPts.push(ip);
    outerPts.push(op);
    if (ip.x < minX) minX = ip.x;
    if (ip.y < minY) minY = ip.y;
    if (op.x < minX) minX = op.x;
    if (op.y < minY) minY = op.y;
  }

  const localVertices = new Float32Array((steps + 1) * 4);
  for (let i = 0; i <= steps; i++) {
    const ip = innerPts[i]!;
    const op = outerPts[i]!;
    localVertices[i * 4] = ip.x - minX;
    localVertices[i * 4 + 1] = ip.y - minY;
    localVertices[i * 4 + 2] = op.x - minX;
    localVertices[i * 4 + 3] = op.y - minY;
  }

  const indices = new Uint32Array(steps * 6);
  for (let i = 0; i < steps; i++) {
    const i0 = i * 2;
    const o0 = i * 2 + 1;
    const i1 = (i + 1) * 2;
    const o1 = (i + 1) * 2 + 1;
    const base = i * 6;
    indices[base] = i0;
    indices[base + 1] = o0;
    indices[base + 2] = o1;
    indices[base + 3] = i0;
    indices[base + 4] = o1;
    indices[base + 5] = i1;
  }

  const outline: CircularPoint[] = [...outerPts];
  for (let i = innerPts.length - 1; i >= 0; i--) {
    outline.push(innerPts[i]!);
  }
  outline.push(outerPts[0]!);

  return { originX: minX, originY: minY, localVertices, indices, outline };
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
  const mod = (await import("pixi.js")) as unknown as PixiModuleLike;
  return mod;
}

export function createCircularPixiWebGLAdapter(
  options?: PixiWebGLAdapterOptions,
): RendererAdapter<CircularGeometry, RenderFrameState> {
  const customLoadPixi = options?.loadPixi;
  const customProbe = options?.probeWebGL2;
  let pixi: PixiModuleLike | null = null;
  let renderer: PixiWebGLRendererLike | null = null;
  let stage: PixiContainerLike | null = null;
  let baseLayer: PixiContainerLike | null = null;
  let highlightLayer: PixiContainerLike | null = null;
  let arcLayer: PixiContainerLike | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let contextLostHandler: ((ev: Event) => void) | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let disposed = false;
  let contextLost = false;

  let lastGeometry: CircularGeometry | null = null;
  let lastStyleSig: string | null = null;
  let lastFillOverrideSig = "";

  let cachedDecompositions = new Map<string, CircularChordDecomposition>();
  let chordById = new Map<string, CircularChord>();
  let trackedChordGeometries: PixiMeshGeometryLike[] = [];
  let trackedArcGeometries: PixiMeshGeometryLike[] = [];

  const destroyContainerChildren = (container: PixiContainerLike | null): void => {
    if (!container) return;
    const children = container.removeChildren();
    for (const child of children) {
      child.destroy({ children: true, context: true });
    }
  };

  const destroyGeometryList = (list: PixiMeshGeometryLike[]): void => {
    for (const geom of list) {
      try {
        geom.destroy(true);
      } catch {
        // Ignore already-destroyed geometries after context loss
      }
    }
    list.length = 0;
  };

  const clearSceneResources = (): void => {
    destroyContainerChildren(baseLayer);
    destroyContainerChildren(highlightLayer);
    destroyContainerChildren(arcLayer);
    destroyGeometryList(trackedChordGeometries);
    destroyGeometryList(trackedArcGeometries);
    cachedDecompositions.clear();
    chordById.clear();
    lastStyleSig = null;
    lastFillOverrideSig = "";
  };

  const applyCanvasCssSize = (width: number, height: number): void => {
    if (!canvasEl) return;
    canvasEl.style.width = `${Math.max(0, width)}px`;
    canvasEl.style.height = `${Math.max(0, height)}px`;
    canvasEl.style.display = width <= 0 || height <= 0 ? "none" : "block";
  };

  const rebuildArcLayer = (geometry: CircularGeometry, style: ResolvedChartStyle): void => {
    if (!pixi || !arcLayer) return;
    destroyContainerChildren(arcLayer);
    destroyGeometryList(trackedArcGeometries);

    const qFill = hexToNumber(style.colors.trackQueryFill);
    const sFill = hexToNumber(style.colors.trackSubjectFill);
    const tStroke = hexToNumber(style.colors.trackStroke);
    const trackAlpha = style.trackOpacity;
    const trackStrokeWidth = style.trackStrokeWidth;

    const strokeGraphics = new pixi.Graphics();
    let hasStrokes = false;

    for (const arc of geometry.arcs) {
      const sector = buildAnnularSectorMesh(
        geometry.center,
        arc,
        arc.subpixel ? Math.max(1, style.subpixelOutlineWidth) : 0,
      );
      if (!sector) continue;

      const uvs = new Float32Array(sector.localVertices.length);
      uvs.fill(0.5);
      const meshGeom = new pixi.MeshGeometry({
        positions: sector.localVertices,
        uvs,
        indices: sector.indices,
      });
      trackedArcGeometries.push(meshGeom);
      const mesh = new pixi.Mesh({
        geometry: meshGeom,
        texture: pixi.Texture.WHITE,
      });
      mesh.position.set(sector.originX, sector.originY);
      mesh.tint = arc.side === "query" ? qFill : sFill;
      mesh.alpha = trackAlpha;
      arcLayer.addChild(mesh);

      if (trackStrokeWidth > 0) {
        drawSolidPolyline(strokeGraphics, sector.outline);
        hasStrokes = true;
      }

      // Radial base-pair tick lines
      for (const tick of arc.ticks) {
        strokeGraphics.moveTo(tick.innerPoint.x, tick.innerPoint.y);
        strokeGraphics.lineTo(tick.outerPoint.x, tick.outerPoint.y);
        hasStrokes = true;
      }
    }

    if (hasStrokes) {
      strokeGraphics.stroke({
        color: tStroke,
        width: Math.max(1, trackStrokeWidth),
        alpha: trackAlpha,
      });
      arcLayer.addChild(strokeGraphics);
    } else {
      strokeGraphics.destroy({ context: true });
    }
  };

  const rebuildChordLayer = (
    geometry: CircularGeometry,
    state: RenderFrameState,
    resetDecompositions: boolean,
  ): void => {
    if (!pixi || !baseLayer) return;
    destroyContainerChildren(baseLayer);
    destroyGeometryList(trackedChordGeometries);
    const style = state.style;
    const chords = geometry.chords;

    if (resetDecompositions) {
      cachedDecompositions.clear();
      chordById.clear();
      for (const c of chords) {
        chordById.set(c.blockId, c);
      }
    }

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
        trackedChordGeometries.push(meshGeom);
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

    for (const chord of chords) {
      let dec = cachedDecompositions.get(chord.blockId);
      if (!dec) {
        dec = decomposeCircularChord(chord, geometry.center, 0.15);
        cachedDecompositions.set(chord.blockId, dec);
      }

      const isSelected = chord.blockId === state.selectedBlockId;
      const isHovered = !isSelected && chord.blockId === state.hoveredBlockId;
      const fillHex =
        isSelected && style.colors.selectedFill
          ? style.colors.selectedFill
          : isHovered && style.colors.hoverFill
            ? style.colors.hoverFill
            : getOrientationFillHex(chord.orientation, style);
      const fillNum = hexToNumber(fillHex);
      const alpha = chord.opacity;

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

      if (chord.dashed || chord.displayTreatment === "subpixel-outline") {
        flushPendingBatches();
        const inlineOutline = new pixi.Graphics();
        if (chord.dashed) {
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
            alpha: Math.min(1, chord.opacity + 0.35),
          });
        }
        baseLayer.addChild(inlineOutline);
      }
    }

    flushPendingBatches();
  };

  const rebuildHighlightLayer = (geometry: CircularGeometry, state: RenderFrameState): void => {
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
      const chord = chordById.get(blockId);
      if (!chord) return;
      const strokeColor = hexToNumber(strokeHex);
      let dec = cachedDecompositions.get(blockId);
      if (!dec) {
        dec = decomposeCircularChord(chord, geometry.center, 0.2);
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

  const adapter: RendererAdapter<CircularGeometry, RenderFrameState> = {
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

      const glRenderer = new loaded.WebGLRenderer() as unknown as PixiWebGLRendererLike;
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
      arcLayer = new pixi.Container();
      stage.addChild(baseLayer, highlightLayer, arcLayer);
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

    async render(geometry: CircularGeometry, state: RenderFrameState): Promise<void> {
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
        rebuildArcLayer(geometry, state.style);
        rebuildChordLayer(geometry, state, geomChanged);
        lastStyleSig = nextStyleSig;
        lastFillOverrideSig = fillOverrideSig;
      } else if (fillOverrideSig !== lastFillOverrideSig) {
        rebuildChordLayer(geometry, state, false);
        lastFillOverrideSig = fillOverrideSig;
      }

      rebuildHighlightLayer(geometry, state);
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
      arcLayer = null;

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
