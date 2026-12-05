# CO-A November 14 qualification delta

## Status and authority

This is implementation/qualification work for #34 under amended #33. No storage
winner is selected. CO-D #38 remains the decision gate; CO-B does not start from
this artifact alone. `qualification-amended.json` records initial amendment
evidence and remaining gates; `CAPACITY-RSS4G-2026-11-14.md` adds the subsequent
4 GiB capacity rerun. `CAPACITY-RSS6G-2026-11-14.md` records the later isolated
6 GiB rerun and per-implementation processing times. Historical ledgers retain
their original claims.

Live S1 #2 and S3 #4 were reread November 14. Their last updates remain November 10;
the full canonical authority, deterministic diagnostics and G1–G7 geometry ledger
in `CONTRACT.md` still apply. Core uses the reviewed T04-derived Zod authority,
generated structural schemas/types and explicit semantic validation. The amendment
changes experimental candidate/input/host scope, not canonical biology.

## Required next storage revision: compressed on-disk files

Maintainer requirement recorded November 14, after the 6 GiB campaign: **both
Arrow and Parquet must use actual on-disk files with compression enabled**.
Node/Bun implementation is now in `storage-node`; see `DISK-STORAGE-2026-11-14.md`
for codecs, actual file operations, ownership and validation limits. Browser disk
implementation remains pending. Legacy adapters and 2/4/6 GiB receipts describe the
in-memory file-buffer implementations; legacy Parquet uses `UNCOMPRESSED`.
Those measurements do not qualify the required compressed disk-backed candidates.

- Write and reopen actual Arrow IPC and Parquet files through host-owned file I/O.
  The measured read/query path must consume persisted files, rather than treating
  a retained whole-file byte array or a memory-only filesystem entry as disk-backed
  storage. Bounded I/O/decompression buffers and decoded working data are allowed;
  record their ownership, lifetimes and memory costs.
- Enable format-supported compression for both candidates. Verify codec support
  in the pinned writer/reader deployment, select explicit codecs/settings, and
  record the effective configuration and compressed file sizes in receipts.
  Node/Bun selects IPC LZ4_FRAME and Parquet ZSTD level 3; an unsupported path remains a qualification
  gap rather than silently falling back to uncompressed storage.
- Validate close/reopen round trips from files in fresh readers with independent
  canonical expectations, including evidence/order/fingerprints and retained
  revisions. Preserve the full contract and 200,000-feature-per-revision cap.
- Record per-implementation encode/compress/write, reopen/read/decode, preparation,
  query/materialization and cleanup times, plus end-to-end wall/CPU, disk bytes and
  peak RSS. Disclose filesystem/storage and cache state; a fresh process alone
  does not establish cold disk I/O. Compressed file size remains distinct from RAM.
- Keep filesystem ownership in host adapters. Browser file-backed deployments need
  explicit implementation and host qualification; existing in-memory browser
  paths do not establish this requirement.

## Source reuse and boundaries

- Imported `experiments/core-ownership` from
  `b88c129a64641071672996e94638a05dcb53fe03`, subtree
  `48728748ac59409ca8f446b2e5fbf82cbc84f740`, archive SHA-256
  `2905b6f26e60b2bb85034451d4e4aa8907523eff29308793eb84ae0f8042ebfa`.
- Verified T04-reviewed, T04-portability and SO-reviewed Git source identities from
  `provenance.json`; source archives do not replace missing acquisition/measurement
  receipts. Existing biological converter source is retained as historical input.
- Original external context, SO review and canonical biological evidence paths are
  absent on this machine. Current `fixtures/reference/full` raw/capture artifacts
  pass hash checks, but the locked local-study approval and original canonical
  conversion receipt are missing. Full acquisition and representative-data
  requalification remain blocked. The historical representative manifest declares
  58,489 features; its canonical bytes have not been reacquired.
- All new runtime work stays in this private experiment. `packages/core` and
  `packages/browser` receive no imported experimental API.

## Candidate delta and actual operation ownership

The Arrow17/UNCOMPRESSED descriptions below preserve the earlier buffer candidate
definitions. The capacity runner now selects compressed OS-file Node/Bun variants
documented in `DISK-STORAGE-2026-11-14.md`; browser and legacy byte compatibility
still use these earlier definitions. Historical results are not relabeled.

The 18 row/compact/factor configurations in `consumers/corpus.mjs` remain available:
reference, dense construction, four one-family typed variants, combined typed rows,
ordinary/typed compact stores and nine coordinate/key cells. Independent literal
and row-scan consumers exercise these configurations through public operations.

`TS-arrow` pins `apache-arrow@17.0.0`. Each canonical top-level field is a table;
collections have one row per record, scalars one row. Canonical values are lossless
tagged payload vectors. Numeric/key projections support actual queries. Shared JS
builds lookup/interval/adjacency indexes once from the Arrow view; bounds read Arrow
Float64 vectors, and result records are reconstructed from Arrow payloads. No full
canonical-row mirror or row reconstruction cache remains after preparation. Query
columns duplicate information in payloads; the inventory calls out that cost.
Arrow and Parquet each expose one fixed configuration and reject nonempty
row/factor preparation options. Their declarations enforce that restriction.

`TS-parquet-db` pins `@duckdb/duckdb-wasm@1.32.0`, embedded DuckDB `v1.4.3`, EH Wasm.
The same table mappings are encoded by DuckDB `COPY` with UNCOMPRESSED codec and
requested row groups of 2048. DuckDB `read_parquet` views supply summary, lookup,
region, pair/observation, membership and cited-observation queries. These are scans
and ordinal joins, without persisted secondary indexes. Plans are retained by
`allocationInventory`; no predicate-pushdown benefit is inferred from syntax alone.
JS owns ingress/semantic validation, canonical fingerprints, detached frozen result
reconstruction and the shared layout helper. Layout reads complete block payloads
and an SQL-produced summary. This is a storage/engine comparison, not pure TS work.

Two explicitly named deployments use the same pinned EH engine:

- **Node/Bun worker/local-extension:** isolated `worker_threads` worker per prepared
  instance, upstream blocking binding, awaited IPC results. Node's returned CJS
  Arrow tables are serialized with the matching CJS module identity. A worker-local
  synchronous XHR bridge delivers exactly the hash-pinned extension during `LOAD`,
  then is deleted. No host-global shim. Worker messages copy bytes/results.
- **Browser worker/local-HTTP-extension:** upstream AsyncDuckDB worker, loopback
  package/extension serving. Browser engine memory counters are unavailable here.

One compute thread, sequential primary consumer, 512 MB database buffer-manager
limit, no spill. Parquet buffers, engine-managed caches, workers, IPC temporaries,
Arrow staging tables and reconstructed results all contribute to memory; file size
is not RAM. A 30-second Node/Bun per-command watchdog is part of this deployment;
capacity attempts now have a 300-second process ceiling, 6 GiB sampled RSS
ceiling and 3 GiB host-available-memory reserve (100 ms sampling). Such failures describe
these configurations, not a universal database infeasibility result.

The maintainer raised the RSS guard from 2 GiB to 4 GiB after the initial
qualification on November 14, then requested 6 GiB for a fresh isolated-worktree
rerun. Current admission requires at least 9 GiB available host memory (6 GiB
ceiling plus 3 GiB reserve). Node worker commands now explicitly use
`--max-old-space-size=5120` (5 GiB), recorded in resource policy and each result;
Bun receives no V8 old-space flag and records null for its applied setting.
The nominal 1 GiB difference is headroom, not a guaranteed RSS budget: other
heaps, threads, native allocations and Wasm contribute to process RSS. Sampling,
database configuration and feature sizes retain their prior settings. After the
6 GiB buffer-backed campaign, the maintainer raised the per-candidate process
timeout from 120 to 300 seconds for subsequent disk-backed implementation work.
The earlier 2/4/6 GiB measurements retain their 120-second limits. The receipts in
`qualification-amended.json` retain their original 2 GiB policy and runner hashes;
they do not qualify capacity under the revised guard. The subsequent seed-11
rerun is recorded in `CAPACITY-RSS4G-2026-11-14.md`: 29/35 passes, six failures,
zero skips; six prior failures now pass, with no prior pass regressing.

The clean-worktree 6 GiB rerun passed 31/35 attempts, with four failures and zero
skips. Compared with 4 GiB, Parquet 100k evidence-heavy and typed compact 200k
evidence-heavy now pass; no prior pass regressed. Exact RSS, lifecycle and API-phase
timings are recorded in `CAPACITY-RSS6G-2026-11-14.md` and its pinned external
`phase-breakdown.json`. Both budget settings and instrumentation changed.

### Capacity timing instrumentation

`scripts/capacity-process.mjs` records parent monotonic wall seconds immediately
before spawn through child `close` for every attempted process, including heap
aborts, RSS kills and timeouts. Preflight skips record null. This process-lifecycle
scope includes static imports, worker processing, final output, exit and pipe
closure; it is distinct from sampled first/last-observation intervals.

`scripts/capacity-timing.mjs` records sequential, nonoverlapping worker phases,
awaiting real API completion: prepare, summarize, the 120-query count batch, each
full selection, layout, snapshot export, allocation inventory, pinned selection,
prepared disposal, pinned materialization and selection disposal. Independent
oracle checks are separate phases. Input/request generation, input serialization
and identity, snapshot serialization/hash/validation, and fanout build/quantiles
are harness overhead. The original operation order and output lifetimes remain;
there is no additional result cache or per-query progress stream.

Successful `totalProcessingSeconds` sums only API phases. `workerBodyWallSeconds`
starts after static imports and ends before final resource measurement/stdout;
it includes processing, oracle, overhead and explicitly reported unattributed
setup/telemetry gaps. Phase starts include the small telemetry-write cost. No
overlapping phase or memory counters are summed. Worker-body completion is not
the process-lifecycle endpoint or a cold-start measure.

Phase start/completion/error records use synchronous newline JSON writes to a
dedicated fd 3 pipe, leaving stdout JSON intact. Parent receipts preserve raw
records and reception offsets even on failure. Completed phase sums on failure
are partial only; completed processing/worker totals remain null. For an
interrupted phase the elapsed lower bound runs from parent start-record reception
to the last positive-RSS live sample, conservatively excluding delivery delay
and the unsampled tail (zero if unavailable). A rejected phase instead reports
worker-monotonic elapsed time through rejection, never completed time. Successful
CPU remains end `resourceUsage`; failed CPU remains external procfs sampled lower
bounds. New helpers are covered by receipt artifact hashes.

These timing changes and larger budgets prevent controlled timing comparison to
the historical 2 GiB/4 GiB campaigns. Fresh worktree/dependency/build/process
isolation does not make the host exclusive or establish a speed/storage winner.

The Parquet extension is 3,045,039 bytes, SHA-256
`22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55`.
`scripts/acquire-extension.mjs` explicitly acquires/verifies it; tests never download
implicitly. Node/Bun consumers supply `CO_PARQUET_EXTENSION`; the host runner copies
the pinned bytes into its private HTTP repository.

## Lossless mapping and persisted-input contract

Tagged JSON encodes every node: null, boolean, negative zero, other number, UTF-16
string, array, object-entry list. Escaped JSON payloads preserve lone surrogates,
astral strings, NUL, reserved/numeric keys, recursive metadata and absent versus null.
Feature and block bounds have Float64 query columns plus explicit negative-zero
flags. UTF-16 order keys are fixed four-hex-digit code units; sequence identities
encode the ordered assembly/sequence tuple independently of object-key insertion.
Pair endpoints, memberships and observations use Uint32 ordinals. An auxiliary
citation table preserves every membership-to-observation link with explicit ordinal.

Persisted manifests require the exact 19 tables, flags, scalar row counts, feature
ceiling and 1 GiB aggregate byte ceiling. Actual row counts must agree. Loaded
payloads undergo full canonical validation; every ordinal/key/bounds/flag/citation
projection is compared with its canonical mapping before publication. Parquet may
normalize numeric zero; payloads/negative-zero flags retain the distinction.
Byte inputs are copied before asynchronous loading, so caller mutation cannot alter
pending or completed preparation. Failed loading closes its engine.
Copies use owning Uint8Array construction, including Node Buffer subviews.
Operations accepted on a live database handle take an operation lease through
completion. Disposal immediately rejects new work; already accepted operations
finish and may publish a pinned selection. Materialization also holds a lease,
so concurrent selection disposal cannot tear down its worker. The engine closes
only after prepared, selection and operation pins are all released.

Primary preparation includes validation, Arrow construction, Parquet encoding,
engine startup/import, fingerprinting and indexes where applicable. Secondary
persisted calibration reports artifact generation separately from load. Current
byte delivery is in-memory/local HTTP, warm modules/engine files and uncontrolled
OS caches; it does not establish cold-file equivalence.

## Completion, sessions and resource rules

`completed-session.mjs` awaits full useful results and cleanup with concurrency one.
It implements Short, Interactive100, Reuse1000, Revisions10 and previous-three
retained history. Revision deltas add recorded provenance, actions split 100/100
between two consumers, and results stay live through the timer end. Lookup/detail
are separate tasks. Module loading is excluded and explicitly labeled; these are
calibration sessions, not final cold-start timing samples. `completed-replay.mjs`
checks all demanded outputs with independent scans and numerical geometry outside
the timed run. Both retained materializations are checked against the original
revision's independent oracle, not only each other. Synchronous and awaited session
runners share a revision-delta builder; oracle expectations remain separate.
The literal async corpus is mechanically generated from the same
independent assertions, checked for drift during build.

The campaign admits 10k/100k/200k total features, with exact balanced/evidence-heavy
counts from `planDataset`. Fixed seeds are 11, 23, 37, 51, 71. Generators reject
over-cap sizes before row allocation. Shared self-comparison stores count once;
distinct annotation sets count separately. Retained revisions each satisfy the cap;
their aggregate live ownership is separate. Biological coordinate precision remains
full safe-integer, not narrowed to the feature count or Uint32 coordinates.

## Qualification and limits

Installed-host runs pack/install independently and exercise Node packed ESM, Bun
packed ESM, Bun direct core TS, actual Chrome and actual Firefox, plus strict
positive/negative declarations and the full installed source graph. Storage adapters
are shared `.mjs` in both Bun entry modes. Native Safari needs a macOS host; WebKit
is not used as a substitute. Engine, executable, source/build/tarball and consumer
hashes are recorded in external receipts.

Calibration probes record timer deltas, a touched 16 MiB buffer, live input,
preparation, one/four selections, full results, pinned disposal and root release.
Node/Bun process and worker counters overlap and are never summed. Node/Bun can
report Wasm committed capacity, not native live allocation. Chrome exposes only
approximate main-renderer heap here; Firefox has no exposed heap counter. These
probes cannot establish application retained/peak memory or OS reclamation.
100k/200k lifecycle/peak instrumentation, full five-seed capacity, unavailable
hosts and missing historical artifacts remain explicit qualification gates.

The current machine is nonexclusive with nearly exhausted swap. Capacity runs are
correctness-only bounded attempts; timings and RSS are neither adoption results nor
controlled comparative measurements. Failed attempts remain in receipts.

Historical capacity attempts under the original 2 GiB guard (seed 11, sequential
candidate processes):

| Runtime/input                        | Result                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------- |
| Node 10k balanced and evidence-heavy | All five principal families pass                                              |
| Bun 10k balanced                     | All five principal families pass                                              |
| Node 100k balanced                   | All five principal families pass                                              |
| Node 100k evidence-heavy             | All five hit the 2 GiB sampled RSS guard                                      |
| Node 200k balanced                   | Rows/combined typed/compact pass; Arrow 120-second timeout; Parquet RSS guard |
| Node 200k evidence-heavy             | All five hit the RSS guard                                                    |

These include the harness's retained input/snapshot/oracle resources. They do not
isolate candidate retained memory, change the feature ceiling, or establish an
intrinsic implementation limit. Mandatory-control failures keep the capacity gate
open. Full five-seed and browser/native-Safari capacity remain unqualified.

The 4 GiB rerun passed all five candidates at Node 10k balanced/evidence-heavy,
Node 100k balanced and Bun 10k balanced. Node 100k evidence-heavy passed
reference/combined typed rows/compact; Arrow timed out and Parquet hit the RSS
guard. Node 200k balanced passed all except Arrow (timeout). Node 200k
evidence-heavy passed reference/combined typed rows; compact/Parquet reported
V8 heap OOM and Arrow hit the RSS guard. The resource report preserves exact
receipt identities, sampled peaks, CPU/wall totals and instrumentation limits.

Under 6 GiB, Arrow 100k evidence-heavy timed out during pinned materialization;
Arrow 200k balanced timed out during preparation; Arrow and Parquet 200k
evidence-heavy hit the RSS guard during preparation. All other attempts passed.
Phase attribution preserves partial completed work and interrupted elapsed lower
bounds. Shared-host, single-seed measurements leave the wider qualification gates
open.
