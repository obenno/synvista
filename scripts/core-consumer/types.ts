import {
  lookupFeature,
  prepareDataset,
  selectBlock,
  selectRegions,
  summarizeDataset,
  validateDataset,
  type BlockSelection,
  type DatasetReference,
  type DatasetSummary,
  type Diagnostic,
  type FeatureRef,
  type PreparedDataset,
  type ReadonlyDataset,
  type ReadonlyFeature,
  type RegionRequest,
  type RegionSelection,
  type SyntenyDataset,
} from "@synvista/core";
// @ts-expect-error implementation modules are not exported
import { buildOperationIndexes } from "@synvista/core/dist/operation-indexes.js";

export function consumer(
  input: SyntenyDataset,
  ref: FeatureRef,
  blockId: string,
  request: RegionRequest,
) {
  const checked = validateDataset(input);
  const diagnostics: readonly Diagnostic[] = checked.diagnostics;
  if (checked.ok) {
    const snapshot: ReadonlyDataset = checked.value;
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
      // @ts-expect-error the summary is direct, not a Result
      summary.ok;
      // @ts-expect-error domains in the generated summary are readonly
      summary.query[0]!.displayDomain!.end = 1;
      const feature = lookupFeature(handle, ref);
      const block = selectBlock(handle, blockId);
      const regions = selectRegions(handle, request);
      if (feature.ok && block.ok && regions.ok) {
        const found: ReadonlyFeature = feature.value;
        const selectedBlock: BlockSelection = block.value;
        const selectedRegions: RegionSelection = regions.value;
        // @ts-expect-error attached evidence keeps the readonly boundary
        selectedBlock.memberships[0]!.observationIds.push("other");
        // @ts-expect-error selected features are readonly
        selectedRegions.queryFeatures[0]!.sequence.sequenceId = "changed";
        return { revision, diagnostics, found, selectedBlock, selectedRegions, summary };
      }
      return { revision, diagnostics, forged, summary };
    }
  } else {
    // @ts-expect-error structured failures do not return a value
    checked.value;
  }
  // @ts-expect-error no DOM ambient type graph
  document;
  // @ts-expect-error no Node ambient type graph
  process;
  // @ts-expect-error no host encoder ambient type graph
  TextEncoder;
  return { diagnostics };
}
