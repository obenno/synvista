# Compressed OS-file implementation

The original validation/smoke sections describe measured source `7cb2f7d`.
Parent review subsequently found an IPC length-admission defect; the correction
and its separate validation evidence are recorded at the end of this document.

Subsequent corrected-source capacity: `CAPACITY-DISK-2026-11-14.md` measures clean
`8e6f346` in the established seven-case/35-attempt campaign: **32 passed, three
failed, zero skipped**. Its source, timeout, full resource/file-stage tables and
failure artifacts are separate from the original smoke below; historical claims
and receipt pins retain their original scope.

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
Historical 2/4/6GiB ledgers remain unchanged. The following results cover only the
requested sequential 10k balanced Node/Bun smoke and implementation checks.

## Final validation and installed consumers

Measured implementation: **`7cb2f7d40a0974c770046d00464fb1a429ae75d4`**, clean detached
worktree based on `2803cf8`. Implementation commits, in order: `10b7774` (file
adapters), `bb77c29` (future freeze variants), `29b1deb` (full table cardinality),
`b778e81` (fixture availability record), `7cb2f7d` (decoded buffer ownership).
This result record is a subsequent documentation-only change.

- Final full experiment Node suite: **104 passed**, zero failures/skips
  (`experiment-full-node-sealed.log`); experiment build/typecheck passed.
- Final targeted Bun: **52 passed, 1 explicit V8-only skip**, zero failures across
  seven files (`bun-targeted-sealed.log`). The skip is the V8 old-space-abort
  fixture, not a storage behavior test.
- Final independently packed/installed file, decoded-ownership and timing
  regressions: **37 Node passed; 36 Bun passed, 1 V8-only skip**
  (`packed-sealed/receipt.json`). All **115** recorded adapter/build/source/
  consumer/test/script hashes match the measured worktree. Runtime adapters and
  build came from the tarball; tests/consumers/scripts were copied into the
  independent installation. The pinned extension remained an explicit external
  deployment input.
- `hosts-02/qualification.json`: Node packed, Bun packed/direct TS, positive and
  source declarations, expected negative-declaration rejection, Chrome and Firefox
  passed. **73** recorded code hashes match; `adapters/arrow-ipc.mjs` and
  `adapters/storage-node.mjs` predate the final cardinality/decoded-buffer fixes.
  Final installed regressions above cover those fixes; the full host/calibration
  matrix was not rerun. Chrome **156.0.8078.47** and Firefox **158.0.1** exercise
  explicitly legacy buffer-backed paths.
- Root build, package dry-runs and **61 tests** passed during implementation;
  final root `npm run check` and `git diff --check` passed. Fixture availability
  remains the separate 18-artifact limitation above.

Failed development evidence remains intact: initial Bun heap/spawn fixtures,
red file/timing/cardinality/buffer-retention regressions, and `hosts-01` Bun
packed/direct-TS aggregate timeouts at the former 240-second host limit. The
corrected aggregate host budget is `3 * 300000 + 60000`; per-candidate capacity
policy and the database watchdog are unchanged. No capacity cell was retried.

## Post-commit 10k balanced smoke

Node **24.19.0**, then Bun **1.4.0**; seed **11**, five fresh candidate processes
per runtime, strictly sequential. **10 passed, 0 failed, 0 skipped**. Both case
supervisors exited 0 with no signal/error. Node case wall **10.613 s**; Bun
**11.540 s**, including receipt hashing and harness overhead. Candidate lifecycle
sums are **9.925 s / 11.116 s**; completed API processing sums **8.973 s / 10.361 s**;
reported process user+system CPU sums **13.968 s / 18.726 s**.

All 10 cells match complete input/snapshot identity, fingerprint, summary, 120
count results, layout block count and fanout. Each also passed its two independent
full-selection oracle comparisons and retained selection materialization after
prepared disposal. Input: **10,000 features, 5,000 pairs, 10,000 observations,
100 blocks, 6,000 memberships**, 4,694,162 serialized JSON bytes. Every cell
reports 21 completed, nonoverlapping phases with matching fd3/stdout totals.

| Runtime | Candidate          | Lifecycle s | API processing s | Prepare s | Sampled RSS GiB | Logical file bytes |
| ------- | ------------------ | ----------: | ---------------: | --------: | --------------: | -----------------: |
| Node    | TS-reference       |       0.623 |            0.438 |     0.430 |           0.186 |                  — |
| Node    | TS-row-optimized   |       0.608 |            0.421 |     0.409 |           0.174 |                  — |
| Node    | TS-store-optimized |       0.697 |            0.515 |     0.446 |           0.177 |                  — |
| Node    | TS-arrow           |       2.629 |            2.436 |     2.226 |           0.390 |          1,502,198 |
| Node    | TS-parquet-db      |       5.368 |            5.164 |     2.920 |           0.757 |            464,261 |
| Bun     | TS-reference       |       0.598 |            0.469 |     0.456 |           0.219 |                  — |
| Bun     | TS-row-optimized   |       0.621 |            0.486 |     0.473 |           0.241 |                  — |
| Bun     | TS-store-optimized |       0.804 |            0.643 |     0.577 |           0.271 |                  — |
| Bun     | TS-arrow           |       2.623 |            2.458 |     2.213 |           0.417 |          1,502,198 |
| Bun     | TS-parquet-db      |       6.470 |            6.305 |     3.600 |           0.798 |            464,261 |

RSS is the 100ms same-process/thread sample, includes input/snapshot/oracle/harness
resources, and can miss peaks. Raw `resourceUsage.maxRSS` is retained separately;
it is not added to or substituted for this sampled counter. File bytes are logical
lengths, not Btrfs allocated blocks or resident memory. These shared-host,
single-seed observations do not establish a performance or storage winner.

### Nested file-stage detail

Seconds below are already inside API processing: write/read within `prepare`,
cleanup within `dispose-selection`. **Do not add them to processing totals.**
Other preparation includes validation, full projection comparison and indexing.

| Runtime | Format  | Encode/compress/write s | Reopen/read/decode s | Cleanup s |
| ------- | ------- | ----------------------: | -------------------: | --------: |
| Node    | Arrow   |                0.511244 |             0.082608 |  0.000745 |
| Node    | Parquet |                1.005643 |             1.119099 |  0.000715 |
| Bun     | Arrow   |                0.236688 |             0.104537 |  0.000628 |
| Bun     | Parquet |                1.430179 |             1.234401 |  0.000492 |

For each format, all **19 per-file sizes and SHA-256 values match across Node and
Bun**; paths/inodes differ on the same recorded device. Both formats report zero retained
serialized-file bytes and no canonical-row mirror. All ten candidate temp roots
are empty after completion; final selection release removed each private store.

- Arrow: **36 record batches, 86 compressed buffers, 107 permitted `-1` fallback
  buffers**, maximum serialized batch body **114,424 bytes**. The 18 retained
  canonical-vector tables occupy **7,765,503 unique buffer bytes**, excluding separately inventoried
  JS indexes and transient reconstructions. Eager decoded vectors remain the query
  working set; file-backed provenance does not imply out-of-core Arrow queries.
- Parquet: every footer reports **ZSTD**, requested level **3**, engine producer
  `DuckDB version v1.4.3 (build d1dc88f950)`. Actual `NODE_FS` writer totals:
  **100 calls / 464,261 bytes**, maximum request **22,785 bytes**. Reader totals at
  load completion: **423 calls / 773,250 bytes**; at allocation inventory:
  **131,566 calls / 16,332,690 bytes**, maximum request **26,071 bytes**. The latter
  precedes pinned materialization and is not a final-lifetime I/O total. Both
  runtimes report **29,097,984 committed Wasm bytes** at inventory; this is not
  native live allocation or whole-process RSS. Logical OS reads may hit page cache.

### Evidence verification and pins

`smoke-audit.json` verifies all **337** sealed tracked/build files, **4,752** installed
dependency/extension hashes and both executable hashes; each receipt's **57**
source/build hashes and runtime hashes match. It also verifies phase/category
arithmetic, fd3 event identity, nesting, policy, all-cell output identity,
cross-runtime file identity, codec inventory and final directory cleanup.
`smoke-summary.json`, `smoke-verification.json` and `installed-hash-comparison.json`
provide narrower reproducible summaries. Audit scripts and preserved failures are
included in the external `artifact-sha256.json` evidence manifest; dependencies and
browser profiles are excluded there, with dependency identities in the receipts.

All paths below are relative to the external evidence directory named above:

| Artifact                         | SHA-256                                                            |
| -------------------------------- | ------------------------------------------------------------------ |
| `capacity-node-10k/receipt.json` | `f69f3f079ff5397b81b943a8e64bcf9a48e298cf94c766137e0e5425600c15f2` |
| `capacity-bun-10k/receipt.json`  | `d34b8487e586e6de9f833c07340eafde963617162854eebb7f64d6e27a086d5d` |
| `pre-capacity-seal-final.json`   | `18d79e71e0d1a0fdc271f21bce8eadf136cf39f460c7e63d7ce6ac4fce48012c` |
| `packed-sealed/receipt.json`     | `e92badc9bd4dcd5cf7346e84d7611cc524b314bda78f2807a67e0e9d9b9fe976` |
| Final installed tarball          | `be60f72bdcb737b06624c8b72e792a1275942a80f3a6a76e4b120b813b8721ee` |
| `hosts-02/qualification.json`    | `3274db3560812f7b000bc8d6b495c680579841c9d5b21b39b5aac9718cd940c5` |
| `smoke-audit.json`               | `d4f43bcbf8af5da2ba72e1e480e32a084b4d2b1fe8aa180a8276cd35bf2643ae` |
| `research-receipt.json`          | `8aaaf3736e16044639c1554ef2373b20dbaa8db2e39dded775c6f639095778fb` |

Input/snapshot SHA-256:
`9c20cc9a35dfcd918535a31c76fba2bb391ab477d44013b430de6bd057de1434`.
Request SHA-256:
`f68fa5b5db98152fc037386d9adbd35cb692c50b60b213190e56853ce873972a`.
Canonical fingerprint:
`07e810a3040ecab986a5a89954c6ee9315d06d3b4e77f94c6a548bf53d14335d`.

### Remaining qualification boundaries

The full 35-attempt campaign, 100k/200k and five-seed capacity/lifecycle coverage
are deferred. Browser disk support, native Safari, controlled retained/process-tree
peak memory, and missing acquisition/biological evidence remain open. Compression
interoperability checks use raw IPC metadata/frame verification plus fresh pinned
readers, not another language implementation. The prior `verified-*` roundtrip
artifacts predate the final decoded-buffer fix; the sealed tests above supersede
their implementation coverage.

Host page caches and load were uncontrolled; only **84/96 KiB swap free** was
recorded before the Node/Bun cases. Native format compression is additional to the
Btrfs `compress=zstd:3` mount. Results support parent review of this private
implementation, not production adoption or a CO-D storage decision.

## Parent-review correction — decoded-length validation

Starting from handoff `3be2a39`, parent independent review reproduced a malformed
IPC file being accepted: persist a valid tiny dataset with a long compressible
label, replace one compressed buffer's uncompressed-length prefix **27989 → 1**,
and refresh the manifest SHA-256. `loadFiles` succeeded and exact canonical
snapshot equality still held. The writer's length-prefix correction was correct;
the loader's independent length check was insufficient.

### Cause, correction and source confirmation

`inspectIPC` used `lz4.decompress(frame, length)` and checked the returned array's
length. In pinned **lz4js 0.2.0**, that helper allocates the claimed size and slices
the result using the decoder's byte count. An overshooting end index is clipped
to the allocation size, hiding actual output larger than the claim. Arrow's own
reader did not reject the malformed prefix, so canonical round trips could not
compensate for the faulty admission check.

The narrow correction uses
`lz4.decompressFrame(frame, new Uint8Array(length))` and compares its **logical
decoded-byte count** to the claimed length. The decoder increments that count even
when writes exceed the typed-array destination. Allocation still uses the admitted
claim, limited to **1GiB per buffer**; no unbounded decompression-size inference or
whole-file buffer is introduced. Valid `-1` fallback, framing, writer, ownership,
canonical validation and timing boundaries retain their existing behavior.

Primary confirmation used the published npm release
`https://registry.npmjs.org/lz4js/0.2.0` and its integrity-verified tarball. Published
`lz4.js` is byte-identical to the installed source (SHA-256
`16a1df1eb50e74c1cbb0c4f4e947385b4918910a8081cd4bac90318b1052f2bb`).
`decompressBlock` returns its incrementing destination index; `decompressFrame`
returns that index; the high-level helper slices it (`lz4.js` lines 203–261,
380–457, 522–539). A saved probe decodes 27,000 actual bytes into destinations
of 0, 1, 27,000 and 27,001 bytes: the frame decoder reports 27,000 every time,
whereas the high-level helper returns lengths 0, 1, 27,000 and 27,000.

### Regression and evidence boundaries

New `test/arrow-file-prefix.test.mjs` reaches public `persistFiles`/`loadFiles`
through real OS files. It parses raw metadata independently of `inspectIPC`,
proves the fixture has LZ4 frames and `-1` fallback buffers, and modifies only
eight prefix bytes. Cases: **too-small positive 1, zero, actual length + 1, valid**.
Each malformed case refreshes delivery SHA and requires the specific length
mismatch error, owned-copy cleanup and byte/hash preservation of every source
file. The valid control checks the complete canonical snapshot and disposal.

Parent probe: red accepted **27989 → 1**, green rejects with
`Arrow uncompressed length mismatch`. New Node and Bun regressions were red on
positive-too-small and zero, with valid/too-large controls passing, then all four
passed after correction. An initial Bun red run also exceeded its default 5s
timeout in the valid control; it remains preserved. A 30s test-local timeout
removed that harness failure before correction and did not change runtime policy.

All correction receipts, copied parent reproduction, source confirmation and
test self-review are under the **new** directory:
`/data/tmp/opencode/synvista-co-a-disk-prefix-correction-2026-11-14-01`.
Original evidence under `synvista-co-a-disk-storage-implementation-2026-11-14-01`
and every original receipt pin above remain intact. **Original smoke measured
`7cb2f7d`; corrected `adapters/arrow-ipc.mjs` is newer and was not remeasured by
capacity or a whole host matrix.** Corrected-loader tests establish admission
behavior, not new performance or capacity results. Browser/Safari, acquisition,
controlled-memory and full-capacity qualification gaps remain open.

### Correction validation and pins

- Relevant file, prefix, decoded-ownership and timing suites: **41 Node passed**;
  **40 Bun passed, 1 existing V8-only skip**, zero failures. This includes full file
  literal/scan/geometry/retained-revision and multi-batch behavior, not the entire
  104-test experiment suite.
- Experiment `npm run build` and `npm run typecheck`, root `npm run check`, and
  `git diff --check` passed.
- Separate offline packed installation: **5 Node / 5 Bun focused prefix and
  decoded-ownership tests passed**. **62** adapter/build/source/test/manifest hashes
  match the worktree; **3,302** installed dependency hashes recorded. Tests and the
  fixture helper were copied to the installation; runtime modules came from its
  tarball. No whole host matrix was rerun.
- `test-review.md` records direct self-review using `review-testing`; no nested
  agents. Initial failures remain preserved in this new evidence directory.

Paths below are relative to the correction evidence directory, except the two
explicit source/test paths. Pins identify the corrected module and its tests;
they do not replace any original smoke receipt pin.

| Artifact                                                     | SHA-256                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| `experiments/core-ownership/adapters/arrow-ipc.mjs`          | `b45f0de80b218c1d5e438059eff656d87230db4422b38bc9645ec783d2e6a110` |
| `experiments/core-ownership/test/arrow-file-prefix.test.mjs` | `9526d2abdadd194939c0737b461bd59bec317fb1eb750ae3a0706899a1789161` |
| `parent-probe-green.log`                                     | `32692d36a7791710c65db03c3887d0b6e367a1794ea74a4a3018352362f50b96` |
| `targeted-node.json`                                         | `1d74a3ccbe6ff52ce3ea179ec1fb4ea7e0eca71a7c13d5d5599077ce371b6fb3` |
| `targeted-bun.json`                                          | `1f64f05a0ee12072da74f8e30a6994137b6ba23a1279c1642d5dd11226bc17bb` |
| `packed/receipt.json`                                        | `64d581eca1d858509ce12e874d90d177f8922fafd5f53cdf17fdc09239716cb8` |
| Corrected installed tarball                                  | `5051d23c1d87a8e88fc1f0a99bb54ee54160dd0475eacdf40e1b590ac15f0a15` |
| `lz4-source-semantics.json`                                  | `42559473204588260ac01dbea63eb35b5d871dd7e2661f2240eecd98f9ef4969` |

## Parent verification and integration

Fast-forwarded the isolated commit sequence through `3be2a39`, then the reviewed
loader correction `2467b533a365bc0d1e779cfde969055949ba5163`, into
`feat/internal-alpha-integration`. Parent review covered native compression,
positional filesystem I/O, decoded-buffer ownership, full projection/cardinality
checks, borrowed files, accepted-operation lifetimes and nested timing.

Independent parent verification checked **213 original artifact files**, **337
sealed source/build files** (309 Git objects at the measured commit plus 28 build
files), **4,752 dependency/extension hashes**, **115 final installed graph hashes**
and **2,637 installed host hashes**. All ten smoke receipts agree on complete
canonical identity, 120 counts, phase arithmetic, file identities and cleanup.
The documented two-module difference in the earlier host receipt was confirmed.

The parent reproduced malformed-prefix acceptance, reviewed the isolated fix and
independently confirmed rejection after correction. All **47 correction artifacts**,
**62 installed source/build/test hashes** and **3,302 installed dependency hashes**
were verified. An independent locked offline install and build in the integration
checkout matched the measured runtime graph before correction. After correction,
**56/57 original smoke source/build hashes match**; only `adapters/arrow-ipc.mjs`
differs. All 62 corrected installed graph hashes match the integrated files.
The original smoke is **not** a measurement of the corrected loader.

Final checks on the integrated checkout:

- Full experiment `npm test`: **108 Node passed**, zero failures/skips.
- File/prefix/decoded-ownership/timing tests: **40 Bun passed**, one existing
  V8-only skip, zero failures. Node and Bun runs were sequential.
- Private locked offline installation, build and typecheck passed; root
  build/check/package dry-runs and **61 tests** passed; diff checks passed.
- These functional checks cover corrected integrated source. No capacity or
  whole-host matrix rerun is implied.

### Independently recomputed CPU totals

These rows retain the original `7cb2f7d` 10k-balanced, seed-11 measurement scope.
CPU is process-reported user plus system time, including worker/oracle/harness
work; it is not CPU attributed solely to API processing. File-stage timings above
remain nested within API processing and must never be added to these totals.

| Runtime | Candidate          | Lifecycle s | API processing s |  CPU s | Sampled RSS GiB |
| ------- | ------------------ | ----------: | ---------------: | -----: | --------------: |
| Node    | TS-reference       |       0.623 |            0.438 |  0.782 |           0.186 |
| Node    | TS-row-optimized   |       0.608 |            0.421 |  0.764 |           0.174 |
| Node    | TS-store-optimized |       0.697 |            0.515 |  0.903 |           0.177 |
| Node    | TS-arrow           |       2.629 |            2.436 |  3.151 |           0.390 |
| Node    | TS-parquet-db      |       5.368 |            5.164 |  8.368 |           0.757 |
| Bun     | TS-reference       |       0.598 |            0.469 |  0.852 |           0.219 |
| Bun     | TS-row-optimized   |       0.621 |            0.486 |  0.896 |           0.241 |
| Bun     | TS-store-optimized |       0.804 |            0.643 |  1.110 |           0.271 |
| Bun     | TS-arrow           |       2.623 |            2.458 |  3.609 |           0.417 |
| Bun     | TS-parquet-db      |       6.470 |            6.305 | 12.259 |           0.798 |

### Parent evidence and qualification boundary

Parent evidence is separate from both sealed subagent directories:
`/data/tmp/opencode/synvista-co-a-disk-parent-review-2026-11-14-01`.
Its manifest covers **30 files**, SHA-256
`5175afd6a7bdfc2d91956b53fbd95516c3625a6764b1f65e405772b23e2a6a5f`.

| Parent artifact                         | SHA-256                                                            |
| --------------------------------------- | ------------------------------------------------------------------ |
| `original-evidence-verification.json`   | `456aab6d0920e04a449ac49c18cf146a536575c8b0ede5af06620420a3d102ce` |
| `correction-evidence-verification.json` | `7e257f78759609c4fc94ccd535e3cfe92fffe3b249f455532b6cd4ee0c32972c` |
| `integrated-corrected-identities.json`  | `d0dd54ea509d287fb7c6b922f400e4c214d7b987f5e4f3c70a11f2c268c8be2f` |
| `integration-tests.json`                | `586bdc177674d211a8afc1fbf9b1ef73dbf439fbb206ad9d91176d563797aaaf` |

Main-checkout fixture integrity passed: **3 manifests, 0 errors, 0 unavailable
external artifacts**. Those raw/capture artifacts are present in the main
checkout, whereas the isolated implementation checkout correctly reported 18
unavailable artifacts. This does not close missing historical acquisition,
approval or locked canonical biological evidence gates. The full disk-backed
campaign, browser disk/native Safari and controlled-memory qualification remain
open; no storage winner is selected.
