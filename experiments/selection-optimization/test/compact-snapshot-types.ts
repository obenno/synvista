import {
  Prepared,
  prepareFixture,
  consumeCompactInspection,
  consumeCompactFullRows,
} from "../dist/index.js";
import type {
  CompactSelection,
  PreparationOptions,
  Request,
  Result,
  Selection,
} from "../dist/index.js";

function consume(
  input: unknown,
  backend: "typescript" | WebAssembly.Module,
  request: Request,
): void {
  const dense: PreparationOptions = { snapshotArrayBuilder: "dense" };
  const control: PreparationOptions = { snapshotArrayBuilder: "control" };
  const prepared: Result<Prepared> = prepareFixture(input, backend, dense);
  if (prepared.ok) {
    const selected: Result<CompactSelection> = prepared.value.selectCompact(request);
    if (selected.ok) {
      consumeCompactInspection(selected.value);
      const full = consumeCompactFullRows(selected.value);
      if (full.ok) {
        const rows: Selection = full.value.rows;
        void rows;
      }
      selected.value.dispose();
    }
    prepared.value.dispose();
  }
  Prepared.prepare(input, backend, control);
  // @ts-expect-error preparing compact selections does not widen snapshot options
  prepareFixture(input, backend, { snapshotArrayBuilder: "compact" });
}
void consume;
