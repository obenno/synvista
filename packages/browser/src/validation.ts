import {
  prepareDataset,
  summarizeDataset,
  type Diagnostic as CoreDiagnostic,
  type GeometryRibbon,
  type PreparedDataset,
  type SyntenyDataset,
} from "@synvista/core";
import type {
  BackendPreference,
  BrowserDiagnostic,
  BrowserDiagnosticCode,
  BrowserResult,
  ParallelChartColors,
  ParallelChartUpdateOptions,
} from "./types.js";

/**
 * Exact supported color syntax: 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hex string.
 */
export const HEX_COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const DEFAULT_CHART_COLORS: ParallelChartColors = Object.freeze({
  forwardFill: "#3b82f6",
  reverseFill: "#ef4444",
  unknownFill: "#8b5cf6",
  unknownStroke: "#4c1d95",
  trackQueryFill: "#cbd5e1",
  trackSubjectFill: "#94a3b8",
  trackStroke: "#334155",
  hoverStroke: "#0f172a",
  selectedStroke: "#f59e0b",
  backgroundColor: "#ffffff",
});

const DEFAULT_CHART_HEIGHT = 400;
export const DEFAULT_CHART_OPACITY = 0.6;
export const DEFAULT_HORIZONTAL_PADDING = 16;
export const DEFAULT_VERTICAL_PADDING = 32;
export const DEFAULT_GAP = 12;
export const DEFAULT_TRACK_HEIGHT = 12;
export const DEFAULT_HIT_TOLERANCE = 2;
export const DEFAULT_SUBPIXEL_OUTLINE_WIDTH = 1;

export interface ResolvedChartStyle {
  readonly colors: ParallelChartColors;
  readonly opacity: number;
  readonly hitTolerance: number;
  readonly subpixelOutlineWidth: number;
}

export function getRibbonFillHex(ribbon: GeometryRibbon, style: ResolvedChartStyle): string {
  switch (ribbon.orientation) {
    case "forward":
      return style.colors.forwardFill;
    case "reverse":
      return style.colors.reverseFill;
    default:
      return style.colors.unknownFill;
  }
}

export interface ResolvedLayoutConfig {
  readonly horizontalPadding: number;
  readonly verticalPadding: number;
  readonly topPadding: number | null;
  readonly bottomPadding: number | null;
  readonly gap: number;
  readonly trackHeight: number;
}

export interface ResolvedChartConfig {
  readonly label: string;
  readonly explicitWidth: number | null;
  readonly explicitHeight: number;
  readonly autoSize: boolean;
  readonly visibleBlockIds: readonly string[] | null;
  readonly style: ResolvedChartStyle;
  readonly layoutConfig: ResolvedLayoutConfig;
}

export const DEFAULT_CHART_CONFIG: ResolvedChartConfig = Object.freeze({
  label: "",
  explicitWidth: null,
  explicitHeight: DEFAULT_CHART_HEIGHT,
  autoSize: true,
  visibleBlockIds: null,
  style: Object.freeze({
    colors: DEFAULT_CHART_COLORS,
    opacity: DEFAULT_CHART_OPACITY,
    hitTolerance: DEFAULT_HIT_TOLERANCE,
    subpixelOutlineWidth: DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  }),
  layoutConfig: Object.freeze({
    horizontalPadding: DEFAULT_HORIZONTAL_PADDING,
    verticalPadding: DEFAULT_VERTICAL_PADDING,
    topPadding: null,
    bottomPadding: null,
    gap: DEFAULT_GAP,
    trackHeight: DEFAULT_TRACK_HEIGHT,
  }),
});

export function makeDiagnostic(
  code: BrowserDiagnosticCode,
  severity: "error" | "warning",
  path: readonly (string | number)[],
  message: string,
): BrowserDiagnostic {
  return Object.freeze({
    code,
    severity,
    path: Object.freeze([...path]),
    message,
  });
}

export function fromCoreDiagnostic(diag: CoreDiagnostic): BrowserDiagnostic {
  const base: BrowserDiagnostic =
    diag.record !== undefined
      ? {
          code: diag.code,
          severity: diag.severity,
          path: Object.freeze([...diag.path]),
          record: Object.freeze({ ...diag.record }),
          message: diag.message,
        }
      : {
          code: diag.code,
          severity: diag.severity,
          path: Object.freeze([...diag.path]),
          message: diag.message,
        };
  return Object.freeze(base);
}

export function okResult<T>(
  value: T,
  diagnostics: readonly BrowserDiagnostic[] = [],
): BrowserResult<T> {
  return Object.freeze({
    ok: true as const,
    value,
    diagnostics: Object.freeze([...diagnostics]),
  });
}

export function failResult<T>(diagnostics: readonly BrowserDiagnostic[]): BrowserResult<T> {
  return Object.freeze({
    ok: false as const,
    diagnostics: Object.freeze([...diagnostics]),
  });
}

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR_PATTERN.test(value);
}

export function hexToNumber(hex: string): number {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length === 3) {
    const expanded = clean[0]! + clean[0]! + clean[1]! + clean[1]! + clean[2]! + clean[2]!;
    return Number.parseInt(expanded, 16);
  }
  return Number.parseInt(clean, 16);
}

export function validateContainer(container: unknown): BrowserDiagnostic[] {
  if (
    typeof container !== "object" ||
    container === null ||
    typeof (container as { appendChild?: unknown }).appendChild !== "function" ||
    typeof (container as { ownerDocument?: unknown }).ownerDocument !== "object" ||
    (container as { ownerDocument?: unknown }).ownerDocument === null ||
    typeof (container as { ownerDocument: { createElement?: unknown } }).ownerDocument
      .createElement !== "function"
  ) {
    return [
      makeDiagnostic(
        "invalid-container",
        "error",
        ["container"],
        "Container must be a valid DOM element with an ownerDocument.",
      ),
    ];
  }
  return [];
}

function validateLabel(label: unknown): BrowserDiagnostic[] {
  if (typeof label !== "string" || label.trim().length === 0) {
    return [
      makeDiagnostic(
        "invalid-option",
        "error",
        ["label"],
        "Chart label must be a non-empty string.",
      ),
    ];
  }
  return [];
}

export function validateBackendPreference(value: unknown): value is BackendPreference {
  return value === "auto" || value === "canvas";
}

function validateColors(colors: ParallelChartColors): BrowserDiagnostic[] {
  const diags: BrowserDiagnostic[] = [];
  const keys: ReadonlyArray<keyof ParallelChartColors> = [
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
  ];
  for (const key of keys) {
    const val = colors[key];
    if (!isValidHexColor(val)) {
      diags.push(
        makeDiagnostic(
          "invalid-style",
          "error",
          ["colors", key],
          `Invalid color for colors.${key}: expected #RGB or #RRGGBB hex string (got ${String(val)}).`,
        ),
      );
    }
  }
  return diags;
}

function validateStyle(style: ResolvedChartStyle): BrowserDiagnostic[] {
  const diags = validateColors(style.colors);
  if (
    typeof style.opacity !== "number" ||
    !Number.isFinite(style.opacity) ||
    style.opacity < 0 ||
    style.opacity > 1
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["opacity"],
        `Opacity must be a finite number in [0, 1] (got ${String(style.opacity)}).`,
      ),
    );
  }
  if (
    typeof style.hitTolerance !== "number" ||
    !Number.isFinite(style.hitTolerance) ||
    style.hitTolerance < 0
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["hitTolerance"],
        `hitTolerance must be a finite number >= 0 (got ${String(style.hitTolerance)}).`,
      ),
    );
  }
  if (
    typeof style.subpixelOutlineWidth !== "number" ||
    !Number.isFinite(style.subpixelOutlineWidth) ||
    style.subpixelOutlineWidth < 0
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["subpixelOutlineWidth"],
        `subpixelOutlineWidth must be a finite number >= 0 (got ${String(style.subpixelOutlineWidth)}).`,
      ),
    );
  }
  return diags;
}

function validateNonNegativeFinite(
  value: unknown,
  field: string,
  allowNull = false,
): BrowserDiagnostic[] {
  if (allowNull && value === null) return [];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return [
      makeDiagnostic(
        "invalid-option",
        "error",
        [field],
        `${field} must be a finite number >= 0 (got ${String(value)}).`,
      ),
    ];
  }
  return [];
}

function validateLayoutConfig(layout: ResolvedLayoutConfig): BrowserDiagnostic[] {
  const diags: BrowserDiagnostic[] = [
    ...validateNonNegativeFinite(layout.horizontalPadding, "horizontalPadding"),
    ...validateNonNegativeFinite(layout.verticalPadding, "verticalPadding"),
    ...validateNonNegativeFinite(layout.topPadding, "topPadding", true),
    ...validateNonNegativeFinite(layout.bottomPadding, "bottomPadding", true),
    ...validateNonNegativeFinite(layout.gap, "gap"),
    ...validateNonNegativeFinite(layout.trackHeight, "trackHeight"),
  ];
  return diags;
}

export function resolveAndValidateChartOptions(
  opts: ParallelChartUpdateOptions | undefined,
  base: ResolvedChartConfig,
  requireLabel: boolean,
): { readonly config: ResolvedChartConfig; readonly diagnostics: BrowserDiagnostic[] } {
  const diags: BrowserDiagnostic[] = [];

  if (requireLabel || opts?.label !== undefined) {
    diags.push(...validateLabel(opts?.label));
  }
  const label =
    opts?.label !== undefined && typeof opts.label === "string" ? opts.label.trim() : base.label;

  const explicitHeight = opts?.height !== undefined ? opts.height : base.explicitHeight;
  if (requireLabel || opts?.height !== undefined) {
    diags.push(...validateNonNegativeFinite(explicitHeight, "height"));
  }

  const explicitWidth = opts?.width !== undefined ? opts.width : base.explicitWidth;
  if (opts?.width !== undefined && opts.width !== null) {
    diags.push(...validateNonNegativeFinite(opts.width, "width"));
  }

  const autoSize = opts?.autoSize !== undefined ? opts.autoSize : base.autoSize;
  if (opts?.autoSize !== undefined && typeof opts.autoSize !== "boolean") {
    diags.push(
      makeDiagnostic("invalid-option", "error", ["autoSize"], "autoSize must be a boolean."),
    );
  }

  const hasValidColorPatch =
    opts?.colors !== undefined &&
    typeof opts.colors === "object" &&
    opts.colors !== null &&
    !Array.isArray(opts.colors);
  if (opts?.colors !== undefined && !hasValidColorPatch) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["colors"],
        "colors must be an object mapping color tokens to #RGB or #RRGGBB hex strings.",
      ),
    );
  }

  const colors: ParallelChartColors = hasValidColorPatch
    ? Object.freeze({ ...base.style.colors, ...opts.colors })
    : base.style.colors;
  const style: ResolvedChartStyle = Object.freeze({
    colors,
    opacity: opts?.opacity !== undefined ? opts.opacity : base.style.opacity,
    hitTolerance: opts?.hitTolerance !== undefined ? opts.hitTolerance : base.style.hitTolerance,
    subpixelOutlineWidth:
      opts?.subpixelOutlineWidth !== undefined
        ? opts.subpixelOutlineWidth
        : base.style.subpixelOutlineWidth,
  });
  diags.push(...validateStyle(style));

  const layoutConfig: ResolvedLayoutConfig = Object.freeze({
    horizontalPadding:
      opts?.horizontalPadding !== undefined
        ? opts.horizontalPadding
        : base.layoutConfig.horizontalPadding,
    verticalPadding:
      opts?.verticalPadding !== undefined
        ? opts.verticalPadding
        : base.layoutConfig.verticalPadding,
    topPadding: opts?.topPadding !== undefined ? opts.topPadding : base.layoutConfig.topPadding,
    bottomPadding:
      opts?.bottomPadding !== undefined ? opts.bottomPadding : base.layoutConfig.bottomPadding,
    gap: opts?.gap !== undefined ? opts.gap : base.layoutConfig.gap,
    trackHeight: opts?.trackHeight !== undefined ? opts.trackHeight : base.layoutConfig.trackHeight,
  });
  diags.push(...validateLayoutConfig(layoutConfig));

  let visibleBlockIds: readonly string[] | null = base.visibleBlockIds;
  if (opts?.visibleBlockIds !== undefined) {
    if (opts.visibleBlockIds === null) {
      visibleBlockIds = null;
    } else if (!Array.isArray(opts.visibleBlockIds)) {
      diags.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["visibleBlockIds"],
          "visibleBlockIds must be an array of strings or null.",
        ),
      );
    } else {
      visibleBlockIds = [...opts.visibleBlockIds];
    }
  }

  return {
    config: {
      label,
      explicitWidth,
      explicitHeight,
      autoSize,
      visibleBlockIds,
      style,
      layoutConfig,
    },
    diagnostics: diags,
  };
}

export function resolvePreparedDataset(
  input: SyntenyDataset | PreparedDataset,
): BrowserResult<PreparedDataset> {
  if (
    typeof input === "object" &&
    input !== null &&
    "fingerprint" in input &&
    typeof (input as { fingerprint?: unknown }).fingerprint === "string" &&
    !("schemaVersion" in input)
  ) {
    try {
      summarizeDataset(input as PreparedDataset);
      return okResult(input as PreparedDataset);
    } catch {
      return failResult([
        makeDiagnostic(
          "invalid-prepared",
          "error",
          ["dataset"],
          "Supplied object is not a valid @synvista/core PreparedDataset handle.",
        ),
      ]);
    }
  }
  const prep = prepareDataset(input);
  if (!prep.ok) {
    return failResult(prep.diagnostics.map(fromCoreDiagnostic));
  }
  return okResult(prep.value, prep.diagnostics.map(fromCoreDiagnostic));
}

export function qualifiedSequenceKey(assemblyId: string, sequenceId: string): string {
  return `${assemblyId}\0${sequenceId}`;
}

export function datasetRevisionKey(datasetId: string, revision: string): string {
  return `${datasetId}\0${revision}`;
}

export function extractDatasetSequenceLabels(
  input: SyntenyDataset | PreparedDataset | undefined,
): Readonly<Record<string, string>> {
  const out: Record<string, string> = Object.create(null);
  if (
    input &&
    typeof input === "object" &&
    "sequences" in input &&
    Array.isArray(input.sequences)
  ) {
    for (const seq of input.sequences) {
      if (seq && typeof seq.label === "string" && seq.label.length > 0) {
        out[qualifiedSequenceKey(seq.assemblyId, seq.id)] = seq.label;
      }
    }
  }
  return Object.freeze(out);
}

export function normalizeSequenceLabels(
  override?: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const out: Record<string, string> = Object.create(null);
  if (override && typeof override === "object") {
    for (const [k, v] of Object.entries(override)) {
      if (typeof v === "string" && v.length > 0) {
        out[k] = v;
      }
    }
  }
  return Object.freeze(out);
}

export function mergeSequenceLabels(
  datasetLabels: Readonly<Record<string, string>>,
  optionLabels: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const out: Record<string, string> = Object.create(null);
  Object.assign(out, datasetLabels, optionLabels);
  return Object.freeze(out);
}

export function sameStringArrayOrNull(
  a: readonly string[] | null,
  b: readonly string[] | null,
): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function sameStyle(a: ResolvedChartStyle, b: ResolvedChartStyle): boolean {
  return (
    a.opacity === b.opacity &&
    a.hitTolerance === b.hitTolerance &&
    a.subpixelOutlineWidth === b.subpixelOutlineWidth &&
    a.colors.forwardFill === b.colors.forwardFill &&
    a.colors.reverseFill === b.colors.reverseFill &&
    a.colors.unknownFill === b.colors.unknownFill &&
    a.colors.unknownStroke === b.colors.unknownStroke &&
    a.colors.trackQueryFill === b.colors.trackQueryFill &&
    a.colors.trackSubjectFill === b.colors.trackSubjectFill &&
    a.colors.trackStroke === b.colors.trackStroke &&
    a.colors.hoverStroke === b.colors.hoverStroke &&
    a.colors.selectedStroke === b.colors.selectedStroke &&
    a.colors.backgroundColor === b.colors.backgroundColor
  );
}

export function sameLayoutConfig(a: ResolvedLayoutConfig, b: ResolvedLayoutConfig): boolean {
  return (
    a.horizontalPadding === b.horizontalPadding &&
    a.verticalPadding === b.verticalPadding &&
    a.topPadding === b.topPadding &&
    a.bottomPadding === b.bottomPadding &&
    a.gap === b.gap &&
    a.trackHeight === b.trackHeight
  );
}

export function sameRecord(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}
