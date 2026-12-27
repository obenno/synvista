#' Get path to bundled SynVista example files
#'
#' SynVista bundles small synthetic canonical `0.1.0` JSON datasets inside
#' `inst/extdata/` so quick starts, Shiny apps, and tests run offline without
#' downloading separate files.
#'
#' @param file Name of a bundled example file. If `NULL` (default), returns a
#'   character vector of all available bundled example filenames.
#'
#' @return A character vector of available filenames when `file` is `NULL`, or
#'   a length-1 filesystem path to the requested example file.
#' @export
#' @examples
#' synvista_example()
#' path <- synvista_example("mixed-orientations.json")
#' ds <- read_synvista_json(path)
synvista_example <- function(file = NULL) {
  extdir <- system.file("extdata", package = "synvista", mustWork = TRUE)
  available <- sort(dir(extdir))
  if (is.null(file)) {
    return(available)
  }
  check_non_empty_string(file, "file")
  if (grepl("[/\\\\]", file, perl = TRUE)) {
    stop("`file` must be a filename, not a path.", call. = FALSE)
  }
  if (!file %in% available) {
    stop(
      sprintf(
        "Unknown example `%s`. Available examples: %s.",
        file,
        paste(available, collapse = ", ")
      ),
      call. = FALSE
    )
  }
  system.file("extdata", file, package = "synvista", mustWork = TRUE)
}
