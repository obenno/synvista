import {
  densityBpToX,
  interpolateDensityHexColor,
  serializeDensitySvg,
  type DensityGeometry,
  type PreparedDataset,
} from "@synvista/core";
import type {
  DensityBrushWindow,
  DensityPngExportOptions,
  DensitySvgExportOptions,
  ResolvedDensityStyle,
} from "./density-types.js";
import {
  renderOffscreenPng,
  resolveChartSequenceLabels,
  validatePngExportOptions,
  validateSvgExportOptions,
} from "./export.js";
import type {
  BrowserDiagnostic,
  BrowserResult,
  ChartPngExportResult,
  ChartSvgExportResult,
} from "./types.js";
import {
  failResult,
  fromCoreDiagnostic,
  makeDiagnostic,
  okResult,
  qualifiedSequenceKey,
} from "./validation.js";

function formatInteger(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function resolveDensityDisplayName(
  geometry: DensityGeometry,
  resolvedLabels: Readonly<Record<string, string>>,
): string {
  if (!geometry.sequence) return geometry.side === "query" ? "Query" : "Subject";
  const { assemblyId, sequenceId } = geometry.sequence;
  const qual = qualifiedSequenceKey(assemblyId, sequenceId);
  if (Object.hasOwn(resolvedLabels, qual) && resolvedLabels[qual]!.length > 0) {
    return resolvedLabels[qual]!;
  }
  if (Object.hasOwn(resolvedLabels, sequenceId) && resolvedLabels[sequenceId]!.length > 0) {
    return resolvedLabels[sequenceId]!;
  }
  if (geometry.sequenceLabel !== null && geometry.sequenceLabel.length > 0) {
    return geometry.sequenceLabel;
  }
  return sequenceId;
}

function parseIncludeBrush(raw: unknown, errors: BrowserDiagnostic[]): boolean {
  if (raw === undefined) return true;
  if (typeof raw !== "boolean") {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["includeBrush"],
        "includeBrush must be a boolean.",
      ),
    );
    return true;
  }
  return raw;
}

export function exportDensitySvg(params: {
  readonly prepared: PreparedDataset;
  readonly geometry: DensityGeometry;
  readonly style: ResolvedDensityStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly brushWindow: DensityBrushWindow | null;
  readonly options?: DensitySvgExportOptions;
}): BrowserResult<ChartSvgExportResult> {
  const { prepared, geometry, style, sequenceLabels, brushWindow, options } = params;
  if (geometry.status !== "ready" || !(geometry.width > 0 && geometry.height > 0)) {
    return failResult([
      makeDiagnostic(
        "insufficient-size",
        "error",
        [],
        "Cannot export SVG from a suspended or zero-size density chart.",
      ),
    ]);
  }

  const parsed = validateSvgExportOptions(options, style.colors.backgroundColor, 11);
  if (!parsed.ok) return parsed;

  const extraErrors: BrowserDiagnostic[] = [];
  const includeBrush = parseIncludeBrush(options?.includeBrush, extraErrors);
  if (extraErrors.length > 0) {
    return failResult(extraErrors);
  }

  const opts = parsed.value;
  const mergedLabels = resolveChartSequenceLabels(prepared, sequenceLabels);
  const res = serializeDensitySvg(geometry, {
    ...(opts.title !== undefined ? { title: opts.title } : {}),
    ...(opts.description !== undefined ? { description: opts.description } : {}),
    background: opts.background,
    ...(opts.font !== undefined ? { font: opts.font } : {}),
    sequenceLabels: mergedLabels,
    includeLabels: opts.includeLabels,
    includeTicks: opts.includeTicks,
    includeTickLabels: opts.includeTickLabels,
    includeBrush,
    brushWindow:
      includeBrush && brushWindow !== null
        ? { start: brushWindow.start, end: brushWindow.end }
        : null,
    brushOpacity: style.brushOpacity,
    colors: {
      backgroundColor: style.colors.backgroundColor,
      emptyBinFill: style.colors.emptyBinFill,
      heatmapLow: style.colors.heatmapLow,
      heatmapHigh: style.colors.heatmapHigh,
      barFill: style.colors.barFill,
      barStroke: style.colors.barStroke,
      plotBorder: style.colors.plotBorder,
      axisColor: style.colors.axisColor,
      labelColor: style.colors.labelColor,
      tickLabelColor: style.colors.tickLabelColor,
      brushFill: style.colors.brushFill,
      brushStroke: style.colors.brushStroke,
      emptyLabelColor: style.colors.emptyLabelColor,
    },
  });

  if (!res.ok) {
    return failResult(res.diagnostics.map(fromCoreDiagnostic));
  }
  return okResult(
    {
      svg: res.value.svg,
      width: res.value.width,
      height: res.value.height,
    },
    res.diagnostics.map(fromCoreDiagnostic),
  );
}

export async function exportDensityPng(params: {
  readonly ownerDocument: Document | null;
  readonly prepared: PreparedDataset;
  readonly geometry: DensityGeometry;
  readonly style: ResolvedDensityStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly brushWindow: DensityBrushWindow | null;
  readonly options?: DensityPngExportOptions;
}): Promise<BrowserResult<ChartPngExportResult>> {
  const { ownerDocument, prepared, geometry, style, sequenceLabels, brushWindow, options } = params;
  if (geometry.status !== "ready" || !(geometry.width > 0 && geometry.height > 0)) {
    return failResult([
      makeDiagnostic(
        "insufficient-size",
        "error",
        [],
        "Cannot export PNG from a suspended or zero-size density chart.",
      ),
    ]);
  }

  const parsed = validatePngExportOptions(options, style.colors.backgroundColor, 11);
  if (!parsed.ok) return parsed;

  const extraErrors: BrowserDiagnostic[] = [];
  const includeBrush = parseIncludeBrush(options?.includeBrush, extraErrors);
  if (extraErrors.length > 0) {
    return failResult(extraErrors);
  }

  const opts = parsed.value;
  const mergedLabels = resolveChartSequenceLabels(prepared, sequenceLabels);
  const { colors, brushOpacity } = style;

  return renderOffscreenPng({
    ownerDocument,
    cssWidth: geometry.width,
    cssHeight: geometry.height,
    scale: opts.scale,
    background: opts.background,
    draw(ctx) {
      if (opts.includeLabels && geometry.domain)
        drawFigureKey(
          ctx,
          geometry,
          [
            `${geometry.metric === "feature-count" ? "Features" : "Anchors"}: ${geometry.totalCount} · 0–${geometry.maxCount} per bin`,
            `${geometry.extentBasis}${includeBrush && brushWindow ? ` · Brush [${brushWindow.start},${brushWindow.end}) bp` : ""}`,
          ],
          opts.labelColor,
          opts.fontFamily,
        );
      const plot = geometry.plotArea;

      if (geometry.domain !== null) {
        // 1. Plot frame background & density bins
        ctx.globalAlpha = 1;
        ctx.fillStyle = colors.emptyBinFill;
        ctx.fillRect(plot.x, plot.y, plot.width, plot.height);

        if (geometry.displayMode === "heatmap") {
          for (const bin of geometry.bins) {
            ctx.fillStyle =
              bin.count === 0
                ? colors.emptyBinFill
                : interpolateDensityHexColor(colors.heatmapLow, colors.heatmapHigh, bin.normalized);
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

        ctx.strokeStyle = colors.plotBorder;
        ctx.lineWidth = 1;
        ctx.strokeRect(plot.x, plot.y, plot.width, plot.height);

        // 2. Active brush overlay
        if (includeBrush && brushWindow !== null) {
          const x0 = densityBpToX(geometry, brushWindow.start);
          const x1 = densityBpToX(geometry, brushWindow.end);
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

        // 3. Horizontal genomic axis and tick labels
        if (opts.includeTicks) {
          ctx.globalAlpha = 1;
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

          if (opts.includeTickLabels) {
            ctx.font = `400 15px ${opts.fontFamily}`;
            ctx.fillStyle = colors.tickLabelColor;
            ctx.textBaseline = "top";
            let lastRight = Number.NEGATIVE_INFINITY;
            for (const tick of geometry.ticks) {
              const labelWidth = tick.label.length * 9;
              const leftEdge =
                tick.x <= plot.x + 8
                  ? tick.x
                  : tick.x >= plot.x + plot.width - 8
                    ? tick.x - labelWidth
                    : tick.x - labelWidth / 2;
              if (leftEdge < lastRight + 6) continue;
              ctx.textAlign =
                tick.x <= plot.x + 8
                  ? "left"
                  : tick.x >= plot.x + plot.width - 8
                    ? "right"
                    : "center";
              ctx.fillText(tick.label, tick.x, geometry.axisY + 6);
              lastRight = leftEdge + labelWidth;
            }
          }
        }

        // 4. Header & Y-max labels
        if (opts.includeLabels) {
          const seqName = resolveDensityDisplayName(geometry, mergedLabels);
          const headerText = fitLabel(
            `${geometry.side}: ${seqName} · [${geometry.domain.start},${geometry.domain.end}) bp`,
            plot.width - (geometry.displayMode === "bars" ? 70 : 0),
            opts.fontSize,
          );
          ctx.globalAlpha = 1;
          ctx.font = `${opts.fontWeight} ${opts.fontSize * 1.22}px ${opts.fontFamily}`;
          ctx.fillStyle = opts.labelColor;
          ctx.textAlign = "left";
          ctx.textBaseline = "alphabetic";
          ctx.fillText(headerText, plot.x, Math.max(12, plot.y - 6));
          ctx.font = `400 15px ${opts.fontFamily}`;
          ctx.textAlign = "center";
          for (const bin of geometry.bins)
            if (bin.count === 0 && bin.width >= 14 && plot.height >= 18)
              ctx.fillText("0", bin.x + bin.width / 2, plot.y + plot.height / 2 + 4);

          if (geometry.displayMode === "bars") {
            ctx.font = `400 14px ${opts.fontFamily}`;
            ctx.fillStyle = colors.tickLabelColor;
            ctx.textAlign = "right";
            ctx.fillText(
              `max ${formatInteger(geometry.maxCount)}`,
              plot.x + plot.width,
              Math.max(12, plot.y - 6),
            );
          }
        }
      }

      if (geometry.emptyLabel !== null) {
        ctx.globalAlpha = 1;
        ctx.font = `400 13px ${opts.fontFamily}`;
        ctx.fillStyle = colors.emptyLabelColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(geometry.emptyLabel, geometry.width / 2, geometry.height / 2);
      }
    },
  });
}
import { drawFigureKey, fitLabel } from "./figure-key.js";
