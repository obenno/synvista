import { densityBpToX, interpolateDensityHexColor } from "./layout-density.js";
import { diagnostic, failure, operationError, success } from "./results.js";
import {
  DEFAULT_SVG_FONT_FAMILY,
  SVG_HEX_COLOR_PATTERN,
  svgDocument,
  svgElement,
  svgLayer,
  keyedLayers,
  fitLabel,
  svgText,
  type SvgExportArtifact,
  type SvgSerializeBaseOptions,
} from "./svg.js";
import type { DensityGeometry, Diagnostic, Result } from "./types.js";

export interface DensitySvgColors {
  readonly backgroundColor?: string;
  readonly emptyBinFill?: string;
  readonly heatmapLow?: string;
  readonly heatmapHigh?: string;
  readonly barFill?: string;
  readonly barStroke?: string;
  readonly plotBorder?: string;
  readonly axisColor?: string;
  readonly labelColor?: string;
  readonly tickLabelColor?: string;
  readonly brushFill?: string;
  readonly brushStroke?: string;
  readonly emptyLabelColor?: string;
}

export interface DensitySvgBrushWindow {
  readonly start: number;
  readonly end: number;
}

export interface DensitySvgOptions extends SvgSerializeBaseOptions {
  readonly colors?: DensitySvgColors;
  readonly brushWindow?: DensitySvgBrushWindow | null;
  readonly brushOpacity?: number;
  readonly includeBrush?: boolean;
  readonly includeTicks?: boolean;
  readonly includeTickLabels?: boolean;
  readonly includeEmptyLabel?: boolean;
}

export const DEFAULT_DENSITY_SVG_COLORS: Readonly<Required<DensitySvgColors>> = Object.freeze({
  backgroundColor: "#ffffff",
  emptyBinFill: "#f8fafc",
  heatmapLow: "#ede9fe",
  heatmapHigh: "#5b21b6",
  barFill: "#6d28d9",
  barStroke: "#4c1d95",
  plotBorder: "#cbd5e1",
  axisColor: "#334155",
  labelColor: "#0f172a",
  tickLabelColor: "#475569",
  brushFill: "#2563eb",
  brushStroke: "#1d4ed8",
  emptyLabelColor: "#475569",
});

const DEFAULT_BRUSH_OPACITY = 0.22;

const COLOR_KEYS: readonly (keyof DensitySvgColors)[] = [
  "backgroundColor",
  "emptyBinFill",
  "heatmapLow",
  "heatmapHigh",
  "barFill",
  "barStroke",
  "plotBorder",
  "axisColor",
  "labelColor",
  "tickLabelColor",
  "brushFill",
  "brushStroke",
  "emptyLabelColor",
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidHex(value: unknown): value is string {
  return typeof value === "string" && SVG_HEX_COLOR_PATTERN.test(value);
}

function resolveSequenceLabel(
  geometry: DensityGeometry,
  sequenceLabels: Readonly<Record<string, string>> | undefined,
): string {
  if (!geometry.sequence) return geometry.side === "query" ? "Query" : "Subject";
  const { assemblyId, sequenceId } = geometry.sequence;
  if (sequenceLabels) {
    const qual = `${assemblyId}\0${sequenceId}`;
    if (Object.hasOwn(sequenceLabels, qual) && sequenceLabels[qual]!.length > 0) {
      return sequenceLabels[qual]!;
    }
    if (Object.hasOwn(sequenceLabels, sequenceId) && sequenceLabels[sequenceId]!.length > 0) {
      return sequenceLabels[sequenceId]!;
    }
  }
  if (geometry.sequenceLabel !== null && geometry.sequenceLabel.length > 0) {
    return geometry.sequenceLabel;
  }
  return sequenceId;
}

function formatInteger(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Pure, host-neutral vector SVG serializer for `DensityGeometry`.
 * Emits standalone XML-valid SVG with zero DOM dependencies, zero `<foreignObject>`,
 * semantic `<g data-layer="...">` groups, and optional active 1D brush overlay.
 */
export function serializeDensitySvg(
  geometry: DensityGeometry,
  options?: DensitySvgOptions,
): Result<SvgExportArtifact> {
  if (!isPlainRecord(geometry) || !Array.isArray(geometry.bins) || !Array.isArray(geometry.ticks)) {
    return operationError(
      "invalid-shape",
      [],
      "Expected a DensityGeometry object produced by layoutDensity().",
    );
  }
  if (
    geometry.status !== "ready" ||
    !Number.isFinite(geometry.width) ||
    !Number.isFinite(geometry.height) ||
    !(geometry.width > 0 && geometry.height > 0)
  ) {
    return operationError(
      "insufficient-size",
      [],
      "Cannot serialize density SVG from a suspended or zero-size geometry.",
    );
  }
  if (options !== undefined && !isPlainRecord(options)) {
    return operationError("invalid-shape", ["options"], "SVG options must be an object.");
  }

  const errors: Diagnostic[] = [];

  const opts: DensitySvgOptions | undefined = options;
  if (opts?.title !== undefined && typeof opts.title !== "string") {
    errors.push(diagnostic("invalid-shape", ["title"], "title must be a string."));
  }
  if (opts?.description !== undefined && typeof opts.description !== "string") {
    errors.push(diagnostic("invalid-shape", ["description"], "description must be a string."));
  }
  const titleStr = typeof opts?.title === "string" ? opts.title : undefined;
  const descStr = typeof opts?.description === "string" ? opts.description : undefined;
  let seqLabels: Readonly<Record<string, string>> | undefined;
  if (opts?.sequenceLabels !== undefined) {
    if (!isPlainRecord(opts.sequenceLabels)) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["sequenceLabels"],
          "sequenceLabels must be an object mapping keys to strings.",
        ),
      );
    } else {
      for (const [k, v] of Object.entries(opts.sequenceLabels)) {
        if (typeof v !== "string") {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["sequenceLabels", k],
              "sequenceLabels values must be strings.",
            ),
          );
        }
      }
      seqLabels = opts.sequenceLabels as Readonly<Record<string, string>>;
    }
  }

  let resolvedColors: Record<keyof DensitySvgColors, string> = { ...DEFAULT_DENSITY_SVG_COLORS };
  if (options?.colors !== undefined) {
    if (!isPlainRecord(options.colors)) {
      errors.push(diagnostic("invalid-shape", ["colors"], "colors must be an object."));
    } else {
      for (const key of COLOR_KEYS) {
        const raw = (options.colors as Record<string, unknown>)[key];
        if (raw === undefined) continue;
        if (!isValidHex(raw)) {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["colors", key],
              `colors.${key} must be a #RGB or #RRGGBB hex string.`,
            ),
          );
        } else {
          resolvedColors[key] = raw;
        }
      }
    }
  }

  let background: string | null = resolvedColors.backgroundColor;
  if (options?.background !== undefined) {
    if (options.background === null || options.background === "transparent") {
      background = null;
    } else if (isValidHex(options.background)) {
      background = options.background;
    } else {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["background"],
          'background must be a #RGB/#RRGGBB hex string, "transparent", or null.',
        ),
      );
    }
  }

  let fontFamily = DEFAULT_SVG_FONT_FAMILY;
  let fontSize = 11;
  let fontWeight: string | number = 600;
  let labelColor = resolvedColors.labelColor;
  if (options?.font !== undefined) {
    if (!isPlainRecord(options.font)) {
      errors.push(diagnostic("invalid-shape", ["font"], "font must be an object."));
    } else {
      if (options.font.family !== undefined) {
        if (typeof options.font.family !== "string" || options.font.family.trim().length === 0) {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["font", "family"],
              "font.family must be a non-empty string.",
            ),
          );
        } else {
          fontFamily = options.font.family;
        }
      }
      if (options.font.size !== undefined) {
        if (
          typeof options.font.size !== "number" ||
          !Number.isFinite(options.font.size) ||
          options.font.size <= 0
        ) {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["font", "size"],
              "font.size must be a positive finite number.",
            ),
          );
        } else {
          fontSize = options.font.size;
        }
      }
      if (options.font.weight !== undefined) {
        if (
          typeof options.font.weight !== "string" &&
          (typeof options.font.weight !== "number" || !Number.isFinite(options.font.weight))
        ) {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["font", "weight"],
              "font.weight must be a string or finite number.",
            ),
          );
        } else {
          fontWeight = options.font.weight;
        }
      }
      if (options.font.color !== undefined) {
        if (!isValidHex(options.font.color)) {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["font", "color"],
              "font.color must be a #RGB or #RRGGBB hex string.",
            ),
          );
        } else {
          labelColor = options.font.color;
        }
      }
    }
  }

  let brushOpacity = DEFAULT_BRUSH_OPACITY;
  if (options?.brushOpacity !== undefined) {
    if (
      typeof options.brushOpacity !== "number" ||
      !Number.isFinite(options.brushOpacity) ||
      options.brushOpacity < 0 ||
      options.brushOpacity > 1
    ) {
      errors.push(
        diagnostic("invalid-shape", ["brushOpacity"], "brushOpacity must be a number in [0, 1]."),
      );
    } else {
      brushOpacity = options.brushOpacity;
    }
  }

  const includeBrush = options?.includeBrush ?? true;
  const includeLabels = options?.includeLabels ?? true;
  const includeTicks = options?.includeTicks ?? true;
  const includeTickLabels = options?.includeTickLabels ?? true;
  const includeEmptyLabel = options?.includeEmptyLabel ?? true;

  let validBrush: DensitySvgBrushWindow | null = null;
  if (options?.brushWindow !== undefined && options.brushWindow !== null) {
    const bw = options.brushWindow;
    if (
      !isPlainRecord(bw) ||
      typeof bw.start !== "number" ||
      typeof bw.end !== "number" ||
      !Number.isFinite(bw.start) ||
      !Number.isFinite(bw.end)
    ) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["brushWindow"],
          "brushWindow must have finite numeric start and end coordinates.",
        ),
      );
    } else if (bw.start >= bw.end) {
      errors.push(
        diagnostic(
          "invalid-interval",
          ["brushWindow"],
          `brushWindow start (${bw.start}) must be strictly less than end (${bw.end}).`,
        ),
      );
    } else if (geometry.domain === null) {
      errors.push(
        diagnostic(
          "out-of-bounds",
          ["brushWindow"],
          "Cannot apply brushWindow when density geometry has no genomic domain.",
        ),
      );
    } else if (bw.start < geometry.domain.start || bw.end > geometry.domain.end) {
      errors.push(
        diagnostic(
          "out-of-bounds",
          ["brushWindow"],
          `brushWindow [${bw.start}, ${bw.end}) lies outside domain [${geometry.domain.start}, ${geometry.domain.end}).`,
        ),
      );
    } else {
      validBrush = { start: bw.start, end: bw.end };
    }
  }

  if (errors.length > 0) {
    return failure(errors);
  }

  const layers: string[] = [];
  const plot = geometry.plotArea;

  // 1. Density bins layer (heatmap strip or bar histogram)
  const binElements: string[] = [];
  if (geometry.domain !== null) {
    binElements.push(
      svgElement("rect", {
        x: plot.x,
        y: plot.y,
        width: plot.width,
        height: plot.height,
        fill: resolvedColors.emptyBinFill,
        stroke: resolvedColors.plotBorder,
        "stroke-width": 1,
        "data-role": "plot-frame",
      }),
    );
  }

  if (geometry.displayMode === "heatmap") {
    for (const bin of geometry.bins) {
      const fill =
        bin.count === 0
          ? resolvedColors.emptyBinFill
          : interpolateDensityHexColor(
              resolvedColors.heatmapLow,
              resolvedColors.heatmapHigh,
              bin.normalized,
            );
      binElements.push(
        svgElement("rect", {
          x: bin.heatmapRect.x,
          y: bin.heatmapRect.y,
          width: bin.heatmapRect.width,
          height: bin.heatmapRect.height,
          fill,
          "data-bin-index": bin.index,
          "data-start": bin.start,
          "data-end": bin.end,
          "data-count": bin.count,
        }),
      );
    }
  } else {
    for (const bin of geometry.bins) {
      if (bin.barRect.height > 0 && bin.barRect.width > 0) {
        binElements.push(
          svgElement("rect", {
            x: bin.barRect.x,
            y: bin.barRect.y,
            width: bin.barRect.width,
            height: bin.barRect.height,
            fill: resolvedColors.barFill,
            stroke: bin.barRect.width >= 3 ? resolvedColors.barStroke : undefined,
            "stroke-width": bin.barRect.width >= 3 ? 0.5 : undefined,
            "data-bin-index": bin.index,
            "data-start": bin.start,
            "data-end": bin.end,
            "data-count": bin.count,
          }),
        );
      }
    }
  }

  layers.push(
    svgLayer("density-bins", binElements, {
      "data-display-mode": geometry.displayMode,
      "data-metric": geometry.metric,
    }),
  );

  // 2. Active brush overlay layer
  if (includeBrush && validBrush !== null) {
    const x0 = densityBpToX(geometry, validBrush.start);
    const x1 = densityBpToX(geometry, validBrush.end);
    if (x0 !== null && x1 !== null) {
      const bx = Math.min(x0, x1);
      const bw = Math.max(1, Math.abs(x1 - x0));
      const brushEls: string[] = [
        svgElement("rect", {
          x: bx,
          y: plot.y,
          width: bw,
          height: plot.height,
          fill: resolvedColors.brushFill,
          "fill-opacity": brushOpacity,
          stroke: resolvedColors.brushStroke,
          "stroke-width": 1.5,
          "data-role": "brush-selection",
          "data-start": validBrush.start,
          "data-end": validBrush.end,
        }),
        svgElement("line", {
          x1: bx,
          y1: plot.y,
          x2: bx,
          y2: plot.y + plot.height,
          stroke: resolvedColors.brushStroke,
          "stroke-width": 2,
          "data-role": "brush-handle-start",
        }),
        svgElement("line", {
          x1: bx + bw,
          y1: plot.y,
          x2: bx + bw,
          y2: plot.y + plot.height,
          stroke: resolvedColors.brushStroke,
          "stroke-width": 2,
          "data-role": "brush-handle-end",
        }),
      ];
      layers.push(svgLayer("brush", brushEls));
    }
  }

  // 3. Horizontal genomic axis and ticks
  if (includeTicks && geometry.domain !== null) {
    const axisEls: string[] = [
      svgElement("line", {
        x1: plot.x,
        y1: geometry.axisY,
        x2: plot.x + plot.width,
        y2: geometry.axisY,
        stroke: resolvedColors.axisColor,
        "stroke-width": 1,
      }),
    ];
    let lastLabelRight = Number.NEGATIVE_INFINITY;
    for (const tick of geometry.ticks) {
      axisEls.push(
        svgElement("line", {
          x1: tick.x,
          y1: geometry.axisY,
          x2: tick.x,
          y2: geometry.axisY + 4,
          stroke: resolvedColors.axisColor,
          "stroke-width": 1,
        }),
      );
      if (includeTickLabels) {
        const labelWidth = tick.label.length * 9;
        const leftEdge =
          tick.x <= plot.x + 8
            ? tick.x
            : tick.x >= plot.x + plot.width - 8
              ? tick.x - labelWidth
              : tick.x - labelWidth / 2;
        if (leftEdge >= lastLabelRight + 6) {
          const anchor =
            tick.x <= plot.x + 8 ? "start" : tick.x >= plot.x + plot.width - 8 ? "end" : "middle";
          axisEls.push(
            svgText(tick.label, {
              x: tick.x,
              y: geometry.axisY + 15,
              fill: resolvedColors.tickLabelColor,
              "font-size": 15,
              "font-weight": 400,
              "text-anchor": anchor,
            }),
          );
          lastLabelRight = leftEdge + labelWidth;
        }
      }
    }
    layers.push(svgLayer("axis", axisEls));
  }

  // 4. Header / scale labels
  if (includeLabels && geometry.domain !== null) {
    const labelEls: string[] = [];
    const seqName = resolveSequenceLabel(geometry, seqLabels);
    const headerText = `${geometry.side}: ${seqName} · [${geometry.domain.start},${geometry.domain.end}) bp`;
    labelEls.push(
      svgText(
        fitLabel(headerText, plot.width - (geometry.displayMode === "bars" ? 70 : 0), fontSize),
        {
          "aria-label": headerText,
          x: plot.x,
          y: Math.max(12, plot.y - 6),
          fill: labelColor,
          "font-size": fontSize * 1.22,
          "font-weight": fontWeight,
          "text-anchor": "start",
        },
      ),
    );

    for (const bin of geometry.bins) {
      if (bin.count === 0 && bin.width >= 14 && plot.height >= 18)
        labelEls.push(
          svgText("0", {
            x: bin.x + bin.width / 2,
            y: plot.y + plot.height / 2 + 4,
            "text-anchor": "middle",
            "font-size": 15,
            fill: labelColor,
          }),
        );
    }
    if (geometry.displayMode === "bars") {
      labelEls.push(
        svgText(`max ${formatInteger(geometry.maxCount)}`, {
          x: plot.x + plot.width,
          y: Math.max(12, plot.y - 6),
          fill: resolvedColors.tickLabelColor,
          "font-size": 14,
          "font-weight": 400,
          "text-anchor": "end",
        }),
      );
    }

    layers.push(svgLayer("labels", labelEls));
  }

  // 5. Empty state label when sequence has no available extents
  if (includeEmptyLabel && geometry.emptyLabel !== null) {
    layers.push(
      svgLayer("empty-state", [
        svgText(geometry.emptyLabel, {
          x: geometry.width / 2,
          y: geometry.height / 2,
          fill: resolvedColors.emptyLabelColor,
          "font-size": 13,
          "font-weight": 400,
          "text-anchor": "middle",
          "dominant-baseline": "middle",
        }),
      ]),
    );
  }

  const svg = svgDocument({
    width: geometry.width,
    height: geometry.height,
    ...(titleStr !== undefined ? { title: titleStr } : {}),
    ...(descStr !== undefined ? { description: descStr } : {}),
    background,
    fontFamily,
    layers: keyedLayers(
      geometry,
      layers,
      includeLabels && geometry.domain
        ? [
            `${geometry.metric === "feature-count" ? "Features" : "Anchors"}: ${geometry.totalCount} · 0–${geometry.maxCount} per bin`,
            `${geometry.extentBasis}${includeBrush && validBrush ? ` · Brush [${validBrush.start},${validBrush.end}) bp` : ""}`,
          ]
        : [],
      labelColor,
    ),
  });

  return success<SvgExportArtifact>({
    svg,
    width: geometry.width,
    height: geometry.height,
  });
}
