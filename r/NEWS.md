# synvista 0.0.0

- `synvista_dataset()` now derives a revision from the data when `revision` is
  omitted or `NULL`. Reactive updates can change the data while keeping the
  same dataset ID. Explicit revisions still take precedence (#68).
