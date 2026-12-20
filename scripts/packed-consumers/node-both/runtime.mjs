import assert from "node:assert/strict";
import { lstat, readdir, readFile } from "node:fs/promises";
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

// Verify @synvista/browser declarations across all dist/**/*.d.ts do not leak pixi.js types.
async function collectDtsFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await collectDtsFiles(full)));
    else if (entry.name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}
const browserDtsFiles = await collectDtsFiles(join(browserDir, "dist"));
assert.ok(browserDtsFiles.length >= 2, "expected @synvista/browser dist/**/*.d.ts files");
const relBrowserDts = new Set(
  browserDtsFiles.map((p) => p.slice(join(browserDir, "dist").length + 1).replaceAll("\\", "/")),
);
for (const expectedDts of [
  "index.d.ts",
  "types.d.ts",
  "linking.d.ts",
  "density-types.d.ts",
  "micro-types.d.ts",
  "dotplot-types.d.ts",
]) {
  assert.ok(relBrowserDts.has(expectedDts), `@synvista/browser missing dist/${expectedDts}`);
}
for (const dtsPath of browserDtsFiles) {
  const dtsText = await readFile(dtsPath, "utf8");
  const withoutComments = dtsText.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert.equal(
    withoutComments.includes("pixi.js") || withoutComments.includes("@pixi/"),
    false,
    `${dtsPath} must not import or reference pixi.js types`,
  );
}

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
  "circular-layout-options",
  "circular-geometry",
  "density-layout-options",
  "density-geometry",
  "micro-layout-options",
  "micro-geometry",
  "dotplot-layout-options",
  "dotplot-geometry",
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
  "DEFAULT_DENSITY_SVG_COLORS",
  "DEFAULT_DOTPLOT_MAX_VECTOR_POINTS",
  "DEFAULT_MICRO_SVG_COLORS",
  "circularChordWindingNumber",
  "decomposeCircularChord",
  "densityBpToX",
  "densityXToBp",
  "distanceToCircularChordBoundary",
  "escapeXml",
  "formatSvgNumber",
  "hitTestCircularChord",
  "interpolateDensityHexColor",
  "layoutCircular",
  "layoutDensity",
  "layoutDotplot",
  "layoutMicro",
  "layoutParallel",
  "listBlocks",
  "lookupFeature",
  "pickCircularChord",
  "pickDensityBin",
  "pointOnCircle",
  "prepareDataset",
  "reduceOneBestHit",
  "schemaVersion",
  "selectBlock",
  "selectRegions",
  "serializeCircularSvg",
  "serializeDensitySvg",
  "serializeDotplotSvg",
  "serializeMicroSvg",
  "serializeParallelSvg",
  "summarizeDataset",
  "svgDocument",
  "svgElement",
  "svgLayer",
  "svgText",
  "validateDataset",
]);
assert.deepEqual(Object.keys(browser).sort(), [
  "DEFAULT_CHART_COLORS",
  "DEFAULT_DENSITY_COLORS",
  "DEFAULT_DOTPLOT_COLORS",
  "DEFAULT_MICRO_CHART_COLORS",
  "HEX_COLOR_PATTERN",
  "SHINYSYN_CHART_COLORS",
  "SHINYSYN_CHART_STYLE",
  "createCircularChart",
  "createDensityChart",
  "createDotplotChart",
  "createMicroChart",
  "createParallelChart",
  "downloadBlob",
  "linkDensityMicro",
  "linkMacroDensityMicro",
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

// Calling createParallelChart and createCircularChart without a DOM container returns a structured diagnostic rather than throwing.
const noDomResult = await browser.createParallelChart(null, {
  dataset: prepared.value,
  label: "Headless check",
});
assert.equal(noDomResult.ok, false);
assert.equal(noDomResult.diagnostics[0].code, "invalid-container");

const circGeom = core.layoutCircular(prepared.value, { width: 600, height: 600 });
assert.equal(circGeom.ok, true);
assert.equal(circGeom.value.status, "ready");
assert.equal(circGeom.value.chords[0].twisted, true);
assert.equal(circGeom.value.chords[0].lobes.length, 2);

const noDomCircular = await browser.createCircularChart(null, {
  dataset: prepared.value,
  label: "Headless circular check",
});
assert.equal(noDomCircular.ok, false);
assert.equal(noDomCircular.diagnostics[0].code, "invalid-container");

const dotplotGeom = core.layoutDotplot(prepared.value, { width: 500, height: 500 });
assert.equal(dotplotGeom.ok, true);
assert.equal(dotplotGeom.value.status, "ready");
assert.equal(dotplotGeom.value.points.length, 1);

const noDomDotplot = await browser.createDotplotChart(null, {
  dataset: prepared.value,
  label: "Headless dotplot check",
});
assert.equal(noDomDotplot.ok, false);
assert.equal(noDomDotplot.diagnostics[0].code, "invalid-container");

const parallelSvg = core.serializeParallelSvg(geom.value, { selectedBlockId: "blk-rev" });
assert.equal(parallelSvg.ok, true);
assert.equal(parallelSvg.value.svg.includes("foreignObject"), false);
const circularSvg = core.serializeCircularSvg(circGeom.value, { selectedBlockId: "blk-rev" });
assert.equal(circularSvg.ok, true);
assert.equal(circularSvg.value.svg.includes("foreignObject"), false);
const dotplotSvg = core.serializeDotplotSvg(dotplotGeom.value, { title: "Packed Dotplot" });
assert.equal(dotplotSvg.ok, true);
assert.equal(dotplotSvg.value.svg.includes("foreignObject"), false);

const noDomDownload = browser.downloadBlob(parallelSvg.value.svg, "chart.svg");
assert.equal(noDomDownload.ok, false);
assert.equal(noDomDownload.diagnostics[0].code, "export-failed");

const densityGeom = core.layoutDensity(prepared.value, { width: 500, height: 120 });
assert.equal(densityGeom.ok, true);
assert.equal(densityGeom.value.status, "ready");
assert.equal(densityGeom.value.totalCount, 1);
const densitySvg = core.serializeDensitySvg(densityGeom.value, {
  brushWindow: { start: 10, end: 120 },
});
assert.equal(densitySvg.ok, true);
assert.equal(densitySvg.value.svg.includes("foreignObject"), false);
assert.equal(densitySvg.value.svg.includes('data-layer="brush"'), true);

const noDomDensity = await browser.createDensityChart(null, {
  dataset: prepared.value,
  label: "Headless density check",
});
assert.equal(noDomDensity.ok, false);
assert.equal(noDomDensity.diagnostics[0].code, "invalid-container");

const microGeom = core.layoutMicro(prepared.value, {
  width: 600,
  height: 300,
  queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 295 },
});
assert.equal(microGeom.ok, true);
assert.equal(microGeom.value.status, "ready");
assert.equal(microGeom.value.ribbons[0].twisted, true);
assert.equal(microGeom.value.ribbons[0].lobes.length, 2);
const microSvg = core.serializeMicroSvg(microGeom.value, { selectedPairId: "p1" });
assert.equal(microSvg.ok, true);
assert.equal(microSvg.value.svg.includes("foreignObject"), false);
const noDomMicro = await browser.createMicroChart(null, {
  dataset: prepared.value,
  label: "Headless micro check",
  queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 295 },
});
assert.equal(noDomMicro.ok, false);
assert.equal(noDomMicro.diagnostics[0].code, "invalid-container");

// Verify browser style/color constants and linking helpers remain strictly browser-global-free
assert.equal(browser.HEX_COLOR_PATTERN.test(browser.DEFAULT_CHART_COLORS.forwardFill), true);
assert.equal(browser.HEX_COLOR_PATTERN.test(browser.SHINYSYN_CHART_COLORS.trackQueryFill), true);
assert.equal(browser.HEX_COLOR_PATTERN.test(browser.DEFAULT_DENSITY_COLORS.barFill), true);
assert.equal(
  browser.HEX_COLOR_PATTERN.test(browser.DEFAULT_MICRO_CHART_COLORS.forwardFeatureFill),
  true,
);
assert.equal(browser.HEX_COLOR_PATTERN.test(browser.DEFAULT_DOTPLOT_COLORS.pointFill), true);
assert.equal(Object.isFrozen(browser.SHINYSYN_CHART_STYLE), true);

const headlessLinkDiags = [];
const stubMacro = {
  on: () => ({ ok: true, value: () => {}, diagnostics: [] }),
  getSelection: () => null,
  getStatus: () => ({
    instanceId: "m",
    label: "m",
    state: "ready",
    requestedBackend: "canvas",
    activeBackend: "canvas2d",
    datasetId: prepared.value.datasetId,
    revision: prepared.value.revision,
    generation: 1,
    width: 400,
    height: 300,
    dpr: 1,
    eligibleBlockCount: 1,
    emptyLabel: null,
    diagnostics: [],
  }),
};
const stubDensity = {
  on: () => ({ ok: true, value: () => {}, diagnostics: [] }),
  update: async () => ({ ok: false, diagnostics: [] }),
  setBrushWindow: () => ({ ok: true, value: null, diagnostics: [] }),
  getBrushWindow: () => null,
  clearBrush: () => ({ ok: true, value: null, diagnostics: [] }),
  getStatus: () => ({
    instanceId: "d",
    label: "d",
    state: "ready",
    requestedBackend: "canvas",
    activeBackend: "canvas2d",
    datasetId: prepared.value.datasetId,
    revision: prepared.value.revision,
    generation: 1,
    width: 400,
    height: 120,
    dpr: 1,
    side: "query",
    sequence: { assemblyId: "aq", sequenceId: "Q1" },
    domain: { start: 0, end: 295 },
    metric: "feature-count",
    displayMode: "heatmap",
    binCount: 5,
    totalCount: 1,
    maxCount: 1,
    emptyLabel: null,
    diagnostics: [],
  }),
};
const stubMicro = {
  on: () => ({ ok: true, value: () => {}, diagnostics: [] }),
  update: async () => ({ ok: false, diagnostics: [] }),
  getStatus: () => ({
    instanceId: "u",
    label: "u",
    state: "ready",
    requestedBackend: "canvas",
    activeBackend: "canvas2d",
    datasetId: prepared.value.datasetId,
    revision: prepared.value.revision,
    generation: 1,
    width: 400,
    height: 300,
    dpr: 1,
    scaleMode: "independent",
    glyph: "arrow",
    queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 295 },
    subjectRegion: null,
    subjectRegionDerived: true,
    queryFeatureCount: 1,
    subjectFeatureCount: 1,
    ribbonCount: 1,
    zoom: { scale: 1, translateX: 0, minScale: 1, maxScale: 10 },
    emptyLabel: null,
    diagnostics: [],
  }),
};
const dmLink = browser.linkDensityMicro({
  density: stubDensity,
  micro: stubMicro,
  dataset: prepared.value,
  onDiagnostic: (d) => headlessLinkDiags.push(d),
});
assert.equal(dmLink.disposed, false);
assert.equal(dmLink.setDataset(prepared.value).ok, true);
dmLink.dispose();
assert.equal(dmLink.disposed, true);

const mdmLink = browser.linkMacroDensityMicro({
  macro: stubMacro,
  density: stubDensity,
  micro: stubMicro,
  dataset: prepared.value,
  onDiagnostic: (d) => headlessLinkDiags.push(d),
});
assert.equal(mdmLink.disposed, false);
mdmLink.dispose();
mdmLink.dispose();
assert.equal(mdmLink.disposed, true);
assert.deepEqual(headlessLinkDiags, []);
