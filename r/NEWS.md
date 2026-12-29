# synvista 0.2.2

- Add `showExtentBasis` (default `FALSE`) on `synvista_parallel()` and
  `synvista_circular()` (plus `synvista_update()` and SVG/PNG exports) so wide
  chromosome labels display clean bare names without `(data)` or `(full)`
  suffixes while retaining extent basis in tooltips, ARIA labels, and summaries.
- Add `labelRotation` (`"auto"` default, or `"none"`) on `synvista_dotplot()`
  to auto-rotate colliding X/Y axis labels, expand margins within safe caps, and
  truncate ultra-long names with ellipsis identically across DOM, SVG, and PNG.
- Sync the standalone `htmlwidgets` runtime bundle with
  `@axonflux/synvista-*@0.2.2`.

# synvista 0.2.1

- Align version metadata with the `@axonflux/synvista-*@0.2.1` npm package
  README refresh and OIDC Trusted Publishing release.

# synvista 0.2.0

- Migrate bundled SynVista JavaScript packages to the `@axonflux/synvista-*`
  npm scope (`0.2.0`) and sync the standalone `htmlwidgets` runtime bundle.
- Add pre-flight WebGL2 context-health probing (`probeWebGL2Health()`) across
  all five PixiJS WebGL adapters so browsers or virtualized GPUs returning an
  already-lost WebGL2 context (such as virtualized macOS Safari) fall back
  immediately to Canvas 2D without hanging (#75).

# synvista 0.1.0

- Explore parallel, circular, density, microsynteny and dotplot views with
  `htmlwidgets`. Link views and change the selection, brush or zoom in Shiny.
  Export SVG and PNG from the browser (#65).
- Bundle synthetic canonical example datasets under `inst/extdata/` via
  `synvista_example()` so quick starts and vignettes work offline without
  external downloads.
- Add `showControls` (default `TRUE`) and `showSummary` (default `FALSE`)
  widget options across all five views, and automatically relax fixed
  `htmlwidgets` inline heights to `auto` on mount so stacked Shiny outputs
  never overlap sibling buttons or canvases.
- Widgets show the field and correction for failed updates, missing
  identifiers and dotplot export overflow, and clear the alert on successful
  retry. Shiny also receives diagnostics in `<outputId>_status` (#73).
- `synvista_dataset()` derives a revision from the normalized data when
  `revision` is omitted or `NULL`, while preserving explicit revisions (#68).
- Add a Bootstrap 5 `pkgdown` documentation site published at
  `https://obenno.github.io/synvista/r/`.
