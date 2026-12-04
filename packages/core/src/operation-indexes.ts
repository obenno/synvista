// Typed interval and adjacency backing derived from TS-row-optimized at ce43993 (MIT).
import { tupleKey, type SemanticIndexes } from "./semantics.js";
import type { ReadonlyDataset } from "./types.js";

export type Side = keyof ReadonlyDataset["comparison"];
export const sides = ["query", "subject"] as const;

type Adjacency = {
  readonly offsets: Uint32Array | Float64Array;
  readonly ordinals: Uint32Array;
};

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

export function adjacent(index: Adjacency, row: number): Uint32Array {
  return index.ordinals.subarray(index.offsets[row]!, index.offsets[row + 1]!);
}

export function collectCanonicalOrdinals(index: Adjacency, rows: Uint32Array): Uint32Array {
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

type IndexedSequence = {
  readonly length: number | null;
  readonly ordinals: Uint32Array;
  readonly maxEnd: Float64Array;
  readonly minStart: number;
};

export type OperationIndexes = {
  readonly roles: Readonly<Record<Side, ReadonlyMap<string, IndexedSequence>>>;
  readonly featureStart: Float64Array;
  readonly featureEnd: Float64Array;
  readonly pairFeatures: Readonly<Record<Side, Uint32Array>>;
  readonly featureRank: Readonly<Record<Side, Uint32Array>>;
  readonly pairsByQuery: Adjacency;
  readonly observationsByPair: Adjacency;
  readonly membershipsByBlock: Adjacency;
  readonly membershipPairs: Uint32Array;
  readonly citedObservations: Adjacency;
};

export function buildOperationIndexes(
  data: ReadonlyDataset,
  references: SemanticIndexes,
): OperationIndexes {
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

  function intervalsFor(side: Side): ReadonlyMap<string, IndexedSequence> {
    const role = data.comparison[side];
    const groups = new Map(role.sequenceIds.map((id) => [id, [] as number[]]));
    data.features.forEach((feature, ordinal) => {
      if (feature.annotationSetId === role.annotationSetId)
        groups.get(feature.sequence.sequenceId)!.push(ordinal);
    });
    const intervals = new Map<string, IndexedSequence>();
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
        minStart: first,
      });
    }
    return intervals;
  }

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
  return {
    roles: { query: intervalsFor("query"), subject: intervalsFor("subject") },
    featureStart,
    featureEnd,
    pairFeatures,
    featureRank,
    pairsByQuery: groupOrdinals(data.features.length, pairFeatures.query),
    observationsByPair: groupOrdinals(data.anchorPairs.length, observationPairs),
    membershipsByBlock: groupOrdinals(data.blocks.length, membershipBlocks),
    membershipPairs,
    citedObservations: indexCitations(data, references),
  };
}
