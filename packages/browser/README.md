# @axonflux/synvista-browser

Target version: `0.2.0` (ESM). After publication, install with `npm install @axonflux/synvista-browser@0.2.0 @axonflux/synvista-core@0.2.0`. For local verification from the repository, run `npm run test:packed`.

Instance-local multi-view browser synteny visualization package for SynVista, consuming `@axonflux/synvista-core` ([S3](https://github.com/obenno/synvista/issues/4), [M3](https://github.com/obenno/synvista/issues/46), [ADR 0007](../../docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md)).

Bare ESM `import("@axonflux/synvista-browser")` defers all DOM, Canvas, `ResizeObserver`, and PixiJS WebGL access until a chart factory executes, so SSR/Node environments import cleanly without browser globals. Public `dist/**/*.d.ts` declarations emit zero `pixi.js` types and compile cleanly under `skipLibCheck: false`.

For environments without a JS bundler, `@axonflux/synvista-browser/bundle` (`dist/bundle/synvista-browser.js`) ships a self-contained, Shiny-free IIFE exposing `globalThis.SynVistaBrowser` (all five chart factories, `prepareDataset`, `summarizeDataset`, `listBlocks`, `selectBlock`, linking helpers, `downloadBlob`, and palettes) with embedded third-party license notices.

## Chart Factories

All five views are independent typed factories sharing uniform ADR 0007 rendering (PixiJS `8.23.0` WebGL2 primary with corrective lobe decomposition, automatic native Canvas 2D fallback and 8-step `webglcontextlost` recovery, zero-size suspend/resume, atomic `update()`, revision fingerprint protection, XSS-safe hover tooltips, accessible controls, and idempotent `dispose()`).

| Factory                                | View               | Key capabilities & methods                                                                                                                                                                                                     |
| -------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createParallelChart(container, opts)` | Parallel macro     | Shared-scale parallel tracks/ribbons, `SHINYSYN_CHART_STYLE`, `selectBlock`/`clearSelection`, accessible block `<select>`, `exportSvg`/`exportPng`                                                                             |
| `createCircularChart(container, opts)` | Circular macro     | `arcAllocation: "shared-scale" \| "half-circle"`, radial bp ticks, upright labels, twisted reverse chords, selection/a11y parity, `exportSvg`/`exportPng`                                                                      |
| `createDensityChart(container, opts)`  | 1D Density + Brush | `feature-count`/`anchor-count`, `heatmap`/`bars`, continuous/snapped pointer & keyboard 1D brush, `setBrushWindow`/`getBrushWindow`/`clearBrush`, `brushchange`                                                                |
| `createMicroChart(container, opts)`    | Microsynteny       | Independent/shared track scale, strand arrows, `oneBestHit`, horizontal zoom/pan (`setZoom`/`resetZoom`), `centerOnFeature`, `selectFeature`/`selectPair`, `focuschange`/`zoomchange`/`selectionchange`                        |
| `createDotplotChart(container, opts)`  | 2D Genome Dotplot  | Batched WebGL points, `colorBy: "uniform" \| "orientation" \| "score"`, 2D brush zoom + double-click/API `resetZoom`, `setViewport`/`getViewport`, compact `viewportchange`, on-demand `getVisiblePairIds`/`queryVisiblePairs` |

### Common Lifecycle & Options

Put `colors` alongside `dataset` and `label` on creation. For a mounted chart use `await chart.update({ options: { colors: { forwardFill: "#2962aa" } } })` on either macro view. Inspect `result.ok` and `result.diagnostics` before acting on a change. See [chart options, five worked examples and recovery](../../docs/chart-options.md).

- Every factory validates `container`, `dataset` (`SyntenyDataset | PreparedDataset`), and `options` before modifying the DOM, returning `Promise<BrowserResult<*Chart>>`.
- `backend`: `"auto"` (default: PixiJS WebGL2 with permanent Canvas 2D fallback on init failure or `webglcontextlost`) or `"canvas"` (forced Canvas 2D). Dual-backend failure enters `state: "render-error"` while preserving accessible semantic controls.
- `autoSize` (default `true`): observes container resize via `ResizeObserver` and DPR changes via deferred `matchMedia`; zero-sized hosts transition cleanly to `state: "suspended"` and resume when positive dimensions return.
- `sequenceLabels`: optional display label overrides keyed by `` `${assemblyId}\0${sequenceId}` `` or `sequenceId`.
- **Supported color syntax:** 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hex strings validated against `HEX_COLOR_PATTERN` before commit. Exported palettes/presets: `DEFAULT_CHART_COLORS`, `SHINYSYN_CHART_COLORS`, `SHINYSYN_CHART_STYLE`, `DEFAULT_DENSITY_COLORS`, `DEFAULT_MICRO_CHART_COLORS`, `DEFAULT_DOTPLOT_COLORS`.

## Publication Export (`exportSvg`, `exportPng`, `downloadBlob`)

Every chart instance (Parallel, Circular, Density, Microsynteny, Dotplot) exposes:

- `chart.exportSvg(options?): BrowserResult<ChartSvgExportResult>` — delegates to `@axonflux/synvista-core`'s pure vector serializer with current committed geometry, colors, labels, selection/brush/zoom state, and zero `<foreignObject>`. On `DotplotChart`, supports `maxVectorPoints` and `overflowPolicy: "error" | "truncate" | "allow"`.
- `chart.exportPng(options?): Promise<BrowserResult<ChartPngExportResult>>` — renders committed geometry plus crisp text labels, ticks, and axes onto an offscreen Canvas 2D at configurable `scale` (default `2`) and `background` (`#RGB`/`#RRGGBB`/`"transparent"`/`null`), independent of WebGL `preserveDrawingBuffer` or DOM overlays.
- `downloadBlob(blobOrSvg, filename, mimeType?): BrowserResult<null>` — triggers a client-side browser download for exported SVG strings or PNG `Blob`s (returns an `export-failed` diagnostic cleanly in headless/non-DOM environments).

Disposed or suspended charts return `{ ok: false, diagnostics }` without throwing.

## Optional Cross-View Linking Helpers

Charts are 100% independent of linking helpers so host apps (React, Vue, or future Shiny adapters) can coordinate views manually if preferred. When convenient, two thin helpers built strictly on public chart methods and events are exported:

- `linkDensityMicro(options): CrossViewLink` — wires a `DensityChart` brush to a `MicroChart` query interval and syncs `MicroChart` `focuschange` (`centerOnFeature`) back to `density.setBrushWindow(..., { silent: true })` without feedback loops.
- `linkMacroDensityMicro(options): CrossViewLink` — wires either a `ParallelChart` or `CircularChart` selection (`selectionMode: "block" | "region"`) into `DensityChart` + initial brush (`initialBrush`: `"full"`, `"fraction"`, `"span"`, `"none"`, or custom callback) and onward to `MicroChart`, with monotonic async generation fencing, dataset-revision sync (`link.setDataset(prepared)`), configurable `onMacroDeselect` (`"clear-brush"` | `"reset-domain"` | `"preserve"`), and diagnostic forwarding (`onDiagnostic`).

```ts
import {
  createParallelChart,
  createDensityChart,
  createMicroChart,
  linkMacroDensityMicro,
} from "@axonflux/synvista-browser";

const link = linkMacroDensityMicro({
  macro: parallelChart, // or circularChart
  density: densityChart,
  micro: microChart,
  dataset: preparedDataset,
  oneBestHit: { scoreDefinitionId: "bitscore" },
  initialBrush: { kind: "full" },
  onMacroDeselect: "reset-domain",
});

// Update dataset revision without tearing down the link:
link.setDataset(nextPreparedDataset);

// Unsubscribe all listeners and cancel in-flight updates (charts remain alive):
link.dispose();
```

## Events, Selection Continuity & Accessibility

- **Delivery order:** Listeners fire synchronously after semantic commit and before `update()` resolves (`selectionchange` / `brushchange` / `viewportchange` -> `statuschange` -> `diagnostic`).
- **Reentrancy & isolation:** Reentrant chart mutations inside listeners return `reentrant-mutation`. Listener exceptions are isolated and surfaced via `diagnostic`. Calling `dispose()` halts further notifications.
- **Selection continuity:** Same `datasetId` + eligible block on a new revision emits `revision-refresh`; removed/filtered/replaced targets clear with explicit reasons. Reusing `(datasetId, revision)` with a different core fingerprint fails atomically with `revision-fingerprint-mismatch`.
- **Accessibility:** Every chart mounts instance-scoped IDs, keyboard-accessible semantic controls (macro block `<select>`, density keyboard brush, micro keyboard feature/pair selection, dotplot reset/status), and `aria-live="polite"` status regions with XSS-safe `textContent` tooltips.

## Current Scope & Limits

- **No automatic GPU retry:** An instance that falls back from WebGL2 to Canvas 2D remains on Canvas 2D for its lifetime.
- **Adapters:** `@axonflux/synvista-shiny` supplies the htmlwidgets bridge. Parse MCscan input with `@axonflux/synvista-mcscan`, `@axonflux/synvista-cli` or `@axonflux/synvista-mcp`.

See [`docs/architecture.md`](../../docs/architecture.md) and [`docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md`](../../docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md).
