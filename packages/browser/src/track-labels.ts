import type { ParallelGeometry } from "@synvista/core";
import { qualifiedSequenceKey } from "./validation.js";

/**
 * HTML overlay for sequence track labels and empty-state banners rendered above the
 * canvas host without drawing text glyphs onto the raster backing store.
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

  if (!geometry || geometry.status !== "ready" || width <= 0 || height <= 0) {
    overlay.replaceChildren();
    return overlay;
  }

  const nodes: HTMLElement[] = [];

  for (const track of geometry.tracks) {
    if (track.width < 18) continue;
    const span = doc.createElement("span");
    const mappedLabel =
      sequenceLabels?.[
        qualifiedSequenceKey(track.sequence.assemblyId, track.sequence.sequenceId)
      ] ?? sequenceLabels?.[track.sequence.sequenceId];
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
