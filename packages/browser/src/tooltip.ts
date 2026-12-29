/**
 * View-neutral, DOM-only floating hover tooltip reusable across SynVista chart views
 * (parallel macro, future circular macro, micro-synteny, and dot plot).
 *
 * Uses `textContent` exclusively (XSS-safe), memoizes rendered fields so cursor
 * tracking within the same target only updates CSS coordinates, clamps inside
 * host bounds, and accesses DOM APIs only after `mountHoverTooltip(host)` runs.
 */

import type { ReadonlyBlock } from "@axonflux/synvista-core";

export interface TooltipAnchor {
  readonly x: number;
  readonly y: number;
  readonly boundsWidth: number;
  readonly boundsHeight: number;
}

export interface TooltipField {
  readonly label: string;
  readonly value: string;
}

export interface TooltipContent {
  readonly title?: string;
  readonly fields: readonly TooltipField[];
}

export interface HoverTooltipController {
  show(content: TooltipContent, anchor: TooltipAnchor): void;
  hide(): void;
  destroy(): void;
}

const CURSOR_OFFSET_X = 12;
const CURSOR_OFFSET_Y = 12;
const EDGE_MARGIN = 4;
const FALLBACK_WIDTH = 240;
const FALLBACK_HEIGHT = 84;

function formatInteger(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatScaledUnit(value: number, divisor: number, unit: string): string {
  const scaled = value / divisor;
  const fixed = scaled < 10 ? scaled.toFixed(2) : scaled.toFixed(1);
  const trimmed = fixed.replace(/\.?0+$/, "");
  return `${trimmed} ${unit}`;
}

export function formatBpLength(bp: number): string {
  const safe = Math.max(0, Math.trunc(bp));
  if (safe < 1_000) return `${formatInteger(safe)} bp`;
  if (safe < 1_000_000) return formatScaledUnit(safe, 1_000, "kb");
  if (safe < 1_000_000_000) return formatScaledUnit(safe, 1_000_000, "Mb");
  return formatScaledUnit(safe, 1_000_000_000, "Gb");
}

export function formatGenomicRange(start: number, end: number): string {
  const span = Math.max(0, end - start);
  return `${formatInteger(start)}–${formatInteger(end)} (${formatBpLength(span)})`;
}

function formatOrientationLabel(orientation: ReadonlyBlock["orientation"]): string {
  if (orientation === "forward") return "Forward";
  if (orientation === "reverse") return "Reverse (inverted)";
  return "Unknown";
}

function formatCoverageLabel(coverage: ReadonlyBlock["membershipCoverage"]): string {
  if (coverage === "complete") return "Complete";
  if (coverage === "partial") return "Partial";
  return "Not provided";
}

function isHumanReadableBlockId(blockId: string): boolean {
  return blockId.length > 0 && blockId.length <= 48 && !blockId.startsWith("block:[");
}

export function formatBlockTooltip(
  block: ReadonlyBlock,
  queryLabel: string,
  subjectLabel: string,
  extentBasis?: {
    readonly query?: "full-length" | "data-extent";
    readonly subject?: "full-length" | "data-extent";
  },
): TooltipContent {
  const fields: TooltipField[] = [
    { label: "Query", value: formatGenomicRange(block.query.start, block.query.end) },
    { label: "Subject", value: formatGenomicRange(block.subject.start, block.subject.end) },
    { label: "Orientation", value: formatOrientationLabel(block.orientation) },
    { label: "Members", value: formatCoverageLabel(block.membershipCoverage) },
  ];
  if (extentBasis && (extentBasis.query || extentBasis.subject)) {
    const qBasis = extentBasis.query;
    const sBasis = extentBasis.subject;
    const basisValue =
      qBasis && sBasis
        ? qBasis === sBasis
          ? qBasis
          : `query ${qBasis}, subject ${sBasis}`
        : (qBasis ?? sBasis ?? "");
    if (basisValue.length > 0) {
      fields.push({ label: "Extent", value: basisValue });
    }
  }
  if (isHumanReadableBlockId(block.id)) {
    fields.push({ label: "Block", value: block.id });
  }
  return {
    title: `${queryLabel} → ${subjectLabel}`,
    fields,
  };
}

function serializeContentKey(content: TooltipContent): string {
  const title = content.title ?? "";
  const parts: string[] = [`t:${title.length}:${title}`];
  for (const field of content.fields) {
    parts.push(`f:${field.label.length}:${field.label}:${field.value.length}:${field.value}`);
  }
  return parts.join("|");
}

function clampPosition(
  anchor: TooltipAnchor,
  boxWidth: number,
  boxHeight: number,
): { readonly left: number; readonly top: number } {
  const maxX = Math.max(EDGE_MARGIN, anchor.boundsWidth - boxWidth - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, anchor.boundsHeight - boxHeight - EDGE_MARGIN);

  let left = anchor.x + CURSOR_OFFSET_X;
  if (left + boxWidth + EDGE_MARGIN > anchor.boundsWidth) {
    left = anchor.x - boxWidth - CURSOR_OFFSET_X;
  }
  let top = anchor.y + CURSOR_OFFSET_Y;
  if (top + boxHeight + EDGE_MARGIN > anchor.boundsHeight) {
    top = anchor.y - boxHeight - CURSOR_OFFSET_Y;
  }

  return {
    left: Math.round(Math.min(maxX, Math.max(EDGE_MARGIN, left))),
    top: Math.round(Math.min(maxY, Math.max(EDGE_MARGIN, top))),
  };
}

export function mountHoverTooltip(host: HTMLElement): HoverTooltipController {
  const doc = host.ownerDocument;
  const el = doc.createElement("div");
  el.setAttribute("data-role", "hover-tooltip");
  el.setAttribute("aria-hidden", "true");
  el.style.position = "absolute";
  el.style.left = "0";
  el.style.top = "0";
  el.style.zIndex = "10";
  el.style.pointerEvents = "none";
  el.style.display = "none";
  el.style.maxWidth = "320px";
  el.style.padding = "8px 10px";
  el.style.borderRadius = "6px";
  el.style.border = "1px solid rgba(255, 255, 255, 0.12)";
  el.style.background = "rgba(15, 23, 42, 0.94)";
  el.style.color = "#f8fafc";
  el.style.fontFamily = "system-ui, -apple-system, sans-serif";
  el.style.fontSize = "12px";
  el.style.lineHeight = "1.4";
  el.style.boxShadow = "0 6px 16px rgba(15, 23, 42, 0.28)";
  el.style.whiteSpace = "nowrap";
  el.style.overflow = "hidden";
  el.style.textOverflow = "ellipsis";
  host.appendChild(el);

  let visible = false;
  let destroyed = false;
  let lastContentKey: string | null = null;

  const renderContent = (content: TooltipContent): void => {
    const key = serializeContentKey(content);
    if (key === lastContentKey) return;
    lastContentKey = key;

    const nodes: HTMLElement[] = [];
    if (content.title !== undefined && content.title.length > 0) {
      const titleEl = doc.createElement("div");
      titleEl.style.fontWeight = "700";
      titleEl.style.marginBottom = content.fields.length > 0 ? "3px" : "0";
      titleEl.style.overflow = "hidden";
      titleEl.style.textOverflow = "ellipsis";
      titleEl.textContent = content.title;
      nodes.push(titleEl);
    }

    for (const field of content.fields) {
      const row = doc.createElement("div");
      row.style.overflow = "hidden";
      row.style.textOverflow = "ellipsis";
      const labelEl = doc.createElement("strong");
      labelEl.style.color = "#cbd5e1";
      labelEl.textContent = `${field.label}: `;
      const valueEl = doc.createElement("span");
      valueEl.textContent = field.value;
      row.appendChild(labelEl);
      row.appendChild(valueEl);
      nodes.push(row);
    }

    el.replaceChildren(...nodes);
  };

  return {
    show(content: TooltipContent, anchor: TooltipAnchor): void {
      if (destroyed) return;
      renderContent(content);
      if (!visible) {
        el.style.display = "block";
        visible = true;
      }
      const rawW = (el as { offsetWidth?: unknown }).offsetWidth;
      const rawH = (el as { offsetHeight?: unknown }).offsetHeight;
      const boxW = typeof rawW === "number" && rawW > 0 ? rawW : FALLBACK_WIDTH;
      const boxH = typeof rawH === "number" && rawH > 0 ? rawH : FALLBACK_HEIGHT;
      const pos = clampPosition(anchor, boxW, boxH);
      el.style.left = `${pos.left}px`;
      el.style.top = `${pos.top}px`;
    },

    hide(): void {
      if (destroyed || !visible) return;
      el.style.display = "none";
      visible = false;
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      visible = false;
      lastContentKey = null;
      el.replaceChildren();
      el.remove();
    },
  };
}
