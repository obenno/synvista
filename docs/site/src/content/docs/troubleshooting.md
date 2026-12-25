---
title: Troubleshoot a plot or export
description: Resolve SynVista CLI exits, missing charts, rejected colors, dotplot export limits and local MCP path errors. Verify each fix with sample data.
---

Start with the reported file, option or output ID. Use the matching local preview example to verify the fix before changing your own data.

## CLI exits with status 1 or 2

For exit 1, inspect the data or option path. A zero-width BED feature fails validation. Correct the end so it exceeds the start and use a new revision for changed data. For exit 2, check the arguments, filename, permissions and working directory. Rerun the [CLI pipeline](quick-starts.html) and look for exit 0 and an SVG receipt.

## Chart stays blank

For a browser chart, enable JavaScript and check that its container has positive width. Serve the guide over HTTP so the browser can load modules and JSON. If a gallery reports a file error, restore the named file and reload. Check for a ready status. For a [standalone R widget](r.html), copy `plot_files` alongside `plot.html` and reopen the file.

## Color update fails

The [browser example](browser.html) deliberately passes `red`. Use `#RGB` or `#RRGGBB` instead. Choose **Retry with hex**. The alert should clear and the selected block should stay outlined. In [Shiny](shiny.html), check the output’s `_status` input after the proxy call.

## Dotplot SVG exceeds the point limit

Check the number of visible pairs against the [SVG cap](reference.html#DEFAULT_DOTPLOT_MAX_VECTOR_POINTS). Narrow both axes or save PNG in the browser. Verify the bounds and point count before [writing the caption](export.html).

## MCP reports path-not-allowed

Use the actual comparison file inside the permitted directory. A symlink pointing outside still fails. Run the [local client](mcp.html) again and check for `3 blocks`.
