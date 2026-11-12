import {
  prepareFixture,
  consumeCompactCount,
  consumeCompactInspection,
  consumeCompactFullRows,
} from "../dist/index.js";
import type {
  CompactSelection,
  Feature,
  Pair,
  Request,
  Selection,
  SelectionCounts,
  SelectionDescription,
} from "../dist/index.js";

function consume(selection: CompactSelection, request: Request): void {
  const description = selection.describe();
  if (description.ok) {
    const metadata: SelectionDescription = description.value;
    // @ts-expect-error descriptions cannot be changed
    metadata.revision = "changed";
  }
  const counts = selection.counts();
  if (counts.ok) {
    const totals: SelectionCounts = counts.value;
    // @ts-expect-error counts are immutable
    totals.anchorPairs = 1;
  }
  const query = selection.featureAt("query", 0);
  if (query.ok) {
    const feature: Feature = query.value;
    // @ts-expect-error records retain immutable coordinate fields
    feature.start = 1;
  }
  const pairs = selection.pairAt(0);
  if (pairs.ok) {
    const pair: Pair = pairs.value;
    void pair;
  }
  const full = consumeCompactFullRows(selection);
  if (full.ok) {
    const rows: Selection = full.value.rows;
    // @ts-expect-error complete arrays are immutable
    rows.queryFeatures.push(query.ok ? query.value : rows.queryFeatures[0]!);
  }
  consumeCompactInspection(selection);
  consumeCompactCount(selection);
  // @ts-expect-error a role is explicit, not an arbitrary string
  selection.featureAt("pairs", 0);
  // @ts-expect-error positions are numeric
  selection.pairAt("0");
  // @ts-expect-error ordinals are not a public member
  selection.ordinals;
  // @ts-expect-error a compact handle is not a row result
  const rows: Selection = selection;
  // @ts-expect-error compact selections are nominally opaque, not structural stand-ins
  const forged: CompactSelection = {
    describe: selection.describe,
    counts: selection.counts,
    featureAt: selection.featureAt,
    pairAt: selection.pairAt,
    materialize: selection.materialize,
    dispose: selection.dispose,
  };
  const prepared = prepareFixture({}, "typescript");
  if (prepared.ok) {
    prepared.value.selectCompact(request);
    prepared.value.profileCompactQuery(request);
  }
  selection.dispose();
  void [rows, forged];
}
void consume;
