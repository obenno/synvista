# CO-A capacity resources — 4 GiB rerun, November 14, 2026

**29/35 attempts passed, 6 failed, 0 skipped.** The original 2 GiB campaign passed
23/35. Six previously failing cells now pass; no prior pass regressed. CO-A remains
incomplete; CO-D #38 owns storage selection.

## Execution identity and scope

- Measured commit: `6aa7f4251a187d1ed1dcc1921d0521bde43a8543`; reviewed implementation:
  `4e606020da4515fed9793929687cbc7b36184f94`.
- Runner SHA-256:
  `7155829d7610edc53f3d6e1aae1c4f4557ffac00968f9cee51f868ae9e8fd5e4`.
- Node 24.19.0 / Bun 1.4.0, Linux, AMD RYZEN AI MAX+ 395, 32 logical CPUs.
- One successful experiment build, then six Node cases and one Bun control; five
  candidates per case, seed 11, strictly sequential, one attempt each.
- RSS guard 4 GiB, host reserve 3 GiB, admission at least 7 GiB available memory,
  100 ms target sampling, 120 seconds per candidate. Node retains
  `--max-old-space-size=3072`. DuckDB retains its 512MB buffer-manager limit, one
  compute thread, disabled spill and 30-second command watchdog.
- Full capacity correctness workload: generation/JSON/hash, preparation/summary,
  120 count queries, two independent region-oracle scans, layout, full snapshot
  identity, pinned selection retention and disposal. Each revision stays within
  the 200,000-total-feature cap.

## Sampled peak RSS and outcomes

Values are GiB. An unmarked value passed. **TIME** = capacity timeout;
**RSS** = RSS guard; **OOM** = explicit V8 heap exhaustion, terminated by SIGABRT.

| Runtime / features / profile | Reference rows | Combined typed rows | Typed compact |      Arrow | Parquet/DuckDB |
| ---------------------------- | -------------: | ------------------: | ------------: | ---------: | -------------: |
| Node 10k balanced            |          0.175 |               0.175 |         0.205 |      0.281 |          0.666 |
| Node 10k evidence-heavy      |          0.369 |               0.373 |         0.477 |      0.566 |          1.068 |
| Node 100k balanced           |          0.711 |               0.732 |         0.997 |      1.048 |          1.688 |
| Node 100k evidence-heavy     |          2.380 |               2.195 |         3.057 | 2.959 TIME |      4.229 RSS |
| Node 200k balanced           |          1.238 |               1.183 |         1.959 | 1.591 TIME |          2.311 |
| Node 200k evidence-heavy     |          3.722 |               3.650 |     3.305 OOM |  4.025 RSS |      3.722 OOM |
| Bun 10k balanced             |          0.190 |               0.201 |         0.248 |      0.339 |          0.628 |

Columns correspond to `TS-reference`, `TS-row-optimized`, `TS-store-optimized`,
`TS-arrow`, and `TS-parquet-db`.

## CPU, wall time and host resources

| Runtime / features / profile     | Whole-case wall seconds | Accounted candidate CPU seconds |
| -------------------------------- | ----------------------: | ------------------------------: |
| Node 10k balanced                |                   6.836 |                           9.778 |
| Node 10k evidence-heavy          |                  17.684 |                          22.359 |
| Node 100k balanced               |                  88.687 |                          97.070 |
| Node 100k evidence-heavy         |                 198.470 |                         216.014 |
| Node 200k balanced               |                 175.498 |                         191.240 |
| Node 200k evidence-heavy         |                 178.120 |                         234.651 |
| Bun 10k balanced                 |                   7.496 |                          13.041 |
| **Total, from unrounded values** |             **672.791** |                     **784.154** |

- Wall total: **11m 12.791s**, covering the seven cases, excluding the build and
  between-case reporting. Each case includes all five attempts and runner overhead.
- CPU total: **559.838 user + 224.316 system seconds**. Successful cells report
  cumulative process/thread CPU through their end measurement. Failed cells use
  last-observed `/proc` CPU ticks; their contribution is a lower bound. Runner,
  external observer and post-measurement work are excluded.
- Parquet 100k evidence-heavy reached **4.229 GiB**, overshooting the guard by
  **234.1 MiB**. Arrow 200k evidence-heavy reached **4.025 GiB**, overshooting by
  **25.6 MiB**. The sampled guard is not an instantaneous hard limit.
- Successful 200k evidence-heavy reference/combined typed rows recorded kernel
  high-water RSS of **3.988/3.935 GiB**, versus sampled peaks of **3.722/3.650 GiB**.
  End heapUsed was **2303.3/2160.4 MiB**, end RSS **2.662/2.617 GiB**. These end
  measurements precede final stdout/exit and are not post-GC retained-memory figures.
- Both 200k evidence-heavy compact/Parquet failures explicitly report
  `JavaScript heap out of memory`. Their raw receipt `error: null` is preserved;
  stderr supplies the derived OOM classification under the unchanged Node old-space
  setting. Failed end-heap/resourceUsage counters are unavailable.
- Host MemAvailable snapshots ranged **13.188–14.752 GiB**; SwapFree **8–216 KiB**.
  The external observer's maximum sampling gap was **2.979 seconds** despite its
  100 ms target. This does not measure the separate guard sampler's cadence.
- Arrow's two timeout cells accumulated at least **66.390/91.270 system CPU
  seconds**, respectively. The cause of that consumption remains undiagnosed.

## Changes from the 2 GiB campaign

New passes: reference/combined typed rows/typed compact at Node 100k evidence-heavy;
reference/combined typed rows at Node 200k evidence-heavy; Parquet at Node 200k
balanced. All six previously hit the RSS guard.

Arrow 100k evidence-heavy progressed from RSS failure to timeout; Arrow 200k
balanced still timed out. Arrow 200k evidence-heavy and Parquet 100k evidence-heavy
still hit the RSS guard. Compact/Parquet 200k evidence-heavy progressed from RSS
failure to explicit heap OOM. No old/new timing ranking is inferred.

## Measurement and qualification limits

RSS includes the candidate process, DuckDB worker threads, harness, live input,
serialization, snapshots and oracle resources. It is a sampled lower bound on
full-process peak memory, not isolated candidate retained memory. Heap, external,
arrayBuffers, Wasm capacity and worker/process RSS overlap and are never summed;
Arrow/Parquet delivery bytes are not RAM. Per-candidate observation intervals are
lower bounds, not exact runtimes.

This is one seed on a nonexclusive host with uncontrolled caches and nearly full
swap. The six failures, remaining five-seed/host capacity coverage, native Safari,
controlled retained/peak-memory instrumentation and missing historical/canonical
acquisition evidence keep qualification open. Earlier installed-host smoke evidence
does not establish browser capacity for these workloads.

## Evidence and independent verification

External artifact root:

```text
/data/tmp/opencode/synvista-co-a-rss4g-rerun-2026-11-14-01
```

`summary.json` contains per-cell CPU, end heaps, kernel high-water, input/snapshot
identities and delivery inventories. Each numbered case contains the original
receipt, candidate JSON/stdout/stderr, exact commands, procfs observations and host
snapshots. `verification.json` and `provenance-before-runs.json` record source,
executable, dependency, policy and prior-campaign identities.

The parent independently verified all **271 manifest checksums**, all **343
receipt-to-current-file hash comparisons**, seven new and seven historical receipt
identities, 106 tracked experiment files, executable/dependency/extension hashes,
commands/policies, success identities and resource-summary arithmetic. Raw observer
JSONL reproduces failed CPU accounting, observation intervals and sampling gaps.
Historical measured-file differences are confined to the runner's guard change.

SHA-256 pins, relative to the external root:

```text
summary.json                    74e551ab30ab69bb8ba7b79f88f7307ac470e141b51337e5d63fa9f59bedd197
summary.md                      4d371b5b7bb6b34cf211577d37025ad28c5e82635221817f2c2d75d2bcfefd56
verification.json               bc43705203d49fac5223d3db51a6b8ad07b139718623fcba7dc35d84a20b147b
provenance-before-runs.json      e62dc58c1cb1ef7009ba8c16e3933ce3398165769e3eb43a478bac5e2e35bdaf
SHA256SUMS                      c6b06bb2e396131892dfd3708347ef0c54d2c7b614d3ef180f705234ce2e494f

01-node-10000-balanced/results/receipt.json
ad7d6e99a816efba62933216fea64a3605abc7e59d34a17bd369c017153cde5d
02-node-10000-evidence-heavy/results/receipt.json
cacf032a67e011d224676e8becf16187840a49ecaa22ff1bdd95474c258149c9
03-node-100000-balanced/results/receipt.json
3f0e41e9294f15d9c9fbd0d53374febce646a68bd558a03ff48a79b9af6fcef8
04-node-100000-evidence-heavy/results/receipt.json
8d1492eb5c0ae0738599cb919b8a5c380df0a45d790a3fc9604f1e33ba595f06
05-node-200000-balanced/results/receipt.json
d12268ff63056932a1fcbe1b2946a5152bb22de7843c43b3265154da58094a1f
06-node-200000-evidence-heavy/results/receipt.json
3b4f7b3070539c6b31bfcb390bdd1a1a269386c77b38addee6a61025dadcba8e
07-bun-10000-balanced/results/receipt.json
dcc987da34f7d80c6a685b1750373096e007d110abbfcc2c0d561e65d0996062
```

`qualification-amended.json` retains the original 2 GiB evidence and
`handoffReady: false`. This report supplements that history with the new scoped
capacity receipts. Subsequent documentation edits are separate from measured code.
