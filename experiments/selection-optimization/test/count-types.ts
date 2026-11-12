import { prepareFixture, Prepared, consumeDirectCount } from "../dist/index.js";
import type {
  Fixture,
  Request,
  RegionCounts,
  Result,
  CountReceipt,
  SelectionCounts,
} from "../dist/index.js";

declare const fixture: Fixture;
declare const request: Request;
declare const backend: WebAssembly.Module;
const result = prepareFixture(fixture, backend, {
  snapshotArrayBuilder: "dense",
  resultArrayBuilder: "indexed-fill",
});
if (result.ok) {
  const counts: Result<RegionCounts> = result.value.countRegions(request);
  if (counts.ok) {
    const description: string = counts.value.datasetId;
    const totals: SelectionCounts = counts.value;
    const receipt: CountReceipt = consumeDirectCount(totals);
    const mode: "contained" | "overlap" = counts.value.subjectMode;
    void [description, receipt, mode];
    // @ts-expect-error count results are immutable
    counts.value.queryFeatures = 0;
    // @ts-expect-error revision is immutable
    counts.value.revision = "changed";
    // @ts-expect-error no ordinal storage at this boundary
    counts.value.ordinals;
    // @ts-expect-error direct totals are not materialized record arrays
    counts.value.queryFeatures.push({});
  }
  // @ts-expect-error corrected mode contract remains closed
  result.value.countRegions({ ...request, queryMode: null });
  // @ts-expect-error modes do not accept explicit undefined
  result.value.countRegions({ ...request, subjectMode: undefined });
}
const staticPrepared = Prepared.prepare(fixture, "typescript", {
  snapshotArrayBuilder: "control",
  resultArrayBuilder: "control",
});
void staticPrepared;
