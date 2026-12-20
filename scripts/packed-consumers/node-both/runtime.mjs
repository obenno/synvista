import assert from "node:assert/strict";
import { lstat, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const consumerDir = fileURLToPath(new URL("./", import.meta.url));
const coreDir = join(consumerDir, "node_modules/@synvista/core");
const browserDir = join(consumerDir, "node_modules/@synvista/browser");

// Verify neither workspace package is a symlink and forbidden authoring/research deps are absent.
assert.equal(
  (await lstat(coreDir)).isSymbolicLink(),
  false,
  "@synvista/core must not be a symlink",
);
assert.equal(
  (await lstat(browserDir)).isSymbolicLink(),
  false,
  "@synvista/browser must not be a symlink",
);

assert.throws(() => require.resolve("zod"), { code: "MODULE_NOT_FOUND" });
assert.throws(() => require.resolve("zrender"), { code: "MODULE_NOT_FOUND" });
assert.throws(() => require.resolve("@synvista/browser/dist/chart.js"), {
  code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
});
assert.throws(() => require.resolve("@synvista/core/dist/prepared-index.js"), {
  code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
});

// Verify shipped declaration, source-map, and schema targets exist on disk inside installed tarballs.
for (const rel of [
  "dist/index.js",
  "dist/index.js.map",
  "dist/index.d.ts",
  "dist/index.d.ts.map",
]) {
  await lstat(join(coreDir, rel));
  await lstat(join(browserDir, rel));
}

// Verify @synvista/browser public declarations do not leak pixi.js types.
const browserIndexDts = await readFile(join(browserDir, "dist/index.d.ts"), "utf8");
const browserTypesDts = await readFile(join(browserDir, "dist/types.d.ts"), "utf8");
assert.equal(
  browserIndexDts.includes("pixi.js"),
  false,
  "dist/index.d.ts must not reference pixi.js",
);
assert.equal(
  browserTypesDts.includes("pixi.js"),
  false,
  "dist/types.d.ts must not reference pixi.js",
);

for (const asset of [
  "dataset",
  "dataset-reference",
  "diagnostic",
  "validation-result",
  "annotation-feature",
  "feature-ref",
  "dataset-summary",
  "region-request",
  "region-selection",
  "block-id",
  "block-selection",
  "one-best-hit-request",
  "one-best-hit-reduction",
  "layout-options",
  "parallel-geometry",
]) {
  const schemaPath = require.resolve(`@synvista/core/schemas/${asset}.schema.json`);
  const schema = JSON.parse(await readFile(schemaPath, "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
}

// Undefine browser globals before importing either package.
for (const name of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLCanvasElement",
  "ResizeObserver",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "devicePixelRatio",
  "matchMedia",
]) {
  Object.defineProperty(globalThis, name, { configurable: true, value: undefined });
}

const core = await import("@synvista/core");
const browser = await import("@synvista/browser");

assert.deepEqual(Object.keys(core).sort(), [
  "layoutParallel",
  "listBlocks",
  "lookupFeature",
  "prepareDataset",
  "reduceOneBestHit",
  "schemaVersion",
  "selectBlock",
  "selectRegions",
  "summarizeDataset",
  "validateDataset",
]);
assert.deepEqual(Object.keys(browser).sort(), [
  "DEFAULT_CHART_COLORS",
  "HEX_COLOR_PATTERN",
  "SHINYSYN_CHART_COLORS",
  "SHINYSYN_CHART_STYLE",
  "createParallelChart",
]);

// Run core operations from installed tarball.
const dataset = {
  schemaVersion: core.schemaVersion,
  datasetId: "packed-both-example",
  revision: "r1",
  coordinateSystem: "zero-based-half-open",
  comparison: {
    query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1"] },
    subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1"] },
  },
  assemblies: [
    { id: "aq", accession: null },
    { id: "as", accession: null },
  ],
  sequences: [
    { assemblyId: "aq", id: "Q1", length: 295 },
    { assemblyId: "as", id: "S1", length: 585 },
  ],
  annotationSets: [
    { id: "annq", assemblyId: "aq", version: null },
    { id: "anns", assemblyId: "as", version: null },
  ],
  features: [
    {
      annotationSetId: "annq",
      id: "qf1",
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 0,
      end: 100,
      kind: "gene",
      strand: "forward",
    },
    {
      annotationSetId: "anns",
      id: "sf1",
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 200,
      end: 400,
      kind: "gene",
      strand: "reverse",
    },
  ],
  anchorPairs: [
    {
      id: "p1",
      query: { annotationSetId: "annq", featureId: "qf1" },
      subject: { annotationSetId: "anns", featureId: "sf1" },
    },
  ],
  observations: [
    {
      id: "o1",
      pairId: "p1",
      sourceId: "src1",
      sourceGroup: null,
      sourceRecord: "1",
      tags: ["packed"],
      scores: [{ raw: "10", definitionId: "score", numericValue: 10 }],
    },
  ],
  blocks: [
    {
      id: "blk-rev",
      query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 295 },
      subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 585 },
      membershipCoverage: "complete",
      orientation: "reverse",
      sourceIds: ["src1"],
      metrics: [],
    },
  ],
  memberships: [{ blockId: "blk-rev", pairId: "p1", observationIds: ["o1"] }],
  sources: [
    {
      id: "src1",
      kind: "synthetic",
      label: "Packed Node Consumer Fixture",
      uri: null,
      sha256: null,
      producer: { name: null, version: null },
    },
  ],
  sourceGroups: [],
  sourceMappings: [],
  scoreDefinitions: [
    { id: "score", name: "score", description: "Packed score", units: null, direction: "higher" },
  ],
  provenance: { sourceIds: ["src1"], transformations: [] },
};

const prepared = core.prepareDataset(dataset);
assert.equal(prepared.ok, true);
const summary = core.summarizeDataset(prepared.value);
assert.equal(summary.counts.blocks, 1);
const listedBlocks = core.listBlocks(prepared.value);
assert.equal(listedBlocks.length, 1);
assert.equal(listedBlocks[0].id, "blk-rev");
assert.equal(Object.isFrozen(listedBlocks), true);
const blockSel = core.selectBlock(prepared.value, "blk-rev");
assert.equal(blockSel.ok, true);
assert.equal(blockSel.value.block.orientation, "reverse");
const regionSel = core.selectRegions(prepared.value, {
  query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 295 },
  subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 585 },
});
assert.equal(regionSel.ok, true);
assert.equal(regionSel.value.pairs.length, 1);

const geom = core.layoutParallel(prepared.value, { width: 800, height: 400 });
assert.equal(geom.ok, true);
assert.equal(geom.value.status, "ready");
const qTrack = geom.value.tracks.find((t) => t.side === "query");
const sTrack = geom.value.tracks.find((t) => t.side === "subject");
assert.ok(Math.abs(qTrack.width / sTrack.width - 295 / 585) < 1e-9);

const reduced = core.reduceOneBestHit(prepared.value, { scoreDefinitionId: "score" });
assert.equal(reduced.ok, true);
assert.deepEqual(reduced.value.retainedPairIds, ["p1"]);
assert.equal(reduced.value.counts.retainedPairs, 1);

// Calling createParallelChart without a DOM container returns a structured diagnostic rather than throwing.
const noDomResult = await browser.createParallelChart(null, {
  dataset: prepared.value,
  label: "Headless check",
});
assert.equal(noDomResult.ok, false);
assert.equal(noDomResult.diagnostics[0].code, "invalid-container");
