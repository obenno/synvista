SYNVISTA_VIEWS <- c("parallel", "circular", "density", "micro", "dotplot")

merge_widget_options <- function(options, dots) {
  if (is.null(options)) {
    options <- list()
  }
  if (!is.list(options)) {
    stop("`options` must be a named list.", call. = FALSE)
  }
  if (length(options) > 0L) {
    opt_names <- names(options)
    if (is.null(opt_names) || any(!nzchar(opt_names))) {
      stop("All elements of `options` must be named.", call. = FALSE)
    }
  }
  if (length(dots) > 0L) {
    dot_names <- names(dots)
    if (is.null(dot_names) || any(!nzchar(dot_names))) {
      stop("All additional chart options passed via `...` must be named.", call. = FALSE)
    }
    for (nm in dot_names) {
      options[[nm]] <- dots[[nm]]
    }
  }
  options
}

create_synvista_widget <- function(
  view,
  dataset,
  options = list(),
  links = NULL,
  width = NULL,
  height = NULL,
  elementId = NULL,
  dots = list(),
  default_height = 520
) {
  if (!is_non_empty_string(view) || !(view %in% SYNVISTA_VIEWS)) {
    stop(
      sprintf(
        "`view` must be one of %s.",
        paste(sprintf('"%s"', SYNVISTA_VIEWS), collapse = ", ")
      ),
      call. = FALSE
    )
  }
  if (!is.null(elementId)) {
    check_non_empty_string(elementId, "elementId")
  }

  wire_dataset <- normalize_dataset_wire(dataset, "dataset")
  merged_options <- merge_widget_options(options, dots)
  wire_links <- normalize_links_wire(links, "links")

  payload <- list(
    view = view,
    dataset = wire_dataset
  )
  if (length(merged_options) > 0L) {
    payload$options <- merged_options
  }
  if (!is.null(wire_links)) {
    payload$links <- wire_links
  }
  if (!is.null(elementId)) {
    payload$outputId <- elementId
  }

  widget <- htmlwidgets::createWidget(
    name = "synvista",
    x = payload,
    width = width,
    height = height,
    package = "synvista",
    elementId = elementId,
    sizingPolicy = htmlwidgets::sizingPolicy(
      defaultWidth = "100%",
      defaultHeight = default_height,
      viewer.fill = TRUE,
      browser.fill = TRUE,
      knitr.figure = FALSE
    )
  )
  attr(widget, "TOJSON_ARGS") <- list(auto_unbox = TRUE, null = "null", na = "null")
  widget
}

#' Create a SynVista parallel macro-synteny widget
#'
#' Renders an interactive parallel-track macro-synteny visualization backed by
#' `@synvista/shiny` and `@synvista/browser`.
#'
#' @param dataset A dataset produced by [synvista_dataset()], a raw JSON object
#'   from [read_synvista_json()], a raw canonical `0.1.0` JSON string, or a
#'   canonical `0.1.0` R list.
#' @param options Optional named list of chart options forwarded to
#'   `@synvista/browser` (`ParallelChartOptions`).
#' @param links Optional [synvista_link_density_micro()] or
#'   [synvista_link_macro_density_micro()] declaration, or a list of link
#'   declarations.
#' @param width Optional widget width (CSS unit or pixels).
#' @param height Optional widget height (CSS unit or pixels).
#' @param elementId Optional explicit DOM element ID.
#' @param ... Additional named chart options merged into `options`.
#'
#' @return An `htmlwidget` of class `c("synvista", "htmlwidget")`.
#' @export
#' @examples
#' ds <- synvista_dataset(
#'   assemblies = data.frame(id = c("asm-q", "asm-s")),
#'   sequences = data.frame(assembly_id = c("asm-q", "asm-s"), id = c("chrQ1", "chrS1"))
#' )
#' synvista_parallel(ds)
synvista_parallel <- function(
  dataset,
  options = list(),
  links = NULL,
  width = NULL,
  height = NULL,
  elementId = NULL,
  ...
) {
  create_synvista_widget(
    view = "parallel",
    dataset = dataset,
    options = options,
    links = links,
    width = width,
    height = height,
    elementId = elementId,
    dots = list(...),
    default_height = 520
  )
}

#' Create a SynVista circular macro-synteny widget
#'
#' Renders an interactive circular chord macro-synteny visualization backed by
#' `@synvista/shiny` and `@synvista/browser`.
#'
#' @inheritParams synvista_parallel
#' @return An `htmlwidget` of class `c("synvista", "htmlwidget")`.
#' @export
#' @examples
#' ds <- synvista_dataset(
#'   assemblies = data.frame(id = c("asm-q", "asm-s")),
#'   sequences = data.frame(assembly_id = c("asm-q", "asm-s"), id = c("chrQ1", "chrS1"))
#' )
#' synvista_circular(ds)
synvista_circular <- function(
  dataset,
  options = list(),
  links = NULL,
  width = NULL,
  height = NULL,
  elementId = NULL,
  ...
) {
  create_synvista_widget(
    view = "circular",
    dataset = dataset,
    options = options,
    links = links,
    width = width,
    height = height,
    elementId = elementId,
    dots = list(...),
    default_height = 560
  )
}

#' Create a SynVista 1D density brush widget
#'
#' Renders an interactive 1D genomic density heatmap/bar view with brush window
#' selection backed by `@synvista/shiny` and `@synvista/browser`.
#'
#' @inheritParams synvista_parallel
#' @return An `htmlwidget` of class `c("synvista", "htmlwidget")`.
#' @export
#' @examples
#' ds <- synvista_dataset(
#'   assemblies = data.frame(id = c("asm-q", "asm-s")),
#'   sequences = data.frame(assembly_id = c("asm-q", "asm-s"), id = c("chrQ1", "chrS1"))
#' )
#' synvista_density(ds)
synvista_density <- function(
  dataset,
  options = list(),
  links = NULL,
  width = NULL,
  height = NULL,
  elementId = NULL,
  ...
) {
  create_synvista_widget(
    view = "density",
    dataset = dataset,
    options = options,
    links = links,
    width = width,
    height = height,
    elementId = elementId,
    dots = list(...),
    default_height = 160
  )
}

#' Create a SynVista micro-synteny widget
#'
#' Renders an interactive feature-level micro-synteny view with horizontal zoom,
#' feature/pair selection, and focus centering backed by `@synvista/shiny` and
#' `@synvista/browser`.
#'
#' @inheritParams synvista_parallel
#' @return An `htmlwidget` of class `c("synvista", "htmlwidget")`.
#' @export
#' @examples
#' ds <- synvista_dataset(
#'   assemblies = data.frame(id = c("asm-q", "asm-s")),
#'   sequences = data.frame(assembly_id = c("asm-q", "asm-s"), id = c("chrQ1", "chrS1"))
#' )
#' synvista_micro(ds)
synvista_micro <- function(
  dataset,
  options = list(),
  links = NULL,
  width = NULL,
  height = NULL,
  elementId = NULL,
  ...
) {
  create_synvista_widget(
    view = "micro",
    dataset = dataset,
    options = options,
    links = links,
    width = width,
    height = height,
    elementId = elementId,
    dots = list(...),
    default_height = 320
  )
}

#' Create a SynVista 2D dotplot widget
#'
#' Renders an interactive 2D anchor-pair dotplot with brush zoom, color modes,
#' and viewport reporting backed by `@synvista/shiny` and `@synvista/browser`.
#'
#' @inheritParams synvista_parallel
#' @return An `htmlwidget` of class `c("synvista", "htmlwidget")`.
#' @export
#' @examples
#' ds <- synvista_dataset(
#'   assemblies = data.frame(id = c("asm-q", "asm-s")),
#'   sequences = data.frame(assembly_id = c("asm-q", "asm-s"), id = c("chrQ1", "chrS1"))
#' )
#' synvista_dotplot(ds)
synvista_dotplot <- function(
  dataset,
  options = list(),
  links = NULL,
  width = NULL,
  height = NULL,
  elementId = NULL,
  ...
) {
  create_synvista_widget(
    view = "dotplot",
    dataset = dataset,
    options = options,
    links = links,
    width = width,
    height = height,
    elementId = elementId,
    dots = list(...),
    default_height = 520
  )
}

#' Shiny output and render functions for SynVista widgets
#'
#' Standard `htmlwidgets` output and render bindings for embedding any SynVista
#' view (`parallel`, `circular`, `density`, `micro`, `dotplot`) inside a Shiny
#' application.
#'
#' When running inside Shiny, widgets emit structured reactive inputs under
#' `<outputId>_select`, `<outputId>_brush`, `<outputId>_viewport`,
#' `<outputId>_focus`, and `<outputId>_status`.
#'
#' @param outputId Output variable name to read the widget from.
#' @param width,height Valid CSS units (for example `"100%"`, `"520px"`, or
#'   numeric pixel values).
#' @param expr An expression returning a SynVista widget created by
#'   [synvista_parallel()], [synvista_circular()], [synvista_density()],
#'   [synvista_micro()], or [synvista_dotplot()].
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Logical; is `expr` already a quoted expression?
#'
#' @return `synvistaOutput()` returns a Shiny UI output element;
#'   `renderSynvista()` returns a Shiny render function.
#' @name synvista-shiny
#' @export
#' @examples
#' synvistaOutput("macro_plot", height = "480px")
synvistaOutput <- function(outputId, width = "100%", height = "520px") {
  check_non_empty_string(outputId, "outputId")
  htmlwidgets::shinyWidgetOutput(
    outputId = outputId,
    name = "synvista",
    width = htmltools::validateCssUnit(width),
    height = htmltools::validateCssUnit(height),
    package = "synvista"
  )
}

#' @rdname synvista-shiny
#' @export
renderSynvista <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, synvistaOutput, env, quoted = TRUE)
}
