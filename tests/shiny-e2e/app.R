library(shiny)
library(synvista)
library(jsonlite)

build_columnar_dataset <- function(revision = NULL, query_length = 1000L) {
  assemblies <- data.frame(
    id = c("aq", "as"),
    label = c("Query Genome", "Subject Genome")
  )
  sequences <- data.frame(
    assembly_id = c("aq", "aq", "as", "as"),
    id = c("Q1", "Q2", "S1", "S2"),
    label = c("ChrQ1", "ChrQ2", "ChrS1", "ChrS2"),
    length = c(query_length, 800L, 1200L, 900L)
  )
  annotation_sets <- data.frame(
    id = c("ann-q", "ann-s"),
    assembly_id = c("aq", "as"),
    label = c("Query Genes", "Subject Genes")
  )
  features <- data.frame(
    annotation_set_id = c(
      "ann-q", "ann-q", "ann-q", "ann-q", "ann-q", "ann-q",
      "ann-s", "ann-s", "ann-s", "ann-s", "ann-s", "ann-s"
    ),
    id = c(
      "qf1", "qf2", "qf3", "qf4", "qf5", "qf6",
      "sf1", "sf2", "sf3", "sf4", "sf5", "sf6"
    ),
    assembly_id = c(
      "aq", "aq", "aq", "aq", "aq", "aq",
      "as", "as", "as", "as", "as", "as"
    ),
    sequence_id = c(
      "Q1", "Q1", "Q1", "Q1", "Q2", "Q2",
      "S1", "S1", "S1", "S1", "S2", "S2"
    ),
    start = c(
      100L, 250L, 420L, 680L, 100L, 400L,
      150L, 320L, 500L, 760L, 120L, 420L
    ),
    end = c(
      200L, 360L, 540L, 820L, 260L, 560L,
      260L, 440L, 620L, 900L, 280L, 580L
    ),
    kind = rep("gene", 12L),
    strand = c(
      "forward", "reverse", "forward", "unknown", "forward", "reverse",
      "forward", "reverse", "forward", "forward", "reverse", "forward"
    ),
    label = paste0(
      c(
        "QGene1", "QGene2", "QGene3", "QGene4", "QGene5", "QGene6",
        "SGene1", "SGene2", "SGene3", "SGene4", "SGene5", "SGene6"
      ),
      "-",
      if (is.null(revision)) "auto" else revision
    )
  )
  anchor_pairs <- data.frame(
    id = c("p1", "p2", "p3", "p4", "p5", "p6"),
    query_feature_id = c("qf1", "qf2", "qf3", "qf4", "qf5", "qf6"),
    subject_feature_id = c("sf1", "sf2", "sf3", "sf4", "sf5", "sf6")
  )
  observations <- data.frame(
    id = c("o1", "o2", "o3", "o4", "o5", "o6"),
    pair_id = c("p1", "p2", "p3", "p4", "p5", "p6"),
    source_id = rep("r-src", 6L),
    source_record = as.character(1:6),
    score_raw = c("320", "280", "210", "160", "350", "190"),
    score_definition_id = rep("bitscore", 6L),
    score_numeric_value = c(320, 280, 210, 160, 350, 190)
  )
  blocks <- data.frame(
    id = c("blk-1", "blk-2"),
    query_sequence_id = c("Q1", "Q2"),
    query_start = c(100L, 100L),
    query_end = c(540L, 560L),
    subject_sequence_id = c("S1", "S2"),
    subject_start = c(150L, 120L),
    subject_end = c(620L, 580L),
    orientation = c("forward", "reverse"),
    membership_coverage = c("complete", "complete"),
    source_id = c("r-src", "r-src")
  )
  memberships <- data.frame(
    block_id = c("blk-1", "blk-1", "blk-1", "blk-2", "blk-2"),
    pair_id = c("p1", "p2", "p3", "p5", "p6"),
    observation_id = c("o1", "o2", "o3", "o5", "o6")
  )
  sources <- data.frame(
    id = "r-src",
    kind = "synthetic",
    label = "Shiny E2E Columnar Fixture"
  )
  score_definitions <- data.frame(
    id = "bitscore",
    name = "Bitscore",
    description = "Synthetic bitscore",
    units = "bits",
    direction = "higher"
  )

  synvista_dataset(
    assemblies = assemblies,
    sequences = sequences,
    annotation_sets = annotation_sets,
    features = features,
    anchor_pairs = anchor_pairs,
    observations = observations,
    blocks = blocks,
    memberships = memberships,
    sources = sources,
    score_definitions = score_definitions,
    dataset_id = "shiny-e2e-columnar",
    revision = revision
  )
}

ds_columnar <- build_columnar_dataset()
ds_columnar_r2 <- build_columnar_dataset("r2")
ds_canonical_json <- read_synvista_json("canonical-fixture.json")

encode_json <- function(x) {
  if (is.null(x)) {
    return("null")
  }
  jsonlite::toJSON(x, auto_unbox = TRUE, null = "null")
}

ui <- fluidPage(
  titlePanel("SynVista Live Shiny E2E Fixture"),
  div(
    id = "proxy-controls",
    actionButton("btn_select_blk1", "Select blk-1"),
    actionButton("bad_color", "Use invalid color"),
    actionButton("wrong_view", "Try zoom reset on parallel"),
    actionButton("misplaced_color", "Send nested options"),
    actionButton("bad_dataset", "Send empty feature interval"),
    actionButton("conflict", "Reuse revision on changed data"),
    actionButton("overflow", "Exceed vector limit"),
    actionButton("retry_color", "Use hex color"),
    actionButton("missing_block", "Select missing block"),
    actionButton("next_block", "Select blk-2"),
    actionButton("btn_clear_blk", "Clear block"),
    actionButton("btn_refresh", "Change query length"),
    actionButton("btn_update_circular", "Update circular to r2"),
    actionButton("btn_set_brush", "Set brush 150..480"),
    actionButton("btn_clear_brush", "Clear brush"),
    actionButton("btn_center_feature", "Center micro on qf2"),
    actionButton("btn_set_viewport", "Set dotplot viewport"),
    actionButton("btn_reset_zoom", "Reset dotplot zoom"),
    actionButton("btn_export_svg", "Export parallel SVG"),
    actionButton("btn_export_png", "Export dotplot PNG")
  ),
  div(
    id = "widgets-grid",
    h3("Parallel (columnar + macro-density-micro link)"),
    synvistaOutput("parallel_plot", width = "100%", height = "300px"),
    h3("Circular (canonical 0.1.0 JSON pass-through)"),
    synvistaOutput("circular_plot", width = "420px", height = "320px"),
    h3("Density (columnar + linked)"),
    synvistaOutput("density_plot", width = "720px", height = "150px"),
    h3("Micro (columnar + linked)"),
    synvistaOutput("micro_plot", width = "720px", height = "260px"),
    h3("Dotplot (columnar + score color)"),
    synvistaOutput("dotplot_plot", width = "100%", height = "300px")
  ),
  div(
    id = "reactive-outputs",
    tags$pre(id = "out_parallel_status_wrap", textOutput("out_parallel_status", inline = TRUE)),
    tags$pre(id = "out_circular_status_wrap", textOutput("out_circular_status", inline = TRUE)),
    tags$pre(id = "out_density_status_wrap", textOutput("out_density_status", inline = TRUE)),
    tags$pre(id = "out_micro_status_wrap", textOutput("out_micro_status", inline = TRUE)),
    tags$pre(id = "out_dotplot_status_wrap", textOutput("out_dotplot_status", inline = TRUE)),
    tags$pre(id = "out_parallel_select_wrap", textOutput("out_parallel_select", inline = TRUE)),
    tags$pre(id = "out_density_brush_wrap", textOutput("out_density_brush", inline = TRUE)),
    tags$pre(id = "out_micro_focus_wrap", textOutput("out_micro_focus", inline = TRUE)),
    tags$pre(id = "out_dotplot_viewport_wrap", textOutput("out_dotplot_viewport", inline = TRUE))
  )
)

server <- function(input, output, session) {
  backend <- reactive({
    if (identical(session$clientData$url_search, "?canvas")) "canvas" else "auto"
  })
  output$parallel_plot <- renderSynvista({
    dataset <- if (isTRUE(input$btn_refresh %% 2L == 1L)) {
      build_columnar_dataset(query_length = 999L)
    } else {
      ds_columnar
    }
    synvista_parallel(
      dataset,
      backend = backend(),
      links = synvista_link_macro_density_micro(
        macro_id = "parallel_plot",
        density_id = "density_plot",
        micro_id = "micro_plot",
        id = "e2e-macro-density-micro",
        initial_brush = "full",
        on_macro_deselect = "clear-brush"
      )
    )
  })

  output$circular_plot <- renderSynvista({
    synvista_circular(ds_canonical_json, backend = backend())
  })

  output$density_plot <- renderSynvista({
    synvista_density(ds_columnar, backend = backend())
  })

  output$micro_plot <- renderSynvista({
    synvista_micro(ds_columnar, backend = backend())
  })

  output$dotplot_plot <- renderSynvista({
    synvista_dotplot(
      ds_columnar,
      backend = backend(),
      colorBy = "score",
      scoreDefinitionId = "bitscore"
    )
  })

  observeEvent(input$btn_select_blk1, {
    synvistaProxy("parallel_plot", session) |>
      synvista_select_block("blk-1")
  })

  observeEvent(input$bad_color, {
    synvistaProxy("parallel_plot", session) |>
      synvista_update(options = list(colors = list(forwardFill = "red")))
  })
  observeEvent(input$wrong_view, {
    synvistaProxy("parallel_plot", session) |>
      synvista_reset_zoom()
  })
  observeEvent(input$misplaced_color, {
    synvistaProxy("parallel_plot", session) |>
      synvista_update(options = list(options = list(colors = list(forwardFill = "#abc"))))
  })
  observeEvent(input$bad_dataset, {
    invalid <- ds_columnar
    invalid$features$end[1] <- invalid$features$start[1]
    synvistaProxy("parallel_plot", session) |>
      synvista_update(dataset = invalid, options = list(width = 123L))
  })
  observeEvent(input$conflict, {
    changed <- build_columnar_dataset(ds_columnar$revision, query_length = 1010L)
    synvistaProxy("parallel_plot", session) |>
      synvista_update(dataset = changed)
  })
  observeEvent(input$overflow, {
    synvistaProxy("dotplot_plot", session) |>
      synvista_export("svg", options = list(maxVectorPoints = 1L))
  })
  observeEvent(input$missing_block, {
    synvistaProxy("parallel_plot", session) |>
      synvista_select_block("missing")
  })
  observeEvent(input$next_block, {
    synvistaProxy("parallel_plot", session) |>
      synvista_select_block("blk-2")
  })
  observeEvent(input$retry_color, {
    synvistaProxy("parallel_plot", session) |>
      synvista_update(options = list(colors = list(forwardFill = "#2962aa")))
  })

  observeEvent(input$btn_clear_blk, {
    synvistaProxy("parallel_plot", session) |>
      synvista_select_block(NULL)
  })

  observeEvent(input$btn_update_circular, {
    synvistaProxy("circular_plot", session) |>
      synvista_update(dataset = ds_columnar_r2)
  })

  observeEvent(input$btn_set_brush, {
    synvistaProxy("density_plot", session) |>
      synvista_set_brush(start = 150, end = 480)
  })

  observeEvent(input$btn_clear_brush, {
    synvistaProxy("density_plot", session) |>
      synvista_clear_brush()
  })

  observeEvent(input$btn_center_feature, {
    synvistaProxy("micro_plot", session) |>
      synvista_center_feature(annotation_set_id = "ann-q", feature_id = "qf2")
  })

  observeEvent(input$btn_set_viewport, {
    synvistaProxy("dotplot_plot", session) |>
      synvista_set_viewport(x_domain = c(50, 600), y_domain = c(100, 700))
  })

  observeEvent(input$btn_reset_zoom, {
    synvistaProxy("dotplot_plot", session) |>
      synvista_reset_zoom()
  })

  observeEvent(input$btn_export_svg, {
    synvistaProxy("parallel_plot", session) |>
      synvista_export(format = "svg", filename = "e2e-parallel.svg", download = TRUE)
  })

  observeEvent(input$btn_export_png, {
    synvistaProxy("dotplot_plot", session) |>
      synvista_export(format = "png", filename = "e2e-dotplot.png", download = TRUE)
  })

  output$out_parallel_status <- renderText({ encode_json(input$parallel_plot_status) })
  output$out_circular_status <- renderText({ encode_json(input$circular_plot_status) })
  output$out_density_status <- renderText({ encode_json(input$density_plot_status) })
  output$out_micro_status <- renderText({ encode_json(input$micro_plot_status) })
  output$out_dotplot_status <- renderText({ encode_json(input$dotplot_plot_status) })
  output$out_parallel_select <- renderText({ encode_json(input$parallel_plot_select) })
  output$out_density_brush <- renderText({ encode_json(input$density_plot_brush) })
  output$out_micro_focus <- renderText({ encode_json(input$micro_plot_focus) })
  output$out_dotplot_viewport <- renderText({ encode_json(input$dotplot_plot_viewport) })
}

shinyApp(ui = ui, server = server)
