import {
  serializeMicroSvg,
  type FeatureRef,
  type MicroGeometry,
  type MicroTrack,
  type PreparedDataset,
} from "@synvista/core";
import { drawMicroSceneToCanvas2D } from "./backends/micro-canvas2d.js";
import {
  renderOffscreenPng,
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
  const mergedLabels = resolveChartSequenceLabels(context.prepared, context.sequenceLabels);
  const { plotLeft } = microPlotFrame(geometry);
  const visible: string[] = [];
  const zoom = context.zoom;
  if (zoom.scale !== 1 || zoom.translateX !== 0) {
    for (const track of [geometry.queryTrack, geometry.subjectTrack]) {
      if (!track) continue;
      const x0 = microLayoutToScreenX(track.x, plotLeft, zoom);
      const start = Math.max(
        track.domainStart,
        Math.floor(track.domainStart - x0 / (track.scale * zoom.scale)),
      );
      const end = Math.min(
        track.domainEnd,
        Math.ceil(track.domainStart + (geometry.width - x0) / (track.scale * zoom.scale)),
      );
      visible.push(
        `Visible bp · ${track.side} ${start < end ? `[${start},${end})` : "off screen"}`,
      );
    }
  }
  const tracks = [geometry.queryTrack, geometry.subjectTrack].filter(
    (t): t is MicroTrack => t !== null,
  );

  return renderOffscreenPng({
    ownerDocument: context.ownerDocument,
    cssWidth: geometry.width,
    cssHeight: geometry.height,
    scale: norm.scale,
    background: norm.background,
    draw(ctx) {
      if (norm.includeLabels)
        drawFigureKey(
          ctx,
          geometry,
          [
            `${geometry.scaleMode} bp · ${geometry.regionMode} · ${context.zoom.scale}×`,
            ...visible,
            `${geometry.glyph === "arrow" ? "Arrows: strand" : "Boxes: strand hidden"} · dashed: unknown`,
            `Twist: reverse${context.focusedFeature ? ` · Focus: ${context.focusedFeature.featureId}` : ""}`,
            ...(frameState.selectedPairId || frameState.selectedFeature
              ? [`Selected: ${frameState.selectedPairId ?? frameState.selectedFeature?.featureId}`]
              : []),
          ],
          norm.labelColor,
          norm.fontFamily,
        );
      drawMicroSceneToCanvas2D(ctx, geometry, frameState, {
        background: null,
        includeTicks: norm.includeTicks,
      });

      // Draw crisp vector text labels, ticks, and empty-state label onto offscreen Canvas 2D
      for (const track of tracks) {
        if (norm.includeTicks && norm.includeTickLabels) {
          ctx.save();
          ctx.font = `400 ${Math.max(13, norm.fontSize - 1)}px ${norm.fontFamily}`;
          ctx.fillStyle = context.style.colors.tickLabelColor;
          ctx.textAlign = "center";
          ctx.textBaseline = track.side === "query" ? "bottom" : "top";
          let lastRight = -Infinity;
          for (const tick of track.ticks) {
            const tx = microLayoutToScreenX(tick.x, plotLeft, context.zoom);
            const half = tick.label.length * Math.max(4, norm.fontSize * 0.34);
            if (tx - half < Math.max(lastRight + 6, 0) || tx + half > geometry.width) continue;
            lastRight = tx + half;
            ctx.fillText(tick.label, tx, tick.labelY);
          }
          ctx.restore();
        }

        if (norm.includeLabels) {
          const seqLabel = resolveTrackLabel(track, mergedLabels);
          const labelText = fitLabel(
            `${track.side}: ${seqLabel} [${track.region.start},${track.region.end})`,
            geometry.width - track.x - 8,
            norm.fontSize,
          );
          const labelY =
            track.side === "query"
              ? Math.max(14, track.axisY - 34)
              : Math.min(geometry.height - 8, track.axisY + 40);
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
    },
  });
}
import { drawFigureKey, fitLabel } from "./figure-key.js";
