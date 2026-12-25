---
title: Link charts in an application
description: Connect a macrosynteny plot, a density heatmap and a microsynteny plot in the browser. Count genes or anchor pairs and inspect a smaller region.
---

Link charts to follow a block down to individual genes. Try [Linked plots](linked.html) in a browser with JavaScript: **Macrosynteny → Density → Microsynteny**.

## Prepare three views

Start with the [TypeScript setup](typescript.html) and a comparison containing blocks, features and anchor pairs. Use the same [prepared dataset](reference.html#prepareDataset) and a separate visible container for each chart. Choose [parallel](reference.html#createParallelChart) or [circular](reference.html#createCircularChart) macrosynteny, [density](reference.html#createDensityChart) and [microsynteny](reference.html#createMicroChart). Check that the [coordinate bounds](guide.html#coordinates) fit the selected sequence in each view.

## Follow a block to a gene

1. To reproduce the [linked example](linked.html), use [linked.json](linked.json) and the settings under **Reproduce this plot**. Use `feature-count` to include all query genes, even those without a match. Switch with `density.update({ options: { metric: "anchor-count" } })` to count pairs by query gene start.
2. Pass `macro`, `density`, `micro` and `dataset` to [`linkMacroDensityMicro`](reference.html#linkMacroDensityMicro) from `@synvista/browser`. Set `selectionMode` to `"block"` for [declared pairs](guide.html#support), `initialBrush` to `{ kind: "none" }` to allow a fresh drag and `onMacroDeselect` to `"reset-domain"` to restore the full sequence. For just two charts, use [`linkDensityMicro`](reference.html#linkDensityMicro).
3. Call `macro.selectBlock("inversion")`. Check for 28 query genes and 24 pairs in Q `[5000000,6200000)`. Brush the middle half, or call `density.setBrushWindow({ start: 5300000, end: 5900000 })`. Microsynteny should show 14 query genes and 12 ribbons. **Clear brush** restores the full block. The [gallery code](gallery-source.js) calls `micro.resetZoom()` on block or brush changes so you see the entire new interval.

If the charts disagree, check the dataset revision, selected side and [coordinate bounds](guide.html#coordinates). When removing the charts, call `dispose()` on the link first, then on each chart.
