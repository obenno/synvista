import { internalState, summarizeDataset, type PreparedDataset, type Side } from "./core.js";
import { deepFreeze, failure, success } from "./ownership.js";
import { detachJson } from "./input.js";
import type {
  Result,
  LayoutOptionsData,
  GeometryTrack,
  GeometryRibbon,
  GeometryPathCommand,
  ParallelGeometry,
} from "./types.js";
import { structuralDiagnostics } from "./structure.js";
export type LayoutOptions = LayoutOptionsData;
export type PathCommand = GeometryPathCommand;
export type Track = GeometryTrack;
export type Ribbon = GeometryRibbon;

export function layoutParallel(
  handle: PreparedDataset,
  options: LayoutOptions,
): Result<ParallelGeometry> {
  const s = internalState(handle);
  if (!s) return failure("invalid-prepared", "Prepared handle is not live.");
  const detached = detachJson(options);
  if (detached.diagnostics.length)
    return deepFreeze({ ok: false, diagnostics: detached.diagnostics });
  if (!detached.value || typeof detached.value !== "object" || Array.isArray(detached.value))
    return failure("invalid-shape", "Expected layout options.");
  const o = detached.value as LayoutOptions;
  const shapeErrors = structuralDiagnostics(o, "LayoutOptionsData");
  if (shapeErrors.length) return deepFreeze({ ok: false, diagnostics: shapeErrors });
  const numeric = [
    "width",
    "height",
    "horizontalPadding",
    "verticalPadding",
    "gap",
    "trackHeight",
  ] as const;
  for (const key of Object.keys(o))
    if (![...numeric, "visibleBlockIds"].includes(key))
      return failure("invalid-shape", "Unknown layout option.", [key]);
  for (const key of numeric)
    if (
      (key === "width" || key === "height" || Object.hasOwn(o, key)) &&
      (typeof o[key] !== "number" || !Number.isFinite(o[key]) || o[key]! < 0)
    )
      return failure("invalid-size", "Dimensions/options must be finite nonnegative numbers.", [
        key,
      ]);
  let visible: Set<string> | null = null;
  if (o.visibleBlockIds != null) {
    if (!Array.isArray(o.visibleBlockIds))
      return failure("invalid-shape", "Expected block ID array.", ["visibleBlockIds"]);
    visible = new Set();
    for (const id of o.visibleBlockIds) {
      if (typeof id !== "string" || !s.blocks.has(id) || visible.has(id))
        return failure("invalid-filter", "Block filters require unique existing IDs.", [
          "visibleBlockIds",
        ]);
      visible.add(id);
    }
  }
  const pad = o.horizontalPadding ?? 16,
    vertical = o.verticalPadding ?? 32,
    height = o.trackHeight ?? 12;
  const width = o.width - 2 * pad,
    yq = vertical + height,
    ys = o.height - vertical - height;
  if (!(width > 0 && ys > yq))
    return success({
      status: "suspended" as const,
      reason: "insufficient-size" as const,
      tracks: [] as Track[],
      ribbons: [] as Ribbon[],
      scale: 0,
      effectiveGap: 0,
    });
  const summary = summarizeDataset(handle);
  if (!summary.ok) return summary;
  const rows = {
    query: summary.value.query.filter((r) => r.displayDomain),
    subject: summary.value.subject.filter((r) => r.displayDomain),
  };
  const maxCount = Math.max(rows.query.length, rows.subject.length);
  const requestedGap = o.gap ?? 12,
    gaps = Math.max(0, maxCount - 1);
  const gap =
    gaps > 0 && requestedGap * gaps >= width
      ? Math.min(requestedGap, width / (2 * Math.max(1, gaps)))
      : requestedGap;
  let scale = Infinity;
  for (const side of ["query", "subject"] as const) {
    const lengths = rows[side].map((r) => r.displayDomain!.end - r.displayDomain!.start);
    if (!lengths.length) continue;
    const max = lengths.reduce((a, b) => Math.max(a, b), 0),
      normalized = lengths.reduce((a, b) => a + b / max, 0);
    scale = Math.min(scale, (width - gap * Math.max(0, lengths.length - 1)) / normalized / max);
  }
  if (rows.query.length || rows.subject.length) {
    if (!Number.isFinite(scale) || scale <= 0)
      return failure(
        "resource-limit",
        "Viewport scale cannot be represented by finite positive binary64 geometry.",
      );
  } else scale = 0;
  const tracks: Track[] = [],
    trackMap: Record<Side, Map<string, Track>> = { query: new Map(), subject: new Map() };
  for (const side of ["query", "subject"] as const) {
    let x = pad;
    for (const r of rows[side]) {
      const domain = r.displayDomain!,
        w = (domain.end - domain.start) * scale;
      const track = {
        side,
        sequence: r.sequence,
        domain,
        x,
        y: side === "query" ? vertical : ys,
        width: w,
        height,
        extentBasis: r.extentBasis,
      };
      tracks.push(track);
      trackMap[side].set(r.sequence.sequenceId, track);
      x += w + gap;
    }
  }
  const ribbons: Ribbon[] = [];
  s.data.blocks.forEach((b, order) => {
    if (visible && !visible.has(b.id)) return;
    const q = trackMap.query.get(b.query.sequence.sequenceId)!,
      sub = trackMap.subject.get(b.subject.sequence.sequenceId)!;
    const q0 = q.x + (s.bounds.queryStart[order]! - q.domain.start) * scale,
      q1 = q.x + (s.bounds.queryEnd[order]! - q.domain.start) * scale;
    const s0 = sub.x + (s.bounds.subjectStart[order]! - sub.domain.start) * scale,
      s1 = sub.x + (s.bounds.subjectEnd[order]! - sub.domain.start) * scale;
    const bottomFirst = b.orientation === "reverse" ? s1 : s0,
      bottomSecond = b.orientation === "reverse" ? s0 : s1;
    const firstY = yq + 0.45 * (ys - yq),
      secondY = yq + 0.55 * (ys - yq);
    ribbons.push({
      blockId: b.id,
      order,
      orientation: b.orientation,
      dashed: b.orientation === "unknown",
      label: b.orientation === "unknown" ? "orientation unknown" : b.orientation,
      commands: [
        ["M", q0, yq],
        ["C", q0, firstY, bottomFirst, secondY, bottomFirst, ys],
        ["L", bottomSecond, ys],
        ["C", bottomSecond, secondY, q1, firstY, q1, yq],
        ["Z"],
      ],
      bounds: {
        x: Math.min(q0, s0),
        y: yq,
        width: Math.max(q1, s1) - Math.min(q0, s0),
        height: ys - yq,
      },
      fillRule: "nonzero",
      opacity: 0.6,
    });
  });
  return success({
    status: "ready" as const,
    tracks,
    ribbons,
    scale,
    effectiveGap: gap,
    emptyLabel: ribbons.length ? null : tracks.length ? "No blocks" : "No available extents",
    unavailable: {
      query: summary.value.query.filter((r) => !r.displayDomain).map((r) => r.sequence),
      subject: summary.value.subject.filter((r) => !r.displayDomain).map((r) => r.sequence),
    },
  });
}
