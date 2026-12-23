test_that("synvista_link_density_micro() constructs a valid density-micro link declaration", {
  minimal <- synvista_link_density_micro("dens_plot", "micro_plot")
  expect_s3_class(minimal, "synvista_link")
  expect_identical(minimal$kind, "density-micro")
  expect_identical(minimal$densityId, "dens_plot")
  expect_identical(minimal$microId, "micro_plot")
  expect_null(minimal$id)
  expect_null(minimal$options)

  full <- synvista_link_density_micro(
    density_id = "dens_plot",
    micro_id = "micro_plot",
    id = "dm-1",
    region_mode = "overlap",
    scale_mode = "shared",
    glyph = "rect",
    pair_ids = "p1",
    on_brush_clear = "preserve",
    sync_initial = TRUE
  )

  wire <- jsonlite::toJSON(full, auto_unbox = TRUE, null = "null", na = "null")
  parsed <- jsonlite::fromJSON(wire, simplifyVector = FALSE)

  expect_identical(parsed$kind, "density-micro")
  expect_identical(parsed$id, "dm-1")
  expect_identical(parsed$densityId, "dens_plot")
  expect_identical(parsed$microId, "micro_plot")
  expect_identical(parsed$options$regionMode, "overlap")
  expect_identical(parsed$options$scaleMode, "shared")
  expect_identical(parsed$options$glyph, "rect")
  expect_identical(parsed$options$pairIds, list("p1"))
  expect_identical(parsed$options$onBrushClear, "preserve")
  expect_identical(parsed$options$syncInitial, TRUE)
})

test_that("synvista_link_macro_density_micro() constructs a valid 3-view link declaration", {
  link <- synvista_link_macro_density_micro(
    macro_id = "macro_plot",
    density_id = "dens_plot",
    micro_id = "micro_plot",
    id = "mdm-1",
    selection_mode = "block",
    density_side = "query",
    initial_brush = list(kind = "fraction", fraction = 0.3, align = "center"),
    constrain_subject_to_block = TRUE,
    on_macro_deselect = "reset-domain",
    glyph = "arrow"
  )

  expect_s3_class(link, "synvista_link")
  wire <- jsonlite::toJSON(link, auto_unbox = TRUE, null = "null", na = "null")
  parsed <- jsonlite::fromJSON(wire, simplifyVector = FALSE)

  expect_identical(parsed$kind, "macro-density-micro")
  expect_identical(parsed$id, "mdm-1")
  expect_identical(parsed$macroId, "macro_plot")
  expect_identical(parsed$densityId, "dens_plot")
  expect_identical(parsed$microId, "micro_plot")
  expect_identical(parsed$options$selectionMode, "block")
  expect_identical(parsed$options$densitySide, "query")
  expect_identical(parsed$options$initialBrush$kind, "fraction")
  expect_equal(parsed$options$initialBrush$fraction, 0.3)
  expect_identical(parsed$options$initialBrush$align, "center")
  expect_identical(parsed$options$constrainSubjectToBlock, TRUE)
  expect_identical(parsed$options$onMacroDeselect, "reset-domain")
  expect_identical(parsed$options$glyph, "arrow")

  string_brush <- synvista_link_macro_density_micro(
    macro_id = "m",
    density_id = "d",
    micro_id = "u",
    initial_brush = "full"
  )
  expect_identical(string_brush$options$initialBrush, "full")
})

test_that("linking helpers reject invalid IDs and option values", {
  expect_error(synvista_link_density_micro("", "micro"), "density_id")
  expect_error(synvista_link_density_micro("dens", ""), "micro_id")
  expect_error(synvista_link_macro_density_micro("", "d", "u"), "macro_id")
  expect_error(
    synvista_link_density_micro("d", "u", region_mode = "bad"),
    "region_mode"
  )
  expect_error(
    synvista_link_macro_density_micro("m", "d", "u", on_macro_deselect = "invalid"),
    "on_macro_deselect"
  )
  expect_error(
    synvista_link_macro_density_micro("m", "d", "u", initial_brush = "half"),
    "initial_brush"
  )
  expect_error(
    synvista_link_density_micro("d", "u", options = list(1, 2)),
    "named"
  )
  expect_error(
    synvista_link_density_micro("d", "u", one_best_hit = list("bitscore")),
    "named"
  )
  expect_error(
    synvista_link_density_micro("d", "u", subject_region = list(0, 100)),
    "named"
  )

  empty_nested <- synvista_link_density_micro(
    "d",
    "u",
    one_best_hit = list(),
    subject_region = list()
  )
  wire_jsonlite <- as.character(jsonlite::toJSON(empty_nested, auto_unbox = TRUE))
  wire_shiny <- as.character(shiny:::toJSON(empty_nested))
  expect_match(wire_jsonlite, '"oneBestHit":{}', fixed = TRUE)
  expect_match(wire_jsonlite, '"subjectRegion":{}', fixed = TRUE)
  expect_match(wire_shiny, '"oneBestHit":{}', fixed = TRUE)
  expect_match(wire_shiny, '"subjectRegion":{}', fixed = TRUE)
})
