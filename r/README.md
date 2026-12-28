# synvista <img src="man/figures/logo.svg" align="right" height="139" alt="" />

`synvista` provides idiomatic `htmlwidgets` and Shiny bindings for SynVista's
five interactive comparative-genomics synteny views (`parallel`, `circular`,
`density`, `micro`, and `dotplot`)—directly in R, Quarto, R Markdown, and
Shiny with no Node.js installation required.

## Installation

Install `pak` (once) and install `synvista` from `https://obenno.r-universe.dev`:

```r
install.packages("pak")
pak::repo_add(obenno = "https://obenno.r-universe.dev")
pak::pkg_install("synvista")
stopifnot(as.character(packageVersion("synvista")) == "0.2.1")
```

## Quick Start

Load one of the bundled canonical `0.1.0` JSON example datasets with
`synvista_example()` and render an interactive macrosynteny plot:

```r
library(synvista)

ds <- read_synvista_json(synvista_example("mixed-orientations.json"))
synvista_parallel(ds)
```

For full walkthroughs of all five views, styling, hiding controls, and linked
Shiny apps, see the [Get started](https://obenno.github.io/synvista/r/articles/synvista.html)
and [Customize styles and build Shiny apps](https://obenno.github.io/synvista/r/articles/shiny-and-styling.html)
articles.

## Key APIs

- **Dataset ingestion & bundled examples:** `synvista_dataset()` builds compact
  `synvista-columnar/1` envelopes from tidy R data frames; `read_synvista_json()`
  passes canonical `0.1.0` JSON files through without re-parsing large row
  arrays in R; `synvista_example()` resolves bundled canonical JSON examples.
- **Per-view widgets:** `synvista_parallel()`, `synvista_circular()`,
  `synvista_density()`, `synvista_micro()`, `synvista_dotplot()`.
- **Shiny bindings:** `synvistaOutput()` and `renderSynvista()`.
- **Imperative Shiny proxy (`"synvista:proxy"`):** `synvistaProxy()` with
  pipeable actions `synvista_update()`, `synvista_select_block()`,
  `synvista_set_brush()`, `synvista_clear_brush()`, `synvista_center_feature()`,
  `synvista_set_viewport()`, `synvista_reset_zoom()`, and `synvista_export()`.
- **Namespaced Shiny inputs:** mounted widgets emit `<outputId>_select`,
  `<outputId>_brush`, `<outputId>_viewport`, `<outputId>_focus`, and
  `<outputId>_status`.
- **Client-side cross-view linking:** `synvista_link_density_micro()` and
  `synvista_link_macro_density_micro()`.

## Dataset Revisions

For reactive data, keep `dataset_id` stable and rebuild with `synvista_dataset()`
when inputs change. Omitting `revision` or passing `NULL` derives an `r:`
revision from the SHA-256 digest of the normalized R columns, metadata, and
provenance. Rebuilding identical data reuses its revision, while row order
changes produce a new revision.

If you supply an explicit `revision = "release-1"`, increment it for each
changed snapshot; the widget rejects conflicting revisions and keeps the
previous chart. Canonical JSON retains its supplied revision.

## Chart Options & Recovery

Pass visual overrides at creation time—for example:

```r
synvista_parallel(ds, colors = list(forwardFill = "#2962aa"))
```

Hide the interactive controls below a canvas with `showControls = FALSE`, or
enable coordinate/status text readouts with `showSummary = TRUE`. On a mounted
Shiny chart, send partial updates with:

```r
synvista_update(proxy, options = list(colors = list(forwardFill = "#2962aa")))
```

Invalid option updates surface diagnostics on the widget and in
`input$<outputId>_status` without discarding the current selection. See
[defaults and custom settings for five views](https://github.com/obenno/synvista/blob/main/docs/chart-options.md)
and the [runnable R examples](https://github.com/obenno/synvista/blob/main/docs/examples/five-views.R).

## Quick Shiny Example

```r
library(shiny)
library(synvista)

ds <- synvista_dataset(
  assemblies = data.frame(id = c("aq", "as")),
  sequences = data.frame(
    assembly_id = c("aq", "as"),
    id = c("Q1", "S1"),
    length = c(1000L, 1200L)
  ),
  sources = data.frame(id = "demo", kind = "synthetic", label = "Example block"),
  blocks = data.frame(
    id = "blk-1",
    query_sequence_id = "Q1", query_start = 100L, query_end = 800L,
    subject_sequence_id = "S1", subject_start = 200L, subject_end = 900L,
    orientation = "forward", membership_coverage = "unavailable",
    source_id = "demo"
  )
)

ui <- fluidPage(
  actionButton("select_blk", "Select block"),
  synvistaOutput("macro_plot", height = "320px"),
  synvistaOutput("density_plot", height = "150px"),
  synvistaOutput("micro_plot", height = "280px")
)

server <- function(input, output, session) {
  output$macro_plot <- renderSynvista({
    synvista_parallel(
      ds,
      links = synvista_link_macro_density_micro(
        macro_id = "macro_plot",
        density_id = "density_plot",
        micro_id = "micro_plot",
        initial_brush = "full"
      )
    )
  })
  output$density_plot <- renderSynvista({ synvista_density(ds) })
  output$micro_plot <- renderSynvista({ synvista_micro(ds) })

  observeEvent(input$select_blk, {
    synvistaProxy("macro_plot", session) |>
      synvista_select_block("blk-1")
  })
}

shinyApp(ui, server)
```

## Checking the R Package Locally

From the `r/` package directory in R:

```r
devtools::document()
devtools::test()
devtools::check()
pkgdown::build_site()
```

## Scope & License

- `synvista` ingests canonical `0.1.0` JSON via `read_synvista_json()` or tidy
  R data frames via `synvista_dataset()`, and does not duplicate MCscan file
  parsing in R.
- MIT License. The bundled widget script includes SynVista and third-party
  license notices; keep them with redistributed copies.
