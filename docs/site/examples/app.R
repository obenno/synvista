library(shiny)
library(synvista)
ds <- read_synvista_json("comparison.json")

ui <- fluidPage(
  actionButton("bad", "Try red"), actionButton("retry", "Retry hex"),
  textOutput("status"), synvistaOutput("macro", height = "650px"),
  actionButton("limit", "Limit SVG"), actionButton("png", "Save PNG"),
  synvistaOutput("dots", height = "620px")
)

server <- function(input, output, session) {
  output$macro <- renderSynvista({ synvista_parallel(ds) })
  output$dots <- renderSynvista({ synvista_dotplot(ds) })
  output$status <- renderText({ input$macro_status$state })

  paint <- function(fill) {
    synvistaProxy("macro", session) |>
      synvista_update(options = list(colors = list(forwardFill = fill)))
  }
  observeEvent(input$bad, paint("red"))
  observeEvent(input$retry, paint("#2962aa"))
  observeEvent(input$limit, {
    synvistaProxy("dots", session) |>
      synvista_export("svg", options = list(maxVectorPoints = 1L))
  })
  observeEvent(input$png, synvistaProxy("dots", session) |> synvista_export("png"))
}

shinyApp(ui, server)
