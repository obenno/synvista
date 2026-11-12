import { Prepared, prepareFixture, consumeFullRows } from "../dist/index.js";
import type {
  PreparationOptions,
  QueryProfile,
  ResultArrayBuilder,
  Request,
  Selection,
} from "../dist/index.js";

function consume(
  input: unknown,
  backend: "typescript" | WebAssembly.Module,
  request: Request,
): void {
  const builder: ResultArrayBuilder = "indexed-fill";
  const options: PreparationOptions = { resultArrayBuilder: builder };
  prepareFixture(input, backend, { snapshotArrayBuilder: "dense", resultArrayBuilder: builder });
  const prepared = prepareFixture(input, backend, options);
  Prepared.prepare(input, backend, { resultArrayBuilder: "control" });
  if (!prepared.ok) return;
  const profile = prepared.value.profileQuery(request);
  if (!profile.ok) return;
  const exact: QueryProfile = profile.value;
  const rows: Selection = consumeFullRows(exact.value).rows;
  const phases: readonly number[] = [exact.gatherMs, exact.freezeArraysMs, exact.freezeContainerMs];
  // @ts-expect-error explicit undefined is not omission
  prepareFixture(input, backend, { resultArrayBuilder: undefined });
  // @ts-expect-error no mutable/unfrozen result candidate
  prepareFixture(input, backend, { resultArrayBuilder: "unfrozen" });
  // @ts-expect-error no unknown option
  prepareFixture(input, backend, { resultBuilder: "control" });
  // @ts-expect-error frozen result collections
  rows.queryFeatures[0] = rows.queryFeatures[0]!;
  // @ts-expect-error frozen snapshot records
  rows.queryFeatures[0]!.sequence.sequenceId = "changed";
  void phases;
}
void consume;
