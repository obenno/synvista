import type {
  FeatureRef,
  GeometryPathCommand,
  MicroFeatureGlyph,
  MicroGeometry,
  MicroPoint,
  MicroRibbon,
} from "@axonflux/synvista-core";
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

export interface MicroFeatureLookup {
  readonly query: ReadonlyMap<string, MicroFeatureGlyph>;
  readonly subject: ReadonlyMap<string, MicroFeatureGlyph>;
}

function featureLookupKey(ref: FeatureRef): string {
  return `${ref.annotationSetId}\0${ref.featureId}`;
}

export function createMicroFeatureLookup(geometry: MicroGeometry): MicroFeatureLookup {
  const query = new Map<string, MicroFeatureGlyph>();
  for (const f of geometry.queryFeatures) {
    query.set(`${f.annotationSetId}\0${f.featureId}`, f);
  }
  const subject = new Map<string, MicroFeatureGlyph>();
  for (const f of geometry.subjectFeatures) {
    subject.set(`${f.annotationSetId}\0${f.featureId}`, f);
  }
  return { query, subject };
}

/**
 * Computes screen-space polygon points for a microsynteny feature at the given
 * horizontal zoom/pan transform while keeping arrow head geometry constant in
 * screen pixels (`headLen = min(screenWidth * 0.4, height * 0.6)`) so arrows
 * never stretch into sharp needles when zoomed in.
 */
export function transformMicroFeaturePoints(
  feature: MicroFeatureGlyph,
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
): MicroPoint[] {
  if (zoom.scale === 1 && zoom.translateX === 0) {
    return feature.points.map((p) => ({ x: p.x, y: p.y }));
  }
  const x0 = microLayoutToScreenX(feature.x, plotLeft, zoom);
  const x1 = microLayoutToScreenX(feature.x + feature.width, plotLeft, zoom);
  const width = Math.max(0, x1 - x0);
  const y = feature.y;
  const height = feature.height;

  if (
    feature.glyphKind === "arrow" &&
    (feature.strand === "forward" || feature.strand === "reverse") &&
    height > 0 &&
    width > 0
  ) {
    const headLen = Math.min(width * 0.4, height * 0.6);
    const midY = y + height / 2;
    if (feature.strand === "forward") {
      return [
        { x: x0, y },
        { x: x1 - headLen, y },
        { x: x1, y: midY },
        { x: x1 - headLen, y: y + height },
        { x: x0, y: y + height },
      ];
    }
    return [
      { x: x0 + headLen, y },
      { x: x1, y },
      { x: x1, y: y + height },
      { x: x0 + headLen, y: y + height },
      { x: x0, y: midY },
    ];
  }

  return [
    { x: x0, y },
    { x: x1, y },
    { x: x1, y: y + height },
    { x: x0, y: y + height },
  ];
}

function screenRibbonAttachmentSpan(
  feature: MicroFeatureGlyph,
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
): { readonly x0: number; readonly x1: number } {
  const pts = transformMicroFeaturePoints(feature, plotLeft, zoom);
  if (feature.glyphKind === "arrow" && pts.length === 5) {
    return { x0: pts[0]!.x, x1: pts[1]!.x };
  }
  return { x0: pts[0]!.x, x1: pts[1]!.x };
}

/**
 * Computes screen-space cubic Bezier ribbon commands and bounds aligned to the
 * constant-aspect screen-space arrow shaft vertices of both connected features.
 */
export function buildMicroRibbonScreenCommands(
  geometry: MicroGeometry,
  ribbon: MicroRibbon,
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
  featureLookup?: MicroFeatureLookup,
): {
  readonly commands: GeometryPathCommand[];
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
} {
  if (zoom.scale === 1 && zoom.translateX === 0) {
    return { commands: [...ribbon.commands], bounds: ribbon.bounds };
  }
  const qFeat = featureLookup
    ? featureLookup.query.get(featureLookupKey(ribbon.queryFeature))
    : geometry.queryFeatures.find(
        (f) =>
          f.annotationSetId === ribbon.queryFeature.annotationSetId &&
          f.featureId === ribbon.queryFeature.featureId,
      );
  const sFeat = featureLookup
    ? featureLookup.subject.get(featureLookupKey(ribbon.subjectFeature))
    : geometry.subjectFeatures.find(
        (f) =>
          f.annotationSetId === ribbon.subjectFeature.annotationSetId &&
          f.featureId === ribbon.subjectFeature.featureId,
      );

  if (!qFeat || !sFeat) {
    const cmds = transformMicroCommands(ribbon.commands, plotLeft, zoom);
    const bx0 = microLayoutToScreenX(ribbon.bounds.x, plotLeft, zoom);
    const bx1 = microLayoutToScreenX(ribbon.bounds.x + ribbon.bounds.width, plotLeft, zoom);
    return {
      commands: cmds,
      bounds: {
        x: Math.min(bx0, bx1),
        y: ribbon.bounds.y,
        width: Math.abs(bx1 - bx0),
        height: ribbon.bounds.height,
      },
    };
  }

  const qSpan = screenRibbonAttachmentSpan(qFeat, plotLeft, zoom);
  const sSpan = screenRibbonAttachmentSpan(sFeat, plotLeft, zoom);
  const q0 = qSpan.x0;
  const q1 = qSpan.x1;
  const s0 = sSpan.x0;
  const s1 = sSpan.x1;
  const reverse = ribbon.orientation === "reverse";
  const bottomFirst = reverse ? s1 : s0;
  const bottomSecond = reverse ? s0 : s1;
  const yq = ribbon.bounds.y;
  const ys = ribbon.bounds.y + ribbon.bounds.height;
  const curvature = geometry.curvature;
  const downY1 = yq + curvature * (ys - yq);
  const downY2 = yq + (1 - curvature) * (ys - yq);
  const upY1 = ys + curvature * (yq - ys);
  const upY2 = ys + (1 - curvature) * (yq - ys);

  const commands: GeometryPathCommand[] = [
    { type: "M", x: q0, y: yq },
    { type: "C", x1: q0, y1: downY1, x2: bottomFirst, y2: downY2, x: bottomFirst, y: ys },
    { type: "L", x: bottomSecond, y: ys },
    { type: "C", x1: bottomSecond, y1: upY1, x2: q1, y2: upY2, x: q1, y: yq },
    { type: "Z" },
  ];
  const minX = Math.min(q0, q1, s0, s1);
  const maxX = Math.max(q0, q1, s0, s1);
  return {
    commands,
    bounds: { x: minX, y: yq, width: maxX - minX, height: ys - yq },
  };
}

/**
 * Decomposes a microsynteny cubic feature-to-feature ribbon into Float32-safe
 * origin-relative non-self-intersecting lobe meshes in screen space (ADR 0007).
 * Never uses Earcut on twisted opposite-strand ribbons.
 */
export function decomposeMicroRibbonScreenSpace(
  geometry: MicroGeometry,
  ribbon: MicroRibbon,
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
  tolerancePx = 0.15,
  featureLookup?: MicroFeatureLookup,
): RibbonLobeDecomposition {
  const { commands: cmds, bounds } = buildMicroRibbonScreenCommands(
    geometry,
    ribbon,
    plotLeft,
    zoom,
    featureLookup,
  );
  const synthetic = {
    blockId: ribbon.pairId,
    order: ribbon.order,
    orientation: ribbon.orientation,
    dashed: ribbon.dashed,
    orientationLabel: null,
    commands: cmds,
    bounds,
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

  const pts = transformMicroFeaturePoints(feature, plotLeft, zoom);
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
  geometry: MicroGeometry,
  ribbon: MicroRibbon,
  plotLeft: number,
  zoom: Pick<MicroZoomState, "scale" | "translateX">,
  hitTolerance: number,
  featureLookup: MicroFeatureLookup,
): boolean {
  const screenRibbon = buildMicroRibbonScreenCommands(
    geometry,
    ribbon,
    plotLeft,
    zoom,
    featureLookup,
  );
  const { x: minX, y: minY, width, height } = screenRibbon.bounds;
  const maxX = minX + width;
  const maxY = minY + height;

  if (
    cssX < minX - hitTolerance ||
    cssX > maxX + hitTolerance ||
    cssY < minY - hitTolerance ||
    cssY > maxY + hitTolerance
  ) {
    return false;
  }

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
  const featureLookup = createMicroFeatureLookup(geometry);
  for (let i = geometry.ribbons.length - 1; i >= 0; i--) {
    const r = geometry.ribbons[i]!;
    if (
      hitTestRibbonScreenSpace(cssX, cssY, geometry, r, plotLeft, zoom, hitTolerance, featureLookup)
    ) {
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
