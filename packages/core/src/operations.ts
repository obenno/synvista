// Row operations derived from SynVista's frozen TS-row-optimized backend at ce43993 (MIT).
import { parseOperationInput } from "./ingress.js";
import { checkPreparedOperation, requirePreparedState, type PreparedDataset } from "./prepare.js";
import { sides } from "./prepared-index.js";
import { diagnostic, failure, operationError, success } from "./results.js";
import type {
  BlockId,
  BlockSelection,
  DatasetSummary,
  Diagnostic,
  FeatureRef,
  OneBestHitDirection,
  OneBestHitReduction,
  OneBestHitRequest,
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
    ? operationError(
        "unresolved-reference",
        ["featureId"],
        "Feature does not exist. Check annotationSetId and featureId together in this dataset.",
      )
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
  if (!match)
    return operationError(
      "unresolved-reference",
      ["blockId"],
      "Block does not exist. Choose a blockId from this dataset's block list.",
    );

  return success({
    datasetId: handle.datasetId,
    revision: handle.revision,
    membershipCoverage: match.block.membershipCoverage,
    ...match,
  });
}

export function reduceOneBestHit(
  handle: PreparedDataset,
  request: OneBestHitRequest,
): Result<OneBestHitReduction> {
  const { index } = requirePreparedState(handle);
  const parsed = parseOperationInput(request, "OneBestHitRequest");
  if (!parsed.ok) return parsed;
  const value = parsed.value;

  const errors: Diagnostic[] = [];
  const scoreDef = index.scoreDefinition(value.scoreDefinitionId);
  if (!scoreDef) {
    errors.push(
      diagnostic("unresolved-reference", ["scoreDefinitionId"], "Score definition does not exist."),
    );
  }

  let direction: OneBestHitDirection | undefined = value.direction;
  if (direction === undefined && scoreDef) {
    if (scoreDef.direction === "higher") direction = "higher-is-better";
    else if (scoreDef.direction === "lower") direction = "lower-is-better";
    else {
      errors.push(
        diagnostic(
          "invalid-score",
          ["direction"],
          "Score definition has unspecified direction; explicit direction is required.",
        ),
      );
    }
  }

  if (value.sourceId !== undefined && !index.hasSource(value.sourceId)) {
    errors.push(
      diagnostic("unresolved-reference", ["sourceId"], "Source artifact does not exist."),
    );
  }

  if (value.pairIds !== undefined) {
    const seen = new Set<string>();
    for (let i = 0; i < value.pairIds.length; i++) {
      const pairId = value.pairIds[i]!;
      if (seen.has(pairId)) {
        errors.push(diagnostic("duplicate-id", ["pairIds", i], "Duplicate anchor pair ID."));
      } else {
        seen.add(pairId);
        if (!index.hasPair(pairId)) {
          errors.push(
            diagnostic("unresolved-reference", ["pairIds", i], "Anchor pair does not exist."),
          );
        }
      }
    }
  }

  if (errors.length || direction === undefined) return failure(errors);

  const sourceId = value.sourceId ?? null;
  const missingScore = value.missingScore ?? "rank-last";
  const ties = value.ties ?? "canonical-first";
  const reduced = index.reduceOneBestHit({
    pairIds: value.pairIds,
    scoreDefinitionId: value.scoreDefinitionId,
    sourceId,
    direction,
    missingScore,
    ties,
  });

  return success({
    datasetId: handle.datasetId,
    revision: handle.revision,
    scoreDefinitionId: value.scoreDefinitionId,
    sourceId,
    direction,
    missingScore,
    ties,
    ...reduced,
  });
}
