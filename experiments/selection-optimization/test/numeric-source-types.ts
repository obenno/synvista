import {
  Prepared,
  prepareFixture,
  consumeCompactCoordinates,
  consumeCompactCount,
  consumeCompactInspection,
  consumeCompactFullRows,
} from "../dist/index.js";
import type { NumericSource, PreparationMetrics, PreparationOptions } from "../dist/index.js";

function consumer(input: unknown, module: WebAssembly.Module): void {
  const source: NumericSource = "columns";
  const options: PreparationOptions = {
    numericSource: source,
    snapshotArrayBuilder: "dense",
    resultArrayBuilder: "indexed-fill",
  };
  for (const backend of ["typescript" as const, module]) {
    const result = prepareFixture(input, backend, options);
    Prepared.prepare(input, backend, { numericSource: "rows" });
    if (!result.ok) continue;
    const metrics: PreparationMetrics = result.value.metrics;
    const bytes: number = metrics.consumerColumnBytes + metrics.consumerColumnReusedBytes;
    const buildMs: number = metrics.consumerColumnsMs;
    const actual: NumericSource = metrics.numericSource;
    const selected = result.value.selectCompact({
      query: { sequence: { assemblyId: "q", sequenceId: "c" }, start: 0, end: 1 },
      subject: { sequence: { assemblyId: "s", sequenceId: "c" }, start: 0, end: 1 },
    });
    result.value.dispose();
    if (selected.ok) {
      consumeCompactCount(selected.value);
      consumeCompactInspection(selected.value);
      consumeCompactFullRows(selected.value);
      consumeCompactCoordinates(
        selected.value,
        {
          query: new Float64Array(2),
          subject: new Float64Array(2),
          pairEndpoints: new Uint32Array(2),
        },
        {
          query: new Float64Array(4),
          subject: new Float64Array(4),
          pairEndpoints: new Uint32Array(2),
          pairGeometry: new Float64Array(3),
        },
      );
      selected.value.dispose();
    }
    void [bytes, buildMs, actual];
  }
}
void consumer;
