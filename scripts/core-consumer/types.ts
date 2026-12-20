import {
  layoutParallel,
  listBlocks,
  lookupFeature,
  prepareDataset,
  reduceOneBestHit,
  selectBlock,
  selectRegions,
  summarizeDataset,
  validateDataset,
  type BlockSelection,
  type DatasetReference,
  type DatasetSummary,
  type Diagnostic,
  type FeatureRef,
  type LayoutOptions,
  type OneBestHitCounts,
  type OneBestHitReduction,
  type OneBestHitRequest,
  type OperationFailure,
  type ParallelGeometry,
  type PreparedDataset,
  type ReadonlyBlock,
  type ReadonlyDataset,
  type ReadonlyFeature,
  type RegionRequest,
  type RegionSelection,
  type SyntenyDataset,
  type ValidationResult,
  type ValidationSuccess,
} from "@synvista/core";
// @ts-expect-error implementation modules are not exported
import { buildPreparedIndex } from "@synvista/core/dist/prepared-index.js";

export function consumer(
  input: SyntenyDataset,
  ref: FeatureRef,
  blockId: string,
  request: RegionRequest,
) {
  const omittedLabel: SyntenyDataset["assemblies"][number] = { id: "asm", accession: null };
  const defaultModes: RegionRequest = { query: request.query, subject: request.subject };
  const defaultLayout: LayoutOptions = { width: 400, height: 300 };
  const defaultReduction: OneBestHitRequest = { scoreDefinitionId: "score" };
  // @ts-expect-error an absent label is omitted, not present with undefined
  const undefinedLabel: SyntenyDataset["assemblies"][number] = {
    ...omittedLabel,
    label: undefined,
  };
  // @ts-expect-error an absent mode is omitted, not present with undefined
  const undefinedMode: RegionRequest = { ...defaultModes, queryMode: undefined };
  // @ts-expect-error an absent layout option is omitted, not present with undefined
  const undefinedGap: LayoutOptions = { ...defaultLayout, gap: undefined };
  // @ts-expect-error an absent reduction option is omitted, not present with undefined
  const undefinedSource: OneBestHitRequest = { ...defaultReduction, sourceId: undefined };
  const checked: ValidationResult = validateDataset(input);
  const diagnostics: readonly Diagnostic[] = checked.diagnostics;
  // @ts-expect-error the public result has immutable diagnostics
  checked.diagnostics.length = 0;
  if (checked.ok) {
    const success: ValidationSuccess = checked;
    const snapshot: ReadonlyDataset = success.value;
    // @ts-expect-error a successful validation exposes the readonly snapshot
    success.value.features.pop();
    const prepared = prepareDataset(snapshot);
    // @ts-expect-error detached nested arrays are readonly
    snapshot.comparison.query.sequenceIds.push("different");
    // @ts-expect-error coordinates in owned rows are readonly
    snapshot.features[0]!.start = 1;
    // @ts-expect-error recursive options are readonly
    snapshot.provenance.transformations[0]!.options.changed = true;
    if (prepared.ok) {
      const handle: PreparedDataset = prepared.value;
      const revision: DatasetReference = handle;
      // @ts-expect-error metadata alone cannot satisfy the opaque handle
      const forged: PreparedDataset = { datasetId: "d", revision: "r", fingerprint: "d" };
      // @ts-expect-error prepared handles do not expose private indexes
      handle.indexes;
      // @ts-expect-error fingerprint cannot be reassigned
      handle.fingerprint = "changed";

      const summary: DatasetSummary = summarizeDataset(handle);
      const seqLabel: string | undefined = summary.query[0]!.label;
      // @ts-expect-error the summary is direct, not a Result
      summary.ok;
      // @ts-expect-error domains in the generated summary are readonly
      summary.query[0]!.displayDomain!.end = 1;
      const blocks: readonly ReadonlyBlock[] = listBlocks(handle);
      // @ts-expect-error listed blocks are readonly
      blocks.push(blocks[0]!);
      // @ts-expect-error listed block fields are readonly
      blocks[0]!.id = "changed";
      const feature = lookupFeature(handle, ref);
      const block = selectBlock(handle, blockId);
      const regions = selectRegions(handle, request);
      const layout = layoutParallel(handle, defaultLayout);
      const reduction = reduceOneBestHit(handle, defaultReduction);
      if (feature.ok && block.ok && regions.ok && layout.ok && reduction.ok) {
        const found: ReadonlyFeature = feature.value;
        const selectedBlock: BlockSelection = block.value;
        const selectedRegions: RegionSelection = regions.value;
        const geometry: ParallelGeometry = layout.value;
        const reduced: OneBestHitReduction = reduction.value;
        const counts: OneBestHitCounts = reduced.counts;
        // @ts-expect-error attached evidence keeps the readonly boundary
        selectedBlock.memberships[0]!.observationIds.push("other");
        // @ts-expect-error selected features are readonly
        selectedRegions.queryFeatures[0]!.sequence.sequenceId = "changed";
        // @ts-expect-error computed geometry tracks and commands are readonly
        geometry.tracks[0]!.x = 0;
        // @ts-expect-error computed ribbon path commands are readonly
        geometry.ribbons[0]!.commands.push({ type: "Z" });
        // @ts-expect-error reduction results and counts are readonly
        reduced.retainedPairIds.push("other");
        // @ts-expect-error reduction counts are readonly
        counts.inputPairs = 0;
        return {
          revision,
          diagnostics,
          found,
          selectedBlock,
          selectedRegions,
          geometry,
          reduced,
          summary,
          seqLabel,
          blocks,
        };
      }
      return { revision, diagnostics, forged, summary, undefinedGap, undefinedSource };
    }
  } else {
    const failure: OperationFailure = checked;
    // @ts-expect-error structured failures do not return a value
    failure.value;
  }
  // @ts-expect-error no DOM ambient type graph
  document;
  // @ts-expect-error no Node ambient type graph
  process;
  // @ts-expect-error no host encoder ambient type graph
  TextEncoder;
  return { diagnostics };
}
