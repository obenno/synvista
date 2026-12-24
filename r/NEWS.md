# synvista 0.0.0

- Widgets now show the field and correction for failed updates, missing
  identifiers and dotplot export overflow. A successful retry clears the
  message. Shiny also receives the diagnostics in `<outputId>_status` (#73).
- `synvista_dataset()` now derives a revision from the data when `revision` is
  omitted or `NULL`. Reactive updates can change the data while keeping the
  same dataset ID. Explicit revisions still take precedence (#68).
