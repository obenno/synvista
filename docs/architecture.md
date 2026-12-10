# Architecture and extraction roadmap

## Direction

Build a reusable TypeScript library around a typed synteny dataset. Human-facing renderers and agent-facing operations share the same data semantics. The first implementation milestone is a validated dataset and a vertical slice from block selection to rendering.

`packages/core` implements canonical validation and immutable preparation (T04), indexed summaries, lookup, and selections (T06), and pure shared-scale parallel layout (T07). [ADR 0007](adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md) (T09) selects PixiJS `8.23.0` WebGL with corrective lobe decomposition and native Canvas 2D fallback from T08 hardware evidence. `packages/browser` integrates that production backend, sizing/recovery, atomic updates, and accessible selection lifecycle (T10–T11), `demo/` plus `scripts/check-packed.mjs` deliver the runnable two-chart Vite demo and independent packed-tarball consumers (T12), and [T13 alpha verification](verification/t13-alpha-verification.md) signs off internal alpha (A0 `#1`, S4 `#5`, T13 `#19`) on Linux Radeon 8060S native Chrome 156 / Firefox 161 evidence with non-Linux/Safari/physical-display cells explicitly deferred to pre-public-release. The November 9–10, 2026 interview confirmed Q1–Q57; `DEVELOPMENT.md` points to that history. `docs/planning/alpha/README.md` indexes the frozen publication snapshot; GitHub Issues are the operational source of truth.

## Module responsibilities

```text
BED / anchors / lifted anchors
            |
       MCscan adapter (planned)
            |
     canonical dataset
            |
   core: validate, summarize, select, lay out
       |                      |
 browser renderer       headless SVG output (planned)
       |                      |
 Shiny adapter          CLI / MCP adapters (planned)
```

- **Core:** canonical rows, runtime validation, immutable preparation, sequence summaries, qualified lookup, region/block selection, and pure shared-scale parallel layout (`layoutParallel`). Its production TypeScript configuration includes ECMAScript types only. [ADR 0006](adr/0006-select-row-optimized-core-storage-for-v1.md) records the selected row-owned backend design.
- **Browser:** per-instance rendering, events, interaction state, sizing, accessible labels, and eventual browser export. Downloadable PNG/SVG export is outside alpha. [ADR 0007](adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md) selects PixiJS `8.23.0` WebGL with SynVista's winding-aware lobe decomposition and native Canvas 2D fallback for alpha (implemented in `packages/browser` across T10–T11, with demo and independent packed consumers in T12). Use explicit D3 module imports when needed.
- **MCscan adapter:** format parsing and ShinySyn-compatible block derivation. Keep file I/O separate from parsing text or records. Existing sequence alignment/pipeline orchestration remains a separate application concern.
- **Shiny adapter:** column-oriented payload conversion and existing message/input names. This is the sole owner of Shiny integration.
- **CLI/MCP adapters:** explicit data references, semantic operations, structured results, and artifact output. Reuse core selection and validation rather than browser automation.

Create additional workspace packages when they have an implementation. The scaffold uses npm workspaces, ESM exports, and TypeScript compilation. Add Vite's browser bundling/demo workflow with the first renderer.

## V1 core storage decision

`packages/core` implements the CO-A `TS-row-optimized` design across T04, T06, and T07: owned immutable row-oriented canonical records, dense construction, typed coordinate and interval-index backing, typed adjacency and selection backing, and pure shared-scale parallel geometry. `docs/adr/0006-select-row-optimized-core-storage-for-v1.md` records the CO-D decision and evidence boundary. The private experiment remains qualification evidence rather than a production package dependency.

V1 has one core backend. Compact ownership, Arrow, and Parquet/DuckDB are not release alternatives or automatic fallbacks. Persisted execution may be reconsidered in a later contract when memory-constrained workloads justify its latency and API trade-offs; the current canonical-object preparation and complete materialization operations are not end-to-end bounded-memory paths.

The agreed rendering boundary keeps geometry and biological selections in core while browser adapters own rendering resources and visual hit testing. The alpha targets desktop Chrome, Firefox, and Safari, including Linux Chrome/Firefox, without experimental GPU flags; Linux native Chrome `156.0.8078.47` and Firefox `161.0` are verified in [T13 alpha verification](verification/t13-alpha-verification.md), while Windows/macOS Chrome/Firefox, macOS Safari, and physical-display runs are deferred to pre-public-release under the 2026-12-10 maintainer amendment. Canvas/GPU graphics may use HTML controls and a synchronized accessible block list. Alpha navigation covers fit-to-container and resizing. Per [ADR 0007](adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md), alpha selects PixiJS `8.23.0` WebGL with corrective two-cubic lobe decomposition as the primary backend and native Canvas 2D as the required fallback on initialization failure or runtime context loss, preserving dataset and selection and reporting the backend transition. If Canvas also fails, expose a rendering error and retain semantic selection controls. See `docs/research/rendering-backends.md` for the initial source review, `experiments/renderer-benchmark/REPORT.md` for the executed T08 Radeon 8060S benchmark evidence, and `docs/verification/t13-alpha-verification.md` for the signed-off T13 production verification.

## Data contract decisions

### Confirmed semantics

- **Coordinates:** zero-based, half-open `[start, end)` intervals with length `end - start`. Require nonnegative safe-integer coordinates and positive-length annotation-feature and block spans. Zero-width sites are outside the alpha contract. Legacy inclusive-style arithmetic needs explicit captured-versus-corrected fixtures; see `docs/adr/0001-canonical-half-open-intervals.md`.
- **Annotation features:** the canonical record represents an annotation feature with an explicit kind, such as gene, transcript, or unknown, and one contiguous span in alpha. Preserve supplied identifiers; do not infer that a transcript is a gene locus. Feature overlaps are valid, including same-strand overlaps.
- **Identity:** reference-sequence IDs are scoped to a genome assembly; feature IDs are scoped to an annotation set belonging to an assembly. Each query/subject role references an assembly and annotation set. Self-comparisons may use different annotation sets on the same assembly. Display labels do not establish identity; see `docs/adr/0002-assembly-annotation-and-role-identities.md`.
- **Sequence extents:** full sequence length is optional and distinct from feature-only observed extent. Use full lengths when supplied; otherwise use an explicitly labeled data extent covering supplied annotation features and declared block intervals for that role. Keep observed extent separate; neither derived extent is full sequence length. Coordinates exceeding a known full length are invalid. This refines the earlier feature-only fallback to support blocks whose annotation evidence is unavailable.
- **Validation:** reject invalid canonical datasets with structured record/field/reason diagnostics. Duplicate identifiers within their namespace and unresolved references are errors. Features without anchor matches remain valid; do not invent partners or coordinates. Explicit conversion workflows may offer cleanup, but core must not silently discard or repair records.
- **Blocks:** each block connects one contiguous query interval to one contiguous subject interval, each on a single reference sequence, with ascending bounds on both sides. A multi-sequence source group requires explicit splitting during conversion while preserving original group provenance.
- **Dataset and block identity:** each dataset has an explicit identity and revision. Block IDs are unique within a dataset and stable across reordering/filtering, independently of array positions. Converters document ID generation and preserve source identifiers separately. Selection references identify the dataset revision they describe.
- **Anchor evidence:** an anchor pair is one ordered query/subject feature relationship with separate source observations. Each observation preserves its source, raw score, tags, and source-group membership when available. Do not collapse multiple observations to one score or mutually exclusive seed/lifted flag. See `docs/adr/0004-anchor-pairs-and-source-observations.md`.
- **Pair and observation identity:** canonical pairs are unique by ordered, fully qualified feature endpoints. Observations have separate identities; repeated source rows can be distinguishable observations of one pair. Duplicate canonical pair records are invalid. Conversion consolidates pairs explicitly while retaining observations.
- **Source mapping and membership:** source groups are identified within their own artifacts. Mapping to canonical blocks must be verified and record its basis; matching group numbers across files is insufficient. Preserve ambiguous groups and their provenance without invented membership, with a diagnostic. Explicit membership records cite supporting observations and permit an anchor pair to belong to zero, one, or multiple blocks.
- **Membership versus bounds:** declared members may extend outside block bounds but must reference the block's respective sequences. Preserve supplied bounds and membership; report each endpoint as contained, overlapping, or outside rather than silently expanding the block or discarding members. See `docs/adr/0005-block-bounds-independent-of-supporting-members.md`.
- **Membership coverage:** each block declares complete, partial, or unavailable membership evidence. Valid blocks with unavailable anchors remain accepted when their spans, references, and provenance are valid. An empty membership list alone does not establish absence of supporting anchors.
- **Provenance:** support file-derived, manual, and synthetic origins while explicitly retaining unknown metadata. Reference fixtures require input hashes, source revision, conversion options, and capture-environment details. Do not fabricate producer versions or assembly accessions.
- **Scores and match reduction:** retain raw scores; numeric interpretation requires an explicit documented score definition. Evidence scores and derived block metrics are distinct. Alpha selection preserves all matching anchor pairs, including alternatives and ties. One-best-hit reduction is deferred until its score-source, missing-score, and tie rules are specified; fixtures still capture legacy one-best behavior.
- **Orientation and strand:** block orientation is forward, reverse, or unknown, independently of feature strand. Preserve supplied orientation or derive it through a documented conversion rule; insufficient evidence stays unknown. Unknown orientation must have a distinct visual treatment and explicit label. Feature strand may also be unknown.
- **Sequence order:** each comparison role has an explicit sequence order, defaulting to its supplied sequence-list order. Preserve it through layout and updates; alphabetical or natural sorting requires an explicit option. Query and subject orders can differ in a self-comparison.
- **Region selection:** default to fully contained features, with an explicit positive-width-overlap option. Preserve original feature coordinates. Boundary-touching intervals do not overlap; region membership is distinct from declared block membership. Return separate query/subject feature collections, matching anchor pairs, and observations; a pair qualifies only when both endpoints satisfy their region rules. Preserve unmatched features without fabricated partners, include dataset/revision references, and use deterministic result ordering.
- **Block selection:** return the supplied block and its explicitly declared anchor membership. Region selection gathers features and anchors by genomic bounds; proximity does not assign block membership. Shiny compatibility can explicitly use region selection for historical behavior. See `docs/adr/0003-declared-block-membership-and-region-selection.md`.
- **Parallel scale:** use one shared base-pair scale across query and subject rows. Equal genomic spans have equal widths; the shorter total displayed sequence occupies less width rather than independently stretching to match the other row.
- **Empty data:** accept structurally valid datasets with empty feature, anchor, and block collections. Return empty summaries and a clear rendered empty state. A sequence with neither known full length nor data extent has unavailable extent, not fabricated coordinates.
- **Atomic updates:** validate proposed data/options before replacing chart state. Invalid updates return structured diagnostics and retain the current valid chart, indices, and selection.
- **Immutable revisions:** a dataset revision identifies an immutable snapshot. Changed canonical content requires a new revision; resizing, styling, hovering, and selection do not. Reusing a revision identifier must not silently replace different biological content.
- **Selection continuity:** preserve selection across valid updates when the same dataset identity and block ID remain present and eligible, refreshing the result to the new revision. Clear with an explicit reason when the block disappears, is filtered out, or the dataset identity changes. Invalid updates retain the previous state.
- **Selection events:** emit compact references containing dataset identity, revision, selected block or cleared state, and change reason. Core resolves complete block details, intervals, orientation, declared pairs, and supporting observations. Hover and highlighting must not repeatedly copy large biological records.
- **Event behavior:** emit once per committed selection change, clear, or refresh to a new dataset revision. Selecting the already-selected block or clearing an empty selection is a no-op. Invalid selection requests return diagnostics and preserve selection. Backend recovery must release failed resources and prevent stale asynchronous rendering results from changing state; analytical ribbon picking runs synchronously over the committed layout geometry.
- **Disposal:** chart disposal is idempotent and permanent. Release listeners, observers, scheduled work, and rendering resources; ignore late asynchronous results. Repeated disposal succeeds harmlessly; later mutation requests return a disposed-instance diagnostic.
- **Ribbon order and picking:** draw blocks in supplied order; the last-drawn matching ribbon wins a pointer hit. Highlighting does not change that priority. The accessible block list makes occluded blocks selectable.
- **Schema version:** canonical datasets declare a schema version independently of dataset revision and package version. Reject unsupported versions explicitly; migrations are deliberate conversions rather than silent reinterpretation.
- **Representation:** use row-oriented public records and explicit runtime validation. Keep derived layout fields separate from biological input. Schemas and types must share one source of truth.

T04 authors the strict structural contract in [`packages/core/src/schema/`](../packages/core/src/schema). The schema compiler emits plain TypeScript checked against Zod inference and Draft 2020-12 JSON Schema consumed by the host-neutral runtime. One semantic pass validates cross-record references and retains private row indexes during preparation. See the [core interface and limits](../packages/core/README.md).

### Specification and evidence gates

The objective/contract interview decisions through Q57 and consolidated plan are confirmed. Published specifications #2–#5 define concrete conversion, API, measurement, package-consumer and environment-matrix details; `docs/planning/alpha/` retains their approved snapshot. Reversible API naming, file organization, diagnostic codes, and test mechanics remain delegated implementation choices within those contracts; substantive conflicts must return to the user. The v1 core storage decision is recorded in ADR 0006, and the alpha browser backend decision (PixiJS `8.23.0` WebGL with corrective lobe decomposition and native Canvas 2D fallback) is recorded in ADR 0007. Production core/browser implementation, the Vite demo, and independent packed tarball consumers are implemented (T04–T12), and internal-alpha sign-off (T13 `#19` / S4 `#5` / A0 `#1`) is recorded in `docs/verification/t13-alpha-verification.md` with explicit pre-public-release deferrals for non-Linux/Safari/physical-display cells.

Public interfaces accept concrete data/options, return structured results, and expose typed events. Alpha renderers return instance handles with update, selection, subscription, status, resizing, and disposal behavior. Preserve geometry for later headless/vector reuse; downloadable PNG/SVG export and one-best-hit reduction are later milestones.

## Reference source map

Reference: neighboring `../ShinySyn`, reviewed at commit `0d48d7b`.

| Source                              | Behavior to capture                                                                       |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| `www/js/synteny.js:24-767`          | Parallel/circular macro layouts, ribbon order, highlighting, and block-selection payloads |
| `www/js/synteny.js:770-857`         | Circular angles, accumulated lengths, columnar conversion, custom ribbons                 |
| `www/js/synteny.js:874-1101`        | Density bins and brushed micro-regions                                                    |
| `www/js/synteny.js:1104-1508`       | Micro-gene tracks, ribbons, axes, zoom                                                    |
| `www/js/synteny.js:1513-1682`       | Browser SVG/PNG export                                                                    |
| `www/js/synteny.js:1684-1741`       | Centering and highlighting a selected gene                                                |
| `www/js/synteny.js:1746-2128`       | Canvas dot plot, brush zoom, anchor-table events                                          |
| `server/main_view.server.R:128-345` | Anchor joins, block derivation, orientation, filtering, macro/dot payloads                |
| `server/main_view.server.R:353-435` | Micro-region selection, one-best-subject behavior, gene centering                         |
| `utils.R:12-22`                     | Chromosome extents and ordering                                                           |
| `app.R:59-63`                       | Actual application asset loading, including `synteny.min.js`                              |

Current Shiny message names to preserve in the compatibility adapter: `plotMacroSynteny`, `plotDotView`, `plotSelectedMicroSynteny`, `center_microSynteny`, and `updateChrFontSize`. Current outbound inputs include `selected_macroRegion` and `selected_anchors`.

## Implementation milestones

### 1. Behavioral baseline and contracts

- Capture actual R-to-browser payloads and expected selection outputs from the pinned reference, using a Pixi-managed installation environment. Source-based reconstructions alone do not establish reference parity.
- Establish data schemas and coordinate/identifier semantics.
- Cover empty input, duplicate/missing references, inverted blocks, equal scores, and tiny regions.
- Preserve upstream notices when source is ported. ShinySyn's MIT notice is copyright 2021 obenno; its JavaScript also attributes code to D3, SynVisio, and Observable examples. Record the specific source and license for each retained implementation.

### 2. Core plus one renderer

- Implement normalization, validation, summaries, block/region selection, and indexed gene lookup.
- Complete rendering-backend research and an agreed workload/correctness benchmark before selecting the production browser backend. SVG is not a committed browser-rendering requirement.
- Implement parallel macro layout and a browser renderer using instance-local state.
- Verify that two charts coexist, updates preserve intended selection, disposal releases resources, and input data is not mutated.

### 3. Feature parity and Shiny integration

- Add circular layout, micro view/density brush, dot plot, exports, and accessible interactions.
- Compare against reference fixtures, distinguishing intentional fixes from regressions.
- Add the Shiny adapter and validate against the real application.

### 4. Headless and agent use

- Add deterministic SVG rendering with explicit dimensions and font assumptions.
- Add CLI JSON input/output, followed by MCP tools with schemas and structured results.
- Keep large datasets/artifacts outside tool-response text; return explicit references and bounded summaries.

### 5. Release readiness

- Establish browser and Node support targets and benchmark representative datasets.
- Verify packed-package imports and declaration resolution from independent consumers.
- Confirm npm scope ownership, published documentation/examples, attribution, and versioned schema compatibility.
- Promote internally tested `dev` changes to `main` for releases.

## Primary-source guidance

- TypeScript declarations: `https://www.typescriptlang.org/docs/handbook/declaration-files/publishing.html`
- ESM and explicit exports: `https://nodejs.org/api/packages.html`
- npm workspaces: `https://docs.npmjs.com/cli/v11/using-npm/workspaces/`
- Vite browser library builds: `https://vite.dev/guide/build#library-mode`
- D3 modules: `https://d3js.org/api`
- MCP tools: `https://modelcontextprotocol.io/specification/2026-07-28/server/tools`

The earlier research memo remains in `../ShinySyn/research/standalone-typescript-library-memo.md`. This document is the SynVista-specific roadmap; it deliberately treats earlier sample API shapes as proposals.
