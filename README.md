# SynVista

**Synteny visualization for humans and agents.**

SynVista is the standalone TypeScript extraction of ShinySyn's synteny visualization workflows. Its design centers on a shared, host-neutral canonical data model (`@synvista/core`) consumed by an instance-local browser renderer (`@synvista/browser`) and future Shiny, CLI, and MCP adapters.

**Status: internal alpha (`0.0.0`, private).** `@synvista/core` implements canonical validation, immutable preparation, indexed summaries, block/region selections, and pure shared-scale parallel layout. `@synvista/browser` implements two-chart-independent rendering (PixiJS `8.23.0` WebGL2 with corrective lobe decomposition and native Canvas 2D fallback), atomic updates, accessible semantic controls, recovery, and disposal. Package names are provisional until the npm scope is registered; no public registry publication is part of alpha.

## Setup & Commands

Use Node.js 24 (see `.nvmrc`) and npm (`packageManager: npm@11.17.0`). The declared minimum Node.js version is `22.12.0`.

```sh
npm ci
npm run check            # Prettier formatting, workspace/demo/test typecheck, schema drift check
npm run build            # Compile @synvista/core and @synvista/browser ESM + .d.ts + source maps
npm run pack:check       # Tarball inventory dry-run for both workspaces
npm test                 # Vitest host-neutral core, lifecycle, demo-scene, and S2 fixture tests
npm run fixtures:check   # Committed manifest/hash/JSON integrity check (read-only)
npm run demo             # Launch local Vite two-chart interactive demo (http://127.0.0.1:5173)
npm run demo:build       # Build production demo bundle into demo/dist/
# Install browsers associated with the pinned Playwright version, not @latest:
npm exec -- playwright install chromium firefox webkit
npm run test:browser     # Playwright rendering, accessibility, update/race, and built-demo tests
npm run test:packed-core # Independent external @synvista/core tarball consumer (NodeNext, ES2022)
npm run test:packed      # Independent external @synvista/core + @synvista/browser tarball consumers
```

`npm run format` formats the workspace. Each package emits ESM JavaScript, TypeScript declarations (`.d.ts`), declaration maps (`.d.ts.map`), and source maps (`.js.map`) into its own `dist/` directory.

CI (`.github/workflows/ci.yml`) runs across both Node `22.12.0` and Node `24` on pull requests to `dev` and pushes to `dev`, executing `check`, `build`, `pack:check`, `test`, `fixtures:check`, `demo:build`, `test:packed-core`, Playwright `test:browser`, and `test:packed`.

## Workspace & Internal-Alpha API

| Package             | Responsibility                                                                               | Documentation                                              |
| ------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `@synvista/core`    | Host-neutral validation, immutable preparation, indexed queries, parallel layout             | [Core API & schema contract](packages/core/README.md)      |
| `@synvista/browser` | Instance-local PixiJS WebGL2 + Canvas 2D parallel chart, atomic updates, a11y controls       | [Browser API & color contract](packages/browser/README.md) |
| `demo/`             | Runnable two-chart Vite developer demo with reference, synthetic, empty, & block-only scenes | `npm run demo` / `npm run demo:build`                      |

### Quick API Summary

- **`@synvista/core`** (`ES2022`, `types: []`, zero DOM/Node/WebCrypto globals):
  - `validateDataset(input)` / `prepareDataset(input)` — strict canonical `schemaVersion: "0.1.0"` validation and immutable SHA-256-fingerprinted handle creation.
  - `summarizeDataset(prepared)` / `listBlocks(prepared)` — direct immutable `DatasetSummary` (counts, orientations, coverage, per-role sequence extents and optional sequence `label`s) and frozen canonical `readonly ReadonlyBlock[]` list.
  - `lookupFeature(prepared, ref)`, `selectBlock(prepared, blockId)`, `selectRegions(prepared, request)` — deterministic, deeply read-only biological queries.
  - `layoutParallel(prepared, options)` — pure shared-scale CSS-pixel parallel geometry (`ParallelGeometry`) with fixed cubic curvature `0.45`, exact reverse contours, dashed unknown-orientation envelopes, subpixel display flags, and `insufficient-size` suspension.
  - Shipped Draft 2020-12 JSON Schemas under `@synvista/core/schemas/*.schema.json` (13 assets).
- **`@synvista/browser`** (browser-global-free on bare ESM import; lazy-loads `pixi.js@8.23.0` on creation):
  - `createParallelChart(container, options): Promise<BrowserResult<ParallelChart>>` — mounts an isolated chart instance with `update`, `selectBlock`, `clearSelection`, `getSelection`, `getStatus`, `resize`, `on`, and `dispose`.
  - **Supported color syntax:** 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hexadecimal strings validated at runtime before creation or update commits (`HEX_COLOR_PATTERN`, `DEFAULT_CHART_COLORS`).
  - **Backend policy:** `"auto"` (default: PixiJS WebGL2 with corrective two-cubic lobe decomposition + automatic Canvas 2D fallback on init failure or `webglcontextlost`) or `"canvas"` (forced native Canvas 2D).

## Coordinate & Extent Conventions

- **Zero-based half-open intervals `[start, end)`:** All canonical coordinates are nonnegative safe integers with span length `end - start`. Boundary-touching intervals do not overlap; zero-width spans are invalid.
- **Sequence extents:** Layouts and semantic summaries distinguish **full length** (`[0, length)` when supplied), **data extent** (smallest span covering supplied annotation features and declared blocks), and **unavailable extent** (reported semantically with no fabricated track). Observed feature-only extent is tracked separately and is never treated as full length.
- **Shared base-pair scale:** Query renders above subject, left-aligned at one shared base-pair scale so equal genomic spans have equal screen widths; shorter rows are never stretched independently.
- **Unknown orientation:** Rendered as an uncrossed dashed envelope explicitly labeled `"orientation unknown"` without claiming forward correspondence.

## Internal-Alpha Limitations

- **View scope:** Parallel macro-synteny view with fit/resize only. Circular layout, micro/density view, dot plot, and interactive pan/zoom are deferred to later milestones.
- **Selection scope:** Single-block selection only. Multiselect and legacy one-best-hit reduction are deferred; all valid tied pairs and unmatched features are retained.
- **No export or ecosystem adapters yet:** Downloadable PNG/SVG export, production MCscan file importers, Shiny compatibility adapters, CLI, and MCP tools are planned post-alpha.
- **Backend fallback policy:** A chart instance that falls back from WebGL2 to Canvas 2D stays on Canvas 2D for its lifetime (no automatic GPU retry in alpha).
- **Platform verification scope:** Automated Playwright tests cover Chromium/Firefox/WebKit engine automation (local Linux WebKit requires system `libavif16` / `gstreamer1.0-libav`). Production Linux Radeon 8060S native Chrome 156 & Firefox 161 verification is signed off for internal alpha in [docs/verification/t13-alpha-verification.md](docs/verification/t13-alpha-verification.md) (T13 `#19` / A0 `#1`); branded native Windows/macOS Chrome/Firefox, macOS Safari, and physical-display verification are explicitly deferred to pre-public-release.
- **Packaging:** Packages remain private (`0.0.0`, `"private": true`); install locally from built tarballs (`npm run test:packed` verifies external `file:` + `overrides` installation without registry publication).

## Documentation

- [Architecture and extraction roadmap](docs/architecture.md)
- [Test seams and pinned browser setup](tests/README.md)
- [Fixture provenance requirements](fixtures/README.md)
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
