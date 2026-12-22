# ADR 0008 — Standardize `@synvista/shiny` and `r/` on idiomatic `htmlwidgets` and Shiny proxy/input conventions

- **Status:** Accepted (2026-12-22, Milestone 4 decision for M4-T04 / `#64` and M4-T05 / `#65`)
- **Specifications:** M4 (`#60`), M4-T04 (`#64`), M4-T05 (`#65`)
- **Supersedes:** Legacy ShinySyn message-name and outbound-input compatibility note in [`docs/architecture.md`](../architecture.md)

## Decision

SynVista standardizes `@synvista/shiny` (`packages/shiny`) and the in-repo R package `synvista` (`r/`) on idiomatic **`htmlwidgets`**, structured **Shiny input namespaces**, and a single typed **Shiny proxy message channel** rather than preserving legacy ShinySyn wire-protocol quirks.

Legacy ShinySyn custom messages (`plotMacroSynteny`, `plotDotView`, `plotSelectedMicroSynteny`, `center_microSynteny`, `updateChrFontSize`), legacy outbound inputs (`selected_macroRegion`, 11-column row-dump `selected_anchors`), and misspelled legacy DOM IDs (`#marcoSynteny_download`) are intentionally dropped. ShinySyn will migrate to SynVista's standard R and Shiny APIs on top of `r/` and `@synvista/shiny`.

### Standardized protocol contract

1. **Canonical and columnar wire payloads:**
   - Every widget `renderValue` and proxy `update` payload accepts either a canonical `0.1.0` `SyntenyDataset` object, a raw canonical `0.1.0` JSON string (zero-reparse pass-through from R), or a versioned compact columnar envelope (`format: "synvista-columnar/1"`, `schemaVersion: "0.1.0"`).
   - `@synvista/shiny` unpacks columnar envelopes into canonical `0.1.0` datasets and validates/prepares them via `@synvista/core` (`validateDataset()` / `prepareDataset()`) before mutating chart state. Invalid payloads never replace committed widget state and surface structured diagnostics.
2. **Idiomatic `htmlwidgets` lifecycle:**
   - `@synvista/shiny` exposes a standard `htmlwidgets` output binding (`name: "synvista"`, `type: "output"`) with `renderValue(x)` and `resize(width, height)` plus idempotent `dispose()` cleanup (including Shiny `shiny:unbound` teardown and disposal before an asynchronous chart mount finishes).
   - A single controller supports all five `@synvista/browser` views (`parallel`, `circular`, `density`, `micro`, `dotplot`), applying atomic same-view updates or clean cross-view remounts.
3. **Namespaced Shiny input bridge (standalone-safe):**
   - When `window.Shiny.setInputValue` is present, each widget emits compact, structured JSON payloads under its output element ID:
     - `<outputId>_select` — macro block selection (`parallel`, `circular`) or micro feature/pair selection (`micro`).
     - `<outputId>_brush` — 1D density brush window changes (`density`).
     - `<outputId>_viewport` — 2D dotplot viewport changes (`dotplot`) and micro horizontal zoom changes (`micro`).
     - `<outputId>_focus` — microsynteny `centerOnFeature` focus changes (`micro`).
     - `<outputId>_status` — lifecycle state, active backend, dimensions, diagnostics, and export summaries for all views.
   - Outside Shiny (standalone HTML, Quarto, or R Markdown documents where `window.Shiny` is absent), input emission and proxy registration no-op cleanly without errors.
4. **Unified Shiny proxy channel (`synvista:proxy`):**
   - Imperative server-to-client commands flow through one custom message handler (`"synvista:proxy"`) keyed by target widget `id` and discriminated by `action`:
     - `update` (dataset, options, view, or declarative links)
     - `selectBlock` (macro views)
     - `setBrushWindow`, `clearBrush` (density view)
     - `centerOnFeature` (micro view)
     - `setViewport` (dotplot view)
     - `resetZoom` (micro and dotplot views)
     - `exportSvg`, `exportPng` (all five views, optionally triggering client-side download via `@synvista/browser`'s `downloadBlob`)
5. **Declarative client-side cross-view linking:**
   - Client-side cross-view linking is coordinated by a widget registry wired strictly over `@synvista/browser`'s public `linkDensityMicro` and `linkMacroDensityMicro` APIs.
   - Links tolerate out-of-order widget mounting, same-view dataset revision refreshes (`setDataset`), cross-view remounts, and participant disposal without leaking listeners or disposing sibling charts.
6. **Dual distribution boundary:**
   - `@synvista/shiny` publishes both a global-free ESM library (`dist/index.js` + `dist/index.d.ts`, zero `pixi.js` / `@pixi/` references in `dist/**/*.d.ts`, safe to import in bare Node ESM) and a deterministic self-contained browser IIFE bundle (`dist/bundle/synvista-shiny.js`) attaching `globalThis.SynVistaShiny` for syncing into `r/inst/htmlwidgets/lib/synvista/`.

## Rejected alternatives and trade-offs

- **Preserving legacy ShinySyn wire messages and input shapes:** Carrying forward misspelled DOM selectors (`#marcoSynteny_download`), ad-hoc message names (`plotMacroSynteny`, `updateChrFontSize`), and full 11-column anchor dumps (`selected_anchors`) on every dotplot zoom would permanently bake legacy coupling into SynVista's public R/Shiny API and regress 100k-pair responsiveness by cloning full row tables across the Shiny websocket on every zoom. Dropping legacy quirks gives Shiny, Quarto, and R Markdown users a clean, predictable API and lets ShinySyn migrate once onto standard `synvista` widgets and `synvistaProxy()`.
- **Row-oriented JSON only without columnar transport:** Canonical `0.1.0` JSON remains first-class for interoperability and raw-string pass-through, but serializing 100k-row R `data.frame` objects as row-oriented JSON arrays in `jsonlite` adds heavy CPU and byte overhead in R. Adding a compact, explicitly versioned `"synvista-columnar/1"` envelope preserves canonical `0.1.0` semantics (unpacked and validated through `@synvista/core`) while keeping R-to-browser transfer fast.
- **Direct Shiny coupling inside `@synvista/browser`:** Keeping `@synvista/browser` strictly Shiny-agnostic preserves clean host boundaries (`core` ← `browser` ← `shiny` → `r/`) and avoids leaking `htmlwidgets` or `window.Shiny` assumptions into non-R web apps.

## Consequences and verification obligations

- **M4-T04 (`#64`):** `@synvista/shiny` delivers the columnar unpacker (including a 100k-pair stress check), five-view widget controller, Shiny input/proxy bridge, declarative linking registry, global-free ESM build with zero `pixi.js` `.d.ts` leaks, and self-contained IIFE bundle, verified by Vitest unit tests.
- **M4-T05 (`#65`):** The `r/` (`synvista`) R package targets this contract directly (`synvista_parallel()`/`circular()`/`density()`/`micro()`/`dotplot()`, `synvistaOutput()`, `renderSynvista()`, `synvistaProxy()`, `synvista_dataset()`, and client-side linking helpers) and deterministically syncs `dist/bundle/synvista-shiny.js` into `r/inst/htmlwidgets/lib/synvista/`.
- **M4-T06 (`#66`):** Live Shiny Playwright E2E tests verify real R/Shiny round-trips across all five views, proxy commands, Shiny inputs, cross-view linking, and SVG/PNG exports, alongside packed-tarball consumer checks for `@synvista/shiny`.
