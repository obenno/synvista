# Alpha A0 Implementation & T13 Verification Log (December 2–10, 2026)

## META

Use the [root tag and field dictionary](../../DEVELOPMENT.md#meta). In file references below, `RW/` means `experiments/rust-wasm-core/`.

## LOG

2026-12-10T14:32Z T13-SIGNOFF[AQG]: D:Sign off T13/S4/A0 internal alpha on Linux Radeon 8060S evidence (PR #44) with explicit maintainer amendment. | C:No silent waivers; Win/macOS/Safari & phys display deferred pre-release; FF ±20.56ms diag accepted per ADR 0007; dev->main separate. | F:docs/{verification/t13-alpha-verification.md,architecture.md}, README.md, DEVELOPMENT.md | V:check @e112482 #19 #5 #1 | L:Post-alpha & release.

2026-12-07T12:09Z AUDIT-SLIM[RMB]: D:Slice B (B10,S1-S3,S6-S7): unify app-shared.ts & vite.config.mjs --mode production, share oracle math & check-packed helpers, isolate t13 browser errors, drop src/index.ts. | C:Same chunks/APIs/corePrepareSha256; sealed evidence intact. | F:experiments/renderer-benchmark/, DEVELOPMENT.md | V:check/build/demo, 332 Vitest, 72 bench, 2x37-file audits, native Chrome+FF 9/9+func @a3ee358 | L:-

2026-12-07T04:01Z T13[WQG]: D:Verify prod @synvista/browser on Radeon 8060S Chrome 156/FF 161, native demo/tarball/WEBGL_lose_context, & locked R/Shiny replay. | C:9/9 0px; Chrome scored PASS (+10.78ms); FF ±20.56ms diag; T03 match. | F:docs/verification/t13-alpha-verification.md, experiments/renderer-benchmark/evidence/t13-* | V:37-file audit, native func, 37 Pixi, 18 ext, gates @18caf00 #19 | L:Safari deferred; Win/macOS/phys display open.

2026-12-07T01:36Z T10-T12-REVIEW[RMB]: D:Enforce WebGL2 pixi-webgl & real resize; clear stale insufficient-size on resume; preserve sequenceLabels; fence picks; fix clear reason; dedup options/backends; type StatusChangeReason. | C:Strict WebGL2 check; pickSeq fences leave/overlap; shared keys/options. | F:packages/browser, demo, scripts, tests, DEVELOPMENT.md | V:gates/packed, 323 Vitest, 20 PW on @0403173 #16 #17 #18 | L:T13.

2026-12-07T01:12Z T12[WMF]: D:Deliver two-chart Vite demo, packed tarball consumers, S2 correction acceptance, CI Node 22.12/24 matrix, and alpha docs. | C:Demo calls core directly; tarballs pass bare ESM, NodeNext, and skipLibCheck=false bundler+Playwright. | F:demo/, scripts/{check-packed.mjs,packed-consumers/}, tests/, .github/workflows/ci.yml, READMEs | V:gates/packed, 321 Vitest, 20 PW @0403173 #18 | L:Node 22.12 CI, T13.

2026-12-07T00:54Z T11[WBF]: D:Add atomic updates, chart-local revision registry, ordered isolated events, and accessible keyboard/focus continuity. | C:Invalid updates preserve pending work; latest selection commits; precommit aborts, post-commit recovers; frozen events. | F:packages/browser/{src,tests}, tests/browser/t11*.spec.ts, DEVELOPMENT.md | V:gates/packed-core, 304 Vitest, 16 PW @ed9e21a #17 | L:T12/T13.

2026-12-07T00:35Z T10[WBF]: D:Implement @synvista/browser createParallelChart (PixiJS 8.23.0 WebGL lobes + Canvas 2D fallback, semantic controls, suspend/resume, context-loss recovery). | C:Lazy pixi.js ESM global-free; zero Pixi types in dist/*.d.ts; selection survives resize/recovery. | F:packages/browser, tests/browser, tsconfig.tests.json, package-lock.json | V:gates/packed-core, 290 Vitest, 10 PW @a9e44fd #16 | L:T11/T12.

2026-12-06T16:11Z T09[ABD]: D:Accept PixiJS 8.23.0 WebGL with corrective lobe decomposition and native Canvas 2D fallback in ADR 0007 from sealed Radeon 8060S T08 evidence. | C:Core stays host-neutral; raw Earcut forbidden on reverse ribbons; Canvas 2D fallback on init/context-loss; research deps stay private. | F:docs/adr/0007*.md, docs/architecture.md, DEVELOPMENT.md | V:check, 277 Vitest, 66 bench, 37-file SHA-256 audit @4341c7e #15 | L:Virtual-monitor/FF ±20.97ms disclosed; unblocks T10 #16; T13 owns multi-OS/Safari.

2026-12-06T14:15Z T08-HW[WBG]: D:Add pure-Wayland Mutter wrapper, `gdctl` manifest, Firefox Gecko Profiler v36 compositor timing, and run full Radeon 8060S S4 benchmark on Chrome 156 + Firefox 161. | C:Core/browser untouched; zero experimental GPU flags; virtual-monitor Meta-0 disclosed; unrelaxed S4 oracle/budgets. | F:experiments/renderer-benchmark/{scripts,evidence/hw-radeon8060s-2026-12-06,REPORT.md}, DEVELOPMENT.md | V:66 bench, 277 Vitest, 37-file SHA-256 audit, Chrome cal PASS ±11.1ms @2adad57 #14 | L:FF cal ±20.97ms (>20ms cap); T09 #15 review.

2026-12-06T05:13Z T08[WBF]: D:Add S4 renderer benchmark (`npm run benchmark`), analytical oracle, 5 candidates (Canvas2D/ZRender/PixiJS), CDP/geckodriver runners, calibration & SHA-256 auditor. | C:Core/browser untouched; raw PixiJS 8.23 Earcut fails 6/9 reverse scenes, corrective passes 9/9 (0 px); dirty/software runs blocked. | F:experiments/renderer-benchmark, package.json, .gitignore, .prettierignore | V:63 bench, 277 Vitest, root gates, Chrome+FF diag @c5229e1 #14 | L:Desktop HW scoring; T09 #15.

2026-12-05T17:15Z T07[WCF]: D:Add pure layoutParallel (tagged M/L/C/Z, fixed c=0.45, shared ingress) and 2 layout schemas (13 total). | C:Shared scale; exact/overflow-safe sums; origin-relative spans; reverse/dashed-unknown contours; subpixel flag; insufficient-size warning. | F:packages/core, docs/architecture.md, tests/schema-cli.test.ts, scripts/core-consumer | V:277 Vitest, check/build/pack/packed-core/fixtures @21b738b #13 | L:T08/T10.

2026-12-04T16:09Z CO-33-REVIEW[RMB]: D:Fix converter shared-set/guards, backref/DAG caps, u64 Wasm bytes, RSS readback, countRegions inventory, Cargo walk/1.100 layout. | C:Canonical annotationSetId; NODE_LIMIT/backref caps; strict RSS; truthful inventory. | F:experiments/core-ownership/biological, RW/, docs/architecture.md | V:19 py, 7 cargo, 78 RW, 30 readback, 265 Vitest, root check/fixtures @6928640 #39 | L:Archived evidence unchanged.

2026-12-04T15:36Z CO-33-SYNC[AMD]: D:Merge dev (`de26919`, S1/S2/T03/T05) into `feat/co-33-integration` and reconcile ADR 0006, architecture.md, and DEVELOPMENT.md. | C:Preserve CO benchmark scope and S1/T04/T06 contract; carry hardened `tools/reference/` into #39. | F:DEVELOPMENT.md, docs/{adr/0006*.md,architecture.md} | V:Merge @6928640; root check, 265 Vitest, fixtures:check (4/4) #39 | L:Addressed by CO-33-REVIEW.

2026-12-04T15:19Z T03-EXPECT[RRB]: D:Validate staged expected.json against captured semantic results and use type-strict R-vs-browser/length checks. | C:Drifting expectations fail before publish; bool/int coercion fails capture checks. | F:tools/reference/{capture,record-fixtures,test_capture,test_record_fixtures}.py | V:37 locked Pixi tests, 265 Vitest, check/build/pack/fixtures:check @63635d0 #11 | L:-

2026-12-04T14:18Z T03-STAGING[RRB]: D:Bind staged bytes to capture identities before publication; derive witness groups from verified rows. | C:No linked destinations or post-capture screenshots; retrieval uses the selected store. | F:tools/reference/{record-fixtures.py,test_record_fixtures.py,CAPTURE.md}, fixtures/reference | V:34 locked tests; two fresh 36+21 assertion captures and isolated staging on base @0001fb5 #11 | L:Historical manifest preserved by erratum.

2026-12-04T14:11Z T05-INGRESS[RMB]: D:Preserve hash-prefixed IDs, diagnose invalid roles and avoid publishing partial external artifacts. | C:Physical rows stay in their groups; failed copies can retry without overwriting. | F:tools/{fixtures/{text,converter}.ts,reference/artifacts.py}, tests | V:265 root tests, strict 18 externals, compact and full replay on base @17de62f #11 | L:-

2026-12-04T14:08Z T05-CLICK[RRB]: D:Counts alone cannot verify cross-group selection. | C:Match each click's physical lifted rows, raw scores and endpoints; compare unranked pair IDs to region minus declared. | F:tools/fixtures/{full-audit.mjs,group23-click.ts}, tests/fixtures/group23-click.test.ts | V:8 offline tests, test typecheck, private full replay byte-identical audit on base @17de62f #11 | L:Pinned sample only.

2026-12-04T14:07Z T03-CHECK[RRB]: D:Reject missing suite expectations and boolean/number drift in both controls. | C:Check manifest-declared compact results and all expected artifacts. | F:tools/reference/{capture.py,check-recorded.mjs,test_capture.py,CAPTURE.md}, tests/fixtures/reference.test.ts | V:13 locked capture tests incl. full app; 4 Vitest; 36 recorded assertions on base @17de62f #9 | L:Historical hooks unchanged; new staging needs matching capture.

2026-12-04T14:05Z S1-MAPPING[RCB]: D:Reject citation-free explicit mappings with whitespace-only justification. | C:Preserve documented manual links and original description text. | F:packages/core/{src/semantics.ts,tests/semantics.test.ts,README.md} | V:150 core tests on base @17de62f #2 | L:Converter owns evidence inference.

2026-12-03T15:51Z T05-REVIEW[RRB]: D:Pin T03 manifests and verify exact inputs and file identities. | C:Row-backed group links; no unanimous-evidence override; explicit block-only account. | F:tools/fixtures, scripts/fixtures, fixtures/canonical, tests/fixtures | V:253 tests; root gates, 18 externals, compact/full repeat bytes, Node 22.12.0 @45353aa #11 | L:No new capture.

2026-12-03T13:42Z T05[WRF]: D:Regenerate canonical fixtures from hashed T03 and synthetic inputs. | C:Seed bounds, scoped mappings, exact rank sign, raw rows, explicit cutoff. | F:tools/fixtures, fixtures/canonical, tests/fixtures | V:244 tests; check/build/pack, 18 externals verified; compact/full reruns byte-identical, 72/140 blocks, 406 non-contained (402 outside); base @666f99e #11 | L:No general importer; layout uses these fixtures later.

2026-12-03T11:33Z S2-T03[ARD]: D:Merge accepted T03 into S1 and archive its history. | C:Keep S1 contracts and recorded T03 artifacts intact. | F:fixtures/reference, tools/reference, docs/dev-log/archive-2026-11-t03.md | V:Merged tree: npm ci, root check/build, 227 tests, diff check #9 | L:18 externals not retrieved; no fresh R/browser capture; T05 owns conversion.

2026-12-03T11:06Z S1-REVIEW[RMB]: D:Align JSON ingress and public types; fail on schema inventory drift. | C:Plain cross-realm records, omission, readonly results, role sets, split mapping evidence. | F:packages/core, scripts/core-consumer, tests/schema-cli.test.ts | V:223 tests, root gates, strict tarball, packed Chromium/Firefox, Node floor, frozen replay @3c7e85d #2 | L:T05 owns inference; no benchmark rerun.

2026-12-03T07:58Z T06[WCF]: D:Port typed interval, adjacency and evidence indexes. | C:Direct summaries; safe offsets; globally ordered immutable block/region results. | F:core src/schemas/tests, scripts/core-consumer, docs/research/core-operations-timing.md | V:205 tests, strict tarball, 196 oracle cases, frozen replay @ea7b08c #12 | L:Local timing only; layout T07; revision registry T11. | P:ce43993

2026-12-03T06:59Z T04[WCF]: D:Port dense row validation/preparation from frozen TS without benchmark caps. | C:Own frozen rows; retain private reference maps; hash canonical JSON as UTF-8 SHA-256. | F:packages/core/{src,tests}, docs/adr/0006*.md | V:194 tests; two snapshot/digest and 16 frozen replay checks @813d193 #10 | L:T06 operations; T11 revision conflicts. | P:ce43993

2026-12-03T06:59Z T04-SCHEMA[WTG]: D:Generate plain TS and Draft 2020-12 assets to isolate Zod authoring. | C:One shape source; compiler proves inference; read-only check rejects hidden drift. | F:packages/core/{src/schema,scripts,schemas}, scripts/core-consumer, CI | V:root check/build/schema/pack and strict tarball/host-free runtime @813d193 #10 | L:T12 consumer matrix pending.

2026-12-02T16:48Z CO-C-CHROME-AUDIT[AQB]: D:Reject resealed evidence with missing or malformed receipts or a changed trace. | C:Match exact output identities; check each geometry receipt without requiring identical digests. | F:RW/{scripts/chrome-brief-{plan,readback}.mjs,test/chrome-brief.test.mjs} | V:10 review harness tests passed; all 30 archived lanes @69402c8 still reproduce the tables #33 | L:Original plan and raw bytes unchanged.

2026-12-02T16:48Z CO-C-CHROME-REPLAY[AQB]: D:Pin the #35 replay source and benchmark ancestry. | C:Check destinations early; bound whole lanes and verify disposal codes after measurement. | F:RW/CHROME-{QUALIFICATION,BENCHMARK}.md, RW/scripts/chrome-brief{,-browser,-page,-verify}.mjs | V:Qualification replay @8380026; reviewed balanced200 smoke 4/4; stalled preflight logged failure and cleaned up #33 | L:Only the smoke used the revised runner.

2026-12-02T15:25Z CO-C-CHROME[AQG]: D:TS completes the tested session faster than Rust/Wasm; no measured action payback. | C:Ten paired latency blocks; five separate RSS pairs. Keep raw lanes and plan for readback. | F:RW/{CHROME-BENCHMARK.md,evidence/} | V:30 Chrome lanes verified and medians independently recomputed @69402c8 #36 | L:Single workload and host; sampled RSS is not retained/peak ownership.

2026-12-02T15:17Z CO-C-CHROME-RUNNER[AQF]: D:Compare installed core costs in one Chrome/Linux trace. | C:Five fixed seeds in both orders; check actual timed DTOs after release; RSS in fresh separate processes. | F:RW/{scripts/chrome-brief*,test/chrome-brief.test.mjs} | V:5 committed harness regressions @69402c8; precommit balanced200 Chrome smoke on worktree based on bb777cf #36 | L:-

2026-12-02T14:37Z CO-B-CHROME[AQG]: D:Qualify exact Chrome packages before #36. | C:Reuse frozen TS; qualify replacement Wasm against unchanged independent literals and supplemental row cases. | F:RW/CHROME-QUALIFICATION.md | V:11 literal groups and 240 region oracle requests per candidate, installed Chrome 156 @b4fc471 #35 | L:No latency, memory, or full-matrix acceptance.

2026-12-02T14:32Z CO-B-REGION[AWB]: D:Restore canonical order when observations from multiple pairs interleave. | C:Sort selected observation ordinals in Rust; count-only path skips observation ordering. | F:RW/{rust/lib.rs,test/operations.test.mjs} | V:Frozen artifact failed F witness; replacement passes @b4fc471 #35 | L:Older Rust packages cannot substitute for #36.

2026-12-02T07:06Z LOG-ROTATE[ATD]: D:Keep current qualification decisions at root so agents need not load 2,721 lines of history. | C:Preserve the original bytes and the evidence status of every run; rotate closed periods separately. | F:DEVELOPMENT.md, AGENTS.md, docs/dev-log/ | V:archive compared with HEAD:DEVELOPMENT.md @ce43993 | L:-
