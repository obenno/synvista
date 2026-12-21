import { buildCircularChordGeometry, pointOnCircle } from "./circular-geometry.js";
import { checkPreparedOperation, type PreparedDataset } from "./prepare.js";
import { diagnostic, failure, operationError, success } from "./results.js";
import type {
  CircularArc,
  CircularArcAllocation,
  CircularChord,
  CircularGeometry,
  CircularLabelAnchor,
  CircularLayoutOptions,
  CircularPoint,
  CircularTick,
  Diagnostic,
  GeometrySide,
  Result,
  SequenceRef,
  SequenceSummary,
} from "./types.js";

const DEFAULT_PADDING = 64;
const DEFAULT_RING_THICKNESS = 12;
const DEFAULT_START_ANGLE = 0;
const DEFAULT_ARC_ALLOCATION: CircularArcAllocation = "shared-scale";
const DEFAULT_TICK_TARGET_COUNT = 40;
const DEFAULT_OPACITY = 0.6;
const DEFAULT_HIT_TOLERANCE = 2;
const DEFAULT_TICK_LENGTH = 4;
const DEFAULT_TICK_LABEL_OFFSET = 10;
const DEFAULT_ARC_LABEL_OFFSET = 30;
const MAX_TICKS_PER_SEQUENCE = 500;

const TWO_PI = 2 * Math.PI;
const HALF_PI = Math.PI / 2;

const normalizeZero = (value: number): number => (value === 0 ? 0 : value);

const resourceLimit = (message: string) => operationError("resource-limit", [], message);

function normalizeAngle2Pi(angle: number): number {
  const m = angle % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

function formatCompactBp(bp: number): string {
  if (bp === 0) return "0";
  const abs = Math.abs(bp);
  const trim = (val: number, suffix: string): string => {
    const fixed = val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2);
    const cleaned = fixed.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
    return `${cleaned}${suffix}`;
  };
  if (abs >= 1e9) return trim(bp / 1e9, "G");
  if (abs >= 1e6) return trim(bp / 1e6, "M");
  if (abs >= 1e3) return trim(bp / 1e3, "k");
  return String(bp);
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

function sumSpansSafe(rows: readonly SequenceSummary[]): {
  readonly exactSum: boolean;
  readonly total: number;
  readonly maxLength: number;
} {
  let total = 0;
  let exactSum = true;
  let maxLength = 0;
  for (const row of rows) {
    const domain = row.displayDomain!;
    const length = domain.end - domain.start;
    if (length > maxLength) maxLength = length;
    if (exactSum) {
      if (length > Number.MAX_SAFE_INTEGER - total) exactSum = false;
      else total += length;
    }
  }
  return { exactSum, total, maxLength };
}

function radiansPerBpForRows(rows: readonly SequenceSummary[], availableAngle: number): number {
  if (rows.length === 0 || !(availableAngle > 0)) return 0;
  const { exactSum, total, maxLength } = sumSpansSafe(rows);
  if (exactSum) {
    return total > 0 ? availableAngle / total : 0;
  }
  if (!(maxLength > 0)) return 0;
  let normalizedSum = 0;
  for (const row of rows) {
    const domain = row.displayDomain!;
    normalizedSum += (domain.end - domain.start) / maxLength;
  }
  return normalizedSum > 0 ? availableAngle / normalizedSum / maxLength : 0;
}

function totalBpEstimate(rows: readonly SequenceSummary[]): number {
  let total = 0;
  for (const row of rows) {
    const domain = row.displayDomain!;
    total += domain.end - domain.start;
  }
  return total;
}

function buildLabelAnchor(
  center: CircularPoint,
  outerRadius: number,
  startAngle: number,
  endAngle: number,
  width: number,
  height: number,
): CircularLabelAnchor {
  const midAngle = normalizeZero(0.5 * (startAngle + endAngle));
  const maxSafeRadius = Math.max(outerRadius, Math.min(width, height) * 0.5 - 10);
  const labelRadius = normalizeZero(
    Math.min(maxSafeRadius, outerRadius + DEFAULT_ARC_LABEL_OFFSET),
  );
  const pt = pointOnCircle(center, labelRadius, midAngle);

  const norm = normalizeAngle2Pi(midAngle);
  const flipped = norm > HALF_PI && norm < 3 * HALF_PI;
  let rotationDeg: number;
  if (flipped) {
    rotationDeg = (norm * 180) / Math.PI - 180;
  } else {
    rotationDeg = norm <= HALF_PI ? (norm * 180) / Math.PI : (norm * 180) / Math.PI - 360;
  }
  // Clamp defensively to [-90, 90] against floating-point edge rounding
  rotationDeg = normalizeZero(Math.max(-90, Math.min(90, rotationDeg)));

  return {
    angle: midAngle,
    radius: labelRadius,
    x: pt.x,
    y: pt.y,
    rotationDeg,
    flipped,
    textAnchor: "middle",
  };
}

function buildArcTicks(
  center: CircularPoint,
  outerRadius: number,
  domain: { readonly start: number; readonly end: number },
  startAngle: number,
  radiansPerBp: number,
  tickStep: number,
): CircularTick[] {
  if (!(tickStep > 0) || !(radiansPerBp > 0)) return [];
  const span = domain.end - domain.start;
  if (!(span > 0)) return [];

  let effectiveStep = tickStep;
  if (span / effectiveStep > MAX_TICKS_PER_SEQUENCE) {
    effectiveStep = niceTickStep(span, MAX_TICKS_PER_SEQUENCE);
    if (!(effectiveStep > 0)) return [];
  }

  const ticks: CircularTick[] = [];
  const firstAligned =
    domain.start === 0 ? 0 : Math.ceil(domain.start / effectiveStep) * effectiveStep;
  const positions: number[] = [];
  if (firstAligned > domain.start) {
    positions.push(domain.start);
  }
  for (
    let pos = firstAligned;
    pos < domain.end && positions.length < MAX_TICKS_PER_SEQUENCE;
    pos += effectiveStep
  ) {
    positions.push(pos);
  }

  const tickOuterR = outerRadius + DEFAULT_TICK_LENGTH;
  const labelR = outerRadius + DEFAULT_TICK_LENGTH + DEFAULT_TICK_LABEL_OFFSET;

  for (const pos of positions) {
    const angle = normalizeZero(startAngle + (pos - domain.start) * radiansPerBp);
    const norm = normalizeAngle2Pi(angle);
    const onLeftHalf = norm > Math.PI;
    const rawDeg = (norm * 180) / Math.PI - 90;
    const rotationDeg = normalizeZero(
      Math.max(-90, Math.min(90, onLeftHalf ? rawDeg - 180 : rawDeg)),
    );
    ticks.push({
      position: pos,
      label: formatCompactBp(pos),
      angle,
      innerPoint: pointOnCircle(center, outerRadius, angle),
      outerPoint: pointOnCircle(center, tickOuterR, angle),
      labelPoint: pointOnCircle(center, labelR, angle),
      rotationDeg,
      textAnchor: onLeftHalf ? "end" : "start",
    });
  }
  return ticks;
}

function selectRoleSequences(
  summaryRows: readonly SequenceSummary[],
  requestedIds: readonly string[] | null | undefined,
  fieldName: "querySequenceIds" | "subjectSequenceIds",
  errors: Diagnostic[],
): SequenceSummary[] {
  if (requestedIds === undefined || requestedIds === null) {
    return [...summaryRows];
  }
  const byId = new Map<string, SequenceSummary>();
  for (const row of summaryRows) {
    byId.set(row.sequence.sequenceId, row);
  }
  const seen = new Set<string>();
  const ordered: SequenceSummary[] = [];
  for (let i = 0; i < requestedIds.length; i++) {
    const seqId = requestedIds[i]!;
    if (seen.has(seqId)) {
      errors.push(
        diagnostic("duplicate-id", [fieldName, i], `Duplicate sequence ID in ${fieldName}.`),
      );
      continue;
    }
    seen.add(seqId);
    const match = byId.get(seqId);
    if (!match) {
      errors.push(
        diagnostic(
          "unresolved-reference",
          [fieldName, i],
          `Sequence "${seqId}" is not in comparison.${fieldName === "querySequenceIds" ? "query" : "subject"}.sequenceIds.`,
        ),
      );
      continue;
    }
    ordered.push(match);
  }
  return ordered;
}

export function layoutCircular(
  handle: PreparedDataset,
  options: CircularLayoutOptions,
): Result<CircularGeometry> {
  const checked = checkPreparedOperation(handle, options, "CircularLayoutOptions");
  if (!checked.ok) return checked;
  const { state, value: opts } = checked;

  const filterErrors: Diagnostic[] = [];

  let visibleSet: ReadonlySet<string> | null = null;
  if (opts.visibleBlockIds !== undefined && opts.visibleBlockIds !== null) {
    const seen = new Set<string>();
    for (let i = 0; i < opts.visibleBlockIds.length; i++) {
      const blockId = opts.visibleBlockIds[i]!;
      if (seen.has(blockId)) {
        filterErrors.push(
          diagnostic("duplicate-id", ["visibleBlockIds", i], "Duplicate visible block ID."),
        );
      } else {
        seen.add(blockId);
        if (!state.index.hasBlock(blockId)) {
          filterErrors.push(
            diagnostic("unresolved-reference", ["visibleBlockIds", i], "Block does not exist."),
          );
        }
      }
    }
    visibleSet = seen;
  }

  const selectedQuerySummary = selectRoleSequences(
    state.index.summary.query,
    opts.querySequenceIds,
    "querySequenceIds",
    filterErrors,
  );
  const selectedSubjectSummary = selectRoleSequences(
    state.index.summary.subject,
    opts.subjectSequenceIds,
    "subjectSequenceIds",
    filterErrors,
  );

  if (filterErrors.length > 0) {
    return failure(filterErrors);
  }

  const width = normalizeZero(opts.width);
  const height = normalizeZero(opts.height);
  const padding = normalizeZero(opts.padding ?? DEFAULT_PADDING);
  const ringThickness = normalizeZero(opts.ringThickness ?? DEFAULT_RING_THICKNESS);
  const arcAllocation: CircularArcAllocation = opts.arcAllocation ?? DEFAULT_ARC_ALLOCATION;
  const startAngle = normalizeZero(opts.startAngle ?? DEFAULT_START_ANGLE);
  const tickTargetCount = opts.tickTargetCount ?? DEFAULT_TICK_TARGET_COUNT;
  const opacity = normalizeZero(opts.opacity ?? DEFAULT_OPACITY);
  const hitTolerance = normalizeZero(opts.hitTolerance ?? DEFAULT_HIT_TOLERANCE);

  const center: CircularPoint = {
    x: normalizeZero(width * 0.5),
    y: normalizeZero(height * 0.5),
  };

  const queryRows: SequenceSummary[] = [];
  const subjectRows: SequenceSummary[] = [];
  const unavailableQuery: SequenceRef[] = [];
  const unavailableSubject: SequenceRef[] = [];

  for (const row of selectedQuerySummary) {
    if (row.displayDomain !== null) queryRows.push(row);
    else unavailableQuery.push(row.sequence);
  }
  for (const row of selectedSubjectSummary) {
    if (row.displayDomain !== null) subjectRows.push(row);
    else unavailableSubject.push(row.sequence);
  }

  const base = {
    datasetId: handle.datasetId,
    revision: handle.revision,
    coordinateSystem: "zero-based-half-open" as const,
    width,
    height,
    center,
    arcAllocation,
    startAngle,
    opacity,
    hitTolerance,
    unavailable: { query: unavailableQuery, subject: unavailableSubject },
  };

  const outerRadius = normalizeZero(Math.min(width, height) * 0.5 - padding);
  const innerRadius = normalizeZero(outerRadius - ringThickness);

  if (!(outerRadius > 0 && innerRadius > 0 && outerRadius > innerRadius)) {
    return success<CircularGeometry>(
      {
        ...base,
        status: "suspended",
        reason: "insufficient-size",
        emptyLabel: null,
        innerRadius: 0,
        outerRadius: 0,
        chordRadius: 0,
        effectiveGapAngle: 0,
        effectiveRoleGapAngle: 0,
        queryRadiansPerBp: 0,
        subjectRadiansPerBp: 0,
        arcs: [],
        chords: [],
      },
      [
        diagnostic(
          "insufficient-size",
          [],
          "Viewport lacks positive circular ring radii after padding and ring thickness.",
          "warning",
        ),
      ],
    );
  }

  const chordRadius = normalizeZero(innerRadius > 2 ? innerRadius - 1 : innerRadius);
  const defaultGapAngle = Math.min(5 / innerRadius, Math.PI / 8);
  const requestedGapAngle = normalizeZero(opts.gapAngle ?? defaultGapAngle);
  const requestedRoleGapAngle = normalizeZero(
    opts.roleGapAngle ??
      (arcAllocation === "half-circle"
        ? requestedGapAngle
        : opts.gapAngle !== undefined
          ? requestedGapAngle
          : Math.min(Math.max(requestedGapAngle * 2, 0.06), Math.PI / 4)),
  );

  const nQ = queryRows.length;
  const nS = subjectRows.length;

  let effectiveGapAngle = requestedGapAngle;
  let effectiveRoleGapAngle = requestedRoleGapAngle;
  let queryRadiansPerBp = 0;
  let subjectRadiansPerBp = 0;

  const arcs: CircularArc[] = [];
  const arcsBySide: Record<GeometrySide, Map<string, CircularArc>> = {
    query: new Map(),
    subject: new Map(),
  };

  if (nQ > 0 || nS > 0) {
    if (arcAllocation === "half-circle") {
      // Subject occupies [startAngle, startAngle + PI]; Query occupies [startAngle + PI, startAngle + 2*PI]
      const maxRoleSeqs = Math.max(nQ, nS);
      const maxIntraGaps = Math.max(0, maxRoleSeqs - 1);
      const maxSemiGapBudget = effectiveRoleGapAngle + maxIntraGaps * effectiveGapAngle;
      if (maxSemiGapBudget > HALF_PI) {
        const shrink = HALF_PI / maxSemiGapBudget;
        effectiveGapAngle = normalizeZero(effectiveGapAngle * shrink);
        effectiveRoleGapAngle = normalizeZero(effectiveRoleGapAngle * shrink);
      }

      const subjectAvail =
        nS > 0 ? Math.PI - effectiveRoleGapAngle - Math.max(0, nS - 1) * effectiveGapAngle : 0;
      const queryAvail =
        nQ > 0 ? Math.PI - effectiveRoleGapAngle - Math.max(0, nQ - 1) * effectiveGapAngle : 0;

      subjectRadiansPerBp = radiansPerBpForRows(subjectRows, subjectAvail);
      queryRadiansPerBp = radiansPerBpForRows(queryRows, queryAvail);

      if (
        (nS > 0 && (!Number.isFinite(subjectRadiansPerBp) || subjectRadiansPerBp <= 0)) ||
        (nQ > 0 && (!Number.isFinite(queryRadiansPerBp) || queryRadiansPerBp <= 0))
      ) {
        return resourceLimit("Circular angular scale exceeds finite binary64 representation.");
      }

      const subjectTickStep =
        tickTargetCount > 0 ? niceTickStep(totalBpEstimate(subjectRows), tickTargetCount) : 0;
      const queryTickStep =
        tickTargetCount > 0 ? niceTickStep(totalBpEstimate(queryRows), tickTargetCount) : 0;

      let cursor = startAngle + effectiveRoleGapAngle * 0.5;
      for (const row of subjectRows) {
        const domain = row.displayDomain!;
        const spanAngle = (domain.end - domain.start) * subjectRadiansPerBp;
        const aStart = normalizeZero(cursor);
        const aEnd = normalizeZero(cursor + spanAngle);
        if (!Number.isFinite(aStart) || !Number.isFinite(aEnd)) {
          return resourceLimit("Circular arc angles exceed finite binary64 representation.");
        }
        const arc: CircularArc = {
          side: "subject",
          sequence: row.sequence,
          label: row.label ?? null,
          domain,
          extentBasis: row.extentBasis as "full-length" | "data-extent",
          startAngle: aStart,
          endAngle: aEnd,
          padAngle: effectiveGapAngle,
          innerRadius,
          outerRadius,
          radiansPerBp: normalizeZero(subjectRadiansPerBp),
          subpixel: spanAngle * outerRadius < 1,
          labelAnchor: buildLabelAnchor(center, outerRadius, aStart, aEnd, width, height),
          ticks: buildArcTicks(
            center,
            outerRadius,
            domain,
            aStart,
            subjectRadiansPerBp,
            subjectTickStep,
          ),
        };
        arcs.push(arc);
        arcsBySide.subject.set(row.sequence.sequenceId, arc);
        cursor = aEnd + effectiveGapAngle;
      }

      cursor = startAngle + Math.PI + effectiveRoleGapAngle * 0.5;
      for (const row of queryRows) {
        const domain = row.displayDomain!;
        const spanAngle = (domain.end - domain.start) * queryRadiansPerBp;
        const aStart = normalizeZero(cursor);
        const aEnd = normalizeZero(cursor + spanAngle);
        if (!Number.isFinite(aStart) || !Number.isFinite(aEnd)) {
          return resourceLimit("Circular arc angles exceed finite binary64 representation.");
        }
        const arc: CircularArc = {
          side: "query",
          sequence: row.sequence,
          label: row.label ?? null,
          domain,
          extentBasis: row.extentBasis as "full-length" | "data-extent",
          startAngle: aStart,
          endAngle: aEnd,
          padAngle: effectiveGapAngle,
          innerRadius,
          outerRadius,
          radiansPerBp: normalizeZero(queryRadiansPerBp),
          subpixel: spanAngle * outerRadius < 1,
          labelAnchor: buildLabelAnchor(center, outerRadius, aStart, aEnd, width, height),
          ticks: buildArcTicks(
            center,
            outerRadius,
            domain,
            aStart,
            queryRadiansPerBp,
            queryTickStep,
          ),
        };
        arcs.push(arc);
        arcsBySide.query.set(row.sequence.sequenceId, arc);
        cursor = aEnd + effectiveGapAngle;
      }
    } else {
      // shared-scale: single common radiansPerBp across all displayed query & subject sequences
      const bothSides = nQ > 0 && nS > 0;
      const roleGapCount = bothSides ? 2 : 0;
      const intraGapCount = bothSides
        ? Math.max(0, nQ - 1) + Math.max(0, nS - 1)
        : Math.max(1, nQ + nS);

      const requestedTotalGap =
        roleGapCount * effectiveRoleGapAngle + intraGapCount * effectiveGapAngle;
      if (requestedTotalGap > Math.PI) {
        const shrink = Math.PI / requestedTotalGap;
        effectiveGapAngle = normalizeZero(effectiveGapAngle * shrink);
        effectiveRoleGapAngle = normalizeZero(effectiveRoleGapAngle * shrink);
      }
      const totalGapAngle =
        roleGapCount * effectiveRoleGapAngle + intraGapCount * effectiveGapAngle;
      const availableAngle = TWO_PI - totalGapAngle;

      const allRows = [...subjectRows, ...queryRows];
      const sharedScale = radiansPerBpForRows(allRows, availableAngle);
      if (!Number.isFinite(sharedScale) || sharedScale <= 0) {
        return resourceLimit("Circular angular scale exceeds finite binary64 representation.");
      }

      queryRadiansPerBp = nQ > 0 ? normalizeZero(sharedScale) : 0;
      subjectRadiansPerBp = nS > 0 ? normalizeZero(sharedScale) : 0;

      const sharedTickStep =
        tickTargetCount > 0 ? niceTickStep(totalBpEstimate(allRows), tickTargetCount) : 0;

      let cursor = startAngle + (bothSides ? effectiveRoleGapAngle * 0.5 : effectiveGapAngle * 0.5);

      const placeSharedGroup = (side: GeometrySide, rows: readonly SequenceSummary[]): boolean => {
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i]!;
          const domain = row.displayDomain!;
          const spanAngle = (domain.end - domain.start) * sharedScale;
          const aStart = normalizeZero(cursor);
          const aEnd = normalizeZero(cursor + spanAngle);
          if (!Number.isFinite(aStart) || !Number.isFinite(aEnd)) {
            return false;
          }
          const arc: CircularArc = {
            side,
            sequence: row.sequence,
            label: row.label ?? null,
            domain,
            extentBasis: row.extentBasis as "full-length" | "data-extent",
            startAngle: aStart,
            endAngle: aEnd,
            padAngle: effectiveGapAngle,
            innerRadius,
            outerRadius,
            radiansPerBp: normalizeZero(sharedScale),
            subpixel: spanAngle * outerRadius < 1,
            labelAnchor: buildLabelAnchor(center, outerRadius, aStart, aEnd, width, height),
            ticks: buildArcTicks(center, outerRadius, domain, aStart, sharedScale, sharedTickStep),
          };
          arcs.push(arc);
          arcsBySide[side].set(row.sequence.sequenceId, arc);
          cursor = aEnd + (i < rows.length - 1 ? effectiveGapAngle : 0);
        }
        return true;
      };

      if (!placeSharedGroup("subject", subjectRows)) {
        return resourceLimit("Circular arc angles exceed finite binary64 representation.");
      }
      if (bothSides) {
        cursor += effectiveRoleGapAngle;
      }
      if (!placeSharedGroup("query", queryRows)) {
        return resourceLimit("Circular arc angles exceed finite binary64 representation.");
      }
    }
  }

  const chords: CircularChord[] = [];
  const { blocks } = state.data;
  for (let order = 0; order < blocks.length; order++) {
    const block = blocks[order]!;
    if (visibleSet !== null && !visibleSet.has(block.id)) continue;

    const qArc = arcsBySide.query.get(block.query.sequence.sequenceId);
    const sArc = arcsBySide.subject.get(block.subject.sequence.sequenceId);
    if (!qArc || !sArc) continue;

    const sa0 = normalizeZero(
      qArc.startAngle + (block.query.start - qArc.domain.start) * qArc.radiansPerBp,
    );
    const sa1 = normalizeZero(
      qArc.startAngle + (block.query.end - qArc.domain.start) * qArc.radiansPerBp,
    );
    const taMin = normalizeZero(
      sArc.startAngle + (block.subject.start - sArc.domain.start) * sArc.radiansPerBp,
    );
    const taMax = normalizeZero(
      sArc.startAngle + (block.subject.end - sArc.domain.start) * sArc.radiansPerBp,
    );

    if (
      !Number.isFinite(sa0) ||
      !Number.isFinite(sa1) ||
      !Number.isFinite(taMin) ||
      !Number.isFinite(taMax)
    ) {
      return resourceLimit("Circular chord angles exceed finite binary64 representation.");
    }

    const reverse = block.orientation === "reverse";
    const unknown = block.orientation === "unknown";
    const ta0 = reverse ? taMax : taMin;
    const ta1 = reverse ? taMin : taMax;

    const geom = buildCircularChordGeometry(center, chordRadius, sa0, sa1, ta0, ta1, reverse);
    const subpixel =
      Math.abs(sa1 - sa0) * chordRadius < 1 || Math.abs(taMax - taMin) * chordRadius < 1;

    chords.push({
      blockId: block.id,
      order,
      orientation: block.orientation,
      dashed: unknown,
      orientationLabel: unknown ? "orientation unknown" : null,
      source: {
        sequence: block.query.sequence,
        startAngle: sa0,
        endAngle: sa1,
        anticlockwise: false,
      },
      target: {
        sequence: block.subject.sequence,
        startAngle: ta0,
        endAngle: ta1,
        anticlockwise: reverse,
      },
      radius: chordRadius,
      twisted: geom.twisted,
      crossingPoint: geom.crossingPoint,
      commands: geom.commands,
      lobes: geom.lobes,
      bounds: geom.bounds,
      fillRule: "nonzero",
      opacity,
      subpixel,
      displayTreatment: subpixel ? "subpixel-outline" : "none",
    });
  }

  const emptyLabel =
    arcs.length === 0 ? "No available extents" : chords.length === 0 ? "No blocks" : null;

  return success<CircularGeometry>({
    ...base,
    status: "ready",
    reason: null,
    emptyLabel,
    innerRadius,
    outerRadius,
    chordRadius,
    effectiveGapAngle: normalizeZero(effectiveGapAngle),
    effectiveRoleGapAngle: normalizeZero(effectiveRoleGapAngle),
    queryRadiansPerBp: normalizeZero(queryRadiansPerBp),
    subjectRadiansPerBp: normalizeZero(subjectRadiansPerBp),
    arcs,
    chords,
  });
}
