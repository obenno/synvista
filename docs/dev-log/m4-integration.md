# SynVista development log — M4 integration & pre-M4 seams

## META

Rotated from root `DEVELOPMENT.md` to keep it under 150 lines. Search selectively with `rg`.

## LOG

2026-12-23T01:24Z M4-T07[AQG]: D:Record maintainer approval of M4 #60 and #61–#67 on dev after PR #68; archive M3 log. | C:0 sealed diffs; schema 0.1.0. | F:docs/verification/m4-verification.md, docs/architecture.md, docs/dev-log/m3-integration.md, README.md, tests/README.md | V:CI 51212374615, 621 Vitest, 69 browser per Node, 6 live Shiny, 278 R, 6 hashes match, 18 externals local @7fe53fe #67 | L:M5 platform and publication gates remain.

2026-12-22T15:09Z PR68-COLUMNAR-CI[RQG]: D:Allow 30 s for the 100k-pair test after CI 51086872385 hit the 5 s timeout on both Node jobs. | C:Keep the 10 s preparation limit, all count checks and other test timeouts unchanged. | F:packages/shiny/tests/columnar.test.ts | V:7/7 focused tests, 2.48 s stress case locally, typecheck:tests #68 | L:Verify on hosted Node 22.12.0 and 24.

2026-12-22T11:46Z PR68-REVIEW-5-B2[RMB]: D:Derive omitted/NULL R revisions via digest SHA-256 of the normalized columnar envelope before adding revision so reactive updates commit. | C:Explicit revisions and canonical JSON preserved; browser rejects conflicts. | F:r/, tests/{r,shiny-e2e}/ | V:278 R, R check OK, 621 Vitest, 4 live Shiny Cr+FF #68 | L:100k pairs + 200k features: 153 ms median added across 9 local paired builds.

2026-12-22T08:21Z PR68-REVIEW-5-SHINY[RMB]: D:Validate links before mutation and keep the chart until a replacement succeeds. Preserve explicit micro subject regions and route update events to the accepted output ID. Test R proxy dispatch and the README block. | C:Rejected updates leave chart, links and sizing intact. | F:packages/shiny/, r/, tests/r/ | V:621 Vitest, 267 R, R check OK, packed 6/6, live Shiny Cr+FF #68 | L:M4-T07 #67.

2026-12-22T08:17Z PR68-REVIEW-5-MCP[RMB]: D:Check cache entry identity after each input rehash to prevent eviction races; track all conversion inputs to invalidate stale references. Return capped inline SVG when writes are disabled. | C:Conversion writes still require permission; requested writes on enabled servers report errors. | F:packages/mcp/ | V:Concurrent eviction and input tests; stdio SVG parity + changed sizes #68 | L:M4-T07 #67.

2026-12-22T08:17Z PR68-REVIEW-5-CLI[RMB]: D:Include normalized sources in automatic revisions so metadata changes reach charts; support one UTF-8 stdin source in convert. | C:Explicit revisions preserved; multiple stdin paths exit 2. | F:packages/{mcscan,cli}/ | V:Six stdin roles, source metadata, 5→3 dotplot points with one-best-hit, CLI→MCP SVG parity #68 | L:M4-T07 #67.

2026-12-22T07:59Z PR68-REVIEW-5-B2[XMD]: D:Leave the R builder's documented revision default at "1" pending a maintainer decision. | C:Changing content while reusing (datasetId, revision) triggers revision-fingerprint-mismatch and preserves the prior chart. | F:r/R/dataset.R, packages/browser/src/semantic-engine.ts | V:R → Chromium: changed sequence length rejected at "1", accepted at "2" @bb9f95a #68 | L:Decide whether to derive omitted revisions.

2026-12-22T07:32Z PR68-REVIEW-4[RMB]: D:Fix PR #68 review4 (B1-B2,S4): serialize empty R list() options & provenance transforms as {} not []; enforce allowRoots & ancestor containment on mcscan/node realpath errors (no outside-root oracle); add R alias/UTF-8/proxy-overload tests. | C:0 sealed diffs; 0 pixi .d.ts leaks. | F:packages/mcscan/, r/, DEVELOPMENT.md | V:601 Vitest, 267 R/0E0W0N, packed 6/6 #68 | L:M4-T07 #67.

2026-12-22T07:06Z PR68-REVIEW-3[RMB]: D:Fix PR #68 review3 (B1-B2): add O_NONBLOCK, post-fstat truncate(0), & ENXIO->invalid-path in MCP overwrite; re-derive auto-derived micro queryRegion on same-view dataset updates while preserving explicit regions atomically, resync R bundle. | C:0 sealed diffs; 0 pixi .d.ts leaks. | F:packages/{mcp,shiny}/, r/, DEVELOPMENT.md | V:600 Vitest, 196 R, packed 6/6, 3 Shiny E2E #68 | L:M4-T07 #67.

2026-12-22T06:31Z PR68-REVIEW-2[RMB]: D:Fix PR #68 review2 (B1-B4,S1-S2): preserve owned links on cross-view proxy update, close outside-root ENOTDIR/ELOOP/EACCES oracle, guard concurrent pendingDataset, add O_NONBLOCK fd reads, fix R TOJSON_ARGS test, sync STATE branch. | C:0 sealed diffs; 0 pixi .d.ts leaks. | F:packages/{shiny,mcp,mcscan}/, r/, DEVELOPMENT.md | V:598 Vitest, 196 R/0E0W0N, packed 6/6, Shiny E2E Cr+FF #68 | L:M4-T07 #67.

2026-12-22T06:06Z PR68-REVIEW[RMB]: D:Fix PR #68 review (B1-B6,S1-S2,S4,P1): jQuery shiny:unbound, live link getter r2->r3, O_NOFOLLOW bounded fd reads, clear NULL links, sourceId explicitMappings, widget$x TOJSON_ARGS, CI R contract gate, single-pass MCP prepare, R launcher check, compact parity. | C:0 sealed diffs. | F:.github/workflows/ci.yml, packages/{mcp,mcscan,shiny}/, r/, tests/ | V:593 Vitest, 194 R/0E0W0N, packed 6/6, Shiny E2E Cr+FF #68 | L:M4-T07 #67.

2026-12-22T05:19Z M4-REVIEW[RMB]: D:Fix M4 review (HV-01..15,SM-04,MF-1..2,MN-1..7): MCP write oracle/O_NOFOLLOW/diags/dims/hint, Shiny list-cells/payload/async-fencing/UTF8-SVG/unbound/bundle-tsc, mcscan symlink/rev/surrogate, CLI flags, sync race, R named-lists. | C:0 races/leaks; 0.1.0 & sealed files intact. | F:packages/{mcscan,cli,mcp,shiny}/, r/, scripts/, tests/r/, DEVELOPMENT.md | V:588 Vitest x2, 46 PW, 2 Shiny E2E, 190 R/0E0W0N, packed 6/6 #60 | L:M4-T07 #67.

2026-12-22T04:51Z M4-T06[WMF]: D:Add live Shiny PW E2E (5 views, 8 proxy, 5 inputs, links, SVG/PNG), 6-pkg packed consumers, Node 22.12/24 + R CI, and M4 docs. | C:0 pixi .d.ts leaks; skipLibCheck:false core+mcscan; root pixi sealed. | F:tests/shiny-e2e/, scripts/, .github/workflows/ci.yml, README.md, docs/architecture.md | V:packed 6/6, 54f Vitest, 46 PW, 2 Shiny E2E, R check 0E0W0N @a8a6acf #66 | L:M4 review & M4-T07 #67.

2026-12-22T04:32Z M4-T05[WMF]: D:Deliver r/ synvista R htmlwidgets package (20 exports, synvista_dataset/read_synvista_json, 5 widgets, synvistaProxy actions, linking, r/pixi.toml) and bundle sync script. | C:Zero legacy ShinySyn wire IDs; root pixi untouched; bundle byte-matched by shiny:sync:check. | F:r/, scripts/sync-shiny-assets.mjs, tests/r/ | V:R testthat 183/183, R CMD check 0E0W0N, Vitest R contract @75e8a28 #65 | L:M4-T06 #66.

2026-12-22T04:28Z M4-T03[WMF]: D:Deliver @synvista/mcp stdio server (synvista-mcp) & createSynvistaMcpServer() with 10 schema/annotation tools, LRU cache + disk invalidation, gated writes, and inline SVG cap. | C:Zero stdout noise; zod scoped to mcp; realpath containment; pure vector SVG only. | F:packages/mcp/ | V:typecheck/build, Vitest in-memory + stdio + security @96382ba #63 | L:M4-T06 #66.

2026-12-22T04:26Z M4-T02[WMF]: D:Deliver zero-parser-dep @synvista/cli (synvista bin) for convert, validate, summarize, blocks, lookup, select, reduce, and 5-view pure-SVG render with stdin - & --out receipts. | C:Deterministic exits 0/1/2; structured stderr JSON; zero foreignObject/DOM. | F:packages/cli/ | V:typecheck/build, Vitest CLI subprocess suite @d4642f6 #62 | L:M4-T06 #66.

2026-12-22T04:14Z M4-T04[WMF]: D:Record ADR 0008 and deliver @synvista/shiny (synvista-columnar/1 + 100k stress, 5-view controller, Shiny inputs/proxy, linking, ESM + Vite IIFE bundle). | C:0 pixi .d.ts leaks; global-free ESM; invalid updates keep state. | F:docs/adr/0008-standard-shiny-htmlwidgets-protocol.md, packages/shiny/ | V:typecheck/build, Vitest columnar/widget/linking/bundle @98f06a1 #64 | L:M4-T05 #65.

2026-12-22T04:10Z M4-T01[WMF]: D:Deliver host-neutral @synvista/mcscan (BED/anchors/chrom.sizes/.fai parsers, convertMcscan with BigInt orientation & shared-pairs lifted mapping) and @synvista/mcscan/node loader. | C:ES2022/types:[]/skipLibCheck:false root; T05 canonical fixtures byte-unchanged. | F:packages/mcscan/ | V:typecheck/build, Vitest parsers/convert/node @fe22578 #61 | L:M4-T02/T03.

2026-12-20T06:20Z SHINYSYN-STYLE[WBF]: D:Add ShinySyn track/highlight style options (SHINYSYN_CHART_STYLE, tracks on top, single-pass translucent hoverFill/selectedFill, bold sans labels) and reusable humanized DOM hover tooltip module (tooltip.ts); apply in demo. | C:Defaults unchanged; XSS-safe textContent tooltip; 5 exports. | F:packages/browser/, demo/src/main.ts, scripts/packed-consumers/ | V:typecheck/schema/demo/packed, 341 Vitest, 18 PW, 72 bench on base @a0d27ea | L:Local WebKit deps.

2026-12-20T03:07Z BROWSER-METADATA-WIRE[WBF]: D:Wire browser/demo to SequenceSummary.label and listBlocks; drop raw label sniffing, 1000x400 suspended probe, per-option selectBlock loop, and demo buildSequenceLabels. | C:PreparedDataset preserves labels; caller overrides win; zero API change. | F:packages/browser/{src,tests}, demo/src/main.ts | V:typecheck/schema/demo/packed, 338 Vitest, 18 PW, 72 bench on base @0159db9 | L:Local WebKit deps.

2026-12-20T02:18Z FIXTURE-STORE[WTF]: D:Deepen scripts/fixtures/files.mjs into verified store across all callers; guard recording mode pin, evict failed reads, and reject targeted verifyRemaining. | C:Fatal UTF-8; check.mjs/T03 pins intact. | F:scripts/fixtures/{files,check}.mjs, tools/{fixtures,reference}/, tests/fixtures/check.test.ts | V:typecheck, 334 Vitest, fixtures:check 4/4, check-recorded 36/36 @a7f79c9 | L:-

2026-12-18T02:57Z CORE-METADATA-SEAM[WCF]: D:Add optional SequenceSummary.label (omitted when absent) and O(1) listBlocks(handle) -> readonly ReadonlyBlock[]. | C:Additive 0.1.0 (13 schemas); frozen canonical order; TypeError on forged handle; experiments untouched. | F:packages/core/, scripts/{core-consumer,packed-consumers/node-both}, README.md | V:typecheck/schema/packed 3/3, 334 Vitest @2737483 | L:Wire browser/demo after convergence.

2026-12-14T22:41Z CORE-INGRESS-DAG[WCF]: D:Break 6 core import cycles via zero-import results.ts, deep ingress.ts, handle-owning prepare.ts; split datasetDiagnostic from diagnostic. | C:0 cycles; detach-before-structure; visibleBlockIds omits record. | F:packages/core/{src,tests/layout.test.ts}, scripts/measure-core-operations.mjs | V:typecheck/schema/packed, 332 Vitest, 0 cycles @b2d7a78 | L:-

2026-12-14T22:36Z CORE-INDEX-SEAM[WCF]: D:Encapsulate typed interval/CSR arrays, summary, and queries in prepared-index.ts (separate query closure scope); delete operation-indexes.ts & summary.ts. | C:ADR 0006 typed backing & low-RSS retention; zero array/tupleKey leaks. | F:packages/core/src/, scripts/{measure-core-operations.mjs,core-consumer,packed-consumers} | V:typecheck/schema/pack/packed, 332 Vitest @ce698fa | L:-

2026-12-14T15:49Z BROWSER-DEEPEN[WBF]: D:Split chart.ts (1371->56L) & validation.ts into semantic-engine.ts, backend-supervisor.ts, and viewport dom.ts (O(1) sync fast-path); share COLOR_KEYS & sameSurfaceMetrics. | C:Two-axis lifecycle; post-await render/prepare fencing; zero API or Pixi .d.ts leaks. | F:packages/browser/src/ | V:typecheck/demo/packed, 332 Vitest, 18 PW, 72 bench @4a065c9 | L:Local WebKit deps.

2026-12-10T15:31Z HOOK-COLLAPSE[WBF]: D:Delete InternalChartTestHooks, move prepare?() onto RendererAdapter, narrow createParallelChartInternal to InternalChartAdapters, inject loadPixi into createPixiWebGLAdapter. | C:Tests hit real tryInitAdapter/statuschange seams; zero vi.doMock/global document patching. | F:packages/browser/{src,tests}, tests/browser/ | V:typecheck/demo/packed, 332 Vitest, 18 PW @c5130f1 | L:Local WebKit deps.

2026-12-10T15:09Z RENDER-SEAM[WBF]: D:Narrow RendererAdapter to raster-only, delete backends/shared.ts, move track-label overlays into dom.ts (canvasSlot) and sync RibbonHitIndex into geometry-math.ts. | C:Sync picking; overlays clear on suspended/render-error; zero public API change. | F:packages/browser/{src,tests}, docs/architecture.md | V:typecheck/demo/packed, 332 Vitest, 18 PW @43233e9 | L:Local WebKit deps.
