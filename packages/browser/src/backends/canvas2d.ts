import type {
  GeometryPathCommand,
  GeometryRibbon,
  ParallelGeometry,
} from "@axonflux/synvista-core";
import type {
  RenderFrameState,
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
} from "../renderer-types.js";
import { getRibbonFillHex } from "../validation.js";

interface CanvasPathTarget {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  closePath(): void;
}

function tracePathCommands(
  target: CanvasPathTarget,
  commands: readonly GeometryPathCommand[],
): void {
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        target.moveTo(cmd.x, cmd.y);
        break;
      case "L":
        target.lineTo(cmd.x, cmd.y);
        break;
      case "C":
        target.bezierCurveTo(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.x, cmd.y);
        break;
      case "Z":
        target.closePath();
        break;
    }
  }
}

function buildPath2D(commands: readonly GeometryPathCommand[]): Path2D | null {
  if (typeof globalThis.Path2D === "undefined") return null;
  const path = new globalThis.Path2D();
  tracePathCommands(path, commands);
  return path;
}

function traceCommandsOnContext(
  ctx: CanvasRenderingContext2D,
  commands: readonly GeometryPathCommand[],
): void {
  ctx.beginPath();
  tracePathCommands(ctx, commands);
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  if (r <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

export function createCanvas2DAdapter(): RendererAdapter {
  let canvasEl: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;

  let lastGeometry: ParallelGeometry | null = null;

  let cachedPaths: Array<Path2D | null> = [];
  let pathByBlockId = new Map<string, Path2D | null>();
  let ribbonByBlockId = new Map<string, GeometryRibbon>();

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

    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i]!;
      const p = buildPath2D(r.commands);
      cachedPaths[i] = p;
      pathByBlockId.set(r.blockId, p);
      ribbonByBlockId.set(r.blockId, r);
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

    // 1. Ribbons in supplied drawing order with nonzero winding and configured opacity
    const ribbons = geometry.ribbons;
    for (let i = 0; i < ribbons.length; i++) {
      const ribbon = ribbons[i]!;
      const path = cachedPaths[i] ?? null;
      const isSelected = ribbon.blockId === state.selectedBlockId;
      const isHovered = !isSelected && ribbon.blockId === state.hoveredBlockId;
      const fillHex =
        isSelected && style.colors.selectedFill
          ? style.colors.selectedFill
          : isHovered && style.colors.hoverFill
            ? style.colors.hoverFill
            : getRibbonFillHex(ribbon, style);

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

    // 2. Hover and selection stroke overlays (outline-only default or contrasting stroke)
    ctx.globalAlpha = 1;
    if (state.hoveredBlockId && state.hoveredBlockId !== state.selectedBlockId) {
      const hr = ribbonByBlockId.get(state.hoveredBlockId);
      if (hr && (!style.colors.hoverFill || style.colors.hoverStroke !== style.colors.hoverFill)) {
        ctx.strokeStyle = style.colors.hoverStroke;
        ctx.lineWidth = 2;
        strokeRibbonPath(pathByBlockId.get(state.hoveredBlockId) ?? null, hr);
      }
    }
    if (state.selectedBlockId) {
      const sr = ribbonByBlockId.get(state.selectedBlockId);
      if (
        sr &&
        (!style.colors.selectedFill || style.colors.selectedStroke !== style.colors.selectedFill)
      ) {
        ctx.strokeStyle = style.colors.selectedStroke;
        ctx.lineWidth = 2.5;
        strokeRibbonPath(pathByBlockId.get(state.selectedBlockId) ?? null, sr);
      }
    }

    // 3. Sequence tracks drawn on top of ribbons and highlight overlays
    for (const track of geometry.tracks) {
      const w = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
      if (w <= 0 || track.height <= 0) continue;
      ctx.globalAlpha = style.trackOpacity;
      ctx.fillStyle =
        track.side === "query" ? style.colors.trackQueryFill : style.colors.trackSubjectFill;
      if (style.trackCornerRadius > 0) {
        traceRoundedRect(ctx, track.x, track.y, w, track.height, style.trackCornerRadius);
        ctx.fill();
        if (style.trackStrokeWidth > 0) {
          ctx.strokeStyle = style.colors.trackStroke;
          ctx.lineWidth = style.trackStrokeWidth;
          ctx.stroke();
        }
      } else {
        ctx.fillRect(track.x, track.y, w, track.height);
        if (style.trackStrokeWidth > 0) {
          ctx.strokeStyle = style.colors.trackStroke;
          ctx.lineWidth = style.trackStrokeWidth;
          ctx.strokeRect(track.x, track.y, w, track.height);
        }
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

    async render(geometry: ParallelGeometry, state: RenderFrameState): Promise<void> {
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
      ribbonByBlockId.clear();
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
