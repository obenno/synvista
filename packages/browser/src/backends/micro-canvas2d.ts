import type {
  GeometryPathCommand,
  MicroFeatureGlyph,
  MicroGeometry,
  MicroPoint,
} from "@axonflux/synvista-core";
import {
  buildMicroRibbonScreenCommands,
  createMicroFeatureLookup,
  microLayoutToScreenX,
  microPlotFrame,
  sameFeatureRef,
  transformMicroFeaturePoints,
} from "../micro-math.js";
import type { MicroRenderFrameState, ResolvedMicroChartStyle } from "../micro-types.js";
import type { RendererAdapter, RendererCallbacks, RendererInitResult } from "../renderer-types.js";

function traceCommands(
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

function tracePolygon(ctx: CanvasRenderingContext2D, points: readonly MicroPoint[]): void {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i]!.x, points[i]!.y);
  }
  ctx.closePath();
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

export function drawMicroSceneToCanvas2D(
  ctx: CanvasRenderingContext2D,
  geometry: MicroGeometry,
  state: MicroRenderFrameState,
  options?: {
    readonly background?: string | null;
    readonly includeTicks?: boolean;
  },
): void {
  const { style, zoom } = state;
  const bg = options?.background !== undefined ? options.background : style.colors.backgroundColor;
  if (bg !== null) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, geometry.width, geometry.height);
  }
  if (geometry.status !== "ready") return;

  const { plotLeft } = microPlotFrame(geometry);
  const featureLookup = createMicroFeatureLookup(geometry);

  // 1. Ribbons (nonzero fill rule for exact twisted opposite-strand rendering)
  for (const ribbon of geometry.ribbons) {
    const { commands: cmds } = buildMicroRibbonScreenCommands(
      geometry,
      ribbon,
      plotLeft,
      zoom,
      featureLookup,
    );
    const isSelectedRibbon = ribbon.pairId === state.selectedPairId;
    const isHoveredRibbon = !isSelectedRibbon && ribbon.pairId === state.hoveredPairId;
    const ribbonOpacity = isSelectedRibbon
      ? Math.min(0.85, style.opacity + 0.3)
      : isHoveredRibbon
        ? Math.min(0.75, style.opacity + 0.2)
        : style.opacity;
    const fill = ribbonFillHex(ribbon.orientation, style);
    traceCommands(ctx, cmds);
    ctx.save();
    ctx.globalAlpha = ribbonOpacity;
    ctx.fillStyle = fill;
    ctx.fill("nonzero");
    ctx.restore();

    if (ribbon.dashed) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = style.colors.unknownRibbonStroke;
      ctx.lineWidth = Math.max(1, style.subpixelOutlineWidth);
      traceCommands(ctx, cmds);
      ctx.stroke();
      ctx.restore();
    } else if (ribbon.subpixel) {
      ctx.save();
      ctx.strokeStyle = fill;
      ctx.lineWidth = Math.max(1, style.subpixelOutlineWidth);
      ctx.globalAlpha = Math.min(1, style.opacity + 0.25);
      traceCommands(ctx, cmds);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2. Axes and base-pair ticks
  const tracks = [geometry.queryTrack, geometry.subjectTrack].filter(
    (t): t is NonNullable<typeof t> => t !== null,
  );
  if (tracks.length > 0) {
    ctx.save();
    ctx.strokeStyle = style.colors.axisStroke;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (const track of tracks) {
      const x0 = microLayoutToScreenX(track.x, plotLeft, zoom);
      const x1 = microLayoutToScreenX(track.x + track.width, plotLeft, zoom);
      ctx.moveTo(x0, track.axisY);
      ctx.lineTo(x1, track.axisY);
      if (options?.includeTicks !== false) {
        for (const tick of track.ticks) {
          const tx = microLayoutToScreenX(tick.x, plotLeft, zoom);
          ctx.moveTo(tx, tick.y1);
          ctx.lineTo(tx, tick.y2);
        }
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // 3. Features (arrow/rect polygons)
  const allFeatures = [...geometry.queryFeatures, ...geometry.subjectFeatures];
  for (const feature of allFeatures) {
    const isFocused = sameFeatureRef(state.focusedFeature, {
      annotationSetId: feature.annotationSetId,
      featureId: feature.featureId,
    });
    const fill = featureFillHex(feature, style, isFocused);
    const pts = transformMicroFeaturePoints(feature, plotLeft, zoom);
    const minX = Math.min(...pts.map((p) => p.x));
    const maxX = Math.max(...pts.map((p) => p.x));

    ctx.save();
    ctx.fillStyle = fill;
    if (maxX - minX >= 0.5 && feature.height > 0) {
      tracePolygon(ctx, pts);
      ctx.fill();
    } else if (feature.height > 0) {
      ctx.fillRect(minX, feature.y, Math.max(1, style.subpixelOutlineWidth), feature.height);
    }

    if (isFocused) {
      ctx.strokeStyle = style.colors.focusedFeatureStroke;
      ctx.lineWidth = 2.25;
      tracePolygon(ctx, pts);
      ctx.stroke();
    } else if (feature.strand === "unknown") {
      ctx.setLineDash([3, 2]);
      ctx.strokeStyle = style.colors.unknownFeatureStroke;
      ctx.lineWidth = 1.25;
      tracePolygon(ctx, pts);
      ctx.stroke();
    } else {
      ctx.strokeStyle = style.colors.featureStroke;
      ctx.lineWidth = 0.75;
      ctx.globalAlpha = 0.7;
      tracePolygon(ctx, pts);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Hover & selection highlights
  const strokePair = (pairId: string | null, colorHex: string, width: number): void => {
    if (!pairId) return;
    const ribbon = geometry.ribbons.find((r) => r.pairId === pairId);
    if (!ribbon) return;
    const { commands: cmds } = buildMicroRibbonScreenCommands(
      geometry,
      ribbon,
      plotLeft,
      zoom,
      featureLookup,
    );
    ctx.save();
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = width;
    traceCommands(ctx, cmds);
    ctx.stroke();
    ctx.restore();
  };

  if (state.hoveredPairId && state.hoveredPairId !== state.selectedPairId) {
    strokePair(state.hoveredPairId, style.colors.hoverStroke, 1.5);
  }
  strokePair(state.selectedPairId, style.colors.selectedStroke, 2);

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
    ctx.save();
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = width;
    tracePolygon(ctx, pts);
    ctx.stroke();
    ctx.restore();
  };

  if (state.hoveredFeature && !sameFeatureRef(state.hoveredFeature, state.selectedFeature)) {
    strokeFeature(state.hoveredFeature, style.colors.hoverStroke, 1.75);
  }
  strokeFeature(state.selectedFeature, style.colors.selectedStroke, 2.5);
}

export function createMicroCanvas2DAdapter(): RendererAdapter<
  MicroGeometry,
  MicroRenderFrameState
> {
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;

  const applyDimensions = (width: number, height: number, dpr: number): void => {
    curWidth = width;
    curHeight = height;
    curDpr = dpr;
    if (!canvas) return;
    const backingW = width > 0 ? Math.max(1, Math.round(width * dpr)) : 0;
    const backingH = height > 0 ? Math.max(1, Math.round(height * dpr)) : 0;
    if (canvas.width !== backingW) canvas.width = backingW;
    if (canvas.height !== backingH) canvas.height = backingH;
    canvas.style.width = `${Math.max(0, width)}px`;
    canvas.style.height = `${Math.max(0, height)}px`;
    canvas.style.display = width <= 0 || height <= 0 ? "none" : "block";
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
          reason: "Canvas 2D micro adapter has already been disposed.",
        };
      }
      const doc = host.ownerDocument;
      if (!doc || typeof doc.createElement !== "function") {
        return { supported: false, activeBackend: null, reason: "Missing ownerDocument." };
      }
      const el = doc.createElement("canvas");
      el.setAttribute("data-backend", "canvas2d");
      el.setAttribute("data-view", "micro");
      const context = typeof el.getContext === "function" ? el.getContext("2d") : null;
      if (!context) {
        return { supported: false, activeBackend: null, reason: "Canvas 2D context unavailable." };
      }
      canvas = el;
      ctx = context;
      applyDimensions(size.width, size.height, dpr);
      host.replaceChildren(el);
      return { supported: true, activeBackend: "canvas2d", reason: null };
    },

    async render(geometry: MicroGeometry, state: MicroRenderFrameState): Promise<void> {
      if (disposed || !ctx || !canvas) return;
      if (curWidth <= 0 || curHeight <= 0) return;
      ctx.save();
      ctx.setTransform(curDpr, 0, 0, curDpr, 0, 0);
      ctx.clearRect(0, 0, curWidth, curHeight);
      drawMicroSceneToCanvas2D(ctx, geometry, state);
      ctx.restore();
    },

    resize(width: number, height: number, dpr: number): void {
      applyDimensions(width, height, dpr);
    },

    getCanvas(): HTMLCanvasElement | null {
      return canvas;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
        canvas.remove();
        canvas = null;
      }
      ctx = null;
    },
  };
}
