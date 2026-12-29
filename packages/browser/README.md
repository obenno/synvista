# @axonflux/synvista-browser

Interactive multi-view browser synteny visualization for [SynVista](https://obenno.github.io/synvista/), built on `@axonflux/synvista-core` with PixiJS WebGL2 (corrective lobe decomposition) and automatic native Canvas 2D fallback.

[Documentation & Live Gallery](https://obenno.github.io/synvista/) · [Chart Options](https://obenno.github.io/synvista/v0.2.2/chart-options.html) · [API Reference](https://obenno.github.io/synvista/v0.2.2/reference.html) · [GitHub](https://github.com/obenno/synvista)

## Installation

```sh
npm install @axonflux/synvista-core @axonflux/synvista-browser
```

Bare ESM `import("@axonflux/synvista-browser")` defers all DOM, Canvas, `ResizeObserver`, and PixiJS WebGL access until a chart factory executes, so SSR/Node environments import cleanly without browser globals. Public `dist/**/*.d.ts` declarations emit zero `pixi.js` types and compile cleanly under `skipLibCheck: false`.

For non-bundler environments, `@axonflux/synvista-browser/bundle` (`dist/bundle/synvista-browser.js`) ships a self-contained, Shiny-free IIFE exposing `globalThis.SynVistaBrowser` (all five chart factories, `prepareDataset`, `summarizeDataset`, `listBlocks`, `selectBlock`, linking helpers, `downloadBlob`, and palettes) with embedded third-party license notices.

## Quick Start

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
if (!created.ok) throw new Error(created.diagnostics[0]?.message);

// Update options atomically and dispose when unmounting:
await created.value.update({ options: { colors: { forwardFill: "#2962aa" } } });
created.value.dispose();
```

## Chart Factories

All five views are independent typed factories sharing PixiJS `8.23.0` WebGL2 primary rendering (with pre-flight `probeWebGL2Health()` context checks and corrective lobe decomposition), automatic native Canvas 2D fallback and `webglcontextlost` recovery, zero-size suspend/resume, atomic `update()`, revision fingerprint protection, XSS-safe hover tooltips, accessible controls, and idempotent `dispose()`.

| Factory                                | View               | Key capabilities & methods                                                                                                                                                                                                     |
| -------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createParallelChart(container, opts)` | Parallel macro     | Shared-scale parallel tracks/ribbons, `SHINYSYN_CHART_STYLE`, `selectBlock`/`clearSelection`, accessible block `<select>`, `exportSvg`/`exportPng`                                                                             |
| `createCircularChart(container, opts)` | Circular macro     | `arcAllocation: "shared-scale" \| "half-circle"`, radial bp ticks, upright labels, twisted reverse chords, selection/a11y parity, `exportSvg`/`exportPng`                                                                      |
| `createDensityChart(container, opts)`  | 1D Density + Brush | `feature-count`/`anchor-count`, `heatmap`/`bars`, continuous/snapped pointer & keyboard 1D brush, `setBrushWindow`/`getBrushWindow`/`clearBrush`, `brushchange`                                                                |
| `createMicroChart(container, opts)`    | Microsynteny       | Independent/shared track scale, strand arrows, `oneBestHit`, horizontal zoom/pan (`setZoom`/`resetZoom`), `centerOnFeature`, `selectFeature`/`selectPair`, `focuschange`/`zoomchange`/`selectionchange`                        |
| `createDotplotChart(container, opts)`  | 2D Genome Dotplot  | Batched WebGL points, `colorBy: "uniform" \| "orientation" \| "score"`, 2D brush zoom + double-click/API `resetZoom`, `setViewport`/`getViewport`, compact `viewportchange`, on-demand `getVisiblePairIds`/`queryVisiblePairs` |

### Common Lifecycle & Options

Put view options alongside `dataset` and `label` on creation; for a mounted chart pass them under `await chart.update({ options: { ... } })`. Inspect `result.ok` and `result.diagnostics` before acting on a change. See the [Chart Options & Recovery Guide](https://obenno.github.io/synvista/v0.2.2/chart-options.html).

- Every factory validates `container`, `dataset` (`SyntenyDataset | PreparedDataset`), and `options` before modifying the DOM, returning `Promise<BrowserResult<*Chart>>`.
- `backend`: `"auto"` (default: pre-flight WebGL2 health probe + PixiJS WebGL2 with permanent Canvas 2D fallback on init failure, already-lost context, or `webglcontextlost`) or `"canvas"` (forced Canvas 2D). Dual-backend failure enters `state: "render-error"` while preserving accessible semantic controls.
- `showControls` (default `true`) and `showSummary` (default `false`): toggle interactive view controls and coordinate summary strips independently while preserving error alert banners.
- `autoSize` (default `true`): observes container resize via `ResizeObserver` and DPR changes via deferred `matchMedia`; zero-sized hosts transition cleanly to `state: "suspended"` and resume when positive dimensions return.
- `sequenceLabels`: optional display label overrides keyed by `` `${assemblyId}\0${sequenceId}` `` or `sequenceId`.
- **Color syntax:** 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hex strings validated against `HEX_COLOR_PATTERN` before commit. Exported palettes/presets: `DEFAULT_CHART_COLORS`, `SHINYSYN_CHART_COLORS`, `SHINYSYN_CHART_STYLE`, `DEFAULT_DENSITY_COLORS`, `DEFAULT_MICRO_CHART_COLORS`, `DEFAULT_DOTPLOT_COLORS`.

## Publication Export (`exportSvg`, `exportPng`, `downloadBlob`)

Every chart instance exposes:

- `chart.exportSvg(options?): BrowserResult<ChartSvgExportResult>` — delegates to `@axonflux/synvista-core`'s pure vector serializer with current committed geometry, colors, labels, selection/brush/zoom state, and zero `<foreignObject>`. On `DotplotChart`, supports `maxVectorPoints` and `overflowPolicy: "error" | "truncate" | "allow"`.
- `chart.exportPng(options?): Promise<BrowserResult<ChartPngExportResult>>` — renders committed geometry plus crisp text labels, ticks, and axes onto an offscreen Canvas 2D at configurable `scale` (default `2`) and `background` (`#RGB`/`#RRGGBB`/`"transparent"`/`null`), independent of WebGL `preserveDrawingBuffer`.
- `downloadBlob(blobOrSvg, filename, mimeType?): BrowserResult<null>` — triggers a client-side browser download for exported SVG strings or PNG `Blob`s.

Disposed or suspended charts return `{ ok: false, diagnostics }` without throwing.

## Optional Cross-View Linking Helpers

Charts are completely independent of linking helpers so host apps (React, Vue, or `@axonflux/synvista-shiny`) can coordinate views manually if preferred. Two thin helpers built strictly on public chart methods and events are exported:

- `linkDensityMicro(options): CrossViewLink` — wires a `DensityChart` brush to a `MicroChart` query interval and syncs `MicroChart` `focuschange` (`centerOnFeature`) back to `density.setBrushWindow(..., { silent: true })` without feedback loops.
- `linkMacroDensityMicro(options): CrossViewLink` — wires either a `ParallelChart` or `CircularChart` selection (`selectionMode: "block" | "region"`) into `DensityChart` + initial brush (`initialBrush`: `"full"`, `"fraction"`, `"span"`, `"none"`, or custom callback) and onward to `MicroChart`, with monotonic async generation fencing, dataset-revision sync (`link.setDataset(prepared)`), configurable `onMacroDeselect` (`"clear-brush"` | `"reset-domain"` | `"preserve"`), and diagnostic forwarding (`onDiagnostic`).

```ts
import { linkMacroDensityMicro } from "@axonflux/synvista-browser";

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

- **Delivery order:** Listeners fire synchronously after semantic commit and before `update()` resolves (`selectionchange` / `brushchange` / `viewportchange` → `statuschange` → `diagnostic`).
- **Reentrancy & isolation:** Reentrant chart mutations inside listeners return `reentrant-mutation`. Listener exceptions are isolated and surfaced via `diagnostic`. Calling `dispose()` halts further notifications.
- **Selection continuity:** Same `datasetId` + eligible block on a new revision emits `revision-refresh`; removed/filtered/replaced targets clear with explicit reasons. Reusing `(datasetId, revision)` with a different core fingerprint fails atomically with `revision-fingerprint-mismatch`.
- **Accessibility:** Every chart mounts instance-scoped IDs, keyboard-accessible semantic controls, and `aria-live="polite"` status regions with XSS-safe `textContent` tooltips.

## Scope & Limits

- **No automatic GPU retry:** A chart instance that falls back from WebGL2 to Canvas 2D stays on Canvas 2D for its lifetime.
- **Ecosystem adapters:** Use [`@axonflux/synvista-mcscan`](https://www.npmjs.com/package/@axonflux/synvista-mcscan) to parse MCscan files, [`@axonflux/synvista-cli`](https://www.npmjs.com/package/@axonflux/synvista-cli) for pipelines/offline HTML, [`@axonflux/synvista-mcp`](https://www.npmjs.com/package/@axonflux/synvista-mcp) for AI agents, and [`@axonflux/synvista-shiny`](https://www.npmjs.com/package/@axonflux/synvista-shiny) (or the R `synvista` package) for Shiny/R.

## Documentation & License

- [Research Guide & Live Gallery](https://obenno.github.io/synvista/)
- [Architecture](https://github.com/obenno/synvista/blob/main/docs/architecture.md) · [ADR 0007 (WebGL2 + Canvas 2D)](https://github.com/obenno/synvista/blob/main/docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md)

MIT License — see [LICENSE](https://github.com/obenno/synvista/blob/main/LICENSE).
