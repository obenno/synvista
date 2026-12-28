import { DEFAULT_DENSITY_SVG_COLORS } from "@axonflux/synvista-core";
import type {
  DensityChartColors,
  DensityBrushWindow,
  ResolvedDensityStyle,
} from "./density-types.js";
import type { BrowserDiagnostic } from "./types.js";
import { isValidHexColor, makeDiagnostic } from "./validation.js";

export const DEFAULT_DENSITY_HEIGHT = 120;
export const DEFAULT_DENSITY_BRUSH_OPACITY = 0.22;
export const DEFAULT_DENSITY_HORIZONTAL_PADDING = 16;
export const DEFAULT_DENSITY_TOP_PADDING = 22;
export const DEFAULT_DENSITY_BOTTOM_PADDING = 8;
export const DEFAULT_DENSITY_AXIS_HEIGHT = 24;
export const DEFAULT_DENSITY_TICK_TARGET_COUNT = 6;
export const DEFAULT_DENSITY_BAR_GAP = 1;

export const DEFAULT_DENSITY_COLORS: Readonly<DensityChartColors> = Object.freeze({
  ...DEFAULT_DENSITY_SVG_COLORS,
  hoverStroke: "#0f172a",
});

export const DENSITY_COLOR_KEYS: readonly (keyof DensityChartColors)[] = Object.freeze([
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
  "hoverStroke",
  "emptyLabelColor",
]);

export function validateDensityColors(colors: DensityChartColors): BrowserDiagnostic[] {
  const diags: BrowserDiagnostic[] = [];
  for (const key of DENSITY_COLOR_KEYS) {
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

export function sameBrushWindow(
  a: DensityBrushWindow | null,
  b: DensityBrushWindow | null,
): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    a.side === b.side &&
    a.sequence.assemblyId === b.sequence.assemblyId &&
    a.sequence.sequenceId === b.sequence.sequenceId &&
    a.start === b.start &&
    a.end === b.end
  );
}

export function densityStyleSignature(style: ResolvedDensityStyle): string {
  return [...DENSITY_COLOR_KEYS.map((k) => style.colors[k]), style.brushOpacity].join("|");
}
