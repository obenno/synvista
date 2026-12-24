import type { CircularGeometry, ParallelGeometry } from "@synvista/core";

/** Fit the same character budget as the host-neutral SVG. Retain suffixes. */
export function fitLabel(text: string, width: number, size: number): string {
  const chars = Array.from(text);
  const budget = Math.floor(width / (size * 0.63));
  if (chars.length <= budget) return text;
  return budget < 4
    ? "…"
    : `${chars.slice(0, Math.floor(budget / 2)).join("")}…${chars.slice(1 - Math.ceil(budget / 2)).join("")}`;
}

/** Called once inside renderOffscreenPng's saved state. Paint the key in CSS
 * pixels, then reserve its space before drawing the committed geometry. */
export function drawFigureKey(
  ctx: CanvasRenderingContext2D,
  { width, height }: { width: number; height: number },
  rows: string[],
  ink: string,
  font: string,
  uniform = false,
): void {
  const lines = height < rows.length * 32 || width < 160 ? ["… Enlarge for key"] : rows;
  const reserve = Math.min(height / 2, lines.length * 16 + 8);
  const ky = (height - reserve) / height;
  const kx = uniform ? ky : 1;
  const top = height - reserve;
  ctx.save();
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.35;
  ctx.fillRect(8, top, width - 16, 1);
  ctx.globalAlpha = 1;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  for (const [i, text] of lines.entries()) {
    ctx.font = `${i === 0 ? 600 : 400} 12px ${font}`;
    ctx.fillText(fitLabel(text, width - 16, 11), 8, top + i * 16 + 16, width - 16);
  }
  ctx.restore();
  ctx.translate((width * (1 - kx)) / 2, 0);
  ctx.scale(kx, ky);
}

export function macroKey(
  geometry: ParallelGeometry | CircularGeometry,
  selectedId: string | null,
): string[] {
  const circular = "arcs" in geometry;
  const selected = (circular ? geometry.chords : geometry.ribbons).find(
    (r) => r.blockId === selectedId,
  );
  const scale =
    circular && geometry.arcAllocation === "half-circle"
      ? "Half-circle per side · bp"
      : "Shared bp";
  const rows = [
    `${scale} · Q query / S subject`,
    "Twist: reverse · dashed: unknown",
    "Untwisted solid: forward",
  ];
  const data = (circular ? geometry.arcs : geometry.tracks).filter(
    (t) => t.extentBasis === "data-extent",
  );
  if (data.length) rows.push(`Data extent: ${data.map((t) => t.sequence.sequenceId).join(", ")}`);
  if (selected) rows.push(`Selected: ${selected.blockId} (${selected.orientation})`);
  if (
    (circular ? geometry.arcs : geometry.tracks).some((t) =>
      "width" in t ? t.width < 18 : (t.endAngle - t.startAngle) * t.outerRadius < 14,
    )
  )
    rows.push("Small spans: labels omitted");
  return rows;
}
