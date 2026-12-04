# SO09 report-only CLI

This directory is deliberately **outside the measured file-set roots**. Nothing
here is imported by `src`, `bench`, `scripts`, `dist`, Rust or the installed
measurement harness. Do not move report tools into those frozen roots, add new
measured files, repack documentation under the old qualification, or reinterpret
the rejected SO08 revision2 statistics.

The frozen revision3 protocol and actual raw results remain authoritative. The
parent's independent raw auditor is a separate acceptance boundary; these tools
and synthetic tests neither replace it nor use its extracted values as expected
results.

`methodology.md` records source/protocol/artifact provenance, completed-work,
attribution, uncertainty and lifetime rules. It is not a final result report.

`decision-report.md` is the actual completed frozen-matrix decision report. Full
raw-derived tables and every workload recommendation remain under
`/data/tmp/opencode/synvista-so/evidence/so-09/analysis/`; `handoffs/so-09.md` records
the clean source, archive, checks and separate pre-review checkpoint identities.

## Public seams and tests

`analyze.py` accepts JSON input and creates a **new exclusive** JSON output.
Tests invoke the CLI, not its internal functions. Literal cases cover arithmetic
even-N medians, nearest-rank p95, separate fixed-batch throughput, unrounded
20%/1,000-query thresholds and marginal failures, unresolved timers/variation,
regressions, no-additional-preparation and derived session costs. Tiny synthetic
receipt trees test coverage, hashes, requests/checksums, runtime identities,
non-overwrite, valid orphan completion reuse, memory/liveness and secondary gather.
They are integrity fixtures, **never runtime or performance evidence**.

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover \
  -s experiments/selection-optimization/report -p 'test_*.py' -v
```

Tests retain their small input/output/failure trees under the explicitly owned
`evidence/so-09/report-tests/` by default. `SO09_REPORT_TEST_ROOT` can point to a
different new authorized evidence directory. No dependencies or network needed.

## Actual result readback

Only run `matrix` after the full runner has completed and released destination
ownership. The manifest is:

```json
{
  "protocol": "/absolute/checkout/experiments/selection-optimization/protocol/so08-qualified-revision3.json",
  "finalDirectory": "/data/tmp/opencode/synvista-so/evidence/so-09/final"
}
```

```sh
python3 report/analyze.py matrix --input NEW_MANIFEST.json --out NEW_SUMMARY.json
python3 report/analyze.py tables --input NEW_TABLE_MANIFEST.json --out NEW_TABLE_INDEX.json
```

The table manifest names `summary` and a new `outputDirectory`. Outputs include
all per-trial raw-derived min/median/p95/max, separate batch-amortized statistics,
preparation, diagnostics, repeated-existing reads, isolated/combined matched
comparisons, optimized TypeScript versus matching Wasm, row/column comparators,
memory stages, and each consumer/workload's recommendation. `setup.json` keeps
startup/import/compile, total preparation, its diagnostic phases, output allocation,
reference generation and prepared disposal separate. CSV/JSON floats are
unrounded; rounded Markdown presentation must never drive the heuristic.
`workloads.md` enumerates the same recommendations for every engine/backend/size/
selectivity/task, including inconclusive candidates and observed regressions.
`row-columns.md` gives the matched per-trial preparation/four-task medians and
payload table; `row-columns.json` retains unrounded values and comparison status.
`memory.md` renders all retention stages; `memory.csv` keeps all liveness and
observed metrics, with unavailable values left null/blank rather than zero.

`decision.py --input NEW_PRESENTATION_MANIFEST.json --out NEW_DECISION.md` renders
all matched absolute/relative savings, status counts, corresponding optimized
TypeScript/Wasm comparisons and setup ranges without recalculating the heuristic.
Its manifest names `summary` and `tableDirectory`. It refuses an unresolved
comparison carrying a finite break-even. The narrative conclusions still require
human review of actual evidence; synthetic presentation tests make no timing claim.

`syntheticFixture:true` permits tiny altered protocol trees **only** for CLI
testing and labels the returned summary as synthetic. Actual evidence requires
the accepted protocol SHA256. A synthetic summary is not final coverage evidence.

## Interpretation rules

- Eight calls remain eight observations in **one** independent process/page trial;
  arithmetic median and nearest-rank p95 (eight-sample p95 is maximum), no pooled
  confidence interval. Two batches describe amortized throughput, not latency p95.
- The labeled expansion arithmetic requires unrounded completed-task savings
  `>=0.20` and `max(0, incremental preparation)/saving <=1000` in all three matched
  replicas. Preparation wall is primary; startup/import/compile stays separate.
- Conservative report guard, not a new measurement protocol: any zero primary
  sample or absolute difference `<=1e-9 ms` is timer-unresolved; mixed signs or
  overlapping trial-median ranges are variation-unresolved; overlapping individual
  ranges within any matched trial remain sample-variation-unresolved. Such cases
  expose descriptive arithmetic but **no resolved finite break-even**. Disjoint
  observed ranges do not establish statistical significance or future stability.
- Derived 1,000-query estimates use recorded import/compile (plus browser launch
  where observed), preparation and per-trial individual medians. Historical
  revision3 browser `launchAndPageMs` includes reading and SHA-256 hashing the
  browser executable (`scripts/qualification/browser.mjs:87`), so derived
  `startup + prep + 1000*individualMedian` browser estimates include that fixed
  instrumentation cost. Node OS process launch and globally cold OS caches are not
  isolated. These are not timed sessions or input-to-frame results.
- Phase medians are nonadditive. Secondary gathers are local copies, not private
  package column timings or primary completed geometry. Heap/RSS, payload bytes,
  TS kernel estimates and Wasm committed capacity are different quantities.
- No script selects a production winner, changes defaults, approves a language or
  backend, or authorizes issue/PR/release transitions.
