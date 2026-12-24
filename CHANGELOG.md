# SynVista changelog

## 0.1.0 · release rehearsal

- Validate and query immutable datasets with `@synvista/core`. Use `@synvista/mcscan` to convert BED, anchors and sequence lengths. The converter now records version `0.1.0` in provenance. The canonical data schema remains independently versioned at `0.1.0`.
- Explore parallel, circular, density, microsynteny and dotplot views with `@synvista/browser`. Use keyboard bounds for dotplot zoom, replace brush selections and retry invalid updates without losing valid state. Include a [caption](docs/chart-options.md#writing-a-figure-caption) with exported figures.
- Run `synvista` from `@synvista/cli` or connect a local client to `synvista-mcp` from `@synvista/mcp`. Both support standalone SVG rendering.
- Connect linked views in R and Shiny using `synvista` and the `@synvista/shiny` bridge. See [R changes](r/NEWS.md).

All six npm packages require Node ≥22.12.0 for Node use. The R package requires R ≥4.1.0. [Publication and native verification](docs/release.md) are pending.
