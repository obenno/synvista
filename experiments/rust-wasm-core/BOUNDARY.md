# CO-B ownership and boundary ledger

## Selected design match

CO-D selected `TS-row-optimized`: dense construction, owned immutable canonical
rows, Float64 coordinates/prefix maxima, Uint32 ordinals/CSR adjacency, and typed
selection ordinals. CO-B uses that design without changing storage family to suit
Rust. The Rust core keeps one canonical `Node` row graph plus factual typed stores:

| Store/owner      | Rust representation                                     | Producer | Consumers                                    | Lifetime                             |
| ---------------- | ------------------------------------------------------- | -------- | -------------------------------------------- | ------------------------------------ |
| Canonical rows   | owned UTF-16/f64/null/bool `Node` graph                 | P        | V/export, lookup, S/Q/I/B/R/L reconstruction | revision owner                       |
| Coordinates      | six dense `Vec<f64>` families                           | P        | S/Q/I/B/R/L                                  | revision owner                       |
| Interval indexes | sorted `Vec<u32>` + prefix `Vec<f64>` per role/sequence | P        | Q/I/R                                        | revision owner                       |
| Adjacency        | endpoint ordinals plus four CSR offset/ordinal stores   | P        | Q/I/B/R                                      | revision owner                       |
| Selections       | dense ordinal vectors                                   | I/B      | inspection/materialization                   | selection; pins exact revision owner |

`allocationInventory()` reports exact logical lengths and consumers. Selection
handles share the complete revision through `Rc`; they do not clone canonical rows
or typed stores. Runtime instrumentation separately reports unique revision owners,
aggregate retained handle copies, live prepared/selection handles, and committed
Wasm pages. It also reports canonical wire-equivalent bytes plus factual unique,
referenced, shared, and reused array/object container counts. Those graph counters
prove retained DAG sharing but are not heap-byte estimates. Committed pages and OS
RSS need not shrink after logical disposal.

## JavaScript bridge responsibilities

The bridge owns only:

1. descriptor-safe plain-object/array inspection without getters or `toJSON`;
2. explicit depth/node/string/record/accounted-byte/Wasm32 limits;
3. exact-size tagged UTF-16/f64 wire encoding with DAG backreferences;
4. caller-to-Wasm input copy and Wasm-to-caller response copy;
5. opaque JS wrapper handles and deep-freezing detached public outputs;
6. converting Wasm traps/allocation/decode failures to `transport-failure`.

Rust independently rechecks the direct wire, structural authority, all semantic
rules, feature ceiling, diagnostics, canonical fingerprint, storage/index creation,
operations, handles and disposal. Direct malformed-wire tests prove forged lengths,
references and trailing bytes do not trap. Native release uses `process_bytes`, the
same Rust wire/validation/operation implementation as Wasm.

## Copies and retained state

- Ingress: caller object remains caller-owned; exact-size JS wire + one Wasm input
  allocation coexist transiently. Rust decoder constructs the canonical owner.
- Repeated ingress arrays/objects become shared `Rc` containers. Canonical graph
  counters expose that retained sharing; public snapshots deliberately decode to
  detached arrays/objects and do not promise repeated-reference identity.
- Preparation response: only dataset/revision/fingerprint/opaque handle cross back.
  No persistent full JS row mirror exists.
- Full validation/export/materialization: Rust constructs demanded response nodes;
  encoded Wasm response, copied JS bytes, decoded JS values and deep-freeze coexist
  transiently. Returned values are detached and survive all handle disposal.
- Prepared disposal removes the prepared handle. A live selection keeps one shared
  revision owner. Disposing the last handle logically drops it; allocator capacity
  and Wasm committed pages may remain reusable.
- Separate `createCore()` calls instantiate separate Wasm memories/stores. Tests
  cover two instances and 100 prepare/select/dispose cycles.

## Differences from selected TypeScript

- JavaScript uses engine TypedArrays; Rust uses native `Vec<f64>`/`Vec<u32>` in
  Wasm linear memory. Logical element types and algorithms match; allocator/capacity
  behavior differs and is charged separately.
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
allocator, not allocator-bin reservation or process RSS. `liveCanonicalWireBytes` is the
unique DAG's lossless wire-equivalent size; typed-store and selection counters are
initialized logical element bytes. Their reported sum is an estimate, not total
Rust heap occupancy. Allocation calls and cumulative allocated bytes are process/
Wasm-instance lifetime counters; a grow `realloc` records only the added bytes and
a shrink records no allocation call.
