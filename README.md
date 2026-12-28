# <img src="demo/mark.svg" alt="" width="34" height="34" align="absmiddle" /> SynVista

**Interactive comparative-genomics synteny visualization for browsers, R/Shiny, CLI pipelines, and AI agents.**

[Documentation & Live Gallery](https://obenno.github.io/synvista/) · [R Package Docs (`pkgdown`)](https://obenno.github.io/synvista/r/) · [R-universe (`synvista`)](https://obenno.r-universe.dev/synvista) · [GitHub Releases](https://github.com/obenno/synvista/releases)

SynVista validates, queries, and visualizes synteny across scales—from whole-genome dotplots and macro-synteny ribbons (parallel or circular) down to 1D density brushing and gene-level microsynteny. A single host-neutral canonical `0.1.0` data contract (`@axonflux/synvista-core`) powers six npm packages and an idiomatic R `htmlwidgets` / Shiny package (`synvista`) with zero Node.js required for R users.

## Five Interactive Views

- **Parallel & Circular Macrosynteny** — shared base-pair scale by default (plus optional `half-circle` circular layout), crisp forward/reverse/unknown orientation geometry, keyboard navigation, and selection continuity.
- **1D Feature & Anchor Density** — heatmap or bar tracks with continuous or bin-snapped brushing.
- **Microsynteny** — zoomed local gene order, strand-aware arrow/rectangle glyphs, flush ribbons, and feature centering.
- **Whole-Genome Dotplot** — 2D brush zoom, hover inspection, uniform/orientation/score coloring, and 100k-pair responsiveness.
- **Cross-View Linking & Exports** — opt-in Macro → Density → Micro coordination plus vector SVG, 2× PNG, and self-contained offline interactive HTML exports.

## Choose Your Workflow

| Workflow                           | Install                                                                                 | Primary Entrypoint                                                                                                              |
| ---------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **R / Shiny / Quarto**             | `pak::repo_add(obenno = "https://obenno.r-universe.dev"); pak::pkg_install("synvista")` | `synvista_parallel()`, `synvista_circular()`, `synvista_density()`, `synvista_micro()`, `synvista_dotplot()`, `synvistaProxy()` |
| **Shell Pipelines & Offline HTML** | `npm install -g @axonflux/synvista-cli`                                                 | `synvista convert`, `validate`, `select`, `render` (`--format svg` / `--format html`), `example`                                |
| **AI Agents (MCP & MCP Apps)**     | `npm install -g @axonflux/synvista-mcp`                                                 | `synvista-mcp` stdio server (13 tools + inline `show_plot` viewer `ui://synvista/viewer.html`)                                  |
| **Browser & TypeScript Apps**      | `npm install @axonflux/synvista-core @axonflux/synvista-browser`                        | `prepareDataset()`, `create*Chart()`, `linkMacroDensityMicro()`, `exportSvg()` / `exportPng()`                                  |
| **MCscan Parsers (JS/TS)**         | `npm install @axonflux/synvista-core @axonflux/synvista-mcscan`                         | `parseBed()`, `parseAnchors()`, `parseChromSizes()`, `convertMcscan()`, `@axonflux/synvista-mcscan/node`                        |

See [Usage Scenarios](docs/usage-scenarios.md) and the [Setup Guide](https://obenno.github.io/synvista/v0.2.0/setup.html) for full details.

## Quick Starts

### R & Shiny

```r
install.packages("pak")
pak::repo_add(obenno = "https://obenno.r-universe.dev")
pak::pkg_install("synvista")

library(synvista)
ds <- read_synvista_json(synvista_example("mixed-orientations.json"))
synvista_parallel(ds)
```

Explore all five views, styling, and live `synvistaProxy()` Shiny apps in the [R `pkgdown` documentation](https://obenno.github.io/synvista/r/).

### CLI (SVG & Self-Contained Interactive HTML)

```sh
npm install -g @axonflux/synvista-cli

# Copy the 6 bundled example datasets into the current directory
synvista example copy .

# Convert MCscan BED + anchors -> canonical JSON -> SVG
synvista convert \
  --query-bed mcscan-query.bed \
  --subject-bed mcscan-subject.bed \
  --seed mcscan-seed.anchors \
  | synvista render parallel - --out macro.svg

# Render a self-contained offline 3-panel interactive HTML explorer
synvista render linked linked-inversion.json --format html --out explorer.html
```

### AI Agents (MCP Server)

```sh
npm install -g @axonflux/synvista-mcp
synvista-mcp --allow-root /path/to/datasets --output-dir /path/to/figures
```

`synvista-mcp` exposes 13 schema-validated tools (dataset loading, MCscan conversion, summaries, queries, `render_svg`, file-only `render_html`, and read-only MCP Apps `show_plot` backed by the offline `ui://synvista/viewer.html` viewer) with strict root containment and write gating.

### TypeScript & Browser

```ts
import { prepareDataset } from "@axonflux/synvista-core";
import dataset from "@axonflux/synvista-core/examples/mixed-orientations.json" with { type: "json" };
import { createParallelChart } from "@axonflux/synvista-browser";

const prepared = prepareDataset(dataset);
if (!prepared.ok) throw new Error(prepared.diagnostics[0]?.message);

const created = await createParallelChart(document.getElementById("chart")!, {
  dataset: prepared.value,
  label: "Mixed orientations",
});
```

## Packages

| Package                      | Registry             | Responsibility                                                                                                                                                                                                                             | Docs                                         |
| ---------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| `@axonflux/synvista-core`    | npm (`0.2.0`)        | Host-neutral `0.1.0` validation, immutable handles, queries, `reduceOneBestHit`, 5 pure layouts, SVG serializers, 23 JSON Schemas, 6 bundled examples                                                                                      | [Core README](packages/core/README.md)       |
| `@axonflux/synvista-browser` | npm (`0.2.0`)        | 5 interactive WebGL2/Canvas 2D charts ([ADR 0007](docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md)), cross-view linking, SVG/PNG export, standalone `@axonflux/synvista-browser/bundle` IIFE | [Browser README](packages/browser/README.md) |
| `@axonflux/synvista-mcscan`  | npm (`0.2.0`)        | Host-neutral BED / `.anchors` / `.lifted.anchors` / `.chrom.sizes` / `.fai` parsers + `@axonflux/synvista-mcscan/node` guarded file loader                                                                                                 | [MCscan README](packages/mcscan/README.md)   |
| `@axonflux/synvista-cli`     | npm (`0.2.0`)        | `synvista` CLI for conversion, validation, queries, `example`, vector SVG, and offline interactive HTML                                                                                                                                    | [CLI README](packages/cli/README.md)         |
| `@axonflux/synvista-mcp`     | npm (`0.2.0`)        | `synvista-mcp` stdio server + `createSynvistaMcpServer()` with 13 tools and offline MCP Apps viewer                                                                                                                                        | [MCP README](packages/mcp/README.md)         |
| `@axonflux/synvista-shiny`   | npm (`0.2.0`)        | `htmlwidgets` / Shiny JS bridge ([ADR 0008](docs/adr/0008-standard-shiny-htmlwidgets-protocol.md)), `synvista-columnar/1` codec, `synvista:proxy`, linking registry                                                                        | [Shiny README](packages/shiny/README.md)     |
| `synvista` (`r/`)            | R-universe (`0.2.0`) | Idiomatic R `htmlwidgets` + Shiny package (`synvista_dataset`, `read_synvista_json`, `synvista_example`, 5 widgets, `synvistaProxy`, linking)                                                                                              | [R Package README](r/README.md)              |
| `demo/`                      | Repo only            | Multi-view linked Vite showcase app (`npm run demo`)                                                                                                                                                                                       | `npm run demo`                               |

## Coordinate & Data Conventions

- **Zero-based half-open intervals `[start, end)`:** All canonical coordinates are nonnegative safe integers with span `end - start`. Boundary-touching intervals do not overlap; zero-width spans are rejected.
- **Explicit extents:** Layouts distinguish **full length** (`[0, length)` when supplied), **data extent** (min/max over supplied features and blocks), and **unavailable extent** (never fabricated).
- **Shared scale by default:** Parallel and Circular macro views default to equal base-pair scale across query and subject; Circular also offers `arcAllocation: "half-circle"`, and Microsynteny defaults to `scaleMode: "independent"` with opt-in `"shared"`.
- **Explicit unknowns:** Unknown block orientations render uncrossed with dashed outlines; unknown feature strands keep neutral styling rather than assuming `+`.

## Current Scope & Limits (`v0.2.0`)

- **Canonical schema `0.1.0`:** Exon/transcript subfeature hierarchies (`0.2.0`) are deferred.
- **Input formats:** `@axonflux/synvista-mcscan` covers BED 4–6, `.anchors`, `.lifted.anchors`, and `.chrom.sizes`/`.fai`. Additional formats (`.simple`, `.anchors.new`, GFF3/GTF, BLAST/LAST) are out of scope.
- **Headless export & MCP transport:** `@axonflux/synvista-cli` and `@axonflux/synvista-mcp` export pure vector SVG and self-contained interactive HTML (no headless PNG rasterization). `@axonflux/synvista-mcp` provides stdio and programmatic transports (Streamable HTTP + remote auth remain deferred).
- **WebGL fallback:** A chart instance that falls back from WebGL2 to Canvas 2D stays on Canvas 2D for its lifetime.
- **Platform verification:** Automated CI runs Chromium, Firefox, and WebKit on Linux across Node `22.12.0` / `24` and R `4.4+`; native Linux, Windows 11 VM, and macOS `15.8.3` (Chrome/Firefox/Safari) qualification and disclosed caveats are recorded in [M5-T05 platform qualification](docs/verification/m5-platforms.md) and the [M5 verification report](docs/verification/m5-verification.md) (`v0.2.0` ships the pre-flight `probeWebGL2Health()` Canvas 2D fallback guard for virtualized macOS Safari).

## Local Development

Requires Node.js `>=22.12.0` (Node `24` recommended via `.nvmrc`) and npm `11.17.0`. R package development uses the isolated `r/pixi.toml` environment (`R 4.4.3`).

```sh
npm ci
npm run check             # Prettier, TypeScript checks, and JSON Schema drift check
npm run build             # Build all 6 workspaces (ESM, .d.ts, Shiny + Browser IIFE bundles)
npm test                  # Vitest suite across all packages, demo, fixtures, and release checks
npm run shiny:sync:check  # Verify synced R htmlwidgets bundle parity
npm run test:packed       # Independent 6-package tarball consumer verification
npm run docs:build        # Build the Astro Starlight guide (run `npm ci --prefix docs/site` once)
npm run demo              # Launch local multi-view Vite demo (http://127.0.0.1:5173)

# Isolated R package checks
pixi run --manifest-path r/pixi.toml test
pixi run --manifest-path r/pixi.toml check
pixi run --manifest-path r/pixi.toml pkgdown
```

**Branch flow:** Create feature branches from `dev` and open pull requests against `dev`. Tested work on `dev` is promoted to `main` for releases.

## Documentation & Architecture

- [Research Guide & Live Gallery](https://obenno.github.io/synvista/) ([local guide README](docs/site/README.md))
- [R Package Documentation (`pkgdown`)](https://obenno.github.io/synvista/r/)
- [Usage Scenarios](docs/usage-scenarios.md)
- [Architecture & Decisions](docs/architecture.md) · [ADR 0006](docs/adr/0006-select-row-optimized-core-storage-for-v1.md) · [ADR 0007](docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md) · [ADR 0008](docs/adr/0008-standard-shiny-htmlwidgets-protocol.md)
- [Chart Options & Figure Captions](docs/chart-options.md)
- [Release Runbook](docs/release.md) · [Changelog](CHANGELOG.md) · [Development Log](DEVELOPMENT.md)

## License & Credits

MIT License — see [LICENSE](LICENSE).

SynVista's interactive synteny workflows build on lessons from ShinySyn (Zhixia Xiao and Hon-Ming Lam, _ShinySyn: a Shiny/R application for the interactive visualization and integration of macro- and micro-synteny data_, Bioinformatics 2022, DOI `10.1093/bioinformatics/btac503`).
