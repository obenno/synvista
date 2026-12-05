// Row operations derived from SynVista's frozen TS-row-optimized backend at ce43993 (MIT).
import { checkPreparedOperation, handleMessage, operationError } from "./operation-args.js";
import {
  adjacent,
  collectCanonicalOrdinals,
  sides,
  type OperationIndexes,
  type Side,
} from "./operation-indexes.js";
import { success } from "./ownership.js";
import { getPreparedState, type PreparedDataset } from "./prepare.js";
import { tupleKey } from "./semantics.js";
import type {
  BlockId,
  BlockSelection,
  DatasetSummary,
  DeepReadonly,
  EndpointRelation,
  FeatureRef,
  ReadonlyFeature,
  Region,
  RegionMode,
  RegionRequest,
  RegionSelection,
  Result,
} from "./types.js";

export function summarizeDataset(handle: PreparedDataset): DatasetSummary {
  const state = getPreparedState(handle);
  if (!state) throw new TypeError(handleMessage);
  return state.summary;
}

export function lookupFeature(handle: PreparedDataset, ref: FeatureRef): Result<ReadonlyFeature> {
  const checked = checkPreparedOperation(handle, ref, "FeatureRef");
  if (!checked.ok) return checked;
  const { state, value } = checked;
  const ordinal = state.references.features.get(tupleKey(value.annotationSetId, value.featureId));
  return ordinal === undefined
    ? operationError("unresolved-reference", ["featureId"], "Feature does not exist.")
    : success(state.data.features[ordinal]!);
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

function selectFeatures(
  index: OperationIndexes,
  side: Side,
  region: Region,
  mode: RegionMode,
): Uint32Array {
  const { ordinals, maxEnd } = index.roles[side].get(region.sequence.sequenceId)!;
  const { featureStart, featureEnd } = index;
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

// All rows come from the deeply frozen prepared snapshot. Only the new array needs freezing.
function rowsAt<T>(rows: readonly T[], ordinals: Uint32Array): readonly T[] {
  return Object.freeze(Array.from(ordinals, (ordinal) => rows[ordinal]!));
}

export function selectRegions(
  handle: PreparedDataset,
  request: RegionRequest,
): Result<RegionSelection> {
  const checked = checkPreparedOperation(handle, request, "RegionRequest");
  if (!checked.ok) return checked;
  const { state, value } = checked;
  const { data, operations } = state;
  for (const side of sides) {
    const { sequence, start, end } = value[side];
    if (start >= end)
      return operationError("invalid-interval", [side, "end"], "Region requires positive length.");
    const index = operations.roles[side].get(sequence.sequenceId);
    if (!index || sequence.assemblyId !== data.comparison[side].assemblyId)
      return operationError(
        "role-mismatch",
        [side, "sequence"],
        "Region sequence is absent from the role.",
      );
    if (index.length !== null && end > index.length)
      return operationError(
        "out-of-bounds",
        [side, "end"],
        "Region exceeds known sequence length.",
      );
  }

  const queryMode = value.queryMode ?? "contained";
  const subjectMode = value.subjectMode ?? "contained";
  const query = selectFeatures(operations, "query", value.query, queryMode);
  const subject = selectFeatures(operations, "subject", value.subject, subjectMode);
  const hits: number[] = [];
  if (query.length && subject.length) {
    const subjects = new Set(subject);
    const { offsets, ordinals } = operations.pairsByQuery;
    for (const feature of query) {
      const end = offsets[feature + 1]!;
      for (let i = offsets[feature]!; i < end; i++) {
        const pair = ordinals[i]!;
        if (subjects.has(operations.pairFeatures.subject[pair]!)) hits.push(pair);
      }
    }
  }
  const pairs = Uint32Array.from(hits).sort();
  const observations = collectCanonicalOrdinals(operations.observationsByPair, pairs);

  return success({
    datasetId: handle.datasetId,
    revision: handle.revision,
    queryMode,
    subjectMode,
    queryFeatures: rowsAt(data.features, query),
    subjectFeatures: rowsAt(data.features, subject),
    pairs: rowsAt(data.anchorPairs, pairs),
    observations: rowsAt(data.observations, observations),
  });
}

function blockRelation(feature: ReadonlyFeature, region: DeepReadonly<Region>): EndpointRelation {
  if (region.start <= feature.start && feature.end <= region.end) return "contained";
  return feature.start < region.end && region.start < feature.end ? "overlapping" : "outside";
}

export function selectBlock(handle: PreparedDataset, blockId: BlockId): Result<BlockSelection> {
  const checked = checkPreparedOperation(handle, blockId, "BlockId");
  if (!checked.ok) return checked;
  const { state, value } = checked;
  const ordinal = state.references.blocks.get(value);
  if (ordinal === undefined)
    return operationError("unresolved-reference", ["blockId"], "Block does not exist.");

  const { data, operations } = state;
  const { membershipsByBlock, membershipPairs, citedObservations, pairFeatures, featureRank } =
    operations;
  const block = data.blocks[ordinal]!;
  const members = adjacent(membershipsByBlock, ordinal);
  const pairs = members.map((member) => membershipPairs[member]!).sort();
  // Each member has a unique pair in this block and a unique list of citations for that pair.
  const observations = collectCanonicalOrdinals(citedObservations, members);
  function endpoints(side: Side) {
    const unique = new Set<number>();
    for (const pair of pairs) unique.add(pairFeatures[side][pair]!);
    const rank = featureRank[side];
    return rowsAt(
      data.features,
      Uint32Array.from(unique).sort((a, b) => rank[a]! - rank[b]!),
    );
  }

  return success({
    datasetId: handle.datasetId,
    revision: handle.revision,
    block,
    membershipCoverage: block.membershipCoverage,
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
  });
}
