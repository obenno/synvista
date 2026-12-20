import {
  serializeMicroSvg,
  type FeatureRef,
  type MicroGeometry,
  type MicroTrack,
  type PreparedDataset,
} from "@synvista/core";
import { drawMicroSceneToCanvas2D } from "./backends/micro-canvas2d.js";
import {
  resolveChartSequenceLabels,
  validatePngExportOptions,
  validateSvgExportOptions,
} from "./export.js";
import { microLayoutToScreenX, microPlotFrame } from "./micro-math.js";
import type {
  MicroRenderFrameState,
  MicroZoomState,
  ResolvedMicroChartStyle,
} from "./micro-types.js";
import type {
  BrowserResult,
  ChartPngExportOptions,
  ChartPngExportResult,
  ChartSvgExportOptions,
  ChartSvgExportResult,
} from "./types.js";
import {
  failResult,
  fromCoreDiagnostic,
  makeDiagnostic,
  okResult,
  qualifiedSequenceKey,
} from "./validation.js";

const MAX_EXPORT_CANVAS_EDGE = 16384;
const MAX_EXPORT_CANVAS_PIXELS = 67_108_864;

function resolveTrackLabel(
  track: MicroTrack,
  sequenceLabels: Readonly<Record<string, string>>,
): string {
  const qualified = qualifiedSequenceKey(track.sequence.assemblyId, track.sequence.sequenceId);
  if (Object.hasOwn(sequenceLabels, qualified)) return sequenceLabels[qualified]!;
  if (Object.hasOwn(sequenceLabels, track.sequence.sequenceId)) {
    return sequenceLabels[track.sequence.sequenceId]!;
  }
  return track.label ?? track.sequence.sequenceId;
}

function createOffscreenCanvas2D(
  doc: Document | null,
  pixelWidth: number,
  pixelHeight: number,
): BrowserResult<{ readonly canvas: HTMLCanvasElement; readonly ctx: CanvasRenderingContext2D }> {
  const targetDoc = doc ?? (typeof globalThis.document === "object" ? globalThis.document : null);
  if (!targetDoc || typeof targetDoc.createElement !== "function") {
    return failResult([
      makeDiagnostic("export-failed", "error", [], "Canvas 2D PNG export requires a DOM document."),
    ]);
  }
  const canvas = targetDoc.createElement("canvas");
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
  if (!ctx) {
    return failResult([
      makeDiagnostic(
        "export-failed",
        "error",
        [],
        "Unable to acquire offscreen Canvas 2D context for PNG export.",
      ),
    ]);
  }
  return okResult({ canvas, ctx });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<BrowserResult<Blob>> {
  if (typeof canvas.toBlob === "function") {
    return new Promise<BrowserResult<Blob>>((resolve) => {
      try {
        canvas.toBlob((blob) => {
          if (blob && blob.size > 0) {
            resolve(okResult(blob));
          } else {
            resolve(
              failResult([
                makeDiagnostic(
                  "export-failed",
                  "error",
                  [],
                  "Offscreen canvas failed to encode PNG blob.",
                ),
              ]),
            );
          }
        }, "image/png");
      } catch (err) {
        resolve(
          failResult([
            makeDiagnostic(
              "export-failed",
              "error",
              [],
              `PNG encoding threw: ${err instanceof Error ? err.message : String(err)}`,
            ),
          ]),
        );
      }
    });
  }
  return Promise.resolve(
    failResult([makeDiagnostic("export-failed", "error", [], "Canvas toBlob is unavailable.")]),
  );
}

export interface MicroExportContext {
  readonly geometry: MicroGeometry;
  readonly prepared: PreparedDataset;
  readonly style: ResolvedMicroChartStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly selectedFeature: FeatureRef | null;
  readonly focusedFeature: FeatureRef | null;
  readonly selectedPairId: string | null;
  readonly zoom: MicroZoomState;
  readonly ownerDocument: Document | null;
}

export function exportMicroSvg(
  context: MicroExportContext,
  options?: ChartSvgExportOptions,
): BrowserResult<ChartSvgExportResult> {
  const optRes = validateSvgExportOptions(options, context.style.colors.backgroundColor, 12);
  if (!optRes.ok) return optRes;
  const norm = optRes.value;

  const mergedLabels = resolveChartSequenceLabels(context.prepared, context.sequenceLabels);
  const coreRes = serializeMicroSvg(context.geometry, {
    ...(norm.title !== undefined ? { title: norm.title } : {}),
    ...(norm.description !== undefined ? { description: norm.description } : {}),
    background: norm.background,
    ...(norm.font !== undefined ? { font: norm.font } : {}),
    colors: {
      forwardFeatureFill: context.style.colors.forwardFeatureFill,
      reverseFeatureFill: context.style.colors.reverseFeatureFill,
      unknownFeatureFill: context.style.colors.unknownFeatureFill,
      unknownFeatureStroke: context.style.colors.unknownFeatureStroke,
      featureStroke: context.style.colors.featureStroke,
      forwardRibbonFill: context.style.colors.forwardRibbonFill,
      reverseRibbonFill: context.style.colors.reverseRibbonFill,
      unknownRibbonFill: context.style.colors.unknownRibbonFill,
      unknownRibbonStroke: context.style.colors.unknownRibbonStroke,
      axisStroke: context.style.colors.axisStroke,
      tickLabelColor: context.style.colors.tickLabelColor,
      labelColor: context.style.colors.labelColor,
      hoverStroke: context.style.colors.hoverStroke,
      selectedStroke: context.style.colors.selectedStroke,
      focusedFeatureFill: context.style.colors.focusedFeatureFill,
      focusedFeatureStroke: context.style.colors.focusedFeatureStroke,
      backgroundColor: context.style.colors.backgroundColor,
    },
    opacity: context.style.opacity,
    subpixelOutlineWidth: context.style.subpixelOutlineWidth,
    selectedFeatureRef: norm.includeSelection ? context.selectedFeature : null,
    selectedPairId: norm.includeSelection ? context.selectedPairId : null,
    focusedFeatureRef: context.focusedFeature,
    sequenceLabels: mergedLabels,
    includeLabels: norm.includeLabels,
    includeTicks: norm.includeTicks,
    includeTickLabels: norm.includeTickLabels,
    zoom: { scale: context.zoom.scale, translateX: context.zoom.translateX },
  });

  if (!coreRes.ok) {
    return failResult(coreRes.diagnostics.map(fromCoreDiagnostic));
  }
  return okResult(coreRes.value);
}

export async function exportMicroPng(
  context: MicroExportContext,
  options?: ChartPngExportOptions,
): Promise<BrowserResult<ChartPngExportResult>> {
  const { geometry } = context;
  if (geometry.status !== "ready" || geometry.width <= 0 || geometry.height <= 0) {
    return failResult([
      makeDiagnostic(
        "insufficient-size",
        "error",
        [],
        "Cannot export PNG while microsynteny chart is suspended.",
      ),
    ]);
  }

  const optRes = validatePngExportOptions(options, context.style.colors.backgroundColor, 12);
  if (!optRes.ok) return optRes;
  const norm = optRes.value;

  const pixelWidth = Math.max(1, Math.round(geometry.width * norm.scale));
  const pixelHeight = Math.max(1, Math.round(geometry.height * norm.scale));
  if (
    pixelWidth > MAX_EXPORT_CANVAS_EDGE ||
    pixelHeight > MAX_EXPORT_CANVAS_EDGE ||
    pixelWidth * pixelHeight > MAX_EXPORT_CANVAS_PIXELS
  ) {
    return failResult([
      makeDiagnostic(
        "resource-limit",
        "error",
        ["scale"],
        `Requested PNG export dimensions (${pixelWidth}x${pixelHeight}) exceed safe canvas limits.`,
      ),
    ]);
  }

  const surfaceRes = createOffscreenCanvas2D(context.ownerDocument, pixelWidth, pixelHeight);
  if (!surfaceRes.ok) return surfaceRes;
  const { canvas, ctx } = surfaceRes.value;

  try {
    const frameState: MicroRenderFrameState = {
      hoveredFeature: null,
      selectedFeature: norm.includeSelection ? context.selectedFeature : null,
      focusedFeature: context.focusedFeature,
      hoveredPairId: null,
      selectedPairId: norm.includeSelection ? context.selectedPairId : null,
      zoom: context.zoom,
      style: context.style,
      generation: 0,
    };

    ctx.save();
    ctx.setTransform(norm.scale, 0, 0, norm.scale, 0, 0);
    drawMicroSceneToCanvas2D(ctx, geometry, frameState, {
      background: norm.background,
      includeTicks: norm.includeTicks,
    });

    // Draw crisp vector text labels, ticks, and empty-state label onto offscreen Canvas 2D
    const mergedLabels = resolveChartSequenceLabels(context.prepared, context.sequenceLabels);
    const { plotLeft } = microPlotFrame(geometry);
    const tracks = [geometry.queryTrack, geometry.subjectTrack].filter(
      (t): t is MicroTrack => t !== null,
    );

    for (const track of tracks) {
      if (norm.includeTicks && norm.includeTickLabels) {
        ctx.save();
        ctx.font = `400 ${Math.max(9, norm.fontSize - 2)}px ${norm.fontFamily}`;
        ctx.fillStyle = context.style.colors.tickLabelColor;
        ctx.textAlign = "center";
        ctx.textBaseline = track.side === "query" ? "bottom" : "top";
        for (const tick of track.ticks) {
          const tx = microLayoutToScreenX(tick.x, plotLeft, context.zoom);
          if (tx < -40 || tx > geometry.width + 40) continue;
          ctx.fillText(tick.label, tx, tick.labelY);
        }
        ctx.restore();
      }

      if (norm.includeLabels) {
        const seqLabel = resolveTrackLabel(track, mergedLabels);
        const labelText = `${seqLabel}: ${track.region.start}–${track.region.end}`;
        const labelY =
          track.side === "query"
            ? Math.max(12, track.axisY - 26)
            : Math.min(geometry.height - 6, track.axisY + 28);
        ctx.save();
        ctx.font = `${norm.fontWeight} ${norm.fontSize}px ${norm.fontFamily}`;
        ctx.fillStyle = norm.labelColor;
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(labelText, track.x, labelY);
        ctx.restore();
      }
    }

    if (geometry.emptyLabel !== null) {
      ctx.save();
      ctx.font = `500 ${norm.fontSize + 1}px ${norm.fontFamily}`;
      ctx.fillStyle = "#475569";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(geometry.emptyLabel, geometry.width / 2, geometry.height / 2);
      ctx.restore();
    }

    ctx.restore();

    const blobRes = await canvasToPngBlob(canvas);
    if (!blobRes.ok) return blobRes;

    return okResult({
      blob: blobRes.value,
      width: pixelWidth,
      height: pixelHeight,
      cssWidth: geometry.width,
      cssHeight: geometry.height,
      scale: norm.scale,
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
