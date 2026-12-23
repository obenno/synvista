new_mock_session <- function(ns_prefix = "") {
  sent <- list()
  env <- new.env(parent = emptyenv())
  env$sent <- sent
  env$ns <- function(id) {
    if (!nzchar(ns_prefix)) id else paste0(ns_prefix, "-", id)
  }
  env$sendCustomMessage <- function(type, message) {
    env$sent[[length(env$sent) + 1L]] <- list(type = type, message = message)
    invisible(NULL)
  }
  env
}

test_that("synvistaProxy() resolves module namespaces without double-prefixing", {
  root_session <- new_mock_session()
  p_root <- synvistaProxy("macro_plot", session = root_session)
  expect_s3_class(p_root, "synvista_proxy")
  expect_identical(p_root$id, "macro_plot")

  mod_session <- new_mock_session("mod1")
  p_mod <- synvistaProxy("macro_plot", session = mod_session)
  expect_identical(p_mod$id, "mod1-macro_plot")

  p_mod_pre <- synvistaProxy("mod1-macro_plot", session = mod_session)
  expect_identical(p_mod_pre$id, "mod1-macro_plot")

  expect_error(synvistaProxy("", session = root_session), "outputId")
  expect_error(synvistaProxy("macro_plot", session = NULL), "session")
})

test_that("all pipeable proxy actions emit exact synvista:proxy wire messages", {
  sess <- new_mock_session()
  ds <- synvista_dataset(
    assemblies = data.frame(id = c("asm-q", "asm-s")),
    sequences = data.frame(assembly_id = c("asm-q", "asm-s"), id = c("chrQ1", "chrS1"))
  )
  link <- synvista_link_density_micro("dens", "micro")

  proxy <- synvistaProxy("plot1", session = sess) |>
    synvista_update(dataset = ds, options = list(backend = "canvas2d"), view = "parallel", links = link) |>
    synvista_select_block("b1") |>
    synvista_select_block(NULL) |>
    synvista_set_brush(start = 100, end = 500, silent = TRUE) |>
    synvista_clear_brush(silent = FALSE) |>
    synvista_center_feature("ann-q", "qf1", options = list(windowBp = 5000)) |>
    synvista_set_viewport(x_domain = c(0, 1000), y_domain = list(start = 200, end = 900)) |>
    synvista_reset_zoom() |>
    synvista_export(format = "svg", filename = "figure.svg", download = FALSE) |>
    synvista_export(format = "png", filename = "figure.png", download = TRUE, options = list(scale = 2))

  expect_s3_class(proxy, "synvista_proxy")
  expect_length(sess$sent, 10L)
  expect_true(all(vapply(sess$sent, function(x) identical(x$type, "synvista:proxy"), logical(1L))))

  decode <- function(idx) {
    wire <- jsonlite::toJSON(sess$sent[[idx]]$message, auto_unbox = TRUE, null = "null", na = "null")
    jsonlite::fromJSON(wire, simplifyVector = FALSE)
  }

  # 1. update
  m1 <- decode(1L)
  expect_identical(m1$id, "plot1")
  expect_identical(m1$action, "update")
  expect_identical(m1$view, "parallel")
  expect_identical(m1$dataset$format, "synvista-columnar/1")
  expect_identical(m1$options$backend, "canvas2d")
  expect_length(m1$links, 1L)
  expect_identical(m1$links[[1L]]$kind, "density-micro")

  # 2. selectBlock (select)
  m2 <- decode(2L)
  expect_identical(m2$action, "selectBlock")
  expect_identical(m2$blockId, "b1")

  # 3. selectBlock (clear -> explicit JSON null)
  m3_raw <- as.character(jsonlite::toJSON(sess$sent[[3L]]$message, auto_unbox = TRUE, null = "null", na = "null"))
  expect_match(m3_raw, '"blockId":null', fixed = TRUE)
  m3 <- decode(3L)
  expect_identical(m3$action, "selectBlock")
  expect_null(m3$blockId)

  # 4. setBrushWindow
  m4 <- decode(4L)
  expect_identical(m4$action, "setBrushWindow")
  expect_equal(m4$window$start, 100)
  expect_equal(m4$window$end, 500)
  expect_identical(m4$silent, TRUE)

  # 5. clearBrush
  m5 <- decode(5L)
  expect_identical(m5$action, "clearBrush")
  expect_identical(m5$silent, FALSE)

  # 6. centerOnFeature
  m6 <- decode(6L)
  expect_identical(m6$action, "centerOnFeature")
  expect_identical(m6$feature$annotationSetId, "ann-q")
  expect_identical(m6$feature$featureId, "qf1")
  expect_equal(m6$options$windowBp, 5000)

  # 7. setViewport
  m7 <- decode(7L)
  expect_identical(m7$action, "setViewport")
  expect_equal(m7$viewport$xDomain$start, 0)
  expect_equal(m7$viewport$xDomain$end, 1000)
  expect_equal(m7$viewport$yDomain$start, 200)
  expect_equal(m7$viewport$yDomain$end, 900)

  # 8. resetZoom
  m8 <- decode(8L)
  expect_identical(m8$action, "resetZoom")

  # 9. exportSvg
  m9 <- decode(9L)
  expect_identical(m9$action, "exportSvg")
  expect_identical(m9$filename, "figure.svg")
  expect_identical(m9$download, FALSE)

  # 10. exportPng
  m10 <- decode(10L)
  expect_identical(m10$action, "exportPng")
  expect_identical(m10$filename, "figure.png")
  expect_identical(m10$download, TRUE)
  expect_equal(m10$options$scale, 2)
})

test_that("proxy actions validate inputs cleanly", {
  sess <- new_mock_session()
  proxy <- synvistaProxy("plot1", session = sess)

  expect_error(synvista_reset_zoom(list()), "synvista_proxy")
  expect_error(synvista_update(proxy), "at least one")
  expect_error(synvista_update(proxy, view = "bogus"), "view")
  expect_error(synvista_select_block(proxy, ""), "block_id")
  expect_error(synvista_set_brush(proxy, start = 500, end = 500), "start.*end")
  expect_error(synvista_center_feature(proxy, annotation_set_id = "ann-q"), "feature_id")
  expect_error(synvista_set_viewport(proxy), "x_domain|y_domain|viewport")
  expect_error(synvista_set_viewport(proxy, x_domain = c(100, 50)), "start.*end")
  expect_error(synvista_export(proxy, format = "pdf"), "arg")
  expect_error(synvista_update(proxy, options = list(1, 2)), "named")
  expect_error(synvista_update(proxy, options = list(a = 1, 2)), "named")
  expect_error(
    synvista_center_feature(proxy, "ann-q", "qf1", options = list(100)),
    "named"
  )
  expect_error(
    synvista_export(proxy, format = "png", options = list(2)),
    "named"
  )
})

test_that("empty list() options in proxy actions serialize as JSON {} under jsonlite and shiny", {
  sess <- new_mock_session()
  synvistaProxy("plot1", session = sess) |>
    synvista_update(options = list()) |>
    synvista_center_feature("ann-q", "qf1", options = list()) |>
    synvista_export(format = "svg", options = list())

  expect_length(sess$sent, 3L)

  for (idx in seq_along(sess$sent)) {
    msg <- sess$sent[[idx]]$message
    wire_jsonlite <- as.character(jsonlite::toJSON(msg, auto_unbox = TRUE, null = "null", na = "null"))
    wire_shiny <- as.character(shiny:::toJSON(msg))
    expect_match(wire_jsonlite, '"options":{}', fixed = TRUE)
    expect_false(grepl('"options":[]', wire_jsonlite, fixed = TRUE))
    expect_match(wire_shiny, '"options":{}', fixed = TRUE)
    expect_false(grepl('"options":[]', wire_shiny, fixed = TRUE))
  }
})

test_that("proxy list-argument overloads support snake_case, camelCase, and validation", {
  sess <- new_mock_session()
  proxy <- synvistaProxy("plot1", session = sess)

  proxy |>
    synvista_set_brush(window = list(sequence_id = "chrQ1", start = 100, end = 500)) |>
    synvista_set_brush(window = list(sequenceId = "chrQ1", start = 200, end = 600), silent = TRUE) |>
    synvista_set_brush() |>
    synvista_center_feature(feature = list(annotation_set_id = "ann-q", feature_id = "qf1")) |>
    synvista_center_feature(feature = list(annotationSetId = "ann-s", featureId = "sf2")) |>
    synvista_set_viewport(viewport = list(x_domain = c(0, 1000), y_domain = list(start = 50, end = 450))) |>
    synvista_set_viewport(viewport = list(xDomain = c(10, 500), yDomain = NULL))

  expect_length(sess$sent, 7L)

  decode <- function(idx) {
    wire <- jsonlite::toJSON(sess$sent[[idx]]$message, auto_unbox = TRUE, null = "null", na = "null")
    jsonlite::fromJSON(wire, simplifyVector = FALSE)
  }

  # synvista_set_brush window list overloads & clear
  b1 <- decode(1L)
  expect_identical(b1$action, "setBrushWindow")
  expect_identical(b1$window$sequence_id, "chrQ1")
  expect_equal(b1$window$start, 100)
  expect_equal(b1$window$end, 500)

  b2 <- decode(2L)
  expect_identical(b2$action, "setBrushWindow")
  expect_identical(b2$window$sequenceId, "chrQ1")
  expect_equal(b2$window$start, 200)
  expect_equal(b2$window$end, 600)
  expect_identical(b2$silent, TRUE)

  b3_raw <- as.character(jsonlite::toJSON(sess$sent[[3L]]$message, auto_unbox = TRUE, null = "null", na = "null"))
  expect_match(b3_raw, '"window":null', fixed = TRUE)

  # synvista_center_feature list overloads
  c1 <- decode(4L)
  expect_identical(c1$action, "centerOnFeature")
  expect_identical(c1$feature$annotationSetId, "ann-q")
  expect_identical(c1$feature$featureId, "qf1")

  c2 <- decode(5L)
  expect_identical(c2$action, "centerOnFeature")
  expect_identical(c2$feature$annotationSetId, "ann-s")
  expect_identical(c2$feature$featureId, "sf2")

  # synvista_set_viewport list overloads
  v1 <- decode(6L)
  expect_identical(v1$action, "setViewport")
  expect_equal(v1$viewport$xDomain$start, 0)
  expect_equal(v1$viewport$xDomain$end, 1000)
  expect_equal(v1$viewport$yDomain$start, 50)
  expect_equal(v1$viewport$yDomain$end, 450)

  v2_raw <- as.character(jsonlite::toJSON(sess$sent[[7L]]$message, auto_unbox = TRUE, null = "null", na = "null"))
  expect_match(v2_raw, '"yDomain":null', fixed = TRUE)
  v2 <- decode(7L)
  expect_equal(v2$viewport$xDomain$start, 10)
  expect_equal(v2$viewport$xDomain$end, 500)
  expect_null(v2$viewport$yDomain)

  # Mutual exclusivity and validation errors for overloads
  expect_error(
    synvista_set_brush(proxy, start = 10, end = 50, window = list(start = 10, end = 50)),
    "not both"
  )
  expect_error(
    synvista_set_brush(proxy, start = 10, window = list(sequence_id = "chrQ1", start = 10, end = 50)),
    "not both"
  )
  expect_error(synvista_set_brush(proxy, window = list(start = 10)), "start.*end")
  expect_error(synvista_set_brush(proxy, window = list(start = 50, end = 50)), "start.*end")
  expect_error(synvista_set_brush(proxy, window = list(start = -1, end = 50)), "start.*end")

  expect_error(synvista_center_feature(proxy, feature = list()), "annotationSetId")
  expect_error(synvista_center_feature(proxy, feature = list(annotation_set_id = "ann-q")), "featureId")
  expect_error(synvista_center_feature(proxy, feature = list("ann-q", "qf1")), "named")

  expect_error(
    synvista_set_viewport(proxy, x_domain = c(0, 100), viewport = list(xDomain = c(0, 100))),
    "not both"
  )
  expect_error(
    synvista_set_viewport(proxy, y_domain = c(0, 100), viewport = list(y_domain = c(0, 100))),
    "not both"
  )
  expect_error(synvista_set_viewport(proxy, viewport = list()), "xDomain|yDomain")
  expect_error(synvista_set_viewport(proxy, viewport = list(other = c(0, 10))), "xDomain|yDomain")
  expect_error(synvista_set_viewport(proxy, viewport = list(c(0, 10))), "named")
})
