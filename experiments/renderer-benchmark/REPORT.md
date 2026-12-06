# SynVista T08 (S4) Renderer Benchmark Report

## 1. Executive Status & Recommendation

- **Decision Status**: `BLOCKED_ENVIRONMENT`
- **Recommended Candidate**: **None (no candidate qualifies yet)**
- **Governance & Scope**: **T09 owns production backend acceptance.** This T08 report is an independent readback audit over sealed evidence; **no targets were silently relaxed**, and diagnostic/software runs never confer S4 baseline qualification.
- **Integrity Verified**: `true` (mode: `full`, audited: `2026-12-06T14:13:57.368Z`)
- **Hardware Baseline Eligible**: `false`
- **Frozen Plan SHA-256**: `bf4e43a99aeac2c6386b07b40f5b275f3b6c415b77565aa2e08a8da1b51bb15e`
- **S4 Budgets (p95 + uncertainty)**: First Display <= 1000 ms (30 fresh-instance runs) | Hover <= 50 ms (5 runs × 200) | Pointer/Keyboard/API Select <= 100 ms (5 runs × 100) | Cleanup 100 cycles

### Active Environment / Calibration Blockers

- `calibration-failed-or-missing:firefox:calibration-uncertainty-exceeds-20ms:20.968`

## 2. Frozen Environment & Protocol Manifest

### Host & Toolchain

| Field                     | Value                                                                                                                                                                       |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OS / Release              | Ubuntu 26.04.1 LTS (`linux`)                                                                                                                                                |
| Kernel                    | `7.0.0-44-generic`                                                                                                                                                          |
| CPU / Cores               | AMD RYZEN AI MAX+ 395 w/ Radeon 8060S (32 logical cores)                                                                                                                    |
| Memory (RAM)              | 89.7 GiB                                                                                                                                                                    |
| GPU Device                | c6:00.0 Display controller [0380]: Advanced Micro Devices, Inc. [AMD/ATI] Strix Halo [Radeon Graphics / Radeon 8050S Graphics / Radeon 8060S Graphics] [1002:1586] (rev c1) |
| GPU Driver / Mesa         | mesa 26.0.8-1ubuntu0.3                                                                                                                                                      |
| Display / Refresh / DPR   | 1920x1200 (Mutter virtual-monitor Meta-0) / 60 Hz / DPR 2                                                                                                                   |
| Virtual Monitor           | `true` (headless Mutter virtual-monitor)                                                                                                                                    |
| Power Mode                | `balanced`                                                                                                                                                                  |
| Node / Git Commit         | `v24.19.0` / `2adad57bbeeef6daace1f711a783dfe45c8d79ff`                                                                                                                     |
| Library Versions          | `@synvista/core@0.0.0`, `zrender@6.1.0`, `pixi.js@8.23.0`                                                                                                                   |
| Lockfile SHA-256          | `0591065f6ead6836af4bb79ebd01626d2d291d25ccec8e7cc96c3688478168ac`                                                                                                          |
| Workload Catalog SHA-256  | `3aa67655f292ad5a35aa30bc1c5cf451c9da37cb72714bc9eb199617cd7dca59`                                                                                                          |
| Core `prepare.js` SHA-256 | `4dc7652cf86c9a8819793b1bb9bcb24b8bb7b915658d3ee5e6923d8c37a78ccb`                                                                                                          |

### Browser Inventory

| Browser   | Channel          | Version                                         | Binary Path                                     | Launch Args                                                          | HW Accel Verified | Blocked Reasons |
| --------- | ---------------- | ----------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------- | ----------------- | --------------- |
| `chrome`  | `native-chrome`  | `Chrome/156.0.8078.47`                          | `/opt/google/chrome/google-chrome`              | `--no-first-run --no-default-browser-check --ozone-platform=wayland` | `true`            | none            |
| `firefox` | `native-firefox` | `161.0 (buildID=20261124132728, snap-rev=9269)` | `/snap/firefox/current/usr/lib/firefox/firefox` | `(default)`                                                          | `true`            | none            |

### Active Backend & Hardware Acceleration Status

| Browser   | Candidate               | Requested Backend       | Active Backend          | Supported | HW Accelerated | WebGL Renderer / Unsupported Reason                                         |
| --------- | ----------------------- | ----------------------- | ----------------------- | --------- | -------------- | --------------------------------------------------------------------------- |
| `chrome`  | `canvas2d`              | `canvas2d`              | `canvas2d`              | `true`    | `n/a`          | n/a                                                                         |
| `chrome`  | `zrender-canvas`        | `zrender-canvas`        | `zrender-canvas`        | `true`    | `n/a`          | n/a                                                                         |
| `chrome`  | `pixi-webgl`            | `pixi-webgl`            | `pixi-webgl`            | `true`    | `true`         | ANGLE (AMD, Radeon 8060S Graphics (radeonsi strix_halo ACO), OpenGL ES 3.2) |
| `chrome`  | `pixi-webgl-corrective` | `pixi-webgl-corrective` | `pixi-webgl-corrective` | `true`    | `true`         | ANGLE (AMD, Radeon 8060S Graphics (radeonsi strix_halo ACO), OpenGL ES 3.2) |
| `chrome`  | `pixi-webgpu`           | `pixi-webgpu`           | `canvas2d`              | `false`   | `n/a`          | navigator.gpu.requestAdapter() returned null                                |
| `firefox` | `canvas2d`              | `canvas2d`              | `canvas2d`              | `true`    | `n/a`          | n/a                                                                         |
| `firefox` | `zrender-canvas`        | `zrender-canvas`        | `zrender-canvas`        | `true`    | `n/a`          | n/a                                                                         |
| `firefox` | `pixi-webgl`            | `pixi-webgl`            | `pixi-webgl`            | `true`    | `true`         | Radeon R9 200 Series, or similar                                            |
| `firefox` | `pixi-webgl-corrective` | `pixi-webgl-corrective` | `pixi-webgl-corrective` | `true`    | `true`         | Radeon R9 200 Series, or similar                                            |
| `firefox` | `pixi-webgpu`           | `pixi-webgpu`           | `canvas2d`              | `false`   | `n/a`          | navigator.gpu is unavailable without experimental flags                     |

### Verified `complete.json` SHA-256 Inventory

| Evidence File                                 | Verified SHA-256                                                   |
| --------------------------------------------- | ------------------------------------------------------------------ |
| `plan.json`                                   | `bf4e43a99aeac2c6386b07b40f5b275f3b6c415b77565aa2e08a8da1b51bb15e` |
| `runs.jsonl`                                  | `f571aa6998b9c92ac3abc30841e360e93d0a002da5e5dd28fc69b7210021cf0a` |
| `correctness.json`                            | `9a67a779e9f134b0f9ab9821ae8b0015eddf9e4aa78c47502517e2bbc8075cce` |
| `calibration.json`                            | `4acb9385018cb1a4fe2712db602f43ff803ffbc8ad786b7eacb2e38447dfc78b` |
| `bundle-import.json`                          | `40ab5866778a16b957e792bf2883d7c0d4ac60451438240279bff3db5e0ec062` |
| `cleanup.json`                                | `bcf1d5997e4a19dcbc28b614b17ac943c6b72af659126f6abaf59f7870db5460` |
| `exploratory.json`                            | `2eaeb5be801213a902756dd72907177ccb884af692369b3ddf30eaa29ac4704d` |
| `calibration/chrome-delay-0-sample-0.json`    | `3e804b43dde8c41d29daa48cd074c03e88e088dc413f79a344a081af3fbb750b` |
| `calibration/chrome-delay-0-sample-1.json`    | `05c229a9ea7f55b441cc0d59da86f2fcfd03bd827c95d8fdabed7cfbdc4d145c` |
| `calibration/chrome-delay-0-sample-2.json`    | `3aba5849e08d7291f1c49691596c4c5c1fac3736dbac1fdfbdaf2ca8b3237ebf` |
| `calibration/chrome-delay-0-sample-3.json`    | `2f466ff63b5c94d1a62aa1f45ceda010528407f6754d1c7679f317fdca392d59` |
| `calibration/chrome-delay-0-sample-4.json`    | `d19a6128bc072741315de8abd568351657dbe05729c631df84016095b3f481ab` |
| `calibration/chrome-delay-100-sample-0.json`  | `3a9dc0ed8cf7206cb1c0578258ea05bb321e6e9ff0eee5b9b9fc665ca352498b` |
| `calibration/chrome-delay-100-sample-1.json`  | `6a9d09d7bf59e6c6bbecaa73df75aa291f7918d89a510394f26116974bc3a0f5` |
| `calibration/chrome-delay-100-sample-2.json`  | `696b494865776444e1a62fdabdc701d6be29fb13947047f8a41fc2d8f700f70d` |
| `calibration/chrome-delay-100-sample-3.json`  | `7bea7598cf2bf916448b067141b392b1fd2e4df9665304876ba870c0bb60b6d6` |
| `calibration/chrome-delay-100-sample-4.json`  | `9eb6456347c9215592e003e8684785fce02d18c34641c25ce20cd48a3438f17b` |
| `calibration/chrome-delay-50-sample-0.json`   | `f5eeff21b912584a5f6622b159af0d3be92b87a50783a0142e7948b90775e734` |
| `calibration/chrome-delay-50-sample-1.json`   | `9b7136cc3317fe15482f2ecbbc0720022b12030bd4975625e2183b3743b40849` |
| `calibration/chrome-delay-50-sample-2.json`   | `46dfd66c22d500693aab9f68a35f1dbffc000a69854ff3da2230b42b03c4927c` |
| `calibration/chrome-delay-50-sample-3.json`   | `3bcce9247dfccda4ea5d10150c4e840ad7574458ec5d3e13bd7ca7b4cc8a343a` |
| `calibration/chrome-delay-50-sample-4.json`   | `85b9ecea18df68f5913ac920b9b9097630b9f6790b68e0c04f88ba666e168268` |
| `calibration/firefox-delay-0-sample-0.json`   | `45f0d7ad666c8404108079931a8b5c1ab7dcee2e7d15d5530b6800ec450eed57` |
| `calibration/firefox-delay-0-sample-1.json`   | `13db97059701d049f1086eef259519fbfc884a00e974955a0d6b57044746a054` |
| `calibration/firefox-delay-0-sample-2.json`   | `943af29c5e94a8ce09481677479116c4d6ce323067b884bb3398de8caa7a34a5` |
| `calibration/firefox-delay-0-sample-3.json`   | `4841311c58d607fd5fb8f59439c7bef965f2bc2287934758b2e1289dcb764ada` |
| `calibration/firefox-delay-0-sample-4.json`   | `cd5184d870fb8233700e1ee856e3795e9d1f6bd6e0a7064e54a96b7a7dde3ca5` |
| `calibration/firefox-delay-100-sample-0.json` | `03692bc7206b5d9e9358d8b4b37cee237efd50e853b97b0a6efb1b11cd77ef10` |
| `calibration/firefox-delay-100-sample-1.json` | `dd4414d7f19dfbba178333489f03a2650a67664418c48fa696af2ab2f199b55f` |
| `calibration/firefox-delay-100-sample-2.json` | `d6d38c8ed96faf49c2aacdd443d9354ac2ea78d6b3735d60fcfa6ffb6352be8f` |
| `calibration/firefox-delay-100-sample-3.json` | `cca758379fa55dcd916bf7a8813f5244f06e7b66357f5736a5b3cf59d751d546` |
| `calibration/firefox-delay-100-sample-4.json` | `d6a7eaab8e46bf7c211f20b329e4667b44a38e110f41f48283b2162b8a60c76d` |
| `calibration/firefox-delay-50-sample-0.json`  | `d70f6e9d3b9dc1f0b0bbd7647668ae74fe0a353ce556e6327ad689d129adfdda` |
| `calibration/firefox-delay-50-sample-1.json`  | `be30aa9110ef60f9ec2807f174b747c488d9f1307344dfb7b8be4695f63c86aa` |
| `calibration/firefox-delay-50-sample-2.json`  | `c992ebaa6ff7c43c03ddf70ab64d82753ab32edbb2c8acbf72bc3b5126bf756c` |
| `calibration/firefox-delay-50-sample-3.json`  | `481e848a9ff8c7d1872718d22d9ed5eab3680f388745b6118fc1849f22919ee0` |
| `calibration/firefox-delay-50-sample-4.json`  | `a7a04e3e823e2136e8668549d880c5673227e62498a12b02ac6c935c81c85f06` |

## 3. Presentation Timing Calibration

| Browser   | Method                              | Compositor Evidence | Frame Interval | Slope | Max Uncertainty (±U) | Status | Blocked Reasons                             |
| --------- | ----------------------------------- | ------------------- | -------------: | ----: | -------------------: | ------ | ------------------------------------------- |
| `chrome`  | `chrome-cdp-compositor-trace`       | `true`              |       16.67 ms | 1.003 |            ±11.14 ms | PASS   | none                                        |
| `firefox` | `firefox-gecko-profiler-compositor` | `true`              |       17.00 ms | 1.047 |            ±20.97 ms | FAIL   | calibration-uncertainty-exceeds-20ms:20.968 |

### Calibration Delay Points

| Browser   | Target Delay | Measured Delay |    Bias | Uncertainty (±U) | Samples | Pass | Trace Ref                                     |
| --------- | -----------: | -------------: | ------: | ---------------: | ------: | ---- | --------------------------------------------- |
| `chrome`  |       0.0 ms |         2.0 ms |  2.0 ms |        ±10.95 ms |       5 | PASS | `calibration/chrome-delay-0-sample-0.json`    |
| `chrome`  |      50.0 ms |        52.1 ms |  2.1 ms |        ±11.14 ms |       5 | PASS | `calibration/chrome-delay-50-sample-0.json`   |
| `chrome`  |     100.0 ms |       102.3 ms |  2.3 ms |         ±8.81 ms |       5 | PASS | `calibration/chrome-delay-100-sample-0.json`  |
| `firefox` |       0.0 ms |         5.4 ms |  5.4 ms |        ±20.97 ms |       5 | FAIL | `calibration/firefox-delay-0-sample-0.json`   |
| `firefox` |      50.0 ms |        55.8 ms |  5.8 ms |        ±17.49 ms |       5 | FAIL | `calibration/firefox-delay-50-sample-0.json`  |
| `firefox` |     100.0 ms |       110.1 ms | 10.1 ms |        ±15.77 ms |       5 | FAIL | `calibration/firefox-delay-100-sample-0.json` |

> **Firefox Compositor Presentation Evidence**: Verified via `firefox-gecko-profiler-compositor` (Gecko Profiler ROOT `Compositor` / `Renderer` presentation markers correlated with content-process `UserTiming` marks).

## 4. Correctness Admission Matrix

| Browser   | Candidate               | Requested → Active Backend                        | Scenarios Passed | Exact | Picking (Fails/Probes) | Raster (Pass / Failed Non-Edge Px) | Lifecycle | Accessibility |
| --------- | ----------------------- | ------------------------------------------------- | ---------------: | ----: | ---------------------: | ---------------------------------: | --------: | ------------: |
| `chrome`  | `canvas2d`              | `canvas2d` → `canvas2d`                           |              4/9 |   9/9 |                  0/642 |                        4/9 (18 px) |       9/9 |           9/9 |
| `chrome`  | `zrender-canvas`        | `zrender-canvas` → `zrender-canvas`               |              3/9 |   9/9 |                  0/642 |                        3/9 (19 px) |       9/9 |           9/9 |
| `chrome`  | `pixi-webgl`            | `pixi-webgl` → `pixi-webgl`                       |              3/9 |   9/9 |                  0/642 |                   3/9 (546,424 px) |       9/9 |           9/9 |
| `chrome`  | `pixi-webgl-corrective` | `pixi-webgl-corrective` → `pixi-webgl-corrective` |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `chrome`  | `pixi-webgpu`           | `pixi-webgpu` → `canvas2d` (UNSUPPORTED)          |              4/9 |   9/9 |                  0/642 |                        4/9 (18 px) |       9/9 |           9/9 |
| `firefox` | `canvas2d`              | `canvas2d` → `canvas2d`                           |              5/9 |   9/9 |                  0/642 |                     5/9 (1,068 px) |       9/9 |           9/9 |
| `firefox` | `zrender-canvas`        | `zrender-canvas` → `zrender-canvas`               |              5/9 |   9/9 |                  0/642 |                     5/9 (1,068 px) |       9/9 |           9/9 |
| `firefox` | `pixi-webgl`            | `pixi-webgl` → `pixi-webgl`                       |              3/9 |   9/9 |                  0/642 |                   3/9 (546,424 px) |       9/9 |           9/9 |
| `firefox` | `pixi-webgl-corrective` | `pixi-webgl-corrective` → `pixi-webgl-corrective` |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `firefox` | `pixi-webgpu`           | `pixi-webgpu` → `canvas2d` (UNSUPPORTED)          |              5/9 |   9/9 |                  0/642 |                     5/9 (1,068 px) |       9/9 |           9/9 |

### PixiJS Earcut Self-Crossing Verification

- **Raw `pixi-webgl` (`pixi.js@8.23.0`, Earcut)**: 3/9 raster passes, **546,424 total failed non-edge pixels** (50 interior witness failures) across `edge-cases` (171,586 px), `block-only-dataset` (85,928 px), `ref-compact-eligible-reverse-unequal` (131,394 px), `main-1000` (42,229 px), `ref-full-filtered` (49,348 px), `ref-full-unfiltered` (65,939 px).
- **Corrective `pixi-webgl-corrective` (lobe decomposition)**: 9/9 raster passes, **0 total failed non-edge pixels** (0 interior witness failures, 0 seam holes).

### Compact & Full Arabidopsis Reference Scenes

| Browser   | Candidate               | Scenario                               | Dataset                    | Blocks / Eligible / Obs | Active Backend          | Pass          | Failed Non-Edge Px |
| --------- | ----------------------- | -------------------------------------- | -------------------------- | ----------------------- | ----------------------- | ------------- | -----------------: |
| `chrome`  | `canvas2d`              | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | FAIL          |                  1 |
| `chrome`  | `canvas2d`              | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | FAIL          |                  7 |
| `chrome`  | `canvas2d`              | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | FAIL          |                  8 |
| `chrome`  | `canvas2d`              | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | FAIL          |                  1 |
| `chrome`  | `canvas2d`              | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | FAIL          |                  1 |
| `chrome`  | `zrender-canvas`        | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `zrender-canvas`        | FAIL          |                  1 |
| `chrome`  | `zrender-canvas`        | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `zrender-canvas`        | FAIL          |                  7 |
| `chrome`  | `zrender-canvas`        | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `zrender-canvas`        | FAIL          |                  8 |
| `chrome`  | `zrender-canvas`        | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `zrender-canvas`        | FAIL          |                  1 |
| `chrome`  | `zrender-canvas`        | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `zrender-canvas`        | FAIL          |                  1 |
| `chrome`  | `pixi-webgl`            | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `pixi-webgl`            | FAIL          |            131,394 |
| `chrome`  | `pixi-webgl`            | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `pixi-webgl`            | PASS          |                  0 |
| `chrome`  | `pixi-webgl`            | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `pixi-webgl`            | PASS          |                  0 |
| `chrome`  | `pixi-webgl`            | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `pixi-webgl`            | FAIL          |             49,348 |
| `chrome`  | `pixi-webgl`            | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `pixi-webgl`            | FAIL          |             65,939 |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d` (fallback)   | FALLBACK FAIL |                  1 |
| `chrome`  | `pixi-webgpu`           | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d` (fallback)   | FALLBACK FAIL |                  7 |
| `chrome`  | `pixi-webgpu`           | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d` (fallback)   | FALLBACK FAIL |                  8 |
| `chrome`  | `pixi-webgpu`           | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d` (fallback)   | FALLBACK FAIL |                  1 |
| `chrome`  | `pixi-webgpu`           | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d` (fallback)   | FALLBACK FAIL |                  1 |
| `firefox` | `canvas2d`              | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | PASS          |                  0 |
| `firefox` | `canvas2d`              | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | PASS          |                  0 |
| `firefox` | `canvas2d`              | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | PASS          |                  0 |
| `firefox` | `canvas2d`              | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | FAIL          |                252 |
| `firefox` | `canvas2d`              | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | FAIL          |                648 |
| `firefox` | `zrender-canvas`        | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `zrender-canvas`        | PASS          |                  0 |
| `firefox` | `zrender-canvas`        | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `zrender-canvas`        | PASS          |                  0 |
| `firefox` | `zrender-canvas`        | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `zrender-canvas`        | PASS          |                  0 |
| `firefox` | `zrender-canvas`        | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `zrender-canvas`        | FAIL          |                252 |
| `firefox` | `zrender-canvas`        | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `zrender-canvas`        | FAIL          |                648 |
| `firefox` | `pixi-webgl`            | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `pixi-webgl`            | FAIL          |            131,394 |
| `firefox` | `pixi-webgl`            | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `pixi-webgl`            | PASS          |                  0 |
| `firefox` | `pixi-webgl`            | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `pixi-webgl`            | PASS          |                  0 |
| `firefox` | `pixi-webgl`            | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `pixi-webgl`            | FAIL          |             49,348 |
| `firefox` | `pixi-webgl`            | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `pixi-webgl`            | FAIL          |             65,939 |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `pixi-webgl-corrective` | PASS          |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `pixi-webgl-corrective` | PASS          |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `pixi-webgl-corrective` | PASS          |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `pixi-webgl-corrective` | PASS          |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `pixi-webgl-corrective` | PASS          |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d` (fallback)   | FALLBACK FAIL |                252 |
| `firefox` | `pixi-webgpu`           | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d` (fallback)   | FALLBACK FAIL |                648 |

## 5. Decision Matrix (Scored Baseline)

> **HARDWARE BASELINE BLOCKED**: All scored baseline timing columns below are strictly `n/a` because hardware acceleration, clean git provenance, and/or compositor presentation calibration were not verified on native desktop browsers.

| Candidate               | Qualifies | Browser   | 1st Display p95 (+U) / max / fails | Hover worst-run p95 (+U) | Pointer Select worst-run p95 (+U) | Keyboard Select worst-run p95 (+U) | API Select worst-run p95 (+U) | Failed Gates                                                                                                                                                                                                                   |
| ----------------------- | --------- | --------- | ---------------------------------: | -----------------------: | --------------------------------: | ---------------------------------: | ----------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `canvas2d`              | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:ref-compact-eligible-reverse-unequal:correctness-failed; chrome:ref-compact-eligible-reverse-unequal:raster-failed; chrome:ref-compact-scores-overlap:correctness-failed (+56 more) |
| `canvas2d`              | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:ref-compact-eligible-reverse-unequal:correctness-failed; chrome:ref-compact-eligible-reverse-unequal:raster-failed; chrome:ref-compact-scores-overlap:correctness-failed (+56 more) |
| `zrender-canvas`        | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:edge-cases:correctness-failed; chrome:edge-cases:raster-failed; chrome:edge-cases:raster-chart1-failed (+59 more)                                                                   |
| `zrender-canvas`        | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:edge-cases:correctness-failed; chrome:edge-cases:raster-failed; chrome:edge-cases:raster-chart1-failed (+59 more)                                                                   |
| `pixi-webgl`            | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:edge-cases:correctness-failed; chrome:edge-cases:raster-failed; chrome:edge-cases:raster-chart1-failed (+65 more)                                                                   |
| `pixi-webgl`            | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:edge-cases:correctness-failed; chrome:edge-cases:raster-failed; chrome:edge-cases:raster-chart1-failed (+65 more)                                                                   |
| `pixi-webgl-corrective` | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; firefox:firstDisplay:insufficient-scored-runs(0<30); firefox:hover:insufficient-runs(0<5); firefox:pointerSelect:insufficient-runs(0<5) (+2 more)                                          |
| `pixi-webgl-corrective` | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; firefox:firstDisplay:insufficient-scored-runs(0<30); firefox:hover:insufficient-runs(0<5); firefox:pointerSelect:insufficient-runs(0<5) (+2 more)                                          |
| `pixi-webgpu`           | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:cleanup-backend-mismatch(active=canvas2d); firefox:cleanup-backend-mismatch(active=canvas2d); chrome:requested-backend-unsupported(active=canvas2d) (+30 more)                      |
| `pixi-webgpu`           | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:cleanup-backend-mismatch(active=canvas2d); firefox:cleanup-backend-mismatch(active=canvas2d); chrome:requested-backend-unsupported(active=canvas2d) (+30 more)                      |

### Per-Run & Pooled Scored Interaction Distributions (`main-1000`, p50 / p95 / max ms)

| Browser  | Candidate               | Modality        |       Pooled (p50 / p95 / max) | Per-Run (p50/p95/max ms)                                                                                                              |
| -------- | ----------------------- | --------------- | -----------------------------: | ------------------------------------------------------------------------------------------------------------------------------------- |
| `chrome` | `canvas2d`              | Hover           | 16.0 / 32.2 / 33.9 ms (n=1000) | r0(n=200): 14.5/16.8/20.9; r1(n=200): 16.2/32.8/33.5; r2(n=200): 16.2/31.7/33.9; r3(n=200): 16.1/32.7/33.7; r4(n=200): 16.0/31.2/33.8 |
| `chrome` | `canvas2d`              | Pointer Select  |  10.8 / 47.0 / 86.4 ms (n=500) | r0(n=100): 10.6/61.2/86.4; r1(n=100): 10.9/45.4/48.1; r2(n=100): 10.6/32.0/44.3; r3(n=100): 11.4/46.8/62.3; r4(n=100): 10.8/45.2/74.0 |
| `chrome` | `canvas2d`              | Keyboard Select |   8.9 / 38.7 / 43.7 ms (n=500) | r0(n=100): 22.2/39.3/43.6; r1(n=100): 4.3/39.4/42.1; r2(n=100): 24.7/26.8/39.3; r3(n=100): 21.7/37.1/43.2; r4(n=100): 3.5/42.1/43.7   |
| `chrome` | `canvas2d`              | API Select      |   7.6 / 30.3 / 47.5 ms (n=500) | r0(n=100): 7.6/30.7/46.7; r1(n=100): 7.4/30.4/47.5; r2(n=100): 8.0/30.2/34.8; r3(n=100): 8.7/30.0/39.7; r4(n=100): 6.6/24.1/47.4      |
| `chrome` | `zrender-canvas`        | Hover           | 16.3 / 33.0 / 49.1 ms (n=1000) | r0(n=200): 22.3/33.2/34.3; r1(n=200): 16.2/32.9/33.9; r2(n=200): 16.3/32.8/49.1; r3(n=200): 16.0/32.7/33.2; r4(n=200): 16.3/32.9/33.9 |
| `chrome` | `zrender-canvas`        | Pointer Select  |   9.6 / 43.6 / 51.6 ms (n=500) | r0(n=100): 9.6/43.8/45.8; r1(n=100): 8.3/30.5/44.9; r2(n=100): 9.7/42.5/45.2; r3(n=100): 10.3/45.5/51.6; r4(n=100): 10.5/43.6/45.2    |
| `chrome` | `zrender-canvas`        | Keyboard Select |   4.1 / 40.4 / 43.6 ms (n=500) | r0(n=100): 3.7/38.7/43.2; r1(n=100): 3.6/40.3/43.6; r2(n=100): 4.2/41.4/43.3; r3(n=100): 23.0/27.2/42.4; r4(n=100): 4.6/40.9/42.8     |
| `chrome` | `zrender-canvas`        | API Select      |   7.4 / 30.0 / 48.1 ms (n=500) | r0(n=100): 7.0/11.3/32.0; r1(n=100): 7.3/29.9/46.2; r2(n=100): 7.8/33.1/47.1; r3(n=100): 7.9/29.9/35.7; r4(n=100): 7.2/31.7/48.1      |
| `chrome` | `pixi-webgl`            | Hover           | 15.7 / 16.5 / 26.5 ms (n=1000) | r0(n=200): 15.8/16.5/25.2; r1(n=200): 15.7/16.4/26.5; r2(n=200): 15.7/16.6/16.9; r3(n=200): 15.9/16.6/17.7; r4(n=200): 15.7/16.3/25.9 |
| `chrome` | `pixi-webgl`            | Pointer Select  |  27.8 / 29.9 / 45.6 ms (n=500) | r0(n=100): 28.5/29.9/35.9; r1(n=100): 27.2/28.5/31.8; r2(n=100): 28.0/29.3/30.0; r3(n=100): 27.8/44.4/45.6; r4(n=100): 27.8/29.3/29.8 |
| `chrome` | `pixi-webgl`            | Keyboard Select |  25.0 / 26.7 / 33.2 ms (n=500) | r0(n=100): 25.5/28.2/32.9; r1(n=100): 24.7/25.8/27.1; r2(n=100): 25.0/26.7/33.2; r3(n=100): 24.1/25.7/26.5; r4(n=100): 25.3/26.8/27.3 |
| `chrome` | `pixi-webgl`            | API Select      |  29.3 / 30.8 / 46.3 ms (n=500) | r0(n=100): 29.6/30.7/32.6; r1(n=100): 29.7/30.9/31.0; r2(n=100): 18.6/30.9/31.8; r3(n=100): 29.7/30.7/46.3; r4(n=100): 15.0/30.8/31.8 |
| `chrome` | `pixi-webgl-corrective` | Hover           | 15.6 / 16.4 / 31.6 ms (n=1000) | r0(n=200): 15.7/16.3/17.0; r1(n=200): 15.6/16.3/22.7; r2(n=200): 15.7/16.3/31.6; r3(n=200): 15.7/16.4/18.8; r4(n=200): 15.4/16.3/17.0 |
| `chrome` | `pixi-webgl-corrective` | Pointer Select  |  25.5 / 28.8 / 43.5 ms (n=500) | r0(n=100): 25.6/27.2/27.8; r1(n=100): 26.0/27.1/40.0; r2(n=100): 24.9/26.6/43.2; r3(n=100): 25.5/42.5/43.5; r4(n=100): 25.5/26.7/27.9 |
| `chrome` | `pixi-webgl-corrective` | Keyboard Select |  25.5 / 27.4 / 42.7 ms (n=500) | r0(n=100): 25.3/26.4/29.2; r1(n=100): 25.6/27.1/42.7; r2(n=100): 25.9/29.9/34.1; r3(n=100): 25.3/27.0/33.7; r4(n=100): 25.5/26.7/27.8 |
| `chrome` | `pixi-webgl-corrective` | API Select      |  29.7 / 31.5 / 47.9 ms (n=500) | r0(n=100): 29.8/30.9/32.2; r1(n=100): 29.7/30.7/31.7; r2(n=100): 29.6/30.6/32.4; r3(n=100): 29.6/30.6/32.5; r4(n=100): 29.7/47.5/47.9 |

## 6. Diagnostic Timing Breakdown (Non-Scoring)

> **NON-SCORING DIAGNOSTIC DATA**: Values below reflect software/headless/quick diagnostic captures (or supplementary stage breakdowns) and are **never** used to pass S4 baseline acceptance.

### Per-Stage First-Display Breakdown (`main-1000`, Shared Prepared Dataset, p50 ms)

| Browser   | Candidate               | Active Backend          |   n | parseMs | validateDetachMs | fingerprintMs | indexBuildMs | summaryMs | layoutMs | geometryPrepMs | rendererInitMs | drawSubmitMs | semanticControlsMs | presentationMs | firstUsableDisplayFromValidatedMs | firstUsableDisplayRawMs | coldModuleLoadMs |
| --------- | ----------------------- | ----------------------- | --: | ------: | ---------------: | ------------: | -----------: | --------: | -------: | -------------: | -------------: | -----------: | -----------------: | -------------: | --------------------------------: | ----------------------: | ---------------: |
| `chrome`  | `canvas2d`              | `canvas2d`              |  30 |     2.2 |             33.8 |          22.0 |          2.1 |       0.4 |      4.1 |            1.0 |            1.7 |          1.9 |               12.8 |          114.4 |                             161.1 |                   198.3 |              0.4 |
| `chrome`  | `zrender-canvas`        | `zrender-canvas`        |  30 |     2.2 |             35.4 |          23.2 |          2.0 |       0.4 |      4.4 |            2.1 |            2.3 |          8.2 |               13.5 |          103.4 |                             171.4 |                   211.0 |              8.0 |
| `chrome`  | `pixi-webgl`            | `pixi-webgl`            |  30 |     2.2 |             34.8 |          22.4 |          2.1 |       0.3 |      4.5 |           21.6 |           24.9 |         62.9 |               13.1 |          109.1 |                             259.7 |                   297.8 |              0.5 |
| `chrome`  | `pixi-webgl-corrective` | `pixi-webgl-corrective` |  30 |     2.3 |             36.1 |          21.8 |          2.1 |       0.4 |      4.7 |           61.6 |           22.9 |         71.5 |               13.9 |          109.2 |                             313.2 |                   352.8 |              0.5 |
| `chrome`  | `pixi-webgpu`           | `canvas2d` (fallback)   |  31 |     2.3 |             35.5 |          21.8 |          2.1 |       0.4 |      4.6 |            1.2 |           24.9 |          2.0 |               13.3 |            5.5 |                              79.3 |                   118.2 |              0.5 |
| `firefox` | `canvas2d`              | `canvas2d`              |  30 |     1.2 |             37.2 |          26.1 |          2.9 |       0.9 |      3.5 |            1.3 |            0.8 |          2.3 |               11.1 |            0.1 |                              51.2 |                    91.8 |              0.2 |
| `firefox` | `zrender-canvas`        | `zrender-canvas`        |  30 |     1.2 |             38.9 |          26.3 |          2.7 |       0.9 |      4.1 |            2.6 |            1.0 |          9.7 |               12.4 |            0.1 |                              82.0 |                   123.6 |             18.2 |
| `firefox` | `pixi-webgl`            | `pixi-webgl`            |  30 |     1.2 |             40.4 |          26.4 |          2.9 |       0.9 |      3.8 |           16.7 |           19.1 |         74.7 |               11.8 |            0.1 |                             160.4 |                   202.7 |              0.3 |
| `firefox` | `pixi-webgl-corrective` | `pixi-webgl-corrective` |  30 |     1.2 |             42.4 |          26.3 |          2.8 |       0.9 |      4.0 |           56.2 |           20.8 |         98.1 |               11.9 |            0.1 |                             223.8 |                   269.4 |              0.2 |
| `firefox` | `pixi-webgpu`           | `canvas2d` (fallback)   |  31 |     1.2 |             40.3 |          27.0 |          2.9 |       0.9 |      3.7 |            1.5 |            7.0 |          2.5 |               11.6 |            0.1 |                              65.5 |                   109.5 |              0.3 |

### Shared vs Independent Preparation (`main-1000`, per-run p50 ms)

| Browser   | Candidate                | Shared Prep Sum (p50) | Indep Prep Sum (p50) | Prep Delta (Indep − Shared) | Shared From-Validated | Indep From-Validated | Shared Raw | Indep Raw | Raw Presentation Delta |
| --------- | ------------------------ | --------------------: | -------------------: | --------------------------: | --------------------: | -------------------: | ---------: | --------: | ---------------------: |
| `chrome`  | `canvas2d`               |               60.3 ms |             112.3 ms |                    +52.0 ms |              161.1 ms |             229.9 ms |   198.3 ms |  298.7 ms |              +100.4 ms |
| `chrome`  | `zrender-canvas`         |               60.5 ms |             120.7 ms |                    +60.3 ms |              171.4 ms |             187.6 ms |   211.0 ms |  261.7 ms |               +50.7 ms |
| `chrome`  | `pixi-webgl`             |               59.6 ms |             111.0 ms |                    +51.4 ms |              259.7 ms |             263.4 ms |   297.8 ms |  333.0 ms |               +35.2 ms |
| `chrome`  | `pixi-webgl-corrective`  |               60.1 ms |             110.8 ms |                    +50.7 ms |              313.2 ms |             329.7 ms |   352.8 ms |  399.1 ms |               +46.2 ms |
| `chrome`  | `pixi-webgpu` (fallback) |               60.6 ms |             113.2 ms |                    +52.6 ms |               79.3 ms |             111.9 ms |   118.2 ms |  176.5 ms |               +58.3 ms |
| `firefox` | `canvas2d`               |               69.3 ms |             115.8 ms |                    +46.5 ms |               51.2 ms |              83.1 ms |    91.8 ms |  147.7 ms |               +55.9 ms |
| `firefox` | `zrender-canvas`         |               70.1 ms |             118.2 ms |                    +48.1 ms |               82.0 ms |             100.3 ms |   123.6 ms |  168.2 ms |               +44.6 ms |
| `firefox` | `pixi-webgl`             |               71.7 ms |             113.8 ms |                    +42.1 ms |              160.4 ms |             169.6 ms |   202.7 ms |  234.1 ms |               +31.4 ms |
| `firefox` | `pixi-webgl-corrective`  |               72.0 ms |             155.7 ms |                    +83.7 ms |              223.8 ms |             255.3 ms |   269.4 ms |  350.0 ms |               +80.6 ms |
| `firefox` | `pixi-webgpu` (fallback) |               70.8 ms |             112.6 ms |                    +41.8 ms |               65.5 ms |             103.2 ms |   109.5 ms |  169.5 ms |               +60.0 ms |

### Diagnostic Interaction Latencies (`main-1000`, p50 / p95 / max ms)

| Browser   | Candidate                | Runs (Lanes)   |                 Hover |          Pointer Select |       Keyboard Select |            API Select |              No-Op |
| --------- | ------------------------ | -------------- | --------------------: | ----------------------: | --------------------: | --------------------: | -----------------: |
| `chrome`  | `canvas2d`               | 5 (scored)     | 16.0 / 32.2 / 33.9 ms |   10.8 / 47.0 / 86.4 ms |  8.9 / 38.7 / 43.7 ms |  7.6 / 30.3 / 47.5 ms | 0.1 / 3.5 / 4.7 ms |
| `chrome`  | `zrender-canvas`         | 5 (scored)     | 16.3 / 33.0 / 49.1 ms |    9.6 / 43.6 / 51.6 ms |  4.1 / 40.4 / 43.6 ms |  7.4 / 30.0 / 48.1 ms | 0.1 / 3.0 / 4.2 ms |
| `chrome`  | `pixi-webgl`             | 5 (scored)     | 15.7 / 16.5 / 26.5 ms |   27.8 / 29.9 / 45.6 ms | 25.0 / 26.7 / 33.2 ms | 29.3 / 30.8 / 46.3 ms | 0.1 / 3.6 / 4.0 ms |
| `chrome`  | `pixi-webgl-corrective`  | 5 (scored)     | 15.6 / 16.4 / 31.6 ms |   25.5 / 28.8 / 43.5 ms | 25.5 / 27.4 / 42.7 ms | 29.7 / 31.5 / 47.9 ms | 0.1 / 2.8 / 4.3 ms |
| `chrome`  | `pixi-webgpu` (fallback) | 5 (fallback)   | 16.1 / 32.7 / 49.3 ms |   10.3 / 45.1 / 62.5 ms |  4.1 / 26.6 / 43.0 ms |  7.7 / 30.4 / 48.2 ms | 0.1 / 3.4 / 3.6 ms |
| `firefox` | `canvas2d`               | 5 (diagnostic) | 39.5 / 45.5 / 62.2 ms | 74.9 / 141.4 / 201.8 ms | 39.5 / 43.3 / 86.3 ms | 43.9 / 47.4 / 61.4 ms | 0.1 / 3.2 / 3.6 ms |
| `firefox` | `zrender-canvas`         | 5 (diagnostic) | 41.2 / 45.7 / 75.0 ms |  73.0 / 89.2 / 108.5 ms | 37.9 / 43.2 / 89.0 ms | 44.7 / 47.2 / 59.5 ms | 0.1 / 3.4 / 4.6 ms |
| `firefox` | `pixi-webgl`             | 5 (diagnostic) | 11.7 / 13.5 / 29.5 ms |   10.0 / 12.1 / 27.7 ms |  9.7 / 15.6 / 26.2 ms | 13.5 / 15.0 / 16.0 ms | 0.1 / 3.3 / 5.0 ms |
| `firefox` | `pixi-webgl-corrective`  | 5 (diagnostic) | 11.9 / 13.5 / 34.1 ms |    8.2 / 22.1 / 33.9 ms | 10.6 / 24.2 / 35.9 ms | 13.7 / 14.9 / 20.6 ms | 0.1 / 3.3 / 3.7 ms |
| `firefox` | `pixi-webgpu` (fallback) | 5 (fallback)   | 42.0 / 45.7 / 70.5 ms |  75.1 / 91.7 / 175.5 ms | 39.5 / 42.9 / 75.6 ms | 44.2 / 47.6 / 63.5 ms | 0.1 / 3.0 / 3.3 ms |

### Semantic Commit Latencies (Separate from Presentation, `main-1000`, p50 / p95 / max ms)

| Browser   | Candidate               |        Hover Commit |     Pointer Commit |     Keyboard Commit |         API Commit |
| --------- | ----------------------- | ------------------: | -----------------: | ------------------: | -----------------: |
| `chrome`  | `canvas2d`              |  0.9 / 1.3 / 1.7 ms | 0.7 / 1.2 / 1.7 ms |  0.8 / 1.4 / 1.6 ms | 0.8 / 1.3 / 4.2 ms |
| `chrome`  | `zrender-canvas`        |  1.9 / 2.7 / 6.3 ms | 1.5 / 2.2 / 4.0 ms |  1.8 / 2.5 / 3.9 ms | 1.8 / 2.5 / 3.9 ms |
| `chrome`  | `pixi-webgl`            |  0.8 / 1.2 / 3.5 ms | 0.5 / 0.8 / 1.4 ms |  0.7 / 1.0 / 1.2 ms | 0.8 / 1.1 / 1.6 ms |
| `chrome`  | `pixi-webgl-corrective` |  3.1 / 4.3 / 6.9 ms | 2.4 / 3.9 / 6.4 ms |  3.1 / 4.0 / 4.9 ms | 3.2 / 4.5 / 5.5 ms |
| `chrome`  | `pixi-webgpu`           |  0.9 / 1.4 / 3.2 ms | 0.7 / 1.2 / 2.3 ms |  0.8 / 1.4 / 2.0 ms | 0.9 / 1.4 / 2.0 ms |
| `firefox` | `canvas2d`              |  0.7 / 1.2 / 1.8 ms | 0.6 / 1.4 / 1.6 ms |  0.8 / 1.3 / 1.6 ms | 0.8 / 1.1 / 1.5 ms |
| `firefox` | `zrender-canvas`        | 1.8 / 2.7 / 15.2 ms | 1.5 / 2.3 / 2.9 ms |  2.0 / 2.6 / 3.8 ms | 1.9 / 3.2 / 3.7 ms |
| `firefox` | `pixi-webgl`            |  0.7 / 1.2 / 6.5 ms | 0.5 / 0.9 / 8.6 ms |  0.8 / 1.2 / 8.4 ms | 0.8 / 1.1 / 5.9 ms |
| `firefox` | `pixi-webgl-corrective` | 3.5 / 4.4 / 16.3 ms | 2.7 / 3.7 / 5.3 ms | 4.0 / 5.0 / 10.8 ms | 3.9 / 4.5 / 6.1 ms |
| `firefox` | `pixi-webgpu`           |  0.7 / 1.2 / 2.9 ms | 0.6 / 1.0 / 2.0 ms |  0.8 / 1.2 / 1.5 ms | 0.8 / 1.1 / 1.5 ms |

### Degraded Canvas Fallback Timing (Reported Separately)

| Browser   | Requested Candidate     | Active Fallback Backend | 1st Display From-Validated (p50) | 1st Display Raw (p50) |   Hover (p50/p95/max) | Pointer Select (p50/p95/max) |
| --------- | ----------------------- | ----------------------- | -------------------------------: | --------------------: | --------------------: | ---------------------------: |
| `chrome`  | `pixi-webgl`            | `canvas2d`              |                         148.6 ms |              193.3 ms |                   n/a |                          n/a |
| `chrome`  | `pixi-webgl-corrective` | `canvas2d`              |                         152.8 ms |              196.8 ms |                   n/a |                          n/a |
| `chrome`  | `pixi-webgpu`           | `canvas2d`              |                          79.3 ms |              118.2 ms | 16.1 / 32.7 / 49.3 ms |        10.3 / 45.1 / 62.5 ms |
| `firefox` | `pixi-webgl`            | `canvas2d`              |                          57.8 ms |               91.9 ms |                   n/a |                          n/a |
| `firefox` | `pixi-webgl-corrective` | `canvas2d`              |                          63.5 ms |               95.0 ms |                   n/a |                          n/a |
| `firefox` | `pixi-webgpu`           | `canvas2d`              |                          65.5 ms |              109.5 ms | 42.0 / 45.7 / 70.5 ms |       75.1 / 91.7 / 175.5 ms |

### Scaling, Payload & S2 Reference Scenario Matrix (p50 ms)

| Browser   | Candidate               | Scenario                    | DPR |   n | Active Backend          |  Prep Sum |  Layout | Geometry Prep | Draw Submit | From-Validated | Raw Display |
| --------- | ----------------------- | --------------------------- | --: | --: | ----------------------- | --------: | ------: | ------------: | ----------: | -------------: | ----------: |
| `chrome`  | `canvas2d`              | `synth-100-cross0`          |   2 |   1 | `canvas2d`              |   11.6 ms |  0.6 ms |        0.1 ms |      0.4 ms |        30.3 ms |     36.9 ms |
| `chrome`  | `canvas2d`              | `synth-100-cross50`         |   2 |   1 | `canvas2d`              |   11.9 ms |  0.7 ms |        0.2 ms |      0.5 ms |        32.2 ms |     39.3 ms |
| `chrome`  | `canvas2d`              | `synth-100-cross100`        |   2 |   1 | `canvas2d`              |   11.8 ms |  0.8 ms |        0.2 ms |      0.6 ms |        30.2 ms |     36.9 ms |
| `chrome`  | `canvas2d`              | `synth-1000-cross0`         |   2 |   1 | `canvas2d`              |   56.5 ms |  3.9 ms |        1.0 ms |      1.7 ms |       134.3 ms |    168.9 ms |
| `chrome`  | `canvas2d`              | `synth-1000-cross50`        |   2 |   1 | `canvas2d`              |   64.5 ms |  4.5 ms |        0.9 ms |      1.5 ms |       147.5 ms |    186.0 ms |
| `chrome`  | `canvas2d`              | `synth-1000-cross100`       |   2 |   1 | `canvas2d`              |   63.7 ms |  4.0 ms |        1.0 ms |      1.3 ms |       173.3 ms |    213.2 ms |
| `chrome`  | `canvas2d`              | `synth-10000-cross0`        |   2 |   1 | `canvas2d`              |  164.5 ms | 41.8 ms |       11.1 ms |     12.8 ms |       956.7 ms |   1053.1 ms |
| `chrome`  | `canvas2d`              | `synth-10000-cross50`       |   2 |   1 | `canvas2d`              |  188.0 ms | 43.3 ms |       10.0 ms |     12.1 ms |      1165.9 ms |   1278.8 ms |
| `chrome`  | `canvas2d`              | `synth-10000-cross100`      |   2 |   1 | `canvas2d`              |  177.6 ms | 40.9 ms |        9.9 ms |      8.5 ms |      1252.4 ms |   1361.1 ms |
| `chrome`  | `canvas2d`              | `main-1000-adversarial`     |   2 |   1 | `canvas2d`              |   61.1 ms |  6.1 ms |        1.1 ms |      3.8 ms |       279.9 ms |    319.3 ms |
| `chrome`  | `canvas2d`              | `payload-1x`                |   2 |   1 | `canvas2d`              |   59.7 ms |  4.5 ms |        1.3 ms |      2.0 ms |       145.5 ms |    182.9 ms |
| `chrome`  | `canvas2d`              | `payload-10x`               |   2 |   1 | `canvas2d`              |  330.6 ms |  4.0 ms |        1.1 ms |      2.1 ms |       276.6 ms |    483.5 ms |
| `chrome`  | `canvas2d`              | `ref-compact-scope-mapping` |   2 |   1 | `canvas2d`              |    3.7 ms |  0.2 ms |        0.0 ms |      0.3 ms |        39.3 ms |     40.2 ms |
| `chrome`  | `canvas2d`              | `ref-full-filtered`         |   2 |   1 | `canvas2d`              | 3214.1 ms |  1.0 ms |        0.2 ms |      1.0 ms |      1978.4 ms |   3402.9 ms |
| `chrome`  | `canvas2d`              | `ref-full-unfiltered`       |   2 |   1 | `canvas2d`              | 2880.4 ms |  1.3 ms |        0.3 ms |      1.1 ms |      1837.1 ms |   3084.7 ms |
| `chrome`  | `canvas2d`              | `synth-100-cross0`          |   1 |   1 | `canvas2d`              |   13.1 ms |  1.1 ms |        0.3 ms |      1.2 ms |        14.1 ms |     21.7 ms |
| `chrome`  | `canvas2d`              | `synth-100-cross50`         |   1 |   1 | `canvas2d`              |    8.4 ms |  0.5 ms |        0.2 ms |      0.5 ms |        21.9 ms |     25.8 ms |
| `chrome`  | `canvas2d`              | `synth-100-cross100`        |   1 |   1 | `canvas2d`              |    8.8 ms |  0.7 ms |        0.2 ms |      0.5 ms |        30.0 ms |     34.4 ms |
| `chrome`  | `canvas2d`              | `synth-1000-cross0`         |   1 |   1 | `canvas2d`              |   56.7 ms |  4.7 ms |        1.0 ms |      1.5 ms |       124.1 ms |    158.3 ms |
| `chrome`  | `canvas2d`              | `synth-1000-cross50`        |   1 |   1 | `canvas2d`              |   60.8 ms |  5.0 ms |        0.9 ms |      1.6 ms |       150.1 ms |    187.5 ms |
| `chrome`  | `canvas2d`              | `synth-1000-cross100`       |   1 |   1 | `canvas2d`              |   59.5 ms |  3.9 ms |        0.9 ms |      1.2 ms |       170.5 ms |    207.7 ms |
| `chrome`  | `canvas2d`              | `synth-10000-cross0`        |   1 |   1 | `canvas2d`              |  204.7 ms | 49.2 ms |       11.3 ms |     14.8 ms |       949.9 ms |   1081.2 ms |
| `chrome`  | `canvas2d`              | `synth-10000-cross50`       |   1 |   1 | `canvas2d`              |  196.0 ms | 36.9 ms |        9.6 ms |     12.4 ms |      1149.5 ms |   1273.9 ms |
| `chrome`  | `canvas2d`              | `synth-10000-cross100`      |   1 |   1 | `canvas2d`              |  185.9 ms | 44.0 ms |        8.9 ms |      9.1 ms |      1269.4 ms |   1385.4 ms |
| `chrome`  | `zrender-canvas`        | `synth-100-cross0`          |   2 |   1 | `zrender-canvas`        |   10.4 ms |  0.7 ms |        0.4 ms |      2.2 ms |        26.4 ms |     31.0 ms |
| `chrome`  | `zrender-canvas`        | `synth-100-cross50`         |   2 |   1 | `zrender-canvas`        |    7.8 ms |  0.6 ms |        0.5 ms |      1.9 ms |        23.0 ms |     27.1 ms |
| `chrome`  | `zrender-canvas`        | `synth-100-cross100`        |   2 |   1 | `zrender-canvas`        |    8.5 ms |  0.7 ms |        0.4 ms |      2.0 ms |        50.4 ms |     54.8 ms |
| `chrome`  | `zrender-canvas`        | `synth-1000-cross0`         |   2 |   1 | `zrender-canvas`        |   63.1 ms |  4.8 ms |        2.1 ms |      8.5 ms |       152.1 ms |    188.3 ms |
| `chrome`  | `zrender-canvas`        | `synth-1000-cross50`        |   2 |   1 | `zrender-canvas`        |   56.3 ms |  4.6 ms |        2.0 ms |      8.0 ms |       155.6 ms |    188.1 ms |
| `chrome`  | `zrender-canvas`        | `synth-1000-cross100`       |   2 |   1 | `zrender-canvas`        |   65.2 ms |  4.1 ms |        2.2 ms |      8.6 ms |       186.8 ms |    225.0 ms |
| `chrome`  | `zrender-canvas`        | `synth-10000-cross0`        |   2 |   1 | `zrender-canvas`        |  188.8 ms | 41.1 ms |        9.4 ms |     49.8 ms |       980.5 ms |   1089.2 ms |
| `chrome`  | `zrender-canvas`        | `synth-10000-cross50`       |   2 |   1 | `zrender-canvas`        |  194.3 ms | 42.1 ms |        9.8 ms |     46.9 ms |      1248.7 ms |   1368.6 ms |
| `chrome`  | `zrender-canvas`        | `synth-10000-cross100`      |   2 |   1 | `zrender-canvas`        |  174.6 ms | 42.0 ms |        8.7 ms |     36.3 ms |      1361.1 ms |   1466.8 ms |
| `chrome`  | `zrender-canvas`        | `main-1000-adversarial`     |   2 |   1 | `zrender-canvas`        |   65.3 ms |  5.2 ms |        2.3 ms |      9.0 ms |       277.6 ms |    317.1 ms |
| `chrome`  | `zrender-canvas`        | `payload-1x`                |   2 |   1 | `zrender-canvas`        |   63.6 ms |  4.2 ms |        2.1 ms |      8.4 ms |       164.4 ms |    203.2 ms |
| `chrome`  | `zrender-canvas`        | `payload-10x`               |   2 |   1 | `zrender-canvas`        |  324.3 ms |  4.7 ms |        2.9 ms |     11.6 ms |       291.2 ms |    492.6 ms |
| `chrome`  | `zrender-canvas`        | `ref-compact-scope-mapping` |   2 |   1 | `zrender-canvas`        |    3.1 ms |  0.2 ms |        0.2 ms |      0.8 ms |        20.4 ms |     21.3 ms |
| `chrome`  | `zrender-canvas`        | `ref-full-filtered`         |   2 |   1 | `zrender-canvas`        | 2846.0 ms |  1.1 ms |        1.0 ms |      3.5 ms |      1853.9 ms |   3026.6 ms |
| `chrome`  | `zrender-canvas`        | `ref-full-unfiltered`       |   2 |   1 | `zrender-canvas`        | 2810.4 ms |  1.7 ms |        1.6 ms |      4.6 ms |      1869.2 ms |   3038.4 ms |
| `chrome`  | `zrender-canvas`        | `synth-100-cross0`          |   1 |   1 | `zrender-canvas`        |   12.5 ms |  0.7 ms |        0.7 ms |      3.3 ms |        37.0 ms |     43.8 ms |
| `chrome`  | `zrender-canvas`        | `synth-100-cross50`         |   1 |   1 | `zrender-canvas`        |    8.8 ms |  0.7 ms |        0.4 ms |      2.3 ms |        30.1 ms |     34.2 ms |
| `chrome`  | `zrender-canvas`        | `synth-100-cross100`        |   1 |   1 | `zrender-canvas`        |    8.2 ms |  0.6 ms |        0.3 ms |      1.6 ms |        36.6 ms |     40.3 ms |
| `chrome`  | `zrender-canvas`        | `synth-1000-cross0`         |   1 |   1 | `zrender-canvas`        |   54.3 ms |  3.8 ms |        2.0 ms |      8.2 ms |       131.9 ms |    164.4 ms |
| `chrome`  | `zrender-canvas`        | `synth-1000-cross50`        |   1 |   1 | `zrender-canvas`        |   58.5 ms |  4.0 ms |        1.7 ms |      6.9 ms |       158.5 ms |    194.5 ms |
| `chrome`  | `zrender-canvas`        | `synth-1000-cross100`       |   1 |   1 | `zrender-canvas`        |   56.2 ms |  4.6 ms |        1.9 ms |      9.3 ms |       184.4 ms |    219.0 ms |
| `chrome`  | `zrender-canvas`        | `synth-10000-cross0`        |   1 |   1 | `zrender-canvas`        |  173.3 ms | 41.0 ms |       11.1 ms |     52.0 ms |       914.9 ms |   1021.6 ms |
| `chrome`  | `zrender-canvas`        | `synth-10000-cross50`       |   1 |   1 | `zrender-canvas`        |  175.2 ms | 36.1 ms |       10.9 ms |     41.6 ms |      1191.3 ms |   1300.0 ms |
| `chrome`  | `zrender-canvas`        | `synth-10000-cross100`      |   1 |   1 | `zrender-canvas`        |  174.8 ms | 46.0 ms |        9.2 ms |     49.7 ms |      1349.5 ms |   1448.8 ms |
| `chrome`  | `pixi-webgl`            | `synth-100-cross0`          |   2 |   1 | `pixi-webgl`            |    8.3 ms |  0.7 ms |        4.3 ms |     18.5 ms |        71.0 ms |     75.4 ms |
| `chrome`  | `pixi-webgl`            | `synth-100-cross50`         |   2 |   1 | `pixi-webgl`            |    8.4 ms |  2.0 ms |        5.1 ms |     15.2 ms |        49.5 ms |     53.4 ms |
| `chrome`  | `pixi-webgl`            | `synth-100-cross100`        |   2 |   1 | `pixi-webgl`            |    8.7 ms |  0.8 ms |        1.5 ms |     14.7 ms |        81.1 ms |     85.6 ms |
| `chrome`  | `pixi-webgl`            | `synth-1000-cross0`         |   2 |   1 | `pixi-webgl`            |   61.9 ms |  6.1 ms |       21.3 ms |     55.6 ms |       228.9 ms |    266.2 ms |
| `chrome`  | `pixi-webgl`            | `synth-1000-cross50`        |   2 |   1 | `pixi-webgl`            |   58.8 ms |  4.2 ms |       17.5 ms |     50.0 ms |       247.7 ms |    282.3 ms |
| `chrome`  | `pixi-webgl`            | `synth-1000-cross100`       |   2 |   1 | `pixi-webgl`            |   59.4 ms |  4.9 ms |        4.3 ms |     32.0 ms |       228.9 ms |    265.6 ms |
| `chrome`  | `pixi-webgl`            | `synth-10000-cross0`        |   2 |   1 | `pixi-webgl`            |  207.3 ms | 45.0 ms |      135.2 ms |    460.5 ms |      1555.0 ms |   1684.8 ms |
| `chrome`  | `pixi-webgl`            | `synth-10000-cross50`       |   2 |   1 | `pixi-webgl`            |  196.9 ms | 40.8 ms |       67.6 ms |    308.5 ms |      1565.7 ms |   1683.1 ms |
| `chrome`  | `pixi-webgl`            | `synth-10000-cross100`      |   2 |   1 | `pixi-webgl`            |  182.9 ms | 40.5 ms |       20.2 ms |    175.5 ms |      1464.8 ms |   1576.4 ms |
| `chrome`  | `pixi-webgl`            | `main-1000-adversarial`     |   2 |   1 | `pixi-webgl`            |   68.4 ms |  4.9 ms |       25.8 ms |     76.7 ms |       402.5 ms |    447.6 ms |
| `chrome`  | `pixi-webgl`            | `payload-1x`                |   2 |   1 | `pixi-webgl`            |   58.4 ms |  4.7 ms |       17.2 ms |     62.0 ms |       249.9 ms |    285.6 ms |
| `chrome`  | `pixi-webgl`            | `payload-10x`               |   2 |   1 | `pixi-webgl`            |  317.6 ms |  4.4 ms |       25.7 ms |     71.2 ms |       412.5 ms |    599.3 ms |
| `chrome`  | `pixi-webgl`            | `ref-compact-scope-mapping` |   2 |   1 | `pixi-webgl`            |    3.8 ms |  0.2 ms |        1.3 ms |      8.5 ms |        46.2 ms |     47.5 ms |
| `chrome`  | `pixi-webgl`            | `ref-full-filtered`         |   2 |   1 | `pixi-webgl`            | 2774.8 ms |  1.3 ms |        3.3 ms |     13.5 ms |      1849.6 ms |   3038.7 ms |
| `chrome`  | `pixi-webgl`            | `ref-full-unfiltered`       |   2 |   1 | `pixi-webgl`            | 2920.7 ms |  1.7 ms |        4.5 ms |     18.7 ms |      1935.9 ms |   3185.8 ms |
| `chrome`  | `pixi-webgl`            | `synth-100-cross0`          |   1 |   1 | `pixi-webgl`            |   11.3 ms |  0.7 ms |        6.0 ms |     40.5 ms |       115.3 ms |    121.3 ms |
| `chrome`  | `pixi-webgl`            | `synth-100-cross50`         |   1 |   1 | `pixi-webgl`            |    8.6 ms |  0.9 ms |        2.7 ms |     15.4 ms |        68.7 ms |     72.8 ms |
| `chrome`  | `pixi-webgl`            | `synth-100-cross100`        |   1 |   1 | `pixi-webgl`            |    8.2 ms |  0.6 ms |        0.9 ms |     11.2 ms |        52.3 ms |     56.1 ms |
| `chrome`  | `pixi-webgl`            | `synth-1000-cross0`         |   1 |   1 | `pixi-webgl`            |   58.0 ms |  5.5 ms |       13.7 ms |     55.5 ms |       211.5 ms |    247.0 ms |
| `chrome`  | `pixi-webgl`            | `synth-1000-cross50`        |   1 |   1 | `pixi-webgl`            |   59.2 ms |  4.2 ms |       12.3 ms |     41.3 ms |       228.9 ms |    264.3 ms |
| `chrome`  | `pixi-webgl`            | `synth-1000-cross100`       |   1 |   1 | `pixi-webgl`            |   64.4 ms |  7.0 ms |        3.6 ms |     24.1 ms |       210.6 ms |    252.0 ms |
| `chrome`  | `pixi-webgl`            | `synth-10000-cross0`        |   1 |   1 | `pixi-webgl`            |  197.6 ms | 40.6 ms |      133.1 ms |    479.1 ms |      1616.9 ms |   1740.9 ms |
| `chrome`  | `pixi-webgl`            | `synth-10000-cross50`       |   1 |   1 | `pixi-webgl`            |  201.1 ms | 45.1 ms |       77.4 ms |    351.2 ms |      1651.4 ms |   1781.9 ms |
| `chrome`  | `pixi-webgl`            | `synth-10000-cross100`      |   1 |   1 | `pixi-webgl`            |  196.0 ms | 37.2 ms |       17.2 ms |    184.2 ms |      1467.7 ms |   1588.7 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-100-cross0`          |   2 |   1 | `pixi-webgl-corrective` |    8.5 ms |  0.9 ms |       10.4 ms |     20.4 ms |        68.2 ms |     72.6 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-100-cross50`         |   2 |   1 | `pixi-webgl-corrective` |    8.4 ms |  0.7 ms |       11.0 ms |     16.9 ms |        79.8 ms |     84.1 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-100-cross100`        |   2 |   1 | `pixi-webgl-corrective` |    8.5 ms |  0.7 ms |        8.8 ms |      7.3 ms |        51.8 ms |     56.3 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-1000-cross0`         |   2 |   1 | `pixi-webgl-corrective` |   63.3 ms |  4.3 ms |       54.7 ms |     56.5 ms |       268.6 ms |    310.8 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-1000-cross50`        |   2 |   1 | `pixi-webgl-corrective` |   61.5 ms |  4.8 ms |       54.8 ms |     45.9 ms |       272.4 ms |    309.6 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-1000-cross100`       |   2 |   1 | `pixi-webgl-corrective` |   60.7 ms |  4.5 ms |       45.7 ms |     16.3 ms |       260.3 ms |    293.8 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-10000-cross0`        |   2 |   1 | `pixi-webgl-corrective` |  194.2 ms | 39.3 ms |      383.0 ms |    472.9 ms |      1818.7 ms |   1942.9 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-10000-cross50`       |   2 |   1 | `pixi-webgl-corrective` |  196.6 ms | 51.5 ms |      426.5 ms |    290.4 ms |      1981.7 ms |   2106.0 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-10000-cross100`      |   2 |   1 | `pixi-webgl-corrective` |  190.6 ms | 39.6 ms |      351.8 ms |     19.1 ms |      1718.2 ms |   1843.5 ms |
| `chrome`  | `pixi-webgl-corrective` | `main-1000-adversarial`     |   2 |   1 | `pixi-webgl-corrective` |   60.5 ms |  4.7 ms |       66.2 ms |     83.2 ms |       450.8 ms |    490.7 ms |
| `chrome`  | `pixi-webgl-corrective` | `payload-1x`                |   2 |   1 | `pixi-webgl-corrective` |   59.0 ms |  4.6 ms |       64.5 ms |     60.0 ms |       288.6 ms |    325.3 ms |
| `chrome`  | `pixi-webgl-corrective` | `payload-10x`               |   2 |   1 | `pixi-webgl-corrective` |  315.1 ms |  5.0 ms |       59.5 ms |     66.8 ms |       434.6 ms |    623.6 ms |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-scope-mapping` |   2 |   1 | `pixi-webgl-corrective` |    3.7 ms |  0.3 ms |        1.5 ms |      9.4 ms |        51.5 ms |     52.7 ms |
| `chrome`  | `pixi-webgl-corrective` | `ref-full-filtered`         |   2 |   1 | `pixi-webgl-corrective` | 2715.5 ms |  1.2 ms |       11.1 ms |     18.8 ms |      1842.1 ms |   2958.6 ms |
| `chrome`  | `pixi-webgl-corrective` | `ref-full-unfiltered`       |   2 |   1 | `pixi-webgl-corrective` | 2857.6 ms |  1.7 ms |       23.7 ms |     43.3 ms |      1929.2 ms |   3154.6 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-100-cross0`          |   1 |   1 | `pixi-webgl-corrective` |    9.5 ms |  0.7 ms |       12.3 ms |     23.0 ms |        87.7 ms |     92.0 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-100-cross50`         |   1 |   1 | `pixi-webgl-corrective` |    9.2 ms |  0.8 ms |       11.0 ms |     16.0 ms |        78.2 ms |     82.8 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-100-cross100`        |   1 |   1 | `pixi-webgl-corrective` |    9.5 ms |  0.9 ms |        7.1 ms |      5.8 ms |        69.5 ms |     74.4 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-1000-cross0`         |   1 |   1 | `pixi-webgl-corrective` |   55.5 ms |  4.4 ms |       49.2 ms |     60.3 ms |       259.7 ms |    292.5 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-1000-cross50`        |   1 |   1 | `pixi-webgl-corrective` |   58.8 ms |  4.7 ms |       64.2 ms |     55.5 ms |       286.0 ms |    320.2 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-1000-cross100`       |   1 |   1 | `pixi-webgl-corrective` |   57.0 ms |  5.0 ms |       44.8 ms |     10.6 ms |       241.9 ms |    276.0 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-10000-cross0`        |   1 |   1 | `pixi-webgl-corrective` |  191.4 ms | 39.9 ms |      403.5 ms |    430.5 ms |      1844.2 ms |   1964.7 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-10000-cross50`       |   1 |   1 | `pixi-webgl-corrective` |  198.6 ms | 50.8 ms |      482.4 ms |    289.8 ms |      1959.6 ms |   2081.4 ms |
| `chrome`  | `pixi-webgl-corrective` | `synth-10000-cross100`      |   1 |   1 | `pixi-webgl-corrective` |  195.0 ms | 42.8 ms |      367.0 ms |     18.2 ms |      1754.4 ms |   1873.1 ms |
| `chrome`  | `pixi-webgpu`           | `synth-100-cross0`          |   2 |   1 | `canvas2d` (fallback)   |    7.8 ms |  0.6 ms |        0.2 ms |      0.5 ms |        32.4 ms |     36.4 ms |
| `chrome`  | `pixi-webgpu`           | `synth-100-cross50`         |   2 |   1 | `canvas2d` (fallback)   |    8.4 ms |  0.6 ms |        0.1 ms |      0.4 ms |        18.0 ms |     22.3 ms |
| `chrome`  | `pixi-webgpu`           | `synth-100-cross100`        |   2 |   1 | `canvas2d` (fallback)   |   11.4 ms |  0.8 ms |        0.2 ms |      0.5 ms |        46.6 ms |     53.1 ms |
| `chrome`  | `pixi-webgpu`           | `synth-1000-cross0`         |   2 |   1 | `canvas2d` (fallback)   |   61.8 ms |  4.2 ms |        1.3 ms |      1.9 ms |        70.8 ms |    110.8 ms |
| `chrome`  | `pixi-webgpu`           | `synth-1000-cross50`        |   2 |   1 | `canvas2d` (fallback)   |   63.0 ms |  4.3 ms |        1.3 ms |      1.7 ms |        75.4 ms |    115.3 ms |
| `chrome`  | `pixi-webgpu`           | `synth-1000-cross100`       |   2 |   1 | `canvas2d` (fallback)   |   60.5 ms |  4.9 ms |        1.2 ms |      1.6 ms |        69.2 ms |    108.3 ms |
| `chrome`  | `pixi-webgpu`           | `synth-10000-cross0`        |   2 |   1 | `canvas2d` (fallback)   |  181.8 ms | 38.2 ms |       12.7 ms |     14.4 ms |       560.8 ms |    682.9 ms |
| `chrome`  | `pixi-webgpu`           | `synth-10000-cross50`       |   2 |   1 | `canvas2d` (fallback)   |  192.2 ms | 39.5 ms |       11.4 ms |     13.1 ms |       560.8 ms |    679.2 ms |
| `chrome`  | `pixi-webgpu`           | `synth-10000-cross100`      |   2 |   1 | `canvas2d` (fallback)   |  192.2 ms | 43.6 ms |       11.3 ms |      8.0 ms |       551.2 ms |    671.4 ms |
| `chrome`  | `pixi-webgpu`           | `main-1000-adversarial`     |   2 |   1 | `canvas2d` (fallback)   |   57.0 ms |  4.3 ms |        2.3 ms |      3.5 ms |        83.5 ms |    118.1 ms |
| `chrome`  | `pixi-webgpu`           | `payload-1x`                |   2 |   1 | `canvas2d` (fallback)   |   59.6 ms |  4.5 ms |        1.4 ms |      2.1 ms |       170.8 ms |    209.7 ms |
| `chrome`  | `pixi-webgpu`           | `payload-10x`               |   2 |   1 | `canvas2d` (fallback)   |  309.4 ms |  4.3 ms |        1.0 ms |      1.8 ms |       189.9 ms |    381.8 ms |
| `chrome`  | `pixi-webgpu`           | `ref-compact-scope-mapping` |   2 |   1 | `canvas2d` (fallback)   |    3.7 ms |  0.2 ms |        0.0 ms |      0.3 ms |        48.9 ms |     50.1 ms |
| `chrome`  | `pixi-webgpu`           | `ref-full-filtered`         |   2 |   1 | `canvas2d` (fallback)   | 2854.8 ms |  1.3 ms |        0.2 ms |      0.9 ms |      1864.4 ms |   3032.3 ms |
| `chrome`  | `pixi-webgpu`           | `ref-full-unfiltered`       |   2 |   1 | `canvas2d` (fallback)   | 2894.1 ms |  1.5 ms |        0.2 ms |      1.1 ms |      1836.0 ms |   3080.0 ms |
| `chrome`  | `pixi-webgpu`           | `synth-100-cross0`          |   1 |   1 | `canvas2d` (fallback)   |    9.3 ms |  0.6 ms |        0.2 ms |      0.5 ms |        29.3 ms |     33.7 ms |
| `chrome`  | `pixi-webgpu`           | `synth-100-cross50`         |   1 |   1 | `canvas2d` (fallback)   |    9.4 ms |  0.7 ms |        0.2 ms |      0.5 ms |        43.8 ms |     48.1 ms |
| `chrome`  | `pixi-webgpu`           | `synth-100-cross100`        |   1 |   1 | `canvas2d` (fallback)   |   11.2 ms |  0.6 ms |        0.2 ms |      0.4 ms |        21.5 ms |     27.6 ms |
| `chrome`  | `pixi-webgpu`           | `synth-1000-cross0`         |   1 |   1 | `canvas2d` (fallback)   |   60.1 ms |  3.8 ms |        2.0 ms |      1.7 ms |       129.4 ms |    168.8 ms |
| `chrome`  | `pixi-webgpu`           | `synth-1000-cross50`        |   1 |   1 | `canvas2d` (fallback)   |   57.2 ms |  8.3 ms |        1.6 ms |      1.5 ms |        74.1 ms |    110.3 ms |
| `chrome`  | `pixi-webgpu`           | `synth-1000-cross100`       |   1 |   1 | `canvas2d` (fallback)   |   63.5 ms |  4.2 ms |        1.0 ms |      1.3 ms |        88.5 ms |    128.3 ms |
| `chrome`  | `pixi-webgpu`           | `synth-10000-cross0`        |   1 |   1 | `canvas2d` (fallback)   |  204.3 ms | 55.0 ms |       13.5 ms |     17.7 ms |       600.9 ms |    728.9 ms |
| `chrome`  | `pixi-webgpu`           | `synth-10000-cross50`       |   1 |   1 | `canvas2d` (fallback)   |  177.2 ms | 37.8 ms |        8.6 ms |     13.9 ms |       511.9 ms |    625.1 ms |
| `chrome`  | `pixi-webgpu`           | `synth-10000-cross100`      |   1 |   1 | `canvas2d` (fallback)   |  184.6 ms | 36.0 ms |        9.9 ms |      9.8 ms |       553.0 ms |    666.8 ms |
| `firefox` | `canvas2d`              | `synth-100-cross0`          |   2 |   1 | `canvas2d`              |   10.2 ms |  0.6 ms |        0.2 ms |      0.6 ms |         8.2 ms |     14.6 ms |
| `firefox` | `canvas2d`              | `synth-100-cross50`         |   2 |   1 | `canvas2d`              |   10.5 ms |  0.7 ms |        0.2 ms |      0.6 ms |         8.8 ms |     15.3 ms |
| `firefox` | `canvas2d`              | `synth-100-cross100`        |   2 |   1 | `canvas2d`              |    9.4 ms |  0.6 ms |        0.2 ms |      0.5 ms |         8.4 ms |     14.0 ms |
| `firefox` | `canvas2d`              | `synth-1000-cross0`         |   2 |   1 | `canvas2d`              |   69.1 ms |  3.1 ms |        1.2 ms |      2.2 ms |        44.1 ms |     88.4 ms |
| `firefox` | `canvas2d`              | `synth-1000-cross50`        |   2 |   1 | `canvas2d`              |   60.8 ms |  3.1 ms |        1.1 ms |      1.8 ms |        43.4 ms |     79.5 ms |
| `firefox` | `canvas2d`              | `synth-1000-cross100`       |   2 |   1 | `canvas2d`              |   60.0 ms |  3.1 ms |        1.0 ms |      1.6 ms |        43.0 ms |     79.7 ms |
| `firefox` | `canvas2d`              | `synth-10000-cross0`        |   2 |   1 | `canvas2d`              |  170.1 ms | 31.2 ms |       12.0 ms |     16.1 ms |       236.6 ms |    321.4 ms |
| `firefox` | `canvas2d`              | `synth-10000-cross50`       |   2 |   1 | `canvas2d`              |  177.2 ms | 30.1 ms |       11.3 ms |     12.5 ms |       228.9 ms |    321.8 ms |
| `firefox` | `canvas2d`              | `synth-10000-cross100`      |   2 |   1 | `canvas2d`              |  178.0 ms | 31.7 ms |       10.9 ms |     11.2 ms |       228.4 ms |    319.5 ms |
| `firefox` | `canvas2d`              | `main-1000-adversarial`     |   2 |   1 | `canvas2d`              |   55.8 ms |  3.7 ms |        1.0 ms |      2.7 ms |        46.1 ms |     76.7 ms |
| `firefox` | `canvas2d`              | `payload-1x`                |   2 |   1 | `canvas2d`              |   62.4 ms |  3.4 ms |        1.1 ms |      2.0 ms |        48.3 ms |     83.8 ms |
| `firefox` | `canvas2d`              | `payload-10x`               |   2 |   1 | `canvas2d`              |  351.4 ms |  3.3 ms |        1.1 ms |      2.1 ms |       194.0 ms |    387.8 ms |
| `firefox` | `canvas2d`              | `ref-compact-scope-mapping` |   2 |   1 | `canvas2d`              |    6.7 ms |  0.4 ms |        0.0 ms |      0.5 ms |         5.9 ms |     10.0 ms |
| `firefox` | `canvas2d`              | `ref-full-filtered`         |   2 |   1 | `canvas2d`              | 3357.9 ms |  1.0 ms |        0.2 ms |      1.1 ms |      2114.3 ms |   3651.3 ms |
| `firefox` | `canvas2d`              | `ref-full-unfiltered`       |   2 |   1 | `canvas2d`              | 3514.0 ms |  1.3 ms |        0.4 ms |      1.3 ms |      2203.8 ms |   3809.6 ms |
| `firefox` | `canvas2d`              | `synth-100-cross0`          |   1 |   1 | `canvas2d`              |   32.1 ms |  1.7 ms |        0.7 ms |      1.4 ms |        22.6 ms |     43.9 ms |
| `firefox` | `canvas2d`              | `synth-100-cross50`         |   1 |   1 | `canvas2d`              |   17.6 ms |  1.3 ms |        0.4 ms |      1.0 ms |        15.9 ms |     26.5 ms |
| `firefox` | `canvas2d`              | `synth-100-cross100`        |   1 |   1 | `canvas2d`              |   18.7 ms |  1.4 ms |        0.4 ms |      0.9 ms |        16.0 ms |     27.5 ms |
| `firefox` | `canvas2d`              | `synth-1000-cross0`         |   1 |   1 | `canvas2d`              |   80.7 ms |  5.2 ms |        1.6 ms |      2.7 ms |        59.1 ms |    108.0 ms |
| `firefox` | `canvas2d`              | `synth-1000-cross50`        |   1 |   1 | `canvas2d`              |   70.8 ms |  4.3 ms |        1.2 ms |      2.3 ms |        52.0 ms |     92.4 ms |
| `firefox` | `canvas2d`              | `synth-1000-cross100`       |   1 |   1 | `canvas2d`              |   66.1 ms |  3.4 ms |        1.2 ms |      1.7 ms |        49.0 ms |     89.0 ms |
| `firefox` | `canvas2d`              | `synth-10000-cross0`        |   1 |   1 | `canvas2d`              |  182.3 ms | 32.5 ms |       11.7 ms |     13.1 ms |       232.1 ms |    328.2 ms |
| `firefox` | `canvas2d`              | `synth-10000-cross50`       |   1 |   1 | `canvas2d`              |  188.1 ms | 31.0 ms |       10.9 ms |     12.8 ms |       235.3 ms |    330.5 ms |
| `firefox` | `canvas2d`              | `synth-10000-cross100`      |   1 |   1 | `canvas2d`              |  181.8 ms | 29.9 ms |       11.1 ms |     11.3 ms |       230.2 ms |    322.5 ms |
| `firefox` | `zrender-canvas`        | `synth-100-cross0`          |   2 |   1 | `zrender-canvas`        |   10.4 ms |  0.7 ms |        0.6 ms |      2.6 ms |        26.1 ms |     32.7 ms |
| `firefox` | `zrender-canvas`        | `synth-100-cross50`         |   2 |   1 | `zrender-canvas`        |   10.5 ms |  0.7 ms |        0.6 ms |      2.7 ms |        28.2 ms |     33.9 ms |
| `firefox` | `zrender-canvas`        | `synth-100-cross100`        |   2 |   1 | `zrender-canvas`        |    9.5 ms |  0.6 ms |        0.7 ms |      2.7 ms |        28.5 ms |     33.8 ms |
| `firefox` | `zrender-canvas`        | `synth-1000-cross0`         |   2 |   1 | `zrender-canvas`        |   60.3 ms |  5.1 ms |        2.2 ms |      8.8 ms |       147.8 ms |    182.1 ms |
| `firefox` | `zrender-canvas`        | `synth-1000-cross50`        |   2 |   1 | `zrender-canvas`        |   59.5 ms |  5.2 ms |        2.2 ms |     10.6 ms |        73.5 ms |    106.7 ms |
| `firefox` | `zrender-canvas`        | `synth-1000-cross100`       |   2 |   1 | `zrender-canvas`        |   60.1 ms |  3.1 ms |        1.9 ms |      7.5 ms |        68.4 ms |    101.3 ms |
| `firefox` | `zrender-canvas`        | `synth-10000-cross0`        |   2 |   1 | `zrender-canvas`        |  222.1 ms | 35.4 ms |       16.6 ms |     55.1 ms |       320.2 ms |    446.0 ms |
| `firefox` | `zrender-canvas`        | `synth-10000-cross50`       |   2 |   1 | `zrender-canvas`        |  172.7 ms | 29.3 ms |       22.9 ms |     60.1 ms |       339.1 ms |    427.3 ms |
| `firefox` | `zrender-canvas`        | `synth-10000-cross100`      |   2 |   1 | `zrender-canvas`        |  175.8 ms | 28.7 ms |       22.8 ms |     51.0 ms |       344.0 ms |    434.5 ms |
| `firefox` | `zrender-canvas`        | `main-1000-adversarial`     |   2 |   1 | `zrender-canvas`        |   54.2 ms |  3.2 ms |        2.0 ms |      8.4 ms |        64.7 ms |     94.8 ms |
| `firefox` | `zrender-canvas`        | `payload-1x`                |   2 |   1 | `zrender-canvas`        |   67.5 ms |  3.4 ms |        2.1 ms |      8.7 ms |        71.3 ms |    111.8 ms |
| `firefox` | `zrender-canvas`        | `payload-10x`               |   2 |   1 | `zrender-canvas`        |  354.1 ms |  3.3 ms |        2.4 ms |      7.9 ms |       219.2 ms |    414.6 ms |
| `firefox` | `zrender-canvas`        | `ref-compact-scope-mapping` |   2 |   1 | `zrender-canvas`        |    5.0 ms |  0.4 ms |        0.3 ms |      1.8 ms |        26.5 ms |     29.1 ms |
| `firefox` | `zrender-canvas`        | `ref-full-filtered`         |   2 |   1 | `zrender-canvas`        | 3385.4 ms |  0.9 ms |        1.7 ms |      5.0 ms |      2217.6 ms |   3778.1 ms |
| `firefox` | `zrender-canvas`        | `ref-full-unfiltered`       |   2 |   1 | `zrender-canvas`        | 3447.5 ms |  1.2 ms |        1.5 ms |      5.4 ms |      2261.8 ms |   3865.2 ms |
| `firefox` | `zrender-canvas`        | `synth-100-cross0`          |   1 |   1 | `zrender-canvas`        |   19.7 ms |  1.2 ms |        1.0 ms |      4.9 ms |        47.4 ms |     59.6 ms |
| `firefox` | `zrender-canvas`        | `synth-100-cross50`         |   1 |   1 | `zrender-canvas`        |   22.8 ms |  1.6 ms |        1.0 ms |      5.5 ms |        53.8 ms |     68.9 ms |
| `firefox` | `zrender-canvas`        | `synth-100-cross100`        |   1 |   1 | `zrender-canvas`        |   21.0 ms |  1.1 ms |        0.6 ms |      3.5 ms |        42.2 ms |     55.2 ms |
| `firefox` | `zrender-canvas`        | `synth-1000-cross0`         |   1 |   1 | `zrender-canvas`        |   81.7 ms |  3.6 ms |        3.0 ms |     11.7 ms |       109.7 ms |    160.7 ms |
| `firefox` | `zrender-canvas`        | `synth-1000-cross50`        |   1 |   1 | `zrender-canvas`        |   69.7 ms |  4.0 ms |        2.6 ms |      9.2 ms |        77.5 ms |    115.9 ms |
| `firefox` | `zrender-canvas`        | `synth-1000-cross100`       |   1 |   1 | `zrender-canvas`        |   66.7 ms |  3.6 ms |        1.9 ms |      7.7 ms |        72.4 ms |    110.8 ms |
| `firefox` | `zrender-canvas`        | `synth-10000-cross0`        |   1 |   1 | `zrender-canvas`        |  252.3 ms | 42.6 ms |       30.4 ms |     66.5 ms |       365.0 ms |    512.9 ms |
| `firefox` | `zrender-canvas`        | `synth-10000-cross50`       |   1 |   1 | `zrender-canvas`        |  180.9 ms | 30.7 ms |       39.7 ms |     51.7 ms |       333.7 ms |    427.4 ms |
| `firefox` | `zrender-canvas`        | `synth-10000-cross100`      |   1 |   1 | `zrender-canvas`        |  188.7 ms | 29.7 ms |       34.6 ms |     40.0 ms |       342.1 ms |    439.4 ms |
| `firefox` | `pixi-webgl`            | `synth-100-cross0`          |   2 |   1 | `pixi-webgl`            |   10.0 ms |  0.7 ms |        6.2 ms |     17.3 ms |        46.8 ms |     52.6 ms |
| `firefox` | `pixi-webgl`            | `synth-100-cross50`         |   2 |   1 | `pixi-webgl`            |   14.1 ms |  0.7 ms |        1.9 ms |     16.1 ms |        41.8 ms |     50.2 ms |
| `firefox` | `pixi-webgl`            | `synth-100-cross100`        |   2 |   1 | `pixi-webgl`            |   10.7 ms |  0.7 ms |        1.1 ms |     15.6 ms |        39.5 ms |     46.0 ms |
| `firefox` | `pixi-webgl`            | `synth-1000-cross0`         |   2 |   1 | `pixi-webgl`            |   66.0 ms |  3.5 ms |       11.3 ms |     63.2 ms |       131.1 ms |    172.0 ms |
| `firefox` | `pixi-webgl`            | `synth-1000-cross50`        |   2 |   1 | `pixi-webgl`            |   73.1 ms |  3.5 ms |       16.0 ms |     42.2 ms |       123.9 ms |    163.9 ms |
| `firefox` | `pixi-webgl`            | `synth-1000-cross100`       |   2 |   1 | `pixi-webgl`            |   63.1 ms |  3.5 ms |        2.5 ms |     31.8 ms |        96.3 ms |    134.1 ms |
| `firefox` | `pixi-webgl`            | `synth-10000-cross0`        |   2 |   1 | `pixi-webgl`            |  202.9 ms | 64.6 ms |      226.8 ms |    593.4 ms |      1114.5 ms |   1220.5 ms |
| `firefox` | `pixi-webgl`            | `synth-10000-cross50`       |   2 |   1 | `pixi-webgl`            |  186.1 ms | 57.7 ms |      222.9 ms |    428.5 ms |       926.7 ms |   1021.2 ms |
| `firefox` | `pixi-webgl`            | `synth-10000-cross100`      |   2 |   1 | `pixi-webgl`            |  188.4 ms | 36.8 ms |       16.7 ms |    236.8 ms |       486.7 ms |    589.1 ms |
| `firefox` | `pixi-webgl`            | `main-1000-adversarial`     |   2 |   1 | `pixi-webgl`            |   53.6 ms |  3.0 ms |       17.5 ms |     76.6 ms |       151.0 ms |    180.4 ms |
| `firefox` | `pixi-webgl`            | `payload-1x`                |   2 |   1 | `pixi-webgl`            |   66.1 ms |  3.7 ms |       13.1 ms |     56.3 ms |       136.3 ms |    176.0 ms |
| `firefox` | `pixi-webgl`            | `payload-10x`               |   2 |   1 | `pixi-webgl`            |  319.3 ms |  3.3 ms |       18.2 ms |     72.8 ms |       298.1 ms |    464.1 ms |
| `firefox` | `pixi-webgl`            | `ref-compact-scope-mapping` |   2 |   1 | `pixi-webgl`            |    6.2 ms |  0.4 ms |        1.7 ms |     16.2 ms |        42.9 ms |     46.6 ms |
| `firefox` | `pixi-webgl`            | `ref-full-filtered`         |   2 |   1 | `pixi-webgl`            | 3325.8 ms |  1.2 ms |        3.1 ms |     14.9 ms |      2151.0 ms |   3667.4 ms |
| `firefox` | `pixi-webgl`            | `ref-full-unfiltered`       |   2 |   1 | `pixi-webgl`            | 3398.7 ms |  1.4 ms |        3.2 ms |     18.1 ms |      2178.9 ms |   3744.2 ms |
| `firefox` | `pixi-webgl`            | `synth-100-cross0`          |   1 |   1 | `pixi-webgl`            |   14.8 ms |  1.0 ms |        7.1 ms |     28.0 ms |        67.0 ms |     74.6 ms |
| `firefox` | `pixi-webgl`            | `synth-100-cross50`         |   1 |   1 | `pixi-webgl`            |   19.1 ms |  1.7 ms |        4.3 ms |     30.2 ms |        75.0 ms |     86.6 ms |
| `firefox` | `pixi-webgl`            | `synth-100-cross100`        |   1 |   1 | `pixi-webgl`            |   18.8 ms |  1.3 ms |        1.9 ms |     28.0 ms |        69.9 ms |     81.0 ms |
| `firefox` | `pixi-webgl`            | `synth-1000-cross0`         |   1 |   1 | `pixi-webgl`            |   70.0 ms |  3.9 ms |       21.0 ms |     73.4 ms |       157.6 ms |    198.6 ms |
| `firefox` | `pixi-webgl`            | `synth-1000-cross50`        |   1 |   1 | `pixi-webgl`            |   74.4 ms |  3.9 ms |       13.8 ms |     53.9 ms |       130.5 ms |    175.5 ms |
| `firefox` | `pixi-webgl`            | `synth-1000-cross100`       |   1 |   1 | `pixi-webgl`            |   75.3 ms |  3.9 ms |        2.9 ms |     34.6 ms |       101.6 ms |    145.9 ms |
| `firefox` | `pixi-webgl`            | `synth-10000-cross0`        |   1 |   1 | `pixi-webgl`            |  219.1 ms | 34.7 ms |      207.5 ms |    691.2 ms |      1145.8 ms |   1268.8 ms |
| `firefox` | `pixi-webgl`            | `synth-10000-cross50`       |   1 |   1 | `pixi-webgl`            |  189.7 ms | 56.2 ms |      112.7 ms |    410.0 ms |       784.3 ms |    884.9 ms |
| `firefox` | `pixi-webgl`            | `synth-10000-cross100`      |   1 |   1 | `pixi-webgl`            |  179.3 ms | 35.3 ms |       18.1 ms |    246.6 ms |       498.7 ms |    589.3 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-100-cross0`          |   2 |   1 | `pixi-webgl-corrective` |   10.8 ms |  0.7 ms |        5.8 ms |     27.2 ms |        67.7 ms |     74.4 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-100-cross50`         |   2 |   1 | `pixi-webgl-corrective` |   12.0 ms |  0.8 ms |       10.0 ms |     25.1 ms |        64.2 ms |     71.1 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-100-cross100`        |   2 |   1 | `pixi-webgl-corrective` |   12.2 ms |  0.8 ms |        5.1 ms |     15.8 ms |        50.8 ms |     57.8 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-1000-cross0`         |   2 |   1 | `pixi-webgl-corrective` |   59.0 ms |  3.8 ms |       33.7 ms |     78.2 ms |       187.9 ms |    226.4 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-1000-cross50`        |   2 |   1 | `pixi-webgl-corrective` |   65.5 ms |  4.6 ms |       52.1 ms |     72.2 ms |       185.6 ms |    225.3 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-1000-cross100`       |   2 |   1 | `pixi-webgl-corrective` |   59.8 ms |  3.7 ms |       37.2 ms |     16.9 ms |       113.4 ms |    147.2 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-10000-cross0`        |   2 |   1 | `pixi-webgl-corrective` |  200.9 ms | 31.0 ms |      463.1 ms |    608.4 ms |      1301.9 ms |   1411.0 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-10000-cross50`       |   2 |   1 | `pixi-webgl-corrective` |  180.3 ms | 30.8 ms |      566.5 ms |    379.4 ms |      1179.6 ms |   1276.3 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-10000-cross100`      |   2 |   1 | `pixi-webgl-corrective` |  179.3 ms | 30.7 ms |      418.4 ms |     38.1 ms |       685.5 ms |    779.0 ms |
| `firefox` | `pixi-webgl-corrective` | `main-1000-adversarial`     |   2 |   1 | `pixi-webgl-corrective` |   63.1 ms |  3.9 ms |       54.7 ms |    139.3 ms |       273.6 ms |    310.2 ms |
| `firefox` | `pixi-webgl-corrective` | `payload-1x`                |   2 |   1 | `pixi-webgl-corrective` |   66.7 ms |  3.7 ms |       57.1 ms |     61.1 ms |       179.9 ms |    218.7 ms |
| `firefox` | `pixi-webgl-corrective` | `payload-10x`               |   2 |   1 | `pixi-webgl-corrective` |  346.7 ms |  3.2 ms |       52.6 ms |     93.6 ms |       352.6 ms |    540.9 ms |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-scope-mapping` |   2 |   1 | `pixi-webgl-corrective` |    5.5 ms |  0.4 ms |        1.6 ms |     12.9 ms |        35.2 ms |     37.8 ms |
| `firefox` | `pixi-webgl-corrective` | `ref-full-filtered`         |   2 |   1 | `pixi-webgl-corrective` | 3386.5 ms |  1.1 ms |        8.6 ms |     31.5 ms |      2203.0 ms |   3707.7 ms |
| `firefox` | `pixi-webgl-corrective` | `ref-full-unfiltered`       |   2 |   1 | `pixi-webgl-corrective` | 3540.3 ms |  2.4 ms |       31.9 ms |     57.6 ms |      2407.9 ms |   4010.9 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-100-cross0`          |   1 |   1 | `pixi-webgl-corrective` |   11.5 ms |  1.1 ms |       22.1 ms |     55.6 ms |       134.8 ms |    141.4 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-100-cross50`         |   1 |   1 | `pixi-webgl-corrective` |   20.0 ms |  1.6 ms |       20.9 ms |     51.1 ms |       136.6 ms |    148.8 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-100-cross100`        |   1 |   1 | `pixi-webgl-corrective` |   14.0 ms |  1.3 ms |        8.8 ms |     17.9 ms |        60.2 ms |     68.7 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-1000-cross0`         |   1 |   1 | `pixi-webgl-corrective` |   74.9 ms |  4.2 ms |       58.1 ms |     91.6 ms |       222.6 ms |    271.1 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-1000-cross50`        |   1 |   1 | `pixi-webgl-corrective` |   69.0 ms |  3.8 ms |       54.7 ms |     56.9 ms |       177.6 ms |    219.5 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-1000-cross100`       |   1 |   1 | `pixi-webgl-corrective` |   71.2 ms |  3.9 ms |       40.0 ms |     13.8 ms |       117.7 ms |    158.9 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-10000-cross0`        |   1 |   1 | `pixi-webgl-corrective` |  185.5 ms | 32.7 ms |      497.1 ms |    742.8 ms |      1482.8 ms |   1579.6 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-10000-cross50`       |   1 |   1 | `pixi-webgl-corrective` |  189.7 ms | 30.2 ms |      504.6 ms |    517.0 ms |      1253.9 ms |   1351.9 ms |
| `firefox` | `pixi-webgl-corrective` | `synth-10000-cross100`      |   1 |   1 | `pixi-webgl-corrective` |  187.8 ms | 30.5 ms |      442.4 ms |     37.8 ms |       715.3 ms |    809.7 ms |
| `firefox` | `pixi-webgpu`           | `synth-100-cross0`          |   2 |   1 | `canvas2d` (fallback)   |   11.2 ms |  0.7 ms |        0.2 ms |      0.7 ms |        15.5 ms |     22.1 ms |
| `firefox` | `pixi-webgpu`           | `synth-100-cross50`         |   2 |   1 | `canvas2d` (fallback)   |   11.4 ms |  0.7 ms |        0.2 ms |      0.5 ms |        22.2 ms |     27.5 ms |
| `firefox` | `pixi-webgpu`           | `synth-100-cross100`        |   2 |   1 | `canvas2d` (fallback)   |    9.9 ms |  0.6 ms |        0.2 ms |      0.5 ms |        18.7 ms |     24.0 ms |
| `firefox` | `pixi-webgpu`           | `synth-1000-cross0`         |   2 |   1 | `canvas2d` (fallback)   |   71.0 ms |  3.2 ms |        1.4 ms |      2.2 ms |        57.9 ms |    103.2 ms |
| `firefox` | `pixi-webgpu`           | `synth-1000-cross50`        |   2 |   1 | `canvas2d` (fallback)   |   69.9 ms |  3.5 ms |        1.3 ms |      1.6 ms |        52.1 ms |     96.7 ms |
| `firefox` | `pixi-webgpu`           | `synth-1000-cross100`       |   2 |   1 | `canvas2d` (fallback)   |   62.0 ms |  3.2 ms |        1.1 ms |      1.7 ms |        58.3 ms |     93.5 ms |
| `firefox` | `pixi-webgpu`           | `synth-10000-cross0`        |   2 |   1 | `canvas2d` (fallback)   |  172.5 ms | 29.3 ms |       11.5 ms |     13.2 ms |       273.9 ms |    366.3 ms |
| `firefox` | `pixi-webgpu`           | `synth-10000-cross50`       |   2 |   1 | `canvas2d` (fallback)   |  178.4 ms | 29.7 ms |       10.4 ms |     15.1 ms |       274.3 ms |    367.0 ms |
| `firefox` | `pixi-webgpu`           | `synth-10000-cross100`      |   2 |   1 | `canvas2d` (fallback)   |  178.7 ms | 31.5 ms |       11.9 ms |      9.7 ms |       280.4 ms |    371.7 ms |
| `firefox` | `pixi-webgpu`           | `main-1000-adversarial`     |   2 |   1 | `canvas2d` (fallback)   |   57.5 ms |  3.1 ms |        1.0 ms |      2.1 ms |        54.3 ms |     86.7 ms |
| `firefox` | `pixi-webgpu`           | `payload-1x`                |   2 |   1 | `canvas2d` (fallback)   |   59.6 ms |  3.3 ms |        1.3 ms |      2.0 ms |        57.6 ms |     92.5 ms |
| `firefox` | `pixi-webgpu`           | `payload-10x`               |   2 |   1 | `canvas2d` (fallback)   |  348.1 ms |  3.2 ms |        1.4 ms |      2.4 ms |       217.4 ms |    405.9 ms |
| `firefox` | `pixi-webgpu`           | `ref-compact-scope-mapping` |   2 |   1 | `canvas2d` (fallback)   |    4.8 ms |  0.4 ms |        0.1 ms |      0.3 ms |        15.0 ms |     17.2 ms |
| `firefox` | `pixi-webgpu`           | `ref-full-filtered`         |   2 |   1 | `canvas2d` (fallback)   | 3382.5 ms |  1.1 ms |        0.3 ms |      1.2 ms |      2149.7 ms |   3689.1 ms |
| `firefox` | `pixi-webgpu`           | `ref-full-unfiltered`       |   2 |   1 | `canvas2d` (fallback)   | 3355.5 ms |  1.4 ms |        0.4 ms |      1.5 ms |      2124.3 ms |   3654.2 ms |
| `firefox` | `pixi-webgpu`           | `synth-100-cross0`          |   1 |   1 | `canvas2d` (fallback)   |   21.9 ms |  1.4 ms |        0.6 ms |      1.3 ms |        24.2 ms |     39.2 ms |
| `firefox` | `pixi-webgpu`           | `synth-100-cross50`         |   1 |   1 | `canvas2d` (fallback)   |   25.6 ms |  1.3 ms |        0.4 ms |      1.1 ms |        21.3 ms |     38.8 ms |
| `firefox` | `pixi-webgpu`           | `synth-100-cross100`        |   1 |   1 | `canvas2d` (fallback)   |   18.8 ms |  1.5 ms |        0.5 ms |      0.9 ms |        30.1 ms |     41.7 ms |
| `firefox` | `pixi-webgpu`           | `synth-1000-cross0`         |   1 |   1 | `canvas2d` (fallback)   |   80.3 ms |  4.6 ms |        1.8 ms |      2.9 ms |        92.6 ms |    140.1 ms |
| `firefox` | `pixi-webgpu`           | `synth-1000-cross50`        |   1 |   1 | `canvas2d` (fallback)   |   68.8 ms |  5.9 ms |        1.3 ms |      2.1 ms |        64.8 ms |    104.6 ms |
| `firefox` | `pixi-webgpu`           | `synth-1000-cross100`       |   1 |   1 | `canvas2d` (fallback)   |   68.6 ms |  3.5 ms |        1.5 ms |      1.9 ms |        62.2 ms |    102.3 ms |
| `firefox` | `pixi-webgpu`           | `synth-10000-cross0`        |   1 |   1 | `canvas2d` (fallback)   |  206.2 ms | 34.4 ms |       16.2 ms |     15.4 ms |       326.0 ms |    439.4 ms |
| `firefox` | `pixi-webgpu`           | `synth-10000-cross50`       |   1 |   1 | `canvas2d` (fallback)   |  191.3 ms | 33.8 ms |       11.5 ms |     11.9 ms |       289.1 ms |    393.1 ms |
| `firefox` | `pixi-webgpu`           | `synth-10000-cross100`      |   1 |   1 | `canvas2d` (fallback)   |  187.1 ms | 32.3 ms |       13.3 ms |     11.6 ms |       323.6 ms |    420.7 ms |

### Resize & Update Distributions and Main-Thread Long Tasks (`main-1000`)

| Browser   | Candidate                |    Resize (p50/p95/max) | Style Update (p50/p95/max) | Selection Update (p50/p95/max) | Data Update (p50/p95/max) | 0×0 Suspend/Resume | DPR 1→2→1 | Long Tasks |
| --------- | ------------------------ | ----------------------: | -------------------------: | -----------------------------: | ------------------------: | ------------------ | --------- | ---------: |
| `chrome`  | `canvas2d`               |    8.4 / 16.8 / 16.8 ms |       7.6 / 21.4 / 21.4 ms |          16.5 / 19.2 / 19.2 ms |     62.8 / 69.7 / 69.7 ms | PASS               | PASS      |          3 |
| `chrome`  | `zrender-canvas`         |   13.2 / 20.7 / 20.7 ms |       7.6 / 17.2 / 17.2 ms |          16.7 / 16.9 / 16.9 ms |     70.3 / 79.9 / 79.9 ms | PASS               | PASS      |          2 |
| `chrome`  | `pixi-webgl`             |   41.0 / 61.9 / 61.9 ms |      29.3 / 29.9 / 29.9 ms |          16.6 / 17.3 / 17.3 ms |     90.7 / 90.8 / 90.8 ms | PASS               | PASS      |          5 |
| `chrome`  | `pixi-webgl-corrective`  |   51.4 / 72.6 / 72.6 ms |      41.9 / 44.0 / 44.0 ms |          16.5 / 17.2 / 17.2 ms |   97.7 / 107.9 / 107.9 ms | PASS               | PASS      |          5 |
| `chrome`  | `pixi-webgpu` (fallback) |   10.9 / 16.6 / 16.6 ms |      14.6 / 16.6 / 16.6 ms |          16.4 / 17.0 / 17.0 ms |     62.4 / 68.7 / 68.7 ms | PASS               | PASS      |          3 |
| `firefox` | `canvas2d`               | 18.7 / 161.8 / 161.8 ms |    69.6 / 269.7 / 269.7 ms |          16.7 / 16.8 / 16.8 ms |     66.7 / 72.7 / 72.7 ms | PASS               | PASS      |          0 |
| `firefox` | `zrender-canvas`         | 11.7 / 154.8 / 154.8 ms |    48.8 / 250.6 / 250.6 ms |          16.8 / 16.9 / 16.9 ms |     64.7 / 70.0 / 70.0 ms | PASS               | PASS      |          0 |
| `firefox` | `pixi-webgl`             |   40.9 / 55.2 / 55.2 ms |      36.3 / 45.5 / 45.5 ms |          16.6 / 16.8 / 16.8 ms |   95.7 / 108.7 / 108.7 ms | PASS               | PASS      |          0 |
| `firefox` | `pixi-webgl-corrective`  |   59.7 / 82.2 / 82.2 ms |      59.2 / 62.3 / 62.3 ms |          16.3 / 26.0 / 26.0 ms |  110.6 / 117.3 / 117.3 ms | PASS               | PASS      |          0 |
| `firefox` | `pixi-webgpu` (fallback) | 22.9 / 152.6 / 152.6 ms |    67.4 / 267.1 / 267.1 ms |          16.2 / 17.2 / 17.2 ms |     60.3 / 71.8 / 71.8 ms | PASS               | PASS      |          0 |

## 7. Resource Cleanup, Bundle Size & Bare Node Import

### 100-Cycle Create / Update / Dispose Leak Check

| Browser   | Candidate               | Active Backend          | Cycles | Leaked | Final Canvases / Listeners / Observers | Initial Heap | Final Heap |               Heap Delta | Peak Est. GPU Bytes (main-1000) |
| --------- | ----------------------- | ----------------------- | -----: | ------ | -------------------------------------- | -----------: | ---------: | -----------------------: | ------------------------------: |
| `chrome`  | `canvas2d`              | `canvas2d`              |    100 | CLEAN  | 0 / 0 / 0                              |   503.55 MiB | 200.27 MiB |              -303.28 MiB |                   0 B (0.0 KiB) |
| `chrome`  | `zrender-canvas`        | `zrender-canvas`        |    100 | CLEAN  | 0 / 0 / 0                              |   199.41 MiB |  49.98 MiB |              -149.43 MiB |                   0 B (0.0 KiB) |
| `chrome`  | `pixi-webgl`            | `pixi-webgl`            |    100 | CLEAN  | 0 / 0 / 0                              |    86.66 MiB | 157.23 MiB | +70.57 MiB (investigate) |        1,024,000 B (1000.0 KiB) |
| `chrome`  | `pixi-webgl-corrective` | `pixi-webgl-corrective` |    100 | CLEAN  | 0 / 0 / 0                              |   206.77 MiB |  65.38 MiB |              -141.39 MiB |        1,088,696 B (1063.2 KiB) |
| `chrome`  | `pixi-webgpu`           | `canvas2d` (fallback)   |    100 | CLEAN  | 0 / 0 / 0                              |    65.70 MiB |  20.52 MiB |               -45.18 MiB |                   0 B (0.0 KiB) |
| `firefox` | `canvas2d`              | `canvas2d`              |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |                   0 B (0.0 KiB) |
| `firefox` | `zrender-canvas`        | `zrender-canvas`        |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |                   0 B (0.0 KiB) |
| `firefox` | `pixi-webgl`            | `pixi-webgl`            |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |        1,024,000 B (1000.0 KiB) |
| `firefox` | `pixi-webgl-corrective` | `pixi-webgl-corrective` |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |        1,088,696 B (1063.2 KiB) |
| `firefox` | `pixi-webgpu`           | `canvas2d` (fallback)   |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |                   0 B (0.0 KiB) |

### Bare Node ESM Import & Production Bundle Sizes

- **Bare Node ESM Import**: **PASS** (candidates=5, browserGlobalsUndefined=true, corePrepareSha256=4dc7652cf86c…)
- **Total Production Bundle (`dist-app`)**: Raw 1,350,062 B (1318.4 KiB) | Gzip 395,803 B (386.5 KiB)

| Production Chunk / Asset              |              Raw Size |             Gzip Size |
| ------------------------------------- | --------------------: | --------------------: |
| `assets/app-DwekzBex.js`              | 111,332 B (108.7 KiB) |   30,891 B (30.2 KiB) |
| `assets/canvas2d-D0lo74Zg.js`         |   25,471 B (24.9 KiB) |     9,546 B (9.3 KiB) |
| `assets/pixi-gpu-DnwiKA0s.js`         | 978,270 B (955.3 KiB) | 275,840 B (269.4 KiB) |
| `assets/rolldown-runtime-XKyaHtl9.js` |       726 B (0.7 KiB) |       429 B (0.4 KiB) |
| `assets/zrender-canvas-BfvZEBxQ.js`   | 231,647 B (226.2 KiB) |   78,013 B (76.2 KiB) |
| `index.html`                          |     2,616 B (2.6 KiB) |     1,084 B (1.1 KiB) |

## 8. Exploratory Workloads (Non-Alpha)

> **EXPLORATORY ONLY (Non-Alpha / Non-Scoring)**: Dot-cloud stress and pan/zoom frame intervals inform post-alpha roadmap design only and do not gate S4 acceptance.

### Exploratory Dot Cloud Draw Submit

| Browser   | Candidate               | Dot Count | Active Backend          | Draw Submit | Status / Error |
| --------- | ----------------------- | --------: | ----------------------- | ----------: | -------------- |
| `chrome`  | `canvas2d`              |   100,000 | `canvas2d`              |     15.8 ms | ok             |
| `chrome`  | `canvas2d`              | 1,000,000 | `canvas2d`              |    395.7 ms | ok             |
| `chrome`  | `zrender-canvas`        |   100,000 | `zrender-canvas`        |      8.9 ms | ok             |
| `chrome`  | `zrender-canvas`        | 1,000,000 | `zrender-canvas`        |     70.9 ms | ok             |
| `chrome`  | `pixi-webgl`            |   100,000 | `pixi-webgl`            |     10.4 ms | ok             |
| `chrome`  | `pixi-webgl`            | 1,000,000 | `pixi-webgl`            |     61.1 ms | ok             |
| `chrome`  | `pixi-webgl-corrective` |   100,000 | `pixi-webgl-corrective` |     10.5 ms | ok             |
| `chrome`  | `pixi-webgl-corrective` | 1,000,000 | `pixi-webgl-corrective` |     71.8 ms | ok             |
| `firefox` | `canvas2d`              |   100,000 | `canvas2d`              |      8.6 ms | ok             |
| `firefox` | `canvas2d`              | 1,000,000 | `canvas2d`              |    158.4 ms | ok             |
| `firefox` | `zrender-canvas`        |   100,000 | `zrender-canvas`        |      8.4 ms | ok             |
| `firefox` | `zrender-canvas`        | 1,000,000 | `zrender-canvas`        |     75.0 ms | ok             |
| `firefox` | `pixi-webgl`            |   100,000 | `pixi-webgl`            |      9.9 ms | ok             |
| `firefox` | `pixi-webgl`            | 1,000,000 | `pixi-webgl`            |     64.0 ms | ok             |
| `firefox` | `pixi-webgl-corrective` |   100,000 | `pixi-webgl-corrective` |     10.9 ms | ok             |
| `firefox` | `pixi-webgl-corrective` | 1,000,000 | `pixi-webgl-corrective` |     67.6 ms | ok             |

### Exploratory Pan / Zoom Frame Intervals (`main-1000`)

| Browser   | Candidate               | Frames | Frame Interval (p50 / p95 / max) | Status / Error |
| --------- | ----------------------- | -----: | -------------------------------: | -------------- |
| `chrome`  | `canvas2d`              |     60 |            16.7 / 17.2 / 24.5 ms | ok             |
| `chrome`  | `zrender-canvas`        |     60 |            17.1 / 18.0 / 27.3 ms | ok             |
| `chrome`  | `pixi-webgl`            |     60 |            17.2 / 18.3 / 24.0 ms | ok             |
| `chrome`  | `pixi-webgl-corrective` |     60 |            17.3 / 18.1 / 24.4 ms | ok             |
| `firefox` | `canvas2d`              |     60 |            29.4 / 52.0 / 73.1 ms | ok             |
| `firefox` | `zrender-canvas`        |     60 |           33.8 / 66.8 / 771.7 ms | ok             |
| `firefox` | `pixi-webgl`            |     60 |            16.6 / 17.3 / 50.5 ms | ok             |
| `firefox` | `pixi-webgl-corrective` |     60 |            16.6 / 24.5 / 44.2 ms | ok             |

## 9. Reproduction & Maintainer Hardware-Scoring Handoff

### 1. Build Core, Benchmark Harness & Production SPA

```bash
npm run build --workspace @synvista/core
(cd experiments/renderer-benchmark && npm run build && npm run build:app)
```

### 2. Diagnostic Verification Capture (Headless / Software, Non-Scoring)

```bash
npm run benchmark -- --mode quick --headless --allow-software-diagnostic --browsers chrome,firefox --out .local/renderer-benchmark/diag-quick
```

### 3. Maintainer Hardware-Accelerated Scoring Run (Ryzen AI MAX+ 395 Desktop Session)

Run inside a native desktop graphical session (`DISPLAY` or `WAYLAND_DISPLAY` set, Radeon 8060S Mesa driver active, native Chrome & Firefox installed, **without** `--allow-software-diagnostic`):

```bash
npm run benchmark -- --mode full --headed --browsers chrome,firefox --out .local/renderer-benchmark/hw-full
```

### 4. Independent Readback Audit & Report Generation

```bash
node experiments/renderer-benchmark/scripts/audit.mjs <evidenceDir> --write-report experiments/renderer-benchmark/REPORT.md
```
