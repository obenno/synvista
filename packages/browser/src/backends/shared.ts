import type { GeometryPathCommand, GeometryRibbon, ParallelGeometry } from "@synvista/core";
import { pickRibbon } from "../geometry-math.js";
import {
  DEFAULT_CHART_COLORS,
  DEFAULT_CHART_OPACITY,
  DEFAULT_HIT_TOLERANCE,
  DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  type ResolvedChartStyle,
} from "../validation.js";

export const FALLBACK_STYLE: ResolvedChartStyle = {
  colors: DEFAULT_CHART_COLORS,
  opacity: DEFAULT_CHART_OPACITY,
  hitTolerance: DEFAULT_HIT_TOLERANCE,
  subpixelOutlineWidth: DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
};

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

export function buildRibbonBboxCache(
  ribbons: readonly GeometryRibbon[],
): Float64Array<ArrayBuffer> {
  const bboxCache = new Float64Array(ribbons.length * 4);
  for (let i = 0; i < ribbons.length; i++) {
    const r = ribbons[i]!;
    const off = i * 4;
    bboxCache[off] = r.bounds.x;
    bboxCache[off + 1] = r.bounds.y;
    bboxCache[off + 2] = r.bounds.x + r.bounds.width;
    bboxCache[off + 3] = r.bounds.y + r.bounds.height;
  }
  return bboxCache;
}

export function pickRibbonWithBboxCache(
  geometry: ParallelGeometry | null,
  bboxCache: Float64Array<ArrayBufferLike>,
  cssX: number,
  cssY: number,
  hitTolerance: number,
): string | null {
  if (!geometry || geometry.status !== "ready") {
    return null;
  }
  const ribbons = geometry.ribbons;
  const shortlist: GeometryRibbon[] = [];
  for (let i = 0; i < ribbons.length; i++) {
    const off = i * 4;
    if (
      cssX >= bboxCache[off]! - hitTolerance &&
      cssX <= bboxCache[off + 2]! + hitTolerance &&
      cssY >= bboxCache[off + 1]! - hitTolerance &&
      cssY <= bboxCache[off + 3]! + hitTolerance
    ) {
      shortlist.push(ribbons[i]!);
    }
  }
  if (shortlist.length === 0) return null;
  return pickRibbon(shortlist, cssX, cssY, hitTolerance);
}

export interface CanvasPathTarget {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  closePath(): void;
}

export function tracePathCommands(
  target: CanvasPathTarget,
  commands: readonly GeometryPathCommand[],
): void {
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        target.moveTo(cmd.x, cmd.y);
        break;
      case "L":
        target.lineTo(cmd.x, cmd.y);
        break;
      case "C":
        target.bezierCurveTo(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.x, cmd.y);
        break;
      case "Z":
        target.closePath();
        break;
    }
  }
}
