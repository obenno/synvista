import {
  selectBlock,
  summarizeDataset,
  type PreparedDataset,
  type SequenceSummary,
} from "@synvista/core";
import type { DotplotVisiblePairQuery } from "@synvista/browser";

function formatSequenceExtent(seq: SequenceSummary): string {
  const id = `${seq.sequence.assemblyId}:${seq.sequence.sequenceId}`;
  if (seq.extentBasis === "full-length" && seq.displayDomain !== null) {
    return `${id} -> full-length [${seq.displayDomain.start}, ${seq.displayDomain.end})`;
  }
  if (seq.extentBasis === "data-extent" && seq.displayDomain !== null) {
    return `${id} -> data-extent [${seq.displayDomain.start}, ${seq.displayDomain.end})`;
  }
  return `${id} -> unavailable extent (no track fabricated)`;
}

/**
 * Formats a human-readable dataset & selection detail report strictly by invoking
 * `@synvista/core` (`summarizeDataset` and `selectBlock`) without reimplementing biological joins.
 */
export function formatCoreDetailReport(
  prepared: PreparedDataset,
  selectedBlockId: string | null,
): string {
  const summary = summarizeDataset(prepared);
  const lines: string[] = [
    `Core Summary: ${summary.datasetId} (revision ${summary.revision})`,
    "Coordinate system: zero-based half-open [start, end), length = end - start.",
    `Counts: ${summary.counts.blocks} blocks, ${summary.counts.features} features, ${summary.counts.pairs} pairs, ${summary.counts.observations} observations, ${summary.counts.memberships} memberships.`,
    `Orientations: forward=${summary.orientationCounts.forward}, reverse=${summary.orientationCounts.reverse}, unknown=${summary.orientationCounts.unknown}.`,
    `Coverage: complete=${summary.coverageCounts.complete}, partial=${summary.coverageCounts.partial}, unavailable=${summary.coverageCounts.unavailable}.`,
    `Query sequences (${summary.query.length}): ${summary.query.map(formatSequenceExtent).join("; ") || "none"}`,
    `Subject sequences (${summary.subject.length}): ${summary.subject.map(formatSequenceExtent).join("; ") || "none"}`,
    "",
  ];

  if (selectedBlockId === null) {
    lines.push(
      "Selection: No block selected. Select a ribbon or block list entry to inspect core-resolved membership.",
    );
    return lines.join("\n");
  }

  const resolved = selectBlock(prepared, selectedBlockId);
  if (!resolved.ok) {
    const diagText = resolved.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ");
    lines.push(`Selection error for "${selectedBlockId}": ${diagText}`);
    return lines.join("\n");
  }

  const detail = resolved.value;
  const b = detail.block;
  const orientLabel = b.orientation === "unknown" ? "orientation unknown" : b.orientation;
  lines.push(`Selected Block: ${b.id}`);
  lines.push(
    `Query interval (zero-based half-open): ${b.query.sequence.assemblyId}:${b.query.sequence.sequenceId} [${b.query.start}, ${b.query.end}) (width ${b.query.end - b.query.start})`,
  );
  lines.push(
    `Subject interval (zero-based half-open): ${b.subject.sequence.assemblyId}:${b.subject.sequence.sequenceId} [${b.subject.start}, ${b.subject.end}) (width ${b.subject.end - b.subject.start})`,
  );
  lines.push(`Orientation: ${orientLabel}`);
  lines.push(`Membership coverage: ${detail.membershipCoverage}`);
  lines.push(`Declared pairs: ${detail.pairs.length}`);
  lines.push(`Supporting observations: ${detail.observations.length}`);
  lines.push(
    `Resolved features: ${detail.queryFeatures.length} query, ${detail.subjectFeatures.length} subject`,
  );

  if (detail.relations.length > 0) {
    const relationPreview = detail.relations
      .slice(0, 8)
      .map((r) => `${r.pairId} (Q:${r.query}, S:${r.subject})`)
      .join(", ");
    const suffix = detail.relations.length > 8 ? ` ... (+${detail.relations.length - 8} more)` : "";
    lines.push(`Endpoint relations: ${relationPreview}${suffix}`);
  } else {
    lines.push("Endpoint relations: none declared");
  }

  return lines.join("\n");
}

/**
 * Formats a bounded visible-anchor readout directly from `DotplotChart.queryVisiblePairs(...)`.
 */
export function formatVisibleAnchorsReport(query: DotplotVisiblePairQuery): string {
  if (query.totalVisible === 0 || query.pairs.length === 0) {
    return "Showing 0 of 0 visible anchor pairs.";
  }
  const suffix = query.truncated ? " (bounded)" : "";
  const lines: string[] = [
    `Showing ${query.pairs.length} of ${query.totalVisible} visible anchor pairs${suffix}:`,
  ];
  for (const row of query.pairs) {
    const scorePart = row.score !== null ? ` score=${row.score}` : " score=none";
    const blockPart = row.blockId !== null ? ` block=${row.blockId}` : " block=none";
    lines.push(
      `  ${row.pairId}: ${row.queryFeature.sequence.sequenceId}:${row.queryFeature.id} <-> ${row.subjectFeature.sequence.sequenceId}:${row.subjectFeature.id} [${row.orientation}]${blockPart}${scorePart}`,
    );
  }
  return lines.join("\n");
}
