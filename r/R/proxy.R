SYNVISTA_PROXY_MESSAGE <- "synvista:proxy"

check_synvista_proxy <- function(proxy) {
  if (!inherits(proxy, "synvista_proxy")) {
    stop("`proxy` must be a `synvista_proxy` object created by `synvistaProxy()`.", call. = FALSE)
  }
  proxy
}

send_synvista_proxy <- function(proxy, payload) {
  check_synvista_proxy(proxy)
  msg <- c(list(id = proxy$id), payload)
  proxy$session$sendCustomMessage(SYNVISTA_PROXY_MESSAGE, msg)
  invisible(proxy)
}

normalize_domain_arg <- function(domain, arg) {
  if (is.null(domain)) {
    return(NULL)
  }
  if (is.numeric(domain) && length(domain) == 2L && all(is.finite(domain))) {
    start <- as.numeric(domain[[1L]])
    end <- as.numeric(domain[[2L]])
  } else if (is.list(domain) && is.numeric(domain$start) && is.numeric(domain$end) &&
    length(domain$start) == 1L && length(domain$end) == 1L &&
    is.finite(domain$start) && is.finite(domain$end)) {
    start <- as.numeric(domain$start)
    end <- as.numeric(domain$end)
  } else {
    stop(
      sprintf("`%s` must be a length-2 finite numeric vector or list(start = ..., end = ...).", arg),
      call. = FALSE
    )
  }
  if (start < 0 || end <= start) {
    stop(sprintf("`%s` requires 0 <= start < end.", arg), call. = FALSE)
  }
  list(start = start, end = end)
}

#' Create a Shiny proxy handle for a mounted SynVista widget
#'
#' Creates an imperative proxy handle targeting an existing [synvistaOutput()]
#' instance so Shiny server logic can send incremental updates, selections,
#' brush windows, zoom changes, and export commands over the `"synvista:proxy"`
#' channel without re-rendering the widget.
#'
#' Inside a Shiny module (`shiny::moduleServer()`), `outputId` is automatically
#' namespaced via `session$ns` unless it is already prefixed.
#'
#' @param outputId Output ID of the target SynVista widget.
#' @param session Shiny session object (defaults to
#'   [shiny::getDefaultReactiveDomain()]).
#'
#' @return An S3 object of class `"synvista_proxy"` suitable for piping into
#'   [synvista_update()], [synvista_select_block()], [synvista_set_brush()],
#'   [synvista_clear_brush()], [synvista_center_feature()],
#'   [synvista_set_viewport()], [synvista_reset_zoom()], and
#'   [synvista_export()].
#' @export
#' @examples
#' if (interactive()) {
#'   # Inside a Shiny server function:
#'   synvistaProxy("macro_plot") |>
#'     synvista_select_block("block-1")
#' }
synvistaProxy <- function(outputId, session = shiny::getDefaultReactiveDomain()) {
  check_non_empty_string(outputId, "outputId")
  if (is.null(session) || !is.function(session$sendCustomMessage)) {
    stop(
      "`session` must be an active Shiny session with `sendCustomMessage()`.",
      call. = FALSE
    )
  }

  resolved_id <- outputId
  if (is.function(session$ns)) {
    prefix <- session$ns("")
    if (is.character(prefix) && length(prefix) == 1L && nzchar(prefix) && !startsWith(outputId, prefix)) {
      resolved_id <- session$ns(outputId)
    }
  }

  structure(
    list(id = resolved_id, session = session),
    class = "synvista_proxy"
  )
}

#' @export
print.synvista_proxy <- function(x, ...) {
  cat(sprintf("<synvista_proxy> target: %s\n", x$id))
  invisible(x)
}

#' Update a mounted SynVista widget in place
#'
#' Sends an `"update"` command over `"synvista:proxy"` to update the dataset,
#' chart options, view type, or declarative links of a mounted widget.
#'
#' For the same view, send only the changed chart options. The widget keeps
#' other color keys and existing links when `links` is omitted. `backend` and
#' density `initialBrush` apply at mount only. Use [synvista_set_brush()] to
#' move a mounted brush. Changing views creates a new chart.
#'
#' If the browser rejects an update, check the widget message or the Shiny
#' input named `<outputId>_status`. For example, if `colors.forwardFill` is
#' invalid, retry with `options = list(colors = list(forwardFill = "#2962aa"))`.
#' Leave `revision` out of [synvista_dataset()] to derive it automatically,
#' or give changed data a new explicit revision. A failed validation leaves
#' the last valid selection available.
#'
#' @param proxy A proxy object created by [synvistaProxy()].
#' @param dataset Optional dataset input (`synvista_dataset()`,
#'   `read_synvista_json()`, raw JSON string, or canonical `0.1.0` list).
#' @param options Optional named list of chart options, without a second
#'   `options` wrapper.
#' @param view Optional target view (`"parallel"`, `"circular"`, `"density"`,
#'   `"micro"`, or `"dotplot"`).
#' @param links Optional [synvista_link_density_micro()] or
#'   [synvista_link_macro_density_micro()] object, or a list of links.
#'
#' @return `proxy`, invisibly, for piping.
#' @export
synvista_update <- function(proxy, dataset = NULL, options = NULL, view = NULL, links = NULL) {
  check_synvista_proxy(proxy)
  if (is.null(dataset) && is.null(options) && is.null(view) && is.null(links)) {
    stop(
      "`synvista_update()` requires at least one of `dataset`, `options`, `view`, or `links`.",
      call. = FALSE
    )
  }

  payload <- list(action = "update")
  if (!is.null(view)) {
    if (!is_non_empty_string(view) || !(view %in% SYNVISTA_VIEWS)) {
      stop(
        sprintf(
          "`view` must be one of %s.",
          paste(sprintf('"%s"', SYNVISTA_VIEWS), collapse = ", ")
        ),
        call. = FALSE
      )
    }
    payload$view <- view
  }
  if (!is.null(dataset)) {
    payload$dataset <- normalize_dataset_wire(dataset, "dataset")
  }
  if (!is.null(options)) {
    payload$options <- check_named_list(options, "options")
  }
  if (!is.null(links)) {
    payload$links <- normalize_links_wire(links, "links")
  }

  send_synvista_proxy(proxy, payload)
}

#' Select or clear a synteny block on a macro widget
#'
#' Sends a `"selectBlock"` command over `"synvista:proxy"` to a `parallel` or
#' `circular` widget. Pass `block_id = NULL` to clear the current selection.
#'
#' @param proxy A proxy object created by [synvistaProxy()].
#' @param block_id Character scalar block ID to select, or `NULL` to clear.
#'
#' @return `proxy`, invisibly, for piping.
#' @export
synvista_select_block <- function(proxy, block_id = NULL) {
  check_synvista_proxy(proxy)
  if (!is.null(block_id)) {
    check_non_empty_string(block_id, "block_id")
  }
  send_synvista_proxy(proxy, list(action = "selectBlock", blockId = block_id))
}

#' Set the 1D brush window on a density widget
#'
#' Sends a `"setBrushWindow"` command over `"synvista:proxy"` to a `density`
#' widget. Supply either numeric `start` and `end` bounds, a structured `window`
#' list (`list(start = ..., end = ...)` or full `DensityBrushWindow`), or leave
#' all bounds `NULL` to clear the brush.
#'
#' @param proxy A proxy object created by [synvistaProxy()].
#' @param start Optional non-negative start coordinate (bp).
#' @param end Optional end coordinate (bp), strictly greater than `start`.
#' @param window Optional explicit brush window list (mutually exclusive with
#'   `start`/`end`).
#' @param silent Optional logical; suppress outbound brush change events when
#'   `TRUE`.
#'
#' @return `proxy`, invisibly, for piping.
#' @export
synvista_set_brush <- function(proxy, start = NULL, end = NULL, window = NULL, silent = NULL) {
  check_synvista_proxy(proxy)
  has_bounds <- !is.null(start) || !is.null(end)
  if (has_bounds && !is.null(window)) {
    stop("Supply either `start`/`end` or `window`, not both.", call. = FALSE)
  }

  wire_window <- NULL
  if (has_bounds) {
    if (is.null(start) || is.null(end) ||
      !is.numeric(start) || length(start) != 1L || !is.finite(start) ||
      !is.numeric(end) || length(end) != 1L || !is.finite(end)) {
      stop("`start` and `end` must both be single finite numbers.", call. = FALSE)
    }
    if (start < 0 || end <= start) {
      stop("Brush window requires 0 <= `start` < `end`.", call. = FALSE)
    }
    wire_window <- list(start = as.numeric(start), end = as.numeric(end))
  } else if (!is.null(window)) {
    if (!is.list(window) || is.null(window$start) || is.null(window$end)) {
      stop("`window` must be a list containing numeric `start` and `end`.", call. = FALSE)
    }
    if (!is.numeric(window$start) || !is.numeric(window$end) ||
      length(window$start) != 1L || length(window$end) != 1L ||
      !is.finite(window$start) || !is.finite(window$end) ||
      window$start < 0 || window$end <= window$start) {
      stop("`window` requires finite numeric 0 <= `start` < `end`.", call. = FALSE)
    }
    wire_window <- window
  }

  payload <- list(action = "setBrushWindow", window = wire_window)
  if (!is.null(silent)) {
    payload$silent <- check_optional_flag(silent, "silent")
  }
  send_synvista_proxy(proxy, payload)
}

#' Clear the active 1D brush window on a density widget
#'
#' Sends a `"clearBrush"` command over `"synvista:proxy"` to a `density` widget.
#'
#' @param proxy A proxy object created by [synvistaProxy()].
#' @param silent Optional logical; suppress outbound brush change events when
#'   `TRUE`.
#'
#' @return `proxy`, invisibly, for piping.
#' @export
synvista_clear_brush <- function(proxy, silent = NULL) {
  check_synvista_proxy(proxy)
  payload <- list(action = "clearBrush")
  if (!is.null(silent)) {
    payload$silent <- check_optional_flag(silent, "silent")
  }
  send_synvista_proxy(proxy, payload)
}

#' Center a micro-synteny widget on a specific annotation feature
#'
#' Sends a `"centerOnFeature"` command over `"synvista:proxy"` to a `micro`
#' widget.
#'
#' @param proxy A proxy object created by [synvistaProxy()].
#' @param annotation_set_id Character scalar annotation set ID of the feature.
#' @param feature_id Character scalar feature ID.
#' @param feature Optional list with `annotationSetId` (or `annotation_set_id`)
#'   and `featureId` (or `feature_id`), alternative to scalar arguments.
#' @param options Optional named list of `MicroCenterOnFeatureOptions`.
#'
#' @return `proxy`, invisibly, for piping.
#' @export
synvista_center_feature <- function(
  proxy,
  annotation_set_id = NULL,
  feature_id = NULL,
  feature = NULL,
  options = NULL
) {
  check_synvista_proxy(proxy)
  if (!is.null(feature)) {
    check_named_list(feature, "feature")
    ann <- feature$annotationSetId %||% feature$annotation_set_id
    fid <- feature$featureId %||% feature$feature_id
    check_non_empty_string(ann, "feature$annotationSetId")
    check_non_empty_string(fid, "feature$featureId")
    wire_feature <- list(annotationSetId = ann, featureId = fid)
  } else {
    check_non_empty_string(annotation_set_id, "annotation_set_id")
    check_non_empty_string(feature_id, "feature_id")
    wire_feature <- list(annotationSetId = annotation_set_id, featureId = feature_id)
  }

  payload <- list(action = "centerOnFeature", feature = wire_feature)
  if (!is.null(options)) {
    payload$options <- check_named_list(options, "options")
  }
  send_synvista_proxy(proxy, payload)
}

#' Set the 2D viewport domains on a dotplot widget
#'
#' Sends a `"setViewport"` command over `"synvista:proxy"` to a `dotplot`
#' widget.
#'
#' @param proxy A proxy object created by [synvistaProxy()].
#' @param x_domain Optional query axis domain as `c(start, end)` or
#'   `list(start = ..., end = ...)`.
#' @param y_domain Optional subject axis domain as `c(start, end)` or
#'   `list(start = ..., end = ...)`.
#' @param viewport Optional explicit viewport list (`list(xDomain = ..., yDomain = ...)`).
#'
#' @return `proxy`, invisibly, for piping.
#' @export
synvista_set_viewport <- function(proxy, x_domain = NULL, y_domain = NULL, viewport = NULL) {
  check_synvista_proxy(proxy)
  if (is.null(x_domain) && is.null(y_domain) && is.null(viewport)) {
    stop(
      "`synvista_set_viewport()` requires `x_domain`, `y_domain`, or `viewport`.",
      call. = FALSE
    )
  }
  if (!is.null(viewport) && (!is.null(x_domain) || !is.null(y_domain))) {
    stop("Supply either `x_domain`/`y_domain` or `viewport`, not both.", call. = FALSE)
  }

  if (!is.null(viewport)) {
    check_named_list(viewport, "viewport")
    wire_viewport <- list()
    if ("xDomain" %in% names(viewport) || "x_domain" %in% names(viewport)) {
      raw_x <- if ("xDomain" %in% names(viewport)) viewport$xDomain else viewport$x_domain
      wire_viewport["xDomain"] <- list(normalize_domain_arg(raw_x, "viewport$xDomain"))
    }
    if ("yDomain" %in% names(viewport) || "y_domain" %in% names(viewport)) {
      raw_y <- if ("yDomain" %in% names(viewport)) viewport$yDomain else viewport$y_domain
      wire_viewport["yDomain"] <- list(normalize_domain_arg(raw_y, "viewport$yDomain"))
    }
    if (length(wire_viewport) == 0L) {
      stop("`viewport` must specify at least `xDomain` or `yDomain`.", call. = FALSE)
    }
  } else {
    wire_viewport <- list()
    if (!is.null(x_domain)) {
      wire_viewport$xDomain <- normalize_domain_arg(x_domain, "x_domain")
    }
    if (!is.null(y_domain)) {
      wire_viewport$yDomain <- normalize_domain_arg(y_domain, "y_domain")
    }
  }

  send_synvista_proxy(proxy, list(action = "setViewport", viewport = wire_viewport))
}

#' Reset zoom on a micro-synteny or dotplot widget
#'
#' Sends a `"resetZoom"` command over `"synvista:proxy"` to a `micro` or
#' `dotplot` widget.
#'
#' @param proxy A proxy object created by [synvistaProxy()].
#'
#' @return `proxy`, invisibly, for piping.
#' @export
synvista_reset_zoom <- function(proxy) {
  check_synvista_proxy(proxy)
  send_synvista_proxy(proxy, list(action = "resetZoom"))
}

#' Export SVG or PNG from any mounted SynVista widget
#'
#' Sends an `"exportSvg"` or `"exportPng"` command over `"synvista:proxy"`.
#' When `download = TRUE` (the default), the browser triggers a client-side file
#' download and emits an updated `<outputId>_status` Shiny input containing
#' `exportResult` metadata.
#'
#' @param proxy A proxy object created by [synvistaProxy()].
#' @param format Export format: `"svg"` or `"png"`.
#' @param filename Optional output filename for client-side download.
#' @param download Logical; trigger browser download via `@axonflux/synvista-browser`
#'   `downloadBlob()` (default `TRUE`).
#' @param options Named list of view-specific export options. The default
#'   dotplot SVG limit is 25000 visible points. On a `resource-limit` error,
#'   zoom to fewer points or retry with `format = "png"`.
#'
#' @return `proxy`, invisibly, for piping.
#' @export
synvista_export <- function(
  proxy,
  format = c("svg", "png"),
  filename = NULL,
  download = TRUE,
  options = NULL
) {
  check_synvista_proxy(proxy)
  format <- match.arg(format)
  action <- if (identical(format, "svg")) "exportSvg" else "exportPng"

  payload <- list(
    action = action,
    download = check_optional_flag(download, "download")
  )
  if (!is.null(filename)) {
    check_non_empty_string(filename, "filename")
    payload$filename <- filename
  }
  if (!is.null(options)) {
    payload$options <- check_named_list(options, "options")
  }

  send_synvista_proxy(proxy, payload)
}
