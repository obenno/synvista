# @axonflux/synvista-core

Target version: `0.2.0` (ESM). After publication, install with `npm install @axonflux/synvista-core@0.2.0`. For local verification from the repository, run `npm run test:packed-core`.

Host-neutral canonical data validation, immutable preparation, indexed biological queries, opt-in one-best-hit reduction, pure multi-view geometry layouts, and standalone vector SVG serialization for SynVista ([S1](https://github.com/obenno/synvista/issues/2), [M3](https://github.com/obenno/synvista/issues/46)).

## Canonical input

- `validateDataset(input: unknown): ValidationResult` returns `{ ok: true, value, diagnostics }` with detached, deeply read-only canonical rows, or `{ ok: false, diagnostics }`. Diagnostics identify the code, severity, field path, and collection/row where known.
- `prepareDataset(input: unknown)` uses the same validation pass and returns an opaque `PreparedDataset`. Its immutable `datasetId`, `revision`, and `fingerprint` identify the content; the snapshot and indexes are private. There is no process-wide revision registry.
- `SyntenyDataset` and its row types describe the input; `ReadonlyDataset` describes the owned snapshot. The supported `schemaVersion` is `0.1.0` (strictly unchanged across Milestone 3). Dataset revisions are supplied by the producer.

Pass plain JSON data: ordinary dense arrays and plain objects with own enumerable data properties, including null-prototype objects and ordinary data from another realm. Omit absent optional fields; explicit `undefined` is invalid. Validation preserves strings, array order, and nested JSON option keys. It rejects unexpected fields, custom classes, nonfinite numbers, accessors, cycles, and non-JSON values rather than normalizing them.

The fingerprint is SHA-256 over the canonical UTF-8 JSON of the snapshot, with object keys sorted by UTF-16 code units, array order preserved, lone surrogates escaped, and negative zero encoded as zero. It detects content changes; it does not authenticate the producer.

## Operations on a prepared dataset

### Summaries, lookups, selections, and reduction

- `summarizeDataset(handle)` returns an immutable `DatasetSummary` directly. Dataset counts count canonical rows once; per-role sequence counts stay separate even in a self-comparison. Summaries preserve each role's sequence order and optional sequence `label` (omitted when absent). A known full length determines the display domain `[0, length)`. Otherwise, it is the data extent (smallest span covering features and declared blocks on that side), or `null` if unavailable.
- `listBlocks(handle)` returns the frozen canonical `readonly ReadonlyBlock[]` array directly in dataset order without materializing declared memberships, pairs, or observations.
- `lookupFeature(handle, { annotationSetId, featureId })` resolves the qualified ID exactly and returns the owned feature row.
- `selectBlock(handle, blockId)` returns the block, declared coverage, memberships, and endpoint relations (`contained`, `overlapping`, or `outside`; touching edges are outside) in membership order.
- `selectRegions(handle, { query, subject, queryMode?, subjectMode? })` uses independent modes defaulting to `contained` (`overlap` requires positive-width intersection). Both pair endpoints must qualify; unmatched features remain in their role's array, and every observation of a selected pair is included.
- `reduceOneBestHit(handle, request)` performs opt-in deterministic one-best-hit reduction without mutating or discarding dataset evidence. Requires an explicit `scoreDefinitionId`; supports optional `sourceId`, `pairIds`, explicit `direction` (`"higher-is-better"` | `"lower-is-better"`, derived from `ScoreDefinition.direction` unless `"unspecified"`), `missingScore` (`"rank-last"` default or `"exclude"`), and `ties` (`"canonical-first"` default or `"keep-all-ties"`). Aggregates multiple finite matching observations per pair using the pair's best score, returning frozen `OneBestHitReduction` (`retainedPairIds`, `droppedPairIds`, and audit `counts`). Forged handles throw `TypeError`; unknown references or malformed requests return structured `Result` diagnostics.

### Pure multi-view layouts

All layout functions return deeply frozen `Result<*Geometry>` without DOM, font measurement, or drawing, suspending cleanly (`status: "suspended"`, `reason: "insufficient-size"`) when inner dimensions cannot accommodate geometry.

- `layoutParallel(handle, options)` — shared-scale CSS-pixel parallel macro geometry (`ParallelGeometry`) with fixed cubic curvature `0.45`, exact two-cubic reverse contours, dashed unknown-orientation envelopes (`"orientation unknown"`), and subpixel outline flags.
- `layoutCircular(handle, options)` — circular macro geometry (`CircularGeometry`) supporting `arcAllocation: "shared-scale"` (default) and `"half-circle"` (opt-in ShinySyn parity), sequence filtering/ordering (`querySequenceIds`, `subjectSequenceIds`), radial base-pair ticks, upright arc labels, orientation-aware chords (`forward`, `reverse`, `unknown`), and corrective two-lobe decomposition for twisted chords. Also exports pure circular geometry/picking helpers: `pointOnCircle`, `decomposeCircularChord`, `circularChordWindingNumber`, `distanceToCircularChordBoundary`, `hitTestCircularChord`, `pickCircularChord`.
- `layoutDensity(handle, options)` — 1D genomic interval binning (`DensityGeometry`) for `metric: "feature-count"` (default) or `"anchor-count"`, `displayMode: "heatmap"` (default) or `"bars"`, and `binning` modes `"auto"` (adaptive tiers clamped to >= 1 bp), `"fixed-count"`, or `"fixed-size"`. Always renderable including `<100` and `0` counts. Also exports `densityBpToX`, `densityXToBp`, `pickDensityBin`, `interpolateDensityHexColor`.
- `layoutMicro(handle, options)` — local microsynteny neighborhood (`MicroGeometry`) over an explicit `queryRegion` and optional `subjectRegion` (auto-derived from matched subject features when omitted, emitting a structured warning if multiple subject sequences match), `regionMode` (`"contained"` | `"overlap"`), optional `pairIds` or `oneBestHit` (delegating to `reduceOneBestHit`), `scaleMode: "independent"` (default) or `"shared"`, `glyph: "arrow"` (directional strand polygon falling back to rectangle when narrow or `unknown` strand) or `"rect"`, and cubic feature-to-feature ribbons with corrective lobe decomposition when twisted.
- `layoutDotplot(handle, options)` — genome-wide 2D anchor dotplot (`DotplotGeometry`) accumulating query sequences along X and subject sequences along Y, dashed sequence boundary gridlines, viewport-clipped centered sequence label anchors, optional `sourceId`/`tag`/`blockIds`/`inBlockOnly`/sequence/`oneBestHit` filters, and `colorBy: "uniform"` (default), `"orientation"`, or `"score"`.

### Host-neutral pure vector SVG serializers

All serializers run in pure ES2022 without DOM globals, escape XML special characters (`& < > " '`), omit `<foreignObject>`, emit explicit `width`/`height`/`viewBox` and semantic `<g data-layer="...">` groups, and are directly reusable by future headless CLI/MCP adapters:

- `serializeParallelSvg(geometry, options?)`
- `serializeCircularSvg(geometry, options?)`
- `serializeDensitySvg(geometry, options?)` (supports optional `brushWindow` overlay; exports `DEFAULT_DENSITY_SVG_COLORS`)
- `serializeMicroSvg(geometry, options?)` (supports zoom transform, selection, and focused-feature highlight; exports `DEFAULT_MICRO_SVG_COLORS`)
- `serializeDotplotSvg(geometry, options?)` (enforces `maxVectorPoints` defaulting to `DEFAULT_DOTPLOT_MAX_VECTOR_POINTS = 25_000` and `overflowPolicy: "error" | "truncate" | "allow"`, returning `totalPoints`, `emittedPoints`, and `truncated`)
- Shared SVG primitives: `escapeXml`, `formatSvgNumber`, `svgElement`, `svgText`, `svgLayer`, `svgDocument`.

## Structural versus semantic validation

The package exports 23 Draft 2020-12 JSON Schema documents under `@axonflux/synvista-core/schemas/*.schema.json`:

- Core & selection (11): `dataset`, `dataset-reference`, `diagnostic`, `validation-result`, `annotation-feature`, `feature-ref`, `dataset-summary`, `block-id`, `block-selection`, `region-request`, `region-selection`
- One-best-hit reduction (2): `one-best-hit-request`, `one-best-hit-reduction`
- Multi-view layouts (10): `layout-options`, `parallel-geometry`, `circular-layout-options`, `circular-geometry`, `density-layout-options`, `density-geometry`, `micro-layout-options`, `micro-geometry`, `dotplot-layout-options`, `dotplot-geometry`

These schemas describe DTO shapes, not runtime handles. Use `validateDataset` or `prepareDataset` for full semantic validation (reference resolution, namespace uniqueness, interval bounds, membership/mapping/score consistency).

Zod 4 declarations under `src/schema/` are the single authoring source. The schema generator derives plain TypeScript types and JSON Schemas from them. The package ships neither authoring sources nor public raw Zod objects, allowing source and installed declarations to compile with `ES2022` only, `types: []`, and `skipLibCheck: false`. Runtime requires only `@noble/hashes` and zero DOM, Node, or WebCrypto globals.

Maintainers: after changing schema declarations, run `npm run schema:generate` and review the generated diff. `npm run schema:check` verifies the exact 23-schema inventory and rejects drift. Run `npm run build` before `npm run test:packed-core` to validate a fresh installed tarball. See the [storage decision](../../docs/adr/0006-select-row-optimized-core-storage-for-v1.md), [fixture matrix](tests/README.md), and [local operation timings](../../docs/research/core-operations-timing.md).
