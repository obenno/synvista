# CO-A capacity resources and processing time — 6 GiB, November 14, 2026

**31/35 passed, 4 failed, 0 skipped.** The 4 GiB campaign passed 29/35; new passes
are Node 100k evidence-heavy Parquet and Node 200k evidence-heavy typed compact.
No previous pass regressed. The remaining failures are two timeouts and two RSS
guard exits; this campaign had no heap aborts. CO-A remains incomplete and CO-D
#38 retains storage selection.

## Clean execution and measured identity

Measured and integrated implementation:
`e5111b5d6bb3112efe5d72660feb3b5651ccfdc3`, based on
`3d3b4af4e0a91ce309946662232a1429804956c8`.

A fresh subagent used the detached worktree
`/data/tmp/opencode/synvista-co-a-rss6g-clean-2026-11-14-01`, independent offline
locked root/experiment installs and a fresh logged build. Tracked status was clean
before/after the seven measured cases. Five candidates ran sequentially in fresh
processes per case, seed 11, one attempt each, with no retries. Node 24.19.0 and
Bun 1.4.0 ran on Linux. The machine remained shared; no CPU affinity, dedicated CPU
or new cgroup isolation was applied.

Policy: **6 GiB sampled RSS**, **5120 MiB Node old-space**, 3 GiB host reserve,
admission at least 9 GiB available, 100 ms target sampling, 120-second candidate
timeout. Bun receives no V8 old-space override. RSS and old-space are distinct;
their 1 GiB nominal difference is not guaranteed headroom. DuckDB remains at
512MB/one compute thread/no spill/30-second command watchdog. The 200,000-total-
feature cap per revision and all canonical/oracle checks remain in force.

## Sampled peak RSS — GiB

Unmarked values passed. **TIME** = 120-second timeout; **RSS** = sampled guard
exceeded. Candidate columns correspond to `TS-reference`, `TS-row-optimized`,
`TS-store-optimized`, `TS-arrow` and `TS-parquet-db`.

| Workload                 | Reference | Typed rows | Compact |      Arrow | Parquet/DB |
| ------------------------ | --------: | ---------: | ------: | ---------: | ---------: |
| Node 10k balanced        |     0.175 |      0.176 |   0.212 |      0.295 |      0.651 |
| Node 10k evidence-heavy  |     0.346 |      0.333 |   0.473 |      0.532 |      1.044 |
| Node 100k balanced       |     0.690 |      0.695 |   1.013 |      1.014 |      1.766 |
| Node 100k evidence-heavy |     2.374 |      2.266 |   3.059 | 3.399 TIME |      4.358 |
| Node 200k balanced       |     1.199 |      1.206 |   1.947 | 1.585 TIME |      2.377 |
| Node 200k evidence-heavy |     4.109 |      4.496 |   5.243 |  6.003 RSS |  6.013 RSS |
| Bun 10k balanced         |     0.181 |      0.205 |   0.250 |      0.265 |      0.627 |

## Per-implementation elapsed time — seconds

Parent monotonic wall time runs from immediately before process spawn through
`close`. It includes startup/imports, input generation, actual API processing,
independent checks, final output/exit and pipe closure. Failed attempts retain
their measured duration; these are not sampled observation intervals.

| Workload                 | Reference | Typed rows | Compact |        Arrow | Parquet/DB |
| ------------------------ | --------: | ---------: | ------: | -----------: | ---------: |
| Node 10k balanced        |     0.579 |      0.570 |   0.640 |        1.428 |      3.251 |
| Node 10k evidence-heavy  |     2.010 |      1.720 |   2.201 |        6.083 |      5.435 |
| Node 100k balanced       |     4.986 |      4.335 |   5.414 |       62.462 |     12.809 |
| Node 100k evidence-heavy |    18.848 |     16.480 |  21.591 | 120.272 TIME |     43.768 |
| Node 200k balanced       |    10.089 |      8.777 |  11.471 | 120.105 TIME |     25.241 |
| Node 200k evidence-heavy |    38.741 |     35.496 |  45.847 |   56.353 RSS | 33.663 RSS |
| Bun 10k balanced         |     0.570 |      0.594 |   0.697 |        1.495 |      4.068 |

## Completed API processing time — seconds

Sum of disjoint awaited API phases: preparation, summary, 120 count queries, two
full selections, layout, snapshot export, allocation inventory, pinned selection,
prepared disposal, retained materialization and selection disposal. It excludes
input/request generation, serialization/hash, oracle checks and fanout overhead;
tiny start-telemetry writes and unwrap are included. A dash means the full
processing workload did not complete, never zero processing cost.

| Workload                 | Reference | Typed rows | Compact |  Arrow | Parquet/DB |
| ------------------------ | --------: | ---------: | ------: | -----: | ---------: |
| Node 10k balanced        |     0.441 |      0.416 |   0.491 |  1.282 |      3.097 |
| Node 10k evidence-heavy  |     1.670 |      1.398 |   1.845 |  5.750 |      5.091 |
| Node 100k balanced       |     4.272 |      3.631 |   4.693 | 61.663 |     12.029 |
| Node 100k evidence-heavy |    16.262 |     13.951 |  18.898 |      — |     41.185 |
| Node 200k balanced       |     8.661 |      7.403 |  10.078 |      — |     23.818 |
| Node 200k evidence-heavy |    33.244 |     29.369 |  40.249 |      — |          — |
| Bun 10k balanced         |     0.446 |      0.480 |   0.587 |  1.374 |      3.931 |

External `phase-breakdown.json` and `summary.md` preserve all 21 named phases per
successful attempt, separate oracle/overhead sums, worker-body totals and
unattributed gaps. Worker-body time excludes static imports and final resource
measurement/output. All timed API calls await completion; small extra await and
telemetry costs may affect scheduling or GC.

## Failure attribution

Raw fd 3 progress survives worker termination independently of stdout. Completed
phase sums are partial on failure, while completed processing/worker-body totals
stay null. Interrupted lower bounds use parent phase-start reception through the
last positive-RSS live sample, excluding delivery delay and the unsampled tail.

| Failed attempt                     | Reason | Completed API seconds, partial | Interrupted phase      | Elapsed lower bound, seconds |
| ---------------------------------- | ------ | -----------------------------: | ---------------------- | ---------------------------: |
| Arrow / Node 100k evidence-heavy   | TIME   |                         82.007 | Pinned materialization |                       35.556 |
| Arrow / Node 200k balanced         | TIME   |                          0.000 | Preparation            |                      119.304 |
| Arrow / Node 200k evidence-heavy   | RSS    |                          0.000 | Preparation            |                       53.597 |
| Parquet / Node 200k evidence-heavy | RSS    |                          0.000 | Preparation            |                       30.802 |

Arrow 100k evidence-heavy completed preparation in **77.267 s** before eventually
timing out in retained materialization. Arrow 100k balanced completed preparation
in **49.032 s** and retained materialization in **11.363 s**. The other three
failures interrupted preparation. These observations identify the measured phase;
they do not establish the cause or an intrinsic implementation limit.

## Aggregate resources and interpretation

- Seven-case wall: **729.461 s (12m 9.461s)**. Sum of 35 candidate lifecycles:
  **728.088 s**. Case wall additionally includes runner/preflight/receipt overhead.
- Accounted CPU: **850.442 s** (**615.221 user + 235.221 system**). Success uses
  process/thread CPU through the final resource measurement; failed CPU uses
  external procfs samples and is a lower bound. Runner/observer CPU is excluded.
- Maximum sampled RSS: **6.013 GiB**, Parquet 200k evidence-heavy, exceeding the
  sampled guard by **13.395 MiB**. Arrow exceeded it by **3.387 MiB**.
- Successful 200k-heavy reference/typed-row/compact kernel high-water values were
  **4,566,136 / 4,891,544 / 5,493,032 Linux KiB**. Compact end heapUsed was about
  **2430 MiB** and end RSS **3.342 GiB**; these precede final output/exit and are
  not post-GC retained-memory estimates.
- Host MemAvailable snapshots: **10.086–11.971 GiB**; SwapFree **128–232 KiB**.
  External observer maximum sampling gap: **6.848 s**, distinct from guard sampling.
- RSS includes input, harness, snapshots, oracles and DuckDB threads. Memory
  counters overlap and are not summed. Delivery-file bytes are not RAM.

Both memory budgets and instrumentation changed from the 4 GiB campaign. Compare
outcomes only: 100k-heavy Parquet changed RSS failure to pass; 200k-heavy compact
changed heap abort to pass; 200k-heavy Parquet changed heap abort to RSS failure.
One seed, shared-host scheduling, uncontrolled caches and nearly full swap prevent
controlled speed rankings or a storage winner. Remaining seed/host coverage,
native Safari, controlled retained/peak memory and historical/canonical acquisition
gates stay open.

## Evidence and validation

External artifact root:

```text
/data/tmp/opencode/synvista-co-a-rss6g-rerun-2026-11-14-01
```

The parent independently verified **293 sealed artifacts**, **357 receipt artifact
comparisons**, **299 tracked files**, **5,731 installed file/link entries**, seven
new/prior receipt pairs, runtime/dependency/extension hashes and exact policies and
commands. Raw progress records reproduce every completed phase, category sum,
null failed total and interrupted bound. Raw procfs observations reproduce failed
CPU and sampling gaps; summary arithmetic and successful input/snapshot identities
match the receipts. Integrated source/build hashes match the measured worktree.

Before measurement: root check, experiment build/typecheck, 30 targeted tests and
Bun parent/worker telemetry smoke passed. Parent integration repeated experiment
build/typecheck and the 30 targeted tests successfully. Root `npm run check` and
`git diff --check` passed after the result documentation was added.

SHA-256 pins relative to the external root:

```text
summary.json
03bc09d1b293c4cbeb63920ea2b5b88cc8bda6d7e88c2fe52a0069059ac30585
summary.md
46e8004d65620ee5351c8a11e32efd2c59080126da4373115336774dab2d4814
phase-breakdown.json
39c217244f04afa2a66b7479f00b9aba31478744222bd4c6da0b87fce6b2b005
verification.json
e17a74b70c024eeb6cbc9681cdd1d5973e752d1f6c67c870f541d3d4db06cf9b
provenance-before-runs.json
e0d294aa99b7dde70b7d0cd2abe43df7c6079195900cef0cf9bd849fc39c8a05
SHA256SUMS
a458586bf1b37230e7fe81c9d1b1ace975ae1485a6931430f3203b6b86c69f47

01-node-10000-balanced/results/receipt.json
df88aa3f58e5785bc707407b35815053b40a60df72a0d12fb61b50c9cde06193
02-node-10000-evidence-heavy/results/receipt.json
f7fb377093154b2645493c73ce4eb9fee24057c6bbbac4556be4601e633942ae
03-node-100000-balanced/results/receipt.json
e4a23bb85ab46eb978d20bfa323ec181038557ce871c2bc7e3d0248a764a55cd
04-node-100000-evidence-heavy/results/receipt.json
5bb402d8485d964d5fc459ebcd997bfa97d7e9e904c054eb86ff6c8eca137ad2
05-node-200000-balanced/results/receipt.json
96f2cf8cc6986447e17d216a467d50a793769a6425b7d607a14399e384c48533
06-node-200000-evidence-heavy/results/receipt.json
80932f6e7683ed358e784c197451a442306cdffcdbe8c44dee7ce0638cd1ba62
07-bun-10000-balanced/results/receipt.json
28070cfd3b4df9d48b5598736959ea4d53813a0d81dbb8a62ce2456c23f8b67a
```

Historical 2 GiB/4 GiB receipts retain their original bytes and claims.
`qualification-amended.json` still records `handoffReady: false`. This report adds
scoped evidence; result documentation is separate from measured implementation.
