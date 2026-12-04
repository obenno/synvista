# Environment execution only. Do not replace or wrap the pinned server handlers.
args <- commandArgs(trailingOnly = TRUE)
stopifnot(length(args) == 3L)
checkout <- normalizePath(args[[1]], mustWork = TRUE)
output <- normalizePath(args[[2]], mustWork = TRUE)
port <- as.integer(args[[3]])
prefix <- normalizePath(Sys.getenv("CONDA_PREFIX"), mustWork = TRUE)
inside_prefix <- function(path) {
  startsWith(normalizePath(path, mustWork = TRUE), paste0(prefix, "/"))
}
stopifnot(inside_prefix(R.home()))
.libPaths(file.path(R.home(), "library"), include.site = FALSE)
stopifnot(all(vapply(.libPaths(), inside_prefix, logical(1))))

required <- c(
  "shiny", "bslib", "shinyWidgets", "shinyjs", "DT", "shinyalert",
  "waiter", "tidyverse", "vroom", "colourpicker", "fs", "markdown", "jsonlite"
)
for (package in required) {
  if (!requireNamespace(package, quietly = TRUE)) {
    stop(paste("required reference package is unavailable:", package))
  }
}

setwd(checkout)
options(sass.cache = FALSE)
app <- source("app.R", local = new.env(), encoding = "UTF-8")$value
stopifnot(inherits(app, "shiny.appobj"))

inventory <- as.data.frame(installed.packages(lib.loc = .libPaths()), stringsAsFactors = FALSE)
inventory <- inventory[order(inventory$Package), c("Package", "Version", "LibPath", "Built", "Priority", "License")]
write.table(inventory, file.path(output, "r-packages.tsv"), sep = "\t", row.names = FALSE, quote = FALSE, na = "")
namespace_paths <- vapply(loadedNamespaces(), function(name) {
  find.package(name)
}, character(1))
stopifnot(all(vapply(namespace_paths, inside_prefix, logical(1))))
capture.output(sessionInfo(), file = file.path(output, "sessionInfo.txt"))
jsonlite::write_json(list(
  rVersion = R.version.string,
  platform = R.version$platform,
  rHome = R.home(),
  libraryPaths = unname(as.list(.libPaths())),
  requiredPackages = setNames(lapply(required, function(name) {
    list(version = as.character(packageVersion(name)), path = find.package(name))
  }), required),
  loadedNamespacePaths = as.list(namespace_paths),
  locale = Sys.getlocale(),
  timeZone = Sys.timezone(),
  command = commandArgs()
), file.path(output, "r-environment.json"), pretty = TRUE, auto_unbox = TRUE, null = "null")

# Running from the original checkout lets Shiny serve its real www/ assets.
# No biological uploads, transformations, or simulated expected payloads here.
shiny::runApp(checkout, host = "127.0.0.1", port = port, launch.browser = FALSE)
