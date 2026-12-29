import { computeDotplotLabelLayout, type DotplotLabelRotation } from "./dotplot-labels.js";
import { diagnostic, failure, operationError, success } from "./results.js";
import {
  DEFAULT_SVG_FONT_FAMILY,
  SVG_HEX_COLOR_PATTERN,
  formatSvgNumber,
  svgDocument,
  svgElement,
  svgLayer,
  svgText,
  type SvgExportArtifact,
  type SvgSerializeBaseOptions,
} from "./svg.js";
import type { Diagnostic, DotplotGeometry, DotplotPoint, Result } from "./types.js";

export type { DotplotLabelRotation };
export type DotplotSvgOverflowPolicy = "error" | "truncate" | "allow";

export interface DotplotSvgColors {
  readonly pointFill?: string;
  readonly forwardFill?: string;
  readonly reverseFill?: string;
  readonly unknownFill?: string;
  readonly scoreLowFill?: string;
  readonly scoreHighFill?: string;
  readonly unscoredFill?: string;
  readonly gridlineStroke?: string;
  readonly frameStroke?: string;
  readonly backgroundColor?: string;
  readonly labelColor?: string;
  readonly emptyLabelColor?: string;
}

export interface DotplotSvgOptions extends SvgSerializeBaseOptions {
  readonly colors?: DotplotSvgColors;
  readonly pointRadius?: number;
  readonly opacity?: number;
  readonly includeGridlines?: boolean;
  readonly includeEmptyLabel?: boolean;
  /** Maximum vector point elements before triggering `overflowPolicy` (default: 25000). */
  readonly maxVectorPoints?: number;
  /** Policy when `geometry.points.length > maxVectorPoints` (default: `"error"`). */
  readonly overflowPolicy?: DotplotSvgOverflowPolicy;
  /** Axis label rotation strategy: `"auto"` (default) rotates/truncates colliding labels; `"none"` keeps horizontal X and vertical Y. */
  readonly labelRotation?: DotplotLabelRotation;
}

export interface DotplotSvgExportArtifact extends SvgExportArtifact {
  readonly totalPoints: number;
  readonly emittedPoints: number;
  readonly truncated: boolean;
}

export const DEFAULT_DOTPLOT_MAX_VECTOR_POINTS = 25_000;

const DEFAULT_DOTPLOT_SVG_COLORS: Readonly<Required<DotplotSvgColors>> = Object.freeze({
  pointFill: "#2563eb",
  forwardFill: "#3b82f6",
  reverseFill: "#ef4444",
  unknownFill: "#8b5cf6",
  scoreLowFill: "#60a5fa",
  scoreHighFill: "#dc2626",
  unscoredFill: "#94a3b8",
  gridlineStroke: "#cbd5e1",
  frameStroke: "#334155",
  backgroundColor: "#ffffff",
  labelColor: "#0f172a",
  emptyLabelColor: "#475569",
});

function parseHexRgb(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  const full =
    clean.length === 3
      ? clean[0]! + clean[0]! + clean[1]! + clean[1]! + clean[2]! + clean[2]!
      : clean;
  const value = Number.parseInt(full, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function interpolateHexColor(lowHex: string, highHex: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const [r0, g0, b0] = parseHexRgb(lowHex);
  const [r1, g1, b1] = parseHexRgb(highHex);
  const r = Math.round(r0 + (r1 - r0) * clamped);
  const g = Math.round(g0 + (g1 - g0) * clamped);
  const b = Math.round(b0 + (b1 - b0) * clamped);
  const hex = ((r << 16) | (g << 8) | b).toString(16).padStart(6, "0");
  return `#${hex}`;
}

function resolveDotplotPointFill(
  point: DotplotPoint,
  colorBy: DotplotGeometry["colorBy"],
  colors: Readonly<Required<DotplotSvgColors>>,
): string {
  if (colorBy === "orientation") {
    if (point.orientation === "forward") return colors.forwardFill;
    if (point.orientation === "reverse") return colors.reverseFill;
    return colors.unknownFill;
  }
  if (colorBy === "score") {
    if (point.normalizedScore === null) return colors.unscoredFill;
    return interpolateHexColor(colors.scoreLowFill, colors.scoreHighFill, point.normalizedScore);
  }
  return colors.pointFill;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateColor(
  value: unknown,
  path: readonly (string | number)[],
  errors: Diagnostic[],
  fallback: string,
): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !SVG_HEX_COLOR_PATTERN.test(value)) {
    errors.push(diagnostic("invalid-shape", path, "Color must be a #RGB or #RRGGBB hex string."));
    return fallback;
  }
  return value;
}

function resolveSequenceLabel(
  assemblyId: string,
  sequenceId: string,
  geometryLabel: string | null,
  overrides?: Readonly<Record<string, string>>,
): string {
  if (overrides) {
    const qualKey = `${assemblyId}\0${sequenceId}`;
    if (
      Object.hasOwn(overrides, qualKey) &&
      typeof overrides[qualKey] === "string" &&
      overrides[qualKey]!.length > 0
    ) {
      return overrides[qualKey]!;
    }
    if (
      Object.hasOwn(overrides, sequenceId) &&
      typeof overrides[sequenceId] === "string" &&
      overrides[sequenceId]!.length > 0
    ) {
      return overrides[sequenceId]!;
    }
  }
  return geometryLabel && geometryLabel.length > 0 ? geometryLabel : sequenceId;
}

/**
 * Serializes a ready `DotplotGeometry` into a standalone pure vector SVG string
 * (zero DOM dependency, zero `<foreignObject>`, strict XML escaping) while enforcing
 * `maxVectorPoints` and `overflowPolicy` (`"error" | "truncate" | "allow"`).
 */
export function serializeDotplotSvg(
  geometry: DotplotGeometry,
  options?: DotplotSvgOptions,
): Result<DotplotSvgExportArtifact> {
  if (
    !isPlainRecord(geometry) ||
    (geometry.status !== "ready" && geometry.status !== "suspended")
  ) {
    return operationError(
      "invalid-shape",
      ["geometry"],
      "Expected a valid DotplotGeometry object.",
    );
  }
  if (geometry.status !== "ready") {
    return operationError(
      "insufficient-size",
      ["geometry", "status"],
      "Cannot serialize suspended dotplot geometry.",
    );
  }
  if (!(
    Number.isFinite(geometry.width) &&
    geometry.width > 0 &&
    Number.isFinite(geometry.height) &&
    geometry.height > 0
  )) {
    return operationError(
      "insufficient-size",
      ["geometry"],
      "Geometry dimensions must be positive.",
    );
  }

  if (options !== undefined && !isPlainRecord(options)) {
    return operationError("invalid-shape", ["options"], "SVG options must be an object.");
  }

  const errors: Diagnostic[] = [];
  const opts: DotplotSvgOptions = options ?? {};

  const title = typeof opts.title === "string" ? opts.title : undefined;
  if (opts.title !== undefined && typeof opts.title !== "string") {
    errors.push(diagnostic("invalid-shape", ["title"], "title must be a string."));
  }
  const description = typeof opts.description === "string" ? opts.description : undefined;
  if (opts.description !== undefined && typeof opts.description !== "string") {
    errors.push(diagnostic("invalid-shape", ["description"], "description must be a string."));
  }
  if (opts.includeLabels !== undefined && typeof opts.includeLabels !== "boolean") {
    errors.push(diagnostic("invalid-shape", ["includeLabels"], "includeLabels must be a boolean."));
  }
  if (opts.includeGridlines !== undefined && typeof opts.includeGridlines !== "boolean") {
    errors.push(
      diagnostic("invalid-shape", ["includeGridlines"], "includeGridlines must be a boolean."),
    );
  }
  if (opts.includeEmptyLabel !== undefined && typeof opts.includeEmptyLabel !== "boolean") {
    errors.push(
      diagnostic("invalid-shape", ["includeEmptyLabel"], "includeEmptyLabel must be a boolean."),
    );
  }

  const rawMaxVectorPoints: unknown = opts.maxVectorPoints;
  const maxVectorPoints =
    typeof rawMaxVectorPoints === "number" &&
    Number.isSafeInteger(rawMaxVectorPoints) &&
    rawMaxVectorPoints >= 0
      ? rawMaxVectorPoints
      : DEFAULT_DOTPLOT_MAX_VECTOR_POINTS;
  if (
    rawMaxVectorPoints !== undefined &&
    (typeof rawMaxVectorPoints !== "number" ||
      !Number.isSafeInteger(rawMaxVectorPoints) ||
      rawMaxVectorPoints < 0)
  ) {
    errors.push(
      diagnostic(
        "invalid-shape",
        ["maxVectorPoints"],
        "maxVectorPoints must be a non-negative safe integer.",
      ),
    );
  }

  const rawOverflowPolicy: unknown = opts.overflowPolicy;
  const overflowPolicy: DotplotSvgOverflowPolicy =
    rawOverflowPolicy === "error" ||
    rawOverflowPolicy === "truncate" ||
    rawOverflowPolicy === "allow"
      ? rawOverflowPolicy
      : "error";
  if (
    rawOverflowPolicy !== undefined &&
    rawOverflowPolicy !== "error" &&
    rawOverflowPolicy !== "truncate" &&
    rawOverflowPolicy !== "allow"
  ) {
    errors.push(
      diagnostic(
        "invalid-shape",
        ["overflowPolicy"],
        'overflowPolicy must be "error", "truncate", or "allow".',
      ),
    );
  }

  const rawLabelRotation: unknown = opts.labelRotation;
  const labelRotation: DotplotLabelRotation =
    rawLabelRotation === "auto" || rawLabelRotation === "none" ? rawLabelRotation : "auto";
  if (
    rawLabelRotation !== undefined &&
    rawLabelRotation !== "auto" &&
    rawLabelRotation !== "none"
  ) {
    errors.push(
      diagnostic("invalid-shape", ["labelRotation"], 'labelRotation must be "auto" or "none".'),
    );
  }

  const rawPointRadius: unknown = opts.pointRadius;
  const pointRadius =
    typeof rawPointRadius === "number" && Number.isFinite(rawPointRadius) && rawPointRadius >= 0
      ? rawPointRadius
      : geometry.pointRadius;
  if (
    rawPointRadius !== undefined &&
    (typeof rawPointRadius !== "number" || !Number.isFinite(rawPointRadius) || rawPointRadius < 0)
  ) {
    errors.push(
      diagnostic("invalid-shape", ["pointRadius"], "pointRadius must be a non-negative number."),
    );
  }

  const rawOpacity: unknown = opts.opacity;
  const opacity =
    typeof rawOpacity === "number" &&
    Number.isFinite(rawOpacity) &&
    rawOpacity >= 0 &&
    rawOpacity <= 1
      ? rawOpacity
      : geometry.opacity;
  if (
    rawOpacity !== undefined &&
    (typeof rawOpacity !== "number" ||
      !Number.isFinite(rawOpacity) ||
      rawOpacity < 0 ||
      rawOpacity > 1)
  ) {
    errors.push(diagnostic("invalid-shape", ["opacity"], "opacity must be a number in [0, 1]."));
  }

  const sequenceLabels = isPlainRecord(opts.sequenceLabels)
    ? (opts.sequenceLabels as Readonly<Record<string, string>>)
    : undefined;
  if (opts.sequenceLabels !== undefined && !isPlainRecord(opts.sequenceLabels)) {
    errors.push(
      diagnostic("invalid-shape", ["sequenceLabels"], "sequenceLabels must be an object."),
    );
  }

  const rawColors = opts.colors;
  if (rawColors !== undefined && !isPlainRecord(rawColors)) {
    errors.push(diagnostic("invalid-shape", ["colors"], "colors must be an object."));
  }
  const colorRecord = isPlainRecord(rawColors) ? rawColors : {};
  const colors: Readonly<Required<DotplotSvgColors>> = {
    pointFill: validateColor(
      colorRecord.pointFill,
      ["colors", "pointFill"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.pointFill,
    ),
    forwardFill: validateColor(
      colorRecord.forwardFill,
      ["colors", "forwardFill"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.forwardFill,
    ),
    reverseFill: validateColor(
      colorRecord.reverseFill,
      ["colors", "reverseFill"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.reverseFill,
    ),
    unknownFill: validateColor(
      colorRecord.unknownFill,
      ["colors", "unknownFill"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.unknownFill,
    ),
    scoreLowFill: validateColor(
      colorRecord.scoreLowFill,
      ["colors", "scoreLowFill"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.scoreLowFill,
    ),
    scoreHighFill: validateColor(
      colorRecord.scoreHighFill,
      ["colors", "scoreHighFill"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.scoreHighFill,
    ),
    unscoredFill: validateColor(
      colorRecord.unscoredFill,
      ["colors", "unscoredFill"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.unscoredFill,
    ),
    gridlineStroke: validateColor(
      colorRecord.gridlineStroke,
      ["colors", "gridlineStroke"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.gridlineStroke,
    ),
    frameStroke: validateColor(
      colorRecord.frameStroke,
      ["colors", "frameStroke"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.frameStroke,
    ),
    backgroundColor: validateColor(
      colorRecord.backgroundColor,
      ["colors", "backgroundColor"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.backgroundColor,
    ),
    labelColor: validateColor(
      colorRecord.labelColor,
      ["colors", "labelColor"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.labelColor,
    ),
    emptyLabelColor: validateColor(
      colorRecord.emptyLabelColor,
      ["colors", "emptyLabelColor"],
      errors,
      DEFAULT_DOTPLOT_SVG_COLORS.emptyLabelColor,
    ),
  };

  let background: string | null = colors.backgroundColor;
  if (opts.background !== undefined) {
    if (opts.background === null || opts.background === "transparent") {
      background = null;
    } else if (typeof opts.background === "string" && SVG_HEX_COLOR_PATTERN.test(opts.background)) {
      background = opts.background;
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
  let labelColor = colors.labelColor;
  if (opts.font !== undefined) {
    if (!isPlainRecord(opts.font)) {
      errors.push(diagnostic("invalid-shape", ["font"], "font must be an object."));
    } else {
      if (opts.font.family !== undefined) {
        if (typeof opts.font.family !== "string" || opts.font.family.trim().length === 0) {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["font", "family"],
              "font.family must be a non-empty string.",
            ),
          );
        } else {
          fontFamily = opts.font.family;
        }
      }
      if (opts.font.size !== undefined) {
        if (
          typeof opts.font.size !== "number" ||
          !Number.isFinite(opts.font.size) ||
          opts.font.size <= 0
        ) {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["font", "size"],
              "font.size must be a positive finite number.",
            ),
          );
        } else {
          fontSize = opts.font.size;
        }
      }
      if (opts.font.weight !== undefined) {
        if (
          typeof opts.font.weight !== "string" &&
          (typeof opts.font.weight !== "number" || !Number.isFinite(opts.font.weight))
        ) {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["font", "weight"],
              "font.weight must be a string or finite number.",
            ),
          );
        } else {
          fontWeight = opts.font.weight;
        }
      }
      if (opts.font.color !== undefined) {
        labelColor = validateColor(opts.font.color, ["font", "color"], errors, labelColor);
      }
    }
  }

  if (errors.length > 0) return failure(errors);

  const totalPoints = geometry.points.length;
  const warnings: Diagnostic[] = [];
  let emitCount = totalPoints;
  let truncated = false;

  if (totalPoints > maxVectorPoints) {
    if (overflowPolicy === "error") {
      return operationError(
        "resource-limit",
        ["points"],
        `Dotplot contains ${totalPoints} points, exceeding maxVectorPoints (${maxVectorPoints}). Use overflowPolicy "truncate" or "allow", or export PNG.`,
      );
    }
    if (overflowPolicy === "truncate") {
      emitCount = maxVectorPoints;
      truncated = true;
      warnings.push(
        diagnostic(
          "resource-limit",
          ["points"],
          `Truncated dotplot SVG output from ${totalPoints} to ${maxVectorPoints} points under overflowPolicy="truncate".`,
          "warning",
        ),
      );
    }
  }

  const pb = geometry.plotBounds;
  const layers: string[] = [];

  // Clip path for plot bounds
  layers.push(
    svgElement("defs", undefined, [
      svgElement("clipPath", { id: "dotplot-plot-clip" }, [
        svgElement("rect", { x: pb.x, y: pb.y, width: pb.width, height: pb.height }),
      ]),
    ]),
  );

  // Dashed sequence boundary gridlines
  if (opts.includeGridlines !== false && geometry.gridlines.length > 0) {
    const lineEls = geometry.gridlines.map((line) =>
      line.axis === "x"
        ? svgElement("line", {
            x1: line.pixelPosition,
            y1: pb.y,
            x2: line.pixelPosition,
            y2: pb.y + pb.height,
            stroke: colors.gridlineStroke,
            "stroke-width": 1,
            "stroke-dasharray": "4 4",
          })
        : svgElement("line", {
            x1: pb.x,
            y1: line.pixelPosition,
            x2: pb.x + pb.width,
            y2: line.pixelPosition,
            stroke: colors.gridlineStroke,
            "stroke-width": 1,
            "stroke-dasharray": "4 4",
          }),
    );
    layers.push(svgLayer("gridlines", lineEls));
  }

  // Vector point circles
  const r = Math.max(0.5, pointRadius);
  const pointEls: string[] = new Array(emitCount);
  for (let i = 0; i < emitCount; i++) {
    const pt = geometry.points[i]!;
    pointEls[i] = svgElement("circle", {
      cx: pt.x,
      cy: pt.y,
      r,
      fill: resolveDotplotPointFill(pt, geometry.colorBy, colors),
      "fill-opacity": opacity,
      "data-orientation": geometry.colorBy === "orientation" ? pt.orientation : undefined,
    });
  }
  const { xDomain, yDomain } = geometry;
  layers.push(
    svgLayer("points", pointEls, {
      "clip-path": "url(#dotplot-plot-clip)",
      "aria-label": `X query [${xDomain.start},${xDomain.end}] · Y subject [${yDomain.start},${yDomain.end}] accumulated bp · viewport edges included · ${emitCount} of ${totalPoints} visible pairs${truncated ? " (truncated)" : ""}`,
    }),
  );

  // Plot frame border
  layers.push(
    svgLayer("plot-frame", [
      svgElement("rect", {
        x: pb.x,
        y: pb.y,
        width: pb.width,
        height: pb.height,
        fill: "none",
        stroke: colors.frameStroke,
        "stroke-width": 1,
      }),
    ]),
  );

  // Clipped sequence labels
  if (opts.includeLabels !== false) {
    const labelLayout = computeDotplotLabelLayout({
      width: geometry.width,
      height: geometry.height,
      plotBounds: pb,
      querySequences: geometry.querySequences,
      subjectSequences: geometry.subjectSequences,
      resolveLabel: (seq) =>
        resolveSequenceLabel(
          seq.sequence.assemblyId,
          seq.sequence.sequenceId,
          seq.label,
          sequenceLabels,
        ),
      fontSize,
      labelRotation,
    });
    const labelEls: string[] = [];

    for (const lbl of labelLayout.xLabels) {
      if (lbl.rotationDeg === 0) {
        labelEls.push(
          svgText(lbl.text, {
            "aria-label": lbl.fullText,
            x: lbl.x,
            y: lbl.y,
            "text-anchor": lbl.textAnchor,
            "font-size": fontSize,
            "font-weight": fontWeight,
            fill: labelColor,
            "data-side": "query",
            "data-sequence-id": lbl.sequenceId,
            "data-rotation": String(lbl.rotationDeg),
          }),
        );
      } else {
        labelEls.push(
          svgText(lbl.text, {
            "aria-label": lbl.fullText,
            x: 0,
            y: 0,
            transform: `translate(${formatSvgNumber(lbl.x)}, ${formatSvgNumber(lbl.y)}) rotate(${lbl.rotationDeg})`,
            "text-anchor": lbl.textAnchor,
            "dominant-baseline": "central",
            "font-size": fontSize,
            "font-weight": fontWeight,
            fill: labelColor,
            "data-side": "query",
            "data-sequence-id": lbl.sequenceId,
            "data-rotation": String(lbl.rotationDeg),
          }),
        );
      }
    }

    for (const lbl of labelLayout.yLabels) {
      if (lbl.rotationDeg === -90) {
        labelEls.push(
          svgText(lbl.text, {
            "aria-label": lbl.fullText,
            x: 0,
            y: 0,
            transform: `translate(${formatSvgNumber(lbl.x)}, ${formatSvgNumber(lbl.y)}) rotate(-90)`,
            "text-anchor": lbl.textAnchor,
            "font-size": fontSize,
            "font-weight": fontWeight,
            fill: labelColor,
            "data-side": "subject",
            "data-sequence-id": lbl.sequenceId,
            "data-rotation": String(lbl.rotationDeg),
          }),
        );
      } else {
        labelEls.push(
          svgText(lbl.text, {
            "aria-label": lbl.fullText,
            x: lbl.x,
            y: lbl.y,
            "text-anchor": lbl.textAnchor,
            "dominant-baseline": "central",
            "font-size": fontSize,
            "font-weight": fontWeight,
            fill: labelColor,
            "data-side": "subject",
            "data-sequence-id": lbl.sequenceId,
            "data-rotation": String(lbl.rotationDeg),
          }),
        );
      }
    }

    if (labelEls.length > 0) {
      layers.push(svgLayer("labels", labelEls));
    }
  }

  // Empty-state label
  if (opts.includeEmptyLabel !== false && geometry.emptyLabel !== null) {
    layers.push(
      svgLayer("empty-state", [
        svgText(geometry.emptyLabel, {
          x: pb.x + pb.width * 0.5,
          y: pb.y + pb.height * 0.5,
          "text-anchor": "middle",
          "dominant-baseline": "middle",
          "font-size": 13,
          "font-weight": 500,
          fill: colors.emptyLabelColor,
        }),
      ]),
    );
  }

  const svg = svgDocument({
    width: geometry.width,
    height: geometry.height,
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
    background,
    fontFamily,
    layers,
  });

  return success(
    {
      svg,
      width: geometry.width,
      height: geometry.height,
      totalPoints,
      emittedPoints: emitCount,
      truncated,
    },
    warnings,
  );
}
