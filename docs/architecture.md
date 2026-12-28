# Architecture and extraction roadmap

## Direction

Build a reusable TypeScript library around a typed synteny dataset. Human-facing renderers and agent-facing operations share the same data semantics.

- **Internal Alpha (A0, T04–T13):** `packages/core` established canonical `0.1.0` validation and immutable preparation (T04), indexed summaries/lookups/selections (T06), and pure shared-scale parallel layout (T07). [ADR 0007](adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md) (T09) selected PixiJS `8.23.0` WebGL with corrective lobe decomposition and native Canvas 2D fallback from T08 hardware evidence. `packages/browser` integrated that backend with sizing/recovery, atomic updates, and accessible selection (T10–T11), and [T13 alpha verification](verification/t13-alpha-verification.md) signed off internal alpha (A0 `#1`, S4 `#5`, T13 `#19`) on Linux Radeon 8060S native Chrome 156 / Firefox 161 evidence with non-Linux/Safari/physical-display cells explicitly deferred to pre-public-release.
- **Milestone 3 (Multi-View Browser Parity & Publication Export, `#46`, M3-T01–T11, [M3 verification](verification/m3-verification.md)):** Keeping canonical schema `0.1.0` strictly unchanged, M3 extended `@axonflux/synvista-core` with `reduceOneBestHit`, pure geometry layouts for Circular, Density, Microsynteny, and Dotplot views, 23 Draft 2020-12 JSON Schemas, and zero-DOM vector SVG serializers (`serialize*Svg`); generalized `@axonflux/synvista-browser`'s ADR 0007 supervisor/viewport/tooltip seam to deliver `createCircularChart`, `createDensityChart`, `createMicroChart`, and `createDotplotChart` alongside `createParallelChart`; added `exportSvg()`/`exportPng()` on all five views plus `downloadBlob()`; introduced optional thin cross-view linking helpers (`linkDensityMicro`, `linkMacroDensityMicro`); recorded additive executed reference evidence and the M3 intentional-correction ledger in `fixtures/reference/m3/`; and upgraded `demo/` and independent packed tarball consumers (`scripts/check-packed.mjs`) across all five views. Verified on `dev` (`74f06fe`, PR `#58`) with `M3-T11` Circular/Micro visual polish and signed off on `2026-12-21` (`M3-T11` `#57`, `M3` `#46`).
- **Milestone 4 (Ecosystem adapters and R/Shiny, `#60`):** [M4 verification](verification/m4-verification.md) covers `dev` at `7fe53fe` (PR `#68`). MCscan, CLI, MCP and Shiny adapters reuse the canonical `0.1.0` contract. The [ADR 0008 bridge](adr/0008-standard-shiny-htmlwidgets-protocol.md) connects `r/` to the five browser views. All six TypeScript packages retain an acyclic dependency graph.
- **Planned (Milestone 5 & Release Readiness):** Cross-OS/Safari/physical-display verification matrices, `dev` → `main` promotion and public npm and R-universe publication. Schema `0.2.0` subfeature hierarchies and streamable HTTP MCP transport remain outside this milestone.

The November 9–10, 2026 interview confirmed Q1–Q57; `DEVELOPMENT.md` points to that history. `docs/planning/alpha/README.md` indexes the frozen alpha publication snapshot; GitHub Issues are the operational source of truth.

## Module responsibilities

```text
BED / .anchors / .lifted.anchors / .chrom.sizes / .fai
            |
     @axonflux/synvista-mcscan (host-neutral + /node)
            |
      canonical dataset (0.1.0)
            |
   @axonflux/synvista-core: validate, prepare, summarize, select,
   reduceOneBestHit, layout (5 views), serialize*Svg
        |                              |
 @axonflux/synvista-browser             @axonflux/synvista-cli & @axonflux/synvista-mcp
 (5 views, linking, SVG/PNG)   (JSON / stdio MCP / pure vector SVG)
        |
 @axonflux/synvista-shiny (ADR 0008: columnar/1, htmlwidgets, synvista:proxy)
        |
   r/ (synvista R package: synvista_dataset, widgets, proxy, linking)
```

- **Core (`packages/core`, implemented):** canonical `0.1.0` rows, runtime validation, immutable SHA-256-fingerprinted preparation, sequence summaries, qualified lookup, region/block selection, opt-in `reduceOneBestHit`, pure multi-view layouts (`layoutParallel`, `layoutCircular`, `layoutDensity`, `layoutMicro`, `layoutDotplot`), and host-neutral pure vector SVG serializers (`serializeParallelSvg`, `serializeCircularSvg`, `serializeDensitySvg`, `serializeMicroSvg`, `serializeDotplotSvg`). Its production TypeScript configuration includes `ES2022` types only (`types: []`, `skipLibCheck: false`). [ADR 0006](adr/0006-select-row-optimized-core-storage-for-v1.md) records the row-owned backend design.
- **Browser (`packages/browser`, implemented):** instance-local multi-view rendering (`createParallelChart`, `createCircularChart`, `createDensityChart`, `createMicroChart`, `createDotplotChart`), events, interaction state (hover, selection, 1D density brush, micro zoom/pan/center, 2D dotplot brush zoom), sizing, accessible controls, `exportSvg()`/`exportPng()`/`downloadBlob()`, and optional public-API linking helpers (`linkDensityMicro`, `linkMacroDensityMicro`). Runs on generalized [ADR 0007](adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md) PixiJS `8.23.0` WebGL2 primary + native Canvas 2D fallback with zero `pixi.js` types in `dist/**/*.d.ts`, and also builds a Shiny-free standalone IIFE bundle (`@axonflux/synvista-browser/bundle`, `dist/bundle/synvista-browser.js`) with embedded third-party license notices.
- **MCscan adapter (`packages/mcscan`, implemented — M4):** host-neutral `ES2022` (`types: []`, `skipLibCheck: false`) parsers (`parseBed`, `parseAnchors`, `parseChromSizes`) and ShinySyn-aligned canonical `0.1.0` derivation (`convertMcscan` with exact `BigInt` covariance orientation, unanimous exclusive `shared-pairs` lifted-group mapping, `#`-ID preservation, and opt-in numeric score definitions), paired with a separate Node file-loader subpath (`@axonflux/synvista-mcscan/node`) with fatal UTF-8 decoding and `allowRoots`/`rejectSymlinks`/`maxBytes` guards. Sequence-alignment pipeline orchestration remains a separate application concern. See [`packages/mcscan/README.md`](../packages/mcscan/README.md).
- **CLI adapter (`packages/cli`, implemented — M4+):** zero-parser-dependency Node CLI (`synvista` bin + programmatic `runCli`) supporting stdin `-`, `--out` SHA-256 receipts, `convert`, `validate`, `summarize`, `blocks`, `lookup`, `select block`, `select regions`, `reduce`, and `render` (`--format svg` pure-vector SVG across 5 views or `--format html` self-contained offline interactive HTML across 5 views + 3-panel `linked` using the build-time-copied `synvista-browser.js` asset with zero `pixi.js` npm dependency) with strict `0` / `1` / `2` exit codes. See [`packages/cli/README.md`](../packages/cli/README.md) and [`docs/usage-scenarios.md`](usage-scenarios.md).
- **MCP adapter (`packages/mcp`, implemented — M4+):** `synvista-mcp` stdio server and programmatic `createSynvistaMcpServer()` factory exposing 13 schema-validated bounded tools (`load_dataset`, `convert_mcscan`, `validate_dataset`, `summarize_dataset`, `list_blocks`, `lookup_feature`, `select_block`, `select_regions`, `reduce_one_best_hit`, `render_svg`, `render_html`, read-only inline `show_plot`, and app-only `fetch_app_dataset`) plus the offline MCP Apps (`SEP-1865`) viewer resource `ui://synvista/viewer.html` (`mimeType: "text/html;profile=mcp-app"`, `_meta.ui.csp: {}`). Uses a hybrid `datasetPath`/`datasetRef` LRU cache (retaining the validated dataset for `render_html` and `fetch_app_dataset`) with automatic stale-file invalidation, realpath-contained `--allow-root`, gated `--output-dir`/`--allow-write`, bounded inline SVG output, file-only standalone HTML export, and zero extra runtime npm dependencies via the build-time-copied `synvista-browser.js` asset. See [`packages/mcp/README.md`](../packages/mcp/README.md).
- **Shiny JS adapter (`packages/shiny`, implemented — M4, [ADR 0008](adr/0008-standard-shiny-htmlwidgets-protocol.md)):** canonical/columnar payload unpacking (`synvista-columnar/1`), idiomatic `htmlwidgets` lifecycle controller for all 5 views, namespaced Shiny inputs (`_select`, `_brush`, `_viewport`, `_focus`, `_status`), unified `synvista:proxy` message handler, declarative client-side cross-view linking registry, global-free ESM build with zero `pixi.js` `.d.ts` leaks, and self-contained IIFE bundle (`dist/bundle/synvista-shiny.js`). Sole owner of Shiny JS integration. See [`packages/shiny/README.md`](../packages/shiny/README.md).
- **R package (`r/`, implemented — M4, [ADR 0008](adr/0008-standard-shiny-htmlwidgets-protocol.md)):** idiomatic R `synvista` package providing `synvista_dataset()` (`synvista-columnar/1` tidy data-frame builder), `read_synvista_json()` (zero-reparse canonical `0.1.0` pass-through), per-view `htmlwidgets` (`synvista_parallel()`, `synvista_circular()`, `synvista_density()`, `synvista_micro()`, `synvista_dotplot()`), `synvistaOutput()`/`renderSynvista()`, pipeable `synvistaProxy()` actions, and declarative client-side linking helpers (`synvista_link_density_micro()`, `synvista_link_macro_density_micro()`), backed by deterministically synced `@axonflux/synvista-shiny` JS assets (`npm run shiny:sync:check`). See [`r/README.md`](../r/README.md).

Create additional workspace packages only when they have an implementation.

## V1 core storage decision

`packages/core` implements the CO-A `TS-row-optimized` design: owned immutable row-oriented canonical records, dense construction, typed coordinate and CSR interval-index backing, typed adjacency and selection backing, and pure multi-view geometry/SVG generation. `docs/adr/0006-select-row-optimized-core-storage-for-v1.md` records the CO-D decision and evidence boundary. The private experiment remains qualification evidence rather than a production package dependency.

V1 has one core backend. Compact ownership, Arrow, and Parquet/DuckDB are not release alternatives or automatic fallbacks. Persisted execution may be reconsidered in a later contract when memory-constrained workloads justify its latency and API trade-offs; the current canonical-object preparation and complete materialization operations are not end-to-end bounded-memory paths.

The agreed rendering boundary keeps geometry, biological selections, and vector SVG serialization in `@axonflux/synvista-core` while `@axonflux/synvista-browser` owns rendering resources, interactive viewport/brush/zoom controls, offscreen Canvas 2D PNG rasterization, and visual hit testing. Per [ADR 0007](adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md), all five browser views share the generalized PixiJS `8.23.0` WebGL2 backend (with corrective lobe decomposition for self-crossing reverse ribbons/chords and batched point geometry for dotplots) plus automatic native Canvas 2D fallback on initialization failure or runtime `webglcontextlost`, preserving dataset and selection and reporting backend transitions. If Canvas also fails, views enter `render-error` while retaining accessible semantic controls. See `docs/research/rendering-backends.md`, `experiments/renderer-benchmark/REPORT.md`, and `docs/verification/t13-alpha-verification.md`.

## Data contract decisions

### Confirmed semantics

- **Coordinates:** zero-based, half-open `[start, end)` intervals with length `end - start`. Require nonnegative safe-integer coordinates and positive-length annotation-feature and block spans. Zero-width sites are outside the `0.1.0` contract. Legacy inclusive-style arithmetic is recorded in captured-versus-corrected fixtures; see `docs/adr/0001-canonical-half-open-intervals.md`.
- **Annotation features:** the canonical record represents an annotation feature with an explicit kind (`gene`, `transcript`, `unknown`, etc.) and one contiguous span in `0.1.0`. Exon/transcript subfeature hierarchies are deferred to `0.2.0`. Feature overlaps are valid, including same-strand overlaps.
- **Identity:** reference-sequence IDs are scoped to a genome assembly; feature IDs are scoped to an annotation set belonging to an assembly. Each query/subject role references an assembly and annotation set. Display labels do not establish identity; see `docs/adr/0002-assembly-annotation-and-role-identities.md`.
- **Sequence extents:** full sequence length is optional and distinct from feature-only observed extent. Use full lengths when supplied; otherwise use an explicitly labeled data extent covering supplied annotation features and declared block intervals for that role. Keep observed extent separate; coordinates exceeding a known full length are invalid.
- **Validation:** reject invalid canonical datasets with structured record/field/reason diagnostics. Duplicate identifiers within their namespace and unresolved references are errors. Features without anchor matches remain valid; core never silently discards or repairs records.
- **Blocks:** each block connects one contiguous query interval to one contiguous subject interval, each on a single reference sequence, with ascending bounds on both sides.
- **Dataset and block identity:** each dataset has an explicit identity and revision. Block IDs are unique within a dataset and stable across reordering/filtering. Selection references identify the dataset revision they describe.
- **Anchor evidence:** an anchor pair is one ordered query/subject feature relationship with separate source observations; see `docs/adr/0004-anchor-pairs-and-source-observations.md`.
- **Pair and observation identity:** canonical pairs are unique by ordered, fully qualified feature endpoints. Observations have separate identities; duplicate canonical pair records are invalid.
- **Source mapping and membership:** explicit membership records cite supporting observations and permit an anchor pair to belong to zero, one, or multiple blocks. Declared members may extend outside block bounds and report `contained`, `overlapping`, or `outside` relations; see `docs/adr/0005-block-bounds-independent-of-supporting-members.md`.
- **Membership coverage:** each block declares `complete`, `partial`, or `unavailable` membership evidence.
- **Provenance:** support file-derived, manual, and synthetic origins while explicitly retaining unknown metadata.
- **Scores and opt-in one-best-hit reduction (M3):** retain raw scores and all tied pairs in the canonical dataset. Opt-in `reduceOneBestHit` requires an explicit `scoreDefinitionId`, supports optional `sourceId` filtering, derives or requires explicit `direction` (`"higher-is-better"` | `"lower-is-better"`), aggregates multiple finite observations per pair using the pair's best score, defaults `missingScore` to `"rank-last"` (configurable `"exclude"`), and defaults `ties` to `"canonical-first"` (configurable `"keep-all-ties"`), returning audit counts.
- **Orientation and strand:** block orientation (`forward`, `reverse`, `unknown`) is independent of feature strand (`forward`, `reverse`, `unknown`). Unknown orientations and strands receive distinct visual treatments and explicit labels.
- **Sequence order:** each comparison role preserves its supplied sequence-list order through layouts and updates unless explicitly subset/ordered.
- **Region vs block selection:** `selectBlock` returns declared block membership; `selectRegions` selects features and anchor pairs by genomic interval (`contained` default or positive-width `overlap`). See `docs/adr/0003-declared-block-membership-and-region-selection.md`.
- **View scale defaults:** Parallel and Circular default to a shared base-pair scale (Circular offers opt-in `half-circle` allocation); Microsynteny defaults to `independent` per-track fit (with opt-in `shared` base-pair scale); Density bins continuously without hiding `<100`-feature or `0`-feature regions; Dotplot emits compact `viewportchange` events paired with on-demand `getVisiblePairIds` / `queryVisiblePairs` lookups instead of cloning full anchor arrays per zoom.
- **Export & linking (M3):** `serialize*Svg` produces standalone pure vector SVG with zero `<foreignObject>` and strict XML escaping (`serializeDotplotSvg` guards dense point clouds via `maxVectorPoints` + `overflowPolicy`). Browser `exportPng()` renders offscreen Canvas 2D with crisp labels/ticks/axes independent of WebGL `preserveDrawingBuffer`. Cross-view linking helpers (`linkDensityMicro`, `linkMacroDensityMicro`) remain optional and strictly consume public chart APIs with monotonic async generation fencing and brush↔center loop guards.
- **Atomic updates, immutable revisions, selection continuity, and disposal:** validate candidates before commit; preserve selection across valid revision updates (`revision-refresh`); reject `(datasetId, revision)` fingerprint reuse (`revision-fingerprint-mismatch`); dispose idempotently and permanently.
- **Schema version:** canonical datasets declare `schemaVersion: "0.1.0"` independently of dataset revision and package version. Single Zod 4 authoring source in [`packages/core/src/schema/`](../packages/core/src/schema) generates plain TypeScript types and 23 Draft 2020-12 JSON Schemas.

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

> **Superseded by [ADR 0008](adr/0008-standard-shiny-htmlwidgets-protocol.md):** Legacy ShinySyn message names (`plotMacroSynteny`, `plotDotView`, `plotSelectedMicroSynteny`, `center_microSynteny`, `updateChrFontSize`), outbound inputs (`selected_macroRegion`, 11-column `selected_anchors`), and DOM IDs (`#marcoSynteny_download`) are intentionally dropped in favor of `@axonflux/synvista-shiny`'s standard `htmlwidgets` + `synvista:proxy` + namespaced input protocol.

## Implementation milestones

### 1. Behavioral baseline and contracts (Done — A0)

- Captured real R-to-browser payloads and expected selection outputs from pinned ShinySyn (`0d48d7b`) via Pixi (`fixtures/reference/compact/`, `fixtures/reference/full/`).
- Established canonical `0.1.0` schemas, coordinate/identifier semantics, and ADRs 0001–0005.
- Preserved upstream notices (ShinySyn MIT copyright 2021 obenno, D3, SynVisio, Observable attributions).

### 2. Core plus first parallel renderer (Done — A0)

- Implemented validation, immutable preparation, summaries, lookups, block/region selections, CSR indexing (ADR 0006), and parallel macro layout in `@axonflux/synvista-core`.
- Completed T08 hardware benchmark and selected PixiJS `8.23.0` WebGL2 with corrective lobe decomposition + Canvas 2D fallback (ADR 0007).
- Delivered `createParallelChart`, independent multi-chart lifecycle/recovery, demo, packed consumers, and signed off T13 internal alpha verification.

### 3. Multi-view browser parity and publication export (Done — M3, signed off `2026-12-21`)

- Recorded additive M3 executed reference fixtures and the 7-entry M3 intentional-correction ledger (`fixtures/reference/m3/`).
- Generalized `@axonflux/synvista-browser` renderer supervisor, viewport host, and tooltip seam across all five views.
- Delivered `reduceOneBestHit`, `layoutCircular`, `layoutDensity`, `layoutMicro`, `layoutDotplot`, and pure vector `serialize*Svg` serializers (23 Draft 2020-12 schemas) in `@axonflux/synvista-core`.
- Delivered `createCircularChart`, `createDensityChart`, `createMicroChart`, `createDotplotChart`, `exportSvg()`/`exportPng()`/`downloadBlob()`, optional `linkDensityMicro`/`linkMacroDensityMicro`, multi-view linked demo, full packed tarball consumer coverage, and consolidated verification in [docs/verification/m3-verification.md](verification/m3-verification.md).

### 4. Ecosystem adapters, R/Shiny integration, and headless workflows (Done — M4, signed off `2026-12-23`)

The [M4 verification report](verification/m4-verification.md) links each implementation ticket to its tests and records the remaining platform and publication requirements.

- Delivered `@axonflux/synvista-mcscan` (host-neutral parsers + `/node` file loader) without altering sealed T03/T05 fixture bytes.
- Delivered `@axonflux/synvista-cli` (`synvista` JSON and pure-vector SVG CLI) and `@axonflux/synvista-mcp` (`synvista-mcp` stdio server and 10 bounded schema-validated tools).
- Accepted [ADR 0008](adr/0008-standard-shiny-htmlwidgets-protocol.md) and delivered `@axonflux/synvista-shiny` (canonical + `synvista-columnar/1` wire transport, `htmlwidgets` bridge, `synvista:proxy`, linking registry, dual ESM + IIFE artifacts) and `r/` (`synvista` R package with deterministic asset sync).
- `synvista_dataset()` derives an omitted or `NULL` revision from the normalized columnar data. Explicit revisions and canonical JSON keep their supplied identities. Charts reject conflicting content under the same dataset ID and revision.
- Integrated live Shiny Playwright E2E (`tests/shiny-e2e/`), 6-package packed tarball consumers (`scripts/check-packed.mjs`), and R+Node GitHub Actions CI (`.github/workflows/ci.yml`).

### 5. Visualization quality, documentation, and first public release (Done — M5, `v0.1.0`)

The [M5 verification report](verification/m5-verification.md) and [M5-T05 platform matrix](verification/m5-platforms.md) consolidate `#70`–`#77` and live public verification of `v0.1.0` (`c1d4d57`).

- Audited five-view usability (`#71`), verified publication exports and keyboard/responsive controls (`#72`), and added pre-commit option diagnostics and Shiny error recovery (`#73`).
- Delivered the versioned Astro Starlight guide (`/synvista/v0.1.0/`), R `pkgdown` site (`/synvista/r/`), 6 bundled examples (`@axonflux/synvista-core/examples/*`, `synvista example`, `synvista_example()`), standalone offline HTML (`@axonflux/synvista-browser/bundle`, CLI `--format html`, MCP `render_html`), read-only MCP Apps inline viewer (`ui://synvista/viewer.html`, 13 tools), 5-view `showControls`/`showSummary` toggles, and non-looping Shiny auto-height (`#74`).
- Published `v0.1.0` across GitHub Releases (`SHA256SUMS`), all six public `@axonflux/synvista-*` npm packages (`latest`), GitHub Pages, and R-universe (`obenno.r-universe.dev`), plus SHA-pinned OIDC publishing in `.github/workflows/release.yml` (`#76`, `#77`).
- Qualified native Linux/Windows/macOS browsers (`#75`, closed `2026-12-28` under explicit maintainer amendment); landed the `probeWebGL2Health()` pre-lost WebGL2 guard on `dev` (`bc6d759`) for `v0.1.1`.

### 6. Post-M5 follow-up (Planned — `v0.1.1+`)

- Promote `dev` (`probeWebGL2Health()` Safari WebGL2 fallback guard) to `main` and cut `v0.1.1`; run physical-display Linux, bare-metal Mac Safari Metal WebGL2, and external researcher usability sessions when hardware/participants are available.
- Evaluate canonical schema `0.2.0` exon/transcript subfeature hierarchies, additional genomics parsers (`.simple`/`.anchors.new`/GFF3/GTF/BLAST), headless PNG in CLI/MCP, Streamable HTTP MCP with remote auth/TLS, and CRAN submission if required by downstream workloads.

## Primary-source guidance

- TypeScript declarations: `https://www.typescriptlang.org/docs/handbook/declaration-files/publishing.html`
- ESM and explicit exports: `https://nodejs.org/api/packages.html`
- npm workspaces: `https://docs.npmjs.com/cli/v11/using-npm/workspaces/`
- Vite browser library builds: `https://vite.dev/guide/build#library-mode`
- D3 modules: `https://d3js.org/api`
- MCP tools: `https://modelcontextprotocol.io/specification/2026-07-28/server/tools`

The earlier research memo remains in `../ShinySyn/research/standalone-typescript-library-memo.md`. This document is the SynVista-specific roadmap; post-M4/M5 items remain proposals until implemented.
