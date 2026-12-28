# Internal helpers for validating and encoding synvista-columnar/1 payloads

is_non_empty_string <- function(x) {
  is.character(x) && length(x) == 1L && !is.na(x) && nzchar(x)
}

check_non_empty_string <- function(x, arg) {
  if (!is_non_empty_string(x)) {
    stop(sprintf("`%s` must be a single non-empty, non-NA character string.", arg), call. = FALSE)
  }
  x
}

check_data_frame <- function(df, arg) {
  if (!is.data.frame(df)) {
    stop(sprintf("`%s` must be a data.frame.", arg), call. = FALSE)
  }
  df
}

check_named_list <- function(x, arg) {
  if (!is.list(x)) {
    stop(sprintf("`%s` must be a named list.", arg), call. = FALSE)
  }
  if (length(x) == 0L) {
    return(structure(list(), names = character(0L)))
  }
  nms <- names(x)
  if (is.null(nms) || any(is.na(nms) | !nzchar(nms))) {
    stop(sprintf("All elements of `%s` must be named.", arg), call. = FALSE)
  }
  x
}

# Normalize column names from snake_case or camelCase to canonical camelCase.
# Rejects unknown columns and ambiguous duplicate aliases.
normalize_table_columns <- function(df, table_name, required_map, optional_map = character()) {
  check_data_frame(df, table_name)
  all_map <- c(required_map, optional_map)
  # all_map names are canonical camelCase; values are snake_case aliases
  canon_names <- names(all_map)
  snake_names <- unname(all_map)

  raw_names <- names(df)
  if (is.null(raw_names)) {
    raw_names <- character()
  }

  out <- list()
  seen_raw <- logical(length(raw_names))

  for (i in seq_along(all_map)) {
    canon <- canon_names[[i]]
    snake <- snake_names[[i]]
    has_canon <- canon %in% raw_names
    has_snake <- !identical(snake, canon) && (snake %in% raw_names)
    if (has_canon && has_snake) {
      stop(
        sprintf(
          "Table `%s` supplies both `%s` and `%s`; provide only one alias.",
          table_name,
          snake,
          canon
        ),
        call. = FALSE
      )
    }
    if (has_canon) {
      out[[canon]] <- df[[canon]]
      seen_raw[raw_names == canon] <- TRUE
    } else if (has_snake) {
      out[[canon]] <- df[[snake]]
      seen_raw[raw_names == snake] <- TRUE
    }
  }

  unknown <- raw_names[!seen_raw]
  if (length(unknown) > 0L) {
    stop(
      sprintf(
        "Table `%s` contains unknown column(s): %s.",
        table_name,
        paste(sprintf("`%s`", unknown), collapse = ", ")
      ),
      call. = FALSE
    )
  }

  missing_req <- setdiff(names(required_map), names(out))
  if (length(missing_req) > 0L) {
    missing_display <- vapply(
      missing_req,
      function(k) {
        alias <- required_map[[k]]
        if (identical(alias, k)) sprintf("`%s`", k) else sprintf("`%s` (or `%s`)", alias, k)
      },
      character(1L)
    )
    stop(
      sprintf(
        "Table `%s` is missing required column(s): %s.",
        table_name,
        paste(missing_display, collapse = ", ")
      ),
      call. = FALSE
    )
  }

  out
}

as_required_string_col <- function(x, table_name, col_name) {
  if (is.factor(x)) {
    x <- as.character(x)
  }
  if (!is.character(x)) {
    stop(sprintf("Column `%s.%s` must be a character vector.", table_name, col_name), call. = FALSE)
  }
  if (any(is.na(x) | !nzchar(x))) {
    stop(
      sprintf("Column `%s.%s` cannot contain NA or empty strings.", table_name, col_name),
      call. = FALSE
    )
  }
  I(unname(x))
}

as_required_label_col <- function(x, table_name, col_name) {
  if (is.factor(x)) {
    x <- as.character(x)
  }
  if (!is.character(x) || any(is.na(x))) {
    stop(
      sprintf("Column `%s.%s` must be a character vector without NA.", table_name, col_name),
      call. = FALSE
    )
  }
  I(unname(x))
}

as_optional_string_col <- function(x, table_name, col_name) {
  if (is.factor(x)) {
    x <- as.character(x)
  }
  if (all(is.na(x)) && is.logical(x)) {
    x <- rep(NA_character_, length(x))
  }
  if (!is.character(x)) {
    stop(sprintf("Column `%s.%s` must be a character vector.", table_name, col_name), call. = FALSE)
  }
  I(unname(x))
}

as_enum_col <- function(x, allowed, table_name, col_name) {
  if (is.factor(x)) {
    x <- as.character(x)
  }
  if (!is.character(x) || any(is.na(x))) {
    stop(
      sprintf(
        "Column `%s.%s` must be one of %s (no NA values).",
        table_name,
        col_name,
        paste(sprintf('"%s"', allowed), collapse = ", ")
      ),
      call. = FALSE
    )
  }
  bad <- unique(x[!(x %in% allowed)])
  if (length(bad) > 0L) {
    stop(
      sprintf(
        "Column `%s.%s` has invalid value(s) %s; allowed values are %s.",
        table_name,
        col_name,
        paste(sprintf('"%s"', bad), collapse = ", "),
        paste(sprintf('"%s"', allowed), collapse = ", ")
      ),
      call. = FALSE
    )
  }
  I(unname(x))
}

MAX_SAFE_INT <- 9007199254740991

as_nonneg_int_col <- function(x, table_name, col_name) {
  if (!is.numeric(x) || any(is.na(x)) || any(!is.finite(x))) {
    stop(
      sprintf("Column `%s.%s` must contain finite, non-NA integers.", table_name, col_name),
      call. = FALSE
    )
  }
  if (any(x < 0 | x > MAX_SAFE_INT | floor(x) != x)) {
    stop(
      sprintf(
        "Column `%s.%s` must contain non-negative safe integers.",
        table_name,
        col_name
      ),
      call. = FALSE
    )
  }
  I(unname(as.numeric(x)))
}

as_optional_pos_int_col <- function(x, table_name, col_name) {
  if (all(is.na(x)) && is.logical(x)) {
    x <- rep(NA_real_, length(x))
  }
  if (!is.numeric(x)) {
    stop(sprintf("Column `%s.%s` must be numeric or integer.", table_name, col_name), call. = FALSE)
  }
  present <- !is.na(x)
  if (any(!is.finite(x[present]) | x[present] < 1 | x[present] > MAX_SAFE_INT | floor(x[present]) != x[present])) {
    stop(
      sprintf(
        "Non-NA values in `%s.%s` must be positive safe integers (>= 1).",
        table_name,
        col_name
      ),
      call. = FALSE
    )
  }
  I(unname(as.numeric(x)))
}

as_optional_numeric_col <- function(x, table_name, col_name) {
  if (all(is.na(x)) && is.logical(x)) {
    x <- rep(NA_real_, length(x))
  }
  if (!is.numeric(x)) {
    stop(sprintf("Column `%s.%s` must be numeric.", table_name, col_name), call. = FALSE)
  }
  present <- !is.na(x)
  if (any(!is.finite(x[present]))) {
    stop(
      sprintf("Non-NA values in `%s.%s` must be finite numbers.", table_name, col_name),
      call. = FALSE
    )
  }
  I(unname(as.numeric(x)))
}

check_interval_order <- function(start, end, table_name, start_col, end_col) {
  s <- as.numeric(start)
  e <- as.numeric(end)
  if (any(s >= e)) {
    stop(
      sprintf(
        "Table `%s` has invalid half-open interval(s): `%s` must be strictly less than `%s`.",
        table_name,
        start_col,
        end_col
      ),
      call. = FALSE
    )
  }
}

as_string_list_col <- function(x, table_name, col_name, allow_null = FALSE, min_items = 0L) {
  if (!is.list(x)) {
    stop(sprintf("Column `%s.%s` must be a list-column of character vectors.", table_name, col_name), call. = FALSE)
  }
  out <- lapply(seq_along(x), function(idx) {
    el <- x[[idx]]
    if (is.null(el)) {
      if (!allow_null) {
        stop(sprintf("Element %d of `%s.%s` cannot be NULL.", idx, table_name, col_name), call. = FALSE)
      }
      return(NULL)
    }
    if (is.factor(el)) {
      el <- as.character(el)
    }
    if (!is.character(el) || any(is.na(el))) {
      stop(
        sprintf("Element %d of `%s.%s` must be a character vector without NA.", idx, table_name, col_name),
        call. = FALSE
      )
    }
    if (length(el) < min_items) {
      stop(
        sprintf("Element %d of `%s.%s` must contain at least %d item(s).", idx, table_name, col_name, min_items),
        call. = FALSE
      )
    }
    if (min_items > 0L && any(!nzchar(el))) {
      stop(
        sprintf("Element %d of `%s.%s` cannot contain empty strings.", idx, table_name, col_name),
        call. = FALSE
      )
    }
    I(unname(el))
  })
  I(out)
}

as_scores_list_col <- function(x, table_name) {
  if (!is.list(x)) {
    stop(sprintf("Column `%s.scores` must be a list-column.", table_name), call. = FALSE)
  }
  out <- lapply(seq_along(x), function(idx) {
    el <- x[[idx]]
    if (is.null(el)) {
      return(NULL)
    }
    if (!is.list(el)) {
      stop(sprintf("Element %d of `%s.scores` must be a list of score objects.", idx, table_name), call. = FALSE)
    }
    I(unname(el))
  })
  I(out)
}

as_metrics_list_col <- function(x, table_name) {
  if (!is.list(x)) {
    stop(sprintf("Column `%s.metrics` must be a list-column.", table_name), call. = FALSE)
  }
  out <- lapply(seq_along(x), function(idx) {
    el <- x[[idx]]
    if (is.null(el)) {
      return(NULL)
    }
    if (!is.list(el)) {
      stop(sprintf("Element %d of `%s.metrics` must be a list of metric objects.", idx, table_name), call. = FALSE)
    }
    normalized <- lapply(el, function(metric) {
      if (!is.list(metric)) {
        stop(sprintf("Each metric in `%s.metrics` must be a named list.", table_name), call. = FALSE)
      }
      if (!is.null(metric$sourceIds)) {
        metric$sourceIds <- I(unname(as.character(metric$sourceIds)))
      } else if (!is.null(metric$source_ids)) {
        metric$sourceIds <- I(unname(as.character(metric$source_ids)))
        metric$source_ids <- NULL
      }
      metric
    })
    I(unname(normalized))
  })
  I(out)
}

normalize_comparison_role <- function(role, side_name) {
  if (!is.list(role)) {
    stop(sprintf("`comparison$%s` must be a named list.", side_name), call. = FALSE)
  }
  asm <- role$assemblyId %||% role$assembly_id
  ann <- role$annotationSetId %||% role$annotation_set_id
  seqs <- role$sequenceIds %||% role$sequence_ids
  check_non_empty_string(asm, sprintf("comparison$%s$assembly_id", side_name))
  check_non_empty_string(ann, sprintf("comparison$%s$annotation_set_id", side_name))
  if (is.null(seqs)) {
    seqs <- character(0L)
  }
  if (is.factor(seqs)) {
    seqs <- as.character(seqs)
  }
  if (!is.character(seqs) || any(is.na(seqs) | !nzchar(seqs))) {
    stop(
      sprintf("`comparison$%s$sequence_ids` must be a character vector of non-empty IDs.", side_name),
      call. = FALSE
    )
  }
  list(
    assemblyId = asm,
    annotationSetId = ann,
    sequenceIds = I(unname(seqs))
  )
}

normalize_provenance <- function(provenance, source_ids) {
  if (is.null(provenance)) {
    return(list(
      sourceIds = I(unname(as.character(source_ids))),
      transformations = I(list())
    ))
  }
  if (!is.list(provenance)) {
    stop("`provenance` must be a named list.", call. = FALSE)
  }
  src_ids <- provenance$sourceIds %||% provenance$source_ids
  if (is.null(src_ids)) {
    src_ids <- as.character(source_ids)
  }
  if (!is.character(src_ids) || length(src_ids) < 1L || any(is.na(src_ids) | !nzchar(src_ids))) {
    stop("`provenance$sourceIds` must be a non-empty character vector.", call. = FALSE)
  }
  transforms <- provenance$transformations
  if (is.null(transforms)) {
    transforms <- list()
  }
  if (!is.list(transforms)) {
    stop("`provenance$transformations` must be a list.", call. = FALSE)
  }
  normalized_transforms <- lapply(seq_along(transforms), function(idx) {
    tr <- transforms[[idx]]
    if (!is.list(tr)) {
      stop("Each entry in `provenance$transformations` must be a named list.", call. = FALSE)
    }
    in_ids <- tr$inputSourceIds %||% tr$input_source_ids %||% character(0L)
    tr$inputSourceIds <- I(unname(as.character(in_ids)))
    tr$input_source_ids <- NULL
    if (is.null(tr$options)) {
      tr$options <- structure(list(), names = character(0L))
    } else {
      tr$options <- check_named_list(
        tr$options,
        sprintf("provenance$transformations[[%d]]$options", idx)
      )
    }
    tr
  })
  list(
    sourceIds = I(unname(src_ids)),
    transformations = I(unname(normalized_transforms))
  )
}

`%||%` <- function(x, y) {
  if (is.null(x)) y else x
}

#' Build a SynVista dataset from tidy R data frames
#'
#' Validates tidy R data frames against canonical `0.1.0` coordinate and enum
#' rules and encodes them into the compact `"synvista-columnar/1"` wire envelope
#' consumed directly by `@axonflux/synvista-shiny`.
#'
#' Column names may use idiomatic R `snake_case` (for example `assembly_id`,
#' `query_start`, `membership_coverage`) or canonical `camelCase` (`assemblyId`,
#' `queryStart`, `membershipCoverage`), but must not supply both aliases in the
#' same table. All genomic coordinates are zero-based, half-open
#' \code{[start, end)} non-negative safe integers with `start < end`.
#'
#' @param assemblies A `data.frame` of genome assemblies with required column
#'   `id` and optional columns `accession` and `label`.
#' @param sequences A `data.frame` of reference sequences with required columns
#'   `assembly_id` (`assemblyId`) and `id`, plus optional `length` and `label`.
#' @param features Optional `data.frame` of annotation features with required
#'   columns `annotation_set_id`, `id`, `assembly_id`, `sequence_id`, `start`,
#'   `end`, `kind`, `strand` (`"forward"`, `"reverse"`, `"unknown"`), and
#'   optional `label`.
#' @param anchor_pairs Optional `data.frame` of canonical anchor pairs with
#'   required columns `id`, `query_feature_id`, `subject_feature_id`, and
#'   optional `query_annotation_set_id`, `subject_annotation_set_id`.
#' @param observations Optional `data.frame` of source observations with
#'   required columns `id`, `pair_id`, `source_id`, and optional
#'   `source_group_source_id`, `source_group_id`, `source_record`, `tags`
#'   (list-column), plus either nested `scores` (list-column) or flat shorthand
#'   `score_raw` (with optional `score_definition_id` and
#'   `score_numeric_value`).
#' @param blocks Optional `data.frame` of synteny blocks with required columns
#'   `id`, `query_sequence_id`, `query_start`, `query_end`,
#'   `subject_sequence_id`, `subject_start`, `subject_end`, `orientation`,
#'   `membership_coverage`, and either `source_id` or list-column `source_ids`,
#'   plus optional `query_assembly_id`, `subject_assembly_id`, and `metrics`.
#' @param memberships Optional `data.frame` of declared block memberships with
#'   required columns `block_id`, `pair_id`, and either `observation_id` or
#'   list-column `observation_ids`.
#' @param annotation_sets Optional `data.frame` of annotation sets (`id`,
#'   `assembly_id`, optional `version`, `label`). When `NULL`, derived from
#'   `comparison`.
#' @param sources Optional `data.frame` of source artifacts (`id`, `kind`,
#'   `label`, optional `uri`, `sha256`, `producer_name`, `producer_version`).
#'   When `NULL`, creates a single `"manual"` source (`id = "r-source"`).
#' @param source_groups Optional `data.frame` of source groups (`source_id`,
#'   `id`, optional `raw_header`, `ordinal`).
#' @param source_mappings Optional `data.frame` of source group-to-block
#'   mappings (`id`, `source_id`, `group_id`, `block_ids`, `basis_kind`,
#'   `basis_description`, optional `basis_observation_ids`).
#' @param score_definitions Optional `data.frame` of score definitions (`id`,
#'   `name`, `direction`, optional `description`, `units`).
#' @param comparison Optional named list with `query` and `subject` role lists
#'   (`assembly_id`, `annotation_set_id`, `sequence_ids`). When `NULL` and
#'   `assemblies` has 1 or 2 rows, inferred automatically.
#' @param dataset_id Non-empty character identifier for the dataset.
#' @param revision Leave `NULL` to derive a revision from the normalized
#'   columnar dataset, including row order and provenance. Rebuilding the same
#'   data gives the same revision. An explicit non-empty string is preserved;
#'   change it when updating the content of an existing `dataset_id`.
#' @param provenance Optional provenance list (`sourceIds`, `transformations`).
#'   Defaults to all `sources$id` with an empty transformation list.
#'
#' @return An S3 object of class `c("synvista_dataset", "synvista_columnar", "list")`
#'   ready to pass to widget constructors or [synvista_update()].
#' @export
#' @examples
#' ds <- synvista_dataset(
#'   assemblies = data.frame(id = c("asm-q", "asm-s")),
#'   sequences = data.frame(
#'     assembly_id = c("asm-q", "asm-s"),
#'     id = c("chrQ1", "chrS1"),
#'     length = c(10000L, 12000L)
#'   )
#' )
#' ds
synvista_dataset <- function(
  assemblies,
  sequences,
  features = NULL,
  anchor_pairs = NULL,
  observations = NULL,
  blocks = NULL,
  memberships = NULL,
  annotation_sets = NULL,
  sources = NULL,
  source_groups = NULL,
  source_mappings = NULL,
  score_definitions = NULL,
  comparison = NULL,
  dataset_id = "synvista-r-dataset",
  revision = NULL,
  provenance = NULL
) {
  check_non_empty_string(dataset_id, "dataset_id")
  if (!is.null(revision)) {
    check_non_empty_string(revision, "revision")
  }

  # 1. assemblies (required)
  asm_raw <- normalize_table_columns(
    assemblies,
    "assemblies",
    required_map = c(id = "id"),
    optional_map = c(label = "label", accession = "accession")
  )
  asm_tbl <- list(id = as_required_string_col(asm_raw$id, "assemblies", "id"))
  if ("label" %in% names(asm_raw)) {
    asm_tbl$label <- as_optional_string_col(asm_raw$label, "assemblies", "label")
  }
  if ("accession" %in% names(asm_raw)) {
    asm_tbl$accession <- as_optional_string_col(asm_raw$accession, "assemblies", "accession")
  }

  # 2. sequences (required)
  seq_raw <- normalize_table_columns(
    sequences,
    "sequences",
    required_map = c(assemblyId = "assembly_id", id = "id"),
    optional_map = c(label = "label", length = "length")
  )
  seq_tbl <- list(
    assemblyId = as_required_string_col(seq_raw$assemblyId, "sequences", "assembly_id"),
    id = as_required_string_col(seq_raw$id, "sequences", "id")
  )
  if ("label" %in% names(seq_raw)) {
    seq_tbl$label <- as_optional_string_col(seq_raw$label, "sequences", "label")
  }
  if ("length" %in% names(seq_raw)) {
    seq_tbl$length <- as_optional_pos_int_col(seq_raw$length, "sequences", "length")
  }

  # 3. annotation_sets (pre-normalize if supplied so comparison inference can use it)
  ann_raw <- NULL
  if (!is.null(annotation_sets)) {
    ann_raw <- normalize_table_columns(
      annotation_sets,
      "annotation_sets",
      required_map = c(id = "id", assemblyId = "assembly_id"),
      optional_map = c(label = "label", version = "version")
    )
  }

  # 4. comparison (infer for 1- or 2-assembly datasets when omitted)
  asm_ids <- as.character(asm_tbl$id)
  seq_asm_ids <- as.character(seq_tbl$assemblyId)
  seq_ids_all <- as.character(seq_tbl$id)

  if (is.null(comparison)) {
    if (length(asm_ids) == 1L) {
      q_asm <- asm_ids[[1L]]
      s_asm <- asm_ids[[1L]]
    } else if (length(asm_ids) == 2L) {
      q_asm <- asm_ids[[1L]]
      s_asm <- asm_ids[[2L]]
    } else {
      stop(
        "`comparison` must be supplied explicitly when `assemblies` does not have 1 or 2 rows.",
        call. = FALSE
      )
    }

    infer_ann_id <- function(target_asm) {
      if (!is.null(ann_raw)) {
        matches <- as.character(ann_raw$id)[as.character(ann_raw$assemblyId) == target_asm]
        if (length(matches) >= 1L) {
          return(matches[[1L]])
        }
      }
      paste0("ann-", target_asm)
    }

    q_ann <- infer_ann_id(q_asm)
    s_ann <- infer_ann_id(s_asm)
    comparison_norm <- list(
      query = list(
        assemblyId = q_asm,
        annotationSetId = q_ann,
        sequenceIds = I(unname(seq_ids_all[seq_asm_ids == q_asm]))
      ),
      subject = list(
        assemblyId = s_asm,
        annotationSetId = s_ann,
        sequenceIds = I(unname(seq_ids_all[seq_asm_ids == s_asm]))
      )
    )
  } else {
    if (!is.list(comparison) || is.null(comparison$query) || is.null(comparison$subject)) {
      stop("`comparison` must be a list with `query` and `subject` roles.", call. = FALSE)
    }
    comparison_norm <- list(
      query = normalize_comparison_role(comparison$query, "query"),
      subject = normalize_comparison_role(comparison$subject, "subject")
    )
  }

  # Finalize annotation_sets table
  if (is.null(ann_raw)) {
    q_ann <- comparison_norm$query$annotationSetId
    q_asm <- comparison_norm$query$assemblyId
    s_ann <- comparison_norm$subject$annotationSetId
    s_asm <- comparison_norm$subject$assemblyId
    if (identical(q_ann, s_ann)) {
      ann_ids <- q_ann
      ann_asms <- q_asm
    } else {
      ann_ids <- c(q_ann, s_ann)
      ann_asms <- c(q_asm, s_asm)
    }
    ann_tbl <- list(
      id = I(ann_ids),
      assemblyId = I(ann_asms)
    )
  } else {
    ann_tbl <- list(
      id = as_required_string_col(ann_raw$id, "annotation_sets", "id"),
      assemblyId = as_required_string_col(ann_raw$assemblyId, "annotation_sets", "assembly_id")
    )
    if ("label" %in% names(ann_raw)) {
      ann_tbl$label <- as_optional_string_col(ann_raw$label, "annotation_sets", "label")
    }
    if ("version" %in% names(ann_raw)) {
      ann_tbl$version <- as_optional_string_col(ann_raw$version, "annotation_sets", "version")
    }
  }

  # 5. sources (required on wire; defaults to single manual source)
  if (is.null(sources)) {
    src_tbl <- list(
      id = I("r-source"),
      kind = I("manual"),
      label = I("R synvista_dataset()")
    )
  } else {
    src_raw <- normalize_table_columns(
      sources,
      "sources",
      required_map = c(id = "id", kind = "kind", label = "label"),
      optional_map = c(
        uri = "uri",
        sha256 = "sha256",
        producerName = "producer_name",
        producerVersion = "producer_version"
      )
    )
    if (nrow(sources) < 1L) {
      stop("Table `sources` must contain at least one row.", call. = FALSE)
    }
    src_tbl <- list(
      id = as_required_string_col(src_raw$id, "sources", "id"),
      kind = as_enum_col(src_raw$kind, c("file", "manual", "synthetic"), "sources", "kind"),
      label = as_required_label_col(src_raw$label, "sources", "label")
    )
    if ("uri" %in% names(src_raw)) {
      src_tbl$uri <- as_optional_string_col(src_raw$uri, "sources", "uri")
    }
    if ("sha256" %in% names(src_raw)) {
      src_tbl$sha256 <- as_optional_string_col(src_raw$sha256, "sources", "sha256")
    }
    if ("producerName" %in% names(src_raw)) {
      src_tbl$producerName <- as_optional_string_col(src_raw$producerName, "sources", "producer_name")
    }
    if ("producerVersion" %in% names(src_raw)) {
      src_tbl$producerVersion <- as_optional_string_col(
        src_raw$producerVersion,
        "sources",
        "producer_version"
      )
    }
  }

  envelope <- list(
    format = "synvista-columnar/1",
    schemaVersion = "0.1.0",
    datasetId = dataset_id,
    coordinateSystem = "zero-based-half-open",
    comparison = comparison_norm,
    assemblies = asm_tbl,
    sequences = seq_tbl,
    annotationSets = ann_tbl,
    sources = src_tbl,
    provenance = normalize_provenance(provenance, as.character(src_tbl$id))
  )

  # 6. Optional tables
  if (!is.null(features)) {
    feat_raw <- normalize_table_columns(
      features,
      "features",
      required_map = c(
        annotationSetId = "annotation_set_id",
        id = "id",
        assemblyId = "assembly_id",
        sequenceId = "sequence_id",
        start = "start",
        end = "end",
        kind = "kind",
        strand = "strand"
      ),
      optional_map = c(label = "label")
    )
    if (nrow(features) > 0L) {
      feat_start <- as_nonneg_int_col(feat_raw$start, "features", "start")
      feat_end <- as_nonneg_int_col(feat_raw$end, "features", "end")
      check_interval_order(feat_start, feat_end, "features", "start", "end")
      feat_tbl <- list(
        annotationSetId = as_required_string_col(feat_raw$annotationSetId, "features", "annotation_set_id"),
        id = as_required_string_col(feat_raw$id, "features", "id"),
        assemblyId = as_required_string_col(feat_raw$assemblyId, "features", "assembly_id"),
        sequenceId = as_required_string_col(feat_raw$sequenceId, "features", "sequence_id"),
        start = feat_start,
        end = feat_end,
        kind = as_required_string_col(feat_raw$kind, "features", "kind"),
        strand = as_enum_col(feat_raw$strand, c("forward", "reverse", "unknown"), "features", "strand")
      )
      if ("label" %in% names(feat_raw)) {
        feat_tbl$label <- as_optional_string_col(feat_raw$label, "features", "label")
      }
      envelope$features <- feat_tbl
    }
  }

  if (!is.null(anchor_pairs)) {
    pair_raw <- normalize_table_columns(
      anchor_pairs,
      "anchor_pairs",
      required_map = c(
        id = "id",
        queryFeatureId = "query_feature_id",
        subjectFeatureId = "subject_feature_id"
      ),
      optional_map = c(
        queryAnnotationSetId = "query_annotation_set_id",
        subjectAnnotationSetId = "subject_annotation_set_id"
      )
    )
    if (nrow(anchor_pairs) > 0L) {
      pair_tbl <- list(
        id = as_required_string_col(pair_raw$id, "anchor_pairs", "id"),
        queryFeatureId = as_required_string_col(pair_raw$queryFeatureId, "anchor_pairs", "query_feature_id"),
        subjectFeatureId = as_required_string_col(pair_raw$subjectFeatureId, "anchor_pairs", "subject_feature_id")
      )
      if ("queryAnnotationSetId" %in% names(pair_raw)) {
        pair_tbl$queryAnnotationSetId <- as_required_string_col(
          pair_raw$queryAnnotationSetId,
          "anchor_pairs",
          "query_annotation_set_id"
        )
      }
      if ("subjectAnnotationSetId" %in% names(pair_raw)) {
        pair_tbl$subjectAnnotationSetId <- as_required_string_col(
          pair_raw$subjectAnnotationSetId,
          "anchor_pairs",
          "subject_annotation_set_id"
        )
      }
      envelope$anchorPairs <- pair_tbl
    }
  }

  if (!is.null(observations)) {
    obs_raw <- normalize_table_columns(
      observations,
      "observations",
      required_map = c(
        id = "id",
        pairId = "pair_id",
        sourceId = "source_id"
      ),
      optional_map = c(
        sourceGroupSourceId = "source_group_source_id",
        sourceGroupId = "source_group_id",
        sourceRecord = "source_record",
        tags = "tags",
        scores = "scores",
        scoreRaw = "score_raw",
        scoreDefinitionId = "score_definition_id",
        scoreNumericValue = "score_numeric_value"
      )
    )
    if (nrow(observations) > 0L) {
      has_nested <- "scores" %in% names(obs_raw)
      has_flat <- any(c("scoreRaw", "scoreDefinitionId", "scoreNumericValue") %in% names(obs_raw))
      if (has_nested && has_flat) {
        stop(
          "Table `observations` cannot mix nested `scores` with flat `score_raw`/`score_definition_id`/`score_numeric_value` columns.",
          call. = FALSE
        )
      }
      if (has_flat && !("scoreRaw" %in% names(obs_raw))) {
        stop(
          "Flat score columns on `observations` require `score_raw` (or `scoreRaw`).",
          call. = FALSE
        )
      }
      obs_tbl <- list(
        id = as_required_string_col(obs_raw$id, "observations", "id"),
        pairId = as_required_string_col(obs_raw$pairId, "observations", "pair_id"),
        sourceId = as_required_string_col(obs_raw$sourceId, "observations", "source_id")
      )
      if ("sourceGroupSourceId" %in% names(obs_raw)) {
        obs_tbl$sourceGroupSourceId <- as_optional_string_col(
          obs_raw$sourceGroupSourceId,
          "observations",
          "source_group_source_id"
        )
      }
      if ("sourceGroupId" %in% names(obs_raw)) {
        obs_tbl$sourceGroupId <- as_optional_string_col(
          obs_raw$sourceGroupId,
          "observations",
          "source_group_id"
        )
      }
      if ("sourceRecord" %in% names(obs_raw)) {
        obs_tbl$sourceRecord <- as_optional_string_col(
          obs_raw$sourceRecord,
          "observations",
          "source_record"
        )
      }
      if ("tags" %in% names(obs_raw)) {
        obs_tbl$tags <- as_string_list_col(obs_raw$tags, "observations", "tags", allow_null = TRUE)
      }
      if ("scores" %in% names(obs_raw)) {
        obs_tbl$scores <- as_scores_list_col(obs_raw$scores, "observations")
      }
      if ("scoreRaw" %in% names(obs_raw)) {
        obs_tbl$scoreRaw <- as_optional_string_col(obs_raw$scoreRaw, "observations", "score_raw")
      }
      if ("scoreDefinitionId" %in% names(obs_raw)) {
        obs_tbl$scoreDefinitionId <- as_optional_string_col(
          obs_raw$scoreDefinitionId,
          "observations",
          "score_definition_id"
        )
      }
      if ("scoreNumericValue" %in% names(obs_raw)) {
        obs_tbl$scoreNumericValue <- as_optional_numeric_col(
          obs_raw$scoreNumericValue,
          "observations",
          "score_numeric_value"
        )
      }
      envelope$observations <- obs_tbl
    }
  }

  if (!is.null(blocks)) {
    blk_raw <- normalize_table_columns(
      blocks,
      "blocks",
      required_map = c(
        id = "id",
        querySequenceId = "query_sequence_id",
        queryStart = "query_start",
        queryEnd = "query_end",
        subjectSequenceId = "subject_sequence_id",
        subjectStart = "subject_start",
        subjectEnd = "subject_end",
        orientation = "orientation",
        membershipCoverage = "membership_coverage"
      ),
      optional_map = c(
        queryAssemblyId = "query_assembly_id",
        subjectAssemblyId = "subject_assembly_id",
        sourceIds = "source_ids",
        sourceId = "source_id",
        metrics = "metrics"
      )
    )
    if (nrow(blocks) > 0L) {
      has_src_ids <- "sourceIds" %in% names(blk_raw)
      has_src_id <- "sourceId" %in% names(blk_raw)
      if (has_src_ids && has_src_id) {
        stop("Table `blocks` cannot supply both `source_ids` and `source_id`.", call. = FALSE)
      }
      if (!has_src_ids && !has_src_id) {
        stop("Table `blocks` requires either `source_id` or `source_ids` (or `sourceIds`).", call. = FALSE)
      }
      q_start <- as_nonneg_int_col(blk_raw$queryStart, "blocks", "query_start")
      q_end <- as_nonneg_int_col(blk_raw$queryEnd, "blocks", "query_end")
      check_interval_order(q_start, q_end, "blocks", "query_start", "query_end")
      s_start <- as_nonneg_int_col(blk_raw$subjectStart, "blocks", "subject_start")
      s_end <- as_nonneg_int_col(blk_raw$subjectEnd, "blocks", "subject_end")
      check_interval_order(s_start, s_end, "blocks", "subject_start", "subject_end")

      blk_tbl <- list(
        id = as_required_string_col(blk_raw$id, "blocks", "id"),
        querySequenceId = as_required_string_col(blk_raw$querySequenceId, "blocks", "query_sequence_id"),
        queryStart = q_start,
        queryEnd = q_end,
        subjectSequenceId = as_required_string_col(blk_raw$subjectSequenceId, "blocks", "subject_sequence_id"),
        subjectStart = s_start,
        subjectEnd = s_end,
        orientation = as_enum_col(blk_raw$orientation, c("forward", "reverse", "unknown"), "blocks", "orientation"),
        membershipCoverage = as_enum_col(
          blk_raw$membershipCoverage,
          c("complete", "partial", "unavailable"),
          "blocks",
          "membership_coverage"
        )
      )
      if ("queryAssemblyId" %in% names(blk_raw)) {
        blk_tbl$queryAssemblyId <- as_required_string_col(
          blk_raw$queryAssemblyId,
          "blocks",
          "query_assembly_id"
        )
      }
      if ("subjectAssemblyId" %in% names(blk_raw)) {
        blk_tbl$subjectAssemblyId <- as_required_string_col(
          blk_raw$subjectAssemblyId,
          "blocks",
          "subject_assembly_id"
        )
      }
      if (has_src_ids) {
        blk_tbl$sourceIds <- as_string_list_col(
          blk_raw$sourceIds,
          "blocks",
          "source_ids",
          allow_null = FALSE,
          min_items = 1L
        )
      } else {
        blk_tbl$sourceId <- as_required_string_col(blk_raw$sourceId, "blocks", "source_id")
      }
      if ("metrics" %in% names(blk_raw)) {
        blk_tbl$metrics <- as_metrics_list_col(blk_raw$metrics, "blocks")
      }
      envelope$blocks <- blk_tbl
    }
  }

  if (!is.null(memberships)) {
    mem_raw <- normalize_table_columns(
      memberships,
      "memberships",
      required_map = c(blockId = "block_id", pairId = "pair_id"),
      optional_map = c(observationIds = "observation_ids", observationId = "observation_id")
    )
    if (nrow(memberships) > 0L) {
      has_obs_ids <- "observationIds" %in% names(mem_raw)
      has_obs_id <- "observationId" %in% names(mem_raw)
      if (has_obs_ids && has_obs_id) {
        stop(
          "Table `memberships` cannot supply both `observation_ids` and `observation_id`.",
          call. = FALSE
        )
      }
      if (!has_obs_ids && !has_obs_id) {
        stop(
          "Table `memberships` requires either `observation_id` or `observation_ids`.",
          call. = FALSE
        )
      }
      mem_tbl <- list(
        blockId = as_required_string_col(mem_raw$blockId, "memberships", "block_id"),
        pairId = as_required_string_col(mem_raw$pairId, "memberships", "pair_id")
      )
      if (has_obs_ids) {
        mem_tbl$observationIds <- as_string_list_col(
          mem_raw$observationIds,
          "memberships",
          "observation_ids",
          allow_null = FALSE,
          min_items = 1L
        )
      } else {
        mem_tbl$observationId <- as_required_string_col(
          mem_raw$observationId,
          "memberships",
          "observation_id"
        )
      }
      envelope$memberships <- mem_tbl
    }
  }

  if (!is.null(source_groups)) {
    grp_raw <- normalize_table_columns(
      source_groups,
      "source_groups",
      required_map = c(sourceId = "source_id", id = "id"),
      optional_map = c(rawHeader = "raw_header", ordinal = "ordinal")
    )
    if (nrow(source_groups) > 0L) {
      grp_tbl <- list(
        sourceId = as_required_string_col(grp_raw$sourceId, "source_groups", "source_id"),
        id = as_required_string_col(grp_raw$id, "source_groups", "id")
      )
      if ("rawHeader" %in% names(grp_raw)) {
        grp_tbl$rawHeader <- as_optional_string_col(grp_raw$rawHeader, "source_groups", "raw_header")
      }
      if ("ordinal" %in% names(grp_raw)) {
        grp_tbl$ordinal <- as_optional_pos_int_col(grp_raw$ordinal, "source_groups", "ordinal")
      }
      envelope$sourceGroups <- grp_tbl
    }
  }

  if (!is.null(source_mappings)) {
    map_raw <- normalize_table_columns(
      source_mappings,
      "source_mappings",
      required_map = c(
        id = "id",
        sourceId = "source_id",
        groupId = "group_id",
        blockIds = "block_ids",
        basisKind = "basis_kind",
        basisDescription = "basis_description"
      ),
      optional_map = c(basisObservationIds = "basis_observation_ids")
    )
    if (nrow(source_mappings) > 0L) {
      map_tbl <- list(
        id = as_required_string_col(map_raw$id, "source_mappings", "id"),
        sourceId = as_required_string_col(map_raw$sourceId, "source_mappings", "source_id"),
        groupId = as_required_string_col(map_raw$groupId, "source_mappings", "group_id"),
        blockIds = as_string_list_col(
          map_raw$blockIds,
          "source_mappings",
          "block_ids",
          allow_null = FALSE,
          min_items = 1L
        ),
        basisKind = as_enum_col(
          map_raw$basisKind,
          c("shared-pairs", "explicit"),
          "source_mappings",
          "basis_kind"
        ),
        basisDescription = as_required_string_col(
          map_raw$basisDescription,
          "source_mappings",
          "basis_description"
        )
      )
      if ("basisObservationIds" %in% names(map_raw)) {
        map_tbl$basisObservationIds <- as_string_list_col(
          map_raw$basisObservationIds,
          "source_mappings",
          "basis_observation_ids",
          allow_null = TRUE
        )
      }
      envelope$sourceMappings <- map_tbl
    }
  }

  if (!is.null(score_definitions)) {
    sd_raw <- normalize_table_columns(
      score_definitions,
      "score_definitions",
      required_map = c(id = "id", name = "name", direction = "direction"),
      optional_map = c(description = "description", units = "units")
    )
    if (nrow(score_definitions) > 0L) {
      sd_tbl <- list(
        id = as_required_string_col(sd_raw$id, "score_definitions", "id"),
        name = as_required_string_col(sd_raw$name, "score_definitions", "name"),
        direction = as_enum_col(
          sd_raw$direction,
          c("higher", "lower", "unspecified"),
          "score_definitions",
          "direction"
        )
      )
      if ("description" %in% names(sd_raw)) {
        sd_tbl$description <- as_required_label_col(
          sd_raw$description,
          "score_definitions",
          "description"
        )
      }
      if ("units" %in% names(sd_raw)) {
        sd_tbl$units <- as_optional_string_col(sd_raw$units, "score_definitions", "units")
      }
      envelope$scoreDefinitions <- sd_tbl
    }
  }

  # Hash the complete envelope before adding its revision. Format 2 serializes
  # vector values consistently across lazy and materialized representations.
  if (is.null(revision)) {
    revision <- paste0("r:", digest::digest(envelope, algo = "sha256", serializeVersion = 2L))
  }
  envelope$revision <- revision
  structure(envelope, class = c("synvista_dataset", "synvista_columnar", "list"))
}

#' Read a canonical SynVista JSON file without parsing rows in R
#'
#' Loads a canonical `0.1.0` dataset JSON file (or `"synvista-columnar/1"`
#' envelope JSON file) as a single UTF-8 string for zero-reparse pass-through to
#' `@axonflux/synvista-shiny`. Large row arrays are never materialized as R lists or data
#' frames.
#'
#' @param path Path to a UTF-8 JSON file containing a JSON object.
#'
#' @return An S3 object of class `c("synvista_json", "character")` (length 1).
#' @export
#' @examples
#' tmp <- tempfile(fileext = ".json")
#' writeLines('{"schemaVersion":"0.1.0","datasetId":"demo","revision":"1"}', tmp)
#' js <- read_synvista_json(tmp)
#' js
#' unlink(tmp)
read_synvista_json <- function(path) {
  check_non_empty_string(path, "path")
  if (!file.exists(path) || dir.exists(path)) {
    stop(sprintf("JSON file does not exist: `%s`.", path), call. = FALSE)
  }
  size <- file.info(path)$size
  if (is.na(size) || size <= 0) {
    stop(sprintf("JSON file is empty: `%s`.", path), call. = FALSE)
  }
  raw_bytes <- readBin(path, what = "raw", n = size)
  if (any(raw_bytes == as.raw(0x00))) {
    stop(sprintf("JSON file contains NUL bytes: `%s`.", path), call. = FALSE)
  }
  text <- rawToChar(raw_bytes)
  Encoding(text) <- "UTF-8"
  if (!validUTF8(text)) {
    stop(sprintf("JSON file is not valid UTF-8: `%s`.", path), call. = FALSE)
  }
  trimmed <- trimws(text)
  if (!nzchar(trimmed) || substr(trimmed, 1L, 1L) != "{" || substr(trimmed, nchar(trimmed), nchar(trimmed)) != "}") {
    stop(
      sprintf("JSON file `%s` must contain a top-level JSON object (`{...}`).", path),
      call. = FALSE
    )
  }
  structure(text, class = c("synvista_json", "character"))
}

#' @export
print.synvista_dataset <- function(x, ...) {
  tbl_len <- function(tbl) {
    if (is.null(tbl) || length(tbl) == 0L) 0L else length(tbl[[1L]])
  }
  cat(
    sprintf(
      "<synvista_dataset> %s (revision %s, %s)\n",
      x$datasetId %||% "<unknown>",
      x$revision %||% "<unknown>",
      x$format %||% "synvista-columnar/1"
    )
  )
  cat(
    sprintf(
      "  assemblies: %d | sequences: %d | features: %d | pairs: %d | blocks: %d | memberships: %d\n",
      tbl_len(x$assemblies),
      tbl_len(x$sequences),
      tbl_len(x$features),
      tbl_len(x$anchorPairs),
      tbl_len(x$blocks),
      tbl_len(x$memberships)
    )
  )
  invisible(x)
}

#' @export
print.synvista_json <- function(x, ...) {
  cat(sprintf("<synvista_json> (%d bytes, raw pass-through)\n", nchar(x, type = "bytes")))
  invisible(x)
}

# Normalize any supported dataset input into a JSON-serializable wire value
# without re-parsing raw canonical JSON strings in R.
normalize_dataset_wire <- function(dataset, arg = "dataset") {
  if (inherits(dataset, "synvista_dataset")) {
    return(unclass(dataset))
  }
  if (inherits(dataset, "synvista_json")) {
    return(as.character(dataset))
  }
  if (is.character(dataset)) {
    if (length(dataset) != 1L || is.na(dataset) || !nzchar(trimws(dataset))) {
      stop(
        sprintf("`%s` as a character value must be a single non-empty JSON string.", arg),
        call. = FALSE
      )
    }
    trimmed <- trimws(dataset)
    if (substr(trimmed, 1L, 1L) != "{" || substr(trimmed, nchar(trimmed), nchar(trimmed)) != "}") {
      stop(
        sprintf(
          "`%s` character string must be a raw JSON object (`{...}`). Use `read_synvista_json()` to read from a file path.",
          arg
        ),
        call. = FALSE
      )
    }
    return(unname(dataset))
  }
  if (is.list(dataset)) {
    is_canonical <- identical(dataset$schemaVersion, "0.1.0")
    is_columnar <- identical(dataset$format, "synvista-columnar/1")
    if (!is_canonical && !is_columnar) {
      stop(
        sprintf(
          "`%s` list must be a canonical 0.1.0 dataset (`schemaVersion = \"0.1.0\"`), a `synvista-columnar/1` envelope, or built with `synvista_dataset()`.",
          arg
        ),
        call. = FALSE
      )
    }
    return(dataset)
  }
  stop(
    sprintf(
      "`%s` must be a `synvista_dataset()`, `read_synvista_json()`, raw canonical JSON string, or canonical 0.1.0 list.",
      arg
    ),
    call. = FALSE
  )
}
