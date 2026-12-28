import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
assert.throws(() => require.resolve("zod"), { code: "MODULE_NOT_FOUND" });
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
  const schema = JSON.parse(
    await readFile(require.resolve(`@axonflux/synvista-core/schemas/${asset}.schema.json`), "utf8"),
  );
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
}
for (const example of [
  "mixed-orientations.json",
  "declared-vs-contained.json",
  "linked-inversion.json",
]) {
  const parsed = JSON.parse(
    await readFile(require.resolve(`@axonflux/synvista-core/examples/${example}`), "utf8"),
  );
  assert.equal(parsed.schemaVersion, "0.1.0");
}
for (const textExample of ["mcscan-query.bed", "mcscan-subject.bed", "mcscan-seed.anchors"]) {
  const content = await readFile(
    require.resolve(`@axonflux/synvista-core/examples/${textExample}`),
    "utf8",
  );
  assert.ok(content.trim().length > 0);
}
for (const name of [
  "process",
  "Buffer",
  "global",
  "window",
  "document",
  "TextEncoder",
  "TextDecoder",
  "crypto",
  "URL",
  "fetch",
  "performance",
  "setTimeout",
])
  Object.defineProperty(globalThis, name, { configurable: true, value: undefined });

const core = await import("@axonflux/synvista-core");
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
const {
  schemaVersion,
  validateDataset,
  prepareDataset,
  layoutParallel,
  layoutCircular,
  layoutMicro,
  layoutDotplot,
  serializeParallelSvg,
  serializeCircularSvg,
  serializeMicroSvg,
  serializeDotplotSvg,
  listBlocks,
  lookupFeature,
  reduceOneBestHit,
  summarizeDataset,
  selectBlock,
  selectRegions,
} = core;
const role = { assemblyId: "asm", annotationSetId: "ann", sequenceIds: ["chr"] };
const sequence = { assemblyId: "asm", sequenceId: "chr" };
const span = { sequence, start: Number.MAX_SAFE_INTEGER - 1, end: Number.MAX_SAFE_INTEGER };
const ref = { annotationSetId: "ann", featureId: "gene" };
const input = {
  schemaVersion,
  datasetId: "packed-example",
  revision: "r1",
  coordinateSystem: "zero-based-half-open",
  comparison: { query: role, subject: role },
  assemblies: [{ id: "asm", accession: null }],
  sequences: [{ assemblyId: "asm", id: "chr", length: Number.MAX_SAFE_INTEGER }],
  annotationSets: [{ id: "ann", assemblyId: "asm", version: null }],
  features: [{ annotationSetId: "ann", id: "gene", ...span, kind: "gene", strand: "unknown" }],
  anchorPairs: [{ id: "p", query: ref, subject: ref }],
  observations: [
    {
      id: "o",
      pairId: "p",
      sourceId: "source",
      sourceGroup: null,
      sourceRecord: null,
      tags: ["raw"],
      scores: [{ raw: "42", definitionId: "score", numericValue: 42 }],
    },
  ],
  blocks: [
    {
      id: "b",
      query: span,
      subject: span,
      membershipCoverage: "complete",
      orientation: "unknown",
      sourceIds: ["source"],
      metrics: [],
    },
  ],
  memberships: [{ blockId: "b", pairId: "p", observationIds: ["o"] }],
  sources: [
    {
      id: "source",
      kind: "synthetic",
      label: "Fixture",
      uri: null,
      sha256: null,
      producer: { name: null, version: null },
    },
  ],
  sourceGroups: [],
  sourceMappings: [],
  scoreDefinitions: [
    { id: "score", name: "score", description: "Example score", units: null, direction: "higher" },
  ],
  provenance: { sourceIds: ["source"], transformations: [] },
};
const snapshot = validateDataset(input);
assert.equal(snapshot.ok, true);
const prepared = prepareDataset(input);
assert.equal(prepared.ok, true);
assert.equal(prepared.value.datasetId, "packed-example");
assert.match(prepared.value.fingerprint, /^[\da-f]{64}$/);
role.sequenceIds.push("caller-only");
assert.deepEqual(snapshot.value.comparison.query.sequenceIds, ["chr"]);
assert.throws(() => snapshot.value.provenance.sourceIds.push("changed"), TypeError);
assert.throws(() => {
  prepared.value.revision = "forged";
}, TypeError);

const handle = prepared.value;
const summary = summarizeDataset(handle);
assert.deepEqual(summary.counts, {
  features: 1,
  pairs: 1,
  observations: 1,
  blocks: 1,
  memberships: 1,
});
assert.deepEqual(summary.query[0].displayDomain, { start: 0, end: span.end });
assert.equal(Object.isFrozen(summary.query[0].displayDomain), true);
assert.equal("label" in summary.query[0], false);

const blocks = listBlocks(handle);
assert.deepEqual(blocks, input.blocks);
assert.equal(Object.isFrozen(blocks), true);
assert.throws(() => blocks.push(input.blocks[0]), TypeError);

const lookup = lookupFeature(handle, ref);
assert.equal(lookup.ok, true);
assert.deepEqual(lookup.value, input.features[0]);
assert.equal(lookupFeature(handle, { ...ref, extra: true }).diagnostics[0].code, "invalid-shape");

const selectedBlock = selectBlock(handle, "b");
assert.equal(selectedBlock.ok, true);
assert.deepEqual(selectedBlock.value.observations, input.observations);
assert.deepEqual(selectedBlock.value.relations, [
  { pairId: "p", query: "contained", subject: "contained" },
]);

const regions = selectRegions(handle, { query: span, subject: span, queryMode: "overlap" });
assert.equal(regions.ok, true);
assert.equal(regions.value.subjectMode, "contained");
assert.deepEqual(regions.value.queryFeatures, input.features);
assert.deepEqual(regions.value.subjectFeatures, input.features);
assert.deepEqual(regions.value.pairs, input.anchorPairs);
assert.deepEqual(regions.value.observations, input.observations);
assert.throws(() => regions.value.observations[0].tags.push("changed"), TypeError);

const geometry = layoutParallel(handle, { width: 400, height: 300 });
assert.equal(geometry.ok, true);
assert.equal(geometry.value.status, "ready");
assert.equal(geometry.value.tracks.length, 2);
assert.equal(geometry.value.ribbons.length, 1);
assert.equal(geometry.value.ribbons[0].subpixel, true);
assert.equal(geometry.value.ribbons[0].displayTreatment, "subpixel-outline");
assert.equal(geometry.value.ribbons[0].orientationLabel, "orientation unknown");
assert.throws(() => geometry.value.ribbons[0].commands.push({ type: "Z" }), TypeError);
assert.equal(
  layoutParallel(handle, { width: -1, height: 300 }).diagnostics[0].code,
  "invalid-shape",
);
assert.equal(
  layoutParallel(handle, { width: 400, height: 300, curvature: 0.5 }).diagnostics[0].code,
  "invalid-shape",
);
const suspended = layoutParallel(handle, { width: 0, height: 0 });
assert.equal(suspended.ok, true);
assert.equal(suspended.value.status, "suspended");
assert.equal(suspended.value.reason, "insufficient-size");
assert.equal(suspended.diagnostics.length, 1);
assert.equal(suspended.diagnostics[0].code, "insufficient-size");
assert.equal(suspended.diagnostics[0].severity, "warning");
assert.equal(Object.isFrozen(suspended.diagnostics), true);
assert.equal(Object.isFrozen(suspended.diagnostics[0]), true);

const reduced = reduceOneBestHit(handle, { scoreDefinitionId: "score", sourceId: "source" });
assert.equal(reduced.ok, true);
assert.deepEqual(reduced.value.retainedPairIds, ["p"]);
assert.deepEqual(reduced.value.droppedPairIds, []);
assert.equal(reduced.value.direction, "higher-is-better");
assert.equal(reduced.value.counts.retainedPairs, 1);
assert.equal(Object.isFrozen(reduced.value.retainedPairIds), true);
assert.throws(() => reduced.value.retainedPairIds.push("x"), TypeError);
assert.equal(
  reduceOneBestHit(handle, { scoreDefinitionId: "missing" }).diagnostics[0].code,
  "unresolved-reference",
);
assert.throws(() => reduceOneBestHit({}, { scoreDefinitionId: "score" }), TypeError);

const circular = layoutCircular(handle, { width: 500, height: 500 });
assert.equal(circular.ok, true);
assert.equal(circular.value.status, "ready");
assert.equal(circular.value.arcAllocation, "shared-scale");
assert.equal(circular.value.arcs.length, 2);
assert.equal(circular.value.chords.length, 1);
assert.equal(circular.value.chords[0].subpixel, true);
assert.equal(circular.value.chords[0].orientationLabel, "orientation unknown");
assert.throws(() => circular.value.chords[0].commands.push({ type: "Z" }), TypeError);
const circularSuspended = layoutCircular(handle, { width: 40, height: 40 });
assert.equal(circularSuspended.ok, true);
assert.equal(circularSuspended.value.status, "suspended");
assert.equal(circularSuspended.diagnostics[0].code, "insufficient-size");

const parallelSvg = serializeParallelSvg(geometry.value, {
  title: `Parallel & <Test>`,
  selectedBlockId: "b",
});
assert.equal(parallelSvg.ok, true);
assert.equal(parallelSvg.value.svg.includes("foreignObject"), false);
assert.equal(parallelSvg.value.svg.includes("Parallel &amp; &lt;Test&gt;"), true);
assert.equal(serializeParallelSvg(suspended.value).ok, false);

const circularSvg = serializeCircularSvg(circular.value, {
  title: `Circular & <Test>`,
  selectedBlockId: "b",
});
assert.equal(circularSvg.ok, true);
assert.equal(circularSvg.value.svg.includes("foreignObject"), false);
assert.equal(circularSvg.value.svg.includes("Circular &amp; &lt;Test&gt;"), true);
assert.equal(serializeCircularSvg(circularSuspended.value).ok, false);

const dotplot = layoutDotplot(handle, { width: 500, height: 500 });
assert.equal(dotplot.ok, true);
assert.equal(dotplot.value.status, "ready");
assert.equal(dotplot.value.points.length, 1);
const dotplotSvg = serializeDotplotSvg(dotplot.value, { title: `Dotplot & <Test>` });
assert.equal(dotplotSvg.ok, true);
assert.equal(dotplotSvg.value.svg.includes("foreignObject"), false);
assert.equal(dotplotSvg.value.svg.includes("Dotplot &amp; &lt;Test&gt;"), true);
assert.equal(
  serializeDotplotSvg(dotplot.value, { maxVectorPoints: 0, overflowPolicy: "error" }).diagnostics[0]
    .code,
  "resource-limit",
);

const density = core.layoutDensity(handle, { width: 500, height: 120 });
assert.equal(density.ok, true);
assert.equal(density.value.status, "ready");
assert.equal(density.value.totalCount, 1);
const densitySvg = core.serializeDensitySvg(density.value, {
  title: `Density & <Test>`,
  brushWindow: { start: 0, end: 100 },
});
assert.equal(densitySvg.ok, true);
assert.equal(densitySvg.value.svg.includes("foreignObject"), false);
assert.equal(densitySvg.value.svg.includes("Density &amp; &lt;Test&gt;"), true);
assert.equal(densitySvg.value.svg.includes('data-layer="brush"'), true);

const micro = layoutMicro(handle, { width: 500, height: 300, queryRegion: span });
assert.equal(micro.ok, true);
assert.equal(micro.value.status, "ready");
assert.equal(micro.value.ribbons.length, 1);
const microSvg = serializeMicroSvg(micro.value, { title: `Micro & <Test>` });
assert.equal(microSvg.ok, true);
assert.equal(microSvg.value.svg.includes("foreignObject"), false);
assert.equal(microSvg.value.svg.includes("Micro &amp; &lt;Test&gt;"), true);

// Exercise all remaining core geometry, density, and SVG primitive exports
const pt = core.pointOnCircle(circular.value.center, 50, 0);
assert.equal(Math.round(pt.x), Math.round(circular.value.center.x));
const chord0 = circular.value.chords[0];
const decomp0 = core.decomposeCircularChord(chord0, circular.value.center);
assert.equal(Array.isArray(decomp0.lobes), true);
const twistedDecomp = core.decomposeCircularChord(
  {
    source: { startAngle: 0.2, endAngle: 0.8, anticlockwise: false },
    target: { startAngle: 3.8, endAngle: 3.2, anticlockwise: true },
    radius: 120,
    twisted: true,
  },
  circular.value.center,
);
assert.equal(twistedDecomp.lobes.length, 2);
assert.equal(
  typeof core.circularChordWindingNumber(
    circular.value.center.x,
    circular.value.center.y,
    chord0,
    circular.value.center,
  ),
  "number",
);
assert.equal(
  typeof core.distanceToCircularChordBoundary(
    circular.value.center.x,
    circular.value.center.y,
    chord0,
    circular.value.center,
  ),
  "number",
);
assert.equal(
  typeof core.hitTestCircularChord(
    circular.value.center.x,
    circular.value.center.y,
    chord0,
    circular.value.center,
    2,
  ),
  "boolean",
);
core.pickCircularChord(circular.value, circular.value.center.x, circular.value.center.y, 2);

const bpX = core.densityBpToX(density.value, density.value.domain.start);
assert.equal(typeof bpX, "number");
assert.equal(typeof core.densityXToBp(density.value, bpX), "number");
assert.match(core.interpolateDensityHexColor("#ffffff", "#000000", 0.5), /^#[0-9a-f]{6}$/i);
core.pickDensityBin(density.value, bpX, density.value.plotArea.y + 1);

assert.equal(core.escapeXml(`a&<>"'`), "a&amp;&lt;&gt;&quot;&apos;");
assert.equal(core.formatSvgNumber(1.5), "1.5");
const rawDoc = core.svgDocument({
  width: 100,
  height: 50,
  layers: [
    core.svgLayer("layer", [
      core.svgElement("rect", { width: 10, height: 10 }),
      core.svgText("hi", { x: 1, y: 2 }),
    ]),
  ],
});
assert.equal(rawDoc.includes("<svg"), true);
assert.equal(typeof core.DEFAULT_DENSITY_SVG_COLORS.barFill, "string");
assert.equal(typeof core.DEFAULT_MICRO_SVG_COLORS.forwardFeatureFill, "string");
assert.equal(core.DEFAULT_DOTPLOT_MAX_VECTOR_POINTS, 25_000);
