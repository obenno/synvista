# CO-C (#36): TypeScript versus Rust/Wasm in Chrome on Linux

**December 2, 2026.** On `balanced100k` with the `Interactive100` operation trace and all outputs held through release, `TS-row-optimized` completed the full core session in **1.87 s** versus **3.80 s** for Rust/Wasm, and the 100 interactions in **69 ms** versus **587 ms**. TypeScript was faster on startup, actions, and total session time in all ten pairs. Rust/Wasm had a slightly lower median for module initialization alone, with both directions observed. TypeScript also had lower sampled browser-tree RSS at the post-prepare checkpoint in all five memory pairs. This run gives no reason to migrate this workload to the current Rust/Wasm implementation for speed or footprint.

## Latency

Wall milliseconds. The first two columns are backend medians; paired columns use Rust minus TypeScript in each block. Percentages are medians of `(Rust / TS − 1) × 100`, not ratios of medians. Ranges are observed paired minima and maxima, not confidence intervals.

| Phase                                | TS median | Rust/Wasm median |      Paired Δ median (range) | Paired change |
| ------------------------------------ | --------: | ---------------: | ---------------------------: | ------------: |
| Cold candidate module / init         |     32.05 |            29.53 |         −5.08 (−24.85…16.66) |        −14.6% |
| Prepare (validation and fingerprint) |  1,756.34 |         3,153.49 |   1,360.43 (790.64…1,605.37) |        +77.1% |
| Setup after prepare                  |      6.07 |            25.79 |          19.52 (17.47…27.17) |       +317.1% |
| Startup through setup                |  1,795.61 |         3,200.60 |   1,372.12 (813.67…1,618.11) |        +76.1% |
| 100 completed interactions           |     69.33 |           586.77 |       512.65 (480.46…542.08) |       +746.3% |
| Prepared handle and registry release |      0.07 |            24.24 |          24.17 (21.80…25.13) |             — |
| Full session                         |  1,867.23 |         3,802.32 | 1,901.43 (1,357.09…2,142.22) |        +99.9% |

- **Host and schedule.** Headless Google Chrome `156.0.8078.47` on Ubuntu `26.04.1 LTS`, Linux `7.0.0-44-generic`, x86-64, AMD Ryzen AI Max+ 395, 32 logical CPUs. The harness checked the live Chrome executable, ran both orders for each of seeds 11, 23, 37, 51, and 71, and closed each process before starting the next. Each lane had a fresh Chrome profile, local HTTP with `Cache-Control: no-store`, and the same browser flags. The host was shared; one-minute load was 8.90 before and 2.28 after. No browser overlap, replacements, or excluded blocks.
- **Workload and boundary.** Per seed: 100,000 canonical features (50,000 per role), 50,000 anchor pairs, 100,000 observations, 1,000 blocks, and 60,000 memberships. The deterministic full-schema input serializes to about 47.93 MB, but the core receives a canonical JavaScript object. Setup includes registering the prepared revision, summarizing it, selecting the first block, and generating layout at both viewports. The repository trace is 40 counts, 25 bounded inspections (create/inspect/dispose), 20 block selections, 10 full region selections, and 5 dual-viewport layouts. There is one pass through the trace, with no warmup run. Timers start at candidate import (including Wasm fetch, compile, and instantiation), then cover prepare, setup, all returned values, and release. Browser launch, harness page load, input/request generation, and verification are excluded. Layout produces geometry; no DOM rendering or paint is timed.
- **Same useful work.** Both lanes held the actual measured public DTOs through release, then checked all 103 results against independent input-side oracles, including 12 geometry DTOs using the existing pixel and shared-scale tolerances. Exact output digests agreed within every pair. Canonical fingerprints and invalidated handles were checked after timing. Holding all DTOs is a symmetric verification choice that can affect GC compared with a consumer that drops results each action; release measures logical disposal, not OS memory reclamation.

The smaller Rust/Wasm module-init median was outweighed by preparation. The warmed-in-use portion also costs more for Rust/Wasm, so the measured interactions do not pay back its startup cost. These are whole-implementation costs including bridge conversion and public-result reconstruction. The run does not isolate language effects or establish how much of the gap comes from the bridge, index procedures, or allocation.

## Browser process-tree RSS

MiB, medians across five separate fresh pairs (one per seed, both orders represented). Samples sum `VmRSS` for the Chrome PID and its visible descendants; the driver and server are outside that tree.

| Checkpoint                            |     TS | Rust/Wasm | Paired Δ median |
| ------------------------------------- | -----: | --------: | --------------: |
| Module ready; no input                |  965.6 |     971.2 |            +4.8 |
| Canonical caller input ready          | 1041.2 |    1044.6 |            +2.8 |
| Prepared; caller input dropped        | 1173.4 |    1471.3 |          +297.7 |
| Largest sampled sum in prepare window | 1173.5 |    1471.3 |          +297.7 |
| Prepared handle released              | 1173.4 |    1471.2 |          +297.5 |

The page waited 250 ms before each settled module, prepared, and released scan. During the prepared checkpoint there was one prepared handle, no selection or action DTOs, and the caller's strong reference to the input had been cleared. The release checkpoint followed logical disposal; GC was never forced. The prepare-window maximum includes the input-ready and prepared-settled scans and the intervening nominal 100 ms samplings (largest observed start gap 119.6 ms; longest scan 19.3 ms). Shared pages may count more than once, and sequential `/proc` reads can miss transient or detached processes and peaks between scans. These are observed browser footprints, not retained core allocations or exact peaks. Similar samples before and after disposal cannot establish a leak.

## Recompute or rerun

- **Audit from Git.** The pre-timing [plan](evidence/chrome-brief-2026-12-02/plan.json), [raw lanes](evidence/chrome-brief-2026-12-02/runs.jsonl), and [completion record](evidence/chrome-brief-2026-12-02/complete.json) are about 135 KiB total. Each row binds the plan, input, executed order, browser profile, and requested assets. Readback checks both file hashes, the fixed operation schedule, phase boundaries, serial order, freshness, asset paths, and completion. Latency pairs must have matching exact receipts and a well-formed geometry receipt per lane. The geometry receipts record the browser's tolerance-based verification; their digests need not match. Python readback independently reproduced the medians and paired ranges from the raw rows.
- **Rerun on the qualified host.** The recorded plan binds measurement source `69402c8`, integration `bb777cf`, and the [ADR 0006 design](../../docs/adr/0006-select-row-optimized-core-storage-for-v1.md): frozen TS from `ce43993` and replacement Rust/Wasm from `b4fc471`. Use the reviewed runner from this clean checkout with root-installed Playwright `1.65.0`, the exact [#35 replay receipt](CHROME-QUALIFICATION.md#exact-36-inputs), and the frozen tarball/lock pairs. The runner pins `bb777cf`, records the current checkout as the new run's source, installs the packages offline, and checks the installed and served files. The 120-second lane watchdog covers setup and evaluation; disposal diagnostics are checked outside the timing and RSS boundaries. Use the recorded Chrome executable and a new destination with an existing parent, outside the checkout or at a Git-ignored path.

```sh
# Audit the recorded run; only Node and the checked-in files are needed.
node experiments/rust-wasm-core/scripts/chrome-brief-readback.mjs \
  experiments/rust-wasm-core/evidence/chrome-brief-2026-12-02

# Run a new comparison with the reviewed launcher and the same local #35 handoff.
E=/home/xzx/.cache/synvista-brief-33.ree5Cw/evidence
TMPDIR=/dev/shm node experiments/rust-wasm-core/scripts/chrome-brief.mjs \
  "$E/co35/handoff-replay/qualification.json" \
  908378ee4c98dcd08c9445265b2e995f03da98b1afe76d15185596ee8932ba3e \
  "$E/co36/chrome-brief-repeat"
```

Original validation: five harness regressions, a separate `balanced200` Chrome smoke, four generator/observer tests, and all 61 root tests passed. The review added fail-closed readback and disposal regressions and checked the revised launcher with a separate `balanced200` smoke. Root `check`, `build`, `pack:check`, and `fixtures:check` passed (`fixtures:check`: 3 manifests, 0 errors, 18 external artifacts unavailable in this worktree). Commands used `TMPDIR=/dev/shm`. The brief covers one synthetic workload and one host; it does not establish results for other browsers, production rendering, larger datasets, or the historical full-matrix campaign.
