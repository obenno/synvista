# SO09 interpretation and evidence boundaries

This is the report methodology, **not a final result or performance acceptance**.
The accepted revision3 protocol and retained raw observations own the measurement;
report-only code does not change the workload or measured implementation.

## Source, acquisition and controls

The original benchmark implementation was uncommitted on
`experiment/rust-wasm-benchmark`, based on
`371784afe07a6578a3f86e81fd3de38f3ada01d1`. That commit alone cannot reproduce its
implementation. The original 256-file seal, preserved archives and protected
worktrees remain read-only historical inputs. Historical wall times and SO08 pilot
samples never substitute for current same-run controls.

The accepted SO09 source is the integration merge
`689bc7dc6dfdb51a62f959b28a49c07817d7b9f7`; its ordered parents are
`ddd6707654e92500a67a17abb59f8dd64ada2948` and
`386537a0b438b734135379ea06fa094136ad3e35`. `row-control` is the newly measured eager
control with the shared, documented null/undefined query-mode correction.

Protocol `../protocol/so08-qualified-revision3.json`, family `so08-qualified-v1`,
revision3, SHA256:

```text
632366385a3838075b8e3e947545eea0777488200c3b522b004d8e3aba5812f9
```

Retained qualified tarball (never a repack of later documentation):

```text
/data/tmp/opencode/synvista-so/evidence/so-08-revision3/installed/synvista-experiment-selection-optimization-0.0.0.tgz
9a8f4a8df4891f81d6b0bb46c835fa189c1f40022244793a3000fc99f1b2618c
```

The physical installation stays at its protocol-bound original location. Complete
101-file measured-set/executable/package/harness/workload identities are verified
by the frozen runner. Report source/tests live outside `src/contract/rust/bench/
scripts/dist`; they are never imported by a measured runtime. Documentation may
change without changing executable identity, but repacking README changes tarball
identity and cannot inherit this qualification.

## Frozen coverage and completed work

- Three engines: Node, Chromium **headless shell**, Firefox; two backends:
  TypeScript and Rust/Wasm; 10k/100k/1m features; sparse/medium/broad requests.
- Nine candidates, 33 applicable candidate/task pairs: four tasks for each of eight
  row/compact candidates; direct count has count only. Inspection, coordinates and
  full rows are explicit N/A for direct count, not zero-cost outcomes.
- 486 primary fresh process/page runtimes; 1,782 distinct applicable cells with
  three independent trials = 5,346 task-trial cells. 108 separate 10k memory
  runtimes and 54 secondary gather runtimes give 648 scheduled runtimes total.
- Each primary cell has four deterministic requests, two warmups, eight individual
  calls, two fixed batches (8 sparse / 4 medium / 2 broad), two diagnostic calls
  and four retained-selection reads where applicable. Only the prepared handle is
  reused across sequential tasks/selectivities in one independent runtime.
- Sparse and medium requests coincide at 10k; they remain separate declared cells,
  not two independent data distributions. Rotation/reversal with nine candidates
  and three replicas has residual position imbalance, not a perfect Latin square:
  under `protocol/so08-qualified-revision3.json`, `compact-row` ran before
  `compact-columns` in all three replicas in six cells (`{node, chromium, firefox}`
  × `{typescript/1000000, rust-wasm/100000}`), so relative execution order cannot
  be separated from representation in those six cells.

Every primary sample makes a **fresh selection and completes the useful consumer**
inside timing, including its checksum. Count consumes all three role/pair totals;
inspection resolves the frozen seeded positions and consumes declared fields;
coordinates produce identical safe-precision feature geometry and selected-local
pair endpoints; full rows materialize all demanded references and read every
declared field. Oracle/preflight exact checks stay outside timing. Disposal is
recorded separately. No handle-only, kernel-only, gathered-number-only or deferred
full-materialization comparison can satisfy a completed-task claim.

Individual samples release handles/receipts after each call. Fixed batches retain
them through batch end; reusable geometry buffers are sequentially overwritten.
Existing-selection reads occur only after first use and may reuse private maps;
they are a separately labeled scenario, never fresh-query evidence.

## Statistics, uncertainty and expansion arithmetic

All samples and each trial's minimum/arithmetic median/nearest-rank p95/maximum
remain available. Eight observations mean p95 equals the observed maximum, sparse
tail evidence rather than population-tail stability. Two fixed batches describe
**amortized throughput**, not an individual-call p95. Three runtime trial medians
and their range stay separate; median-of-medians is descriptive, not a confidence
interval or pooled independent sample size.

For each matched replica, let control completed median be `C`, candidate `K`,
candidate-minus-control preparation wall be `D`, and completed saving `S=C-K`.
Relative saving is `S/C` only when `C>0`. Resolved positive savings give additional
preparation break-even `max(0,D)/S`; nonpositive `D` means no additional preparation
to amortize, not negative queries. The labeled expansion screen requires **both
unrounded `S/C >= 0.20` and break-even `<=1000` in all three matched replicas**.
Neither rounded percentages nor whole-query display ceilings drive the screen.

The report adds conservative guards, not a protocol or workload revision: any zero
individual sample or absolute median difference at most `1e-9 ms` is timer
unresolved; mixed signs or overlapping trial-median ranges remain variation
unresolved; overlap of candidate/control individual ranges within a matched trial
remains sample-variation unresolved. Descriptive per-trial arithmetic is visible,
but unresolved comparisons expose **no resolved finite break-even or expansion
pass**. Disjoint observations still do not demonstrate significance, independence
from host load, or future stability. Regressions and no-win outcomes are valid.

Startup/import/module fetch+compile and preparation wall are separate. A derived
1,000-query estimate is `observed startup + prep + 1000*individual median`; it is
not a measured session or input-to-frame result. Node OS launch is not isolated;
browser launch/page setup is observed; globally cold filesystem/OS caches are not
established. Historical revision3 browser `launchAndPageMs` includes reading and
SHA-256 hashing the browser executable (`scripts/qualification/browser.mjs:87`), so
derived browser `startup + prep + 1000*individual median` estimates include that
fixed instrumentation cost. Instrumented phase medians are **nonadditive
diagnostics**, not a replacement for primary wall time.

## Attribution and matched storage

Result-array versus control isolates indexed-fill construction; snapshot-array
versus control isolates dense immutable snapshot construction. Combined builders
are identified separately, including conditional comparisons against each isolated
builder. `row-reuse` is a matched reusable-coordinate interface with validation/
indexed-store differences, **not allocation-only attribution**. Compact-row versus
that interface separates avoiding eager arrays from output-allocation policy.

Compact row versus compact columns holds selection and output semantics fixed.
Columns add `16*N + 8*M` bytes once per snapshot and reuse **zero** kernel bytes.
The existing kernels already use numeric typed storage; original kernel transport,
kernel indexes, canonical frozen rows and exact string IDs remain. Column access
also changes lazy endpoint-map keys from scoped strings to numeric ordinals. It
is not a pure coordinate-load-only causal estimate, row elimination, or zero-copy.
Count/inspection/full-row consumers still use their declared canonical records.
Compare optimized TypeScript with **the corresponding Wasm candidate**, not only
an unoptimized historical control. Preparation and retained storage accompany any
completed-query saving.

## Memory and lifetime

All frozen retention cases are at **10k**, not observed 100k/1m retention. Each
candidate/backend/engine uses identical zero/one/four-result stages, both disposal
orders, dropped input/no retained oracle and one output/scratch root policy.
Direct counts intentionally retain the same unused output/scratch capacities as
other cases; their constant scalar count summary aliases the first result until
final output release and does not pin a snapshot. Two Node explicit GC requests
precede every point; browser calls are no-ops, not forced GC.

Compact results pin the **whole canonical snapshot plus optional columns**, even
after prepared disposal; each owns its ordinals and lazy maps. Ordinary row results
retain selected existing frozen records and remain usable; they have no selection
dispose operation. All four compact handles share columns once, not four copies.
Returned buffers remain caller-owned after handle disposal.

Keep explicit payload/capacity separate from observed heap/RSS/external/ArrayBuffer
points: ordinal payload `4*(3+q+s+p)` per compact handle, map entry counts (not exact
engine bytes), raw writes `16*(q+s)+8*p`, geometry writes `32*(q+s+p)`, caller scratch
capacity, added columns, TS kernel estimate and **committed Wasm linear capacity**.
Firefox unavailable metrics are null, never zero. Approximate process-point
differences are not exact object sizes; disposal does not promise immediate GC,
peak-memory reduction, allocator shrinkage or OS return.

## Secondary evidence and follow-up

Sequential/indexed numeric gathers use separately allocated **local copies from
public canonical rows** with equal outputs/sums. They do not measure private
columns, request checks, kernels, lazy maps or completed geometry; they cannot
satisfy the expansion heuristic. Native count/ordinal parity validates numeric
kernel outputs, not public JavaScript consumer latency.

All full/native/measurement work is serialized by the shared exclusive measurement
lock. The host is shared and under memory/swap pressure, not controlled hardware.
Retain every failed/partial attempt and distinct resume receipt; frozen-source fixes
require an explicit new identity/requalification, never silent source repair or
reduced cells. Evidence inventories are separate **pre-review** checkpoints;
parent independent review and final sealing are later boundaries.

No result automatically changes production, defaults, backend or language. The
smallest next action must specify intended consumer, dataset/selection lifetime and
query/preparation budget for a bounded follow-up. Representative licensed biology,
Arrow interoperability, Parquet ingestion, SQL analytics, actual rendering/GPU/
input-to-frame, Safari and controlled-hardware acceptance each need separate scope.
