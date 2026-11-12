import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { command, write } from "./io.mjs";
export function checkTypes(out, consumer) {
  const pkg = '"@synvista-experiment/selection-optimization"';
  const config = {
    compilerOptions: {
      target: "ES2022",
      module: "NodeNext",
      moduleResolution: "NodeNext",
      lib: ["ES2022", "DOM"],
      types: [],
      strict: true,
      exactOptionalPropertyTypes: true,
      noUncheckedIndexedAccess: true,
      skipLibCheck: false,
      noEmit: true,
    },
    include: ["positive.ts"],
  };
  const positive = `import * as api from ${pkg};
import type { Fixture, Request, PreparationOptions, CompactSelection, CoordinateOutput, CoordinateWorkspace } from ${pkg};
declare const input: Fixture; declare const request: Request; declare const module: WebAssembly.Module;
const backends: readonly ('typescript' | WebAssembly.Module)[] = ['typescript', module];
for (const backend of backends) for (const numericSource of ['rows', 'columns'] as const)
for (const snapshotArrayBuilder of ['control', 'dense'] as const)
for (const resultArrayBuilder of ['control', 'indexed-fill'] as const) {
  const options: PreparationOptions = { numericSource, snapshotArrayBuilder, resultArrayBuilder };
  const result = api.prepareFixture(input, backend, options); api.Prepared.prepare(input, backend, options);
  if (!result.ok) continue;
  const prepared = result.value;
  const counts = prepared.countRegions(request); const profiled = prepared.profileCountQuery(request);
  if (counts.ok) api.consumeDirectCount(counts.value); if (profiled.ok) api.consumeDirectCount(profiled.value.value);
  const rows = prepared.selectRegions(request); const compact = prepared.selectCompact(request);
  prepared.profileQuery(request); prepared.profileCompactQuery(request);
  const output: CoordinateOutput = { query: new Float64Array(12), subject: new Float64Array(12), pairEndpoints: new Uint32Array(6), pairGeometry: new Float64Array(9) };
  const workspace: CoordinateWorkspace = { query: new Float64Array(4), subject: new Float64Array(4), pairEndpoints: new Uint32Array(4) };
  if (rows.ok) { api.consumeCount(rows.value); api.consumeInspection(rows.value); api.consumeCoordinates(rows.value); api.consumeFullRows(rows.value); api.consumeRowCoordinatesInto(rows.value, output); }
  if (compact.ok) { const selection: CompactSelection = compact.value;
    selection.describe(); selection.counts(); selection.featureAt('query', 0); selection.featureAt('subject', 0); selection.pairAt(0); selection.materialize();
    selection.extractCoordinates({ query: {start: 0, count: 0, coordinates: workspace.query}, subject: {start: 0, count: 0, coordinates: workspace.subject}, pairs: {start: 0, count: 0, endpoints: workspace.pairEndpoints} });
    api.consumeCompactCount(selection); api.consumeCompactInspection(selection); api.consumeCompactFullRows(selection); api.consumeCompactCoordinates(selection, workspace, output); selection.dispose();
  }
  const bytes: number = prepared.metrics.consumerColumnBytes + prepared.metrics.consumerColumnReusedBytes; void bytes; prepared.dispose();
}
`;
  assert.doesNotMatch(positive, /@ts-|\bany\b|skipLibCheck/);
  writeFileSync(join(consumer, "positive.ts"), positive, { flag: "wx" });
  write(join(consumer, "tsconfig.json"), config);
  command(out, "types-positive", "tsc", ["-p", "tsconfig.json"], consumer);
  const cases = [
    ["api.prepareFixture({}, 'typescript', {numericSource: 'column'});", 2820],
    ["api.prepareFixture({}, 'typescript', {snapshotArrayBuilder: null});", 2322],
    ["api.prepareFixture({}, 'typescript', {resultArrayBuilder: undefined});", 2379],
    ["selection.featureAt('pairs', 0);", 2345],
    ["selection.pairAt('0');", 2345],
    ["selection.ordinals;", 2339],
    ["selection.numericColumns;", 2339],
    [
      "selection.extractCoordinates({query: {start:0,count:0,coordinates:new Float32Array(2)},subject:{start:0,count:0,coordinates:new Float64Array(2)},pairs:{start:0,count:0,endpoints:new Uint32Array(2)}});",
      2322,
    ],
    [
      "selection.extractCoordinates({query:{start:0,count:0,coordinates:new Float64Array(2)},subject:{start:0,count:0,coordinates:new Float64Array(2)},pairs:{start:0,count:0,endpoints:new Float64Array(2)}});",
      2322,
    ],
    ["selection.extractCoordinates({});", 2739],
    ["api.consumeCompactCoordinates(selection, workspace, workspace);", 2741],
    ["counts.queryFeatures = 0;", 2540],
    ["rows.queryFeatures.push(rows.queryFeatures[0]!);", 2339],
    [
      "const forged: api.CompactSelection = {describe:selection.describe,counts:selection.counts,featureAt:selection.featureAt,pairAt:selection.pairAt,materialize:selection.materialize,extractCoordinates:selection.extractCoordinates,dispose:selection.dispose};",
      2741,
    ],
    ["const rowsAgain: api.Selection = selection;", 2740],
    ["api.NumericColumns;", 2339],
    ["prepared.metrics.consumerColumnBytes = 0;", 2540],
    ["api.prepareFixture({}, 'typescript', {numericSource: undefined});", 2379],
  ];
  for (const [i, [statement]] of cases.entries())
    writeFileSync(
      join(consumer, `negative-${i}.ts`),
      `import * as api from ${pkg};\ndeclare const selection: api.CompactSelection; declare const rows: api.Selection; declare const counts: api.RegionCounts; declare const workspace: api.CoordinateWorkspace; declare const prepared: api.Prepared;\n${statement}\n`,
      { flag: "wx" },
    );
  write(join(consumer, "tsconfig.negative.json"), {
    ...config,
    include: cases.map((_, i) => `negative-${i}.ts`),
  });
  const negative = command(
    out,
    "types-negative-unsuppressed",
    "tsc",
    ["-p", "tsconfig.negative.json"],
    consumer,
    1,
  );
  const diagnostics = [
    ...negative.matchAll(/negative-(\d+)\.ts\((\d+),(\d+)\): error TS(\d+): ([^\n]*)/g),
  ];
  assert.equal(diagnostics.length, cases.length, negative);
  for (const [i, [, code]] of cases.entries()) {
    const found = diagnostics.filter((d) => +d[1] === i);
    assert.equal(found.length, 1, negative);
    assert.equal(+found[0][2], 3);
    assert.equal(+found[0][4], code, negative);
  }
  write(
    join(out, "type-diagnostics.json"),
    diagnostics.map((d) => ({
      file: `negative-${d[1]}.ts`,
      line: +d[2],
      column: +d[3],
      code: +d[4],
      message: d[5],
    })),
  );
}
