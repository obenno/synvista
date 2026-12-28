# Test seams

## Available commands

Use Node 24 (`.nvmrc`; minimum supported project version 22.12.0) and `npm ci`.
Direct test dependencies are exact pins in `package.json`/`package-lock.json`:
Vitest 5.1.0, compatible Vite 8.3.7, Playwright Test 1.65.0, Node declarations
22.20.5, and Zod 4.6.7 (used for core schema authoring, fixture tooling, and
`@axonflux/synvista-mcp` runtime tool schemas; Zod remains strictly absent from the
`@axonflux/synvista-core`, `@axonflux/synvista-browser`, `@axonflux/synvista-mcscan`, and `@axonflux/synvista-shiny`
runtime graphs).

```sh
npm run check             # formatting, package/demo/test types, schema agreement and drift
npm run build             # build all 6 workspaces + @axonflux/synvista-shiny browser IIFE bundle
npm run shiny:sync:check  # verify r/inst/htmlwidgets/lib/synvista/ matches built @axonflux/synvista-shiny bundle
npm run pack:check        # tarball inventory dry-run across all 6 workspaces
npm run test:packed-core  # independent @axonflux/synvista-core tarball consumer (NodeNext, ES2022)
npm run test:packed       # independent 6-package tarball consumers (TS, Node, CLI, MCP, Vite+Playwright)
npm run demo              # local multi-view linked Vite developer demo
npm run demo:build        # production build of demo/ into demo/dist/
npm ci --prefix docs/site # isolated Astro and Starlight tools (Node 24, guide checks only)
npm run test:docs         # built research guide, local consumers and live Shiny (R + Chromium)
npm test                  # deterministic Vitest run across all 6 packages + repo tests
npm run fixtures:check    # committed manifest/hash/JSON integrity; never writes
npm run test:browser      # Chromium/Firefox/WebKit product, a11y, and demo Playwright suite
npm run test:shiny-e2e    # live Shiny Playwright E2E against the r/ synvista package
# Isolated R package checks (keeps root pixi.toml/pixi.lock untouched):
pixi run --manifest-path r/pixi.toml test   # R testthat unit tests
pixi run --manifest-path r/pixi.toml check  # R CMD build + R CMD check --no-manual
```

Vitest discovers `tests/**/*.test.ts` and `packages/*/tests/**/*.test.ts` in a Node
environment; import `test`/`expect` explicitly from `vitest`. Browser tests belong
in `tests/browser/**/*.spec.ts` (`playwright.config.ts`), and live Shiny E2E tests
belong in `tests/shiny-e2e/**/*.spec.ts` (`playwright.shiny.config.ts`); neither
Playwright suite is loaded by Vitest. `tsconfig.tests.json` alone opts test/config
code into Node/DOM types. `packages/core/tsconfig.json` and
`packages/mcscan/tsconfig.json` inherit only `ES2022` and `types: []`
(`skipLibCheck: false`). Focused-only tests fail in both runners; neither runner
retries failures.

## Pinned engine installation

After `npm ci`, use the workspace CLI, never an unpinned `@latest` invocation:

```sh
npm exec -- playwright --version
npm exec -- playwright install chromium firefox webkit
npm run test:browser
npm run test:shiny-e2e
```

The Playwright package selects compatible browser revisions. Reinstall after an
intentional Playwright/lockfile update; review the version change and rerun all
engines. For Linux system dependencies, on a supported machine with permission
to install OS packages:

```sh
npm exec -- playwright install --with-deps chromium firefox webkit
```

This may request administrator privileges for OS packages. CI uses this command
on Ubuntu 24.04, not a preexisting user browser cache. A restricted machine should
report missing libraries/engines as blockers, not set skip flags or silently
exclude a project. For diagnosis only, run one project explicitly:

```sh
npm run test:browser -- --project=chromium
npm run test:browser -- --project=firefox
npm run test:browser -- --project=webkit
npm run test:shiny-e2e -- --project=chromium --project=firefox
```

Inspect the pinned Linux dependency plan without changing system packages:

```sh
npm exec -- playwright install-deps --dry-run webkit
```

This simulates apt installation and exits nonzero when required packages are
missing. Its complete dependency list can exceed the shared libraries blocking
this minimal harness. Do not treat a diagnostic workaround as a normal-run pass.

Failure traces go to ignored `test-results/`. Inspect a trace with the pinned
CLI: `npm exec -- playwright show-trace <path-to-trace.zip>`.

## Live Shiny E2E launcher resolution

The live suite exercises the [ADR 0008 widget protocol](../docs/adr/0008-standard-shiny-htmlwidgets-protocol.md), including revision changes across linked views.

`tests/shiny-e2e/shiny.spec.ts` installs `r/` into a disposable temporary R library,
spawns `tests/shiny-e2e/app.R` on an ephemeral `127.0.0.1:<port>`, and tears down the
entire Shiny process group in `afterAll`. It detects the R launcher in order:

1. `SYNVISTA_RSCRIPT` environment variable (explicit override)
2. `Rscript` on `PATH` (used directly in CI's `r-shiny` job)
3. `pixi run --manifest-path r/pixi.toml Rscript` (local fallback keeping root `pixi.toml`/`pixi.lock` untouched)

## Coverage boundaries

- **[Research guide](../docs/site/README.md):** `tests/docs/` runs separately from the demo and live app suites. It checks all runtime export headings, internal links, downloads, keyboard interaction, teardown and local examples at the Project Pages base. Use `pixi run --manifest-path r/pixi.toml npm run test:docs` if R and Rscript are unavailable on PATH.

- **Fixture & S2 correction acceptance:** [T04 fixture matrix](../packages/core/tests/README.md),
  operation/layout suites, `tests/fixtures/conversion-cli.test.ts`, and
  `tests/fixtures/s2-correction-acceptance.test.ts` cover canonical shape and semantics,
  ownership, fingerprints, schema drift, indexed selections, pure shared-scale layout,
  and all 14 S2 correction-ledger assertions without modifying sealed T03/T05 fixtures.
- **Browser product, lifecycle & demo coverage:** `packages/browser/tests/` covers geometry/lobe
  decomposition, analytical picking, color/option validation, revision registry, atomic update
  races, event ordering/isolation, backend GPU hygiene, SVG/PNG export, cross-view linking, and
  recovery adapters across all five views. `tests/browser/` exercises real Chromium/Firefox/WebKit
  rendering across parallel (`parallel-chart.spec.ts`), circular + 0 px reverse-chord oracle
  (`circular-chart.spec.ts`), density + brush (`density-chart.spec.ts`), microsynteny + 0 px
  twisted-ribbon oracle (`micro-chart.spec.ts`), 2D dotplot + 100k workload
  (`dotplot-chart.spec.ts`), SVG/PNG export (`export.spec.ts`), cross-view linking
  (`m3-linking.spec.ts`), atomic updates & native keyboard accessibility
  (`t11-updates-accessibility.spec.ts`), and the production-built multi-view linked Vite demo
  (`t12-demo.spec.ts`).
- **MCscan adapter (`packages/mcscan/tests/`):** Covers 4–6 column BED, `.anchors`,
  `.lifted.anchors`, `.chrom.sizes`/`.fai` parsing, `#`-prefixed IDs, exact `BigInt`
  covariance ties, non-zipped shifted lifted groups, opt-in numeric score definitions,
  parity against committed compact T03/T05 inputs (full T03 raw inputs stay local under `.external/`), and `@axonflux/synvista-mcscan/node` file loading
  with UTF-8/symlink/`allowRoots`/`maxBytes` guards.
- **CLI adapter (`packages/cli/tests/`):** Spawns real `synvista` subprocesses testing
  every subcommand (`convert`, `validate`, `summarize`, `blocks`, `lookup`, `select block`,
  `select regions`, `reduce`, `render` across all 5 views), stdin `-` piping, `--out`
  SHA-256 receipts vs raw SVG stdout, dotplot `maxVectorPoints` overflow policies, and
  exit codes `0` / `1` / `2`.
- **MCP server (`packages/mcp/tests/`):** Exercises all 10 tools in memory via
  `createSynvistaMcpServer()`. A real `synvista-mcp` stdio subprocess verifies discovery,
  loading, summary and rendering. Tests cover `inputSchema`/`outputSchema`/`structuredContent`, LRU cache hit/invalidation
  on disk modification/removal, bounded pagination, symlink/traversal rejection outside
  `--allow-root`, gated `--output-dir`/`--allow-write`, and inline SVG cap enforcement.
- **Shiny JS bridge, R package, & live Shiny E2E:** `packages/shiny/tests/` covers
  `synvista-columnar/1` unpacking (including 100k-pair stress check), 5-view widget
  lifecycle, `synvista:proxy` routing, namespaced Shiny inputs, linking registry, and
  IIFE bundle integrity. `r/tests/testthat/` + `R CMD check --no-manual` + `npm run shiny:sync:check`
  validate the R package. `tests/shiny-e2e/shiny.spec.ts` drives a real Shiny app
  (`tests/shiny-e2e/app.R`) across all 5 views, columnar + canonical JSON pass-through,
  all 8 `synvistaProxy()` actions, all 5 reactive Shiny input round-trips (`_select`,
  `_brush`, `_viewport`, `_focus`, `_status`), declarative `synvista_link_macro_density_micro`
  linking, and real browser SVG/PNG downloads.
- **Independent 6-package packed tarball consumers (`scripts/check-packed.mjs`):**
  1. **Consumer 1 (`--core-only` and full):** DOM/Node/Zod-free `NodeNext` (`ES2022`, `types: []`, `skipLibCheck: false`) + runtime for `@axonflux/synvista-core`.
  2. **Consumer 1b (full):** Host-neutral `NodeNext` (`ES2022`, `types: []`, `skipLibCheck: false`, zero `zod`) + runtime for `@axonflux/synvista-core` + `@axonflux/synvista-mcscan` root.
  3. **Consumer 2 (full):** All 6 tarballs installed in Node without symlinks; verifies bare ESM global-free imports, recursive zero-`pixi.js`/`@pixi/` scan across every `dist/**/*.d.ts` in BOTH `@axonflux/synvista-browser` and `@axonflux/synvista-shiny`, `@axonflux/synvista-mcscan/node` file loading, `@axonflux/synvista-shiny` columnar unpack, `synvista` CLI bin execution (`convert`, `validate`, `summarize`, `render`), and `synvista-mcp` stdio JSON-RPC handshake + tool calls.
  4. **Consumer 3 (full):** Browser `bundler` TS (`skipLibCheck: false`, `types: []`, zero `zod`) + Vite production build + Playwright Chromium & Firefox execution covering `@axonflux/synvista-core`, `@axonflux/synvista-browser`, and `@axonflux/synvista-shiny`.
- Playwright engine automation is complementary to the native-browser matrix.
  Patched Firefox/WebKit results do not establish native Firefox/Safari support,
  keyboard acceptance, GPU rendering, or performance budgets (gated to M5).

## Primary documentation checked

- Vitest configuration and requirements: <https://vitest.dev/guide/> and
  <https://vitest.dev/config/>.
- Playwright engine installation/revisions/native-browser limitations:
  <https://playwright.dev/docs/browsers>.
- Playwright projects, failure options and test artifact settings:
  <https://playwright.dev/docs/test-configuration> and CLI dependency dry-run:
  <https://playwright.dev/docs/test-cli>.
- Zod strict objects, JSON values and validation: <https://zod.dev/api>.
- CI actions: <https://github.com/actions/checkout>,
  <https://github.com/actions/setup-node>, and <https://github.com/r-lib/actions>.
  CI uses full commit SHA pins (`actions/checkout` v7.0.0, `actions/setup-node` v7.0.0,
  `r-lib/actions` v2.14.1), read-only repository permissions, and no persisted checkout
  credential.
