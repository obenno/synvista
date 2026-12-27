test_that("synvista_example lists and resolves bundled canonical JSON examples", {
  files <- synvista_example()
  expect_identical(
    files,
    c("declared-vs-contained.json", "linked-inversion.json", "mixed-orientations.json")
  )

  for (name in files) {
    path <- synvista_example(name)
    expect_true(file.exists(path))
    ds <- read_synvista_json(path)
    expect_s3_class(ds, "synvista_json")
  }
})

test_that("synvista_example rejects unknown names and path separators", {
  expect_error(synvista_example("missing.json"), "Unknown example")
  expect_error(synvista_example("../DESCRIPTION"), "not a path")
  expect_error(synvista_example(""), "non-empty")
  expect_error(synvista_example(NA_character_), "non-empty")
})
