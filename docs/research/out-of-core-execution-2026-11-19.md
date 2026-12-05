# Out-of-core Arrow and Parquet execution — November 19, 2026

## Conclusion and scope

**Feasible, but it requires a different execution strategy above the existing
file adapters.** Arrow can read compressed record batches lazily. Parquet can
support bounded scans and projected SQL; arbitrary large joins/sorts also need
verified external-memory execution. Neither current candidate provides an
end-to-end bounded-memory path.

This is a feasibility investigation, not an implementation or a storage decision.
The inspected checkout is `629e80387e41cfe3f1223a7acb9c808796e2aad3`. Its experiment
`adapters/` and `src/` are identical to continuation branch
`feat/co-a-recovery-continuation-2026-11-18` at `6c0abd1`. Later qualification work
does not change the execution mechanisms examined here. Product packages remain
separate from this private experiment. Sources of architectural intent are
`docs/architecture.md` and the published S1/S3 semantics.

Only the research note and its root development record are repository changes.
The Arrow feasibility probe and engine investigation artifacts are separate
local research files.

## What should count as out-of-core?

Separate three claims:

1. **File-backed:** persistent files exist and reads reach a filesystem. Already
   implemented on Node/Bun and browser OPFS.
2. **Bounded working-set execution:** queries, indexes, selection state and
   validation can operate without holding every data/evidence row in RAM. Input
   size can exceed the declared working-memory budget; memory pressure triggers
   eviction, rereading or real disk spill.
3. **End-to-end out-of-core:** import/open, validation, preparation, execution and
   result consumption all obey that policy. A mandatory whole-dataset preparation
   followed by cheap scans does not establish this claim.

“Bounded” must include batch decompression, dictionaries, metadata, global
indexes, worker messages, JS buffers, Wasm memory and intermediate results. A
row-count batch limit alone is not a byte bound. Explicitly account for largest
records, recursively nested metadata and collection-valued scalar records such
as `provenance`. A single record larger than the budget needs chunked encoding
or an explicit experimental resource-limit outcome.

Full materialization has an unavoidable output-size cost. Existing
`exportSnapshot`, full region/block results and unrestricted full layout cannot
return arbitrarily large JS arrays in constant memory. Preserve their semantics;
add separately specified paged/streamed consumption in the experiment instead of
silently truncating or changing existing operations. Caller-retained pages remain
caller memory and must be measured.

Likewise, `prepareDataset(canonicalObject)` begins with a resident input. Its
total memory cannot be independent of that input. Keep canonical-input conversion
as a charged compatibility lane and qualify persisted/streamed ingestion
separately. Deferred reads of a caller-mutable object must not weaken snapshot
ownership; immutable file capture or an explicit streaming ownership contract is
required.

## Current materialization points

All paths below are relative to `experiments/core-ownership/`.

| Location                                                           | Current behavior                                                                                                                  | Required change for bounded execution                                                                                                              |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adapters/storage-node.mjs:115–173`; `storage-browser.mjs:100–157` | Arrow reads every batch into `batches`, builds complete tables, reconstructs `store.snapshot()`, then prepares shared core state. | Retain immutable file identity and bounded readers/caches; validate incrementally; avoid the whole-snapshot preparation seam.                      |
| `src/core.ts:154–333`                                              | Validation plus global ID maps, interval arrays, endpoint arrays, adjacency and feature ranks.                                    | Persist/paginate these indexes, use partitioned algorithms, or explicitly label an intermediate hybrid whose indexes still scale with total input. |
| `adapters/storage-node.mjs:314–367`; `storage-browser.mjs:288–352` | Parquet loads every payload in 2,048-row queries but appends all rows before validation.                                          | Chunked reads must feed chunked validation, not a growing whole-data accumulator.                                                                  |
| `adapters/storage-node.mjs:266–300`; `storage-browser.mjs:226–274` | Parquet writer inserts batches into one growing `encode` table before COPY.                                                       | Bound ingestion/storage staging too: qualified streaming writer, bounded shard files, or a genuinely spilling engine.                              |
| `adapters/parquet.mjs:254–338`                                     | Region handles retain all selected feature/pair/observation ordinals; count invokes this path; inspection truncates afterward.    | Scalar SQL counts, bounded ordered inspection and disk-backed or query-backed selection state.                                                     |
| `adapters/parquet.mjs:340–418`                                     | Block selection collects all membership/pair/citation ordinals and expands large SQL `IN` lists.                                  | Relational joins or paged disk posting lists; preserve exact membership-cited evidence.                                                            |
| `adapters/duckdb-node.mjs:44`; `duckdb-browser.mjs:38`             | `query()` materializes a complete result; Node transfers a complete IPC response.                                                 | Pull-based result batches, bounded in-flight messages, cancellation and operation leases.                                                          |
| `adapters/parquet.mjs:512–527`                                     | Layout retrieves every block before applying layout options.                                                                      | Query requested blocks in canonical order and use separately computed full-dataset extents.                                                        |
| `src/validate.ts:13–28`; `src/semantics.ts`                        | Full detached snapshot and in-memory cross-record maps/sets.                                                                      | Streaming structural checks plus disk-backed reference/uniqueness/mapping validation.                                                              |

The fingerprint implementation already feeds SHA-256 incrementally
(`src/fingerprint.ts:1–49`); it avoids a second whole JSON string. Its traversal
still assumes the complete object. Adapt the traversal to canonical collection
streams while preserving the exact byte sequence, including key order, array
order, UTF-16 string semantics and negative-zero normalization. Hashing per-batch
digests into a new digest would change the contract.

## Arrow: a feasible paged executor

### Verified capabilities

The IPC file footer contains batch locations; the pinned Arrow JS 21.2.0
`AsyncRecordBatchFileReaderImpl.readRecordBatch(index)` seeks and reads a selected
batch. Passing a file-handle-shaped source selects that implementation. Passing
a generic byte stream containing an IPC _file_ instead can collect the complete
file. The pinned file reader also loads all dictionary batches on open, and
decompresses all buffers of a requested record batch. A post-read column
selection is not evidence of column I/O pushdown. [A1, A2]

The existing projection explicitly uses Utf8/Float64/Uint32, avoiding a large
global dictionary in this layout (`adapters/arrow.mjs:16–142`). A future encoded
dictionary must be bounded or segmented. Arrow footer metadata itself scales
with batch count: cap segment size and keep a paged manifest rather than promising
constant memory for an arbitrarily large single footer.

### Small executed probe

Using the installed Arrow 21.2.0 and the repo's corrected LZ4 IPC writer, a
2,048-row synthetic file with 16 batches produced:

| Observation                                     |                            Result |
| ----------------------------------------------- | --------------------------------: |
| File size                                       |                     545,378 bytes |
| Opening metadata reads                          |                         596 bytes |
| Fetching batch 11                               |                      34,048 bytes |
| Other record-batch ranges touched by that fetch |                                 0 |
| Largest measured single-batch backing buffers   |                      33,824 bytes |
| Sequential scan                                 | 2,048 rows; ordinal sum 2,096,128 |

This proves selective file I/O and incremental iteration, **not** a peak-RSS
bound, collection, full biological correctness, query/index performance or a
completed out-of-core candidate. The script uses one application batch reference
at a time; no heap-liveness claim is inferred from that. No canonical benchmark
dataset was constructed.

Probe and machine result:
`/data/tmp/opencode/synvista-out-of-core-research-2026-11-19/arrow-batch-probe.mjs`
and `arrow-batch-probe.json`. These are local research artifacts, with source
hashes recorded in the JSON.

### Proposed implementation

- Build an asynchronous file-backed executor beside the current in-memory core.
  Store immutable file references and paged index roots in prepared handles.
  Retained selections pin files/revision identity, not all decoded rows.
- Limit cache by decoded **bytes**, not batch count. Charge compressed input,
  decompression scratch, copied/fallback buffers, metadata and prefetch. Limit
  in-flight readers and prefetch; release reader references on eviction/disposal.
- Read bounded batches using the existing positional adapters. Keep projected
  search columns separate from bulky payload columns if reducing payload reads
  matters; the current reader does not provide automatic projection pushdown.
- Partition/index features by qualified sequence and interval; index scoped IDs,
  pair endpoints, observation adjacency and block/citation membership on disk.
  Preserve canonical ordinals independently of physical partition order.
- Build indexes with bounded sort runs and external merge or partitioned joins.
  An all-data JS `Map` hidden in index construction defeats the objective.
- Treat skew explicitly: a large source group or high-fanout pair cannot force
  one unbounded partition into RAM. Subpartition/external-merge it and stream its
  evidence. Bound file descriptors and metadata catalogs as well as data pages.
- Start with a correct streaming scan. Add interval/ID/posting indexes only after
  the same public results are demonstrated. Long overlaps require correct
  interval summaries; start-position-only pruning can miss valid matches.
- Produce deterministic ordered results using persisted ordering keys/external
  merge where necessary. A huge array of selected ordinals is not a bounded
  selection handle; use paged postings or a revision-bound query descriptor.

This is meaningful executor work, not a small lazy getter substitution. The
current synchronous `ReadonlyDataset` store seam assumes random array access;
asynchronous disk misses do not fit it transparently. Keep I/O in adapters and
pure geometry/semantic kernels host-neutral.

Memory mapping is not a shortcut for this compressed JS/OPFS deployment.
Compressed IPC buffers still need decoding; native Arrow's zero-copy mapped-file
examples do not establish a portable JavaScript implementation or bounded
resident memory. [A3]

A lower-cost hybrid could page Arrow payloads while retaining the existing
numeric/ID indexes. That may substantially reduce retained memory for
evidence-heavy inputs, but those indexes still grow with the dataset. Label it
as a hybrid and measure it separately; it does not establish a bounded full-core
implementation.

### Small interface, explicit execution contract

The proposed deep module is a **persisted dataset executor** with Node/Bun and
OPFS file adapters at its I/O seam. Its interface should expose opening an
immutable revision, executing a semantic request, bounded result consumption and
disposal. The implementation owns cache eviction, external joins/order, index
pages and query lifetimes. Proposed names such as `openPersisted`, `count`,
`inspect`, `scan` and `close` are illustrative, not new approved product APIs.

A streamed result needs typed collection/order markers and a completion receipt
so a consumer can distinguish a complete result from cancellation or late error.
Use pull-based iteration with byte/row limits and stable continuation state tied
to revision, query and order. Full-materialization compatibility methods can
consume that stream, but must charge their result growth. For atomic consumers,
stage a large output in an artifact and publish only on completion.

First implement correct external scans and merge passes; do not build a generic
database abstraction or arbitrary SQL engine merely to expose these operations.
Arrow-specific execution and the Parquet SQL adapter can share the semantic
request/result contract and independent expectations while retaining genuinely
different storage implementations.

## Parquet: remove application-level eager work first

The current SQL/file adapter provides a useful starting point, but result
streaming alone will not bound blocking joins, sorting or high-cardinality
aggregation. Separate **scan working memory**, **intermediate memory/spill** and
**result memory**.

First changes should be direct count/aggregate SQL, bounded ordered inspection,
query-backed selection handles, streamed query results and selective layout
retrieval. Avoid moving full ordinal lists into JS and interpolating them back
into SQL. Preserve unmatched features, all alternatives, input ordering and the
distinction between region observations and membership-cited block observations.

The pinned `send` signature has `allowStreamResult = false`: a lazy result reader
and permission for the engine to execute a streaming result are distinct. Use
`send(sql, true)` when evaluating engine streaming, then consume/discard batches
with backpressure. This was checked against exact 1.32.0 source, not only a current
documentation example. Blocking operators still need separate memory analysis. [D2]

Opening/importing still needs streamable validation and bounded staging. Reading
2,048 rows repeatedly is not sufficient if every chunk is retained. Parquet
row-group pruning depends on physical organization and statistics; a low-memory
full scan is still possible without useful pruning, but may be too slow. Confirm
actual plans/I/O instead of assuming a region predicate skips most data.

### Engine and host qualification

The repository's adapters explicitly disable temporary spilling. Current
DuckDB-Wasm documentation describes `spill`/`temporaryDirectory` and OPFS-backed
spilling; its default `js_buffer://tmp` stores spill bytes outside the Wasm heap
but still in memory. Documentation for that newer client must not be applied
retroactively to the pinned 1.32.0 package. Verify release identity, exact engine
source, filesystem implementation and real spill writes before choosing an
upgrade or a native host variant. [D1]

### Exact pin: mechanism probe and limitations

Independent research inspected the installed 1.32.0 package, matching its
connection/runtime source-map contents to tagged upstream source. Engine version
is v1.4.3. The pin can enable temporary files via `SET temp_directory`, despite
its default disabling them. NODE_FS has real positional reads/writes, but
directory listing and cleanup are incomplete; pinned C++ file removal is a no-op.
Browser OPFS needs pre-registered sync handles and lacks automatic provisioning
of arbitrary engine-generated scratch filenames. [D3]

Two tiny 1,000-row sort probes used the installed engine, bounded subprocesses
and explicit temp-space limits:

| Engine memory limit | Observed outcome                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 16 MB               | Actual OS spill file received **262,144 bytes**; query then OOMed. No spill read occurred. Reset emitted `ENOTEMPTY`/abort output. |
| 32 MB               | Correct 1,000-row result, checksum 499,500; zero spill reads/writes; clean reset.                                                  |

This proves **disk-spill write reachability**, not a successful
write/reload/complete/cleanup cycle. The higher-memory control is not out-of-core
evidence. No joins, grouped aggregation, Parquet spill, Bun or browser spill were
executed. `memory_limit` is a buffer-manager setting, not a process/RSS ceiling;
the pinned Wasm linear-memory ceiling is approximately 4 GiB. [D3, D4]

Probe logs/scripts are under
`/data/tmp/opencode/synvista-out-of-core-research-2026-11-19/`:
`node-spill-probe.cjs`, `node-spill-sort.log`, `node-spill-sort-32mb.log`.
The parent read the decisive success/error/I/O/cleanup receipts. Probe-owned
temporary directories were cleaned after exit; source/logs remain local.

### Newer Wasm/OPFS: plausible, version qualification required

Official current docs call the client 2.0.0, but live npm metadata checked during
this investigation contained **no 2.x package**. `next` resolves to
**1.33.1-dev118.0**, published **November 16, 2026**, with git head
`788ab96378c00ed46c4e84824fa5cf9a5afe8209`. That exact source contains OPFS scratch
provisioning for names created during execution, with a pool of pre-opened files
and explicit directory/cleanup handling. It also supports RAM-backed
`js_buffer://` files, which must not count as disk spilling. [D1, D5]

Treat that exact source/artifact as an **experimental upgrade candidate**, not a
verified stable 2.0.0 install instruction. Bundles/extensions changed, so this
requires more than editing `temp_directory`. The npm mapping and source were
independently rechecked; no new package was installed or executed.

### Recommended engine exploration order

1. **Existing pin:** establish genuinely bounded scan/count/inspection/output
   paths after removing SynVista's eager allocations. Keep general external
   joins/sorts unqualified until spill-read/completion/cleanup are demonstrated.
2. **Node native DuckDB candidate:** qualify native spilling with incremental
   `@duckdb/node-api` result fetching. This is a separate deployment variant;
   native Node-API support does not establish Bun compatibility. Same-engine
   1.4.3 native package versions are available for a controlled comparison. [D6]
3. **Browser newer Wasm/OPFS candidate:** prove actual OPFS spill writes and reads,
   result correctness, cleanup/cancellation, scratch-pool/quota failures and each
   required host. Current source support makes this credible; it is not yet
   executed evidence.

These are research priorities, not backend selections. Native engine support
also has exceptions: some complex aggregate states cannot spill, and multiple
blocking operators can still exhaust memory. Qualify the actual semantic query
plans rather than assuming all SQL is bounded. [D4]

Detailed source/version inventory and uncertainty analysis:
`/data/tmp/opencode/synvista-out-of-core-research-2026-11-19/duckdb-feasibility.md`.

## Validation, semantics and ownership are central work

Use the existing single structural authority to drive per-record validation;
avoid creating a second handwritten biological schema. Cross-record invariants
need external joins/index lookups: scoped duplicates, canonical pair uniqueness,
role references, mapping evidence, membership citations and known-length checks.
Physical projection fields must still agree with canonical payloads. File hashes
prove identity, not semantic validity.

A private reusable validation/index certificate may reduce repeated open work
only when it is bound to the immutable file bytes, schema/validator version and
index derivation. An arbitrary imported manifest claiming to be valid is not
such a certificate. New external inputs still require complete semantic
validation; sequentially scanning all input can be out-of-core even when opening
is not constant time.

Validate into private staging and publish a prepared revision only after all
checks pass. A valid early batch cannot hide an invalid late reference. Preserve
diagnostic codes, paths, ordering and the existing bounded-diagnostic rule; use
bounded ordered diagnostics or disk sorting if validation changes traversal order.
Handle arbitrary recursive metadata without silently narrowing accepted values.

Maintain both disposal orders, immutable returned records, atomic invalid writes,
revision conflicts and retained-selection behavior. Query descriptors must retain
the exact immutable revision. Streaming adds cancellation/backpressure and
resource-lifetime requirements; no mutable internal Arrow vectors or Wasm views
should escape. Existing APIs that return full values retain output-size memory
cost, explicitly charged to that operation.

## Proposed first vertical slice

| Operation                  | Feasible bounded form                                                | Main caveat                                                                               |
| -------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Preparation                | Immutable file/record stream, incremental checks and disk indexes    | Canonical-object input and current full-snapshot validation are inherently resident.      |
| Summary/count              | Streaming reductions or scalar SQL                                   | Sequence metadata and group cardinality need budgets too; current count path must change. |
| Lookup                     | Paged scoped-ID index or selective SQL                               | A JS map of every ID is a hybrid, not a bounded index.                                    |
| Inspection                 | Exact totals plus bounded ordered rows                               | Apply limits during execution, not after allocating all selections.                       |
| Block/region evidence      | Ordered batched rows with revision-pinned query/posting state        | Full existing result objects still consume output-sized memory.                           |
| Layout                     | Full-data extent summary plus explicitly requested bounded block set | Keep canonical ribbon order; unrestricted full geometry is output-sized.                  |
| Validation/export snapshot | Streamed validation/export as a separate operation                   | Existing returned whole immutable snapshot cannot itself have bounded output memory.      |

Implement one comparable experimental slice per backend:

1. Open an immutable persisted dataset through incremental validation.
2. Return summary and exact region counts without collecting matches.
3. Inspect a bounded ordered subset plus exact totals.
4. Fetch one block's paged evidence and a bounded requested layout.
5. Stream a broad region result into a bounded consumer, preserving exact order.
6. Retain a selection across prepared disposal, then release it cleanly.

For Arrow, prove cache eviction and rereading. For Parquet, prove streaming plus
actual external intermediate handling for the chosen engine/host. Full export
remains a separately measured materialization operation.

### Evidence needed before calling it out-of-core

- Exact output/diagnostic parity with independent tiny fixtures and brute-force
  oracles, including long overlaps, ties, self-comparisons, unusual strings,
  outside members and cross-block evidence.
- A dataset whose decoded content exceeds a predeclared working budget. Keep the
  existing **200,000-feature and 1 GiB persisted-artifact campaign caps**; use a
  smaller memory budget, not an unauthorized larger dataset.
- Separate ingestion/open, query, retained-history and materialized-output
  measurements. Include input retention explicitly.
- Byte-accounted batch/cache/index/result state, process-tree memory, native/Wasm
  memory and worker queues; report overlap instead of summing duplicate counters.
- Actual spill paths, file growth and I/O for a blocking query. Spill-to-RAM and
  OS page-cache reads cannot be relabeled as disk spill or cold physical I/O.
- Slow-consumer/backpressure tests; cancellation; late invalid data; resource
  exhaustion; both disposal orders; no unbounded queue or hidden row/index cache.
- Independent Node/Bun/browser qualification; OPFS availability does not by
  itself prove all required browser hosts or native Safari pass.

The first decision should concern an experimental memory/execution contract and
a working vertical slice. Speed comparisons and CO-D's storage choice follow
qualification; smaller memory alone does not establish acceptable interaction
latency.

For later comparisons, match completion boundaries. A streamed database cursor
cannot be compared with a fully materialized row result and called an isolated
storage improvement. Measure both bounded consumers and existing full-output
consumers, charging construction, index building, validation, fingerprinting,
spill, reconstruction and retained revisions. A new persisted-input lane does
not retroactively improve canonical-input startup measurements.

## Primary sources

Read November 19, 2026. Context7 was queried, then exact pinned Arrow source was
read because generic examples did not establish JavaScript behavior.

- **A1:** Apache Arrow columnar specification, IPC file/footer, compression and
  dictionary sections:
  `https://arrow.apache.org/docs/format/Columnar.html`.
- **A2:** Apache Arrow JavaScript **v21.2.0**, `src/ipc/reader.ts:423–449,
680–741, 811–826`:
  `https://github.com/apache/arrow-js/blob/v21.2.0/src/ipc/reader.ts`.
  Installed source was also inspected in
  `experiments/core-ownership/node_modules/apache-arrow-ipc/src/ipc/reader.ts`.
  Footer parsing retains its metadata byte buffer:
  `https://github.com/apache/arrow-js/blob/v21.2.0/src/ipc/metadata/file.ts`;
  positional reader implementation:
  `https://github.com/apache/arrow-js/blob/v21.2.0/src/io/file.ts`.
- **A3:** Apache Arrow C++ IPC reading, compression exception to zero-copy:
  `https://arrow.apache.org/docs/cpp/ipc.html`.
- **D1:** DuckDB current Wasm troubleshooting, specifically distinction between
  `js_buffer://tmp` and OPFS:
  `https://duckdb.org/docs/2.0/clients/wasm/troubleshoot`.
- **D2:** DuckDB-Wasm **v1.32.0** connection, lines 33–76:
  `https://github.com/duckdb/duckdb-wasm/blob/v1.32.0/packages/duckdb-wasm/src/parallel/async_connection.ts`;
  result serialization/execution:
  `https://github.com/duckdb/duckdb-wasm/blob/v1.32.0/lib/src/webdb.cc`.
- **D3:** Pinned host filesystem:
  `https://github.com/duckdb/duckdb-wasm/blob/v1.32.0/packages/duckdb-wasm/src/bindings/runtime_node.ts`;
  `https://github.com/duckdb/duckdb-wasm/blob/v1.32.0/packages/duckdb-wasm/src/bindings/runtime_browser.ts`;
  `https://github.com/duckdb/duckdb-wasm/blob/v1.32.0/lib/src/io/web_filesystem.cc`.
- **D4:** DuckDB 1.4 external-memory execution and resource-limit documentation:
  `https://duckdb.org/docs/1.4/guides/performance/how_to_tune_workloads`;
  `https://duckdb.org/docs/1.4/configuration/pragmas`;
  `https://duckdb.org/docs/1.4/data/parquet/overview`.
- **D5:** npm artifact/version mapping:
  `https://registry.npmjs.org/@duckdb/duckdb-wasm`;
  exact newer OPFS scratch source:
  `https://github.com/duckdb/duckdb-wasm/blob/788ab96378c00ed46c4e84824fa5cf9a5afe8209/packages/duckdb-wasm/src/bindings/opfs_scratch.ts`;
  RAM scratch source:
  `https://github.com/duckdb/duckdb-wasm/blob/788ab96378c00ed46c4e84824fa5cf9a5afe8209/packages/duckdb-wasm/src/bindings/js_buffer_file.ts`.
- **D6:** Native Node API and package versions:
  `https://duckdb.org/docs/2.0/clients/node_neo/overview`;
  `https://registry.npmjs.org/@duckdb/node-api`.
- Repository implementation references in the tables above identify the current
  observed behavior; proposed algorithms in this note are design conclusions,
  not claims of already implemented support.
