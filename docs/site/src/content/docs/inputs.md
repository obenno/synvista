---
title: Check your input files
description: Choose canonical SynVista JSON or prepared BED and anchor files. Check feature IDs, coordinate bounds and optional sequence lengths before plotting.
---

SynVista draws the relationships you supply. If you have only raw sequences, run a separate comparison tool first. You can try the [live examples](gallery.html) without your own files.

## Prepared JSON

Use a SynVista dataset with `schemaVersion` set to `0.1.0`. The schema version stays separate from the package version and the dataset revision. The [comparison.json example](comparison.json) has three blocks and five anchor pairs. Use the [CLI validation example](quick-starts.html#cli) to check a JSON file before plotting.

## MCscan or compatible results

For the [CLI conversion](quick-starts.html#cli), check these three tab-separated files. Each anchor pair connects a query feature with a subject feature.

| File                         | What to check                                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [query.bed](query.bed)       | Four to six columns: sequence, start, end, feature ID, optional score and strand.                                                |
| [subject.bed](subject.bed)   | Use the same column order. Feature IDs must be unique within each annotation set.                                                |
| [seed.anchors](seed.anchors) | Start each group with `###`. Give query ID, subject ID and score in that order. Both IDs must match the corresponding BED files. |

BED coordinates start at zero. Use a positive width: `end > start`. The [end coordinate is excluded](guide.html#coordinates), even in reverse blocks.

The CLI and [conversion API](reference.html#convertMcscan) also accept lifted anchors. Supply `.chrom.sizes` or `.fai` files for full sequence lengths. Without those lengths, [data extents](guide.html#coordinates) describe only the available span. For other tools, export matching files or canonical JSON first.
