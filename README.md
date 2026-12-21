# SynVista

**Synteny visualization for humans and agents.**

SynVista is the standalone TypeScript extraction of ShinySyn's synteny visualization workflows. Its design centers on a shared, host-neutral canonical data model (`@synvista/core`) consumed by independent, instance-local browser charts (`@synvista/browser`) and future Shiny, MCscan, CLI, and MCP adapters.

**Status: Milestone 3 (`M3-T01`–`M3-T11`, `#46`) verified and signed off on `dev` (2026-12-21, [M3 verification report](docs/verification/m3-verification.md), `0.0.0`, private pre-release).** `@synvista/core` implements canonical `0.1.0` validation, immutable preparation, indexed queries, opt-in one-best-hit reduction (`reduceOneBestHit`), pure layouts for all five views (`layoutParallel`, `layoutCircular`, `layoutDensity`, `layoutMicro`, `layoutDotplot`), and zero-DOM vector SVG serializers (`serialize*Svg`). `@synvista/browser` implements all five independent chart factories on uniform ADR 0007 rendering (PixiJS `8.23.0` WebGL2 with corrective lobe decomposition and native Canvas 2D fallback/recovery), optional cross-view linking helpers (`linkDensityMicro`, `linkMacroDensityMicro`), and standalone SVG + offscreen Canvas 2D PNG export on every view. Package names are provisional until the npm scope is registered; no public registry publication is part of M3.

## Setup & Commands

Use Node.js 24 (see `.nvmrc`) and npm (`packageManager: npm@11.17.0`). The declared minimum Node.js version is `22.12.0`.

```sh
npm ci
npm run check            # Prettier formatting, workspace/demo/test typecheck, schema drift check
npm run build            # Compile @synvista/core and @synvista/browser ESM + .d.ts + source maps
npm run pack:check       # Tarball inventory dry-run for both workspaces
npm test                 # Vitest host-neutral core, lifecycle, linking, demo, and fixture tests
npm run fixtures:check   # Committed manifest/hash/JSON integrity check (read-only)
npm run demo             # Launch local Vite multi-view linked demo (http://127.0.0.1:5173)
npm run demo:build       # Build production multi-view demo bundle into demo/dist/
# Install browsers associated with the pinned Playwright version, not @latest:
npm exec -- playwright install chromium firefox webkit
npm run test:browser     # Playwright tests across all 5 views, linking, exports, and built demo
npm run test:packed-core # Independent external @synvista/core tarball consumer (NodeNext, ES2022)
npm run test:packed      # Independent external @synvista/core + @synvista/browser tarball consumers
```

`npm run format` formats the workspace. Each package emits ESM JavaScript, TypeScript declarations (`.d.ts`), declaration maps (`.d.ts.map`), and source maps (`.js.map`) into its own `dist/` directory.

CI (`.github/workflows/ci.yml`) runs across both Node `22.12.0` and Node `24` on pull requests to `dev` and pushes to `dev`, executing `check`, `build`, `pack:check`, `test`, `fixtures:check`, `demo:build`, `test:packed-core`, Playwright `test:browser` (Chromium, Firefox, WebKit), and `test:packed`.

## Workspace & Milestone 3 API

| Package             | Responsibility                                                                                       | Documentation                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `@synvista/core`    | Host-neutral validation, immutable preparation, queries, one-best-hit, 5 layouts, pure SVG export    | [Core API & schema contract](packages/core/README.md)      |
| `@synvista/browser` | 5 independent ADR 0007 browser charts, optional cross-view linking, SVG/PNG export & download helper | [Browser API & color contract](packages/browser/README.md) |
| `demo/`             | Multi-view linked Vite demo (Parallel ↔ Circular, Density + Micro, Dotplot, badges, SVG/PNG export)  | `npm run demo` / `npm run demo:build`                      |

### Quick API Summary

- **`@synvista/core`** (`ES2022`, `types: []`, zero DOM/Node/WebCrypto globals):
  - `validateDataset(input)` / `prepareDataset(input)` — strict canonical `schemaVersion: "0.1.0"` validation and immutable SHA-256-fingerprinted handle creation.
  - `summarizeDataset(prepared)` / `listBlocks(prepared)` — direct immutable `DatasetSummary` and frozen `readonly ReadonlyBlock[]`.
  - `lookupFeature(prepared, ref)`, `selectBlock(prepared, blockId)`, `selectRegions(prepared, request)` — deterministic, deeply read-only biological queries.
  - `reduceOneBestHit(prepared, request)` — opt-in deterministic one-best-hit anchor reduction with explicit `scoreDefinitionId`, optional `sourceId`, `direction`, `missingScore` (`"rank-last"` | `"exclude"`), and `ties` (`"canonical-first"` | `"keep-all-ties"`).
  - Pure layouts: `layoutParallel`, `layoutCircular` (`shared-scale` default + `half-circle` opt-in), `layoutDensity` (`feature-count`/`anchor-count`, `auto`/`fixed-count`/`fixed-size`, `heatmap`/`bars`), `layoutMicro` (independent/shared scale, strand arrows, auto-derived subject region, `oneBestHit`), `layoutDotplot` (accumulated domains, filters, `uniform`/`orientation`/`score` coloring).
  - Pure vector SVG serializers: `serializeParallelSvg`, `serializeCircularSvg`, `serializeDensitySvg`, `serializeMicroSvg`, `serializeDotplotSvg` (configurable `maxVectorPoints` + `overflowPolicy: "error" | "truncate" | "allow"`), with zero `<foreignObject>` and strict XML escaping.
  - Shipped Draft 2020-12 JSON Schemas under `@synvista/core/schemas/*.schema.json` (23 assets).
- **`@synvista/browser`** (browser-global-free on bare ESM import; lazy-loads `pixi.js@8.23.0`; zero `pixi.js` types in `dist/**/*.d.ts`):
  - Independent chart factories: `createParallelChart`, `createCircularChart`, `createDensityChart`, `createMicroChart`, `createDotplotChart`.
  - Publication export on every chart instance: `chart.exportSvg(options?)` (delegates to core vector serializer), `chart.exportPng(options?)` (offscreen Canvas 2D with crisp labels/axes, independent of WebGL `preserveDrawingBuffer`), plus `downloadBlob(blobOrSvg, filename, mimeType?)`.
  - Optional thin linking helpers: `linkDensityMicro` and `linkMacroDensityMicro` (accepts either `ParallelChart` or `CircularChart`), built strictly on public chart methods/events with monotonic async generation fencing and brush↔center loop guards.
  - Style & color constants: `HEX_COLOR_PATTERN`, `DEFAULT_CHART_COLORS`, `SHINYSYN_CHART_COLORS`, `SHINYSYN_CHART_STYLE`, `DEFAULT_DENSITY_COLORS`, `DEFAULT_MICRO_CHART_COLORS`, `DEFAULT_DOTPLOT_COLORS`.

### Multi-View Linking & Export Example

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

## Current Limits & Post-M3 Scope

- **Deferred to Milestone 4:** Shiny compatibility adapter (`@synvista/shiny` and R message bridge), production MCscan parser (`@synvista/mcscan`), headless CLI and MCP server/tool adapters (which will directly reuse M3's core `serialize*Svg` serializers), and canonical schema `0.2.0` exon/transcript subfeature hierarchies.
- **Backend fallback policy:** A chart instance that falls back from WebGL2 to Canvas 2D stays on Canvas 2D for its lifetime (no automatic GPU retry).
- **Platform verification scope:** Automated Playwright tests cover Chromium/Firefox/WebKit in CI (local Linux WebKit requires system `libavif16` / `gstreamer1.0-libav`). Production Linux Radeon 8060S native Chrome 156 & Firefox 161 internal-alpha verification is recorded in [docs/verification/t13-alpha-verification.md](docs/verification/t13-alpha-verification.md); branded native Windows/macOS Chrome/Firefox, macOS Safari, and physical-display matrices remain gated to pre-public-release.
- **Packaging:** Packages remain private (`0.0.0`, `"private": true`); install locally from built tarballs (`npm run test:packed` verifies external `file:` + `overrides` installation without registry publication).

## Documentation

- [Architecture and extraction roadmap](docs/architecture.md)
- [Core API & schema contract](packages/core/README.md)
- [Browser API, linking, & export contract](packages/browser/README.md)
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
