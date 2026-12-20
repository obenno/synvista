# CO-B Rust/Wasm qualification and CO-C freeze preparation (November 25–26, 2026)

## META

Use the [root tag and field dictionary](../../DEVELOPMENT.md#meta). In file references below, `RW/` means `experiments/rust-wasm-core/`.

## LOG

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
