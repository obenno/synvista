# From the repository root with synvista loaded. Print one widget, e.g. custom$micro.
comparison <- read_synvista_json("tests/shiny-e2e/canonical-fixture.json")

defaults <- list(
  parallel = synvista_parallel(comparison),
  circular = synvista_circular(comparison),
  density = synvista_density(comparison),
  micro = synvista_micro(comparison),
  dotplot = synvista_dotplot(comparison)
)

# R takes a named list. Override one color before passing the whole palette.
palette <- list(forwardFill = "#808080", trackSubjectFill = "#b27869")
palette$forwardFill <- "#2962aa"
custom <- list(
  parallel = synvista_parallel(comparison, options = list(colors = palette)),
  circular = synvista_circular(comparison, arcAllocation = "half-circle"),
  density = synvista_density(comparison, displayMode = "bars", metric = "anchor-count"),
  micro = synvista_micro(comparison, scaleMode = "shared", glyph = "rect"),
  dotplot = synvista_dotplot(comparison, colorBy = "orientation")
)
