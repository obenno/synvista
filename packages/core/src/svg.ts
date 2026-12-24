import { pointOnCircle } from "./circular-geometry.js";
import { diagnostic, failure, operationError, success } from "./results.js";
import type {
  CircularGeometry,
  CircularPathCommand,
  CircularPoint,
  Diagnostic,
  GeometryPathCommand,
  ParallelGeometry,
  Result,
} from "./types.js";

export type SvgAttributeValue = string | number | boolean | null | undefined;
export type SvgAttributes = Readonly<Record<string, SvgAttributeValue>>;

export interface SvgDocumentOptions {
  readonly width: number;
  readonly height: number;
  readonly title?: string;
  readonly description?: string;
  readonly background?: string | null;
  readonly fontFamily?: string;
  readonly layers: readonly string[];
}

export interface SvgFontOptions {
  readonly family?: string;
  readonly size?: number;
  readonly weight?: string | number;
  readonly color?: string;
}

export interface SvgExportArtifact {
  readonly svg: string;
  readonly width: number;
  readonly height: number;
}

export interface SvgSerializeBaseOptions {
  readonly title?: string;
  readonly description?: string;
  /** Hex color (`#RGB` / `#RRGGBB`), `"transparent"`, or `null` to omit background rect. */
  readonly background?: string | null;
  readonly font?: SvgFontOptions;
  /** Optional display label overrides keyed by `${assemblyId}\0${sequenceId}` or `sequenceId`. */
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  /** Whether to emit sequence text labels (default: true). */
  readonly includeLabels?: boolean;
}

export interface MacroSvgColors {
  readonly forwardFill?: string;
  readonly reverseFill?: string;
  readonly unknownFill?: string;
  readonly unknownStroke?: string;
  readonly trackQueryFill?: string;
  readonly trackSubjectFill?: string;
  readonly trackStroke?: string;
  readonly hoverFill?: string | null;
  readonly hoverStroke?: string;
  readonly selectedFill?: string | null;
  readonly selectedStroke?: string;
  readonly backgroundColor?: string;
  readonly labelColor?: string;
  readonly tickLabelColor?: string;
  readonly emptyLabelColor?: string;
}

export interface ParallelSvgOptions extends SvgSerializeBaseOptions {
  readonly colors?: MacroSvgColors;
  readonly opacity?: number;
  readonly trackCornerRadius?: number;
  readonly trackStrokeWidth?: number;
  readonly trackOpacity?: number;
  readonly subpixelOutlineWidth?: number;
  readonly selectedBlockId?: string | null;
  readonly hoveredBlockId?: string | null;
  readonly includeEmptyLabel?: boolean;
}

export interface CircularSvgOptions extends SvgSerializeBaseOptions {
  readonly colors?: MacroSvgColors;
  readonly opacity?: number;
  readonly trackStrokeWidth?: number;
  readonly trackOpacity?: number;
  readonly subpixelOutlineWidth?: number;
  readonly selectedBlockId?: string | null;
  readonly hoveredBlockId?: string | null;
  readonly includeTicks?: boolean;
  readonly includeTickLabels?: boolean;
  readonly includeEmptyLabel?: boolean;
}

export const SVG_HEX_COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const DEFAULT_SVG_FONT_FAMILY = "system-ui, -apple-system, sans-serif";

export const DEFAULT_SVG_COLORS: Readonly<
  Required<Omit<MacroSvgColors, "hoverFill" | "selectedFill">> & {
    readonly hoverFill: string | null;
    readonly selectedFill: string | null;
  }
> = Object.freeze({
  forwardFill: "#3b82f6",
  reverseFill: "#ef4444",
  unknownFill: "#8b5cf6",
  unknownStroke: "#4c1d95",
  trackQueryFill: "#cbd5e1",
  trackSubjectFill: "#94a3b8",
  trackStroke: "#334155",
  hoverFill: null,
  hoverStroke: "#1e293b",
  selectedFill: null,
  selectedStroke: "#d97706",
  backgroundColor: "#ffffff",
  labelColor: "#0f172a",
  tickLabelColor: "#475569",
  emptyLabelColor: "#475569",
});

// Strip characters disallowed in XML 1.0 (C0 control chars except TAB/LF/CR, plus U+FFFE/U+FFFF).
// eslint-disable-next-line no-control-regex
const XML_DISALLOWED_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

/**
 * Escapes XML special characters (`&`, `<`, `>`, `"`, `'`) and strips disallowed
 * XML 1.0 control characters so interpolated text and attributes remain strictly well-formed.
 */
export function escapeXml(value: string): string {
  const cleaned = value.replace(XML_DISALLOWED_CHARS, "");
  let out = "";
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i]!;
    switch (ch) {
      case "&":
        out += "&amp;";
        break;
      case "<":
        out += "&lt;";
        break;
      case ">":
        out += "&gt;";
        break;
      case '"':
        out += "&quot;";
        break;
      case "'":
        out += "&apos;";
        break;
      default:
        out += ch;
        break;
    }
  }
  return out;
}

/**
 * Formats a finite numeric coordinate or attribute for SVG output,
 * normalizing `-0` to `"0"` and trimming insignificant trailing fractional zeroes.
 */
export function formatSvgNumber(value: number, precision = 3): string {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Expected finite SVG number, received ${String(value)}.`);
  }
  const decimals = Math.max(0, Math.min(8, Math.trunc(precision)));
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(value * factor) / factor;
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  if (decimals === 0 || Number.isInteger(normalized)) {
    return String(normalized);
  }
  return normalized
    .toFixed(decimals)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*[1-9])0+$/, "$1");
}

const XML_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9._:-]*$/;

function assertValidXmlName(name: string, kind: "tag" | "attribute"): void {
  if (typeof name !== "string" || !XML_NAME_PATTERN.test(name)) {
    throw new Error(`Invalid SVG ${kind} name: ${String(name)}`);
  }
}

function serializeAttributes(attrs?: SvgAttributes): string {
  if (!attrs) return "";
  let out = "";
  for (const key of Object.keys(attrs)) {
    assertValidXmlName(key, "attribute");
    const raw = attrs[key];
    if (raw === undefined || raw === null || raw === false) continue;
    let formatted: string;
    if (typeof raw === "number") {
      formatted = formatSvgNumber(raw);
    } else if (raw === true) {
      formatted = "true";
    } else {
      formatted = escapeXml(raw);
    }
    out += ` ${key}="${formatted}"`;
  }
  return out;
}

/**
 * Builds an XML-escaped SVG element string. Never emits `<foreignObject>`.
 */
export function svgElement(
  tag: string,
  attrs?: SvgAttributes,
  children?: string | readonly string[],
): string {
  assertValidXmlName(tag, "tag");
  const localTag = tag.includes(":") ? tag.slice(tag.lastIndexOf(":") + 1) : tag;
  if (localTag.toLowerCase() === "foreignobject") {
    throw new Error(`Disallowed SVG tag: ${tag}`);
  }
  const attrStr = serializeAttributes(attrs);
  if (children === undefined) {
    return `<${tag}${attrStr}/>`;
  }
  const body = Array.isArray(children) ? children.join("") : children;
  if (body.length === 0) {
    return `<${tag}${attrStr}/>`;
  }
  return `<${tag}${attrStr}>${body}</${tag}>`;
}

/**
 * Builds an XML-escaped `<text>` element.
 */
export function svgText(text: string, attrs?: SvgAttributes): string {
  return svgElement("text", attrs, escapeXml(text));
}

/** A host-neutral estimate. Preserve the suffix (often the distinguishing ID)
 * and never split a supplementary Unicode character. */
export function fitLabel(text: string, width: number, size: number): string {
  const chars = Array.from(text);
  const budget = Math.floor(width / (size * 0.63));
  if (chars.length <= budget) return text;
  return budget < 4
    ? "…"
    : `${chars.slice(0, Math.floor(budget / 2)).join("")}…${chars.slice(1 - Math.ceil(budget / 2)).join("")}`;
}

/** Keep committed data coordinates and the outer viewBox. Reserve a footer
 * outside the marks (uniform scaling for circles); never cover a data point. */
export function keyedLayers(
  { width, height }: { width: number; height: number },
  layers: string[],
  rows: string[],
  ink: string,
  uniform = false,
): string[] {
  if (!rows.length) return layers;
  const lines = height < rows.length * 32 || width < 160 ? ["… Enlarge for key"] : rows;
  const reserve = Math.min(height / 2, lines.length * 16 + 8);
  const ky = (height - reserve) / height;
  const kx = uniform ? ky : 1;
  const top = height - reserve;
  const key = [
    svgElement("line", {
      x1: 8,
      y1: top,
      x2: Math.max(8, width - 8),
      y2: top,
      stroke: ink,
      "stroke-opacity": 0.35,
    }),
  ];
  for (const [i, text] of lines.entries()) {
    key.push(
      svgText(fitLabel(text, width - 16, 11), {
        x: 8,
        y: top + i * 16 + 16,
        "font-size": 12,
        "font-weight": i === 0 ? 600 : 400,
        fill: ink,
        "aria-label": text,
      }),
    );
  }
  return [
    svgLayer("figure", layers, {
      transform: `translate(${formatSvgNumber((width * (1 - kx)) / 2)},0) scale(${formatSvgNumber(kx, 6)},${formatSvgNumber(ky, 6)})`,
    }),
    svgLayer("figure-key", key),
  ];
}

function macroKey(
  geometry: ParallelGeometry | CircularGeometry,
  selectedId: string | null,
): string[] {
  const circular = "arcs" in geometry;
  const selected = (circular ? geometry.chords : geometry.ribbons).find(
    (r) => r.blockId === selectedId,
  );
  const scale =
    circular && geometry.arcAllocation === "half-circle"
      ? "Half-circle per side · bp"
      : "Shared bp";
  const rows = [
    `${scale} · Q query / S subject`,
    "Twist: reverse · dashed: unknown",
    "Untwisted solid: forward",
  ];
  const data = (circular ? geometry.arcs : geometry.tracks).filter(
    (t) => t.extentBasis === "data-extent",
  );
  if (data.length) rows.push(`Data extent: ${data.map((t) => t.sequence.sequenceId).join(", ")}`);
  if (selected) rows.push(`Selected: ${selected.blockId} (${selected.orientation})`);
  if (
    (circular ? geometry.arcs : geometry.tracks).some((t) =>
      "width" in t ? t.width < 18 : (t.endAngle - t.startAngle) * t.outerRadius < 14,
    )
  )
    rows.push("Small spans: labels omitted");
  return rows;
}

/**
 * Builds a semantic `<g data-layer="...">` group element.
 */
export function svgLayer(
  layerId: string,
  children: readonly string[],
  attrs?: SvgAttributes,
): string {
  const merged: Record<string, SvgAttributeValue> = {
    "data-layer": layerId,
    ...attrs,
  };
  const attrStr = serializeAttributes(merged);
  if (children.length === 0) {
    return `<g${attrStr}/>`;
  }
  return `<g${attrStr}>${children.join("")}</g>`;
}

/**
 * Builds a standalone XML-valid `<svg>` document envelope with explicit numeric
 * `width`, `height`, `viewBox`, `xmlns`, optional metadata/background, and semantic `<g>` layers.
 */
export function svgDocument(options: SvgDocumentOptions): string {
  const w = formatSvgNumber(options.width);
  const h = formatSvgNumber(options.height);
  const children: string[] = [];

  if (options.title !== undefined && options.title.length > 0) {
    children.push(svgElement("title", undefined, escapeXml(options.title)));
  }
  if (options.description !== undefined && options.description.length > 0) {
    children.push(svgElement("desc", undefined, escapeXml(options.description)));
  }
  if (
    options.background !== undefined &&
    options.background !== null &&
    options.background !== "transparent"
  ) {
    children.push(
      svgLayer("background", [
        svgElement("rect", {
          x: 0,
          y: 0,
          width: options.width,
          height: options.height,
          fill: options.background,
        }),
      ]),
    );
  }
  for (const layer of options.layers) {
    if (layer.length > 0) {
      children.push(layer);
    }
  }

  return svgElement(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      width: w,
      height: h,
      viewBox: `0 0 ${w} ${h}`,
      "font-family": options.fontFamily ?? DEFAULT_SVG_FONT_FAMILY,
    },
    children,
  );
}

/**
 * Formats parallel ribbon `GeometryPathCommand[]` into an SVG `d` path string.
 */
export function formatParallelPathData(commands: readonly GeometryPathCommand[]): string {
  const parts: string[] = [];
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        parts.push(`M${formatSvgNumber(cmd.x)} ${formatSvgNumber(cmd.y)}`);
        break;
      case "L":
        parts.push(`L${formatSvgNumber(cmd.x)} ${formatSvgNumber(cmd.y)}`);
        break;
      case "C":
        parts.push(
          `C${formatSvgNumber(cmd.x1)} ${formatSvgNumber(cmd.y1)} ` +
            `${formatSvgNumber(cmd.x2)} ${formatSvgNumber(cmd.y2)} ` +
            `${formatSvgNumber(cmd.x)} ${formatSvgNumber(cmd.y)}`,
        );
        break;
      case "Z":
        parts.push("Z");
        break;
    }
  }
  return parts.join(" ");
}

/**
 * Formats circular chord `CircularPathCommand[]` into an SVG `d` path string.
 */
export function formatCircularPathData(commands: readonly CircularPathCommand[]): string {
  const parts: string[] = [];
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        parts.push(`M${formatSvgNumber(cmd.x)} ${formatSvgNumber(cmd.y)}`);
        break;
      case "L":
        parts.push(`L${formatSvgNumber(cmd.x)} ${formatSvgNumber(cmd.y)}`);
        break;
      case "Q":
        parts.push(
          `Q${formatSvgNumber(cmd.x1)} ${formatSvgNumber(cmd.y1)} ` +
            `${formatSvgNumber(cmd.x)} ${formatSvgNumber(cmd.y)}`,
        );
        break;
      case "A":
        parts.push(
          `A${formatSvgNumber(cmd.rx)} ${formatSvgNumber(cmd.ry)} ` +
            `${formatSvgNumber(cmd.xAxisRotation)} ` +
            `${cmd.largeArc ? 1 : 0} ${cmd.sweep ? 1 : 0} ` +
            `${formatSvgNumber(cmd.x)} ${formatSvgNumber(cmd.y)}`,
        );
        break;
      case "Z":
        parts.push("Z");
        break;
    }
  }
  return parts.join(" ");
}

/**
 * Formats an annular circular arc sector (clockwise from `startAngle` to `endAngle`,
 * radians clockwise from 12 o'clock) into an SVG `d` path string.
 */
export function formatCircularArcPathData(
  center: CircularPoint,
  innerRadius: number,
  outerRadius: number,
  startAngle: number,
  endAngle: number,
): string {
  const delta = endAngle - startAngle;
  if (!(delta > 0) || !(outerRadius > 0)) return "";
  const ro = formatSvgNumber(outerRadius);
  const ri = formatSvgNumber(innerRadius);

  // Split near-full-circle arcs into two semicircles so SVG arc start != end
  if (delta >= 2 * Math.PI - 1e-6) {
    const mid = startAngle + Math.PI;
    const o0 = pointOnCircle(center, outerRadius, startAngle);
    const o1 = pointOnCircle(center, outerRadius, mid);
    const i0 = pointOnCircle(center, innerRadius, startAngle);
    const i1 = pointOnCircle(center, innerRadius, mid);
    return (
      `M${formatSvgNumber(o0.x)} ${formatSvgNumber(o0.y)} ` +
      `A${ro} ${ro} 0 0 1 ${formatSvgNumber(o1.x)} ${formatSvgNumber(o1.y)} ` +
      `A${ro} ${ro} 0 0 1 ${formatSvgNumber(o0.x)} ${formatSvgNumber(o0.y)} ` +
      `L${formatSvgNumber(i0.x)} ${formatSvgNumber(i0.y)} ` +
      `A${ri} ${ri} 0 0 0 ${formatSvgNumber(i1.x)} ${formatSvgNumber(i1.y)} ` +
      `A${ri} ${ri} 0 0 0 ${formatSvgNumber(i0.x)} ${formatSvgNumber(i0.y)} Z`
    );
  }

  const o0 = pointOnCircle(center, outerRadius, startAngle);
  const o1 = pointOnCircle(center, outerRadius, endAngle);
  const i1 = pointOnCircle(center, innerRadius, endAngle);
  const i0 = pointOnCircle(center, innerRadius, startAngle);
  const largeArc = delta > Math.PI ? 1 : 0;

  return (
    `M${formatSvgNumber(o0.x)} ${formatSvgNumber(o0.y)} ` +
    `A${ro} ${ro} 0 ${largeArc} 1 ${formatSvgNumber(o1.x)} ${formatSvgNumber(o1.y)} ` +
    `L${formatSvgNumber(i1.x)} ${formatSvgNumber(i1.y)} ` +
    `A${ri} ${ri} 0 ${largeArc} 0 ${formatSvgNumber(i0.x)} ${formatSvgNumber(i0.y)} Z`
  );
}

/**
 * Prototype-safe sequence display label lookup matching browser resolution precedence:
 * qualified `${assemblyId}\0${sequenceId}`, then unqualified `sequenceId`, then `fallbackLabel`, then `sequenceId`.
 */
export function resolveSvgSequenceLabel(
  assemblyId: string,
  sequenceId: string,
  sequenceLabels?: Readonly<Record<string, string>>,
  fallbackLabel?: string | null,
): string {
  if (sequenceLabels) {
    const qualified = `${assemblyId}\0${sequenceId}`;
    const override = Object.hasOwn(sequenceLabels, qualified)
      ? sequenceLabels[qualified]
      : Object.hasOwn(sequenceLabels, sequenceId)
        ? sequenceLabels[sequenceId]
        : undefined;
    if (typeof override === "string" && override.length > 0) {
      return override;
    }
  }
  if (typeof fallbackLabel === "string" && fallbackLabel.length > 0) {
    return fallbackLabel;
  }
  return sequenceId;
}

type ResolvedMacroSvgColors = {
  readonly forwardFill: string;
  readonly reverseFill: string;
  readonly unknownFill: string;
  readonly unknownStroke: string;
  readonly trackQueryFill: string;
  readonly trackSubjectFill: string;
  readonly trackStroke: string;
  readonly hoverFill: string | null;
  readonly hoverStroke: string;
  readonly selectedFill: string | null;
  readonly selectedStroke: string;
  readonly backgroundColor: string;
  readonly labelColor: string;
  readonly tickLabelColor: string;
  readonly emptyLabelColor: string;
};

interface ResolvedMacroSvgStyle {
  readonly title: string | undefined;
  readonly description: string | undefined;
  readonly background: string | null;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly fontWeight: string | number;
  readonly labelColor: string;
  readonly colors: ResolvedMacroSvgColors;
  readonly opacity: number | undefined;
  readonly trackCornerRadius: number;
  readonly trackStrokeWidth: number;
  readonly trackOpacity: number;
  readonly subpixelOutlineWidth: number;
  readonly selectedBlockId: string | null;
  readonly hoveredBlockId: string | null;
  readonly sequenceLabels: Readonly<Record<string, string>> | undefined;
  readonly includeLabels: boolean;
  readonly includeEmptyLabel: boolean;
  readonly includeTicks: boolean;
  readonly includeTickLabels: boolean;
}

const REQUIRED_COLOR_FIELDS = [
  "forwardFill",
  "reverseFill",
  "unknownFill",
  "unknownStroke",
  "trackQueryFill",
  "trackSubjectFill",
  "trackStroke",
  "hoverStroke",
  "selectedStroke",
  "backgroundColor",
  "labelColor",
  "tickLabelColor",
  "emptyLabelColor",
] as const;

const OPTIONAL_COLOR_FIELDS = ["hoverFill", "selectedFill"] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidHex(value: unknown): value is string {
  return typeof value === "string" && SVG_HEX_COLOR_PATTERN.test(value);
}

function validateMacroSvgOptions(
  options: ParallelSvgOptions | CircularSvgOptions | undefined,
  defaultFontSize: number,
  defaultFontWeight: string | number,
): Result<ResolvedMacroSvgStyle> {
  if (options === undefined) {
    return success<ResolvedMacroSvgStyle>({
      title: undefined,
      description: undefined,
      background: DEFAULT_SVG_COLORS.backgroundColor,
      fontFamily: DEFAULT_SVG_FONT_FAMILY,
      fontSize: defaultFontSize,
      fontWeight: defaultFontWeight,
      labelColor: DEFAULT_SVG_COLORS.labelColor,
      colors: DEFAULT_SVG_COLORS,
      opacity: undefined,
      trackCornerRadius: 0,
      trackStrokeWidth: 1,
      trackOpacity: 1,
      subpixelOutlineWidth: 1,
      selectedBlockId: null,
      hoveredBlockId: null,
      sequenceLabels: undefined,
      includeLabels: true,
      includeEmptyLabel: true,
      includeTicks: true,
      includeTickLabels: true,
    });
  }

  if (!isPlainRecord(options)) {
    return operationError("invalid-shape", ["options"], "SVG options must be an object.");
  }

  const errors: Diagnostic[] = [];

  if (options.title !== undefined && typeof options.title !== "string") {
    errors.push(diagnostic("invalid-shape", ["options", "title"], "title must be a string."));
  }
  if (options.description !== undefined && typeof options.description !== "string") {
    errors.push(
      diagnostic("invalid-shape", ["options", "description"], "description must be a string."),
    );
  }

  const resolvedColors: Record<string, string | null> = { ...DEFAULT_SVG_COLORS };
  if (options.colors !== undefined) {
    if (!isPlainRecord(options.colors)) {
      errors.push(diagnostic("invalid-shape", ["options", "colors"], "colors must be an object."));
    } else {
      for (const key of REQUIRED_COLOR_FIELDS) {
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
      for (const key of OPTIONAL_COLOR_FIELDS) {
        const val = options.colors[key];
        if (val !== undefined) {
          if (val !== null && !isValidHex(val)) {
            errors.push(
              diagnostic(
                "invalid-shape",
                ["options", "colors", key],
                `Color "${key}" must be a #RGB or #RRGGBB hex string or null.`,
              ),
            );
          } else {
            resolvedColors[key] = val;
          }
        }
      }
    }
  }

  let background: string | null = resolvedColors.backgroundColor as string;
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
  let fontSize = defaultFontSize;
  let fontWeight: string | number = defaultFontWeight;
  let labelColor = resolvedColors.labelColor as string;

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
              ["options", "font", "size"],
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
              ["options", "font", "weight"],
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
              ["options", "font", "color"],
              "font.color must be a #RGB or #RRGGBB hex string.",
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
        diagnostic("invalid-shape", ["options", "opacity"], "opacity must be within [0, 1]."),
      );
    } else {
      opacity = options.opacity;
    }
  }

  let trackCornerRadius = 0;
  const rawCornerRadius = (options as ParallelSvgOptions).trackCornerRadius;
  if (rawCornerRadius !== undefined) {
    if (
      typeof rawCornerRadius !== "number" ||
      !Number.isFinite(rawCornerRadius) ||
      rawCornerRadius < 0
    ) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "trackCornerRadius"],
          "trackCornerRadius must be a non-negative finite number.",
        ),
      );
    } else {
      trackCornerRadius = rawCornerRadius;
    }
  }

  let trackStrokeWidth = 1;
  if (options.trackStrokeWidth !== undefined) {
    if (
      typeof options.trackStrokeWidth !== "number" ||
      !Number.isFinite(options.trackStrokeWidth) ||
      options.trackStrokeWidth < 0
    ) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "trackStrokeWidth"],
          "trackStrokeWidth must be a non-negative finite number.",
        ),
      );
    } else {
      trackStrokeWidth = options.trackStrokeWidth;
    }
  }

  let trackOpacity = 1;
  if (options.trackOpacity !== undefined) {
    if (
      typeof options.trackOpacity !== "number" ||
      !Number.isFinite(options.trackOpacity) ||
      options.trackOpacity < 0 ||
      options.trackOpacity > 1
    ) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "trackOpacity"],
          "trackOpacity must be within [0, 1].",
        ),
      );
    } else {
      trackOpacity = options.trackOpacity;
    }
  }

  let subpixelOutlineWidth = 1;
  if (options.subpixelOutlineWidth !== undefined) {
    if (
      typeof options.subpixelOutlineWidth !== "number" ||
      !Number.isFinite(options.subpixelOutlineWidth) ||
      options.subpixelOutlineWidth <= 0
    ) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "subpixelOutlineWidth"],
          "subpixelOutlineWidth must be a positive finite number.",
        ),
      );
    } else {
      subpixelOutlineWidth = options.subpixelOutlineWidth;
    }
  }

  let selectedBlockId: string | null = null;
  if (options.selectedBlockId !== undefined) {
    if (options.selectedBlockId !== null && typeof options.selectedBlockId !== "string") {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "selectedBlockId"],
          "selectedBlockId must be a string or null.",
        ),
      );
    } else {
      selectedBlockId = options.selectedBlockId;
    }
  }

  let hoveredBlockId: string | null = null;
  if (options.hoveredBlockId !== undefined) {
    if (options.hoveredBlockId !== null && typeof options.hoveredBlockId !== "string") {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "hoveredBlockId"],
          "hoveredBlockId must be a string or null.",
        ),
      );
    } else {
      hoveredBlockId = options.hoveredBlockId;
    }
  }

  let sequenceLabels: Readonly<Record<string, string>> | undefined;
  if (options.sequenceLabels !== undefined) {
    if (!isPlainRecord(options.sequenceLabels)) {
      errors.push(
        diagnostic(
          "invalid-shape",
          ["options", "sequenceLabels"],
          "sequenceLabels must be an object mapping keys to strings.",
        ),
      );
    } else {
      for (const [k, v] of Object.entries(options.sequenceLabels)) {
        if (typeof v !== "string") {
          errors.push(
            diagnostic(
              "invalid-shape",
              ["options", "sequenceLabels", k],
              "sequenceLabels values must be strings.",
            ),
          );
        }
      }
      sequenceLabels = options.sequenceLabels as Readonly<Record<string, string>>;
    }
  }

  const checkBool = (val: unknown, name: string, def: boolean): boolean => {
    if (val === undefined) return def;
    if (typeof val !== "boolean") {
      errors.push(diagnostic("invalid-shape", ["options", name], `${name} must be a boolean.`));
      return def;
    }
    return val;
  };

  const includeLabels = checkBool(options.includeLabels, "includeLabels", true);
  const includeEmptyLabel = checkBool(options.includeEmptyLabel, "includeEmptyLabel", true);
  const includeTicks = checkBool(
    (options as CircularSvgOptions).includeTicks,
    "includeTicks",
    true,
  );
  const includeTickLabels = checkBool(
    (options as CircularSvgOptions).includeTickLabels,
    "includeTickLabels",
    true,
  );

  if (errors.length > 0) {
    return failure(errors);
  }

  return success<ResolvedMacroSvgStyle>({
    title: options.title as string | undefined,
    description: options.description as string | undefined,
    background,
    fontFamily,
    fontSize,
    fontWeight,
    labelColor,
    colors: resolvedColors as ResolvedMacroSvgColors,
    opacity,
    trackCornerRadius,
    trackStrokeWidth,
    trackOpacity,
    subpixelOutlineWidth,
    selectedBlockId,
    hoveredBlockId,
    sequenceLabels,
    includeLabels,
    includeEmptyLabel,
    includeTicks,
    includeTickLabels,
  });
}

function orientationFillColor(
  orientation: "forward" | "reverse" | "unknown",
  colors: ResolvedMacroSvgColors,
): string {
  switch (orientation) {
    case "forward":
      return colors.forwardFill;
    case "reverse":
      return colors.reverseFill;
    default:
      return colors.unknownFill;
  }
}

/**
 * Serializes committed `ParallelGeometry` into a standalone, strict XML-valid pure vector `<svg>`.
 * Runs host-neutrally in pure ES2022 with zero DOM globals and zero `<foreignObject>` wrappers.
 */
export function serializeParallelSvg(
  geometry: ParallelGeometry,
  options?: ParallelSvgOptions,
): Result<SvgExportArtifact> {
  if (
    !isPlainRecord(geometry) ||
    !Array.isArray(geometry.tracks) ||
    !Array.isArray(geometry.ribbons) ||
    typeof geometry.width !== "number" ||
    typeof geometry.height !== "number" ||
    (geometry.status !== "ready" && geometry.status !== "suspended")
  ) {
    return operationError(
      "invalid-shape",
      ["geometry"],
      "Expected a valid ParallelGeometry object from layoutParallel().",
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
      "Cannot serialize SVG from suspended or zero-size parallel geometry.",
    );
  }

  const styleRes = validateMacroSvgOptions(options, 12, 700);
  if (!styleRes.ok) {
    return styleRes;
  }
  const style = styleRes.value;
  const { colors } = style;

  const ribbonElements: string[] = [];
  const selectionElements: string[] = [];

  for (const ribbon of geometry.ribbons) {
    const d = formatParallelPathData(ribbon.commands);
    if (!d) continue;

    const isSelected = ribbon.blockId === style.selectedBlockId;
    const isHovered = !isSelected && ribbon.blockId === style.hoveredBlockId;
    const fillHex =
      isSelected && colors.selectedFill
        ? colors.selectedFill
        : isHovered && colors.hoverFill
          ? colors.hoverFill
          : orientationFillColor(ribbon.orientation, colors);
    const fillOpacity = style.opacity ?? ribbon.opacity;

    const attrs: Record<string, SvgAttributeValue> = {
      d,
      "data-block-id": ribbon.blockId,
      "data-orientation": ribbon.orientation,
      ...(isSelected ? { "data-selected": "true" } : {}),
      fill: fillHex,
      "fill-opacity": fillOpacity,
      "fill-rule": ribbon.fillRule,
    };

    if (ribbon.dashed) {
      attrs.stroke = colors.unknownStroke;
      attrs["stroke-width"] = 1;
      attrs["stroke-dasharray"] = "4 3";
      attrs["stroke-opacity"] = 1;
    } else if (ribbon.displayTreatment === "subpixel-outline") {
      attrs.stroke = fillHex;
      attrs["stroke-width"] = Math.max(1, style.subpixelOutlineWidth);
      attrs["stroke-opacity"] = Math.min(1, fillOpacity + 0.35);
    }

    ribbonElements.push(svgElement("path", attrs));

    if (isHovered && (!colors.hoverFill || colors.hoverStroke !== colors.hoverFill)) {
      selectionElements.push(
        svgElement("path", {
          d,
          "data-block-id": ribbon.blockId,
          "data-state": "hovered",
          fill: "none",
          stroke: colors.hoverStroke,
          "stroke-width": 2,
        }),
      );
    }
    if (isSelected && (!colors.selectedFill || colors.selectedStroke !== colors.selectedFill)) {
      selectionElements.push(
        svgElement("path", {
          d,
          "data-block-id": ribbon.blockId,
          "data-state": "selected",
          fill: "none",
          stroke: colors.selectedStroke,
          "stroke-width": 2.5,
        }),
      );
    }
  }

  const trackElements: string[] = [];
  const labelElements: string[] = [];

  for (const track of geometry.tracks) {
    const w = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
    if (w <= 0 || track.height <= 0) continue;

    const r = Math.max(0, Math.min(style.trackCornerRadius, w / 2, track.height / 2));
    const trackAttrs: Record<string, SvgAttributeValue> = {
      x: track.x,
      y: track.y,
      width: w,
      height: track.height,
      "data-side": track.side,
      "data-sequence-id": track.sequence.sequenceId,
      fill: track.side === "query" ? colors.trackQueryFill : colors.trackSubjectFill,
      "fill-opacity": style.trackOpacity,
    };
    if (r > 0) {
      trackAttrs.rx = r;
      trackAttrs.ry = r;
    }
    if (style.trackStrokeWidth > 0) {
      trackAttrs.stroke = colors.trackStroke;
      trackAttrs["stroke-width"] = style.trackStrokeWidth;
      trackAttrs["stroke-opacity"] = style.trackOpacity;
    }
    trackElements.push(svgElement("rect", trackAttrs));

    if (style.includeLabels && track.width >= 18) {
      const baseName = resolveSvgSequenceLabel(
        track.sequence.assemblyId,
        track.sequence.sequenceId,
        style.sequenceLabels,
      );
      const basisTag = track.extentBasis === "full-length" ? "full" : "data";
      const labelText =
        track.width < 90
          ? fitLabel(track.sequence.sequenceId, track.width + 4, style.fontSize * 0.86)
          : fitLabel(`${baseName} (${basisTag})`, track.width, style.fontSize);
      const cx = track.x + track.width / 2;
      const cy =
        track.side === "query"
          ? Math.max(style.fontSize, track.y - 6)
          : Math.min(geometry.height - 4, track.y + track.height + style.fontSize + 2);

      labelElements.push(
        svgText(labelText, {
          "aria-label": `${track.side}: ${baseName} · ${track.sequence.assemblyId}:${track.sequence.sequenceId} (${basisTag})`,
          x: cx,
          y: cy,
          "data-side": track.side,
          "data-sequence-id": track.sequence.sequenceId,
          "text-anchor": "middle",
          "font-family": style.fontFamily,
          "font-size": style.fontSize,
          "font-weight": style.fontWeight,
          fill: style.labelColor,
        }),
      );
    }
  }

  if (style.includeEmptyLabel && geometry.emptyLabel !== null) {
    labelElements.push(
      svgText(geometry.emptyLabel, {
        x: geometry.width / 2,
        y: geometry.height / 2,
        "data-role": "empty-label",
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-family": style.fontFamily,
        "font-size": 13,
        fill: colors.emptyLabelColor,
      }),
    );
  }

  const layers: string[] = [
    svgLayer("ribbons", ribbonElements),
    svgLayer("selection", selectionElements),
    svgLayer("tracks", trackElements),
    svgLayer("labels", labelElements),
  ];

  const svg = svgDocument({
    width: geometry.width,
    height: geometry.height,
    ...(style.title !== undefined ? { title: style.title } : {}),
    ...(style.description !== undefined ? { description: style.description } : {}),
    background: style.background,
    fontFamily: style.fontFamily,
    layers: keyedLayers(
      geometry,
      layers,
      style.includeLabels ? macroKey(geometry, style.selectedBlockId) : [],
      style.labelColor,
    ),
  });

  return success<SvgExportArtifact>({
    svg,
    width: geometry.width,
    height: geometry.height,
  });
}

/**
 * Serializes committed `CircularGeometry` into a standalone, strict XML-valid pure vector `<svg>`.
 * Runs host-neutrally in pure ES2022 with zero DOM globals and zero `<foreignObject>` wrappers.
 */
export function serializeCircularSvg(
  geometry: CircularGeometry,
  options?: CircularSvgOptions,
): Result<SvgExportArtifact> {
  if (
    !isPlainRecord(geometry) ||
    !Array.isArray(geometry.arcs) ||
    !Array.isArray(geometry.chords) ||
    !isPlainRecord(geometry.center) ||
    typeof geometry.width !== "number" ||
    typeof geometry.height !== "number" ||
    (geometry.status !== "ready" && geometry.status !== "suspended")
  ) {
    return operationError(
      "invalid-shape",
      ["geometry"],
      "Expected a valid CircularGeometry object from layoutCircular().",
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
      "Cannot serialize SVG from suspended or zero-size circular geometry.",
    );
  }

  const styleRes = validateMacroSvgOptions(options, 11, 700);
  if (!styleRes.ok) {
    return styleRes;
  }
  const style = styleRes.value;
  const { colors } = style;

  const chordElements: string[] = [];
  const selectionElements: string[] = [];

  for (const chord of geometry.chords) {
    const d = formatCircularPathData(chord.commands);
    if (!d) continue;

    const isSelected = chord.blockId === style.selectedBlockId;
    const isHovered = !isSelected && chord.blockId === style.hoveredBlockId;
    const fillHex =
      isSelected && colors.selectedFill
        ? colors.selectedFill
        : isHovered && colors.hoverFill
          ? colors.hoverFill
          : orientationFillColor(chord.orientation, colors);
    const fillOpacity = style.opacity ?? chord.opacity;

    const attrs: Record<string, SvgAttributeValue> = {
      d,
      "data-block-id": chord.blockId,
      "data-orientation": chord.orientation,
      ...(isSelected ? { "data-selected": "true" } : {}),
      fill: fillHex,
      "fill-opacity": fillOpacity,
      "fill-rule": chord.fillRule,
    };

    if (chord.dashed) {
      attrs.stroke = colors.unknownStroke;
      attrs["stroke-width"] = 1;
      attrs["stroke-dasharray"] = "4 3";
      attrs["stroke-opacity"] = 1;
    } else if (chord.displayTreatment === "subpixel-outline") {
      attrs.stroke = fillHex;
      attrs["stroke-width"] = Math.max(1, style.subpixelOutlineWidth);
      attrs["stroke-opacity"] = Math.min(1, fillOpacity + 0.35);
    }

    chordElements.push(svgElement("path", attrs));

    if (isHovered && (!colors.hoverFill || colors.hoverStroke !== colors.hoverFill)) {
      selectionElements.push(
        svgElement("path", {
          d,
          "data-block-id": chord.blockId,
          "data-state": "hovered",
          fill: "none",
          stroke: colors.hoverStroke,
          "stroke-width": 2,
        }),
      );
    }
    if (isSelected && (!colors.selectedFill || colors.selectedStroke !== colors.selectedFill)) {
      selectionElements.push(
        svgElement("path", {
          d,
          "data-block-id": chord.blockId,
          "data-state": "selected",
          fill: "none",
          stroke: colors.selectedStroke,
          "stroke-width": 2.5,
        }),
      );
    }
  }

  const arcElements: string[] = [];
  const tickElements: string[] = [];
  const labelElements: string[] = [];

  for (const arc of geometry.arcs) {
    let a0 = arc.startAngle;
    let a1 = arc.endAngle;
    if (arc.subpixel && arc.outerRadius > 0) {
      const minSpan = Math.max(1, style.subpixelOutlineWidth) / arc.outerRadius;
      if (a1 - a0 < minSpan) {
        const mid = 0.5 * (a0 + a1);
        a0 = mid - 0.5 * minSpan;
        a1 = mid + 0.5 * minSpan;
      }
    }

    const d = formatCircularArcPathData(geometry.center, arc.innerRadius, arc.outerRadius, a0, a1);
    if (d) {
      const arcAttrs: Record<string, SvgAttributeValue> = {
        d,
        "data-side": arc.side,
        "data-sequence-id": arc.sequence.sequenceId,
        fill: arc.side === "query" ? colors.trackQueryFill : colors.trackSubjectFill,
        "fill-opacity": style.trackOpacity,
      };
      if (style.trackStrokeWidth > 0) {
        arcAttrs.stroke = colors.trackStroke;
        arcAttrs["stroke-width"] = style.trackStrokeWidth;
        arcAttrs["stroke-opacity"] = style.trackOpacity;
      }
      arcElements.push(svgElement("path", arcAttrs));
    }

    if (style.includeTicks && arc.ticks.length > 0) {
      let lastPlacedAngle = Number.NEGATIVE_INFINITY;
      const minTickAngleSpacing = arc.outerRadius > 0 ? 18 / arc.outerRadius : 0;

      for (const tick of arc.ticks) {
        tickElements.push(
          svgElement("line", {
            x1: tick.innerPoint.x,
            y1: tick.innerPoint.y,
            x2: tick.outerPoint.x,
            y2: tick.outerPoint.y,
            stroke: colors.trackStroke,
            "stroke-width": 1,
            "stroke-opacity": style.trackOpacity,
          }),
        );

        if (style.includeTickLabels && tick.angle - lastPlacedAngle >= minTickAngleSpacing) {
          lastPlacedAngle = tick.angle;
          tickElements.push(
            svgText(tick.label, {
              "data-role": "tick-label",
              transform: `translate(${formatSvgNumber(tick.labelPoint.x)}, ${formatSvgNumber(tick.labelPoint.y)}) rotate(${formatSvgNumber(tick.rotationDeg, 2)})`,
              "text-anchor": tick.textAnchor,
              "dominant-baseline": "central",
              "font-family": style.fontFamily,
              "font-size": 12,
              fill: colors.tickLabelColor,
            }),
          );
        }
      }
    }

    const arcLengthPx = (arc.endAngle - arc.startAngle) * arc.outerRadius;
    if (style.includeLabels && arcLengthPx >= 14) {
      const baseName = resolveSvgSequenceLabel(
        arc.sequence.assemblyId,
        arc.sequence.sequenceId,
        style.sequenceLabels,
        arc.label,
      );
      const basisTag = arc.extentBasis === "full-length" ? "full" : "data";
      const labelText =
        arcLengthPx < 85
          ? fitLabel(arc.sequence.sequenceId, arcLengthPx, style.fontSize)
          : fitLabel(`${baseName} (${basisTag})`, arcLengthPx, style.fontSize);

      labelElements.push(
        svgText(labelText, {
          "data-role": "arc-label",
          "aria-label": `${arc.side}: ${baseName} · ${arc.sequence.assemblyId}:${arc.sequence.sequenceId} (${basisTag})`,
          "data-side": arc.side,
          "data-sequence-id": arc.sequence.sequenceId,
          transform: `translate(${formatSvgNumber(arc.labelAnchor.x)}, ${formatSvgNumber(arc.labelAnchor.y)}) rotate(${formatSvgNumber(arc.labelAnchor.rotationDeg, 2)})`,
          "text-anchor": arc.labelAnchor.textAnchor,
          "dominant-baseline": "central",
          "font-family": style.fontFamily,
          "font-size": style.fontSize,
          "font-weight": style.fontWeight,
          fill: style.labelColor,
        }),
      );
    }
  }

  if (style.includeEmptyLabel && geometry.emptyLabel !== null) {
    labelElements.push(
      svgText(geometry.emptyLabel, {
        x: geometry.width / 2,
        y: geometry.height / 2,
        "data-role": "empty-label",
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-family": style.fontFamily,
        "font-size": 13,
        fill: colors.emptyLabelColor,
      }),
    );
  }

  const layers: string[] = [
    svgLayer("chords", chordElements),
    svgLayer("selection", selectionElements),
    svgLayer("arcs", arcElements),
    svgLayer("ticks", tickElements),
    svgLayer("labels", labelElements),
  ];

  const svg = svgDocument({
    width: geometry.width,
    height: geometry.height,
    ...(style.title !== undefined ? { title: style.title } : {}),
    ...(style.description !== undefined ? { description: style.description } : {}),
    background: style.background,
    fontFamily: style.fontFamily,
    layers: keyedLayers(
      geometry,
      layers,
      style.includeLabels ? macroKey(geometry, style.selectedBlockId) : [],
      style.labelColor,
      true,
    ),
  });

  return success<SvgExportArtifact>({
    svg,
    width: geometry.width,
    height: geometry.height,
  });
}
