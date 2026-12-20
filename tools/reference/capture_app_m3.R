# Original UI, original server and original www assets; passive M3 message & input tap.
args <- commandArgs(trailingOnly = TRUE)
stopifnot(length(args) == 3L)
checkout <- normalizePath(args[[1]], mustWork = TRUE)
output <- normalizePath(args[[2]], mustWork = TRUE)
capture_directory <- output
port <- as.integer(args[[3]])
prefix <- normalizePath(Sys.getenv("CONDA_PREFIX"), mustWork = TRUE)
inside_prefix <- function(path) startsWith(normalizePath(path, mustWork = TRUE), paste0(prefix, "/"))
stopifnot(inside_prefix(R.home()))
.libPaths(file.path(R.home(), "library"), include.site = FALSE)
stopifnot(all(vapply(.libPaths(), inside_prefix, logical(1))))
setwd(checkout)
options(sass.cache = FALSE)
app_environment <- new.env()
app <- source("app.R", local = app_environment, encoding = "UTF-8")$value
stopifnot(inherits(app, "shiny.appobj"))
write_json <- function(value, path, pretty = TRUE) jsonlite::write_json(value, path,
  dataframe = "columns", auto_unbox = TRUE, null = "null", na = "null", digits = NA, pretty = pretty)
records <- list()
instrumented_server <- function(input, output, session) {
  original_send <- session$sendCustomMessage
  unlockBinding("sendCustomMessage", session)
  session$sendCustomMessage <- function(type, message) {
    before <- serialize(message, NULL)
    if (type %in% c("plotMacroSynteny", "plotSelectedMicroSynteny", "center_microSynteny", "plotDotView")) {
      record <- list(type = type, payload = message)
      if (type == "plotSelectedMicroSynteny") {
        record$selectedInput <- input$selected_macroRegion
        record$oneBestSubject <- input$oneBestSubject
      } else if (type == "center_microSynteny") {
        record$rowsSelected <- input$microAnchor_out_rows_selected
      }
      record$messageTapUnchanged <- identical(before, serialize(message, NULL))
      records[[length(records) + 1L]] <<- record
      write_json(records, file.path(capture_directory, "r-results.json"), pretty = FALSE)
      original_send(type, message)
      stopifnot(identical(before, serialize(message, NULL)))
    } else original_send(type, message)
  }
  lockBinding("sendCustomMessage", session)
  app_environment$server(input, output, session)
  # Passive read-only observer for dotplot selected_anchors sent from browser.
  shiny::observeEvent(input$selected_anchors, {
    raw_val <- input$selected_anchors
    before <- serialize(raw_val, NULL)
    payload <- lapply(raw_val, as.list)
    record <- list(
      type = "selected_anchors",
      payload = payload,
      messageTapUnchanged = identical(before, serialize(raw_val, NULL))
    )
    records[[length(records) + 1L]] <<- record
    write_json(records, file.path(capture_directory, "r-results.json"))
  }, priority = -100L)
}
inventory <- as.data.frame(installed.packages(lib.loc = .libPaths()), stringsAsFactors = FALSE)
inventory <- inventory[order(inventory$Package), c("Package", "Version", "LibPath", "Built", "Priority", "License")]
write.table(inventory, file.path(output, "r-packages.tsv"), sep = "\t", row.names = FALSE, quote = FALSE, na = "")
stopifnot(all(vapply(vapply(loadedNamespaces(), find.package, character(1)), inside_prefix, logical(1))))
capture.output(sessionInfo(), file = file.path(output, "sessionInfo.txt"))
write_json(list(rVersion = R.version.string, platform = R.version$platform,
  libraryPaths = as.list(.libPaths())), file.path(output, "r-environment.json"))
directory_app <- shiny::shinyAppDir(checkout)
directory_app$serverFuncSource <- function() instrumented_server
shiny::runApp(directory_app, host = "127.0.0.1", port = port, launch.browser = FALSE)
