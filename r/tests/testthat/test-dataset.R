test_that("synvista_dataset() builds a synvista-columnar/1 envelope covering all collections", {
  assemblies <- data.frame(
    id = c("asm-q", "asm-s"),
    label = c("Query Genome", NA_character_),
    accession = c("GCA_0001", NA_character_)
  )
  sequences <- data.frame(
    assembly_id = c("asm-q", "asm-s"),
    id = c("chrQ1", "chrS1"),
    label = c("Q1", NA_character_),
    length = c(10000L, NA_integer_)
  )
  annotation_sets <- data.frame(
    id = c("ann-q", "ann-s"),
    assembly_id = c("asm-q", "asm-s"),
    label = c("Query Genes", NA_character_),
    version = c("v1", NA_character_)
  )
  features <- data.frame(
    annotation_set_id = c("ann-q", "ann-q", "ann-s", "ann-s"),
    id = c("qf1", "qf2", "sf1", "sf2"),
    assembly_id = c("asm-q", "asm-q", "asm-s", "asm-s"),
    sequence_id = c("chrQ1", "chrQ1", "chrS1", "chrS1"),
    start = c(100L, 500L, 200L, 700L),
    end = c(300L, 800L, 400L, 950L),
    kind = c("gene", "gene", "gene", "gene"),
    strand = c("forward", "reverse", "forward", "unknown"),
    label = c("GeneA", NA_character_, "GeneB", NA_character_)
  )
  anchor_pairs <- data.frame(
    id = c("p1", "p2"),
    query_feature_id = c("qf1", "qf2"),
    subject_feature_id = c("sf1", "sf2")
  )
  observations <- data.frame(
    id = c("o1", "o2"),
    pair_id = c("p1", "p2"),
    source_id = c("src-seed", "src-seed"),
    source_group_id = c("g1", NA_character_),
    source_record = c("row:1", "row:2"),
    score_raw = c("120.5", "95.0"),
    score_definition_id = c("bitscore", "bitscore"),
    score_numeric_value = c(120.5, 95.0)
  )
  observations$tags <- I(list(c("L"), character(0)))

  blocks <- data.frame(
    id = "b1",
    query_sequence_id = "chrQ1",
    query_start = 100L,
    query_end = 800L,
    subject_sequence_id = "chrS1",
    subject_start = 200L,
    subject_end = 950L,
    orientation = "forward",
    membership_coverage = "complete",
    source_id = "src-seed"
  )
  memberships <- data.frame(
    block_id = c("b1", "b1"),
    pair_id = c("p1", "p2"),
    observation_id = c("o1", "o2")
  )
  sources <- data.frame(
    id = "src-seed",
    kind = "file",
    label = "seed.anchors",
    uri = "file:///seed.anchors",
    sha256 = strrep("a", 64L),
    producer_name = "jcvi",
    producer_version = "1.4"
  )
  source_groups <- data.frame(
    source_id = "src-seed",
    id = "g1",
    raw_header = "###",
    ordinal = 1L
  )
  source_mappings <- data.frame(
    id = "map1",
    source_id = "src-seed",
    group_id = "g1",
    basis_kind = "explicit",
    basis_description = "Explicit mapping evidence"
  )
  source_mappings$block_ids <- I(list(c("b1")))
  source_mappings$basis_observation_ids <- I(list(c("o1")))

  score_definitions <- data.frame(
    id = "bitscore",
    name = "bitscore",
    description = "Alignment bitscore",
    units = "bits",
    direction = "higher"
  )

  ds <- synvista_dataset(
    assemblies = assemblies,
    sequences = sequences,
    annotation_sets = annotation_sets,
    features = features,
    anchor_pairs = anchor_pairs,
    observations = observations,
    blocks = blocks,
    memberships = memberships,
    sources = sources,
    source_groups = source_groups,
    source_mappings = source_mappings,
    score_definitions = score_definitions,
    dataset_id = "ds-full",
    revision = "r1"
  )

  expect_s3_class(ds, "synvista_dataset")
  expect_identical(ds$format, "synvista-columnar/1")
  expect_identical(ds$schemaVersion, "0.1.0")
  expect_identical(ds$datasetId, "ds-full")
  expect_identical(ds$revision, "r1")
  expect_identical(ds$coordinateSystem, "zero-based-half-open")

  # Serialize with htmlwidgets-compatible jsonlite settings and verify length-1 arrays stay arrays
  wire <- jsonlite::toJSON(ds, auto_unbox = TRUE, null = "null", na = "null")
  parsed <- jsonlite::fromJSON(wire, simplifyVector = FALSE)

  expect_identical(parsed$format, "synvista-columnar/1")
  expect_type(parsed$blocks$id, "list")
  expect_identical(parsed$blocks$id, list("b1"))
  expect_identical(parsed$blocks$sourceId, list("src-seed"))
  expect_identical(parsed$sources$id, list("src-seed"))
  expect_identical(parsed$sourceGroups$ordinal, list(1L))
  expect_identical(parsed$sourceMappings$blockIds, list(list("b1")))
  expect_identical(parsed$observations$tags, list(list("L"), list()))
  expect_null(parsed$assemblies$accession[[2L]])
  expect_null(parsed$sequences$length[[2L]])
  expect_identical(parsed$comparison$query$sequenceIds, list("chrQ1"))
  expect_identical(parsed$comparison$subject$sequenceIds, list("chrS1"))
  expect_identical(parsed$provenance$sourceIds, list("src-seed"))
  expect_identical(parsed$provenance$transformations, list())
})

test_that("synvista_dataset() supports minimal self-comparison and inferred defaults", {
  ds <- synvista_dataset(
    assemblies = data.frame(id = "asm-a"),
    sequences = data.frame(assembly_id = "asm-a", id = c("chr1", "chr2"))
  )

  expect_identical(ds$comparison$query$assemblyId, "asm-a")
  expect_identical(ds$comparison$subject$assemblyId, "asm-a")
  expect_identical(unclass(ds$comparison$query$sequenceIds), c("chr1", "chr2"))
  expect_identical(unclass(ds$annotationSets$id), "ann-asm-a")
  expect_identical(unclass(ds$sources$id), "r-source")
  expect_identical(unclass(ds$sources$kind), "manual")
})

test_that("automatic revisions follow normalized content across reactive rebuilds", {
  assemblies <- data.frame(id = "a")
  sequences <- data.frame(assembly_id = "a", id = "chr1", length = 1000L)
  original <- synvista_dataset(assemblies, sequences)
  changed <- synvista_dataset(assemblies, transform(sequences, length = 999L))
  restored <- synvista_dataset(
    assemblies,
    data.frame(length = 1000, id = factor("chr1"), assemblyId = "a"),
    revision = NULL
  )

  expect_identical(original$datasetId, "synvista-r-dataset")
  expect_identical(changed$datasetId, original$datasetId)
  expect_match(original$revision, "^r:[0-9a-f]{64}$")
  expect_false(identical(changed$revision, original$revision))
  expect_identical(restored$revision, original$revision)
})

test_that("automatic revisions cover optional tables, row order and provenance", {
  assemblies <- data.frame(id = "a")
  sequences <- data.frame(assembly_id = "a", id = "chr1", length = 1000L)
  features <- data.frame(
    annotation_set_id = "ann-a", assembly_id = "a", sequence_id = "chr1",
    id = c("f1", "f2"), start = c(0L, 20L), end = c(10L, 30L),
    kind = "gene", strand = "unknown"
  )
  revision <- function(rows, ...) {
    synvista_dataset(assemblies, sequences, features = rows, ...)$revision
  }
  provenance <- list(transformations = list(list(
    name = "filter", version = "1", inputSourceIds = "r-source",
    options = list(minimum = 5), description = "Minimum feature length"
  )))
  revisions <- c(
    revision(features),
    revision(features[2:1, ]),
    revision(transform(features, end = c(11L, 30L))),
    revision(features, provenance = provenance)
  )
  expect_length(unique(revisions), 4L)
})

test_that("explicit revisions retain the caller's identity and validation rules", {
  assemblies <- data.frame(id = "a")
  sequences <- data.frame(assembly_id = "a", id = "chr1")
  pinned <- synvista_dataset(assemblies, sequences, dataset_id = "demo", revision = "v1")
  expect_identical(pinned$datasetId, "demo")
  expect_identical(pinned$revision, "v1")
  expect_error(synvista_dataset(assemblies, sequences, revision = ""), "`revision`")
  expect_error(synvista_dataset(assemblies, sequences, revision = NA_character_), "`revision`")
  expect_error(synvista_dataset(assemblies, sequences, revision = 1L), "`revision`")
})

test_that("synvista_dataset() validates coordinates, enums, required columns, and mutually exclusive columns", {
  asm <- data.frame(id = c("q", "s"))
  seq_df <- data.frame(assembly_id = c("q", "s"), id = c("c1", "c2"))

  expect_error(
    synvista_dataset(assemblies = list(id = "q"), sequences = seq_df),
    "data\\.frame"
  )

  expect_error(
    synvista_dataset(
      assemblies = asm,
      sequences = seq_df,
      features = data.frame(
        annotation_set_id = "ann-q",
        id = "f1",
        assembly_id = "q",
        sequence_id = "c1",
        start = 500L,
        end = 500L,
        kind = "gene",
        strand = "forward"
      )
    ),
    "start.*end"
  )

  expect_error(
    synvista_dataset(
      assemblies = asm,
      sequences = seq_df,
      features = data.frame(
        annotation_set_id = "ann-q",
        id = "f1",
        assembly_id = "q",
        sequence_id = "c1",
        start = 10L,
        end = 20L,
        kind = "gene",
        strand = "+"
      )
    ),
    "strand"
  )

  expect_error(
    synvista_dataset(
      assemblies = asm,
      sequences = seq_df,
      blocks = data.frame(
        id = "b1",
        query_sequence_id = "c1",
        query_start = 0L,
        query_end = 100L,
        subject_sequence_id = "c2",
        subject_start = 0L,
        subject_end = 100L,
        orientation = "forward",
        membership_coverage = "complete"
      )
    ),
    "source_id.*source_ids|sourceIds"
  )

  expect_error(
    synvista_dataset(
      assemblies = asm,
      sequences = seq_df,
      observations = data.frame(
        id = "o1",
        pair_id = "p1",
        source_id = "r-source",
        score_numeric_value = 10
      )
    ),
    "score_raw|scoreRaw"
  )

  expect_error(
    synvista_dataset(
      assemblies = data.frame(id = c("a", "b", "c")),
      sequences = data.frame(assembly_id = c("a", "b", "c"), id = c("s1", "s2", "s3"))
    ),
    "comparison"
  )
})

test_that("read_synvista_json() passes through raw UTF-8 JSON strings without parsing rows in R", {
  path <- withr::local_tempfile(fileext = ".json")
  raw_json <- '{"schemaVersion":"0.1.0","datasetId":"ds-raw","revision":"1"}'
  writeLines(raw_json, path, useBytes = TRUE)

  res <- read_synvista_json(path)
  expect_s3_class(res, "synvista_json")
  expect_type(res, "character")
  expect_length(res, 1L)
  expect_match(as.character(res), '"datasetId":"ds-raw"', fixed = TRUE)

  expect_error(read_synvista_json(tempfile()), "exist|not found")

  bad_path <- withr::local_tempfile(fileext = ".json")
  writeLines("[1, 2, 3]", bad_path)
  expect_error(read_synvista_json(bad_path), "JSON object")

  empty_path <- withr::local_tempfile(fileext = ".json")
  writeBin(raw(0L), empty_path)
  expect_error(read_synvista_json(empty_path), "empty")

  nul_path <- withr::local_tempfile(fileext = ".json")
  writeBin(c(charToRaw('{"a":'), as.raw(0x00), charToRaw("1}")), nul_path)
  expect_error(read_synvista_json(nul_path), "NUL")

  bad_utf8_path <- withr::local_tempfile(fileext = ".json")
  writeBin(c(charToRaw('{"a":"'), as.raw(c(0xff, 0xfe)), charToRaw('"}')), bad_utf8_path)
  expect_error(read_synvista_json(bad_utf8_path), "UTF-8")
})

test_that("normalize_table_columns() rejects duplicate aliases and unknown columns", {
  asm <- data.frame(id = c("q", "s"))

  expect_error(
    synvista_dataset(
      assemblies = asm,
      sequences = data.frame(
        assembly_id = c("q", "s"),
        assemblyId = c("q", "s"),
        id = c("c1", "c2")
      )
    ),
    "both `assembly_id` and `assemblyId`"
  )

  expect_error(
    synvista_dataset(
      assemblies = asm,
      sequences = data.frame(
        assembly_id = c("q", "s"),
        id = c("c1", "c2"),
        extra_col = c(1L, 2L)
      )
    ),
    "unknown column.*extra_col"
  )
})

test_that("provenance transformation empty options serialize as JSON objects, not arrays", {
  ds <- synvista_dataset(
    assemblies = data.frame(id = "asm-a"),
    sequences = data.frame(assembly_id = "asm-a", id = "chr1"),
    provenance = list(
      sourceIds = "r-source",
      transformations = list(
        list(id = "t1", kind = "filter", inputSourceIds = "r-source", options = list()),
        list(id = "t2", kind = "normalize", input_source_ids = "r-source", options = NULL)
      )
    )
  )

  wire_jsonlite <- as.character(jsonlite::toJSON(ds, auto_unbox = TRUE, null = "null", na = "null"))
  wire_shiny <- as.character(shiny:::toJSON(ds))

  expect_match(wire_jsonlite, '"id":"t1","kind":"filter","inputSourceIds":\\["r-source"\\],"options":\\{\\}')
  expect_match(wire_jsonlite, '"id":"t2","kind":"normalize","options":\\{\\}|"options":\\{\\},"inputSourceIds":\\["r-source"\\]')
  expect_false(grepl('"options":\\[\\]', wire_jsonlite))
  expect_false(grepl('"options":\\[\\]', wire_shiny))
  expect_match(wire_shiny, '"options":\\{\\}')

  expect_error(
    synvista_dataset(
      assemblies = data.frame(id = "asm-a"),
      sequences = data.frame(assembly_id = "asm-a", id = "chr1"),
      provenance = list(
        sourceIds = "r-source",
        transformations = list(
          list(id = "t1", kind = "filter", inputSourceIds = "r-source", options = list(1, 2))
        )
      )
    ),
    "named"
  )
})
