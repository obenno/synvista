# Milestone 3 implementation, review and sign-off log

## META

Use the [root log dictionary](../../DEVELOPMENT.md#meta) and the [M3 verification report](../verification/m3-verification.md).

## LOG

2026-12-21T08:06Z M3-T11-SIGNOFF[AQG]: D:Record explicit maintainer sign-off approving merge of docs/m3-t11-verification to dev and closure of M3-T11 (#57) & M3 (#46). | C:Zero silent waivers; M4 adapters/CLI/MCP/0.2.0 & Win/macOS/Safari/phys-display/dev->main/npm remain open. | F:docs/{verification/m3-verification.md,architecture.md}, README.md, DEVELOPMENT.md | V:500 Vitest, 46 PW Cr+FF, 47 Pixi, packed 3/3, CI pending on PR #57 #46 | L:Merge PR to dev; start M4.

2026-12-21T06:47Z M3-T11-POLISH-4[AMB]: D:Harmonize Macro SHINYSYN highlights (#c45542/#8c2d1f sel, #d47360/#9c3f2e hover, #7c7296 unk) & Micro highlights (#c86d58/#7f2d1d focus, #10218b sel, hover/sel ribbon opacity boost) with chromosome/gene palettes. | C:GPU highlight MeshGeometry destroyed on rebuild/dispose. | F:packages/{core,browser}/{src,tests} | V:typecheck/schema/packed, 500 Vitest, 46 PW Cr+FF #57 | L:Signed off 2026-12-21.

2026-12-21T06:26Z M3-T11-POLISH-3[AMB]: D:Keep Micro arrowhead shape constant in screen pixels across 1x-10x zoom (headLen=min(screenW*0.4, h*0.6)) and recompute screen-space ribbon attachment to stay flush with arrow shafts across WebGL, Canvas2D, picking, PNG, and SVG. | C:Constant 9.6px max arrowhead & flush ribbons at 1x-10x. | F:packages/{core,browser}/{src,tests} | V:typecheck/schema/packed, 500 Vitest, 46 PW Cr+FF #57 | L:Signed off 2026-12-21.

2026-12-21T06:01Z M3-T11-POLISH-2[AMB]: D:Enlarge Circular layout (padding 60, defaultH 560, demo 580px), attach Micro ribbons flush to arrow shafts, and adopt ShinySyn Micro palette (#af8dc3/#7fbf7b/#10218b, opacity 0.35, neutral dashed unknown). | C:0px twisted oracle; >=34px circular clearance; flush arrow joins. | F:packages/{core,browser}/, demo/src/main.ts | V:typecheck/schema/pack/packed, 498 Vitest, 46 PW Cr+FF #57 | L:Signed off 2026-12-21.

2026-12-21T05:37Z M3-T11-POLISH[AMB]: D:Fix Circular arc/tick overlap (padding 72, tickOffset 4, arcOffset 46) & Micro title/tick overlap (top/botPad 54, tickGap 4) across core, SVG, DOM, PNG. | C:>=34px circular clearance; disjoint micro title/tick bands. | F:packages/{core,browser}/{src,tests} | V:typecheck/schema/demo/packed, 497 Vitest, 46 PW Cr+FF, demo visual check #57 | L:Signed off 2026-12-21.

2026-12-21T05:18Z M3-T11[AQG]: D:Consolidate M3 verification report on dev (74f06fe, PR #58), sync M3/test docs, and rotate closed A0 T04–T13 logs. | C:M3-T01..T10 & 7 ledger entries verified; 0 silent waivers; M4 & Win/macOS/Safari/phys-display open. | F:docs/{verification/m3-verification.md,architecture.md,dev-log/alpha-a0-t04-t13.md}, README.md, tests/README.md, DEVELOPMENT.md | V:CI 50730514343 (494 Vitest, 69 PW), local 46 PW/47 Pixi/5/18 ext/packed @74f06fe #57 #46 | L:Signed off 2026-12-21.

2026-12-21T03:32Z PR58-REVIEW-3[RMB]: D:Fix PR #58 review3 (B2-B4,S1-S2): skip {0,0} dotplot domain carry, verify subject annotationSetId & reconcile selection in micro centerOnFeature, reuse operationAuthorities in dotplot schema, add density/micro render-error tests. | C:Role-strict center; single Zod authority. | F:packages/{core,browser}/ | V:typecheck/schema/demo/packed, 494 Vitest, 16 PW Cr+FF @0a49a73 #58 | L:M3-T11 #57.

2026-12-21T02:53Z PR58-REVIEW-2[RMB]: D:Fix PR #58 review2 (B1-B4,S1-S4): post-await surface/viewport/focus sync, exportMicroPng/dotplot-export reuse, dataset focus reset, suspended dotplot clear, update event/diag order, encapsulated selectDotplotPairs, WebGL2 context-loss guards. | C:0 array leaks; ordered events; non-throwing PNG. | F:packages/{core,browser}/ | V:typecheck/schema/demo/packed, 489 Vitest, 20 PW Cr+FF @4540e99 #58 | L:M3-T11 #57.

2026-12-20T16:53Z PR58-REVIEW[RMB]: D:Fix PR #58 review (B1-B4,S1-S3,P1): fence micro updateSeq/handles/dispose & demo switchScene/revision, add micro pointercancel, destroy unused Pixi contexts & early-init canvases, align glossary/M3-T11 copy. | C:0 Pixi/candidate/canvas leaks; invalid updates keep pending work. | F:packages/browser/, demo/, README.md, docs/architecture.md | V:typecheck/schema/demo/packed, 479 Vitest, 12 PW Cr+FF @86d98d7 #58 | L:M3-T11 #57.

2026-12-20T16:21Z M3-CI-WEBKIT[RBB]: D:Fix PR #58 WebKit CI failures: switch DemoWorkspace scenes in-place via update() (avoiding WebKit active WebGL context exhaustion), zero detached WebGL canvas buffers on dispose, and poll circular suspend/resume via waitForFunction. | C:4 active WebGL contexts across demo scene switches; deterministic ResizeObserver waits. | F:demo/src/main.ts, packages/browser/src/backends/*pixi-webgl.ts, tests/browser/circular-chart.spec.ts | V:typecheck/schema/demo/packed, 473 Vitest, 8 PW Cr+FF @27f5ea5 #58 | L:Verify CI WebKit green.

2026-12-20T11:27Z M3-REVIEW[RMB]: D:Fix M3 review (HV-1..7,F-01..04,S-3/5): Pixi instance/context teardown, async init/C2D cleanup, micro subjectRegion->oneBestHit & clipPath, subject-link queryRegion, exact centerOnFeature, SVG/hex/safe-int guards. | C:Instance-local GPU; 0 leaks; T03/0.1.0 intact. | F:packages/{core,browser}/{src,tests} | V:gates/fixtures(5/18)/demo/packed, 47 Pixi, 473 Vitest, 46 PW @a0ffa73 #46 | L:WebKit; M3-T11.

2026-12-20T10:53Z M3-T10[WMF]: D:Upgrade Vite demo to linked 5-view DemoWorkspace (Parallel<->Circular, Density+Micro, Dotplot, SVG/PNG), expand packed consumers (38 core/15 browser exports), & update M3 docs. | C:0 page/console errors; global-free ESM; 0 pixi.js in dist/**/*.d.ts; skipLibCheck:false. | F:demo/, scripts/, tests/, READMEs, docs/architecture.md | V:check/pack/fixtures/demo/packed, 456 Vitest, 46 PW @f9e6529 #56 | L:WebKit; M3 merge.

2026-12-20T10:29Z M3-T09[WBF]: D:Export opt-in linkDensityMicro & linkMacroDensityMicro over public APIs (Parallel/Circular, block/region, initialBrush, revision sync, deselect). | C:Zero private hooks; async generation fencing; loop-free focus<->silent brush; global-free ESM. | F:packages/browser/, scripts/packed-consumers/, tests/browser/ | V:typecheck/schema/demo/packed/format, 454 Vitest, 46 PW @49e3eda #55 | L:WebKit; M3-T10+.

2026-12-20T10:11Z M3-T08[WMF]: D:Deliver dotplot & 100k perf: layoutDotplot, 2 schemas (23), guarded serializeDotplotSvg; createDotplotChart (Pixi/C2D, 2D brush, spatial hover, compact viewportchange). | C:100k Cr WebGL 349/56/0.5ms, C2D 105/33/5.8ms, FF C2D 77/32/4.9ms; global-free ESM. | F:packages/{core,browser}/, scripts/, tests/, docs/verification/m3-dotplot-100k-timings.json | V:check/demo/packed, 442 Vitest, 42 PW @e25d3d6 #54 | L:WebKit; M3-T09+.

2026-12-20T10:01Z M3-T07[WMF]: D:Deliver microsynteny: core layoutMicro + 2 schemas (21 total) + serializeMicroSvg; browser createMicroChart (Pixi lobes/Canvas2D, zoom/pan, centerOnFeature, export). | C:Auto subject interval & multi-seq warn; arrow->rect fallback; 0px twisted WebGL; global-free ESM. | F:packages/{core,browser}/, scripts/, tests/ | V:typecheck/schema/demo/packed/format, 426 Vitest, 34 PW @a6754ac #53 | L:WebKit deps; M3-T08+.

2026-12-20T09:54Z M3-T06[WMF]: D:Deliver 1D density + brush view: core layoutDensity + 2 schemas (19 total) + serializeDensitySvg; browser createDensityChart (Pixi/Canvas2D, pointer/kbd brush, export). | C:Half-open bins, no double-count; <100/0 counts render; brush survives resize/context-loss; global-free ESM. | F:packages/{core,browser}/, scripts/, tests/ | V:typecheck/schema/demo/packed/format, 409 Vitest, 30 PW @2db80ab #52 | L:WebKit deps; M3-T07+.

2026-12-20T09:31Z M3-T05[WMF]: D:Deliver host-neutral core SVG primitives + serialize{Parallel,Circular}Svg and browser exportSvg/exportPng (offscreen Canvas 2D) + downloadBlob. | C:Strict XML/zero foreignObject; non-blank PNG under Pixi WebGL & Canvas 2D; ok:false on disposed/suspended; global-free ESM. | F:packages/{core,browser}/, scripts/, tests/ | V:typecheck/schema/demo/packed/format, 395 Vitest, 26 PW @c2e7f34 #51 | L:Local WebKit deps; M3-T06+.

2026-12-20T09:08Z M3-T04[WMF]: D:Deliver circular macro synteny: core layoutCircular + 2 schemas (17 total) + analytical lobe decomposition/picking, and browser createCircularChart on generalized supervisor/viewport/tooltip. | C:0px reverse-chord oracle; global-free ESM; zero Pixi .d.ts; parallel parity. | F:packages/{core,browser}/, scripts/, tests/ | V:typecheck/schema/demo/packed/format, 380 Vitest, 22 PW @4f5fbfa #50 | L:Local WebKit deps; M3-T05+.

2026-12-20T08:35Z M3-T01[WRF]: D:Capture M3 ShinySyn R/browser evidence (circular, density+brush, micro+center, dotplot) & seal additive manifest + 7-divergence ledger. | C:T03 compact/full unchanged; type-strict R-vs-browser/untapped parity; 49 assertions. | F:fixtures/reference/m3/, tools/reference/, tests/fixtures/reference-m3.test.ts | V:typecheck/schema/fixtures(5)/format, 366 Vitest, 47 Pixi @8b7e305 #47 | L:M3-T04..T08.

2026-12-20T08:20Z M3-T02[WBF]: D:Parameterize RendererAdapter & backend-supervisor over generic geometry/frame-state, extract reusable viewport-host.ts, and harden tooltip key serialization. | C:Zero createParallelChart change; global-free ESM; zero Pixi .d.ts; textContent-only. | F:packages/browser/{src,tests} | V:typecheck/schema/demo/packed/format, 361 Vitest, 18 PW @05849b9 #48 | L:Local WebKit deps; M3-T04+.

2026-12-20T08:15Z M3-T03[WCF]: D:Add opt-in reduceOneBestHit & 2 schemas (15 total) for per-query best-hit pair reduction (direction/sourceId/missingScore/ties). | C:0.1.0 unchanged; TypeError on forged handle; frozen canonical order; ES2022/skipLibCheck:false. | F:packages/core/, scripts/{check-packed.mjs,core-consumer,packed-consumers}, tests/schema-cli.test.ts | V:typecheck/schema/packed-core, 353 Vitest @ceb18f6 #49 | L:M3-T07.
