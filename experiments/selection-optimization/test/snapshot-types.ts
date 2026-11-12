import { prepareFixture, Prepared } from "../dist/index.js";
import type { PreparationOptions, Result } from "../dist/index.js";

const dense: PreparationOptions = { snapshotArrayBuilder: "dense" };
const control: PreparationOptions = { snapshotArrayBuilder: "control" };
const omitted: PreparationOptions = {};
const prepared: Result<Prepared> = prepareFixture({}, "typescript", dense);
Prepared.prepare({}, "typescript", control);
prepareFixture({}, "typescript");
// @ts-expect-error builders are named candidates, not arbitrary strings
prepareFixture({}, "typescript", { snapshotArrayBuilder: "faster" });
// @ts-expect-error explicit null is not omission
const nullBuilder: PreparationOptions = { snapshotArrayBuilder: null };
// @ts-expect-error explicit undefined is not omission
const undefinedBuilder: PreparationOptions = { snapshotArrayBuilder: undefined };
// @ts-expect-error candidate options remain immutable
dense.snapshotArrayBuilder = "control";
void [omitted, prepared, nullBuilder, undefinedBuilder];
