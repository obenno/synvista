import { detachJson } from "./input.js";
import { diagnostic, failure, success } from "./ownership.js";
import { getPreparedState, type PreparedDataset } from "./prepare.js";
import { structuralDiagnostics } from "./structure.js";
import type {
  Diagnostic,
  GeometryPathCommand,
  GeometryRibbon,
  GeometrySide,
  GeometryTrack,
  LayoutOptions,
  ParallelGeometry,
  Result,
  SequenceRef,
  SequenceSummary,
} from "./types.js";

const DEFAULT_HORIZONTAL_PADDING = 16;
const DEFAULT_VERTICAL_PADDING = 32;
const DEFAULT_GAP = 12;
const DEFAULT_TRACK_HEIGHT = 12;
const DEFAULT_CURVATURE = 0.45;
const DEFAULT_OPACITY = 0.6;
const DEFAULT_HIT_TOLERANCE = 2;

const handleMessage = "Expected a handle from prepareDataset.";

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

function rowScale(
  rows: readonly SequenceSummary[],
  usableWidth: number,
  effectiveGap: number,
): number {
  let totalLength = 0;
  let exactSum = true;
  let maxLength = 0;
  for (const row of rows) {
    const domain = row.displayDomain!;
    const length = domain.end - domain.start;
    if (length > maxLength) maxLength = length;
    if (exactSum) {
      if (length > Number.MAX_SAFE_INTEGER - totalLength) exactSum = false;
      else totalLength += length;
    }
  }
  const availableSpan = usableWidth - effectiveGap * (rows.length - 1);
  if (exactSum) return availableSpan / totalLength;
  let normalizedSum = 0;
  for (const row of rows) {
    const domain = row.displayDomain!;
    normalizedSum += (domain.end - domain.start) / maxLength;
  }
  return availableSpan / normalizedSum / maxLength;
}

export function layoutParallel(
  handle: PreparedDataset,
  options: LayoutOptions,
): Result<ParallelGeometry> {
  const state = getPreparedState(handle);
  if (!state) return failure([diagnostic(undefined, "invalid-prepared", [], handleMessage)]);

  const detached = detachJson(options);
  if (detached.diagnostics.length) return failure(detached.diagnostics);
  const shapeErrors = structuralDiagnostics(detached.value, "LayoutOptions");
  if (shapeErrors.length) return failure(shapeErrors);

  const opts = detached.value as LayoutOptions;

  let visibleSet: ReadonlySet<string> | null = null;
  if (opts.visibleBlockIds !== undefined && opts.visibleBlockIds !== null) {
    const filterErrors: Diagnostic[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < opts.visibleBlockIds.length; i++) {
      const blockId = opts.visibleBlockIds[i]!;
      if (seen.has(blockId)) {
        filterErrors.push(
          diagnostic(
            undefined,
            "duplicate-id",
            ["visibleBlockIds", i],
            "Duplicate visible block ID.",
          ),
        );
      } else {
        seen.add(blockId);
        if (!state.references.blocks.has(blockId)) {
          filterErrors.push(
            diagnostic(
              undefined,
              "unresolved-reference",
              ["visibleBlockIds", i],
              "Block does not exist.",
            ),
          );
        }
      }
    }
    if (filterErrors.length) return failure(filterErrors);
    visibleSet = seen;
  }

  const width = normalizeZero(opts.width);
  const height = normalizeZero(opts.height);
  const horizontalPadding = normalizeZero(opts.horizontalPadding ?? DEFAULT_HORIZONTAL_PADDING);
  const verticalPadding = normalizeZero(opts.verticalPadding ?? DEFAULT_VERTICAL_PADDING);
  const topPadding = normalizeZero(opts.topPadding ?? verticalPadding);
  const bottomPadding = normalizeZero(opts.bottomPadding ?? verticalPadding);
  const requestedGap = normalizeZero(opts.gap ?? DEFAULT_GAP);
  const trackHeight = normalizeZero(opts.trackHeight ?? DEFAULT_TRACK_HEIGHT);
  const curvature = normalizeZero(opts.curvature ?? DEFAULT_CURVATURE);
  const opacity = normalizeZero(opts.opacity ?? DEFAULT_OPACITY);
  const hitTolerance = normalizeZero(opts.hitTolerance ?? DEFAULT_HIT_TOLERANCE);

  const queryRows: SequenceSummary[] = [];
  const subjectRows: SequenceSummary[] = [];
  const unavailableQuery: SequenceRef[] = [];
  const unavailableSubject: SequenceRef[] = [];

  for (const row of state.summary.query) {
    if (row.displayDomain !== null) queryRows.push(row);
    else unavailableQuery.push(row.sequence);
  }
  for (const row of state.summary.subject) {
    if (row.displayDomain !== null) subjectRows.push(row);
    else unavailableSubject.push(row.sequence);
  }

  const usableWidth = width - 2 * horizontalPadding;
  const queryY = topPadding;
  const yq = topPadding + trackHeight;
  const ys = height - bottomPadding - trackHeight;

  if (!(usableWidth > 0 && ys > yq)) {
    return success<ParallelGeometry>({
      datasetId: handle.datasetId,
      revision: handle.revision,
      coordinateSystem: "zero-based-half-open",
      status: "suspended",
      reason: "insufficient-size",
      emptyLabel: null,
      width,
      height,
      curvature,
      opacity,
      hitTolerance,
      scale: 0,
      effectiveGap: 0,
      tracks: [],
      ribbons: [],
      unavailable: { query: unavailableQuery, subject: unavailableSubject },
    });
  }

  const maxNr = Math.max(queryRows.length, subjectRows.length);
  const maxGaps = Math.max(0, maxNr - 1);
  const effectiveGap = normalizeZero(
    maxGaps > 0 && !(usableWidth - requestedGap * maxGaps > 0)
      ? Math.min(requestedGap, usableWidth / (2 * maxGaps))
      : requestedGap,
  );

  let scale = 0;
  if (queryRows.length > 0 || subjectRows.length > 0) {
    scale = Number.POSITIVE_INFINITY;
    if (queryRows.length > 0) {
      scale = Math.min(scale, rowScale(queryRows, usableWidth, effectiveGap));
    }
    if (subjectRows.length > 0) {
      scale = Math.min(scale, rowScale(subjectRows, usableWidth, effectiveGap));
    }
    if (!Number.isFinite(scale) || scale <= 0) {
      return failure([
        diagnostic(
          undefined,
          "resource-limit",
          [],
          "Layout scale exceeds finite binary64 representation.",
        ),
      ]);
    }
    scale = normalizeZero(scale);
  }

  const tracks: GeometryTrack[] = [];
  const tracksBySide: Record<GeometrySide, Map<string, GeometryTrack>> = {
    query: new Map(),
    subject: new Map(),
  };

  function placeRow(side: GeometrySide, rows: readonly SequenceSummary[], y: number): boolean {
    let x = horizontalPadding;
    for (const row of rows) {
      const domain = row.displayDomain!;
      const trackWidth = (domain.end - domain.start) * scale;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(trackWidth)) return false;
      const track: GeometryTrack = {
        side,
        sequence: row.sequence,
        domain,
        extentBasis: row.extentBasis as "full-length" | "data-extent",
        x: normalizeZero(x),
        y: normalizeZero(y),
        width: normalizeZero(trackWidth),
        height: trackHeight,
        subpixel: trackWidth < 1,
      };
      tracks.push(track);
      tracksBySide[side].set(row.sequence.sequenceId, track);
      x += trackWidth + effectiveGap;
    }
    return true;
  }

  if (!placeRow("query", queryRows, queryY) || !placeRow("subject", subjectRows, ys)) {
    return failure([
      diagnostic(
        undefined,
        "resource-limit",
        [],
        "Track coordinates exceed finite binary64 representation.",
      ),
    ]);
  }

  const downY1 = normalizeZero(yq + curvature * (ys - yq));
  const downY2 = normalizeZero(yq + (1 - curvature) * (ys - yq));
  const upY1 = normalizeZero(ys + curvature * (yq - ys));
  const upY2 = normalizeZero(ys + (1 - curvature) * (yq - ys));
  const yqNorm = normalizeZero(yq);
  const ysNorm = normalizeZero(ys);
  const bandHeight = normalizeZero(ys - yq);

  if (
    !Number.isFinite(downY1) ||
    !Number.isFinite(downY2) ||
    !Number.isFinite(upY1) ||
    !Number.isFinite(upY2) ||
    !Number.isFinite(bandHeight)
  ) {
    return failure([
      diagnostic(
        undefined,
        "resource-limit",
        [],
        "Ribbon vertical coordinates exceed finite binary64 representation.",
      ),
    ]);
  }

  const ribbons: GeometryRibbon[] = [];
  const { blocks } = state.data;
  for (let order = 0; order < blocks.length; order++) {
    const block = blocks[order]!;
    if (visibleSet !== null && !visibleSet.has(block.id)) continue;

    const qTrack = tracksBySide.query.get(block.query.sequence.sequenceId)!;
    const sTrack = tracksBySide.subject.get(block.subject.sequence.sequenceId)!;

    const q0 = normalizeZero(qTrack.x + (block.query.start - qTrack.domain.start) * scale);
    const q1 = normalizeZero(qTrack.x + (block.query.end - qTrack.domain.start) * scale);
    const s0 = normalizeZero(sTrack.x + (block.subject.start - sTrack.domain.start) * scale);
    const s1 = normalizeZero(sTrack.x + (block.subject.end - sTrack.domain.start) * scale);

    if (
      !Number.isFinite(q0) ||
      !Number.isFinite(q1) ||
      !Number.isFinite(s0) ||
      !Number.isFinite(s1)
    ) {
      return failure([
        diagnostic(
          undefined,
          "resource-limit",
          [],
          "Ribbon coordinates exceed finite binary64 representation.",
        ),
      ]);
    }

    const reverse = block.orientation === "reverse";
    const unknown = block.orientation === "unknown";
    const bottomFirst = reverse ? s1 : s0;
    const bottomSecond = reverse ? s0 : s1;

    const commands: GeometryPathCommand[] = [
      { type: "M", x: q0, y: yqNorm },
      { type: "C", x1: q0, y1: downY1, x2: bottomFirst, y2: downY2, x: bottomFirst, y: ysNorm },
      { type: "L", x: bottomSecond, y: ysNorm },
      { type: "C", x1: bottomSecond, y1: upY1, x2: q1, y2: upY2, x: q1, y: yqNorm },
      { type: "Z" },
    ];

    const minX = normalizeZero(Math.min(q0, s0));
    const maxX = normalizeZero(Math.max(q1, s1));
    const boundsWidth = normalizeZero(maxX - minX);
    if (!Number.isFinite(boundsWidth)) {
      return failure([
        diagnostic(
          undefined,
          "resource-limit",
          [],
          "Ribbon bounds exceed finite binary64 representation.",
        ),
      ]);
    }

    const subpixel = q1 - q0 < 1 || s1 - s0 < 1;

    ribbons.push({
      blockId: block.id,
      order,
      orientation: block.orientation,
      dashed: unknown,
      orientationLabel: unknown ? "orientation unknown" : null,
      commands,
      bounds: { x: minX, y: yqNorm, width: boundsWidth, height: bandHeight },
      fillRule: "nonzero",
      opacity,
      subpixel,
      displayTreatment: subpixel ? "subpixel-outline" : "none",
    });
  }

  const emptyLabel =
    tracks.length === 0 ? "No available extents" : ribbons.length === 0 ? "No blocks" : null;

  return success<ParallelGeometry>({
    datasetId: handle.datasetId,
    revision: handle.revision,
    coordinateSystem: "zero-based-half-open",
    status: "ready",
    reason: null,
    emptyLabel,
    width,
    height,
    curvature,
    opacity,
    hitTolerance,
    scale,
    effectiveGap,
    tracks,
    ribbons,
    unavailable: { query: unavailableQuery, subject: unavailableSubject },
  });
}
