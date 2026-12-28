import {
  densityBpToX,
  interpolateDensityHexColor,
  type DensityGeometry,
} from "@axonflux/synvista-core";
import type { DensityRenderFrameState } from "../density-types.js";
import { DEFAULT_DENSITY_COLORS, densityStyleSignature } from "../density-validation.js";
import type { RendererAdapter, RendererCallbacks, RendererInitResult } from "../renderer-types.js";
import { hexToNumber } from "../validation.js";
import { probeWebGL2Health } from "./webgl-health.js";
import type { PixiModuleLike, PixiWebGLAdapterOptions } from "./pixi-webgl.js";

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

function defaultLoadPixi(): Promise<PixiModuleLike> {
  return import("pixi.js") as unknown as Promise<PixiModuleLike>;
}

function clearContainer(container: PixiContainerLike): void {
  const children = container.removeChildren();
  for (const child of children) {
    if (child && typeof child.destroy === "function") {
      child.destroy({ children: true, context: true });
    }
  }
}

export function createDensityPixiWebGLAdapter(
  options?: PixiWebGLAdapterOptions,
): RendererAdapter<DensityGeometry, DensityRenderFrameState> {
  const customLoadPixi = options?.loadPixi;
  const customProbe = options?.probeWebGL2;
  const loadPixi = customLoadPixi ?? defaultLoadPixi;

  let pixi: PixiModuleLike | null = null;
  let renderer: PixiWebGLRendererLike | null = null;
  let stage: PixiContainerLike | null = null;
  let baseLayer: PixiContainerLike | null = null;
  let overlayLayer: PixiContainerLike | null = null;
  let canvasEl: HTMLCanvasElement | null = null;

  let onContextLostDom: ((ev: Event) => void) | null = null;
  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;
  let contextLost = false;

  let lastGeometry: DensityGeometry | null = null;
  let lastStyleSig = "";

  const applyCanvasCss = (width: number, height: number): void => {
    if (!canvasEl) return;
    const cssW = Math.max(0, width);
    const cssH = Math.max(0, height);
    canvasEl.style.width = `${cssW}px`;
    canvasEl.style.height = `${cssH}px`;
    canvasEl.style.display = cssW <= 0 || cssH <= 0 ? "none" : "block";
  };

  const rebuildBaseLayer = (geometry: DensityGeometry, state: DensityRenderFrameState): void => {
    if (!pixi || !baseLayer) return;
    clearContainer(baseLayer);

    if (geometry.status !== "ready" || geometry.domain === null) return;

    const { colors } = state.style;
    const plot = geometry.plotArea;
    const g = new pixi.Graphics() as PixiGraphicsLike;

    // 1. Empty plot background
    g.rect(plot.x, plot.y, plot.width, plot.height).fill({
      color: hexToNumber(colors.emptyBinFill),
      alpha: 1,
    });

    // 2. Bins (heatmap or bars)
    if (geometry.displayMode === "heatmap") {
      for (const bin of geometry.bins) {
        const fillHex =
          bin.count === 0
            ? colors.emptyBinFill
            : interpolateDensityHexColor(colors.heatmapLow, colors.heatmapHigh, bin.normalized);
        g.rect(
          bin.heatmapRect.x,
          bin.heatmapRect.y,
          bin.heatmapRect.width,
          bin.heatmapRect.height,
        ).fill({ color: hexToNumber(fillHex), alpha: 1 });
      }
    } else {
      const barFillNum = hexToNumber(colors.barFill);
      const barStrokeNum = hexToNumber(colors.barStroke);
      for (const bin of geometry.bins) {
        if (bin.barRect.height > 0 && bin.barRect.width > 0) {
          g.rect(bin.barRect.x, bin.barRect.y, bin.barRect.width, bin.barRect.height).fill({
            color: barFillNum,
            alpha: 1,
          });
          if (bin.barRect.width >= 3) {
            g.rect(bin.barRect.x, bin.barRect.y, bin.barRect.width, bin.barRect.height).stroke({
              color: barStrokeNum,
              width: 0.5,
              alpha: 1,
            });
          }
        }
      }
    }

    // 3. Plot border
    g.rect(plot.x, plot.y, plot.width, plot.height).stroke({
      color: hexToNumber(colors.plotBorder),
      width: 1,
      alpha: 1,
    });

    // 4. Horizontal axis line & ticks
    const axisColorNum = hexToNumber(colors.axisColor);
    g.moveTo(plot.x, geometry.axisY).lineTo(plot.x + plot.width, geometry.axisY);
    for (const tick of geometry.ticks) {
      g.moveTo(tick.x, geometry.axisY).lineTo(tick.x, geometry.axisY + 4);
    }
    g.stroke({ color: axisColorNum, width: 1, alpha: 1 });

    baseLayer.addChild(g);
  };

  const rebuildOverlayLayer = (geometry: DensityGeometry, state: DensityRenderFrameState): void => {
    if (!pixi || !overlayLayer) return;
    clearContainer(overlayLayer);

    if (geometry.status !== "ready" || geometry.domain === null) return;

    const { colors, brushOpacity } = state.style;
    const plot = geometry.plotArea;
    let hasDraw = false;
    const g = new pixi.Graphics() as PixiGraphicsLike;

    if (
      state.hoveredBinIndex !== null &&
      state.hoveredBinIndex >= 0 &&
      state.hoveredBinIndex < geometry.bins.length
    ) {
      const hovered = geometry.bins[state.hoveredBinIndex]!;
      g.rect(
        hovered.heatmapRect.x,
        hovered.heatmapRect.y,
        hovered.heatmapRect.width,
        hovered.heatmapRect.height,
      ).stroke({
        color: hexToNumber(colors.hoverStroke),
        width: 1.5,
        alpha: 1,
      });
      hasDraw = true;
    }

    if (state.brushWindow !== null) {
      const x0 = densityBpToX(geometry, state.brushWindow.start);
      const x1 = densityBpToX(geometry, state.brushWindow.end);
      if (x0 !== null && x1 !== null) {
        const bx = Math.min(x0, x1);
        const bw = Math.max(1, Math.abs(x1 - x0));
        const strokeNum = hexToNumber(colors.brushStroke);

        g.rect(bx, plot.y, bw, plot.height).fill({
          color: hexToNumber(colors.brushFill),
          alpha: brushOpacity,
        });
        g.rect(bx, plot.y, bw, plot.height).stroke({
          color: strokeNum,
          width: 1.5,
          alpha: 1,
        });
        g.moveTo(bx, plot.y)
          .lineTo(bx, plot.y + plot.height)
          .moveTo(bx + bw, plot.y)
          .lineTo(bx + bw, plot.y + plot.height)
          .stroke({ color: strokeNum, width: 2.5, alpha: 1 });
        hasDraw = true;
      }
    }

    if (hasDraw) {
      overlayLayer.addChild(g);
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
        return { supported: false, activeBackend: null, reason: "Adapter already disposed" };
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

      const initW = Math.max(1, Math.round(size.width > 0 ? size.width : 1));
      const initH = Math.max(1, Math.round(size.height > 0 ? size.height : 1));
      const initDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;

      try {
        pixi = await loadPixi();
      } catch (err) {
        return {
          supported: false,
          activeBackend: null,
          reason: `Failed to import pixi.js: ${err instanceof Error ? err.message : String(err)}`,
        };
      }

      if (disposed) {
        return { supported: false, activeBackend: null, reason: "Adapter disposed during init" };
      }

      const r = new pixi.WebGLRenderer() as PixiWebGLRendererLike;
      try {
        await r.init({
          width: initW,
          height: initH,
          resolution: initDpr,
          autoDensity: true,
          antialias: true,
          backgroundColor: hexToNumber(DEFAULT_DENSITY_COLORS.backgroundColor),
          preferWebGLVersion: 2,
          powerPreference: "high-performance",
        });
      } catch (err) {
        destroyPendingRenderer(r);
        return {
          supported: false,
          activeBackend: null,
          reason: `PixiJS WebGL init failed: ${err instanceof Error ? err.message : String(err)}`,
        };
      }

      if (disposed) {
        destroyPendingRenderer(r);
        return { supported: false, activeBackend: null, reason: "Adapter disposed after init" };
      }

      const isWebGL2 = r.context?.webGLVersion === 2;
      const supportsUint32 = r.context?.supports?.uint32Indices !== false;
      const isLost = r.context?.isLost === true || r.gl?.isContextLost?.() === true;

      if (!isWebGL2 || !supportsUint32 || isLost) {
        destroyPendingRenderer(r);
        return {
          supported: false,
          activeBackend: null,
          reason: !isWebGL2
            ? "WebGL2 context required for pixi-webgl backend."
            : !supportsUint32
              ? "WebGL uint32 index support required."
              : "WebGL context lost immediately after initialization.",
        };
      }

      renderer = r;
      canvasEl = r.canvas;
      canvasEl.setAttribute("data-backend", "pixi-webgl");
      stage = new pixi.Container();
      baseLayer = new pixi.Container();
      overlayLayer = new pixi.Container();
      stage.addChild(baseLayer, overlayLayer);

      curWidth = Math.max(0, size.width);
      curHeight = Math.max(0, size.height);
      curDpr = initDpr;
      applyCanvasCss(curWidth, curHeight);

      onContextLostDom = (ev: Event) => {
        if (typeof ev.preventDefault === "function") {
          ev.preventDefault();
        }
        if (contextLost || disposed) return;
        contextLost = true;
        callbacks.onContextLost("webglcontextlost");
      };
      canvasEl.addEventListener("webglcontextlost", onContextLostDom);
      host.replaceChildren(canvasEl);

      return { supported: true, activeBackend: "pixi-webgl", reason: null };
    },

    async render(geometry: DensityGeometry, state: DensityRenderFrameState): Promise<void> {
      if (disposed || !renderer || !stage || !pixi) return;
      if (curWidth <= 0 || curHeight <= 0) return;

      if (
        contextLost ||
        renderer.context?.isLost === true ||
        renderer.gl?.isContextLost?.() === true
      ) {
        throw new Error("WebGL context is lost.");
      }

      renderer.background.color = hexToNumber(state.style.colors.backgroundColor);

      const sig = densityStyleSignature(state.style);
      if (geometry !== lastGeometry || sig !== lastStyleSig) {
        lastGeometry = geometry;
        lastStyleSig = sig;
        rebuildBaseLayer(geometry, state);
      }

      rebuildOverlayLayer(geometry, state);
      renderer.render(stage);
    },

    resize(width: number, height: number, dpr: number): void {
      if (disposed || !renderer) return;
      curWidth = Math.max(0, width);
      curHeight = Math.max(0, height);
      curDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
      applyCanvasCss(curWidth, curHeight);
      if (curWidth > 0 && curHeight > 0) {
        renderer.resize(Math.max(1, curWidth), Math.max(1, curHeight), curDpr);
      }
    },

    getCanvas(): HTMLCanvasElement | null {
      return canvasEl;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (canvasEl && onContextLostDom) {
        canvasEl.removeEventListener("webglcontextlost", onContextLostDom);
      }
      onContextLostDom = null;
      if (baseLayer) clearContainer(baseLayer);
      if (overlayLayer) clearContainer(overlayLayer);
      if (stage) {
        try {
          stage.destroy({ children: true, context: true });
        } catch {
          // Ignore teardown errors
        }
      }
      if (renderer) {
        try {
          renderer.destroy({ removeView: true });
        } catch {
          // Ignore teardown errors
        }
      }
      if (canvasEl) {
        try {
          canvasEl.width = 0;
          canvasEl.height = 0;
        } catch {
          // Ignore canvas teardown errors
        }
        canvasEl.remove();
      }
      canvasEl = null;
      stage = null;
      baseLayer = null;
      overlayLayer = null;
      renderer = null;
      pixi = null;
      lastGeometry = null;
    },
  };
}
