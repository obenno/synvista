---
title: Link charts across views
description: Connect macrosynteny, density, and microsynteny charts in TypeScript or Shiny using public linking helpers, with loop guards and clean disposal.
---

Connect a macrosynteny chart, a density track, and a microsynteny view so selecting a block updates the density domain and brushing a density window narrows microsynteny to individual features. Try [Linked plots](linked.html) in a JavaScript-enabled browser first to see the **Macrosynteny → Density → Microsynteny** workflow in action.

## Prerequisites

- **Dataset with blocks, features, and anchor pairs:** Use the bundled `linked-inversion.json` example (`@axonflux/synvista-core/examples/linked-inversion.json` in TypeScript/Node, `synvista_example("linked-inversion.json")` in R, or `synvista example copy .` from the CLI), or supply your own canonical `0.1.0` dataset. Every linked chart must share the same dataset revision and use a compatible `side` / `densitySide` (`"query"` or `"subject"`).
- **TypeScript / Browser:** Complete [Embed a chart in TypeScript](typescript.html). Run the browser snippet inside an `async` function or ES module with `macroHost`, `densityHost`, and `microHost` bound to three visible positive-width DOM containers (see the complete reference wiring in [gallery-source.js](gallery-source.js)).
- **R / Shiny:** Complete [Plot synteny in R](r.html) and [Build a Shiny app with SynVista](shiny.html), and define matching `synvistaOutput()` and `renderSynvista()` outputs for all three participating widget IDs.

## Prepare three views in TypeScript

Prepare the dataset once with [`prepareDataset`](reference.html#prepareDataset) and share that immutable handle across three independent chart factories: [`createParallelChart`](reference.html#createParallelChart) (or [`createCircularChart`](reference.html#createCircularChart)), [`createDensityChart`](reference.html#createDensityChart), and [`createMicroChart`](reference.html#createMicroChart). Confirm that the initial [coordinate bounds](guide.html#coordinates) match a valid sequence in your dataset.

## Link charts with `linkMacroDensityMicro`

1. Mount the three charts against the same prepared dataset, then connect them with [`linkMacroDensityMicro`](reference.html#linkMacroDensityMicro) (or [`linkDensityMicro`](reference.html#linkDensityMicro) for two views):

```ts
import { prepareDataset } from "@axonflux/synvista-core";
import rawDataset from "@axonflux/synvista-core/examples/linked-inversion.json";
import {
  createParallelChart,
  createDensityChart,
  createMicroChart,
  linkMacroDensityMicro,
} from "@axonflux/synvista-browser";

const prepared = prepareDataset(rawDataset);
if (!prepared.ok) throw new Error(prepared.diagnostics[0]?.message ?? "Invalid dataset");
const dataset = prepared.value;

const macro = await createParallelChart(macroHost, { dataset, label: "Macrosynteny", height: 320 });
const density = await createDensityChart(densityHost, {
  dataset,
  label: "Density",
  height: 90,
  side: "query",
  metric: "feature-count",
  displayMode: "heatmap",
  binning: { mode: "fixed-count", count: 48 },
});
const micro = await createMicroChart(microHost, {
  dataset,
  label: "Microsynteny",
  height: 280,
  queryRegion: {
    sequence: { assemblyId: "linked-query", sequenceId: "Q" },
    start: 0,
    end: 7800000,
  },
});
if (!macro.ok || !density.ok || !micro.ok) throw new Error("Chart mount failed");

const link = linkMacroDensityMicro({
  macro: macro.value,
  density: density.value,
  micro: micro.value,
  dataset,
  selectionMode: "block",
  initialBrush: { kind: "none" },
  onMacroDeselect: "reset-domain",
});
```

2. Drive and verify the linked workflow on `linked-inversion.json`:
   - Call `macro.value.selectBlock("inversion")`: the density track narrows to `Q [5000000,6200000)` with 28 genes, and microsynteny renders 28 genes and 24 ribbons.
   - Switch metrics with `await density.value.update({ options: { metric: "anchor-count" } })` to count declared anchor pairs by query feature start while keeping the active brush.
   - Narrow microsynteny by dragging the density brush or calling `density.value.setBrushWindow({ start: 5300000, end: 5900000 })`: microsynteny updates to 14 query genes and 12 ribbons. Call `micro.value.resetZoom()` on block or brush changes to show the full selected window.
   - Clear the brush to restore the full block, or clear block selection to restore the full sequence.
3. Dispose of the link **before** disposing of the charts when unmounting:

```ts
link.dispose();
macro.value.dispose();
density.value.dispose();
micro.value.dispose();
```

## Link charts in R and Shiny

Load the bundled `linked-inversion.json` dataset via [`synvista_example()`](reference.html#synvista_example), declare all three participating `synvistaOutput()` slots, and attach [`synvista_link_macro_density_micro()`](reference.html#synvista_link_macro_density_micro) (or [`synvista_link_density_micro()`](reference.html#synvista_link_density_micro)) to one participating widget:

```r
library(shiny)
library(synvista)

ds <- read_synvista_json(synvista_example("linked-inversion.json"))

links <- list(
  synvista_link_macro_density_micro(
    macro_id = "macro_plot",
    density_id = "density_plot",
    micro_id = "micro_plot",
    selection_mode = "block",
    initial_brush = "none",
    on_macro_deselect = "reset-domain"
  )
)

ui <- fluidPage(
  synvistaOutput("macro_plot", height = "320px"),
  synvistaOutput("density_plot", height = "120px"),
  synvistaOutput("micro_plot", height = "280px")
)

server <- function(input, output, session) {
  output$macro_plot <- renderSynvista(synvista_parallel(ds, height = 320, links = links))
  output$density_plot <- renderSynvista(synvista_density(ds, height = 120, side = "query"))
  output$micro_plot <- renderSynvista(synvista_micro(ds, height = 280))
}
```

Widget `renderValue` calls replace the widget's owned links (omitting `links` clears them), whereas [`synvista_update()`](reference.html#synvista_update) proxy calls preserve existing links unless `links` is explicitly supplied.

## Verify and troubleshoot

If linked views show mismatched windows or empty regions, verify that every chart uses the same dataset revision, compatible `densitySide` (`"query"` or `"subject"`), and valid sequence bounds. See [Chart options & recovery](chart-options.html#cross-view-linking-options) for every link option and [Troubleshoot a plot or export](troubleshooting.html) for diagnostic codes.
