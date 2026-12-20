import type {
  FeatureRef,
  GeometryPathCommand,
  MicroFeatureGlyph,
  MicroGeometry,
  MicroPoint,
  MicroRibbon,
} from "@synvista/core";
import {
  decomposeRibbonToPolygons,
  distanceToRibbonBoundary,
  windingNumber,
  type RibbonLobeDecomposition,
} from "./geometry-math.js";
import type { MicroZoomState } from "./micro-types.js";

export type MicroHitResult =
  | { readonly kind: "feature"; readonly feature: MicroFeatureGlyph }
  | { readonly kind: "pair"; readonly ribbon: MicroRibbon }
  | null;

export function microPlotFrame(geometry: MicroGeometry): {
  readonly plotLeft: number;
  readonly plotWidth: number;
} {
  const qTrack = geometry.queryTrack;
  const sTrack = geometry.subjectTrack;
  if (!qTrack) return { plotLeft: 0, plotWidth: geometry.width };
  const plotLeft = qTrack.x;
  const plotWidth = Math.max(qTrack.width, sTrack?.width ?? 0);
  return { plotLeft, plotWidth };
}

export function clampMicroZoom(
  scale: number,
  translateX: number,
  minScale: number,
  maxScale: number,
  plotWidth: number,
): MicroZoomState {
  const clampedScale = Math.min(maxScale, Math.max(minScale, scale));
  const minTranslate = plotWidth > 0 ? -(clampedScale - 1) * plotWidth : 0;
  const clampedTranslate = Math.min(0, Math.max(minTranslate, translateX));
  return Object.freeze({
    scale: clampedScale === 0 ? 0 : clampedScale,
    translateX: clampedTranslate === 0 ? 0 : clampedTranslate,
    minScale,
    maxScale,
  });
}

export function zoomAroundCssX(
  current: MicroZoomState,
  nextScale: number,
  cursorCssX: number,
  plotLeft: number,
  plotWidth: number,
): MicroZoomState {
  const clampedScale = Math.min(current.maxScale, Math.max(current.minScale, nextScale));
  const layoutX = plotLeft + (cursorCssX - plotLeft - current.translateX) / current.scale;
  const rawTranslate = cursorCssX - plotLeft - (layoutX - plotLeft) * clampedScale;
  return clampMicroZoom(clampedScale, rawTranslate, current.minScale, current.maxScale, plotWidth);
}

export function microLayoutToScreenX(
  x: number,
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
): number {
  return plotLeft + (x - plotLeft) * zoom.scale + zoom.translateX;
}

export function transformMicroCommands(
  commands: readonly GeometryPathCommand[],
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
): GeometryPathCommand[] {
  if (zoom.scale === 1 && zoom.translateX === 0) {
    return [...commands];
  }
  return commands.map((cmd) => {
    switch (cmd.type) {
      case "M":
      case "L":
        return { ...cmd, x: microLayoutToScreenX(cmd.x, plotLeft, zoom) };
      case "C":
        return {
          ...cmd,
          x1: microLayoutToScreenX(cmd.x1, plotLeft, zoom),
          x2: microLayoutToScreenX(cmd.x2, plotLeft, zoom),
          x: microLayoutToScreenX(cmd.x, plotLeft, zoom),
        };
      case "Z":
        return cmd;
    }
  });
}

export function transformMicroPoints(
  points: readonly MicroPoint[],
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
): MicroPoint[] {
  if (zoom.scale === 1 && zoom.translateX === 0) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }
  return points.map((p) => ({ x: microLayoutToScreenX(p.x, plotLeft, zoom), y: p.y }));
}

/**
 * Decomposes a microsynteny cubic feature-to-feature ribbon into Float32-safe
 * origin-relative non-self-intersecting lobe meshes in screen space (ADR 0007).
 * Never uses Earcut on twisted opposite-strand ribbons.
 */
export function decomposeMicroRibbonScreenSpace(
  ribbon: MicroRibbon,
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
  tolerancePx = 0.15,
): RibbonLobeDecomposition {
  const cmds = transformMicroCommands(ribbon.commands, plotLeft, zoom);
  const minX = microLayoutToScreenX(ribbon.bounds.x, plotLeft, zoom);
  const maxX = microLayoutToScreenX(ribbon.bounds.x + ribbon.bounds.width, plotLeft, zoom);
  const synthetic = {
    blockId: ribbon.pairId,
    order: ribbon.order,
    orientation: ribbon.orientation,
    dashed: ribbon.dashed,
    orientationLabel: null,
    commands: cmds,
    bounds: {
      x: Math.min(minX, maxX),
      y: ribbon.bounds.y,
      width: Math.abs(maxX - minX),
      height: ribbon.bounds.height,
    },
    fillRule: ribbon.fillRule,
    opacity: ribbon.opacity,
    subpixel: ribbon.subpixel,
    displayTreatment: ribbon.displayTreatment,
  };
  return decomposeRibbonToPolygons(synthetic, tolerancePx);
}

/**
 * Triangulates a strictly convex feature glyph polygon (4-vertex rect or 5-vertex arrow)
 * via origin-relative triangle fan (no Earcut required).
 */
export function triangulateConvexFeaturePolygon(points: readonly MicroPoint[]): {
  readonly originX: number;
  readonly originY: number;
  readonly localVertices: Float32Array;
  readonly indices: Uint32Array;
} | null {
  if (points.length < 3) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
  }
  const verts = new Float32Array(points.length * 2);
  for (let i = 0; i < points.length; i++) {
    verts[i * 2] = points[i]!.x - minX;
    verts[i * 2 + 1] = points[i]!.y - minY;
  }
  const tris: number[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    tris.push(0, i, i + 1);
  }
  return {
    originX: minX,
    originY: minY,
    localVertices: verts,
    indices: new Uint32Array(tris),
  };
}

function pointInPolygon(px: number, py: number, pts: readonly MicroPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i]!.x;
    const yi = pts[i]!.y;
    const xj = pts[j]!.x;
    const yj = pts[j]!.y;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - x0) ** 2 + (py - y0) ** 2;
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / lenSq));
  return (px - (x0 + t * dx)) ** 2 + (py - (y0 + t * dy)) ** 2;
}

function hitTestFeatureScreenSpace(
  cssX: number,
  cssY: number,
  feature: MicroFeatureGlyph,
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
  hitTolerance: number,
): boolean {
  const x0 = microLayoutToScreenX(feature.x, plotLeft, zoom);
  const x1 = microLayoutToScreenX(feature.x + feature.width, plotLeft, zoom);
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = feature.y;
  const maxY = feature.y + feature.height;

  if (
    cssX < minX - hitTolerance ||
    cssX > maxX + hitTolerance ||
    cssY < minY - hitTolerance ||
    cssY > maxY + hitTolerance
  ) {
    return false;
  }

  // For subpixel or narrow rects, expanded bounding box is exact and avoids zero-area polygon misses
  if (feature.glyphKind === "rect" || maxX - minX < 1) {
    return true;
  }

  const pts = transformMicroPoints(feature.points, plotLeft, zoom);
  if (pointInPolygon(cssX, cssY, pts)) return true;

  const tolSq = hitTolerance * hitTolerance;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    if (pointToSegmentDistSq(cssX, cssY, a.x, a.y, b.x, b.y) <= tolSq) return true;
  }
  return false;
}

function hitTestRibbonScreenSpace(
  cssX: number,
  cssY: number,
  ribbon: MicroRibbon,
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
  hitTolerance: number,
): boolean {
  const bx0 = microLayoutToScreenX(ribbon.bounds.x, plotLeft, zoom);
  const bx1 = microLayoutToScreenX(ribbon.bounds.x + ribbon.bounds.width, plotLeft, zoom);
  const minX = Math.min(bx0, bx1);
  const maxX = Math.max(bx0, bx1);
  const minY = ribbon.bounds.y;
  const maxY = ribbon.bounds.y + ribbon.bounds.height;

  if (
    cssX < minX - hitTolerance ||
    cssX > maxX + hitTolerance ||
    cssY < minY - hitTolerance ||
    cssY > maxY + hitTolerance
  ) {
    return false;
  }

  const cmds = transformMicroCommands(ribbon.commands, plotLeft, zoom);
  const screenRibbon = {
    commands: cmds,
    bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
  };
  if (windingNumber(cssX, cssY, screenRibbon) !== 0) return true;
  return distanceToRibbonBoundary(cssX, cssY, screenRibbon) <= hitTolerance;
}

/**
 * Synchronous analytical hit-testing for microsynteny features (top-most priority)
 * and cubic feature-to-feature anchor ribbons (last-drawn priority), aligned at every
 * horizontal zoom/pan level.
 */
export function pickMicroTarget(
  geometry: MicroGeometry,
  cssX: number,
  cssY: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
  hitTolerance: number,
): MicroHitResult {
  if (geometry.status !== "ready") return null;
  const { plotLeft } = microPlotFrame(geometry);

  // 1. Features are drawn above ribbons; check query & subject features (last-drawn wins)
  for (let i = geometry.subjectFeatures.length - 1; i >= 0; i--) {
    const f = geometry.subjectFeatures[i]!;
    if (hitTestFeatureScreenSpace(cssX, cssY, f, plotLeft, zoom, hitTolerance)) {
      return { kind: "feature", feature: f };
    }
  }
  for (let i = geometry.queryFeatures.length - 1; i >= 0; i--) {
    const f = geometry.queryFeatures[i]!;
    if (hitTestFeatureScreenSpace(cssX, cssY, f, plotLeft, zoom, hitTolerance)) {
      return { kind: "feature", feature: f };
    }
  }

  // 2. Anchor pair ribbons (last-drawn wins)
  for (let i = geometry.ribbons.length - 1; i >= 0; i--) {
    const r = geometry.ribbons[i]!;
    if (hitTestRibbonScreenSpace(cssX, cssY, r, plotLeft, zoom, hitTolerance)) {
      return { kind: "pair", ribbon: r };
    }
  }

  return null;
}

export function sameFeatureRef(a: FeatureRef | null, b: FeatureRef | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.annotationSetId === b.annotationSetId && a.featureId === b.featureId;
}
