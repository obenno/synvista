# CO-A contract and qualification ledger

Original execution snapshot: November 13, 2026; amended November 14 for the
200,000-feature campaign cap and storage adapters. See `AMENDMENT-2026-11-14.md`
for live-authority reconciliation and changed evidence. This ledger freezes experiment behavior;
it is neither CO-C Freeze A/B nor production-package acceptance.

## Structural authority and public boundary

`authoring/dataset.ts` is the reviewed T04 Zod authority, extended by
`authoring/operations.ts` for experiment DTOs. Zod **4.6.7** is build-time only.
`scripts/generate.mjs` derives 43 precise types and structural schemas;
`src/structure.ts` interprets only supported generated keywords. Unsupported
coercion, transforms, refinements, defaults, structural keywords and unnamed
recursion fail generation. Bidirectional generated checks retain optional
`undefined` inference and recursive JSON without `any`. Runtime canonical input
still rejects explicit `undefined`, including optional fields.

Complete source and public declarations compile with ES2022, `types: []`, strict,
exact optional properties, unchecked-index checks and `skipLibCheck: false`.
The separate authoring graph uses DOM declarations for the retained Zod dependency.
No public Zod builders or ambient host shims are required. Package root and the
named Arrow, Parquet, Node/Bun and browser adapter entry points are exported;
internal modules/maps/numeric arrays are not supported entry points.

Public results are deeply immutable. Prepared/selection handles are opaque and
instance-owned. Invalid operations return diagnostics before changing live state.
No caller-owned numeric output-buffer API exists: offset/overlap/atomic buffer
write acceptance is **N/A**, not a passed buffer test. Ordinary and TypedArray
internal stores are private and cannot be obtained through public operations.

## Contract → independent expectations → consumers

`test/fixtures.mjs` is hand-authored input. `test/oracle.mjs` independently scans
rows for region/block/summary/detail outputs and never imports candidate code.
`consumers/literals.mjs` carries portable literal tests; `consumers/corpus.mjs`
runs it for every named candidate in Node, Bun and browsers. Node-only tests add
source-generation, declaration, CLI and independent host-SHA checks.

| S1 requirement                                                        | Independent witnesses                                                                                                                                 | Public consumers      |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| All canonical fields, absent/null/unknown metadata, recursive options | Full snapshot equality; reserved/numeric keys, lone surrogates, DAG/null-prototype input; `validation`, `storage`, `literals`                         | V, P, snapshot        |
| 1: scoped uniqueness and citation uniqueness                          | Duplicate all 12 identity namespaces; every ID-array family; exact later-row diagnostic                                                               | V/P, literals         |
| 2: assemblies, roles, unused registries, sequence order               | Reference mutations, self comparison, independent ordered summary, G1/G3                                                                              | V/P/S/L               |
| 3: endpoint identities                                                | Same assembly/different annotations; same-set `(A,A)/(A,B)/(B,A)`; qualified lookup and UTF-16 ordering                                               | P/Q/R/lookup          |
| 4: pair/observation identity                                          | Duplicate endpoints rejected, repeated/conflicting raw observations retained, pairs with zero observations                                            | V/P/I/R               |
| 5: membership and endpoint relations                                  | Independent full block scan; F cross-block literal; touching/overlapping/outside/shared/unassigned                                                    | B versus R            |
| 6: grouped membership mappings                                        | Missing mappings reject, explicit and shared-pair evidence, source namespaces                                                                         | V/P/B                 |
| 7: coverage/provenance                                                | All coverage states with zero members; unavailable with members rejects; block-only valid                                                             | V/P/S/B/L             |
| 8: bounds and overlaps                                                | Zero/32-bit/40-bit/MAX_SAFE spans; known-length errors; long-overlap scan; G4                                                                         | V/P/Q/I/R/L           |
| 9: numeric/raw/hash                                                   | Nonfinite/undefined ingress; numeric definition checks; exact 64-hex metadata; raw score/tag equality                                                 | V/P/I/B/R             |
| 10: empty and uncertainty                                             | Empty/unavailable/full-length domains; unmatched/ties; G5–G7 unknown/subpixel                                                                         | S/Q/I/B/R/L           |
| 11: all remaining refs/mapping evidence                               | Source/metric/transformation/provenance/score/group refs; shared-pair equal-set positive and mismatches                                               | V/P/B                 |
| Fingerprint                                                           | T04 handwritten canonical byte vector with independent SHA-256 `6e93886c…bdcaa6e`; host crypto oracle; array/key order; -0 normalization              | P/registry            |
| Summary                                                               | Independent full row-scan summary; F feature-only/block-inclusive domains; distinct self-role counts                                                  | S/L                   |
| Region order/evidence                                                 | Independent scans, all four modes, UTF-16 IDs, long preceding overlap, all observations                                                               | Q/I/R/detail          |
| Block order/evidence                                                  | Input membership order; canonical pairs/cited observations; endpoint deduplication by role                                                            | B                     |
| Immutable lifetime                                                    | Caller nested mutation, sibling independence, retained first reconstruction after prepared disposal, both disposal orders, full results after release | P/I/B/R/snapshot      |
| Revision conflicts                                                    | Host digest registry rejects conflicting reuse atomically; two-consumer and previous-three-history session harness                                    | host registry/session |

Semantic mutation tests are a witness inventory, not an exhaustive proof for every
possible invalid dataset. Browser rendering, picking, events, keyboard/GPU recovery
and chart-state transitions in S3 remain outside this core-ownership experiment.

`consumers/representative.mjs` checks the independently converted ShinySyn/T03
local input against its hash-pinned reference report: all declared block evidence
and endpoint relations, captured regional counts, unknown full-length semantics,
half-open extents, macro orientations, full snapshot, lookup and retained lifetime.
Independent row scans supply summary/region/detail expectations; direct safe-total
arithmetic checks natural-input shared scale and contour endpoints. Synthetic
G1–G7 remain the independent numerical boundary qualification. The representative
consumer uses public operations only and its synthetic test rejects a changed
recorded relation. This is source-conversion verification, not an R recapture or
legacy geometry parity claim.

## Deterministic diagnostics

Phases: descriptor-safe ingress → unsupported string schemaVersion → generated
structure → semantic rules. Failure stops before the next phase. No getter or
`toJSON` call; proxy sandboxing is outside the input domain.

Ingress walks own keys in ECMAScript reflection order; array paths are numbers,
object keys strings. Structural validation reports missing required fields in
generated authority order, then supplied fields in UTF-16 sorted order; arrays
retain order. Union failure is one diagnostic at the union path. Semantic order:
duplicate registry pass (assemblies, sequences, annotations, features, pairs,
observations, blocks, sources, groups, mappings, scores, memberships), then sequence
and annotation refs, roles, features, blocks, pairs, groups, observations/scores,
provenance/transformations, mappings, memberships. First duplicate is the resolution
target. Independent errors remain; dependent checks skip unresolved prerequisites.

Exactly ≤1000 diagnostics are preserved; the 1001st produces first 999 plus
`resource-limit` at `[]`. Tests cover 999/1000/1001. Compare code, severity, path,
record and order exactly; **only message text** may be omitted for backend parity.
Disposed/forged prepared handles return `invalid-prepared`; disposed/wrong-kind
selections return `invalid-selection`. These names are deliberate CO API choices.

## Geometry freeze

Defaults: horizontal padding 16, top/bottom reservation 32, track height 12,
gap 12. Query inner edge `32+12`, subject inner edge `height-32-12`; nonpositive
inner width/separation suspends. Zero track height is permitted. Known lengths
use `[0,length)`; otherwise complete role data extent, else no track. Empty ready
scenes and suspended scenes report scale **0**, distinct from a ready scene with
domains, whose scale must be finite and positive. This is an explicit DTO choice,
not adoption of the oracle note's proposed null scale.

Shared gap is reduced only when requested gaps consume available width. Scale uses
normalized totals, permitting individual MAX_SAFE lengths whose sum exceeds
MAX_SAFE. Endpoints subtract local origin before multiplication. Extrema use
`Math.min/max` signed-zero behavior; full-length start is positive zero.

G1–G7 cover shared scale/order, conditional gap threshold, >safe totals, MAX_SAFE
local origin, extents/filtering/block-only, empty/suspension and subpixel/coincident
blocks. Paths use M/C/L/C/Z, c=.45, reverse crossed endpoints, nonzero fill, .6
opacity. Unknown uses uncrossed envelope plus dashed outline and explicit label.
Bounds are contour bounds, with no screen-space hit inflation.

For qualified literal viewports ≤4096 CSS px:

- Pixels: `abs(a-b) <= 1e-9 + 1e-12*max(abs(a),abs(b))`.
- Scale: `abs(s-e) <= 1e-30 + 1e-12*abs(e)` and accumulated error times mathematical
  maximum row length ≤`1e-9 + 1e-12*usableWidth`.
- IDs, domains, order, topology, flags and biological safe integers are exact.

Finite extreme viewports are not generally numerically qualified. Scale underflow
returns `resource-limit`, preserving handles; these cases do not justify broad
floating-point accuracy claims.

## Resource contract versus measured capacity

Frozen guards: depth 128; 300m value nodes; 2bn UTF-16 string/key code units;
8m rows per top-level collection; 16m total collection records; ordinal/offset
maximum `0xfffffffe`; diagnostics 1000. Lossless-value budget 8bn bytes is a
**defined accounting metric**, not RSS or JSON size: one tag/node, eight bytes per
number, four-byte length plus two/code-unit for strings/keys, four-byte count per
container. Uint32 values are checked before construction. Fingerprints use byte
buffers even in the ordinary-storage reference; it is not a universally untyped
implementation.

The November 14 campaign limit is **200,000 total canonical features per revision**,
summed over all annotation sets. This is a harness admission rule, not a production
schema limit. Generators and capacity runners reject oversized requests before
allocation; persisted manifests are admitted before decoding/loading. At 200k,
evidence-heavy means 300k pairs, 1.2m observations, 4k blocks and 400k memberships.
Persisted byte delivery is capped at 1 GiB; database buffer-manager memory is set
to 512 MB, one compute thread, spill disabled. That setting is not a total process
memory limit. Native allocation/OOM can terminate a host before a structured result;
capacity receipts preserve failures. Controlled total-memory budgets remain pending.
