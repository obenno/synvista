import type {
  DotplotAxisSequence,
  DotplotDomain,
  DotplotLabelRotation,
} from "@axonflux/synvista-core";
import { qualifiedSequenceKey } from "./validation.js";

export interface DotplotPlacedLabel {
  readonly sequenceId: string;
  readonly fullText: string;
  readonly text: string;
  readonly truncated: boolean;
  readonly x: number;
  readonly y: number;
  readonly domTop: number;
  readonly rotationDeg: 0 | -45 | -90;
  readonly textAnchor: "middle" | "end";
}

export interface DotplotLabelLayout {
  readonly xRotationDeg: 0 | -45 | -90;
  readonly yRotationDeg: 0 | -90;
  readonly xLabels: readonly DotplotPlacedLabel[];
  readonly yLabels: readonly DotplotPlacedLabel[];
}

export const DOTPLOT_DEFAULT_LABEL_FONT_SIZE = 11;
const CHAR_WIDTH_RATIO = 0.63;
const GAP_BUFFER_PX = 6;
const MIN_DIAGONAL_GAP_PX = 22;
const EDGE_MARGIN_PX = 4;
const X_ROTATED_OFFSET_Y = 8;
const Y_HORIZ_OFFSET_X = 8;
const MAX_AUTO_PADDING_BOTTOM = 130;
const MAX_AUTO_PADDING_LEFT = 140;
const MIN_AUTO_PLOT_SPAN_PX = 40;

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

export function resolveDotplotSequenceLabel(
  seq: DotplotAxisSequence,
  overrides: Readonly<Record<string, string>>,
): string {
  const qualKey = qualifiedSequenceKey(seq.sequence.assemblyId, seq.sequence.sequenceId);
  const rawOverride = Object.hasOwn(overrides, qualKey)
    ? overrides[qualKey]
    : Object.hasOwn(overrides, seq.sequence.sequenceId)
      ? overrides[seq.sequence.sequenceId]
      : undefined;
  if (typeof rawOverride === "string" && rawOverride.length > 0) {
    return rawOverride;
  }
  if (typeof seq.label === "string" && seq.label.length > 0) {
    return seq.label;
  }
  return seq.sequence.sequenceId;
}

export function estimateDotplotLabelWidth(text: string, fontSize: number): number {
  return Array.from(text).length * fontSize * CHAR_WIDTH_RATIO;
}

export function truncateDotplotLabel(
  text: string,
  maxWidthPx: number,
  fontSize: number,
): { readonly text: string; readonly truncated: boolean } {
  const chars = Array.from(text);
  const budget = Math.floor(maxWidthPx / (fontSize * CHAR_WIDTH_RATIO));
  if (chars.length <= budget) {
    return { text, truncated: false };
  }
  if (budget <= 1) {
    return { text: "…", truncated: true };
  }
  if (budget < 4) {
    return { text: `${chars.slice(0, budget - 1).join("")}…`, truncated: true };
  }
  const fitted = `${chars.slice(0, Math.floor(budget / 2)).join("")}…${chars
    .slice(1 - Math.ceil(budget / 2))
    .join("")}`;
  return { text: fitted, truncated: true };
}

interface VisibleAxisItem {
  readonly sequenceId: string;
  readonly fullText: string;
  readonly posPx: number;
  readonly estWidth: number;
}

function hasAdjacentOverlap(items: readonly VisibleAxisItem[]): boolean {
  for (let i = 1; i < items.length; i++) {
    const prev = items[i - 1]!;
    const curr = items[i]!;
    const gap = Math.abs(curr.posPx - prev.posPx);
    if (gap < (prev.estWidth + curr.estWidth) * 0.5 + GAP_BUFFER_PX) {
      return true;
    }
  }
  return false;
}

function minAdjacentGap(items: readonly VisibleAxisItem[]): number {
  let minGap = Number.POSITIVE_INFINITY;
  for (let i = 1; i < items.length; i++) {
    const gap = Math.abs(items[i]!.posPx - items[i - 1]!.posPx);
    if (gap < minGap) minGap = gap;
  }
  return minGap;
}

function chooseXRotation(
  items: readonly VisibleAxisItem[],
  labelRotation: DotplotLabelRotation,
  availBottomForDiagonal: number,
): 0 | -45 | -90 {
  if (labelRotation === "none" || items.length < 2) return 0;
  if (!hasAdjacentOverlap(items)) return 0;

  const minGap = minAdjacentGap(items);
  if (minGap < MIN_DIAGONAL_GAP_PX) return -90;

  const first = items[0]!;
  const maxDiagLen = Math.max(12, availBottomForDiagonal) / Math.SQRT1_2;
  const effectiveFirstWidth = Math.min(first.estWidth, maxDiagLen);
  const leftEdge = first.posPx - effectiveFirstWidth * Math.SQRT1_2;
  if (leftEdge < EDGE_MARGIN_PX) return -90;

  return -45;
}

function chooseYRotation(
  items: readonly VisibleAxisItem[],
  labelRotation: DotplotLabelRotation,
): 0 | -90 {
  if (labelRotation === "none" || items.length < 2) return -90;
  return hasAdjacentOverlap(items) ? 0 : -90;
}

function projectVisibleItems(
  baseSequences: readonly DotplotAxisSequence[],
  activeDomain: DotplotDomain,
  plotStartPx: number,
  plotSpanPx: number,
  invertAxis: boolean,
  sequenceLabels: Readonly<Record<string, string>>,
  fontSize: number,
): VisibleAxisItem[] {
  const domainSpan = activeDomain.end - activeDomain.start;
  if (!(domainSpan > 0) || !(plotSpanPx > 0)) return [];

  const mapCoord = (bp: number): number => {
    const t = (bp - activeDomain.start) / domainSpan;
    return invertAxis ? plotStartPx + plotSpanPx - t * plotSpanPx : plotStartPx + t * plotSpanPx;
  };

  const out: VisibleAxisItem[] = [];
  for (const seq of baseSequences) {
    const visible =
      seq.accumulatedEnd > activeDomain.start && seq.accumulatedStart < activeDomain.end;
    if (!visible) continue;
    const clippedStartBp = Math.max(seq.accumulatedStart, activeDomain.start);
    const clippedEndBp = Math.min(seq.accumulatedEnd, activeDomain.end);
    const clippedStartPx = mapCoord(clippedStartBp);
    const clippedEndPx = mapCoord(clippedEndBp);
    if (!(Math.abs(clippedEndPx - clippedStartPx) > 0)) continue;
    const fullText = resolveDotplotSequenceLabel(seq, sequenceLabels);
    out.push({
      sequenceId: seq.sequence.sequenceId,
      fullText,
      posPx: 0.5 * (clippedStartPx + clippedEndPx),
      estWidth: estimateDotplotLabelWidth(fullText, fontSize),
    });
  }
  return out;
}

/**
 * Computes auto-expanded effective `paddingBottom` and `paddingLeft` when
 * `labelRotation === "auto"` detects colliding axis labels, capped cleanly so
 * the plot frame never collapses on small viewports.
 */
export function computeDotplotAutoPadding(params: {
  readonly width: number;
  readonly height: number;
  readonly paddingTop: number;
  readonly paddingRight: number;
  readonly paddingBottom: number;
  readonly paddingLeft: number;
  readonly baseQuerySequences: readonly DotplotAxisSequence[];
  readonly baseSubjectSequences: readonly DotplotAxisSequence[];
  readonly xDomain: DotplotDomain;
  readonly yDomain: DotplotDomain;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly labelRotation: DotplotLabelRotation;
  readonly fontSize?: number;
}): { readonly paddingBottom: number; readonly paddingLeft: number } {
  const {
    width,
    height,
    paddingTop,
    paddingRight,
    paddingBottom: baseBottom,
    paddingLeft: baseLeft,
    baseQuerySequences,
    baseSubjectSequences,
    xDomain,
    yDomain,
    sequenceLabels,
    labelRotation,
    fontSize = DOTPLOT_DEFAULT_LABEL_FONT_SIZE,
  } = params;

  if (labelRotation === "none") {
    return { paddingBottom: baseBottom, paddingLeft: baseLeft };
  }

  const basePlotWidth = width - baseLeft - paddingRight;
  const basePlotHeight = height - paddingTop - baseBottom;
  if (!(basePlotWidth > 0 && basePlotHeight > 0)) {
    return { paddingBottom: baseBottom, paddingLeft: baseLeft };
  }

  const maxBottom = Math.max(
    baseBottom,
    Math.min(MAX_AUTO_PADDING_BOTTOM, Math.floor(height * 0.32)),
  );
  const maxLeft = Math.max(baseLeft, Math.min(MAX_AUTO_PADDING_LEFT, Math.floor(width * 0.32)));
  const lineHeight = Math.ceil(fontSize * 1.25);

  let effBottom = baseBottom;
  let effLeft = baseLeft;

  for (let pass = 0; pass < 2; pass++) {
    const plotHeight = height - paddingTop - effBottom;
    if (plotHeight > 0) {
      const visibleY = projectVisibleItems(
        baseSubjectSequences,
        yDomain,
        paddingTop,
        plotHeight,
        true,
        sequenceLabels,
        fontSize,
      );
      if (chooseYRotation(visibleY, labelRotation) === 0) {
        let maxYWidth = 0;
        for (const item of visibleY) {
          if (item.estWidth > maxYWidth) maxYWidth = item.estWidth;
        }
        const neededLeft = Math.ceil(maxYWidth + Y_HORIZ_OFFSET_X + EDGE_MARGIN_PX + 4);
        effLeft = Math.min(maxLeft, Math.max(baseLeft, neededLeft));
      } else {
        effLeft = baseLeft;
      }
    }

    const plotWidth = width - effLeft - paddingRight;
    if (plotWidth > 0) {
      const visibleX = projectVisibleItems(
        baseQuerySequences,
        xDomain,
        effLeft,
        plotWidth,
        false,
        sequenceLabels,
        fontSize,
      );
      const maxAvailDiag = Math.max(
        12,
        maxBottom - (X_ROTATED_OFFSET_Y + fontSize * 0.45) - EDGE_MARGIN_PX,
      );
      const xRot = chooseXRotation(visibleX, labelRotation, maxAvailDiag);
      if (xRot !== 0) {
        let maxXWidth = 0;
        for (const item of visibleX) {
          if (item.estWidth > maxXWidth) maxXWidth = item.estWidth;
        }
        const neededBottom =
          xRot === -45
            ? Math.ceil(
                maxXWidth * Math.SQRT1_2 +
                  lineHeight * Math.SQRT1_2 +
                  X_ROTATED_OFFSET_Y +
                  EDGE_MARGIN_PX +
                  2,
              )
            : Math.ceil(maxXWidth + X_ROTATED_OFFSET_Y + EDGE_MARGIN_PX + 4);
        effBottom = Math.min(maxBottom, Math.max(baseBottom, neededBottom));
      } else {
        effBottom = baseBottom;
      }
    }
  }

  if (width - effLeft - paddingRight < MIN_AUTO_PLOT_SPAN_PX) {
    effLeft = baseLeft;
  }
  if (height - paddingTop - effBottom < MIN_AUTO_PLOT_SPAN_PX) {
    effBottom = baseBottom;
  }

  return { paddingBottom: effBottom, paddingLeft: effLeft };
}

export function computeDotplotLabelLayout(params: {
  readonly width: number;
  readonly height: number;
  readonly plotBounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly querySequences: readonly DotplotAxisSequence[];
  readonly subjectSequences: readonly DotplotAxisSequence[];
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly fontSize: number;
  readonly labelRotation: DotplotLabelRotation;
}): DotplotLabelLayout {
  const {
    height,
    plotBounds: pb,
    querySequences,
    subjectSequences,
    sequenceLabels,
    fontSize,
    labelRotation,
  } = params;

  const visibleX: VisibleAxisItem[] = [];
  for (const seq of querySequences) {
    if (!seq.labelVisible) continue;
    const fullText = resolveDotplotSequenceLabel(seq, sequenceLabels);
    visibleX.push({
      sequenceId: seq.sequence.sequenceId,
      fullText,
      posPx: seq.labelPositionPx,
      estWidth: estimateDotplotLabelWidth(fullText, fontSize),
    });
  }

  const visibleY: VisibleAxisItem[] = [];
  for (const seq of subjectSequences) {
    if (!seq.labelVisible) continue;
    const fullText = resolveDotplotSequenceLabel(seq, sequenceLabels);
    visibleY.push({
      sequenceId: seq.sequence.sequenceId,
      fullText,
      posPx: seq.labelPositionPx,
      estWidth: estimateDotplotLabelWidth(fullText, fontSize),
    });
  }

  const diagAnchorY = pb.y + pb.height + X_ROTATED_OFFSET_Y + fontSize * 0.45;
  const availBottomDiag = Math.max(12, height - diagAnchorY - EDGE_MARGIN_PX);
  const xRotationDeg = chooseXRotation(visibleX, labelRotation, availBottomDiag);
  const yRotationDeg = chooseYRotation(visibleY, labelRotation);

  const horizXLabelY = Math.min(height - 8, pb.y + pb.height + Math.max(16, fontSize + 6));
  const horizXDomTop = Math.min(height - 14, pb.y + pb.height + 10);
  const vertXAnchorY = pb.y + pb.height + X_ROTATED_OFFSET_Y;
  const availBottomVert = Math.max(12, height - vertXAnchorY - EDGE_MARGIN_PX);

  const xLabels: DotplotPlacedLabel[] = visibleX.map((item) => {
    if (xRotationDeg === 0) {
      return {
        sequenceId: item.sequenceId,
        fullText: item.fullText,
        text: item.fullText,
        truncated: false,
        x: normalizeZero(item.posPx),
        y: normalizeZero(horizXLabelY),
        domTop: normalizeZero(horizXDomTop),
        rotationDeg: 0,
        textAnchor: "middle",
      };
    }
    if (xRotationDeg === -45) {
      const availLeft = Math.max(12, item.posPx - EDGE_MARGIN_PX);
      const maxLen = Math.min(availBottomDiag, availLeft) / Math.SQRT1_2;
      const fitted = truncateDotplotLabel(item.fullText, maxLen, fontSize);
      return {
        sequenceId: item.sequenceId,
        fullText: item.fullText,
        text: fitted.text,
        truncated: fitted.truncated,
        x: normalizeZero(item.posPx),
        y: normalizeZero(diagAnchorY),
        domTop: normalizeZero(diagAnchorY),
        rotationDeg: -45,
        textAnchor: "end",
      };
    }
    const fitted = truncateDotplotLabel(item.fullText, availBottomVert, fontSize);
    return {
      sequenceId: item.sequenceId,
      fullText: item.fullText,
      text: fitted.text,
      truncated: fitted.truncated,
      x: normalizeZero(item.posPx),
      y: normalizeZero(vertXAnchorY),
      domTop: normalizeZero(vertXAnchorY),
      rotationDeg: -90,
      textAnchor: "end",
    };
  });

  const vertYLabelX = Math.max(12, pb.x - 16);
  const horizYLabelX = Math.max(EDGE_MARGIN_PX + 12, pb.x - Y_HORIZ_OFFSET_X);
  const availLeftY = Math.max(12, horizYLabelX - EDGE_MARGIN_PX);

  const yLabels: DotplotPlacedLabel[] = visibleY.map((item) => {
    if (yRotationDeg === -90) {
      return {
        sequenceId: item.sequenceId,
        fullText: item.fullText,
        text: item.fullText,
        truncated: false,
        x: normalizeZero(vertYLabelX),
        y: normalizeZero(item.posPx),
        domTop: normalizeZero(item.posPx),
        rotationDeg: -90,
        textAnchor: "middle",
      };
    }
    const fitted = truncateDotplotLabel(item.fullText, availLeftY, fontSize);
    return {
      sequenceId: item.sequenceId,
      fullText: item.fullText,
      text: fitted.text,
      truncated: fitted.truncated,
      x: normalizeZero(horizYLabelX),
      y: normalizeZero(item.posPx),
      domTop: normalizeZero(item.posPx),
      rotationDeg: 0,
      textAnchor: "end",
    };
  });

  return {
    xRotationDeg,
    yRotationDeg,
    xLabels,
    yLabels,
  };
}
