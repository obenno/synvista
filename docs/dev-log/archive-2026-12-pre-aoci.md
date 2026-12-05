# Development records

## 2026-11-26 — CO-B review hardening and clean scale qualification

- Scope: address CO-B/CO-C review findings on
  `feat/co-b-review-fixes-2026-11-25` while preserving the private
  `experiments/rust-wasm-core` boundary. The selected CO-D configuration is still
  dense owned immutable rows with typed coordinates, indexes, adjacency, and
  selections; configuration SHA-256
  `a99ba8cf6aeaeed0d953882648ae3824c44b1496fbb9986cbe21fa1af9bdea45`.
  No `packages/core` dependency or production ownership migration was introduced.
- Core and ABI corrections: Rust now retires exhausted generation slots instead of
  wrapping handle identities; ambiguous disposal transport failures keep the Rust
  mapping available for an explicit retry. Public lookup, region, layout, and
  preparation arguments use the generated structural authority before semantic
  processing, including generated `maxItems` and positional `prefixItems` tuple
  rules. The Wasm ABI now stages decoded requests separately: JS retains and
  releases the raw input allocation after staging, before semantic execution,
  fingerprinting, or prepared-index construction. Each staged request is
  single-execution and transactional. Rust authenticates packed response ownership;
  JS copies and decodes only an in-bounds response, releases the exact live response
  allocation through `release_response`, then commits through `commit_staged`.
  Traps, invalid/forged or undecodable responses, response-release failures,
  commit failures, and input-release failures discard the staged request; discard
  rolls back newly created prepared/selection handles and restores disposals before
  returning a transport failure. A raw response is never released through unsafe
  generic `dealloc`, and a repeated execution cannot repeat an operation effect.
  This avoids the former preparation-time input overlap, trap-unsafe ownership
  transfer, interior-pointer deallocation, and post-effect handle leaks. The bridge
  treats Wasm `i32` allocation pointers and packed `i64` response pointers as
  unsigned addresses, including addresses above 2 GiB. Public declarations expose
  nominal prepared/selection handles, a nominal compiled-Wasm type through
  `compileCoreModule()`, and a precise allocation inventory.
- Preparation transient reduction: the same semantic-validation pass now returns
  its feature, block, pair, and observation maps to prepared construction. Pair and
  observation maps are consumed while adjacency is built; feature and block maps
  become the retained lookup indexes. This removes the prior second map-construction
  pass without changing the selected row-owned design, diagnostics, order, or
  operations. Runtime inventory reports retained lookup-map entries/bytes separately.
- Ownership and memory reporting: Rust remains the independent owner of validation,
  canonical UTF-16 DAG data, fingerprints, indexes, summaries, lookup, selections,
  evidence, details, layout, and lifecycle. `liveCanonicalOwnedBytes` now reports
  the unique retained `Node`/UTF-16/key/container-capacity inventory separately from
  lossless wire size, typed stores, selections, allocator requested bytes, Wasm
  committed pages, and native RSS. Retained feature/block lookup keys remain
  independent exact-size UTF-16 allocations: qualified feature identities encode
  two length-delimited components, while block identities are owned hash keys. The
  retained maps use the pinned `hashbrown` table only to expose its exact internal
  allocation size; `liveLookupIndexKeyBytes` reports key allocations,
  `liveLookupIndexMapBytes` reports entries/control bytes/padding, and
  `liveLookupIndexBytes` is their non-duplicative sum included in
  `estimatedLiveRustOwnedBytes`. Focused regressions reconcile per-prepared inventory
  with runtime totals and require all three lookup counters to return to zero after
  final disposal. Caller JSON UTF-16 code units and UTF-8 bytes are distinct, and
  caller copies are reported as one normally, two for overlap, and ten for retained
  ten-revision history. No persistent full JavaScript row mirror is retained.
- Evidence contracts: shared fail-closed validators now bind exact source, package,
  dependency, harness, runtime, browser executable, scale-build, cell, threshold,
  representative, host-policy, memory-method, and effort identities. Freeze B
  rechecks every external receipt/artifact, representative artifact, committed
  source artifact, extracted qualified-package artifact, HEAD, and clean status
  before writing. Exact host/memory inventories and self-consistent digests are
  mandatory; threshold floors include `evidenceHeavy10k`. Representative approval
  must bind the exact approved dataset/report/manifest identities.
- Development-run immutability: `freeze:development-source` records the implementation
  commit, every scale source, the governing ownership/qualification documentation,
  this development record, the complete tracked selected-TypeScript comparator tree,
  and the exact dirty-path inventory, then rechecks all of them before writing.
  Dirty host/comparator runs and partial scale probes require that manifest and fail
  if source or dirty paths change. The partial-scale preflight and final integrity
  check use that same full inventory rather than incorrectly comparing the complete
  manifest digest with the scale-only source subset. Git status parsing preserves
  the two leading porcelain status columns before extracting paths, including a root
  path whose first character must not be trimmed. This documentation inclusion also
  closes the gap exposed when documentation changed during a prior long-running cell:
  that run remains diagnostic and must not be admitted. Scale cells assign their initial
  failure classification before self-verification, then recompute it if verification
  rejects an otherwise successful process; final integrity compares canonical values
  rather than JavaScript object insertion order. Partial scale output is
  `development-partial-pass` at best and can never satisfy Freeze B. Clean evidence
  still requires a final unchanged committed source tree. Evidence writers now
  recheck inputs immediately before and after their final receipt write and remove
  the just-written receipt if the post-write recheck fails; the exact packed-file
  contract includes `scripts/freeze-development-source.mjs`.
- Scale matrix: the frozen qualifier is exactly 150 cells: 3 sizes × 2 profiles × 5
  seeds × 5 lifecycle/sharing/history/disposal modes. Each cell has a 2,700,000 ms
  timeout, worker-side source/build/Wasm/Node checks, parent-side final rechecks, and
  classified failure receipts. Timeout remains failure; cells are never shortened or
  replaced. All November 25 partial matrices, timings, memory observations, and dirty
  receipts remain development-only and excluded from decisions.
- Reproducible infeasibility boundary: failed-cell receipts now validate their exact
  process envelope and preserve `spawnSync` error codes, so `ETIMEDOUT` cannot be
  collapsed into a generic execution failure. A targeted scale run requires a
  development-source manifest only when the tree is dirty; the exact clean-commit
  200k evidence-heavy retained-history diagnostic is therefore independently
  executable and reports `diagnostic-pass` on success without claiming the full
  matrix. It emits `wasm32-infeasibility.json` only for an authenticated Wasm
  allocation/capacity trap. Rust's allocator records the failed byte request in a
  read-and-clear ABI marker; the bridge appends that witness to a trap diagnostic,
  so a bare `unreachable` remains a generic execution failure. Explicit host
  `memory.grow` failures are also capacity evidence. The handoff binds source,
  commit tree, build provenance, runtime, failed-cell and artifact identities plus
  the unshortened reproduction command; it explicitly denies parity success, native
  substitution, Freeze B and production migration. Timeout and generic verification
  failures do not qualify as Wasm32 infeasibility.
- Clean evidence checkpoint: clean commit
  `ddf604da0c8b05a0992e8cf6b1dc611c419aec81` generated a passing installed-host
  receipt, selected-TypeScript comparator receipt, exact 200k retained-history
  diagnostic, and complete 150-cell scale receipt before this ledger correction.
  Those receipts proved the implementation and frozen workloads, but this tracked
  documentation update changes the bound source tree and therefore makes those
  particular receipt identities superseded preparation evidence. The next clean
  commit must regenerate the complete chain once more. The completed diagnostic
  itself ran the exact unshortened
  `200000:evidence-heavy:11:revisions10-retained` workload, reported ten caller
  copies, at most five unique revision owners and seven aggregate retained revision
  copies, zero persistent JavaScript canonical row mirrors, and complete logical
  disposal. Its `process.memoryUsage()` fields remain telemetry rather than an
  admitted peak-memory method. Its successful result means a Wasm32 infeasibility
  handoff is not applicable; it does not authorize Freeze B, CO-C timing, migration,
  or a Rust recommendation.
- Build provenance: `co-b-rust-build-provenance/v1` binds Cargo package metadata and
  registry source trees, Cargo environment/config, normalized cache-independent
  compiler/build-script messages, build-script outputs/environment, compiler
  products, the complete `dist` tree, and the effective Linux native link. The link
  probe verifies a `cargo rustc -C save-temps --print link-args` relink is byte-equal
  to Cargo's binary, normalizes probe-local rustc paths, hashes actual resolved/opened
  CRT, archive, shared-library, interpreter, linker, and compiler inputs before probe
  cleanup, and binds the exact `strace` executable plus its runtime libraries. The
  dedicated recapture regression passed repeatedly after warm builds, after Cargo
  test/Clippy, and inside the full suite; Cargo's `fresh` cache-state field is
  deliberately excluded from identity.
- Validation completed on the current tracked implementation: Rust/Wasm fresh
  `npm run build -- --fresh`, contract synchronization, strict TypeScript typecheck,
  Prettier, and **65/65** Node tests passed; the focused evidence-contract subset
  passed **26/26**. `cargo fmt --all -- --check`, release Cargo tests (**5/5**), and
  release Clippy over all targets with warnings denied passed. The selected
  TypeScript comparator passed build, authoring/source typechecks, and **189/189**
  tests. Root formatting/typechecks and workspace build passed; root Vitest passed
  **61/61**; fixture integrity reported **0 errors** with 18 known unavailable
  external artifacts; workspace package dry-runs passed. Playwright harness smoke
  passed on Chromium 158.0.8127.18 and Firefox 159.0. Linux WebKit could not launch
  because `libavif16` and `gstreamer1.0-libav` are absent; that engine-only lane would
  not substitute for native Safari even if installed.
- Package validation: the Rust/Wasm package dry-run contains the exact frozen
  **27-file** inventory, including the compiled bridge/Wasm, source declarations,
  contract authorities, evidence validators/runners, and documentation while
  excluding Rust source, tests, Cargo target output, and generated receipts.
- External gates: full CO-B acceptance still requires an actual macOS/native Safari
  run. Freeze B also lacks the approved representative dataset/report/manifest/
  approval artifacts, qualified process-tree/browser memory methods, frozen host and
  input-specific policies, a pre-outcome effort estimate, and genuinely independent
  threshold approval. Consequently no admitted Freeze B, matched CO-C campaign, or
  TypeScript-versus-Rust recommendation is authorized.
- Evidence discipline: all November 25 receipts, the clean
  `ddf604da0c8b05a0992e8cf6b1dc611c419aec81` receipts superseded by this ledger
  correction, and the earlier Freeze B output are preparation evidence only. Final
  admissible receipts must be regenerated after the tracked state and AOCI cognition
  are stable, from a new clean commit, with no later tracked edits. Any correction
  after that commit invalidates those receipts and requires regeneration.
- Final clean-chain locations are exclusive external directories under
  `/data/tmp/opencode`: `co-b-final-hosts-2026-11-26`,
  `co-b-final-typescript-2026-11-26`, `co-b-final-diagnostic-2026-11-26`,
  `co-b-final-scale-2026-11-26`, and `co-b-final-safari-handoff-2026-11-26`.
  `co-b-final-evidence-audit-2026-11-26.json` independently revalidates every cell
  and cross-receipt source/Wasm/provenance binding. The receipts themselves are the
  authority for exact timestamps, hashes, toolchains, runtimes, artifacts and lanes.

Affected files: `experiments/rust-wasm-core/{rust/lib.rs,src/,scripts/,test/,README.md,
BOUNDARY.md,QUALIFICATION.md,CO-C-FREEZE-B.md,package.json}` and this development
record. Recheck the complete source/build/package/runtime binding chain and all 150
scale cells after any Rust, bridge, contract, harness, package, or evidence-script
change.

## 2026-11-25 — Close CO-A and select the v1 core backend in CO-D

- Scope: close CO-A as the completed qualification/evidence stage and close CO-D
  with one v1 core storage decision. The decision uses the strict clean committed
  300-cell campaign as primary evidence and preserves the historical 251-pass,
  49-fail campaign unchanged.
- Decision: select `TS-row-optimized` for the single v1 core backend. Its frozen
  configuration is dense construction over owned immutable canonical rows with
  typed coordinates, indexes, adjacency, and selections; configuration SHA-256
  `a99ba8cf6aeaeed0d953882648ae3824c44b1496fbb9986cbe21fa1af9bdea45`.
  ADR 0006 records the architectural decision. Production work must implement
  this design in `packages/core`; it must not import the private experiment as a
  production dependency.
- Primary campaign evidence: commit
  `4bae00304269e16d1813346b8d294161e587e3c2`, 60 cases × five candidates,
  sequential execution, one attempt per cell, zero retries, and 300/300 passes.
  `TS-row-optimized` recorded mean preparation 6.964 seconds, mean query bundle
  45.2 milliseconds, mean total candidate processing 7.804 seconds, and a
  200,000-feature mean 120-count batch of 71.1 milliseconds. Its campaign peak
  sampled root-process RSS was 3.436 GiB, lower than `TS-reference` 3.464 GiB,
  `TS-store-optimized` 4.125 GiB, `TS-parquet-db` 4.506 GiB, and `TS-arrow`
  4.662 GiB.
- Trade-off: `TS-reference` retained slightly faster complete snapshot and retained
  materialization phases, but `TS-row-optimized` had the best overall preparation,
  query, and total processing result. Compact ownership, Arrow, and Parquet did not
  provide a general-purpose speed or campaign-memory advantage sufficient to
  displace it.
- Persisted boundary: isolated certified-open/query evidence remains valid but does
  not add a second v1 backend. At 200,000 evidence-heavy features,
  Parquet-relational recorded 0.614 GiB sampled RSS versus 2.094 GiB for the
  resident selected design, while five exact counts took 552.9 milliseconds versus
  12.0 milliseconds. General persisted adoption was therefore rejected; canonical
  preparation, full snapshots, and materialized results remain resident or
  output-sized.
- Measurement limits: all RSS figures are sampled process observations, not exact
  peak, retained, backend-owned, or exclusive-host memory. The full campaign's
  Parquet memory includes resident input, complete snapshot materialization,
  equality verification, and hashing and is not its steady-state persisted-query
  requirement.
- Evidence identities: strict suite SHA-256
  `0966101c06f71909285efb8c220d0f6388048fa142c41ee68ee4e9d3f96adbba`;
  evidence manifest SHA-256
  `8d35bc013af853db43345c6fc284c9bb26710b24c5f4c5575c584d6519298ef6`;
  `SHA256SUMS` SHA-256
  `8ccb27f6f2ef0b697f07f54ed4d6c8976df4122186c2b708131e1130f4dbc852`.
- Operational effect: CO-A #34 and CO-D #38 close with this evidence-bound v1
  decision. The decision unblocks the matching implementation/comparison work; it
  does not claim native Safari qualification, exact retained/peak memory, an
  end-to-end out-of-core path, or production implementation completion.
- Files: `docs/adr/0006-select-row-optimized-core-storage-for-v1.md`,
  `docs/architecture.md`, and `DEVELOPMENT.md`.

## 2026-11-24 — CO-A failed-cell correction and bounded-memory verification

- Scope: diagnose and correct the 49 failures from the completed 300-cell CO-A
  campaign without changing its workloads, five TypeScript candidates, semantic
  acceptance, 300-second timeout, 6 GiB sampled root-process RSS ceiling, 3 GiB
  host reserve, or the separation between root RSS and host-availability
  admission samples. The immutable original campaign remains measured evidence:
  251 pass, 49 fail, 0 skip. Later diagnostics do not rescore or replace it.
- Failure classes: the original failures comprise ten Node/Bun 200k balanced
  Parquet projection mismatches and 39 sampled-RSS stops: Bun 100k
  evidence-heavy Arrow (five) and compact store (four), every Bun 200k
  evidence-heavy candidate (25), and Node 200k evidence-heavy Arrow (five).
  Parquet corruption and memory pressure were investigated separately.
- Parquet root cause and decision: one writable DuckDB accumulated checkpointed
  state across large sequential relations. Later tables could retain valid
  schemas and row counts while carrying empty mapping payloads. The Node writer
  now uses its existing private persistent scratch database but recycles the
  complete writer after cumulative inserted rows reach 250,000. It still emits
  exactly 19 ZSTD Parquet files, keeps the 300 MiB DuckDB memory limit, 1 GiB
  scratch cap and 30-second RPC watchdog, and cleans database/WAL/scratch state.
  A production-seam regression covers 175k evidence-heavy persistence; a second
  cumulative balanced-writer regression checks exact `sourceMappings` payloads.
- Canonical preparation: semantic validation now returns its already constructed
  feature, pair, block and observation indexes to trusted same-operation stored
  preparation. Writable Arrow validates reopened vectors row-by-row against the
  validated canonical data instead of allocating a second expected Arrow table
  set. Its certificate-bound canonical fingerprint is carried through the same
  private trusted seam rather than recomputed while decoded vectors are resident.
  Public and untrusted preparation still perform full validation and hashing.
- Ownership and resource accounting: input detachment preserves repeated
  immutable subtree identity in the owned graph while charging depth, node,
  string and byte limits per occurrence. Compact storage pre-counts exact token
  capacity, stores repeated immutable subtrees as back-references and allocates
  exact-size typed token arrays; resource admission is not weakened by aliasing.
- Output and oracle allocation: generated evidence reuses repeated immutable
  values; Arrow full snapshots use snapshot-local structural interning while
  remaining byte/value-identical, deeply frozen and detached from caller input.
  Ordinary and canonical JSON identities stream through fixed 64 KiB buffers.
  The 120-count independent oracle still performs every full scan but reuses
  ordinal mark arrays, and successful deep equality avoids per-node path/key
  allocation while retaining exact failure paths.
- Arrow reconstruction: persisted payload validation compares the exact tagged
  grammar directly with Arrow UTF-8 vector slices. Row reconstruction now parses
  those byte slices in one pass without a full payload string or intermediate
  `JSON.parse` tag tree. Full snapshots skip duplicate root relation payloads and
  reconstruct pair endpoints, pair/block IDs and citation arrays from the already
  validated ordinal columns while retaining original property order and exact
  `__proto__` own-property behavior. Decoded exact-owned buffers are reused;
  sliced views are copied so they cannot pin serialized sibling buffers.
- Typed output construction: endpoint, adjacency, fanout, relation-ordinal and
  first-row-sharing stores use exact-size typed arrays. Full snapshot and batched
  selection materialization use operation-local pooling only; no global decoded
  row cache or canonical row mirror is retained. Repeated immutable subtree
  identity is preserved only within the returned DTO or selection result.
- Bun reclamation boundary: the live graph fit the ceiling, but JavaScriptCore
  could retain transient pages from Arrow serialization and earlier verified
  phases until a later allocation. Bun's documented synchronous `Bun.gc(true)`
  is therefore invoked only at three existing ownership boundaries: after Arrow
  file encode/write before decoded tables allocate, immediately before the full
  snapshot output graph, and after the verified snapshot reference is released.
  Node behavior is unchanged. These calls do not alter phase count, workload,
  semantic checks, timeout, admission, or RSS policy; sampled root RSS still
  governs the cell.
- Correctness boundaries: persisted projection validation, canonical row and
  relation checks, complete snapshot comparison, independent fingerprints,
  summary/count scans, two full region selections, geometry, retained-lifetime
  checks and cleanup all remain required. Sampled RSS is still a lower-bound
  process observation, not exact retained memory or a candidate ranking.
- Final exact diagnostic matrix: all 49 original failed-cell identities passed
  once, sequentially, from the same final source state. Summary:
  `/data/tmp/opencode/synvista-co-a-original-49-diagnostics-2026-11-24-final-v36/summary.json`,
  SHA-256 `2c04dc08d6e291cb101fb473eee9d13218cf4956baf26e46062f88ddc57d30fc`.
  The largest sampled root RSS was 4,972,756,992 bytes, leaving the minimum
  headroom of 1,469,693,952 bytes below the unchanged 6 GiB ceiling. The longest
  cell took 217.669 seconds, below the unchanged 300-second timeout. All receipts
  report complete workloads, no interrupted phase, and the original campaign
  outcomes remain immutable.
- Full source-sealed matrix: after the targeted correction passed, all 60 frozen
  runtime/size/profile/seed cases and all five candidates were rerun once in the
  original sequential order with zero retries. All 300/300 cells passed under the
  unchanged 6 GiB root-RSS ceiling, 3 GiB host reserve, 100 ms sampling and
  300-second timeout. Summary:
  `/data/tmp/opencode/synvista-co-a-full-rerun-source-sealed-2026-11-24-v1/summary.json`,
  SHA-256 `70a6aa9ab87f8cf74e556aa005c335c01dc4834e1eda4d2e384b466779d14bf1`.
  The largest sampled root RSS was 4,977,172,480 bytes in Bun Arrow 200k
  evidence-heavy seed 11, leaving the minimum headroom of 1,465,278,464 bytes.
  The longest cell was Bun Parquet 200k evidence-heavy seed 71 at 212.544
  seconds. All 300 receipts have complete phase records, no interruption, exact
  source identity `9886572a29b3cd46b081487bcb4dfa9dc71c1f38370edb4cd4e5be40ffa5035c`,
  empty successful residual stores, and within-case output identity agreement
  across all five candidates. The 7,786.420-second matrix is explicitly
  noncampaign because the final source was uncommitted; it does not replace or
  rescore the original 251-pass/49-fail campaign.
- Full-matrix evidence seal: `all-evidence.json` covers 1,089 regular files with
  manifest SHA-256 `f3f6bab2b599966f17152279ef21888ce5bb2017f37197c72ef0b0d775dbbfc4`;
  `SHA256SUMS` has SHA-256
  `61c82f247da4f1200ea7e23947e4f2c6ec386d657383c10b9507b3f599d165a0`.
  The independent v2 verifier rehashed the complete unique inventory and passed.
- Clean campaign preparation: the strict campaign runner's Arrow IPC source pin
  now binds the corrected `arrow-ipc.mjs` bytes at SHA-256
  `fcd84875f8294d92041dab9ecb60a1c5995da1a2d989d6ad6bdc8dcea65b4a91`.
  Historical reports, frozen auditors and parent-review snapshots retain the old
  `b45f...` identity because it describes their original measured source and must
  not be retrofitted. A new strict campaign must use a fresh evidence root and an
  explicit clean committed HEAD.
- Clean committed campaign: commit
  `4bae00304269e16d1813346b8d294161e587e3c2` reran the strict frozen 60-case,
  five-candidate campaign once per cell, sequentially and with zero retries. All
  300/300 cells passed under the unchanged 6 GiB root-RSS ceiling, 3 GiB host
  reserve, 100 ms sampling and 300-second timeout. Suite:
  `/data/tmp/opencode/synvista-co-a-full-benchmark-2026-11-24-clean-v1/suite.json`,
  SHA-256 `0966101c06f71909285efb8c220d0f6388048fa142c41ee68ee4e9d3f96adbba`.
  The largest sampled root RSS was 5,006,086,144 bytes in Bun Arrow 200k
  evidence-heavy seed 23, leaving 1,436,364,800 bytes of headroom. The longest
  cell was Bun Parquet 200k evidence-heavy seed 37 at 216.712 seconds; total suite
  wall time was 7,897.965 seconds. All 300 receipt hashes, source/build/runtime
  before-and-after identities, complete phase records, empty successful residual
  stores and 60 within-case five-candidate output identities were independently
  checked. This is a new campaign bound to the corrected commit; it does not
  alter the historical 251-pass/49-fail campaign.
- Clean-campaign evidence seal: `all-evidence.json` covers 1,088 regular files
  with manifest SHA-256
  `8d35bc013af853db43345c6fc284c9bb26710b24c5f4c5575c584d6519298ef6`;
  `SHA256SUMS` has SHA-256
  `8ccb27f6f2ef0b697f07f54ed4d6c8976df4122186c2b708131e1130f4dbc852`.
  The independent v2 verifier rehashed the complete inventory and passed.
- Validation after the final source change: experiment build and both TypeScript
  configurations passed; the final focused correction suite passed 81/81; the
  complete private experiment suite passed 189/189. Root workspace build and
  typecheck passed; root Vitest passed 61/61; Prettier check, fixture integrity,
  workspace package dry-runs and the private package dry-run passed;
  `git diff --check` passed. The browser harness passed Chromium and Firefox;
  WebKit could not launch because this Linux host lacks `libavif16` and
  `gstreamer1.0-libav`. This harness remains engine-startup evidence only, not
  product rendering or native Safari acceptance. Generated schema drift checking
  still reports 43 precise records/shapes.
- Closing diagnostic protocol: read the 49 original failed-cell identities from
  `/data/tmp/opencode/synvista-co-a-full-benchmark-2026-11-23-02`, preserve their
  original runtime/size/profile/seed/candidate order, and run each exactly once,
  sequentially, through `scripts/diagnose-capacity.mjs`. Write only to a new
  external `/data/tmp/opencode` root. Each receipt is explicitly noncampaign,
  seals the dirty tracked/untracked source used, applies the unchanged bounded
  process policy and cannot alter the original score.
- Limitations: the final results are noncampaign diagnostics on a shared host.
  Sampled root-process RSS remains a lower bound rather than exact peak or
  retained/exclusive memory, and host available-memory samples remain separate.
  The corrections establish that the 49 previously failed workloads complete
  under the existing policy; they do not rescore the original 300-cell campaign,
  select a storage winner, or establish production adoption.
- Files central to this correction:
  `experiments/core-ownership/adapters/{arrow,storage-node,duckdb-node,duckdb-worker}.mjs`,
  `src/{input,compact,core,fingerprint,semantics,validate}.ts`,
  `consumers/{assert,capacity-oracle,generate}.mjs`,
  `scripts/{json-identity,qualify-capacity,diagnose-capacity}.mjs`, and the Arrow,
  Parquet, compact, validation and persistence regressions under `test/`.

## 2026-11-23 — CO-A 200k Parquet persistence checkpoint fix

- Scope: fix only the reproducible `200000 evidence-heavy / Parquet-relational`
  serialization failure. The workload, 19 logical files, canonical certificate,
  row counts, 300 MiB DuckDB memory limit, 1 GiB scratch limit, 30-second RPC
  watchdog, persisted reader, and caller-owned destination contract remain
  unchanged.
- Root cause: all 1,200,000 `observations` rows reached the staging table, then
  the final `COPY` failed with `Cannot perform IO in in-memory database -
CreateBlock!`. DuckDB v1.4.3 checkpoints the large staging table while writing
  Parquet; an in-memory database cannot allocate that persistent block. At 175k
  features the same real seam instead crossed the unchanged per-command watchdog.
- Decision: only the Node Parquet writer opens a private writable DuckDB database
  inside its existing owned scratch directory. Logical tables still stage and
  copy sequentially to exactly one Parquet file each. After a relation reaches
  250,000 rows, the writer is fully closed before the next logical table, releasing
  checkpointed database state; smaller corpus workloads retain one writer and
  avoid repeated Wasm startup. This prevents large earlier tables and their
  database blocks from accumulating while preserving output contracts. Reader
  databases and browser behavior remain unchanged.
- Runtime bridge: pinned DuckDB-Wasm 1.32.0 returns null for every
  `NULL_IF_NOT_EXISTS` Node open and otherwise creates files unconditionally. A
  worker-local `NODE_RUNTIME.openFile` shim now clears stale file-info cache,
  honors read/write, create, create-new/truncate, append, exclusive-create, and
  null-if-present/absent flags, and opens the private database with
  `DuckDBAccessMode.READ_WRITE`. Owned scratch remains recursively removed after
  close, startup/query/stream failure, timeout, or worker exit.
- Correctness regression: `test/parquet-persistence-capacity.test.mjs` exercises
  the production `createParquetFileCandidate().persistFiles()` seam with 175,000
  evidence-heavy features. It requires 19 files, 1,050,000 observations, both
  source mappings with their complete large encoded payloads, and no residual
  writer database/scratch. `duckdb-spill.test.mjs` separately proves writable
  database and WAL I/O plus cleanup inside owned scratch.
- Validation performed: the focused seven-test spill/capacity run passed. The
  exact 200k writer completed in 55.01 seconds with 26,731,007 persisted bytes;
  its maximum process RSS was 3,023,636 KiB while the DuckDB engine setting stayed
  300 MiB. The separate persisted reader certified reopen in 49.09 seconds and
  completed exact counts (`24996/24999/74985/299940`) plus inspection fingerprint
  `c4b5d966774492ed2f1cf75064dacbe29e9cc450a694eeac734a301c4def3619`;
  its maximum RSS was 646,744 KiB. The output retained exactly 19 Parquet files
  and no `database.duckdb`, WAL, or owned scratch directory. Experiment build,
  typecheck, focused formatting, and `git diff --check` passed. The final focused
  storage/DuckDB suite passed 40/40, including the shared Parquet corpus in 69.87
  seconds within its unchanged 300-second timeout. The original failed benchmark
  receipt remained untouched with SHA-256
  `309bd0487fa60aac0c053959146a33106d012136ad40052fd36bd750a1575130`.
- Limits: writer process RSS is still dominated by the generated canonical input
  and Arrow/Wasm staging and is not a 300 MiB process-memory claim. Recycling only
  after large tables adds bounded startup cost while keeping the established
  shared Parquet corpus within its 300-second test budget and every individual
  DuckDB command under the existing watchdog. The persisted adoption decision and
  its historical receipt are not rescored by this bug fix.
- Files: `experiments/core-ownership/adapters/{duckdb-node.mjs,
duckdb-worker.mjs,parquet.d.mts,storage-node.mjs}` and
  `experiments/core-ownership/test/{duckdb-spill.test.mjs,
parquet-persistence-capacity.test.mjs}`.

## 2026-11-22 — 300 MiB Node DuckDB spill qualification

- Scope: qualify external temporary storage for the persisted Node Parquet
  benchmark backend without expanding browser/Safari claims. Keep DuckDB-Wasm
  1.32.0 / DuckDB v1.4.3 pinned after the isolated v1.5.4 development build
  reproduced the wide-sort Wasm trap.
- Configuration: the Node adapter now defaults DuckDB `memory_limit` to exactly
  300 MiB, caps `max_temp_directory_size` at 1 GiB, disables insertion-order
  preservation, creates one private scratch directory per database and removes
  that directory recursively on close, startup failure, worker failure or command
  timeout. DuckDB's 300 MiB engine limit remains distinct from Wasm committed
  memory and process-tree RSS.
- Runtime bridge: DuckDB-Wasm's Node `listDirectoryEntries` implementation calls
  `failWith("Not Implemented")`, although its Wasm ABI accepts `false` for an
  unavailable listing. The worker-local bridge returns `false`; no package patch
  or global host mutation is required. DuckDB-Wasm also hard-disables its native
  temporary-directory lifecycle and its WebFileSystem `RemoveFile` is a no-op, so
  the adapter-owned recursive deletion is the cleanup source of truth.
- Qualification fixture: `scripts/persisted-spill-probe.mjs` uses the production
  adapter and a deterministic 20,000,000-row fixed-width descending sort. At
  300 MiB it returned exact first/last/count/min/max/checksum, observed 4,653,056
  spill-write bytes and 2,260,992 spill-read bytes, and left the owned scratch
  root empty. The receipt records the actual `300.0 MiB` engine limit, `1.0 GiB`
  temporary cap, disabled insertion-order preservation, 374,865,920 committed
  Wasm bytes and worker/process counters. Receipt:
  `/data/tmp/opencode/synvista-spill-300mb-qualified.json`, SHA-256
  `b61a28dd8c6440dfa7c7962f84a4bbaa3da2686a733c9d41ef16de10ee622d57`.
- Admission boundary: spill is qualified for bounded fixed-width intermediates,
  not arbitrary wide-row external sorts. The 998,000-row wide payload sort still
  writes and reads spill before trapping with `RuntimeError: memory access out of
bounds`; a 20,000,000-row hash-order narrow sort and narrow Parquet copy also
  completed with incorrect checksums. Those workloads are negative controls and
  must not be used to claim general external-sort safety.
- Tests: direct lifecycle tests cover private-directory creation, exact
  fixed-width external-sort result plus spill writes/reads/cleanup, and startup
  failure, query-failure and streamed-consumer-failure cleanup. Timeout and worker
  failure rejections wait for termination and recursive scratch deletion. Parquet
  allocation inventory exposes the 300 MiB limit, 1 GiB scratch cap,
  qualification shape, admission boundary and live NODE_FS counters.
- Browser capacity, browser spill and native Safari remain deferred production
  work. No browser spill qualification is inferred from the Node receipt.

## 2026-11-22 — Certified paged Arrow and relational Parquet execution

- Scope: replace the November 21 retained typed-index hybrid where it conflicted
  with the persisted execution review. Preserve product/core semantics while
  adding a separate asynchronous persisted-input lane in
  `experiments/core-ownership`.
- Certificate boundary: Node files and browser OPFS manifests carry schema,
  validator/index versions, canonical fingerprint, table counts and exact file
  hashes. External opens copy/hash borrowed files, stream row/projection checks,
  recompute the canonical fingerprint and publish only after the complete scan.
  Arrow checks every row ordinal, all query projections, relationship ordinal
  ranges, and auxiliary citation ranges/group cardinalities; certificate
  rebinding cannot bypass those semantic projection checks. The expanded
  persisted projection contract is identified as `synvista-persisted-index/2`.
- Arrow: add a certified lazy IPC executor with footer-only open, byte-bounded
  decoded-batch LRU, budgeted record-batch offsets, eviction/reread evidence and
  revision-bound query descriptors. Region execution uses transient budgeted
  feature/pair bitsets; no global biological index or selected ordinal vector is
  retained. Browser external opens share this paged executor. Full snapshots and
  materialized results remain output-sized.
- Parquet: exact counts use scalar SQL; inspection uses bounded ordered SQL;
  block evidence uses relational subqueries; handles retain query descriptors.
  Add pull-based `send(sql, true)` result batches with awaited consumer
  backpressure. Consumer failure terminates the Node worker. External Node/OPFS
  open no longer accumulates complete canonical collections.
- Memory rules: declare decoded-cache, retained-index, result-page, in-flight,
  application-heap, Arrow-buffer, DuckDB worker/Wasm and result budgets. Enforce
  owned decoded batches, offset indexes, Arrow query scratch, streamed DuckDB
  batches/pages and engine `memory_limit`; measure process-tree memory separately.
- Spill evidence at delivery time: pinned DuckDB-Wasm v1.4.3 had no successful
  write/read/complete/cleanup proof. Subsequent November 22 work above qualifies
  the Node backend only for bounded fixed-width intermediates at 300 MiB.
- Qualification: add `qualify:persisted-adoption`, using fresh bounded processes
  for TS-row-optimized, Arrow-paged and Parquet-relational on required 100k/200k
  balanced/evidence-heavy cases. Serialization and resident canonical input are
  isolated from certified open/query RSS; exact count and bounded-inspection
  fingerprints must match. Qualification requires at least 1.25× count-speed or
  sampled-RSS benefit. The receipt, not the diagnostic smoke, controls adoption.
- Controlled `index/2` result: all 12 process cells completed, and all eight
  persisted candidate decisions had exact count and bounded-inspection parity.
  General adoption remains rejected because both candidates failed the 100k
  balanced gate. Arrow-paged had 1.026× sampled-RSS benefit there and was about
  1,177× slower for five counts; Parquet-relational used more sampled RSS (0.898×
  benefit) and was about 46.1× slower. Arrow passed the 100k evidence-heavy and
  both 200k cases on sampled RSS. Parquet passed both evidence-heavy cases, but
  missed the 200k balanced threshold at 1.190×. The rule requires every required
  case. Final receipt:
  `experiments/core-ownership/reports/persisted-adoption-2026-11-22/receipt.json`
  (SHA-256 `eae95ce9d02b788244f9babbe9d255bdbaf6f5e57bd859da13600d8937023cee`).
- Key files: `adapters/{persisted-contract,arrow-paged,arrow-persisted,parquet,
storage-node,storage-browser,files-node,files-browser,duckdb-node,
duckdb-worker,duckdb-browser}`, `src/fingerprint.ts`, persisted tests and
  `scripts/{persisted-smoke,persisted-spill-probe,qualify-persisted-adoption}.mjs`.
- Validation performed: focused persisted build/typecheck and 42-test pass before
  final full checks; Arrow eviction test improved from ~84 s to ~1.2 s after
  replacing repeated endpoint rereads with transient bitsets. Final private suite
  passed 175/175; experiment build/typecheck, root `check`/`build`, formatting and
  diff checks passed. The final `index/2` controlled adoption matrix completed but
  did not qualify general adoption. Final browser and adoption qualification are
  recorded separately.
- Limits: complete results/snapshots remain output-sized; Arrow is a bounded scan
  executor rather than a persisted interval-index implementation; arbitrary
  wide-row DuckDB spill, browser capacity and native Safari remain separate
  blockers.
- Browser follow-up fixes: paged Arrow accepted async reads now acquire an
  operation pin before the first await, so concurrently disposing prepared and
  selection handles cannot close the store beneath already accepted work. OPFS
  projection-negative controls update both delivery and certificate identities so
  they exercise streamed mapping checks rather than stopping at the earlier
  certificate gate. The qualification runner accepts a short
  `CO_BROWSER_TMP_ROOT` to satisfy Chrome's Unix singleton-socket length limit.
  Browser controls subsequently exposed missing Arrow ordinal/citation checks;
  `synvista-persisted-index/2` adds sequential bounded validation for those
  projections without retaining a global decoded biological index.
- Browser qualification: a clean committed snapshot matching the delivered tree
  passed all 42 OPFS fixture/control cells (one attempt, no retries) across Chrome
  156.0.8078.47 and Firefox 158.0.1 for Arrow and Parquet. Source, build and
  runtime identities were stable before/after. Native Safari remains blocked on
  this Linux host. Compact receipt:
  `experiments/core-ownership/reports/persisted-opfs-2026-11-22/summary.json`
  (SHA-256 `35ee33f64b23286d0f6dbdfc41fe71bcfd29948402fb73c67f82b293e4d5966b`).

## 2026-11-21 — Persisted Arrow/Parquet hybrid query acceleration

- Scope: implement the first performance slice from the November 19 persisted
  execution research in `experiments/core-ownership`, preserving canonical
  semantics and full validation of externally supplied manifests.
- Decisions: label this a typed-index hybrid, not end-to-end out-of-core. Arrow
  and Parquet keep compact revision-local typed indexes in memory; Parquet keeps
  canonical payload rows in compressed files and decodes only returned rows.
  Existing full snapshot/result methods retain output-sized memory behavior.
- Preparation: add a private `prepareValidatedStoredDataset` seam for snapshots
  validated in the same operation. Trusted write/reopen preparation no longer
  detaches and validates the same canonical object twice. `loadFiles` and legacy
  imported artifacts still perform full canonical and projection validation.
- Arrow: file-backed preparation now requests typed coordinates, interval indexes,
  adjacency and selection ordinals. Dataset summaries are built once and reused.
- Parquet: add a typed interval/adjacency/block index and transient bitset subject
  membership. Region count and region/block handle acquisition no longer execute
  SQL or retain database-produced ordinal lists. Summary is immutable and cached.
  Result payload reconstruction batches feature/pair/observation groups into one
  query. One DuckDB worker remains alive per prepared revision until final release.
- Instrumentation: Node Parquet file candidates record cumulative query calls and
  wall time by SQL kind; allocation inventory reports typed-index bytes. Add
  `npm run smoke:persisted -- <features> <profile> <seed>` for repeatable diagnostic
  timings. It is not a controlled performance ranking.
- Diagnostic 20k-balanced, seed 11, warm single process on this shared host:
  resident/Arrow/Parquet preparation about 0.87/1.69/2.79 s; one summary
  0.03/0.07/0.07 ms; five counts 1.49/7.91/5.43 ms; inspect acquisition plus
  bounded materialization 1.29/3.51/19.90 ms. Parquet retained typed index was
  1,200,816 bytes. Previous same-process observations were Arrow prepare 1.82 s
  and Parquet five-count 133 ms; these are diagnostic, not controlled claims.
- Limits: no validation certificate or hash-only reopen, no native DuckDB variant,
  no Arrow payload paging, and no browser OPFS remeasurement. External validation
  still reconstructs the complete canonical snapshot. Full 44-cell/100k/200k
  capacity campaigns remain separate qualification work.
- Validation: experiment build/typecheck; focused persisted/core/storage tests;
  full private Node suite **163 passed**; root `check` and `build`, experiment
  build/typecheck, formatting and diff checks passed.

## 2026-11-19 — Out-of-core execution feasibility research

- Scope: inspect existing compressed Arrow/Parquet adapters and the host-neutral
  contracts; investigate bounded-memory ingestion, validation, queries and output.
  Findings: `docs/research/out-of-core-execution-2026-11-19.md`.
- Source: checkout `629e803`; experiment `adapters/` and `src/` also match the
  later continuation head `6c0abd1`. Current Arrow retains complete decoded
  tables/global indexes; both storage loaders reconstruct canonical data for
  validation. Parquet count/inspection first materialize selected ordinal lists.
- Design conclusion: explore an asynchronous experimental persisted executor
  with byte-bounded caches, external indexes/joins, streamed validation and
  backpressured output. Full snapshots/results retain unavoidable output-size
  cost. Preserve canonical ownership, ordering, diagnostics and fingerprint bytes.
- Validation: exact pinned Arrow source and primary format docs inspected. A
  separate 2,048-row/16-batch Arrow probe passed: 596 opening bytes, 34,048 bytes
  for one selected batch of a 545,378-byte file, no unrelated batch read; full
  incremental scan count/checksum matched. This establishes I/O feasibility,
  not peak-memory or full-core acceptance. Probe/source hashes remain under
  `/data/tmp/opencode/synvista-out-of-core-research-2026-11-19/`.
- Engine-specific Parquet feasibility and documentation checks are recorded in
  the research note. Required feature/artifact caps remain the campaign baseline;
  future bounded-memory claims require actual working-set/spill/host evidence.
- Pinned Wasm tiny probe wrote 256 KiB to a real NODE_FS spill file, then OOMed
  and failed cleanup; a larger-memory control succeeded without spilling. No
  successful external execution is claimed. Exact pinned `send(sql, true)`
  semantics checked. Newer OPFS scratch source is a separately qualified option;
  official 2.0.0 documentation conflicts with npm's available development builds.
- Documentation validation: root `npm run format:check` and `git diff --check`
  passed; the isolated Arrow probe also passed `node --check` and execution.

## 2026-11-15 — Parent actual-evidence acceptance and integration

Accepted the isolated delivery through `075006fa336b0dd68676d68135fb595bfe14695a`
and fast-forwarded its seven commits onto `feat/internal-alpha-integration` from
`bb13baaa8be0e026e46d87697c325bafca8f0d98`. Measured generations remain `c2161ec`
and `c14ca98`; audit/report/integration commits are not new measurements.

### Independent acceptance

- Rehashed the final evidence seal: 84,548 regular files, 159 symlink identities,
  18,228,923,341 regular-file bytes. Exact manifest/checksum inventories match.
- Independently reconciled all 614 outcomes: 331 pass / 52 fail / 231 skips,
  383 sequential executed intervals and 251,972 raw resource samples. Failures:
  26 timeouts, 25 RSS crossings and one host-reserve stop. Budgets and guard scopes
  stay unchanged; failed full totals remain null.
- Reproduced the actual 30 retained / 66 browser audits. Independent parsing
  checks all 55 executed follow-up timing streams, 456 nonempty-history witnesses,
  171 final-release witnesses and 20 successful browser capacity identity matches.
- Replayed 271 actual verifier/control checks: 192 invalid inputs rejected,
  79 positives. V4 source regressions separately reproduce 38 checks / 34 invalid
  rejected. Earlier V3 acceptance remains scoped to its 288 synthetic/preservation
  checks; overlapping suites are not counted as additional measured attempts.
- Reproduced seven generated report files byte-for-byte and verified all nine
  published Git blobs. Independent derivation checks 12,505 API rows, 5,727 file
  rows and 7,882 summaries, preserving original 8,100 API / 900 file slots.
- Reviewed all post-V3 helper differences: optional empty library metadata,
  explicit skipped-control wording and the prepared-test evidence-root lookup.
  The independent report verifier remains byte-identical to accepted V3.

### Provenance boundary and decision

Historical source/dist reads resolve to 368 tracked files and 28 build outputs
captured before freeze release, checked against immutable Git blobs and recorded
before/after inventories. Runtime, executable and installed artifact identities
are independently rechecked. Of 9,019 tool-tree file/link entries, 9,018 still match.

One 234-byte root Vitest cache changed during post-freeze integration tests:
`node_modules/.vite/vitest/da39a3ee5e6b4b0d3255bfef95601890afd80709/results.json`.
Original SHA256:
`9ec9db1985fba10baf825f6e7e1380c23b743a7a44aef3596e10c9d75e1ae3d7`.
Original bytes are absent from the final sealed inventory. Parent first replay
correctly rejected this difference; failed replay and changed bytes are preserved.
Subsequent contract replay explicitly retains that single recorded identity and
does not claim its original bytes freshly rehashed. Accept measured/report
outcomes with this limitation because all other byte/role/chronology checks and
independent outcome/semantic checks pass. Full executed provenance stays partial;
this cache is separate from the 24 missing historical originals. Future campaigns
should preserve recorded tool-tree bytes before running integration checks.

Parent actual acceptance is sealed separately at
`/data/tmp/opencode/synvista-co-a-gap-parent-actual614-review-01/`:
623 entries (622 regular files / one synthetic symlink). Manifest SHA256
`ff1802f5c0c9a23dcd12d69c0dc7fa7f999cec9df7de5acd47fbe16b56d0da21`;
checksum-file SHA256
`caaa4c02bbe335233707bfec4fcf9242f04f3e237858d43ac7c87b578a4f3165`.
The parent supplement is `experiments/core-ownership/reports/PARENT-GAP-CLOSURE-2026-11-15.md`.

### Integration validation

Parent checkout checks and their exact receipts are recorded separately in
`/data/tmp/opencode/synvista-co-a-gap-parent-integration-01/`. Completed at
2026-11-15T03:32:53Z: root `check`, `build`, `pack:check`, `fixtures:check` and
`test` passed (61 tests); private build/typecheck, Node tests (157 passed), Bun
tests (156 passed / one skipped / zero failures) and package dry-run passed.
Integrated report verification passed; 83 helper/fixture identities, 98 frozen
implementation/oracle/schema/test/lock identities and nine published report blobs
match accepted bytes. Final documentation formatting/diff checks and commit are
recorded before the separate integration seal; verification output stays outside
that root. The measured evidence and accepted review roots remain sealed.
Qualification stays seven closed / nine partial / three blocked. All 38 new
browser engine controls skipped; native Safari, 24 original artifacts and exact
exclusive-host memory remain unavailable. CO-D #38 retains storage selection.
No measurement retry, push, PR or promotion to `dev`/`main`.

## 2026-11-15 — Separate committed evidence report

Report publication follows implementation/audit commit
`006532968f9ca2261b0f45ac32d288dbf4c1f570`. Exact independently verified report
bytes copied to `experiments/core-ownership/reports/gap-closure-2026-11-15/`:
614 totals, 12,505 API rows, 5,727 file rows, 7,882 summary rows, 383 sequential
executed process intervals. Outcomes 331 pass / 52 fail / 231 skip. Requirement
statuses remain seven closed / nine partial / three blocked within their stated
scopes. `acceptance.json` binds report hashes, completed actual controls, root/
private integration checks and parent acceptances; README highlights all 38 new
browser controls skipped and the 24 exact missing historical pins.

The report copy is byte-identical to external `followup-actual-v4-01/report/`;
formatter exclusion preserves its hashes. This commit is deliberately separate
from implementation/audits. Final all-evidence sealing occurs only after every
writer finishes; verifier output stays outside the sealed root. Seal digests
belong to the final delivery, avoiding a self-referential report/manifest cycle.
Parent original518 and V3 synthetic acceptance remain scoped; final actual614/
integration approval is not invented.

Committed-byte verification caught automatic CRLF-to-LF normalization of all four
CSV files in initial report commit `493092219e93a7798407782080bc27b566b9334a`.
Preserve that commit and external `report-git-blob-check-01.json`; apply `-text`
only to this report's CSVs and re-add original hashed bytes in a corrective report
commit. Verify actual Git blobs against working/source hashes before completion,
not only the working tree. No report values or measured evidence change.

## 2026-11-15 — Hardened follow-up acceptance and report derivation

Scope: audit-only integration after frozen `c14ca98` matrices and all promised
dependent original audit/control stages completed at machine UTC
2026-11-15T02:24:32.471841+00:00. Measured source/build copied before release;
external `followup-freeze-release-01.json` binds the completed gate and actual
acceptance. Earlier helpers, failed controls, original outcomes and parent seals
remain preserved. No measurement retries, release promotion, push or PR.

Decisions and contracts:

- Exact nonempty source/dist/runtime/tool and installed inventories replace
  subset rehashes. Require real role-bound private/root/npm trees, Node/Bun
  metadata and executable consistency, compiler/browser command roles, exact
  tar-installed-source/build membership, generated declaration/page bytes and
  shared-host scope. Before/after equality alone cannot detect shared omissions.
- Source/build/setup/plan/admission/cell clocks are checked where recorded.
  Retained build has no timestamps; invented fields reject. Retained outer UTC
  restores the original 200 ms process-wall tolerance; browser uses 20 ms.
  Historical PATH/per-spawn resolution, inventory-completion and installed/bundle
  timestamps remain unavailable; immutable producer order is corroboration only.
- Browser timing requires finite nonnegative clocks, process-bounded monotonic
  reception, near-event nonoverlapping API starts and disjoint sums within body.
  Successful capacity requires three root file stages and all 19 writes/19 reads.
  Legitimate nested overlap is retained; file/table timings never add to API totals.
  Rejected/interrupted operations preserve states, null completed durations and
  zero file-duration lower bounds; process-liveness intervals are separate.
- Report verification imports no writer logic: authenticate embedded audit
  objects against hashed source files; reconstruct all 614 identity/resource/CPU/
  sampling rows and every API/file row; check full CSV schemas/values; independently
  recompute summary populations, medians, sums, states and sequential chronology.
  Original interrupted slots derive from authenticated audit/raw reception.
  Final-process CPU and sampled-tree CPU retain separate scope columns.
- Sealed original byte identities and independent scalar expectations are
  comparison inputs only. All 20 successful follow-up browser capacity cells
  match; historical success never replaces a failed/skipped follow-up cell.

Observed implementation limits: retained 19 pass / 8 fail / 3 skip; browser
22 pass / 6 fail / 38 skip. All 38 new browser ownership/identity controls were
admission-skipped and remain unqualified. Combined 614 cells: 331 pass / 52 fail /
231 skip; 383 sequential executed process intervals. Native Safari, 24 missing
original artifacts and exclusive-host exact memory remain blocked; broad
lifecycle/browser host/profile/seed qualification remains partial.

Preserved audit-only corrections: V3 rejected legitimate empty optional Node
`nghttp3`/`ngtcp2` version strings. V4 permits optional empty strings but retains
engine semver, string-type, before/after, executable digest and role checks. Red/
green regression captured before correction. First actual report mutation run
hit a 120-second tool deadline; partial output preserved and fresh audit-only run
passed with a 600-second watchdog. No measurement was rerun or rescored.

Validation before integration: V4 source controls 38/34 invalid rejected;
installed/chronology 43/37; timing 52/47; telemetry 14/11; basic 7/5; original
report preservation five checks; prepared identity/gate 76/70; report contracts
22/21. Actual controls: legacy 19/15, whole-browser 134/68, provenance 52/44,
identity 44/44, completed-report 22/21. Independent report verifies 614 totals,
12,505 API rows, 5,727 file rows and 7,882 summaries; original 8,100 API/900 file
slots preserved. Parent original518 and V3 synthetic acceptance are separate;
final parent actual614/integration approval is not claimed.

Affected paths: `experiments/core-ownership/scripts/audit-followup.py`,
`report-followups.py`, `verify-followup-report.py`, `compare_original_identities.py`,
source/installed/timing/telemetry/report/actual-evidence controls, and preserved
`frozen-original/` plus parent timing fixtures. Audit-v2 resource arithmetic and
the IPC validator remain byte-identical. Root/private integration checks and
separate report publication are recorded with their actual command receipts in
the permitted evidence root, then included in the final all-evidence seal.

Post-freeze integration validation completed at 2026-11-15T02:47:37Z: root
`check`, `build`, `pack:check`, `fixtures:check`, `test` passed (61 tests).
Private build/typecheck passed; Node 157/157; Bun 156 pass/one V8-only skip,
zero failures. Integrated source 38/34 invalid, installed 43/37, timing 52/47,
prepared-identity/gate 76/70 and actual report verification passed. Principal
integrated helper bytes match V4; only the prepared-identity test's evidence-root
lookup changes from external relative location to the permitted absolute root.
The fixture and final report directories are formatter-excluded to preserve exact
hashed bytes. Receipts: external `integration-checks-01/complete.json`.

## 2026-11-15 — Separate nonempty-history/browser follow-up generation

Gate: original `c2161ec` matrices and all seven hardened postmeasurement stages
completed, ending machine UTC 2026-11-15T00:14:34Z. Original capacity outcomes:
98 pass / 12 fail / 190 admission skips; lifecycle 130 pass / 20 fail; probes 40
pass; browser 22 pass / 6 fail. Hardened controls: 118 checks, 97 invalid rejected.
Original evidence and parent reviews remain read-only.

Decisions: explicit retained request controls only persistent consumers/history;
generated follow-up uses request 3. Keep 200 actions/203 scheduled outputs, previous
three full results, 24 history observations, nine post-final-handle-release checks.
Evict before adding the next full result. Independent original-input replay checks
all four positive cardinalities, full equality, revisions and deep freezing.
Cleanup continues if an observer reports corruption. Weak maps and bounded scalar
witnesses retain neither all revision results nor all prepared snapshots.

Browser capacity keeps all 27 phases/full snapshots and adds independent bounded
SHA256/canonical/serialized identities, separate oracle phases, nested file/table
events and streamed bounded receipts. Candidate hashing remains noble; qualification
hash uses a distinct incremental implementation checked against literal vectors,
Node crypto and browser WebCrypto. OPFS observer callbacks cannot disrupt cleanup.
Tiny real-engine cells exercise valid-hash projected bounds/ordinals/citations,
compressed-prefix clipping, preallocation manifests/caps and accepted operations
or selection acquisitions across disposal. Arrow synchronous and Parquet asynchronous
lease semantics are explicit. Original full fixture cells remain in the new plan.

Provenance: generated page/declarations/configs precede input inventory/compiler
execution; full installed package trees, private/root build/compiler dependencies,
npm tree and resolved runtime/browser executables are recorded. Distinct source and
installed inventories before/after qualification. These are new observations, never
retroactive pins for original evidence. All resource/codec/batching policies unchanged.
Server root-RSS and browser summed-tree-RSS guards remain distinct.

Validation: focused 11 tests pass, including independent hash boundaries and
count-preserving/wrong-revision/mutable/post-release-only history corruptions.
Root/private full checks and separately frozen 30-cell lifecycle / 66-cell browser
qualification recorded after commit. Broader profile/seed/control/native Safari
coverage and exclusive-host memory remain outside these narrower measurements.

Pre-freeze checks: root check/build/pack:check/fixtures:check/test all passed;
private build/typecheck and full Node/Bun tests passed (Node 155/155 at first full
run; Bun 156 pass/one V8-only skip after timing tests were added). Subsequent focused
Node file/prefix/history/hash/timing and Bun history/hash/timing tests passed; final
targeted checks passed after the oracle timer hook. Seven Python contract controls
pass (five invalid rejected). Accepted audit-v2/seal-v2 sources integrated byte-for-
byte, with no changes to the external originals or IPC validator. Review:
`experiments/core-ownership/FOLLOWUP-TEST-REVIEW.md`.

Concrete ordinal finding: browser Parquet payload reconstruction selected only
ordinals in the expected range before mapping validation. Add count/distinct/min/max
ordinal coverage validation before decoding, ensuring an out-of-range projection
rejects as a mapping error instead of yielding an incomplete reconstructed payload.
Frozen browser setup additionally rebuilds from its before-inventory and records
generated page/declaration/config contents before compiling or bundling.

## 2026-11-15 — Isolated CO-A gap-closure implementation

Scope: detached checkout from `bb13baaa8be0e026e46d87697c325bafca8f0d98`;
new evidence only here and
`/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01`. Original worktrees and
historical hashes remain read-only. No release promotion or public biological data.

Decisions and implementation:

- Capacity now demands original-input independent fingerprint, full summary/all
  120 counts, complete geometry DTO with contract tolerances, retained full
  equality/deep freezing before and after final selection release. Oracle phases
  are separately timed. Snapshot is fully demanded/equal/hashed then released;
  identity streams top-level rows. Seeds 11/23/37/51/71 propagate end-to-end and
  unsupported input rejects before generation. Seed-11 content is preserved.
- Arrow caches payload Vector wrappers and one sparse collection view, never
  decoded rows. Recreating full-length sparse arrays on indexed reads caused
  quadratic allocation. Persisted validation/mapping moves inside the existing
  validated store-factory seam, eliminating a redundant validation clone while
  retaining ingress/semantic/projection checks. `arrow-ipc.mjs` is unchanged.
  Parquet snapshot SQL batches 2048 rows and still returns the entire snapshot.
  Index/fingerprint construction now reads the already validated construction
  snapshot; publication retains the store view. Red/green regression: 434 premature
  stored-view reads become zero, while public selection still reads real backing.
- Worker-only `storage-browser` uses OPFS synchronous handles, IPC LZ4 and Parquet
  ZSTD3, close/reopen and hash-verified borrowed copies. Browser/database watchdogs
  remain bounded. Public ESM/readonly declarations are packed and installed
  independently. Browser claims require actual engine receipts.
  One 64KiB write buffer coalesces IPC metadata/padding; exclusive read handles
  cache one 64KiB page and size. Exact-byte boundary tests preserve EOF/bounds.
  DuckDB file statistics remain distinct from adapter hash/copy counters.
- Raw procfs samples record descendants, worker-thread counts, PID/start identity,
  faults/swap, cumulative CPU, duration and cadence. Threads are not summed as
  processes. Failure CPU is a sampled lower bound; cgroup and touched allocation
  controls are separate. Shutdown awaits the real sampling promise and owns the
  child process group. Counters never establish exact retained/exclusive peaks.
  An actual cancellation regression caught an exit-signal parameter shadowing
  AbortSignal; killed attempts now settle and remove their abort listener.
- Campaign freezes 60 cases/300 cells, fixed candidate order, one attempt each,
  clean committed source, fresh build, tracked/build/dependency/executable seals
  and post-run equality. Policy stays 6 GiB RSS, 3 GiB reserve, ≥9 GiB admission,
  100 ms, 300 s/candidate, Node old-space 5120 MiB, DuckDB 512MB/one thread/no spill/
  30 s commands. Overall watchdog covers `60*(5*300000+120000)+build+overhead`.
- Separate tools run unshortened named sessions plus independent replay at
  10k/100k/200k, root-release lifecycle and 100-cycle probes. Python independently
  audits matrix, identities, raw-fd3 phase reconstruction, categories, chronological
  nonoverlap, timing/resource arithmetic and cleanup. Historical
  reacquisition accepts original hashes only; missing IDs/hashes/paths stay open.

Validation so far: independent setup installs/build; first focused 67-test pass;
red/green vector/sparse-view regressions; resource/oracle/plan tests and five Python
audit negative controls. Diagnostic Parquet 200k-heavy passed at 179.115 s /
4.163 GiB sampled RSS; Arrow 100k-heavy after view fix at 82.343 s / 5.121 GiB.
Arrow 200k-heavy still exceeded 6 GiB after construction-view removal: preparation
completed, but full snapshot export reached 6,454,427,648 bytes at 107.199 s.
This remains a capacity failure. Dirty-source
diagnostics are not campaign cells. First browser run found Chrome socket-path
length failure and Firefox timeouts; failed evidence preserved. Final validation
and matrices will be recorded separately.

Test review: `experiments/core-ownership/GAP-TEST-REVIEW.md`. Primary changes:
`adapters/{arrow,parquet,storage-node,storage-browser,files-browser,duckdb-browser}`,
`consumers/{benchmark-input,generate,capacity-oracle,completed-replay,opfs-worker}`,
capacity/resource/campaign/browser/lifecycle/acquisition/seal scripts and tests.
Private tests run serially for bounded Wasm pressure; TMPDIR-aware fixtures and
short ignored local browser socket directories keep artifacts within approved roots.

Precommit validation update: root `check`, `build`, `pack:check`, `fixtures:check`,
and `test` passed again (external `logs/root-*-02.log`; subsequent `root-check-03`
also passed). Private build/typecheck passed; Node 147/147 tests, Bun 146 passed /
one explicit V8-only skip / zero failures. Nine independent Python audit controls
pass; a real 10k Node reference capacity receipt passes the independent raw-event
auditor. New source-only ancillary tools pass syntax checks. Installed-server and
updated browser fixtures are being recorded separately. Historical acquisition
verified 97/121 targets: 24 original artifacts still missing, with exact identity
handoff at `historical/missing-handoff.json`. No source hash was substituted.
Evidence sealing has a separate standard-library verifier: exact path inventory,
file sizes/hashes, symbolic-link targets and manifest/SHA256SUMS agreement, with
missing/extra entries rejected. Verification output must be kept outside the
sealed tree to avoid changing the inventory it checks.
Ancillary auditors additionally recompute raw resource arithmetic and verify
installed browser tarball/executable/extension identities; these checks are
independent of the JavaScript summaries, while retaining sampled-scope limits.

## 2026-11-14 — Parent verification and integration of the full disk campaign

Independently accepted the established seven-case/35-attempt campaign, then
fast-forwarded documentation-only handoff `1fd912a1873ef5a794b9f839f90fe9f065f7c447`
into `feat/internal-alpha-integration`. Measured implementation remains
`8e6f3465783b133bf36bc0102cfd82f4aac82eb1`; the report commits are not new measurements.
Outcome: **32 passed, three failed, zero skipped**, seed 11, sequential fresh
processes, no retries. Arrow / Node 200k balanced is the only fail-to-pass change
from the previous buffer campaign; no prior pass regressed. Its 257.560-second
lifecycle used the new 300-second limit, versus the historical 120-second limit.

### Verification and integration decisions

- Verified the 1,012-artifact campaign manifest and all 1,013 `SHA256SUMS` entries,
  310 measured Git objects, 7,092 isolated installed file/link entries, 399 receipt
  source/build comparisons and 33,264 dependency/extension comparisons.
- Independently reconstructed all 35 cells from receipts and raw fd3/procfs records:
  phase order, category/CPU/RSS arithmetic, interruption bounds, commands/policies,
  PID chronology, canonical identities and the exact seven-case/35-process order.
  Rechecked all nine report tables (68 data rows), all 35 phase-breakdown cells,
  14 host snapshots and 11 successful preflight records with their logs/hashes.
- Confirmed 209 recorded files across 11 successful stores and 32 empty successful
  candidate roots. Rehashed all 57 retained failure files (158,884,731 bytes).
  Reexecuted the reviewed raw-format helper against the matching parent dependency
  graph: native IPC/LZ4 decoding and Parquet/ZSTD footer results match all 57 original
  results. This is a separate execution, not another independent parser or capacity
  attempt. Successful files had already been disposed; their recorded identities
  match across Node/Bun 10k and the original disk smoke.
- After integration, confirmed all 57 source/build files, 4,752 runtime/extension
  files and 7,092 installed file/link entries match the measured graph. Only the
  four handoff Markdown files changed; this parent record additionally updates
  `DEVELOPMENT.md` and `experiments/core-ownership/CAPACITY-DISK-2026-11-14.md`.
- The first parent verifier used exact equality for floating-point category sums;
  differences below 4e-15 seconds required the existing 1e-8-second arithmetic
  tolerance. The original helper/failure and corrected successful run are preserved.
  No campaign receipt or reported measurement required correction.

Recomputed case wall **1,233.280 s**, candidate lifecycle sum **1,218.549 s** and
outside-candidate runner time **14.732 s**. Accounted CPU is **1,490.468 s**, including
**642.890 s of failed-process procfs lower bounds**. Worst sampled RSS is
**6.270 GiB**; the external observer's maximum gap is **8.570 s**. Nested file stages
remain nonexclusive within API totals. Existing retained-result equality/full-layout
assertion gaps at capacity scale remain explicit; focused fixtures cannot establish
those missing assertions retroactively. Five-seed/all-host, browser disk/native
Safari, controlled memory and historical biological/acquisition gates remain open;
CO-D #38 retains storage selection.

Parent integrated validation passed `npm run check` (format, workspace types and
test types), `git diff --check`, independent campaign/report audits and the raw-file
recheck. Final documentation formatting is checked separately. The isolated
campaign's 43 Node / 42 Bun passes plus one V8-only skip remain attributed to its
preflight; this parent integration adds documentation only.

Parent evidence:
`/data/tmp/opencode/synvista-co-a-disk-campaign-parent-review-2026-11-14-01`.
Campaign manifest SHA-256:
`b77f9145241b3d109df5984cabe02eea8fdb6c201c1bab2918ef171e543aa52e`;
campaign `SHA256SUMS`:
`f1ffe4c573434b6004338578c5f24390b1a0522581a20209215748018adcd552`.
The campaign report contains the full resource/failure/file-stage tables and
receipt pins; the parent directory preserves independent helpers, integration
identities, raw-file recheck and validation logs. No capacity retry, push or PR.

## 2026-11-14 — Isolated corrected compressed-file capacity campaign

Measured exact clean detached `8e6f3465783b133bf36bc0102cfd82f4aac82eb1`, including
the reviewed loader correction `2467b53`. Worktree:
`/data/tmp/opencode/synvista-co-a-disk-campaign-clean-2026-11-14-01`; new evidence:
`/data/tmp/opencode/synvista-co-a-disk-campaign-rerun-2026-11-14-01`.
This result commit changes documentation only. Main checkout remained reserved
for parent; no runtime changes, nested agents, pushes or PRs.

Independent locked offline root/private installs, verified extension copy and fresh
build; all installed links resolve within this checkout. Frozen policy: 6 GiB RSS,
3 GiB reserve/admission ≥9 GiB, 100 ms target, 300 seconds/candidate, Node 5120 MiB
old-space, Bun no V8 flag; DuckDB 512MB/one thread/no spill/30-second command watchdog.
External case watchdog is `5 * 300000 + 120000 = 1620000 ms`; total 4h, with a
separate 180-second build limit. Only owned process groups eligible for termination;
no supervisor timeouts occurred. Fresh processes do not establish cold I/O or host
exclusivity. Btrfs native filesystem compression and nearly exhausted swap disclosed.

Executed exactly the established Node 10k/100k/200k balanced/evidence-heavy cases,
then Bun 10k balanced: seed 11, five sequential candidates, one attempt/cell, no
retries. **32 passed, 3 failed, 0 skipped** versus 31/35 buffer results. Arrow 200k
balanced changes timeout→pass; no prior pass regresses. Remaining failures:
Arrow 100k heavy timeout in pinned materialization; Arrow 200k heavy RSS during
preparation; Parquet 200k heavy RSS during snapshot export (previously preparation).
Both nested file-write/read stages completed before all failures. Completed totals
stay null on failure; partial phases and conservative elapsed bounds survive on fd3.

Case wall **1233.280 s**, candidate lifecycle sum **1218.549 s**, runner overhead
**14.732 s**. Accounted CPU **1490.468 s = 1057.048 user + 433.421 system**:
**847.578 s** successful process CPU plus **642.890 s** failed procfs lower bound.
Worst sampled RSS **6.270 GiB**; observer maximum gap **8.570 s**. Counters overlap
and are never summed; nested file stages are not added to API totals.

Successful file stores: **209 files across 11 inventories**, native IPC LZ4_FRAME
and Parquet ZSTD level 3. Node/Bun 10k identities match each other and original
disk10k files: 19 files, **1,502,198 Arrow / 464,261 Parquet bytes** per store.
All 32 successful candidate roots empty after disposal. Retained failed files:
**57 / 158,884,731 bytes**; all independently parse/decompress in post-run raw audit,
but remain partial process evidence, not successful stores. Actual OS paths,
device/inode/hash inventory and Parquet NODE_FS positional I/O/READ_PARQUET plans
support file-backed execution. Arrow remains eager decoded vectors plus JS indexes.

Validation here: root check, experiment build/typecheck, **43 Node passes**;
**42 Bun passes + 1 existing V8-only skip**. Fixture integrity: 3 manifests,
0 errors, 18 unavailable external artifacts. Parent's prior 108 Node / 61 root
tests were not redundantly rerun. Unchanged focused tests create/clean hardcoded
`/data/tmp/opencode/co-*` paths outside the two requested roots; this narrow
preflight isolation deviation is disclosed. Campaign files use receipt roots.
Final documentation root check and diff check passed.

Independent raw-derived verification: **310 tracked files**, **7092 installed
file/link entries**, **399 receipt source/build comparisons**, **33264 dependency/
extension comparisons**, executables, policies, phase/category/CPU arithmetic,
PID sequentiality, success canonical identities and cleanup. Initial reporting
mistook Node/Bun hash-map insertion order for byte drift; all 4752 key/value pairs
were equal. Preserved initial failure/report/helper; a separate report-only helper
corrects that comparison. No measured source, receipt or capacity attempt changed.

Report `experiments/core-ownership/CAPACITY-DISK-2026-11-14.md` contains full tables,
failure attribution, verification counts and receipt pins. Summary SHA-256:
`78ac3eb74978be73f13652a7cdcf88420dd0d43177c0c01867b8f08f33856243`.
Measured-source seal:
`35346967ba4d49c58ceb4bf430b6c3d333da4b4b60ec44dc27bac67cab4bd34f`.
Evidence manifest includes raw receipts, scripts/logs and failed private files;
its final hash is returned after commit to avoid circular pins.

Open requirements: unchanged runner checks two full independent selections, but
retained request-3 materialization is only awaited/unwrapped and layout output is
only ribbon count. Focused fixtures check full retained results/geometry; those
capacity-scale assertions cannot be inferred from receipts. Five-seed/all-Bun/
full-host/lifecycle, browser disk/native Safari, controlled retained/process-tree
peak-memory and historical canonical/biological acquisition remain open. Main
raw/capture availability is distinct from this isolated fixture record. Format,
compression, timeout and source differences prevent controlled speed ranking.
No storage winner or production adoption; CO-D #38 retains the decision.

Affected files: this record, new `CAPACITY-DISK-2026-11-14.md`, experiment README
and disk note. Historical reports/receipts remain unmodified; parent independently
verifies and integrates the documentation-only handoff.

## 2026-11-14 — Parent verification and integration of compressed file storage

Fast-forwarded the isolated implementation commits through `3be2a39`, followed by
the reviewed Arrow loader correction `2467b53`, into `feat/internal-alpha-integration`.
Parent review covered the native codec configuration and pinned writer workaround,
actual filesystem paths, decoded working-set ownership, canonical cardinality and
projection checks, borrowed-file cleanup, retained revisions/operation leases,
declarations, runtime identities and non-double-counted processing/file telemetry.

Independently verified 213 original evidence artifacts, 337 sealed source/build
files, 4,752 dependency/extension hashes, 115 final installed graph hashes and
2,637 installed host hashes. Recomputed all ten 10k-balanced smoke cells' identity,
phase/category/CPU arithmetic, codec/file inventories and empty disposal directories.
Documented host-receipt source differences were confirmed. The disk report now
includes per-candidate process CPU alongside lifecycle/API timing and sampled RSS.

Review reproduced one loader defect: a compressed IPC length prefix changed from
27989 to 1 still loaded successfully. Sent the narrow fix back to the same isolated
subagent; reviewed its logical decoded-byte count check and raw-file regressions.
The independent parent probe now rejects it. Verified 47 correction artifacts,
62 corrected installed graph hashes and 3,302 installed dependency hashes; original
sealed evidence remains intact. This fixes persisted-format admission without
changing canonical semantics, compression settings or ownership contracts.

Installed private dependencies independently with the locked offline command and
rebuilt. All 4,752 dependencies and 57 original smoke source/build hashes matched
before correction. After correction all 62 corrected installed graph hashes match;
56/57 original smoke hashes match, with only `adapters/arrow-ipc.mjs` changed.
The original `7cb2f7d` smoke remains attributed to that source. No corrected-loader
capacity rerun or full 35-attempt campaign is claimed.

Parent evidence: `/data/tmp/opencode/synvista-co-a-disk-parent-review-2026-11-14-01`;
source/evidence pins and detailed review boundaries are recorded in
`experiments/core-ownership/DISK-STORAGE-2026-11-14.md`. Root build/check/package
dry-runs and 61 tests passed; private build/typecheck passed. Main-checkout fixture
integrity passed with 3 manifests, 0 errors and 0 unavailable artifacts. The
isolated checkout's 18-unavailable record remains accurate for its location;
available raw/capture hashes do not close historical canonical acquisition gates.
Final integrated experiment suite: **108 Node passed, zero failures/skips**;
targeted file/prefix/decoded-ownership/timing suite: **40 Bun passed, one existing
V8-only skip**, zero failures. Runs were sequential; `integration-tests.json`
records commands, exit status, elapsed time and log hashes. Final root check and
diff checks passed. These are functional integration checks, not capacity reruns.

Remaining limits: eager decoded Arrow vectors, browser disk implementation, native
Safari, 100k/200k/five-seed capacity/lifecycle and controlled retained/process-tree
memory qualification. Shared-host smoke establishes no storage/performance winner;
CO-D #38 retains the decision. Parent integration changes only this record and the
disk report; substantive code/test changes remain the isolated commits.

## 2026-11-14 — Correct Arrow IPC decoded-length admission after parent review

Scope: isolated disk-storage worktree, starting at `3be2a39`. Parent's raw-file
probe changed a legitimate compressed buffer's decoded-length prefix from 27989
to 1 and refreshed the delivery hash. `loadFiles` accepted the malformed file and
returned the exact canonical snapshot, so valid-data round trips did not detect
the format-validation gap.

Cause and decision: pinned lz4js 0.2.0 `decompress(frame, length)` allocates the
claimed length, then clips its returned array when the decoder writes past that
allocation. Comparing the returned array's length to the claim cannot detect an
undersized prefix, including zero. Use `decompressFrame`'s logical output-byte
count instead, with the same bounded `Uint8Array(length)` and existing 1GiB
per-buffer admission limit. The writer correction, LZ4 framing, valid `-1`
fallbacks and canonical semantics retain their existing contracts. Published npm
tarball integrity and byte-identical installed source were verified; a separate
codec probe confirms count behavior with undersized/exact/oversized destinations.

New public file regressions alter only the raw eight-byte prefix, refresh SHA-256,
and cover positive-too-small, zero, too-large, and valid mixed compressed/`-1`
files. They check exact valid snapshot, specific rejection, owned-copy cleanup and
all borrowed-file identities. Parent reproduction and both runtimes demonstrate
red then green. Initial Bun red control exceeded its default 5s test timeout;
preserved evidence, explicit 30s test-local timeout, then the expected two
behavioral failures before correction. Runtime resource policy is unchanged.

Correction evidence is separate:
`/data/tmp/opencode/synvista-co-a-disk-prefix-correction-2026-11-14-01`.
The original `7cb2f7d` capacity smoke and receipt pins remain measurements of the
original loader. This corrected loader is newer and **not capacity-remeasured**;
no capacity or whole-host matrix was run for this correction. Original sealed
evidence was not modified. The disk report's correction section records final
targeted/installed checks and hashes. Self-review used `review-testing` directly,
without nested agents; parent independent review remains the integration boundary.

Validation: requested file/prefix/decoded-ownership/timing suites **41 Node passed;
40 Bun passed, 1 existing V8-only skip**. Experiment build/typecheck, root check and
diff checks passed. Independently packed/installed focused corrected-loader and
decoded-ownership suites **5 Node / 5 Bun passed**; **62** installed source/build/
test hashes match, **3,302** installed dependency hashes recorded. New evidence
includes the parent red/green probe, raw-prefix red/green receipts, source-semantic
probe and self-review. No full 104-test suite was needed for this local validator
change; existing complete file behavior remains covered by the targeted suites.

Affected files: `experiments/core-ownership/adapters/arrow-ipc.mjs`, new
`test/arrow-file-prefix.test.mjs`, `DISK-STORAGE-2026-11-14.md`, and this record.

## 2026-11-14 — Private compressed OS-file Arrow/Parquet adapters

Implemented in the requested detached worktree based on `2803cf8`; main checkout
reserved for parent review/integration. Core stays host-neutral and production
packages remain scaffolds. `experiments/core-ownership/DISK-STORAGE-2026-11-14.md`
records official sources, codec rationale, memory contracts and timing boundaries.

Decisions and consequences:

- Keep DuckDB-Wasm 1.32.0 / engine v1.4.3 EH and its verified 3,045,039-byte Parquet
  extension. Real OS-file probe proves NODE_FS positional I/O and native ZSTD
  level 3; separate writer/reader workers, one compute thread, 512MB/no spill,
  existing 30-second command watchdog. Per-file actual runtime I/O counters.
- Add private exact npm alias Arrow 21.2.0 plus lz4js 0.2.0 for LZ4_FRAME IPC;
  preserve Arrow17 required by DuckDB/legacy browser. A raw probe found Arrow21's
  writer advertises compressed rather than uncompressed lengths (2383 vs 600000).
  Narrow pinned subclass correction; independent raw-format regression prevents
  same-library round-trip false confidence. No external gzip envelope.
- Batch Arrow mapping/writing, fresh FileHandle positional reader, decoded vector
  working set/index inventory; no full serialized file, canonical-row mirror or
  reconstruction cache retained. Parquet queries read disk views, with transient
  single-table DB encoding staging and bounded IPC batches. Load validates full
  canonical payload and every projection before publishing immutable handles.
- Host adapter owns temp files; borrowed sources copied OS-to-OS before async work.
  Selection/operation leases retain original revisions; disposal blocks new work
  and final release cleans private files. Capacity killed-process artifacts remain
  in explicit candidate diagnostic directories. File identities include sizes,
  SHA-256, device/inode/filesystem type; OS caches/Btrfs compression disclosed.
- Capacity defaults to new Node/Bun file candidates. Preserve 300s, 6GiB sampled
  RSS, 5120MiB Node old-space, 3GiB reserve, 100ms sampling and full 200k cap.
  fd3 nested file write/read/cleanup details are nonexclusive within API phases;
  never double-count in totals. Hash full installed dependencies plus new helpers.
- Browser installed checks remain explicitly legacy buffer paths; no browser disk
  or Safari qualification, storage winner or full campaign claim.

Validation: red file-preparation and nested-timing fixtures preceded changes.
Fresh-process writer/reader, OS files, compression metadata, cross-batch ordinals,
corruption/truncation, projection mismatch, borrowed ownership, cleanup, full
literal/scan/geometry and retained revision tests pass on Node; targeted Bun
file/adapter/session/timing tests pass. An initial Bun run exposed a Node-only V8
abort fixture and missing-pipe spawn-error handling; fixture explicitly skipped
on JavaScriptCore and pipe handling corrected. Failed receipts preserved.
Root build/pack dry-runs, 61 tests and check passed. Fixture integrity exited 0
with 0 errors and 18 unavailable external artifacts in this isolated worktree;
this is not biological data availability/qualification. Exact final
suite/installed-host and post-commit capacity evidence is recorded below.

Pre-commit final experiment suite: **102 Node tests passed**, build/typecheck
passed; **50 Bun tests passed, 1 explicit V8-only skip**. Root check passed again.
Locked offline reinstall with the new private lock succeeded. A final borrowed
manifest aliasing check passed after capturing only scalar manifest fields.
First independently installed host receipt `hosts-01`: Node packed, positive/
negative/source declarations, Chrome and Firefox passed; Bun packed/direct TS
hit the old 240-second aggregate host timeout. Preserve those failures and use
`3 * 300000 + 60000` for the three-candidate aggregate supervision going forward.
The future source-freeze generator also distinguishes current compressed Node/Bun
configurations from legacy browser/byte variants; historical manifests are unchanged.
Final mapping review found batch-local comparison could overlook extra citation
rows outside canonical ordinal ranges. A real compressed-file red/green regression
now checks total canonical table cardinality before comparing each batch (both
formats). This preserves the previous whole-table mismatch check under batching.
Decoded ownership review found Arrow's native `-1` uncompressed-buffer fallback
keeps views into serialized batch bodies, retaining their compressed siblings.
A failing buffer-owner regression precedes detaching decoded vector buffers at
the file-reader boundary. This makes the zero-retained-serialized-bytes inventory
literal rather than hiding serialized body retention inside decoded vectors.

Final evidence (measured clean commit `7cb2f7d40a0974c770046d00464fb1a429ae75d4`):

- Full experiment **104 Node tests passed**, build/typecheck passed; final targeted
  Bun **52 passed / 1 V8-only skip**. Final independent installed file/ownership/
  timing suite **37 Node passed / 36 Bun passed / 1 V8-only skip**; all 115 recorded
  graph hashes match. Root check and diff checks passed for this result record.
- `hosts-02` passed Node packed, Bun packed/direct TS, positive/negative/source
  declaration expectations, Chrome and Firefox. Its 73 unchanged code hashes match;
  the two storage modules predate final cardinality/decoded-ownership strengthening.
  Final packed regressions cover those changes; browser tests remain legacy paths.
- Only requested sequential **Node/Bun 10k balanced, seed 11: 10 passed, 0 failed,
  0 skipped**, no capacity retries. Node/Bun case wall **10.613/11.540 s**; Arrow
  lifecycle **2.629/2.623 s**, sampled RSS **0.390/0.417 GiB**; Parquet lifecycle
  **5.368/6.470 s**, sampled RSS **0.757/0.798 GiB**. Detailed disjoint API and nested
  file timings are in `DISK-STORAGE-2026-11-14.md`; nested values are never added.
- Both hosts wrote identical per-format file hashes/sizes: **19 Arrow files,
  1,502,198 bytes (LZ4_FRAME)**; **19 Parquet files, 464,261 bytes (ZSTD level 3)**.
  Zero retained serialized-file bytes, explicitly inventoried decoded working sets,
  matching full snapshot/output identities, and empty owned roots after disposal.
- External `smoke-audit.json` verifies **337** sealed source/build files, **4,752**
  installed dependency/extension entries, executable hashes, **57** source/build
  hashes per receipt, all-cell identities, phase arithmetic, codec/I/O evidence and
  cleanup. External `artifact-sha256.json` pins preserved probes/failures/logs/receipts.
  Exact receipt/tarball pins and host-version boundaries are in the disk note.
- Shared host/Btrfs compression/uncontrolled cache and nearly exhausted swap prevent
  ranking. Full 35-attempt/100k/200k/five-seed coverage, browser disk/native Safari,
  controlled memory and biological/acquisition gates remain open for parent review.

Test review (`review-testing`, self-review, no nested agents): retained independent
oracles and real format/I/O checks; split corruption from truncation, added
multi-batch and file admission/existing-destination regressions. Integration
workflows intentionally test ownership across operation/disposal boundaries.

Affected files: private `adapters/{arrow,arrow-ipc,files-node,storage-node,parquet,duckdb-node,duckdb-worker}`,
`scripts/{capacity-process,capacity-timing,qualify-capacity,qualify-storage-hosts,storage-identities}`,
private manifests/declarations, file/timing tests, README/amendment/STORES and new
disk implementation note. Historical source-sealed result ledgers unchanged.

## 2026-11-14 — Raise capacity timeout to 300 seconds for disk-backed work

At the maintainer's request, set the private runner's per-candidate
`resourcePolicy.timeoutMs` to 300000 before starting compressed Arrow/Parquet
implementation in a fresh isolated subagent/worktree. This is the whole candidate
process limit. The separate database command watchdog remains 30 seconds. RSS
6 GiB, Node old-space 5120 MiB, host reserve 3 GiB, 100 ms sampling and the
200,000-feature cap retain their current values.

Update the README and amendment's current-policy descriptions. Historical
2/4/6 GiB receipts and result reports retain the 120-second limit they measured.
Affected runtime file: `experiments/core-ownership/scripts/capacity-process.mjs`.
Validation: root `npm run check`, 16 timing/admission tests and `git diff --check`
passed. Existing timeout behavior is exercised with a short fixture-specific
deadline; the campaign default is now 300 seconds.

## 2026-11-14 — Require compressed on-disk Arrow and Parquet

Maintainer clarified the next implementation target after the 6 GiB rerun: both
storage candidates must use real on-disk files with compression enabled. Record
this as a pending requirement in the experiment amendment and README. Existing
buffer-backed measurements remain historical evidence for their measured source;
they do not qualify the requested file-backed configurations.

Implementation consequences: host adapters own file write/reopen/read/cleanup;
retaining or reloading an entire file as the primary in-memory file buffer does
not satisfy the target. Bounded working buffers are measured explicitly. Select
and verify supported codecs/settings before implementation; none is selected by
this note. Preserve canonical semantics and independent fresh-reader round trips.
Extend per-implementation timing to include compression/write and reopen/read/decode
alongside API operations; record disk sizes, RSS and storage/cache conditions.
Browser support requires its own explicitly qualified file-backed path.

Affected records: `experiments/core-ownership/AMENDMENT-2026-11-14.md`, its README,
and this development record. Runtime implementation and benchmark rerun are pending.
Validation: root `npm run check` and `git diff --check` passed for this documentation
change.

## 2026-11-14 — Verified isolated 6 GiB capacity and per-implementation timings

Integrated the clean subagent commit
`e5111b5d6bb3112efe5d72660feb3b5651ccfdc3` unchanged. Seven cases/five candidates
ran sequentially, seed 11, no retries, with isolated worktree/dependencies/build
and fresh processes. The host remained shared. Historical 4 GiB documentation was
first committed as `3d3b4af` to provide the clean baseline.

**31 passed, 4 failed, 0 skipped**, versus 29/6 under 4 GiB. New passes: Parquet
100k evidence-heavy and typed compact 200k evidence-heavy. No prior pass regressed.
Arrow 100k-heavy timed out in pinned materialization; Arrow 200k-balanced timed
out in preparation; Arrow/Parquet 200k-heavy hit the RSS guard in preparation.
All attempts record monotonic process elapsed time, and successful attempts have
21 named phases; failed completed totals remain null with partial progress kept.

Case wall **729.461 s**, candidate lifecycle sum **728.088 s**, accounted CPU
**850.442 s** (615.221 user/235.221 system; failed CPU sampled lower bound).
Maximum sampled RSS **6.013 GiB**. The RSS guard and Node old-space both changed;
one-seed shared-host timings are diagnostic, not controlled old/new comparisons.

Parent verification: **293 artifact checksums**, **357 receipt source/build hash
comparisons**, **299 tracked files**, **5,731 installed entries**, seven new/prior
receipt pairs, progress/phase/category/elapsed arithmetic and procfs CPU. Integrated
build/source hashes match the measured worktree. Test review found no blocking
issues in scope; parent experiment build/typecheck and **30 targeted tests** passed.
Root `npm run check` and `git diff --check` passed for the integrated result record.

`experiments/core-ownership/CAPACITY-RSS6G-2026-11-14.md` records RSS, lifecycle and
completed-processing matrices, failure attribution, evidence pins and limits.
External `summary.json`, `summary.md`, `phase-breakdown.json`, raw receipts and
observations are under `/data/tmp/opencode/synvista-co-a-rss6g-rerun-2026-11-14-01`.
The clean detached measurement worktree remains available separately. README and
amendment point to the new report; historical ledgers and unresolved qualification
gates retain their claims. CO-D #38 keeps the storage decision.

## 2026-11-14 — CO-A 6 GiB guard and failure-preserving processing timings

Requested implementation in detached worktree based on `3d3b4af`, isolated from
the parent's checkout. Private experiment only; canonical semantics, independent
oracles, feature cap, operation ordering and live outputs are preserved.

- Raise sampled RSS guard to 6 GiB and Node old-space to explicit 5120 MiB. Keep
  reserve 3 GiB/admission ≥9 GiB, sampling 100 ms, timeout 120 seconds, DB limits
  512MB/one thread/no spill/30-second watchdog. Old-space and RSS are distinct;
  nominal 1 GiB headroom is not guaranteed.
- Extract the bounded subprocess helper; monotonic spawn-to-close wall time on
  every attempted process, null for preflight skips. Dedicated fd 3 synchronous
  phase events preserve progress independently of stdout and failed worker exit.
- Sequential awaited API phases separate processing from independent oracle and
  harness overhead. Complete totals only on success; failed partial phases and
  interrupted elapsed lower bounds retain explicit provenance. Worker-body scope
  excludes static imports/final output; process lifecycle includes them. Tiny
  telemetry costs and unattributed gaps are disclosed, not subtracted silently.
- Receipt hashes cover both new helpers. CPU rules remain successful cumulative
  resourceUsage versus sampled failure lower bounds. No memory-counter addition,
  candidate cache, per-query telemetry, timing ranking or storage selection.
- Dependency setup uses root and package-local offline locked `npm ci`, separate
  install/build directories, plus the verified local Parquet extension copy.

Validation before the implementation commit: **30 targeted tests passed**,
including 14 focused deferred-async/progress and short real subprocess
success/rejection/RSS/timeout/heap-abort/preflight/spawn-error cases, existing
admission tests and Arrow/Parquet/completed-session behavior. Bun fd 3 fixture
smoke passed. Experiment build/typecheck, root `npm run check` and diff checks
passed. Self-review using `review-testing` split mixed-scenario tests; no remaining
blocking findings. Both offline installs succeeded; all 5,731 installed-file/link
entries match the baseline, excluding seven baseline-only Vitest/Vite cache files.
The seven-case/35-attempt
seed-11 campaign is run only after commit with clean status and a fresh logged
build. External evidence under
`/data/tmp/opencode/synvista-co-a-rss6g-rerun-2026-11-14-01` records actual outcomes;
the parent integrates result documentation separately. Historical 2 GiB/4 GiB
evidence is untouched. Changed budget/instrumentation and shared host prevent
controlled timing comparison. Full seed/host/acquisition qualification stays open.

Files: `experiments/core-ownership/scripts/{qualify-capacity,capacity-process,capacity-timing}.mjs`,
`test/{capacity-timing.test,capacity-worker-fixture}.mjs`, experiment README/amendment.

## 2026-11-14 — CO-A 4 GiB capacity rerun resources

At the maintainer's request, a subagent reran the seven previous cases against
`6aa7f4251a187d1ed1dcc1921d0521bde43a8543`: Node 10k/100k/200k balanced and
evidence-heavy, plus Bun 10k balanced. One experiment build; five candidates per
case, seed 11, sequential, no retries. The 4 GiB RSS guard, 3 GiB host reserve,
100 ms sampling, 120-second timeout and Node 3072 MiB old-space setting were held
fixed; measured code and database settings were unchanged.

**29 passed, 6 failed, 0 skipped**, versus 23/12 under 2 GiB. Six prior RSS failures
now pass, with no prior pass regressing. Remaining failures: two timeouts, two RSS
guard exits and two explicit V8 heap OOMs. Total case wall was **672.791 seconds**;
accounted CPU **784.154 seconds** (559.838 user, 224.316 system), with failed-cell
CPU a sampled lower bound. Maximum sampled RSS was **4.229 GiB**; successful
200k-heavy row controls reached **3.988/3.935 GiB** kernel high-water.

`experiments/core-ownership/CAPACITY-RSS4G-2026-11-14.md` records the resource
matrix, exact evidence paths/hashes, comparison and limits. The amendment/README
point to it; `qualification-amended.json` preserves historical 2 GiB receipts.
External evidence is under
`/data/tmp/opencode/synvista-co-a-rss4g-rerun-2026-11-14-01`.

Validation: parent independently verified 271 artifact-manifest checksums, 343
receipt source-hash comparisons, all seven new/prior receipt pairs, 106 tracked
experiment files and executable/dependency/extension hashes. Commands, policies,
success identities and resource arithmetic match raw receipts/procfs observations.
Root `npm run check` (formatting, workspace and test typechecks) and
`git diff --check` passed.

Full-process RSS includes harness/input/snapshot/oracle resources. Nonexclusive
host, one seed, nearly full swap and sampled counters limit interpretation; the
external observer had a 2.979-second maximum gap. Full seed/host capacity,
controlled retained/peak instrumentation and acquisition gates remain open. CO-D
#38 retains the storage decision.

## 2026-11-14 — Raise CO-A capacity RSS guard to 4 GiB

At the maintainer's request, increase `rssCeilingBytes` from 2 GiB to 4 GiB in
`experiments/core-ownership/scripts/qualify-capacity.mjs` so future capacity
attempts can use the larger process-memory allowance. With the 3 GiB host reserve,
preflight now requires at least 7 GiB available host memory. Sampling remains
100 ms, timeout 120 seconds, and the dataset cap 200,000 features per revision.

Updated `experiments/core-ownership/AMENDMENT-2026-11-14.md` to distinguish the
current guard from historical 2 GiB attempts. Existing receipts and their runner
hashes remain historical; fresh capacity receipts are required for 4 GiB results.

Validation: root `npm run check`, runner syntax check, both amendment-cap tests,
and `git diff --check` passed. Capacity workloads had not yet been rerun at that
point; the subsequent 4 GiB rerun is recorded above.

## 2026-11-14 — CO-A amended storage qualification (#34)

### Scope and decisions

- Continue the authorized implementation on `feat/internal-alpha-integration`,
  starting at `92e4e17188849f214ab08554e9a4b3263e7158d6`.
- Import the private `experiments/core-ownership` subtree from reviewed derivative
  `b88c129a64641071672996e94638a05dcb53fe03`; preserve historical ledgers and licenses.
  Do not treat the unmerged experimental API as a product dependency.
- Reconcile live #33/#34 November 14 amendment with S1 #2/S3 #4. Keep the full
  canonical schema, independent literal/oracle expectations, diagnostic ordering
  and geometry tolerances. Cap campaign inputs at 200,000 total features per
  revision; required synthetic sizes are 10k/100k/200k, five fixed seeds.
- Add actual Arrow vector storage and Parquet-backed DuckDB queries, pinned to
  Arrow 17.0.0 / DuckDB-Wasm 1.32.0 (engine v1.4.3). Use named Node/Bun and browser
  EH worker deployments, one compute thread, explicit hash-pinned Parquet extension.
  JS retains validation/fingerprint/reconstruction/layout responsibilities.
- Preserve full UTF-16 identity/order, absent/null, negative zero and recursive
  metadata with tagged payloads plus numeric/key/evidence projections. Persisted
  loads validate both canonical payloads and all query/citation mappings before
  publishing handles. Copy delivered bytes before awaiting engine startup.
- The common experimental completion seam awaits results and disposal. Sessions
  preserve canonical setup, 100/100 two-consumer revision actions, provenance
  deltas and previous-three retained history. Independent complete-output replay
  stays outside timing. Module startup remains excluded in calibration receipts.

### Validation and evidence

Targeted red/green regressions demonstrated and fixed altered persisted Arrow
bounds, altered Parquet citation links, caller mutation during asynchronous load,
and async session setup/revision-delta mismatches. Independent full literal and
240-request corpus checks pass on the storage adapters. Build checks the generated
schema and mechanically awaited literal derivative; strict typechecks pass.

Independent standards/spec reviews additionally found Buffer-slice aliasing,
mutable lookup failures, ignored preparation options, unleased asynchronous
disposal, and nonindependent retained-history checking. Public regressions first
failed, then passed with owning byte copies, frozen diagnostics, fixed-config
rejection/types, per-operation engine leases, and original-revision oracle checks.
Run/generator admission is now tested through the entry points; session producers
share the revision-delta builder while oracle expectations remain independent.

The first independently packed host run passed Node, Bun packed/direct core TS,
Chrome, Firefox and positive/negative/source declarations. A new source-pinned run
adds completed-session replay and memory/timer capability calibration. A 10k
balanced capacity attempt passed the five principal storage families. Final
receipt identities and completion statuses are in
`experiments/core-ownership/qualification-amended.json`.

Reviewed installed run `synvista-co-a-amended-hosts-03` passed all available host
entries and strict declaration checks, with completed-output replay and calibration.
Its executed source/consumer hashes match the final tree. Seven capacity receipts
also match final executed hashes. The ledger records `handoffReady: false`, the
actual failed capacity cells and unavailable gates. Final documentation-only edits
are recorded separately from the installed tarball's original README bytes.

After review fixes, the experiment's complete Node suite passed **67 tests**, and
Bun passed **16 targeted adapter/session/admission tests**. Both independent review
axes reported no remaining blockers in their findings; `REVIEW-AMENDED.md` records
the scope and corrections. These capacity attempts used a 2 GiB sampled RSS ceiling,
3 GiB host-memory reserve and 120-second process timeout; exhaustion/timeouts are
preserved as failed attempts, never silently removed or treated as universal
candidate infeasibility.

Reviewed-source seed-11 capacity: Node 10k balanced/evidence-heavy and 100k
balanced passed all five principal families; Bun 10k balanced also passed all five.
Node 200k balanced passed row/combined typed/compact controls; Arrow timed out and
Parquet exceeded the RSS guard. Both 100k/200k evidence-heavy attempts exceeded
the RSS guard across all five families. Mandatory-control failures leave CO-A
capacity incomplete. The sampled guard includes harness/input/oracle resources
and is not a controlled candidate-memory measurement.

Root typechecks/build/package dry-runs, 61 tests, fixture integrity and formatting
passed; 18 converter tests passed. Root browser smoke: Chromium and Firefox passed;
Playwright WebKit could not launch because libavif16/gstreamer dependencies are
missing. This harness failure is separate from the native Safari qualification gap.

### Qualification limits and handoff

- Missing historical external context, SO review and biological/T03 evidence keep
  acquisition/representative gates open; verified Git archives do not replace them.
  Current raw/capture fixture bytes do pass integrity checks; the missing locked
  approval and canonical conversion receipts remain distinct prerequisites.
- Native Safari is unavailable on this Linux host. Chrome heap counters are
  approximate/main-renderer only; Firefox/native-live-allocation and controlled
  process-tree peak evidence are unavailable. No retained/peak-memory verdict.
- Capacity is bounded, nonexclusive correctness work; nearly exhausted system
  swap prevents treating it as controlled performance evidence. Required full
  capacity/seed/host/lifecycle coverage remains explicitly tracked.
- No storage winner, Rust implementation, production adoption, PR, push or release
  promotion. CO-D #38 owns the storage decision after qualification gaps close.

### Files to check

`experiments/core-ownership/AMENDMENT-2026-11-14.md`, `adapters/`,
`consumers/{benchmark-input,completed-session,completed-replay,storage-corpus,storage-calibration}.mjs`,
`scripts/{qualify-storage-hosts,qualify-capacity,freeze,acquire-extension}.mjs`,
`src/{core,layout}.ts`, package manifests and the public behavior tests. Root
`.prettierignore` excludes generated async corpus bytes and local evidence.

## 2026-11-08 — Repository initialization

### Scope

Initialize SynVista as a local TypeScript workspace for the planned extraction of ShinySyn visualization. Create package scaffolds for the host-neutral core and browser renderer, with build/type-check/format commands and an extraction roadmap.

### Decisions and rationale

- **npm workspaces:** use the installed package manager and a single lockfile for a small workspace. Package declarations and root scripts are the source of truth for build commands.
- **Two initial packages:** core and browser are already distinct runtime environments. Add parsing, Shiny, CLI, and MCP packages with their first implementations rather than empty package trees.
- **ESM and declarations:** compile source with explicit package exports and bundled `.d.ts` files. Ship source with the compiled files so declaration/source maps resolve when packed.
- **Strict TypeScript:** exclude ambient DOM/Node types from core, and opt the browser package into DOM libraries. Runtime validation will accompany the real data contract.
- **Bootstrap status:** entry modules are intentionally empty, versioned `0.0.0`, and marked private while the interface is being designed. Build success establishes packaging infrastructure, not visualization parity.
- **Source-of-truth seam:** biological data and derived layout remain separate. Coordinate, identifier, provenance, and best-hit semantics must be settled with fixtures before porting the existing R and JavaScript behavior.
- **Branch flow:** the initial scaffold seeds `main` and `dev`; subsequent feature work starts from `dev` and integrates there before release promotion.

### Files to check for future changes

- `package.json`, `package-lock.json`, and `tsconfig.base.json`: workspace tooling.
- `packages/*/package.json` and `packages/*/tsconfig.json`: package exports and runtime type environments.
- `docs/architecture.md`: proposed seams, source map, and implementation milestones.
- `docs/name-check.md`: registry observations and unresolved namespace ownership.
- `AGENTS.md`: contribution instructions; implementation history belongs here instead.

### Validation performed

- `npm install`: completed and produced the workspace lockfile; the install-time audit reported zero vulnerabilities.
- `npm run check`: formatting and type-checking passed for both workspaces.
- `npm run build`: both packages emitted ESM JavaScript, declarations, and maps.
- `npm run pack:check`: both dry-run package inventories contained the intended compiled files, source, README, manifest, and license.
- Node ESM imports of `@synvista/core` and `@synvista/browser`: succeeded through their package exports without setting up browser globals. These modules are scaffolds, so this check does not exercise rendering.
- Validation environment: Node.js `24.19.0`, npm `11.17.0`, TypeScript `7.0.2`, and Prettier `3.9.10`.

### Next milestone

Capture reference Shiny payloads, specify the canonical coordinate/identifier contract, and implement the core plus parallel macro-rendering vertical slice. Add behavior tests with that functionality.

## 2026-11-09 — Alpha objective and contract interview

### Scope

Review the extraction roadmap through a staged design interview before publishing the next milestone's specification and execution tickets. Work starts from `dev` on `docs/alpha-specification`; the interview remains in progress.

### Confirmed decisions and rationale

- **Primary objective:** a reusable, host-neutral synteny library governs trade-offs. Browser, Shiny, and agent interfaces consume shared biological semantics and operations.
- **Compatibility:** intentional corrections to legacy behavior are permitted when explicitly justified and covered by fixtures. Historical implementation behavior is evidence, not an unconditional acceptance standard.
- **Planning depth:** fully specify the next deliverable; describe later milestones through objectives and dependencies. Specifications and execution tickets belong in GitHub Issues.
- **First outcome:** an internally usable alpha for a TypeScript developer supplying a validated dataset, rendering a parallel macro view, and selecting a block through either the chart or core-backed programmatic operations.
- **Delivery evidence:** reproducible fixtures, behavioral tests, a runnable browser demo, and independent packed-package consumers. Verify two independent charts, updates and selection, disposal, input immutability, and document supported environments and limitations.
- **Biological responsibility:** upstream tools discover synteny. SynVista imports, validates, selects, summarizes, and displays supplied relationships; any derivation of displayable blocks requires explicit rules and preserved provenance.
- **Alpha input:** canonical datasets, accompanied by reproducible reference-fixture conversion. A production MCscan importer is separate follow-up work after the contract is proven.
- **Comparison scope:** one pairwise comparison per dataset, including self-comparisons. Query and subject are roles, not genome assembly identities.
- **Selection scope:** one selected block at a time, with chart/API selection, explicit clearing, keyboard access, visible focus, and accessible labels. Detailed result and update semantics remain open.
- **Reference fidelity:** biological geometry and selection semantics govern acceptance. Visual redesign is permitted; reference screenshots are supporting evidence.
- **Dataset contents:** include chromosomes, genes/features, anchor pairs, explicit blocks, and provenance. Preserve seed/lifted distinctions and source membership; fixture conversion supplies blocks under documented derivation rules.
- **Filtering:** all valid supplied blocks are eligible for rendering. ShinySyn's 30-gene-per-side cutoff belongs to an explicit reference-conversion option rather than implicit core behavior.
- **Reference evidence:** alpha completion requires captured R-produced payloads from execution of the pinned ShinySyn reference. Use Pixi to manage the installation environment; source reconstructions alone do not establish parity.
- **Rendering research prerequisite:** the user prefers Canvas or WebGL for performance and requests deep research into alternatives before implementation. SVG is not the agreed browser backend. Backend choice and performance targets remain open; the subsequently confirmed core/browser boundary is recorded below.

### Domain records and remaining decisions

`GLOSSARY.md` records agreed domain vocabulary. Later entries below capture confirmed coordinate/identifier rules and rendering criteria; block and anchor contracts, selection results, exact fixture coverage, and detailed execution dependencies remain under discussion. No executable biological contract or published tickets are implied by this record.

### Rendering research scope

Investigate native Canvas 2D, WebGL/WebGPU toolkits, and hybrid rendering against parallel macro ribbons and later dot/micro workloads. Separate primary-source capability evidence, local workload observations, and unmeasured performance hypotheses. Backend selection remains a user decision after workload, platform, correctness, accessibility, and performance acceptance criteria are agreed.

`docs/architecture.md` now records the open backend decision and the confirmed Pixi-managed reference capture requirement. Pixi environment management and the PixiJS rendering library are unrelated choices.

Local read-only checks confirmed Pixi `0.77.1` is available. The R capture environment has not been provisioned. Reference-file counts and a reconstruction of the 30-gene filter inform the workload investigation, but neither is an actual R payload capture or a rendering benchmark.

### Validation performed

- Confirmed a clean worktree before creating the documentation branch from `dev`.
- `npm run check`: formatting and both workspace type-checks passed after adding the initial glossary and interview record. This validates documentation formatting and the existing scaffolds, not the proposed alpha behavior.

### Files to check for future changes

- `GLOSSARY.md`: agreed domain vocabulary only.
- `docs/architecture.md`: extraction roadmap and reference-source map.
- `DEVELOPMENT.md`: confirmed interview decisions and implementation context.

## 2026-11-10 — Rendering evidence and agreed evaluation constraints

### Scope and decisions

Complete the requested primary-source rendering study and continue the alpha-specification interview. `docs/research/rendering-backends.md` records toolkit capabilities, source contradictions, reference workload observations, an initial shortlist, and a proposed benchmark protocol. No rendering backend has been selected or implemented.

The user confirmed Q15–Q18:

- **Core boundary:** core produces backend-neutral geometry and biological selections. Browser adapters own Canvas/GPU resources, visual picking, labels, and interaction. Backend changes must not change biological results.
- **Environment target:** desktop Chrome, Firefox, and Safari on their supported operating systems, including Linux Chrome/Firefox, without experimental GPU flags. Evaluate integrated graphics and graceful degradation; exact browser/OS versions remain to be specified.
- **Study scale:** real reference scenes plus 100, 1,000, and 10,000 visible macro ribbons at DPR 1/2 with two simultaneous charts. Separately investigate 100,000/1,000,000 dot points for future views. These are experiments, not promised release capacity.
- **Hybrid interface:** Canvas/GPU graphics can use HTML controls, labels/tooltips, and a synchronized accessible block list. Pointer, keyboard, and programmatic selection share one semantic result.

### Research implications and remaining decisions

Native Canvas 2D, ZRender/Canvas, and PixiJS/WebGL are the approved benchmark candidates, not selected production dependencies. Inverted-ribbon filling/picking and translucent ordering are admission checks. Platform-specific WebGPU availability prevents assuming a WebGPU-only backend will meet the agreed desktop target. Source review cannot establish a performance winner.

The user subsequently confirmed Q19–Q22:

- **Candidate gate:** compare native Canvas 2D, ZRender/Canvas, and PixiJS/WebGL; measure WebGPU separately where available without flags. Choose the simplest candidate satisfying correctness, accessibility, support, and performance requirements. Custom GPU work requires a demonstrated need.
- **Initial acceptance workload:** 1,000 visible ribbons per chart, two simultaneous charts, DPR 2, on a recorded integrated-GPU machine. Targets are p95 hover feedback at most 50 ms, selection feedback at most 100 ms, and first usable display at most 1 second from validated input. The precise measurement protocol remains to be specified; these are unverified acceptance targets, not measured capabilities. The 10,000-ribbon case is a stress experiment rather than guaranteed capacity.
- **Navigation scope:** alpha includes fit-to-container and resizing. Research measures pan/zoom to inform later navigation work; alpha does not require that interaction.
- **GPU fallback:** if a GPU backend is selected, provide tested Canvas fallback on GPU initialization failure, preserve geometry and selection semantics, expose the active backend, and document reduced performance. Runtime context-loss recovery requires a separate explicit acceptance case.

Exact test environments, timing protocol, runtime-loss recovery details, and the biological contracts remain open. Reference capture still requires a Pixi-managed R environment; no installation or capture has occurred. `docs/architecture.md` points to the evidence note and preserves the implementation/proposal distinction.

### Files to check for future changes

- `docs/research/rendering-backends.md`: dated evidence, toolkit qualifications, benchmark protocol, and proposed ticket dependencies.
- `docs/architecture.md`: accepted boundaries and open rendering choice.
- `DEVELOPMENT.md`: approved scope and implementation status.

### Validation performed

- Confirmed reference input counts and source-derived filter counts with read-only Python inspection; the filter reconstruction is not an R payload capture.
- Confirmed float32 coordinate collapse with a local Node arithmetic check; this is not a GPU rendering test.
- Verified Pixi availability and read-only CLI help. The installed version is `0.77.1`.
- `npm run check`: formatting and both workspace type-checks passed after research consolidation.
- `git diff --check`: passed. All 70 research source-note references resolve to definitions.
- Validation covers documentation and existing scaffolds. No rendering benchmark, R capture, dependency installation, or production implementation was performed.

## 2026-11-10 — Canonical coordinates and identity decisions

### Confirmed scope and rationale

The user approved Q23–Q27, including the explicit refinement that overlapping features remain valid:

- **Coordinates:** canonical intervals are zero-based and half-open, with length `end - start`. Bounds must be nonnegative safe integers. Annotation-feature and block spans must have positive length; alpha rejects zero-width sites. This is an explicit domain restriction rather than a claim that all BED records require positive width.
- **Feature meaning:** canonical records are annotation features with explicit kinds such as gene, transcript, or unknown. Preserve the supplied identity and one contiguous span; gene/transcript hierarchies and exon structures are later work.
- **Identity scopes:** sequence identifiers are unique within an assembly. Feature identifiers are unique within an annotation set tied to an assembly. Query and subject reference an assembly and annotation set; a self-comparison can use different annotation sets. Display names are not identity.
- **Length versus extent:** full sequence length is optional and distinct from the observed feature extent. Use supplied full lengths when available; explicitly identify observed-extent views otherwise. Reject coordinates exceeding known full lengths.
- **Strict canonical validation:** return structured diagnostics for invalid datasets, identifying record, field, and reason. Duplicate IDs within a namespace and unresolved references are errors. Core neither silently repairs nor discards records. Valid unmatched features remain present without fabricated partners.
- **Overlaps:** overlapping annotation features, including same-strand overlaps, are valid. Overlap does not imply duplicate identity.

### Source-of-truth boundaries

`GLOSSARY.md` captures biological vocabulary without implementation details. ADR 0001 records the half-open/legacy-compatibility trade-off and alpha positive-span restriction; ADR 0002 records separate assembly/annotation/role identities. `docs/architecture.md` distinguishes these confirmed semantics from remaining anchor, block, selection, and ordering questions. Runtime schemas, parsers, and operations remain unimplemented.

### Affected files and validation

- `GLOSSARY.md`, `docs/adr/0001-canonical-half-open-intervals.md`, and `docs/adr/0002-assembly-annotation-and-role-identities.md`: approved vocabulary and durable contract decisions.
- `docs/architecture.md`, `DEVELOPMENT.md`: confirmed scope, remaining questions, and rationale.
- `npm run check`: formatting and both workspace type-checks passed. `git diff --check`: passed. These checks cover documentation and the existing scaffolds; no biological operations have been implemented or tested.

## 2026-11-10 — Block, orientation, and region semantics

### Confirmed decisions

The user approved Q28–Q32:

- **Block boundaries:** each canonical block connects one contiguous query interval and one contiguous subject interval, each on one reference sequence. Both intervals retain ascending genomic bounds. Explicit conversion splits multi-sequence source groups into separate blocks and retains original group provenance.
- **Orientation:** block orientation supports forward, reverse, and unknown, independently of feature strand. Preserve supplied orientation or document its derivation rule; insufficient evidence remains unknown. The renderer must distinguish and label unknown orientation rather than silently presenting it as forward. Feature strand may also be unknown.
- **Sequence order:** each role supplies its order, defaulting to its sequence-list order. Layout and updates preserve it; sorting is explicit. A self-comparison can use different query/subject orders.
- **Region membership:** default to fully contained annotation features; expose positive-width overlap as an explicit option. Do not clip or modify feature coordinates. Half-open intervals merely touching a boundary do not overlap, and region membership is separate from declared block membership.
- **Empty input:** structurally valid empty collections are accepted, with empty summaries and a rendered empty state. Unknown length with no observed feature extent stays unavailable rather than becoming a fabricated span.

### Rationale and remaining boundaries

These rules distinguish biological coordinates, correspondence orientation, display order, and selection policy. `GLOSSARY.md` records the agreed terms; `docs/architecture.md` records the alpha semantics. Subsequent decisions on identifiers, selection boundaries, scale, and updates are recorded below; anchor evidence, scores, detailed membership constraints, and remaining lifecycle behavior are still under discussion.

### Affected files and validation

- `GLOSSARY.md`, `docs/architecture.md`, and `DEVELOPMENT.md`: agreed terms, behavior, and interview record.
- `npm run check`: formatting and both workspace type-checks passed. `git diff --check`: passed. No implementation is introduced.

## 2026-11-10 — Dataset identity and selection boundaries

### Confirmed decisions

The user approved Q33–Q37:

- **Identity and revisions:** datasets have explicit identities and revisions. Block IDs are unique within a dataset and survive reordering/filtering independently of array position. Conversion documents ID generation and retains source identifiers separately. Selection references identify the dataset revision they describe.
- **Selection boundaries:** block selection returns the supplied block and declared anchor membership. Region selection gathers features and anchors by bounds under the agreed containment/overlap policy. Geometric proximity alone cannot assign block membership. Legacy Shiny behavior can explicitly call region selection.
- **Scale:** parallel query/subject rows use one shared base-pair scale. Equal spans have equal widths; a shorter total displayed sequence occupies less width instead of being independently stretched.
- **Atomic updates:** validate proposed data/options before replacing state. Invalid updates return structured diagnostics and leave the current valid chart and selection intact, including geometry and indices.
- **Schema version:** a dataset declares its schema version separately from its revision and the package version. Unsupported schema versions are errors; migrations require explicit conversion.

### Reference evidence informing the next decisions

The read-only anchor audit at ShinySyn `0d48d7b9778084a5c3ec5488926e4b49c33c7e8b` found 22,673 pairs present in both seed and lifted files; 705 have different scores between those observations. Two seed pairs are absent from lifted output. Each file is internally pair-unique in the supplied sample, but collapsing both files to one score/source flag would lose evidence. Subsequent pinned JCVI inspection documents upstream mechanisms in `docs/research/anchor-provenance.md`; the sample's generating version, exact score provenance, and causes of its differences remain unverified.

The audit also found 41 source-block-23 lifted anchors inside block 22's region selection. This supports the agreed distinction between declared block membership and regional matches. These are source/data observations, not captured R execution results. Capture must include representative differing scores, seed-only pairs, cross-block regional matches, ties, and unresolved-reference cases.

### Source-of-truth boundaries and validation

- `GLOSSARY.md`: dataset, revision, and selection terminology.
- `docs/adr/0003-declared-block-membership-and-region-selection.md`: the compatibility trade-off and adapter consequence.
- `docs/architecture.md`, `DEVELOPMENT.md`: confirmed contracts and remaining decisions.
- `npm run check`: formatting and both workspace type-checks passed. `git diff --check`: passed. Schemas, operations, adapters, and tickets remain unimplemented/unpublished.

## 2026-11-10 — Upstream anchor provenance findings

### Scope and evidence

`docs/research/anchor-provenance.md` preserves the local anchor audit and pinned JCVI source evidence. Upstream filtering can remove complete groups while output uses separator-only headers; source-group ordinals therefore cannot be assumed to identify corresponding blocks across files. A historical upstream input/output fixture demonstrates the shift. Source inspection also establishes score replacement and recruited-pair tagging at the inspected pin, not the historical sample's generation provenance.

### Contract consequence and remaining decisions

Capture/conversion planning must account for shifted group ordinals and source-specific observations. The user subsequently approved the anchor-pair/observation distinction in Q38–Q42 and verified cross-file mapping in Q43–Q47, recorded below. Concrete conversion rules remain open; upstream inspection does not establish the historical sample's generating version.

### Validation

Primary-source inspection only; no R or JCVI execution, package installation, or production changes. The initial format check found table alignment in the new note; Prettier corrected it. Final formatting, workspace type-checks, and diff checks validate documentation and existing scaffolds only.

## 2026-11-10 — Anchor evidence and selection continuity

### Confirmed decisions

The user approved Q38–Q42:

- **Pair versus observation:** one ordered query/subject feature pair represents the shared relationship. Separate source observations preserve source, raw score, tags, and source-group membership when available. Multiple observations may support the same pair, including differing scores; one score or a mutually exclusive seed/lifted flag cannot substitute for those observations.
- **All matches in alpha:** preserve all matching anchor pairs, alternatives, and ties. Defer one-best-hit reduction until its score-source, missing-score, and tie policies are explicit. Reference fixtures still capture historical ShinySyn one-best behavior.
- **Selection continuity:** after a valid update, retain the selected block if dataset identity and block ID remain present and eligible, refreshing results to the new revision. Clear with an explicit reason when the block disappears, becomes filtered out, or the dataset identity changes. Invalid updates preserve previous state.
- **Paint and hit order:** supplied block order controls painting; the last-drawn matching ribbon wins a pointer hit. Highlighting does not alter hit priority. The accessible list preserves access to occluded blocks.
- **Scores:** preserve raw source values. Interpret numerically only under an explicit documented score definition. Keep alignment/evidence scores separate from derived block metrics; do not compare unrelated values or guess suffix meanings.

### Records and remaining work

`GLOSSARY.md` defines anchor pairs and observations. ADR 0004 preserves the evidence-loss trade-off; `docs/architecture.md` records the confirmed semantics. Subsequent confirmation of observation identity, mapping requirements, membership cardinality, and compact events is recorded below; membership/span constraints and remaining lifecycle behavior still require agreement.

### Validation

`npm run check` passed formatting and both workspace type-checks; `git diff --check` passed. No parser, runtime schema, renderer, or selection operation is introduced; execution tickets remain unpublished pending shared-understanding confirmation.

## 2026-11-10 — Membership-boundary evidence

The targeted source audit found 406 lifted pairs across 98 of 140 groups outside seed-derived block bounds on at least one side. Every endpoint resolves and stays on the expected reference sequence. `docs/research/anchor-provenance.md` records counts, a concrete boundary-crossing example, and the verified sample-specific group correspondence.

This rules out silently assuming that all source members fit seed-derived display spans. The user subsequently approved independent bounds and out-of-span support in Q48, recorded below. The provenance/membership policies in Q43–Q47 were also approved.

The audit was read-only Python over pinned reference files; no R execution occurred. Documentation checks cover the updated evidence note and development record only.

## 2026-11-10 — Provenance, membership, and selection-event contracts

### Confirmed decisions

The user approved Q43–Q47:

- **Cross-file mapping:** identify source groups within their own artifacts. A verified mapping to canonical blocks records its basis; matching group numbers across files is insufficient. Ambiguous groups retain their provenance without invented canonical membership, accompanied by a diagnostic.
- **Membership cardinality:** anchor pairs can belong to zero, one, or multiple blocks through explicit membership records citing supporting observations. Membership is declared and traceable; anchors need not belong to a block and overlapping blocks can share them.
- **Uniqueness:** canonical anchor pairs are unique by ordered, fully qualified endpoints; observations have separate identities. Repeated source rows can become distinguishable observations of the same pair. Reject duplicate canonical pair records; conversion consolidates explicitly without overwriting evidence.
- **Compact selection events:** chart events identify dataset, revision, selected block or cleared state, and change reason. Core resolves the complete block, intervals, orientation, declared pairs, and supporting observations. Hover/highlighting must not repeatedly copy large biological records.
- **Provenance completeness:** support file-derived, manual, and synthetic origins. Reference fixtures require input hashes, source revision, conversion options, and capture-environment details. Unknown producer versions and assembly accessions remain unknown rather than fabricated.

### Records and remaining work

`GLOSSARY.md` adds source artifacts, source groups, provenance, and the agreed membership cardinality. `docs/architecture.md` captures the contracts; subsequent decisions on out-of-span support, unavailable evidence, revision immutability, event behavior, and GPU loss are recorded below. Extent edge cases and remaining API details are still under discussion.

### Validation

`npm run check` passed formatting and both workspace type-checks; `git diff --check` passed. No executable schema or operation is introduced; tickets remain unpublished pending the final shared-understanding confirmation.

## 2026-11-10 — Evidence coverage, immutable revisions, and recovery

### Confirmed decisions

The user approved Q48–Q52:

- **Independent bounds and support:** explicitly associated anchors may lie outside declared block bounds when their endpoints reference the block's respective sequences. Preserve bounds and membership; report endpoints as contained, overlapping, or outside. Neither silent block expansion nor member removal is permitted.
- **Membership coverage:** supplied blocks remain valid when underlying anchors are unavailable, provided spans, references, and provenance are valid. Declare membership coverage as complete, partial, or unavailable so an empty list is not mistaken for complete evidence of no members.
- **Immutable revisions:** changed canonical content requires a new dataset revision. Resizing, styling, hovering, and selection do not change the revision. A reused revision identifier cannot silently substitute different biological content.
- **Committed events:** emit one selection event per committed change, clear, or refresh to a new dataset revision. Re-selecting the current block and clearing an empty selection are no-ops. Invalid requests return diagnostics and preserve the current selection.
- **Runtime GPU loss:** switch to Canvas on context/device loss while preserving dataset and selection, reporting the backend transition, releasing failed resources, and suppressing stale rendering/picking results. If Canvas fails too, expose a rendering error and retain semantic selection controls.

### Affected records and rationale

`GLOSSARY.md` defines membership coverage and immutable revisions. ADR 0005 explains why source membership cannot imply containment and why unavailable evidence is explicit. `docs/architecture.md` and both research notes now distinguish confirmed behavior from remaining conversion/measurement work. Extent behavior for blocks without annotation features needs resolution before layout is fully specified.

### Validation

`npm run check` passed formatting and both workspace type-checks; `git diff --check` passed. Runtime behavior, benchmark execution, reference capture, and ticket publication remain pending.

## 2026-11-10 — Extents and alpha API boundary finalized

### Confirmed decisions

The user approved Q53–Q57:

- **Data extent:** refine the feature-only fallback from Q26. Prefer known full sequence lengths; otherwise derive an explicitly labeled data extent covering supplied features and declared block intervals for the comparison role. Keep the feature-only observed extent separate; neither derived extent represents full sequence length. This permits block-only datasets with unavailable feature evidence to render honestly.
- **Region results:** return separate query features, subject features, matching anchor pairs, and their observations. Both endpoints must satisfy their respective region rules. Preserve unmatched selected features without fabricated partners, carry dataset/revision references, and order results deterministically.
- **Disposal:** disposal is idempotent and permanently ends the instance. Release listeners, observers, scheduled work, and rendering resources; ignore late results. Repeated disposal succeeds harmlessly; subsequent mutations return a disposed-instance diagnostic.
- **Export boundary:** downloadable PNG/SVG export is later work. Alpha verifies validation, layout, rendering, selection, updates, and recovery, preserving reusable geometry and using screenshots as test evidence without adding a production export API.
- **Drafting delegation:** the agent may choose reversible API names, file organization, diagnostic codes, and test mechanics within agreed constraints. Make these choices explicit in draft specifications/tickets; substantive trade-offs or conflicts still require user decisions.

### Consequences and next deliverable

`GLOSSARY.md` distinguishes feature-only observed extent from role-specific data extent. `docs/architecture.md` records the confirmed alpha boundaries. The next deliverable is a consolidated, reviewable set of GitHub issue bodies and an acyclic execution dependency graph, staged locally before final shared-understanding confirmation. Publishing tickets and implementing functionality remain subsequent actions.

### Validation

Documentation checks are recorded with the consolidated drafts below. No runtime schema, capture environment, browser benchmark, or product implementation has been added.

## 2026-11-10 — Consolidated alpha specification and execution drafts

### Scope and source of truth

Completed local publication drafts under `docs/planning/alpha/`: one objective A0, four specifications S1–S4, fourteen execution tasks T00–T13, and a machine-readable issue/dependency manifest. These drafts await the user's final shared-understanding confirmation. GitHub Issues will become the operational specification/task source after publication; local bodies then become a frozen publication snapshot, with issue numbers and relationships recorded in the manifest.

The approved biological/lifecycle decisions remain Q1–Q57. Concrete field/API names, schema mechanics, conversion algorithms, test organization and measurement choices are delegated draft details presented for confirmation. No backend is selected by this plan.

### Draft decisions and rationale

- **Contract seam:** one Zod structural definition derives TypeScript/JSON Schema; semantic cross-record validation remains explicit. Owned immutable snapshots, portable fingerprints and a per-chart revision registry enforce the no-silent-revision-replacement rule without a global dataset store. Feature kind remains an open nonempty designation rather than being restricted to the three interview examples.
- **Evidence seam:** actual pinned R/served-browser capture precedes parity claims. Fixture conversion uses qualified endpoint identity, source-row observations, explicit sequence partitioning and uniquely supported cross-file group mapping. Ambiguity conservatively marks sequence-compatible evidence accounts partial; bad references fail conversion. Source group ordinal equality never supplies membership evidence.
- **Rendering seam:** core owns shared-scale path geometry; browser owns visual picking/resources and the committed per-instance selection. Native semantic controls remain usable through graphics failure. Precommit resource failures can abort an update; postcommit failures preserve the now-observed snapshot while recovering or reporting a rendering error.
- **Event/lifecycle seam:** exact ordering, stale-generation suppression, no-op events, reentrant mutation diagnostics, disposal and revision refresh are specified. The spike exercises these seams minimally; the completed production API repeats their acceptance checks.
- **Evaluation seam:** all three agreed candidates receive identical geometry, controls and workload. Draft measurements require presentation evidence with calibrated uncertainty, explicit repetitions/p95, and the actual integrated-GPU baseline. Native Chrome/Firefox on Linux/Windows/macOS plus Safari on macOS form the proposed functional matrix; final exact versions are frozen before measurement. Engine automation is complementary evidence.
- **Delivery seam:** actual tarballs are installed into clean external Node/TypeScript/browser consumers; workspace import success or dry-run packing cannot prove independent usability. Future commands are marked planned until their owning tasks introduce them.
- **Workflow seam:** remote branches/issues were still empty in read-only checks. T00 records maintainer-authorized remote bootstrap and reviewed planning integration. Task blockers form an acyclic graph; specification closure is evidence tracking, not an artificial prerequisite to starting implementation. T09 owns backend acceptance; T13 owns actual-environment alpha sign-off.

### Review and evidence

A fresh-reader review of S1–S3 correctly reconstructed identity, block-only input, observation mapping, host boundaries and lifecycle behavior. It identified two blocking ambiguities: precommit versus postcommit rendering failure, and coverage propagation from unassignable groups. Both are now explicit; block-result ordering is also specified. A second fresh-reader review found the 19-issue plan coherent, with no blocking contradiction, dependency cycle, missing major acceptance owner, or material scope expansion. Subsequent precision edits clarify filtered mapping references, deterministic key serialization, and per-modality benchmark sample counts.

Checked primary documentation for Zod inference/JSON Schema conversion, portable SHA-256 imports, Pixi locked environments and Playwright's branded-browser limitations. These verify tool capability, not SynVista runtime behavior. No dependency installation, R execution, benchmark, product code, commit, push, PR or GitHub issue write occurred in this drafting work.

### Validation

- `npm run check`: passed Prettier and both workspace TypeScript checks.
- `git diff --check`: passed for tracked changes; a separate planning-file scan checked trailing whitespace in untracked drafts too.
- Manifest validation: all 19 issue titles/bodies, 14 task identities, labels, parent/spec references and acceptance ownership agree. All 20 execution dependency edges are acyclic and match the README's Mermaid graph.
- Planning Markdown scan: all 20 documents have known issue keys, balanced code fences, no placeholder sections and no trailing spaces.
- Two fresh-reader reviews completed; identified contract ambiguities were corrected as recorded above. Required empirical work remains in the execution tasks, not in these documentation/scaffold checks.

### Files to check for future changes

- `docs/planning/alpha/README.md`, `objective.md`, `manifest.json`: scope, approval/publication status, issue inventory and execution graph.
- `docs/planning/alpha/spec-*.md`, `tickets/`: contracts, concrete acceptance criteria and responsibilities.
- `docs/architecture.md`, `GLOSSARY.md`, ADRs and research notes: durable semantics and evidence boundaries; update these when an accepted issue decision changes them.

## 2026-11-10 — Approved alpha plan publication

The user confirmed the consolidated objective, four specifications, fourteen execution tasks and dependency plan for publication to `obenno/synvista`. This approves the specified implementation/test mechanics as well as the previously confirmed interview decisions. Backend selection and empirical acceptance remain evidence-gated tasks.

### Published inventory and boundaries

Created objective A0 as #1, specifications S1–S4 as #2–#5, and execution tasks T00–T13 as #6–#19. Each created number was recorded before proceeding. Applied existing readiness labels to execution tasks: eleven `ready-for-agent`, three `ready-for-human`; objective/specification issues carry no readiness label. All 18 children are native sub-issues of #1, and all 20 blocking edges are native issue dependencies. Generated footers resolve keys to actual issues; #1 includes the complete index and dependency graph.

GitHub Issues are now the operational source of truth. Local objective/specification/ticket bodies remain the frozen approved publication snapshot; GitHub adds an approval header and relationship footer. `manifest.json` records publication/verification status and issue numbers. Updated the planning index, architecture and research-note planning status accordingly.

### Validation and remaining execution

Re-read the full remote inventory and each issue's native blocking dependencies. Verified 19 unique open issues, exact titles/bodies/labels, 18 sub-issues and 20 dependency edges against the manifest; no fallback relationship text was needed. `npm run check` passed formatting and both workspace type-checks; `git diff --check` passed. Local validation also confirmed unique published issue mappings, task labels, body headers/blockers, acyclic dependencies matching the Mermaid graph, and clean planning-file whitespace.

Remote branch bootstrap remains T00 (#6) and requires its own authorization. No commits, branch pushes, PRs, environment installation, R capture, benchmark or product implementation were performed during publication. T00 is the first actionable execution task; T01/T02 remain blocked by it.

## 2026-11-10 — Authorized repository bootstrap (T00 / #6)

The maintainer explicitly authorized publishing the existing scaffold history as remote `main` and `dev`, opening and independently reviewing the approved planning PR against `dev`, and merging that PR after validation. The maintainer separately excluded `chore/agent-skills-setup`; it remains unmerged. Inspection confirmed that `docs/alpha-specification` descends directly from scaffold commit `5a0c87b`, not from the agent-configuration branch.

Published `main` and `dev` at `5a0c87b` without rewriting history. Read-only remote verification confirmed both branches and `main` as the default/release branch. The planning PR is limited to the approved documentation snapshot and this execution record; it does not complete any biological or rendering acceptance gate. T01/T02 remain blocked until the planning review and integration are recorded in #6.

Validation before planning review: `npm run check`, `npm run build`, and `git diff --check dev...HEAD` passed. No CI workflow exists yet; T01 owns meaningful automated checks. Separate standards/spec reviews and the integrated commit/PR will be recorded on #6. GitHub Issues remain the live specification and dependency source; publication bodies under `docs/planning/alpha/` remain frozen.

## 2026-11-10 — T00 planning review checkpoint correction

### Scope and rationale

Addressed the planning spec review's stale bootstrap sentence in `docs/planning/alpha/README.md`. The checkpoint now explicitly describes conditions at publication on November 10, 2026 and points to this file's T00 execution record and live issue #6 for authorization, branch publication, and the required planning review and integration gates. This preserves publication history without maintaining a competing live execution status in the planning index or implying that reviewed integration is complete.

Only the planning index and this development record change. Frozen objective/specification/ticket bodies and the publication manifest remain unchanged; no product behavior or agent configuration is introduced.

### Validation

- Verified the isolated `feat/t00-review-fix` branch starts at planning tip `cff4e6a`, descending directly from the `dev` scaffold `5a0c87b` through `8050cc0`. The excluded `chore/agent-skills-setup` branch is not an ancestor.
- `npm run check`: passed Prettier and both workspace TypeScript checks from the isolated worktree using the main repository's existing executables via `PATH`; no dependency installation was needed.
- `git diff --check`: passed. Byte comparison against `cff4e6a` confirmed all 19 frozen objective/specification/ticket bodies and the manifest are unchanged.
- Documentation-only validation; no product tests were invented or product acceptance claimed. No pushes or GitHub writes were performed for this correction.

## 2026-11-10 — T02 pinned reference execution environment

### Scope, decisions and boundaries

Provisioned an isolated **Pixi environment**, not the PixiJS renderer. The feature
branch/worktree started at integration/reviewed `dev`
`371784afe07a6578a3f86e81fd3de38f3ada01d1`; ancestry was checked before edits.
`pixi.toml` pins Pixi 0.77.1, Linux x86-64, R 4.4.3 and direct R/system/harness
dependencies. Pixi generated `pixi.lock` with exact transitive builds/URLs/hashes;
no lockfile bytes were hand-edited or formatted. Conda-forge supplies every R
dependency; no separately installed CRAN package/global R is required.

`tools/reference/` is the environment command seam. Preparation retrieves the
public ShinySyn repository at
`0d48d7b9778084a5c3ec5488926e4b49c33c7e8b` into ignored `.reference/ShinySyn`,
verifies revision, clean worktree and committed source/input/asset hashes, and
never resets or patches existing checkouts. Neighboring ShinySyn and its
untracked research are untouched. `.pixi/`, `.reference/` and Python bytecode are
additively ignored and excluded from product package output.

Smoke executes the unmodified app via locked `Rscript --vanilla`/Shiny on
loopback, verifies served/readable JS hashes and the UI's actual minified asset,
opens a real HTTP/WebSocket Shiny session and observes its font-size input/custom
message round trip and idle state. R startup/library/namespace paths are
restricted to the Pixi prefix; a hostile inherited R profile/library test proves
the exclusion. The process is reaped before recording log hashes. All raw
messages, warnings, source/input hashes, environment/package inventories,
`sessionInfo()`, commands and artifact hashes are external/ignored reports.
Failure does not produce a success artifact and never refreshes expectations.

This is **environment smoke**, not a biological payload capture or browser JS
execution. No biological action/input transformation was reimplemented or
triggered. T03 owns that work; JCVI/LAST/gffread pipeline execution is outside
scope. Source and instrumentation patch ledgers are empty. Unknown producer
versions/accessions/sample redistribution terms remain null; full input data and
binary captures are not committed.

### Validation performed and actual limits

- Red-before-green command tests observed missing-checkout, changed served asset
  and absent execution evidence failures before their implementation. Four final
  behavioral checks pass: missing checkout; tampered served asset; actual idle
  Shiny execution; exclusion of inherited global R settings. These are real
  environment tests, not dummy scaffold/product acceptance tests.
- Fresh-copy reproduction at
  `/data/tmp/opencode/synvista-alpha/t02-clean-repro`, with no initial prefix,
  source checkout or cache, passed `pixi install --locked --no-config`,
  `pixi run --locked --no-config reference-smoke` and `reference-test` (four
  tests, 4.381 s). Source was fetched over HTTPS independently of the neighbor.
  Cache: `/data/tmp/opencode/synvista-alpha/t02-clean-cache`.
- A separate clean Git clone of implementation `0c634af` at
  `/data/tmp/opencode/synvista-alpha/t02-committed-repro` passed fresh-prefix
  locked install, smoke and all four tests (4.266 s), reusing only the download
  cache. The clone stayed clean; logs are `committed-*.log` in the evidence root.
- Actual inventory: 235 Conda packages, 139 R packages, 22 pinned files and five
  HTTP-served JS assets. App constructed and the unmodified server returned
  `updateChrFontSize: 15`, then idle. No compatibility patch required. Preserved
  warnings: deprecated `useShinyalert()` and help Markdown image embedding lookup.
- `npm ci`, root type-check, build and dry-run pack checks passed. Package
  inventories contain no reference environment/checkout/output. Initial aggregate
  `npm run check` failed solely on Prettier formatting generated `pixi.lock`;
  T01 owns the additive root `.prettierignore` entry and aggregate revalidation.
  Do not reformat the lock. `git diff --check` passed.
- Full execution record, exact versions/hashes, external command-output paths,
  reproducibility commands and remaining limits:
  `docs/research/reference-environment-2026-11-10.md`. External evidence root:
  `/data/tmp/opencode/synvista-alpha/t02-evidence`; final run `smoke-final/`.
- Harness-only initial errors were retained: R base namespace path introspection
  needed public `find.package()`; websocket-client lifetime needed documented
  `contextlib.closing()`. Neither changed upstream code/biological semantics.

### Files to check for future changes

- `pixi.toml`, generated `pixi.lock`: dependency/update/platform source of truth;
  repeat a clean locked smoke after changes.
- `tools/reference/reference.py`, `smoke.R`, `source-pin.json`, `test_smoke.py`:
  checkout integrity, isolated execution and environment-evidence command seam.
- `tools/reference/README.md`,
  `docs/research/reference-environment-2026-11-10.md`: reproducibility, measured
  evidence and explicit T03/biological/browser limits.
- `.gitignore`: ignored environments/checkouts/output; T01's root tooling owns
  machine-generated lockfile formatting exclusion and CI integration.

## 2026-11-10 — Behavioral test and fixture infrastructure (T01 / #7)

### Scope and decisions

- Isolated branch `feat/t01-test-infrastructure`/worktree `t01` started exactly at
  integration/reviewed `dev` commit `371784afe07a6578a3f86e81fd3de38f3ada01d1`;
  verified both ancestry gates before editing. Read live-issue snapshot #7 and
  S1/S2/S4 plus architecture/glossary. No GitHub writes or pushes.
- Pinned tooling: Vitest **5.1.0**, its compatible Vite **8.3.7** peer, Playwright
  Test **1.65.0**, Node declarations **22.20.5**, and tooling-only Zod **4.6.7**.
  Confirmed current primary documentation and npm publisher metadata before
  installation; `tests/README.md` records the sources. Fixture Zod is not a
  biological schema or a production core dependency.
- Public seams were explicitly approved before this task: fixture CLI/hash
  integrity, locked reference execution, core public APIs/independent oracles,
  browser public lifecycle/semantic controls, and independent packed consumers.
  T01 implements only the fixture seam and runner startup. Later owners add real
  product behavior; no empty-module, schema, benchmark or packed placeholders.
- Node-only Vitest and separate Playwright projects have deterministic run modes,
  no retry/focused-only/empty-test success. A separate test/config TypeScript
  configuration contains Node/DOM types; core still inherits ECMAScript-only
  `lib: ["ES2022"]`/`types: []`, unchanged.
- CI checks PRs targeting `dev` (including integration PRs) and `dev` pushes:
  `npm ci`, check/build/pack inventory, Vitest, fixture integrity, pinned engine
  plus system-dependency installation and all browser projects. Actions use exact
  v7.0.0 commit pins/read-only permissions/no persisted checkout credential. CI
  has no absent-command placeholders, timing claims, secrets or R capture hook.

### Fixture contract and important behavior

- `scripts/fixtures/manifest.mjs` is the strict tooling-only manifest v1 source of
  truth. Synthetic/source-inspection/executed-reference classes remain distinct.
  Reference bookkeeping requires hashed pinned source/instrumentation/lock/session
  artifacts, actual-command records, platform/R/package/browser/assets, raw
  messages/results/action logs, role/order/scope/options/witness accounts, and
  explicit transport normalization. T03 must provide actual executed evidence;
  valid bookkeeping cannot establish authenticity or scientific truth.
- Conversion bookkeeping is usable by T05: version/commands/options plus typed
  canonical/diagnostics/correction artifacts. It does not validate biological
  JSON; T04/T05 own semantic validity and real expected operation assertions.
- The compact committed sentinel has hand-authored input and independent expected
  descriptive JSON, not biological output. Expected artifacts require a reviewed
  basis, distinct identity/path and appropriate evidence citations. Checks never
  regenerate, fetch, execute metadata commands or refresh hashes. Unknown flags
  such as `--update` fail. Actual capture/conversion regeneration remains explicitly
  opt-in under T03/T05, with expected/provenance/hash diff review.
- CLI rejects malformed/missing files, non-regular files, invalid UTF-8 JSON,
  duplicate fixture/artifact IDs, inconsistent evidence/capture/conversion links,
  path traversal/backslash/drive aliases, symlinks/ancestor escapes and hard-linked
  artifact aliases. Diagnostics identify path/field, failure and corrective action;
  hash failures show both digests. This is not a hostile concurrent-filesystem
  sandbox. Equal independent file bytes cannot establish independent scientific
  oracles; review remains required.
- Larger artifacts use ignored `.external/<sha256>/<name>` paths with explicit
  retrieval command/required policy. Missing optional data reports unavailable,
  never verified; strict `--require-external` or required metadata makes absence
  fail. Present optional corruption still fails; matching bytes report verified.
  Reviewed expected outputs remain compact/local/required. No external dataset is
  redistributed or fetched. Hashed payloads are excluded from formatting, while
  manifests/docs remain checked. Requested `pixi.lock` exclusion preserves generated
  T02 lock bytes without reformatting; incoming environment ignores are preserved.

### TDD evidence

Used the `tdd` skill and vertical CLI slices, executing failing tests before each
minimal implementation. Observed red examples: missing CLI/hash diagnostic;
missing expected file produced an unhandled ENOENT; evidence relabeling passed;
input-as-expectation and aliases passed; traversal/symlink/hard-link cases passed
or emitted the wrong diagnostic; malformed JSON/empty tree passed or crashed;
external absence/strict status was unsupported; capture/conversion cross-links
passed incorrectly; invalid UTF-8 JSON passed. Each became green via the real CLI
against disposable filesystem copies, not mocks/private-helper assertions.

Browser smoke independently went red when its fixture had only `Starting harness`
and no JavaScript initializer, then green in runnable engines after adding the
page initializer. It tests only runner/engine/page-JavaScript/semantic locator
startup, not a surrogate SynVista renderer. Review of tests removed multi-action
external-status assertions in favor of individual cases; later checks also confirm
failed integrity runs leave manifest/expectation bytes unchanged.

### Validation performed and limits

Environment: Ubuntu **26.04.1**, Linux **7.0.0-38-generic**, x86_64; Node
**24.19.0**, npm **11.17.0**. Clean `npm ci` succeeded; audit reported zero
vulnerabilities. `npm ls --depth=0` resolved all direct exact pins and workspace
links without invalid peer errors.

- `npm run check`: passed formatting, both package type-checks and separate
  test/config type-check. Confirmed formatter keeps manifest/docs in scope and
  hashed expected payloads/external data/`pixi.lock` out of scope.
- `npm run build`, `npm run pack:check`: passed both package scaffolds. Packing is
  dry-run inventory only, not independent consumer acceptance.
- `npm test`: **55 fixture CLI cases passed**, including corruption in temporary
  copies, missing output, evidence/context/conversion inconsistencies, path safety,
  external required/optional/strict/verified/corrupt statuses and read-only checks.
- `npm run fixtures:check` and `npm run fixtures:check -- --require-external`:
  **1 committed synthetic manifest, 0 errors, 0 unavailable external artifacts**.
- `npm exec -- playwright install chromium firefox webkit`: downloaded the exact
  package-associated engines. `npm run test:browser` attempted all three projects:
  Chromium **158.0.8127.18** and patched Firefox **159.0** startup smoke passed;
  WebKit **27.2** (revision **2388**) failed before launch because host libraries
  `libevent-2.1-7t64` and `libmanette-0.2-0` are missing. Full command exits **1**;
  WebKit is **blocked, not passed**. No OS packages installed, skip switches or
  alternate-engine substitutions. CI installs required libraries on Ubuntu 24.04;
  remote CI itself is unrun by this no-push task.
- `git diff --check`: passed before commit. Latest integration merge and final
  post-merge verification are recorded below at handoff.

No biological runtime/schema/renderer/product accessibility/native Safari or
Firefox/performance/packed-consumer acceptance is claimed. The existing empty
core/browser packages remain empty. T02 owns the Pixi/R environment; this task
does not duplicate or modify that implementation.

### Affected files and next owners

`package.json`, `package-lock.json`, `vitest.config.ts`, `playwright.config.ts`,
`tsconfig.tests.json`, `.github/workflows/ci.yml`, ignore files, `README.md`,
`tests/README.md`, fixture CLI/schema/tests, browser harness fixture/spec,
`fixtures/README.md`, and `fixtures/synthetic/integrity/*`.
T03 consumes capture/manifest conventions; T04 adds biological schema/behavior
checks; T05 supplies conversion/independent expected outputs; later owners replace
harness-only coverage with real public behavior without removing its limitation.

### Integration handoff verification

Merged latest integration tip `d2408c1b3b716b569f7b3b89f3d2dfa53df3389b`
(T02 included) into T01 after implementation commit `bda4715`. Resolved append-only
conflicts by retaining **both complete development sections** and all browser,
fixture, `.pixi/`, `.reference/`, and Python cache ignores. No T02 source or lock
bytes changed (`git diff --exit-code feat/internal-alpha-integration -- pixi.lock`
passed). Post-merge `npm run check`, build, pack inventory, **55** CLI tests,
strict fixture check and diff checks passed. Retried every browser project:
Chromium/Firefox passed, WebKit remained blocked on the same two OS libraries;
aggregate browser exit stayed **1**. R environment reproduction remains T02's
record, not rerun or claimed by T01. GitHub CI remains unrun locally.

## 2026-11-10 — T01 integration checkpoint (#7)

### Resolution and preserved boundaries

Integrated T01 `5c0cff5e9de2a22d407fd9e35aa4ac06a4615a7a` into
`feat/internal-alpha-integration` after T02 merge `d2408c1`. The incoming
development log inserted T01 before T02. Moved that entire T01 section after T02
without changing its bytes, preserving the prior integration log as an exact
prefix; appended this checkpoint. No tooling, fixture or biological behavior
changed during integration. T02's generated `pixi.lock`, manifest, source pin,
harness and documentation remain byte-identical. The additive `.prettierignore`
exclusion fixes aggregate formatting without formatting the lock.

### Combined validation and remaining acceptance

- Node **24.19.0**, npm **11.17.0**; `npm ci` passed with zero reported
  vulnerabilities. `npm ls --depth=0` confirmed every direct exact pin.
- `npm run check` passed formatting, both package type-checks and test/config
  types. `npm run build` and `npm run pack:check` passed; packing checks inventory
  only, not independent consumers.
- `npm run test`: **55 tests passed**. Routine and strict `fixtures:check` each
  reported **1 manifest, 0 errors, 0 unavailable external artifacts**.
- Existing integrated Pixi **0.77.1** environment: locked/no-config
  `reference-smoke` passed; `reference-test` passed **4 tests in 4.357 s**. Reused
  the already-provisioned prefix/cache; no new clean-install claim. This is
  environment smoke, not biological capture or browser-JavaScript parity.
- Working-tree and staged `git diff --check` passed before this note. Final
  formatting/diff/ref checks and exact command output are retained externally at
  `/data/tmp/opencode/synvista-alpha/t01-merge.md`.
- Browser smoke was not rerun by the merger: T01's handoff reports
  Chromium/Firefox pass and WebKit blocked on missing host libraries (aggregate
  exit **1**). The isolated reviewer owns diagnosis/fixes. No OS packages or
  reviewer worktrees changed. **#7 remains open** pending browser, independent
  review and actual CI acceptance; no remote CI, product or native-browser
  acceptance is claimed. No pushes or GitHub writes performed.

## 2026-11-10 — T01 isolated test review and WebKit diagnosis

### Scope, findings and minimal corrections

Reviewed handoff `5c0cff5e9de2a22d407fd9e35aa4ac06a4615a7a` (implementation
`bda4715`) on `feat/t01-review-fix` in a separate `t01-review` worktree. Confirmed
integration `d2408c1` was an ancestor before editing. Main integration and the
original T01 worktree were not edited. Read current #7/S1/S2/S4, architecture,
glossary, ADRs and implementation records; read all 55 CLI cases and browser
harness before source/CI. No nested agents, pushes, GitHub writes or issue closure.

Two bookkeeping false positives required correction at the approved public CLI
seam, not at invented product seams:

- A pinned repository path could cite two different source artifacts/hashes in
  one revision and still pass. Source paths must now be unique within that
  provenance record; diagnostics identify the conflicting declaration.
- `nested/.external/expected.json` passed as local/required even though git and
  discovery ignore `.external` directories at every depth. Reserve `.external`
  at the fixture root, where the existing content address/retrieval/required
  policy applies; reject nested aliases before inspecting artifact bytes.

Each literal counterexample was added to `tests/fixtures/check.test.ts` first,
failed because the actual CLI returned **0**, then passed after its single scoped
schema refinement. All existing 55 tests remain unchanged. The two new tests
exercise real files/CLI diagnostics, not private validators or mocks. Updated
`fixtures/README.md` for both invariants and `tests/README.md` with the pinned,
read-only dependency dry-run. No package, engine, lockfile, production API or
browser configuration changes.

### Dependency diagnosis and environmental boundary

The exact loop `npm run test:browser -- --project=webkit` failed repeatedly before
page execution, naming absent `libevent-2.1-7t64` and `libmanette-0.2-0`. Ranked
hypotheses before probes: missing host libraries; mismatched engine cache;
unsupported OS dependency mapping; harness JavaScript error. Pinned Playwright
1.65.0 selects the already installed WebKit 27.2/revision 2388 for Ubuntu 26.04;
the version/OS match and loader/package checks supported only the first cause.

`npm exec -- playwright install-deps --dry-run webkit` performed the documented
apt simulation only and exited **1** with 75 packages in its complete
font/media/dependency plan. A separate minimal apt simulation proposed **3 new,
0 upgraded, 0 removed** packages: `libevent-2.1-7t64` (2.1.12-stable-10ubuntu0.2),
`libmanette-0.2-0` (0.2.13-1), plus transitive `libhidapi-hidraw0` (0.15.0-2).
No sudo, system installation/removal, desktop/config changes or incompatible
library relinking occurred. Parent authorization is still required for any OS
installation; the evidence report supplies the minimal noninteractive command.

An explicitly diagnostic experiment downloaded those exact official Ubuntu
packages without installation, checked SHA-256 against apt metadata and extracted
them only under `/data/tmp/opencode/synvista-alpha/t01-review-evidence/`. A
process-local `LD_LIBRARY_PATH` alone failed because WebKit's bundled launcher
overwrites it; process-local `LD_PRELOAD` of the three matching extracted
libraries let the unchanged WebKit harness pass once. No check was skipped, engine
upgraded, launcher edited or normal command weakened. Removed only the dependency
validation marker automatically created by this probe, restoring the browser
cache's original dependency-check state. The unmodified command then reproduced
the original missing-package diagnostic. This isolated success is **not** a
normal-environment pass, native Safari evidence or renderer coverage.

### Validation and remaining limits

- Clean `npm ci` and `npm ls --depth=0`: exact direct pins/peers resolved.
- `npm run check`, build and dry-run package inventory: passed.
- `npm test`: **57 CLI cases passed**, including both red-before-green regressions.
- Routine and strict `fixtures:check`: 1 manifest, 0 errors/unavailable artifacts.
- Unmodified Chromium 158.0.8127.18 and patched Firefox 159.0 harness smoke: passed.
- Unmodified WebKit and aggregate browser command: remain blocked/nonzero on
  missing system libraries; isolated-library WebKit smoke is labeled separately.
- Both lockfile byte hashes retained: npm
  `204519e1523f862fd2f87f077e781b1cdf1e2b78e3f7b9b87365bb6c7b263f6f`, Pixi
  `cbea7e35d362d85877e185ead5a0570958ca3720ae82d488a4a1fb6a3dcd435e`.
- CI action commit pins resolve to their stated v7.0.0 tags; workflow targets
  dev PRs/pushes with failure propagation. Remote execution remains **unrun**.

No remaining implementation defect was established within this review scope.
Integrity bookkeeping cannot authenticate R execution or scientific expectations;
T03/T05 still own that evidence. Browser smoke tests only engine/page-JavaScript
startup. Product behavior, renderer/native-browser/GPU/accessibility/performance,
independent packed consumers and a fresh R environment run are not claimed.
Latest integration is merged before handoff; final commands, commit identities,
red/green logs and full dependency evidence are recorded in
`/data/tmp/opencode/synvista-alpha/t01-review.md`.

### Authorized minimal install follow-up

The maintainer subsequently authorized the two confirmed OS packages and required
dependencies, conditional on a reviewed no-upgrade/no-removal preview and
noninteractive privilege availability. Recaptured a version-pinned apt simulation
with `--no-remove --no-upgrade`: exactly `libevent-2.1-7t64`
2.1.12-stable-10ubuntu0.2, `libmanette-0.2-0` 0.2.13-1 and transitive
`libhidapi-hidraw0` 0.15.0-2; **3 new, 0 upgraded, 0 removed**. Noninteractive
`sudo -n true` then exited **1**: `interactive authentication is required`.
Stopped without attempting installation, requesting/reading credentials or
changing system configuration. Normal WebKit remains blocked; the prior isolated
diagnostic pass is not promoted to normal acceptance. Latest integration
`5c59232e7c86deac0c26cb86a5743471ed44c1ee` is already merged into this review
branch; its complete development record was preserved as an exact byte prefix.

## 2026-11-10 — T01 review-fix integration checkpoint (#7)

### Reviewed scope and preservation

Accepted the two scoped integrity corrections from `feat/t01-review-fix`
`5bfa3664a9eca1ec37a626bc7031880766703d41` (fix `8e4bf64`): reject contradictory
pinned source-path accounts and nested `.external` artifact aliases. Read the
review and all CLI tests before implementation; both new cases exercise real
files and the public CLI. No outstanding finding within this five-file delta:
`scripts/fixtures/manifest.mjs`, `tests/fixtures/check.test.ts`, fixture/test
READMEs and this record. No product/API or browser configuration changes.

Integrated with `--no-ff` from `5c59232e7c86deac0c26cb86a5743471ed44c1ee`.
The entire previous integration record and incoming review record remain exact
byte prefixes; this checkpoint is appended, with no previous sections rewritten.
The other 71 tracked files are byte-identical, including both generated locks,
Pixi manifest, reference harness/source pin, package sources/configuration and
frozen planning contracts. The clean reference checkout remains at its pin; all
22 declared source/input/asset hashes match. R smoke was not repeated because
its implementation, environment declarations and reference bytes are unchanged.

### Actual integration validation

- Node **24.19.0**, npm **11.17.0**; `npm ls --depth=0` confirms exact pins/peers.
  Existing dependencies reused; no new install or audit result claimed.
- Root `npm run check`, `npm run build`, `npm run pack:check`: passed. Packing is
  dry-run inventory, not independent-consumer acceptance.
- `TMPDIR=/data/tmp/opencode npm test`: **57/57 passed**. Routine and strict
  fixture checks each report **1 manifest, 0 errors, 0 unavailable artifacts**.
- Working-tree, staged and incoming comparison `git diff --check`: passed.
  Final committed-tree checks, parent/ref/cleanliness assertions and full command
  logs: `/data/tmp/opencode/synvista-alpha/t01-review-merge.md`.

### Updated host/CI checkpoint and remaining gates

Parent-provided verified evidence supersedes the historical privilege blocker
above: the user installed `libevent-2.1-7t64` **2.1.12-stable-10ubuntu0.2**,
`libmanette-0.2-0` **0.2.13-1** and `libhidapi-hidraw0` **0.15.0-2**. The parent's
normal integrated all-engine command passed Chromium/Firefox but still failed
WebKit, now naming missing `libavif16` and `gstreamer1.0-libav`. The parent's
read-only preview for these proposes **58 new packages, 0 upgrades/removals**;
expanded installation is **not authorized or attempted**. This merger performed
no OS work or browser rerun. The earlier isolated-library pass remains diagnostic
only, not normal local acceptance; no failure is skipped or masked.

Parent also verified prior CI **42776578558** succeeded for **5c59232**, including
full engine installation/all-three harness smoke on **Ubuntu 24.04**. That run
covered **55** CLI cases, not this review-fix merge's **57**. Fresh merge-head CI
remains pending and required before closing **#7**. Parent owns push, CI watching
and GitHub updates; this merger made no push/GitHub write or issue closure.
Harness, integrity and packing evidence do not establish product, biological,
native-browser, GPU/performance or independent-consumer acceptance.

## 2026-11-10 — Executed R/browser reference capture (T03 / #9)

### Scope and source-of-truth boundaries

Isolated branch `feat/t03-reference-capture`, worktree
`/data/tmp/opencode/synvista-alpha/t03`, started exactly at integration
`e03a52ac396a5fd07a575188e75cdc5787a23389`; ancestry was verified before edits.
Read live #9/S2 and preparation notes. No nested agents, GitHub writes, pushes,
OS installations, core/schema edits or npm dependency changes. T04 owns the
canonical contract; this task supplies reference evidence, not conversion.

- **Actual execution:** `pixi run --locked capture-reference` executes ShinySyn
  `0d48d7b9778084a5c3ec5488926e4b49c33c7e8b` unchanged. Chromium uploads all four
  original sample files, selects all 7 query/381 subject choices in server order,
  and natively clicks exposed macro ribbons. Actual served `synteny.min.js`
  constructs `selected_macroRegion`; the original R observer returns
  `plotSelectedMicroSynteny`. Dot plot is explicitly off; one-best options and
  sequence reversal are logged. There is no reconstructed R transformation.
- **Instrumentation:** passive WebSocket frames and read-only DOM data plus a
  recorded real-session message-method tap forwarding untouched arguments.
  Original directory-app static/UI routing and server are retained. Every run
  repeats the complete app entirely untapped and requires exact browser-result
  equality. Compact `testServer()` runs the same original server, with/without
  its message tap, and requires equal loaded/selected states. Every hook is
  hashed; source patches/compatibility patches are empty; source/input hashes and
  serialized message arguments remain unchanged.
- **Small cases:** 13 self-authored input cases exercise original handlers even
  where the fixed 30-feature cutoff prevents app ribbon selection. A separately
  labeled controlled served-handler replay feeds those exact R messages to the
  real minified functions. It is not claimed as another app round trip.
- **Evidence versus expectations:** raw transport stays separate from a named
  semantic projection preserving every biological column, array order, null,
  score type, warning and error. No biological sorting/removal. Reviewed
  expectations are distinct literal/exact-hash files: 36 compact/21 full
  assertions. Capture/check/tests never update them; explicit staging requires
  existing reviewed expectations and refuses expectation writes.
- **Audit versus conversion:** reconciliation reads original source tokens and
  actual R-produced joined/state/message tables. Shared pairs verify cross-file
  group mappings; matching ordinal labels alone are not evidence. Audit counts
  and outside witnesses do not replace R macro/micro outputs or implement T05.

### Measured behavior and correction handoff

The full app emits 72 ribbons (44 forward/28 reverse), confirming the earlier
read-only reconstruction for the captured options. Native forward/reverse,
block-22 and block-1 clicks emit ascending bounds without an orientation field.
Block 22 off returns 585 query features/704 subject features, 1,554 joined rows,
1,384 paired rows and 41 group-23 pairs; on returns 819 joined/540 paired/6
group-23 pairs. Thus the earlier 41 claim is specifically one-best **off**.

Source reconciliation preserves 22,675 seed/37,889 lifted rows, 37,891 unique
pairs, 705 differing scores, two seed-only pairs and 15,216 L-suffixed tokens.
All 140 group correspondences are supported by shared pairs; 406 lifted members
across 98 groups extend beyond bounds audited from actual R seed joins. Actual
locked `vroom` scores are numeric, including L-containing input; original tokens
remain separate. Numeric ties select first source occurrence. Legacy behavior
also preserves duplicate-row join multiplication and warnings, silently omits
missing references from joins/regions, accepts invalid coordinates, errors on
insufficient/zero-variance/missing-coordinate orientation, and presents eligible
zero covariance as forward. Successful R empty/tiny results can fail in served
JS; those TypeErrors remain recorded. Unequal 295/585 coordinate spans receive
legacy inclusive widths 296/586, then both stretch to 740 SVG units.

Canonical half-open/shared-scale/all-match/strict-validation/unknown-orientation
corrections belong to T05 and separate expected artifacts. Different-annotation
self-comparisons and block-only canonical cases are not expressible in legacy;
they remain explicitly labeled T04/T05 synthetic gaps. Same-annotation self,
reordering, unequal extents, unmatched/overlap, ties/repeats, invalid/missing/
duplicate references, boundary/empty/tiny and degenerate outcomes are captured.
The full coverage matrix and correction checklist are in
`docs/research/reference-capture-2026-11-10.md`.

### Reproducibility and artifact preservation

Two final complete captures, each including tapped/untapped app and compact R,
live at `/data/tmp/opencode/synvista-alpha/t03-release-evidence-1` and
`/data/tmp/opencode/synvista-alpha/t03-release-evidence-2`. Commands used
`PIXI_CACHE_DIR=/data/tmp/opencode/synvista-alpha/t02-clean-cache`,
`PIXI_NO_CONFIG=1`, `TMPDIR=/data/tmp/opencode`, and
`pixi run --locked --no-config capture-reference --output <new-directory>`.
Both semantic files have SHA-256
`11994b1eb52ba760920dccda31c7b51072d2c9c10f82f2cc3ceed2c7ad9eea17`.
Exact canonical-JSON component hashes are compact
`8ba4dd9e4c10647aad4532998260f76059d6d51c89ca17db8448ed2de6dc811b`, app
`4978011d8e8e496189984e0609f8e8ea19c380a11a68dc3246fcb1844c1a15b6`, audit
`1237f7187998564c19f5dd5eee4b75d7eedd3b9fa19b5fc25b657b7d1647029b`.
Raw transport is intentionally session-dependent; final staged run-1 SHA-256 is
`b1a83ae55561f8ab21fe3fd91d90eba12f0e48f48c2a48a839fcc3e2da5edbc4`;
app results `e233d466cd55acf832a8309b31de477d05dd5cb51754d8747dc0d194d657005f`;
R results `96ba6fbbb8ded4e4e1826b19bd46e2a34985f7fb02b3e62003ea883488eeb146`.

Compact self-authored evidence, retained upstream source/notices, environment
inventory and reviewed expectations are committed under `fixtures/reference/`.
Full sample/raw biological results/six app screenshots are 18 content-addressed
external artifacts. Their explicit retrieval verifies bytes without overwriting
changed targets. Store: `/data/tmp/opencode/synvista-alpha/t03-content`.
**Parent must preserve/transfer this store before cleanup**; no public hosting is
authorized or provisioned. Missing optional external data reports unavailable,
never verified; strict checks require retrieval. Unknown historical producer
versions, assembly accessions and sample redistribution terms remain null.
Software MIT permission is not treated as a data license. Retained ShinySyn MIT
2021 obenno notice and readable-JS upstream attributions remain byte-identical;
only retained upstream README/source trees are additionally excluded from format.

### TDD, review and actual validation

Public-command red-before-green cases included absent capture implementation,
missing full-app evidence, unsupported repeat comparison, corrupt content-store
retrieval, absent recorded checker, and Python's numeric `1 == True` comparison
false positive. Exact serialized JSON now preserves types and row order. Tests
also reject reordered biological rows, existing-output overwrite and a
hash-consistent invented null partner. Test review found no blocking issue; tests
use real command/files and independent reviewed literals, not transform mirrors.

Final rerun logs/results: `/data/tmp/opencode/synvista-alpha/t03-handoff-evidence/`.

- `npm run check`, `npm run build`, `npm run pack:check`: passed. Packing remains
  scaffold inventory only, with no reference/cache/artifact files in packages.
- `TMPDIR=/data/tmp/opencode npm test`: **59/59 passed**.
- Routine and strict `fixtures:check`: **3 manifests, 0 errors, 0 unavailable**;
  all 18 external artifacts were explicitly retrieved and verified.
- `node tools/reference/check-recorded.mjs`: **36** reviewed assertions passed
  read-only without R/network. Fresh-run checks passed all 36 compact/21 full
  expectations; locked repeat comparison passed.
- Locked/no-config `reference-test`: **12 tests passed in 50.428 s**, including
  actual compact and full browser/R capture plus original environment smoke.
- `npm run test:browser -- --project=chromium`: passed, **158.0.8127.18** harness
  only; actual served-reference execution is separately evidenced above. No
  all-engine/local WebKit pass claimed. Final aggregate `npm run test:browser`
  returned **1**: Chromium and Firefox **159.0** passed, WebKit failed before
  launch on missing `libavif16`/`gstreamer1.0-libav`. No skip/workaround/OS install.
- Both saved captures' artifact hashes, current harness hashes and every staged
  fixture/retained-source byte were reverified. Both generated locks unchanged:
  Pixi `cbea7e35d362d85877e185ead5a0570958ca3720ae82d488a4a1fb6a3dcd435e`, npm
  `204519e1523f862fd2f87f077e781b1cdf1e2b78e3f7b9b87365bb6c7b263f6f`.
- Neighbor `/home/xzx/Development/ShinySyn` stays at its pin with only preexisting
  untracked `research/`; ignored caches/raw external bytes remain untracked.
  Initial staged `git diff --check` identified trailing spaces in verbatim
  upstream README/R session/log output. Narrow `.gitattributes` rules preserve
  those hashed bytes while keeping other whitespace checks; authored code/docs
  remain fully checked. Final commit/ref/merge/cleanliness evidence is recorded
  externally with the handoff rather than rewriting historical capture reports.

Existing locked prefix/cache reused; no new fresh-install claim. R 4.4.3,
Shiny 1.14.0, vroom 1.7.1, Pixi 0.77.1, 235 Conda/139 R packages; Node 24.19.0,
npm 11.17.0, Playwright 1.65.0. No pipeline/JCVI/LAST execution, canonical
conversion, product renderer, native-browser/GPU/performance, independent packed
consumer or remote-CI acceptance claimed. Earlier harness defects/failure logs
remain external, not relabeled as upstream errors or successful parity.

### Files to check for future changes

- `tools/reference/capture.py`, `browser.mjs`, `capture-app.R`, `controlled.R`,
  `reconcile.py`, self-authored `inputs/`: execution and provenance seam. Any
  behavior/hook change requires new captures and an explicit evidence review.
- `tools/reference/artifacts.py`, `record-fixtures.py`, `check-recorded.mjs`,
  Python command tests and `tests/fixtures/reference.test.ts`: retrieval/staging
  and read-only semantic regression guards. Never refresh expectations in tests.
- `fixtures/reference/{compact,full}/`: reviewed manifests/artifacts/expectations;
  preserve notices and distinguish local compact from external full evidence.
- `pixi.toml`, `tools/reference/{README,CAPTURE}.md`, `fixtures/README.md`,
  `.prettierignore`, `.gitattributes`, and the measured research note: commands
  and limits. Core, schema, root npm dependencies and both lockfiles remain
  outside this delta.

## 2026-11-10 — T03 independent evidence review and CLI corrections (#9 / S2)

### Scope and acceptance boundary

Reviewed `203026174d49ae543135dfc4974d3b2057856407` on isolated
`feat/t03-review-fix`, worktree `/data/tmp/opencode/synvista-alpha/t03-review`.
Verified integration `e03a52ac396a5fd07a575188e75cdc5787a23389` ancestry. Read live
#9/#3 read-only, architecture, ADRs, handoff and tests before harness source.
No nested agents, indexing, GitHub writes, pushes, OS installation, global/browser
upgrades or edits to integration/original T03/T04/neighbor worktrees. T05 conversion
and nonexpressible different-annotation-self/block-only cases stay separate.

Original capture execution is supported: unmodified pinned R handlers and actual
served minified asset, native pointer clicks, real incoming selections/outgoing
micro messages, exact full-app untapped controls and controlled-R state controls.
The compact served-function replay remains explicitly distinct from an app round
trip. Independently inspected the literal assertions and raw joins/nulls/ties;
exact hashes are frozen execution snapshots, not an assertion-time reconstruction.
No expected artifact, retained source, raw evidence or fixture manifest was changed.

### Findings, decisions and implementation

Three tooling gaps were reproduced through the approved public CLI seams, then
fixed minimally. Every red log records the old command returning **0** for the
counterexample before implementation; green runs exercise real files/subprocesses.

- **Post-capture hook drift:** staging copied current harness files alongside
  historical instrumentation without comparing them. `record-fixtures.py` now
  verifies the complete eight-file inventory and hashes before fixture/store
  writes. The regression uses a complete synthetic staging candidate, changes
  `browser.mjs` after recording, and checks rejection plus no fixture/store writes.
- **Incomplete repeat comparison:** `semantic.json` omits full R lifted/seed-joined
  state not necessarily represented by selected regions. `capture.py compare`
  additionally compares all `app/r-results.json` records with type/order-preserving
  JSON, and requires those records for app captures. Tests reject changed R row
  order behind equal browser projections and missing full-R records.
- **Vacuous expectation success:** the recorded checker accepted empty assertion
  sets; both recorded/fresh checkers accepted an assertion without a comparison.
  They now reject these cases. Regressions preserve the expected bytes and update
  only temporary integrity hashes, demonstrating that bookkeeping alone is not a
  semantic assertion. No expected-output regeneration was introduced.

Only comparator/assertion logic in the captured `capture.py` changed; R/browser
capture mechanics did not. Historical fixture `harness/capture.py` stays hashed
`060e7e994b0242e4cc82c43a32cc6bb01ad24c94d4667be2ec2d9c7a761c66e5`.
The current file is
`df937019f2732173b5fa993d9398a53dd0226f3fbf6fbee03cb69da1c25ed9c5`.
This difference is explicit versioned provenance, not a claim that old evidence
used the new comparer. Staging old evidence with new hooks now fails. Current-hook
captures below passed; no historical report or hook snapshot was rewritten.

### Independent executions and observations

Used exact `npm ci`, Pixi **0.77.1** `install --locked --no-config`,
`PIXI_NO_CONFIG=1`, `TMPDIR=/data/tmp/opencode`, and the existing approved
`PIXI_CACHE_DIR=/data/tmp/opencode/synvista-alpha/t02-clean-cache`. A new isolated
prefix/checkout was provisioned from that cache; this is not a cold-cache install.
Node **24.19.0**, npm **11.17.0**, R **4.4.3**, Shiny **1.14.0**, vroom **1.7.1**,
Chromium **158.0.8127.18**, Playwright **1.65.0**. No browser download was needed.

- Original-harness locked full captures: new external directories
  `/data/tmp/opencode/synvista-alpha/t03-review-capture-1` and `-2`.
- Final current-harness locked full captures: `t03-review-capture-6` and `-7`,
  November 10, 2026 **09:36:57 / 09:38:25 UTC**. Intermediate `-3`/`-4`/`-5`
  remain external with their own exact intermediate hashes, not relabeled final.
- All seven successful semantic files equal the unchanged frozen SHA-256
  `11994b1eb52ba760920dccda31c7b51072d2c9c10f82f2cc3ceed2c7ad9eea17`.
  Final full-R results also repeat byte-for-byte with the original frozen
  `96ba6fbbb8ded4e4e1826b19bd46e2a34985f7fb02b3e62003ea883488eeb146`.
  Current `compare` passes the final pair and the original pair.
- Independent read-only audit checks actual transport inputs/messages in order,
  both role sequence orders, 7/381 choices, the actual 30-feature filter, 72 ribbons
  (44+/28-), native forward/reverse selections and R-observed options. Block22 off
  has 1554 joined/1384 paired/41 group23 rows; on has 819/540/6. Query/subject
  counts are 585/704. Actual outputs, not research-note assertions, supply evidence.
- Original source tokens and every actual R lifted row agree on order/endpoints
  and inferred numeric values, including `L` coercion; compact ties retain first
  source occurrence. Independently checked 22675/37889 source rows, 37891 pairs,
  705 score differences, 2 seed-only pairs, all 140 shared-pair-supported mappings,
  and 406 outside members/98 groups against actual R-joined bounds/coordinates.
  Physical rows 120, 148/175, 7886 and 38026 remain inspectable, not reconstructed
  payloads. The source reconciliation stays an audit, never conversion/R capture.
- Small cases preserve unmatched/null/duplicate/repeated/overlapping rows,
  invalid/missing coordinates, tiny/boundary/empty/degenerate outcomes, independent
  self role order, and the real served-JS errors. Unequal inclusive 296/586 widths
  both draw at 740 units. Raw frames retain empty-message DT validation responses
  for unpopulated `microAnchor_out`; occurrence varies by session, not biology.
- Retrieved all **18** external artifacts as independent copies into this review
  worktree, verifying hashes before/after, without modifying the original store.
  Capture reports contain metadata/path/hash inventories, not full biological
  rows. Narrow whitespace/formatter exclusions concern hashed retained evidence;
  authored code remains checked. MIT 2021 obenno and readable-JS attributions are
  intact; sample redistribution/accession/producer unknowns remain null.

### Validation and remaining gates

- Initial unmodified root check/build/pack inventory: passed; **59/59** npm tests
  passed. Initial committed-only fixture checks truthfully reported **18
  unavailable** (routine exit 0; strict exit 1/18 errors), compact checker 36 pass.
- After corrections: **61/61** npm tests and locked **16/16** reference tests
  passed; the latter includes real R/browser captures plus four new public CLI
  regressions. Captures/checkers pass **36 compact + 21 full** unchanged assertions.
  Retrieved routine/strict fixtures: **3 manifests, 0 errors, 0 unavailable**.
- All declared source/input/asset and capture-artifact hashes were checked in four
  independently audited runs (original 1/2, current 6/7). Snapshot/current hook
  differences are accounted for explicitly, no expected output automatically set.
- Normal all-engine harness was actually run: Chromium/Firefox pass; WebKit fails
  before launch on missing `libavif16` and `gstreamer1.0-libav`, aggregate **exit 1**.
  No masking, skip, isolated-library workaround, OS install or expanded dependency
  installation. Actual T03 Chromium execution passes independently. No native
  Safari/GPU/product-renderer/packed-consumer or remote-CI acceptance claimed.
- Both generated lockfiles remain unchanged (hashes in the preceding T03 record).
  Neighbor ShinySyn remains pinned with only its original untracked research note.
  Parent owns archival transfer, integration/CI and issue closure; no hosted
  archive/data license permission is assumed. Final post-merge commands/cleanliness
  and review findings are external at `/data/tmp/opencode/synvista-alpha/t03-review.md`
  with logs/audit under `t03-review-evidence/`.

Affected files: `tools/reference/{capture.py,check-recorded.mjs,record-fixtures.py,
test_capture.py,test_record_fixtures.py,CAPTURE.md}`,
`tests/fixtures/reference.test.ts`, dated reference research note and this log.
Recheck staging provenance and full-R comparison whenever capture hooks change;
never update retained evidence or assertions just to make a test pass.

## 2026-11-10 — T03 accepted-review integration checkpoint (#9)

### Scope and preserved contracts

Integrated accepted `feat/t03-review-fix`
`c19b5f970898947ccd05cb695275087a564f856f`, containing original T03 `2030261`,
into `feat/internal-alpha-integration` from `e03a52ac396a5fd07a575188e75cdc5787a23389`
with `--no-ff`. The automatic merge had no conflicts; held the merge commit until
combined validation and this checkpoint. Read architecture, issue #9/#3 snapshots,
handoff/review and tests before implementation using `review-testing`. No remaining
blocking finding was established within the accepted review scope.

- Verified all three accepted corrections and their public-command regressions:
  staged hook drift fails before fixture/store writes, complete full-R records
  participate in repeat comparison with types/order preserved, and empty or
  noncomparing reviewed assertions fail. No transformation or oracle reimplemented.
- All 118 incoming files remain byte-identical to the accepted head except this
  appended record. All prior integration, implementation and review development
  records remain exact byte prefixes. Recorded fixture/manifests/expectations,
  retained source/notices and historical hooks remain identical to `2030261`.
- No T04 dependency/integration, canonical schema/core or npm dependency changes.
  All unrelated preexisting integration files and both generated locks are intact:
  npm `204519e1523f862fd2f87f077e781b1cdf1e2b78e3f7b9b87365bb6c7b263f6f`,
  Pixi `cbea7e35d362d85877e185ead5a0570958ca3720ae82d488a4a1fb6a3dcd435e`.
  The Pixi manifest only adds the capture task; dependency declarations unchanged.
- Existing isolated prefix/checkout and approved cache reused; locked/no-config
  install passed, not a fresh/cold-cache reproduction claim. All 22 pinned
  source/input/asset hashes match; the source checkout is clean. Neighbor ShinySyn's
  tracked bytes, original research, HEAD and status remain unchanged. Original T03
  and review worktrees remain clean and untouched; T04 owns its separate worktree.

### Local preservation and explicit retrieval

Parent independently archived/readback-verified all 18 referenced externals, all
28 original store files, manifests and handoff at
`/data/tmp/opencode/synvista-alpha/preserved/t03-content-2030261-20261110.tar.gz`,
SHA-256 `fd3c54aa26702b399ac86c91b3b51c224fe44efe3a9cae56ab1d606940f1de7d`.
Parent also verified all 4,876 reported artifact hashes per final review run 6/7,
all eight current hooks and frozen semantic/full-R hashes; archived/readback-verified
9,843 run/review/evidence files at
`/data/tmp/opencode/synvista-alpha/preserved/t03-review-c19b5f9-final-runs-20261110.tar.gz`,
SHA-256 `80d50d633295e112394d94a7237a63132064eef0633390b4261bf69e887ca702`,
205,751,435 bytes. Adjacent indexes retain inventories. Merger rechecked archive
digests only; no re-archiving, deletion, movement or public upload. These are local
preservation checkpoints, not hosted or off-machine durability.

Initial integration routine integrity truthfully reported 18 unavailable external
artifacts. Explicitly ran all 18 declared retrievals into ignored content-addressed
paths; verified each target hash, independent copy and ignored status. All 28
original store files retain bytes, modification times, inodes and modes. Tests,
checks and capture did not regenerate/stage expectations or write the store.

### Actual integrated validation and remaining gates

- Root `npm run check`, build and dry-run pack inventory: passed. Existing exact
  Node/npm dependencies reused; no new npm install/audit or packed-consumer claim.
- `TMPDIR=/data/tmp/opencode npm test`: **61/61 passed**. Recorded read-only checker:
  **36** assertions. Routine and strict retrieved fixture checks: **3 manifests,
  0 errors, 0 unavailable**.
- `PIXI_NO_CONFIG=1 TMPDIR=/data/tmp/opencode` with approved
  `PIXI_CACHE_DIR=/data/tmp/opencode/synvista-alpha/t02-clean-cache` and
  `pixi run --locked --no-config reference-test`: **16/16 passed in 52.582 s**,
  including actual compact/full R/browser execution and staging/comparison guards.
  Current comparator passes final review pair 6/7, including complete full-R state.
- A new full integrated capture at
  `/data/tmp/opencode/synvista-alpha/t03-integration-capture` passed at
  **09:58:40 UTC**, November 10, 2026. Actual pinned R handlers, actual served
  minified asset, native Chromium **158.0.8127.18** clicks and separate untapped
  controls executed. Read-only fresh checks pass **36 compact + 21 full** unchanged
  assertions; all **4,876** reported artifact hashes and eight current hooks verify.
  No source/compatibility patches. Its semantic hash is
  `11994b1eb52ba760920dccda31c7b51072d2c9c10f82f2cc3ceed2c7ad9eea17`, full-R
  hash `96ba6fbbb8ded4e4e1826b19bd46e2a34985f7fb02b3e62003ea883488eeb146`;
  current full-R/semantic comparison against final review run 7 passes. No prior
  capture directory overwritten or large biological audit duplicated.
- Before incoming attributes were applied, incoming `git diff --check` returned
  **2** solely for verbatim hashed upstream/R trailing whitespace. The same
  comparison passed with the reviewed narrow incoming attributes applied; no
  bytes reformatted or extra exclusion/weakening flag added. Final working/staged
  and committed-tree checks, exact commands/exits/log hashes and merge identity
  are external at `/data/tmp/opencode/synvista-alpha/t03-merge.md` and
  `t03-merge-evidence/`.

The known normal all-engine command was not repeated: prior actual integrated and
review runs passed Chromium/Firefox but failed WebKit prelaunch on missing
`libavif16`/`gstreamer1.0-libav`. Expanded 58-package OS installation is not
authorized; no OS install, browser upgrade, diagnostic library workaround or skip
used here. Parent must obtain new merge-head CI on normal Ubuntu 24.04 with all
three engine projects before acceptance/closure. No push, GitHub write or issue
closure performed. This checkpoint integrates T03 evidence only, not T05 canonical
conversion, full S2 completion, native Safari/product/GPU/performance or independent
consumer acceptance.
