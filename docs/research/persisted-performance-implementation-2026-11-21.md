# Persisted Arrow and Parquet execution implementation — November 21–22, 2026

## Result

The private `experiments/core-ownership` candidate now has separate persisted
executors rather than the earlier retained typed-index hybrid:

- **Arrow-paged** opens certified IPC files with the Arrow 21.2.0 file reader,
  retains footer metadata plus a byte-bounded decoded-record-batch LRU, and keeps
  only record-batch row offsets as retained indexes. Semantic queries use
  revision-bound descriptors and budget-checked transient membership bitsets.
- **Parquet-relational** retains revision-bound SQL descriptors. Counts are scalar
  SQL, inspection applies `ORDER BY … LIMIT` in SQL, block materialization uses
  relational subqueries, and broad-region output can be consumed as pull-based
  Arrow batches with awaited consumer backpressure.
- Existing snapshot and complete-result methods preserve their full semantics and
  remain explicitly output-sized operations.

This is an experimental persisted-input execution lane. It does not make resident
`prepareDataset(canonicalObject)` out-of-core, and it does not establish general
external-memory DuckDB execution.

## Certified persisted open

Node file and browser OPFS manifests now carry a private validation certificate
bound to:

- the exact persisted format and schema version;
- validator and index derivation versions;
- every file name, byte length and SHA-256 identity;
- canonical table row counts; and
- the canonical dataset fingerprint.

Borrowed files are copied into private immutable storage and hash-checked before
open. External Arrow and Parquet opens scan canonical rows incrementally, validate
record structure and physical projections, recompute the exact canonical
fingerprint stream, and reject certificate/file/count mismatches. Parquet also
checks contiguous ordinals and auxiliary reference ranges before publishing a
prepared handle. Trusted write/reopen preparation may reuse the canonical object
validated in the same operation; that compatibility path is charged separately.

Arrow validation covers every persisted ordinal, feature/block query projection,
pair endpoint ordinal, observation pair ordinal, membership pair/block ordinal,
and auxiliary citation membership/observation ordinal. Relationship references
are range checked; citation grouping and per-membership cardinality are checked in
stream order. A caller who rewrites delivery and certificate hashes still cannot
publish altered query mappings. This expanded projection schema is
certificate-bound as `synvista-persisted-index/2`.

## Arrow-paged execution

`adapters/arrow-paged.mjs` opens every IPC file without constructing complete
Arrow tables. Record batches are decoded on demand and retained in an LRU limited
by decoded bytes. A batch larger than the declared cache is rejected. Inventory
reports hits, misses, evictions, rereads, decoded bytes and retained bytes.

The retained index is limited to record-batch row offsets and is charged against
an explicit index-byte budget. Region count/inspection/materialization scan
projected feature and endpoint ordinals with transient feature/pair bitsets. Those
bitsets are query-local, budget checked and never retained by selection handles.
Selection handles retain only the immutable revision and request descriptor.

The focused eviction test uses a decoded cache smaller than the touched IPC
working set and demonstrates both eviction and rereading. The corrected transient
bitset path reduced that 4,200-feature test from about 84 seconds to about 1.2
seconds on the same shared host while retaining bounded application state.

Browser OPFS external opens use the same paged executor and certificate contract.
The older eager Arrow path remains only for same-operation resident
`prepareDataset` compatibility.

## Parquet-relational execution

The persisted Parquet executor no longer retains complete feature/pair/observation
ordinal vectors:

- exact region counts execute one scalar aggregate query;
- selection handles retain the validated query request, not result ordinals;
- inspection executes bounded ordered queries;
- block evidence uses relational subqueries rather than generated `IN (...)`
  lists; and
- `streamSelection` uses `send(sql, true)` and requests the next worker batch only
  after the consumer callback resolves.

The Node worker serializes one Arrow record batch per message. Consumer rejection
terminates the worker so an unread stream cannot continue filling engine state.
Browser DuckDB consumes the async reader with the same awaited callback boundary.

Paged Arrow operations acquire a private operation pin synchronously before their
first await. An export, count, inspection or materialization accepted before
concurrent handle disposal therefore retains the store until that operation
settles; later calls through disposed handles still reject.

## Memory contract

Persisted candidates declare budgets for decoded cache, retained indexes,
result pages, in-flight bytes, application heap state, Arrow result buffers,
materialized/streamed results, and DuckDB worker/Wasm memory. Enforcement is at
the owning boundary:

- Arrow rejects oversized decoded batches, retained row-offset indexes, query
  scratch bitsets and canonical rows.
- Parquet rejects oversized streamed Arrow batches and result pages and configures
  DuckDB's `memory_limit` from the declared worker/Wasm budget.
- Process-tree RSS and heap remain qualification measurements rather than being
  inferred by summing overlapping counters.

Full snapshots and materialized region/block results remain output-sized and are
reported as such.

## External-memory spill status

The Node backend is qualified for bounded fixed-width external intermediates at
an exact DuckDB `memory_limit` of 300 MiB. Each database owns a private temporary
directory, caps it at 1 GiB, includes actual positional NODE_FS reads/writes in
memory inventory, and recursively deletes the directory on close or failure.
This cleanup is adapter-owned because DuckDB-Wasm disables its native temporary
directory lifecycle and its WebFileSystem does not remove individual files.

`npm run probe:persisted-spill -- <directory> <rows> <memoryMiB>` uses the
production Node adapter and fails closed unless a deterministic descending sort
returns exact first/last/count/min/max/checksum, records nonzero scratch writes
and reads, and leaves its scratch root empty. The qualified November 22 receipt
used 20,000,000 rows and 300 MiB, recorded 4,653,056 write bytes and 2,260,992
read bytes, and passed cleanup. It also records the effective `300.0 MiB` memory
limit, `1.0 GiB` scratch cap, disabled insertion-order preservation and
374,865,920 committed Wasm bytes. Its SHA-256 is
`b61a28dd8c6440dfa7c7962f84a4bbaa3da2686a733c9d41ef16de10ee622d57`.

This is deliberately not a general external-sort claim. A 998,000-row wide
payload sort still spills and then traps with `RuntimeError: memory access out of
bounds`; hash-order narrow sorts and a narrow Parquet copy also produced wrong
checksums after spilling. Parquet inventory therefore labels spill as qualified
for fixed-width intermediates and rejects arbitrary wide-row qualification.

## Qualification

Run the controlled persisted adoption campaign with:

```sh
cd experiments/core-ownership
npm run qualify:persisted-adoption -- /new/evidence/directory
```

It runs fresh bounded processes for TS-row-optimized, Arrow-paged and
Parquet-relational at 100,000 and 200,000 features for balanced and
evidence-heavy profiles. Persisted serialization and the resident canonical input
are isolated in a separate process from certified open/query measurement.
Comparable boundaries are certified open, five exact counts, bounded inspection
and sampled process-tree RSS. Exact count and bounded-inspection fingerprints must
match before comparison. A persisted candidate qualifies only with at least a
1.25× controlled count-speed or sampled-RSS benefit. The generated receipt is the
source of truth; no adoption claim is made without it.

The final November 22 `index/2` receipt completed all 12 process cells. All eight
persisted candidate decisions had exact count and bounded-inspection parity.
General adoption is **not qualified**:

| Case                | Candidate          | Count-speed benefit | Sampled-RSS benefit | Decision              |
| ------------------- | ------------------ | ------------------: | ------------------: | --------------------- |
| 100k balanced       | Arrow-paged        |            0.00085× |              1.026× | reject                |
| 100k balanced       | Parquet-relational |            0.02169× |              0.898× | reject                |
| 100k evidence-heavy | Arrow-paged        |            0.00053× |              2.944× | case passes on memory |
| 100k evidence-heavy | Parquet-relational |            0.02220× |              2.550× | case passes on memory |
| 200k balanced       | Arrow-paged        |            0.00097× |              1.486× | case passes on memory |
| 200k balanced       | Parquet-relational |            0.03385× |              1.190× | reject                |
| 200k evidence-heavy | Arrow-paged        |            0.00047× |              3.662× | case passes on memory |
| 200k evidence-heavy | Parquet-relational |            0.02175× |              3.412× | case passes on memory |

The persisted lanes provide controlled memory benefit for larger/evidence-heavy
inputs, but both fail the required 100k balanced gate and have substantially
slower exact counts. Parquet also misses the 200k balanced memory threshold. The
current implementation therefore remains an experimental candidate, not the
default replacement for TS-row-optimized. The final `index/2` receipt is
`experiments/core-ownership/reports/persisted-adoption-2026-11-22/receipt.json`
(SHA-256
`eae95ce9d02b788244f9babbe9d255bdbaf6f5e57bd859da13600d8937023cee`).

The 20,000-feature single-process `smoke:persisted` script remains diagnostic
only. It has warm modules and uncontrolled host caches and must not be used as a
storage ranking.

## Validation performed

- experiment schema generation, TypeScript build and authoring typecheck;
- focused Arrow certificate/cache/descriptor/count tests;
- focused Parquet scalar-query, relational-evidence, streaming, backpressure,
  cancellation and storage-corruption tests;
- 20,000,000-row / 300 MiB fixed-width external-sort regression with exact
  result, spill write/read and owned-directory cleanup assertions;
- full private experiment tests;
- root formatting, typecheck and workspace build;
- controlled 100k/200k balanced/evidence-heavy adoption matrix: all 12 cells
  completed with semantic parity; general adoption rejected;
- browser OPFS fixture/control matrix: 42/42 passed across Chrome 156.0.8078.47
  and Firefox 158.0.1 for Arrow and Parquet, with stable source/build/runtime
  identities. Native Safari remains blocked on the Linux qualification host. The
  compact receipt is
  `experiments/core-ownership/reports/persisted-opfs-2026-11-22/summary.json`.

## Remaining limits

- Arbitrary wide-row external sorts remain unsafe and are outside the qualified
  fixed-width Node spill boundary.
- Arrow queries are bounded scans, not persisted interval/index-page lookups;
  the controlled campaign found exact counts substantially slower than the
  resident optimized candidate.
- Browser OPFS fixture/control behavior is qualified for the measured Chrome and
  Firefox versions; browser capacity and native Safari remain separate work.
- Complete result objects and snapshots remain output-sized by contract.
