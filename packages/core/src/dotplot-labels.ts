import type { DotplotAxisSequence } from "./types.js";

export type DotplotLabelRotation = "auto" | "none";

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

export const DOTPLOT_LABEL_CHAR_WIDTH_RATIO = 0.63;
export const DOTPLOT_LABEL_GAP_BUFFER_PX = 6;
export const DOTPLOT_MIN_DIAGONAL_GAP_PX = 22;
export const DOTPLOT_LABEL_EDGE_MARGIN_PX = 4;
export const DOTPLOT_X_ROTATED_OFFSET_Y = 8;
export const DOTPLOT_Y_HORIZ_OFFSET_X = 8;
export const DOTPLOT_MAX_AUTO_PADDING_BOTTOM = 130;
export const DOTPLOT_MAX_AUTO_PADDING_LEFT = 140;

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

export function estimateDotplotLabelWidth(text: string, fontSize: number): number {
  return Array.from(text).length * fontSize * DOTPLOT_LABEL_CHAR_WIDTH_RATIO;
}

/**
 * Truncates long labels to fit `maxWidthPx` with an ellipsis while preserving both
 * prefix and distinguishing suffix (consistent with core `fitLabel`).
 */
export function truncateDotplotLabel(
  text: string,
  maxWidthPx: number,
  fontSize: number,
): { readonly text: string; readonly truncated: boolean } {
  const chars = Array.from(text);
  const budget = Math.floor(maxWidthPx / (fontSize * DOTPLOT_LABEL_CHAR_WIDTH_RATIO));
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
    if (gap < (prev.estWidth + curr.estWidth) * 0.5 + DOTPLOT_LABEL_GAP_BUFFER_PX) {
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
  if (minGap < DOTPLOT_MIN_DIAGONAL_GAP_PX) return -90;

  const first = items[0]!;
  const maxDiagLen = Math.max(12, availBottomForDiagonal) / Math.SQRT1_2;
  const effectiveFirstWidth = Math.min(first.estWidth, maxDiagLen);
  const leftEdge = first.posPx - effectiveFirstWidth * Math.SQRT1_2;
  if (leftEdge < DOTPLOT_LABEL_EDGE_MARGIN_PX) return -90;

  return -45;
}

function chooseYRotation(
  items: readonly VisibleAxisItem[],
  labelRotation: DotplotLabelRotation,
): 0 | -90 {
  if (labelRotation === "none" || items.length < 2) return -90;
  return hasAdjacentOverlap(items) ? 0 : -90;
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
  readonly resolveLabel: (seq: DotplotAxisSequence) => string;
  readonly fontSize: number;
  readonly labelRotation: DotplotLabelRotation;
}): DotplotLabelLayout {
  const {
    height,
    plotBounds: pb,
    querySequences,
    subjectSequences,
    resolveLabel,
    fontSize,
    labelRotation,
  } = params;

  const visibleX: VisibleAxisItem[] = [];
  for (const seq of querySequences) {
    if (!seq.labelVisible) continue;
    const fullText = resolveLabel(seq);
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
    const fullText = resolveLabel(seq);
    visibleY.push({
      sequenceId: seq.sequence.sequenceId,
      fullText,
      posPx: seq.labelPositionPx,
      estWidth: estimateDotplotLabelWidth(fullText, fontSize),
    });
  }

  const diagAnchorY = pb.y + pb.height + DOTPLOT_X_ROTATED_OFFSET_Y + fontSize * 0.45;
  const availBottomDiag = Math.max(12, height - diagAnchorY - DOTPLOT_LABEL_EDGE_MARGIN_PX);
  const xRotationDeg = chooseXRotation(visibleX, labelRotation, availBottomDiag);
  const yRotationDeg = chooseYRotation(visibleY, labelRotation);

  const horizXLabelY = Math.min(height - 6, pb.y + pb.height + Math.max(16, fontSize + 6));
  const horizXDomTop = Math.min(height - 14, pb.y + pb.height + 10);
  const vertXAnchorY = pb.y + pb.height + DOTPLOT_X_ROTATED_OFFSET_Y;
  const availBottomVert = Math.max(12, height - vertXAnchorY - DOTPLOT_LABEL_EDGE_MARGIN_PX);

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
      const availLeft = Math.max(12, item.posPx - DOTPLOT_LABEL_EDGE_MARGIN_PX);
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
  const horizYLabelX = Math.max(DOTPLOT_LABEL_EDGE_MARGIN_PX + 12, pb.x - DOTPLOT_Y_HORIZ_OFFSET_X);
  const availLeftY = Math.max(12, horizYLabelX - DOTPLOT_LABEL_EDGE_MARGIN_PX);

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
