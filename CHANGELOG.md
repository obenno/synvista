# SynVista changelog

## 0.2.2

- **Configurable macro extent-basis labels (`showExtentBasis`):** Add `showExtentBasis?: boolean` (default `false`) across Parallel and Circular views (DOM overlay, SVG export, PNG export, Shiny, CLI, MCP, and R) so wide chromosome labels render bare names without `(data)` / `(full)` suffixes while keeping extent-basis provenance in hover tooltips, `aria-label` / `title` attributes, and semantic summaries (#92).
- **Dotplot auto-rotating axis labels (`labelRotation`):** Add `labelRotation?: "auto" | "none"` (default `"auto"`) across Dotplot DOM overlay, SVG export, and PNG export. Automatically rotates colliding X-axis labels (`-45deg` when diagonal spacing clears without left-edge clipping, or `-90deg` when tightly packed), switches overlapping Y-axis labels to right-aligned horizontal (`0deg`), auto-expands effective margins within safe caps, and truncates ultra-long names with middle ellipsis plus full `title` / `aria-label` tooltips (#92).
- **MCP interactive viewer UX (`@axonflux/synvista-mcp`):** Default `options.showControls` to `false` on `show_plot` and `render_html` (opt-in via `options.showControls: true`) and return view-specific `interactionInstructions` in tool output and the viewer instructions banner (#91).
- **Packaging & release reliability:** Point npm package `homepage` URLs to the published documentation site, add genomics/synteny keywords across all six `@axonflux/synvista-*` workspaces (#90), and extend `release.yml` npm visibility polling to 10 minutes (#89).

## 0.2.1

- **Package READMEs for `npmjs.com` (`@axonflux/synvista-*`):** Rewrote all six `packages/*/README.md` files for public npm consumers—removing stale pre-release/milestone phrasing, replacing broken relative `../../docs/` links with absolute GitHub/Pages URLs, and adding copy-paste Quick Starts using bundled examples.
- **OIDC Trusted Publishing & version sync:** First release published end-to-end via GitHub Actions OIDC Trusted Publishing (`release.yml` + `--provenance`) across all six `@axonflux/synvista-*@0.2.1` packages, with R package `synvista` (`0.2.1`) and research guide (`/synvista/v0.2.1/`) aligned.

## 0.2.0

- **Breaking — npm scope migration to `@axonflux`:** Publish all six npm workspaces under the `@axonflux` organization scope as `@axonflux/synvista-core`, `@axonflux/synvista-browser`, `@axonflux/synvista-mcscan`, `@axonflux/synvista-shiny`, `@axonflux/synvista-cli`, and `@axonflux/synvista-mcp` (deprecating the initial `@synvista/*@0.1.0` packages in favor of `@axonflux/synvista-*`). Canonical dataset schema remains `0.1.0`, CLI/MCP binaries remain `synvista` and `synvista-mcp`, and the R package remains `synvista` on `https://obenno.r-universe.dev`.
- **Browser WebGL2 pre-flight health guard (`@axonflux/synvista-browser`, `@axonflux/synvista-shiny`, `synvista` R):** Add `probeWebGL2Health()` across all five PixiJS WebGL adapters so browsers or virtualized GPUs returning an already-lost WebGL2 context (observed on virtualized macOS Safari 27.2 during M5-T05 qualification) fall back cleanly to Canvas 2D without hanging (#75).
- **Documentation:** Research guide updated to `/synvista/v0.2.0/` with `@axonflux/synvista-*` install pins and examples.

## 0.1.0

- **Core and MCscan (`@synvista/core`, `@synvista/mcscan`):** Validate, fingerprint, query, and lay out immutable canonical `0.1.0` synteny datasets across five views with pure vector SVG serialization and 23 Draft 2020-12 JSON Schemas. Convert MCscan BED, `.anchors`, `.lifted.anchors`, and `.chrom.sizes`/`.fai` inputs with exact BigInt orientation and explicit lifted-group mappings. Six synthetic example datasets ship off-root under `@synvista/core/examples/*`.
- **Interactive browser charts (`@synvista/browser`):** Render parallel, circular, 1D density, microsynteny, and 2D dotplot views via WebGL2 (with corrective lobe decomposition and automatic Canvas 2D fallback), cross-view linking (`linkDensityMicro`, `linkMacroDensityMicro`), keyboard navigation, SVG/PNG export, atomic pre-commit error recovery, `showControls`/`showSummary` visibility toggles, and a standalone Shiny-free IIFE (`@synvista/browser/bundle`).
- **Command-line and MCP server (`@synvista/cli`, `@synvista/mcp`):** Convert, validate, query, reduce, copy bundled examples (`synvista example`), and render pure vector SVG or self-contained offline interactive HTML (`--format html`, including 3-panel `linked`) from the `synvista` CLI. Connect AI agents over stdio (`synvista-mcp`) with 13 tools including file HTML (`render_html`), read-only inline MCP Apps viewer (`show_plot` + `ui://synvista/viewer.html`, SEP-1865), and bounded filesystem/cache guards.
- **R and Shiny (`synvista`, `@synvista/shiny`):** Embed all five interactive views in R, Quarto, R Markdown, and Shiny via `htmlwidgets`, compact `synvista-columnar/1` transport, automatic dataset revisions, pipeable `synvistaProxy()` updates/exports, declarative cross-view linking, bundled `synvista_example()` datasets, and automatic container height expansion for stacked Shiny outputs. See [R changes](r/NEWS.md).
- **Documentation:** Versioned research guide at `https://obenno.github.io/synvista/` (`/v0.1.0/`) and R `pkgdown` reference site at `https://obenno.github.io/synvista/r/`.

All six npm packages require Node ≥22.12.0 for Node use. The R package requires R ≥4.1.0. Native platform qualification and disclosed `v0.1.0` caveats (including the `v0.1.1` Safari pre-lost WebGL2 guard on `dev`) are documented in [docs/verification/m5-platforms.md](docs/verification/m5-platforms.md) and [docs/verification/m5-verification.md](docs/verification/m5-verification.md).
