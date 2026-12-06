# SynVista T08 (S4) Renderer Benchmark Report

## 1. Executive Status & Recommendation

- **Decision Status**: `BLOCKED_ENVIRONMENT`
- **Recommended Candidate**: **None (no candidate qualifies yet)**
- **Governance & Scope**: **T09 owns production backend acceptance.** This T08 report is an independent readback audit over sealed evidence; **no targets were silently relaxed**, and diagnostic/software runs never confer S4 baseline qualification.
- **Integrity Verified**: `true` (mode: `quick`, audited: `2026-12-06T04:09:13.023Z`)
- **Hardware Baseline Eligible**: `false`
- **Frozen Plan SHA-256**: `977f4eb44d51afaacc236e42804dfe52245cef0759146a153b3c3b86861e59ec`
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
| Node / Git Commit         | `v24.19.0` / `3b332fd0ce79b3244d7a140e65c49f005627ea2d-dirty`                                                                                                               |
| Library Versions          | `@synvista/core@0.0.0`, `zrender@6.1.0`, `pixi.js@8.23.0`                                                                                                                   |
| Lockfile SHA-256          | `0591065f6ead6836af4bb79ebd01626d2d291d25ccec8e7cc96c3688478168ac`                                                                                                          |
| Workload Catalog SHA-256  | `eadadfda76651318162931c4a5ff03fa097ef3f54a9ea13de4e1dd0331077497`                                                                                                          |
| Core `prepare.js` SHA-256 | `4dc7652cf86c9a8819793b1bb9bcb24b8bb7b915658d3ee5e6923d8c37a78ccb`                                                                                                          |

### Browser Inventory

| Browser   | Channel          | Version                | Binary Path                                     | Launch Args                                            | HW Accel Verified | Blocked Reasons                                                                                                                                                                    |
| --------- | ---------------- | ---------------------- | ----------------------------------------------- | ------------------------------------------------------ | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chrome`  | `native-chrome`  | `Chrome/156.0.8078.47` | `/opt/google/chrome/google-chrome`              | `--no-first-run --no-default-browser-check --headless` | `false`           | no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty; software-webgl-renderer:ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver) |
| `firefox` | `native-firefox` | `161.0`                | `/snap/firefox/current/usr/lib/firefox/firefox` | `-headless`                                            | `false`           | no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty; webgl-context-null-or-unsupported                                                                                    |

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

| Evidence File        | Verified SHA-256                                                   |
| -------------------- | ------------------------------------------------------------------ |
| `plan.json`          | `977f4eb44d51afaacc236e42804dfe52245cef0759146a153b3c3b86861e59ec` |
| `runs.jsonl`         | `807a6b2daa4278d63343804ae6f63a8a69dbb3767b8af496f781ab9deb0eeabd` |
| `correctness.json`   | `191d8ac350c0a92ea471ef58f446285c689eda566fd5a104a3db827e8aaab4bf` |
| `calibration.json`   | `de08993962cd1dc630e6cfa62701c4f2c9522cd4981abad03db56420f0943db6` |
| `bundle-import.json` | `f0d0247551f2ceac3a30f850cbd43bd3be875518d06adb96a561a0e2b7aa92b5` |
| `cleanup.json`       | `0962a360390c3509684b34d844a5621de2b6235f337824e308d5e69d21d8dbaf` |
| `exploratory.json`   | `deda81fd7e884db265aa10ff94dc093d93a0ded10763095ca4fc4dd9995c2890` |

## 3. Presentation Timing Calibration

| Browser   | Method                                  | Compositor Evidence | Frame Interval | Slope | Max Uncertainty (±U) | Status | Blocked Reasons                     |
| --------- | --------------------------------------- | ------------------- | -------------: | ----: | -------------------: | ------ | ----------------------------------- |
| `chrome`  | `chrome-cdp-compositor-trace`           | `true`              |       16.97 ms | 1.003 |             ±9.54 ms | PASS   | none                                |
| `firefox` | `firefox-raf-proxy-no-compositor-trace` | `false`             |       16.67 ms | 0.976 |            ±14.91 ms | FAIL   | no-compositor-presentation-evidence |

### Calibration Delay Points

| Browser   | Target Delay | Measured Delay |   Bias | Uncertainty (±U) | Samples | Pass | Trace Ref                                     |
| --------- | -----------: | -------------: | -----: | ---------------: | ------: | ---- | --------------------------------------------- |
| `chrome`  |       0.0 ms |         1.2 ms | 1.2 ms |         ±9.54 ms |       3 | PASS | `calibration/chrome-delay-0-sample-0.json`    |
| `chrome`  |      50.0 ms |        51.8 ms | 1.8 ms |         ±8.75 ms |       3 | PASS | `calibration/chrome-delay-50-sample-0.json`   |
| `chrome`  |     100.0 ms |       101.5 ms | 1.5 ms |         ±8.76 ms |       3 | PASS | `calibration/chrome-delay-100-sample-0.json`  |
| `firefox` |       0.0 ms |         2.6 ms | 2.6 ms |        ±14.91 ms |       3 | FAIL | `calibration/firefox-delay-0-sample-0.json`   |
| `firefox` |      50.0 ms |        50.2 ms | 0.2 ms |         ±8.45 ms |       3 | FAIL | `calibration/firefox-delay-50-sample-0.json`  |
| `firefox` |     100.0 ms |       100.2 ms | 0.2 ms |         ±8.37 ms |       3 | FAIL | `calibration/firefox-delay-100-sample-0.json` |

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

| Browser   | Candidate               | Scenario                               | Dataset                    | Blocks / Eligible / Obs | Active Backend          | Pass | Failed Non-Edge Px |
| --------- | ----------------------- | -------------------------------------- | -------------------------- | ----------------------- | ----------------------- | ---- | -----------------: |
| `chrome`  | `canvas2d`              | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | PASS |                  0 |
| `chrome`  | `canvas2d`              | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | PASS |                  0 |
| `chrome`  | `canvas2d`              | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | PASS |                  0 |
| `chrome`  | `canvas2d`              | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | PASS |                  0 |
| `chrome`  | `canvas2d`              | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | PASS |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `zrender-canvas`        | PASS |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `zrender-canvas`        | PASS |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `zrender-canvas`        | PASS |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `zrender-canvas`        | PASS |                  0 |
| `chrome`  | `zrender-canvas`        | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `zrender-canvas`        | PASS |                  0 |
| `chrome`  | `pixi-webgl`            | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `pixi-webgl`            | FAIL |            131,393 |
| `chrome`  | `pixi-webgl`            | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `pixi-webgl`            | PASS |                  0 |
| `chrome`  | `pixi-webgl`            | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `pixi-webgl`            | PASS |                  0 |
| `chrome`  | `pixi-webgl`            | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `pixi-webgl`            | FAIL |             49,351 |
| `chrome`  | `pixi-webgl`            | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `pixi-webgl`            | FAIL |             65,939 |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `pixi-webgl-corrective` | PASS |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `pixi-webgl-corrective` | PASS |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `pixi-webgl-corrective` | PASS |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `pixi-webgl-corrective` | PASS |                  0 |
| `chrome`  | `pixi-webgl-corrective` | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `pixi-webgl-corrective` | PASS |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | PASS |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | PASS |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | PASS |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | PASS |                  0 |
| `chrome`  | `pixi-webgpu`           | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | PASS |                  0 |
| `firefox` | `canvas2d`              | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | PASS |                  0 |
| `firefox` | `canvas2d`              | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | PASS |                  0 |
| `firefox` | `canvas2d`              | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | PASS |                  0 |
| `firefox` | `canvas2d`              | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | PASS |                  0 |
| `firefox` | `canvas2d`              | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | PASS |                  0 |
| `firefox` | `zrender-canvas`        | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `zrender-canvas`        | PASS |                  0 |
| `firefox` | `zrender-canvas`        | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `zrender-canvas`        | PASS |                  0 |
| `firefox` | `zrender-canvas`        | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `zrender-canvas`        | PASS |                  0 |
| `firefox` | `zrender-canvas`        | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `zrender-canvas`        | PASS |                  0 |
| `firefox` | `zrender-canvas`        | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `zrender-canvas`        | PASS |                  0 |
| `firefox` | `pixi-webgl`            | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgl`            | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgl`            | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgl`            | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgl`            | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgl-corrective` | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-compact-eligible-reverse-unequal` | `eligible-reverse-unequal` | 1 / 1 / 2               | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-compact-scores-overlap`           | `scores-overlap`           | 1 / 1 / 11              | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-compact-block-only`               | `block-only`               | 2 / 2 / 0               | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-full-filtered`                    | `arabidopsis-reference`    | 72 / 72 / 60,564        | `canvas2d`              | PASS |                  0 |
| `firefox` | `pixi-webgpu`           | `ref-full-unfiltered`                  | `arabidopsis-reference`    | 140 / 140 / 60,564      | `canvas2d`              | PASS |                  0 |

## 5. Decision Matrix (Scored Baseline)

> **HARDWARE BASELINE BLOCKED**: All scored baseline timing columns below are strictly `n/a` because hardware acceleration and/or compositor presentation calibration were not verified on native desktop browsers.

| Candidate               | Qualifies | Chrome 1st Display p95 | Chrome Hover worst-run p95 | Chrome Select worst p95 | Firefox 1st Display p95 | Firefox Hover worst-run p95 | Firefox Select worst p95 | Failed Gates                                                                                                                                                                                                    |
| ----------------------- | --------- | ---------------------: | -------------------------: | ----------------------: | ----------------------: | --------------------------: | -----------------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canvas2d`              | FAIL      |                    n/a |                        n/a |                     n/a |                     n/a |                         n/a |                      n/a | environment-or-calibration-blocked; chrome:firstDisplay:insufficient-scored-runs(0<30); chrome:hover:insufficient-runs(0<5); chrome:pointerSelect:insufficient-runs(0<5) (+7 more)                              |
| `zrender-canvas`        | FAIL      |                    n/a |                        n/a |                     n/a |                     n/a |                         n/a |                      n/a | environment-or-calibration-blocked; chrome:firstDisplay:insufficient-scored-runs(0<30); chrome:hover:insufficient-runs(0<5); chrome:pointerSelect:insufficient-runs(0<5) (+7 more)                              |
| `pixi-webgl`            | FAIL      |                    n/a |                        n/a |                     n/a |                     n/a |                         n/a |                      n/a | environment-or-calibration-blocked; firefox:requested-backend-unsupported(active=canvas2d); chrome:edge-cases:correctness-failed; chrome:edge-cases:raster-failed (+20 more)                                    |
| `pixi-webgl-corrective` | FAIL      |                    n/a |                        n/a |                     n/a |                     n/a |                         n/a |                      n/a | environment-or-calibration-blocked; firefox:requested-backend-unsupported(active=canvas2d); chrome:firstDisplay:insufficient-scored-runs(0<30); chrome:hover:insufficient-runs(0<5) (+8 more)                   |
| `pixi-webgpu`           | FAIL      |                    n/a |                        n/a |                     n/a |                     n/a |                         n/a |                      n/a | environment-or-calibration-blocked; chrome:requested-backend-unsupported(active=canvas2d); firefox:requested-backend-unsupported(active=canvas2d); chrome:firstDisplay:insufficient-scored-runs(0<30) (+9 more) |

## 6. Diagnostic Timing Breakdown (Non-Scoring)

> **NON-SCORING DIAGNOSTIC DATA**: Values below reflect software/headless/quick diagnostic captures (or supplementary stage breakdowns) and are **never** used to pass S4 baseline acceptance.

### Per-Stage First-Display Breakdown (`main-1000`, Shared Prepared Dataset, p50 ms)

| Browser   | Candidate               |   n | validateDetachMs | fingerprintMs | indexBuildMs | summaryMs | layoutMs | geometryPrepMs | rendererInitMs | drawSubmitMs | semanticControlsMs | presentationMs | firstUsableDisplayFromValidatedMs | firstUsableDisplayRawMs | coldModuleLoadMs |
| --------- | ----------------------- | --: | ---------------: | ------------: | -----------: | --------: | -------: | -------------: | -------------: | -----------: | -----------------: | -------------: | --------------------------------: | ----------------------: | ---------------: |
| `chrome`  | `canvas2d`              |   3 |             32.5 |          21.8 |          1.9 |       0.3 |      3.7 |            0.9 |            1.5 |          3.4 |               11.6 |           11.0 |                              56.3 |                    88.8 |              0.3 |
| `chrome`  | `zrender-canvas`        |   3 |             35.0 |          22.4 |          1.9 |       0.4 |      3.8 |            1.7 |            2.2 |          9.2 |               11.9 |            7.1 |                              63.6 |                    98.7 |              7.8 |
| `chrome`  | `pixi-webgl`            |   3 |             33.8 |          19.9 |          1.9 |       0.3 |      4.2 |           13.5 |           28.8 |         60.1 |               12.3 |          447.8 |                             609.1 |                   642.9 |              0.3 |
| `chrome`  | `pixi-webgl-corrective` |   3 |             34.4 |          19.8 |          1.9 |       0.4 |      4.1 |           53.6 |           27.4 |         85.7 |               16.0 |          293.9 |                             511.4 |                   547.7 |              0.3 |
| `chrome`  | `pixi-webgpu`           |   3 |             33.0 |          20.0 |          1.8 |       0.3 |      4.5 |            1.3 |           68.0 |          4.2 |               12.2 |            2.4 |                             115.7 |                   150.5 |              0.3 |
| `firefox` | `canvas2d`              |   3 |             35.5 |          25.9 |          2.8 |       0.9 |      3.8 |            1.2 |            0.8 |         88.8 |               11.4 |            0.1 |                             138.9 |                   177.2 |              0.3 |
| `firefox` | `zrender-canvas`        |   3 |             37.2 |          26.5 |          2.6 |       0.9 |      3.7 |            2.3 |            1.1 |         96.3 |               10.5 |            0.3 |                             145.3 |                   185.1 |             15.6 |
| `firefox` | `pixi-webgl`            |   3 |             39.0 |          25.0 |          2.7 |       0.9 |      3.7 |            1.3 |            6.0 |         87.9 |               10.2 |            0.2 |                             137.6 |                   176.6 |              0.3 |
| `firefox` | `pixi-webgl-corrective` |   3 |             40.8 |          26.5 |          2.8 |       0.9 |      3.9 |            1.4 |            6.0 |         88.9 |               10.6 |            0.2 |                             142.9 |                   183.7 |              0.3 |
| `firefox` | `pixi-webgpu`           |   3 |             39.3 |          25.3 |          3.2 |       1.0 |      3.8 |            1.1 |            0.8 |         88.0 |               11.1 |            0.1 |                             135.4 |                   174.7 |              0.3 |

### Shared vs Independent Preparation (`main-1000`, p50 ms)

| Browser   | Candidate               | Shared Prep Sum | Indep Prep Sum | Shared From-Validated | Indep From-Validated | Shared Raw | Indep Raw | Duplicated Prep Delta |
| --------- | ----------------------- | --------------: | -------------: | --------------------: | -------------------: | ---------: | --------: | --------------------: |
| `chrome`  | `canvas2d`              |         56.4 ms |       106.6 ms |               56.3 ms |             101.4 ms |    88.8 ms |  131.9 ms |              +43.1 ms |
| `chrome`  | `zrender-canvas`        |         59.7 ms |        93.3 ms |               63.6 ms |             105.6 ms |    98.7 ms |  135.0 ms |              +36.2 ms |
| `chrome`  | `pixi-webgl`            |         55.9 ms |       102.0 ms |              609.1 ms |             687.9 ms |   642.9 ms |  719.0 ms |              +76.0 ms |
| `chrome`  | `pixi-webgl-corrective` |         56.4 ms |        98.8 ms |              511.4 ms |             512.6 ms |   547.7 ms |  542.9 ms |               -4.8 ms |
| `chrome`  | `pixi-webgpu`           |         55.1 ms |       101.5 ms |              115.7 ms |             159.1 ms |   150.5 ms |  193.5 ms |              +43.0 ms |
| `firefox` | `canvas2d`              |         65.1 ms |       118.3 ms |              138.9 ms |             188.9 ms |   177.2 ms |  225.8 ms |              +48.6 ms |
| `firefox` | `zrender-canvas`        |         67.1 ms |       121.8 ms |              145.3 ms |             195.9 ms |   185.1 ms |  234.7 ms |              +49.6 ms |
| `firefox` | `pixi-webgl`            |         67.5 ms |       123.5 ms |              137.6 ms |             189.5 ms |   176.6 ms |  231.2 ms |              +54.6 ms |
| `firefox` | `pixi-webgl-corrective` |         70.9 ms |       119.5 ms |              142.9 ms |             189.9 ms |   183.7 ms |  228.5 ms |              +44.8 ms |
| `firefox` | `pixi-webgpu`           |         68.7 ms |       123.8 ms |              135.4 ms |             183.6 ms |   174.7 ms |  229.7 ms |              +55.0 ms |

### Diagnostic Interaction Latencies (`main-1000`, p50 / p95 / max ms)

| Browser   | Candidate               | Runs (Lanes)   |                 Hover |        Pointer Select |       Keyboard Select |            API Select |                 No-Op |
| --------- | ----------------------- | -------------- | --------------------: | --------------------: | --------------------: | --------------------: | --------------------: |
| `chrome`  | `canvas2d`              | 1 (diagnostic) |    1.1 / 1.6 / 4.4 ms |  3.1 / 10.0 / 10.0 ms |    1.3 / 5.1 / 5.1 ms |  1.1 / 16.5 / 16.5 ms | 15.3 / 16.5 / 16.5 ms |
| `chrome`  | `zrender-canvas`        | 1 (diagnostic) |    3.2 / 3.9 / 6.3 ms |  4.8 / 16.2 / 16.2 ms |    5.0 / 5.6 / 5.6 ms |  5.2 / 16.3 / 16.3 ms |  3.7 / 16.5 / 16.5 ms |
| `chrome`  | `pixi-webgl`            | 1 (diagnostic) |   2.0 / 9.1 / 24.4 ms |  1.2 / 13.0 / 13.0 ms |    4.5 / 5.5 / 5.5 ms |  4.9 / 10.7 / 10.7 ms | 15.8 / 16.3 / 16.3 ms |
| `chrome`  | `pixi-webgl-corrective` | 1 (diagnostic) |  3.0 / 17.3 / 19.0 ms |  5.3 / 18.2 / 18.2 ms |    5.3 / 5.9 / 5.9 ms |  5.1 / 10.9 / 10.9 ms | 15.9 / 16.2 / 16.2 ms |
| `chrome`  | `pixi-webgpu`           | 1 (diagnostic) |    1.3 / 2.9 / 4.7 ms |    1.1 / 3.4 / 3.4 ms |    4.8 / 5.3 / 5.3 ms |  4.1 / 15.6 / 15.6 ms |  4.5 / 16.5 / 16.5 ms |
| `firefox` | `canvas2d`              | 1 (diagnostic) | 45.1 / 53.4 / 56.2 ms | 45.9 / 49.7 / 49.7 ms | 45.8 / 75.3 / 75.3 ms | 46.0 / 91.6 / 91.6 ms |  2.4 / 44.1 / 44.1 ms |
| `firefox` | `zrender-canvas`        | 1 (diagnostic) | 45.9 / 48.8 / 49.1 ms | 47.3 / 63.6 / 63.6 ms | 47.2 / 47.6 / 47.6 ms | 46.3 / 47.4 / 47.4 ms |  2.1 / 47.9 / 47.9 ms |
| `firefox` | `pixi-webgl`            | 1 (diagnostic) | 45.0 / 48.5 / 49.1 ms | 47.5 / 48.8 / 48.8 ms | 46.5 / 57.4 / 57.4 ms | 46.5 / 52.9 / 52.9 ms |  2.2 / 44.4 / 44.4 ms |
| `firefox` | `pixi-webgl-corrective` | 1 (diagnostic) | 44.5 / 46.8 / 48.6 ms | 45.4 / 46.3 / 46.3 ms | 45.0 / 45.8 / 45.8 ms | 45.8 / 46.4 / 46.4 ms |  2.3 / 45.2 / 45.2 ms |
| `firefox` | `pixi-webgpu`           | 1 (diagnostic) | 44.6 / 46.2 / 47.1 ms | 45.5 / 46.8 / 46.8 ms | 44.7 / 54.4 / 54.4 ms | 45.1 / 50.7 / 50.7 ms |  2.3 / 46.1 / 46.1 ms |

## 7. Resource Cleanup, Bundle Size & Bare Node Import

### 100-Cycle Create / Update / Dispose Leak Check

| Browser   | Candidate               | Cycles | Leaked | Final Canvases / Listeners / Observers | Initial Heap | Final Heap |  Heap Delta |      Peak Est. GPU Bytes |
| --------- | ----------------------- | -----: | ------ | -------------------------------------- | -----------: | ---------: | ----------: | -----------------------: |
| `chrome`  | `canvas2d`              |    100 | CLEAN  | 0 / 0 / 0                              |   396.99 MiB | 420.84 MiB |  +23.85 MiB |            0 B (0.0 KiB) |
| `chrome`  | `zrender-canvas`        |    100 | CLEAN  | 0 / 0 / 0                              |   428.92 MiB |  14.88 MiB | -414.04 MiB |            0 B (0.0 KiB) |
| `chrome`  | `pixi-webgl`            |    100 | CLEAN  | 0 / 0 / 0                              |    26.65 MiB |  12.45 MiB |  -14.19 MiB | 1,024,000 B (1000.0 KiB) |
| `chrome`  | `pixi-webgl-corrective` |    100 | CLEAN  | 0 / 0 / 0                              |    18.07 MiB |  10.09 MiB |   -7.98 MiB | 1,088,696 B (1063.2 KiB) |
| `chrome`  | `pixi-webgpu`           |    100 | CLEAN  | 0 / 0 / 0                              |    10.09 MiB |  36.04 MiB |  +25.95 MiB |            0 B (0.0 KiB) |
| `firefox` | `canvas2d`              |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |         n/a |            0 B (0.0 KiB) |
| `firefox` | `zrender-canvas`        |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |         n/a |            0 B (0.0 KiB) |
| `firefox` | `pixi-webgl`            |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |         n/a |            0 B (0.0 KiB) |
| `firefox` | `pixi-webgl-corrective` |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |         n/a |            0 B (0.0 KiB) |
| `firefox` | `pixi-webgpu`           |    100 | CLEAN  | 0 / 0 / 0                              |          n/a |        n/a |         n/a |            0 B (0.0 KiB) |

### Bare Node ESM Import & Production Bundle Sizes

- **Bare Node ESM Import**: **PASS** (`{   "bareImportPass": true,   "browserGlobalsUndefined": true,   "candidatesChecked": [     "canvas2d",     "zrender-canvas",     "pixi-webgl",     "pixi-webgl-corrective",     "pixi-webgpu"   ],   "corePrepareSha256": "4dc7652cf86c9a8819793b1bb9bcb24b8bb7b915658d3ee5e6923d8c37a78ccb",   "chunks": {     "canvas2d": {       "rawBytes": 24913,       "gzipBytes": 9404,       "files": [         "canvas2d-DUniIO2I.js"       ]     },     "zrender-canvas": {       "rawBytes": 231587,       "gzipBytes": 77994,       "files": [         "zrender-canvas-UVcuOkJa.js"       ]     },     "pixi-gpu": {       "rawBytes": 976970,       "gzipBytes": 275314,       "files": [         "pixi-gpu-DAE8FkZ4.js"       ]     },     "app-shell": {       "rawBytes": 97846,       "gzipBytes": 27594,       "files": [         "app-5C5tkrVV.js",         "rolldown-runtime-XKyaHtl9.js"       ]     }   } }`)
- **Total Production Bundle (`dist-app`)**: Raw 1,334,160 B (1302.9 KiB) | Gzip 391,460 B (382.3 KiB)

| Production Chunk / Asset              |              Raw Size |             Gzip Size |
| ------------------------------------- | --------------------: | --------------------: |
| `assets/app-5C5tkrVV.js`              |   97,120 B (94.8 KiB) |   27,165 B (26.5 KiB) |
| `assets/canvas2d-DUniIO2I.js`         |   24,913 B (24.3 KiB) |     9,404 B (9.2 KiB) |
| `assets/pixi-gpu-DAE8FkZ4.js`         | 976,970 B (954.1 KiB) | 275,314 B (268.9 KiB) |
| `assets/rolldown-runtime-XKyaHtl9.js` |       726 B (0.7 KiB) |       429 B (0.4 KiB) |
| `assets/zrender-canvas-UVcuOkJa.js`   | 231,587 B (226.2 KiB) |   77,994 B (76.2 KiB) |
| `index.html`                          |     2,844 B (2.8 KiB) |     1,154 B (1.1 KiB) |

## 8. Exploratory Workloads (Non-Alpha)

> **EXPLORATORY ONLY (Non-Alpha / Non-Scoring)**: Dot-cloud stress and pan/zoom frame intervals inform post-alpha roadmap design only and do not gate S4 acceptance.

### Exploratory Dot Cloud Draw Submit

| Browser  | Candidate               | Dot Count | Active Backend          | Draw Submit | Status / Error |
| -------- | ----------------------- | --------: | ----------------------- | ----------: | -------------- |
| `chrome` | `canvas2d`              |   100,000 | `canvas2d`              |     29.7 ms | ok             |
| `chrome` | `zrender-canvas`        |   100,000 | `zrender-canvas`        |      8.7 ms | ok             |
| `chrome` | `pixi-webgl`            |   100,000 | `pixi-webgl`            |      9.6 ms | ok             |
| `chrome` | `pixi-webgl-corrective` |   100,000 | `pixi-webgl-corrective` |      9.3 ms | ok             |

### Exploratory Pan / Zoom Frame Intervals (`main-1000`)

| Browser  | Candidate               | Frames | Frame Interval (p50 / p95 / max) | Status / Error |
| -------- | ----------------------- | -----: | -------------------------------: | -------------- |
| `chrome` | `canvas2d`              |     20 |            29.6 / 52.4 / 68.3 ms | ok             |
| `chrome` | `zrender-canvas`        |     20 |            29.2 / 51.0 / 70.3 ms | ok             |
| `chrome` | `pixi-webgl`            |     20 |         182.6 / 274.4 / 664.2 ms | ok             |
| `chrome` | `pixi-webgl-corrective` |     20 |          85.1 / 110.0 / 274.3 ms | ok             |

## 9. Reproduction & Maintainer Hardware-Scoring Handoff

### 1. Build Core, Benchmark Harness & Production SPA

```bash
npm run build --workspace @synvista/core
(cd experiments/renderer-benchmark && npm run build)
npx vite build --config experiments/renderer-benchmark/vite.config.mjs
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
