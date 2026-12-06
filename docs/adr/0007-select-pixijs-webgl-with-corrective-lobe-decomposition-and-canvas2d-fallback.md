# ADR 0007 — Select PixiJS 8.23.0 WebGL with corrective lobe decomposition and native Canvas 2D fallback for alpha

- **Status:** Accepted (2026-12-06, maintainer decision for T09 / `#15`)
- **Specifications:** S3 (`#4`), S4 (`#5`)
- **Evidence:** T08 (`#14`, PR `#43`), [readback report](../../experiments/renderer-benchmark/REPORT.md), sealed hardware bundle `experiments/renderer-benchmark/evidence/hw-radeon8060s-2026-12-06/` (`planSha256: bf4e43a99aeac2c6386b07b40f5b275f3b6c415b77565aa2e08a8da1b51bb15e`, `runs.jsonl: f571aa6998b9c92ac3abc30841e360e93d0a002da5e5dd28fc69b7210021cf0a`, `correctness.json: 9a67a779e9f134b0f9ab9821ae8b0015eddf9e4aa78c47502517e2bbc8075cce`, 37 SHA-256 verified files at clean commit `2adad57`), and software diagnostic bundle `experiments/renderer-benchmark/evidence/diagnostic-2026-12-06/` (`5f60d869e240`, `@c5229e1`).

## Decision

SynVista alpha (`packages/browser`, T10–T12) uses **PixiJS `8.23.0` (`pixi.js@8.23.0`) on WebGL (`WebGLRenderer`, WebGL2)** with SynVista's **corrective winding-aware two-cubic lobe decomposition** and **origin-relative float32 coordinate normalization** as its primary browser renderer, paired with a **native Canvas 2D fallback** (`Path2D` cubic Bézier contours, nonzero fill, opacity `0.6`, exact reverse-order picking with 2 CSS px tolerance, zero extra runtime toolkit dependency).

- **Primary backend:** `pixi.js@8.23.0` WebGL2 (`WebGLRenderer`, explicit per-instance resources, manual on-demand rendering, `antialias: true`, DPR backing-store scaling). Core (`@synvista/core`) remains strictly host-neutral and owns `layoutParallel` geometry and biological selections.
- **Corrective geometry obligation:** Self-crossing inverted (`reverse`) two-cubic contours are analytically split at their crossing point `(xCross, yCross)` into two simple non-overlapping closed lobes before triangulation, with local origin subtraction prior to float32 upload. Raw PixiJS `Graphics` Earcut triangulation must not be used for self-crossing ribbons.
- **Fallback & failure contract (S3/S4):** On WebGL initialization failure or runtime `webglcontextlost`, the chart instance transitions to the tested native Canvas 2D fallback, preserving prepared dataset, options, eligible blocks, and committed selection, fencing stale asynchronous renders/picks, releasing failed GPU resources, emitting a status transition, and remaining on Canvas 2D for that instance (no automatic GPU retry in alpha). If Canvas 2D also fails, the instance enters `render-error` (`activeBackend: null`) while retaining functional native HTML `<select>` semantic block selection and `@synvista/core`-resolved details.
- **Research-only boundary:** `zrender@6.1.0`, raw Earcut `pixi-webgl`, `pixi-webgpu`, and `experiments/renderer-benchmark/` remain private research artifacts and are not exposed as production dependencies or public APIs.

## Measured evidence (Ryzen AI MAX+ 395 / Radeon 8060S baseline)

Executed on `evo` (Ubuntu 26.04.1 LTS, kernel `7.0.0-44-generic`, AMD Ryzen AI MAX+ 395 w/ Radeon 8060S, Mesa `26.0.8-1ubuntu0.3`, AC `balanced`, zero experimental GPU flags) on native **Chrome `156.0.8078.47`** (`ANGLE (AMD, Radeon 8060S Graphics (radeonsi strix_halo ACO), OpenGL ES 3.2)`) and native **Snap Firefox `161.0`** (`buildID=20261124132728`, `snap-rev=9269`, AMD `radeonsi` WebGL2):

| Candidate                              | Correctness (9 scenes, Chrome / Firefox) | Chrome `main-1000` (FD p50 / Hover p95 / Select p95) | Firefox `main-1000` (FD p50 / Hover p95 / Select p95) | Pan/Zoom p50/p95 (Firefox) | Bundle Chunk (gz) |
| -------------------------------------- | ---------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------- | -------------------------- | ----------------: |
| **`pixi-webgl-corrective` (selected)** | **9/9 (0 px) / 9/9 (0 px)**              | `313.2` / **`16.4`** / `27.4–31.5 ms`                | `223.8` / **`13.5`** / `14.9–24.2 ms`                 | `16.6 / 24.5 ms`           |       `269.4 KiB` |
| `canvas2d` (fallback only)             | 4/9 (18 px) / 5/9 (1,068 px)             | `161.1` / `32.2` / `30.3–47.0 ms`                    | `51.2` / **`45.5`** / **`141.4 ms`** (ptr)            | `29.4 / 52.0 ms`           |         `9.3 KiB` |
| `zrender-canvas` (rejected)            | 3/9 (19 px) / 5/9 (1,068 px)             | `171.4` / `33.0` / `30.0–43.6 ms`                    | `82.0` / **`45.7`** / **`89.2 ms`** (ptr)             | `33.8 / 66.8 ms`           |        `76.2 KiB` |
| Raw `pixi-webgl` (rejected)            | **3/9 (546,424 px) / 3/9 (546,424 px)**  | `259.7` / `16.5` / `26.7–30.8 ms`                    | `160.4` / `13.5` / `12.1–15.6 ms`                     | `16.6 / 17.3 ms`           |       `269.4 KiB` |
| `pixi-webgpu` (rejected)               | Unsupported without flags (both)         | Fallback only (`null-adapter`)                       | Fallback only (`navigator.gpu` absent)                | n/a                        |       `269.4 KiB` |

Additional `pixi-webgl-corrective` verified gates: 0/642 picking failures on both browsers; 9/9 lifecycle, recovery, and native `<select>` accessibility gates; 0 leaked canvases/listeners/observers across 100 create/update/dispose cycles (`-141.39 MiB` Chrome heap delta, `1.06 MiB` estimated GPU buffers on `main-1000`); bare Node ESM import without browser globals passes; exploratory 1M dot draw submit `71.8 ms` Chrome / `67.6 ms` Firefox and 60 FPS pan/zoom on both browsers.

## Rejected alternatives and trade-offs

- **Raw `pixi-webgl` (`pixi.js@8.23.0` default Earcut):** Disqualified on correctness. Empirically failed all 6 scenes containing reverse self-crossing ribbons (`546,424` failed non-edge pixels, 50 interior witness failures, including compact `eligible-reverse-unequal` and full Arabidopsis 72/140-block scenes) identically on Chrome and Firefox.
- **Native Canvas 2D as primary backend:** Simplest and smallest (`9.3 KiB` gz) and meets Chrome latency budgets, but fails S4 budgets on native Firefox 161 (hover p95 `45.5 ms + U > 50 ms`, pointer select p95 `141.4 ms > 100 ms`, style update `269.7 ms`, resize `161.8 ms`) and exhibits unrelaxed GPU raster diffs (18 Chrome Skia Ganesh interior diagonal-seam pixels at ~7/8 MSAA coverage; 1,068 Firefox WebRender AA fringe pixels on dashed/subpixel contours). Retained as the zero-dependency fallback backend where degraded performance is explicitly permitted by S4.
- **ZRender/Canvas (`zrender@6.1.0`):** Adds `76.2 KiB` gz with no WebGL backend, fails Firefox hover/pointer latency budgets (`45.7 ms + U > 50 ms`, `89.2 ms + U > 100 ms`, pan/zoom `771.7 ms` max spike), and shares the same Canvas 2D hardware raster diffs.
- **PixiJS/WebGPU (`pixi-webgpu`):** Cannot satisfy the flag-free Linux desktop target (`requestAdapter()` returned `null` on Chrome 156; `navigator.gpu` absent on Firefox 161).
- **Accepted costs of `pixi-webgl-corrective`:** Adds `pixi.js@8.23.0` (`269.4 KiB` gz chunk), ~`56–62 ms` `geometryPrepMs` for 1,000-ribbon lobe decomposition (still `224–313 ms` total first display, 3–4× under the 1,000 ms budget), and maintenance of both the lobe decomposer and the native Canvas 2D fallback path.

## Accepted disclosures and remaining T13 gates

Maintainer acceptance explicitly records two baseline disclosures from `hw-radeon8060s-2026-12-06` rather than silently altering T08 gates:

1. **Headless Mutter virtual monitor (`Meta-0 1920x1200@60`):** `evo` has no physical monitor connected; rendering used real hardware `amdgpu` (`radeonsi strix_halo ACO`) GBM/EGL over pure Wayland (`with-headless-wayland.sh`) with Mutter 60 Hz virtual pacing.
2. **Firefox calibration uncertainty (`±20.97 ms` vs `20.0 ms` cap):** Chrome CDP calibration passed (`±11.14 ms`, slope `1.003`). Firefox Gecko Profiler v36 captured genuine compositor presentation markers (`ContentPaint Payload Presented`, slope `1.047`, `17.00 ms` frame interval), exceeding the harness's `20.0 ms` cap by `0.97 ms` on `delay-0` due to summing `maxDeviationFromMedian` (`12.46 ms` from 60 Hz phase spread `4.99–17.90 ms`) with `0.5 × 17.0 ms` (double-counting vsync quantization). Even adding the full `±20.97 ms`, `pixi-webgl-corrective` fits every Firefox budget with wide headroom (hover `34.5 ≤ 50 ms`, selects `35.9–45.2 ≤ 100 ms`, first display `244.8 ≤ 1,000 ms`).
3. **Open for T13 (`#19`):** Native Windows/macOS Chrome & Firefox, macOS Safari, physical-monitor verification where available, and production-package (`packages/browser` T10–T12) performance/accessibility acceptance remain open T13 gates.
