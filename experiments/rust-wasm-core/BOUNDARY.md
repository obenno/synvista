# CO-B ownership and boundary ledger

## Selected design match

CO-D selected `TS-row-optimized`: dense construction, owned immutable canonical
rows, Float64 coordinates/prefix maxima, Uint32 ordinals/CSR adjacency, and typed
selection ordinals. CO-B uses that design without changing storage family to suit
Rust. The Rust core keeps one canonical `Node` row graph plus factual typed stores:

| Store/owner      | Rust representation                                     | Producer | Consumers                                    | Lifetime                             |
| ---------------- | ------------------------------------------------------- | -------- | -------------------------------------------- | ------------------------------------ |
| Canonical rows   | owned UTF-16/f64/null/bool `Node` graph                 | P        | V/export, lookup, S/Q/I/B/R/L reconstruction | revision owner                       |
| Lookup indexes   | UTF-16-keyed feature/block hash maps                    | V/P      | lookup, I/B construction                     | revision owner                       |
| Coordinates      | six dense `Vec<f64>` families                           | P        | S/Q/I/B/R/L                                  | revision owner                       |
| Interval indexes | sorted `Vec<u32>` + prefix `Vec<f64>` per role/sequence | P        | Q/I/R                                        | revision owner                       |
| Adjacency        | endpoint ordinals plus four CSR offset/ordinal stores   | P        | Q/I/B/R                                      | revision owner                       |
| Selections       | dense ordinal vectors                                   | I/B      | inspection/materialization                   | selection; pins exact revision owner |

Preparation reuses feature/block/pair/observation maps from its semantic-validation
pass instead of building a second transient map set; only feature and block maps
remain after adjacency construction. `allocationInventory()` reports their entry
count, independently allocated UTF-16 key bytes, and exact hash-table allocation
bytes (entries, control bytes, and padding) separately from typed stores.
Selection
handles share the complete revision through `Rc`; they do not clone canonical rows
or typed stores. Runtime instrumentation separately reports unique revision owners,
aggregate retained handle copies, live prepared/selection handles, and committed
Wasm pages. It also reports canonical wire-equivalent bytes plus factual unique,
referenced, shared, and reused array/object container counts. Those graph counters
prove retained DAG sharing but are not heap-byte estimates. `liveCanonicalOwnedBytes`
is a direct inventory of live Rust `Node` values plus retained UTF-16/key/container
capacities, deduplicated by canonical DAG identity; it excludes lookup hash maps,
allocator metadata and capacity, stack, bridge buffers, Wasm pages and host memory.
`liveLookupIndexKeyBytes` separately inventories the exact-size feature/block key
allocations, while `liveLookupIndexMapBytes` reports the hash-table allocation that
owns entries, control bytes, and padding. `liveLookupIndexBytes` is their sum;
`estimatedLiveRustOwnedBytes` adds that sum, typed stores, and selection ordinal
payloads to the canonical inventory. The lookup keys deliberately remain independent
because qualified feature keys encode two length-delimited identifiers and block
keys need hashable ownership; they are not double-counted as canonical strings.
Committed pages and OS RSS need not shrink after logical disposal.

## JavaScript bridge responsibilities

The bridge owns only:

1. descriptor-safe plain-object/array inspection without getters or `toJSON`;
2. explicit depth/node/string/record/accounted-byte/Wasm32 limits;
3. exact-size tagged UTF-16/f64 wire encoding with DAG backreferences;
4. caller-to-Wasm input copy, transactional staging, authenticated response release,
   and Wasm-to-caller response copy;
5. opaque JS wrapper handles and deep-freezing detached public outputs;
6. converting Wasm traps/allocation/decode failures to `transport-failure`.

Public declarations brand prepared handles, selection handles and compiled Wasm
modules with unexported `unique symbol` properties. `compileCoreModule()` is the
host-neutral constructor for the compiled-module type. The package exports the
actual `core.wasm` file through `./core.wasm`; independent consumers resolve that
export rather than reaching into an implementation path. The allocation inventory
declaration names every Rust-owned store, element type, length owner and consumer.

Rust independently rechecks the direct wire, structural authority, all semantic
rules, feature ceiling, diagnostics, canonical fingerprint, storage/index creation,
operations, handles and disposal. Direct malformed-wire tests prove forged lengths,
references and trailing bytes do not trap. Native release uses `process_bytes`, the
same Rust wire/validation/operation implementation as Wasm.

## Copies and retained state

- Ingress: caller object remains caller-owned; exact-size JS wire + one Wasm input
  allocation coexist only while Rust decodes into one staged canonical request. The
  bridge releases the raw Wasm input before semantic validation, fingerprinting,
  index construction, or any other operation execution. A staging trap leaves the
  input caller-owned for bridge cleanup. A staged request executes at most once and
  remains pending until JS copies/decodes the response, Rust authenticates and
  releases the exact packed allocation, and JS commits the request. Trap, decode,
  invalid-pointer, response-release, commit, or input-release failure discards the
  request. Discard frees any still-live response, removes newly created prepared or
  selection handles, and restores any pending disposal. Only one staged request may
  exist per core instance.
- Repeated ingress arrays/objects become shared `Rc` containers. Canonical graph
  counters expose that retained sharing; public snapshots deliberately decode to
  detached arrays/objects and do not promise repeated-reference identity.
- Preparation response: only dataset/revision/fingerprint/opaque handle cross back.
  No persistent full JS row mirror exists.
- Full validation/export/materialization: Rust constructs demanded response nodes;
  encoded Wasm response, copied JS bytes, decoded JS values and deep-freeze coexist
  transiently. The generic caller-input `dealloc` API never releases responses;
  `release_response` accepts only the exact live pointer and length recorded by Rust.
  Returned values are detached and survive all handle disposal.
- Prepared disposal removes the prepared handle. A live selection keeps one shared
  revision owner. Disposing the last handle logically drops it; allocator capacity
  and Wasm committed pages may remain reusable.
- A failed disposal transport is ambiguous: Rust may or may not have processed the
  release at the JS boundary, but the staged transaction restores the Rust handle
  whenever the response is not committed. The wrapper retains its raw mapping after
  any transport failure, allowing the caller to retry. Only a confirmed Rust commit
  retires that mapping.
- Raw 32-bit identities never wrap into a previously issued value. Each 16-bit slot
  generation is permanently retired at exhaustion; new slots are allocated until
  the finite table itself is exhausted.
- Separate `createCore()` calls instantiate separate Wasm memories/stores. Tests
  cover two instances and 100 prepare/select/dispose cycles.

## Differences from selected TypeScript

- JavaScript uses engine TypedArrays; Rust uses native `Vec<f64>`/`Vec<u32>` in
  Wasm linear memory. Logical element types and most algorithms match, except
  `countRegions` (`count_regions`) delegates to `selected_region(..., false)`
  and transiently allocates selected `pairs: Vec<u32>` and
  `observations: Vec<u32>` arrays (skipping only observation sorting), as
  reported by `allocationInventory().demand.counts.selectedPairOrObservationArrays === true`
  (selected TypeScript counts without allocating those arrays). Archived Chrome
  timings and raw evidence are untouched and reflect the implementation actually
  run. Allocator/capacity behavior also differs and is charged separately.
- Rust canonical strings are UTF-16 code units to preserve lone surrogates exactly.
  This differs from ordinary Rust `String` but matches the public JS contract.
- The adapter crosses a tagged binary bridge for every public operation; selected
  TypeScript has no equivalent language boundary. CO-C must charge all bridge work.
- Native release is a correctness lane, never a substitute for Wasm performance.

## Evidence limits

Node, Bun packed/direct-TS, Chrome, Firefox, installed declarations, native release,
Wasm and lifecycle checks are executable. Native Safari remains unavailable and
must run on a recorded macOS Safari host using the hash-pinned handoff. Process RSS,
native allocator live bytes and browser process-tree peak memory are not inferred
from logical counters or Wasm pages; CO-C must measure them with its frozen methods.
`rustAllocatorLiveBytes` is requested live allocation size observed by the global
allocator, not allocator-bin reservation or process RSS. `liveCanonicalWireBytes`
is the unique DAG's lossless serialization size, not retained memory. Typed-store
and selection counters are initialized logical element bytes. Allocation calls and
cumulative allocated bytes are process/Wasm-instance lifetime counters; a grow
`realloc` records only the added bytes and a shrink records no allocation call.

The executable scale qualifier covers balanced/evidence-heavy 10k/100k/200k
inputs, exact one-revision sharing, prepared-first disposal, two-consumer sharing,
two-revision overlap, bounded ten-revision retained history, and 100 selection
disposal cycles at each frozen seed. It records caller JSON UTF-16 code units and
UTF-8 bytes separately, plus logical Rust owner/copy counts, allocator counters and
Wasm capacity.
`process.memoryUsage()` remains development telemetry, not a qualified process-tree
or browser peak method, and no timing from this qualifier is admitted to CO-C.
If a required cell exhausts Wasm32 capacity, the qualifier records the failed cell;
native success is diagnostic only and cannot convert that Wasm host failure into a
qualification pass. For the exact clean-commit
`200000:evidence-heavy:11:revisions10-retained` diagnostic, an authenticated
allocation trap also creates `wasm32-infeasibility.json`, binding the source,
build, runtime, failed cell, unshortened workload, timeout and reproduction command.
Rust exports a read-and-clear allocator failure marker; a bare `unreachable` trap is
classified as a generic execution failure unless that marker records the failed
byte request. Direct host `memory.grow` failures are also explicit capacity evidence.
That blocked receipt is an explicit CO-B/CO-C infeasibility handoff, not parity
success, Freeze B authorization, or permission to shrink the frozen workload.
