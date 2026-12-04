# The original UI, original server and original www assets; passive message tap.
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
write_json <- function(value, path) jsonlite::write_json(value, path,
  dataframe = "columns", auto_unbox = TRUE, null = "null", na = "null", digits = NA, pretty = TRUE)
records <- list()
instrumented_server <- function(input, output, session) {
  original_send <- session$sendCustomMessage
  # The real session locks method bindings. Replace only this transport method,
  # then immediately restore its lock; every call still reaches original_send.
  unlockBinding("sendCustomMessage", session)
  session$sendCustomMessage <- function(type, message) {
    before <- serialize(message, NULL)
    if (type %in% c("plotMacroSynteny", "plotSelectedMicroSynteny")) {
      # Read the running pinned observer's state, not a reconstructed table.
      state <- get("synteny", envir = parent.frame(), inherits = TRUE)
      record <- list(type = type, payload = message,
        selectedInput = input$selected_macroRegion,
        oneBestSubject = input$oneBestSubject,
        scoreType = as.list(class(state$anchor_full$score)),
        anchorFull = if (type == "plotMacroSynteny") state$anchor_full else NULL,
        queryBed = if (type == "plotMacroSynteny") state$queryBed else NULL,
        subjectBed = if (type == "plotMacroSynteny") state$subjectBed else NULL,
        seedJoined = if (type == "plotMacroSynteny") get("anchorNew", envir = parent.frame()) else NULL)
      record$messageTapUnchanged <- identical(before, serialize(message, NULL))
      records[[length(records) + 1L]] <<- record
      write_json(records, file.path(capture_directory, "r-results.json"))
      original_send(type, message)
      stopifnot(identical(before, serialize(message, NULL)))
    } else original_send(type, message)
  }
  lockBinding("sendCustomMessage", session)
  app_environment$server(input, output, session)
}
inventory <- as.data.frame(installed.packages(lib.loc = .libPaths()), stringsAsFactors = FALSE)
inventory <- inventory[order(inventory$Package), c("Package", "Version", "LibPath", "Built", "Priority", "License")]
write.table(inventory, file.path(output, "r-packages.tsv"), sep = "\t", row.names = FALSE, quote = FALSE, na = "")
stopifnot(all(vapply(vapply(loadedNamespaces(), find.package, character(1)), inside_prefix, logical(1))))
capture.output(sessionInfo(), file = file.path(output, "sessionInfo.txt"))
write_json(list(rVersion = R.version.string, platform = R.version$platform,
  libraryPaths = as.list(.libPaths())), file.path(output, "r-environment.json"))
# Preserve the original directory app's HTTP handler/static www routing. Only
# the server source hook is instrumented; no UI/handler/asset bytes are patched.
directory_app <- shiny::shinyAppDir(checkout)
directory_app$serverFuncSource <- function() instrumented_server
shiny::runApp(directory_app, host = "127.0.0.1", port = port, launch.browser = FALSE)
