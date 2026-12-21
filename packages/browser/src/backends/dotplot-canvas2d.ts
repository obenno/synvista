import {
  buildColorPaletteHex,
  type DotplotRenderFrameState,
  type DotplotRenderScene,
} from "../dotplot-spatial.js";
import type { RendererAdapter, RendererCallbacks, RendererInitResult } from "../renderer-types.js";

const TWO_PI = 2 * Math.PI;
const CIRCLE_POINT_THRESHOLD = 2_000;

export function createDotplotCanvas2DAdapter(): RendererAdapter<
  DotplotRenderScene,
  DotplotRenderFrameState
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

  return {
    backendId: "canvas2d",

    async init(
      host: HTMLElement,
      size: { readonly width: number; readonly height: number },
      dpr: number,
      _callbacks: RendererCallbacks,
    ): Promise<RendererInitResult> {
      if (disposed) {
        return {
          supported: false,
          activeBackend: null,
          reason: "Canvas 2D adapter has already been disposed.",
        };
      }
      try {
        const doc = host.ownerDocument;
        const canvas = doc.createElement("canvas");
        canvas.setAttribute("data-backend", "canvas2d");
        canvas.style.display = "block";
        canvasEl = canvas;
        curWidth = size.width;
        curHeight = size.height;
        curDpr = dpr;
        applyBackingSize(curWidth, curHeight, curDpr);

        const context = canvas.getContext("2d");
        if (!context) {
          canvasEl = null;
          return {
            supported: false,
            activeBackend: null,
            reason: "Canvas 2D rendering context is unavailable.",
          };
        }
        ctx = context;
        host.replaceChildren(canvas);
        return { supported: true, activeBackend: "canvas2d", reason: null };
      } catch (err) {
        canvasEl = null;
        ctx = null;
        return {
          supported: false,
          activeBackend: null,
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    },

    resize(width: number, height: number, dpr: number): void {
      curWidth = width;
      curHeight = height;
      curDpr = dpr;
      if (canvasEl && !disposed) {
        applyBackingSize(curWidth, curHeight, curDpr);
      }
    },

    async render(scene: DotplotRenderScene, state: DotplotRenderFrameState): Promise<void> {
      if (disposed || !canvasEl || !ctx) {
        return;
      }
      if (curWidth <= 0 || curHeight <= 0) {
        return;
      }

      const { style, hoveredVisibleIndex } = state;
      const colors = style.colors;

      ctx.save();
      ctx.setTransform(curDpr, 0, 0, curDpr, 0, 0);

      // Background
      ctx.fillStyle = colors.backgroundColor;
      ctx.fillRect(0, 0, curWidth, curHeight);

      if (scene.status === "suspended") {
        ctx.restore();
        return;
      }

      const pb = scene.plotBounds;

      // Dashed sequence boundary gridlines
      if (scene.gridlines.length > 0) {
        ctx.save();
        ctx.strokeStyle = colors.gridlineStroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (const line of scene.gridlines) {
          if (line.axis === "x") {
            ctx.moveTo(line.pixelPosition, pb.y);
            ctx.lineTo(line.pixelPosition, pb.y + pb.height);
          } else {
            ctx.moveTo(pb.x, line.pixelPosition);
            ctx.lineTo(pb.x + pb.width, line.pixelPosition);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      // Clipped points layer
      const n = scene.visibleCount;
      if (n > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(pb.x, pb.y, pb.width, pb.height);
        ctx.clip();

        const palette = buildColorPaletteHex(scene.colorBy, colors);
        const sx = scene.screenX;
        const sy = scene.screenY;
        const buckets = scene.visibleColorBuckets;
        const r = Math.max(0.75, style.pointRadius);
        const d = r * 2;
        ctx.globalAlpha = style.opacity;

        if (palette.length === 1) {
          ctx.fillStyle = palette[0]!;
          if (n <= CIRCLE_POINT_THRESHOLD) {
            ctx.beginPath();
            for (let i = 0; i < n; i++) {
              const x = sx[i]!;
              const y = sy[i]!;
              ctx.moveTo(x + r, y);
              ctx.arc(x, y, r, 0, TWO_PI);
            }
            ctx.fill();
          } else {
            for (let i = 0; i < n; i++) {
              ctx.fillRect(sx[i]! - r, sy[i]! - r, d, d);
            }
          }
        } else {
          // Group point indices by color bucket to minimize fillStyle switches
          const bucketCount = palette.length;
          const counts = new Uint32Array(bucketCount);
          for (let i = 0; i < n; i++) {
            const b = buckets[i]!;
            counts[b] = counts[b]! + 1;
          }
          const offsets = new Uint32Array(bucketCount + 1);
          for (let b = 0; b < bucketCount; b++) {
            offsets[b + 1] = offsets[b]! + counts[b]!;
          }
          const grouped = new Uint32Array(n);
          const cursor = offsets.slice(0, bucketCount);
          for (let i = 0; i < n; i++) {
            const b = buckets[i]!;
            const pos = cursor[b]!;
            grouped[pos] = i;
            cursor[b] = pos + 1;
          }

          for (let b = 0; b < bucketCount; b++) {
            const start = offsets[b]!;
            const end = offsets[b + 1]!;
            if (start === end) continue;
            ctx.fillStyle = palette[b]!;
            if (n <= CIRCLE_POINT_THRESHOLD) {
              ctx.beginPath();
              for (let k = start; k < end; k++) {
                const idx = grouped[k]!;
                const x = sx[idx]!;
                const y = sy[idx]!;
                ctx.moveTo(x + r, y);
                ctx.arc(x, y, r, 0, TWO_PI);
              }
              ctx.fill();
            } else {
              for (let k = start; k < end; k++) {
                const idx = grouped[k]!;
                ctx.fillRect(sx[idx]! - r, sy[idx]! - r, d, d);
              }
            }
          }
        }

        // Hovered point highlight ring
        if (hoveredVisibleIndex >= 0 && hoveredVisibleIndex < n) {
          const hx = sx[hoveredVisibleIndex]!;
          const hy = sy[hoveredVisibleIndex]!;
          const hr = Math.max(4, r + 2.5);
          ctx.globalAlpha = 1;
          ctx.fillStyle = colors.hoverFill;
          ctx.strokeStyle = colors.hoverStroke;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(hx, hy, hr, 0, TWO_PI);
          ctx.fill();
          ctx.stroke();
        }

        ctx.restore();
      }

      // Plot frame border
      ctx.strokeStyle = colors.frameStroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(pb.x, pb.y, pb.width, pb.height);

      // Empty state text
      if (scene.emptyLabel !== null) {
        ctx.fillStyle = colors.emptyLabelColor;
        ctx.font = "500 13px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(scene.emptyLabel, pb.x + pb.width * 0.5, pb.y + pb.height * 0.5);
      }

      ctx.restore();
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
        if (canvasEl.parentNode) {
          canvasEl.parentNode.removeChild(canvasEl);
        }
      }
      canvasEl = null;
      ctx = null;
    },
  };
}
