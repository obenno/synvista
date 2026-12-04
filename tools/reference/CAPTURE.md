# Executed reference capture (T03)

This command executes pinned ShinySyn, not a Python/TypeScript reconstruction.
R/Pixi requirements remain in [README.md](README.md). Node **24.19.0** and npm
**11.17.0** were used; the repository npm lock supplies Playwright **1.65.0** and
Chromium **158.0.8127.18**. Browser prerequisites must already be available; this
workflow never installs OS packages. Linux x86-64 is the locked R platform.

## Reproduce twice

```sh
npm ci
npm exec -- playwright install chromium
export PIXI_CACHE_DIR=/data/tmp/opencode/synvista-alpha/t02-clean-cache
export PIXI_NO_CONFIG=1
export TMPDIR=/data/tmp/opencode
pixi install --locked
pixi run --locked capture-reference --output /data/tmp/opencode/reference-run-1
pixi run --locked capture-reference --output /data/tmp/opencode/reference-run-2
pixi run --locked python tools/reference/capture.py compare /data/tmp/opencode/reference-run-1 /data/tmp/opencode/reference-run-2
pixi run --locked reference-test
node tools/reference/check-recorded.mjs
npm run fixtures:check
```

Outputs must be **new directories** outside the reference checkout. A failure
leaves logs/`failure.json`, never `capture.json`. Success means required execution
and reviewed assertions passed; individual legitimate legacy errors remain errors
in the case results. `--suite compact` runs only controlled R cases, not the
mandatory full app; its report identifies that scope. Capture requires
`fixtures/reference/compact/expected.json` in both modes and also
`fixtures/reference/full/expected.json` for `--suite all`.

## Execution boundaries

- **App session:** original directory UI/`www` routing, original `app.R` server
  function and `server/main_view.server.R`; upload all four original sample files.
  Select every server-supplied sequence choice in its original order; no arbitrary
  top-N subset. Dot plot explicitly off, parallel view, one-best on/off logged.
  Native Chromium mouse clicks hit exposed real SVG paths. Served
  `synteny.min.js` constructs `selected_macroRegion`; actual R returns
  `plotSelectedMicroSynteny`. Browser does not construct selection payloads.
- **Compact controlled R:** `testServer()` invokes the same original server with
  self-authored file-input records. The fixed 30-feature filter makes tiny macro
  ribbons unclickable, hence explicit logged selected-region inputs at this seam.
  All inputs live under `tools/reference/inputs/`; actual errors are retained.
- **Controlled served-handler replay:** the real minified functions receive the
  exact compact R messages. This establishes small-case JS outcomes/row widths,
  **not** an additional app round trip. Empty/tiny/unmatched failures are labeled.
- No source compatibility patch. The real session's locked message method is
  temporarily replaced through a directory-app server hook, relocked, and always
  forwards untouched arguments to its original method. Controlled sessions use
  the documented unlocked MockShinySession seam. `instrumentation.json` hashes
  every hook file; source checkout and inputs are checked before/after. Serialized
  arguments are unchanged. An entirely untapped app repeats uploads/native clicks;
  exact browser results must agree. Untapped compact R states must agree too.
  Both controls use the repeat check's JSON comparison: `true` differs from `1`.

`semantic.json` preserves every biological array/column/value/null in original
order, including errors and stable warning text. It projects named results rather
than transport envelopes. Raw frames, session IDs, ephemeral ports/paths, upload
RPCs and logs stay in separate files; they are not falsified into deterministic
transport. No biological sorting or row removal is allowed. `compare` fails on
reordered rows. It also compares the complete `app/r-results.json` records,
including lifted/seed-joined state beyond the selected regions; missing records
for an app capture fail. Screenshots support, never replace exact payload checks.

## Recorded fixtures and review

- `fixtures/reference/compact`: redistributable self-authored inputs, actual R
  messages/results/actions/warnings, untapped result control, retained source and
  notices, environment inventory, 36 reviewed literal/exact-hash assertions.
- `fixtures/reference/full`: strict executed-reference manifest, compact reviewed
  expectations/source/environment/instrumentation; full sample/raw results and six
  screenshots are content-addressed **external** artifacts. All original producer
  versions/accessions/data licenses remain null. No bundled-data permission is
  inferred from the software MIT license.
- `record-fixtures.py` is explicit staging only; requires an existing reviewed
  `expected.json`. It **never writes expectations**. `--replace-recording` replaces
  only captured artifacts/manifest for diff review. Before writing either fixture
  or the store, staging verifies both variants' artifacts, the complete compact
  input inventory, pinned sample inputs, and the capture-time Pixi lock digest.
  Screenshots must appear in the capture report. Output files must be independent
  regular files; symlinked paths and hard-linked targets are rejected.
  The eight capture hook files must match the hashed instrumentation inventory. After a
  hook change, capture again; do not attach current hooks to an old recording.
  Existing committed `harness/` files remain the versioned execution snapshot,
  not a claim that the latest tool source is byte-identical. The T03 review changed
  only repeat comparison/assertion validation in `capture.py`; recorded hooks and
  evidence were not regenerated. The independent review record lists new
  current-harness runs.
  To revise results, first capture to a new directory, independently inspect the
  result/error/attribution differences, review expected changes, then stage and
  review hashes/provenance together.
- `check-recorded.mjs` validates compact integrity and semantic expectations
  without R/network/regeneration. It reads the raw results and each reviewed
  expectation by manifest reference, even when older copies remain in the tree.
  Vitest exercises read-only success and a
  hash-consistent invented-partner corruption; integrity alone cannot detect the
  latter. Empty assertion sets and assertions without a comparison fail rather
  than reporting a vacuous pass.
  `capture.py check RUN --expected FILE` checks a fresh run read-only.

Each external artifact's retrieval command records the `--store` supplied when
staging. The historical T03 recording used `/data/tmp/opencode/synvista-alpha/t03-content`, e.g.:

```sh
pixi run --locked python tools/reference/artifacts.py retrieve --manifest fixtures/reference/full/manifest.json --artifact raw-results --store /data/tmp/opencode/synvista-alpha/t03-content
```

Retrieval verifies source hash, refuses changed targets, copies independent bytes
into ignored `.external/<sha256>/name`. On another host, transfer the approved
store first (no public hosting authorized); the original sample is independently
available through `reference-prepare` at its exact source pin. Raw capture hashes
are not promised reproducible: new session IDs/ports are expected. Regenerate
semantic results with `capture-reference` and compare, rather than claiming new
raw bytes match the old session. Strict `fixtures:check -- --require-external`
requires retrieved artifacts; missing optional artifacts are explicitly
unavailable, not verified.

Measured results, coverage matrix and correction handoff:
[`docs/research/reference-capture-2026-11-10.md`](../../docs/research/reference-capture-2026-11-10.md).

## Primary APIs checked November 10, 2026

Live official docs plus installed locked declarations/source were checked. The
developer index returned HTTP 429; known official pages were fetched directly.

- `https://shiny.posit.co/r/reference/shiny/latest/testserver.html`
- `https://shiny.posit.co/r/reference/shiny/latest/mockshinysession.html`
- `https://playwright.dev/docs/api/class-websocket`
- `https://playwright.dev/docs/api/class-mouse`
- `https://pixi.prefix.dev/latest/workspace/lock_file/`

The directory `serverFuncSource` hook and method-binding instrumentation are
version-specific Shiny **1.14.0** capture mechanics, not a new supported product
API. Untapped equality guards their effect. Both dependency locks are unchanged.
