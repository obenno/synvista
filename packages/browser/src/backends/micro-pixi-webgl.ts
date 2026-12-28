import type {
  MicroFeatureGlyph,
  MicroGeometry,
  MicroPoint,
  MicroRibbon,
} from "@axonflux/synvista-core";
import type { Point2D, RibbonLobeDecomposition } from "../geometry-math.js";
import {
  createMicroFeatureLookup,
  decomposeMicroRibbonScreenSpace,
  microLayoutToScreenX,
  microPlotFrame,
  sameFeatureRef,
  transformMicroFeaturePoints,
  triangulateConvexFeaturePolygon,
} from "../micro-math.js";
import {
  DEFAULT_MICRO_CHART_COLORS,
  MICRO_COLOR_KEYS,
  type MicroRenderFrameState,
  type ResolvedMicroChartStyle,
} from "../micro-types.js";
import type { RendererAdapter, RendererCallbacks, RendererInitResult } from "../renderer-types.js";
import { hexToNumber } from "../validation.js";
import type { PixiModuleLike, PixiWebGLAdapterOptions } from "./pixi-webgl.js";
import { probeWebGL2Health } from "./webgl-health.js";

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

function drawClosedPolyline(g: PixiGraphicsLike, pts: readonly MicroPoint[]): void {
  if (pts.length < 2) return;
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) {
    g.lineTo(pts[i]!.x, pts[i]!.y);
  }
  g.lineTo(pts[0]!.x, pts[0]!.y);
}

function drawSolidPolyline(g: PixiGraphicsLike, pts: readonly Point2D[]): void {
  if (pts.length < 2) return;
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) {
    g.lineTo(pts[i]!.x, pts[i]!.y);
  }
}

function styleZoomSignature(state: MicroRenderFrameState): string {
  const c = state.style.colors;
  return [
    ...MICRO_COLOR_KEYS.map((k) => c[k]),
    state.style.opacity,
    state.style.subpixelOutlineWidth,
    state.zoom.scale,
    state.zoom.translateX,
    state.focusedFeature
      ? `${state.focusedFeature.annotationSetId}\0${state.focusedFeature.featureId}`
      : "",
  ].join("|");
}

function ribbonFillHex(
  orientation: "forward" | "reverse" | "unknown",
  style: ResolvedMicroChartStyle,
): string {
  if (orientation === "forward") return style.colors.forwardRibbonFill;
  if (orientation === "reverse") return style.colors.reverseRibbonFill;
  return style.colors.unknownRibbonFill;
}

function featureFillHex(
  feature: MicroFeatureGlyph,
  style: ResolvedMicroChartStyle,
  isFocused: boolean,
): string {
  if (isFocused) return style.colors.focusedFeatureFill;
  if (feature.strand === "forward") return style.colors.forwardFeatureFill;
  if (feature.strand === "reverse") return style.colors.reverseFeatureFill;
  return style.colors.unknownFeatureFill;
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
    // Ignore cleanup failure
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

export function createMicroPixiWebGLAdapter(
  options?: PixiWebGLAdapterOptions,
): RendererAdapter<MicroGeometry, MicroRenderFrameState> {
  const customLoadPixi = options?.loadPixi;
  const customProbe = options?.probeWebGL2;
  let pixi: PixiModuleLike | null = null;
  let renderer: InstanceType<PixiModuleLike["WebGLRenderer"]> | null = null;
  let stage: PixiContainerLike | null = null;
  let ribbonLayer: PixiContainerLike | null = null;
  let axisLayer: PixiContainerLike | null = null;
  let featureLayer: PixiContainerLike | null = null;
  let highlightLayer: PixiContainerLike | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let contextLostHandler: ((ev: Event) => void) | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let disposed = false;
  let contextLost = false;

  let lastGeometry: MicroGeometry | null = null;
  let lastSceneSig: string | null = null;
  let cachedDecompositions = new Map<string, RibbonLobeDecomposition>();
  let ribbonById = new Map<string, MicroRibbon>();
  let trackedGeometries: PixiMeshGeometryLike[] = [];
  let trackedHighlightGeometries: PixiMeshGeometryLike[] = [];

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

  const destroyHighlightGeometries = (): void => {
    for (const geom of trackedHighlightGeometries) {
      try {
        geom.destroy(true);
      } catch {
        // Ignore already-destroyed geometries after context loss
      }
    }
    trackedHighlightGeometries = [];
  };

  const clearSceneResources = (): void => {
    destroyContainerChildren(ribbonLayer);
    destroyContainerChildren(axisLayer);
    destroyContainerChildren(featureLayer);
    destroyContainerChildren(highlightLayer);
    destroyTrackedGeometries();
    destroyHighlightGeometries();
    cachedDecompositions.clear();
    ribbonById.clear();
    lastSceneSig = null;
  };

  const applyCanvasCssSize = (width: number, height: number): void => {
    if (!canvasEl) return;
    canvasEl.style.width = `${Math.max(0, width)}px`;
    canvasEl.style.height = `${Math.max(0, height)}px`;
    canvasEl.style.display = width <= 0 || height <= 0 ? "none" : "block";
  };

  const rebuildScene = (geometry: MicroGeometry, state: MicroRenderFrameState): void => {
    if (!pixi || !ribbonLayer || !axisLayer || !featureLayer) return;
    destroyContainerChildren(ribbonLayer);
    destroyContainerChildren(axisLayer);
    destroyContainerChildren(featureLayer);
    destroyTrackedGeometries();
    cachedDecompositions.clear();
    ribbonById.clear();

    const { plotLeft } = microPlotFrame(geometry);
    const { style, zoom } = state;
    const featureLookup = createMicroFeatureLookup(geometry);

    // 1. Ribbons via corrective non-self-intersecting lobe triangulation (ADR 0007 — ZERO raw Earcut!)
    const ribbonStrokeGraphics = new pixi.Graphics();
    let hasRibbonStrokes = false;
    const unknownStrokeColor = hexToNumber(style.colors.unknownRibbonStroke);

    for (const ribbon of geometry.ribbons) {
      ribbonById.set(ribbon.pairId, ribbon);
      const decomp = decomposeMicroRibbonScreenSpace(
        geometry,
        ribbon,
        plotLeft,
        zoom,
        0.15,
        featureLookup,
      );
      cachedDecompositions.set(ribbon.pairId, decomp);
      const fillColor = hexToNumber(ribbonFillHex(ribbon.orientation, style));
      const fillAlpha = style.opacity;

      for (const lobe of decomp.lobes) {
        const uvs = new Float32Array(lobe.localVertices.length);
        const meshGeom = new pixi.MeshGeometry({
          positions: lobe.localVertices,
          uvs,
          indices: lobe.indices,
        });
        trackedGeometries.push(meshGeom);
        const mesh = new pixi.Mesh({ geometry: meshGeom, texture: pixi.Texture.WHITE });
        mesh.position.set(lobe.originX, lobe.originY);
        mesh.tint = fillColor;
        mesh.alpha = fillAlpha;
        ribbonLayer.addChild(mesh);
      }

      if (ribbon.dashed && decomp.outlineChains.length > 0) {
        for (const chain of decomp.outlineChains) {
          drawDashedPolyline(ribbonStrokeGraphics, chain, 4, 3);
        }
        ribbonStrokeGraphics.stroke({
          color: unknownStrokeColor,
          width: Math.max(1, style.subpixelOutlineWidth),
          alpha: 0.9,
        });
        hasRibbonStrokes = true;
      } else if (ribbon.subpixel && decomp.outlineChains.length > 0) {
        for (const chain of decomp.outlineChains) {
          drawSolidPolyline(ribbonStrokeGraphics, chain);
        }
        ribbonStrokeGraphics.stroke({
          color: fillColor,
          width: Math.max(1, style.subpixelOutlineWidth),
          alpha: Math.min(1, fillAlpha + 0.25),
        });
        hasRibbonStrokes = true;
      }
    }
    if (hasRibbonStrokes) {
      ribbonLayer.addChild(ribbonStrokeGraphics);
    } else {
      ribbonStrokeGraphics.destroy({ context: true });
    }

    // 2. Axes & base-pair ticks
    const axisGraphics = new pixi.Graphics();
    const axisColor = hexToNumber(style.colors.axisStroke);
    const tracks = [geometry.queryTrack, geometry.subjectTrack].filter(
      (t): t is NonNullable<typeof t> => t !== null,
    );
    for (const track of tracks) {
      const x0 = microLayoutToScreenX(track.x, plotLeft, zoom);
      const x1 = microLayoutToScreenX(track.x + track.width, plotLeft, zoom);
      axisGraphics.moveTo(x0, track.axisY);
      axisGraphics.lineTo(x1, track.axisY);
      for (const tick of track.ticks) {
        const tx = microLayoutToScreenX(tick.x, plotLeft, zoom);
        axisGraphics.moveTo(tx, tick.y1);
        axisGraphics.lineTo(tx, tick.y2);
      }
    }
    if (tracks.length > 0) {
      axisGraphics.stroke({ color: axisColor, width: 1.25, alpha: 1 });
      axisLayer.addChild(axisGraphics);
    } else {
      axisGraphics.destroy({ context: true });
    }

    // 3. Features (convex arrow/rect polygons via triangle fan Mesh + outline strokes)
    const featureOutline = new pixi.Graphics();
    const unknownFeatureOutline = new pixi.Graphics();
    const focusedFeatureOutline = new pixi.Graphics();
    let hasStdOutline = false;
    let hasUnkOutline = false;
    let hasFocusedOutline = false;

    const allFeatures = [...geometry.queryFeatures, ...geometry.subjectFeatures];
    for (const feature of allFeatures) {
      const isFocused = sameFeatureRef(state.focusedFeature, {
        annotationSetId: feature.annotationSetId,
        featureId: feature.featureId,
      });
      const fillColor = hexToNumber(featureFillHex(feature, style, isFocused));
      const pts = transformMicroFeaturePoints(feature, plotLeft, zoom);
      const minX = Math.min(...pts.map((p) => p.x));
      const maxX = Math.max(...pts.map((p) => p.x));
      const screenWidth = maxX - minX;

      if (screenWidth >= 0.5 && feature.height > 0) {
        const tri = triangulateConvexFeaturePolygon(pts);
        if (tri) {
          const uvs = new Float32Array(tri.localVertices.length);
          const meshGeom = new pixi.MeshGeometry({
            positions: tri.localVertices,
            uvs,
            indices: tri.indices,
          });
          trackedGeometries.push(meshGeom);
          const mesh = new pixi.Mesh({ geometry: meshGeom, texture: pixi.Texture.WHITE });
          mesh.position.set(tri.originX, tri.originY);
          mesh.tint = fillColor;
          mesh.alpha = 1;
          featureLayer.addChild(mesh);
        }
      } else if (feature.height > 0) {
        // Subpixel vertical bar fallback
        const barG = new pixi.Graphics();
        barG.rect(minX, feature.y, Math.max(1, style.subpixelOutlineWidth), feature.height);
        barG.fill({ color: fillColor, alpha: 1 });
        featureLayer.addChild(barG);
      }

      if (isFocused) {
        drawClosedPolyline(focusedFeatureOutline, pts);
        hasFocusedOutline = true;
      } else if (feature.strand === "unknown") {
        const closed = [...pts, pts[0]!];
        drawDashedPolyline(unknownFeatureOutline, closed, 3, 2);
        hasUnkOutline = true;
      } else {
        drawClosedPolyline(featureOutline, pts);
        hasStdOutline = true;
      }
    }

    if (hasStdOutline) {
      featureOutline.stroke({
        color: hexToNumber(style.colors.featureStroke),
        width: 0.75,
        alpha: 0.7,
      });
      featureLayer.addChild(featureOutline);
    } else {
      featureOutline.destroy({ context: true });
    }
    if (hasUnkOutline) {
      unknownFeatureOutline.stroke({
        color: hexToNumber(style.colors.unknownFeatureStroke),
        width: 1.25,
        alpha: 1,
      });
      featureLayer.addChild(unknownFeatureOutline);
    } else {
      unknownFeatureOutline.destroy({ context: true });
    }
    if (hasFocusedOutline) {
      focusedFeatureOutline.stroke({
        color: hexToNumber(style.colors.focusedFeatureStroke),
        width: 2.25,
        alpha: 1,
      });
      featureLayer.addChild(focusedFeatureOutline);
    } else {
      focusedFeatureOutline.destroy({ context: true });
    }
  };

  const rebuildHighlights = (geometry: MicroGeometry, state: MicroRenderFrameState): void => {
    if (!pixi || !highlightLayer) return;
    const activePixi = pixi;
    const activeHighlightLayer = highlightLayer;
    destroyContainerChildren(activeHighlightLayer);
    destroyHighlightGeometries();
    const { plotLeft } = microPlotFrame(geometry);
    const { style, zoom } = state;

    const g = new activePixi.Graphics();
    let drew = false;

    const highlightPair = (
      pairId: string | null,
      colorHex: string,
      width: number,
      targetAlpha: number,
    ): void => {
      if (!pairId) return;
      const decomp = cachedDecompositions.get(pairId);
      const ribbon = ribbonById.get(pairId);
      if (!decomp || !ribbon) return;
      const baseAlpha = style.opacity;
      if (targetAlpha > baseAlpha && baseAlpha < 1) {
        const extraAlpha = Math.min(1, (targetAlpha - baseAlpha) / (1 - baseAlpha));
        const fillColor = hexToNumber(ribbonFillHex(ribbon.orientation, style));
        for (const lobe of decomp.lobes) {
          const uvs = new Float32Array(lobe.localVertices.length);
          const meshGeom = new activePixi.MeshGeometry({
            positions: lobe.localVertices,
            uvs,
            indices: lobe.indices,
          });
          trackedHighlightGeometries.push(meshGeom);
          const mesh = new activePixi.Mesh({
            geometry: meshGeom,
            texture: activePixi.Texture.WHITE,
          });
          mesh.position.set(lobe.originX, lobe.originY);
          mesh.tint = fillColor;
          mesh.alpha = extraAlpha;
          activeHighlightLayer.addChild(mesh);
        }
      }
      for (const chain of decomp.outlineChains) {
        drawSolidPolyline(g, chain);
      }
      g.stroke({ color: hexToNumber(colorHex), width, alpha: 1 });
      drew = true;
    };

    if (state.hoveredPairId && state.hoveredPairId !== state.selectedPairId) {
      highlightPair(
        state.hoveredPairId,
        style.colors.hoverStroke,
        1.5,
        Math.min(0.75, style.opacity + 0.2),
      );
    }
    highlightPair(
      state.selectedPairId,
      style.colors.selectedStroke,
      2,
      Math.min(0.85, style.opacity + 0.3),
    );

    const allFeatures = [...geometry.queryFeatures, ...geometry.subjectFeatures];
    const strokeFeature = (
      ref: { annotationSetId: string; featureId: string } | null,
      colorHex: string,
      width: number,
    ): void => {
      if (!ref) return;
      const feat = allFeatures.find(
        (f) => f.annotationSetId === ref.annotationSetId && f.featureId === ref.featureId,
      );
      if (!feat) return;
      const pts = transformMicroFeaturePoints(feat, plotLeft, zoom);
      drawClosedPolyline(g, pts);
      g.stroke({ color: hexToNumber(colorHex), width, alpha: 1 });
      drew = true;
    };

    if (state.hoveredFeature && !sameFeatureRef(state.hoveredFeature, state.selectedFeature)) {
      strokeFeature(state.hoveredFeature, style.colors.hoverStroke, 1.75);
    }
    strokeFeature(state.selectedFeature, style.colors.selectedStroke, 2.5);

    if (drew) {
      highlightLayer.addChild(g);
    } else {
      g.destroy({ context: true });
    }
  };

  return {
    backendId: "pixi-webgl",

    async init(
      host: HTMLElement,
      size: { readonly width: number; readonly height: number },
      dpr: number,
      callbacks: RendererCallbacks,
    ): Promise<RendererInitResult> {
      if (disposed) {
        return {
          supported: false,
          activeBackend: null,
          reason: "PixiJS WebGL micro adapter has already been disposed.",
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
      let pendingRenderer: InstanceType<PixiModuleLike["WebGLRenderer"]> | null = null;
      try {
        const mod = customLoadPixi ? await customLoadPixi() : await loadPixiModule();
        if (disposed) {
          return {
            supported: false,
            activeBackend: null,
            reason: "PixiJS WebGL micro adapter was disposed during initialization.",
          };
        }
        pixi = mod;
        const r = new mod.WebGLRenderer();
        pendingRenderer = r;
        const initWidth = Math.max(1, size.width);
        const initHeight = Math.max(1, size.height);
        await r.init({
          width: initWidth,
          height: initHeight,
          resolution: dpr,
          autoDensity: true,
          antialias: true,
          preserveDrawingBuffer: true,
          backgroundColor: hexToNumber(DEFAULT_MICRO_CHART_COLORS.backgroundColor),
          preference: "webgl",
          preferWebGLVersion: 2,
          powerPreference: "high-performance",
          clearBeforeRender: true,
        });

        if (disposed) {
          destroyPendingRenderer(r);
          pendingRenderer = null;
          return {
            supported: false,
            activeBackend: null,
            reason: "PixiJS WebGL micro adapter was disposed during initialization.",
          };
        }

        const webGLVersion = r.context?.webGLVersion ?? 0;
        const uint32Supported = r.context?.supports?.uint32Indices ?? false;
        const alreadyLost = Boolean(r.context?.isLost) || Boolean(r.gl?.isContextLost?.());
        if (webGLVersion < 2 || !uint32Supported || alreadyLost) {
          destroyPendingRenderer(r);
          pendingRenderer = null;
          return {
            supported: false,
            activeBackend: null,
            reason:
              webGLVersion < 2
                ? `WebGL2 required (got WebGL${webGLVersion}).`
                : !uint32Supported
                  ? "WebGL2 uint32Indices support required."
                  : "WebGL2 context lost immediately on init.",
          };
        }

        renderer = r;
        pendingRenderer = null;
        stage = new mod.Container();
        ribbonLayer = new mod.Container();
        axisLayer = new mod.Container();
        featureLayer = new mod.Container();
        highlightLayer = new mod.Container();
        stage.addChild(ribbonLayer, axisLayer, featureLayer, highlightLayer);

        canvasEl = r.canvas;
        canvasEl.setAttribute("data-backend", "pixi-webgl");
        canvasEl.setAttribute("data-view", "micro");
        curWidth = size.width;
        curHeight = size.height;
        applyCanvasCssSize(size.width, size.height);
        host.replaceChildren(canvasEl);

        contextLostHandler = (ev: Event) => {
          if (typeof ev.preventDefault === "function") ev.preventDefault();
          if (contextLost || disposed) return;
          contextLost = true;
          callbacks.onContextLost("webglcontextlost");
        };
        canvasEl.addEventListener("webglcontextlost", contextLostHandler);

        return { supported: true, activeBackend: "pixi-webgl", reason: null };
      } catch (err) {
        if (pendingRenderer) {
          destroyPendingRenderer(pendingRenderer);
          pendingRenderer = null;
        }
        return {
          supported: false,
          activeBackend: null,
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    },

    async render(geometry: MicroGeometry, state: MicroRenderFrameState): Promise<void> {
      if (disposed || !renderer || !stage) return;
      if (contextLost || renderer.context?.isLost || renderer.gl?.isContextLost?.()) {
        throw new Error("WebGL context is lost.");
      }
      renderer.background.color = hexToNumber(state.style.colors.backgroundColor);

      if (geometry.status !== "ready" || curWidth <= 0 || curHeight <= 0) {
        clearSceneResources();
        lastGeometry = geometry;
        renderer.render(stage);
        return;
      }

      const sig = styleZoomSignature(state);
      if (geometry !== lastGeometry || sig !== lastSceneSig) {
        rebuildScene(geometry, state);
        lastGeometry = geometry;
        lastSceneSig = sig;
      }

      rebuildHighlights(geometry, state);
      renderer.render(stage);
    },

    resize(width: number, height: number, dpr: number): void {
      curWidth = width;
      curHeight = height;
      applyCanvasCssSize(width, height);
      if (!renderer || disposed || contextLost) return;
      if (width > 0 && height > 0) {
        renderer.resize(width, height, dpr);
      }
    },

    getCanvas(): HTMLCanvasElement | null {
      return canvasEl;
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
          // Ignore teardown errors after context loss
        }
        stage = null;
      }
      ribbonLayer = null;
      axisLayer = null;
      featureLayer = null;
      highlightLayer = null;
      if (renderer) {
        try {
          renderer.destroy({ removeView: true });
        } catch {
          // Ignore teardown errors after context loss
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
        canvasEl.remove();
        canvasEl = null;
      }
      pixi = null;
    },
  };
}
