# M5-T01 · Five-view scientific readability and usability baseline (#71)

SynVista maintainers can reproduce the five-view workflow on `dev` at `b73feef178fbe0e1cb497fe8f6b5762438e59897` (2026-12-24). The core selections checked out. The demo can report a feature from the previous sequence as focused, and a saved dotplot loses the information needed to interpret its zoom.

**Decision · 2026-12-24.** The maintainer [accepted #71](https://github.com/obenno/synvista/issues/71#issuecomment-8019381413) under [M5](https://github.com/obenno/synvista/issues/70), including priorities, owners, deferrals and researcher follow-up. The approved list and API agreement are on [T02 #72](https://github.com/obenno/synvista/issues/72#issuecomment-8019339879) and [T03 #73](https://github.com/obenno/synvista/issues/73#issuecomment-8019339871). This unblocked implementation. UX01–03 still require release review. See the [original audit](https://github.com/obenno/synvista/blob/92f4f352ffb6ffb6a08bb3a45f42e4f1bd0e85e3/docs/verification/m5-ux-audit.md) and the separate [T02 comparison](m5-figures/README.md); the measurements below describe the baseline.

## Method and inputs

Expert walkthrough: an agent drove the production demo with Playwright keyboard and mouse events, inspected screenshots, controls and downloaded figures, then checked results against hand counts and public APIs. The walkthrough used known IDs, assisted scrolling and measured hit positions. Completion below means the operator reached the stated result with those aids. The [coordination request](https://github.com/obenno/synvista/issues/71#issuecomment-8017798059) led to local T03 measurements and expert checks for now. **Zero researcher sessions**: unaided completion, assistance, errors and time on task for researchers are unknown.

- Linux, Node 24.19.0, Playwright 1.65.0, headless Chromium 158.0.8127.18, DPR 1. Narrow **N** 390×844 and wide **W** 1440×1000 CSS px. Both ran `auto` → `pixi-webgl` (ANGLE SwiftShader) and `canvas` → `canvas2d`. The browser suite separately exercised actual context loss. No native GPU, screen reader, physical display, touch or print qualification here.
- [Demo scenes](../../demo/src/scenes.ts): self-authored `synthetic-mixed` (dataset `demo-synthetic-mixed`, `r1`) and unfiltered [compact fixtures](../../fixtures/canonical/compact/datasets.json). Public evidence uses these and synthetic variants only. Keep `0.1.0`, qualified identities and zero-based half-open intervals throughout. No reduction. The default Arabidopsis showcase is synthetic.
- From the repository root use `npm ci`, `npm run demo:build`, then `python3 -m http.server 4772 --bind 127.0.0.1 --directory demo/dist`. Open the local root in each configuration. For the exact baseline use the audited revision plus these audit files. Follow the [test setup](../../tests/README.md) for engines and R.

## Five-view walkthrough and results

Select `synthetic-mixed`, all blocks, `SHINYSYN_CHART_STYLE`, shared arc scale. Expect 10 features, 5 pairs, 5 observations, 3 blocks and 5 memberships. The following steps ran in order, with matching IDs on both backends. Positions are fractions of the chart canvas from its top left, rounded to the nearest screen pixel. Scroll each target into view first.

| View and expected result                                    | Action and observed result (N and W unless specified)                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Parallel · identify and select the same reverse block twice | Tab from Download PNG to the block list, Home, ↓ twice, Enter. Escape clears to the query domain `[0,1200)`. Click the upper lobe at `(0.45,0.23)`. Both selected `syn-block-reverse`, `syn-query:QChr1 [560,1080)` → `syn-subject:SChr1 [820,1360)`, complete, 2 observations. `pair-rev-1` = qg3 ↔ sg4; `pair-rev-2` = qg4 ↔ sg3 (annotation sets `syn-query-genes` and `syn-subject-genes`).              |
| Circular · keep identity, orientation and shared scale      | Switch Macro view. Selection persisted. Escape, then click 149 px left of center at 37% height; the list keys above also recovered the same reverse block. Query Chr 1 and Subject Chr 1 read “full”; Chr 2 tracks read “data”. `layoutCircular` at W gave both sides 0.001912 rad/bp (rounded), so full spans are 1200:1500 and selected spans 520:540. Opt-in `half-circle` kept the ID in a W spot check. |
| Density · adjust a window and see micro follow              | `feature-count`, heatmap, snap off. Selection fills `[560,1080)` (5 bins, 2 features). Dragging inside that full brush left it unchanged. Clear Brush, drag from 7.5% to 38% width at 45% height: N `[592,755)`, W `[594,756)`. Shift+Right on the brush extended the end to N 760, W 761. Micro matched each range with qg3 ↔ sg4. Escape cleared and restored both ribbons.                                |
| Microsynteny · center one partner and inspect unknowns      | Reselect reverse. With independent scales and arrows, press Enter on qg3 ↔ sg4. One ribbon, query `[420,940)`, subject `[1180,1320)`. Density showed only `[560,940)`. Zoom In then Reset Zoom returned 2× to 1×. End in the macro list chose `syn-block-unknown`, partial, QChr2 `[40,240)`, neutral dashed qg5 ↔ sg5, both strands unknown. Status still said `focus=qg3`.                                 |
| Dotplot · zoom independently and return to five pairs       | Set `colorBy=orientation`, drag `(0.46,0.20)` to `(0.74,0.61)`. Only both reverse pair IDs remained: N X `[611,1032)` Y `[579,1467)`; W X `[588,1030)` Y `[580,1462)`. Enter on Reset Zoom restored 5/5. Keyboard-only rectangle selection could not be completed.                                                                                                                                           |

![Five unscaled WebGL demo crops: selected reverse ribbon and chord, two zoomed points, adjusted brush and centered feature](m5-ux/views.png)

The [390 px viewport crop](m5-ux/narrow.png) shows the initial horizontal cut. The [micro status after changing sequence](m5-ux/focus.png) shows the stale ID above the new pair. The montage combines distinct steps at W.

### Declared evidence, regional results and empty states

`reference-scores` → select the sole block. `selectBlock` and the detail report gave 8 pairs and 11 observations. `selectRegions` with containment gave 7 and 10; micro showed seven ribbons. qTiny `[40,41)` and sTiny `[80,81)` start at the excluded ends of `[0,40)` and `[0,80)`. They support the block even though neither endpoint is inside. [ADR 0003](../adr/0003-declared-block-membership-and-region-selection.md) defines the distinction.

`empty-no-blocks` kept annotation tracks, reported “No blocks” and “No anchor pairs”, and showed zero ribbons and 0/0 points. In `block-only`, End then ↑ in the list distinguished complete zero support from unavailable evidence at identical bounds. Both had zero features. Preserve that coverage label alongside counts.

### Local representative comparison

The maintainer limited T03 use to local #71 measurement. The verified full input used the fixture converter's unfiltered path in memory. The public reproduction above illustrates the same interpretation issue. No redistribution permission is implied.

Core counted 58,489 features, 37,891 pairs, 60,564 observations and 140 blocks. **42 of 56 reverse blocks** had different declared and contained pair sets. For a reverse example with differing sets, both macro APIs selected the same block, linked brushing followed the query bounds, Shift+Left and Escape adjusted and restored micro, and feature centering succeeded.

Standalone W WebGL at width 960 and N Canvas at 330 used heights 360/580/135/300/360 in matrix order. Each produced a nonblank 2× PNG. SVG succeeded in the first four; the full dotplot hit the vector limit. Pointer zoom reduced the count, the bounded lookup agreed, SVG succeeded and reset restored the total. Only aggregate and qualitative results are shared. Future restricted-data runs need separate permission.

## Figure fidelity at the intended sizes

Use Download SVG and Download PNG after each row above, before clearing or resetting. For micro capture immediately after centering. The intended figure is the full chart at its rendered size with a 2× raster alternative. The demo overflow makes the narrow macro wider than the wide macro.

| View     | N SVG / PNG px       | W SVG / PNG px      | Screen versus standalone figure                                                                                                               |
| -------- | -------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Parallel | 1046×360 / 2092×720  | 639×360 / 1278×720  | Selected twist and dashed unknown survive. At W the screen says `Query Ch…`; SVG and PNG label Query Chr 2 without its data-extent qualifier. |
| Circular | 1046×580 / 2092×1160 | 639×580 / 1278×1160 | Chord, four labels and ticks retained; selection color has no standalone key.                                                                 |
| Density  | 1046×135 / 2092×270  | 1344×135 / 2688×270 | Brush and total survive. The exact brush readout is outside the figure.                                                                       |
| Micro    | 1046×300 / 2092×600  | 1344×300 / 2688×600 | Focus highlight and intervals survive; the feature ID and independent scale setting are outside.                                              |
| Dotplot  | 1046×360 / 2092×720  | 639×360 / 1278×720  | Two points and sequence labels survive. Zoom bounds, orientation key and pair readout are absent.                                             |

All 20 SVGs and 20 PNGs decoded with multiple pixel colors at the stated dimensions. SVG had no embedded image or `foreignObject`. Screen controls, hover and live readouts intentionally stay outside core vector output and offscreen Canvas PNG. Text fitting, antialiasing and WebGL point shape can differ. These checks compare meaning and visibility; they do not establish pixel equality.

Expert inspection at 1:1: W SVG tick text measured 9 px (circular and density) and 10 px (micro); dotplot labels 11 px, parallel 12 px. Using `(1.05)/(linear sRGB luminance + 0.05)` against white, `#475569` ticks give 7.58:1. W parallel PNG interiors `#b3b3b3` and selected `#dc998e` give 2.10 and 2.34:1. The dark outline helps. Density's low `#f8fafc` is 1.05:1; without a key, a zero bin resembles empty space. The block list's 2 px `#2563eb` focus outline gives 5.17:1. These samples cover specific foregrounds on white only.

## TypeScript and live R recovery

The [TypeScript probe](m5-ux/probe.ts) prepares the scene, selects reverse and updates `options.colors.forwardFill`. A first attempt at top-level `colors` failed strict checking (TS2353); untyped execution accepted it without reporting the bad color. Nested `"red"` correctly returned `invalid-style` at `colors.forwardFill`, including allowed hex forms. `"#2962aa"` reached SVG and kept the selection. Simulate Invalid Update in the demo also preserved selection and logged the field.

For live Shiny (R 4.4.3, Shiny 1.14.0), use the [linked R example](../../r/README.md) with the synthetic `build_columnar_dataset()` from the [live app](../../tests/shiny-e2e/app.R). Omit revision; changing query length from 1000 to 1010 changed the revision. In an additional local app, mount parallel `p` with `options=list(backend="canvas")`, link density and micro with full brush, and mount dotplot `dot` with `options=list(colorBy="orientation")`. Expose `input$p_status` and `input$dot_status` as text. Trigger these proxy calls from separate button observers, waiting for each status:

```r
synvistaProxy("p", session) |> synvista_select_block("blk-1")
synvistaProxy("p", session) |> synvista_update(options = list(colors = list(forwardFill = "red")))
synvistaProxy("p", session) |> synvista_update(options = list(colors = list(forwardFill = "#2962aa")))
synvistaProxy("dot", session) |> synvista_export("svg", options = list(maxVectorPoints = 1L))
synvistaProxy("dot", session) |> synvista_export("png")
```

N 360×300 and W 1410×300: `update-failed` reported the same color path; `update` restored ready status with `blk-1` still selected. Six points exceeded the forced limit: `export-failed`, `resource-limit`, path `points`, with PNG advice visible in the status output. The chart itself showed no such explanation. PNG downloaded. End selected `blk-2` and linked micro changed to Q2.

## Replaying the synthetic stress checks

Use Node 24 after the demo build. The [probe](m5-ux/probe.ts) throws on mismatched pairs, recovery, dimensions, limit or zoom counts. It runs against public APIs in the repository's browser fixture. The `invalid-style` diagnostic is expected.

```sh
node_modules/.bin/tsc --ignoreConfig --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --allowImportingTsExtensions --resolveJsonModule docs/verification/m5-ux/probe.ts
node --input-type=module <<'JS'
import { chromium } from 'playwright';
import { startT10FixtureServer } from './tests/browser/fixture-server.ts';
const b = await chromium.launch(), s = await startT10FixtureServer();
try {
  const page = await b.newPage({viewport: {width:1440, height:1000}});
  await page.goto(s.url, {waitUntil:'networkidle'});
  for (const width of [960, 330]) {
    if (width === 330) await page.setViewportSize({width:390, height:844});
    await page.evaluate(async () => { window.probe = await import('/docs/verification/m5-ux/probe.ts') });
    console.log(await page.evaluate(() => probe.recovery(document.querySelector('#chart-a'))));
    for (let i=0; i<3; i++) console.table(await page.evaluate(w => probe.stress(document.querySelector('#chart-a'), w), width));
  }
} finally { await b.close(); await s.close(); }
JS
```

`overlap-500` adds 500 coincident blocks with unavailable coverage and long sequence labels. In fresh pages mount `crowded()` as the parallel dataset at the sizes below. The same upper-lobe click picked `copy-499`; Home and two ↓ reached the original reverse block on both backends. The [330 px crop](m5-ux/overlap.png) shows `Syn…` instead of the distinguishing suffix. `dots-100k` has midpoints `(10i+4, (70i mod 1000000)+4)`. The default 25,000-point SVG guard rejected the full view. PNG decoded. `[0,100000)` on both axes admits exactly `p0` through `p1428`; the lookup and SVG returned 1,429 and reset restored 100,000.

| Chart px | Backend | Overlap mount ms | 100k mount ms | 100k viewport update ms |
| -------- | ------- | ---------------: | ------------: | ----------------------: |
| 960×360  | WebGL   |            220.5 |         169.0 |                    27.7 |
| 960×360  | Canvas  |             32.6 |          66.6 |                    23.2 |
| 330×360  | WebGL   |            128.2 |         152.0 |                    23.6 |
| 330×360  | Canvas  |             16.9 |          83.1 |                    13.2 |

Medians of three runs using `performance.now()` through two animation frames after each operation. Preparation and export excluded. Use the same order and environment for comparison. Software rendering and frame scheduling limit interpretation; these are diagnostic timings.

## Agreed priorities

**B** blocks release for misleading interpretation or an inaccessible required interaction. **H** should be fixed in the named ticket; **M** can wait for the stated follow-up because a working route exists. Retest on both backends at N and W with the same public cases.

| ID · severity · lead | Reproduction and impact                                                                                                                                      | Required retest or deferral condition                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UX01 · B · T02       | Micro: center qg3, select unknown. Status names the previous feature; keyboard focus on the center button also dropped to the body.                          | Announced and visible focus agree with QChr2 or clear explicitly. Keyboard users retain a logical next stop after centering.                                                                                          |
| UX02 · B · T02       | Dotplot: Tab through the panel. Drag is the only exposed region zoom; Reset alone cannot reach the two-pair view.                                            | Keyboard alone reaches the same two reverse IDs, reports both bounds and restores five.                                                                                                                               |
| UX03 · B · T02       | Export W parallel and zoomed dotplot: extent basis disappears and two red points lack bounds or orientation key. Micro and density lack scale or count keys. | Read role, extent basis, units, zoom bounds, scale and encodings from standalone figures or an explicit companion key. Verify unknown, reverse, selection and zero without color alone across all five SVGs and PNGs. |
| UX04 · H · T02       | N page spans 1118 px. W list is 725 px in 639 px. Overlap labels lose suffixes and the topmost hit conceals alternatives.                                    | No page-wide sideways scroll at N. Show or signal omitted detail, recover qualified labels, distinguish overlapping IDs and coverage by keyboard and pointer.                                                         |
| UX05 · H · T02       | A full density brush absorbs the first drag. Centering shows `[560,940)` beside `[420,940)` with no clipping cue.                                            | Make replacement discoverable, explain clipped versus actual focus, retain exact bounds through adjustment, Escape and reset.                                                                                         |
| UX06 · H · T03       | Creation and update take style at different depths. An untyped top-level update missed validation. Shiny recovery and overflow depend on wiring status.      | Document and test accepted shapes, precedence, field and correction. Demonstrate visible rejection, unchanged selection and working retry in TS and live R, including a missing ID and invalid dataset.               |
| UX07 · H · T04       | `reference-scores`: eight declared versus seven regional pairs appear in separate panels. A reader can mistake the latter for missing evidence.              | Walk through the excluded endpoints, identify both totals, keep unmatched features and distinguish unavailable from complete zero. T02 owns in-view cues.                                                             |
| UX08 · M · T04       | Demo still lists shipped M4 adapters as deferred. The package examples work, so reconcile during tutorial work.                                              | Compare the capability text against [M4 verification](m4-verification.md) and repeat both recovery paths from the updated examples.                                                                                   |

**Review update, December 24, 2026.** The maintainer [accepted #72](https://github.com/obenno/synvista/issues/72#issuecomment-8025742786). The [revised comparison](m5-figures/README.md) restores the dotplot’s colored points and original axis labels and keeps keyboard zoom, focus handling and responsive layout. The [companion guidance](../chart-options.md#writing-a-figure-caption) stays in the demo and documentation. This supersedes the original automatic key decision for UX03. Detached figures still need a caption to explain the colors.

**T04 retest.** The [research guide](../site/README.md) reproduces 8 declared pairs and 11 observations versus 7 contained pairs and 10 observations (UX07). The demo now separates local M4 tools from future release channels (UX08). The guide tests the TypeScript and Shiny color retries with the reverse block selected, and a live Shiny PNG retry after rejecting the one-point SVG limit.

T02 fits labels, signals omissions and clipping, and uses the existing viewport API for keyboard zoom. T03 owns validation, diagnostics and examples. Preserve current calls, style precedence, export dimensions, selection and brush inclusion settings, revision atomicity, shared versus independent scale defaults, vector limits and the [Shiny protocol](../adr/0008-standard-shiny-htmlwidgets-protocol.md). Review any incompatible proposal separately.

**Feedback follow-up:** before candidate review, ask the maintainer to recruit comparative-genomics researchers including a keyboard user and a figure author. Use only the public cases. Ask for an unaided reverse selection, explanation of 8 versus 7, recovery and interpretation of a detached figure. Record aggregate completions before and after hints, wrong interpretations and recovery failures. Revisit priorities on any misleading answer or blocked task. If sessions remain unavailable, record that limitation and seek an explicit disposition.

**Local checks:** `npm run demo:build`; `SYNVISTA_REQUIRE_R=1 npm test` (621); then `npm run test:packed` (six packages); `npm run test:browser` (69) and `npm run test:shiny-e2e` (6) across Chromium, Firefox and WebKit; `npm run shiny:sync:check`; `pixi run --manifest-path r/pixi.toml test` (278) and `check` (OK). `npm run fixtures:check` found five manifests, zero errors and 18 optional externals absent from the clean worktree. The separate local comparison used verified inputs only. No hosted CI or release decision is claimed.
