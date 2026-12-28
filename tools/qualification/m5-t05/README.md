# M5-T05 Portable Native Browser Qualification Kit (`v0.1.0`)

Use this kit on **Windows** (native Chrome, Firefox), **macOS** (native Chrome, Firefox, Safari), and **physical-display Linux** (native Chrome, Firefox) to qualify the published SynVista `v0.1.0` packages (`c1d4d57`).

## Prerequisites

- **Node.js ≥ 22.12.0** (Node 24 recommended)
- **Target native browsers** installed locally (do not substitute Playwright WebKit for Safari or a virtual monitor for physical-display Linux)
- **Optional for Shiny round-trip:** R ≥ 4.3 with `shiny`, `htmlwidgets`, `jsonlite`, and `synvista` `0.1.0` installed from R-universe:

```r
install.packages("synvista", repos = c("https://obenno.r-universe.dev", "https://cloud.r-project.org"))
stopifnot(packageVersion("synvista") == "0.1.0")
```

## Run the Browser Harness (Windows / macOS / Linux)

From the repository root (or any directory containing `tools/qualification/m5-t05/`):

```bash
# Option A: install published @synvista/core@0.1.0 and @synvista/browser@0.1.0 from npm
node tools/qualification/m5-t05/qualify.mjs --out ./m5-t05-reports

# Option B: use verified local GitHub Release v0.1.0 tarballs
node tools/qualification/m5-t05/qualify.mjs --tarballs ./v0.1.0-release --out ./m5-t05-reports

# Add --shiny to also launch tests/shiny-e2e/app.R on http://127.0.0.1:4180/
node tools/qualification/m5-t05/qualify.mjs --shiny --out ./m5-t05-reports
```

## Per-Browser Steps

Repeat for each required native browser:

- **Windows:** Chrome, Firefox
- **macOS:** Chrome, Firefox, Safari
- **Linux (physical display):** Chrome, Firefox

1. Open `http://127.0.0.1:4179/` in the native browser.
2. Fill in **Browser label** (exact version, e.g. `macOS 15.3 Safari 18.3`), **Display / Power notes** (resolution, refresh Hz, physical monitor, AC/battery), and **Tester**.
3. Click **Run Automated Checks**. Verify all 12 automated checks pass (or inspect any warning, e.g. if `WEBGL_lose_context` behaves differently on Safari).
4. Complete the 6 **Interactive / Manual** checks directly on the live charts (pointer selection, Tab/Arrow keyboard focus, Density brush drag, Micro/Dotplot zoom & reset, SVG/PNG downloads via browser download manager, and live Shiny round-trip at `http://127.0.0.1:4180/` + `?canvas`).
5. Click **Save Report JSON** — the report is written to `./m5-t05-reports/<platform>-<browser>-<timestamp>.json`.

## Linux Native Automated Runner

On Linux with native Chrome, native Firefox + `geckodriver`, and the verified `v0.1.0` release directory:

```bash
node tools/qualification/m5-t05/run-linux-native.mjs \
  --tarballs .local/m5-t05-v0.1.0/release \
  --out .local/m5-t05-v0.1.0/linux-native-functional
```

Wrap with `experiments/renderer-benchmark/scripts/with-headless-wayland.sh` only for virtual-monitor runs (must be recorded as `virtualMonitor: true` and cannot satisfy the physical-display gate without an explicit #75 amendment).

## Submitting Reports

Share the generated `m5-t05-reports/*.json` files (and any notes/screenshots for failures) to merge into `docs/verification/m5-platforms.md` and attach to [#75](https://github.com/obenno/synvista/issues/75).
