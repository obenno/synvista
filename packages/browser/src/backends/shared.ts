import type { GeometryPathCommand, GeometryRibbon, ParallelGeometry } from "@synvista/core";
import { pickRibbon } from "../geometry-math.js";
import {
  DEFAULT_CHART_COLORS,
  DEFAULT_CHART_OPACITY,
  DEFAULT_HIT_TOLERANCE,
  DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  qualifiedSequenceKey,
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

interface TrackLabelOverlayCacheEntry {
  readonly geometry: ParallelGeometry | null;
  readonly width: number;
  readonly height: number;
  readonly sequenceLabels: Readonly<Record<string, string>> | null | undefined;
}

const trackLabelOverlayCache = new WeakMap<HTMLElement, TrackLabelOverlayCacheEntry>();

/**
 * HTML overlay for sequence track labels and empty-state banners rendered above the
 * canvas host without drawing text glyphs onto the raster backing store.
 * Memoizes `(geometry, width, height, sequenceLabels)` so hover/selection frames skip DOM rebuilds.
 */
export function syncTrackLabelOverlay(
  container: HTMLElement | null,
  existingOverlay: HTMLElement | null,
  geometry: ParallelGeometry | null,
  width: number,
  height: number,
  sequenceLabels?: Readonly<Record<string, string>> | null,
): HTMLElement | null {
  if (!container || !container.ownerDocument) return existingOverlay;
  if (existingOverlay) {
    const cached = trackLabelOverlayCache.get(existingOverlay);
    if (
      cached &&
      cached.geometry === geometry &&
      cached.width === width &&
      cached.height === height &&
      cached.sequenceLabels === sequenceLabels
    ) {
      return existingOverlay;
    }
  }

  const doc = container.ownerDocument;
  let overlay = existingOverlay;
  if (!overlay) {
    overlay = doc.createElement("div");
    overlay.setAttribute("data-role", "track-labels");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.position = "absolute";
    overlay.style.left = "0";
    overlay.style.top = "0";
    overlay.style.pointerEvents = "none";
    overlay.style.overflow = "hidden";
    container.style.position = container.style.position || "relative";
    container.appendChild(overlay);
  }

  overlay.style.width = `${Math.max(0, width)}px`;
  overlay.style.height = `${Math.max(0, height)}px`;
  trackLabelOverlayCache.set(overlay, { geometry, width, height, sequenceLabels });

  if (!geometry || geometry.status !== "ready" || width <= 0 || height <= 0) {
    overlay.replaceChildren();
    return overlay;
  }

  const nodes: HTMLElement[] = [];

  for (const track of geometry.tracks) {
    if (track.width < 18) continue;
    const span = doc.createElement("span");
    let mappedLabel: unknown;
    if (sequenceLabels) {
      const qualKey = qualifiedSequenceKey(track.sequence.assemblyId, track.sequence.sequenceId);
      if (Object.hasOwn(sequenceLabels, qualKey)) {
        mappedLabel = sequenceLabels[qualKey];
      } else if (Object.hasOwn(sequenceLabels, track.sequence.sequenceId)) {
        mappedLabel = sequenceLabels[track.sequence.sequenceId];
      }
    }
    const baseName =
      typeof mappedLabel === "string" && mappedLabel.length > 0
        ? mappedLabel
        : track.sequence.sequenceId;
    const basisTag = track.extentBasis === "full-length" ? "full" : "data";
    span.textContent = track.width >= 90 ? `${baseName} (${basisTag})` : baseName;
    span.style.position = "absolute";
    span.style.left = `${track.x}px`;
    span.style.width = `${track.width}px`;
    span.style.top =
      track.side === "query"
        ? `${Math.max(2, track.y - 16)}px`
        : `${Math.min(height - 14, track.y + track.height + 2)}px`;
    span.style.fontSize = "10px";
    span.style.lineHeight = "12px";
    span.style.fontFamily = "ui-monospace, SFMono-Regular, Menlo, monospace";
    span.style.color = "#334155";
    span.style.whiteSpace = "nowrap";
    span.style.overflow = "hidden";
    span.style.textOverflow = "ellipsis";
    span.style.textAlign = "center";
    nodes.push(span);
  }

  if (geometry.emptyLabel !== null) {
    const banner = doc.createElement("div");
    banner.setAttribute("data-role", "empty-overlay");
    banner.textContent = geometry.emptyLabel;
    banner.style.position = "absolute";
    banner.style.left = "0";
    banner.style.right = "0";
    banner.style.top = `${Math.max(0, Math.round(height / 2 - 12))}px`;
    banner.style.textAlign = "center";
    banner.style.fontSize = "13px";
    banner.style.fontFamily = "system-ui, -apple-system, sans-serif";
    banner.style.color = "#475569";
    nodes.push(banner);
  }

  overlay.replaceChildren(...nodes);
  return overlay;
}
