import type {
  DotplotAxisSequence,
  DotplotColorBy,
  DotplotDomain,
  DotplotGeometry,
  DotplotGridline,
  DotplotPoint,
  DotplotScoreRange,
  OneBestHitCounts,
  ReadonlyBlock,
  SequenceRef,
} from "@axonflux/synvista-core";
import type { DotplotChartColors } from "./dotplot-types.js";
import { hexToNumber } from "./validation.js";

export const SCORE_COLOR_BUCKETS = 32;
export const SCORE_UNSCORED_BUCKET = SCORE_COLOR_BUCKETS;

export interface ResolvedDotplotStyle {
  readonly colors: DotplotChartColors;
  readonly pointRadius: number;
  readonly opacity: number;
  readonly hitTolerance: number;
}

export interface DotplotRenderFrameState {
  readonly hoveredVisibleIndex: number;
  readonly style: ResolvedDotplotStyle;
  readonly generation: number;
  readonly viewportKey: string;
}

/**
 * Compact typed-array cache of all filtered points for the committed dataset & filter
 * configuration, enabling <5 ms interactive 2D brush zooms and O(1) spatial picking
 * on 100,000+ anchor pairs without re-allocating point objects on every viewport move.
 */
export interface DotplotFilteredCache {
  readonly datasetId: string;
  readonly revision: string;
  readonly queryAnnotationSetId: string;
  readonly subjectAnnotationSetId: string;
  readonly colorBy: DotplotColorBy;
  readonly scoreDefinitionId: string | null;
  readonly scoreDirection: "higher" | "lower" | "unspecified" | null;
  readonly scoreRange: DotplotScoreRange | null;
  readonly fullXDomain: DotplotDomain;
  readonly fullYDomain: DotplotDomain;
  readonly oneBestHitCounts: OneBestHitCounts | null;
  readonly unavailable: {
    readonly query: readonly SequenceRef[];
    readonly subject: readonly SequenceRef[];
  };
  readonly baseQuerySequences: readonly DotplotAxisSequence[];
  readonly baseSubjectSequences: readonly DotplotAxisSequence[];
  readonly count: number;
  readonly pairIds: readonly string[];
  readonly queryFeatureIds: readonly string[];
  readonly subjectFeatureIds: readonly string[];
  readonly querySequenceIds: readonly string[];
  readonly subjectSequenceIds: readonly string[];
  readonly queryMidpoints: Float64Array;
  readonly subjectMidpoints: Float64Array;
  readonly accX: Float64Array;
  readonly accY: Float64Array;
  /** 0 = forward, 1 = reverse, 2 = unknown */
  readonly orientationCode: Uint8Array;
  readonly blockIds: readonly (string | null)[];
  readonly scores: Float64Array;
  readonly hasScore: Uint8Array;
  readonly normalizedScores: Float32Array;
  readonly colorBuckets: Uint8Array;
}

export interface DotplotRenderScene {
  readonly status: "ready" | "suspended";
  readonly reason: "insufficient-size" | null;
  readonly sceneKey: number;
  readonly width: number;
  readonly height: number;
  readonly plotBounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly pointRadius: number;
  readonly opacity: number;
  readonly colorBy: DotplotColorBy;
  readonly fullXDomain: DotplotDomain;
  readonly fullYDomain: DotplotDomain;
  readonly xDomain: DotplotDomain;
  readonly yDomain: DotplotDomain;
  readonly isZoomed: boolean;
  readonly totalFilteredPoints: number;
  readonly visibleCount: number;
  readonly emptyLabel: "No anchor pairs" | "No visible pairs" | "No available extents" | null;
  readonly querySequences: readonly DotplotAxisSequence[];
  readonly subjectSequences: readonly DotplotAxisSequence[];
  readonly gridlines: readonly DotplotGridline[];
  /** Indices into `DotplotFilteredCache` for each visible point in canonical order. */
  readonly visibleIndices: Uint32Array;
  readonly screenX: Float32Array;
  readonly screenY: Float32Array;
  readonly visibleColorBuckets: Uint8Array;
}

export function orientationFromCode(code: number): ReadonlyBlock["orientation"] {
  if (code === 0) return "forward";
  if (code === 1) return "reverse";
  return "unknown";
}

function orientationToCode(o: ReadonlyBlock["orientation"]): number {
  if (o === "forward") return 0;
  if (o === "reverse") return 1;
  return 2;
}

function parseHexRgb(hex: string): readonly [number, number, number] {
  const n = hexToNumber(hex);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function interpolateHexColor(lowHex: string, highHex: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const [r0, g0, b0] = parseHexRgb(lowHex);
  const [r1, g1, b1] = parseHexRgb(highHex);
  const r = Math.round(r0 + (r1 - r0) * clamped);
  const g = Math.round(g0 + (g1 - g0) * clamped);
  const b = Math.round(b0 + (b1 - b0) * clamped);
  const hex = ((r << 16) | (g << 8) | b).toString(16).padStart(6, "0");
  return `#${hex}`;
}

export function buildColorPaletteHex(
  colorBy: DotplotColorBy,
  colors: DotplotChartColors,
): readonly string[] {
  if (colorBy === "uniform") {
    return [colors.pointFill];
  }
  if (colorBy === "orientation") {
    return [colors.forwardFill, colors.reverseFill, colors.unknownFill];
  }
  const palette: string[] = new Array(SCORE_COLOR_BUCKETS + 1);
  for (let i = 0; i < SCORE_COLOR_BUCKETS; i++) {
    const t = SCORE_COLOR_BUCKETS > 1 ? i / (SCORE_COLOR_BUCKETS - 1) : 0.5;
    palette[i] = interpolateHexColor(colors.scoreLowFill, colors.scoreHighFill, t);
  }
  palette[SCORE_UNSCORED_BUCKET] = colors.unscoredFill;
  return palette;
}

export function buildFilteredCacheFromGeometry(geometry: DotplotGeometry): DotplotFilteredCache {
  const pts = geometry.points;
  const count = pts.length;
  const pairIds = new Array<string>(count);
  const queryFeatureIds = new Array<string>(count);
  const subjectFeatureIds = new Array<string>(count);
  const querySequenceIds = new Array<string>(count);
  const subjectSequenceIds = new Array<string>(count);
  const queryMidpoints = new Float64Array(count);
  const subjectMidpoints = new Float64Array(count);
  const accX = new Float64Array(count);
  const accY = new Float64Array(count);
  const orientationCode = new Uint8Array(count);
  const blockIds = new Array<string | null>(count);
  const scores = new Float64Array(count);
  const hasScore = new Uint8Array(count);
  const normalizedScores = new Float32Array(count);
  const colorBuckets = new Uint8Array(count);

  const colorBy = geometry.colorBy;
  for (let i = 0; i < count; i++) {
    const p = pts[i]!;
    pairIds[i] = p.pairId;
    queryFeatureIds[i] = p.queryFeatureId;
    subjectFeatureIds[i] = p.subjectFeatureId;
    querySequenceIds[i] = p.querySequenceId;
    subjectSequenceIds[i] = p.subjectSequenceId;
    queryMidpoints[i] = p.queryMidpoint;
    subjectMidpoints[i] = p.subjectMidpoint;
    accX[i] = p.accumulatedX;
    accY[i] = p.accumulatedY;
    const oCode = orientationToCode(p.orientation);
    orientationCode[i] = oCode;
    blockIds[i] = p.blockId;
    if (p.score !== null) {
      hasScore[i] = 1;
      scores[i] = p.score;
    }
    if (p.normalizedScore !== null) {
      normalizedScores[i] = p.normalizedScore;
    } else {
      normalizedScores[i] = -1;
    }

    if (colorBy === "uniform") {
      colorBuckets[i] = 0;
    } else if (colorBy === "orientation") {
      colorBuckets[i] = oCode;
    } else {
      if (p.normalizedScore === null) {
        colorBuckets[i] = SCORE_UNSCORED_BUCKET;
      } else {
        const clamped = Math.max(0, Math.min(1, p.normalizedScore));
        colorBuckets[i] = Math.min(
          SCORE_COLOR_BUCKETS - 1,
          Math.round(clamped * (SCORE_COLOR_BUCKETS - 1)),
        );
      }
    }
  }

  return {
    datasetId: geometry.datasetId,
    revision: geometry.revision,
    queryAnnotationSetId: geometry.queryAnnotationSetId,
    subjectAnnotationSetId: geometry.subjectAnnotationSetId,
    colorBy,
    scoreDefinitionId: geometry.scoreDefinitionId,
    scoreDirection: geometry.scoreDirection,
    scoreRange: geometry.scoreRange,
    fullXDomain: geometry.fullXDomain,
    fullYDomain: geometry.fullYDomain,
    oneBestHitCounts: geometry.oneBestHitCounts,
    unavailable: geometry.unavailable,
    baseQuerySequences: geometry.querySequences,
    baseSubjectSequences: geometry.subjectSequences,
    count,
    pairIds,
    queryFeatureIds,
    subjectFeatureIds,
    querySequenceIds,
    subjectSequenceIds,
    queryMidpoints,
    subjectMidpoints,
    accX,
    accY,
    orientationCode,
    blockIds,
    scores,
    hasScore,
    normalizedScores,
    colorBuckets,
  };
}

function projectAxisSequences(
  baseSequences: readonly DotplotAxisSequence[],
  activeDomain: DotplotDomain,
  plotStartPx: number,
  plotSpanPx: number,
  invertAxis: boolean,
): DotplotAxisSequence[] {
  const domainSpan = activeDomain.end - activeDomain.start;
  const mapCoord = (bp: number): number => {
    if (!(domainSpan > 0)) return plotStartPx;
    const t = (bp - activeDomain.start) / domainSpan;
    const val = invertAxis
      ? plotStartPx + plotSpanPx - t * plotSpanPx
      : plotStartPx + t * plotSpanPx;
    return val === 0 ? 0 : val;
  };

  return baseSequences.map((seq) => {
    const visible =
      seq.accumulatedEnd > activeDomain.start && seq.accumulatedStart < activeDomain.end;
    const clippedStartBp = visible
      ? Math.max(seq.accumulatedStart, activeDomain.start)
      : seq.accumulatedStart;
    const clippedEndBp = visible
      ? Math.min(seq.accumulatedEnd, activeDomain.end)
      : seq.accumulatedStart;
    const startPx = mapCoord(seq.accumulatedStart);
    const endPx = mapCoord(seq.accumulatedEnd);
    const clippedStartPx = visible ? mapCoord(clippedStartBp) : startPx;
    const clippedEndPx = visible ? mapCoord(clippedEndBp) : endPx;
    const labelPositionPx = visible
      ? 0.5 * (clippedStartPx + clippedEndPx)
      : 0.5 * (startPx + endPx);
    const labelVisible = visible && Math.abs(clippedEndPx - clippedStartPx) > 0;

    return {
      ...seq,
      visible,
      clippedStartBp: clippedStartBp === 0 ? 0 : clippedStartBp,
      clippedEndBp: clippedEndBp === 0 ? 0 : clippedEndBp,
      startPx,
      endPx,
      clippedStartPx,
      clippedEndPx,
      labelPositionPx: labelPositionPx === 0 ? 0 : labelPositionPx,
      labelVisible,
    };
  });
}

function projectGridlines(
  querySeqs: readonly DotplotAxisSequence[],
  subjectSeqs: readonly DotplotAxisSequence[],
  xDomain: DotplotDomain,
  yDomain: DotplotDomain,
  plotBounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): DotplotGridline[] {
  const lines: DotplotGridline[] = [];
  const xSpan = xDomain.end - xDomain.start;
  const ySpan = yDomain.end - yDomain.start;

  if (xSpan > 0) {
    for (let i = 1; i < querySeqs.length; i++) {
      const prev = querySeqs[i - 1]!;
      const curr = querySeqs[i]!;
      const pos = curr.accumulatedStart;
      if (pos > xDomain.start && pos < xDomain.end) {
        const px = plotBounds.x + ((pos - xDomain.start) / xSpan) * plotBounds.width;
        lines.push({
          axis: "x",
          accumulatedPosition: pos,
          pixelPosition: px === 0 ? 0 : px,
          dashed: true,
          beforeSequence: prev.sequence,
          afterSequence: curr.sequence,
        });
      }
    }
  }

  if (ySpan > 0) {
    for (let i = 1; i < subjectSeqs.length; i++) {
      const prev = subjectSeqs[i - 1]!;
      const curr = subjectSeqs[i]!;
      const pos = curr.accumulatedStart;
      if (pos > yDomain.start && pos < yDomain.end) {
        const px =
          plotBounds.y + plotBounds.height - ((pos - yDomain.start) / ySpan) * plotBounds.height;
        lines.push({
          axis: "y",
          accumulatedPosition: pos,
          pixelPosition: px === 0 ? 0 : px,
          dashed: true,
          beforeSequence: prev.sequence,
          afterSequence: curr.sequence,
        });
      }
    }
  }

  return lines;
}

export function projectDotplotScene(params: {
  readonly cache: DotplotFilteredCache;
  readonly sceneKey: number;
  readonly width: number;
  readonly height: number;
  readonly paddingTop: number;
  readonly paddingRight: number;
  readonly paddingBottom: number;
  readonly paddingLeft: number;
  readonly pointRadius: number;
  readonly opacity: number;
  readonly xDomain: DotplotDomain;
  readonly yDomain: DotplotDomain;
}): DotplotRenderScene {
  const {
    cache,
    sceneKey,
    width,
    height,
    paddingTop,
    paddingRight,
    paddingBottom,
    paddingLeft,
    pointRadius,
    opacity,
    xDomain,
    yDomain,
  } = params;

  const plotWidth = width - paddingLeft - paddingRight;
  const plotHeight = height - paddingTop - paddingBottom;
  const plotBounds = {
    x: paddingLeft,
    y: paddingTop,
    width: Math.max(0, plotWidth),
    height: Math.max(0, plotHeight),
  };

  const isZoomed =
    xDomain.start > cache.fullXDomain.start ||
    xDomain.end < cache.fullXDomain.end ||
    yDomain.start > cache.fullYDomain.start ||
    yDomain.end < cache.fullYDomain.end;

  if (!(width > 0 && height > 0 && plotWidth > 0 && plotHeight > 0)) {
    return {
      status: "suspended",
      reason: "insufficient-size",
      sceneKey,
      width,
      height,
      plotBounds,
      pointRadius,
      opacity,
      colorBy: cache.colorBy,
      fullXDomain: cache.fullXDomain,
      fullYDomain: cache.fullYDomain,
      xDomain,
      yDomain,
      isZoomed,
      totalFilteredPoints: cache.count,
      visibleCount: 0,
      emptyLabel: null,
      querySequences: [],
      subjectSequences: [],
      gridlines: [],
      visibleIndices: new Uint32Array(0),
      screenX: new Float32Array(0),
      screenY: new Float32Array(0),
      visibleColorBuckets: new Uint8Array(0),
    };
  }

  if (
    cache.baseQuerySequences.length === 0 ||
    cache.baseSubjectSequences.length === 0 ||
    cache.fullXDomain.end <= 0 ||
    cache.fullYDomain.end <= 0
  ) {
    return {
      status: "ready",
      reason: null,
      sceneKey,
      width,
      height,
      plotBounds,
      pointRadius,
      opacity,
      colorBy: cache.colorBy,
      fullXDomain: cache.fullXDomain,
      fullYDomain: cache.fullYDomain,
      xDomain,
      yDomain,
      isZoomed,
      totalFilteredPoints: 0,
      visibleCount: 0,
      emptyLabel: "No available extents",
      querySequences: [],
      subjectSequences: [],
      gridlines: [],
      visibleIndices: new Uint32Array(0),
      screenX: new Float32Array(0),
      screenY: new Float32Array(0),
      visibleColorBuckets: new Uint8Array(0),
    };
  }

  const querySequences = projectAxisSequences(
    cache.baseQuerySequences,
    xDomain,
    plotBounds.x,
    plotBounds.width,
    false,
  );
  const subjectSequences = projectAxisSequences(
    cache.baseSubjectSequences,
    yDomain,
    plotBounds.y,
    plotBounds.height,
    true,
  );
  const gridlines = projectGridlines(
    querySequences,
    subjectSequences,
    xDomain,
    yDomain,
    plotBounds,
  );

  const count = cache.count;
  const accX = cache.accX;
  const accY = cache.accY;
  const buckets = cache.colorBuckets;
  const x0 = xDomain.start;
  const x1 = xDomain.end;
  const y0 = yDomain.start;
  const y1 = yDomain.end;
  const invXSpan = plotBounds.width / (x1 - x0);
  const invYSpan = plotBounds.height / (y1 - y0);
  const plotX = plotBounds.x;
  const plotBottom = plotBounds.y + plotBounds.height;

  // Pass 1: count visible points so we allocate exact typed arrays without resizing
  let visibleCount = 0;
  if (!isZoomed) {
    visibleCount = count;
  } else {
    for (let i = 0; i < count; i++) {
      const ax = accX[i]!;
      const ay = accY[i]!;
      if (ax >= x0 && ax <= x1 && ay >= y0 && ay <= y1) {
        visibleCount++;
      }
    }
  }

  const visibleIndices = new Uint32Array(visibleCount);
  const screenX = new Float32Array(visibleCount);
  const screenY = new Float32Array(visibleCount);
  const visibleColorBuckets = new Uint8Array(visibleCount);

  if (!isZoomed) {
    for (let i = 0; i < count; i++) {
      visibleIndices[i] = i;
      screenX[i] = plotX + (accX[i]! - x0) * invXSpan;
      screenY[i] = plotBottom - (accY[i]! - y0) * invYSpan;
      visibleColorBuckets[i] = buckets[i]!;
    }
  } else {
    let out = 0;
    for (let i = 0; i < count; i++) {
      const ax = accX[i]!;
      const ay = accY[i]!;
      if (ax >= x0 && ax <= x1 && ay >= y0 && ay <= y1) {
        visibleIndices[out] = i;
        screenX[out] = plotX + (ax - x0) * invXSpan;
        screenY[out] = plotBottom - (ay - y0) * invYSpan;
        visibleColorBuckets[out] = buckets[i]!;
        out++;
      }
    }
  }

  const emptyLabel =
    count === 0
      ? ("No anchor pairs" as const)
      : visibleCount === 0
        ? ("No visible pairs" as const)
        : null;

  return {
    status: "ready",
    reason: null,
    sceneKey,
    width,
    height,
    plotBounds,
    pointRadius,
    opacity,
    colorBy: cache.colorBy,
    fullXDomain: cache.fullXDomain,
    fullYDomain: cache.fullYDomain,
    xDomain,
    yDomain,
    isZoomed,
    totalFilteredPoints: count,
    visibleCount,
    emptyLabel,
    querySequences,
    subjectSequences,
    gridlines,
    visibleIndices,
    screenX,
    screenY,
    visibleColorBuckets,
  };
}

/**
 * Materializes a full core `DotplotGeometry` snapshot for `serializeDotplotSvg`.
 */
export function materializeDotplotGeometry(
  cache: DotplotFilteredCache,
  scene: DotplotRenderScene,
): DotplotGeometry {
  if (scene.status === "suspended") {
    return {
      datasetId: cache.datasetId,
      revision: cache.revision,
      coordinateSystem: "zero-based-half-open",
      queryAnnotationSetId: cache.queryAnnotationSetId,
      subjectAnnotationSetId: cache.subjectAnnotationSetId,
      status: "suspended",
      reason: "insufficient-size",
      emptyLabel: null,
      width: scene.width,
      height: scene.height,
      plotBounds: scene.plotBounds,
      pointRadius: scene.pointRadius,
      opacity: scene.opacity,
      colorBy: cache.colorBy,
      scoreDefinitionId: cache.scoreDefinitionId,
      scoreDirection: cache.scoreDirection,
      scoreRange: cache.scoreRange,
      fullXDomain: cache.fullXDomain,
      fullYDomain: cache.fullYDomain,
      xDomain: scene.xDomain,
      yDomain: scene.yDomain,
      isZoomed: scene.isZoomed,
      totalFilteredPoints: cache.count,
      visiblePointCount: 0,
      oneBestHitCounts: cache.oneBestHitCounts,
      querySequences: [],
      subjectSequences: [],
      gridlines: [],
      points: [],
      unavailable: cache.unavailable,
    };
  }

  const n = scene.visibleCount;
  const points: DotplotPoint[] = new Array(n);
  const visIdx = scene.visibleIndices;
  const sx = scene.screenX;
  const sy = scene.screenY;

  for (let i = 0; i < n; i++) {
    const ci = visIdx[i]!;
    const ns = cache.normalizedScores[ci]!;
    points[i] = {
      pairId: cache.pairIds[ci]!,
      queryFeatureId: cache.queryFeatureIds[ci]!,
      subjectFeatureId: cache.subjectFeatureIds[ci]!,
      querySequenceId: cache.querySequenceIds[ci]!,
      subjectSequenceId: cache.subjectSequenceIds[ci]!,
      queryMidpoint: cache.queryMidpoints[ci]!,
      subjectMidpoint: cache.subjectMidpoints[ci]!,
      accumulatedX: cache.accX[ci]!,
      accumulatedY: cache.accY[ci]!,
      x: sx[i]!,
      y: sy[i]!,
      orientation: orientationFromCode(cache.orientationCode[ci]!),
      blockId: cache.blockIds[ci]!,
      score: cache.hasScore[ci] === 1 ? cache.scores[ci]! : null,
      normalizedScore: ns >= 0 ? ns : null,
    };
  }

  return {
    datasetId: cache.datasetId,
    revision: cache.revision,
    coordinateSystem: "zero-based-half-open",
    queryAnnotationSetId: cache.queryAnnotationSetId,
    subjectAnnotationSetId: cache.subjectAnnotationSetId,
    status: "ready",
    reason: null,
    emptyLabel: scene.emptyLabel,
    width: scene.width,
    height: scene.height,
    plotBounds: scene.plotBounds,
    pointRadius: scene.pointRadius,
    opacity: scene.opacity,
    colorBy: cache.colorBy,
    scoreDefinitionId: cache.scoreDefinitionId,
    scoreDirection: cache.scoreDirection,
    scoreRange: cache.scoreRange,
    fullXDomain: cache.fullXDomain,
    fullYDomain: cache.fullYDomain,
    xDomain: scene.xDomain,
    yDomain: scene.yDomain,
    isZoomed: scene.isZoomed,
    totalFilteredPoints: cache.count,
    visiblePointCount: n,
    oneBestHitCounts: cache.oneBestHitCounts,
    querySequences: scene.querySequences,
    subjectSequences: scene.subjectSequences,
    gridlines: scene.gridlines,
    points,
    unavailable: cache.unavailable,
  };
}

/**
 * Typed-array CSR uniform pixel grid for O(1) synchronous nearest-pair hover picking
 * on 100,000+ dotplot points with zero per-query allocations.
 */
export class DotplotSpatialIndex {
  private readonly originX: number;
  private readonly originY: number;
  private readonly cellSize: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly offsets: Uint32Array;
  private readonly indices: Uint32Array;
  private readonly screenX: Float32Array;
  private readonly screenY: Float32Array;

  constructor(scene: DotplotRenderScene, cellSize = 16) {
    this.screenX = scene.screenX;
    this.screenY = scene.screenY;
    this.originX = scene.plotBounds.x;
    this.originY = scene.plotBounds.y;
    const cs = Math.max(8, cellSize);
    this.cellSize = cs;

    const n = scene.visibleCount;
    if (
      n === 0 ||
      scene.status !== "ready" ||
      !(scene.plotBounds.width > 0 && scene.plotBounds.height > 0)
    ) {
      this.cols = 0;
      this.rows = 0;
      this.offsets = new Uint32Array(1);
      this.indices = new Uint32Array(0);
      return;
    }

    const cols = Math.max(1, Math.ceil(scene.plotBounds.width / cs));
    const rows = Math.max(1, Math.ceil(scene.plotBounds.height / cs));
    this.cols = cols;
    this.rows = rows;
    const totalCells = cols * rows;
    const offsets = new Uint32Array(totalCells + 1);
    const sx = scene.screenX;
    const sy = scene.screenY;
    const ox = this.originX;
    const oy = this.originY;
    const invCs = 1 / cs;

    // Pass 1: count points per cell
    for (let i = 0; i < n; i++) {
      let cx = Math.floor((sx[i]! - ox) * invCs);
      let cy = Math.floor((sy[i]! - oy) * invCs);
      if (cx < 0) cx = 0;
      else if (cx >= cols) cx = cols - 1;
      if (cy < 0) cy = 0;
      else if (cy >= rows) cy = rows - 1;
      offsets[cy * cols + cx + 1] = offsets[cy * cols + cx + 1]! + 1;
    }

    // Prefix sum
    for (let c = 0; c < totalCells; c++) {
      offsets[c + 1] = offsets[c + 1]! + offsets[c]!;
    }

    // Pass 2: scatter visible point indices
    const indices = new Uint32Array(n);
    const cursor = offsets.slice(0, totalCells);
    for (let i = 0; i < n; i++) {
      let cx = Math.floor((sx[i]! - ox) * invCs);
      let cy = Math.floor((sy[i]! - oy) * invCs);
      if (cx < 0) cx = 0;
      else if (cx >= cols) cx = cols - 1;
      if (cy < 0) cy = 0;
      else if (cy >= rows) cy = rows - 1;
      const cell = cy * cols + cx;
      const pos = cursor[cell]!;
      indices[pos] = i;
      cursor[cell] = pos + 1;
    }

    this.offsets = offsets;
    this.indices = indices;
  }

  /**
   * Synchronously finds the nearest visible point index within `maxDistancePx`,
   * or `-1` when no point lies within the search radius.
   */
  pickNearest(cssX: number, cssY: number, maxDistancePx: number): number {
    if (this.cols === 0 || this.rows === 0 || !(maxDistancePx >= 0)) {
      return -1;
    }

    const invCs = 1 / this.cellSize;
    const minCol = Math.max(0, Math.floor((cssX - maxDistancePx - this.originX) * invCs));
    const maxCol = Math.min(
      this.cols - 1,
      Math.floor((cssX + maxDistancePx - this.originX) * invCs),
    );
    const minRow = Math.max(0, Math.floor((cssY - maxDistancePx - this.originY) * invCs));
    const maxRow = Math.min(
      this.rows - 1,
      Math.floor((cssY + maxDistancePx - this.originY) * invCs),
    );

    if (minCol > maxCol || minRow > maxRow) return -1;

    let bestIdx = -1;
    let bestDistSq = maxDistancePx * maxDistancePx;
    const offsets = this.offsets;
    const indices = this.indices;
    const sx = this.screenX;
    const sy = this.screenY;
    const cols = this.cols;

    for (let r = minRow; r <= maxRow; r++) {
      const rowBase = r * cols;
      for (let c = minCol; c <= maxCol; c++) {
        const cell = rowBase + c;
        const start = offsets[cell]!;
        const end = offsets[cell + 1]!;
        for (let k = start; k < end; k++) {
          const idx = indices[k]!;
          const dx = sx[idx]! - cssX;
          const dy = sy[idx]! - cssY;
          const distSq = dx * dx + dy * dy;
          if (distSq < bestDistSq || (distSq === bestDistSq && (bestIdx === -1 || idx < bestIdx))) {
            bestDistSq = distSq;
            bestIdx = idx;
          }
        }
      }
    }

    return bestIdx;
  }
}
