check_optional_choice <- function(x, choices, arg) {
  if (is.null(x)) {
    return(NULL)
  }
  if (!is.character(x) || length(x) != 1L || is.na(x) || !(x %in% choices)) {
    stop(
      sprintf(
        "`%s` must be one of %s.",
        arg,
        paste(sprintf('"%s"', choices), collapse = ", ")
      ),
      call. = FALSE
    )
  }
  x
}

check_optional_flag <- function(x, arg) {
  if (is.null(x)) {
    return(NULL)
  }
  if (!is.logical(x) || length(x) != 1L || is.na(x)) {
    stop(sprintf("`%s` must be TRUE or FALSE.", arg), call. = FALSE)
  }
  x
}

normalize_initial_brush <- function(initial_brush) {
  if (is.null(initial_brush)) {
    return(NULL)
  }
  if (is.character(initial_brush) && length(initial_brush) == 1L && !is.na(initial_brush)) {
    if (initial_brush %in% c("full", "none")) {
      return(initial_brush)
    }
    stop(
      '`initial_brush` string must be "full" or "none", or pass a list with `kind` in c("full", "none", "fraction", "span").',
      call. = FALSE
    )
  }
  if (is.list(initial_brush)) {
    kind <- initial_brush$kind
    if (!is_non_empty_string(kind) || !(kind %in% c("full", "none", "fraction", "span"))) {
      stop(
        '`initial_brush$kind` must be one of "full", "none", "fraction", "span".',
        call. = FALSE
      )
    }
    out <- list(kind = kind)
    if (identical(kind, "fraction")) {
      if (!is.null(initial_brush$fraction)) {
        frac <- initial_brush$fraction
        if (!is.numeric(frac) || length(frac) != 1L || !is.finite(frac) || frac <= 0 || frac > 1) {
          stop("`initial_brush$fraction` must be a number in (0, 1].", call. = FALSE)
        }
        out$fraction <- as.numeric(frac)
      }
      if (!is.null(initial_brush$align)) {
        out$align <- check_optional_choice(
          initial_brush$align,
          c("start", "center", "end"),
          "initial_brush$align"
        )
      }
    } else if (identical(kind, "span")) {
      span_bp <- initial_brush$spanBp %||% initial_brush$span_bp
      if (!is.numeric(span_bp) || length(span_bp) != 1L || !is.finite(span_bp) || span_bp <= 0) {
        stop("`initial_brush$spanBp` (or `span_bp`) must be a positive finite number.", call. = FALSE)
      }
      out$spanBp <- as.numeric(span_bp)
      if (!is.null(initial_brush$align)) {
        out$align <- check_optional_choice(
          initial_brush$align,
          c("start", "center", "end"),
          "initial_brush$align"
        )
      }
    }
    return(out)
  }
  stop(
    '`initial_brush` must be "full", "none", or a list specifying `kind`.',
    call. = FALSE
  )
}

build_density_micro_link_options <- function(
  region_mode = NULL,
  scale_mode = NULL,
  glyph = NULL,
  one_best_hit = NULL,
  pair_ids = NULL,
  subject_region = NULL,
  on_brush_clear = NULL,
  sync_initial = NULL,
  options = list()
) {
  if (!is.list(options)) {
    stop("`options` must be a named list.", call. = FALSE)
  }
  opts <- options
  if (!is.null(region_mode)) {
    opts$regionMode <- check_optional_choice(region_mode, c("contained", "overlap"), "region_mode")
  }
  if (!is.null(scale_mode)) {
    opts$scaleMode <- check_optional_choice(scale_mode, c("independent", "shared"), "scale_mode")
  }
  if (!is.null(glyph)) {
    opts$glyph <- check_optional_choice(glyph, c("arrow", "rect"), "glyph")
  }
  if (!is.null(one_best_hit)) {
    if (!is.list(one_best_hit)) {
      stop("`one_best_hit` must be a named list.", call. = FALSE)
    }
    opts$oneBestHit <- one_best_hit
  }
  if (!is.null(pair_ids)) {
    if (!is.character(pair_ids) || any(is.na(pair_ids) | !nzchar(pair_ids))) {
      stop("`pair_ids` must be a character vector of non-empty pair IDs.", call. = FALSE)
    }
    opts$pairIds <- I(unname(pair_ids))
  }
  if (!is.null(subject_region)) {
    if (!is.list(subject_region)) {
      stop("`subject_region` must be a named list.", call. = FALSE)
    }
    opts$subjectRegion <- subject_region
  }
  if (!is.null(on_brush_clear)) {
    opts$onBrushClear <- check_optional_choice(
      on_brush_clear,
      c("full-domain", "preserve"),
      "on_brush_clear"
    )
  }
  if (!is.null(sync_initial)) {
    opts$syncInitial <- check_optional_flag(sync_initial, "sync_initial")
  }
  opts
}

normalize_links_wire <- function(links, arg = "links") {
  if (is.null(links)) {
    return(NULL)
  }
  if (inherits(links, "synvista_link")) {
    return(list(unclass(links)))
  }
  if (is.list(links)) {
    if (length(links) == 0L) {
      return(list())
    }
    # Support passing a single plain link list with `kind`
    if (!is.null(links$kind) && is.character(links$kind)) {
      return(list(links))
    }
    out <- lapply(seq_along(links), function(i) {
      item <- links[[i]]
      if (inherits(item, "synvista_link")) {
        return(unclass(item))
      }
      if (is.list(item) && is_non_empty_string(item$kind)) {
        return(item)
      }
      stop(
        sprintf(
          "Element %d of `%s` must be created with `synvista_link_density_micro()` or `synvista_link_macro_density_micro()`.",
          i,
          arg
        ),
        call. = FALSE
      )
    })
    return(unname(out))
  }
  stop(
    sprintf(
      "`%s` must be a `synvista_link` object or a list of `synvista_link` objects.",
      arg
    ),
    call. = FALSE
  )
}

#' Declare a client-side density-to-micro cross-view link
#'
#' Creates a declarative link specification consumed by `@synvista/shiny`'s
#' client-side link registry, wiring a density widget's 1D brush directly to a
#' micro-synteny widget via `@synvista/browser`'s `linkDensityMicro()` without
#' Shiny server round-trips.
#'
#' @param density_id Output ID (or `elementId`) of the density widget.
#' @param micro_id Output ID (or `elementId`) of the micro-synteny widget.
#' @param id Optional unique link identifier.
#' @param region_mode Optional interval inclusion mode (`"contained"` or
#'   `"overlap"`).
#' @param scale_mode Optional micro-synteny track scaling mode
#'   (`"independent"` or `"shared"`).
#' @param glyph Optional feature glyph kind (`"arrow"` or `"rect"`).
#' @param one_best_hit Optional named list configuring one-best-hit reduction.
#' @param pair_ids Optional character vector of anchor pair IDs to filter.
#' @param subject_region Optional explicit subject region list.
#' @param on_brush_clear Behavior when the density brush is cleared:
#'   `"full-domain"` or `"preserve"`.
#' @param sync_initial Optional logical; sync an existing density brush
#'   immediately on link activation.
#' @param options Optional named list of additional camelCase link options.
#'
#' @return An S3 object of class `c("synvista_link", "list")`.
#' @export
#' @examples
#' synvista_link_density_micro("density_plot", "micro_plot", glyph = "arrow")
synvista_link_density_micro <- function(
  density_id,
  micro_id,
  id = NULL,
  region_mode = NULL,
  scale_mode = NULL,
  glyph = NULL,
  one_best_hit = NULL,
  pair_ids = NULL,
  subject_region = NULL,
  on_brush_clear = NULL,
  sync_initial = NULL,
  options = list()
) {
  check_non_empty_string(density_id, "density_id")
  check_non_empty_string(micro_id, "micro_id")
  if (!is.null(id)) {
    check_non_empty_string(id, "id")
  }

  opts <- build_density_micro_link_options(
    region_mode = region_mode,
    scale_mode = scale_mode,
    glyph = glyph,
    one_best_hit = one_best_hit,
    pair_ids = pair_ids,
    subject_region = subject_region,
    on_brush_clear = on_brush_clear,
    sync_initial = sync_initial,
    options = options
  )

  spec <- list(
    kind = "density-micro",
    densityId = density_id,
    microId = micro_id
  )
  if (!is.null(id)) {
    spec$id <- id
  }
  if (length(opts) > 0L) {
    spec$options <- opts
  }
  structure(spec, class = c("synvista_link", "list"))
}

#' Declare a client-side macro-density-micro cross-view link
#'
#' Creates a declarative three-view link specification consumed by
#' `@synvista/shiny`'s link registry, wiring a macro widget (`parallel` or
#' `circular`), a `density` widget, and a `micro` widget via
#' `@synvista/browser`'s `linkMacroDensityMicro()`.
#'
#' @param macro_id Output ID (or `elementId`) of the macro (`parallel` or
#'   `circular`) widget.
#' @param density_id Output ID (or `elementId`) of the density widget.
#' @param micro_id Output ID (or `elementId`) of the micro-synteny widget.
#' @param id Optional unique link identifier.
#' @param selection_mode Optional macro block pair resolution mode (`"block"` or
#'   `"region"`).
#' @param density_side Optional target side for density (`"query"` or
#'   `"subject"`).
#' @param initial_brush Optional initial brush strategy: `"full"`, `"none"`, or
#'   a list such as `list(kind = "fraction", fraction = 0.25, align = "start")`
#'   or `list(kind = "span", spanBp = 50000, align = "center")`.
#' @param constrain_subject_to_block Optional logical; constrain micro subject
#'   region to the selected block's subject bounds.
#' @param on_macro_deselect Behavior when macro selection clears:
#'   `"clear-brush"`, `"reset-domain"`, or `"preserve"`.
#' @inheritParams synvista_link_density_micro
#'
#' @return An S3 object of class `c("synvista_link", "list")`.
#' @export
#' @examples
#' synvista_link_macro_density_micro(
#'   macro_id = "macro_plot",
#'   density_id = "density_plot",
#'   micro_id = "micro_plot",
#'   initial_brush = "full"
#' )
synvista_link_macro_density_micro <- function(
  macro_id,
  density_id,
  micro_id,
  id = NULL,
  selection_mode = NULL,
  density_side = NULL,
  initial_brush = NULL,
  constrain_subject_to_block = NULL,
  on_macro_deselect = NULL,
  region_mode = NULL,
  scale_mode = NULL,
  glyph = NULL,
  one_best_hit = NULL,
  pair_ids = NULL,
  subject_region = NULL,
  on_brush_clear = NULL,
  options = list()
) {
  check_non_empty_string(macro_id, "macro_id")
  check_non_empty_string(density_id, "density_id")
  check_non_empty_string(micro_id, "micro_id")
  if (!is.null(id)) {
    check_non_empty_string(id, "id")
  }

  opts <- build_density_micro_link_options(
    region_mode = region_mode,
    scale_mode = scale_mode,
    glyph = glyph,
    one_best_hit = one_best_hit,
    pair_ids = pair_ids,
    subject_region = subject_region,
    on_brush_clear = on_brush_clear,
    sync_initial = NULL,
    options = options
  )
  if (!is.null(selection_mode)) {
    opts$selectionMode <- check_optional_choice(
      selection_mode,
      c("block", "region"),
      "selection_mode"
    )
  }
  if (!is.null(density_side)) {
    opts$densitySide <- check_optional_choice(
      density_side,
      c("query", "subject"),
      "density_side"
    )
  }
  if (!is.null(initial_brush)) {
    opts$initialBrush <- normalize_initial_brush(initial_brush)
  }
  if (!is.null(constrain_subject_to_block)) {
    opts$constrainSubjectToBlock <- check_optional_flag(
      constrain_subject_to_block,
      "constrain_subject_to_block"
    )
  }
  if (!is.null(on_macro_deselect)) {
    opts$onMacroDeselect <- check_optional_choice(
      on_macro_deselect,
      c("clear-brush", "reset-domain", "preserve"),
      "on_macro_deselect"
    )
  }

  spec <- list(
    kind = "macro-density-micro",
    macroId = macro_id,
    densityId = density_id,
    microId = micro_id
  )
  if (!is.null(id)) {
    spec$id <- id
  }
  if (length(opts) > 0L) {
    spec$options <- opts
  }
  structure(spec, class = c("synvista_link", "list"))
}

#' @export
print.synvista_link <- function(x, ...) {
  if (identical(x$kind, "density-micro")) {
    cat(sprintf("<synvista_link> density-micro: %s -> %s\n", x$densityId, x$microId))
  } else {
    cat(
      sprintf(
        "<synvista_link> macro-density-micro: %s -> %s -> %s\n",
        x$macroId,
        x$densityId,
        x$microId
      )
    )
  }
  invisible(x)
}
