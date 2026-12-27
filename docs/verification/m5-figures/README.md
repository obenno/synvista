# Five-view comparison · #72

**[Maintainer accepted #72](https://github.com/obenno/synvista/issues/72#issuecomment-8025742786), December 24, 2026.** This revision restores the original plotted marks, colors and labels while keeping keyboard zoom, focus handling, responsive layout and clipping feedback. The five wide PNG downloads match the pre-#72 originals byte for byte on both backends. Reading guides stay outside the charts and exports.

The [original measurements](../m5-ux-audit.md) describe #71. The replay uses the public `synthetic-mixed` scene (`demo-synthetic-mixed`, revision `r1`), all blocks, ShinySyn style, shared macro scale, independent micro tracks, arrows, feature heatmap without snapping, orientation dotplot and no reduction. Local expert and automated checks only. No researcher sessions or release approval. [Integration CI at faed37f](https://github.com/obenno/synvista/actions/runs/51536388358) passed.

## Inspect the figures

Open the original 2× downloads from the 1440 px WebGL workspace at full size. The replay below produces both widths, both renderers, chart controls, all detached SVG and PNG files, and the unknown-strand follow-up in one local gallery. Use the [caption guide](../../chart-options.md#writing-a-figure-caption) when sharing an image.

| View         | Before                                                              | After                                                                                    |
| ------------ | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Parallel     | ![Selected reverse block](before-1440-auto-parallel.png)            | ![Same outlined twist between the two full-length tracks](after-1440-auto-parallel.png)  |
| Circular     | ![Shared circle with selected chord](before-1440-auto-circular.png) | ![Same selected twist and dashed unknown chord](after-1440-auto-circular.png)            |
| Density      | ![Heatmap with an outlined brush](before-1440-auto-density.png)     | ![Same five bins, two features and brush](after-1440-auto-density.png)                   |
| Microsynteny | ![Two features and a ribbon](before-1440-auto-micro.png)            | ![Same outlined qg3 above sg4 with both arrows pointing left](after-1440-auto-micro.png) |
| Dotplot      | ![Two red reverse points](before-1440-auto-dotplot.png)             | ![Same two red dots and original query and subject labels](after-1440-auto-dotplot.png)  |

### Companion key and retest results

- **UX01.** Press Enter on `qg3 ↔ sg4` after selecting `syn-block-reverse`. The button keeps focus. Press End in the block list: `syn-block-unknown` moves to QChr2 `[40,240)` with `focus=none` and qg5 ↔ sg5 (both strands unknown). The former stale qg3 readout and highlight no longer follow a different sequence.
- **UX02.** Drag in the dotplot at the [audit fractions](../m5-ux-audit.md#five-view-walkthrough-and-results). Reset, enter the four exact bounds with the keyboard and press Apply bounds. Both paths produce `pair-rev-1` and `pair-rev-2`. Reset restores five. The summary rounds to bp. The edit fields, SVG points layer’s accessible label and `after.json` preserve fractional values for replay. The regression also enters `[588,1030]` × `[580,1462]` directly. The viewport includes points on both edges. Genomic intervals remain half-open. X increases rightwards along the accumulated query and Y upwards along the accumulated subject. Each point pairs two feature midpoints. Blue means forward, red reverse and purple unknown. The SVG records orientation on each circle. Color is the only visual orientation cue, so include the meaning of the points in the caption.
- **UX03.** Query `syn-query` above subject `syn-subject` in parallel, with the same roles in the circular labels. QChr1 `[0,1200)` and SChr1 `[0,1500)` use full sequence length; QChr2 `[40,240)` and SChr2 `[100,400)` use data extents. Unplaced sequences lack drawable extents. Untwisted solid ribbons are forward, twists reverse, dashes unknown. A stronger outline marks `syn-block-reverse`, QChr1 `[560,1080)` to SChr1 `[820,1360)`. The selected span lengths differ by 20 bp. In micro, arrows point along feature strand, independently of block orientation. The regional pair qg3 ↔ sg4 has two reverse-strand features, so its ribbon is untwisted. Rectangular glyphs suppress direction. Dashed gray glyphs denote unknown strands. In density, pale to saturated is low to high; bars encode count by height. Three bins are empty. Positions throughout use zero-based half-open bp.
- **UX04.** The narrow workspace now fits 390 px. The native list fits its host, including the 639 px wide case. Full qualified sequence names and extents remain available below the macro plot. On `overlap-500`, click `(0.45,0.23)` for topmost `copy-499` (unavailable), then Home, ↓, ↓, Enter for the original reverse block (complete). Both backends agree at 330 and 960 px. The same list accepts a pointer. Use its wrapping details for clipped text and coverage. Ellipses, short IDs, omission notices and bounded pair previews signal space limits.
- **UX05.** Drag directly inside a full brush to replace it. Partial brushes move; handles resize. Shift+Right extends the end and Escape restores both regional pairs. Centering qg3 retains `[420,940)` in micro while density announces clipping to `[560,940)`. The viewport returns to 1× on Reset Zoom.
- **UX07.** In `reference-scores`, the selection report compares 8 declared pairs and 11 observations with 7 contained pairs and 10 observations. qTiny `[40,41)` and sTiny `[80,81)` start at the exclusive ends. The report uses the original two block intervals and retains unmatched features before any brush or reduction. `block-only` distinguishes unavailable membership from complete zero. UX06 belongs to #73; the UX07 tutorial and UX08 capability update belong to #74.

### Dimensions and intentional differences

At 390×844 all five charts now fit at 330 px. Before #72 the dotplot overflowed at 1046 px (WebGL) or 1009 px (Canvas, rounded). At 1440×1000 the chart width remains 639 px for macro and dotplot, 1344 px for density and micro. Heights in gallery order: 360, 580, 135, 300, 360 px. SVG uses chart dimensions; PNG rounds each scaled dimension. Only the wide downloads match the pre-#72 dimensions and domains.

The table gives the exact download bounds from `after.json`. WebGL and Canvas agreed within each capture. To repeat a viewport, enter all four values in the dotplot fields. Reflow, subpixel page placement and rounding to screen pixels can shift the endpoints of the same fractional drag.

| Workspace (px), capture | Density: two query features, five bins, 0–1 per bin | Dotplot X (bp)                           | Dotplot Y (bp)               |
| ----------------------- | --------------------------------------------------- | ---------------------------------------- | ---------------------------- |
| 390, #72                | QChr1 `[560,1080)`, brush `[576,755)`               | `[520.9302325581396,1020.1550387596899]` | `[579.46875,1461.46875]`     |
| 390, `e1b2cc5`          | QChr1 `[560,1080)`, brush `[576,755)`               | `[520.9302325581396,1020.1550387596899]` | `[580.5000000000002,1462.5]` |
| 1440, both              | QChr1 `[560,1080)`, brush `[594,761)`               | `[587.6543209876543,1029.6296296296296]` | `[580.40625,1462.40625]`     |

At 390 px each capture kept its measured drag bounds. With different Y ranges, the two captures differed by 31 pixels in the rendered SVG and 78 in the PNG per backend. Replaying either set of exact bounds at 330×360 on `b73feef` and `e1b2cc5` gave zero pixel differences across builds in the plot, rendered SVG and PNG on both backends.

At 1440 px the drag at `e1b2cc5` gave Y `[575.8125,1463.8125]`. The capture script checks that drag and its keyboard equivalent, then restores the original bounds in the 1440 px row before saving the screenshot and downloads.

Library plots have no legend or reserved footer. The demo’s reading guides follow the chart hosts and remain outside all downloads. SVG retains native layer order, accessible labels, selection IDs and brush bounds. PNG renders offscreen with the same mark coordinates. Keep these captions with detached figures, especially PNGs. The selection and brush switches still apply. Check label fit at publication size. Narrow tracks may use short IDs, ticks may thin and labels may shorten or disappear. Copy qualified IDs and extents from the live summary.

## Reproduce

Use Node 24 and the [locked Playwright engines](../../../tests/README.md). Run from the repository root; choose unused sibling paths. The baseline is `1d684c0`, the last integration commit before #72, including #71 and #73. Keep the capture scripts in the current checkout. Only public examples are used.

```sh
git worktree add --detach ../synvista-before-72 1d684c0
npm ci --prefix ../synvista-before-72
npm run demo:build --prefix ../synvista-before-72
npm ci
npm run demo:build
node docs/verification/m5-figures/capture.mjs before ../synvista-before-72/demo/dist ../figures-72
node docs/verification/m5-figures/capture.mjs after demo/dist ../figures-72
node docs/verification/m5-figures/inspect.mjs ../figures-72 ../figures-72
node docs/verification/m5-figures/stress.mjs
```

Open `../figures-72/index.html` locally. Switch among SVG, PNG and interactive chart screenshots. Select either workspace and backend. Each capture asserts backend badges, identity, brushing, centering, reset, decodability, dimensions, multiple pixel colors and SVG vector restrictions. The JSON files record sizes, color counts and chart status. The after run additionally checks page width, separation of the guides from the charts, cleared focus and exact keyboard replay. Screenshots include controls; decoded exports exclude them. Font rasterization and WebGL antialiasing may differ.

### Local verification

`inspect.mjs` checked all 20 revised SVGs for native marks, text inside the frame, no legend or rescaling, and exact brush and viewport bounds where applicable. It decoded the 20 paired PNGs and compared ink in 8 px cells at chart size. Every occupied cell had an occupied counterpart in the same or a neighboring cell. WebGL and Canvas downloads matched byte for byte. The second argument points to the baseline files. All ten wide PNGs matched those originals exactly, as did the ten wide SVGs after excluding `aria-label` and `data-orientation` attributes. Browser tests checked the original axis text and sampled blue and red point centers. Inspect glyph quality and meaning visually.

Browser tests compare the central quarter of each macro PNG with labels enabled and disabled. The former footer displaced 61,025 of 204,800 pixels in the parallel test. WebKit varied by 165 pixels after removal. The new check permits less than 0.5% variation for rasterization. Existing color, text and selection checks remain in place.

`npm run check`, `SYNVISTA_REQUIRE_R=1 npm test` (629), `npm run test:browser` (84 across Chromium, Firefox and WebKit), then `npm run test:packed` (six packages) passed. The rebuilt R asset passed `npm run shiny:sync:check`, `npm run test:shiny-e2e` (21), `pixi run --manifest-path r/pixi.toml test` (280) and `check` (OK). `npm run fixtures:check` reported five manifests, zero errors and 18 optional external artifacts unavailable. Sealed files stayed unchanged.

### Dense-scene timings

Median ms of three local runs using [the #71 probe](../m5-ux/probe.ts) through two animation frames. Linux, headless Chromium, DPR 1, software WebGL and native Canvas 2D. Preparation and export excluded. The same 25,000 point vector guard rejects 100,000 points. PNG decodes at 2×; `[0,100000]` on both axes gives 1,429 points and permits SVG; reset returns 100,000. Compare each baseline → replay pair as a diagnostic. Scheduling noise and software rendering preclude a native performance conclusion.

| Size    | Backend |  500 overlaps |   100k points | Viewport update |
| ------- | ------- | ------------: | ------------: | --------------: |
| 960×360 | WebGL   | 220.5 → 234.3 | 169.0 → 159.7 |     27.7 → 27.5 |
| 960×360 | Canvas  |   32.6 → 26.2 |   66.6 → 82.5 |     23.2 → 14.5 |
| 330×360 | WebGL   | 128.2 → 136.6 | 152.0 → 149.5 |     23.6 → 21.3 |
| 330×360 | Canvas  |   16.9 → 20.1 |   83.1 → 83.0 |     13.2 → 26.6 |

**Review outcome.** The maintainer approved the original plot appearance with the keyboard and responsive fixes. Use the [research guide](../../site/README.md) to reproduce the two support totals and supply companion captions. Native qualification remains with #75. The [researcher follow-up](../m5-ux-audit.md#agreed-priorities) remains open.
