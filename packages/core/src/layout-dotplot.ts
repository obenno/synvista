import { reduceOneBestHit } from "./operations.js";
import { checkPreparedOperation, type PreparedDataset } from "./prepare.js";
import { diagnostic, failure, operationError, success } from "./results.js";
import type {
  Diagnostic,
  DotplotAxisSequence,
  DotplotColorBy,
  DotplotDomain,
  DotplotGeometry,
  DotplotGridline,
  DotplotLayoutOptions,
  DotplotPoint,
  DotplotScoreRange,
  GeometrySide,
  OneBestHitCounts,
  ReadonlyBlock,
  Result,
  SequenceRef,
  SequenceSummary,
} from "./types.js";

type Orientation = ReadonlyBlock["orientation"];

const DEFAULT_PADDING_TOP = 16;
const DEFAULT_PADDING_RIGHT = 16;
const DEFAULT_PADDING_BOTTOM = 44;
const DEFAULT_PADDING_LEFT = 56;
const DEFAULT_POINT_RADIUS = 2;
const DEFAULT_OPACITY = 0.85;
const DOMAIN_BOUND_EPSILON = 1e-6;

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

interface AccumulatedSequenceEntry {
  readonly row: SequenceSummary;
  readonly accumulatedStart: number;
  readonly accumulatedEnd: number;
}

function selectRoleSequences(
  summaryRows: readonly SequenceSummary[],
  requestedIds: readonly string[] | null | undefined,
  pathKey: "querySequenceIds" | "subjectSequenceIds",
  errors: Diagnostic[],
): {
  readonly displayed: readonly SequenceSummary[];
  readonly unavailable: readonly SequenceRef[];
} {
  const byId = new Map<string, SequenceSummary>();
  for (const row of summaryRows) {
    byId.set(row.sequence.sequenceId, row);
  }

  let ordered: readonly SequenceSummary[];
  if (requestedIds !== undefined && requestedIds !== null) {
    const seen = new Set<string>();
    const picked: SequenceSummary[] = [];
    for (let i = 0; i < requestedIds.length; i++) {
      const seqId = requestedIds[i]!;
      if (seen.has(seqId)) {
        errors.push(diagnostic("duplicate-id", [pathKey, i], "Duplicate sequence ID."));
        continue;
      }
      seen.add(seqId);
      const found = byId.get(seqId);
      if (!found) {
        errors.push(
          diagnostic("unresolved-reference", [pathKey, i], "Sequence does not exist in this role."),
        );
        continue;
      }
      picked.push(found);
    }
    ordered = picked;
  } else {
    ordered = summaryRows;
  }

  const displayed: SequenceSummary[] = [];
  const unavailable: SequenceRef[] = [];
  for (const row of ordered) {
    if (row.displayDomain !== null && row.extentBasis !== "unavailable") {
      displayed.push(row);
    } else {
      unavailable.push(row.sequence);
    }
  }
  return { displayed, unavailable };
}

function accumulateSequences(rows: readonly SequenceSummary[]):
  | {
      readonly ok: true;
      readonly entries: readonly AccumulatedSequenceEntry[];
      readonly total: number;
    }
  | { readonly ok: false } {
  const entries: AccumulatedSequenceEntry[] = [];
  let cursor = 0;
  for (const row of rows) {
    const domain = row.displayDomain!;
    const span = domain.end - domain.start;
    if (span > Number.MAX_SAFE_INTEGER - cursor) {
      return { ok: false };
    }
    const accumulatedStart = cursor;
    const accumulatedEnd = cursor + span;
    cursor = accumulatedEnd;
    entries.push({ row, accumulatedStart, accumulatedEnd });
  }
  return { ok: true, entries, total: cursor };
}

function resolveAxisDomain(
  requested: DotplotDomain | null | undefined,
  fullDomain: DotplotDomain,
  pathKey: "xDomain" | "yDomain",
  errors: Diagnostic[],
): DotplotDomain {
  if (requested === undefined || requested === null) {
    return fullDomain;
  }
  if (!(requested.start < requested.end)) {
    errors.push(
      diagnostic("invalid-interval", [pathKey, "end"], `${pathKey} requires start < end.`),
    );
    return fullDomain;
  }
  if (fullDomain.end <= 0) {
    errors.push(
      diagnostic(
        "out-of-bounds",
        [pathKey],
        `${pathKey} cannot be applied when no sequence extents are available.`,
      ),
    );
    return fullDomain;
  }
  if (
    requested.start < -DOMAIN_BOUND_EPSILON ||
    requested.end > fullDomain.end + DOMAIN_BOUND_EPSILON
  ) {
    errors.push(
      diagnostic(
        "out-of-bounds",
        [pathKey],
        `${pathKey} [${requested.start}, ${requested.end}] exceeds full domain [0, ${fullDomain.end}].`,
      ),
    );
    return fullDomain;
  }
  const clampedStart = normalizeZero(Math.max(0, Math.min(fullDomain.end, requested.start)));
  const clampedEnd = normalizeZero(Math.max(0, Math.min(fullDomain.end, requested.end)));
  if (!(clampedStart < clampedEnd)) {
    errors.push(
      diagnostic("invalid-interval", [pathKey, "end"], `${pathKey} requires start < end.`),
    );
    return fullDomain;
  }
  return { start: clampedStart, end: clampedEnd };
}

function buildAxisSequences(
  side: GeometrySide,
  entries: readonly AccumulatedSequenceEntry[],
  activeDomain: DotplotDomain,
  plotStartPx: number,
  plotSpanPx: number,
  invertAxis: boolean,
): DotplotAxisSequence[] {
  const domainSpan = activeDomain.end - activeDomain.start;
  const mapCoord = (bp: number): number => {
    if (!(domainSpan > 0)) return normalizeZero(plotStartPx);
    const t = (bp - activeDomain.start) / domainSpan;
    return normalizeZero(
      invertAxis ? plotStartPx + plotSpanPx - t * plotSpanPx : plotStartPx + t * plotSpanPx,
    );
  };

  return entries.map((entry) => {
    const { row, accumulatedStart, accumulatedEnd } = entry;
    const domain = row.displayDomain!;
    const visible = accumulatedEnd > activeDomain.start && accumulatedStart < activeDomain.end;
    const clippedStartBp = visible
      ? Math.max(accumulatedStart, activeDomain.start)
      : accumulatedStart;
    const clippedEndBp = visible ? Math.min(accumulatedEnd, activeDomain.end) : accumulatedStart;

    const startPx = mapCoord(accumulatedStart);
    const endPx = mapCoord(accumulatedEnd);
    const clippedStartPx = visible ? mapCoord(clippedStartBp) : startPx;
    const clippedEndPx = visible ? mapCoord(clippedEndBp) : endPx;
    const labelPositionPx = normalizeZero(
      visible ? 0.5 * (clippedStartPx + clippedEndPx) : 0.5 * (startPx + endPx),
    );
    const labelVisible = visible && Math.abs(clippedEndPx - clippedStartPx) > 0;

    return {
      side,
      sequence: row.sequence,
      label: row.label ?? null,
      domain,
      extentBasis: row.extentBasis as "full-length" | "data-extent",
      accumulatedStart,
      accumulatedEnd,
      visible,
      clippedStartBp: normalizeZero(clippedStartBp),
      clippedEndBp: normalizeZero(clippedEndBp),
      startPx,
      endPx,
      clippedStartPx,
      clippedEndPx,
      labelPositionPx,
      labelVisible,
    };
  });
}

function buildGridlines(
  queryEntries: readonly AccumulatedSequenceEntry[],
  subjectEntries: readonly AccumulatedSequenceEntry[],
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
    for (let i = 1; i < queryEntries.length; i++) {
      const prev = queryEntries[i - 1]!;
      const curr = queryEntries[i]!;
      const pos = curr.accumulatedStart;
      if (pos > xDomain.start && pos < xDomain.end) {
        const px = normalizeZero(plotBounds.x + ((pos - xDomain.start) / xSpan) * plotBounds.width);
        lines.push({
          axis: "x",
          accumulatedPosition: pos,
          pixelPosition: px,
          dashed: true,
          beforeSequence: prev.row.sequence,
          afterSequence: curr.row.sequence,
        });
      }
    }
  }

  if (ySpan > 0) {
    for (let i = 1; i < subjectEntries.length; i++) {
      const prev = subjectEntries[i - 1]!;
      const curr = subjectEntries[i]!;
      const pos = curr.accumulatedStart;
      if (pos > yDomain.start && pos < yDomain.end) {
        const px = normalizeZero(
          plotBounds.y + plotBounds.height - ((pos - yDomain.start) / ySpan) * plotBounds.height,
        );
        lines.push({
          axis: "y",
          accumulatedPosition: pos,
          pixelPosition: px,
          dashed: true,
          beforeSequence: prev.row.sequence,
          afterSequence: curr.row.sequence,
        });
      }
    }
  }

  return lines;
}

export function layoutDotplot(
  handle: PreparedDataset,
  options: DotplotLayoutOptions,
): Result<DotplotGeometry> {
  const checked = checkPreparedOperation(handle, options, "DotplotLayoutOptions");
  if (!checked.ok) return checked;
  const { state, value: opts } = checked;
  const { data, index } = state;

  const errors: Diagnostic[] = [];

  // Validate filters and sequence subsets
  const querySel = selectRoleSequences(
    index.summary.query,
    opts.querySequenceIds,
    "querySequenceIds",
    errors,
  );
  const subjectSel = selectRoleSequences(
    index.summary.subject,
    opts.subjectSequenceIds,
    "subjectSequenceIds",
    errors,
  );

  const sourceId = opts.sourceId ?? null;
  if (sourceId !== null && !index.hasSource(sourceId)) {
    errors.push(
      diagnostic("unresolved-reference", ["sourceId"], "Source artifact does not exist."),
    );
  }

  let blockIdSet: Set<string> | null = null;
  if (opts.blockIds !== undefined && opts.blockIds !== null) {
    blockIdSet = new Set<string>();
    for (let i = 0; i < opts.blockIds.length; i++) {
      const blockId = opts.blockIds[i]!;
      if (blockIdSet.has(blockId)) {
        errors.push(diagnostic("duplicate-id", ["blockIds", i], "Duplicate block ID."));
      } else {
        blockIdSet.add(blockId);
        if (!index.hasBlock(blockId)) {
          errors.push(diagnostic("unresolved-reference", ["blockIds", i], "Block does not exist."));
        }
      }
    }
  }

  const colorBy: DotplotColorBy = opts.colorBy ?? "uniform";
  const scoreDefinitionId = opts.scoreDefinitionId ?? null;
  let scoreDef = scoreDefinitionId !== null ? index.scoreDefinition(scoreDefinitionId) : undefined;
  if (colorBy === "score") {
    if (scoreDefinitionId === null) {
      errors.push(
        diagnostic(
          "invalid-score",
          ["scoreDefinitionId"],
          'colorBy="score" requires an explicit scoreDefinitionId.',
        ),
      );
    } else if (!scoreDef) {
      errors.push(
        diagnostic(
          "unresolved-reference",
          ["scoreDefinitionId"],
          "Score definition does not exist.",
        ),
      );
    }
  } else if (scoreDefinitionId !== null && !scoreDef) {
    errors.push(
      diagnostic("unresolved-reference", ["scoreDefinitionId"], "Score definition does not exist."),
    );
  }

  let explicitScoreRange: DotplotScoreRange | null = null;
  if (opts.scoreRange !== undefined && opts.scoreRange !== null) {
    if (opts.scoreRange.min > opts.scoreRange.max) {
      errors.push(
        diagnostic("invalid-interval", ["scoreRange", "max"], "scoreRange requires min <= max."),
      );
    } else {
      explicitScoreRange = {
        min: normalizeZero(opts.scoreRange.min),
        max: normalizeZero(opts.scoreRange.max),
      };
    }
  }

  const queryAcc = accumulateSequences(querySel.displayed);
  const subjectAcc = accumulateSequences(subjectSel.displayed);
  if (!queryAcc.ok || !subjectAcc.ok) {
    return operationError(
      "resource-limit",
      [],
      "Accumulated reference sequence spans exceed safe integer precision.",
    );
  }

  const fullXDomain: DotplotDomain = { start: 0, end: queryAcc.total };
  const fullYDomain: DotplotDomain = { start: 0, end: subjectAcc.total };
  const xDomain = resolveAxisDomain(opts.xDomain, fullXDomain, "xDomain", errors);
  const yDomain = resolveAxisDomain(opts.yDomain, fullYDomain, "yDomain", errors);

  if (errors.length > 0) return failure(errors);

  const width = normalizeZero(opts.width);
  const height = normalizeZero(opts.height);
  const paddingTop = normalizeZero(opts.paddingTop ?? DEFAULT_PADDING_TOP);
  const paddingRight = normalizeZero(opts.paddingRight ?? DEFAULT_PADDING_RIGHT);
  const paddingBottom = normalizeZero(opts.paddingBottom ?? DEFAULT_PADDING_BOTTOM);
  const paddingLeft = normalizeZero(opts.paddingLeft ?? DEFAULT_PADDING_LEFT);
  const pointRadius = normalizeZero(opts.pointRadius ?? DEFAULT_POINT_RADIUS);
  const opacity = normalizeZero(opts.opacity ?? DEFAULT_OPACITY);

  const plotWidth = width - paddingLeft - paddingRight;
  const plotHeight = height - paddingTop - paddingBottom;
  const plotBounds = {
    x: normalizeZero(paddingLeft),
    y: normalizeZero(paddingTop),
    width: normalizeZero(Math.max(0, plotWidth)),
    height: normalizeZero(Math.max(0, plotHeight)),
  };

  const isZoomed =
    xDomain.start > fullXDomain.start ||
    xDomain.end < fullXDomain.end ||
    yDomain.start > fullYDomain.start ||
    yDomain.end < fullYDomain.end;

  const baseFields = {
    datasetId: handle.datasetId,
    revision: handle.revision,
    coordinateSystem: "zero-based-half-open" as const,
    queryAnnotationSetId: data.comparison.query.annotationSetId,
    subjectAnnotationSetId: data.comparison.subject.annotationSetId,
    width,
    height,
    plotBounds,
    pointRadius,
    opacity,
    colorBy,
    scoreDefinitionId,
    scoreDirection: scoreDef ? scoreDef.direction : null,
    fullXDomain,
    fullYDomain,
    xDomain,
    yDomain,
    isZoomed,
    unavailable: {
      query: [...querySel.unavailable],
      subject: [...subjectSel.unavailable],
    },
  };

  // Validate oneBestHit early (even if size is suspended) so invalid options never slip through.
  const queryOffsetMap = new Map<string, AccumulatedSequenceEntry>();
  for (const entry of queryAcc.entries) {
    queryOffsetMap.set(entry.row.sequence.sequenceId, entry);
  }
  const subjectOffsetMap = new Map<string, AccumulatedSequenceEntry>();
  for (const entry of subjectAcc.entries) {
    subjectOffsetMap.set(entry.row.sequence.sequenceId, entry);
  }

  const tag = opts.tag ?? null;
  const inBlockOnly = opts.inBlockOnly === true;
  const pairAccess = index.dotplotPairs();

  // First pass: collect candidate pair ordinals passing sequence, source/tag, and block filters.
  const candidateOrdinals: number[] = [];
  const candidateOrientations: Orientation[] = [];
  const candidateBlockIds: Array<string | null> = [];
  const candidateScores: Array<number | null> = [];
  const higherScoreWins = !scoreDef || scoreDef.direction !== "lower";

  for (let p = 0; p < pairAccess.pairCount; p++) {
    const qfOrd = pairAccess.pairQueryFeature[p]!;
    const sfOrd = pairAccess.pairSubjectFeature[p]!;
    const qFeat = data.features[qfOrd]!;
    const sFeat = data.features[sfOrd]!;
    if (
      !queryOffsetMap.has(qFeat.sequence.sequenceId) ||
      !subjectOffsetMap.has(sFeat.sequence.sequenceId)
    ) {
      continue;
    }

    // Block filter + orientation resolution
    const mStart = pairAccess.memOffsets[p]!;
    const mEnd = pairAccess.memOffsets[p + 1]!;
    let matchedBlock = false;
    let primaryBlockId: string | null = null;
    let resolvedOrientation: Orientation | null = null;
    let mixedOrientation = false;

    for (let mi = mStart; mi < mEnd; mi++) {
      const memOrd = pairAccess.memOrdinals[mi]!;
      const blkOrd = pairAccess.membershipBlocks[memOrd]!;
      const blk = data.blocks[blkOrd]!;
      if (blockIdSet !== null && !blockIdSet.has(blk.id)) continue;
      matchedBlock = true;
      if (primaryBlockId === null) primaryBlockId = blk.id;
      if (!mixedOrientation) {
        if (resolvedOrientation === null) {
          resolvedOrientation = blk.orientation;
        } else if (resolvedOrientation !== blk.orientation) {
          mixedOrientation = true;
          resolvedOrientation = "unknown";
        }
      }
    }

    if ((blockIdSet !== null || inBlockOnly) && !matchedBlock) continue;

    // Source / tag filter + optional score extraction
    const oStart = pairAccess.obsOffsets[p]!;
    const oEnd = pairAccess.obsOffsets[p + 1]!;
    const needObsFilter = sourceId !== null || tag !== null;
    let matchedObs = !needObsFilter;
    let hasScore = false;
    let bestScore = 0;

    if (needObsFilter || scoreDefinitionId !== null) {
      for (let oi = oStart; oi < oEnd; oi++) {
        const obs = data.observations[pairAccess.obsOrdinals[oi]!]!;
        if (sourceId !== null && obs.sourceId !== sourceId) continue;
        if (tag !== null && !obs.tags.includes(tag)) continue;
        matchedObs = true;
        if (scoreDefinitionId !== null) {
          for (const sc of obs.scores) {
            if (sc.definitionId !== scoreDefinitionId) continue;
            const v = sc.numericValue;
            if (v === null || !Number.isFinite(v)) continue;
            if (!hasScore) {
              hasScore = true;
              bestScore = v;
            } else if (higherScoreWins ? v > bestScore : v < bestScore) {
              bestScore = v;
            }
          }
        }
      }
    }

    if (!matchedObs) continue;

    candidateOrdinals.push(p);
    candidateOrientations.push(resolvedOrientation ?? "unknown");
    candidateBlockIds.push(primaryBlockId);
    candidateScores.push(hasScore ? normalizeZero(bestScore) : null);
  }

  // Optional one-best-hit reduction delegating to reduceOneBestHit
  let oneBestHitCounts: OneBestHitCounts | null = null;
  let retainedPosList: number[] | null = null;
  if (opts.oneBestHit !== undefined && opts.oneBestHit !== null) {
    const obh = opts.oneBestHit;
    const candidatePairIds = candidateOrdinals.map((ord) => data.anchorPairs[ord]!.id);
    const obhRes = reduceOneBestHit(handle, {
      scoreDefinitionId: obh.scoreDefinitionId,
      pairIds: candidatePairIds,
      ...(obh.sourceId !== undefined
        ? { sourceId: obh.sourceId }
        : sourceId !== null
          ? { sourceId }
          : {}),
      ...(obh.direction !== undefined ? { direction: obh.direction } : {}),
      ...(obh.missingScore !== undefined ? { missingScore: obh.missingScore } : {}),
      ...(obh.ties !== undefined ? { ties: obh.ties } : {}),
    });
    if (!obhRes.ok) {
      return failure(
        obhRes.diagnostics.map((d) =>
          diagnostic(d.code, ["oneBestHit", ...d.path], d.message, d.severity),
        ),
      );
    }
    oneBestHitCounts = obhRes.value.counts;
    const retainedSet = new Set(obhRes.value.retainedPairIds);
    retainedPosList = [];
    for (let i = 0; i < candidateOrdinals.length; i++) {
      if (retainedSet.has(data.anchorPairs[candidateOrdinals[i]!]!.id)) {
        retainedPosList.push(i);
      }
    }
  }

  // Suspended size check
  if (!(width > 0 && height > 0 && plotWidth > 0 && plotHeight > 0)) {
    return success(
      {
        ...baseFields,
        status: "suspended",
        reason: "insufficient-size",
        emptyLabel: null,
        scoreRange: explicitScoreRange,
        totalFilteredPoints: 0,
        visiblePointCount: 0,
        oneBestHitCounts,
        querySequences: [],
        subjectSequences: [],
        gridlines: [],
        points: [],
      },
      [
        diagnostic(
          "insufficient-size",
          [],
          "Available width or height is too small to lay out the dotplot.",
          "warning",
        ),
      ],
    );
  }

  // No available extents on either side
  if (
    queryAcc.entries.length === 0 ||
    subjectAcc.entries.length === 0 ||
    fullXDomain.end <= 0 ||
    fullYDomain.end <= 0
  ) {
    return success({
      ...baseFields,
      status: "ready",
      reason: null,
      emptyLabel: "No available extents",
      scoreRange: explicitScoreRange,
      totalFilteredPoints: 0,
      visiblePointCount: 0,
      oneBestHitCounts,
      querySequences: [],
      subjectSequences: [],
      gridlines: [],
      points: [],
    });
  }

  // Resolve effective scoreRange across filtered pairs
  let effectiveScoreRange: DotplotScoreRange | null = explicitScoreRange;
  const totalFilteredPoints = retainedPosList ? retainedPosList.length : candidateOrdinals.length;
  if (scoreDefinitionId !== null && effectiveScoreRange === null) {
    let minScore = Infinity;
    let maxScore = -Infinity;
    for (let idx = 0; idx < totalFilteredPoints; idx++) {
      const pos = retainedPosList ? retainedPosList[idx]! : idx;
      const sc = candidateScores[pos]!;
      if (sc !== null) {
        if (sc < minScore) minScore = sc;
        if (sc > maxScore) maxScore = sc;
      }
    }
    if (minScore <= maxScore) {
      effectiveScoreRange = {
        min: normalizeZero(minScore),
        max: normalizeZero(maxScore),
      };
    }
  }

  const querySequences = buildAxisSequences(
    "query",
    queryAcc.entries,
    xDomain,
    plotBounds.x,
    plotBounds.width,
    false,
  );
  const subjectSequences = buildAxisSequences(
    "subject",
    subjectAcc.entries,
    yDomain,
    plotBounds.y,
    plotBounds.height,
    true,
  );
  const gridlines = buildGridlines(
    queryAcc.entries,
    subjectAcc.entries,
    xDomain,
    yDomain,
    plotBounds,
  );

  const xSpan = xDomain.end - xDomain.start;
  const ySpan = yDomain.end - yDomain.start;
  const scoreMin = effectiveScoreRange ? effectiveScoreRange.min : 0;
  const scoreSpan = effectiveScoreRange ? effectiveScoreRange.max - effectiveScoreRange.min : 0;

  const points: DotplotPoint[] = [];
  for (let idx = 0; idx < totalFilteredPoints; idx++) {
    const pos = retainedPosList ? retainedPosList[idx]! : idx;
    const pOrd = candidateOrdinals[pos]!;
    const pair = data.anchorPairs[pOrd]!;
    const qfOrd = pairAccess.pairQueryFeature[pOrd]!;
    const sfOrd = pairAccess.pairSubjectFeature[pOrd]!;
    const qFeat = data.features[qfOrd]!;
    const sFeat = data.features[sfOrd]!;
    const qEntry = queryOffsetMap.get(qFeat.sequence.sequenceId)!;
    const sEntry = subjectOffsetMap.get(sFeat.sequence.sequenceId)!;

    const qStart = pairAccess.featureStart[qfOrd]!;
    const qEnd = pairAccess.featureEnd[qfOrd]!;
    const sStart = pairAccess.featureStart[sfOrd]!;
    const sEnd = pairAccess.featureEnd[sfOrd]!;
    const queryMidpoint = normalizeZero(qStart + 0.5 * (qEnd - qStart));
    const subjectMidpoint = normalizeZero(sStart + 0.5 * (sEnd - sStart));
    const accumulatedX = normalizeZero(
      qEntry.accumulatedStart + (queryMidpoint - qEntry.row.displayDomain!.start),
    );
    const accumulatedY = normalizeZero(
      sEntry.accumulatedStart + (subjectMidpoint - sEntry.row.displayDomain!.start),
    );

    if (
      accumulatedX < xDomain.start ||
      accumulatedX > xDomain.end ||
      accumulatedY < yDomain.start ||
      accumulatedY > yDomain.end
    ) {
      continue;
    }

    const x = normalizeZero(
      plotBounds.x + ((accumulatedX - xDomain.start) / xSpan) * plotBounds.width,
    );
    const y = normalizeZero(
      plotBounds.y +
        plotBounds.height -
        ((accumulatedY - yDomain.start) / ySpan) * plotBounds.height,
    );

    const score = candidateScores[pos]!;
    let normalizedScore: number | null = null;
    if (score !== null && effectiveScoreRange !== null) {
      normalizedScore =
        scoreSpan > 0
          ? normalizeZero(Math.max(0, Math.min(1, (score - scoreMin) / scoreSpan)))
          : 0.5;
    }

    points.push({
      pairId: pair.id,
      queryFeatureId: qFeat.id,
      subjectFeatureId: sFeat.id,
      querySequenceId: qFeat.sequence.sequenceId,
      subjectSequenceId: sFeat.sequence.sequenceId,
      queryMidpoint,
      subjectMidpoint,
      accumulatedX,
      accumulatedY,
      x,
      y,
      orientation: candidateOrientations[pos]!,
      blockId: candidateBlockIds[pos]!,
      score,
      normalizedScore,
    });
  }

  const emptyLabel =
    totalFilteredPoints === 0
      ? ("No anchor pairs" as const)
      : points.length === 0
        ? ("No visible pairs" as const)
        : null;

  return success({
    ...baseFields,
    status: "ready",
    reason: null,
    emptyLabel,
    scoreRange: effectiveScoreRange,
    totalFilteredPoints,
    visiblePointCount: points.length,
    oneBestHitCounts,
    querySequences,
    subjectSequences,
    gridlines,
    points,
  });
}
