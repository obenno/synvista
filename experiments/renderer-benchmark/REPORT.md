# SynVista T08 (S4) Renderer Benchmark Report

## 1. Executive Status & Recommendation

- **Decision Status**: `BLOCKED_ENVIRONMENT`
- **Recommended Candidate**: **None (no candidate qualifies yet)**
- **Governance & Scope**: **T09 owns production backend acceptance.** This T08 report is an independent readback audit over sealed evidence; **no targets were silently relaxed**, and diagnostic/software runs never confer S4 baseline qualification.
- **Integrity Verified**: `true` (mode: `quick`, audited: `2026-12-06T05:11:55.816Z`)
- **Hardware Baseline Eligible**: `false`
- **Frozen Plan SHA-256**: `5f60d869e24073ac912f64fb6e7d040922e596c9dd2ddd611522595c787aa3d3`
- **S4 Budgets (p95 + uncertainty)**: First Display <= 1000 ms (30 fresh-instance runs) | Hover <= 50 ms (5 runs × 200) | Pointer/Keyboard/API Select <= 100 ms (5 runs × 100) | Cleanup 100 cycles

### Active Environment / Calibration Blockers

- `hardware-acceleration-unverified:chrome:no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty,software-webgl-renderer:ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`
- `chrome:no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty`
- `chrome:software-webgl-renderer:ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`
- `hardware-acceleration-unverified:firefox:no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty,webgl-context-null-or-unsupported`
- `firefox:no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty`
- `firefox:webgl-context-null-or-unsupported`
- `calibration-failed-or-missing:firefox:no-compositor-presentation-evidence`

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
| Display / Refresh / DPR   | none (headless/tty) / n/a / DPR 2                                                                                                                                           |
| Power Mode                | `balanced`                                                                                                                                                                  |
| Node / Git Commit         | `v24.19.0` / `c5229e179676c043e51283c2da6cf7c9c71a34e3`                                                                                                                     |
| Library Versions          | `@synvista/core@0.0.0`, `zrender@6.1.0`, `pixi.js@8.23.0`                                                                                                                   |
| Lockfile SHA-256          | `0591065f6ead6836af4bb79ebd01626d2d291d25ccec8e7cc96c3688478168ac`                                                                                                          |
| Workload Catalog SHA-256  | `3aa67655f292ad5a35aa30bc1c5cf451c9da37cb72714bc9eb199617cd7dca59`                                                                                                          |
| Core `prepare.js` SHA-256 | `4dc7652cf86c9a8819793b1bb9bcb24b8bb7b915658d3ee5e6923d8c37a78ccb`                                                                                                          |

### Browser Inventory

| Browser   | Channel          | Version                                         | Binary Path                                     | Launch Args                                            | HW Accel Verified | Blocked Reasons                                                                                                                                                                    |
| --------- | ---------------- | ----------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------ | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chrome`  | `native-chrome`  | `Chrome/156.0.8078.47`                          | `/opt/google/chrome/google-chrome`              | `--no-first-run --no-default-browser-check --headless` | `false`           | no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty; software-webgl-renderer:ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver) |
| `firefox` | `native-firefox` | `161.0 (buildID=20261124132728, snap-rev=9269)` | `/snap/firefox/current/usr/lib/firefox/firefox` | `-headless`                                            | `false`           | no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty; webgl-context-null-or-unsupported                                                                                    |

### Active Backend & Hardware Acceleration Status

| Browser   | Candidate               | Requested Backend       | Active Backend          | Supported | HW Accelerated | WebGL Renderer / Unsupported Reason                                                                  |
| --------- | ----------------------- | ----------------------- | ----------------------- | --------- | -------------- | ---------------------------------------------------------------------------------------------------- |
| `chrome`  | `canvas2d`              | `canvas2d`              | `canvas2d`              | `true`    | `n/a`          | n/a                                                                                                  |
| `chrome`  | `zrender-canvas`        | `zrender-canvas`        | `zrender-canvas`        | `true`    | `n/a`          | n/a                                                                                                  |
| `chrome`  | `pixi-webgl`            | `pixi-webgl`            | `pixi-webgl`            | `true`    | `false`        | ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)         |
| `chrome`  | `pixi-webgl-corrective` | `pixi-webgl-corrective` | `pixi-webgl-corrective` | `true`    | `false`        | ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)         |
| `chrome`  | `pixi-webgpu`           | `pixi-webgpu`           | `canvas2d`              | `false`   | `n/a`          | navigator.gpu.requestAdapter() returned null                                                         |
| `firefox` | `canvas2d`              | `canvas2d`              | `canvas2d`              | `true`    | `n/a`          | n/a                                                                                                  |
| `firefox` | `zrender-canvas`        | `zrender-canvas`        | `zrender-canvas`        | `true`    | `n/a`          | n/a                                                                                                  |
| `firefox` | `pixi-webgl`            | `pixi-webgl`            | `canvas2d`              | `false`   | `n/a`          | PixiJS WebGLRenderer init failed: This browser does not support WebGL. Try using the canvas renderer |
| `firefox` | `pixi-webgl-corrective` | `pixi-webgl-corrective` | `canvas2d`              | `false`   | `n/a`          | PixiJS WebGLRenderer init failed: This browser does not support WebGL. Try using the canvas renderer |
| `firefox` | `pixi-webgpu`           | `pixi-webgpu`           | `canvas2d`              | `false`   | `n/a`          | navigator.gpu is unavailable without experimental flags                                              |

### Verified `complete.json` SHA-256 Inventory

| Evidence File                                 | Verified SHA-256                                                   |
| --------------------------------------------- | ------------------------------------------------------------------ |
| `plan.json`                                   | `5f60d869e24073ac912f64fb6e7d040922e596c9dd2ddd611522595c787aa3d3` |
| `runs.jsonl`                                  | `2310bf5e3278136641d2849ca696741fddb98f99f976e8d9ce6427802b7e9931` |
| `correctness.json`                            | `c8297c0c6cd11316f55fda2c4944802e95aae3c7164c114f6ee2d4329acf64a0` |
| `calibration.json`                            | `b1e84b0ec28bf83dee1008611714f7f5c8e6ce46a1eb566101a705402d726fa3` |
| `bundle-import.json`                          | `8d0f06a3e1e25d726355f784cf244fc1e78dc85a8b045c37f24ac02e8162ef90` |
| `cleanup.json`                                | `aaf9f50a06cf87c78f668355ed31aa23c0ac7cfc9806eda59cddacc2e666f67b` |
| `exploratory.json`                            | `f77a7eabbacf2b82f920f593741f6d65283a8d3db39c28c7e1bf3378e83be384` |
| `calibration/chrome-delay-0-sample-0.json`    | `c0111fd836dbdbb4d156004ae9e31faf39c951b22985f901f5a1bee8d2135163` |
| `calibration/chrome-delay-0-sample-1.json`    | `7d6069316dfb4c6865bf9859f9fefca5c3c7e61863a889fda44080f23dd495a0` |
| `calibration/chrome-delay-0-sample-2.json`    | `efeda4986c87520ec9528d5e3f6fd4f9fd4dd970c40f815e88e9668f49db26ce` |
| `calibration/chrome-delay-100-sample-0.json`  | `5d466ce84704af2210ad4e0403b5d067a2282d734bcb3248aab17afb04862abf` |
| `calibration/chrome-delay-100-sample-1.json`  | `b51e5291a756e4e3c6681a898b4990cb5e899e15f2956640701f14e3e2ccdd62` |
| `calibration/chrome-delay-100-sample-2.json`  | `0876c49d679dbaf267c75a3398db1a3bfd7ec3d6d49c4fdf680f897976cdeeca` |
| `calibration/chrome-delay-50-sample-0.json`   | `63ceb3e2481e532ba6ea3552ae38112ffcf2a4782a441e0dffdf47fdc1fd3aa2` |
| `calibration/chrome-delay-50-sample-1.json`   | `a997340e841ea28e386fc5e4424f2eb7a07d8c28a73b7e5bce427fc3256fb40e` |
| `calibration/chrome-delay-50-sample-2.json`   | `a8e23884522ad8f7c33d7b69f6777f3ca4fd392154acb3cb9266f02b72e4b786` |
| `calibration/firefox-delay-0-sample-0.json`   | `4c7a3b9b165d14469a25b1cb08ba24aec6a0239c76facfb7a99a02e0597a9354` |
| `calibration/firefox-delay-0-sample-1.json`   | `8ef1a94228f5026d732782b5255982622b94e9142f9c60dc4096e8a9c5b4317b` |
| `calibration/firefox-delay-0-sample-2.json`   | `4c373431053c8c222af79bf9ee3d0d7112b99219df770b33642736a84e3eefc3` |
| `calibration/firefox-delay-100-sample-0.json` | `82a4fa50f5cbb094f2e14c9165ddc0a6a718c54d0ccdffe3e4c2ef51a909ccd8` |
| `calibration/firefox-delay-100-sample-1.json` | `e7d4f3f60ca6e97441acf13060a1fbbde0ad027b57be83d0d4f99bba00492514` |
| `calibration/firefox-delay-100-sample-2.json` | `8a855b8c6e4c5465afe993309deca414fb10f359b44d59ba481c9b7b9fda68ae` |
| `calibration/firefox-delay-50-sample-0.json`  | `5ee6a2b9e4d870446c4cf2d1c606d37c233e0b26c5276ea2b9f58c692d562c1c` |
| `calibration/firefox-delay-50-sample-1.json`  | `a882597e2f08d429569d9bd280ea159c96069f78b1e5f2877802874c40d65923` |
| `calibration/firefox-delay-50-sample-2.json`  | `fb96e196e5f06fc2a5bca31b5d73d6d500e6342b5c6b6b5eb1c68fc032e7f64b` |

## 3. Presentation Timing Calibration

| Browser   | Method                                  | Compositor Evidence | Frame Interval | Slope | Max Uncertainty (±U) | Status | Blocked Reasons                     |
| --------- | --------------------------------------- | ------------------- | -------------: | ----: | -------------------: | ------ | ----------------------------------- |
| `chrome`  | `chrome-cdp-compositor-trace`           | `true`              |       16.67 ms | 1.003 |            ±12.49 ms | PASS   | none                                |
| `firefox` | `firefox-raf-proxy-no-compositor-trace` | `false`             |       16.67 ms | 1.001 |            ±16.57 ms | FAIL   | no-compositor-presentation-evidence |

### Calibration Delay Points

| Browser   | Target Delay | Measured Delay |   Bias | Uncertainty (±U) | Samples | Pass | Trace Ref                                     |
| --------- | -----------: | -------------: | -----: | ---------------: | ------: | ---- | --------------------------------------------- |
| `chrome`  |       0.0 ms |         1.8 ms | 1.8 ms |        ±12.49 ms |       3 | PASS | `calibration/chrome-delay-0-sample-0.json`    |
| `chrome`  |      50.0 ms |        52.1 ms | 2.1 ms |         ±8.94 ms |       3 | PASS | `calibration/chrome-delay-50-sample-0.json`   |
| `chrome`  |     100.0 ms |       102.2 ms | 2.2 ms |         ±8.70 ms |       3 | PASS | `calibration/chrome-delay-100-sample-0.json`  |
| `firefox` |       0.0 ms |         0.2 ms | 0.2 ms |        ±16.57 ms |       3 | FAIL | `calibration/firefox-delay-0-sample-0.json`   |
| `firefox` |      50.0 ms |        50.3 ms | 0.3 ms |         ±8.37 ms |       3 | FAIL | `calibration/firefox-delay-50-sample-0.json`  |
| `firefox` |     100.0 ms |       100.4 ms | 0.4 ms |         ±8.37 ms |       3 | FAIL | `calibration/firefox-delay-100-sample-0.json` |

> **Firefox Presentation-Evidence Limitation**: Unprivileged Firefox WebDriver lacks compositor swap presentation timestamps (EventTiming is 8 ms quantized and rAF-only proxies do not prove display presentation). S4 scored acceptance on Firefox requires Gecko Profiler compositor markers or high-FPS optical capture.

## 4. Correctness Admission Matrix

| Browser   | Candidate               | Requested → Active Backend                         | Scenarios Passed | Exact | Picking (Fails/Probes) | Raster (Pass / Failed Non-Edge Px) | Lifecycle | Accessibility |
| --------- | ----------------------- | -------------------------------------------------- | ---------------: | ----: | ---------------------: | ---------------------------------: | --------: | ------------: |
| `chrome`  | `canvas2d`              | `canvas2d` → `canvas2d`                            |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `chrome`  | `zrender-canvas`        | `zrender-canvas` → `zrender-canvas`                |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `chrome`  | `pixi-webgl`            | `pixi-webgl` → `pixi-webgl`                        |              3/9 |   9/9 |                  0/642 |                   3/9 (546,422 px) |       9/9 |           9/9 |
| `chrome`  | `pixi-webgl-corrective` | `pixi-webgl-corrective` → `pixi-webgl-corrective`  |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `chrome`  | `pixi-webgpu`           | `pixi-webgpu` → `canvas2d` (UNSUPPORTED)           |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `firefox` | `canvas2d`              | `canvas2d` → `canvas2d`                            |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `firefox` | `zrender-canvas`        | `zrender-canvas` → `zrender-canvas`                |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `firefox` | `pixi-webgl`            | `pixi-webgl` → `canvas2d` (UNSUPPORTED)            |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `firefox` | `pixi-webgl-corrective` | `pixi-webgl-corrective` → `canvas2d` (UNSUPPORTED) |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |
| `firefox` | `pixi-webgpu`           | `pixi-webgpu` → `canvas2d` (UNSUPPORTED)           |              9/9 |   9/9 |                  0/642 |                         9/9 (0 px) |       9/9 |           9/9 |

### PixiJS Earcut Self-Crossing Verification

- **Raw `pixi-webgl` (`pixi.js@8.23.0`, Earcut)**: 3/9 raster passes, **546,422 total failed non-edge pixels** (50 interior witness failures) across `edge-cases` (171,589 px), `block-only-dataset` (85,928 px), `ref-compact-eligible-reverse-unequal` (131,393 px), `main-1000` (42,222 px), `ref-full-filtered` (49,351 px), `ref-full-unfiltered` (65,939 px).
- **Corrective `pixi-webgl-corrective` (lobe decomposition)**: 9/9 raster passes, **0 total failed non-edge pixels** (0 interior witness failures, 0 seam holes).

### Compact & Full Arabidopsis Reference Scenes

| Browser   | Candidate               | Scenario                               | Dataset                    | Blocks / Eligible / Obs | Active Backend          | Pass          | Failed Non-Edge Px |
| --------- | ----------------------- | -------------------------------------- | -------------------------- | ----------------------- | ----------------------- | ------------- | -----------------: |
| `chrome`  | `canvas2d`              | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | PASS          |                  0 |
| `chrome`  | `canvas2d`              | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | PASS          |                  0 |
| `chrome`  | `canvas2d`              | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | PASS          |                  0 |
| `chrome`  | `canvas2d`              | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | PASS          |                  0 |
| `chrome`  | `canvas2d`              | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | PASS          |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `zrender-canvas`        | PASS          |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `zrender-canvas`        | PASS          |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `zrender-canvas`        | PASS          |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `zrender-canvas`        | PASS          |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `zrender-canvas`        | PASS          |                  0 |
| `chrome`  | `pixi-webgl`            | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `pixi-webgl`            | FAIL          |            131,393 |
| `chrome`  | `pixi-webgl`            | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `pixi-webgl`            | PASS          |                  0 |
| `chrome`  | `pixi-webgl`            | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `pixi-webgl`            | PASS          |                  0 |
| `chrome`  | `pixi-webgl`            | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `pixi-webgl`            | FAIL          |             49,351 |
| `chrome`  | `pixi-webgl`            | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `pixi-webgl`            | FAIL          |             65,939 |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `pixi-webgl-corrective` | PASS          |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `canvas2d`              | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | PASS          |                  0 |
| `firefox` | `canvas2d`              | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | PASS          |                  0 |
| `firefox` | `canvas2d`              | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | PASS          |                  0 |
| `firefox` | `canvas2d`              | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | PASS          |                  0 |
| `firefox` | `canvas2d`              | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | PASS          |                  0 |
| `firefox` | `zrender-canvas`        | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `zrender-canvas`        | PASS          |                  0 |
| `firefox` | `zrender-canvas`        | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `zrender-canvas`        | PASS          |                  0 |
| `firefox` | `zrender-canvas`        | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `zrender-canvas`        | PASS          |                  0 |
| `firefox` | `zrender-canvas`        | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `zrender-canvas`        | PASS          |                  0 |
| `firefox` | `zrender-canvas`        | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `zrender-canvas`        | PASS          |                  0 |
| `firefox` | `pixi-webgl`            | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgl`            | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgl`            | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgl`            | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgl`            | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d` (fallback)   | FALLBACK PASS |                  0 |

## 5. Decision Matrix (Scored Baseline)

> **HARDWARE BASELINE BLOCKED**: All scored baseline timing columns below are strictly `n/a` because hardware acceleration, clean git provenance, and/or compositor presentation calibration were not verified on native desktop browsers.

| Candidate               | Qualifies | Browser   | 1st Display p95 (+U) / max / fails | Hover worst-run p95 (+U) | Pointer Select worst-run p95 (+U) | Keyboard Select worst-run p95 (+U) | API Select worst-run p95 (+U) | Failed Gates                                                                                                                                                                                                |
| ----------------------- | --------- | --------- | ---------------------------------: | -----------------------: | --------------------------------: | ---------------------------------: | ----------------------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canvas2d`              | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:firstDisplay:insufficient-scored-runs(0<30); chrome:hover:insufficient-runs(0<5); chrome:pointerSelect:insufficient-runs(0<5) (+7 more)                          |
| `canvas2d`              | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:firstDisplay:insufficient-scored-runs(0<30); chrome:hover:insufficient-runs(0<5); chrome:pointerSelect:insufficient-runs(0<5) (+7 more)                          |
| `zrender-canvas`        | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:firstDisplay:insufficient-scored-runs(0<30); chrome:hover:insufficient-runs(0<5); chrome:pointerSelect:insufficient-runs(0<5) (+7 more)                          |
| `zrender-canvas`        | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:firstDisplay:insufficient-scored-runs(0<30); chrome:hover:insufficient-runs(0<5); chrome:pointerSelect:insufficient-runs(0<5) (+7 more)                          |
| `pixi-webgl`            | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; firefox:cleanup-backend-mismatch(active=canvas2d); firefox:requested-backend-unsupported(active=canvas2d); chrome:edge-cases:correctness-failed (+23 more)              |
| `pixi-webgl`            | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; firefox:cleanup-backend-mismatch(active=canvas2d); firefox:requested-backend-unsupported(active=canvas2d); chrome:edge-cases:correctness-failed (+23 more)              |
| `pixi-webgl-corrective` | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; firefox:cleanup-backend-mismatch(active=canvas2d); firefox:requested-backend-unsupported(active=canvas2d); chrome:firstDisplay:insufficient-scored-runs(0<30) (+9 more) |
| `pixi-webgl-corrective` | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; firefox:cleanup-backend-mismatch(active=canvas2d); firefox:requested-backend-unsupported(active=canvas2d); chrome:firstDisplay:insufficient-scored-runs(0<30) (+9 more) |
| `pixi-webgpu`           | FAIL      | `chrome`  |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:cleanup-backend-mismatch(active=canvas2d); firefox:cleanup-backend-mismatch(active=canvas2d); chrome:requested-backend-unsupported(active=canvas2d) (+11 more)   |
| `pixi-webgpu`           | FAIL      | `firefox` |                                n/a |                      n/a |                               n/a |                                n/a |                           n/a | environment-or-calibration-blocked; chrome:cleanup-backend-mismatch(active=canvas2d); firefox:cleanup-backend-mismatch(active=canvas2d); chrome:requested-backend-unsupported(active=canvas2d) (+11 more)   |

## 6. Diagnostic Timing Breakdown (Non-Scoring)

> **NON-SCORING DIAGNOSTIC DATA**: Values below reflect software/headless/quick diagnostic captures (or supplementary stage breakdowns) and are **never** used to pass S4 baseline acceptance.

### Per-Stage First-Display Breakdown (`main-1000`, Shared Prepared Dataset, p50 ms)

| Browser   | Candidate               | Active Backend          |   n | parseMs | validateDetachMs | fingerprintMs | indexBuildMs | summaryMs | layoutMs | geometryPrepMs | rendererInitMs | drawSubmitMs | semanticControlsMs | presentationMs | firstUsableDisplayFromValidatedMs | firstUsableDisplayRawMs | coldModuleLoadMs |
| --------- | ----------------------- | ----------------------- | --: | ------: | ---------------: | ------------: | -----------: | --------: | -------: | -------------: | -------------: | -----------: | -----------------: | -------------: | --------------------------------: | ----------------------: | ---------------: |
| `chrome`  | `canvas2d`              | `canvas2d`              |   3 |     2.1 |             31.2 |          20.5 |          1.9 |       0.3 |      3.8 |            0.9 |            1.7 |          3.8 |               11.8 |          196.7 |                             242.0 |                   275.4 |              0.4 |
| `chrome`  | `zrender-canvas`        | `zrender-canvas`        |   3 |     2.2 |             34.9 |          23.6 |          2.0 |       0.4 |      4.4 |            2.1 |            2.1 |         10.1 |               13.0 |          197.2 |                             261.0 |                   295.6 |              7.5 |
| `chrome`  | `pixi-webgl`            | `pixi-webgl`            |   3 |     2.1 |             35.1 |          19.7 |          1.9 |       0.3 |      4.4 |           18.9 |           28.9 |         51.9 |               12.4 |            0.2 |                             139.1 |                   174.4 |              0.3 |
| `chrome`  | `pixi-webgl-corrective` | `pixi-webgl-corrective` |   3 |     2.3 |             35.0 |          19.2 |          2.1 |       0.3 |      4.3 |           59.7 |           39.4 |        102.5 |               12.1 |            0.3 |                             242.4 |                   278.4 |              0.6 |
| `chrome`  | `pixi-webgpu`           | `canvas2d` (fallback)   |   3 |     2.1 |             34.0 |          20.5 |          1.9 |       0.3 |      4.0 |            1.1 |           65.1 |          4.0 |               12.1 |            2.6 |                             112.8 |                   150.0 |              0.4 |
| `firefox` | `canvas2d`              | `canvas2d`              |   3 |     1.1 |             38.6 |          25.3 |          2.8 |       0.9 |      3.9 |            1.1 |            0.8 |         87.0 |               11.1 |            0.1 |                             134.2 |                   174.0 |              0.2 |
| `firefox` | `zrender-canvas`        | `zrender-canvas`        |   3 |     1.1 |             37.6 |          25.4 |          2.8 |       0.9 |      4.2 |            2.2 |            1.0 |         97.7 |               11.5 |            0.2 |                             166.0 |                   203.9 |             17.4 |
| `firefox` | `pixi-webgl`            | `canvas2d` (fallback)   |   3 |     1.1 |             34.4 |          25.7 |          2.9 |       1.0 |      3.7 |            1.5 |           11.8 |         91.0 |               10.3 |            0.2 |                             158.3 |                   193.9 |              0.2 |
| `firefox` | `pixi-webgl-corrective` | `canvas2d` (fallback)   |   3 |     1.1 |             36.1 |          25.1 |          2.7 |       0.8 |      3.6 |            1.3 |           11.8 |         93.0 |               11.8 |            0.2 |                             148.8 |                   187.1 |              0.2 |
| `firefox` | `pixi-webgpu`           | `canvas2d` (fallback)   |   3 |     1.4 |             36.5 |          25.0 |          2.9 |       0.9 |      3.8 |            1.5 |            6.2 |         95.0 |               10.8 |            0.2 |                             148.1 |                   186.6 |              0.2 |

### Shared vs Independent Preparation (`main-1000`, per-run p50 ms)

| Browser   | Candidate                          | Shared Prep Sum (p50) | Indep Prep Sum (p50) | Prep Delta (Indep − Shared) | Shared From-Validated | Indep From-Validated | Shared Raw | Indep Raw | Raw Presentation Delta |
| --------- | ---------------------------------- | --------------------: | -------------------: | --------------------------: | --------------------: | -------------------: | ---------: | --------: | ---------------------: |
| `chrome`  | `canvas2d`                         |               53.4 ms |              98.4 ms |                    +45.0 ms |              242.0 ms |             259.4 ms |   275.4 ms |  317.5 ms |               +42.1 ms |
| `chrome`  | `zrender-canvas`                   |               61.0 ms |              99.2 ms |                    +38.2 ms |              261.0 ms |             261.9 ms |   295.6 ms |  322.5 ms |               +27.0 ms |
| `chrome`  | `pixi-webgl`                       |               56.9 ms |              94.9 ms |                    +37.9 ms |              139.1 ms |             161.4 ms |   174.4 ms |  218.9 ms |               +44.4 ms |
| `chrome`  | `pixi-webgl-corrective`            |               56.7 ms |             104.7 ms |                    +48.0 ms |              242.4 ms |             255.5 ms |   278.4 ms |  314.6 ms |               +36.2 ms |
| `chrome`  | `pixi-webgpu` (fallback)           |               56.9 ms |              98.3 ms |                    +41.4 ms |              112.8 ms |             140.2 ms |   150.0 ms |  197.7 ms |               +47.7 ms |
| `firefox` | `canvas2d`                         |               67.6 ms |             132.7 ms |                    +65.1 ms |              134.2 ms |             161.9 ms |   174.0 ms |  241.8 ms |               +67.8 ms |
| `firefox` | `zrender-canvas`                   |               66.1 ms |             139.9 ms |                    +73.8 ms |              166.0 ms |             205.2 ms |   203.9 ms |  284.4 ms |               +80.6 ms |
| `firefox` | `pixi-webgl` (fallback)            |               66.8 ms |             133.6 ms |                    +66.8 ms |              158.3 ms |             175.9 ms |   193.9 ms |  254.9 ms |               +61.0 ms |
| `firefox` | `pixi-webgl-corrective` (fallback) |               65.2 ms |             128.4 ms |                    +63.2 ms |              148.8 ms |             170.8 ms |   187.1 ms |  246.5 ms |               +59.4 ms |
| `firefox` | `pixi-webgpu` (fallback)           |               67.9 ms |             129.7 ms |                    +61.9 ms |              148.1 ms |             171.3 ms |   186.6 ms |  246.6 ms |               +60.0 ms |

### Diagnostic Interaction Latencies (`main-1000`, p50 / p95 / max ms)

| Browser   | Candidate                          | Runs (Lanes)   |                    Hover |           Pointer Select |          Keyboard Select |               API Select |              No-Op |
| --------- | ---------------------------------- | -------------- | -----------------------: | -----------------------: | -----------------------: | -----------------------: | -----------------: |
| `chrome`  | `canvas2d`                         | 1 (diagnostic) |    46.0 / 48.1 / 48.5 ms |    48.0 / 87.3 / 87.3 ms |    47.3 / 51.9 / 51.9 ms |     2.7 / 13.6 / 13.6 ms | 0.1 / 2.6 / 2.6 ms |
| `chrome`  | `zrender-canvas`                   | 1 (diagnostic) |    50.2 / 53.3 / 60.1 ms |    51.6 / 52.7 / 52.7 ms |    50.5 / 54.3 / 54.3 ms |     2.4 / 50.2 / 50.2 ms | 0.1 / 2.2 / 2.2 ms |
| `chrome`  | `pixi-webgl`                       | 1 (diagnostic) | 238.6 / 243.3 / 253.1 ms | 464.4 / 486.1 / 486.1 ms | 242.5 / 251.7 / 251.7 ms |       1.6 / 4.5 / 4.5 ms | 0.1 / 3.1 / 3.1 ms |
| `chrome`  | `pixi-webgl-corrective`            | 1 (diagnostic) | 123.0 / 128.7 / 134.1 ms | 234.6 / 245.3 / 245.3 ms |  13.8 / 136.3 / 136.3 ms | 132.1 / 144.5 / 144.5 ms | 0.1 / 2.9 / 2.9 ms |
| `chrome`  | `pixi-webgpu` (fallback)           | 1 (fallback)   |    47.6 / 51.5 / 51.9 ms |    49.5 / 91.8 / 91.8 ms |    52.7 / 55.3 / 55.3 ms |     2.4 / 51.2 / 51.2 ms | 0.1 / 2.5 / 2.5 ms |
| `firefox` | `canvas2d`                         | 1 (diagnostic) |   59.0 / 76.6 / 103.4 ms |    60.9 / 66.1 / 66.1 ms |    56.3 / 58.0 / 58.0 ms |    44.9 / 45.7 / 45.7 ms | 0.1 / 2.6 / 2.6 ms |
| `firefox` | `zrender-canvas`                   | 1 (diagnostic) |    60.0 / 76.2 / 76.6 ms |    59.2 / 69.6 / 69.6 ms |    56.8 / 73.0 / 73.0 ms |    46.4 / 50.1 / 50.1 ms | 0.1 / 2.8 / 2.8 ms |
| `firefox` | `pixi-webgl` (fallback)            | 1 (fallback)   |    58.9 / 60.5 / 62.4 ms |    62.9 / 74.1 / 74.1 ms |    56.6 / 73.0 / 73.0 ms |    46.8 / 53.7 / 53.7 ms | 0.1 / 3.6 / 3.6 ms |
| `firefox` | `pixi-webgl-corrective` (fallback) | 1 (fallback)   |    59.0 / 74.2 / 78.0 ms |    61.3 / 64.1 / 64.1 ms |    56.6 / 71.9 / 71.9 ms |    45.0 / 60.0 / 60.0 ms | 0.2 / 4.2 / 4.2 ms |
| `firefox` | `pixi-webgpu` (fallback)           | 1 (fallback)   |    59.3 / 61.7 / 71.1 ms |    62.0 / 67.3 / 67.3 ms |    56.9 / 72.2 / 72.2 ms |    45.4 / 53.4 / 53.4 ms | 0.1 / 3.0 / 3.0 ms |

### Semantic Commit Latencies (Separate from Presentation, `main-1000`, p50 / p95 / max ms)

| Browser   | Candidate               |          Hover Commit |        Pointer Commit |       Keyboard Commit |            API Commit |
| --------- | ----------------------- | --------------------: | --------------------: | --------------------: | --------------------: |
| `chrome`  | `canvas2d`              |    1.0 / 1.2 / 1.4 ms |    0.9 / 1.0 / 1.0 ms |    0.8 / 1.3 / 1.3 ms |    1.2 / 1.4 / 1.4 ms |
| `chrome`  | `zrender-canvas`        |    1.8 / 4.5 / 4.7 ms |    1.8 / 2.2 / 2.2 ms |    1.7 / 2.2 / 2.2 ms |    1.8 / 2.4 / 2.4 ms |
| `chrome`  | `pixi-webgl`            |    0.8 / 2.7 / 2.8 ms |    0.7 / 1.2 / 1.2 ms |    0.8 / 1.3 / 1.3 ms |    0.9 / 1.2 / 1.2 ms |
| `chrome`  | `pixi-webgl-corrective` |    3.0 / 4.8 / 5.7 ms |    2.8 / 3.4 / 3.4 ms |    3.3 / 3.8 / 3.8 ms |    3.1 / 3.9 / 3.9 ms |
| `chrome`  | `pixi-webgpu`           |    0.7 / 1.3 / 1.3 ms |    0.9 / 1.1 / 1.1 ms |    0.8 / 1.2 / 1.2 ms |    0.8 / 1.4 / 1.4 ms |
| `firefox` | `canvas2d`              | 45.2 / 61.2 / 67.4 ms | 44.6 / 52.7 / 52.7 ms | 43.8 / 44.6 / 44.6 ms | 43.3 / 44.0 / 44.0 ms |
| `firefox` | `zrender-canvas`        | 47.2 / 54.0 / 54.4 ms | 46.6 / 50.4 / 50.4 ms | 44.4 / 55.0 / 55.0 ms | 44.8 / 48.4 / 48.4 ms |
| `firefox` | `pixi-webgl`            | 43.0 / 49.0 / 49.2 ms | 45.4 / 52.4 / 52.4 ms | 43.7 / 57.8 / 57.8 ms | 45.2 / 51.9 / 51.9 ms |
| `firefox` | `pixi-webgl-corrective` | 45.6 / 57.8 / 58.6 ms | 44.9 / 47.5 / 47.5 ms | 44.2 / 49.3 / 49.3 ms | 43.4 / 58.6 / 58.6 ms |
| `firefox` | `pixi-webgpu`           | 45.2 / 52.6 / 59.5 ms | 44.0 / 52.5 / 52.5 ms | 44.3 / 59.9 / 59.9 ms | 43.8 / 51.8 / 51.8 ms |

### Degraded Canvas Fallback Timing (Reported Separately)

| Browser   | Requested Candidate     | Active Fallback Backend | 1st Display From-Validated (p50) | 1st Display Raw (p50) |   Hover (p50/p95/max) | Pointer Select (p50/p95/max) |
| --------- | ----------------------- | ----------------------- | -------------------------------: | --------------------: | --------------------: | ---------------------------: |
| `chrome`  | `pixi-webgpu`           | `canvas2d`              |                         112.8 ms |              150.0 ms | 47.6 / 51.5 / 51.9 ms |        49.5 / 91.8 / 91.8 ms |
| `firefox` | `pixi-webgl`            | `canvas2d`              |                         158.3 ms |              193.9 ms | 58.9 / 60.5 / 62.4 ms |        62.9 / 74.1 / 74.1 ms |
| `firefox` | `pixi-webgl-corrective` | `canvas2d`              |                         148.8 ms |              187.1 ms | 59.0 / 74.2 / 78.0 ms |        61.3 / 64.1 / 64.1 ms |
| `firefox` | `pixi-webgpu`           | `canvas2d`              |                         148.1 ms |              186.6 ms | 59.3 / 61.7 / 71.1 ms |        62.0 / 67.3 / 67.3 ms |

### Resize & Update Distributions and Main-Thread Long Tasks (`main-1000`)

| Browser   | Candidate                          |     Resize (p50/p95/max) | Style Update (p50/p95/max) | Selection Update (p50/p95/max) | Data Update (p50/p95/max) | 0×0 Suspend/Resume | DPR 1→2→1 | Long Tasks |
| --------- | ---------------------------------- | -----------------------: | -------------------------: | -----------------------------: | ------------------------: | ------------------ | --------- | ---------: |
| `chrome`  | `canvas2d`                         |  87.1 / 104.1 / 104.1 ms |      22.7 / 51.7 / 51.7 ms |          16.9 / 22.7 / 22.7 ms |     75.9 / 84.8 / 84.8 ms | PASS               | PASS      |          8 |
| `chrome`  | `zrender-canvas`                   |    53.8 / 83.9 / 83.9 ms |      22.1 / 23.1 / 23.1 ms |          17.2 / 17.3 / 17.3 ms |     74.3 / 80.8 / 80.8 ms | PASS               | PASS      |          7 |
| `chrome`  | `pixi-webgl`                       | 432.4 / 835.1 / 835.1 ms | 108.9 / 1233.9 / 1233.9 ms |          84.8 / 86.9 / 86.9 ms |  164.4 / 177.2 / 177.2 ms | PASS               | PASS      |         13 |
| `chrome`  | `pixi-webgl-corrective`            | 256.1 / 437.5 / 437.5 ms |   122.3 / 297.1 / 297.1 ms |          70.0 / 71.3 / 71.3 ms |  160.3 / 165.3 / 165.3 ms | PASS               | PASS      |         13 |
| `chrome`  | `pixi-webgpu` (fallback)           |    89.6 / 95.9 / 95.9 ms |      19.1 / 47.6 / 47.6 ms |          16.7 / 16.8 / 16.8 ms |     70.3 / 77.0 / 77.0 ms | PASS               | PASS      |          8 |
| `firefox` | `canvas2d`                         |    85.8 / 99.6 / 99.6 ms |      20.0 / 20.1 / 20.1 ms |          17.0 / 17.1 / 17.1 ms |     81.8 / 91.7 / 91.7 ms | PASS               | PASS      |          0 |
| `firefox` | `zrender-canvas`                   |    93.3 / 99.8 / 99.8 ms |      21.7 / 22.2 / 22.2 ms |          18.3 / 18.9 / 18.9 ms |     84.7 / 88.7 / 88.7 ms | PASS               | PASS      |          0 |
| `firefox` | `pixi-webgl` (fallback)            |    88.8 / 94.0 / 94.0 ms |      20.1 / 21.0 / 21.0 ms |          17.3 / 22.0 / 22.0 ms |     84.2 / 87.3 / 87.3 ms | PASS               | PASS      |          0 |
| `firefox` | `pixi-webgl-corrective` (fallback) |    91.4 / 93.0 / 93.0 ms |      23.2 / 25.1 / 25.1 ms |          17.4 / 20.8 / 20.8 ms |     82.0 / 93.5 / 93.5 ms | PASS               | PASS      |          0 |
| `firefox` | `pixi-webgpu` (fallback)           |  89.0 / 105.5 / 105.5 ms |      20.3 / 22.1 / 22.1 ms |          16.9 / 17.2 / 17.2 ms |     83.3 / 90.9 / 90.9 ms | PASS               | PASS      |          0 |

## 7. Resource Cleanup, Bundle Size & Bare Node Import

### 100-Cycle Create / Update / Dispose Leak Check

| Browser   | Candidate               | Active Backend          | Cycles | Leaked | Final Canvases / Listeners / Observers | Initial Heap | Final Heap |               Heap Delta | Peak Est. GPU Bytes (main-1000) |
| --------- | ----------------------- | ----------------------- | -----: | ------ | -------------------------------------- | -----------: | ---------: | -----------------------: | ------------------------------: |
| `chrome`  | `canvas2d`              | `canvas2d`              |    100 | CLEAN  | 0 / 0 / 0                              |   505.85 MiB | 546.50 MiB | +40.65 MiB (investigate) |                   0 B (0.0 KiB) |
| `chrome`  | `zrender-canvas`        | `zrender-canvas`        |    100 | CLEAN  | 0 / 0 / 0                              |   527.12 MiB | 119.39 MiB |              -407.73 MiB |                   0 B (0.0 KiB) |
| `chrome`  | `pixi-webgl`            | `pixi-webgl`            |    100 | CLEAN  | 0 / 0 / 0                              |   132.62 MiB | 147.93 MiB | +15.30 MiB (investigate) |        1,024,000 B (1000.0 KiB) |
| `chrome`  | `pixi-webgl-corrective` | `pixi-webgl-corrective` |    100 | CLEAN  | 0 / 0 / 0                              |    41.78 MiB |  40.31 MiB |                -1.47 MiB |        1,088,696 B (1063.2 KiB) |
| `chrome`  | `pixi-webgpu`           | `canvas2d` (fallback)   |    100 | CLEAN  | 0 / 0 / 0                              |    18.91 MiB |  28.09 MiB |  +9.18 MiB (investigate) |                   0 B (0.0 KiB) |
| `firefox` | `canvas2d`              | `canvas2d`              |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |                   0 B (0.0 KiB) |
| `firefox` | `zrender-canvas`        | `zrender-canvas`        |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |                   0 B (0.0 KiB) |
| `firefox` | `pixi-webgl`            | `canvas2d` (fallback)   |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |                   0 B (0.0 KiB) |
| `firefox` | `pixi-webgl-corrective` | `canvas2d` (fallback)   |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |                   0 B (0.0 KiB) |
| `firefox` | `pixi-webgpu`           | `canvas2d` (fallback)   |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |                      n/a |                   0 B (0.0 KiB) |

### Bare Node ESM Import & Production Bundle Sizes

- **Bare Node ESM Import**: **PASS** (candidates=5, browserGlobalsUndefined=true, corePrepareSha256=4dc7652cf86c…)
- **Total Production Bundle (`dist-app`)**: Raw 1,349,749 B (1318.1 KiB) | Gzip 395,639 B (386.4 KiB)

| Production Chunk / Asset              |              Raw Size |             Gzip Size |
| ------------------------------------- | --------------------: | --------------------: |
| `assets/app-C06OoKjU.js`              | 111,019 B (108.4 KiB) |   30,726 B (30.0 KiB) |
| `assets/canvas2d-D0lo74Zg.js`         |   25,471 B (24.9 KiB) |     9,546 B (9.3 KiB) |
| `assets/pixi-gpu-DnwiKA0s.js`         | 978,270 B (955.3 KiB) | 275,840 B (269.4 KiB) |
| `assets/rolldown-runtime-XKyaHtl9.js` |       726 B (0.7 KiB) |       429 B (0.4 KiB) |
| `assets/zrender-canvas-BfvZEBxQ.js`   | 231,647 B (226.2 KiB) |   78,013 B (76.2 KiB) |
| `index.html`                          |     2,616 B (2.6 KiB) |     1,085 B (1.1 KiB) |

## 8. Exploratory Workloads (Non-Alpha)

> **EXPLORATORY ONLY (Non-Alpha / Non-Scoring)**: Dot-cloud stress and pan/zoom frame intervals inform post-alpha roadmap design only and do not gate S4 acceptance.

### Exploratory Dot Cloud Draw Submit

| Browser  | Candidate               | Dot Count | Active Backend          | Draw Submit | Status / Error |
| -------- | ----------------------- | --------: | ----------------------- | ----------: | -------------- |
| `chrome` | `canvas2d`              |   100,000 | `canvas2d`              |     30.2 ms | ok             |
| `chrome` | `zrender-canvas`        |   100,000 | `zrender-canvas`        |      9.3 ms | ok             |
| `chrome` | `pixi-webgl`            |   100,000 | `pixi-webgl`            |      9.9 ms | ok             |
| `chrome` | `pixi-webgl-corrective` |   100,000 | `pixi-webgl-corrective` |     10.6 ms | ok             |

### Exploratory Pan / Zoom Frame Intervals (`main-1000`)

| Browser  | Candidate               | Frames | Frame Interval (p50 / p95 / max) | Status / Error |
| -------- | ----------------------- | -----: | -------------------------------: | -------------- |
| `chrome` | `canvas2d`              |     20 |            27.6 / 48.8 / 68.3 ms | ok             |
| `chrome` | `zrender-canvas`        |     20 |            28.6 / 50.7 / 70.1 ms | ok             |
| `chrome` | `pixi-webgl`            |     20 |         206.4 / 278.1 / 823.8 ms | ok             |
| `chrome` | `pixi-webgl-corrective` |     20 |         109.2 / 131.6 / 298.2 ms | ok             |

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
