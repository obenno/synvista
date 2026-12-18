// Row operations derived from SynVista's frozen TS-row-optimized backend at ce43993 (MIT).
import { checkPreparedOperation, requirePreparedState, type PreparedDataset } from "./prepare.js";
import { sides } from "./prepared-index.js";
import { operationError, success } from "./results.js";
import type {
  BlockId,
  BlockSelection,
  DatasetSummary,
  FeatureRef,
  ReadonlyBlock,
  ReadonlyFeature,
  RegionRequest,
  RegionSelection,
  Result,
} from "./types.js";

export function summarizeDataset(handle: PreparedDataset): DatasetSummary {
  return requirePreparedState(handle).index.summary;
}

export function listBlocks(handle: PreparedDataset): readonly ReadonlyBlock[] {
  return requirePreparedState(handle).data.blocks;
}

export function lookupFeature(handle: PreparedDataset, ref: FeatureRef): Result<ReadonlyFeature> {
  const checked = checkPreparedOperation(handle, ref, "FeatureRef");
  if (!checked.ok) return checked;
  const feature = checked.state.index.lookupFeature(checked.value);
  return feature === undefined
    ? operationError("unresolved-reference", ["featureId"], "Feature does not exist.")
    : success(feature);
}

export function selectRegions(
  handle: PreparedDataset,
  request: RegionRequest,
): Result<RegionSelection> {
  const checked = checkPreparedOperation(handle, request, "RegionRequest");
  if (!checked.ok) return checked;
  const {
    state: { index },
    value,
  } = checked;

  for (const side of sides) {
    const { sequence, start, end } = value[side];
    if (start >= end)
      return operationError("invalid-interval", [side, "end"], "Region requires positive length.");
    const seqInfo = index.roleSequence(side, sequence);
    if (!seqInfo.found)
      return operationError(
        "role-mismatch",
        [side, "sequence"],
        "Region sequence is absent from the role.",
      );
    if (seqInfo.length !== null && end > seqInfo.length)
      return operationError(
        "out-of-bounds",
        [side, "end"],
        "Region exceeds known sequence length.",
      );
  }

  const queryMode = value.queryMode ?? "contained";
  const subjectMode = value.subjectMode ?? "contained";
  const match = index.queryRegion(value.query, value.subject, queryMode, subjectMode);

  return success({
    datasetId: handle.datasetId,
    revision: handle.revision,
    queryMode,
    subjectMode,
    ...match,
  });
}

export function selectBlock(handle: PreparedDataset, blockId: BlockId): Result<BlockSelection> {
  const checked = checkPreparedOperation(handle, blockId, "BlockId");
  if (!checked.ok) return checked;
  const match = checked.state.index.queryBlock(checked.value);
  if (!match) return operationError("unresolved-reference", ["blockId"], "Block does not exist.");

  return success({
    datasetId: handle.datasetId,
    revision: handle.revision,
    membershipCoverage: match.block.membershipCoverage,
    ...match,
  });
}
