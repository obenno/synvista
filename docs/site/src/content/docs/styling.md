---
title: Customize plot styles
description: Customize SynVista colors, presets, track geometry, sequence labels, and SVG or PNG export styling across TypeScript, R, Shiny, and the CLI.
---

Customize colors, track geometry, glyph shapes, sequence display labels, and export backgrounds across all five SynVista views in TypeScript (`@axonflux/synvista-browser`), R and Shiny (`synvista`), the CLI (`synvista render`), and headless SVG (`@axonflux/synvista-core`). Palette tokens under `colors` accept 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hexadecimal strings only (optional `hoverFill` and `selectedFill` also accept `null`, and export `background` also accepts `"transparent"` or `null`); named CSS colors such as `"red"` fail validation before altering the chart.

## Prerequisites

- **Runtime setup:** Complete the quick start for your target environment—[Embed a chart in TypeScript](typescript.html), [Plot synteny in R](r.html), [Build a Shiny app with SynVista](shiny.html), [Plot synteny from the command line](quick-starts.html), or [Query synteny datasets in Node](counts.html) (Node `>=22.12.0` ESM for headless `@axonflux/synvista-core` SVG serialization).
- **Browser host element (TypeScript):** Run browser snippets inside an ES module or `async` function with `host` bound to a visible positive-width `HTMLElement` (for example, `const host = document.getElementById("chart")!;`).
- **Sample dataset:** Examples below use the bundled `mixed-orientations.json` dataset (`@axonflux/synvista-core/examples/mixed-orientations.json` in TypeScript/Node, `synvista_example("mixed-orientations.json")` in R, or `synvista example copy .` from the CLI).

## Override colors in TypeScript and browser apps

Pass `colors` at the top level when mounting a chart, and nest `colors` inside `options` when updating an existing chart. Omitted keys retain their default or committed values, so partial color updates never wipe unrelated tokens.

```ts
import { prepareDataset } from "@axonflux/synvista-core";
import input from "@axonflux/synvista-core/examples/mixed-orientations.json";
import { createParallelChart, SHINYSYN_CHART_STYLE } from "@axonflux/synvista-browser";

const host = document.getElementById("chart")!;
const prepared = prepareDataset(input);
if (!prepared.ok) throw new Error(prepared.diagnostics[0]?.message ?? "Invalid dataset");

// Spread SHINYSYN_CHART_STYLE first, then merge custom color overrides
const created = await createParallelChart(host, {
  dataset: prepared.value,
  label: "Styled macrosynteny",
  ...SHINYSYN_CHART_STYLE,
  colors: {
    ...SHINYSYN_CHART_STYLE.colors,
    forwardFill: "#2962aa",
    reverseFill: "#b91c1c",
  },
});
if (!created.ok) throw new Error(created.diagnostics[0]?.message ?? "Mount failed");

// Update one color later without replacing the remaining palette
const updated = await created.value.update({
  options: { colors: { forwardFill: "#1d4ed8" } },
});
if (!updated.ok) {
  console.error(updated.diagnostics.map((d) => `${d.path.join(".")}: ${d.message}`));
}
```

JavaScript object spread is shallow: spreading `...SHINYSYN_CHART_STYLE` **after** `colors` overwrites your custom `colors` object with the preset defaults. Always spread the preset first and merge `colors` explicitly.

Each view defines its own color token set. The table below lists the most commonly customized keys and exported defaults (`hoverFill` and `selectedFill` are optional `string | null` overrides); see [Palettes and color validation](chart-options.html#palettes-and-color-validation) for every key and default hex value.

| View                  | Common color keys to customize                                                                                                | Default color map / preset                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Parallel and Circular | `forwardFill`, `reverseFill`, `unknownFill`, `trackQueryFill`, `trackSubjectFill`, `trackStroke`, `hoverFill`, `selectedFill` | `DEFAULT_CHART_COLORS`, `SHINYSYN_CHART_COLORS`, and `SHINYSYN_CHART_STYLE` (full options preset) |
| Density               | `heatmapLow`, `heatmapHigh`, `emptyBinFill`, `barFill`, `barStroke`, `brushFill`, `brushStroke`, `backgroundColor`            | `DEFAULT_DENSITY_COLORS`                                                                          |
| Microsynteny          | `forwardFeatureFill`, `reverseFeatureFill`, `forwardRibbonFill`, `reverseRibbonFill`, `focusedFeatureFill`, `selectedStroke`  | `DEFAULT_MICRO_CHART_COLORS`                                                                      |
| Dotplot               | `pointFill`, `forwardFill`, `reverseFill`, `scoreLowFill`, `scoreHighFill`, `unscoredFill`, `gridlineStroke`, `frameStroke`   | `DEFAULT_DOTPLOT_COLORS`                                                                          |

## Customize styles in R and Shiny

In R constructors (`synvista_parallel()`, `synvista_circular()`, `synvista_density()`, `synvista_micro()`, `synvista_dotplot()`), named `...` arguments override matching keys in `options = list(...)` by **replacing the whole option value**. When customizing a palette in R, assemble all desired color keys into one named list before passing `colors`.

```r
library(synvista)

ds <- read_synvista_json(synvista_example("mixed-orientations.json"))

# Combine palette keys in one named list before passing to the widget
palette <- list(
  forwardFill = "#2962aa",
  reverseFill = "#b91c1c",
  trackQueryFill = "#69a3b2",
  trackSubjectFill = "#b27869",
  trackStroke = "#000000"
)

parallel_fig <- synvista_parallel(
  ds,
  options = list(
    colors = palette,
    trackHeight = 15,
    trackCornerRadius = 5,
    trackStrokeWidth = 2,
    opacity = 0.6
  )
)

circular_fig <- synvista_circular(ds, arcAllocation = "half-circle", colors = palette)
density_fig <- synvista_density(ds, displayMode = "bars", metric = "anchor-count")
micro_fig <- synvista_micro(ds, scaleMode = "shared", glyph = "rect")
dotplot_fig <- synvista_dotplot(ds, colorBy = "orientation")
```

Inside your Shiny `server` function (targeting a mounted `synvistaOutput("macro")`), send a partial `colors` list through [`synvistaProxy()`](reference.html#synvistaProxy) to recolor the chart without recreating it or losing the active block selection. Same-view proxy updates merge `colors` by key:

```r
synvistaProxy("macro", session) |>
  synvista_update(options = list(colors = list(forwardFill = "#2962aa")))
```

Passing a nested wrapper (`options = list(options = ...)`) or an invalid color string fails validation asynchronously and reports the diagnostic through `input$<outputId>_status` while leaving the existing widget interactive.

## Adjust layout, tracks, glyphs, and sequence labels

Beyond colors, each view exposes geometry and display switches across browser TypeScript (`create*Chart` / `chart.update({ options: ... })`) and R (`synvista_*()` / `synvista_update()`):

- **Parallel tracks:** Tune `opacity` (default `0.6`), `gap` (default `12`), `trackHeight` (default `12`), `trackCornerRadius` (default `0`), `trackStrokeWidth` (default `1`), `trackOpacity` (default `1`), and padding (`horizontalPadding`, `verticalPadding`, `topPadding`, `bottomPadding`).
- **Circular rings:** Switch `arcAllocation` between `"shared-scale"` (default) and `"half-circle"`, and adjust `ringThickness` (default `12`), `padding` (default `60`), `startAngle` (default `0`, radians clockwise from 12 o'clock), and `tickTargetCount` (default `40`; set `0` to hide ticks).
- **Density tracks:** Switch `displayMode` between `"heatmap"` (default) and `"bars"`, `metric` between `"feature-count"` (default) and `"anchor-count"`, and `binning` (`{ mode: "auto" }` default, `{ mode: "fixed-count", count }`, or `{ mode: "fixed-size", size }`).
- **Microsynteny tracks:** Switch `scaleMode` between `"independent"` (default) and `"shared"`, `glyph` between `"arrow"` (default) and `"rect"`, and adjust `minArrowWidth` (default `8`), `trackHeight` (default `16`), and `opacity` (default `0.35`).
- **Dotplot points:** Switch `colorBy` across `"uniform"` (default), `"orientation"`, or `"score"` (requires `scoreDefinitionId`; optionally clamp the gradient with `scoreRange: { min, max }`), and adjust `pointRadius` (default `2`) and `opacity` (default `0.85`).
- **Controls and text readouts (`showControls`, `showSummary`):** Every browser/R/CLI view defaults to `showControls: true` (interactive dropdowns, buttons, and bounds inputs below the canvas) and `showSummary: false` (coordinate notices, extent lists, and status text hidden while keeping error banners visible); MCP `show_plot` and `render_html` default `showControls: false` and emit clear interactive operation instructions instead (pass `options: { showControls: true }` to opt in). Set `showControls: false` (or `showControls = FALSE` in R / `--no-controls` in CLI HTML) for canvas-only embeds, or `showSummary: true` (`--show-summary` in CLI HTML) to reveal text readouts. Both flags can be toggled at creation or via `chart.update()` / `synvista_update()`.
- **Sequence display labels (`sequenceLabels`):** Rename displayed chromosome or scaffold labels without altering biological identifiers. In TypeScript, key overrides with a NUL separator (`` `${assemblyId}\0${sequenceId}` ``) when both assemblies share a sequence ID such as `"chr1"`, or use bare `sequenceId` as a fallback. Because R strings cannot embed NUL bytes, pass bare `sequenceId` keys in R `sequenceLabels` or set per-sequence `label` columns directly in [`synvista_dataset()`](reference.html#synvista_dataset).

Reusing `host` and `prepared` from the TypeScript example above, pass `sequenceLabels` to replace the dataset's default `"Query Chr 1"` / `"Subject Chr 1"` labels:

```ts
const labeled = await createParallelChart(host, {
  dataset: prepared.value,
  label: "Custom chromosome labels",
  sequenceLabels: {
    "syn-query\0QChr1": "Species A chr1",
    "syn-subject\0SChr1": "Species B chr1",
  },
});
```

## Style CLI and headless SVG exports

The `synvista render` CLI exposes layout, background, and display switches directly on the command line (for example `--background`, `--no-labels`, `--opacity`, `--gap`, `--track-height`, `--allocation`, `--mode`, `--scale-mode`, `--glyph`, and `--color-by`):

```sh
synvista render parallel mixed-orientations.json \
  --width 960 --height 360 --opacity 0.75 --gap 10 --track-height 15 \
  --background transparent --out styled-parallel.svg
```

Pass `--background transparent` or `--background none` to omit the background `<rect>`, or pass a `#RGB` / `#RRGGBB` hex color.

When you need custom color palettes or font styling (`family`, `size`, `weight`, `color`) in headless Node (`>=22.12.0` ESM), pass `colors`, `font`, and `background` to `@axonflux/synvista-core`'s `serialize*Svg()` helpers:

```ts
import { prepareDataset, layoutParallel, serializeParallelSvg } from "@axonflux/synvista-core";
import input from "@axonflux/synvista-core/examples/mixed-orientations.json" with { type: "json" };

const ds = prepareDataset(input);
if (!ds.ok) throw new Error(ds.diagnostics[0]?.message);

const geom = layoutParallel(ds.value, { width: 960, height: 360, gap: 10, trackHeight: 15 });
if (!geom.ok) throw new Error(geom.diagnostics[0]?.message);

const svg = serializeParallelSvg(geom.value, {
  background: "transparent",
  font: { family: "Helvetica, Arial, sans-serif", size: 12, weight: 600, color: "#0f172a" },
  trackCornerRadius: 5,
  trackStrokeWidth: 2,
  colors: {
    forwardFill: "#2962aa",
    reverseFill: "#b91c1c",
    trackQueryFill: "#69a3b2",
    trackSubjectFill: "#b27869",
  },
});
if (!svg.ok) throw new Error(svg.diagnostics[0]?.message);
console.log(svg.value.svg);
```

In browser apps, `chart.exportSvg(options)` and `chart.exportPng(options)` inherit the chart's committed `colors` palette and accept `background`, `font`, PNG pixel `scale` (default `2`), and view-specific visibility toggles (`includeLabels`, `includeSelection`, `includeBrush`, `includeTicks`, `includeTickLabels`, `includeGridlines`; see [Export options](chart-options.html#export-options) for per-view support). SynVista keeps legends outside exported graphics so publication layouts stay uncluttered; record custom colors in the figure caption.

## Verify style changes and troubleshoot

Check the returned result object or Shiny status input after every style change to confirm the update committed cleanly:

- **Browser TypeScript:** Check `result.ok` after creation or `chart.update()`. On failure, inspect `result.diagnostics` for `invalid-style` (non-hex color or out-of-range style value such as `opacity` or `trackStrokeWidth`) or `invalid-option` (misplaced key or invalid layout/view option). Try [Interactive error recovery](browser.html) to observe pre-commit rejection live.
- **R and Shiny:** Inspect `input$<outputId>_status` in Shiny or the widget alert banner when a proxy update fails.
- **Publication figures:** Review every color key and default in [Chart options & recovery](chart-options.html), fix rejected color or placement errors in [Troubleshoot a plot or export](troubleshooting.html#color-update-fails), and follow caption rules in [Export and cite a figure](export.html).
