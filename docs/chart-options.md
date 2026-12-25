# Chart options and error recovery

TypeScript callers put style beside `dataset` at creation and under `options` on update. R users can pass named arguments at creation and a named `options` list to `synvista_update()`.

## Five-view examples and defaults

The [TypeScript examples](examples/five-views.ts) and [R examples](examples/five-views.R) use the same [synthetic canonical comparison](../tests/shiny-e2e/canonical-fixture.json). The comparison includes two blocks and two anchor pairs. Coordinates are zero-based, half-open `[start, end)` in bases. Use the assembly and sequence ID together; the query in the micro example is `aq:Q1 [0,1000)`.

| Browser factory / R constructor             | Default                                                                          | Custom example                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `createParallelChart` / `synvista_parallel` | Shared base-pair scale, `forwardFill: "#3b82f6"`                                 | Blue `#2962aa` forward ribbons with a brown subject track                                       |
| `createCircularChart` / `synvista_circular` | `arcAllocation: "shared-scale"`                                                  | `"half-circle"` allocates half to each role; arc lengths across roles can have different scales |
| `createDensityChart` / `synvista_density`   | `metric: "feature-count"`, `displayMode: "heatmap"`, automatic bins, no snapping | `"anchor-count"` and `"bars"`                                                                   |
| `createMicroChart` / `synvista_micro`       | `scaleMode: "independent"`, `glyph: "arrow"`                                     | `"shared"` and `"rect"`                                                                         |
| `createDotplotChart` / `synvista_dotplot`   | `colorBy: "uniform"`                                                             | `"orientation"`                                                                                 |

**TypeScript.** In a browser application using the [built workspaces](../tests/README.md), import `examples` from the linked file. Supply a visible `HTMLElement` and parsed JSON. `await examples(host, input).micro()` mounts the default; `await examples(host, input, true).micro()` mounts the custom view. Choose `parallel`, `circular`, `density`, `micro` or `dotplot`. Inspect `result.ok` before using `result.value` and call `result.value.dispose()` before reusing a host. The example throws on invalid input during preparation. Browser factories accept canonical or prepared data and require a nonempty `label`; micro also requires `queryRegion`.

**R.** From the checkout root, load the [local R package](../r/README.md) and source the example. The widget supplies a label and defaults micro to the first query sequence with a display domain. Set `queryRegion` explicitly to choose a different interval.

```r
pkgload::load_all("r")
source("docs/examples/five-views.R")
defaults$micro
custom$micro
```

## Option placement and precedence

The [UX06 decision](https://github.com/obenno/synvista/issues/73#issuecomment-8019339871) keeps the working M4 calls. The [baseline](verification/m5-ux-audit.md) found a silent no-op when untyped code passed `colors` at the top of an update. The table uses `colors = { forwardFill: "#2962aa" }` in TypeScript and `colors <- list(forwardFill = "#2962aa")` in R.

| Surface               | Current call or mistake                                 | Accepted call                                               | Default / precedence                                | Compatibility and acceptance                                                                                                    |
| --------------------- | ------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Browser creation      | `createParallelChart(host, { dataset, label, colors })` | Same                                                        | Supplied colors override defaults                   | Existing calls work; [both example variants export](../tests/browser/chart-options.spec.ts)                                     |
| Browser update        | `chart.update({ colors })`                              | `chart.update({ options: { colors } })`                     | Omitted keys keep their committed values            | Misplaced fields now fail before a dataset change; [retry retains selection](../packages/browser/tests/option-recovery.test.ts) |
| R creation            | `synvista_parallel(ds, colors = colors)`                | Same, or `options = list(colors = colors)`                  | Named `...` wins by whole option                    | [A second palette replaces the first](../r/tests/testthat/test-widgets.R)                                                       |
| Widget / Shiny update | Extra `options` wrapper or invalid `"red"`              | `synvista_update(proxy, options = list(colors = colors))`   | Same-view color patches merge by key                | [Visible error, successful retry, working link](../tests/shiny-e2e/shiny.spec.ts); same proxy channel                           |
| Dotplot SVG           | `chart.exportSvg()` over the limit                      | Narrow the viewport and retry, or `await chart.exportPng()` | `maxVectorPoints: 25000`, `overflowPolicy: "error"` | Limit unchanged; [Shiny retries as PNG](../tests/shiny-e2e/app.R)                                                               |

JavaScript object spread is shallow. For a parallel preset, spread `SHINYSYN_CHART_STYLE` first, then set `colors: { ...SHINYSYN_CHART_STYLE.colors, forwardFill: "#2962aa" }`. Spreading the preset last restores its gray forward fill. R has no preset switch: copy the desired values into a named list. The examples keep `trackSubjectFill` at `#b27869`.

Set `backend` (`"auto"` or `"canvas"`) and density `initialBrush` when mounting. Same-view widget refreshes ignore those creation settings. To change a mounted brush use `setBrushWindow` or `synvista_set_brush()`. A browser data change goes in `chart.update({ dataset, options })`. A widget `renderValue` replaces its owned links, including clearing omitted links. A proxy update preserves omitted links. A view switch mounts a new chart.

## Diagnostics and retry

Check `ok` on each returned result. On failure, show the diagnostic `path` and `message` as text, as in `recolor()` in the TypeScript example. Select `cblk-2`, try `"red"`, then `"#2962aa"`. The first call reports `invalid-style` at `colors.forwardFill` with the accepted `#RGB` and `#RRGGBB` forms. The retry changes forward ribbons while keeping the reverse selection.

Standalone widgets and Shiny display the first error in a dismissible alert. In Shiny, the proxy returns immediately. Read `<outputId>_status` for the result and diagnostics, for example `input$parallel_plot_status`. A failed request can report `state: "error"` while the last valid chart remains interactive. The [live app](../tests/shiny-e2e/app.R) exercises these retries:

- **Wrong view:** `resetZoom` requires a micro or dotplot chart. Send the proxy command to the appropriate output ID or choose a supported action for the current view, such as selecting a block on Parallel.
- **Filtering:** `visibleBlockIds.0`, `blockIds.0` or `pairIds.0` identifies the first filter entry. Choose an existing ID in the supplied revision or remove the entry. Widget payloads use one `options` layer, including when changing views. An explicit revision stays bound to its data for the lifetime of that widget.

- **Missing ID:** `blockId` must be eligible in the current chart. Select `blk-1`, try `missing`, then `blk-2`. Linked micro changes to Q2. For a missing feature check both `annotationSetId` and `featureId`.
- **Invalid data:** `features.0.end` refers to the first feature. Set `end > start`. Rebuild with `synvista_dataset()` and omit `revision` or pass `NULL` for an automatic revision. For `revision-fingerprint-mismatch`, supply a new explicit revision for changed data. Canonical JSON retains its own revision.
- **Export overflow:** `points` with `resource-limit` means the SVG would exceed the requested count. Use `synvista_export(proxy, "png")` for all visible points. `overflowPolicy: "truncate"` omits points; `"allow"` bypasses the count guard and can produce a large file.

## Host and export limits

Browser `exportSvg()` uses the current chart dimensions. `exportPng()` uses offscreen Canvas at `scale: 2` by default. Macro and micro `includeSelection` and density `includeBrush` default to `true`. Widget boxes and Shiny output sizes can differ from browser factory defaults. Shiny downloads client-side and reports metadata through `_status`. Standalone R widgets have no Shiny session or proxy.

The [CLI](../packages/cli/README.md) and [local stdio MCP](../packages/mcp/README.md) expose headless SVG via `render` and `render_svg`, with their own flags and arguments. They have no browser selection, brush or PNG retry. Filter the input or request a smaller subset for dense SVG. CLI status is `0` for success, `1` for domain errors and `2` for usage or I/O errors. MCP callers should inspect `isError` and the structured diagnostic payload for failed lookups. `render_svg` also has a default 512 KiB inline limit. Disk writes require an enabled output directory. The [CLI process tests](../packages/cli/tests/cli.test.ts) and [MCP transport tests](../packages/mcp/tests/server.test.ts) check missing IDs and existing limits.

## Writing a figure caption

SynVista leaves legends to the host application or publication. The demo places a reading guide below each chart. Live library charts, widgets and exports use the full plot area. The `includeLabels` export switch controls plot labels. There is no legend option.

When sharing an SVG or PNG, include a separate caption and accessible text alternative. Identify the dataset revision, query and subject assemblies, sequences, and zero-based half-open bounds in bp. Distinguish full sequence length from a data extent covering supplied features and block intervals. Include full IDs for short or omitted labels. Describe any filters, reduction or truncation and use the actual palette if you changed colors.

| View                  | What to explain beside the figure                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parallel and Circular | Query above subject in Parallel. Both default to a shared bp scale. State if Circular assigns a half-circle to each role. Solid untwisted links are forward, twists reverse, dashed envelopes unknown. Name the outlined selection and both block intervals if included.                                                                                                                                                                                                                |
| Density               | State the side, domain, metric and binning. Counts use feature starts or the starts of paired features for anchors. Give the maximum per bin. Default heatmaps darken with count and bars grow taller. Empty bins have the lightest shade or no bar. Record any outlined interval with `getBrushWindow()`.                                                                                                                                                                              |
| Microsynteny          | Give both regions, independent or shared bp scales, and zoom. Track titles identify the regions. Arrows follow strand; boxes hide direction. Ribbons twist for opposite strands. Dashes indicate unknowns. Strand and block orientation are independent. Name the focused feature and any selected feature or pair.                                                                                                                                                                     |
| Dotplot               | One point per pair of midpoints. Query X increases rightward, subject Y upward. Copy accumulated bp bounds from `getViewport()` or the four edit fields before exporting. The viewport includes points on both edges `[start,end]`. Genomic spans remain `[start,end)`. Orientation uses blue for forward, red for reverse and purple for unknown by default. Uniform uses one color. For score, give the score definition, numeric range, and colors for low, high and missing values. |

See the [five-view captions and comparison](verification/m5-figures/README.md#companion-key-and-retest-results) for a worked example.
