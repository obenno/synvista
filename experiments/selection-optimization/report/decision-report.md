# SO09 decision report — completed consumer work, preparation and retention

## Decision

**Keep the compatible row path and current production boundaries.** The complete
frozen experiment supplies workload-specific follow-up signals, not a universal
representation, language or backend winner:

- **Count-only:** direct counts and compact counts avoid unnecessary eager rows in
  several broad workloads. Direct count has 21/54 expansion signals against eager
  count, but none against corresponding compact count. Specify whether a selection
  will subsequently be inspected before choosing a follow-up route.
- **Inspect:** avoiding eager materialization is promising for selected large/broad
  workloads; compact-row has 19/54 signals. Do not buy extra numeric columns merely
  for inspection: their matched comparison has no resolved expansion signal.
- **Coordinates/endpoints:** the clearest storage signal is matched compact rows
  versus compact numeric columns, **21/54** signals, including all six 1m/broad
  engine/backend cases. Compact rows alone regress against eager rows in 24/54
  coordinate cases and against the matched reusable row interface in 33/54.
- **Full rows:** no representation candidate meets the completed-task expansion
  rule against the eager control in any of the 54 workloads. Preserve eager
  compatibility; deferral is not elimination when every row must be read.
- **Compatible builders:** dense snapshot construction has useful preparation
  observations, but indexed result construction and combined effects are not
  universal query improvements. Measure the relevant preparation/session budget;
  do not attribute combined results solely to the array builder or columns.
- **Rust/Wasm:** matching the optimized representation matters. Across 891
  corresponding backend comparisons, 64 meet the guarded expansion screen, 44
  regress and 775 remain unresolved. None of the geometry or full-row comparisons
  supplies a Wasm expansion signal. No language/default change follows.

These are descriptive classifications, **not votes, significance tests or
controlled-hardware acceptance**. Parent independent raw audit and exact-head
review remain separate. Completing this study does not require finding a winner.

## Evidence map and exact identities

Evidence root: `/data/tmp/opencode/synvista-so/evidence/so-09/` (abbreviated `E/`
below). Source and report tools are local; preserving them is not off-machine backup.

| Input/output                                             | Identity or location                                                                                                    |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Accepted measured source                                 | `689bc7dc6dfdb51a62f959b28a49c07817d7b9f7`                                                                              |
| Ordered source parents                                   | `ddd6707654e92500a67a17abb59f8dd64ada2948`, `386537a0b438b734135379ea06fa094136ad3e35`                                  |
| Protocol                                                 | `../protocol/so08-qualified-revision3.json`, family `so08-qualified-v1`, revision 3                                     |
| Protocol SHA256                                          | `632366385a3838075b8e3e947545eea0777488200c3b522b004d8e3aba5812f9`                                                      |
| Retained physical package SHA256                         | `9a8f4a8df4891f81d6b0bb46c835fa189c1f40022244793a3000fc99f1b2618c`                                                      |
| Original protocol-bound install                          | `/data/tmp/opencode/synvista-so/evidence/so-08-revision3/installed/`                                                    |
| Actual raw result namespace                              | `E/final/`; no pilot limit, resume, partial attempt or replacement                                                      |
| Summary                                                  | `E/analysis/summary.json`, SHA256 `f2a547ccec12205bb6646a678b407533176c4ec2ec08d8057d9b9d5255d12682`                    |
| Complete per-trial statistics                            | `E/analysis/tables/trials.csv`, SHA256 `51c5b54ef894f2075c02886ab3032a3fc1350c97625e1e7f517acf7b25f64a12`               |
| Unrounded attribution arithmetic                         | `E/analysis/tables/comparisons.json`, SHA256 `b6602e2a6c66cdf64826710208ce217a28dd14c05682c5d29c6cb4a3edb26e7b`         |
| Corresponding backend arithmetic                         | `E/analysis/tables/backend-comparisons.json`, SHA256 `d1471c17fdce9228b80f82735f9058dd5535262f177f35677dc7ebd07d940fe8` |
| Every workload recommendation                            | `E/analysis/tables/workloads.md` and `recommendations.json` (216 rows)                                                  |
| Matched storage table                                    | `E/analysis/tables/row-columns.md` / `row-columns.json` (162 trial rows)                                                |
| Every retention observation                              | `E/analysis/tables/memory.md` / `memory.csv` (864 points)                                                               |
| Startup, preparation, allocation, disposal               | `E/analysis/tables/setup.json` (486 runtimes)                                                                           |
| All readable matched savings/setup/backend/gather tables | `E/analysis/decision-tables.md`                                                                                         |
| File hashes for generated tables                         | `E/analysis/table-index.json`; do not infer integrity from a filename                                                   |
| Separate implementer raw arithmetic / host readbacks     | `E/math-readback.json`, `E/host-readback.json`                                                                          |

`E/analysis/findings.json` and `narrative-extract.json` retain descriptive
extractions used here. Full JSON/CSV keeps unrounded values; display rounding below
never decides a marginal screen. Final commit/source archive and noncircular
**pre-review** inventory identities are in the external `handoffs/so-09.md`; they
are deliberately not embedded in their own inventoried input. The parent's
independent auditor was not used to generate expected values for these tools/tests.

The original benchmark source was **uncommitted** on
`experiment/rust-wasm-benchmark`, based on
`371784afe07a6578a3f86e81fd3de38f3ada01d1`; that commit alone is not the acquired
implementation. Its original 256-file seal and archives remain historical.
`row-control` is the **new same-run** control, including the recorded shared
explicit-null/undefined request-mode correction. Historical timing or SO08 pilots
are not substituted for any final cell. New documentation was never repacked into
the previously qualified package. Report-only files are outside all frozen roots.

## Actual execution and full coverage

Original matrix command `E/commands/04-full-frozen-matrix.json`: exit 0, no timeout,
empty stderr; **November 12, 2026, 15:36:40.248581–18:05:38.370070 UTC**, elapsed
8,938.121511 seconds. Raw runtime intervals are 15:36:40.800–18:05:37.844 UTC.
The already-queued lock-serialized pipeline (`40`, nested `41`–`46`) completed
successfully at 18:06:22.704640 UTC. It waited on the same exclusive lock rather
than competing with the matrix. Both completion notifications were received;
`RECOVERY-IN-PROGRESS.md` remains an earlier historical unknown-state record,
superseded by the closed matrix/pipeline receipts, not rewritten as acceptance.

| Actual quantity                                                   |               Count |
| ----------------------------------------------------------------- | ------------------: |
| Runtimes / distinct process identities                            |           648 / 648 |
| Node / Chromium / Firefox runtimes                                |     216 / 216 / 216 |
| Distinct browser page identities                                  |                 432 |
| Primary / retention / secondary-gather runtimes                   |      486 / 108 / 54 |
| Applicable engine/backend/size/selectivity/candidate/task cells   |               1,782 |
| Primary task-trial cells (three independent processes/pages each) |               5,346 |
| Individual completed calls (eight per task-trial)                 |              42,768 |
| Fixed batches / completed batch operations                        |     10,692 / 49,896 |
| Separate diagnostic calls / retained-selection reads              |     10,692 / 20,736 |
| Retention points (eight per memory runtime)                       |                 864 |
| Secondary-gather individuals / batches / operations               | 1,728 / 432 / 3,456 |
| Partial attempts / resumed matrix commands                        |               0 / 0 |

The unchanged frozen runner executes 10,692 primary warmups and 432 secondary
warmups; these are declared/executed warmups, not separately timed samples.
Order/specs, sequential nonoverlapping intervals, real runtime/page uniqueness,
all output checksums/counts, request indices, applicability and every recorded
per-trial statistic were read back. `61` separately recomputed 5,346 raw primary
statistic sets and all **3,429** attribution/backend classifications, including
exact stored-float Decimal threshold checks. `62` matched actual coverage/order to
the protocol-derived counts and read all 1,296 before/after host snapshots.

Nine frozen candidates, both backends, all three engines and 10k/100k/1m:

| Candidate                       | Isolated or combined change                                           | Completed tasks |
| ------------------------------- | --------------------------------------------------------------------- | --------------- |
| `row-control`                   | Eager immutable control, row numeric source                           | All four        |
| `row-result`                    | Indexed-fill result builder only                                      | All four        |
| `row-snapshot`                  | Dense snapshot builder only                                           | All four        |
| `row-reuse`                     | Reusable geometry interface; not allocation-only attribution          | All four        |
| `compact-row`                   | Compact selection, canonical row numeric source, reusable output      | All four        |
| `compact-columns`               | Matched compact selection plus private numeric columns/map-key change | All four        |
| `direct-count`                  | Direct scalar count traversal, no output-sized selected ordinals      | Count only      |
| `row-dense-indexed`             | Combined snapshot/result builders                                     | All four        |
| `compact-dense-indexed-columns` | Combined compact/dense/indexed/columns                                | All four        |

Eight four-task candidates plus one count task give 33 candidate/task pairs.
Direct count cannot inspect/extract/materialize: these three tasks are **N/A**, not
zero-time wins. Sparse/medium/broad each use four frozen requests. At 10k, sparse
and medium are exactly the same distribution (about 19–21 features per role and
18–19 pairs), retained as distinct declared cells, not independent distributions.
At 1m/broad, requests select about 62,500 features/role and 60,160 pairs, roughly
185,160 references. Rotation/reversal is the frozen balanced attempt, with residual
position imbalance from nine candidates and only three replicas, not a Latin square.
In particular, under `protocol/so08-qualified-revision3.json`, `compact-row` ran
before `compact-columns` in all three replicas in six engine/backend/size cells:
`{node, chromium, firefox}` × `{typescript/1000000, rust-wasm/100000}`; relative
execution order cannot be separated from representation in those six cells.

Exact public/oracle preflight precedes accepted timing. Fresh-query count consumes
three totals; inspection reads the fixed seeded positions/attributes; coordinates
fill safe-precision geometry and selection-local pair endpoints; full rows
materialize and consume every required record field. Immutable ownership, exact
identifiers, unmatched features and all alternatives remain. Selecting a handle
alone is never completed work. The initial Wasm ordinal copy is retained.

## Statistics, uncertainty, preparation and session costs

Each eight-call trial retains min, arithmetic median, nearest-rank p95 and max.
Here p95 is **the maximum of only eight observations**, not a stable population
tail estimate. Three trial medians/ranges are not a pooled confidence interval.
Two batches (8 sparse / 4 medium / 2 broad operations) supply separate amortized
throughput; retained handles live through batch end. Repeated-existing reads (four)
start after first use and can reuse maps; they are neither fresh queries nor
additional independent trials. Diagnostic phases/disposal stay separate and
**nonadditive**; summing their medians would not reconstruct wall time.

For matched replica completed medians `C` and `K`, saving is `S=C-K`, relative
saving `S/C` for `C>0`, incremental prep `D=prep(K)-prep(C)`. Only resolved positive
savings expose `max(0,D)/S`. No extra prep means zero additional queries, not
negative amortization. Expansion requires **unrounded >=20% AND <=1,000 queries in
all three replicas**. Additional conservative report guards suppress finite
break-even/pass for any zero sample or <=1e-9ms difference, mixed signs/overlapping
trial-median ranges, or overlapping within-trial individual ranges. No result is
declared significant. A regression label only describes negative matched median
savings; it is not proof of a stable population effect.

Across 2,538 attribution comparisons: 268 expansion signals, 39 resolved below the
heuristic, 165 observed regressions, 488 timer-unresolved, 1,067 trial-variation and
511 sample-variation unresolved. Of the 216 workload recommendation rows, **146
have no resolved eager-control expansion signal**. No rounding repairs a failure.

Preparation still dominates short sessions. Node/TS at 1m:

| Candidate           | Preparation wall range ms | Recorded import/module range ms |  Column construction range ms | Extra columns bytes |
| ------------------- | ------------------------: | ------------------------------: | ----------------------------: | ------------------: |
| `row-control`       |     13,080.947–14,007.475 |                     4.223–4.685 | negligible empty-source check |                   0 |
| `row-snapshot`      |       8,751.042–9,395.890 |                     3.805–4.888 | negligible empty-source check |                   0 |
| `row-dense-indexed` |       8,996.224–9,943.228 |                     4.596–5.372 | negligible empty-source check |                   0 |
| `compact-row`       |     13,211.699–13,619.338 |                     4.440–4.746 | negligible empty-source check |                   0 |
| `compact-columns`   |     13,074.622–13,997.585 |                     3.976–4.965 |               847.131–916.238 |          19,850,264 |
| `direct-count`      |     13,233.568–13,988.677 |                     3.851–4.889 | negligible empty-source check |                   0 |

Dense snapshot has lower observed 1m TS preparation ranges in all engines:
Chromium control15,154.600–15,506.440 versus dense6,222.570–7,392.250ms;
Firefox11,186.120–11,854.140 versus9,402.940–9,631.300ms. This is a preparation
observation, not a completed-query screen; Firefox10k ranges overlap and dense is
not universally cheaper. Node1m control validation alone is10,092.880–10,596.712ms;
dense6,690.612–7,161.060ms. Ownership/validation is not removed or weakened.

Startup/import/fetch/compile, browser launch/page, fixture/reference creation,
output allocation, total prep and disposal are individually retained in
`setup.json`; the readable appendix covers every candidate/engine/backend/size.
Node OS launch is not isolated, nor are globally cold caches. In the frozen
revision3 browser harness (`scripts/qualification/browser.mjs:87`), recorded
`launchAndPageMs` includes reading and SHA-256 hashing the browser executable, so
derived `startup+prep+1000*individualMedian` browser estimates include that fixed
instrumentation cost. Derived `startup+prep+1000*individualMedian` estimates in
comparison JSON are **not measured sessions or input-to-frame latency**. For
example, Node/TS1m/broad replica0 eager
geometry is about324,849ms by that formula, compact-columns about146,961ms, while
each still pays roughly13–14seconds preparation. Incremental-prep arithmetic can
be small or zero despite ~0.9seconds measured column construction because other
preparation components and shared-host variation also differ. Do not interpret
zero break-even as free columns or negative causal construction cost.

## Isolated and combined findings

Each row below spans 54 engine/backend/size/selectivity workloads per task;
counts are descriptive only. Full rejected/inconclusive/status arithmetic is in
the complete tables, including conditional combination comparisons.

| Comparison                            | Count signals | Inspect signals | Coordinate signals | Full-row signals | Interpretation                                                                    |
| ------------------------------------- | ------------: | --------------: | -----------------: | ---------------: | --------------------------------------------------------------------------------- |
| Eager → indexed result only           |             4 |               7 |                  0 |                0 | Compatible, narrowly promising; no universal freeze/gather bottleneck established |
| Eager → dense snapshot only           |             9 |              12 |                  1 |                0 | Prep observations matter separately; not a general query win                      |
| Eager → reusable row interface        |             0 |               0 |                  0 |                0 | Validation/indexed-store interface differences, not allocation-only proof         |
| Eager → compact rows                  |            17 |              19 |                  0 |                0 | Demanded count/inspection can avoid work; row geometry can regress                |
| Eager → compact columns               |            16 |              17 |                 15 |                0 | Combined representation/storage effect, not isolated columns                      |
| Eager → dense+indexed rows            |            10 |              18 |                  1 |                0 | Conditional interactions; not sum of isolated effects                             |
| Eager → compact+dense+indexed+columns |            15 |              18 |                 18 |                0 | Combination, not attribution to one technology                                    |
| Compact rows → matched columns        |             0 |               0 |                 21 |                0 | Numeric source plus declared endpoint-map key representation                      |
| Eager → direct count                  |            21 |             N/A |                N/A |              N/A | Specialized count, not constant time                                              |
| Compact count → direct count          |             0 |             N/A |                N/A |              N/A | No resolved incremental superiority over compact here                             |

Adding dense snapshot on indexed rows yields8count/13inspect signals; adding indexed
results on dense snapshot yields3count/5inspect signals. Neither gives a coordinate
or full-row signal. Adding dense/indexed to compact-columns has **no expansion
signal** across its216task workloads (including five resolved but below-screen
full-row cases). More combined options are not automatically better.

Representative Node/TS1m/broad completed medians (range across three trials, ms):

| Task        |      Eager rows |    Compact rows | Compact columns | Direct count | Decision / saving example                                                                                      |
| ----------- | --------------: | --------------: | --------------: | -----------: | -------------------------------------------------------------------------------------------------------------- |
| Count       |   59.558–69.633 |   14.118–17.646 |   13.524–16.724 | 9.537–13.210 | Direct saves48.294–56.685ms (81.03–85.60%); extra prep0–2.692queries, signal versus eager only                 |
| Inspect     |   51.325–53.285 |   14.312–18.414 |   13.997–18.719 |          N/A | Compact rows save34.771–38.207ms (65.44–72.75%);0–9.692queries; columns versus compact unresolved              |
| Coordinates | 304.083–322.478 | 340.662–365.086 | 126.718–138.502 |          N/A | Compact rows regress9.27–13.21%; columns versus eager save177.365–183.976ms (57.05–58.33%),0–3.928queries      |
| Full rows   | 245.013–251.814 | 246.203–256.426 | 246.586–258.505 |          N/A | Compact differences unresolved, no finite break-even; combined eager builders206.431–221.645ms remain below20% |

This is an illustrative slice, not selected evidence replacing every other cell.
For example, full-row dense+indexed savings are10.74–18.01%, **not** rounded to a
20% pass. Result-only broad coordinate savings range from−0.941 to21.310ms and
remain variation-unresolved. Snapshot-only positive broad coordinate medians still
have sample overlap; no precise break-even is given.

## Matched rows versus numeric columns, including memory

The original kernels **already use typed numeric storage**. New private consumer
columns add `16*N+8*M` bytes per snapshot: **198,496 / 1,985,016 / 19,850,264 bytes**
at10k/100k/1m; reused kernel bytes **0**. Canonical immutable rows and exact string
IDs remain in both. Columns use Float64 coordinates and bounded ordinals; they do
not remove canonical duplication. Endpoint maps also change from scoped exact
strings to numeric ordinals, so the comparison is not a pure load-instruction test.

Matched1m/broad coordinate result (three-trial medians, ms; all six guarded signals):

| Engine/backend |    Compact rows | Compact columns | Absolute saving ms | Relative saving | Extra-prep queries |
| -------------- | --------------: | --------------: | -----------------: | --------------: | -----------------: |
| Node/TS        | 340.662–365.086 | 126.718–138.502 |    207.488–226.584 |    60.91–62.83% |            0–1.669 |
| Node/Wasm      | 327.181–331.121 | 119.198–123.748 |    207.373–209.063 |    62.63–63.57% |        1.929–5.808 |
| Chromium/TS    | 307.545–320.875 | 108.905–116.440 |    197.455–204.435 |    63.71–64.72% |            0–2.135 |
| Chromium/Wasm  | 298.875–315.263 | 101.130–105.460 |    197.745–213.155 |    65.66–67.61% |        1.886–4.552 |
| Firefox/TS     | 448.750–563.990 | 123.790–132.030 |    320.380–431.960 |    71.39–76.59% |        1.140–4.641 |
| Firefox/Wasm   | 445.510–480.540 | 111.490–119.360 |    334.020–361.180 |    74.75–75.16% |        1.439–1.787 |

Schedule-order caveat: under `protocol/so08-qualified-revision3.json`, `compact-row`
ran before `compact-columns` in all three replicas in six cells (`{node, chromium,
firefox}` × `{typescript/1000000, rust-wasm/100000}`), which includes the three
TypeScript 1m/broad headline rows above (`Node/TS`, `Chromium/TS`, `Firefox/TS`).
Relative execution order cannot be separated from representation in those six cells.

Do not extend this to sparse or unrelated tasks: matched count has3observed
regressions, inspect5, full rows3; remaining cases unresolved, with no expansion
signals in those tasks. The full matched table has preparation/four-task raw
min/median/p95/max per replica, added/reused bytes, phase diagnostics and explicit
map-key differences. `memory.csv` joins10k lifecycle observations; **no100k/1m
observed retention** exists. Larger payload figures are exact construction
accounting, not measured application retained heap or peaks.

Per-trial detail example, Node/TS1m/broad coordinates (ms; p95=max of eight):

| Candidate/replica | Individual min |  Median | p95/max | Batch amortized median / p95 | Existing-selection median |
| ----------------- | -------------: | ------: | ------: | ---------------------------: | ------------------------: |
| Eager0            |        296.014 | 311.763 | 385.666 |            342.102 / 376.806 |                   249.235 |
| Eager1            |        297.118 | 304.083 | 337.393 |            349.021 / 376.222 |                   262.059 |
| Eager2            |        304.868 | 322.478 | 396.942 |            324.324 / 327.885 |                   271.787 |
| Columns0          |        123.504 | 133.174 | 138.214 |            127.848 / 128.221 |                   118.016 |
| Columns1          |        123.380 | 126.718 | 142.500 |            125.083 / 126.128 |                   113.362 |
| Columns2          |        128.916 | 138.502 | 148.106 |            129.331 / 130.301 |                   108.718 |

Batch and existing-selection columns describe different liveness/work and are not
individual-latency acceptance. Every other trial's same fields/raw samples remains
in `trials.csv`, aggregate JSON and the summary, not pooled into this illustration.

Diagnostic illustration, Node/TS1m/broad geometry replica0 (only two instrumented
calls): eager gather median38.541ms, array freeze0.005430ms, container freeze
0.002165ms, materialization38.557ms, query wall58.194ms, consumer256.417ms.
Compact-row query wall21.126ms/consumer326.533ms; compact-columns18.704ms/
110.531ms. Individual disposal medians0.003260/0.005095/0.005425ms respectively.
These overlapping/instrumented diagnostic scopes **must not be added** to predict
a primary sample; tiny freeze observations do not identify a universal bottleneck.
All trials' request/compute/copy/gather/freeze/materialization/consumer diagnostics
are retained. There is no invented separate timer for work the frozen harness
records inside a broader consumer or ownership phase.

## Retention, lifecycle and application-memory limits

All108fresh memory runtimes cover9candidates×2backends×3engines×2disposal orders,
**10k only**. Stages: zero, one before consumption, one after consumption, four
after consumption; prepared-first or selections-first disposal/release;
all-handles-released with caller output still live; all references released.
Input and oracle roots are dropped, two explicit Node GC requests precede each
point; browser GC requests are no-ops. The same output/scratch roots are held even
for direct-count cases and explicitly marked unused by that consumer.

Broad10k request0 has625query+626subject features,600pairs. One compact selection
owns7,416ordinal bytes and, after geometry,1,251map entries; four own29,664bytes and
5,004entries. One caller geometry output is59,232bytes, scratch2,560bytes; compact
raw coordinate writes are24,816bytes. Columns share198,496bytes **once**, not once
per selection. Compact selections pin all14,812canonical feature/pair rows, plus
optional columns, after prepared disposal. Row results instead keep selected
existing records; disposal cannot invalidate returned rows/buffers. Direct scalar
counts do not pin the snapshot. Releasing compact handles drops their roots, not a
promise of immediate collection or OS reclamation.

Actual Node/TS prepared-first10k observations, **bytes** (each point is a process
observation, not an exact object size or candidate-paired causal difference):

| Candidate/stage                                   |  Heap used |         RSS | ArrayBuffer | Columns payload | Ordinal payload | Snapshot pinned                              |
| ------------------------------------------------- | ---------: | ----------: | ----------: | --------------: | --------------: | -------------------------------------------- |
| Compact rows / zero                               | 14,003,920 | 100,814,848 |     610,619 |               0 |               0 | yes                                          |
| Compact columns / zero                            | 14,025,248 | 100,454,400 |     809,115 |         198,496 |               0 | yes                                          |
| Compact rows / four consumed                      | 12,683,344 | 101,142,528 |     702,075 |               0 |          29,664 | yes                                          |
| Compact columns / four consumed                   | 12,495,640 |  99,557,376 |     900,571 |         198,496 |          29,664 | yes                                          |
| Compact columns / prepared disposed, four live    | 11,904,704 |  99,356,672 |     502,071 |         198,496 |          29,664 | yes                                          |
| Eager rows / prepared disposed, four results live |  8,309,832 |  99,835,904 |     273,911 |               0 |               0 | no whole snapshot; selected records retained |
| Direct count / prepared disposed, summaries live  |  7,778,648 |  98,832,384 |     273,911 |               0 |               0 | no                                           |
| Compact columns / all references released         |  7,896,616 |  98,967,552 |     212,119 |               0 |               0 | no                                           |

Node10k TS kernel estimate is478,500bytes; Wasm committed capacity is2,162,688bytes
in corresponding compact cases, not live JS heap. A null kernel field after
prepared disposal means the handle no longer reports it, **not proof the process
returned those bytes**. Chromium heap points are coarse/approximate (e.g.10,000,000
reported), RSS/external/ArrayBuffer unavailable; Firefox metrics allnull. The full
864-point table retains both orders and all metrics. No observed application-memory
reduction, peak reduction, large-scale retention or reclaimability is established
merely by a smaller selection payload or an approximate point difference.

## Optimized TypeScript versus corresponding Rust/Wasm

Keep candidate/options/task/output policy fixed. Among891comparisons:64signals,
8below heuristic,44regressions,170timer-unresolved,396trial-variation and209sample-
variation unresolved. Compact columns have11/108signals, compact rows14/108,
compact combined8/108, direct count3/27. These counts are neither a winner score nor
a backend-switch policy. Signals concentrate in count/inspect; **zero geometry or
full-row signals in any engine**.

Node1m/broad, same `compact-columns` candidate:

| Task        | Optimized TS median range ms | Corresponding Wasm ms | Matched saving              | Status / incremental prep                         |
| ----------- | ---------------------------: | --------------------: | --------------------------- | ------------------------------------------------- |
| Count       |                13.524–16.724 |           5.117–5.717 | 8.407–11.007ms,62.17–66.86% | Signal only;14.777–93.260queries                  |
| Inspect     |                13.997–18.719 |           4.750–6.070 | 9.247–12.650ms,66.06–70.71% | Signal only;12.859–111.010queries                 |
| Coordinates |              126.718–138.502 |       119.198–123.748 | 2.970–19.304ms,2.34–13.94%  | Sample variation unresolved; no finite break-even |
| Full rows   |              246.586–258.505 |       235.378–242.647 | 3.939–23.127ms,1.60–8.95%   | Sample variation unresolved; no finite break-even |

Wasm column prep here14,101.145–14,476.127ms versus TS13,074.622–13,997.585ms.
Retain shared JS validation/ownership, transfer/copy, maps and consumer costs when
interpreting a faster kernel. Native30count/30ordinal parity is a correctness
check, not these public completed-task timings. It cannot approve Rust or a renderer.

## Recommendation for every consumer and workload

`E/analysis/tables/workloads.md` and `recommendations.json` explicitly enumerate
**every216engine/backend/size/selectivity/task workload**, each candidate's signal,
observed regression, below-screen or inconclusive outcome, and a minimum action.
The2,538matched/conditional comparisons and891backend rows in
`decision-tables.md` expose absolute/relative costs and unresolved break-even.
Use that row for the intended workload; do not extrapolate the broad examples.

| Consumer / workload class                                           | Smallest evidence-backed next action (not authorized here)                                                                                                                                            |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Count-only, row-control signal present                              | Specify count-only UI/API and prep/query budget; compare direct and compact counts, including whether later details are needed. No resolved direct-over-compact signal here.                          |
| Inspect, compact signal present                                     | Specify bounded inspection positions and selection lifetime; retain canonical row lookup, avoid full eager rows when the contract permits. Do not attribute count/inspect wins to numeric columns.    |
| Geometry, matched-column signal present                             | Specify safe-precision coordinates/endpoints, caller buffers, map identity and retention budget; validate compact-columns first against the corresponding optimized TS path and representative input. |
| Full-row consumer                                                   | Retain compatible eager result. Investigate dense+indexed prep only if the actual session budget justifies it; no20%completed full-row signal.                                                        |
| Sparse/small, zero/coarse or overlapping results; any no-signal row | Retain row/default behavior; no precise break-even or backend claim. Additional repetitions/new timing policy need a separately frozen scope, never retroactive substitution.                         |
| Combined candidate                                                  | Inspect isolated and conditional rows before any follow-up; adding dense/indexed to compact-columns had no resolved expansion signal here.                                                            |
| Wasm signal for corresponding count/inspect                         | Specify amortizable session, startup/prep, delivery and memory limits; do not generalize to geometry/full rows or change a default automatically.                                                     |

Secondary rows/columns sequential/indexed gathers:54separate runtimes,216task-trials,
equal sums and output bytes. Columns/address arrays there are **local copies from
public rows**, not private package columns. Individual/batch distributions and
local construction/payload are retained in summary and readable appendix. They do
not include query checks/kernel/lazy maps/completed geometry and cannot satisfy the
primary expansion rule. No storage adoption follows from a gather microbenchmark.

## Validation, preservation and remaining gates

- Actual post-matrix root `check`, `build`, `pack:check`; derivative build/types,
  **2,282/2,282** behavior tests; offline Rust debug/release **4/4 each**, fmt;
  native count and ordinal **30requests each**; report analysis25/25; frozen public
  verify and whitespace passed in `E/checks-first/`, outer45.
- Fresh retained-tarball qualification46 (not repack): Node/Chromium/Firefox each
  **2,206** public behavior tests; strict positive succeeds, **18** unsuppressed
  negatives fail at expected positions/codes, including private-brand rejection;
  45package/25harnessmembers,15host-only test adaptations,116HTTPresponses/browser
  independently read back. Original protocol-bound install unchanged.
- External readback63 initially assumed TAP `#` text while Node emitted spec
  `ℹ` summary. All2,206had passed. Failed stream/tool copy retained; parser-only
  correction64 passed. This is not a qualification/runtime failure or matrix retry.
  Earlier red/green report tests and partial/error fixtures remain preserved.
- Original seal SHA256 `d38f7d1ae3a120c96aff44f9e245890175dea6a0d147a226d2ed6f1172f2e375`:
  all256files,three protected clean heads,three archives verified unchanged65.
  Pinned historical20inventories/15,418entries/22source archives verified66;
  136changed historical paths read from exact original-path+digest archive bytes.
- Final after-documentation all-report tests, complete frozen identity, clean scoped
  source commit/archive/member readback and independent pre-review inventory are
  separate receipts in `handoffs/so-09.md`. No inventory claims parent review has
  already happened. `report-review.md` is bounded implementer test self-review.

Host: Linux7.0.0-38-generic, AMD RYZEN AI MAX+395,32logical CPUs; Node24.19.0,
Chromium **headless shell158.0.8127.18**, Firefox159.0, pinned executable hashes and
flags in protocol/raw. Fresh prelaunch disk37,744,144,384bytes and
MemAvailable10,385,985,536bytes; swap effectively full. During actual snapshots,
MemAvailable5,402,492,928–15,617,454,080bytes; SwapFree0–21,819,392bytes;
disk30,978,641,920–38,423,023,616bytes;1minute load **2.51–633.39**. No host-policy,
CPU affinity, OS, dependency or load repair occurred. Points do not identify peak
memory or establish causal attribution to load; order and page freshness cannot
remove shared-host confounding. Retain this severe limitation beside every signal.

Remaining separately scoped work: representative **licensed** biological data and
intended distributions/lifetimes; controlled hardware/native Safari; actual
rendering/GPU transfer/input-to-frame and accessibility; any Arrow interchange,
Parquet ingestion or SQL query need (with lossless IDs); production/default/backend/
language migration. None was implemented or approved here. Parent owns merger,
push, issue31/22closures, exact-head independent Standards/Spec review, PR readiness,
final post-review seal and registered cleanup. No such transition is implied.
