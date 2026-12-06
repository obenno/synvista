import type { ParallelGeometry } from "@synvista/core";

/**
 * Shared HTML track-label overlay helper so sequence labels remain visible and accessible
 * in the top/bottom padding margins without writing text glyphs onto the raster canvas.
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

  const labels: HTMLElement[] = [];
  for (const track of geometry.tracks) {
    if (track.width < 18) continue;
    const span = doc.createElement("span");
    const seqWithLabel = track.sequence as {
      assemblyId: string;
      sequenceId: string;
      label?: string | null;
    };
    const mappedLabel =
      sequenceLabels?.[`${track.sequence.assemblyId}\0${track.sequence.sequenceId}`] ??
      sequenceLabels?.[track.sequence.sequenceId];
    const displayText =
      (typeof seqWithLabel.label === "string" && seqWithLabel.label.length > 0
        ? seqWithLabel.label
        : null) ??
      (typeof mappedLabel === "string" && mappedLabel.length > 0 ? mappedLabel : null) ??
      track.sequence.sequenceId;
    span.textContent = displayText;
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
    labels.push(span);
  }
  overlay.replaceChildren(...labels);
  return overlay;
}
