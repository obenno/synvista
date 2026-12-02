# SynVista development log

## META

`YYYY-MM-DDTHH:MMZ <ID>[<Status><Area><Kind>]: D:<decision+why> | C:<invariants/contracts> | F:<files> | V:<validation @short-sha #issue> | L:<limits/next> [| P:<port>]`

- ID: ticket or searchable decision name. Status: A=Accepted, W=WIP, R=Remediation, X=Superseded. Kind: F=Feat, D=Decision, B=Fix, G=Gate.
- Area: C=canonical core, B=browser/rendering, R=reference capture, T=tooling/fixtures, S=storage/TypeScript experiment, W=Rust/Wasm experiment, Q=qualification/evidence, M=Multi.
- D records what changed and why; C what must stay true; F the affected files; V the check/result and known commit/issue; L remaining limits or next gate; optional P the port target. Use `-` for an empty field.
- In root LOG file references, `RW/` means `experiments/rust-wasm-core/`.
- Update STATE and prepend LOG entries in the same change. One line per distinct decision or non-obvious fix (2–4 lines for a complex ticket); target ≤450 characters, maximum 600. Mark superseded entries X.
- New timestamps are UTC to the minute; keep date-only history when no decision time was recorded. Use 7-character Git SHAs. Keep raw SHA-256 inventories and temporary evidence paths out of entries.
- Rotate closed milestones to `docs/dev-log/` before this file reaches 150 lines; leave a pointer in STATE. Search archives by ID, issue or invariant with `rg`.

## STATE

- Integration: `feat/co-33-integration`; CO-A (#34) and CO-D (#38) closed. ADR 0006 selects `TS-row-optimized` for v1. CO-B qualifies a matching private Rust/Wasm implementation; production ownership migration remains gated.
- Chrome/Linux: CO-B's [#36 prerequisite](experiments/rust-wasm-core/CHROME-QUALIFICATION.md) passed on packed `TS-row-optimized` and the replacement Rust/Wasm build (`b4fc471`). Region results preserve canonical observation order across pairs. The pass is limited to the recorded Chrome host and synthetic corpus.
- CO-C Chrome/Linux: the [brief comparison](experiments/rust-wasm-core/CHROME-BENCHMARK.md) found lower `balanced100k` startup, action, and full-session times for TS in all ten pairs; separately sampled browser-tree RSS also favored TS at the prepared checkpoint. Readback requires the fixed all-outputs-held trace and exact/geometry receipts. The reviewed runner pins the #35 merge; recorded measurements still bind `69402c8`. Scope is one workload and host; no production migration.
- Product: `packages/core` and `packages/browser` are private ESM scaffolds at `0.0.0`. Implement the selected design in core; do not depend on either experiment. Core is host-neutral; browser owns rendering and picking. Renderer selection awaits its own benchmark.
- Data: experimental `SyntenyDataset.schemaVersion` = `0.1.0`, JSON Schema draft 2020-12 (`experiments/rust-wasm-core/contract/authority.json`). Use zero-based half-open coordinates; dataset revision is separate from schema and package version. Invalid updates preserve valid state. Fixture and alpha planning manifests each use `manifestVersion: 1`.
- Storage: `synvista-persisted-validator/1` and `synvista-persisted-index/2` (`experiments/core-ownership/adapters/persisted-contract.mjs`). Certified persisted input is a separate experimental lane; full snapshots/results cost at least their output size.
- Evidence: `co-b-qualification/v2`, `co-b-scale-qualification/v2`, `co-b-rust-build-provenance/v1`, `co-c-typescript-comparator/v1`, `co-c-freeze-b/v4`; authorities: `experiments/rust-wasm-core/scripts/{qualification-contract,freeze-contract}.mjs`.
- Tooling: `.nvmrc` selects Node 24 (engine floor 22.12.0); `package.json` pins npm 11.17.0, TypeScript 7.0.2, Prettier 3.9.10, Vite 8.3.7, Vitest 5.1.0, Playwright 1.65.0, Zod 4.6.7. `pixi.toml`/`pixi.lock`: linux-64, Pixi 0.77.1, R 4.4.3, Shiny 1.14.0, Python 3.12.16. Private Rust crate: edition 2024, dependencies in `Cargo.lock`.
- Full-matrix open: the replacement Rust/Wasm build has no refreshed whole-host/scale evidence. Native Safari memory, representative inputs, and controlled measurement policy are outside the Chrome brief. No admitted Freeze B or language recommendation.
- Test limits: Linux WebKit startup was blocked by `libavif16` and `gstreamer1.0-libav`; engine smoke cannot qualify native Safari. The routine root fixture check last reported 18 unavailable external artifacts and zero errors; unavailable does not mean verified.
- History: [alpha contracts and bootstrap](docs/dev-log/alpha-foundation.md) · [T01–T03 fixtures and reference capture](docs/dev-log/alpha-evidence.md) · [CO-A qualification and CO-D decision](docs/dev-log/co-a-co-d.md) · [untouched pre-AOCI original](docs/dev-log/archive-2026-12-pre-aoci.md).

## LOG

2026-12-02T16:48Z CO-C-CHROME-AUDIT[AQB]: D:Reject resealed evidence with missing or malformed receipts or a changed trace. | C:Match exact output identities; check each geometry receipt without requiring identical digests. | F:RW/{scripts/chrome-brief-{plan,readback}.mjs,test/chrome-brief.test.mjs} | V:10 review harness tests passed; all 30 archived lanes @69402c8 still reproduce the tables #33 | L:Original plan and raw bytes unchanged.

2026-12-02T16:48Z CO-C-CHROME-REPLAY[AQB]: D:Pin the #35 replay source and benchmark ancestry. | C:Check destinations early; bound whole lanes and verify disposal codes after measurement. | F:RW/CHROME-{QUALIFICATION,BENCHMARK}.md, RW/scripts/chrome-brief{,-browser,-page,-verify}.mjs | V:Qualification replay @8380026; reviewed balanced200 smoke 4/4; stalled preflight logged failure and cleaned up #33 | L:Only the smoke used the revised runner.

2026-12-02T15:25Z CO-C-CHROME[AQG]: D:TS completes the tested session faster than Rust/Wasm; no measured action payback. | C:Ten paired latency blocks; five separate RSS pairs. Keep raw lanes and plan for readback. | F:RW/{CHROME-BENCHMARK.md,evidence/} | V:30 Chrome lanes verified and medians independently recomputed @69402c8 #36 | L:Single workload and host; sampled RSS is not retained/peak ownership.

2026-12-02T15:17Z CO-C-CHROME-RUNNER[AQF]: D:Compare installed core costs in one Chrome/Linux trace. | C:Five fixed seeds in both orders; check actual timed DTOs after release; RSS in fresh separate processes. | F:RW/{scripts/chrome-brief*,test/chrome-brief.test.mjs} | V:5 committed harness regressions @69402c8; precommit balanced200 Chrome smoke on worktree based on bb777cf #36 | L:-

2026-12-02T14:37Z CO-B-CHROME[AQG]: D:Qualify exact Chrome packages before #36. | C:Reuse frozen TS; qualify replacement Wasm against unchanged independent literals and supplemental row cases. | F:RW/CHROME-QUALIFICATION.md | V:11 literal groups and 240 region oracle requests per candidate, installed Chrome 156 @b4fc471 #35 | L:No latency, memory, or full-matrix acceptance.

2026-12-02T14:32Z CO-B-REGION[AWB]: D:Restore canonical order when observations from multiple pairs interleave. | C:Sort selected observation ordinals in Rust; count-only path skips observation ordering. | F:RW/{rust/lib.rs,test/operations.test.mjs} | V:Frozen artifact failed F witness; replacement passes @b4fc471 #35 | L:Older Rust packages cannot substitute for #36.

2026-12-02T07:06Z LOG-ROTATE[ATD]: D:Keep current qualification decisions at root so agents need not load 2,721 lines of history. | C:Preserve the original bytes and the evidence status of every run; rotate closed periods separately. | F:DEVELOPMENT.md, AGENTS.md, docs/dev-log/ | V:archive compared with HEAD:DEVELOPMENT.md @ce43993 | L:-

2026-11-26 CO-B-CLEAN[XQG]: D:The ledger edit superseded receipts bound to clean ddf604d. | C:Installed hosts, TS comparator, exact 200k diagnostic and all 150 cells passed on that tree. November 25 partial runs and prior Freeze B are preparation evidence. | F:DEVELOPMENT.md, RW/QUALIFICATION.md | V:clean-run boundary @ce43993 | L:Rerun from one unchanged clean commit; independently audit every cell and cross-receipt identity.

2026-11-26 CO-C-FREEZE[WQG]: D:Require independent evidence before comparing languages. | C:Freeze B rechecks receipts, committed/installed artifacts, HEAD and clean status. Bind host/memory inventories and digests, evidenceHeavy10k floors and approval of the exact representative dataset/report/manifest. | F:RW/scripts/{freeze-b,freeze-contract}.mjs | V:evidence-contract tests 26/26 @ddf604d | L:External gates in STATE.

2026-11-26 CO-B-DIAGNOSTIC[AQG]: D:Reproduce the full 200k evidence-heavy seed-11 ten-revision workload. | C:Ten caller copies, ≤5 unique revision owners, ≤7 aggregate retained copies, zero persistent JS mirrors, full logical disposal. process.memoryUsage is telemetry. | F:RW/scripts/qualify-scale.mjs | V:clean diagnostic passed @ddf604d | L:Standalone success proves neither peak memory nor Wasm32 infeasibility.

2026-11-26 CO-B-CAPACITY[AWB]: D:Distinguish Wasm exhaustion from a generic trap or timeout. | C:Require read-and-clear failed allocation size or host memory.grow failure; preserve spawnSync ETIMEDOUT. Bind source, build, runtime, artifacts and unshortened reproduction. | F:RW/{rust/lib.rs,src/index.ts,scripts/qualify-scale.mjs} | V:failure controls @ddf604d | L:No native substitution, parity or migration claim.

2026-11-26 CO-B-MATRIX[AQG]: D:Freeze 150 cells to prevent easier replacements: 3 sizes × 2 profiles × 5 seeds × 5 lifecycle modes. | C:2,700,000 ms per cell; worker verifies source/build/Wasm/Node, parent rechecks bytes. Classify before verification and revise on rejection; compare canonical values, not insertion order. | F:RW/scripts/qualify-scale.mjs | V:150/150 @ddf604d | L:Timeout remains failure.

2026-11-26 CO-B-DEV[AQB]: D:Docs changed mid-cell: bind ledger, qualification docs, whole comparator tree, scale sources, commit and dirty paths. | C:Same full inventory at preflight/close; retain both porcelain status columns. Recheck before/after receipt write; remove receipt on drift. | F:RW/scripts/{freeze-development-source,qualify-scale}.mjs | V:dirty-path and receipt checks @ddf604d | L:Partial pass cannot satisfy Freeze B.

2026-11-26 CO-B-BUILD[AQG]: D:Prove the effective native link, not just tool versions. | C:Byte-match save-temps relink to Cargo output; bind resolved CRT/libraries/linker/compiler and strace dependencies before cleanup. Bind Cargo sources, config, scripts, products and dist; normalize probe paths, omit fresh cache state. | F:RW/scripts/rust-build-provenance.mjs | V:recapture after warm build, tests and Clippy @ddf604d | L:-

2026-11-26 CO-B-LOOKUP[AWB]: D:Reuse validator maps to avoid overlapping allocations. | C:Consume pair/observation maps for adjacency; retain feature/block maps. UTF-16 keys are owned; qualified features length-delimit both components. Pinned hashbrown exposes table allocation: count keys + table once; all lookup counters zero on final disposal. | F:RW/{rust/lib.rs,Cargo.toml} | V:inventory reconciliation @ddf604d | L:-

2026-11-26 CO-B-MEMORY[AWD]: D:Count unique retained nodes, UTF-16 strings, keys and container capacity apart from wire size. | C:Separate typed stores, selections, allocator requests, Wasm pages and native RSS. JS caller copies: 1 normally, 2 overlapping, 10 retained; no persistent JS row mirror. | F:RW/{rust/lib.rs,BOUNDARY.md} | V:lifecycle and inventory tests @ddf604d | L:No exclusive/peak memory claim.

2026-11-26 CO-B-TRANSACTION[AWB]: D:Stage decoded input to release raw JS input before preparation or fingerprinting. | C:Execute once; authenticate live response, bounds-check/copy/decode, release_response, then commit_staged. On trap, forgery or decode/release/commit failure discard: undo acquisitions, restore disposals. Never generic-dealloc a response. | F:RW/{rust/lib.rs,src/index.ts} | V:transport rollback tests @ddf604d | L:-

2026-11-26 CO-B-HANDLES[AWB]: D:Retire exhausted slots to prevent stale handle reuse; keep mapping for retry on ambiguous disposal. | C:Treat Wasm i32 and packed i64 pointers as unsigned, including above 2 GiB. Use nominal prepared/selection handles and compiled modules; create the latter with compileCoreModule. | F:RW/{rust/lib.rs,src/} | V:transport and installed declaration checks @ddf604d | L:-

2026-11-26 CO-B-AUTHORITY[AWB]: D:Validate preparation, lookup, region and layout arguments against generated structure before semantics to align native, Wasm and TS diagnostics. | C:Enforce maxItems and positional prefixItems; preserve diagnostic order. | F:RW/{contract/authority.json,rust/lib.rs,test/validation.test.mjs} | V:differential invalid-input checks @ddf604d | L:-

2026-11-26 CO-B-PACK[AQG]: D:Qualify installed package to catch missing files. | C:Exact 27 files include compiled bridge/Wasm, declarations, contract and evidence scripts including development-source freeze; exclude Rust source, tests, target and receipts. | F:RW/package.json | V:pack dry-run; Rust 5/5, Node 65/65, comparator 189/189, root 61/61 @ddf604d | L:Linux Chromium/Firefox smoke passed; native Safari open.

2026-11-25 CO-B-OWNER[AWF]: D:Implement CO-D rows privately for a matched comparison. | C:Rust owns validation, canonical UTF-16 DAG, fingerprints, indexes, summaries, lookup, evidence, selections, layout and lifecycle. JS bridges one installed Wasm; native release checks correctness separately. | F:RW/{BOUNDARY.md,QUALIFICATION.md} | V:available installed hosts @33e6dd2 | L:No production dependency or TS-versus-Rust verdict.
