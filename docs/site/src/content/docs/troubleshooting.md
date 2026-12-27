---
title: Troubleshoot a plot or export
description: Diagnose SynVista CLI exit codes, blank charts, rejected hex colors, misplaced options, revision mismatches, Shiny proxy, dotplot SVG, and MCP errors.
---

Start from the exact error code, diagnostic `path`, or exit status reported by SynVista. Reproduce the fix on the matching sample dataset before modifying production files.

## CLI exits with status 1 or 2

- **Symptom:** `synvista` prints nothing to `stdout`, writes a JSON error envelope (`{ "ok": false, "exitCode": 1 | 2, "error": ..., "diagnostics": [...] }`) to `stderr`, and exits nonzero.
- **Cause (exit `1` — domain error):** Dataset validation failed, MCscan parsing found invalid rows (such as a zero-width BED feature where `end <= start`), a requested block/feature ID does not exist, or dotplot SVG exceeded `maxVectorPoints`.
- **Cause (exit `2` — usage or I/O error):** Unknown flag, missing required option, more than one `-` stdin source in `convert`, unreadable file, invalid UTF-8/JSON, or unwritable `--out` path.
- **Fix:** Inspect `diagnostics[0].path` and `error.code` in `stderr`. Correct zero-width coordinates so `end > start`, pass a fresh `revision` after changing data, or fix the CLI flags. Verify recovery by running the [CLI pipeline](quick-starts.html) and checking for exit `0` and an SVG receipt.

## Chart stays blank

- **Symptom:** The chart container renders empty or reports `suspended`.
- **Cause:** JavaScript is disabled, the container element has zero width or `display: none`, ES modules/JSON were opened over `file://` instead of HTTP, or a standalone R widget is missing its companion `_files/` directory.
- **Fix:** Give the container positive width before calling the factory, serve the [TypeScript starter](typescript.html) over HTTP (`vite` or a static server), and keep `plot_files/` beside `plot.html` when opening a [standalone R widget](r.html). Reload and verify `canvas` renders inside `.plot`.

## Color update fails

- **Symptom:** `chart.update()` returns `{ ok: false }` with `invalid-style` at `colors.<key>` (for example `colors.forwardFill`), or a Shiny alert flags a named color such as `"red"`.
- **Cause:** SynVista accepts `#RGB` and `#RRGGBB` hex strings only; CSS color names, `rgb()`, and `hsl()` strings are rejected before commit.
- **Fix:** Replace named colors with hex values such as `"#2962aa"` and retry. Confirm on the [live color retry example](browser.html) that the alert clears and `syn-block-reverse` stays selected. In [Shiny](shiny.html), read `input$<outputId>_status` after each `synvistaProxy()` call.

## Misplaced option in `chart.update()`

- **Symptom:** `chart.update({ colors: { forwardFill: "#2962aa" } })` returns `{ ok: false }` without updating the chart, or a Shiny widget update rejects nested `options = list(options = ...)`.
- **Cause:** Browser creation puts style keys beside `dataset`, whereas `chart.update()` requires style keys inside `{ options: { ... } }`. Shiny proxy calls expect one `options = list(...)` layer.
- **Fix:** Nest browser updates under `options` (`chart.update({ options: { colors } })`) and keep Shiny calls single-layered (`synvista_update(proxy, options = list(colors = colors))`). See [Option placement and precedence](chart-options.html#option-placement-and-precedence).

## Revision fingerprint mismatch

- **Symptom:** Updating a chart or widget fails with `revision-fingerprint-mismatch` while the prior chart stays active.
- **Cause:** A new dataset reused an existing `(datasetId, revision)` pair after its biological content changed. Each revision is immutable for the lifetime of a widget or chart instance.
- **Fix:** Assign a new `revision` string when modifying canonical JSON. In R, omit `revision` or pass `revision = NULL` to [`synvista_dataset()`](reference.html#synvista_dataset) so SynVista derives a deterministic SHA-256 revision from the normalized tables.

## Shiny proxy command targets the wrong view or missing ID

- **Symptom:** A Shiny alert or `input$<outputId>_status` reports an unsupported action (such as `resetZoom` on a parallel chart) or a missing `blockId` / `featureId` / filter entry (`visibleBlockIds.0`, `blockIds.0`, `pairIds.0`).
- **Cause:** Proxy actions are view-specific (`resetZoom` and `setViewport` require micro or dotplot; `selectBlock` requires parallel or circular), or the requested ID does not exist in the committed dataset revision.
- **Fix:** Send proxy commands to the matching output ID, verify feature lookups specify both `annotationSetId` and `featureId`, and verify filter IDs exist in the current revision before calling `synvista_update()`.

## Dotplot SVG exceeds the point limit

- **Symptom:** `exportSvg()`, `synvista render dotplot`, `render_svg`, or `synvista_export(proxy, "svg")` fails with `resource-limit` on `points`.
- **Cause:** Visible anchor pairs exceed `maxVectorPoints` (default 25,000; see [`DEFAULT_DOTPLOT_MAX_VECTOR_POINTS`](reference.html#DEFAULT_DOTPLOT_MAX_VECTOR_POINTS)) under `overflowPolicy: "error"`.
- **Fix:** Narrow the query/subject viewport, filter by sequence/block/one-best-hit, or export raster PNG (`await chart.exportPng()` or `synvista_export(proxy, "png")`) in browser and Shiny apps. Verify final bounds and point counts before [writing the caption](export.html).

## MCP reports path-not-allowed

- **Symptom:** An MCP tool returns `isError: true` with error code `path-not-allowed` or `symlink-not-allowed`.
- **Cause:** A requested file path or symlink target resolves outside the configured `--allow-root` directory (or `--output-dir` on write).
- **Fix:** Place the actual data files (not symlinks pointing outside the root) inside the permitted directory. Re-run the [MCP client example](mcp.html) and verify it prints `3 blocks`.

## MCP reports write-disabled or stale-dataset-ref

- **Symptom:** `convert_mcscan` fails with `write-disabled`, or a cached `datasetRef` call fails with `stale-dataset-ref`.
- **Cause:** `write-disabled` occurs when `outputPath` is passed while disk writes are off (the default). `stale-dataset-ref` occurs when a tracked file on disk changed after caching.
- **Fix:** Start `synvista-mcp` with `--output-dir <dir>` (or `--allow-write`) when writing to disk, and call `load_dataset` or pass `datasetPath` again after modifying files on disk. See the [MCP server reference](mcp-reference.html#security-policy-and-error-codes).
