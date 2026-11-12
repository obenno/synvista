import { prepareFixture, consumeCompactFullRows, consumeFullRows } from "../dist/index.js";
import type {
  CompactSelection,
  PreparationOptions,
  Request,
  Selection,
  SelectionDescription,
} from "../dist/index.js";

function consume(input: unknown, request: Request): void {
  const options: PreparationOptions = {
    snapshotArrayBuilder: "dense",
    resultArrayBuilder: "indexed-fill",
  };
  const prepared = prepareFixture(input, "typescript", options);
  if (!prepared.ok) return;
  const result = prepared.value.selectCompact(request);
  if (!result.ok) return;
  const compact: CompactSelection = result.value;
  const rows = compact.materialize();
  if (!rows.ok) return;
  const full: Selection = consumeFullRows(rows.value).rows;
  const description: SelectionDescription = full;
  const completed = consumeCompactFullRows(compact);
  if (!completed.ok) return;
  const sameDescription: SelectionDescription = completed.value.rows;
  // @ts-expect-error no public raw ordinal storage
  const raw = compact.raw;
  // @ts-expect-error compact handles cannot replace row collections
  const invalid: Selection = compact;
  // @ts-expect-error immutable row array from either materialization
  completed.value.rows.anchorPairs.push(full.anchorPairs[0]!);
  // @ts-expect-error builder is a preparation option, not a materialization argument
  compact.materialize("control");
  void [description, sameDescription, raw, invalid];
}
void consume;
