import {
  prepareFixture,
  consumeCount,
  consumeInspection,
  consumeCoordinates,
  consumeFullRows,
} from "../dist/index.js";
import type { Feature, Pair, Request, Selection } from "../dist/index.js";

function consume(rows: Selection, request: Request): void {
  const count: number = consumeCount(rows).queryFeatures;
  const feature: Feature | undefined = consumeInspection(rows).queryFeatures[0];
  const pair: Pair | undefined = consumeInspection(rows).anchorPairs[0];
  const coordinates: Float64Array = consumeCoordinates(rows).query;
  const endpoints: Uint32Array = consumeCoordinates(rows).pairEndpoints;
  coordinates[0] = 42; // The caller owns the extracted output.
  const sameRows: Selection = consumeFullRows(rows).rows;
  // @ts-expect-error immutable selected records
  rows.queryFeatures[0]!.id = "changed";
  // @ts-expect-error immutable row arrays
  sameRows.queryFeatures.push(feature!);
  // @ts-expect-error coordinate precision requires f64, not f32
  const wrong: Float32Array = consumeCoordinates(rows).query;
  // @ts-expect-error explicit undefined modes are not omission
  const undefinedMode: Request = { ...request, queryMode: undefined };
  // @ts-expect-error explicit null modes are invalid
  const nullMode: Request = { ...request, subjectMode: null };
  const prepared = prepareFixture({}, "typescript");
  if (prepared.ok) prepared.value.selectRegions(request);
  void [count, feature, pair, endpoints, wrong, undefinedMode, nullMode];
}
void consume;
