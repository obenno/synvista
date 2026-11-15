# CO-A gap-closure evidence handoff — November 15, 2026

**614 recorded cells: 331 pass / 52 fail / 231 admission skips. Qualification remains partial.**

Implementation/audit commit: `006532968f9ca2261b0f45ac32d288dbf4c1f570`.
Original measured source: `c2161ec13ea361f7381b14fe1b7aa8c20ad9fde7`.
Separate follow-up measured source: `c14ca98ef051b4a1e3b235b36253f5f9bf33b2b2`.
One attempt per cell, fresh sequential processes, zero measurement retries.

| Generation | Cells | Pass | Fail | Skip |
| --- | ---: | ---: | ---: | ---: |
| Original capacity | 300 | 98 | 12 | 190 |
| Original sessions | 150 | 130 | 20 | 0 |
| Original probes | 40 | 40 | 0 | 0 |
| Original browser | 28 | 22 | 6 | 0 |
| Nonempty-history follow-up | 30 | 19 | 8 | 3 |
| Browser follow-up | 66 | 22 | 6 | 38 |

All 38 new browser ownership/identity controls admission-skipped. Those behaviors
remain unqualified in real engines. Twenty successful follow-up browser capacity
cells match sealed original runtime identities and separately verified scalar
semantics; four capacity failures remain failures. Historical successes never
replace missing/failed follow-up evidence.

## Files

- `GAP-CLOSURE-2026-11-15.md`: formal 19-requirement mapping, outcomes and limits.
- `gap-closure-ledger.json`: authenticated audit inputs and complete joined rows.
- `all-cell-totals.csv`: all 614 identities, totals, CPU, guard and sampling scopes.
- `all-api-phases.csv`: 12,505 API/oracle/overhead rows, including honest prefixes.
- `all-file-stages.csv`: 5,727 nested file/table rows; do not add to API totals.
- `per-implementation-summary.csv`: 7,882 independently verified summary rows.
- `missing-original-artifacts.json`: exact 24 missing IDs, SHA256s and original paths.
- `acceptance.json`: hashes of report bytes, audit/control/check/parent inputs and
  implementation commit; final seal state remains pending until the final delivery.

The independent verifier reconstructed exact CSV columns/values, 383 sequential
executed process intervals and summary populations/medians/sums. It preserved all
8,100 original API and 900 original file slots. Twenty-one synchronized completed-
report mutations rejected. CPU scopes distinguish final process.resourceUsage from
sampled process-tree lower bounds; interrupted file duration is null with lower
bound zero, while process-liveness observations are separately labelled.

## Validation and boundaries

Root checks/build/pack/fixtures/tests pass (61 tests). Private build/typecheck pass;
Node 157/157; Bun 156 pass/one V8-only skip. Actual controls: 19 legacy checks/15
invalid rejected, 134 whole-browser/68, 52 provenance/44, 44 identity/44, 22 report/21.

Parent acceptance covers original518 and V3 synthetic corrections/report
preservation. Final actual614/integration parent approval is not claimed here.
All evidence, including partial audit runs, failures/skips, raw samples and timing,
setup/install trees, parent reviews and corrections, remains under:

`/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01`

The final delivery provides the exact `all-evidence.json` and `SHA256SUMS` digests
and accepted-verifier output outside that sealed root. Symlinks seal target strings,
not external referent bytes; no atomic-snapshot claim.

Budgets remain 6 GiB RSS, 3 GiB reserve, ≥9 GiB admission, 100 ms target sampling,
300 s per candidate, Node old-space 5120 MiB; DuckDB512MB/one thread/no spill/30 s
commands. Server guard is root-process RSS including threads; browser guard is
summed process-tree RSS. Original outcomes are never rescored across scopes.

Native Safari, exact exclusive-host memory and 24 historical originals remain
blocked. Broader browser/lifecycle host/profile/seed coverage stays partial.
Historical PATH/per-spawn handles and missing build/inventory timestamps are not
invented. Disposed successful-file hashes are recorded identities, not post-run
byte rehashes. No storage winner or production-adoption conclusion.
