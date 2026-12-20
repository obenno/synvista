// Typed interval, adjacency, and extent indexing derived from TS-row-optimized at ce43993 (MIT).
import { deepFreeze } from "./results.js";
import { sides, tupleKey, type SemanticIndexes } from "./semantics.js";
import type {
  BlockId,
  DatasetSummary,
  DeepReadonly,
  EndpointRelation,
  FeatureRef,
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

export interface PreparedIndex {
  readonly summary: DatasetSummary;
  hasBlock(blockId: string): boolean;
  lookupFeature(ref: FeatureRef): ReadonlyFeature | undefined;
  roleSequence(side: Side, sequence: SequenceRef): RoleSequenceInfo;
  queryRegion(
    query: Region,
    subject: Region,
    queryMode: RegionMode,
    subjectMode: RegionMode,
  ): RegionMatch;
  queryBlock(blockId: BlockId): BlockMatch | undefined;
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
  readonly observationsByPair: Adjacency;
  readonly membershipsByBlock: Adjacency;
  readonly membershipPairs: Uint32Array;
  readonly citedObservations: Adjacency;
  readonly featureLookup: ReadonlyMap<string, number>;
  readonly blockLookup: ReadonlyMap<string, number>;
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
    observationsByPair,
    membershipsByBlock,
    membershipPairs,
    citedObservations,
    featureLookup,
    blockLookup,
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

    lookupFeature(ref: FeatureRef): ReadonlyFeature | undefined {
      const ordinal = featureLookup.get(tupleKey(ref.annotationSetId, ref.featureId));
      return ordinal === undefined ? undefined : data.features[ordinal]!;
    },

    roleSequence(side: Side, sequence: SequenceRef): RoleSequenceInfo {
      if (sequence.assemblyId !== data.comparison[side].assemblyId) return { found: false };
      const indexed = roles[side].get(sequence.sequenceId);
      return indexed ? { found: true, length: indexed.length } : { found: false };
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
  const observationsByPair = groupOrdinals(data.anchorPairs.length, observationPairs);
  const membershipsByBlock = groupOrdinals(data.blocks.length, membershipBlocks);
  const citedObservations = indexCitations(data, references);

  // Only features and blocks reference maps are retained; sequences/pairs/observations are indexed above.
  return createPreparedIndex({
    data,
    summary,
    roles,
    featureStart,
    featureEnd,
    featureRank,
    pairFeatures,
    pairsByQuery,
    observationsByPair,
    membershipsByBlock,
    membershipPairs,
    citedObservations,
    featureLookup: references.features,
    blockLookup: references.blocks,
  });
}
