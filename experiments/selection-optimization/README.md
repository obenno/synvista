# Selection optimization — completed rows and result arrays

Isolated experiment, **not a production package or benchmark winner**. Both
indexed TypeScript and Rust/Wasm implement the same public seam:
`prepareFixture(input, backend, options?)` → `Prepared.selectRegions(request)` → completed
consumer. The existing immutable `Selection` row interface remains unchanged.
SO-02 adds an independently selectable result-array builder. Compact selection,
snapshot-array construction, direct count and retained numeric consumer columns
have their own tickets; result construction does not implicitly enable them.

## Verified acquisition

`baseline.json` identifies the sealed original and every acquired file by SHA-256.
The original implementation is **uncommitted** on
`experiment/rust-wasm-benchmark`; `371784afe07a6578a3f86e81fd3de38f3ada01d1` is its
base HEAD, **not** an implementation commit. The seal hash is
`d38f7d1ae3a120c96aff44f9e245890175dea6a0d147a226d2ed6f1172f2e375`.

`scripts/acquire-baseline.py` verifies all 256 sealed source/evidence files before
optionally making a new replay copy of only the 23 required authored
source/config/contract/test/bench files. No original `dist`, `target`,
`node_modules`, binaries or caches are copied; rebuild offline. It refuses an
existing destination and writes nothing inside the original workspace. Missing
or mismatched evidence blocks acquisition and smoke acceptance. Original
worktrees, archives, research and seals are read-only inputs.

`contract/fixture.schema.json`, `contract/projection.json` and
`generate-contract.py` are unchanged. This projection/generator is the sole
structural authority: generated types and runtime validation derive from it. It
is a fixture subset, not full production dataset validation. Existing biological
validation, descriptor-based ownership, limits, kernels and original baseline
tests are retained. Consumer receipts describe derived work, not a second input
schema.

### Explicitly corrected request behavior

Omitting a mode defaults to containment. The original accepts explicit `null`
as containment but rejects explicit `undefined` during input detachment. The
follow-up rejects **both**, uniformly for both backends and diagnostic queries.
Null/unsupported modes retain `invalid-shape` at `[role, "mode"]`; undefined
retains the descriptor traversal's `invalid-shape` at `["queryMode"]` or
`["subjectMode"]`. No TypeScript type was widened. Valid requests retain exact
literal/oracle parity. Proxy sandboxing remains out of scope.

## Result-array candidates (SO-02 / #24)

`PreparationOptions.resultArrayBuilder` independently chooses `"control"`
(default, original `Array.from` over three ordinal subviews) or `"indexed-fill"`
(three preallocated arrays populated by indexed ordinal reads). Both return the
same fresh **frozen** role/pair arrays and frozen container, referencing original
frozen snapshot records. Dataset/revision, modes, deterministic order, exact
identifiers, unmatched features, alternatives and self-roles are unchanged.
Records are not cloned. Input mutation, mutation attempts on results, later
queries and prepared disposal cannot change an already returned row result.

Options use descriptor-based inspection without invoking getters; unsupported,
null, explicitly undefined builders or unknown keys fail structurally. Selection
request checking, snapshot construction, kernels, numeric transport and the Wasm
ordinal copy are identical between result-array candidates.

`profileQuery` is a **separate instrumented pass**, adding `resultArrayBuilder`,
`returnedReferences`, `gatherMs`, `freezeArraysMs` and `freezeContainerMs` to its
existing request/compute/copy/materialization timing. It gathers all three arrays,
times their three freezes separately, then allocates/freezes the wrapper.
`freezeContainerMs` includes wrapper allocation, not just `Object.freeze`.
Primary selection still gathers/freezes each collection in the original order.
Instrumentation and this sequencing difference mean phases are diagnostic only;
phase medians are not additive or a substitute for completed-consumer latency.

Logical allocation accounting: **three returned row arrays, one result container,
and N existing record references**, no cloned rows, in either candidate. Control
also constructs three temporary ordinal subview objects sharing the ordinal
backing buffer; indexed fill does not. This is source-level accounting, **not an
allocation profiler**: callback/iterator internals, engine array backing-store
capacity/element kinds, GC and pointer sizes are not measured. Kernel working
storage, copied ordinal output, structured result and completed-receipt wrappers
remain shared costs; do not claim they disappear.

## Frozen completed consumers: `completed-rows-v1`

All four functions are public exports. Primary timing always includes a **fresh
query plus completed consumer**, not only selection creation. All rows were
already eagerly materialized by the control. Receipt creation/geometry output
allocation and checksums are useful completed work and remain inside timing.

- `consumeCount(selection)` reads separate query-feature, subject-feature and
  canonical-pair totals and returns a checksum of those three totals. This is a
  row-based count, **not** a direct count-only query or constant-time selection.
- `consumeInspection(selection)` draws **four positions with replacement from
  each nonempty collection** (query, subject, pairs), resetting one xorshift32
  stream to `0x5eed1234` each call. A draw is
  `floor((uint32 / 2^32) * collectionLength)`; no draw is made for an empty
  collection. It resolves/reads only those records, returns their original frozen
  references plus frozen positions, and consumes all fields listed below.
- `consumeCoordinates(selection)` produces fresh **caller-owned** buffers:
  `Float64Array` query/subject strides `[start, end, width, midpoint]` in **base
  pairs**, where `width = end - start`, `midpoint = start + width / 2`.
  Input bounds stay exact safe integers, including negative zero; derived
  midpoints/deltas use normal binary64 arithmetic (near the safe limit a
  half-base midpoint may round). Role order includes unmatched features.
  `Uint32Array` pair strides `[queryIndex, subjectIndex]` are **zero-based,
  selection-local indices into the respective complete role outputs**, never
  dataset ordinals. Endpoints resolve by exact scoped annotation-set/feature IDs.
  Canonical pair order and every alternative are retained. `Float64Array` pair
  geometry strides are `[queryMidpoint, subjectMidpoint,
subjectMidpoint - queryMidpoint]`, also base pairs. `outputBytes` counts these
  new buffers only, not maps/snapshots/JS overhead. Mutation cannot affect source
  rows or later outputs. These arrays are workload **outputs**, not retained
  numeric columns or a bulk compact-extraction API. This is host-neutral geometry
  preparation, **not paint/GPU/input-to-frame evidence**.
- `consumeFullRows(selection)` reads every selected record and returns the
  original frozen row result, number of consumed rows and checksum. It performs
  no extra clone/cache or ID-only stand-in for consumption. Repeated selections
  retain fresh frozen arrays and original frozen record identity.

### Checksum and consumed attributes

Receipts use uint32 FNV-1a, initial `2166136261`, multiplication `16777619`, over
**UTF-16 code units** of each typed scalar text `${typeof value}:${text}`, followed
by separator `65536`. Numeric text is ECMAScript `String(number)`, except negative
zero is explicitly `-0`; absent labels are `undefined:undefined`. Lone surrogates,
empty labels and absent labels remain distinct. This is an anti-elision/parity
checksum, not a cryptographic content identity; manifests use SHA-256.

Inspection/full-row checksums start with dataset ID, revision, query mode, subject
mode. Feature fields in order: annotation-set ID, ID, assembly ID, sequence ID,
start, end, kind, strand, label (including absence). Pair fields: ID, query
annotation-set ID, query feature ID, subject annotation-set ID, subject feature ID.
Full rows feed each collection's length then all rows in order. Inspection feeds
each collection length then each sampled position and its row fields.

Coordinates feed the same header, query count then each four-scalar geometry
stride, subject count then each stride, pair count then each pair's five scalars
`[queryIndex, subjectIndex, queryMidpoint, subjectMidpoint, delta]`. Counts feed only
the three totals in query/subject/pair order. The independent brute-force
selection oracle and independent BigInt checksum/output reference live in
`bench/oracle.mjs` and `bench/consumer-oracle.mjs`; literal consumer checksums are
also worked independently before implementation (command evidence).

## Reproduction (existing tools only)

From this directory, with existing pinned tools on `PATH`:

```sh
export PATH=/home/xzx/Development/synvista/node_modules/.bin:$PATH
python3 scripts/acquire-baseline.py
npm run build
npm run typecheck
npm test
cargo test --offline
node scripts/packed-consumer.mjs /absolute/new/evidence/packed
flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/smoke.mjs --out /absolute/new/evidence/smoke
node scripts/packed-result-arrays.mjs /absolute/new/evidence/packed-result-arrays
flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/smoke-result-arrays.mjs --out /absolute/new/evidence/result-arrays
```

`build` regenerates the contract, compiles strict TypeScript/declaration tests,
and builds dependency-free release Rust/Wasm and native Rust offline, reusing the
installed `wasm32-unknown-unknown` target. Baseline behavioral tests include exact
native ordinal parity, adversarial coordinates/IDs, ownership and validation.
New behavior tests operate only at the approved public consumer seam.
`packed-consumer` installs a real tarball offline into an independent directory,
checks both backends/four consumers and strict positive/negative declarations
without compiler waivers. Browser artifact validation is SO-08, not claimed here.

To replay the original without editing/running builds in its workspace:

```sh
python3 scripts/acquire-baseline.py --out /absolute/new/replay/experiments/original
# Build/test from that derivative directory, not from the sealed original.
node scripts/replay-baseline.mjs /absolute/new/replay/experiments/original /absolute/new/historical.json historical-original
node scripts/replay-baseline.mjs . /absolute/new/followup.json followup-control
```

The labeled replay receipts preserve historical null/undefined behavior, literal
outputs and 10k sparse/medium/broad oracle parity for **each** backend. Replaying
the historical source is a provenance check, not a substitute for a same-run
control or a replay of historical wall times. This ticket's measured control is
`row-control-v1`, with the shared mode correction and declared consumer workload.

## Smoke protocol and limits

`scripts/smoke.mjs` freezes protocol/source/artifact/workload hashes before running
**three independent Node processes per backend**, sequentially and with alternating
backend order. Fixed fixture seed `0x51ab29`, request seed `seed + 1`, **10k**
features, sparse/medium/broad requests, 8 individual calls per task/cell, 4 warm-up
calls, 2 fixed batches (16 sparse/medium, 4 broad). Sparse and medium coincide at
10k in the preserved generator and are explicitly recorded. No seed or candidate
tuning is exposed by this small smoke runner.

Every trial checks exact public row and completed outputs against independent
oracles before warming up. Every measured/diagnostic checksum must match. Source
and artifact hashes are checked before/after trials; seal/source mismatch or
parity failure prevents `accepted.json`. All outputs are exclusive/new paths.

Raw individual query-plus-consumer samples, fixed-batch totals and amortized
throughput, per-trial median/p95/ranges, setup/import/module compilation, wall
preparation and validation/ownership/encoding/backend/transfer/index phases,
diagnostic request/compute/ordinal copy/materialization/consumer phases and
disposal are retained. Diagnostic passes are separate; phase medians are **not
assumed additive**. Batch-amortized p95 is **not individual latency p95**. Batches
retain receipts until the batch ends and account for that bookkeeping; they are
not identical liveness to individual-call samples. No repeated-selection/cache
scenario is mixed into fresh-query samples.

Hardware, Node/compiler versions, manifests and SHA-256s are recorded. Kernel
bytes, process heap/RSS before/after disposal and output bytes are observations,
not equal live allocations, GC reclamation, peak-memory or compact-retention
measurements. No forced GC, browser matrix, 100k/1m final trials, amortization,
speedup, representative biological-data or hardware acceptance is claimed by
this smoke. Later tickets own comparison candidates and final measurement gates.

### SO-02 result-array smoke

`scripts/smoke-result-arrays.mjs` freezes named candidates `row-result-control-v1`
and `row-result-indexed-fill-v1` with control snapshot preparation and the same
`completed-rows-v1` full-row consumer. Three independent processes per
backend/builder (12 total), balanced candidate/backend order, same 10k fixture,
sparse/medium/broad windows (sparse and medium coincide), 4 warm-ups, 8 individual
calls and 2 fixed batches (16 sparse/medium, 4 broad) per cell. A primary operation
performs a fresh query **and reads every returned record/declared attribute**.
Successful unwraps only branch on `!ok`; no eager successful JSON serialization
or assertions run inside timed operations. Every exact preflight output and
timed checksum must agree with the independent selection/consumer oracles.

Retains raw individual/batch samples, separate gathering/freezing/consumer
diagnostics and per-trial median/p95/ranges. Returned-reference totals, logical
array/container/view accounting and point heap/RSS observations are labeled
separately from real engine allocations, peaks or reclamation. Source/artifact,
fixture/workload hashes and tool/hardware versions are frozen before trials and
checked afterwards. Only execute under the shared `flock` above. Slower is a
valid outcome; this smoke does **not** select a winner, attribute combined
materialization cost to freezing, qualify browsers/100k/1m, or migrate production.
