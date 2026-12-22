# synvista (R package)

`synvista` provides idiomatic `htmlwidgets` and Shiny bindings for SynVista's
five interactive comparative-genomics synteny views (`parallel`, `circular`,
`density`, `micro`, and `dotplot`), backed by the `@synvista/shiny` browser
bundle (ADR 0008).

## Key APIs

- **Dataset ingestion:** `synvista_dataset()` builds compact
  `synvista-columnar/1` envelopes from tidy R data frames; `read_synvista_json()`
  passes canonical `0.1.0` JSON files through without re-parsing large row
  arrays in R.
- **Per-view widgets:** `synvista_parallel()`, `synvista_circular()`,
  `synvista_density()`, `synvista_micro()`, `synvista_dotplot()`.
- **Shiny bindings:** `synvistaOutput()` and `renderSynvista()`.
- **Imperative Shiny proxy (`"synvista:proxy"`):** `synvistaProxy()` with
  pipeable actions `synvista_update()`, `synvista_select_block()`,
  `synvista_set_brush()`, `synvista_clear_brush()`, `synvista_center_feature()`,
  `synvista_set_viewport()`, `synvista_reset_zoom()`, and `synvista_export()`.
- **Client-side cross-view linking:** `synvista_link_density_micro()` and
  `synvista_link_macro_density_micro()`.

## Local Development & Verification

Sync browser assets from `@synvista/shiny` (repository root):

```bash
npm run shiny:sync
npm run shiny:sync:check
```

Run R documentation, unit tests, and `R CMD check` in the isolated `r/pixi.toml`
environment (leaving root `pixi.toml` and `pixi.lock` untouched):

```bash
pixi run --manifest-path r/pixi.toml document
pixi run --manifest-path r/pixi.toml test
pixi run --manifest-path r/pixi.toml check
```
