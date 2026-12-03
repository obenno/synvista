// Extent derivation from the frozen TS-row-optimized backend at ce43993 (MIT).
import { deepFreeze } from "./ownership.js";
import { sides, type OperationIndexes, type Side } from "./operation-indexes.js";
import type { DatasetSummary, ReadonlyDataset, SequenceSummary } from "./types.js";

export function buildSummary(
  data: ReadonlyDataset,
  roles: OperationIndexes["roles"],
): DatasetSummary {
  function collect(side: Side) {
    const role = data.comparison[side];
    const rows = new Map(
      Array.from(roles[side], ([sequenceId, index]) => {
        const observedEnd = index.maxEnd.at(-1) ?? -Infinity;
        const row = {
          sequence: { assemblyId: role.assemblyId, sequenceId },
          length: index.length,
          featureCount: index.ordinals.length,
          observedStart: index.minStart,
          observedEnd,
          dataStart: index.minStart,
          dataEnd: observedEnd,
        };
        return [sequenceId, row] as const;
      }),
    );
    return rows;
  }

  const rows = { query: collect("query"), subject: collect("subject") };
  const orientationCounts = { forward: 0, reverse: 0, unknown: 0 };
  const coverageCounts = { complete: 0, partial: 0, unavailable: 0 };
  for (const block of data.blocks) {
    orientationCounts[block.orientation]++;
    coverageCounts[block.membershipCoverage]++;
    for (const side of sides) {
      const region = block[side];
      const row = rows[side].get(region.sequence.sequenceId)!;
      row.dataStart = Math.min(row.dataStart, region.start);
      row.dataEnd = Math.max(row.dataEnd, region.end);
    }
  }
  const finish = (side: Side): SequenceSummary[] =>
    Array.from(rows[side].values(), (row) => {
      const observedExtent =
        row.observedStart === Infinity ? null : { start: row.observedStart, end: row.observedEnd };
      const dataExtent =
        row.dataStart === Infinity ? null : { start: row.dataStart, end: row.dataEnd };
      return {
        sequence: row.sequence,
        length: row.length,
        featureCount: row.featureCount,
        observedExtent,
        dataExtent,
        displayDomain: row.length === null ? dataExtent : { start: 0, end: row.length },
        extentBasis:
          row.length !== null ? "full-length" : dataExtent === null ? "unavailable" : "data-extent",
      };
    });
  return deepFreeze({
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
    query: finish("query"),
    subject: finish("subject"),
  });
}
