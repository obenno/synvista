import { checkPreparedOperation, type PreparedDataset } from "./prepare.js";
import { diagnostic, failure, operationError, success } from "./results.js";
import type {
  DensityBin,
  DensityBinningMode,
  DensityDisplayMode,
  DensityExtentBasis,
  DensityGeometry,
  DensityLayoutOptions,
  DensityMetric,
  DensityTick,
  Diagnostic,
  GeometrySide,
  Region,
  RegionMode,
  Result,
  SequenceRef,
  SequenceSummary,
} from "./types.js";

const DEFAULT_HORIZONTAL_PADDING = 16;
const DEFAULT_TOP_PADDING = 22;
const DEFAULT_BOTTOM_PADDING = 8;
const DEFAULT_AXIS_HEIGHT = 24;
const DEFAULT_TICK_TARGET_COUNT = 6;
const DEFAULT_BAR_GAP = 1;
const MIN_PLOT_WIDTH = 4;
const MIN_PLOT_HEIGHT = 4;
const MAX_DENSITY_BINS = 10_000;
const MAX_TICKS = 200;

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

function formatCompactBp(bp: number): string {
  if (bp === 0) return "0";
  const abs = Math.abs(bp);
  const trim = (val: number, suffix: string): string => {
    const fixed = val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2);
    const cleaned = fixed.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
    return `${cleaned} ${suffix}`;
  };
  if (abs >= 1e9) return trim(bp / 1e9, "Gb");
  if (abs >= 1e6) return trim(bp / 1e6, "Mb");
  if (abs >= 1e3) return trim(bp / 1e3, "kb");
  return `${bp} bp`;
}

/**
 * D3-compatible nice step selector (`1`, `2`, `5` * 10^n) clamped to integer >= 1 bp.
 */
function niceTickStep(span: number, targetCount: number): number {
  if (!(span > 0) || !(targetCount > 0)) return 0;
  const step0 = span / targetCount;
  if (!Number.isFinite(step0) || step0 <= 0) return 0;
  let step1 = Math.pow(10, Math.floor(Math.log10(step0)));
  const error = step0 / step1;
  if (error >= Math.SQRT2 * 5) step1 *= 10;
  else if (error >= Math.sqrt(10)) step1 *= 5;
  else if (error >= Math.SQRT2) step1 *= 2;
  const rounded = Math.round(step1);
  return Math.max(1, Number.isFinite(rounded) && rounded > 0 ? rounded : Math.ceil(step0));
}

function buildDensityTicks(
  domainStart: number,
  domainEnd: number,
  plotX: number,
  pxPerBp: number,
  targetCount: number,
): DensityTick[] {
  if (targetCount <= 0 || !(domainEnd > domainStart) || !(pxPerBp > 0)) return [];
  const span = domainEnd - domainStart;
  const step = niceTickStep(span, targetCount);
  if (!(step > 0)) return [];

  const ticks: DensityTick[] = [];
  const firstMultiple = Math.ceil(domainStart / step) * step;
  if (firstMultiple > domainStart) {
    ticks.push({
      position: domainStart,
      x: normalizeZero(plotX),
      label: formatCompactBp(domainStart),
    });
  }
  for (let pos = firstMultiple; pos <= domainEnd && ticks.length < MAX_TICKS; pos += step) {
    if (ticks.length > 0 && ticks[ticks.length - 1]!.position === pos) continue;
    ticks.push({
      position: pos,
      x: normalizeZero(plotX + (pos - domainStart) * pxPerBp),
      label: formatCompactBp(pos),
    });
  }
  const last = ticks[ticks.length - 1];
  if (!last || last.position < domainEnd) {
    const endX = normalizeZero(plotX + span * pxPerBp);
    if (!last || endX - last.x >= 32) {
      ticks.push({
        position: domainEnd,
        x: endX,
        label: formatCompactBp(domainEnd),
      });
    }
  }
  return ticks;
}

const HEX_RGB_PATTERN = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function parseHexRgb(hex: string): readonly [number, number, number] {
  if (typeof hex !== "string") return [0, 0, 0];
  const match = HEX_RGB_PATTERN.exec(hex);
  if (!match) return [0, 0, 0];
  const raw = match[1]!;
  if (raw.length === 3) {
    return [
      Number.parseInt(raw[0]! + raw[0]!, 16),
      Number.parseInt(raw[1]! + raw[1]!, 16),
      Number.parseInt(raw[2]! + raw[2]!, 16),
    ];
  }
  return [
    Number.parseInt(raw.slice(0, 2), 16),
    Number.parseInt(raw.slice(2, 4), 16),
    Number.parseInt(raw.slice(4, 6), 16),
  ];
}

function byteToHex(value: number): string {
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(255, Math.round(value))) : 0;
  return clamped.toString(16).padStart(2, "0");
}

/**
 * Linearly interpolates between two `#RGB`/`#RRGGBB` hex colors at `t` in `[0, 1]`.
 * Shared between core SVG serialization and browser WebGL / Canvas 2D / PNG renderers.
 */
export function interpolateDensityHexColor(lowHex: string, highHex: string, t: number): string {
  const clamped = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
  const [r0, g0, b0] = parseHexRgb(lowHex);
  const [r1, g1, b1] = parseHexRgb(highHex);
  const r = r0 + (r1 - r0) * clamped;
  const g = g0 + (g1 - g0) * clamped;
  const b = b0 + (b1 - b0) * clamped;
  return `#${byteToHex(r)}${byteToHex(g)}${byteToHex(b)}`;
}

/**
 * Converts a genomic base-pair coordinate into a CSS X coordinate inside `geometry.plotArea`.
 * Returns `null` when the geometry is suspended or has no displayable domain.
 */
export function densityBpToX(geometry: DensityGeometry, bp: number): number | null {
  if (
    geometry.status !== "ready" ||
    geometry.domain === null ||
    !(geometry.pxPerBp > 0) ||
    !Number.isFinite(bp)
  ) {
    return null;
  }
  return normalizeZero(geometry.plotArea.x + (bp - geometry.domain.start) * geometry.pxPerBp);
}

/**
 * Converts a CSS X coordinate into a continuous genomic base-pair coordinate clamped to
 * `[geometry.domain.start, geometry.domain.end]`. Returns `null` when suspended or domain-less.
 */
export function densityXToBp(geometry: DensityGeometry, cssX: number): number | null {
  if (
    geometry.status !== "ready" ||
    geometry.domain === null ||
    !(geometry.pxPerBp > 0) ||
    !Number.isFinite(cssX)
  ) {
    return null;
  }
  const raw = geometry.domain.start + (cssX - geometry.plotArea.x) / geometry.pxPerBp;
  return Math.max(geometry.domain.start, Math.min(geometry.domain.end, raw));
}

/**
 * Synchronously picks the density bin under CSS coordinates `(cssX, cssY)` within `geometry.plotArea`.
 */
export function pickDensityBin(
  geometry: DensityGeometry,
  cssX: number,
  cssY: number,
): DensityBin | null {
  if (
    geometry.status !== "ready" ||
    geometry.bins.length === 0 ||
    !Number.isFinite(cssX) ||
    !Number.isFinite(cssY)
  ) {
    return null;
  }
  const { x, y, width, height } = geometry.plotArea;
  if (cssX < x || cssX > x + width || cssY < y || cssY > y + height) {
    return null;
  }
  const bins = geometry.bins;
  // Binary search by bin right edge for O(log N) exact picking.
  let lo = 0;
  let hi = bins.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const bin = bins[mid]!;
    if (cssX < bin.x + bin.width) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return bins[lo] ?? null;
}

function chooseAutoTargetBins(featureCountInDomain: number): number {
  if (featureCountInDomain > 1000) return 100;
  if (featureCountInDomain > 100) return 50;
  if (featureCountInDomain > 50) return 10;
  return 5;
}

function findBinIndex(binEnds: Float64Array, pos: number): number {
  let lo = 0;
  let hi = binEnds.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (pos < binEnds[mid]!) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return lo;
}

function validateRegionForSide(
  side: GeometrySide,
  region: Region,
  pathPrefix: readonly (string | number)[],
  roleSequence: (
    side: GeometrySide,
    seq: SequenceRef,
  ) => { readonly found: false } | { readonly found: true; readonly length: number | null },
  errors: Diagnostic[],
): void {
  const info = roleSequence(side, region.sequence);
  if (!info.found) {
    errors.push(
      diagnostic(
        "role-mismatch",
        [...pathPrefix, "sequence"],
        `Sequence ${region.sequence.assemblyId}:${region.sequence.sequenceId} does not belong to ${side}.`,
      ),
    );
    return;
  }
  if (region.start >= region.end) {
    errors.push(
      diagnostic(
        "invalid-interval",
        [...pathPrefix],
        `Region start (${region.start}) must be strictly less than end (${region.end}).`,
      ),
    );
  }
  if (info.length !== null && region.end > info.length) {
    errors.push(
      diagnostic(
        "out-of-bounds",
        [...pathPrefix, "end"],
        `Region end (${region.end}) exceeds sequence length (${info.length}).`,
      ),
    );
  }
}

export function layoutDensity(
  handle: PreparedDataset,
  options: DensityLayoutOptions,
): Result<DensityGeometry> {
  const checked = checkPreparedOperation(handle, options, "DensityLayoutOptions");
  if (!checked.ok) return checked;
  const { state, value: opts } = checked;
  const { index } = state;
  const summary = index.summary;

  const side: GeometrySide = opts.side ?? "query";
  const otherSide: GeometrySide = side === "query" ? "subject" : "query";
  const metric: DensityMetric = opts.metric ?? "feature-count";
  const displayMode: DensityDisplayMode = opts.displayMode ?? "heatmap";
  const regionMode: RegionMode = opts.regionMode ?? "contained";
  const pairedRegionMode: RegionMode = opts.pairedRegionMode ?? regionMode;

  const binningMode: DensityBinningMode = opts.binning?.mode ?? "auto";
  const validationErrors: Diagnostic[] = [];

  if (opts.binning !== undefined) {
    if (binningMode === "auto") {
      if (opts.binning.count !== undefined) {
        validationErrors.push(
          diagnostic(
            "invalid-shape",
            ["binning", "count"],
            'binning.count is not allowed when mode is "auto".',
          ),
        );
      }
      if (opts.binning.size !== undefined) {
        validationErrors.push(
          diagnostic(
            "invalid-shape",
            ["binning", "size"],
            'binning.size is not allowed when mode is "auto".',
          ),
        );
      }
    } else if (binningMode === "fixed-count") {
      if (opts.binning.count === undefined) {
        validationErrors.push(
          diagnostic(
            "invalid-shape",
            ["binning", "count"],
            'binning.count is required when mode is "fixed-count".',
          ),
        );
      }
      if (opts.binning.size !== undefined) {
        validationErrors.push(
          diagnostic(
            "invalid-shape",
            ["binning", "size"],
            'binning.size is not allowed when mode is "fixed-count".',
          ),
        );
      }
    } else if (binningMode === "fixed-size") {
      if (opts.binning.size === undefined) {
        validationErrors.push(
          diagnostic(
            "invalid-shape",
            ["binning", "size"],
            'binning.size is required when mode is "fixed-size".',
          ),
        );
      }
      if (opts.binning.count !== undefined) {
        validationErrors.push(
          diagnostic(
            "invalid-shape",
            ["binning", "count"],
            'binning.count is not allowed when mode is "fixed-size".',
          ),
        );
      }
    }
  }

  let pairIdSet: Set<string> | null = null;
  if (opts.pairIds !== undefined && opts.pairIds !== null) {
    const seen = new Set<string>();
    for (let i = 0; i < opts.pairIds.length; i++) {
      const pairId = opts.pairIds[i]!;
      if (seen.has(pairId)) {
        validationErrors.push(
          diagnostic("duplicate-id", ["pairIds", i], `Duplicate pair ID: ${pairId}.`),
        );
      } else {
        seen.add(pairId);
        if (!index.hasPair(pairId)) {
          validationErrors.push(
            diagnostic(
              "unresolved-reference",
              ["pairIds", i],
              `Anchor pair does not exist: ${pairId}.`,
            ),
          );
        }
      }
    }
    pairIdSet = seen;
  }

  if (opts.region !== undefined) {
    validateRegionForSide(side, opts.region, ["region"], index.roleSequence, validationErrors);
    if (
      opts.sequence !== undefined &&
      (opts.sequence.assemblyId !== opts.region.sequence.assemblyId ||
        opts.sequence.sequenceId !== opts.region.sequence.sequenceId)
    ) {
      validationErrors.push(
        diagnostic(
          "role-mismatch",
          ["sequence"],
          "Provided sequence must match region.sequence when both are specified.",
        ),
      );
    }
  } else if (opts.sequence !== undefined) {
    const info = index.roleSequence(side, opts.sequence);
    if (!info.found) {
      validationErrors.push(
        diagnostic(
          "role-mismatch",
          ["sequence"],
          `Sequence ${opts.sequence.assemblyId}:${opts.sequence.sequenceId} does not belong to ${side}.`,
        ),
      );
    }
  }

  if (opts.pairedRegion !== undefined && opts.pairedRegion !== null) {
    validateRegionForSide(
      otherSide,
      opts.pairedRegion,
      ["pairedRegion"],
      index.roleSequence,
      validationErrors,
    );
  }

  if (validationErrors.length > 0) {
    return failure(validationErrors);
  }

  const sideSummaries = summary[side];
  let resolvedSummary: SequenceSummary | undefined;
  if (opts.region !== undefined) {
    resolvedSummary = sideSummaries.find(
      (s) =>
        s.sequence.assemblyId === opts.region!.sequence.assemblyId &&
        s.sequence.sequenceId === opts.region!.sequence.sequenceId,
    );
  } else if (opts.sequence !== undefined) {
    resolvedSummary = sideSummaries.find(
      (s) =>
        s.sequence.assemblyId === opts.sequence!.assemblyId &&
        s.sequence.sequenceId === opts.sequence!.sequenceId,
    );
  } else {
    resolvedSummary = sideSummaries.find((s) => s.displayDomain !== null) ?? sideSummaries[0];
  }

  const sequence: SequenceRef | null = resolvedSummary?.sequence ?? null;
  const sequenceLabel: string | null = resolvedSummary?.label ?? null;

  let domain: { readonly start: number; readonly end: number } | null = null;
  let extentBasis: DensityExtentBasis = "unavailable";

  if (opts.region !== undefined) {
    domain = { start: opts.region.start, end: opts.region.end };
    extentBasis = "explicit-region";
  } else if (resolvedSummary && resolvedSummary.displayDomain !== null) {
    domain = {
      start: resolvedSummary.displayDomain.start,
      end: resolvedSummary.displayDomain.end,
    };
    extentBasis = resolvedSummary.extentBasis;
  }

  const horizontalPadding = opts.horizontalPadding ?? opts.padding ?? DEFAULT_HORIZONTAL_PADDING;
  const topPadding = opts.topPadding ?? opts.padding ?? DEFAULT_TOP_PADDING;
  const bottomPadding = opts.bottomPadding ?? opts.padding ?? DEFAULT_BOTTOM_PADDING;
  const axisHeight = opts.axisHeight ?? DEFAULT_AXIS_HEIGHT;
  const tickTargetCount = opts.tickTargetCount ?? DEFAULT_TICK_TARGET_COUNT;
  const barGap = opts.barGap ?? DEFAULT_BAR_GAP;

  const plotWidth = opts.width - horizontalPadding * 2;
  const plotHeight = opts.height - topPadding - bottomPadding - axisHeight;

  if (
    opts.width <= 0 ||
    opts.height <= 0 ||
    plotWidth < MIN_PLOT_WIDTH ||
    plotHeight < MIN_PLOT_HEIGHT
  ) {
    return success<DensityGeometry>(
      {
        datasetId: summary.datasetId,
        revision: summary.revision,
        coordinateSystem: "zero-based-half-open",
        width: normalizeZero(opts.width),
        height: normalizeZero(opts.height),
        side,
        sequence,
        sequenceLabel,
        domain,
        extentBasis,
        metric,
        displayMode,
        binningMode,
        binSizeBp: 0,
        plotArea: { x: 0, y: 0, width: 0, height: 0 },
        axisY: 0,
        pxPerBp: 0,
        totalCount: 0,
        maxCount: 0,
        featureCountInDomain: 0,
        bins: [],
        ticks: [],
        status: "suspended",
        reason: "insufficient-size",
        emptyLabel: null,
      },
      [
        diagnostic(
          "insufficient-size",
          [],
          "Viewport is too small to lay out the 1D density chart.",
          "warning",
        ),
      ],
    );
  }

  const plotArea = {
    x: normalizeZero(horizontalPadding),
    y: normalizeZero(topPadding),
    width: normalizeZero(plotWidth),
    height: normalizeZero(plotHeight),
  };
  const axisY = normalizeZero(plotArea.y + plotArea.height);

  if (sequence === null || domain === null || !(domain.end > domain.start)) {
    return success<DensityGeometry>({
      datasetId: summary.datasetId,
      revision: summary.revision,
      coordinateSystem: "zero-based-half-open",
      width: normalizeZero(opts.width),
      height: normalizeZero(opts.height),
      side,
      sequence,
      sequenceLabel,
      domain: null,
      extentBasis: "unavailable",
      metric,
      displayMode,
      binningMode,
      binSizeBp: 0,
      plotArea,
      axisY,
      pxPerBp: 0,
      totalCount: 0,
      maxCount: 0,
      featureCountInDomain: 0,
      bins: [],
      ticks: [],
      status: "ready",
      reason: null,
      emptyLabel: "No available extents",
    });
  }

  const targetRegion: Region = { sequence, start: domain.start, end: domain.end };
  const featureStarts = index.selectSideFeatureStarts(side, targetRegion, regionMode);
  const featureCountInDomain = featureStarts.length;

  const itemStarts =
    metric === "feature-count"
      ? featureStarts
      : index.selectSidePairFeatureStarts(side, targetRegion, regionMode, {
          pairedRegion: opts.pairedRegion ?? null,
          pairedRegionMode,
          pairIds: pairIdSet,
        });

  const span = domain.end - domain.start;
  let binStarts: number[];
  let binEnds: number[];
  let binSizeBp: number;

  if (binningMode === "fixed-count") {
    const requestedCount = opts.binning!.count!;
    if (requestedCount > MAX_DENSITY_BINS) {
      return operationError(
        "resource-limit",
        ["binning", "count"],
        `Requested bin count (${requestedCount}) exceeds maximum (${MAX_DENSITY_BINS}).`,
      );
    }
    const effectiveCount = Math.min(requestedCount, span);
    binStarts = new Array<number>(effectiveCount);
    binEnds = new Array<number>(effectiveCount);
    const spanBig = BigInt(span);
    const countBig = BigInt(effectiveCount);
    let maxW = 0;
    for (let i = 0; i < effectiveCount; i++) {
      const s = domain.start + Number((BigInt(i) * spanBig) / countBig);
      const e = domain.start + Number((BigInt(i + 1) * spanBig) / countBig);
      binStarts[i] = s;
      binEnds[i] = e;
      if (e - s > maxW) maxW = e - s;
    }
    binSizeBp = Math.max(1, maxW);
  } else {
    if (binningMode === "fixed-size") {
      binSizeBp = Math.max(1, opts.binning!.size!);
    } else {
      const targetBins = chooseAutoTargetBins(featureCountInDomain);
      binSizeBp = Math.max(1, Math.ceil(span / targetBins));
    }
    const estimatedBins = Math.ceil(span / binSizeBp);
    if (estimatedBins > MAX_DENSITY_BINS) {
      return operationError(
        "resource-limit",
        ["binning", "size"],
        `Binning span (${span} bp) with bin size (${binSizeBp} bp) produces ${estimatedBins} bins, exceeding maximum (${MAX_DENSITY_BINS}).`,
      );
    }
    binStarts = [];
    binEnds = [];
    for (let pos = domain.start; pos < domain.end; pos += binSizeBp) {
      binStarts.push(pos);
      binEnds.push(Math.min(domain.end, pos + binSizeBp));
    }
  }

  const binCount = binStarts.length;
  const binEndsTyped = Float64Array.from(binEnds);
  const counts = new Uint32Array(binCount);

  for (let i = 0; i < itemStarts.length; i++) {
    // Clamp overlapped features that began before domain.start into bin 0;
    // every counted item maps to strictly one half-open bin [start, end).
    const rawPos = itemStarts[i]!;
    const clampedPos =
      rawPos < domain.start ? domain.start : rawPos >= domain.end ? domain.end - 1 : rawPos;
    const binIdx = findBinIndex(binEndsTyped, clampedPos);
    counts[binIdx] = counts[binIdx]! + 1;
  }

  let totalCount = 0;
  let maxCount = 0;
  for (let i = 0; i < binCount; i++) {
    const c = counts[i]!;
    totalCount += c;
    if (c > maxCount) maxCount = c;
  }

  const pxPerBp = plotArea.width / span;
  const bins: DensityBin[] = new Array<DensityBin>(binCount);

  for (let i = 0; i < binCount; i++) {
    const start = binStarts[i]!;
    const end = binEnds[i]!;
    const count = counts[i]!;
    const normalized = maxCount > 0 ? count / maxCount : 0;
    const x0 = normalizeZero(plotArea.x + (start - domain.start) * pxPerBp);
    const x1 = normalizeZero(plotArea.x + (end - domain.start) * pxPerBp);
    const width = normalizeZero(Math.max(0, x1 - x0));

    const effectiveGap = width > barGap * 2 + 1 ? barGap : 0;
    const barW = normalizeZero(Math.max(0, width - effectiveGap));
    const barX = normalizeZero(x0 + effectiveGap / 2);
    const barH = normalizeZero(normalized * plotArea.height);
    const barY = normalizeZero(plotArea.y + plotArea.height - barH);

    bins[i] = {
      index: i,
      start,
      end,
      count,
      normalized,
      x: x0,
      width,
      heatmapRect: {
        x: x0,
        y: plotArea.y,
        width,
        height: plotArea.height,
      },
      barRect: {
        x: barX,
        y: barY,
        width: barW,
        height: barH,
      },
    };
  }

  const ticks = buildDensityTicks(domain.start, domain.end, plotArea.x, pxPerBp, tickTargetCount);

  return success<DensityGeometry>({
    datasetId: summary.datasetId,
    revision: summary.revision,
    coordinateSystem: "zero-based-half-open",
    width: normalizeZero(opts.width),
    height: normalizeZero(opts.height),
    side,
    sequence,
    sequenceLabel,
    domain,
    extentBasis,
    metric,
    displayMode,
    binningMode,
    binSizeBp,
    plotArea,
    axisY,
    pxPerBp: normalizeZero(pxPerBp),
    totalCount,
    maxCount,
    featureCountInDomain,
    bins,
    ticks,
    status: "ready",
    reason: null,
    emptyLabel: null,
  });
}
