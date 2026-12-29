import type { Diagnostic as CoreDiagnostic, GeometryRibbon } from "@axonflux/synvista-core";
import type {
  BrowserDiagnostic,
  BrowserDiagnosticCode,
  BrowserResult,
  ParallelChartColors,
  ParallelChartOptions,
} from "./types.js";

/**
 * Exact supported color syntax: 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hex string.
 */
export const HEX_COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * Single authoritative list of `ParallelChartColors` tokens shared across validation,
 * equality checks, and renderer style caching.
 */
export const COLOR_KEYS = [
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
] as const;

export const OPTIONAL_COLOR_KEYS = ["hoverFill", "selectedFill"] as const;

export const BASE_STYLE_COLOR_KEYS = COLOR_KEYS.filter(
  (k) => k !== "hoverStroke" && k !== "selectedStroke",
);

export const DEFAULT_CHART_COLORS: ParallelChartColors = Object.freeze({
  forwardFill: "#3b82f6",
  reverseFill: "#ef4444",
  unknownFill: "#8b5cf6",
  unknownStroke: "#4c1d95",
  trackQueryFill: "#cbd5e1",
  trackSubjectFill: "#94a3b8",
  trackStroke: "#334155",
  hoverStroke: "#1e293b",
  selectedStroke: "#d97706",
  backgroundColor: "#ffffff",
});

/**
 * ShinySyn-inspired macro synteny color preset matching upstream `macroQueryColor`
 * (`#69a3b2`), `macroSubjectColor` (`#b27869`), `macroRibbonColor` (`#808080`),
 * black chromosome borders (`#000000`), and harmonized terracotta-vermilion hover
 * (`#d47360` / `#9c3f2e`) and selection (`#c45542` / `#8c2d1f`) highlights.
 */
export const SHINYSYN_CHART_COLORS: ParallelChartColors = Object.freeze({
  forwardFill: "#808080",
  reverseFill: "#808080",
  unknownFill: "#7c7296",
  unknownStroke: "#4b4363",
  trackQueryFill: "#69a3b2",
  trackSubjectFill: "#b27869",
  trackStroke: "#000000",
  hoverFill: "#d47360",
  hoverStroke: "#9c3f2e",
  selectedFill: "#c45542",
  selectedStroke: "#8c2d1f",
  backgroundColor: "#ffffff",
});

/**
 * Full ShinySyn parallel macro style preset (`colors`, rounded 15 px tracks with
 * `ry = 5`, `2 px` black border, `0.8` track opacity, `10 px` track gap, `0.6` ribbon opacity).
 */
export const SHINYSYN_CHART_STYLE: Readonly<
  Pick<
    ParallelChartOptions,
    | "colors"
    | "opacity"
    | "gap"
    | "trackHeight"
    | "trackCornerRadius"
    | "trackStrokeWidth"
    | "trackOpacity"
  >
> = Object.freeze({
  colors: SHINYSYN_CHART_COLORS,
  opacity: 0.6,
  gap: 10,
  trackHeight: 15,
  trackCornerRadius: 5,
  trackStrokeWidth: 2,
  trackOpacity: 0.8,
});

export const DEFAULT_CHART_HEIGHT = 400;
export const DEFAULT_CIRCULAR_HEIGHT = 560;
export const DEFAULT_CHART_OPACITY = 0.6;
export const DEFAULT_HORIZONTAL_PADDING = 16;
export const DEFAULT_VERTICAL_PADDING = 32;
export const DEFAULT_GAP = 12;
export const DEFAULT_TRACK_HEIGHT = 12;
export const DEFAULT_TRACK_CORNER_RADIUS = 0;
export const DEFAULT_TRACK_STROKE_WIDTH = 1;
export const DEFAULT_TRACK_OPACITY = 1;
export const DEFAULT_HIT_TOLERANCE = 2;
export const DEFAULT_SUBPIXEL_OUTLINE_WIDTH = 1;
export const DEFAULT_CIRCULAR_PADDING = 60;
export const DEFAULT_CIRCULAR_RING_THICKNESS = 12;
export const DEFAULT_CIRCULAR_TICK_TARGET_COUNT = 40;
export const DEFAULT_SHOW_CONTROLS = true;
export const DEFAULT_SHOW_SUMMARY = false;
export const DEFAULT_SHOW_EXTENT_BASIS = false;

export interface ResolvedChartStyle {
  readonly colors: ParallelChartColors;
  readonly opacity: number;
  readonly trackCornerRadius: number;
  readonly trackStrokeWidth: number;
  readonly trackOpacity: number;
  readonly hitTolerance: number;
  readonly subpixelOutlineWidth: number;
}

export function getOrientationFillHex(
  orientation: "forward" | "reverse" | "unknown",
  style: ResolvedChartStyle,
): string {
  switch (orientation) {
    case "forward":
      return style.colors.forwardFill;
    case "reverse":
      return style.colors.reverseFill;
    default:
      return style.colors.unknownFill;
  }
}

export function getRibbonFillHex(ribbon: GeometryRibbon, style: ResolvedChartStyle): string {
  return getOrientationFillHex(ribbon.orientation, style);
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

export function qualifiedSequenceKey(assemblyId: string, sequenceId: string): string {
  return `${assemblyId}\0${sequenceId}`;
}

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

export function revisionConflict(dataset: {
  datasetId: string;
  revision: string;
}): BrowserDiagnostic {
  return makeDiagnostic(
    "revision-fingerprint-mismatch",
    "error",
    ["dataset", "revision"],
    `Dataset "${dataset.datasetId}" already uses revision "${dataset.revision}" for different data. Supply a new revision for changed data.`,
  );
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

export function sameSurfaceMetrics(
  a: { readonly width: number; readonly height: number; readonly dpr: number },
  b: { readonly width: number; readonly height: number; readonly dpr: number },
): boolean {
  return a.width === b.width && a.height === b.height && a.dpr === b.dpr;
}

export function failResult<T>(diagnostics: readonly BrowserDiagnostic[]): BrowserResult<T> {
  return Object.freeze({
    ok: false as const,
    diagnostics: Object.freeze([...diagnostics]),
  });
}
