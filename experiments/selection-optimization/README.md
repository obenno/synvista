# Selection optimization — immutable builders, numeric consumers and direct counts

Isolated experiment, **not a production package or benchmark winner**. Both
indexed TypeScript and Rust/Wasm implement the same public seam:
`prepareFixture(input, backend, options?)` → `Prepared.selectRegions(request)` →
completed consumer. The existing immutable `Selection` row interface remains
unchanged.
SO-02 result-array and SO-03 snapshot-array builders are independently selectable.
`Prepared.selectCompact(request)` adds opaque compact selection and explicit
completed consumers; full materialization honors the prepared result builder.
`Prepared.countRegions(request)` adds direct count-only traversal without selected
ordinal or row output.
SO05 adds atomic caller-owned compact coordinate batches and completed geometry.
SO07 adds independently selectable private numeric consumer columns; numeric-source
selection does not replace any other axis or the SO06 direct-count operations.

## Verified acquisition

### SO09 report boundary

`report/` contains the separate report-only Python CLI, public synthetic integrity
tests and interpretation methodology. These files are outside the complete frozen
measured roots and are never imported by a measured runtime. Test fixtures are not
performance evidence. `report/README.md` documents actual-result readback commands;
`report/methodology.md` records completed-work, uncertainty, attribution and memory
rules. `report/decision-report.md` contains the completed frozen-matrix findings.
Continue using the exact retained qualified tarball below; never repack this later
README and assign it the historical qualification.

Actual SO09 coverage: **648 independent runtimes** (486 primary, 108 retention,
54 secondary gather), **5,346 task-trial cells**, 42,768 individual completed calls,
10,692 fixed batches / 49,896 completed operations and 864 retention points. No
partial/resumed matrix. Raw, every-trial statistics, all 216 workload recommendations,
matched rows/columns, backend comparisons and checks remain at
`/data/tmp/opencode/synvista-so/evidence/so-09/`. External final handoff:
`/data/tmp/opencode/synvista-so/handoffs/so-09.md`.

Decision: keep compatible row/default behavior. Broad count/inspection and matched
numeric-column geometry have workload-specific follow-up signals; full-row
consumption has no resolved >=20% expansion signal versus eager rows. Columns add
storage, preserve canonical rows and can pin a whole snapshot. No universal Wasm,
language or production approval; no controlled-host, representative-biology, Safari
or rendering claim. Shared-host load reached 633.39; see report limits before using
any timing or prep amortization. Fresh retained-artifact qualification passed
2,206 tests in each required engine, without repacking the updated README.

### SO08 installed qualification and SO09 reproduction

`scripts/qualify-installed.mjs --out NEW_DIRECTORY` packs this experimental package,
installs it offline into a physical independent consumer, reads back every tarball
member, and executes unchanged public semantic tests through package imports. Browser
copies originate only from that installation. Node host imports in the same tests
are adapted to an explicitly inventoried browser test host; assertions, fixtures,
literal expectations and BigInt references are unchanged. The host compares typed
elements with `Object.is`, not JSON: signed zero, absent/undefined and exact UTF-16
remain distinguishable. Native/VM machinery stays in Node; foreign-realm views use
an iframe in browsers. Strict no-waiver positive and unsuppressed negative declarations
use `exactOptionalPropertyTypes:true`, `skipLibCheck:false`. Actual HTTP response
bytes for the imported module closure and every declaration/Wasm file are hashed
against installed members, with executable/flags/process/page identities retained.
Revision3 can instead take `--tarball RETAINED_TGZ --sha256 EXACT_HASH`: it copies
the exact retained artifact into the new qualification scope without repacking.
Every installed member must equal that tarball; implementation/declaration/Wasm,
contract and package metadata also match the rebuilt workspace. Only the historical
README may differ. The revised Node/browser measurement modules execute a literal
arithmetic-median check, and every served harness file is HTTP-byte verified.

Named candidates preserve individual attribution: `row-control`, `row-result`,
`row-snapshot`, `row-reuse`, `compact-row`, `compact-columns`, `direct-count`,
`row-dense-indexed`, `compact-dense-indexed-columns`. Direct counts apply only to
count; other tasks are explicit N/A. `row-reuse` separates the matched preallocated
geometry interface, not a pure allocation-only claim. Matched compact columns add
`16*N+8*M` bytes, reuse zero and retain canonical rows; their numeric-ordinal map
keys differ from row-backed scoped-string keys. No Wasm copy is removed.

`bench/scalable-reference.mjs` is an additional independently implemented streaming
BigInt reference with nested exact-ID endpoint maps. It is cross-checked against
unchanged `bench/consumer-oracle.mjs` and literal outputs; the acquired oracle remains
unchanged. This avoids quadratic endpoint search at 1m, not exact-output verification.
Sequential-versus-indexed numeric gathers remain a **secondary local-copy** diagnostic
in separate runtimes: public canonical rows supply independently checked identical
values; diagnostic columns/address arrays/output allocations are retained explicitly.
This is not package-private column, query, lazy-map or completed-consumer timing.
`scripts/qualification/pilot.mjs` runs **labeled pilot only**, including actual 1m
preparation, independent reference and all useful tasks. It also records isolated
zero/one/four-result memory cases for every named candidate/backend/runtime and both
disposal orders. Input/oracle roots, outputs, explicit Node GC requests and null
Firefox metrics remain explicit; heap/RSS, ordinal/output/column payload and Wasm
capacity are different quantities. A compact selection pins its whole snapshot.

After the fresh revision3 pilot, `scripts/qualification/freeze.mjs` takes
`--artifact DIRECTORY --pilot DIRECTORY --out NEW_JSON --previous REVISION2_JSON`.
The published protocol is `protocol/so08-qualified-revision3.json` plus SHA256
sidecar. The original `so08-qualified-v1.json` revision2 remains historical and is
not usable against changed source. Revision3 binds actual source,
artifact, consumer/workload/request/output identities and an enumerated schedule:
Node/Chromium/Firefox, both backends, 10k/100k/1m, sparse/medium/broad, all applicable
tasks and **three genuinely independent process/page replicas per cell**. Each
candidate/backend/size/replica gets a fresh Node process or browser process+page;
only its prepared handle is reused across sequential task/selectivity passes.
Prepared, page and OS caches are not interchangeable cold-start claims. Candidate
rotation/reversal retains residual imbalance (nine candidates, three replicas),
not a perfect Latin square: under `protocol/so08-qualified-revision3.json`,
`compact-row` ran before `compact-columns` in all three replicas in six cells
(`{node, chromium, firefox}` × `{typescript/1000000, rust-wasm/100000}`), so
relative execution order cannot be separated from representation in those six
cells. Same-run controls accompany every block.

Frozen primary counts: four deterministic requests/selectivity, two warmups,
eight individual calls, two fixed batches (8 sparse/4 medium/2 broad), two separate
diagnostic calls and four existing-selection reads after first use. Primary calls
always select afresh and complete the demanded consumer/checksum inside timing;
disposal is separate. Batched handles/receipts live to batch end; reusable buffers
are overwritten sequentially. Repeated existing selections are a distinct scenario.
Eight observations give coarse p95 (often maximum), not manufactured significance,
confidence intervals or a precise break-even. Phase medians are nonadditive;
batch-amortized p95 is not individual-call latency p95.
Statistics use the sorted central observation for odd sample counts and the
arithmetic mean of the two central observations for even counts. p95 remains the
nearest-rank observation `ceil(0.95*n)`; empty estimates are null. Original v1/v2
pilot raw statistics retain their old upper-middle estimator/identity; revision3
uses new qualification and all 198 new pilot runtimes, not relabeled old timings.

```sh
export PATH=/home/xzx/Development/synvista/node_modules/.bin:$PATH
export PLAYWRIGHT_MODULE=/home/xzx/Development/synvista/node_modules/playwright/index.mjs
# SO08 qualification/pilot only, always new evidence directories:
flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/qualify-installed.mjs --out /absolute/new/installed
flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/qualification/pilot.mjs --artifact /absolute/new/installed --out /absolute/new/pilot
# SO09 only, after accepted frozen SO08 handoff (do not edit frozen runner):
flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/run-qualified.mjs --protocol protocol/so08-qualified-revision3.json --out /absolute/new/final
# Same identity / completed receipts must verify before any resumed work:
flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/run-qualified.mjs --protocol protocol/so08-qualified-revision3.json --out /absolute/new/final --resume
```

The final runner verifies source/package/harness/protocol and exact completed-cell
coverage/checksums before resume, uses exclusive destination/stream writes and
retains failed/partial attempts. Under destination ownership it enumerates every
existing entry before any runtime: unknown/out-of-pilot IDs, malformed names,
missing bases/intermediate attempts without a verified completion, symlinks and multiple completions reject
without creating earlier work or overwriting evidence. A single verified completion
is reused even when earlier attempt directories are absent; skipping does not
depend on base-directory existence. Partial attempts without a completion must
be contiguous from the base before retry; a new sibling never fills a historical
gap. A live destination lock is never stolen. Hard-kill
stale locks require explicit investigation. `--pilot-cells N` is labeled runner
qualification only and cannot be resumed as a final matrix. SO08 does not run the
final matrix. Revision3 evidence belongs to
`/data/tmp/opencode/synvista-so/evidence/so-08-revision3/`; original `so-08/` is immutable;
handoff supplies exact artifact/protocol/verdict and receipts. Shared-host pilot
and installed qualification are not controlled hardware, Safari, real-data,
rendering/GPU/input-to-frame, speedup/winner or production/backend acceptance.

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

The same choice applies to explicit compact `.materialize()` and
`consumeCompactFullRows`, including compact selections made by
`profileCompactQuery`. It is captured in private selection state at creation,
remains usable after prepared disposal and cannot be changed by mutating the
supplied preparation options. `Selection` extends public `SelectionDescription`;
there is one materializer and no ordinal/buffer exposure or alternate lifecycle.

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

SO-02 retained evidence: `/data/tmp/opencode/synvista-so/evidence/so-02/`.
Initial locked smoke (**superseded for timing after candidate-order review**)
completed all 12 processes/36 cells with 288 individual
samples, 72 batches (864 operations) and 288 diagnostic samples; every checksum
matched (trial sink `1756854248`). Broad selections returned 1,847–1,853 original
row references. Completed individual trial-median ranges overlapped, including
slower indexed-fill trials. **Keep control as default**; retain indexed fill for
the final comparison, not as an accepted speedup. `measurement-notes.md` records
separate gathering/freezing observations and limits; final-source acceptance and
any superseded-run labels are in the handoff, not inferred from historical runs.

Reviewed smoke is `evidence/so-02/smoke-reviewed/`, manifest
`79b98b060f4d1cf3d905fdd68e93f8ca73e0c786f752757651d2cfb0baa89190`.
It verifies within-backend alternating builder starts, all 60 measured hashes and
the same 12-process sample/checksum counts above. Its broad completed trial-median
ranges also overlap and include regressions; **no default change or speedup claim**.
The initial run is preserved, not pooled into reviewed results.

**Historical source only:** that SO02 timing manifest measures
`873e8ccabaefdefb304660c77f9708cfe7bb0e8c`, before compact integration. The retained
archive `/data/tmp/opencode/synvista-so/preserved/so-02-873e8ccabaef.tar.gz` has
SHA-256 `96b60500f6371a6dc74d5cac3d9fdab69733a8e8e2fb4c93e75acfcfe22e95d0`.
It does not measure this combined implementation. New
`evidence/so-02-reconcile/` contains **untimed** combined behavior, strict installed
consumer and 10k oracle replay checks only; SO08/SO09 own final combinations and
measurements. No old timing or memory sample is silently relabeled or pooled.

## Compact selections (SO04)

`Prepared.selectCompact(request): Result<CompactSelection>` uses the same checked
request and ordinal kernels as the row control. It retains **private owned**
ordinals plus the exact immutable snapshot, not a dataset/revision-string lookup,
the prepared Context/maps, or kernel. TS already returns a fresh ordinal array;
Wasm's existing `.slice()` ownership copy remains unchanged. No raw ordinals,
buffers or Wasm views appear at the package export boundary; `CompactSelection`
is an opaque type, not an exported constructor or structural stand-in.

Data methods return `Result`, using the existing structured diagnostics:

- `describe()` returns frozen dataset/revision and resolved query/subject modes.
- `counts()` returns frozen query-feature, subject-feature and pair totals. This
  is a constant-size read **after** selection computed output ordinals, not the
  SO06 direct-count kernel or a constant-time query.
- `featureAt("query" | "subject", position)` and `pairAt(position)` resolve one
  zero-based **selected position**, not an input ordinal or persistent ID.
  Invalid roles yield `invalid-role` at `["role"]`; non-safe-integer, negative or
  out-of-range positions yield `invalid-position` at `["position"]`, before any
  record lookup. Rejection leaves the handle usable. Negative zero denotes zero.
- `materialize()` returns a fresh frozen row container and three fresh frozen
  arrays every call, preserving control ordering and original frozen-record
  identity. No result cache or deep clone is introduced. The shared builder in
  `src/rows.ts` honors `resultArrayBuilder` selected at preparation: default
  control Array.from/subarray or indexed fill. Compact private state captures
  that option independently of the prepared handle and never exposes ordinals.
- `dispose()` drops the private snapshot/ordinal state; permanent and idempotent.
  All later data/consumer access returns `disposed-selection` at `[]`.

Prepared disposal still releases its context/kernel and rejects new operations
with `disposed-instance`. **Existing compact selections remain usable**, so any
live compact selection pins its **whole** immutable snapshot even when very few
records qualify. Disposing a selection cannot invalidate records/rows already
returned, and does not promise immediate GC or OS-memory reclamation. Different
prepared snapshots sharing the same identity/revision labels stay independent.

`consumeCompactCount`, `consumeCompactInspection`, `consumeCompactFullRows` return
structured results with the exact frozen `completed-rows-v1` receipts/checksums.
Inspection resolves only the fixed seeded draws and consumes the same attributes
without materializing full arrays. Full rows explicitly materialize and read all
records; handle creation alone is not completion. The diagnostic-only
`profileCompactQuery` separates request checks, kernel work, existing ordinal
copy and handle creation; subsequent completed consumption is measured separately.
SO05 coordinates/bulk extraction below do not silently materialize full rows.

### Compact completed smoke and retention observations

```sh
flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/compact-smoke.mjs --out /absolute/new/evidence/compact-smoke
```

The outer lock serializes the full timed run against other SO tickets. Protocol
and measured source/artifact/fixture/request hashes freeze before child processes.
Three independent Node trials/backend alternate backend/candidate order; 10k
features, sparse/medium/broad (sparse=medium at this size), count/inspection/full
rows, 8 individual calls/cell, 4 warm-ups and 2 fixed batches (16/16/4). All exact
preflight outputs and timed checksums must match independent SO01 oracles before
acceptance. Primary samples include fresh creation **plus completed consumer**;
disposal and diagnostic phases stay separate. No successful result serialization
or parity assertion belongs in the timed path. Batch receipts/selections stay
live until batch end; batch p95 is not individual p95; phase medians are not sums.

Eight separate `--expose-gc` processes cover both backends, row/compact candidates
and both disposal orders with identical two-GC-request observation policy. Keep
zero/one/four-selection heap/RSS/external/arrayBuffer observations, then disposal
and dropping. Compact ordinal payload bytes are `4 * (3 + q + s + pairs)` per
selection; these exclude object overhead and the pinned snapshot. Control has
three frozen arrays of existing record references, not copied biological rows.
Kernel bytes distinguish TS accounting from committed Wasm capacity. Returned
inspection references/row arrays are not numeric-output buffers. GC observations
are neither exact retained-size/peak-memory proof nor a reclamation guarantee.
This remains a shared-host Node smoke, **not final performance**, browser
qualification, amortization, a winner, a production migration or paint evidence.

## Atomic compact coordinate batches (SO05)

```ts
const result = selection.extractCoordinates({
  query: { start: 0, count: 2, coordinates: new Float64Array(4) },
  subject: { start: 1, count: 1, coordinates: new Float64Array(2) },
  pairs: { start: 0, count: 2, endpoints: new Uint32Array(4) },
});
```

All three batches are required. Each independently specifies a **zero-based selected
position** `start` and nonnegative safe-integer `count`; `0 <= start <= total` and
`count <= total - start`. Negative zero denotes zero. No implicit truncation: callers
request the smaller final batch explicitly. `start === total, count === 0` and empty
selections work, but every buffer is still checked on zero-work calls. Exact roles
are `query`, `subject`, `pairs`; unknown slots are rejected. Batch records are
ordinary/null-prototype objects with exactly the required own enumerable **data**
properties. Accessors (including hidden slots), symbols, extra properties, custom
prototypes and missing slots reject without invoking caller getters. Proxy
sandboxing and mutation of platform intrinsics before module initialization are
outside this ordinary-object contract.

Feature outputs are `Float64Array` strides `[start, end]`, **base pairs**, original
nonnegative safe-integer positive-length half-open `[start,end)` intervals. No
clipping, 32-bit narrowing or negative-zero normalization. Query/subject selected
orders include unmatched features. Pair outputs are `Uint32Array` strides
`[queryIndex, subjectIndex]` in canonical selected pair order, including **all**
alternatives. Indices address each **complete selected role**, not the input
snapshot, another selection, or the requested feature batch. Self-comparison roles
may have different subsets; even shared biological endpoints map separately.

Only the first `2 * count` elements of each view change; tails and bytes outside
nonzero-offset subviews stay untouched. The frozen `CoordinateBatchReceipt` reports
separate written feature/pair counts and `outputBytes = 16*q + 16*s + 8*p`, **not**
backing capacities or allocations. It exposes no private views, ordinals, lookup
maps or live Wasm memory. Caller mutation cannot affect any row/selection or a
later extraction. Previous selections still work after later queries and prepared
disposal; selection disposal is idempotent/permanent and takes precedence over bad
arguments (`disposed-selection` at `[]`). Already returned outputs stay owned.

### Buffer policy and atomic validation

Supported output storage is **attached, fixed, nonshared ArrayBuffer backing only**.
All shared/growable and all resizable backing reject (including in-bounds fixed
views or `maxByteLength === byteLength`). Detached views reject even at zero count;
attached zero-length views are valid. Intrinsic brand/getters, not `instanceof`,
caller methods, tags or ordinary `.buffer`/`.length`, establish element type,
capacity, byte offset and backing storage. Genuine foreign-realm views/subclasses
are accepted; own/subclass shadows are bypassed. Prototype fakes, DataView,
Float32/Int32 and brand-spoofed views reject.

The complete operation preflights all records, ranges, actual brands, supported
storage, view capacities and cross-output **written** byte ranges before writing.
Every requested pair endpoint is resolved and integer/Uint32/role-bound checked
before the first write. Nonempty intersections sharing one supported backing buffer
reject; touching/disjoint written prefixes and empty footprints may share storage
even if unused view capacity overlaps. Cached validated references and indexed
stores avoid caller property/method callbacks after preflight. An invalid call
leaves every caller buffer and public selection behavior unchanged; later valid
calls recover. Structured diagnostics:

| Code                    | Path                                                      |
| ----------------------- | --------------------------------------------------------- |
| `disposed-selection`    | `[]`, before other checks                                 |
| `invalid-role`          | unknown root slot                                         |
| `invalid-batch`         | invalid container/descriptor or missing/extra nested slot |
| `invalid-range`         | `[role, "start"                                           | "count"]`     |
| `invalid-buffer`        | `[role, "coordinates"                                     | "endpoints"]` |
| `unsupported-storage`   | same buffer slot                                          |
| `insufficient-capacity` | same buffer slot                                          |
| `overlapping-output`    | later conflicting role                                    |
| `invalid-endpoint`      | `["pairs", selectedPosition]`, private invariant guard    |

No full record/coordinate/endpoint materialization cache is added. Coordinates
read frozen **rows**, not new numeric columns. On first nonempty pair extraction,
two private scoped-ID → selected-local-position maps are built lazily (one entry per
selected role feature, including unmatched features). They remain with that
selection, do not retain the prepared context/kernel, and release with selection
state. Fresh-query timing includes this construction; repeated extraction may
reuse maps and is labeled separately. Map/string/JS-object retained bytes are
engine-dependent, not equal to ordinal/output byte formulas. A live selection still
pins the **whole immutable snapshot**. SO07 owns the independent consumer-column axis.

### Completed geometry with allocation separated

`consumeCompactCoordinates(selection, workspace, output): Result<CoordinateReceipt>`
fills the **same four outputs and checksum** as SO01 `consumeCoordinates`, without
constructing full selected row arrays. `CoordinateWorkspace` has raw-batch `query`,
`subject` Float64 buffers and `pairEndpoints` Uint32 buffer. Capacity may differ per
role; a nonempty collection needs at least two elements; its batch capacity is
`floor(length/2)`. Empty roles may use attached zero-length buffers. `CoordinateOutput`
has query/subject four-scalar geometry, pairEndpoints two-scalar mappings, and
pairGeometry three-scalar geometry as frozen `completed-rows-v1` above. Callers
allocate these separately; only required prefixes change, and receipt buffers are
exactly the supplied references. `outputBytes` counts written geometry bytes,
`32*(q+s+p)`, not scratch capacity. Workspace raw writes total `16*(q+s)+8*p` bytes.
Final output arrays intentionally remain output-sized useful geometry; they are
not retained dataset columns. Buffer reuse avoids output allocation, **not copying**.

The complete consumer checks all seven workspace/output slots, capacities, storage
and all nonempty written-range conflicts before any write. A workspace/output
conflict rejects even if a particular role is processed earlier: persistent output
must survive later batch writes. Paths prepend `workspace`/`output`. No buffer
method/getter callbacks are used after preflight. `consumeRowCoordinatesInto(rows,
output)` is the row comparator with identical preallocated geometry/checksum work
and output validation, for canonical row selections returned by this package; it
does not validate arbitrary forged row selections. Original allocating
`consumeCoordinates` remains unchanged for SO01 compatibility. Literal fixture
geometry is 288 output bytes and checksum **944682682**; precision/derived-midpoint
rules remain those of `completed-rows-v1`.

Coordinate extraction is independent of `snapshotArrayBuilder` and
`resultArrayBuilder`; both prepare entry points accept the options together.
Regular/profiled compact handles capture the result builder for later full-row
materialization even after prepared disposal; geometry reads the exact snapshot,
not a builder-specific or identity-label lookup. Public coordinate tests exercise
all eight snapshot/result/backend cells, including preserved full-row record
identity/lifetime, without using output equality to pretend it identifies a private
gather-loop choice. Shared `src/rows.ts` remains the single accepted materializer.

```sh
node scripts/coordinates-packed.mjs /absolute/new/evidence/packed
flock -x /data/tmp/opencode/synvista-so/measurement.lock \
  node scripts/coordinates-smoke.mjs --out /absolute/new/evidence/coordinate-smoke
```

The smoke freezes source/artifact/protocol/workload hashes, uses three independent
Node processes/backend and rotates three candidates: original allocating
`row-control-v1`, preallocated `row-reuse-v1`, row-backed `compact-batches-v1`.
The reusable row comparator supplies a like-for-like reused-output baseline,
including output preflight and indexed stores rather than SO01's per-stride `set`;
its difference from SO01 is **not** a pure allocation-only causal estimate. No typed
columns or direct counts. Control snapshot construction, 10k fixture/request seeds, sparse/medium/broad
requests (sparse=medium at10k), 64-record coordinate batches, eight individual calls,
four warm-ups and two fixed batches (16/16/4) are declared before runs. Primary
samples include **fresh selection + demanded extraction + completed geometry and
checksum**, private lazy-map construction included. Buffer allocation is separately
timed for reused candidates; original control retains allocating consumption inside
timing. Preflight exact outputs and every completed checksum use independent SO01
oracles outside timing. Successful Result unwraps branch on `!ok`, no eager JSON
or parity assertions inside measured work. Repeated access after first consumption
has its own samples; no warmed-map result is called fresh-query latency. Diagnostic
query and extraction+geometry phases are separate, not additive medians. Fixed-batch
receipts/selections remain live through batch end, but reused outputs are overwritten
sequentially. Batch-amortized p95 is not individual p95.

Twelve independent retention processes cover three candidates/both backends/both
disposal orders. Input is dropped after preparation; two GC requests precede every
observation. Stages distinguish zero/one/four selections, before/after first map
construction, one reused geometry output/workspace, prepared disposal, selection
disposal and dropping outputs. Retained map entries, ordinal payload, raw writes,
geometry bytes and TS kernel estimate/Wasm committed capacity are reported apart
from heap/RSS/external/ArrayBuffer observations. No exact map-size, peak-memory,
GC/OS-reclamation, browser/100k/1m/final-combination, speedup/winner/amortization,
representative-biology, paint/GPU/input-to-frame or production claim follows.

Retained isolated SO05 `smoke-final/` protocolv2 belongs only to its72-file manifest
`2dad68ccff5cdc02d1292ca2c502523cec527892fb1c77cdfe63475d5fe0afa8`,
archived with isolated source33a4719 before SO02 option reconciliation. New combined
build/public/type/physical-installed checks qualify the current source, **not**
combined timing. Never relabel these isolated observations or the earlier superseded
protocolv1 as a measurement of the later merged preparation/materialization path.

### Snapshot/compact reconciliation evidence

Both `prepareFixture` and `Prepared.prepare` retain
`PreparationOptions.snapshotArrayBuilder: "control" | "dense"`, with control the
default. Both builders support the same compact methods, immutable record identity,
structured diagnostics and disposal rules; choosing compact is not a replacement
for a preparation option. `test/compact*.test.mjs` and the independently installed
packed consumer exercise both builders/backends, including oracle and lifecycle
coverage. The subsequent SO02 reconciliation adds its independently selected
result builder to shared `src/rows.ts` without replacing those compact methods.

Retained SO04 smoke/retention observations belong to isolated source
`e6fb0dad67539438e8da570b95c5c533bc82ca21`, before SO03 preparation plumbing was
merged. Retained SO03 observations likewise belong to its separately identified
source/manifest. Neither measures this changed combined implementation or establishes
combined performance. `/data/tmp/opencode/synvista-so/evidence/so-04-reconcile/`
contains new **untimed** combined behavior/build/installed-artifact checks; no
full timing or memory rerun, no browser/final-performance qualification claimed.

## Independently selectable dense snapshot construction (SO-03)

```ts
const prepared = prepareFixture(input, backend, {
  snapshotArrayBuilder: "dense", // "control" is the default, including omitted options.
});
```

`PreparationOptions` is a separate preparation-axis object, not fixture metadata
or a combined candidate enum. `Prepared.prepare` accepts the same third argument.
Its own descriptors are detached/checked without invoking getters. Unsupported,
null or explicitly undefined builder values fail with `invalid-shape` at
`["snapshotArrayBuilder"]`; invalid option containers/unknown properties also fail
structurally. Omitting the builder retains the control. Further independently
owned result/selection/numeric axes belong alongside it, not instead of it.

The dense candidate changes **only accepted-array population** in the shared
descriptor traversal: append each inspected/detached child densely, then freeze
the completed array. Control still defines immutable indexed own properties.
Both inspect the same own keys/descriptors, in the same order, and keep the same
object `defineProperty` handling, schema/version/biological checks, ancestor-cycle
detection, visit/depth/array limits, string-versus-numeric diagnostic paths and
first-error precedence. Own symbols reject before array size checks; holes/extra
keys usually fail `resource-limit` at the array, while balanced hole/custom-key
cases reach canonical-index validation. Hidden/accessor indices fail with the
string index path without reading the property. Array prototype restrictions
remain distinct from ordinary/null-prototype object checks. No JSON round-trip,
metadata omission, signed-zero normalization or narrower coordinates are used.

The structural schema/projection/generated types, object-key semantics, query
validation, kernels, row builder and completed consumers are unchanged. No
snapshot-inspection API/private-storage tests were added: public tests prove
metadata acceptance/rejection, row/nested-record detachment, immutable returned
records, independent handles, exact values/identity, literals and independent
oracle outputs. Arbitrary options metadata is not returned by this public seam;
its hidden post-copy identity/content cannot be observed here. Its unchanged
object traversal and recursive ownership follow from the scoped source delta,
not from a claim that unchanged query output proves inaccessible metadata values.
The 40-million-visit and million-feature ceilings remain unchanged in source;
smoke tests exercise depth/array guards, not exhaustive allocation at those limits.

### Reproduce the isolated comparison

```sh
node scripts/snapshot-packed.mjs /absolute/new/evidence/packed
flock -x /data/tmp/opencode/synvista-so/measurement.lock \
  node scripts/snapshot-smoke.mjs --out /absolute/new/evidence/snapshot-smoke
```

`snapshot-packed` installs a real tarball offline and runs the public snapshot
tests plus strict positive/negative declaration consumers against its installed
exports, with both builders/backends. Browser qualification remains SO-08.
`snapshot-smoke` freezes its source/artifact/fixture/workload/output hashes before
any trial. It holds constant the **control row result builder**, original kernels,
10k fixture seed `0x51ab29`, 8 sparse/medium/broad requests, 4 completed tasks,
4 warm-ups/task, 8 individual samples/cell and 2 fixed batches (16 sparse/medium,
4 broad). Sparse/medium coincide at 10k and are labeled. Three independent fresh
processes per builder/backend run sequentially, alternating backend/candidate
order. The outer shared lock prevents concurrent SO measurements. Primary timing
includes fresh selection plus completed useful work; successful Result unwrapping
does not serialize output, and independent parity runs outside timing. Preparation
wall time and like-for-like validation/ownership, columns, backend, Wasm transfer,
index and disposal phases remain separate; phase medians are not additive.

Separate fresh `--expose-gc` processes measure identical input/prepared/zero, one,
three frozen broad row-result liveness. Two explicit GC calls precede each point;
the same roots are read after GC. Then release input, dispose prepared with rows
retained, and drop all rows/handles. No independent oracle rows or coordinate
buffers remain in memory trials. JS heap/RSS/external/ArrayBuffer observations are
separate from TypeScript's kernel-byte estimate or Wasm's committed capacity.
Dropping references does not guarantee GC or OS reclamation. These are **not**
peak-memory, whole-snapshot-pinning or compact-selection measurements.

### Retained smoke observations and limits

`/data/tmp/opencode/synvista-so/evidence/so-03/smoke-final/` retains **12 timed and 12
memory processes**; exact preflight outputs and every timed/diagnostic checksum
matched independent oracles on both builders/backends. Manifest SHA-256
`14f3a03538ce783049ffe8c4e126255eb3f3359e0bdffd80218d5dd9f313d824`.
Preparation wall ranges: TypeScript control **86.114–124.183 ms**, dense
**70.867–81.081 ms**; Rust/Wasm control **81.962–92.663 ms**, dense
**71.499–77.409 ms**. Input-plus-prepared, zero-results heap observations were
approximately **11.90 MB control vs 11.45 MB dense** (TypeScript), **11.82 MB vs
11.36 MB** (Wasm), decimal MB. Kernel byte reports were identical within backend:
478,500 TS estimate; 2,162,688 Wasm committed bytes. These small shared-host
observations do not establish causality for GC/peak memory, a general speedup,
amortization, browser/100k/1m/final-matrix acceptance or representative biology.
Full per-cell raw samples/ranges and memory stages remain primary; no pooled
confidence interval or backend/production winner is inferred.
The earlier `smoke/` is preserved but superseded: self-review restored the exact
control object-property expression (rather than sharing a temporary child value),
then reran every timing/memory process under the shared lock with final source.

## Private numeric consumer columns (SO07 / #29)

```ts
const prepared = prepareFixture(input, backend, {
  numericSource: "columns", // "rows" remains the default
  snapshotArrayBuilder: "control", // independently selectable: control | dense
  resultArrayBuilder: "control", // independently selectable: control | indexed-fill
});
```

Both prepare entry points use the same descriptor-based option checking. Invalid,
null or explicitly undefined numeric sources reject at `["numericSource"]`; option
accessors are never invoked. The structural schema/projection/generated contract,
input validation, request checking, region/pair selection algorithms, result
builder and original allocating row consumers stay unchanged. Compact regular and
profiled handles capture their exact snapshot, result builder and consumer-column
reference. Count, seeded inspection and full-row consumers still resolve the
original canonical frozen records. All four tasks are completed on both sources;
choosing columns is not choosing a different biological engine or a count strategy.

### Exact storage and reads

The original **kernels already use numeric typed storage**. Shared input encoding
creates a temporary `Float64Array` with five fields per feature and two endpoint
ordinals per pair (`40*N + 16*M` bytes). The TypeScript kernel owns Float64 starts,
ends and interval-tree maxima; Uint32 ranks, offsets, adjacency, subjects and marks;
and JS tree-ID arrays. Rust/Wasm owns its equivalent numeric vectors, transfer/input
and working/output storage inside linear memory. Kernel implementation and safe
Wasm-to-JS selected-ordinal `.slice()` copy are not changed by SO07.

The column candidate adds **two private `Float64Array`s**, start/end by snapshot
feature ordinal, and **two private `Uint32Array`s**, query/subject feature ordinal
by canonical pair ordinal. Coordinates pass the existing shared safe-integer,
positive-length, half-open validation first; Float64 stores preserve `-0` and
`MAX_SAFE_INTEGER`. Endpoint ordinals are explicitly checked for integer,
nonnegative, Uint32 and snapshot feature bounds **before** any narrowing. Existing
resource ceilings (1m features/2m pairs) remain unchanged. No handwritten schema or
additional validator is introduced.

Columns are constructed exactly once per successful prepared immutable snapshot,
not per query/extraction/consumer. All its compact handles share that private
object; separately prepared inputs with identical dataset/revision labels have
separate columns. No existing kernel buffers are reused: **reused bytes = 0**.
This deliberately leaves kernels unchanged and gives both backends the same
kernel-independent lifetime after prepared disposal. Reusing disposed Wasm memory
would violate that lifetime; backend-specific TS aliasing would confound this first
comparison. Payload added is **`16*N + 8*M` bytes**, excluding four typed-array
wrappers, buffers and the private wrapper's engine overhead. Canonical frozen rows,
exact UTF-16 identifiers, optional labels/metadata, prepared lookup context and
kernel storage are **not eliminated**. Column construction transiently coexists
with the existing input transport; retained payload is not peak memory.

With `numericSource: "rows"`, extraction reads `row.start/end` and canonical pair
endpoint references directly, retaining SO05 scoped-string → selected-position
maps. With `"columns"`, **every extracted bound reads a private Float64 column**;
pair endpoints read private checked Uint32 columns. Selection-sized lazy maps then
map each role's snapshot ordinals to that role's complete selected-local indices.
They use numeric keys, not scoped strings; this lookup/key-representation difference
is part of this declared numeric-storage candidate, not an unchanged-map or pure
coordinate-load-only claim. Both use the same canonical selected ordinal order,
batch/output preflight, endpoint bound checks, caller stores and useful geometry.
No full row materialization is hidden in column extraction. Empty/unmatched roles,
alternatives and same-annotation self-comparisons retain separate role indexing.

All internal buffers remain runtime-private; only scalar preparation metrics and
caller-owned output receipts cross package exports. `NumericColumns`, raw arrays,
buffers, live Wasm memory and implementation subpaths are not public exports. The
SO05 attached/fixed/nonshared storage policy, real brands, all-slot preflight,
written-byte alias checks, nonzero offsets, atomic rejection/recovery and ownership
are identical for both numeric sources. Existing selections pin their **whole
snapshot plus optional columns** after prepared disposal, even before their first
extraction. Selection disposal permanently releases its own references/ordinals/maps;
other selections remain usable. Neither disposal promises immediate GC/OS return.

`PreparationMetrics.columnsMs` remains the original kernel transport construction.
New `consumerColumnsMs` is the separate optional consumer construction interval
(row source records its branch/timer overhead); `consumerColumnBytes` is the exact
added payload; `consumerColumnReusedBytes` is zero. `kernelBytes` and
`Prepared.memoryBytes()` **still describe only the kernel**, not total JS dataset
memory. Total preparation includes validation/ownership, transport, optional columns
and backend/index construction; phase medians are not additive.

### Bounded installed Node evidence

```sh
node scripts/numeric-packed.mjs /absolute/new/evidence/packed
flock -x /data/tmp/opencode/synvista-so/measurement.lock \
  node scripts/numeric-smoke.mjs --out /absolute/new/evidence/smoke \
  --packed /absolute/new/evidence/packed
```

The packer physically installs the actual `@synvista-experiment/selection-optimization`
tarball offline (not a workspace link), verifies every packaged/installed member
against rebuilt bytes, runs public literal/oracle/atomicity/lifetime suites across
both sources/backends/builders, and performs strict `skipLibCheck:false` positive
and exact unsuppressed negative declaration checks without compiler waivers.
Closed private runtime exports are checked. No browser qualification is claimed.

`so-07-numeric-smoke-v1` freezes source/dist/artifact/fixture/request/protocol hashes
before any child trial, verifies them afterwards, and imports **the physically
installed package** for every primary, memory and diagnostic process. Three
independent Node processes per backend/source (12 total), 10k frozen fixture,
sparse/medium/broad requests (sparse=medium at10k), four warmups, eight individual
calls and two fixed batches (16/16/4) complete **count, inspect, coordinates and full
rows**. Control snapshot/result builders, request/selection algorithms and reused
caller buffers stay fixed between the matched numeric sources. Source starts
alternate by trial+backend; backend order reverses on odd trials. Setup, total
preparation, optional column construction, output allocation, query+completed task,
separate diagnostic request/kernel/copy/handle/consumer and disposal are retained.
Repeated existing selections after initial use are explicitly separate. All parity
checks run outside primary timing; every completed checksum is checked. Successful
unwraps do not serialize results. Fixed-batch handles/receipts stay alive to batch
end; reused geometry buffers are overwritten sequentially. Batch-amortized p95 is
not individual p95; this small shared-host smoke is not final performance evidence.

Six secondary gather processes compare sequential/indexed **local numeric copies**
derived from installed public rows. Each layout produces exactly the same ordered
coordinate/endpoint values and consumed sum, verified outside timing. Diagnostic
Float64/Uint32 columns, address arrays, output bytes and copy construction are
accounted separately. It does **not** expose/time package-private columns, request
validation, kernels, lazy maps or completed useful geometry, and cannot substitute
for the primary selection-plus-consumer result. No gather-only speedup is promoted
to a completed-consumer claim.

Eight fresh `--expose-gc` processes compare identical 0/1/4-selection liveness and
both disposal orders, with input dropped/no oracle retained, one reused output and
workspace, and two GC requests per observation. Report optional columns **once per
snapshot**, own ordinal payload `4*(3+q+s+p)` per selection, selection-sized maps
(number vs scoped-string keys), raw writes `16*(q+s)+8*p`, geometry writes
`32*(q+s+p)` and scratch capacity separately from heap/RSS/external/ArrayBuffer
observations. TS kernel accounting is an estimate (JS tree-ID estimate included);
Wasm is committed linear capacity, not equivalent live payload. **Not zero-copy**:
raw batches and geometry outputs still copy values, canonical rows remain retained,
and the safe Wasm ordinal copy remains. No exact JS retained-size/peak/GC/OS-return,
browser/100k/1m/final matrix, stable winner/amortization, renderer/GPU/input-to-frame,
representative biology or production-adoption claim. Slower or larger is valid;
keep rows as default. Retained receipts/failed attempts and exact measured identities
live under `evidence/so-07/` and its parent handoff, never under the sealed baseline.

#### Retained isolated SO07 smoke observation

Manifest `034effd91bf5c0a05ce9b8dba4a5880afc508766509595dde94245a24920222f`
binds12primary,6secondary gather and8memory processes. All primary trial sinks
**1378037776**, equal-value gather sums**168776663**; exact preflight and every
checksum passed. Three broad coordinate trial-median ranges (ms): TypeScript
rows**1.5501–1.9705**, columns**0.9355–0.9632**; Rust/Wasm rows**1.4842–1.8377**,
columns**0.9545–1.2669**. Optional column construction**1.5365–3.6617ms** across
backends/trials; total preparation varies/includes regressions. Added retained
payload**198,496bytes** for10,000features/4,812pairs, reused0; canonical rows remain.
Broad output625query/626subject/600pairs:7,416ordinal bytes/selection,1,251map entries,
24,816raw writes,59,232geometry bytes,2,560scratch bytes. Other completed tasks vary;
count/inspection/full rows still use canonical rows, so their timing differences
are not evidence of faster column loads. **No winner/default change**.

These samples belong only to the retained85-member measured source/dist/installed
archive SHA256 `3b953bfbd8e70821757dff4bd3bdf04a0367d228909f26bc9e0cba3b3183f3b1`;
not a later count integration, browser/final matrix or general speedup. Full raw
samples, prep phases, output allocation, repeated-use, gather/local-copy limitations,
GC policies, source readback and failed attempts remain under `evidence/so-07/`.

## Direct region counts (SO06 / #28)

`Prepared.countRegions(request): Result<RegionCounts>` returns a fresh frozen,
constant-size value: `datasetId`, `revision`, resolved `queryMode`/`subjectMode`,
and separate numeric `queryFeatures`, `subjectFeatures`, `anchorPairs`. It uses
the **same** live-handle check and shared corrected request validation as eager
and compact selection. Only omitted modes default; explicit null/undefined and
unsupported modes fail with the existing structured diagnostics. Identity is the
exact prepared snapshot's scalar identity, not a global label lookup. No ordinal,
row, buffer, Wasm view/pointer or disposal obligation is returned by a count.
The scalar result remains usable after later queries and prepared disposal;
new count/profile calls after disposal fail `disposed-instance` before requests
are inspected. Snapshot and result builders remain independently selectable.

`consumeDirectCount(counts)` completes the identical three-total FNV checksum as
`consumeCount(rows)` and `consumeCompactCount(compact)`; only the route to those
totals differs. Compact `.counts()` is still a read after output-sized selection,
not a direct kernel query. `profileCountQuery` is a separate diagnostic pass with
request, count (including fixed Wasm scalar reads) and frozen-result construction
phases. It does not report a fictitious zero-cost ordinal copy, nor replace
primary fresh-query-plus-completed-consumer latency. Phase medians are not sums.

### Traversal and actual working storage

Both numeric kernels advance the same nonzero membership generation used by
ordinary selection. They visit the existing augmented subject interval tree,
increment the subject total and mark **absolute feature ordinals**. They then
visit the query tree, increment its total and scan each qualifying feature's
existing CSR adjacency; each pair whose subject endpoint has the current mark
increments the pair total. This includes unmatched role features and **every**
qualifying canonical alternative, self/forward/reverse pair; query and subject
remain separate even in self-comparisons. Strict half-open predicates and subtree
max-end pruning preserve long overlaps and touching exclusion. All coordinates
remain exact binary64 safe integers; negative zero is not normalized.

No selected query/subject/pair list, result-sized ordinal array, row collection,
pair sorting or new membership-sized allocation is used by `count`. Existing
marks are **4N bytes** and shared with selection; existing trees/CSR are reused.
New per-call storage is three counters, fixed-size closures/tuple/result and the
balanced traversal stack, **O(log largest role tree)** deep. Work depends on tree
nodes visited plus adjacency scanned for selected query features; it is **not
constant time**. Generation wraps using uint32 arithmetic, clears all N marks
and resumes at one; both query methods call that same advance/clear helper.
Normal interleaving has behavioral coverage; 2^32 calls are not executed merely
to force rollover, and no private-generation injection test is used. Source
review, not allocation hooks/private-layout assertions, supports traversal claims.

Rust's count visitor safely borrows starts/ends/tree fields separately from the
mutable marks field; it does not collect IDs to appease borrowing or use unsafe
lifetimes. The original selector's traversal/order and output assembly remain
intact apart from sharing unchanged numeric argument and generation rules.
The unchanged JS full-selection `.slice()` still owns the Wasm ordinal copy.

Private checked Wasm ABI: `qb_count(eight f64 args)` returns **1 for success**, even
for zero totals, **0 for invalid numeric args/no kernel**; `qb_counts()` addresses
three u32 counters. JS checks both exports, calls first, obtains a **fresh
post-call** memory view, immediately reads three scalar values and exposes none
of that view/buffer/pointer. The count entry drops prior Rust ordinal output on
success/failure, resets counters before evaluation and never constructs ordinals.
Dropping Vec storage does **not** shrink committed linear-memory capacity or
guarantee allocator/OS reclamation; earlier JS-owned selections remain valid.

Existing TS `memoryBytes()` is typed payload plus estimated tree ID slots
(`28N + 8M + 16T + 4`, T=role memberships), excluding snapshot/maps/JS overhead.
Rust element payload remains `20N + U(N+1) + (4+U)M + (U+8)T`, U=`usize` bytes,
excluding Vec capacity/headers/allocator; rank/cursor construction temporaries
are separate. Wasm `memoryBytes()` instead reports committed capacity. Fixed
three-u32 ABI counters are **12 bytes**, not a JS-object-size claim. A compact
result's private ordinal payload is `4(3+Q+S+P)` bytes and pins its whole snapshot;
row arrays retain existing record references; direct scalar results pin neither.

### Reproduce count checks and locked comparison

```sh
npm run build
npm run typecheck
# Original acquired parity test includes native timing: lock the full suite.
flock -x /data/tmp/opencode/synvista-so/measurement.lock npm test
cargo test --offline
cargo test --offline --release
node scripts/packed-counts.mjs /absolute/new/evidence/packed-counts
flock -x /data/tmp/opencode/synvista-so/measurement.lock \
  node scripts/count-native.mjs /absolute/new/evidence/native-counts
flock -x /data/tmp/opencode/synvista-so/measurement.lock \
  node scripts/count-smoke.mjs --out /absolute/new/evidence/count-smoke
```

Native `--count --dump` calls the actual direct Rust method and emits triples;
`--dump` retains exact ordinal output. Timed `--count` consumes all three counters
with the native checksum and labels its narrower numeric-only scope. Native
timings never stand in for JS completed-consumer results.

Count smoke freezes source/artifact/native-binary/workload/output hashes, versions
and hardware before three independent processes/backend. Fixed 10k fixture and
sparse/medium/broad requests (sparse=medium here), control snapshot/result options,
three routes, **four warm-ups, eight individual samples and two fixed batches**
(16/16/4) per cell. Candidate starts rotate by stable backend index + trial, each
starts once/backend; backend process order alternates. Every fresh operation
queries and consumes the same useful three totals/checksum; exact independent
oracle preflight/checksums run outside timing, no eager success serialization.
Disposal and separately instrumented phases stay separate; batch results remain
live until batch end. Batch-amortized p95 is not individual p95.

Twelve separate memory processes (backend × route × both disposal orders) use
identical input drop/two-GC-request policy, zero/one/four retained results, then
32 fresh queries with four retained, disposal and dropping. Readable retained
outputs are consumed after GC. No oracle rows or compact full materializations
remain in these processes. The direct route separately labels a prior-ordinal
output → count transition; high-water Wasm capacity can remain unchanged.
Heap/RSS/external/ArrayBuffers, logical returned payload and kernel estimate or
capacity are distinct, not exact allocation/peak/retained-size/reclamation proof.
Only run timed workloads under the common exclusive lock; behavior/builds are
not competing timings. Retained SO06 receipts live at
`/data/tmp/opencode/synvista-so/evidence/so-06/`; later integration must preserve
the measured source identity rather than relabeling old timings. This bounded
shared-host smoke is not browser/100k/1m/final-combination qualification, a general
speedup/amortization/backend winner, representative biology or production change.

## Combined accepted count + numeric boundary (SO07 reconciliation)

The full SO06/SO07 sections above preserve their original implementation and smoke
records. Current reconciled code includes explicitly accepted SO06
`bd7dba7e6bf51e59d7d4477c62bc3336894f97ab` plus isolated SO07
`9dda9a50ce960c8d04a345dab8ac6fe9d77fa472`. Both count routes, eager/compact/profiled
selection, all four completed consumers, snapshot/result builders and
`numericSource: "rows" | "columns"` coexist independently; **rows remains default**.
Direct count still traverses indexed counters/marks, without output-sized ordinals.
Columns remain additional snapshot-owned **16*N + 8*M bytes**, reused0, not a
replacement for canonical rows or kernel columns. Retained selections share those
columns and survive prepared disposal before their first extraction; returned
buffers remain caller-owned. Compact materialization retains its captured builder.

New public literal count/numeric tracer:48tests across16backend/source/snapshot/
result cells, interleaved counts, error recovery, actual replaced-buffer atomicity,
siblings, canonical identity and both disposal orders. Fresh physical/offline
package replay covers all16cells/all four tasks, direct/profiled counts,28,528raw
partial batches,384atomic rejections and384lazy first extractions after prepared
disposal, using unchanged fixtures/oracles. Strict installed positives and every
retained negative group, including count6/numeric8 and sole-private-brand TS2741
with every public method supplied, are requalified without compiler waivers.
Full combined suite:2,251tests, Rust debug/release4each, native count/ordinal30each.

New receipts: `/data/tmp/opencode/synvista-so/evidence/so-07-reconcile/`;
handoff: `/data/tmp/opencode/synvista-so/handoffs/so-07-reconcile.md`.
Original `evidence/so-07/`, handoff and687-entry seal are immutable. Original SO07
timings identify **uncommitted source atop6b0f532**, manifest
`034effd91bf5c0a05ce9b8dba4a5880afc508766509595dde94245a24920222f`,85member archive;
not final9dda9a5 and **not this new combination**. Original initial unlocked native
durations remain excluded. New qualification is **untimed**; all full/native suites
containing incidental native timed calls use the shared exclusive measurement lock.
No dedicated new timing, combined performance claim, browser/final matrix, default
change, production migration or SO08 work. Parent owns independent review and later
integration/push/ticket closure.
