# SynVista Milestone 4 verification report

All six implementation tickets for [Milestone 4 (#60)](https://github.com/obenno/synvista/issues/60) passed verification on `dev`. This report records the evidence for [maintainer sign-off (#67)](https://github.com/obenno/synvista/issues/67) and the limits that carry forward to M5.

**Signed off on 2026-12-23 (UTC).** The maintainer accepted `dev` at `7fe53fe` and approved closing #61–#67 and parent #60 after the documentation PR passes CI and merges. The sign-off covers the private M4 integration. The platform and public release requirements below remain open.

## Verified source and CI results

[PR #68](https://github.com/obenno/synvista/pull/68) merged into `dev` on 2026-12-23 at 00:50 UTC. The PR head and the merge commit have the same Git tree, `983397439edc22d37e36e64ebea683cb1a879a07`.

| Revision    | Commit                                     | GitHub Actions                                                                    |
| ----------- | ------------------------------------------ | --------------------------------------------------------------------------------- |
| PR head     | `e32ce6feaf98d822f05b2990f73787f9393d2de2` | [51092239710](https://github.com/obenno/synvista/actions/runs/51092239710) passed |
| `dev` merge | `7fe53fe43844017a8d3baf669d10be2563eeb5c9` | [51212374615](https://github.com/obenno/synvista/actions/runs/51212374615) passed |

The [CI workflow](../../.github/workflows/ci.yml) ran three jobs on Ubuntu 24.04. Each Node job skipped the optional R wire test. The R job required that test with `SYNVISTA_REQUIRE_R=1` and passed it, covering all 621 distinct Vitest tests across the jobs.

| `dev` job                                                                                                 | Vitest                | Playwright     | Other results                                                                         |
| --------------------------------------------------------------------------------------------------------- | --------------------- | -------------- | ------------------------------------------------------------------------------------- |
| [Node 22.12.0, npm 10.9.0](https://github.com/obenno/synvista/actions/runs/51212374615/job/158181965263)  | 620 passed, 1 skipped | 69/69 browser  | Build, checks, fixtures, demo, sync and packed consumers passed                       |
| [Node 24.22.3, npm 11.19.1](https://github.com/obenno/synvista/actions/runs/51212374615/job/158181964856) | 620 passed, 1 skipped | 69/69 browser  | Same checks passed                                                                    |
| [R 4.6.2, Node 24.22.3](https://github.com/obenno/synvista/actions/runs/51212374615/job/158181965459)     | 1/1 R wire test       | 6/6 live Shiny | 278 testthat expectations passed, 0 skips; R CMD check: 0 errors, 0 warnings, 0 notes |

Each browser job ran 23 tests per engine in Chromium, Firefox and WebKit. The live Shiny job ran two tests per engine. Both Node jobs passed `npm run check` (formatting, typechecking and 23 generated schemas), `npm run build`, `npm run pack:check`, `npm run fixtures:check`, `npm run shiny:sync:check`, `npm run demo:build`, `npm run test:packed-core` and `npm run test:packed`.

## Acceptance evidence for M4-T01 through M4-T06

The commit beside each ticket identifies its integration into the feature branch. The results below cover the final merged source, including subsequent review fixes. The shared build and test results above apply to every ticket.

### M4-T01 · [MCscan parser and Node loader (#61)](https://github.com/obenno/synvista/issues/61) · `fe22578`

- The [packed host-neutral consumer](../../scripts/packed-consumers/host-neutral-mcscan/) compiled with ES2022, `types: []` and `skipLibCheck: false`. It exercised `@synvista/mcscan` without Node or DOM globals. The [Node consumer](../../scripts/packed-consumers/node-all/runtime.mjs) loaded files through `@synvista/mcscan/node`.
- [Parser](../../packages/mcscan/tests/parsers.test.ts), [conversion](../../packages/mcscan/tests/convert.test.ts) and [loader](../../packages/mcscan/tests/node.test.ts) tests cover 4–6 column BED, seed and lifted anchors, `#` IDs, sequence sizes, `.fai`, `fullLengths`, UTF-8, invalid intervals and strands, duplicate IDs and unresolved endpoints. Core validation and preparation passed for valid outputs.
- The tests check exact `BigInt` orientation and ties, shifted groups mapped by evidence, and the contained-feature cutoff. Scores stay opaque by default, preserving the `L` tag. An explicit score definition enables numeric reduction and dotplot coloring, with diagnostics for unparseable tokens. The fixture comparisons below cover compact and full inputs.

### M4-T02 · [Command-line interface (#62)](https://github.com/obenno/synvista/issues/62) · `d4642f6`

- The [CLI manifest](../../packages/cli/package.json) exposes `synvista` and depends only on core and MCscan. The [subprocess suite](../../packages/cli/tests/cli.test.ts) covers `convert | validate | render`, all six positions for a single stdin source in `convert`, and exit codes 0 (success), 1 (domain) and 2 (usage or I/O).
- A local check ran `validate`, `summarize`, `blocks`, `lookup`, `select block`, `select regions`, `reduce` and all five `render` views twice on the [canonical example](../../tests/shiny-e2e/canonical-fixture.json). All 12 file/stdin pairs returned identical bytes. The five figures contained standalone SVG without `foreignObject`.
- The suite verifies `--out` receipts against written bytes and SHA-256, dotplot overflow policies and one-best-hit reduction from five points to three.

### M4-T03 · [MCP server (#63)](https://github.com/obenno/synvista/issues/63) · `96382ba`

- The [MCP package](../../packages/mcp/package.json) pins `@modelcontextprotocol/sdk` 1.32.3, exports `createSynvistaMcpServer()` and installs `synvista-mcp`. The [in-memory suite](../../packages/mcp/tests/server.test.ts) exercises all ten tools, input and output schemas, annotations, structured results, and pagination (default 100, maximum 1,000). The [stdio suite](../../packages/mcp/tests/stdio.test.ts) verifies discovery and representative load, summary and render calls in a real process.
- Tests cover `datasetPath` and `datasetRef`, bounded LRU eviction during a lookup, and invalidation after a canonical file or conversion input changes or disappears.
- [Filesystem policy tests](../../packages/mcp/tests/security.test.ts) cover permitted roots, path and symlink containment, opt-in writes and overwrite protection. Read-only SVG requests return inline output up to 512 KiB by default, including when a path is supplied. Conversion writes remain disabled in read-only mode.

### M4-T04 · [Shiny bridge and ADR 0008 (#64)](https://github.com/obenno/synvista/issues/64) · `98f06a1`

- [ADR 0008](../adr/0008-standard-shiny-htmlwidgets-protocol.md) defines the `htmlwidgets` protocol and retires legacy ShinySyn messages. [Packaging tests](../../packages/shiny/tests/packaging-and-bundle.test.ts) check the global-free ESM entry, self-contained browser bundle and absence of PixiJS declaration references.
- [Columnar tests](../../packages/shiny/tests/columnar.test.ts) round-trip canonical collections and reject malformed payloads. The stress case prepares 200,000 features, 100,000 pairs, 100,000 observations and one block. [Run 51086872385](https://github.com/obenno/synvista/actions/runs/51086872385) hit the 5 s test timeout. `af4702c` allows 30 s including setup and retains the **under 10 s** preparation assertion. Whole-test times on `dev` were 5.265 s on Node 22 and 4.170 s on Node 24; CI did not log preparation separately.
- [Widget tests](../../packages/shiny/tests/widget-and-shiny.test.ts) and [link tests](../../packages/shiny/tests/linking-registry.test.ts) cover five views, resize, standalone mode, inputs and proxies, rejected and superseded updates, out-of-order mounts, link ownership and disposal.

### M4-T05 · [R package (#65)](https://github.com/obenno/synvista/issues/65) · `75e8a28`

- `R CMD build` and `R CMD check --no-manual` passed for [synvista](../../r/DESCRIPTION). [R help](../../r/man/) and [testthat](../../r/tests/testthat/) cover the tidy builder, raw JSON, five widgets, output and rendering bindings, proxies and linking. The [wire test](../../tests/r/r-package-contract.test.ts) runs the README dataset example and dispatches ten R messages to the appropriate charts.
- `4baed1b` resolved the fixed-revision conflict: `synvista_dataset()` derives omitted or `NULL` revisions from normalized content. Tests verify stable rebuilds, changed data, explicit revisions, rejection of conflicting snapshots and unchanged canonical JSON.
- The [sync script](../../scripts/sync-shiny-assets.mjs) and [drift tests](../../tests/r/shiny-asset-sync.test.ts) verify byte equality. The committed R bundle matched the build locally and in CI: 1,465,597 bytes, SHA-256 `9796ac85e163a2c2cb26254acdb6cb7cf234245eae1f577881f74503fa0d6e6a`. The [R development environment](../../r/pixi.toml) is separate from the locked reference environment.

### M4-T06 · [Integration, CI and documentation (#66)](https://github.com/obenno/synvista/issues/66) · `a8a6acf`

- [Playwright](../../tests/shiny-e2e/shiny.spec.ts) drove the [live R app](../../tests/shiny-e2e/app.R) through all five views, canonical and columnar input, eight proxy actions, `_select`, `_brush`, `_viewport`, `_focus` and `_status` round-trips, linking and SVG/PNG downloads. Changing query length from 1,000 to 999 propagated a new revision to linked views; restoring the input restored the original revision.
- The [packed checks](../../scripts/check-packed.mjs) installed all six archives in external consumers. Type checks, bare imports, both installed binaries, stdio handshake, Vite build and browser execution passed. Neither `browser` nor `shiny` exposed PixiJS types in `dist/**/*.d.ts`.
- The [project README](../../README.md), [architecture](../architecture.md), [testing guide](../../tests/README.md) and guides for [MCscan](../../packages/mcscan/README.md), [CLI](../../packages/cli/README.md), [MCP](../../packages/mcp/README.md), [Shiny](../../packages/shiny/README.md) and [R](../../r/README.md) document the supported interfaces and limits.

## Package identities at `7fe53fe`

Both Node jobs and a local Linux x64 run with Node 24.19.0 and npm 11.17.0 produced identical sizes and SHA-256 digests for the six private `@synvista` packages.

| Archive                      |   Bytes | SHA-256                                                            |
| ---------------------------- | ------: | ------------------------------------------------------------------ |
| `synvista-core-0.0.0.tgz`    |  239878 | `4f61cda9055b61af70a1a7fa9aa1268041e3c781b560207660bcbceab6380796` |
| `synvista-browser-0.0.0.tgz` |  454684 | `b4fda2078f42c07666fa3598306dce7e25cd7676db4a0829e5a58d916ca0df44` |
| `synvista-mcscan-0.0.0.tgz`  |   47008 | `24ec6b98d90dc4a851c52920243bc256c5ac123271402957be03f27512ffcb7f` |
| `synvista-shiny-0.0.0.tgz`   | 1808831 | `3f8404c37cf81e006cc60679335ad1691764992e820ab7946b9cdb01fd6bfcfa` |
| `synvista-cli-0.0.0.tgz`     |   45537 | `5c01de721c1a8d99e592bf697640d357a7af6a9838bdd46292ba464d7658ea2a` |
| `synvista-mcp-0.0.0.tgz`     |   57440 | `12d41f187630a175e416c4d0ea18d48f9805978574e85e535b6d33afa8ce83bd` |

## Local verification and fixture integrity

On Linux x64, the complete Vitest run with R required passed 621/621 tests in 54 files. A first run overlapped `npm run test:packed`, which rebuilds core and changed a timestamp asserted by the [conversion CLI test](../../tests/fixtures/conversion-cli.test.ts). Running the suites sequentially passed without changing the test. Local Chromium and Firefox passed 46/46 browser and 4/4 live Shiny tests. WebKit coverage comes from CI. R 4.4.3 passed 278 expectations and `R CMD check` with zero errors, warnings or notes.

The diff from pre-M4 `dev` (`581c5ba38f78948c4bed3375ebb044557e7549fd`) to `7fe53fe` was empty for `packages/core`, `packages/browser`, `fixtures`, `tools/fixtures`, `tools/reference`, `pixi.toml` and `pixi.lock`. The canonical schema stays at `0.1.0`. The root lock SHA-256 is `cbea7e35d362d85877e185ead5a0570958ca3720ae82d488a4a1fb6a3dcd435e`.

- CI checked five manifests and reported 18 optional external artifacts unavailable. Locally `npm run fixtures:check -- --require-external` verified all 18. `pixi run --locked reference-test` passed 47 tests. The read-only checks passed 36 T03 and 49 M3 assertions and verified seven M3 correction entries.
- [T05 regeneration](../../fixtures/canonical/README.md#regenerate-explicitly) reproduced the compact directory and [full aggregate audit](../../fixtures/canonical/full-audit.json) byte for byte. The separate `@synvista/mcscan/node` full-input check matched 58,489 features, 37,891 pairs and 60,564 observations. The default yielded 140 blocks. With `minimumContainedFeaturesPerSide: 30`, 72 remained (44 forward, 28 reverse) with 36,952 memberships. Full input and row-level output remain local.

## Scope remaining after M4

M4 covers the private `0.0.0` packages on `dev`. The [M5 roadmap](../architecture.md#5-release-readiness-planned--post-m4--m5) retains these limits:

- Schema `0.2.0` exon/transcript hierarchies, `.simple`, `.anchors.new`, GFF3/GTF, BLAST/LAST and sequence-alignment orchestration remain outside M4. R accepts tidy tables and canonical JSON; MCscan parsing stays in the adapter.
- CLI and MCP support headless SVG only. MCP Streamable HTTP, remote authentication and TLS remain deferred. Browser widgets support PNG downloads.
- Native macOS Safari, Windows/macOS Chrome and Firefox, and Linux physical-display verification remain open. Playwright engine runs cover automation only. The [internal alpha report](t13-alpha-verification.md) records the original hardware scope.
- `dev` to `main` promotion and public npm/CRAN publication require separate release approval.
