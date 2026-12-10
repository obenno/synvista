# SynVista T13 (`#19`) Alpha Real-Environment Verification Report

- **Status:** **Signed off and closed for internal alpha (2026-12-10, explicit maintainer amendment).** Merged to `dev` (`e112482`, PR `#44`); **T13 (`#19`), S4 (`#5`), and A0 (`#1`) are closed** on Linux Radeon 8060S production verification with explicit pre-public-release deferrals recorded in Section 6.
- **Source Commit:** `18caf003943a1029f02907ef1e35e63ab675cc85` (`18caf00`, `gitDirty: false`)
- **Specifications:** A0 (`#1`), S1 (`#2`), S2 (`#3`), S3 (`#4`), S4 (`#5`), ADR 0006, ADR 0007
- **Sealed Evidence Bundles:**
  - Production S4 hardware benchmark (`37` SHA-256 audited files): `experiments/renderer-benchmark/evidence/t13-prod-radeon8060s-2026-12-07/` (`planSha256: 747e7c171e1447830eb7b35d557678abdbeb6eb70fc7fde97d9f22d886c2429b`)
  - Native browser functional / demo / tarball / recovery report: `experiments/renderer-benchmark/evidence/t13-native-functional-2026-12-07/report.json` (`sha256: 06a7553daef9829615b420dd28343d470d89c30aef5536eb72e86a4211ef82fc`)

## 1. Environment Lock

| Component             | Exact Verified Value                                                                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Host OS / Kernel      | Ubuntu 26.04.1 LTS (`linux`), kernel `7.0.0-44-generic`                                                                                                                                                      |
| CPU / Memory          | AMD RYZEN AI MAX+ 395 w/ Radeon 8060S (32 logical cores), `96,330,272,768 B` (`89.7 GiB` RAM), power mode `balanced`                                                                                         |
| GPU / Driver          | AMD Strix Halo Radeon 8060S (`[1002:1586]` rev c1), `mesa 26.0.8-1ubuntu0.3`                                                                                                                                 |
| Display / Compositor  | Pure Wayland (`wayland-0`), headless Mutter virtual monitor `Meta-0 1920x1200@60`, DPR `2` (`virtualMonitor: true`)                                                                                          |
| Native Chrome         | `Chrome/156.0.8078.47` (`/opt/google/chrome/google-chrome`, `--ozone-platform=wayland`, `ANGLE (AMD, Radeon 8060S Graphics (radeonsi strix_halo ACO), OpenGL ES 3.2)`, HW accel `true`)                      |
| Native Firefox        | `Firefox 161.0` (`buildID=20261124132728`, `snap-rev=9269`, `/snap/firefox/current/usr/lib/firefox/firefox`), `geckodriver 0.37.1` (`/snap/bin/geckodriver`), AMD `radeonsi`, HW `true`                      |
| JS / Node Toolchain   | Node `v24.19.0`, npm `11.17.0`, `@synvista/core@0.0.0`, `@synvista/browser@0.0.0`, `pixi.js@8.23.0`                                                                                                          |
| R / Shiny Toolchain   | Pixi `0.77.1` (`pixi.lock`), R `4.4.3`, Shiny `1.14.0`, Python `3.12.16`                                                                                                                                     |
| Source & Core Digests | Git `18caf00` (`gitDirty: false`), `corePrepareSha256: 4dc7652cf86c9a8819793b1bb9bcb24b8bb7b915658d3ee5e6923d8c37a78ccb`, `lockfileSha256: e8bcae6f6a45a31ad1b024746fdaf34e293958931f40cc676b50f9b46c9b1d5d` |

## 2. Production `@synvista/browser` S4 Hardware Benchmark

Independent readback verification command:

```bash
node experiments/renderer-benchmark/scripts/audit.mjs experiments/renderer-benchmark/evidence/t13-prod-radeon8060s-2026-12-07
```

- **Integrity:** `integrityVerified: true` across all `37` hashed files (`plan.json`, `runs.jsonl`, `correctness.json`, `calibration.json`, `bundle-import.json`, `cleanup.json`, `exploratory.json`, and 30 raw calibration traces).
  - `plan.json`: `747e7c171e1447830eb7b35d557678abdbeb6eb70fc7fde97d9f22d886c2429b`
  - `runs.jsonl`: `6e2be5594c33251e84005a5bc14ce028d826d79211ffc687960df21f2f8bfbdd`
  - `correctness.json`: `0776c72ef0293deb27389b8b44aadf383b2d481ac5dea2453eef47464b124590`
  - `calibration.json`: `edfa8b33d81e65f4bb58b7b5e62d0bfdee0a66de062a2d135947b5a34a1ca0d6`
- **Calibration Status:**
  - **Chrome 156 (`chrome-cdp-compositor-trace`):** **PASS** — 15/15 compositor samples, `frameIntervalMs: 16.667`, slope `1.0044`, max uncertainty `±10.78 ms` (`10.778 ms` at `delay-50`; `±10.76 ms` at `delay-0`; `±8.54 ms` at `delay-100`). All Chrome timing lanes are **scored**.
  - **Firefox 161 (`firefox-gecko-profiler-compositor`):** **CALIBRATION CAP EXCEEDED (DIAGNOSTIC)** — 15/15 compositor samples, `frameIntervalMs: 17.0`, slope `1.0684`, `delay-0` `±9.19 ms`, `delay-50` `±13.43 ms`, `delay-100` `±20.56 ms` (`20.555 ms`, range `[103.03, 124.35] ms` = quantization `±8.50 ms` + spread `±12.05 ms`), exceeding the `20.0 ms` cap by `0.56 ms`. Consequently `audit.mjs` reports `decisionStatus: BLOCKED_ENVIRONMENT` (`blockedReasons: ["calibration-failed-or-missing:firefox:calibration-uncertainty-exceeds-20ms:20.555"]`) and classifies Firefox timing runs as diagnostic without relaxing the harness gate.

### Scored Chrome 156 & Diagnostic Firefox 161 (`main-1000`, Production `pixi-webgl`)

| Metric (`main-1000`)                       | S4 Budget (p95 + U) |      Chrome 156 Scored (Prod `pixi-webgl`) | Chrome 156 (+`10.78 ms` U) | T08 Prototype Chrome (`pixi-webgl-corrective`) | Firefox 161 Diagnostic (Prod `pixi-webgl`) | Firefox 161 (+`20.56 ms` U) | T08 Prototype Firefox |
| ------------------------------------------ | ------------------: | -----------------------------------------: | -------------------------: | ---------------------------------------------: | -----------------------------------------: | --------------------------: | --------------------: |
| Correctness (9 scenes, non-edge px / pick) |  `9/9`, `0 px`, `0` |           **`9/9` (`0 px`, `0/642` pick)** |                   **PASS** |                   `9/9` (`0 px`, `0/642` pick) |           **`9/9` (`0 px`, `0/642` pick)** |                    **PASS** |        `9/9` (`0 px`) |
| Lifecycle & Accessibility (9 scenes)       |       `9/9` / `9/9` |                          **`9/9` / `9/9`** |                   **PASS** |                                  `9/9` / `9/9` |                          **`9/9` / `9/9`** |                    **PASS** |         `9/9` / `9/9` |
| First Display (`fromValidated`, `n=30`)    |       `<= 1,000 ms` |         p50 `278.65` / p95 **`299.49 ms`** |     **`310.27 ms` (PASS)** |                                 p50 `313.2 ms` |             p50 `203.46` / p95 `235.70 ms` |          `256.26 ms` (diag) |        p50 `223.8 ms` |
| First Display (raw, `n=30`)                |          diagnostic |             p50 `312.76` / p95 `332.59 ms` |                        n/a |                                 p50 `352.8 ms` |             p50 `244.28` / p95 `275.10 ms` |                         n/a |        p50 `269.4 ms` |
| Hover (5 × 200 = 1,000 samples)            |          `<= 50 ms` |  pooled `16.10` / worst-run **`16.33 ms`** |      **`27.11 ms` (PASS)** |                pooled `16.4` / worst `16.4 ms` |        pooled p50 `11.12` / p95 `23.48 ms` |           `44.04 ms` (diag) |  pooled p95 `13.5 ms` |
| Pointer Select (5 × 100 = 500 samples)     |         `<= 100 ms` |  pooled `27.41` / worst-run **`27.81 ms`** |      **`38.59 ms` (PASS)** |                pooled `28.8` / worst `42.5 ms` |        pooled p50 `18.18` / p95 `21.78 ms` |           `42.34 ms` (diag) |  pooled p95 `22.1 ms` |
| Keyboard Select (5 × 100 = 500 samples)    |         `<= 100 ms` |  pooled `29.15` / worst-run **`43.78 ms`** |      **`54.56 ms` (PASS)** |                pooled `27.4` / worst `29.9 ms` |        pooled p50 `11.42` / p95 `24.24 ms` |           `44.80 ms` (diag) |  pooled p95 `24.2 ms` |
| API Select (5 × 100 = 500 samples)         |         `<= 100 ms` |  pooled `31.17` / worst-run **`31.36 ms`** |      **`42.14 ms` (PASS)** |                pooled `31.5` / worst `47.5 ms` |        pooled p50 `13.20` / p95 `14.36 ms` |           `34.92 ms` (diag) |  pooled p95 `14.9 ms` |
| 100-Cycle Create/Update/Dispose Cleanup    |     `leaked: false` | **`leaked: false`** (`-302.85 MiB` heap Δ) |                   **PASS** |         `leaked: false` (`-141.39 MiB` heap Δ) |     **`leaked: false`** (`0` canvases/DOM) |                    **PASS** |       `leaked: false` |

### Supplementary Production Observations (`t13-prod-radeon8060s-2026-12-07`)

- **Forced Canvas 2D Fallback (`main-1000`, `activeBackend: canvas2d`, `n=1` per browser):**
  - Chrome 156: `firstUsableDisplayFromValidatedMs = 113.46 ms`, `raw = 151.42 ms` (`rendererInitMs = 50.89 ms`, `presentationMs = 38.53 ms`).
  - Firefox 161: `firstUsableDisplayFromValidatedMs = 81.04 ms`, `raw = 116.50 ms` (`rendererInitMs = 47.60 ms`, `presentationMs = 5.92 ms`).
- **Resize / Update / DPR / Zero-Size Exploratory (`main-1000`, `pixi-webgl`):**
  - Chrome 156: resize p50/p95 `56.75 / 66.17 ms`, style update `43.28 / 44.14 ms`, selection update `16.49 / 17.41 ms`, data update `111.65 / 112.75 ms`, `zeroSizeResumePass: true`, `dprSwitchPass: true`.
  - Firefox 161: resize p50/p95 `59.32 / 94.20 ms`, style update `59.16 / 67.48 ms`, selection update `16.56 / 17.16 ms`, data update `125.68 / 133.18 ms`, `zeroSizeResumePass: true`, `dprSwitchPass: true`.
- **Bundle & Host-Free Import:** `dist-app-production` total `1,128,515 B` raw / `321,180 B` gz (`pixi-runtime` `269,734 B` gz, `synvista-browser` `28,546 B` gz, `app-production` `21,363 B` gz); `bareNodeImportPass: true` (`coreSchemaVersion: 0.1.0`).
- **Additional Diagnostic Matrix Samples (`dpr=2`, `pixi-webgl`, `fromValidated`):** `main-1000-adversarial` Chrome `435.88 ms` / Firefox `272.30 ms`; `synth-10000-cross100` Chrome `1,580.26 ms` / Firefox `807.16 ms`; `ref-full-filtered` (72 blocks, 60,564 obs) Chrome `1,799.10 ms` / Firefox `2,209.62 ms`; `ref-full-unfiltered` (140 blocks, 60,564 obs) Chrome `1,816.99 ms` / Firefox `2,245.02 ms`.

## 3. Native Browser Functional, Demo, Tarball & GPU Recovery Checks

Evidence file: `experiments/renderer-benchmark/evidence/t13-native-functional-2026-12-07/report.json` (`overallPass: true`, `headed: true`, `gitCommit: 18caf00`, `gitDirty: false`, `sha256: 06a7553daef9829615b420dd28343d470d89c30aef5536eb72e86a4211ef82fc`).

| Check Area                                     | Native Chrome `156.0.8078.47`                                                                                                                                                                                                                                                                                                                                                      | Native Firefox `161.0`                                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Built Two-Chart Vite Demo (`demo/dist/`)       | **PASS** — Chart A `auto -> pixi-webgl` (`synvista-chart-1`), Chart B `canvas -> canvas2d` (`synvista-chart-2`), keyboard Tab/Arrow navigation (`unexpectedChartStopsBeforeList: 0`), pointer pick (`syn-block-forward`), revision update (`r1 -> r1-rev2`), compact resize (`640 -> 460 px`), `empty-no-blocks` (`No blocks`) & `block-only` scenes, dispose + recreate (`gen=1`) | **PASS** — Identical semantic observations (`pixi-webgl` + `canvas2d`), keyboard Tab/Arrow navigation (`unexpectedChartStopsBeforeList: 0`), pointer pick (`syn-block-forward`), revision update, compact resize (`640 -> 460 px`), `empty-no-blocks` & `block-only` scenes, dispose + recreate |
| External Installed-Tarball Consumer            | **PASS** — `webgl2Supported: true`, `auto -> pixi-webgl`, `canvas -> canvas2d`, resize `600 -> 480`, `api` + `revision-refresh` events on both charts, Chart A `disposed` while Chart B stays `ready`, `summaryBlockCount: 2`                                                                                                                                                      | **PASS** — Identical `webgl2Supported: true`, dual backends, resize `600 -> 480`, `api` + `revision-refresh` events, independent disposal, `summaryBlockCount: 2`                                                                                                                               |
| Real `WEBGL_lose_context` Recovery & Isolation | **PASS** — `real-webgl-loss:states=recovering->ready,backend=canvas2d`, `context-lost` warning diagnostic, `sel0` preserved (`edge-00-occluded`) and advances to `edge-01-forward-cover`, Chart 1 unaffected on `pixi-webgl` (`generation: 1`, `diagnostics: []`), keyboard focus retained                                                                                         | **PASS** — `real-webgl-loss:states=recovering->ready,backend=canvas2d`, `context-lost` warning diagnostic, `sel0` preserved and advances to `edge-01-forward-cover`, Chart 1 unaffected on `pixi-webgl` (`generation: 1`, `diagnostics: []`), keyboard focus retained                           |

## 4. R/Shiny Reference & Canonical Fixture Reproducibility

Verified on clean commit `18caf00` against the locked Pixi/R/Shiny environment (`Pixi 0.77.1`, `R 4.4.3`, `Shiny 1.14.0`):

| Command                                                              | Result                                                                                                                                                                                |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node tools/reference/check-recorded.mjs`                            | **PASS** — `36` reviewed assertions passed                                                                                                                                            |
| `npm run fixtures:check -- --require-external`                       | **PASS** — `4` manifests, `0` errors, `0` unavailable external artifacts (`18/18` `.external/` SHA-256 verified)                                                                      |
| `PIXI_NO_CONFIG=1 pixi run --locked reference-test`                  | **PASS** — `37/37` tests OK                                                                                                                                                           |
| `PIXI_NO_CONFIG=1 pixi run --locked reference-smoke`                 | **PASS**                                                                                                                                                                              |
| Double `capture-reference` (`cap-1`, `cap-2`) + `capture.py compare` | **PASS** — `36 + 21` reviewed expectations per run; `Stable semantic results: 11994b1eb52ba760920dccda31c7b51072d2c9c10f82f2cc3ceed2c7ad9eea17` (matches sealed T03 semantic SHA-256) |

## 5. Packed Tarballs & Independent Consumer Verification

Tarball artifacts built and verified via `npm run test:packed` (independent external installs: bare Node ESM import without browser globals, TypeScript `NodeNext` consumer, strict `skipLibCheck: false` Vite bundler consumer + Playwright Chromium/Firefox, and native Chrome 156 / Firefox 161 consumers in Section 3):

| Package             | Filename                     |    Bytes | Verified SHA-256                                                   |
| ------------------- | ---------------------------- | -------: | ------------------------------------------------------------------ |
| `@synvista/core`    | `synvista-core-0.0.0.tgz`    | `73,839` | `1459b1d57649a260e7024db0c2052d4c0973cf2d22a74856b83848ea40803338` |
| `@synvista/browser` | `synvista-browser-0.0.0.tgz` | `95,151` | `2ed6916be319b76553e7bd3e7fecbed3110c101f077a46d3684a4d364db49e1c` |

## 6. Maintainer Sign-Off & Explicit Scope Amendment (2026-12-10, No Silent Waivers)

On **2026-12-10**, the maintainer approved closing internal alpha (**T13 `#19`**, **S4 `#5`**, **A0 `#1`**) on the sealed Linux Radeon 8060S production evidence merged into `dev` (`e112482`, PR `#44`), under the following explicit scope amendment (none of these gaps are silently waived):

1. **Deferred to pre-public-release (not tested on this Linux host):**
   - **macOS Safari** native verification.
   - **Native Windows** Chrome & Firefox functional verification.
   - **Native macOS** Chrome & Firefox functional verification.
   - **Linux physical display** (non-virtual-monitor) verification; headless Mutter virtual monitor `Meta-0 1920x1200@60` over hardware `amdgpu` Wayland is accepted as the internal-alpha baseline, matching ADR 0007.
2. **Accepted diagnostic calibration boundary:** **Firefox 161 `delay-100` calibration uncertainty `±20.56 ms` (`20.555 ms`) vs `20.0 ms` cap** — caused by the same double-counted 60 Hz phase-spread phenomenon (`±8.50 ms` quantization + `±12.05 ms` spread over `[103.03, 124.35] ms`) already accepted in ADR 0007 (`±20.97 ms` in T08). Even adding the full `±20.56 ms` to Firefox diagnostic p95s, production `pixi-webgl` remains within every S4 budget (`256.26 <= 1,000 ms`, hover `44.04 <= 50 ms`, selects `34.92–44.80 <= 100 ms`).
3. **Environment note:** Local host tests Node `v24.19.0`; the **Node `22.12.0` floor** is enforced in the GitHub Actions CI matrix.
4. **GitHub issue & release disposition:** **T13 (`#19`)**, **S4 (`#5`)**, and **A0 (`#1`)** are closed with this amendment record. Per A0, internal-alpha closure does not publish packages to npm or automatically promote `dev` to `main`.
