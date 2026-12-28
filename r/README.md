# synvista <img src="man/figures/logo.svg" align="right" height="139" alt="" />

`synvista` provides idiomatic `htmlwidgets` and Shiny bindings for SynVista's
five interactive comparative-genomics synteny views (`parallel`, `circular`,
`density`, `micro`, and `dotplot`), backed by the `@synvista/shiny` browser
bundle ([ADR 0008](https://github.com/obenno/synvista/blob/main/docs/adr/0008-standard-shiny-htmlwidgets-protocol.md)).

## Installation

Install `pak` (once) and the `synvista` package from `https://obenno.r-universe.dev`:

```r
install.packages("pak")
pak::repo_add(obenno = "https://obenno.r-universe.dev")
pak::pkg_install("synvista")
stopifnot(as.character(packageVersion("synvista")) == "0.1.0")
```

The bundled script includes SynVista and third-party license notices. Keep
these with redistributed copies of the script.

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

## Dataset revisions

For reactive data, keep `dataset_id` stable and rebuild with `synvista_dataset()`
when the inputs change. Omitting `revision` or passing `NULL` generates an
`r:` revision from the SHA-256 digest of the normalized R columns, metadata and
provenance. Rebuilding identical data reuses its revision. Row order matters.
Rebuild after edits so the revision stays in sync with the data.

If you supply `revision = "release-1"`, use a new value for each changed
snapshot. The browser rejects conflicting revisions and keeps the previous
chart. Canonical JSON retains its supplied revision.

## Chart options and recovery

Use `synvista_parallel(ds, colors = list(forwardFill = "#2962aa"))` at creation.
For an existing Shiny proxy use `synvista_update(proxy, options = list(colors = list(forwardFill = "#2962aa")))`.
The widget displays invalid fields and Shiny reports them in `<outputId>_status`.
See [defaults and custom settings for five views](https://github.com/obenno/synvista/blob/main/docs/chart-options.md) and
the [runnable R examples](https://github.com/obenno/synvista/blob/main/docs/examples/five-views.R).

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

## Local Development & Verification

Sync browser assets from `@synvista/shiny` (repository root):

```bash
npm run shiny:sync
npm run shiny:sync:check
```

Run R documentation, unit tests, `R CMD check`, and live Shiny Playwright E2E
in the isolated `r/pixi.toml` environment (leaving root `pixi.toml` and
`pixi.lock` untouched):

```bash
pixi run --manifest-path r/pixi.toml document
pixi run --manifest-path r/pixi.toml test
pixi run --manifest-path r/pixi.toml check
pixi run --manifest-path r/pixi.toml pkgdown
npm run test:shiny-e2e
```

## Scope & Limits

- `synvista` does not duplicate MCscan file parsing in R; pass canonical `0.1.0`
  JSON via `read_synvista_json()` (e.g., generated by `synvista convert` from
  `@synvista/cli`) or build datasets from tidy R data frames with
  `synvista_dataset()`.
- Legacy ShinySyn message names and outbound input shapes are intentionally
  dropped per [ADR 0008](https://github.com/obenno/synvista/blob/main/docs/adr/0008-standard-shiny-htmlwidgets-protocol.md).
- Public availability requires separate R-universe release approval.
