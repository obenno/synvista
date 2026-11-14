# Compressed OS-file implementation

## Scope and decisions

Private Node/Bun adapter `storage-node` is the default for the capacity runner's
Arrow and Parquet cells. Production packages stay scaffolds. Legacy `arrow` and
`parquet` byte APIs remain explicit compatibility paths; browser qualification
still uses those paths. Browser disk support and native Safari remain open.

- **Arrow:** `apache-arrow-ipc` is an npm alias pinned to Apache Arrow **21.2.0**;
  `lz4js` **0.2.0**, native IPC `LZ4_FRAME` buffer compression. Fixed fast encoder,
  no configurable level; IPC permits `-1` for buffers whose compression grows.
  Keep Arrow **17.0.0** for DuckDB's required CJS table identity and legacy browser
  deployment. There is no new runtime language or SQL engine.
- **Parquet:** existing DuckDB-Wasm **1.32.0**, engine **v1.4.3**, EH worker and
  pinned extension; `COMPRESSION ZSTD, COMPRESSION_LEVEL 3, ROW_GROUP_SIZE 2048`.
  `NODE_RUNTIME` writes actual paths and reads registered `NODE_FS` paths.
  Actual per-file positional read/write calls/bytes/max requests are inventoried.
  No serialized-file transfer, `registerFileBuffer`, or `copyFileToBuffer` on this
  path. These calls remain only in compatibility APIs.
- Keep 512MB database memory setting, one compute thread, no spill, 30-second
  command watchdog. Capacity policy remains 300s/6GiB RSS/5120MiB Node old-space,
  3GiB reserve, 100ms samples. Five sequential candidates permit up to 1500s plus
  harness/build overhead per case; external supervision must allow that interval.

### Primary-source investigation and observed defect

Official sources inspected November 14, 2026:

1. `https://github.com/apache/arrow/blob/apache-arrow-17.0.0/js/src/ipc/reader.ts`
   and its IPC metadata decoder: the legacy path has no compressed-body loader.
2. `https://github.com/apache/arrow-js/releases/tag/v21.2.0` and
   `https://registry.npmjs.org/apache-arrow/21.2.0`: official published version,
   exact tarball/integrity pinned by the private lockfile.
3. `https://github.com/apache/arrow-js/blob/v21.2.0/src/ipc/writer.ts` and
   `https://github.com/apache/arrow-js/blob/v21.2.0/src/ipc/reader.ts`: codec
   registry, file writer, FileHandle positional reader; passing a generic stream
   to the IPC-file reader would collect the whole file, so we pass a FileHandle.
4. `https://github.com/apache/arrow/blob/main/format/Message.fbs`: BUFFER uses
   eight-byte signed little-endian **uncompressed** length; LZ4 uses a single frame.
5. `https://github.com/Benzinga/lz4js/blob/master/README.md`: high-level functions
   use framed LZ4, not raw blocks.
6. `https://github.com/duckdb/duckdb-wasm/blob/v1.32.0/packages/duckdb-wasm/src/bindings/runtime_node.ts`:
   `NODE_FS` opens OS descriptors and uses positional `fs.readSync/writeSync`.
7. `https://github.com/duckdb/duckdb-wasm/blob/v1.32.0/packages/duckdb-wasm/src/bindings/bindings_base.ts`:
   registration/flush APIs. `directIO` is requested; actual host calls, rather
   than that flag alone, establish the filesystem path.
8. `https://duckdb.org/docs/stable/data/parquet/overview.html` and
   `https://duckdb.org/docs/stable/data/parquet/metadata.html`: COPY compression
   settings and footer compression/size inspection. Real pinned-engine probes
   additionally verify support rather than inferring it from current docs.

The unmodified Arrow 21.2.0 probe wrote a compressed length **2383** where the
decoded buffer was **600000** bytes. Its own reader still accepted it, so mere
same-library round-trip equality is insufficient. `arrow-ipc.mjs` subclasses the
pinned writer only to correct each compressed buffer's length prefix. It does
not change framing, codec, schema, or body offsets. A raw footer/message/frame
test checks the advertised lengths independently of that correction. Upstream
upgrade must retain this test and remove the correction only after verification.
This is a private experimental workaround, not an upstream release fix.

## Ownership and memory

Canonical input is detached/validated before asynchronous preparation. Mapping
uses 2048-row Arrow batches and global ID-to-ordinal maps; citations stream in
2048-row groups. The Arrow writer drains each batch synchronously to the OS with
64KiB maximum adapter read/write calls, closes/fsyncs, then opens a fresh positional
reader. Empty collections retain typed schema-only files. Variable-sized records
mean batch byte sizes are data-dependent, not a fixed 2048-row byte bound.

Arrow retains the decoded vector working set and shared JS indexes. Numeric/key
projections duplicate payload information. Inventory reports actual unique vector
buffer bytes, per-file codec/batch/buffer counts and maximum compressed batch body.
No whole serialized file, canonical-row mirror or reconstruction cache survives
preparation. Queries read Arrow vectors; the files are immutable provenance/backing
artifacts, not an out-of-core query cache. This is explicitly an eager vector
working set loaded from genuine compressed files.
Decoded vector buffers are detached from IPC record-batch bodies: Arrow's `-1`
fallback otherwise retains a view into the serialized body (including compressed
sibling buffers). Temporary decoded copies overlap one batch during loading and
are charged to read/decode; the published store owns decoded buffers only.

Parquet inserts one bounded Arrow batch at a time into one temporary database
table, COPYs that table to disk, drops it, then terminates the writer worker before
opening a new reader worker. The staging table is a decoded, potentially whole
single-table working set under the database limit, not a retained serialized file.
Reader SQL operates on Parquet views; engine cache/buffer allocations and complete
requested query result IPC are inventoried separately. Full reconstruction and
canonical validation occur transiently at load, with every ordinal/key/bounds/
negative-zero/citation projection compared in batches. Only comparison/sequences
metadata and maps survive in JS; cleanup closures have separate activations.

`persistFiles` requires a new caller-owned destination. `loadFiles` synchronously
copies borrowed OS files into a private directory using the OS copy primitive,
checks sizes/hashes, and reads the private files. Source bytes/manifest mutation
after acceptance cannot affect handles. Borrowed files are never deleted. Owned
files remain until prepared/selection/accepted-operation pins are all released;
disposed handles reject new work. Ordinary failure/disposal removes owned files.
SIGKILL cannot run cleanup: capacity uses per-candidate receipt directories, and
leftover private files there are diagnostic evidence, never silently retried.

Manifest admission preserves 19 tables, scalar counts, flags, 200000-feature cap,
1GiB aggregate serialized-byte ceiling, canonical validation and projection checks.
Persisted metadata/diagnostics/results are frozen. Full metadata, UTF-16, absent/
null, negative zero, evidence/citation order and original revision identity remain
the existing canonical contract.

## Timing and evidence boundaries

Existing nonoverlapping API phases and failure/null totals retain their meaning.
Nested fd3 details separately identify `file-encode-compress-write`,
`file-reopen-read-decode`, and `file-cleanup`; **never add them to API totals**.
Write includes mapping, compression, bounded hash I/O and writer shutdown. Read
includes reader startup, codec inspection, reads and decoding; subsequent canonical
validation, mapping comparisons and indexes remain within preparation. This is
composite attribution, not a claim to isolate CPU compression from physical I/O.
Oracle/harness phases remain separate. Interrupted detail records survive kills.

Each file inventory includes path, OS device/inode/filesystem type, logical bytes
and SHA-256. Runtime receipts hash codec/Arrow/DuckDB packages, extension, adapters,
lockfile, build and helpers. The local storage mount is `/dev/nvme0n1p1`, Btrfs,
`compress=zstd:3`; filesystem compression is additional to native format codecs.
OS caches are uncontrolled/warm after writing, file size is not RAM, and this
shared machine does not support a speed/storage winner conclusion.

## Validation status

Root fixture integrity reports **0 errors and 18 unavailable external artifacts**
in this isolated checkout (exit 0); this does not establish biological fixture
availability or requalification.

Test and host receipts are recorded externally under
`/data/tmp/opencode/synvista-co-a-disk-storage-implementation-2026-11-14-01`.
The root development record and later result section carry exact final outcomes.
Historical 2/4/6GiB ledgers remain unchanged. Only the requested sequential 10k
balanced Node/Bun smoke is scheduled after a clean implementation commit; no full
35-attempt campaign, broader capacity qualification or storage selection is implied.
