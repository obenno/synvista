test_that("all five widget constructors produce valid synvista htmlwidgets", {
  ds <- synvista_dataset(
    assemblies = data.frame(id = c("asm-q", "asm-s")),
    sequences = data.frame(assembly_id = c("asm-q", "asm-s"), id = c("chrQ1", "chrS1"))
  )

  constructors <- list(
    parallel = synvista_parallel,
    circular = synvista_circular,
    density = synvista_density,
    micro = synvista_micro,
    dotplot = synvista_dotplot
  )

  for (view in names(constructors)) {
    w <- constructors[[view]](ds, backend = "canvas2d", width = 800, height = 400, elementId = paste0("w_", view))
    expect_s3_class(w, "synvista")
    expect_s3_class(w, "htmlwidget")
    expect_identical(w$x$view, view)
    expect_identical(w$x$dataset$format, "synvista-columnar/1")
    expect_identical(w$x$options$backend, "canvas2d")
    expect_identical(w$width, 800)
    expect_identical(w$height, 400)
    expect_identical(w$elementId, paste0("w_", view))
  }
})

test_that("widget constructors accept raw JSON strings, read_synvista_json(), canonical lists, and links", {
  raw_str <- '{"schemaVersion":"0.1.0","datasetId":"ds-str","revision":"1"}'
  w_str <- synvista_parallel(raw_str)
  expect_identical(w_str$x$dataset, raw_str)

  tmp <- withr::local_tempfile(fileext = ".json")
  writeLines(raw_str, tmp, useBytes = TRUE)
  w_file <- synvista_dotplot(read_synvista_json(tmp))
  expect_type(w_file$x$dataset, "character")
  expect_match(w_file$x$dataset, '"datasetId":"ds-str"', fixed = TRUE)

  canonical_list <- list(schemaVersion = "0.1.0", datasetId = "ds-list", revision = "1")
  w_list <- synvista_circular(canonical_list)
  expect_identical(w_list$x$dataset$datasetId, "ds-list")

  link <- synvista_link_density_micro("d1", "m1")
  w_linked <- synvista_density(raw_str, links = link)
  wire <- jsonlite::toJSON(w_linked$x, auto_unbox = TRUE, null = "null", na = "null")
  parsed <- jsonlite::fromJSON(wire, simplifyVector = FALSE)
  expect_length(parsed$links, 1L)
  expect_identical(parsed$links[[1L]]$kind, "density-micro")
  expect_identical(parsed$links[[1L]]$densityId, "d1")
})

test_that("widget constructors reject invalid dataset inputs and unnamed dot options", {
  expect_error(synvista_parallel(123), "dataset")
  expect_error(synvista_parallel("not-json"), "JSON")
  expect_error(synvista_parallel(list(foo = "bar")), "schemaVersion")

  raw_str <- '{"schemaVersion":"0.1.0","datasetId":"ds-str","revision":"1"}'
  expect_error(synvista_parallel(raw_str, "unnamed"), "named")
})

test_that("synvistaOutput() and renderSynvista() create Shiny output and render bindings", {
  out <- synvistaOutput("macro_view", width = "100%", height = "500px")
  html_str <- as.character(out)
  expect_match(html_str, 'id="macro_view"', fixed = TRUE)
  expect_match(html_str, "synvista", fixed = TRUE)
  expect_match(html_str, "html-widget-output", fixed = TRUE)

  ds <- synvista_dataset(
    assemblies = data.frame(id = "asm-a"),
    sequences = data.frame(assembly_id = "asm-a", id = "chr1")
  )
  renderer <- renderSynvista({
    synvista_parallel(ds)
  })
  expect_s3_class(renderer, "shiny.render.function")
})

test_that("widget$x TOJSON_ARGS takes precedence over hostile global htmlwidgets.TOJSON_ARGS", {
  ds <- synvista_dataset(
    assemblies = data.frame(id = c("asm-q", "asm-s"), label = c("Query", NA_character_)),
    sequences = data.frame(
      assembly_id = c("asm-q", "asm-s"),
      id = c("chrQ1", "chrS1"),
      length = c(1000L, NA_integer_)
    )
  )
  w <- synvista_parallel(ds)
  expect_true(is.list(attr(w$x, "TOJSON_ARGS", exact = TRUE)))

  old_opt <- options(htmlwidgets.TOJSON_ARGS = list(na = "string", auto_unbox = FALSE))
  on.exit(options(old_opt), add = TRUE)

  wire <- htmlwidgets:::toJSON(w)
  parsed <- jsonlite::fromJSON(as.character(wire), simplifyVector = FALSE)
  expect_identical(parsed$x$view, "parallel")
  expect_identical(parsed$x$dataset$assemblies$label[[1L]], "Query")
  expect_null(parsed$x$dataset$assemblies$label[[2L]])
  expect_identical(parsed$x$dataset$sequences$length[[1L]], 1000L)
  expect_null(parsed$x$dataset$sequences$length[[2L]])
})

test_that("widget options = list() never serializes as JSON [] and merge_widget_options returns {}", {
  ds <- synvista_dataset(
    assemblies = data.frame(id = c("asm-q", "asm-s")),
    sequences = data.frame(assembly_id = c("asm-q", "asm-s"), id = c("chrQ1", "chrS1"))
  )

  w <- synvista_parallel(ds, options = list())
  expect_null(w$x$options)
  wire_widget <- as.character(htmlwidgets:::toJSON(w))
  expect_false(grepl('"options":[]', wire_widget, fixed = TRUE))

  merged <- merge_widget_options(list(), list())
  expect_identical(
    as.character(jsonlite::toJSON(list(options = merged), auto_unbox = TRUE)),
    '{"options":{}}'
  )
  expect_identical(
    as.character(shiny:::toJSON(list(options = merged))),
    '{"options":{}}'
  )
})
test_that("named chart arguments replace the corresponding option, including a palette", {
  widget <- synvista_parallel(
    '{"schemaVersion":"0.1.0","datasetId":"ds","revision":"1"}',
    options = list(
      colors = list(forwardFill = "#abc", reverseFill = "#def"),
      opacity = 0.5
    ),
    colors = list(forwardFill = "#2962aa")
  )
  expect_identical(widget$x$options$colors, list(forwardFill = "#2962aa"))
  expect_identical(widget$x$options$opacity, 0.5)
})

test_that("showControls and showSummary serialize as unboxed JSON booleans", {
  widget <- synvista_parallel(
    '{"schemaVersion":"0.1.0","datasetId":"ds","revision":"1"}',
    showControls = FALSE,
    showSummary = TRUE
  )
  expect_identical(widget$x$options$showControls, FALSE)
  expect_identical(widget$x$options$showSummary, TRUE)
  wire <- as.character(htmlwidgets:::toJSON(widget))
  expect_true(grepl('"showControls":false', wire, fixed = TRUE))
  expect_true(grepl('"showSummary":true', wire, fixed = TRUE))
})

test_that("showExtentBasis and labelRotation serialize cleanly for parallel, circular, and dotplot", {
  raw <- '{"schemaVersion":"0.1.0","datasetId":"ds","revision":"1"}'
  wp <- synvista_parallel(raw, options = list(showExtentBasis = FALSE))
  wc <- synvista_circular(raw, showExtentBasis = TRUE)
  wd <- synvista_dotplot(raw, labelRotation = "none")

  expect_identical(wp$x$options$showExtentBasis, FALSE)
  expect_identical(wc$x$options$showExtentBasis, TRUE)
  expect_identical(wd$x$options$labelRotation, "none")

  expect_true(grepl('"showExtentBasis":false', as.character(htmlwidgets:::toJSON(wp)), fixed = TRUE))
  expect_true(grepl('"showExtentBasis":true', as.character(htmlwidgets:::toJSON(wc)), fixed = TRUE))
  expect_true(grepl('"labelRotation":"none"', as.character(htmlwidgets:::toJSON(wd)), fixed = TRUE))
})
