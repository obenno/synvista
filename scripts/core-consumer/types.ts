import {
  prepareDataset,
  validateDataset,
  type DatasetReference,
  type Diagnostic,
  type PreparedDataset,
  type ReadonlyDataset,
  type SyntenyDataset,
} from "@synvista/core";
// @ts-expect-error implementation modules are not exported
import { getPreparedState } from "@synvista/core/dist/prepare.js";

export function consumer(input: SyntenyDataset) {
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
      return { revision, diagnostics, forged };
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
