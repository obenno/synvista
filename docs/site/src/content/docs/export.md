---
title: Export and cite a figure
description: Save an editable SVG or a 2× PNG, record the displayed bounds and color key, and credit SynVista and the original data sources.
---

Use SVG for editing and PNG for a raster copy. The gallery keeps the legend and interpretation outside the exported figure. Headless exports support SVG only.

## Save the selected view

Use a browser with JavaScript and downloads enabled, and an image viewer that supports your chosen format.

1. Open [Macrosynteny](gallery.html) in **Parallel** and choose **Select reverse**. Check the outline on the red twist.
2. Choose **Save SVG** or **Save PNG**. The gallery produces PNG at 2×. Open the download and check the outline and labels at the intended width. If labels crowd, resize the page and export again.

Dotplot SVG stops above 25,000 visible points by default. Narrow the viewport or choose PNG. If you choose truncation in an application, disclose it.

## Write a separate caption

Record the dataset ID and revision, roles, scale, [coordinate convention](guide.html#coordinates), selection, key and reduction policy. Add a separate text alternative. For the selected parallel plot:

> SynVista, synthetic gallery-parallel r1. Top: parallel-query. Bottom: parallel-subject. Shared bp scale, full chromosome lengths. Blue shows forward order. The outlined red twist marks the inversion block (Q1 `[4000000,8000000)` to S1 `[4800000,8800000)`, zero-based bp). No reduction.

The [linked example](linked.html) has separate save buttons for each plot. For density include metric, bin count, maximum and brush interval. For microsynteny include both regions, scale, zoom and focus. For dotplots list both axis bounds and the color key, including missing scores. Both edges of a dotplot viewport count.

## Credit the software and data

Credit obenno, [SynVista](https://github.com/obenno/synvista) (2026). Give the exact software version or preview commit, dataset ID, revision, input sources and settings. Use `git rev-parse HEAD` in a clean checkout or ask the preview provider for the commit. The header identifies the guide version. Cite the original data creators separately. The software and teaching examples use the [MIT license](license.txt).
