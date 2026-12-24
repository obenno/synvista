# Five-view comparison · #72

**For maintainer inspection.** Agent-operated walkthrough and automated checks, December 24, 2026. The [decision and original measurements](../m5-ux-audit.md) describe #71. No researcher sessions, visual sign-off, hosted CI or release approval are claimed here. Use the same public `synthetic-mixed` scene (`demo-synthetic-mixed`, revision `r1`), all blocks, ShinySyn style, shared macro scale, independent micro tracks, arrows, feature heatmap without snapping, orientation dotplot and no reduction.

## Inspect the figures

These are original 2× downloads from the 1440 px WebGL workspace. Open an image at full size. The replay below produces both widths, both renderers, chart controls, all detached SVG and PNG files, and the unknown-strand follow-up in one local gallery.

| View         | Before                                                                                       | After                                                                                         |
| ------------ | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Parallel     | ![Selected twist with a short track missing its extent basis](before-1440-auto-parallel.png) | ![Same reverse block with a scale, extent and selection key](after-1440-auto-parallel.png)    |
| Circular     | ![Shared circle with unlabeled selection](before-1440-auto-circular.png)                     | ![Twisted selected chord with its block ID and orientation key](after-1440-auto-circular.png) |
| Density      | ![Heatmap without brush bounds](before-1440-auto-density.png)                                | ![Five bins labeled with a count range, zeroes and exact brush](after-1440-auto-density.png)  |
| Microsynteny | ![Two features and a ribbon without a focus ID](before-1440-auto-micro.png)                  | ![Independent tracks with strand key, qg3 focus and selection](after-1440-auto-micro.png)     |
| Dotplot      | ![Two points without axis bounds](before-1440-auto-dotplot.png)                              | ![Two reverse marks, plotted bounds and visible count](after-1440-auto-dotplot.png)           |

### Companion key and retest results

- **UX01.** Press Enter on `qg3 ↔ sg4` after selecting `syn-block-reverse`. The button keeps focus. Press End in the block list: `syn-block-unknown` moves to QChr2 `[40,240)` with `focus=none` and qg5 ↔ sg5 (both strands unknown). The former stale qg3 readout and highlight no longer follow a different sequence.
- **UX02.** Drag in the dotplot at the [audit fractions](../m5-ux-audit.md#five-view-walkthrough-and-results). Reset, enter the four exact bounds with the keyboard and press Apply bounds. Both paths produce `pair-rev-1` and `pair-rev-2`. Reset restores five. The summary and export round to bp; the edit fields preserve fractional values for replay. The regression also enters the original wide audit bounds `[588,1030)` × `[580,1462)` directly. X increases rightwards along the accumulated query and Y upwards along the accumulated subject. One point represents one pair of feature midpoints. Vertical, horizontal and crossed marks indicate forward, reverse and unknown block orientation when using orientation colors. The interactive overlay limits these marks to 256 visible pairs; zoom to inspect a crowded field.
- **UX03.** Query `syn-query` above subject `syn-subject` in parallel, with the same roles in the circular labels. QChr1 `[0,1200)` and SChr1 `[0,1500)` use full sequence length; QChr2 `[40,240)` and SChr2 `[100,400)` use data extents. Unplaced sequences lack drawable extents. Untwisted solid ribbons are forward, twists reverse, dashes unknown. A stronger outline and named selection distinguish `syn-block-reverse`, QChr1 `[560,1080)` to SChr1 `[820,1360)`. The selected span lengths differ by 20 bp. In micro, arrows point along feature strand, independently of block orientation. The regional pair qg3 ↔ sg4 has two reverse-strand features, so its ribbon is untwisted. Rectangular glyphs suppress direction. Dashed gray glyphs denote unknown strands. In density, pale to saturated is low to high; bars encode count by height. Sufficiently wide empty bins carry a zero. Positions throughout use zero-based half-open bp.
- **UX04.** The narrow workspace now fits 390 px. The native list fits its host, including the 639 px wide case. Full qualified sequence names and extents remain available below the macro plot. On `overlap-500`, click `(0.45,0.23)` for topmost `copy-499` (unavailable), then Home, ↓, ↓, Enter for the original reverse block (complete). Both backends agree at 330 and 960 px. The same list accepts a pointer. Use its wrapping details for clipped text and coverage. Ellipses, short IDs, small-span omission notices, bounded pair previews and the enlarge prompt signal space limits.
- **UX05.** Drag directly inside a full brush to replace it. Partial brushes move; handles resize. Shift+Right extends the end and Escape restores both regional pairs. Centering qg3 retains `[420,940)` in micro while density announces clipping to `[560,940)`. The viewport returns to 1× on Reset Zoom.
- **UX07.** In `reference-scores`, the selection report compares 8 declared pairs and 11 observations with 7 contained pairs and 10 observations. qTiny `[40,41)` and sTiny `[80,81)` start at the exclusive ends. The report uses the original two block intervals and retains unmatched features before any brush or reduction. `block-only` distinguishes unavailable membership from complete zero. UX06 belongs to #73; the UX07 tutorial and UX08 capability update belong to #74.

### Dimensions and intentional differences

At 390×844 the chart width is now 330 px instead of overflowing the page. At 1440×1000 it remains 639 px for macro and dotplot, 1344 px for density and micro. Heights in gallery order: 360, 580, 135, 300, 360 px. SVG uses chart dimensions; PNG rounds each scaled dimension. The **same fractional pointer movement** can select different bounds after reflow. With the new narrow width the adjusted brush was `[576,755)` and rounded dotplot bounds `[521,1020)` × `[581,1463)`. At wide they were `[594,761)` and `[588,1030)` × `[576,1464)`. Subpixel page placement and rounding to screen pixels can also move an endpoint. Use the exact edit fields to repeat a viewport independently of the page.

With labels enabled, the drawing fits above a key inside the existing export dimensions. SVG groups the original ordered mark layers in `figure`, followed by `figure-key`. Circular and dotplot use uniform scaling. Other views keep horizontal coordinates and fit vertically. PNG uses offscreen Canvas 2D; SVG remains pure vector. Labels can shorten and ticks thin out. Exporting without labels also omits the key. Existing selection and brush switches still apply. The changed SVG layer-order expectation adds the two groups while retaining the previous mark order and pixel checks. Screen controls remain outside exports. Check label fit with the intended fonts, custom colors and final publication dimensions. Very small images, long identities and high-density collisions can require a larger export or a separate caption. See the full IDs and counts in the live chart before detaching a figure.

## Reproduce

Use Node 24 and the [locked Playwright engines](../../../tests/README.md). Run from the repository root; choose unused sibling paths. The baseline is the integrated #71 report at `92f4f35` (demo code from `b73feef`). Keep the capture scripts in the current checkout. Only public examples are used.

```sh
git worktree add --detach ../synvista-before-72 92f4f35
npm ci --prefix ../synvista-before-72
npm run demo:build --prefix ../synvista-before-72
npm ci
npm run demo:build
node docs/verification/m5-figures/capture.mjs before ../synvista-before-72/demo/dist ../figures-72
node docs/verification/m5-figures/capture.mjs after demo/dist ../figures-72
node docs/verification/m5-figures/inspect.mjs ../figures-72
node docs/verification/m5-figures/stress.mjs
```

Open `../figures-72/index.html` locally. Switch among SVG, PNG and interactive chart screenshots. Select either workspace and backend. Each capture asserts backend badges, identity, brushing, centering, reset, decodability, dimensions, multiple pixel colors and SVG vector restrictions. The JSON files record sizes, color counts and chart status. The after run additionally checks page width, key presence, cleared focus and exact keyboard replay. Screenshots include controls; decoded exports exclude them. This is a semantic comparison. Font rasterization and WebGL antialiasing may differ.

### Local verification

`inspect.mjs` checked all 20 after SVGs for expected key text and key lines inside the viewBox, then decoded all 20 corresponding PNGs and found at least 745 dark pixels per key line. This checks presence and placement; inspect wording and glyph quality visually. The gallery loads all 12 width, renderer and output combinations locally.

`npm run check`, `SYNVISTA_REQUIRE_R=1 npm test` (621), `npm run test:browser` (78 across Chromium, Firefox and WebKit), then `npm run test:packed` (six packages) passed. The rebuilt R asset passed `npm run shiny:sync:check`, `npm run test:shiny-e2e` (6), `pixi run --manifest-path r/pixi.toml test` (278) and `check` (OK). `npm run fixtures:check` reported five manifests, zero errors and 18 optional external artifacts unavailable. Sealed files stayed unchanged.

### Dense-scene timings

Median ms of three local runs using [the #71 probe](../m5-ux/probe.ts) through two animation frames. Linux, headless Chromium, DPR 1, software WebGL and native Canvas 2D. Preparation and export excluded. The same 25,000 point vector guard rejects 100,000 points. PNG decodes at 2×; `[0,100000)` on both axes gives 1,429 points and permits SVG; reset returns 100,000. Compare each baseline → replay pair as a diagnostic. Scheduling noise and software rendering preclude a native performance conclusion.

| Size    | Backend |  500 overlaps |   100k points | Viewport update |
| ------- | ------- | ------------: | ------------: | --------------: |
| 960×360 | WebGL   | 220.5 → 230.1 | 169.0 → 160.4 |     27.7 → 20.7 |
| 960×360 | Canvas  |   32.6 → 21.5 |   66.6 → 82.4 |     23.2 → 13.2 |
| 330×360 | WebGL   | 128.2 → 131.4 | 152.0 → 141.6 |     23.6 → 18.3 |
| 330×360 | Canvas  |   16.9 → 22.9 |   83.1 → 69.5 |     13.2 → 17.1 |

**Review gate.** Inspect both widths, both rendering paths and the detached downloads at intended size. Review the new keys, abbreviated labels, changed SVG groups, density replacement and keyboard flow before closing #72. Native qualification remains with #75. The [researcher follow-up](../m5-ux-audit.md#agreed-priorities) remains open.
