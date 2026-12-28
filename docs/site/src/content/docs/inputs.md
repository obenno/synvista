---
title: Input files
description: Check canonical 0.1.0 JSON or MCscan BED, anchors, lifted anchors, and chrom.sizes or fai files before converting or plotting with SynVista.
---

SynVista visualizes synteny relationships supplied by MCscan or a compatible caller. Prepare alignments and anchor files with an external tool before using SynVista, or explore the [live gallery examples](gallery.html) without your own files.

## Prepared canonical JSON

Supply a SynVista dataset with `schemaVersion` set to `0.1.0`. The schema version stays independent of the package release version and your dataset `revision`.

- Inspect the bundled [mixed-orientations.json](mixed-orientations.json) example (`@axonflux/synvista-core/examples/mixed-orientations.json`, `synvista example copy .`, or `synvista_example("mixed-orientations.json")` in R) for a valid minimal dataset containing three blocks and five anchor pairs.
- Validate any JSON file before plotting using the [CLI validation pipeline](quick-starts.html#cli).
- Check all 18 required top-level fields and strict validation rules in [Schema & input formats](schema-reference.html).

## MCscan or compatible results

For [CLI conversion](quick-starts.html#cli) or [`convertMcscan`](reference.html#convertMcscan), prepare three required tab-separated files. Each anchor pair connects one query annotation feature with one subject annotation feature.

| File                                       | Required format and checks                                                                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| [mcscan-query.bed](mcscan-query.bed)       | Four to six tab-separated columns: sequence ID, start, end, feature ID, optional score, optional strand (`+`, `-`, `.`, `?`, or empty). |
| [mcscan-subject.bed](mcscan-subject.bed)   | Same column order as `mcscan-query.bed`. Feature IDs must be unique within each annotation set.                                         |
| [mcscan-seed.anchors](mcscan-seed.anchors) | Group headers start with a single-field `###` line. Each anchor row lists three tab-separated columns: query ID, subject ID, score.     |

Verify these boundary rules before converting:

- **Zero-based half-open coordinates:** Start at `0` and exclude `end` (`end > start`), even inside reverse blocks. See [Coordinates and identity](guide.html#coordinates).
- **Literal `#` identifiers:** Sequence IDs and feature IDs starting with `#` are preserved verbatim in BED files and 3-column anchor rows; only single-field `###` lines start anchor groups.
- **Unique feature IDs:** Duplicate feature IDs within the same annotation set fail validation with `duplicate-id`.
- **Optional lifted anchors (`.lifted.anchors`):** Pass one or more lifted anchor files with `--lifted` (CLI) or `liftedAnchors` (API). SynVista maps lifted groups to seed blocks by unanimous exclusive shared pairs rather than group order.
- **Optional full sequence lengths (`.chrom.sizes` or `.fai`):** Pass two-column `.chrom.sizes` or five-column `.fai` TSV files to supply full reference sequence lengths. Without full lengths, SynVista displays the [data extent](guide.html#coordinates) covering supplied features and block intervals.

For full column specifications, score parsing rules, and `@axonflux/synvista-mcscan/node` file-loader guards, see [Schema & input formats](schema-reference.html#mcscan-input-formats).
