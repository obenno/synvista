# Alpha fixture infrastructure and reference capture (T01–T03)

## META

Use the [root tag and field dictionary](../../DEVELOPMENT.md#meta).

## LOG

2026-11-10 T03-INTEGRATE[ARG]: D:Accept reviewed capture with retained hooks, source notices and expectations unchanged. | C:Explicit retrieval creates ignored independent copies; original store stays intact. Parent readback covered 18 external artifacts and 28 store files; local preservation grants no redistribution rights. | F:fixtures/reference/, tools/reference/ | V:61 root/16 locked tests; 36 compact + 21 full assertions @92e4e17 #9 | L:Merge-head CI and hosting separate.

2026-11-10 T03-HOOKS[ARB]: D:Staging previously copied today's hooks beside historical instrumentation. | C:Require all eight hook hashes before fixture/store writes; old capture with changed hooks fails. Whitespace exceptions only for hashed verbatim upstream/session evidence. | F:tools/reference/record-fixtures.py, .gitattributes | V:public CLI rejects changed browser hook @c19b5f9 #9 | L:Never refresh expectations via staging.

2026-11-10 T03-REPEAT[ARB]: D:Equal browser projections can hide changed full R state. | C:Require complete R results for app captures and compare exact serialized types and row order; true is not 1. Recorded/fresh checkers reject empty or noncomparing assertions. | F:tools/reference/{capture.py,check-recorded.mjs}, tests/fixtures/reference.test.ts | V:unchanged expectations, repeat captures @c19b5f9 #9 | L:-

2026-11-10 T03-LEGACY[ARD]: D:Record what the reference actually did before correcting it. | C:72 ribbons (44 forward/28 reverse); native clicks send ascending bounds without orientation. Block 22 has 585/704 features: filter off 1,384 paired rows incl. 41 group-23, on 540 incl. 6. Preserve numeric coercion of L-suffixed tokens and first-source tie outcomes separately from raw tokens. | F:docs/research/reference-capture-2026-11-10.md | V:served JS + pinned R @2030261 #9 | L:T05 owns conversion.

2026-11-10 T03-WITNESSES[ARG]: D:Reconcile source rows with actual R joins rather than treating group labels as proof. | C:37,891 unique pairs, 705 score differences, two seed-only pairs; all 140 mappings supported by shared pairs; 406 out-of-span members in 98 groups. Keep nulls/order/types/errors; unequal 296/586 spans both draw at 740 legacy units. | F:tools/reference/reconcile.py, fixtures/reference/ | V:independent audit @c19b5f9 #9 | L:Block-only/different-annotation self need synthetic cases.

2026-11-10 T03-CAPTURE[ARF]: D:Drive original R app and served minified JS to separate actual parity evidence from reconstruction. | C:Upload four original files, select 7/381 choices in server order, click real ribbons. Tapped and untapped sessions must match. Label 13 compact R cases and served-handler replay separately from full app round trips; keep raw frames apart from semantic projection. | F:tools/reference/, fixtures/reference/ | V:two locked repeats @2030261 #9 | L:No pipeline run.

2026-11-10 T01-WEBKIT[WTG]: D:Diagnose the prelaunch failure separately from page or product behavior. | C:Extracted-library preload was diagnostic only. After authorized minimal install, normal Linux WebKit still lacked libavif16/gstreamer1.0-libav; earlier Ubuntu 24.04 CI passed 55 tests/all engines at 5c59232. | F:tests/README.md, playwright.config.ts | V:57 CLI cases in review merge @e03a52a #7 | L:Fresh CI still needed; engine smoke ≠ native Safari.

2026-11-10 T01-PATHS[ATB]: D:Contradictory source-path declarations and nested ignored external paths falsely passed integrity. | C:One source path per pinned revision record; reserve .external at fixture root only. Reject aliases before inspecting bytes. | F:scripts/fixtures/manifest.mjs, tests/fixtures/check.test.ts | V:two red/green public CLI regressions @8e4bf64 #7 | L:-

2026-11-10 T01-INTEGRATE[ATG]: D:Merge fixture harness and locked R environment without changing measured evidence. | C:Keep both histories and ignore rules, preserve generated Pixi lock bytes. CI exercises dev PRs/pushes with exact read-only action pins and no retry/focused/empty-test success. | F:.github/workflows/ci.yml, .prettierignore, tests/ | V:55 fixture CLI and four locked smoke tests @5c59232 #7 | L:No product or installed-consumer acceptance.

2026-11-10 T01-FIXTURE[ATF]: D:Use strict manifest v1 to distinguish synthetic, inspected and executed evidence. | C:Validate pinned provenance, distinct reviewed expectations, retrieval policy, regular files and path/link containment. Missing optional bytes = unavailable, strict mode fails; present corruption always fails. Never fetch, run commands or refresh hashes in checks. | F:scripts/fixtures/, fixtures/synthetic/integrity/, tests/fixtures/ | V:55 CLI cases @bda4715 #7 | L:No biological validation.

2026-11-10 T02-LOCK[ARF]: D:Pin Linux Pixi/R and upstream ShinySyn at 0d48d7b for reproducible reference execution independent of neighboring checkouts. | C:Verify clean source/served assets; never reset or patch. Restrict R startup and libraries to prefix. Real loopback Shiny HTTP/WebSocket font-size round trip and idle; reap process. | F:pixi.toml, pixi.lock, tools/reference/ | V:fresh locked install, four behavior tests @0c634af #8 | L:Environment smoke only; no biological capture or browser JS.
