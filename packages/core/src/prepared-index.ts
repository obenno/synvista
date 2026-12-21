// Typed interval, adjacency, and extent indexing derived from TS-row-optimized at ce43993 (MIT).
import { deepFreeze } from "./results.js";
import { sides, tupleKey, type SemanticIndexes } from "./semantics.js";
import type {
  BlockId,
  DatasetSummary,
  DeepReadonly,
  EndpointRelation,
  FeatureRef,
  OneBestHitCounts,
  OneBestHitDirection,
  OneBestHitMissingScore,
  OneBestHitTies,
  ReadonlyBlock,
  ReadonlyDataset,
  ReadonlyFeature,
  Region,
  RegionMode,
  SequenceRef,
  SequenceSummary,
} from "./types.js";

export type Side = keyof ReadonlyDataset["comparison"];
export { sides };

type Adjacency = {
  readonly offsets: Uint32Array | Float64Array;
  readonly ordinals: Uint32Array;
};

type IndexedSequence = {
  readonly length: number | null;
  readonly ordinals: Uint32Array;
  readonly maxEnd: Float64Array;
};

export type RoleSequenceInfo =
  { readonly found: false } | { readonly found: true; readonly length: number | null };

export interface RegionMatch {
  readonly queryFeatures: readonly ReadonlyFeature[];
  readonly subjectFeatures: readonly ReadonlyFeature[];
  readonly pairs: ReadonlyDataset["anchorPairs"];
  readonly observations: ReadonlyDataset["observations"];
}

export interface BlockMatch {
  readonly block: ReadonlyDataset["blocks"][number];
  readonly memberships: ReadonlyDataset["memberships"];
  readonly pairs: ReadonlyDataset["anchorPairs"];
  readonly observations: ReadonlyDataset["observations"];
  readonly queryFeatures: readonly ReadonlyFeature[];
  readonly subjectFeatures: readonly ReadonlyFeature[];
  readonly relations: ReadonlyArray<{
    readonly pairId: string;
    readonly query: EndpointRelation;
    readonly subject: EndpointRelation;
  }>;
}

export interface OneBestHitIndexParams {
  readonly pairIds: readonly string[] | undefined;
  readonly scoreDefinitionId: string;
  readonly sourceId: string | null;
  readonly direction: OneBestHitDirection;
  readonly missingScore: OneBestHitMissingScore;
  readonly ties: OneBestHitTies;
}

export interface OneBestHitIndexResult {
  readonly retainedPairIds: readonly string[];
  readonly droppedPairIds: readonly string[];
  readonly counts: OneBestHitCounts;
}

export interface QueryRegionPairsMatch {
  readonly queryFeatures: readonly ReadonlyFeature[];
  readonly pairs: ReadonlyDataset["anchorPairs"];
  readonly pairQueryFeatures: readonly ReadonlyFeature[];
  readonly pairSubjectFeatures: readonly ReadonlyFeature[];
}

export interface DotplotPairQueryParams {
  readonly querySequenceIds: ReadonlySet<string>;
  readonly subjectSequenceIds: ReadonlySet<string>;
  readonly blockIds: ReadonlySet<string> | null;
  readonly inBlockOnly: boolean;
  readonly sourceId: string | null;
  readonly tag: string | null;
  readonly scoreDefinitionId: string | null;
  readonly higherScoreWins: boolean;
}

export interface DotplotPairCandidate {
  readonly pairId: string;
  readonly queryFeatureId: string;
  readonly subjectFeatureId: string;
  readonly querySequenceId: string;
  readonly subjectSequenceId: string;
  readonly queryMidpoint: number;
  readonly subjectMidpoint: number;
  readonly orientation: ReadonlyBlock["orientation"];
  readonly blockId: string | null;
  readonly score: number | null;
}

export interface PreparedIndex {
  readonly summary: DatasetSummary;
  hasBlock(blockId: string): boolean;
  hasSource(sourceId: string): boolean;
  hasPair(pairId: string): boolean;
  scoreDefinition(
    scoreDefinitionId: string,
  ): ReadonlyDataset["scoreDefinitions"][number] | undefined;
  lookupFeature(ref: FeatureRef): ReadonlyFeature | undefined;
  roleSequence(side: Side, sequence: SequenceRef): RoleSequenceInfo;
  querySideFeatures(side: Side, region: Region, mode: RegionMode): readonly ReadonlyFeature[];
  queryPairsFromQueryRegion(query: Region, mode: RegionMode): QueryRegionPairsMatch;
  queryRegion(
    query: Region,
    subject: Region,
    queryMode: RegionMode,
    subjectMode: RegionMode,
  ): RegionMatch;
  queryBlock(blockId: BlockId): BlockMatch | undefined;
  reduceOneBestHit(params: OneBestHitIndexParams): OneBestHitIndexResult;
  selectDotplotPairs(params: DotplotPairQueryParams): readonly DotplotPairCandidate[];
  selectSideFeatureStarts(side: Side, region: Region, mode: RegionMode): Float64Array;
  selectSidePairFeatureStarts(
    side: Side,
    region: Region,
    mode: RegionMode,
    filter?: {
      readonly pairedRegion?: Region | null;
      readonly pairedRegionMode?: RegionMode;
      readonly pairIds?: ReadonlySet<string> | null;
    },
  ): Float64Array;
}

/** Group canonical ordinals into contiguous slices, preserving order within each group. */
function groupOrdinals(rowCount: number, rowForOrdinal: Uint32Array): Adjacency {
  // Counts and prefix sums cannot exceed the length of the canonical row array.
  const offsets = new Uint32Array(rowCount + 1);
  for (const row of rowForOrdinal) offsets[row + 1] = offsets[row + 1]! + 1;
  for (let row = 0; row < rowCount; row++) offsets[row + 1] = offsets[row + 1]! + offsets[row]!;
  const ordinals = new Uint32Array(rowForOrdinal.length);
  const cursor = offsets.slice(0, rowCount);
  for (let ordinal = 0; ordinal < rowForOrdinal.length; ordinal++) {
    const row = rowForOrdinal[ordinal]!;
    ordinals[cursor[row]!] = ordinal;
    cursor[row] = cursor[row]! + 1;
  }
  return { offsets, ordinals };
}

function indexCitations(data: ReadonlyDataset, references: SemanticIndexes): Adjacency {
  // Citation counts are summed across blocks, not bounded by a single row array.
  // Use safe-integer offsets so large totals cannot wrap at 2^32.
  const offsets = new Float64Array(data.memberships.length + 1);
  data.memberships.forEach(({ observationIds }, row) => {
    offsets[row + 1] = offsets[row]! + observationIds.length;
  });
  const ordinals = new Uint32Array(offsets[data.memberships.length]!);
  data.memberships.forEach(({ observationIds }, row) => {
    let at = offsets[row]!;
    for (const id of observationIds) ordinals[at++] = references.observations.get(id)!;
  });
  return { offsets, ordinals };
}

function adjacent(index: Adjacency, row: number): Uint32Array {
  return index.ordinals.subarray(index.offsets[row]!, index.offsets[row + 1]!);
}

function collectCanonicalOrdinals(index: Adjacency, rows: Uint32Array): Uint32Array {
  const { offsets, ordinals: grouped } = index;
  let count = 0;
  for (const row of rows) count += offsets[row + 1]! - offsets[row]!;
  const ordinals = new Uint32Array(count);
  let at = 0;
  for (const row of rows)
    for (let i = offsets[row]!, end = offsets[row + 1]!; i < end; i++) ordinals[at++] = grouped[i]!;
  // Even when groups and all their slices are sorted, observations can interleave globally.
  return ordinals.sort();
}

function lowerBound(high: number, before: (position: number) => boolean): number {
  let low = 0;
  while (low < high) {
    // Bitwise arithmetic would truncate positions at large row counts.
    const mid = Math.floor((low + high) / 2);
    if (before(mid)) low = mid + 1;
    else high = mid;
  }
  return low;
}

// All rows come from the deeply frozen prepared snapshot. Only the new array needs freezing.
function rowsAt<T>(rows: readonly T[], ordinals: Uint32Array): readonly T[] {
  return Object.freeze(Array.from(ordinals, (ordinal) => rows[ordinal]!));
}

function blockRelation(feature: ReadonlyFeature, region: DeepReadonly<Region>): EndpointRelation {
  if (region.start <= feature.start && feature.end <= region.end) return "contained";
  return feature.start < region.end && region.start < feature.end ? "overlapping" : "outside";
}

type ExtentRow = {
  readonly sequence: SequenceRef;
  readonly label?: string;
  readonly length: number | null;
  readonly featureCount: number;
  readonly observedStart: number;
  readonly observedEnd: number;
  dataStart: number;
  dataEnd: number;
};

type RetainedIndexState = {
  readonly data: ReadonlyDataset;
  readonly summary: DatasetSummary;
  readonly roles: Readonly<Record<Side, ReadonlyMap<string, IndexedSequence>>>;
  readonly featureStart: Float64Array;
  readonly featureEnd: Float64Array;
  readonly featureRank: Readonly<Record<Side, Uint32Array>>;
  readonly pairFeatures: Readonly<Record<Side, Uint32Array>>;
  readonly pairsByQuery: Adjacency;
  readonly pairsBySubject: Adjacency;
  readonly observationsByPair: Adjacency;
  readonly membershipsByBlock: Adjacency;
  readonly membershipsByPair: Adjacency;
  readonly membershipBlocks: Uint32Array;
  readonly membershipPairs: Uint32Array;
  readonly citedObservations: Adjacency;
  readonly featureLookup: ReadonlyMap<string, number>;
  readonly blockLookup: ReadonlyMap<string, number>;
  readonly pairLookup: ReadonlyMap<string, number>;
  readonly sourceLookup: ReadonlyMap<string, number>;
  readonly scoreDefinitionLookup: ReadonlyMap<string, number>;
};

/** Separate scope from buildPreparedIndex so V8 never retains build-time Maps/arrays in closure context. */
function createPreparedIndex(state: RetainedIndexState): PreparedIndex {
  const {
    data,
    summary,
    roles,
    featureStart,
    featureEnd,
    featureRank,
    pairFeatures,
    pairsByQuery,
    pairsBySubject,
    observationsByPair,
    membershipsByBlock,
    membershipsByPair,
    membershipBlocks,
    membershipPairs,
    citedObservations,
    featureLookup,
    blockLookup,
    pairLookup,
    sourceLookup,
    scoreDefinitionLookup,
  } = state;

  function selectFeatureOrdinals(side: Side, region: Region, mode: RegionMode): Uint32Array {
    const { ordinals, maxEnd } = roles[side].get(region.sequence.sequenceId)!;
    const stop = lowerBound(ordinals.length, (at) => featureStart[ordinals[at]!]! < region.end);
    // For overlaps, a feature starting before the region can still reach into it.
    const start =
      mode === "contained"
        ? lowerBound(stop, (at) => featureStart[ordinals[at]!]! < region.start)
        : lowerBound(stop, (at) => maxEnd[at]! <= region.start);
    const hits: number[] = [];
    for (let at = start; at < stop; at++) {
      const ordinal = ordinals[at]!;
      const end = featureEnd[ordinal]!;
      if (mode === "contained" ? end <= region.end : end > region.start) hits.push(ordinal);
    }
    return Uint32Array.from(hits);
  }

  return {
    summary,

    hasBlock(blockId: string): boolean {
      return blockLookup.has(blockId);
    },

    hasSource(sourceId: string): boolean {
      return sourceLookup.has(sourceId);
    },

    hasPair(pairId: string): boolean {
      return pairLookup.has(pairId);
    },

    scoreDefinition(
      scoreDefinitionId: string,
    ): ReadonlyDataset["scoreDefinitions"][number] | undefined {
      const ordinal = scoreDefinitionLookup.get(scoreDefinitionId);
      return ordinal === undefined ? undefined : data.scoreDefinitions[ordinal]!;
    },

    lookupFeature(ref: FeatureRef): ReadonlyFeature | undefined {
      const ordinal = featureLookup.get(tupleKey(ref.annotationSetId, ref.featureId));
      return ordinal === undefined ? undefined : data.features[ordinal]!;
    },

    roleSequence(side: Side, sequence: SequenceRef): RoleSequenceInfo {
      if (sequence.assemblyId !== data.comparison[side].assemblyId) return { found: false };
      const indexed = roles[side].get(sequence.sequenceId);
      return indexed ? { found: true, length: indexed.length } : { found: false };
    },

    querySideFeatures(side: Side, region: Region, mode: RegionMode): readonly ReadonlyFeature[] {
      const ordinals = selectFeatureOrdinals(side, region, mode);
      return rowsAt(data.features, ordinals);
    },

    queryPairsFromQueryRegion(query: Region, mode: RegionMode): QueryRegionPairsMatch {
      const queryOrdinals = selectFeatureOrdinals("query", query, mode);
      const hits: number[] = [];
      if (queryOrdinals.length) {
        const { offsets, ordinals } = pairsByQuery;
        for (const feature of queryOrdinals) {
          const end = offsets[feature + 1]!;
          for (let i = offsets[feature]!; i < end; i++) {
            hits.push(ordinals[i]!);
          }
        }
      }
      const pairs = Uint32Array.from(hits).sort();
      const pairQueryFeatures = Object.freeze(
        Array.from(pairs, (pairOrdinal) => data.features[pairFeatures.query[pairOrdinal]!]!),
      );
      const pairSubjectFeatures = Object.freeze(
        Array.from(pairs, (pairOrdinal) => data.features[pairFeatures.subject[pairOrdinal]!]!),
      );
      return {
        queryFeatures: rowsAt(data.features, queryOrdinals),
        pairs: rowsAt(data.anchorPairs, pairs),
        pairQueryFeatures,
        pairSubjectFeatures,
      };
    },

    queryRegion(
      query: Region,
      subject: Region,
      queryMode: RegionMode,
      subjectMode: RegionMode,
    ): RegionMatch {
      const queryOrdinals = selectFeatureOrdinals("query", query, queryMode);
      const subjectOrdinals = selectFeatureOrdinals("subject", subject, subjectMode);
      const hits: number[] = [];
      if (queryOrdinals.length && subjectOrdinals.length) {
        const subjects = new Set(subjectOrdinals);
        const { offsets, ordinals } = pairsByQuery;
        for (const feature of queryOrdinals) {
          const end = offsets[feature + 1]!;
          for (let i = offsets[feature]!; i < end; i++) {
            const pair = ordinals[i]!;
            if (subjects.has(pairFeatures.subject[pair]!)) hits.push(pair);
          }
        }
      }
      const pairs = Uint32Array.from(hits).sort();
      const observations = collectCanonicalOrdinals(observationsByPair, pairs);
      return {
        queryFeatures: rowsAt(data.features, queryOrdinals),
        subjectFeatures: rowsAt(data.features, subjectOrdinals),
        pairs: rowsAt(data.anchorPairs, pairs),
        observations: rowsAt(data.observations, observations),
      };
    },

    queryBlock(blockId: BlockId): BlockMatch | undefined {
      const ordinal = blockLookup.get(blockId);
      if (ordinal === undefined) return undefined;

      const block = data.blocks[ordinal]!;
      const members = adjacent(membershipsByBlock, ordinal);
      const pairs = members.map((member) => membershipPairs[member]!).sort();
      // Each member has a unique pair in this block and a unique list of citations for that pair.
      const observations = collectCanonicalOrdinals(citedObservations, members);

      const endpoints = (side: Side) => {
        const unique = new Set<number>();
        for (const pair of pairs) unique.add(pairFeatures[side][pair]!);
        const rank = featureRank[side];
        return rowsAt(
          data.features,
          Uint32Array.from(unique).sort((a, b) => rank[a]! - rank[b]!),
        );
      };

      return {
        block,
        memberships: rowsAt(data.memberships, members),
        pairs: rowsAt(data.anchorPairs, pairs),
        observations: rowsAt(data.observations, observations),
        queryFeatures: endpoints("query"),
        subjectFeatures: endpoints("subject"),
        relations: Array.from(members, (member) => {
          const pair = membershipPairs[member]!;
          return {
            pairId: data.memberships[member]!.pairId,
            query: blockRelation(data.features[pairFeatures.query[pair]!]!, block.query),
            subject: blockRelation(data.features[pairFeatures.subject[pair]!]!, block.subject),
          };
        }),
      };
    },

    reduceOneBestHit(params: OneBestHitIndexParams): OneBestHitIndexResult {
      const { pairIds, scoreDefinitionId, sourceId, direction, missingScore, ties } = params;
      const totalPairs = data.anchorPairs.length;

      let pairOrdinals: Uint32Array;
      if (pairIds === undefined) {
        pairOrdinals = new Uint32Array(totalPairs);
        for (let i = 0; i < totalPairs; i++) pairOrdinals[i] = i;
      } else {
        pairOrdinals = new Uint32Array(pairIds.length);
        for (let i = 0; i < pairIds.length; i++) pairOrdinals[i] = pairLookup.get(pairIds[i]!)!;
        pairOrdinals.sort();
      }

      const inputPairs = pairOrdinals.length;
      if (inputPairs === 0) {
        return {
          retainedPairIds: [],
          droppedPairIds: [],
          counts: {
            inputPairs: 0,
            retainedPairs: 0,
            droppedPairs: 0,
            queryFeatures: 0,
            tiedQueries: 0,
            unscoredPairs: 0,
            excludedUnscoredPairs: 0,
          },
        };
      }

      const higherIsBetter = direction === "higher-is-better";
      const excludeUnscored = missingScore === "exclude";
      const keepAllTies = ties === "keep-all-ties";

      const groups = new Map<number, number[]>();
      const pairHasScore = new Uint8Array(inputPairs);
      const pairBestScore = new Float64Array(inputPairs);
      let unscoredPairs = 0;

      const { offsets: obsOffsets, ordinals: obsOrdinals } = observationsByPair;
      for (let pos = 0; pos < inputPairs; pos++) {
        const pairOrdinal = pairOrdinals[pos]!;
        const queryFeatureOrdinal = pairFeatures.query[pairOrdinal]!;
        let group = groups.get(queryFeatureOrdinal);
        if (group === undefined) {
          group = [];
          groups.set(queryFeatureOrdinal, group);
        }
        group.push(pos);

        let hasScore = false;
        let best = 0;
        for (let i = obsOffsets[pairOrdinal]!, end = obsOffsets[pairOrdinal + 1]!; i < end; i++) {
          const obs = data.observations[obsOrdinals[i]!]!;
          if (sourceId !== null && obs.sourceId !== sourceId) continue;
          for (const score of obs.scores) {
            if (score.definitionId !== scoreDefinitionId) continue;
            const value = score.numericValue;
            if (value === null || !Number.isFinite(value)) continue;
            if (!hasScore) {
              hasScore = true;
              best = value;
            } else if (higherIsBetter ? value > best : value < best) {
              best = value;
            }
          }
        }
        if (hasScore) {
          pairHasScore[pos] = 1;
          pairBestScore[pos] = best;
        } else {
          unscoredPairs++;
        }
      }

      const retainedMask = new Uint8Array(inputPairs);
      let tiedQueries = 0;
      let excludedUnscoredPairs = 0;

      for (const group of groups.values()) {
        let foundEligible = false;
        let winningHasScore = false;
        let winningScore = 0;
        let winnerCount = 0;
        let firstWinnerPos = -1;

        for (const pos of group) {
          const hasScore = pairHasScore[pos] === 1;
          if (!hasScore && excludeUnscored) {
            excludedUnscoredPairs++;
            continue;
          }
          if (!foundEligible) {
            foundEligible = true;
            winningHasScore = hasScore;
            winningScore = pairBestScore[pos]!;
            winnerCount = 1;
            firstWinnerPos = pos;
            continue;
          }
          if (winningHasScore) {
            if (!hasScore) continue;
            const score = pairBestScore[pos]!;
            if (higherIsBetter ? score > winningScore : score < winningScore) {
              winningScore = score;
              winnerCount = 1;
              firstWinnerPos = pos;
            } else if (score === winningScore) {
              winnerCount++;
            }
          } else if (hasScore) {
            winningHasScore = true;
            winningScore = pairBestScore[pos]!;
            winnerCount = 1;
            firstWinnerPos = pos;
          } else {
            winnerCount++;
          }
        }

        if (!foundEligible) continue;
        if (winnerCount > 1) tiedQueries++;

        if (!keepAllTies || winnerCount === 1) {
          retainedMask[firstWinnerPos] = 1;
        } else {
          for (const pos of group) {
            const hasScore = pairHasScore[pos] === 1;
            if (!hasScore && excludeUnscored) continue;
            if (winningHasScore ? hasScore && pairBestScore[pos]! === winningScore : !hasScore) {
              retainedMask[pos] = 1;
            }
          }
        }
      }

      const retainedPairIds: string[] = [];
      const droppedPairIds: string[] = [];
      for (let pos = 0; pos < inputPairs; pos++) {
        const id = data.anchorPairs[pairOrdinals[pos]!]!.id;
        if (retainedMask[pos] === 1) retainedPairIds.push(id);
        else droppedPairIds.push(id);
      }

      return {
        retainedPairIds,
        droppedPairIds,
        counts: {
          inputPairs,
          retainedPairs: retainedPairIds.length,
          droppedPairs: droppedPairIds.length,
          queryFeatures: groups.size,
          tiedQueries,
          unscoredPairs,
          excludedUnscoredPairs,
        },
      };
    },

    selectDotplotPairs(params: DotplotPairQueryParams): readonly DotplotPairCandidate[] {
      const {
        querySequenceIds,
        subjectSequenceIds,
        blockIds,
        inBlockOnly,
        sourceId,
        tag,
        scoreDefinitionId,
        higherScoreWins,
      } = params;
      const normalizeZero = (value: number): number => (value === 0 ? 0 : value);
      const out: DotplotPairCandidate[] = [];
      const pairCount = data.anchorPairs.length;
      const needObsFilter = sourceId !== null || tag !== null;

      for (let p = 0; p < pairCount; p++) {
        const qfOrd = pairFeatures.query[p]!;
        const sfOrd = pairFeatures.subject[p]!;
        const qFeat = data.features[qfOrd]!;
        const sFeat = data.features[sfOrd]!;
        if (
          !querySequenceIds.has(qFeat.sequence.sequenceId) ||
          !subjectSequenceIds.has(sFeat.sequence.sequenceId)
        ) {
          continue;
        }

        // Block filter + orientation resolution
        const mStart = membershipsByPair.offsets[p]!;
        const mEnd = membershipsByPair.offsets[p + 1]!;
        let matchedBlock = false;
        let primaryBlockId: string | null = null;
        let resolvedOrientation: ReadonlyBlock["orientation"] | null = null;
        let mixedOrientation = false;

        for (let mi = mStart; mi < mEnd; mi++) {
          const memOrd = membershipsByPair.ordinals[mi]!;
          const blkOrd = membershipBlocks[memOrd]!;
          const blk = data.blocks[blkOrd]!;
          if (blockIds !== null && !blockIds.has(blk.id)) continue;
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

        if ((blockIds !== null || inBlockOnly) && !matchedBlock) continue;

        // Source / tag filter + optional score extraction
        const oStart = observationsByPair.offsets[p]!;
        const oEnd = observationsByPair.offsets[p + 1]!;
        let matchedObs = !needObsFilter;
        let hasScore = false;
        let bestScore = 0;

        if (needObsFilter || scoreDefinitionId !== null) {
          for (let oi = oStart; oi < oEnd; oi++) {
            const obs = data.observations[observationsByPair.ordinals[oi]!]!;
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

        const qStart = featureStart[qfOrd]!;
        const qEnd = featureEnd[qfOrd]!;
        const sStart = featureStart[sfOrd]!;
        const sEnd = featureEnd[sfOrd]!;
        out.push({
          pairId: data.anchorPairs[p]!.id,
          queryFeatureId: qFeat.id,
          subjectFeatureId: sFeat.id,
          querySequenceId: qFeat.sequence.sequenceId,
          subjectSequenceId: sFeat.sequence.sequenceId,
          queryMidpoint: normalizeZero(qStart + 0.5 * (qEnd - qStart)),
          subjectMidpoint: normalizeZero(sStart + 0.5 * (sEnd - sStart)),
          orientation: resolvedOrientation ?? "unknown",
          blockId: primaryBlockId,
          score: hasScore ? normalizeZero(bestScore) : null,
        });
      }

      return out;
    },

    selectSideFeatureStarts(side: Side, region: Region, mode: RegionMode): Float64Array {
      const ordinals = selectFeatureOrdinals(side, region, mode);
      const starts = new Float64Array(ordinals.length);
      for (let i = 0; i < ordinals.length; i++) {
        starts[i] = featureStart[ordinals[i]!]!;
      }
      return starts;
    },

    selectSidePairFeatureStarts(
      side: Side,
      region: Region,
      mode: RegionMode,
      filter?: {
        readonly pairedRegion?: Region | null;
        readonly pairedRegionMode?: RegionMode;
        readonly pairIds?: ReadonlySet<string> | null;
      },
    ): Float64Array {
      const sideOrdinals = selectFeatureOrdinals(side, region, mode);
      if (sideOrdinals.length === 0) return new Float64Array(0);

      const otherSide: Side = side === "query" ? "subject" : "query";
      let pairedSet: Set<number> | null = null;
      if (filter?.pairedRegion !== undefined && filter.pairedRegion !== null) {
        const pairedOrdinals = selectFeatureOrdinals(
          otherSide,
          filter.pairedRegion,
          filter.pairedRegionMode ?? mode,
        );
        if (pairedOrdinals.length === 0) return new Float64Array(0);
        pairedSet = new Set(pairedOrdinals);
      }

      const allowedPairIds = filter?.pairIds ?? null;
      const bySide = side === "query" ? pairsByQuery : pairsBySubject;
      const otherPairFeatures = pairFeatures[otherSide];
      const { offsets, ordinals } = bySide;
      const starts: number[] = [];

      for (const featOrdinal of sideOrdinals) {
        const startPos = featureStart[featOrdinal]!;
        const end = offsets[featOrdinal + 1]!;
        for (let i = offsets[featOrdinal]!; i < end; i++) {
          const pairOrdinal = ordinals[i]!;
          if (pairedSet !== null && !pairedSet.has(otherPairFeatures[pairOrdinal]!)) continue;
          if (allowedPairIds !== null && !allowedPairIds.has(data.anchorPairs[pairOrdinal]!.id)) {
            continue;
          }
          starts.push(startPos);
        }
      }
      return Float64Array.from(starts);
    },
  };
}

export function buildPreparedIndex(
  data: ReadonlyDataset,
  references: SemanticIndexes,
): PreparedIndex {
  // Row ordinals fit in Uint32Array; genomic coordinates can use all 53 safe bits.
  const featureStart = new Float64Array(data.features.length);
  const featureEnd = new Float64Array(data.features.length);
  data.features.forEach(({ start, end }, ordinal) => {
    featureStart[ordinal] = start;
    featureEnd[ordinal] = end;
  });

  const featureRank = {
    query: new Uint32Array(data.features.length),
    subject: new Uint32Array(data.features.length),
  };

  function buildRole(side: Side): {
    readonly intervals: ReadonlyMap<string, IndexedSequence>;
    readonly extents: Map<string, ExtentRow>;
  } {
    const role = data.comparison[side];
    const groups = new Map(role.sequenceIds.map((id) => [id, [] as number[]]));
    data.features.forEach((feature, ordinal) => {
      if (feature.annotationSetId === role.annotationSetId)
        groups.get(feature.sequence.sequenceId)!.push(ordinal);
    });
    const intervals = new Map<string, IndexedSequence>();
    const extents = new Map<string, ExtentRow>();
    let rank = 0;
    for (const [sequenceId, group] of groups) {
      const sequence =
        data.sequences[references.sequences.get(tupleKey(role.assemblyId, sequenceId))!]!;
      group.sort((a, b) => {
        const byBounds = featureStart[a]! - featureStart[b]! || featureEnd[a]! - featureEnd[b]!;
        if (byBounds) return byBounds;
        const x = data.features[a]!.id;
        const y = data.features[b]!.id;
        return x < y ? -1 : x > y ? 1 : 0;
      });
      const maxEnd = new Float64Array(group.length);
      let first = Infinity;
      let last = -Infinity;
      group.forEach((ordinal, position) => {
        first = Math.min(first, featureStart[ordinal]!);
        last = Math.max(last, featureEnd[ordinal]!);
        maxEnd[position] = last;
        featureRank[side][ordinal] = rank++;
      });
      intervals.set(sequenceId, {
        length: sequence.length,
        ordinals: Uint32Array.from(group),
        maxEnd,
      });
      extents.set(sequenceId, {
        sequence: { assemblyId: role.assemblyId, sequenceId },
        ...(sequence.label !== undefined ? { label: sequence.label } : {}),
        length: sequence.length,
        featureCount: group.length,
        observedStart: first,
        observedEnd: last,
        dataStart: first,
        dataEnd: last,
      });
    }
    return { intervals, extents };
  }

  const queryRole = buildRole("query");
  const subjectRole = buildRole("subject");
  const roles: Readonly<Record<Side, ReadonlyMap<string, IndexedSequence>>> = {
    query: queryRole.intervals,
    subject: subjectRole.intervals,
  };
  const extentRows: Readonly<Record<Side, Map<string, ExtentRow>>> = {
    query: queryRole.extents,
    subject: subjectRole.extents,
  };

  const orientationCounts = { forward: 0, reverse: 0, unknown: 0 };
  const coverageCounts = { complete: 0, partial: 0, unavailable: 0 };
  for (const block of data.blocks) {
    orientationCounts[block.orientation]++;
    coverageCounts[block.membershipCoverage]++;
    for (const side of sides) {
      const region = block[side];
      const row = extentRows[side].get(region.sequence.sequenceId)!;
      row.dataStart = Math.min(row.dataStart, region.start);
      row.dataEnd = Math.max(row.dataEnd, region.end);
    }
  }

  const finishRoleSummary = (side: Side): SequenceSummary[] =>
    Array.from(extentRows[side].values(), (row) => {
      const observedExtent =
        row.observedStart === Infinity ? null : { start: row.observedStart, end: row.observedEnd };
      const dataExtent =
        row.dataStart === Infinity ? null : { start: row.dataStart, end: row.dataEnd };
      return {
        sequence: row.sequence,
        ...(row.label !== undefined ? { label: row.label } : {}),
        length: row.length,
        featureCount: row.featureCount,
        observedExtent,
        dataExtent,
        displayDomain: row.length === null ? dataExtent : { start: 0, end: row.length },
        extentBasis:
          row.length !== null ? "full-length" : dataExtent === null ? "unavailable" : "data-extent",
      };
    });

  const summary: DatasetSummary = deepFreeze({
    datasetId: data.datasetId,
    revision: data.revision,
    counts: {
      features: data.features.length,
      pairs: data.anchorPairs.length,
      observations: data.observations.length,
      blocks: data.blocks.length,
      memberships: data.memberships.length,
    },
    orientationCounts,
    coverageCounts,
    query: finishRoleSummary("query"),
    subject: finishRoleSummary("subject"),
  });

  const pairFeatures = {
    query: new Uint32Array(data.anchorPairs.length),
    subject: new Uint32Array(data.anchorPairs.length),
  };
  data.anchorPairs.forEach((pair, ordinal) => {
    for (const side of sides) {
      const ref = pair[side];
      pairFeatures[side][ordinal] = references.features.get(
        tupleKey(ref.annotationSetId, ref.featureId),
      )!;
    }
  });
  const observationPairs = new Uint32Array(data.observations.length);
  data.observations.forEach(({ pairId }, ordinal) => {
    observationPairs[ordinal] = references.pairs.get(pairId)!;
  });
  const membershipBlocks = new Uint32Array(data.memberships.length);
  const membershipPairs = new Uint32Array(data.memberships.length);
  data.memberships.forEach(({ blockId, pairId }, ordinal) => {
    membershipBlocks[ordinal] = references.blocks.get(blockId)!;
    membershipPairs[ordinal] = references.pairs.get(pairId)!;
  });

  const pairsByQuery = groupOrdinals(data.features.length, pairFeatures.query);
  const pairsBySubject = groupOrdinals(data.features.length, pairFeatures.subject);
  const observationsByPair = groupOrdinals(data.anchorPairs.length, observationPairs);
  const membershipsByBlock = groupOrdinals(data.blocks.length, membershipBlocks);
  const membershipsByPair = groupOrdinals(data.anchorPairs.length, membershipPairs);
  const citedObservations = indexCitations(data, references);

  // Retain lookup maps required for O(1) runtime resolution (features, blocks, pairs, sources, scoreDefinitions);
  // sequence/observation/membership CSR indices are materialized into typed arrays above.
  return createPreparedIndex({
    data,
    summary,
    roles,
    featureStart,
    featureEnd,
    featureRank,
    pairFeatures,
    pairsByQuery,
    pairsBySubject,
    observationsByPair,
    membershipsByBlock,
    membershipsByPair,
    membershipBlocks,
    membershipPairs,
    citedObservations,
    featureLookup: references.features,
    blockLookup: references.blocks,
    pairLookup: references.pairs,
    sourceLookup: references.sources,
    scoreDefinitionLookup: references.scoreDefinitions,
  });
}
