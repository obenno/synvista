# CO-A compressed OS-file capacity — November 14, 2026

**32/35 passed, 3 failed, 0 skipped.** The previous 6 GiB buffer campaign passed
31/35. Arrow / Node 200k balanced changes from timeout to pass; no prior pass
regresses. Arrow / Node 100k evidence-heavy times out in retained materialization;
Arrow and Parquet / Node 200k evidence-heavy hit the sampled RSS guard.

This is the established **seven-case/five-candidate, seed-11 campaign**, one attempt
per cell, no retries. It is not full five-seed/all-host qualification. No storage
or performance winner is selected; CO-D #38 retains the decision.

## Measured source and isolation

Measured clean detached HEAD: **`8e6f3465783b133bf36bc0102cfd82f4aac82eb1`**, including
loader correction `2467b53`. This report is a subsequent documentation-only commit.
Corrected `adapters/arrow-ipc.mjs` SHA-256:
`b45f0de80b218c1d5e438059eff656d87230db4422b38bc9645ec783d2e6a110`.

- Worktree: `/data/tmp/opencode/synvista-co-a-disk-campaign-clean-2026-11-14-01`.
- Evidence: `/data/tmp/opencode/synvista-co-a-disk-campaign-rerun-2026-11-14-01`.
- Independent root/private locked offline npm installs, a fresh local build and
  the verified 3,045,039-byte extension precede measurement. No sibling install or
  build symlinks; all installed links resolve inside this checkout.
- Tracked source, generated build, runtime/codec dependencies, extension, executable
  and orchestration-helper identities are sealed. Clean status is recorded before
  and after every case; measured runtime bytes remain unchanged afterward.
- Only this report, experiment README, disk implementation note and root
  `DEVELOPMENT.md` change for the result commit. Parent independently verifies and
  integrates; no main-checkout edits, nested agents, push or PR.

Node **24.19.0**, Bun **1.4.0**, Ubuntu **26.04.1**, Linux **7.0.0-38-generic**;
AMD RYZEN AI MAX+ 395, 32 logical CPUs, inherited CPU mask 0–31. The inherited
cgroup reports no local memory/CPU maximum; this is not exclusive-host isolation.

Cases, in order: Node 10k balanced/evidence-heavy, 100k balanced/evidence-heavy,
200k balanced/evidence-heavy, then Bun 10k balanced. Each runs `TS-reference`,
`TS-row-optimized`, `TS-store-optimized`, `TS-arrow`, `TS-parquet-db` sequentially
in fresh processes. The maximum remains **200,000 total canonical features per
revision**; evidence-heavy 200k retains 300k pairs, 1.2m observations, 4k blocks and
400k memberships.

### Fixed resource and storage policies

**6 GiB sampled RSS**, **3 GiB host reserve/admission ≥9 GiB**, **100 ms** target
sampling, **300 seconds/candidate**. Node old-space is **5120 MiB**, distinct from
RSS; Bun has no V8 override. DuckDB-Wasm **1.32.0** / engine **v1.4.3**, EH worker,
`memory_limit='512MB'`, one compute thread, no spill, independent **30-second
command watchdog**. Runtime, codecs, guards and canonical contracts were not tuned.

External case watchdog: **1,620 seconds = 5 × 300 + 120**. Whole-campaign watchdog:
**14,400 seconds (4h)**, exceeding seven case budgets plus the 180-second build
budget. No supervisor timeout occurred. Nonzero runner exits remained case results;
subsequent cases continued. External termination targets only owned process groups.

Default `storage-node` uses native IPC **LZ4_FRAME**, Arrow **21.2.0** alias and
lz4js **0.2.0**, with permitted `-1` fallback buffers; Parquet uses **NODE_FS / ZSTD
level 3**. Storage is Btrfs on `/dev/nvme0n1p1`, `compress=zstd:3`, additional to
format compression. Before/after-case available disk snapshots were
**32.329–33.245 GiB**. Host page caches and load are uncontrolled; immediate reopen
is not cold I/O. No global cache flush, swap/affinity/cgroup changes or unrelated
task termination.

## Sampled peak RSS — GiB

Unmarked cells pass. **TIME** = 300-second candidate timeout; **RSS** = sampled
guard exceeded. No admission skips, heap aborts or command-watchdog failures occurred.

| Workload                 | Reference | Typed rows | Compact |      Arrow | Parquet/DB |
| ------------------------ | --------: | ---------: | ------: | ---------: | ---------: |
| Node 10k balanced        |     0.190 |      0.177 |   0.177 |      0.426 |      0.780 |
| Node 10k evidence-heavy  |     0.420 |      0.362 |   0.503 |      1.205 |      1.041 |
| Node 100k balanced       |     0.690 |      0.634 |   0.920 |      2.156 |      1.453 |
| Node 100k evidence-heavy |     2.259 |      2.246 |   3.201 | 5.912 TIME |      3.891 |
| Node 200k balanced       |     1.244 |      1.182 |   2.033 |      4.451 |      2.127 |
| Node 200k evidence-heavy |     4.004 |      4.006 |   5.349 |  6.033 RSS |  6.270 RSS |
| Bun 10k balanced         |     0.221 |      0.222 |   0.279 |      0.417 |      0.769 |

## Parent-monotonic candidate lifecycle — seconds

| Workload                 | Reference | Typed rows | Compact |        Arrow |  Parquet/DB |
| ------------------------ | --------: | ---------: | ------: | -----------: | ----------: |
| Node 10k balanced        |     0.643 |      0.544 |   0.686 |        2.533 |       5.796 |
| Node 10k evidence-heavy  |     1.964 |      1.708 |   2.068 |        9.349 |       8.543 |
| Node 100k balanced       |     4.885 |      4.419 |   5.548 |       74.534 |      19.886 |
| Node 100k evidence-heavy |    18.411 |     16.738 |  20.778 | 300.451 TIME |      62.257 |
| Node 200k balanced       |    10.031 |      8.841 |  11.315 |      257.560 |      37.397 |
| Node 200k evidence-heavy |    39.105 |     34.866 |  46.470 |   69.817 RSS | 130.340 RSS |
| Bun 10k balanced         |     0.576 |      0.587 |   0.679 |        3.008 |       6.215 |

## Completed API processing — seconds

| Workload                 | Reference | Typed rows | Compact |   Arrow | Parquet/DB |
| ------------------------ | --------: | ---------: | ------: | ------: | ---------: |
| Node 10k balanced        |     0.462 |      0.372 |   0.491 |   2.346 |      5.587 |
| Node 10k evidence-heavy  |     1.602 |      1.382 |   1.723 |   8.855 |      8.159 |
| Node 100k balanced       |     4.133 |      3.586 |   4.736 |  73.595 |     19.066 |
| Node 100k evidence-heavy |    15.899 |     14.174 |  18.192 |       — |     59.402 |
| Node 200k balanced       |     8.629 |      7.470 |   9.890 | 255.807 |     35.896 |
| Node 200k evidence-heavy |    33.287 |     29.017 |  40.619 |       — |          — |
| Bun 10k balanced         |     0.447 |      0.457 |   0.552 |   2.869 |      6.064 |

Lifecycle includes spawn through close, imports, harness/oracle, final stdout and
exit. API totals sum disjoint awaited phases only; failed completed totals are null,
not zero. `phase-breakdown.json` retains all **21 ordered phases** per success,
category totals, interrupted phase/detail and elapsed lower bounds. External
`summary.md` gives preparation, query, materialization, disposal, CPU, raw kernel
high-water and end-memory rows for all 35 cells. Worker-body totals exclude static
imports/final output; unattributed gaps remain explicit.

## Failure attribution and outcome changes

All three failures have `SIGKILL`, empty stderr and explicit runner reasons.

| Cell                               | Failure   | Lifecycle s | Partial completed API s | Interrupted phase      | Phase elapsed lower bound s |
| ---------------------------------- | --------- | ----------: | ----------------------: | ---------------------- | --------------------------: |
| Arrow / Node 100k evidence-heavy   | Timeout   |     300.451 |                 132.888 | Pinned materialization |                     164.194 |
| Arrow / Node 200k evidence-heavy   | RSS guard |      69.817 |                   0.000 | Preparation            |                      66.974 |
| Parquet / Node 200k evidence-heavy | RSS guard |     130.340 |                 123.887 | Snapshot export        |                       2.407 |

Both file-write and file-read details completed before every failure; no nested
file stage was interrupted. Arrow 100k heavy completed preparation in **124.008 s**.
Parquet 200k heavy completed preparation in **110.956 s**, the 120-count query
batch in **12.357 s**, both full-selection oracles and layout before failing in
snapshot export. The previous buffer campaign failed that Parquet cell during
preparation. Stage attribution is evidence, not a root-cause or intrinsic-limit claim.

Only one pass/fail outcome changes versus the 31/35 buffer baseline: **Arrow / Node
200k balanced now passes**, lifecycle **257.560 s**, preparation **204.605 s** and
retained materialization **46.828 s**. It previously timed out at 120 seconds in
preparation. The timeout, source, formats and compression differ, so this is not a
controlled speed comparison. Node/Bun 10k balanced remain 10/10 passes versus the
original disk smoke, whose measured loader was older.

Interrupted bounds exclude progress delivery delay and unsampled tails. Completed
API/category values on failures are partial; no complete worker totals or exact
failure CPU are fabricated. All remaining private files are retained.

## Compressed files and nested stage timings

These details are **nonexclusive within API phases**; never add them to API totals.
Write/read includes mapping/codec/host I/O and writer shutdown/reader startup.
Remaining validation/projection/index work is inside preparation. Cleanup is inside
selection disposal. Event timestamps and stage timers have slightly different boundaries.

| Case / format                      | File count | Logical bytes | Encode/compress/write s | Reopen/read/decode s | Cleanup s |
| ---------------------------------- | ---------: | ------------: | ----------------------: | -------------------: | --------: |
| Node 10k balanced / Arrow          |         19 |     1,502,198 |                   0.394 |                0.084 |     0.001 |
| Node 10k balanced / Parquet        |         19 |       464,261 |                   1.531 |                1.105 |     0.001 |
| Node 10k evidence-heavy / Arrow    |         19 |     4,336,798 |                   0.487 |                0.218 |     0.001 |
| Node 10k evidence-heavy / Parquet  |         19 |     1,282,443 |                   1.334 |                1.409 |     0.001 |
| Node 100k balanced / Arrow         |         19 |    15,084,102 |                   1.969 |                0.687 |     0.002 |
| Node 100k balanced / Parquet       |         19 |     4,573,874 |                   2.417 |                2.584 |     0.001 |
| Node 100k evidence-heavy / Arrow   |          — |             — |                   5.787 |                2.261 |         — |
| Node 100k evidence-heavy / Parquet |         19 |    13,306,722 |                   6.212 |                8.705 |     0.001 |
| Node 200k balanced / Arrow         |         19 |    30,437,798 |                   3.787 |                1.384 |     0.001 |
| Node 200k balanced / Parquet       |         19 |     9,373,310 |                   4.077 |                4.597 |     0.001 |
| Node 200k evidence-heavy / Arrow   |          — |             — |                  13.289 |                4.892 |         — |
| Node 200k evidence-heavy / Parquet |          — |             — |                  12.862 |               24.473 |         — |
| Bun 10k balanced / Arrow           |         19 |     1,502,198 |                   0.685 |                0.105 |     0.004 |
| Bun 10k balanced / Parquet         |         19 |       464,261 |                   1.489 |                1.132 |     0.002 |

Successful inventories total **209 files across 11 stores**, each with 19 unique
path/device/inode records, lengths, SHA-256 and native codec metadata. Both 10k
hosts match all 19 per-format file identities and the original disk10k baseline.
All 32 successful candidate roots are empty after disposal. Successful hashes
were captured before cleanup; those deleted files cannot be re-read by the parent.

Arrow retains eager decoded vectors/shared JS indexes, not a whole serialized-file
buffer or canonical-row mirror. The 10k balanced store has **86 compressed / 107
fallback buffers** and **7,765,503 decoded vector bytes**; 200k balanced has **1,285
compressed / 1,335 fallback buffers** and **158,673,375 decoded vector bytes**.
Shared JS indexes and transient reconstruction costs are separate. Genuine
compressed OS-file loading does not imply out-of-core Arrow queries.

Parquet SQL plans use `READ_PARQUET`; actual `NODE_FS` positional I/O establishes
the file path. Illustrative receipt totals, identical across Node/Bun 10k balanced:
**100 writes / 464,261 bytes**, **423 reads / 773,250 bytes at load**, and
**131,566 reads / 16,332,690 bytes at inventory**. Node 200k balanced records
**1,638 writes / 9,373,310 bytes** and **523,320 reads / 80,769,709 bytes at
inventory**. Inventory precedes retained materialization; these are not final-life
I/O totals. Logical OS reads may hit cache. Native footer metadata reports ZSTD;
level 3 is established by the sealed COPY configuration, not inferred from footer.

### Preserved failed-process files

| Failed cell                        | Remaining files | Logical bytes |
| ---------------------------------- | --------------: | ------------: |
| Arrow / Node 100k evidence-heavy   |              19 |    44,027,926 |
| Arrow / Node 200k evidence-heavy   |              19 |    88,125,798 |
| Parquet / Node 200k evidence-heavy |              19 |    26,731,007 |

Total: **57 files / 158,884,731 bytes**. These are partial process evidence, not
completed allocation inventories, even though every individual file is parseable.
A separate postmeasurement read-only raw audit verified all 57 hashes/lengths,
IPC metadata/LZ4 frame magic and independently decoded lengths, or Parquet footer
ZSTD metadata. It bypasses the corrected IPC validator; it uses the pinned format
parser/codec, not an independent-language implementation. No capacity cell was rerun
and no failed private files were deleted.

## Aggregate CPU, elapsed time and host resources

| Candidate          | Pass/fail/skip | Lifecycle s | Success CPU s | Failure CPU lower bound s | Worst sampled RSS GiB |
| ------------------ | -------------: | ----------: | ------------: | ------------------------: | --------------------: |
| TS-reference       |          7/0/0 |      75.615 |        83.243 |                     0.000 |                 4.004 |
| TS-row-optimized   |          7/0/0 |      67.703 |        75.539 |                     0.000 |                 4.006 |
| TS-store-optimized |          7/0/0 |      87.544 |       104.745 |                     0.000 |                 5.349 |
| TS-arrow           |          5/2/0 |     717.252 |       367.365 |                   433.090 |                 6.033 |
| TS-parquet-db      |          6/1/0 |     270.435 |       216.686 |                   209.800 |                 6.270 |

| Case                     | Case wall s | Candidate sum s | Runner overhead s | CPU accounted s | Observer max gap s |
| ------------------------ | ----------: | --------------: | ----------------: | --------------: | -----------------: |
| Node 10k balanced        |      10.845 |          10.201 |             0.643 |          13.905 |              0.443 |
| Node 10k evidence-heavy  |      24.249 |          23.632 |             0.617 |          31.153 |              0.772 |
| Node 100k balanced       |     114.556 |         109.273 |             5.283 |         126.196 |              1.687 |
| Node 100k evidence-heavy |     422.087 |         418.635 |             3.452 |         487.093 |              1.939 |
| Node 200k balanced       |     327.575 |         325.143 |             2.432 |         359.328 |              2.283 |
| Node 200k evidence-heavy |     322.402 |         320.599 |             1.803 |         454.748 |              8.570 |
| Bun 10k balanced         |      11.566 |          11.066 |             0.501 |          18.046 |              0.101 |

- Case wall **1,233.280 s**; candidate lifecycle sum **1,218.549 s**; runner overhead
  **14.732 s**. Rounding may affect displayed sums. The complete orchestration
  wrapper took **1,236.308 s**, including build/sealing/between-case file audits.
- Accounted CPU **1,490.468 s = 1,057.048 user + 433.421 system**. Success process
  CPU **847.578 s**; failed procfs CPU lower bound **642.890 s**. Runner and observer
  CPU excluded; multithreaded process CPU may exceed wall time.
- Worst sampled RSS **6.270 GiB**, Parquet 200k heavy; guard overshoot **276.055 MiB**.
  Arrow 200k heavy reached **6.033 GiB**. The external observer's maximum gap was
  **8.570 s**, distinct from the runner guard sampler whose raw sample cadence is
  not fully retained. A 100 ms target is not a guaranteed interval or exact peak.
- Successful 200k-heavy reference/typed-row/compact raw kernel high-water values:
  **4,536,680 / 4,527,520 / 5,605,036 Linux KiB**. Failed final `resourceUsage` is
  unavailable; sampled observer VmHWM remains separate, not substituted as exact.
- Host before/after-case MemAvailable **9.301–10.709 GiB**, SwapFree **32–248 KiB**.
  Raw load, pressure, vmstat, mount/device, cgroup and CPU-affinity snapshots are
  preserved. Admission is enforced per candidate; before/after snapshots alone
  do not describe the whole in-case host-memory trajectory.

Success CPU/kernel high-water end before final stdout/exit; failed CPU is sampled,
not exact. RSS includes live input, serialization, snapshots/oracles/harness and
worker threads. Heap/external/arrayBuffer/Wasm/RSS overlap and are never summed.
File sizes are neither RAM nor allocated Btrfs blocks. These observations do not
qualify candidate-only retained memory or total application/process-tree peaks.

## Verification, actual checks and open requirements

Report verification checks **310 tracked files**, **7,092 installed file/link
entries**, **399 receipt source/build comparisons (57 × 7)** and **33,264 receipt
dependency/extension comparisons (4,752 × 7)**. Resolved Node/Bun executable hashes,
policies/commands, raw fd3 arithmetic/null failures, observer PID chronology/CPU/RSS,
cleanup and canonical identities agree. Before/after runtime/source hashes match.
The separate Python verifier checks raw-derived arithmetic and file invariants.

Initial reporting failed only because its runtime-hash-map comparison treated
property insertion order as identity: Node/Bun traverse directories differently.
All 4,752 key/value pairs matched. The original sealed helper and failed report
outputs remain in evidence; `summarize-final.mjs` changes only that comparison to
sorted entries. No runtime, receipt or measurement changed and no cell was retried.
The initially supplied `summaries/verify-independent.py` path did not exist; the
original root-level verifier was found and copied, with the lookup failure recorded.

- **Before measurement:** root check, experiment build/typecheck, **43 Node passed**;
  **42 Bun passed, 1 existing V8-only skip**. Root fixture check: **3 manifests,
  0 errors, 18 unavailable external artifacts**. Parent's prior full 108 Node and
  61 root tests were not redundantly rerun. Final root check and diff check passed
  after documentation changes.
- **Preflight path limitation:** unchanged focused tests create/clean hardcoded
  `/data/tmp/opencode/co-*` fixture paths outside the two requested roots. This
  narrow path-isolation deviation is disclosed; campaign storage uses per-candidate
  receipt roots. No sibling checkout or historical evidence was edited.
- All successful cells match complete input/snapshot/fingerprint/summary/all 120
  counts, layout ribbon count and fanout against controls and prior same-case
  identities. Each performs two full independent selection-oracle comparisons.
- **Existing runner gap:** retained request-3 materialization is awaited/unwrapped
  after prepared disposal but neither saved nor oracle-compared; full layout
  geometry is not emitted. Focused file fixtures separately verify retained full
  results/geometry. Capacity-scale equality/geometry assertions cannot be
  retroactively established from these receipts. The required runner was unchanged.
- Original disk10k smoke measured `7cb2f7d` before this corrected loader. Buffer
  baseline used different formats/compression/source and a 120-second timeout.
  Compare outcomes and canonical identities only; no controlled speed ranking.
- **Still open:** five seeds, other Bun scales/profiles, full host/lifecycle and
  retained-memory coverage, browser disk implementation, native Safari, controlled
  process-tree/peak-memory qualification and independent-language interoperability.
- Main raw/capture availability differs from this isolated checkout. Historical
  locked canonical acquisition/approval and biological representative gates remain
  open. No new biological qualification or production adoption is claimed.

## Parent verification and integration

Parent independently verified and fast-forwarded documentation handoff
`1fd912a1873ef5a794b9f839f90fe9f065f7c447` into `feat/internal-alpha-integration`.
Measured HEAD remains `8e6f346`; the **32/3/0** result and all reported values stand.

The separate audit verified **1,012 sealed artifacts**, **1,013 checksum entries**,
**310 measured Git objects**, **7,092 isolated installed entries**, **399 receipt
source/build comparisons** and **33,264 dependency/extension comparisons**. It
reconstructed all 35 outcomes, fd3 phases and procfs CPU/RSS/chronology; checked all
nine report tables (68 rows), 35 phase-breakdown cells, 14 host snapshots and 11
preflight records/logs. Integrated parent files match all **57 source/build**,
**4,752 runtime/extension** and **7,092 installed file/link** entries.

All 32 successful candidate roots are empty. Parent rehashed and separately
reexecuted the reviewed raw-file helper on the **57 retained failure files**;
native IPC/LZ4 decoding and Parquet/ZSTD footer results exactly match the original
audit. The helper uses the matching parent installed graph and writes only parent
evidence; this is not a second independent parser. Successful file identities are
verified from receipts because disposal removed their files. No cell was rerun.

The initial parent helper's exact floating-point sum comparison differed by less
than 4e-15 seconds; applying its existing 1e-8-second arithmetic tolerance resolved
the audit-only failure. Original and corrected helpers/logs are preserved. The
capacity-scale retained-equality/geometry gaps and qualification limits above remain.

Integrated parent `npm run check` (format and typechecks), `git diff --check`,
campaign/report audits and raw-file recheck passed. Final documentation formatting
is checked separately; parent integration introduces no runtime changes.

Parent evidence:
`/data/tmp/opencode/synvista-co-a-disk-campaign-parent-review-2026-11-14-01`.
Primary records: `parent-verification.json`, `report-verification.json`,
`raw-file-recheck.json`, `integrated-identities.json` and `integration.json`.

Campaign final seal hashes, independently confirmed:

- `artifact-sha256.json`:
  `b77f9145241b3d109df5984cabe02eea8fdb6c201c1bab2918ef171e543aa52e`
- `SHA256SUMS`:
  `f1ffe4c573434b6004338578c5f24390b1a0522581a20209215748018adcd552`

## Evidence pins

Paths are relative to the external evidence root above. `summary.json` contains
all cells/resources/file inventories; `summary.md`, `resource-tables.md` and
`phase-breakdown.json` contain full per-candidate tables/phases. `SHA256SUMS` and
`artifact-sha256.json` seal scripts, logs, every receipt and retained failure file.
Their final hashes are returned after the documentation commit to avoid circular
report/manifest pins. Historical ledgers and receipt bytes retain their claims.

| Artifact                                             | SHA-256                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------ |
| `summary.json`                                       | `78ac3eb74978be73f13652a7cdcf88420dd0d43177c0c01867b8f08f33856243` |
| `summary.md`                                         | `9bedb45fe2b76e5cead3a88e0602977222fe56d2abcbc735e5d363f5b0a26b2a` |
| `phase-breakdown.json`                               | `b3fbcb50b6456acd23125bc99f3d2935203cc1056b353ccb43290dc97c51c313` |
| `verification.json`                                  | `b4e647a2fb4b9ff4015e9009bbf3741723297e35f4be81b5ae2e13ee17b7f25f` |
| `independent-verification.json`                      | `0b130cc1ea6b8b6dd4fe25382e877932eaa8f4f988636f00a97288d43b3eb47a` |
| `provenance-before-runs.json`                        | `35346967ba4d49c58ceb4bf430b6c3d333da4b4b60ec44dc27bac67cab4bd34f` |
| `resource-details.json`                              | `2a26358efef82514d653e6c1118d6fc9362f45428f973325c35b5a5b830245ba` |
| `raw-file-audit.json`                                | `e3e4c81c188b7e6dcfd762272faae61cba09074b4cc0daa1ed7921abcf79bc4b` |
| `01-node-10000-balanced/results/receipt.json`        | `deba887fd9d77b25690d948cfd936525fc0a23d5524849c874686f781c01283f` |
| `02-node-10000-evidence-heavy/results/receipt.json`  | `ca7f03107f2866a4ea7628208aecaad4b3e50641d81842508444149fecbf9796` |
| `03-node-100000-balanced/results/receipt.json`       | `efb14a5e8d7e9a25710e08563ff86e1c98a4b9ea0a556b005475f1691d6f4aa8` |
| `04-node-100000-evidence-heavy/results/receipt.json` | `f9409a8ccbcd0041f56f486ca5f55e2162979952371b494415241a2612e15aae` |
| `05-node-200000-balanced/results/receipt.json`       | `58dd41e7fddae6bcf1907e97c6118ce61cc1935c9f9830c2f591e48e7a6c437b` |
| `06-node-200000-evidence-heavy/results/receipt.json` | `dd76b568814ac986cdd26839d22a4e822127cf3b302bf9436a8f10a227b0d8e6` |
| `07-bun-10000-balanced/results/receipt.json`         | `5fe2b83795263c12a42fcce60b6f0c7f5cce817d7a9106a1509f55fc4107c894` |
