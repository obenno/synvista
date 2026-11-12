import {
  prepareFixture,
  Prepared,
  consumeDirectCount,
  consumeCount,
  consumeInspection,
  consumeFullRows,
  consumeCompactCount,
  consumeCompactInspection,
  consumeCompactFullRows,
  consumeCompactCoordinates,
  consumeRowCoordinatesInto,
} from "../dist/index.js";
import type {
  Fixture,
  Request,
  PreparationOptions,
  NumericSource,
  RegionCounts,
  CountQueryProfile,
  Selection,
  CompactSelection,
  CoordinateWorkspace,
  CoordinateOutput,
  CountReceipt,
  Result,
} from "../dist/index.js";

export function complete(input: Fixture, request: Request, module: WebAssembly.Module): void {
  const backends: readonly ("typescript" | WebAssembly.Module)[] = ["typescript", module];
  const sources: readonly NumericSource[] = ["rows", "columns"];
  const snapshots: readonly ("control" | "dense")[] = ["control", "dense"];
  const builders: readonly ("control" | "indexed-fill")[] = ["control", "indexed-fill"];
  for (const backend of backends)
    for (const numericSource of sources)
      for (const snapshotArrayBuilder of snapshots)
        for (const resultArrayBuilder of builders) {
          const options: PreparationOptions = {
            numericSource,
            snapshotArrayBuilder,
            resultArrayBuilder,
          };
          const result = prepareFixture(input, backend, options);
          const staticResult = Prepared.prepare(input, backend, options);
          if (staticResult.ok) staticResult.value.dispose();
          if (!result.ok) continue;
          const counts: Result<RegionCounts> = result.value.countRegions(request);
          const profile: Result<CountQueryProfile> = result.value.profileCountQuery(request);
          const compact: Result<CompactSelection> = result.value.selectCompact(request);
          const rows: Result<Selection> = result.value.selectRegions(request);
          const profiledRows = result.value.profileQuery(request);
          const profiledCompact = result.value.profileCompactQuery(request);
          if (profiledCompact.ok) profiledCompact.value.value.dispose();
          if (profiledRows.ok) consumeFullRows(profiledRows.value.value);
          if (counts.ok && profile.ok && rows.ok) {
            const direct: CountReceipt = consumeDirectCount(counts.value);
            const profiled: CountReceipt = consumeDirectCount(profile.value.value);
            consumeCount(rows.value);
            consumeInspection(rows.value);
            consumeFullRows(rows.value);
            void [direct, profiled];
          }
          result.value.dispose();
          if (compact.ok) {
            const workspace: CoordinateWorkspace = {
              query: new Float64Array(2),
              subject: new Float64Array(2),
              pairEndpoints: new Uint32Array(2),
            };
            const output: CoordinateOutput = {
              query: new Float64Array(4),
              subject: new Float64Array(4),
              pairEndpoints: new Uint32Array(2),
              pairGeometry: new Float64Array(3),
            };
            consumeCompactCount(compact.value);
            consumeCompactInspection(compact.value);
            consumeCompactFullRows(compact.value);
            consumeCompactCoordinates(compact.value, workspace, output);
            compact.value.extractCoordinates({
              query: { start: 0, count: 0, coordinates: workspace.query },
              subject: { start: 0, count: 0, coordinates: workspace.subject },
              pairs: { start: 0, count: 0, endpoints: workspace.pairEndpoints },
            });
            if (rows.ok) consumeRowCoordinatesInto(rows.value, output);
            compact.value.dispose();
          }
        }
}
