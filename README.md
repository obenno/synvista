# SynVista

**Synteny visualization for humans and agents.**

[Preview the research guide](docs/site/README.md) · [Usage scenarios](docs/usage-scenarios.md) · [Open the local site](http://127.0.0.1:4178/synvista/) after `npm ci`, `npm ci --prefix docs/site`, `npm run docs:build` and `npm run docs:preview` with Node 24. Visualize prepared results from MCscan or a compatible tool. Explore four [gallery examples](http://127.0.0.1:4178/synvista/v0.1.0/gallery.html): macrosynteny, microsynteny, linked plots with gene density and a whole-genome dotplot. Compare declared and regional support or try the TypeScript, CLI, MCP and R/Shiny examples.

SynVista is the standalone TypeScript and R/Shiny extraction of ShinySyn's synteny visualization workflows. Its architecture centers on a shared, host-neutral canonical `0.1.0` data model (`@synvista/core`) feeding six TypeScript workspace packages (`core`, `browser`, `mcscan`, `shiny`, `cli`, `mcp`) and an in-repo R package (`r/` `synvista`) with an acyclic dependency graph (`core <- mcscan <- cli / mcp`; `core + browser <- shiny -> r/`).

**Milestone 4 was signed off on `dev` at `7fe53fe` on 2026-12-23.** The [M4 verification report](docs/verification/m4-verification.md) records acceptance evidence, package hashes and remaining release requirements. The six npm packages and R package now target `0.1.0` for local rehearsal. Canonical schema `0.1.0` has its own version. npm scope permissions and release approval remain pending.

`@synvista/core` validates data, prepares immutable snapshots, indexes queries and provides `reduceOneBestHit`, five pure layouts and zero-DOM SVG serializers. `@synvista/browser` provides five interactive charts, optional linking, and SVG/PNG export using the [ADR 0007 renderer](docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md).

M4 adds host-neutral MCscan parsers and a Node file loader, the `synvista` CLI, the `synvista-mcp` stdio server and the [ADR 0008 Shiny bridge](docs/adr/0008-standard-shiny-htmlwidgets-protocol.md). The [R package](r/README.md) supports tidy tables, automatic dataset revisions, `synvistaProxy()` and client-side linking.

## Setup & Commands

Use Node.js 24 (see `.nvmrc`) and npm (`packageManager: npm@11.17.0`). The declared minimum Node.js version is `22.12.0`. R package development uses the isolated `r/pixi.toml` manifest (`R 4.4.3`) so root `pixi.toml` and `pixi.lock` remain untouched.

```sh
npm ci
npm run check             # Prettier formatting, workspace/demo/test typecheck, schema drift check
npm run build             # Compile all 6 workspaces (ESM + .d.ts + source maps + Shiny IIFE bundle)
npm run shiny:sync        # Sync @synvista/shiny browser bundle into r/inst/htmlwidgets/lib/synvista/
npm run shiny:sync:check  # Fail if synced R htmlwidgets JS bundle drifted from @synvista/shiny
npm run pack:check        # Tarball inventory dry-run across all 6 workspaces
npm test                  # Vitest suite across core, browser, mcscan, cli, mcp, shiny, demo, fixtures
npm run fixtures:check    # Committed manifest/hash/JSON integrity check (read-only)
npm run demo              # Launch local Vite multi-view linked demo (http://127.0.0.1:5173)
npm run demo:build        # Build production multi-view demo bundle into demo/dist/
# Install browsers associated with the pinned Playwright version, not @latest:
npm exec -- playwright install chromium firefox webkit
npm run test:browser      # Playwright tests across all 5 browser views, linking, exports, and demo
npm run test:shiny-e2e    # Live Shiny Playwright E2E against the r/ synvista package
npm run test:packed-core  # Independent external @synvista/core tarball consumer (NodeNext, ES2022)
npm run test:packed       # Independent 6-package tarball consumers (TS, Node, CLI, MCP, Vite+Playwright)
# Isolated R package checks (leaves root pixi.toml/pixi.lock untouched):
pixi run --manifest-path r/pixi.toml test   # R testthat unit tests
pixi run --manifest-path r/pixi.toml check  # R CMD build + R CMD check --no-manual
```

`npm run format` formats the workspace. Each TypeScript package emits ESM JavaScript, TypeScript declarations (`.d.ts`), declaration maps (`.d.ts.map`), and source maps (`.js.map`) into its own `dist/` directory.

The [CI workflow](.github/workflows/ci.yml) runs two Node jobs and one R/Shiny job on pull requests to `dev` and pushes to `dev`:

- **`checks`** (`ubuntu-24.04`, Node `22.12.0` and Node `24`): `check`, `build`, `shiny:sync:check`, `pack:check`, `test`, `fixtures:check`, `demo:build`, `test:packed-core`, Playwright `test:browser` (Chromium, Firefox, WebKit), and 6-package `test:packed`.
- **`r-shiny`** (`ubuntu-24.04`, Node `24` + R via SHA-pinned `r-lib/actions`): `build`, `shiny:sync:check`, the required R-to-TypeScript wire contract test, `testthat::test_local("r")`, `R CMD build` + `R CMD check --no-manual` (failing on any ERROR or WARNING), and live Shiny Playwright `test:shiny-e2e` across Chromium, Firefox, and WebKit.

## Workspace & Packages

| Package / Directory | Responsibility                                                                                                                            | Documentation                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `@synvista/core`    | Host-neutral validation, immutable preparation, queries, one-best-hit, 5 layouts, pure SVG export                                         | [Core API & schema contract](packages/core/README.md)      |
| `@synvista/browser` | 5 independent ADR 0007 browser charts, optional cross-view linking, SVG/PNG export & download helper                                      | [Browser API & color contract](packages/browser/README.md) |
| `@synvista/mcscan`  | Host-neutral MCscan BED/`.anchors`/`.lifted.anchors`/`.chrom.sizes`/`.fai` parsers + `/node` file loader                                  | [MCscan parser & Node loader](packages/mcscan/README.md)   |
| `@synvista/cli`     | Zero-parser-dependency `synvista` CLI (`convert`, `validate`, `summarize`, queries, `reduce`, `render` SVG & interactive HTML)            | [CLI subcommands & exit codes](packages/cli/README.md)     |
| `@synvista/mcp`     | `synvista-mcp` stdio MCP server & factory with 13 tools (`render_svg`, `render_html`, MCP Apps `show_plot` + `ui://synvista/viewer.html`) | [MCP tools & security model](packages/mcp/README.md)       |
| `@synvista/shiny`   | ADR 0008 `htmlwidgets`/Shiny JS bridge, `synvista-columnar/1` unpacker, `synvista:proxy`, linking registry                                | [Shiny JS bridge & wire spec](packages/shiny/README.md)    |
| `r/` (`synvista`)   | Idiomatic R `htmlwidgets` + Shiny bindings, `synvista_dataset()`, `read_synvista_json()`, `synvistaProxy()`                               | [R package guide](r/README.md)                             |
| `demo/`             | Multi-view linked Vite demo (Parallel ↔ Circular, Density + Micro, Dotplot, badges, SVG/PNG export)                                       | `npm run demo` / `npm run demo:build`                      |

### Quick API Summary

- **`@synvista/core`** (`ES2022`, `types: []`, `skipLibCheck: false`, zero DOM/Node/WebCrypto/Zod runtime deps):
  - `validateDataset(input)` / `prepareDataset(input)` — strict canonical `schemaVersion: "0.1.0"` validation and immutable SHA-256-fingerprinted handle creation.
  - `summarizeDataset(prepared)` / `listBlocks(prepared)` / `lookupFeature(prepared, ref)` / `selectBlock(prepared, blockId)` / `selectRegions(prepared, request)` / `reduceOneBestHit(prepared, request)`.
  - Pure layouts (`layoutParallel`, `layoutCircular`, `layoutDensity`, `layoutMicro`, `layoutDotplot`) and pure vector SVG serializers (`serializeParallelSvg`, `serializeCircularSvg`, `serializeDensitySvg`, `serializeMicroSvg`, `serializeDotplotSvg` with `maxVectorPoints` + `overflowPolicy`).
  - Shipped Draft 2020-12 JSON Schemas under `@synvista/core/schemas/*.schema.json` (23 assets).
- **`@synvista/browser`** (browser-global-free on bare ESM import; lazy-loads `pixi.js@8.23.0`; zero `pixi.js` types in `dist/**/*.d.ts`; standalone IIFE via `@synvista/browser/bundle`):
  - Independent chart factories (`createParallelChart`, `createCircularChart`, `createDensityChart`, `createMicroChart`, `createDotplotChart`), per-chart `exportSvg()` / `exportPng()`, `downloadBlob()`, and optional linking helpers (`linkDensityMicro`, `linkMacroDensityMicro`).
- **`@synvista/mcscan`** (host-neutral `ES2022`, `types: []`, `skipLibCheck: false` root + `@synvista/mcscan/node` file loader):
  - `parseBed`, `parseAnchors`, `parseChromSizes`, `convertMcscan`, `sha256Utf8` (exact `BigInt` centered rank-covariance orientation, unanimous exclusive `shared-pairs` lifted mapping, `#`-ID preservation, opt-in numeric score definitions); `/node` adds `readUtf8File`, `loadBedFile`, `loadAnchorsFile`, `loadChromSizesFile`, `loadMcscanFiles` with fatal UTF-8 decoding and `allowRoots`/`rejectSymlinks`/`maxBytes` guards.
- **`@synvista/cli`** (`synvista` binary + programmatic `runCli()`):
  - Composable `stdin` (`-`) / file / `--out` SHA-256 receipt workflow across `convert`, `validate`, `summarize`, `blocks`, `lookup`, `select block`, `select regions`, `reduce`, and `render <parallel|circular|density|micro|dotplot|linked>` (`--format svg` pure vector SVG or `--format html` self-contained offline interactive HTML, exit codes `0` / `1` / `2`).
- **`@synvista/mcp`** (`synvista-mcp` stdio binary + `createSynvistaMcpServer()`):
  - 13 schema-validated MCP tools (`load_dataset`, `convert_mcscan`, `validate_dataset`, `summarize_dataset`, `list_blocks`, `lookup_feature`, `select_block`, `select_regions`, `reduce_one_best_hit`, `render_svg`, `render_html`, read-only MCP Apps `show_plot`, and app-only `fetch_app_dataset`) plus the offline `ui://synvista/viewer.html` (`SEP-1865`) viewer resource, bounded pagination, realpath-contained `--allow-root`, gated `--output-dir` / `--allow-write`, inline SVG byte cap, file-only standalone HTML export, and automatic file-change cache invalidation.
- **`@synvista/shiny` & `r/` (`synvista`)** ([ADR 0008](docs/adr/0008-standard-shiny-htmlwidgets-protocol.md), zero `pixi.js` `.d.ts` leaks):
  - Accepts canonical `0.1.0` JSON (`read_synvista_json()` zero-reparse pass-through) and fast `synvista-columnar/1` envelopes (`synvista_dataset()`).
  - R exports `synvista_parallel()`, `synvista_circular()`, `synvista_density()`, `synvista_micro()`, `synvista_dotplot()`, `synvistaOutput()`, `renderSynvista()`, `synvistaProxy()` (`synvista_update`, `synvista_select_block`, `synvista_set_brush`, `synvista_clear_brush`, `synvista_center_feature`, `synvista_set_viewport`, `synvista_reset_zoom`, `synvista_export`), and client-side linking (`synvista_link_density_micro`, `synvista_link_macro_density_micro`).

### Quick Usage Examples

#### CLI Pipeline (`@synvista/cli`)

```sh
synvista convert \
  --query-bed query.bed \
  --subject-bed subject.bed \
  --seed seed.anchors \
  --lifted lifted.anchors \
  --query-chrom-sizes query.chrom.sizes \
  --subject-chrom-sizes subject.fai \
  | synvista validate - --pass-through \
  | synvista render parallel - --width 1200 --height 640 --out macro.svg
```

#### MCP Stdio Server (`@synvista/mcp`)

```sh
synvista-mcp --allow-root /path/to/datasets --output-dir /path/to/figures
```

#### R / Shiny Dashboard (`r/` `synvista`)

```r
library(shiny)
library(synvista)

ds <- synvista_dataset(
  assemblies = data.frame(id = c("aq", "as")),
  sequences = data.frame(assembly_id = c("aq", "as"), id = c("Q1", "S1"), length = c(1000L, 1200L))
)

ui <- fluidPage(
  synvistaOutput("macro_plot", height = "320px"),
  synvistaOutput("density_plot", height = "150px"),
  synvistaOutput("micro_plot", height = "280px")
)

server <- function(input, output, session) {
  output$macro_plot <- renderSynvista({
    synvista_parallel(
      ds,
      links = synvista_link_macro_density_micro("macro_plot", "density_plot", "micro_plot", initial_brush = "full")
    )
  })
  output$density_plot <- renderSynvista({ synvista_density(ds) })
  output$micro_plot <- renderSynvista({ synvista_micro(ds) })
}
```

#### Browser Multi-View Linking & Export (`@synvista/core` + `@synvista/browser`)

```ts
import { prepareDataset, type SyntenyDataset } from "@synvista/core";
import {
  SHINYSYN_CHART_STYLE,
  createCircularChart,
  createDensityChart,
  createMicroChart,
  downloadBlob,
  linkMacroDensityMicro,
} from "@synvista/browser";

const prepared = prepareDataset(dataset as SyntenyDataset);
if (!prepared.ok) throw new Error(prepared.diagnostics[0]?.message);

const macroRes = await createCircularChart(macroEl, {
  ...SHINYSYN_CHART_STYLE,
  dataset: prepared.value,
  label: "Macro Synteny",
});
const densityRes = await createDensityChart(densityEl, {
  dataset: prepared.value,
  label: "Feature Density",
});
const microRes = await createMicroChart(microEl, {
  dataset: prepared.value,
  label: "Microsynteny",
  queryRegion: defaultRegion,
});

if (macroRes.ok && densityRes.ok && microRes.ok) {
  const link = linkMacroDensityMicro({
    macro: macroRes.value,
    density: densityRes.value,
    micro: microRes.value,
    dataset: prepared.value,
    initialBrush: { kind: "full" },
  });

  const svg = macroRes.value.exportSvg({ title: "Circular Macro Synteny" });
  if (svg.ok) downloadBlob(svg.value.svg, "macro-circular.svg");

  const png = await microRes.value.exportPng({ scale: 2 });
  if (png.ok) downloadBlob(png.value.blob, "microsynteny.png", "image/png");

  // Disposing the link unsubscribes coordination listeners without disposing charts.
  link.dispose();
}
```

## Coordinate & Extent Conventions

- **Zero-based half-open intervals `[start, end)`:** All canonical coordinates are nonnegative safe integers with span length `end - start`. Boundary-touching intervals do not overlap; zero-width spans are invalid.
- **Sequence extents:** Layouts and semantic summaries distinguish **full length** (`[0, length)` when supplied), **data extent** (smallest span covering supplied annotation features and declared blocks), and **unavailable extent** (reported semantically with no fabricated track).
- **Shared scale & opt-in modes:** Parallel and Circular macro views default to a shared base-pair scale so equal genomic spans render with equal width/arc length. Circular offers opt-in `arcAllocation: "half-circle"` for ShinySyn parity; Microsynteny defaults to `scaleMode: "independent"` with opt-in `"shared"`.
- **Unknown orientation & strand:** Unknown block orientations render as uncrossed dashed envelopes labeled `"orientation unknown"`; unknown feature strands use distinct neutral styling rather than claiming forward strand.

## Current Limits & Post-M4 / M5 Scope

- **Schema `0.1.0` boundary:** Canonical schema `0.2.0` exon/transcript subfeature hierarchies remain deferred post-M4.
- **ADR 0008 Shiny protocol boundary:** Legacy ShinySyn wire-protocol quirks (`plotMacroSynteny`, `plotDotView`, `plotSelectedMicroSynteny`, `center_microSynteny`, `updateChrFontSize`, `selected_macroRegion`, 11-column `selected_anchors`, `#marcoSynteny_download`) are intentionally dropped in favor of idiomatic `htmlwidgets`, `synvista:proxy`, and namespaced Shiny inputs.
- **Genomics formats & R ingestion:** `@synvista/mcscan` covers BED 4–6, `.anchors`, `.lifted.anchors`, and `.chrom.sizes`/`.fai`; additional formats (`.simple`, `.anchors.new`, GFF3/GTF, BLAST/LAST) and sequence-alignment orchestration are out of scope. The `r/` package ingests canonical `0.1.0` JSON (`read_synvista_json()`) or tidy R data frames (`synvista_dataset()`) rather than duplicating MCscan parsing in R.
- **Headless export & MCP transport:** `@synvista/cli` and `@synvista/mcp` render pure vector SVG only (no headless PNG rasterization). `@synvista/mcp` supports stdio and programmatic in-memory/custom transports in M4; streamable HTTP and remote authentication/TLS remain post-M4.
- **Backend fallback policy:** A chart instance that falls back from WebGL2 to Canvas 2D stays on Canvas 2D for its lifetime (no automatic GPU retry).
- **Platform verification & M5 release gates:** Automated Playwright tests cover Chromium/Firefox/WebKit in CI (local Linux WebKit requires system `libavif16` / `gstreamer1.0-libav`). Production Linux Radeon 8060S native Chrome 156 & Firefox 161 internal-alpha verification is recorded in [docs/verification/t13-alpha-verification.md](docs/verification/t13-alpha-verification.md); native Windows/macOS Chrome/Firefox, macOS Safari, physical-display matrices, `dev` → `main` promotion, and public npm and R-universe publication remain gated to Milestone 5.
- **Packaging:** The workspace root stays private. `npm run test:packed` verifies local archive installs in external consumers. See the [release runbook](docs/release.md) for the seven-archive rehearsal and approval requirements.

## Documentation

- [Architecture and extraction roadmap](docs/architecture.md)
- [ADR 0008: Standard Shiny & htmlwidgets protocol](docs/adr/0008-standard-shiny-htmlwidgets-protocol.md)
- [Core API & schema contract](packages/core/README.md)
- [Browser API, linking, & export contract](packages/browser/README.md)
- [MCscan parser & Node loader](packages/mcscan/README.md)
- [CLI subcommands & exit codes](packages/cli/README.md)
- [MCP server tools & security model](packages/mcp/README.md)
- [Shiny JS bridge & columnar wire spec](packages/shiny/README.md)
- [R `synvista` package guide](r/README.md)
- [Test seams and pinned browser setup](tests/README.md)
- [Fixture provenance requirements](fixtures/README.md)
- [M3 consolidated verification report](docs/verification/m3-verification.md)
- [M3 extended reference evidence & correction ledger](fixtures/reference/m3/README.md)
- [Name-check evidence](docs/name-check.md)
- [Implementation records](DEVELOPMENT.md)
- [Agent contribution instructions](AGENTS.md)

## Branches

`dev` is the integration branch; create feature branches from `dev` and target pull requests there. Promote tested changes from `dev` to the release branch, `main`.

## Origins

The reference implementation is the neighboring `../ShinySyn` repository, reviewed at commit `0d48d7b`. Its rendering lives in `www/js/synteny.js`; data preparation lives in `server/main_view.server.R` and `utils.R`.

ShinySyn publication: Zhixia Xiao and Hon-Ming Lam, _ShinySyn: a Shiny/R application for the interactive visualization and integration of macro- and micro-synteny data_, Bioinformatics (2022), DOI `10.1093/bioinformatics/btac503`.

## License

MIT. Preserve the original ShinySyn copyright and third-party attributions when porting source code; see the extraction roadmap.
