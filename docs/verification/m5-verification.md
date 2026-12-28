# SynVista Milestone 5 verification report (`v0.1.0`)

All six prerequisite tickets for [Milestone 5 (#70)](https://github.com/obenno/synvista/issues/70) (`M5-T01` #71 through `M5-T06` #76) are complete and closed, with `M5-T05` (#75) closed under an explicit `2026-12-28` maintainer amendment. This report consolidates the T01–T06 evidence, live public verification of npm, GitHub Pages, and R-universe on `2026-12-28` (UTC), and remaining limits for [maintainer sign-off (#77)](https://github.com/obenno/synvista/issues/77) and closure of [#70](https://github.com/obenno/synvista/issues/70).

- **Status:** **SIGNED OFF ON `2026-12-28` (UTC)** — Maintainer approved M5-T07 (`#77`) and parent Milestone 5 (`#70`) sign-off over `v0.1.0` (`c1d4d57`), live npm/Pages/R-universe verification, and the `2026-12-28` M5-T05 (`#75`) amendment. PR `#86` CI [52261451691](https://github.com/obenno/synvista/actions/runs/52261451691) passed 4/4 (`docs`, `checks (22.12.0)`, `checks (24)`, `r-shiny`).
- **Published Release:** Tag [`v0.1.0`](https://github.com/obenno/synvista/releases/tag/v0.1.0) (`c1d4d5789dc610f1d74d5be4a8f14ed062bf6e82`, published `2026-12-27T16:02:29Z`).
- **Maintainer Amendments:**
  - `2026-12-24` ([#70](https://github.com/obenno/synvista/issues/70), [#77](https://github.com/obenno/synvista/issues/77)): R-universe (`obenno.r-universe.dev`, `r/`) is the sole R release destination; target `0.1.0` across `synvista` and all six `@synvista/*` npm packages (`latest`); GitHub Project Pages at `/synvista/`.
  - `2026-12-28` ([#75](https://github.com/obenno/synvista/issues/75#issuecomment-8144856639), [#70](https://github.com/obenno/synvista/issues/70#issuecomment-8144858158)): Accepts Linux headless Wayland (`virtualMonitor: true`) hardware-accelerated scored S4/native evidence and Windows/macOS VM portability evidence for `v0.1.0`, keeps macOS Safari `27.2` `auto`-mode pre-lost WebGL2 failure disclosed (not counted as passed; fixed on `dev` in PR `#85` for `v0.1.1`), and defers physical-display Linux, bare-metal Mac Safari WebGL2, and external researcher usability sessions post-`v0.1.0`.

## 1. Verified Source, Release Timeline, and CI Runs

| Milestone / Revision                                          | Commit                                     | Branch / Tag        | GitHub Actions & Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------- | ------------------------------------------ | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR `#78` head (M5 T01–T04 + T06 + HTML/MCP Apps/examples)     | `2b3a8f3`                                  | `integration/m5-70` | CI [52133434774](https://github.com/obenno/synvista/actions/runs/52133434774) **passed 4/4** (`docs`, `checks (22.12.0)`, `checks (24)`, `r-shiny`).                                                                                                                                                                                                                                                                                                                                                                                                      |
| **`v0.1.0` Release Tag** (PR `#78` merge, promoted to `main`) | `c1d4d5789dc610f1d74d5be4a8f14ed062bf6e82` | `tag: v0.1.0`       | Identical tree to `2b3a8f3`; Pages [52134361316](https://github.com/obenno/synvista/actions/runs/52134361316) **passed**; push CI [52134337521](https://github.com/obenno/synvista/actions/runs/52134337521) passed `checks (22.12.0)`/`checks (24)`/`r-shiny` (docs hit a Pagefind focus flake stabilized in PR `#82`).                                                                                                                                                                                                                                  |
| OIDC release workflow + live npm smoke (`PR #79–#81`)         | `39e51c1`                                  | `main` / `dev`      | Release [52209250343](https://github.com/obenno/synvista/actions/runs/52209250343) **passed** (verifies idempotent skip + live npm install smoke); CI [52209215419](https://github.com/obenno/synvista/actions/runs/52209215419) **passed 4/4**.                                                                                                                                                                                                                                                                                                          |
| Latest `main` (`PR #82–#84` docs/brand/metadata polish)       | `06eb1db`                                  | `main`              | CI [52226370754](https://github.com/obenno/synvista/actions/runs/52226370754) **passed 4/4**; Pages [52226411677](https://github.com/obenno/synvista/actions/runs/52226411677) **passed** (live `/synvista/` and `/synvista/r/`). `git diff c1d4d57..06eb1db -- packages/ r/R/ r/inst/htmlwidgets/` is empty (zero runtime code drift from `v0.1.0`).                                                                                                                                                                                                     |
| Latest `dev` (`PR #85` M5-T05 matrix + Safari WebGL2 fix)     | `bc6d759`                                  | `dev`               | PR `#85` head `439db98` CI [52253437316](https://github.com/obenno/synvista/actions/runs/52253437316) **passed 4/4** (683 Vitest incl. 10 new `webgl-health` tests, 70/70 PW, 24/24 Shiny E2E, 6/6 packed). Contains `probeWebGL2Health()` targeting `v0.1.1` (not yet promoted to `main`). Note: post-merge push CI [52260412737](https://github.com/obenno/synvista/actions/runs/52260412737) saw a transient shared-runner timeout jitter on `checks (22.12.0)` (`10,265 ms` vs `< 10,000 ms` on the 100k columnar stress test) on the identical tree. |

## 2. Acceptance Evidence for M5-T01 through M5-T06

### M5-T01 · [Five-view scientific readability & usability audit (#71)](https://github.com/obenno/synvista/issues/71) · Closed `2026-12-24`

- Baseline measured on `dev` at `b73feef`, integrated at `92f4f35` (CI [51502266223](https://github.com/obenno/synvista/actions/runs/51502266223) passed 3/3) and documented in [docs/verification/m5-ux-audit.md](m5-ux-audit.md) with public replay probe [docs/verification/m5-ux/probe.ts](m5-ux/probe.ts).
- Evaluated all five views at `390×844` and `1440×1000` (DPR 1, Chromium WebGL + Canvas 2D), decoded 20 SVGs and 20 PNGs, reproduced `8` declared vs `7` contained pairs on public `reference-scores`, and verified `dots-100k` vector guard, PNG export, zoom (`1,429`), and reset (`100,000`).
- Maintainer approved priorities UX01–UX08 (UX01–UX03 release-blocking), API continuity rules, and explicit disclosure of **zero external researcher sessions**.

### M5-T02 · [Five-view visual refinements & publication exports (#72)](https://github.com/obenno/synvista/issues/72) · Closed `2026-12-24`

- Maintainer accepted restored original plot geometry/marks with external captions in [docs/chart-options.md#writing-a-figure-caption](../chart-options.md#writing-a-figure-caption) ([acceptance comment](https://github.com/obenno/synvista/issues/72#issuecomment-8025742786), final visual retest at `e1b2cc5`, CI [51591243937](https://github.com/obenno/synvista/actions/runs/51591243937) passed 4/4).
- Evidence in [docs/verification/m5-figures/README.md](m5-figures/README.md): **0 of 12,558,240 pixels changed** across 36 matched dotplot comparisons against `b73feef`; all 20 SVG/PNG pairs passed inspection; all 10 wide PNGs matched byte-for-byte (wide SVGs added only `aria-label` and `data-orientation`).
- Verified keyboard dotplot bounds/reset (`2` reverse pairs -> `5` reset), focus continuity on centering, stale-focus clearing, responsive `390 px` layout (`330 px` chart), brush replacement, clipping feedback, and declared-vs-contained counts.

### M5-T03 · [Public API ergonomics, customization & diagnostics (#73)](https://github.com/obenno/synvista/issues/73) · Closed `2026-12-24`

- Delivered pre-commit misplaced-option rejection (`packages/browser/src/option-placement.ts`), dismissible widget alerts + Shiny `_status` recovery (`packages/shiny/src/widget-alert.ts`, `widget.ts`), revision persistence across view switches, and documented options/examples in [docs/chart-options.md](../chart-options.md) and [docs/examples/five-views.{ts,R}](../examples/five-views.ts).
- Final UX06 retest passed at `e1b2cc5` (CI [51591243937](https://github.com/obenno/synvista/actions/runs/51591243937) 4/4): 648 Vitest incl. R wire contract, 87 browser, 24 live Shiny E2E, 280 testthat, `R CMD check --no-manual` OK.

### M5-T04 · [Documentation site, tutorials & interactive gallery (#74)](https://github.com/obenno/synvista/issues/74) · Closed `2026-12-24` (updated through `06eb1db`)

- Built isolated Astro 7.5.3 + Starlight 0.43.4 research guide ([docs/site/README.md](../site/README.md)) under `/synvista/v0.1.0/` alongside the R `pkgdown` reference site (`r/_pkgdown.yml`) under `/synvista/r/`, deployed atomically via [`.github/workflows/pages.yml`](../../.github/workflows/pages.yml).
- Includes illustrated landing cover, 4 interactive gallery modules (`gallery.html`, `linked.html`, `micro.html`, `dotplot.html`) + legacy routes, 4 dedicated reference pages (`chart-options`, `cli-reference`, `mcp-reference`, `schema-reference`), ordered `llms.txt`, clean GFM `.md` mirrors, searchable **113-export API index** (`92` JS + `21` R), and inline zero-download Quick Starts using the 6 bundled examples (`@synvista/core/examples/*`, `synvista example`, `synvista_example()`).
- Alongside `#74`, M5 delivered standalone offline interactive HTML (`@synvista/browser/bundle`, CLI `render --format html` incl. `linked`, MCP `render_html`), read-only MCP Apps inline viewer (`show_plot` + `fetch_app_dataset` + `ui://synvista/viewer.html`, 13 tools), 5-view `showControls`/`showSummary` toggles, and non-looping htmlwidgets auto-height expansion.

### M5-T05 · [Native desktop browser & Linux qualification (#75)](https://github.com/obenno/synvista/issues/75) · Closed `2026-12-28` (Maintainer Amendment)

- Full seven-combination qualification matrix, S4 benchmarks, Windows/macOS/Safari findings, and portable qualification kit published in [docs/verification/m5-platforms.md](m5-platforms.md) and [`tools/qualification/m5-t05/`](../../tools/qualification/m5-t05/README.md) (merged into `dev` via PR `#85` at `bc6d759`).
- **Passed on `v0.1.0` (`c1d4d57`):**
  - Linux AMD Radeon 8060S headless Wayland (`Meta-0 1920x1200@60`, `virtualMonitor: true`): Native Chrome `156.0.8078.47` (scored S4 `±14.00 ms` U, `9/9` correctness `0 px`, 100-cycle cleanup, 12/12 harness, real `WEBGL_lose_context`, live `v0.1.0` Shiny) and Native Firefox `162.0` (scored S4 `±18.67 ms` U, `9/9` correctness `0 px`, 100-cycle cleanup, 12/12 harness, real `WEBGL_lose_context`, live `v0.1.0` Shiny).
  - Windows 11 Pro VM (`windows-11-dev`, Build `26300`): Native Chrome `159.0.8154.113` (13/13 D3D11 WARP `pixi-webgl` + real `WEBGL_lose_context` + live `v0.1.0` Shiny) and Native Firefox `162.0.2` (12/13 auto `canvas2d` fallback + live `v0.1.0` Shiny).
  - macOS `15.8.3` VM (`macos-15-intel`, run [52247725526](https://github.com/obenno/synvista/actions/runs/52247725526)): Native Chrome `159.0.8154.59` and Firefox `162.0` (12/13 auto `canvas2d` fallback + live `v0.1.0` Shiny + screenshots).
- **Disclosed finding & `2026-12-28` maintainer amendment (not counted as passed):** Real macOS Safari `27.2` (`safaridriver`) passed `12/12` in `backend: "canvas"` but hung in `v0.1.0` `auto` mode when the paravirtualized GPU returned an already-lost WebGL2 context (`isContextLost: true`). Fixed on `dev` (`bc6d759`) via `probeWebGL2Health()` across all 5 WebGL adapters + `app.R` `?canvas` wiring + synced R widget asset for **`v0.1.1`**. Closed under the explicit `2026-12-28` amendment recorded on [#75](https://github.com/obenno/synvista/issues/75#issuecomment-8144856639) and [#70](https://github.com/obenno/synvista/issues/70#issuecomment-8144858158).

### M5-T06 · [Release preparation & rehearsal (#76)](https://github.com/obenno/synvista/issues/76) · Closed `2026-12-28`

- Deterministic rehearsal pipeline (`scripts/rehearse.py`), redistribution/license notice checks (`tests/release.test.ts`), and release runbook ([docs/release.md](../release.md)) verified on clean commits.
- Published [`v0.1.0`](https://github.com/obenno/synvista/releases/tag/v0.1.0) GitHub Release (`SHA256SUMS`, `manifest.json`, six `@synvista/*` tarballs, `synvista_0.1.0.tar.gz`) and established SHA-pinned npm OIDC Trusted Publishing in [`.github/workflows/release.yml`](../../.github/workflows/release.yml) for `v0.1.1+`.

## 3. Public Release Verification (`#77` · Verified `2026-12-28` UTC)

All three public destinations—**npm**, **GitHub Pages**, and **R-universe**—were verified live from clean, unprivileged consumer environments on **2026-12-28 (UTC)**.

### 3.1 GitHub Release & Immutable Tag (`v0.1.0`)

- **Release URL:** `https://github.com/obenno/synvista/releases/tag/v0.1.0`
- **Tag Commit SHA:** `c1d4d5789dc610f1d74d5be4a8f14ed062bf6e82` (`published_at: 2026-12-27T16:02:29Z`)
- **Manifest & Checksums:** `manifest.json` (`127,337 B`, SHA-256 `cd3883e3a4f30e0320ff22103587ba94a56657cd06cf95f395d93f2447057a40`), `SHA256SUMS` (`792 B`).

### 3.2 Public npm Registry (`https://registry.npmjs.org/`)

Every package reports `version = 0.1.0`, `dist-tags.latest = 0.1.0`, and downloads from `registry.npmjs.org` with **exact byte-for-byte SHA-256 parity** against GitHub Release `SHA256SUMS`:

| Package                                                                        | `latest` |       Bytes | Live npm Tarball SHA-256 (Matches Release `SHA256SUMS`)            | npm `dist.integrity` (SHA-512)                                                                    |
| ------------------------------------------------------------------------------ | -------- | ----------: | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| [`@synvista/core`](https://www.npmjs.com/package/@synvista/core/v/0.1.0)       | `0.1.0`  |   `265,201` | `013a80405f09ad94e3db3fbcf74785bc248543fa6451bbc8beb2da28b63d6a66` | `sha512-/3x0iBh9xexzoz4zDHb224DuoHYQ5aiLA0X7hqdNu1DrmOf8i+mzrngAWKOnQy8Y6BvZ0rLOmwqAOqh6APmDhg==` |
| [`@synvista/browser`](https://www.npmjs.com/package/@synvista/browser/v/0.1.0) | `0.1.0`  | `2,211,453` | `c3b8160058776a207f1c2e46e5e3d3568c87e71b874ae849f81691d601237238` | `sha512-ducxh55hIefeMF9W1mfE8OHin2yMgDSX+hK9zjqik5eQETPSvOMLGXeMsohI7H4Mt9f+PDQ9vSO1FD4RtlZsYA==` |
| [`@synvista/mcscan`](https://www.npmjs.com/package/@synvista/mcscan/v/0.1.0)   | `0.1.0`  |    `47,223` | `aac50d00882802146fadd6d549016bcd1d64fb566e2e20a8accd55089ca22752` | `sha512-6jPyoJ4XlX5tbzWwy8KwQdttKTgzD+hZt5uyT7D+dau6v07GihGOFOt+rl4MxZkULmEAUhClULBl33RwLjVJNw==` |
| [`@synvista/shiny`](https://www.npmjs.com/package/@synvista/shiny/v/0.1.0)     | `0.1.0`  | `1,836,798` | `b72a7b33d450084b7b5a60edd483ccb308003035d8ef8b76881d067d4bffeca6` | `sha512-ZqsyvVNSGBqQsUUe2vcUb6rF2Gp0ytXOihB6UPivsYSGcLI+G9SC5Llpl01tm7MdsPNl4E/3orXEqw9S0r/4CQ==` |
| [`@synvista/cli`](https://www.npmjs.com/package/@synvista/cli/v/0.1.0)         | `0.1.0`  | `1,814,070` | `3018903c6b787c85ceaae83fafd4721b3c65aeb9687b2b97b3e1e2afc62113a9` | `sha512-ccdws2zW3JRl0NvdulmT7w5FDJjgJlmmCpoYYXkcID+K9/MNonXsmAIxAK1nBF5lt68y06Iw7x40At6tV7Z4Hw==` |
| [`@synvista/mcp`](https://www.npmjs.com/package/@synvista/mcp/v/0.1.0)         | `0.1.0`  | `1,839,882` | `0e838f92ee5d4ad1aa727318ef9964cbf0f37ffdd8ba6fa0d657e29a8526e5ba` | `sha512-oDMxMXkjXTo/9bHXcvTDrqZGr7AEKYPbTdxrRz0mUWypeWS9qfzZMoNlbD0IJbS/6Y0n6B+mrjQ3JHRzmhuE3w==` |

**Clean public install smoke (`npm install @synvista/{core,browser,mcscan,shiny,cli,mcp}@0.1.0` in an empty temp directory, `2026-12-28` UTC):**

- **ESM & Core/Browser/MCscan/Shiny/MCP imports:** Passed — `prepareDataset()` + `listBlocks()` (`3` blocks on bundled `@synvista/core/examples/mixed-orientations.json`), `layoutParallel()` + `serializeParallelSvg()` (`2,775 B` SVG), `@synvista/browser` (`15` exports, bare Node global-free), `@synvista/mcscan` (`convertMcscan`), `@synvista/shiny` (`unpackSynvistaPayload`), `@synvista/mcp` (`createSynvistaMcpServer`, `MCP_APP_RESOURCE_URI = ui://synvista/viewer.html`).
- **CLI (`synvista 0.1.0`):** Passed — `synvista example copy .` copied all 6 bundled examples; `synvista convert --query-bed mcscan-query.bed --subject-bed mcscan-subject.bed --seed mcscan-seed.anchors | synvista render parallel - --out macro.svg` produced `1,994 B` SVG (`sha256: 506ef7af...`); `synvista render linked linked-inversion.json --format html --out linked.html` produced `1,688,716 B` offline HTML (`sha256: 8a14ff20...`).
- **MCP stdio (`synvista-mcp 0.1.0`):** Passed — connected over `StdioClientTransport`, listed `13` tools, read resource `ui://synvista/viewer.html` (`text/html;profile=mcp-app`, `1,498,344 B`), and executed read-only `show_plot` (`isError: false`).
- **Browser rendering & strict consumer types:** Verified on the identical byte-matched `v0.1.0` tarballs via `npm run test:packed` (Consumers 1, 1b, 2, 3; zero PixiJS `.d.ts` leaks) and native Chrome/Firefox/Safari qualification in [docs/verification/m5-platforms.md](m5-platforms.md).

### 3.3 Live Public Documentation (`https://obenno.github.io/synvista/` & `/synvista/r/`)

Deployed via GitHub Pages run [52226411677](https://github.com/obenno/synvista/actions/runs/52226411677) (`06eb1db` on `main`, `2026-12-28T04:44:58Z`). Verified unauthenticated on `2026-12-28` UTC:

- **HTTP Availability (`14/14` returned `200`):** `/synvista/`, `/synvista/v0.1.0/`, `/synvista/v0.1.0/choose-a-plot.html`, `/synvista/v0.1.0/gallery.html`, `/synvista/v0.1.0/linked.html`, `/synvista/v0.1.0/dotplot.html`, `/synvista/v0.1.0/setup.html`, `/synvista/v0.1.0/reference.html`, `/synvista/v0.1.0/llms.txt`, `/synvista/v0.1.0/mark.svg`, `/synvista/r/`, `/synvista/r/reference/index.html`, `/synvista/r/articles/synvista.html`, `/synvista/r/logo.svg`.
- **Live Headless Chromium Verification (`0` console errors, `0` page errors):**
  - `https://obenno.github.io/synvista/` redirected to `/synvista/v0.1.0/` (`"Synteny across scales | SynVista v0.1.0"`, displays `0.1.0`).
  - `gallery.html` rendered `1/1` non-zero canvas; `linked.html` rendered `3/3` non-zero canvases (`pixi-webgl`); `dotplot.html` rendered `1/1` non-zero canvas (`pixi-webgl`).
  - `reference.html` rendered all **113** `h3[data-api]` export headings (`92` JS + `21` R).
  - `https://obenno.github.io/synvista/r/` and `r/articles/synvista.html` rendered **`7/7` non-zero live htmlwidgets canvases** (`0` console/page errors).

### 3.4 Public R-universe (`https://obenno.r-universe.dev/synvista`)

Verified live on `2026-12-28` UTC via `https://obenno.r-universe.dev/api/packages/synvista`, public source tarball download, diff against GitHub Release `synvista_0.1.0.tar.gz`, clean R library install, and live Shiny Playwright E2E:

| Provenance Field        | Verified Public R-universe Value                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package / Version       | `synvista` `0.1.0`                                                                                                                                                                      |
| Repository URL          | `https://obenno.r-universe.dev` (`https://obenno.r-universe.dev/synvista`)                                                                                                              |
| R-universe Build Run    | [r-universe/obenno run `52135380093`](https://github.com/r-universe/obenno/actions/runs/52135380093) (`Published: 2026-12-27T16:16:20.932Z`)                                            |
| Source Provenance       | `RemoteUrl: https://github.com/obenno/synvista`, `RemoteRef: v0.1.0`, `RemoteSha: c1d4d5789dc610f1d74d5be4a8f14ed062bf6e82`, `RemoteSubdir: r`                                          |
| Binary Builds           | `8/8` succeeded (Linux R `4.6.2`/`4.7.0`, macOS R `4.5.3`/`4.6.2`, Windows R `4.5.3`/`4.6.2`/`4.7.0`, WASM R `4.6.0`)                                                                   |
| Public Source Archive   | `https://obenno.r-universe.dev/src/contrib/synvista_0.1.0.tar.gz` (`620,609 B`, SHA-256 `b9cbb82cfda38ec4e0e9a10034403184e9c10726b3ea4ef308334c251b6f2367`)                             |
| Release Source Archive  | `synvista_0.1.0.tar.gz` (`481,298 B`, SHA-256 `b3183a37bc241ff7c32673bbb5712040f056322a007a85aa4f6216d52aa7fe6c`)                                                                       |
| Synced JS Bundle Parity | `inst/htmlwidgets/lib/synvista/synvista-shiny.js` SHA-256 `5d0cc43110b51cd656a3e879849921afbea02d900ffb68e06515c3f481cb8fc3` — **byte-identical** between R-universe and GitHub Release |

- **Accounted rebuild differences (`diff -ru`):** Zero differences in `R/`, `man/`, `tests/`, `inst/extdata/`, or `inst/htmlwidgets/`. The sole differences between the GitHub Release source archive and the R-universe archive are R-universe's expected provenance/build additions: `DESCRIPTION` gains `Config/pak/sysreqs`, `Repository`, `Date/Publication`, `RemoteUrl`, `RemoteRef`, `RemoteSha`, `RemoteSubdir`, reformatted `Description` line-wrap, and `Packaged: 2026-12-27 16:13:03 UTC; root`; plus the R-universe `extra/` metadata directory.
- **Clean R library install & widget check:** `install.packages("synvista", repos = c(obenno = "https://obenno.r-universe.dev", CRAN = "https://cloud.r-project.org"), type = "source")` installed `synvista 0.1.0` (`Repository: https://obenno.r-universe.dev`, `RemoteSha: c1d4d5789dc610f1d74d5be4a8f14ed062bf6e82`), verified all 3 bundled examples (`declared-vs-contained.json`, `linked-inversion.json`, `mixed-orientations.json`), and constructed all 5 `synvista` htmlwidgets cleanly.
- **Live Shiny E2E against Public R-universe Archive:** `SYNVISTA_R_ARCHIVE=<downloaded-runiverse-tarball> npx playwright test --config=playwright.shiny.config.ts --project=chromium` passed **8/8 tests** (`12.7 s`), verifying all 5 views, UX06 proxy error recovery, dotplot SVG overflow -> PNG retry, automatic revision propagation, linking, and SVG/PNG downloads.

## 4. Remaining Limits & Post-M5 (`v0.1.1+`) Follow-Up

1. **`v0.1.1` Safari Pre-Lost WebGL2 Guard (Already Merged on `dev` at `bc6d759`):** `probeWebGL2Health()` (`packages/browser/src/backends/webgl-health.ts`) prevents Safari WebContent hangs when paravirtualized GPUs return already-lost WebGL2 contexts (`isContextLost: true`). Until `v0.1.1` is promoted and released, `v0.1.0` users on virtualized macOS Safari hosts should pass `backend: "canvas"`.
2. **Deferred Native Hardware Verification:** Physical-monitor Linux (`virtualMonitor: false`), physical Windows/macOS GPU WebGL2 context loss, and bare-metal Mac Safari Metal WebGL2 remain untested and deferred until physical hardware is available (per the `2026-12-28` `#75`/`#70` amendment).
3. **External Researcher Usability Sessions:** Zero external researcher sessions were run for `v0.1.0`; expert review and automated checks on public examples were accepted for initial release, with external researcher follow-up deferred post-release.
4. **Post-M5 Feature Scope Deferred by Design:** Canonical schema `0.2.0` exon/transcript subfeature hierarchies, extra genomics formats (`.simple`, `.anchors.new`, GFF3/GTF, BLAST/LAST), headless PNG in CLI/MCP, Streamable HTTP MCP with remote auth/TLS, and CRAN submission remain out of scope for M5.

## 5. Maintainer Sign-Off

**Signed off on 2026-12-28 (UTC).** The maintainer approved closing [M5-T07 (#77)](https://github.com/obenno/synvista/issues/77) and [Milestone 5 (#70)](https://github.com/obenno/synvista/issues/70) based on the published `v0.1.0` (`c1d4d57`) release artifacts, live public verification across npm, GitHub Pages, and R-universe, PR `#86` 4/4 CI ([52261451691](https://github.com/obenno/synvista/actions/runs/52261451691)), and the explicit `2026-12-28` `#75`/`#70` maintainer amendment. The `probeWebGL2Health()` Safari WebGL2 fallback guard remains queued on `dev` (`bc6d759`) for `v0.1.1`.
