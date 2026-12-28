# @axonflux/synvista-core

Host-neutral canonical `0.1.0` synteny dataset validation, immutable preparation, indexed biological queries, opt-in one-best-hit reduction, pure multi-view geometry layouts, and standalone vector SVG serialization for [SynVista](https://obenno.github.io/synvista/).

[Documentation & Live Gallery](https://obenno.github.io/synvista/) · [API Reference](https://obenno.github.io/synvista/v0.2.1/reference.html) · [Schema Reference](https://obenno.github.io/synvista/v0.2.1/schema-reference.html) · [GitHub](https://github.com/obenno/synvista)

## Installation

Requires ESM (`"type": "module"`). Compiles strictly under `ES2022` with `types: []` and `skipLibCheck: false` (zero DOM, Node, or WebCrypto globals; runtime depends only on `@noble/hashes`).

```sh
npm install @axonflux/synvista-core
```

## Quick Start

```ts
import {
  prepareDataset,
  summarizeDataset,
  layoutParallel,
  serializeParallelSvg,
} from "@axonflux/synvista-core";
import dataset from "@axonflux/synvista-core/examples/mixed-orientations.json" with { type: "json" };

const prepared = prepareDataset(dataset);
if (!prepared.ok) throw new Error(prepared.diagnostics[0]?.message);

const summary = summarizeDataset(prepared.value);
console.log(summary.counts.blocks, "blocks");

const layout = layoutParallel(prepared.value, { width: 960, height: 420 });
if (layout.ok && layout.value.status === "ready") {
  const svg = serializeParallelSvg(layout.value);
  if (svg.ok) console.log(svg.value.svg);
}
```

Six synthetic example datasets ship off-root under `@axonflux/synvista-core/examples/*` (`mixed-orientations.json`, `declared-vs-contained.json`, `linked-inversion.json`, `mcscan-query.bed`, `mcscan-subject.bed`, `mcscan-seed.anchors`).

## Canonical Input & Fingerprinting

- `validateDataset(input: unknown): ValidationResult` returns `{ ok: true, value, diagnostics }` with detached, deeply read-only canonical rows, or `{ ok: false, diagnostics }`. Diagnostics identify the code, severity, field path, and collection/row where known.
- `prepareDataset(input: unknown)` uses the same validation pass and returns an opaque `PreparedDataset`. Its immutable `datasetId`, `revision`, and `fingerprint` identify the content; the snapshot and indexes are private.
- `SyntenyDataset` and its row types describe input; `ReadonlyDataset` describes the owned snapshot. The canonical `schemaVersion` is `"0.1.0"` (independent of package release versions and dataset revisions).

Pass plain JSON data: ordinary dense arrays and plain objects with own enumerable data properties, including null-prototype objects and cross-realm objects. Omit absent optional fields; explicit `undefined` is invalid. Validation rejects unexpected fields, custom classes, nonfinite numbers, accessors, cycles, and non-JSON values rather than silently normalizing them.

The fingerprint is SHA-256 over the canonical UTF-8 JSON of the snapshot (object keys sorted by UTF-16 code units, array order preserved, lone surrogates escaped, `-0` encoded as `0`). It detects content changes; it does not authenticate a producer.

## Operations on a Prepared Dataset

### Summaries, Lookups, Selections, and Reduction

- `summarizeDataset(handle)` returns an immutable `DatasetSummary`. Dataset counts count canonical rows once; per-role sequence counts stay separate even in a self-comparison. Summaries preserve sequence order and optional sequence `label`. A known full length yields display domain `[0, length)`; otherwise the data extent covering features and declared blocks, or `null` if unavailable.
- `listBlocks(handle)` returns the frozen canonical `readonly ReadonlyBlock[]` array in dataset order without materializing memberships, pairs, or observations.
- `lookupFeature(handle, { annotationSetId, featureId })` resolves the qualified ID exactly and returns the owned feature row.
- `selectBlock(handle, blockId)` returns the block, declared coverage, memberships, and endpoint relations (`contained`, `overlapping`, or `outside`; touching edges are outside) in membership order.
- `selectRegions(handle, { query, subject, queryMode?, subjectMode? })` uses independent modes defaulting to `contained` (`overlap` requires positive-width intersection). Both pair endpoints must qualify; unmatched features remain in their role's array, and every observation of a selected pair is included.
- `reduceOneBestHit(handle, request)` performs opt-in deterministic one-best-hit reduction without mutating or discarding dataset evidence. Requires an explicit `scoreDefinitionId`; supports optional `sourceId`, `pairIds`, `direction` (`"higher-is-better"` | `"lower-is-better"`), `missingScore` (`"rank-last"` | `"exclude"`), and `ties` (`"canonical-first"` | `"keep-all-ties"`). Aggregates multiple finite matching observations per pair using the pair's best score, returning frozen `OneBestHitReduction` (`retainedPairIds`, `droppedPairIds`, and audit `counts`).

### Pure Multi-View Layouts

All layout functions return deeply frozen `Result<*Geometry>` without DOM, font measurement, or drawing, suspending cleanly (`status: "suspended"`, `reason: "insufficient-size"`) when inner dimensions cannot accommodate geometry.

- `layoutParallel(handle, options)` — shared-scale CSS-pixel parallel macro geometry (`ParallelGeometry`) with fixed cubic curvature `0.45`, exact two-cubic reverse contours, dashed unknown-orientation envelopes, and subpixel outline flags.
- `layoutCircular(handle, options)` — circular macro geometry (`CircularGeometry`) supporting `arcAllocation: "shared-scale"` (default) and `"half-circle"`, sequence filtering/ordering, radial base-pair ticks, upright arc labels, orientation-aware chords, and corrective two-lobe decomposition (`pointOnCircle`, `decomposeCircularChord`, `circularChordWindingNumber`, `distanceToCircularChordBoundary`, `hitTestCircularChord`, `pickCircularChord`).
- `layoutDensity(handle, options)` — 1D genomic interval binning (`DensityGeometry`) for `metric: "feature-count"` | `"anchor-count"`, `displayMode: "heatmap"` | `"bars"`, and `binning` modes `"auto"`, `"fixed-count"`, or `"fixed-size"`, including `<100` and `0` counts (`densityBpToX`, `densityXToBp`, `pickDensityBin`, `interpolateDensityHexColor`).
- `layoutMicro(handle, options)` — local microsynteny neighborhood (`MicroGeometry`) over an explicit `queryRegion` and optional `subjectRegion`, `regionMode` (`"contained"` | `"overlap"`), optional `pairIds` or `oneBestHit`, `scaleMode: "independent"` | `"shared"`, `glyph: "arrow"` | `"rect"`, and cubic feature-to-feature ribbons with corrective lobe decomposition when twisted.
- `layoutDotplot(handle, options)` — genome-wide 2D anchor dotplot (`DotplotGeometry`) accumulating query sequences along X and subject sequences along Y, dashed sequence boundary gridlines, viewport-clipped sequence label anchors, optional `sourceId`/`tag`/`blockIds`/`inBlockOnly`/sequence/`oneBestHit` filters, and `colorBy: "uniform"` | `"orientation"` | `"score"`.

### Host-Neutral Pure Vector SVG Serializers

All serializers run in pure ES2022 without DOM globals, escape XML special characters, omit `<foreignObject>`, emit explicit `width`/`height`/`viewBox` and semantic `<g data-layer="...">` groups, and power `@axonflux/synvista-cli` and `@axonflux/synvista-mcp`:

- `serializeParallelSvg(geometry, options?)`
- `serializeCircularSvg(geometry, options?)`
- `serializeDensitySvg(geometry, options?)` (`DEFAULT_DENSITY_SVG_COLORS`)
- `serializeMicroSvg(geometry, options?)` (`DEFAULT_MICRO_SVG_COLORS`)
- `serializeDotplotSvg(geometry, options?)` (enforces `maxVectorPoints` defaulting to `DEFAULT_DOTPLOT_MAX_VECTOR_POINTS = 25_000` and `overflowPolicy: "error" | "truncate" | "allow"`)
- Shared SVG primitives: `escapeXml`, `formatSvgNumber`, `svgElement`, `svgText`, `svgLayer`, `svgDocument`.

## JSON Schemas (`@axonflux/synvista-core/schemas/*.schema.json`)

The package exports 23 Draft 2020-12 JSON Schema documents:

- **Core & selection (11):** `dataset`, `dataset-reference`, `diagnostic`, `validation-result`, `annotation-feature`, `feature-ref`, `dataset-summary`, `block-id`, `block-selection`, `region-request`, `region-selection`
- **One-best-hit reduction (2):** `one-best-hit-request`, `one-best-hit-reduction`
- **Multi-view layouts (10):** `layout-options`, `parallel-geometry`, `circular-layout-options`, `circular-geometry`, `density-layout-options`, `density-geometry`, `micro-layout-options`, `micro-geometry`, `dotplot-layout-options`, `dotplot-geometry`

These schemas describe structural DTO shapes. Use `validateDataset` or `prepareDataset` for full semantic validation (reference resolution, namespace uniqueness, interval bounds, and membership/mapping/score consistency).

## Related Packages & License

- Interactive browser charts: [`@axonflux/synvista-browser`](https://www.npmjs.com/package/@axonflux/synvista-browser)
- MCscan parsers & Node loader: [`@axonflux/synvista-mcscan`](https://www.npmjs.com/package/@axonflux/synvista-mcscan)
- CLI (`synvista`): [`@axonflux/synvista-cli`](https://www.npmjs.com/package/@axonflux/synvista-cli)
- MCP server (`synvista-mcp`): [`@axonflux/synvista-mcp`](https://www.npmjs.com/package/@axonflux/synvista-mcp)
- Architecture & storage ADR: [Architecture](https://github.com/obenno/synvista/blob/main/docs/architecture.md) · [ADR 0006](https://github.com/obenno/synvista/blob/main/docs/adr/0006-select-row-optimized-core-storage-for-v1.md)

MIT License — see [LICENSE](https://github.com/obenno/synvista/blob/main/LICENSE).
