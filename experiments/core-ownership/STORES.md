# Store, consumer and lifetime inventory

Current compressed Node/Bun Arrow/Parquet ownership, transient/retained working
sets, codecs and file lifetimes: `DISK-STORAGE-2026-11-14.md`. The inventory below
describes the original 18 host-neutral row/compact configurations.

All candidates use one validation/fingerprint/index/query/geometry algorithm.
`consumers/corpus.mjs:candidates` is the executable option manifest; exact source
and per-option hashes are emitted by `scripts/freeze.mjs` into an exclusive local
evidence directory. “optimized” identifies a configuration, never a measured winner.

## Candidates

| Candidate                                               | Explicit factors                                                                                         |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| TS-reference                                            | Descriptor detachment; canonical frozen rows; all four numeric families ordinary; detail rows/serialized |
| TS-dense                                                | Reference with dense safe assignment construction only                                                   |
| TS-{coordinates,indexes,adjacency,selections}-typed     | Exactly one numeric family switched, descriptor construction retained                                    |
| TS-row-optimized                                        | Dense row construction; all four numeric families typed                                                  |
| TS-store-ordinary / TS-store-optimized                  | Dense validation; authoritative token store, all numeric families ordinary / typed respectively          |
| table-{rows,ordinary,typed}-{serialized,cached,ordinal} | Nine row-retaining cells; same selection/traversal/output, only detail coordinate/key factors differ     |

18 configurations. Whole row→compact comparisons change ownership and reconstruction;
they are not isolated container effects. The compact ordinary→typed comparison also
changes token backing; its metadata/string policy remains identical.

## Physical numeric stores

| Family         | Values and backing                                                                                                                                                 | Producer / real consumers                                                                       | Owner/capacity                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| coordinates    | Feature start/end + block query/subject start/end; dense number[] / Float64Array                                                                                   | P construction; interval sort/query; S extrema; B relations; L endpoints; reused detail columns | Prepared; 2F+4B elements                                                                             |
| indexes        | Per-role/sequence sorted feature ordinals Uint32; prefix max end Float64; ordinary equivalents                                                                     | P sort/prefix construction; Q/I/R binary upper bound + prefix-pruned backward scan              | Prepared; 2 entries per role-feature occurrence; shared self-role may have two indexes               |
| adjacency      | Pair endpoint ordinals; feature→pair, pair→observation, block→membership, membership→observation CSR; membership→pair and observation→pair; number[] / Uint32Array | P resolution; Q counts via offsets; I restriction; B cited evidence; R all evidence             | Prepared; exact lengths in allocationInventory; dense growable ordinary builders, fixed typed result |
| selections     | Region q/s/pair/observation ordinals; block membership/pair/observation ordinals; number[] / Uint32Array                                                           | Fresh/retained I/B/R; explicit reconstruction/disposal                                          | Selection; exact result cardinalities, pins **all** prepared canonical/index storage                 |
| compact tokens | Preorder tags/keys/subtree ends and collection addresses Uint32, scalar values Float64, ordinary equivalents                                                       | Complete canonical authority; on-demand row decoding and explicit snapshot export               | Prepared token owner; 4 elements/node plus collection addresses, private string table                |

Typed arrays allocate exact logical lengths. Ordinary arrays are dense, but engine
backing capacity is opaque and not reported as measured bytes. Builders temporarily
overlap typed results and validated rows during P; count all in peak accounting.
Map ranks and ID lookup tables remain JS maps; their alternate representation is
N/A to these four matched families. Coordinate reads never narrow to Uint32.

Compact decoder closures are constructed in a separate activation from ingestion:
no caller rows, validation snapshot, builder arrays or interning map is referenced
by decoder closures. Stored strings/keys remain complete; negative zero and UTF-16
code units survive. Zero row cache. Private collection facades reconstruct/freeze
one row on access. Explicit export reconstructs the whole snapshot. This design
has substantial token/decoder cost; no compact-memory benefit is established.

## Demand and algorithms

- Q validates a request, builds feature ordinal lists/subject set, counts matching
  adjacency and observation offset differences. No pair/observation arrays or
  temporary selection handle. Feature lists are still allocated and charged.
- I builds a full compact selection; copies first25 features per role/25 pairs and
  first≤50 canonical observations restricted to those pairs. Full totals and four
  truncation flags. Ordinal construction/retention is not a bounded-work claim.
- R sorts matching pairs and observations by canonical ordinal and materializes all.
- B gathers indexed memberships/citations and sorts canonical pair/observation
  ordinals; features sort by precomputed role ranks; relations use numeric bounds.
- S scans indexed features and blocks once to compute full role domains/counts;
  scalar observed/data extrema accumulate in one work row per role/sequence. Each
  nonempty observed/data extent is allocated once when emitting that sequence;
  a full-length display extent adds one object. No per-feature/per-block extent
  copies or retained summary cache. Compact block decoding remains charged.
  L computes S then canonical ordered block paths.
- Query index uses a start upper-bound and prefix max-end pruning, with **no
  arbitrary scan cutoff**. Worst-case long overlap still scans the prefix.
- Detail table omits optional feature labels by explicit schema; contains qualified
  ID, sequence, start/end, kind/strand, both pair endpoints, observation IDs and
  full observation rows. Full S1 R/export retain every field.
- Serialized keys are constructed for each resolved pair endpoint; cached keys
  precompute two scoped strings/pair; ordinal resolves with prepared endpoint
  ordinals. Untimed probes count 22 coordinate and 6 endpoint reads for tiny input.
  Ordinary detail columns reuse ordinary coordinate storage; typed detail columns
  add storage when base coordinates are ordinary. Inventory discloses this.

## Session/consumer freeze

`consumers/sessions.mjs`: Short=P/S/B/two L; Interactive100=setup then 40Q/25I/20B/
10R/5L; Reuse1000 repeats that action order ten times. Revisions10 has ten full
prepares, 20 actions/revision alternating two consumers (100 each). Candidate
revision keeps old prepared data live until registry commit. Retained variant
holds one compact and one materialized selection from previous three revisions.
Revision deltas append the named transformation plus a new revision string.

Viewports 1024×400 and 640×320; filter first min(1000,B) canonical block IDs. One
bounded output sink survives the timer endpoint, then is released. Setup/compute/
explicit disposal are inside; module startup is **not** inside this dry-run harness
and `startupIncluded:false` is reported. It cannot satisfy final end-to-end session
budgets. Separate replay verifies/hashes complete results outside primary timers.
V, cold/warm lookup, full snapshot and detail-table samples are separately recorded.

Review-01 correction: dry runs resolve the three principal names from the executable
manifest, record options/hash and verify actual ownership/construction/backings.
Every configuration gets its own sample preparation (including compact snapshot
reconstruction), 120-request replay, and untimed replay of all five exact session
schedules. Replays validate full S/Q/I/B/R/L outputs, both viewports, exact revision
transformation deltas, independent canonical-byte fingerprints, complete snapshots,
and retained selections after prepared disposal. Complete output hashes must agree
across candidates. Geometry topology/identity/domain values are exact; pixel/scale
checks use the frozen tolerances and an independent safe-sum oracle restricted to
these small scenes. This does not extend the numerical qualification frontier.

`lookup-cold` means first explicit lookup on that sample preparation, not cold OS/JIT.
V uses the candidate's detachment construction; ownership applies at P, not V.
Shared lifecycle/100-cycle memory probes are explicitly **TS-reference only**.
CLI feature size is restricted to 200 for regression tests or the default 1000 for
qualification. Neither size is a capacity/benchmark campaign.

Generators: balanced/evidence-heavy, total features divisible by100 and ≥200;
seeds 11/23/37/51/71. Exact counts are N/.5N/1N/.01N/.6N and
N/1.5N/6N/.02N/2N for F/P/O/B/M. Two synthetic sources/groups/explicit mappings,
one score definition, recursive provenance. Same-strand overlap, alternatives,
repeated raw scores and differing observation tags are intentional. 120 distinct
requests; actual feature/pair/observation selectivity is recorded, not inferred
from width. Natural biological input is a separate local qualification.

## Remaining instrumentation/acceptance

Runtime memory probes report counters separately; names are not presumed
comparable across Bun/Node. Touched 16MiB buffer is an instrumentation probe,
not a calibrated memory claim. Process-lifetime maxRSS is not stage peak. Browser
process-tree memory, timer/error calibration, controlled baseline, 1m profiles,
final campaign/effort/representative budgets remain pending. Native Safari has
no host. No TS storage or backend-adoption verdict follows from this handoff.
