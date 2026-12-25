library(synvista)
ds <- read_synvista_json("comparison.json")
figure <- synvista_parallel(ds, height = 560)
htmlwidgets::saveWidget(figure, "plot.html", selfcontained = FALSE)
