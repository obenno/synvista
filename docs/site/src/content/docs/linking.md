---
title: Link charts in an application
description: Follow a selected parallel or circular block through anchor-pair density to a smaller microsynteny interval with optional browser links.
---

Link charts when you want to follow one block down to individual genes. The five gallery plots use different datasets and operate independently.

## Prepare three views

Start with the [TypeScript setup](typescript.html) and a comparison containing blocks, features and anchor pairs. Use the same [prepared dataset](reference.html#prepareDataset) and a separate visible container for each chart. Choose [parallel](reference.html#createParallelChart) or [circular](reference.html#createCircularChart) macrosynteny, [density](reference.html#createDensityChart) and [microsynteny](reference.html#createMicroChart). Check that the [coordinate bounds](guide.html#coordinates) fit the selected sequence in each view.

## Follow a block to a gene

1. Set the density metric to `anchor-count` to count pairs by the start of the feature on the chosen side. The default `feature-count` includes unmatched features.
2. Pass `macro`, `density`, `micro` and `dataset` to [`linkMacroDensityMicro`](reference.html#linkMacroDensityMicro). Use block selection mode to follow [declared anchor pairs](guide.html#support). For just two charts, use [`linkDensityMicro`](reference.html#linkDensityMicro).
3. Select a macrosynteny block. Check that density covers the selected span. Drag a rectangular brush across the band. The microsynteny chart should show features and connections in the smaller interval.

If the charts disagree, check the dataset revision, selected side and [coordinate bounds](guide.html#coordinates). Dispose of the link first, then each chart. For separate examples, try [anchor-pair density](density.html) and [microsynteny](micro.html).
