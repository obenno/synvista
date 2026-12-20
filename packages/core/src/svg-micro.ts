import { diagnostic, failure, operationError, success } from "./results.js";
import {
  DEFAULT_SVG_FONT_FAMILY,
  SVG_HEX_COLOR_PATTERN,
  formatParallelPathData,
  formatSvgNumber,
  svgDocument,
  svgElement,
  svgLayer,
  svgText,
  type SvgExportArtifact,
  type SvgSerializeBaseOptions,
} from "./svg.js";
import type {
  Diagnostic,
  FeatureRef,
  GeometryPathCommand,
  MicroFeatureGlyph,
  MicroGeometry,
  MicroPoint,
  MicroTrack,
  Result,
} from "./types.js";

export interface MicroSvgColors {
  readonly forwardFeatureFill?: string;
  readonly reverseFeatureFill?: string;
  readonly unknownFeatureFill?: string;
  readonly unknownFeatureStroke?: string;
  readonly featureStroke?: string;
  readonly forwardRibbonFill?: string;
  readonly reverseRibbonFill?: string;
  readonly unknownRibbonFill?: string;
  readonly unknownRibbonStroke?: string;
  readonly axisStroke?: string;
  readonly tickLabelColor?: string;
  readonly labelColor?: string;
  readonly hoverStroke?: string;
  readonly selectedStroke?: string;
  readonly focusedFeatureFill?: string;
  readonly focusedFeatureStroke?: string;
  readonly backgroundColor?: string;
  readonly emptyLabelColor?: string;
}

export interface MicroSvgZoomTransform {
  readonly scale: number;
  readonly translateX: number;
}

export interface MicroSvgOptions extends SvgSerializeBaseOptions {
  readonly colors?: MicroSvgColors;
  readonly opacity?: number;
  readonly subpixelOutlineWidth?: number;
  readonly selectedFeatureRef?: FeatureRef | null;
  readonly hoveredFeatureRef?: FeatureRef | null;
  readonly focusedFeatureRef?: FeatureRef | null;
  readonly selectedPairId?: string | null;
  readonly hoveredPairId?: string | null;
  readonly includeTicks?: boolean;
  readonly includeTickLabels?: boolean;
  readonly includeEmptyLabel?: boolean;
  readonly zoom?: MicroSvgZoomTransform;
}

export const DEFAULT_MICRO_SVG_COLORS: Readonly<Required<MicroSvgColors>> = Object.freeze({
  forwardFeatureFill: "#2563eb",
  reverseFeatureFill: "#16a34a",
  unknownFeatureFill: "#9333ea",
  unknownFeatureStroke: "#581c87",
  featureStroke: "#1e293b",
  forwardRibbonFill: "#3b82f6",
  reverseRibbonFill: "#ef4444",
  unknownRibbonFill: "#8b5cf6",
  unknownRibbonStroke: "#4c1d95",
  axisStroke: "#475569",
  tickLabelColor: "#475569",
  labelColor: "#0f172a",
  hoverStroke: "#0f172a",
  selectedStroke: "#f59e0b",
  focusedFeatureFill: "#ff5733",
  focusedFeatureStroke: "#9a3412",
  backgroundColor: "#ffffff",
  emptyLabelColor: "#475569",
});

const COLOR_KEYS = Object.keys(DEFAULT_MICRO_SVG_COLORS) as ReadonlyArray<keyof MicroSvgColors>;

interface ResolvedMicroSvgStyle {
  readonly title: string | undefined;
  readonly description: string | undefined;
  readonly background: string | null;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly fontWeight: string | number;
  readonly labelColor: string;
  readonly colors: Readonly<Required<MicroSvgColors>>;
  readonly opacity: number | undefined;
  readonly subpixelOutlineWidth: number;
  readonly selectedFeatureRef: FeatureRef | null;
  readonly hoveredFeatureRef: FeatureRef | null;
  readonly focusedFeatureRef: FeatureRef | null;
  readonly selectedPairId: string | null;
  readonly hoveredPairId: string | null;
  readonly sequenceLabels: Readonly<Record<string, string>> | undefined;
  readonly includeLabels: boolean;
  readonly includeTicks: boolean;
  readonly includeTickLabels: boolean;
  readonly includeEmptyLabel: boolean;
  readonly zoom: MicroSvgZoomTransform | null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidHex(value: unknown): value is string {
  return typeof value === "string" && SVG_HEX_COLOR_PATTERN.test(value);
}

function sameFeatureRef(
  a: FeatureRef | null,
  b: { annotationSetId: string; featureId: string },
): boolean {
  return a !== null && a.annotationSetId === b.annotationSetId && a.featureId === b.featureId;
}

function validateFeatureRefOption(
  raw: unknown,
  field: string,
  errors: Diagnostic[],
): FeatureRef | null {
  if (raw === undefined || raw === null) return null;
  if (
    !isPlainRecord(raw) ||
    typeof raw.annotationSetId !== "string" ||
    raw.annotationSetId.length === 0 ||
    typeof raw.featureId !== "string" ||
    raw.featureId.length === 0
  ) {
    errors.push(
      diagnostic(
        "invalid-shape",
        ["options", field],
        `${field} must be a FeatureRef ({ annotationSetId, featureId }) or null.`,
      ),
    );
    return null;
  }
  return { annotationSetId: raw.annotationSetId, featureId: raw.featureId };
}

function validateMicroSvgOptions(
  options: MicroSvgOptions | undefined,
): Result<ResolvedMicroSvgStyle> {
  if (options === undefined) {
    return success<ResolvedMicroSvgStyle>({
      title: undefined,
      description: undefined,
      background: DEFAULT_MICRO_SVG_COLORS.backgroundColor,
      fontFamily: DEFAULT_SVG_FONT_FAMILY,
      fontSize: 12,
      fontWeight: 600,
      labelColor: DEFAULT_MICRO_SVG_COLORS.labelColor,
      colors: DEFAULT_MICRO_SVG_COLORS,
      opacity: undefined,
      subpixelOutlineWidth: 1,
      selectedFeatureRef: null,
      hoveredFeatureRef: null,
      focusedFeatureRef: null,
      selectedPairId: null,
      hoveredPairId: null,
      sequenceLabels: undefined,
      includeLabels: true,
      includeTicks: true,
      includeTickLabels: true,
      includeEmptyLabel: true,
      zoom: null,
    });
  }

  if (!isPlainRecord(options)) {
    return operationError("invalid-shape", ["options"], "SVG options must be an object.");
  }

  const errors: Diagnostic[] = [];

  let title: string | undefined;
  if (options.title !== undefined) {
    if (typeof options.title !== "string") {
      errors.push(diagnostic("invalid-shape", ["options", "title"], "title must be a string."));
    } else {
      title = options.title;
    }
  }
  let description: string | undefined;
  if (options.description !== undefined) {
    if (typeof options.description !== "string") {
      errors.push(
        diagnostic("invalid-shape", ["options", "description"], "description must be a string."),
      );
    } else {
      description = options.description;
    }
  }

  let sequenceLabels: Readonly<Record<string, string>> | undefined;
  if (options.sequenceLabels !== undefined) {
    if (!isPlainRecord(options.sequenceLabels)) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "sequenceLabels"],
          "sequenceLabels must be a string record.",
        ),
      );
    } else {
      const cleanLabels: Record<string, string> = Object.create(null);
      for (const key of Object.keys(options.sequenceLabels)) {
        const val = options.sequenceLabels[key];
        if (typeof val !== "string") {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["options", "sequenceLabels", key],
              "sequenceLabels entries must be strings.",
            ),
          );
        } else {
          cleanLabels[key] = val;
        }
      }
      sequenceLabels = cleanLabels;
    }
  }

  const readBool = (raw: unknown, field: string, fallback: boolean): boolean => {
    if (raw === undefined) return fallback;
    if (typeof raw !== "boolean") {
      errors.push(diagnostic("invalid-shape", ["options", field], `${field} must be a boolean.`));
      return fallback;
    }
    return raw;
  };
  const includeLabels = readBool(options.includeLabels, "includeLabels", true);
  const includeTicks = readBool(options.includeTicks, "includeTicks", true);
  const includeTickLabels = readBool(options.includeTickLabels, "includeTickLabels", true);
  const includeEmptyLabel = readBool(options.includeEmptyLabel, "includeEmptyLabel", true);

  const resolvedColors: Record<string, string> = { ...DEFAULT_MICRO_SVG_COLORS };
  if (options.colors !== undefined) {
    if (!isPlainRecord(options.colors)) {
      errors.push(diagnostic("invalid-shape", ["options", "colors"], "colors must be an object."));
    } else {
      for (const key of COLOR_KEYS) {
        const val = options.colors[key];
        if (val !== undefined) {
          if (!isValidHex(val)) {
            errors.push(
              diagnostic(
                "invalid-shape",
                ["options", "colors", key],
                `Color "${key}" must be a #RGB or #RRGGBB hex string.`,
              ),
            );
          } else {
            resolvedColors[key] = val;
          }
        }
      }
    }
  }

  let background: string | null = resolvedColors.backgroundColor!;
  if (options.background !== undefined) {
    if (options.background === null || options.background === "transparent") {
      background = null;
    } else if (isValidHex(options.background)) {
      background = options.background;
    } else {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "background"],
          'background must be a #RGB/#RRGGBB hex string, "transparent", or null.',
        ),
      );
    }
  }

  let fontFamily = DEFAULT_SVG_FONT_FAMILY;
  let fontSize = 12;
  let fontWeight: string | number = 600;
  let labelColor = resolvedColors.labelColor!;
  if (options.font !== undefined) {
    if (!isPlainRecord(options.font)) {
      errors.push(diagnostic("invalid-shape", ["options", "font"], "font must be an object."));
    } else {
      if (options.font.family !== undefined) {
        if (typeof options.font.family !== "string" || options.font.family.trim().length === 0) {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["options", "font", "family"],
              "font.family must be non-empty.",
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
              ["options", "font", "size"],
              "font.size must be positive finite.",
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
              ["options", "font", "weight"],
              "font.weight must be string or finite number.",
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
              ["options", "font", "color"],
              "font.color must be a hex color.",
            ),
          );
        } else {
          labelColor = options.font.color;
        }
      }
    }
  }

  let opacity: number | undefined;
  if (options.opacity !== undefined) {
    if (
      typeof options.opacity !== "number" ||
      !Number.isFinite(options.opacity) ||
      options.opacity < 0 ||
      options.opacity > 1
    ) {
      errors.push(
        diagnostic("invalid-shape", ["options", "opacity"], "opacity must be in [0, 1]."),
      );
    } else {
      opacity = options.opacity;
    }
  }

  let subpixelOutlineWidth = 1;
  if (options.subpixelOutlineWidth !== undefined) {
    if (
      typeof options.subpixelOutlineWidth !== "number" ||
      !Number.isFinite(options.subpixelOutlineWidth) ||
      options.subpixelOutlineWidth < 0
    ) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "subpixelOutlineWidth"],
          "subpixelOutlineWidth must be a non-negative finite number.",
        ),
      );
    } else {
      subpixelOutlineWidth = options.subpixelOutlineWidth;
    }
  }

  const selectedFeatureRef = validateFeatureRefOption(
    options.selectedFeatureRef,
    "selectedFeatureRef",
    errors,
  );
  const hoveredFeatureRef = validateFeatureRefOption(
    options.hoveredFeatureRef,
    "hoveredFeatureRef",
    errors,
  );
  const focusedFeatureRef = validateFeatureRefOption(
    options.focusedFeatureRef,
    "focusedFeatureRef",
    errors,
  );

  let selectedPairId: string | null = null;
  if (options.selectedPairId !== undefined && options.selectedPairId !== null) {
    if (typeof options.selectedPairId !== "string" || options.selectedPairId.length === 0) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "selectedPairId"],
          "selectedPairId must be a non-empty string or null.",
        ),
      );
    } else {
      selectedPairId = options.selectedPairId;
    }
  }

  let hoveredPairId: string | null = null;
  if (options.hoveredPairId !== undefined && options.hoveredPairId !== null) {
    if (typeof options.hoveredPairId !== "string" || options.hoveredPairId.length === 0) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "hoveredPairId"],
          "hoveredPairId must be a non-empty string or null.",
        ),
      );
    } else {
      hoveredPairId = options.hoveredPairId;
    }
  }

  let zoom: MicroSvgZoomTransform | null = null;
  if (options.zoom !== undefined) {
    if (
      !isPlainRecord(options.zoom) ||
      typeof options.zoom.scale !== "number" ||
      !Number.isFinite(options.zoom.scale) ||
      options.zoom.scale <= 0 ||
      typeof options.zoom.translateX !== "number" ||
      !Number.isFinite(options.zoom.translateX)
    ) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "zoom"],
          "zoom must provide finite positive scale and finite translateX.",
        ),
      );
    } else {
      zoom = { scale: options.zoom.scale, translateX: options.zoom.translateX };
    }
  }

  if (errors.length > 0) return failure(errors);

  return success<ResolvedMicroSvgStyle>({
    title,
    description,
    background,
    fontFamily,
    fontSize,
    fontWeight,
    labelColor,
    colors: resolvedColors as unknown as Readonly<Required<MicroSvgColors>>,
    opacity,
    subpixelOutlineWidth,
    selectedFeatureRef,
    hoveredFeatureRef,
    focusedFeatureRef,
    selectedPairId,
    hoveredPairId,
    sequenceLabels,
    includeLabels,
    includeTicks,
    includeTickLabels,
    includeEmptyLabel,
    zoom,
  });
}

function resolveSequenceLabel(
  track: MicroTrack,
  overrides: Readonly<Record<string, string>> | undefined,
): string {
  const qualified = `${track.sequence.assemblyId}\0${track.sequence.sequenceId}`;
  if (overrides && Object.hasOwn(overrides, qualified)) return overrides[qualified]!;
  if (overrides && Object.hasOwn(overrides, track.sequence.sequenceId)) {
    return overrides[track.sequence.sequenceId]!;
  }
  return track.label ?? track.sequence.sequenceId;
}

function formatPointsAttr(points: readonly MicroPoint[]): string {
  return points.map((p) => `${formatSvgNumber(p.x)},${formatSvgNumber(p.y)}`).join(" ");
}

function mapX(x: number, plotLeft: number, zoom: MicroSvgZoomTransform | null): number {
  if (!zoom) return x;
  return plotLeft + (x - plotLeft) * zoom.scale + zoom.translateX;
}

function transformCommands(
  commands: readonly GeometryPathCommand[],
  plotLeft: number,
  zoom: MicroSvgZoomTransform | null,
): readonly GeometryPathCommand[] {
  if (!zoom || (zoom.scale === 1 && zoom.translateX === 0)) return commands;
  return commands.map((cmd) => {
    switch (cmd.type) {
      case "M":
      case "L":
        return { ...cmd, x: mapX(cmd.x, plotLeft, zoom) };
      case "C":
        return {
          ...cmd,
          x1: mapX(cmd.x1, plotLeft, zoom),
          x2: mapX(cmd.x2, plotLeft, zoom),
          x: mapX(cmd.x, plotLeft, zoom),
        };
      case "Z":
        return cmd;
    }
  });
}

function transformPoints(
  points: readonly MicroPoint[],
  plotLeft: number,
  zoom: MicroSvgZoomTransform | null,
): readonly MicroPoint[] {
  if (!zoom || (zoom.scale === 1 && zoom.translateX === 0)) return points;
  return points.map((pt) => ({ x: mapX(pt.x, plotLeft, zoom), y: pt.y }));
}

function featureFillColor(
  feature: MicroFeatureGlyph,
  colors: Readonly<Required<MicroSvgColors>>,
  isFocused: boolean,
): string {
  if (isFocused) return colors.focusedFeatureFill;
  if (feature.strand === "forward") return colors.forwardFeatureFill;
  if (feature.strand === "reverse") return colors.reverseFeatureFill;
  return colors.unknownFeatureFill;
}

function ribbonFillColor(
  orientation: "forward" | "reverse" | "unknown",
  colors: Readonly<Required<MicroSvgColors>>,
): string {
  if (orientation === "forward") return colors.forwardRibbonFill;
  if (orientation === "reverse") return colors.reverseRibbonFill;
  return colors.unknownRibbonFill;
}

/**
 * Pure, host-neutral vector SVG serializer for `MicroGeometry`.
 * Emits standalone XML-valid `<svg>` with zero DOM globals and zero `<foreignObject>`.
 */
export function serializeMicroSvg(
  geometry: MicroGeometry,
  options?: MicroSvgOptions,
): Result<SvgExportArtifact> {
  if (!geometry || typeof geometry !== "object") {
    return operationError(
      "invalid-shape",
      ["geometry"],
      "geometry must be a MicroGeometry object.",
    );
  }
  if (geometry.status !== "ready") {
    return operationError(
      "insufficient-size",
      ["geometry", "status"],
      "Cannot serialize suspended microsynteny geometry to SVG.",
    );
  }
  if (
    !Number.isFinite(geometry.width) ||
    !Number.isFinite(geometry.height) ||
    geometry.width <= 0 ||
    geometry.height <= 0
  ) {
    return operationError(
      "insufficient-size",
      ["geometry"],
      "MicroGeometry dimensions must be positive finite numbers.",
    );
  }

  const styleRes = validateMicroSvgOptions(options);
  if (!styleRes.ok) return styleRes;
  const style = styleRes.value;
  const { colors, zoom } = style;
  const effectiveOpacity = style.opacity ?? geometry.opacity;
  const plotLeft = geometry.queryTrack?.x ?? 0;

  const ribbonNodes: string[] = [];
  const highlightNodes: string[] = [];

  for (const ribbon of geometry.ribbons) {
    const cmds = transformCommands(ribbon.commands, plotLeft, zoom);
    const d = formatParallelPathData(cmds);
    const fill = ribbonFillColor(ribbon.orientation, colors);
    const isUnknown = ribbon.orientation === "unknown";
    const stroke = isUnknown ? colors.unknownRibbonStroke : ribbon.subpixel ? fill : undefined;
    const strokeWidth = isUnknown
      ? Math.max(1, style.subpixelOutlineWidth)
      : ribbon.subpixel
        ? style.subpixelOutlineWidth
        : undefined;

    ribbonNodes.push(
      svgElement("path", {
        d,
        fill,
        "fill-opacity": effectiveOpacity,
        "fill-rule": ribbon.fillRule,
        stroke,
        "stroke-width": strokeWidth,
        "stroke-dasharray": ribbon.dashed ? "4 3" : undefined,
        "data-pair-id": ribbon.pairId,
        "data-orientation": ribbon.orientation,
        "data-twisted": ribbon.twisted ? "true" : "false",
      }),
    );

    const isSelected = style.selectedPairId === ribbon.pairId;
    const isHovered = style.hoveredPairId === ribbon.pairId;
    if (isSelected || isHovered) {
      highlightNodes.push(
        svgElement("path", {
          d,
          fill: "none",
          stroke: isSelected ? colors.selectedStroke : colors.hoverStroke,
          "stroke-width": isSelected ? 2.5 : 1.75,
          "data-highlight": isSelected ? "selected-pair" : "hovered-pair",
          "data-pair-id": ribbon.pairId,
        }),
      );
    }
  }

  const axisNodes: string[] = [];
  const labelNodes: string[] = [];
  const tracks = [geometry.queryTrack, geometry.subjectTrack].filter(
    (t): t is MicroTrack => t !== null,
  );

  for (const track of tracks) {
    const x0 = mapX(track.x, plotLeft, zoom);
    const x1 = mapX(track.x + track.width, plotLeft, zoom);
    axisNodes.push(
      svgElement("line", {
        x1: x0,
        y1: track.axisY,
        x2: x1,
        y2: track.axisY,
        stroke: colors.axisStroke,
        "stroke-width": 1.25,
        "data-axis": track.side,
      }),
    );

    if (style.includeTicks) {
      for (const tick of track.ticks) {
        const tx = mapX(tick.x, plotLeft, zoom);
        axisNodes.push(
          svgElement("line", {
            x1: tx,
            y1: tick.y1,
            x2: tx,
            y2: tick.y2,
            stroke: colors.axisStroke,
            "stroke-width": 1,
          }),
        );
        if (style.includeTickLabels) {
          axisNodes.push(
            svgText(tick.label, {
              x: tx,
              y: tick.labelY,
              fill: colors.tickLabelColor,
              "font-size": Math.max(9, style.fontSize - 2),
              "text-anchor": "middle",
              "dominant-baseline": track.side === "query" ? "auto" : "hanging",
            }),
          );
        }
      }
    }

    if (style.includeLabels) {
      const seqLabel = resolveSequenceLabel(track, style.sequenceLabels);
      const labelText = `${seqLabel}: ${track.region.start}–${track.region.end}`;
      const labelY =
        track.side === "query"
          ? Math.max(12, track.axisY - 26)
          : Math.min(geometry.height - 6, track.axisY + 28);
      labelNodes.push(
        svgText(labelText, {
          x: track.x,
          y: labelY,
          fill: style.labelColor,
          "font-size": style.fontSize,
          "font-weight": style.fontWeight,
          "text-anchor": "start",
          "data-track-label": track.side,
        }),
      );
    }
  }

  const featureNodes: string[] = [];
  const allFeatures = [...geometry.queryFeatures, ...geometry.subjectFeatures];
  for (const feature of allFeatures) {
    const isFocused = sameFeatureRef(style.focusedFeatureRef, feature);
    const isSelected = sameFeatureRef(style.selectedFeatureRef, feature);
    const isHovered = sameFeatureRef(style.hoveredFeatureRef, feature);
    const fill = featureFillColor(feature, colors, isFocused);
    const stroke = isFocused
      ? colors.focusedFeatureStroke
      : feature.strand === "unknown"
        ? colors.unknownFeatureStroke
        : colors.featureStroke;
    const pts = transformPoints(feature.points, plotLeft, zoom);
    const pointsAttr = formatPointsAttr(pts);

    featureNodes.push(
      svgElement("polygon", {
        points: pointsAttr,
        fill,
        stroke,
        "stroke-width": feature.subpixel ? Math.max(1, style.subpixelOutlineWidth) : 1,
        "stroke-dasharray": feature.strand === "unknown" ? "3 2" : undefined,
        "data-side": feature.side,
        "data-feature-id": feature.featureId,
        "data-strand": feature.strand,
        "data-glyph": feature.glyphKind,
        "data-focused": isFocused ? "true" : undefined,
      }),
    );

    if (isFocused || isSelected || isHovered) {
      highlightNodes.push(
        svgElement("polygon", {
          points: pointsAttr,
          fill: "none",
          stroke: isFocused
            ? colors.focusedFeatureStroke
            : isSelected
              ? colors.selectedStroke
              : colors.hoverStroke,
          "stroke-width": isSelected || isFocused ? 2.5 : 1.75,
          "data-highlight": isFocused
            ? "focused-feature"
            : isSelected
              ? "selected-feature"
              : "hovered-feature",
          "data-feature-id": feature.featureId,
        }),
      );
    }
  }

  if (style.includeEmptyLabel && geometry.emptyLabel !== null) {
    labelNodes.push(
      svgText(geometry.emptyLabel, {
        x: geometry.width / 2,
        y: geometry.height / 2,
        fill: colors.emptyLabelColor,
        "font-size": style.fontSize + 1,
        "font-weight": 500,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "data-empty-label": "true",
      }),
    );
  }

  const defsClip = svgElement("defs", undefined, [
    svgElement("clipPath", { id: "micro-viewport-clip" }, [
      svgElement("rect", { x: 0, y: 0, width: geometry.width, height: geometry.height }),
    ]),
  ]);
  const clipAttrs = { "clip-path": "url(#micro-viewport-clip)" };

  const svg = svgDocument({
    width: geometry.width,
    height: geometry.height,
    ...(style.title !== undefined ? { title: style.title } : {}),
    ...(style.description !== undefined ? { description: style.description } : {}),
    background: style.background,
    fontFamily: style.fontFamily,
    layers: [
      defsClip,
      svgLayer("ribbons", ribbonNodes, clipAttrs),
      svgLayer("axes", axisNodes, clipAttrs),
      svgLayer("features", featureNodes, clipAttrs),
      svgLayer("highlights", highlightNodes, clipAttrs),
      svgLayer("labels", labelNodes),
    ],
  });

  return success<SvgExportArtifact>({
    svg,
    width: geometry.width,
    height: geometry.height,
  });
}
