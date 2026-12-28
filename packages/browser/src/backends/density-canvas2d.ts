import {
  densityBpToX,
  interpolateDensityHexColor,
  type DensityGeometry,
} from "@axonflux/synvista-core";
import type { DensityRenderFrameState } from "../density-types.js";
import type { RendererAdapter, RendererCallbacks, RendererInitResult } from "../renderer-types.js";

export function createDensityCanvas2DAdapter(): RendererAdapter<
  DensityGeometry,
  DensityRenderFrameState
> {
  let canvasEl: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;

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

  const drawCurrent = (geometry: DensityGeometry, state: DensityRenderFrameState): void => {
    if (!ctx || !canvasEl || curWidth <= 0 || curHeight <= 0) return;
    const { colors, brushOpacity } = state.style;

    ctx.setTransform(curDpr, 0, 0, curDpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.backgroundColor;
    ctx.fillRect(0, 0, curWidth, curHeight);

    if (geometry.status !== "ready" || geometry.domain === null) {
      return;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, curWidth, curHeight);
    ctx.clip();

    const plot = geometry.plotArea;

    // 1. Plot background & bins
    ctx.fillStyle = colors.emptyBinFill;
    ctx.fillRect(plot.x, plot.y, plot.width, plot.height);

    if (geometry.displayMode === "heatmap") {
      for (const bin of geometry.bins) {
        const fill =
          bin.count === 0
            ? colors.emptyBinFill
            : interpolateDensityHexColor(colors.heatmapLow, colors.heatmapHigh, bin.normalized);
        ctx.fillStyle = fill;
        ctx.fillRect(
          bin.heatmapRect.x,
          bin.heatmapRect.y,
          bin.heatmapRect.width,
          bin.heatmapRect.height,
        );
      }
    } else {
      ctx.fillStyle = colors.barFill;
      ctx.strokeStyle = colors.barStroke;
      ctx.lineWidth = 0.5;
      for (const bin of geometry.bins) {
        if (bin.barRect.height > 0 && bin.barRect.width > 0) {
          ctx.fillRect(bin.barRect.x, bin.barRect.y, bin.barRect.width, bin.barRect.height);
          if (bin.barRect.width >= 3) {
            ctx.strokeRect(bin.barRect.x, bin.barRect.y, bin.barRect.width, bin.barRect.height);
          }
        }
      }
    }

    // 2. Plot border
    ctx.strokeStyle = colors.plotBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(plot.x, plot.y, plot.width, plot.height);

    // 3. Hovered bin outline
    if (
      state.hoveredBinIndex !== null &&
      state.hoveredBinIndex >= 0 &&
      state.hoveredBinIndex < geometry.bins.length
    ) {
      const hovered = geometry.bins[state.hoveredBinIndex]!;
      ctx.strokeStyle = colors.hoverStroke;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        hovered.heatmapRect.x,
        hovered.heatmapRect.y,
        hovered.heatmapRect.width,
        hovered.heatmapRect.height,
      );
    }

    // 4. Active 1D brush overlay
    if (state.brushWindow !== null) {
      const x0 = densityBpToX(geometry, state.brushWindow.start);
      const x1 = densityBpToX(geometry, state.brushWindow.end);
      if (x0 !== null && x1 !== null) {
        const bx = Math.min(x0, x1);
        const bw = Math.max(1, Math.abs(x1 - x0));

        ctx.save();
        ctx.globalAlpha = brushOpacity;
        ctx.fillStyle = colors.brushFill;
        ctx.fillRect(bx, plot.y, bw, plot.height);
        ctx.restore();

        ctx.strokeStyle = colors.brushStroke;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx, plot.y, bw, plot.height);

        ctx.beginPath();
        ctx.moveTo(bx, plot.y);
        ctx.lineTo(bx, plot.y + plot.height);
        ctx.moveTo(bx + bw, plot.y);
        ctx.lineTo(bx + bw, plot.y + plot.height);
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }

    // 5. Horizontal genomic axis line & tick marks
    ctx.strokeStyle = colors.axisColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x, geometry.axisY);
    ctx.lineTo(plot.x + plot.width, geometry.axisY);
    for (const tick of geometry.ticks) {
      ctx.moveTo(tick.x, geometry.axisY);
      ctx.lineTo(tick.x, geometry.axisY + 4);
    }
    ctx.stroke();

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
      if (disposed) {
        return { supported: false, activeBackend: null, reason: "Adapter already disposed" };
      }
      const doc = host.ownerDocument;
      if (!doc || typeof doc.createElement !== "function") {
        return { supported: false, activeBackend: null, reason: "Host ownerDocument unavailable" };
      }
      const canvas = doc.createElement("canvas");
      const context = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
      if (!context) {
        return {
          supported: false,
          activeBackend: null,
          reason: "CanvasRenderingContext2D unavailable",
        };
      }

      canvasEl = canvas;
      ctx = context;
      curWidth = Math.max(0, size.width);
      curHeight = Math.max(0, size.height);
      curDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
      applyBackingSize(curWidth, curHeight, curDpr);
      host.replaceChildren(canvas);

      return { supported: true, activeBackend: "canvas2d", reason: null };
    },

    async render(geometry: DensityGeometry, state: DensityRenderFrameState): Promise<void> {
      if (disposed || !ctx || !canvasEl) return;
      drawCurrent(geometry, state);
    },

    resize(width: number, height: number, dpr: number): void {
      if (disposed) return;
      curWidth = Math.max(0, width);
      curHeight = Math.max(0, height);
      curDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
      applyBackingSize(curWidth, curHeight, curDpr);
    },

    getCanvas(): HTMLCanvasElement | null {
      return canvasEl;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (canvasEl) {
        canvasEl.width = 0;
        canvasEl.height = 0;
        canvasEl.remove();
      }
      canvasEl = null;
      ctx = null;
    },
  };
}
