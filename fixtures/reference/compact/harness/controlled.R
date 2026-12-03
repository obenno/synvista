# Controlled capture only: source the SAME pinned server; do not copy transforms.
args <- commandArgs(trailingOnly = TRUE)
stopifnot(length(args) == 4L)
checkout <- normalizePath(args[[1]], mustWork = TRUE)
output <- normalizePath(args[[2]], mustWork = TRUE)
inputs <- normalizePath(args[[3]], mustWork = TRUE)
tap <- identical(args[[4]], "tapped")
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
snapshot <- function(value) jsonlite::fromJSON(jsonlite::toJSON(value,
  dataframe = "columns", auto_unbox = TRUE, null = "null", na = "null", digits = NA), simplifyVector = FALSE)
cases <- jsonlite::fromJSON(file.path(inputs, "cases.json"), simplifyVector = FALSE)
results <- list()
messages <- list()
actions <- list()
for (case in cases) {
  warnings <- list()
  errors <- list()
  steps <- list()
  case_messages <- list()
  taps_unchanged <- TRUE
  score_type <- NULL
  loaded_state <- NULL
  session <- shiny::MockShinySession$new()
  # Documented unlocked test session. Its original send method is a no-op;
  # the interception serializes exactly the message argument, not a reconstruction.
  original_send <- session$sendCustomMessage
  if (tap) session$sendCustomMessage <- function(type, message) {
    before <- serialize(message, NULL)
    entry <- list(type = type, payload = snapshot(message))
    case_messages[[length(case_messages) + 1L]] <<- entry
    original_send(type, message)
    taps_unchanged <<- taps_unchanged && identical(before, serialize(message, NULL))
  }
  observe_warning <- function(warning) {
    warnings[[length(warnings) + 1L]] <<- conditionMessage(warning)
  }
  tryCatch(withCallingHandlers(shiny::testServer(app_environment$server, {
    file_input <- function(name) list(name = name, size = file.info(file.path(inputs, name))$size,
      type = "text/plain", datapath = file.path(inputs, name))
    initial <- list(use_mcscan = FALSE, hide_setting = FALSE,
      query_species_main = "Self-authored query", subject_species_main = "Self-authored subject",
      queryBED = file_input(case$query), subjectBED = file_input(case$subject),
      anchorFile = file_input(case$seed), anchorLiftedFile = file_input(case$lifted),
      synteny_query_chr = unlist(case$queryOrder), synteny_subject_chr = unlist(case$subjectOrder),
      macroPlotMode = "Parallel", macroQueryColor = "#69a3b2", macroSubjectColor = "#B27869",
      macroRibbonColor = "#808080", macroChrFontSize = "1rem", generateDotPlot = FALSE,
      oneBestSubject = FALSE, forwardGeneColor = "#af8dc3", reverseGeneColor = "#7fbf7b",
      microRibbonColor = "#10218b")
    actions[[length(actions) + 1L]] <<- list(caseId = case$id, action = "setInputs", inputs = snapshot(initial))
    do.call(session$setInputs, initial)
    session$setInputs(macroSynteny = 1L)
    actions[[length(actions) + 1L]] <<- list(caseId = case$id, action = "macroSynteny", value = 1L)
    if (session$isClosed()) stop("handler session closed after recorded R warning")
    loaded_state <<- snapshot(shiny::reactiveValuesToList(synteny))
    if (!is.null(synteny$anchor_full)) score_type <<- as.list(class(synteny$anchor_full$score))
    for (selection in case$selections) {
      region <- selection$region
      input_value <- setNames(region, c("macroQueryChr", "macroQueryStart", "macroQueryEnd",
        "macroSubjectChr", "macroSubjectStart", "macroSubjectEnd"))
      old_count <- length(case_messages)
      actions[[length(actions) + 1L]] <<- list(caseId = case$id, action = "selected_macroRegion",
        stepId = selection$id, oneBestSubject = selection$oneBestSubject, value = input_value)
      session$setInputs(oneBestSubject = selection$oneBestSubject)
      session$setInputs(selected_macroRegion = input_value)
      new_messages <- if (length(case_messages) > old_count) case_messages[seq.int(old_count + 1L, length(case_messages))] else list()
      micro <- Filter(function(entry) entry$type == "plotSelectedMicroSynteny", new_messages)
      selected_state <- snapshot(list(microQueryRegion = synteny$selectedQueryRegion,
        microSubjectRegion = synteny$selectedSubjectRegion, microAnchors = synteny$selectedAnchors))
      steps[[length(steps) + 1L]] <<- list(id = selection$id,
        outcome = if (length(micro)) "message" else if (!tap) "state-only" else "no-message",
        input = input_value, oneBestSubject = selection$oneBestSubject,
        selectedState = selected_state,
        result = if (length(micro)) micro[[length(micro)]]$payload else NULL)
    }
  }, session = session), warning = observe_warning), error = function(error) {
    errors[[length(errors) + 1L]] <<- conditionMessage(error)
  })
  session$close()
  macro <- Filter(function(entry) entry$type == "plotMacroSynteny", case_messages)
  legacy_error <- any(grepl("Error in", unlist(warnings)))
  results[[length(results) + 1L]] <- list(id = case$id, mode = "controlled-harness",
    outcome = if (legacy_error) "legacy-error" else if (length(errors)) "harness-error" else "executed",
    scoreType = score_type, loadedState = loaded_state,
    macro = if (length(macro)) macro[[length(macro)]]$payload else NULL,
    steps = steps, warnings = warnings, errors = errors, messageTapUnchanged = taps_unchanged)
  messages[[length(messages) + 1L]] <- list(caseId = case$id, messages = case_messages)
}
write_json(results, file.path(output, "results.json"))
write_json(messages, file.path(output, "messages.json"))
write_json(actions, file.path(output, "actions.json"))
inventory <- as.data.frame(installed.packages(lib.loc = .libPaths()), stringsAsFactors = FALSE)
inventory <- inventory[order(inventory$Package), c("Package", "Version", "LibPath", "Built", "Priority", "License")]
write.table(inventory, file.path(output, "r-packages.tsv"), sep = "\t", row.names = FALSE, quote = FALSE, na = "")
stopifnot(all(vapply(vapply(loadedNamespaces(), find.package, character(1)), inside_prefix, logical(1))))
capture.output(sessionInfo(), file = file.path(output, "sessionInfo.txt"))
write_json(list(rVersion = R.version.string, platform = R.version$platform,
  libraryPaths = as.list(.libPaths())), file.path(output, "r-environment.json"))
