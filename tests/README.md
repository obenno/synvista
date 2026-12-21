# Test seams

## Available commands

Use Node 24 (`.nvmrc`; minimum supported project version 22.12) and `npm ci`.
Direct test dependencies are exact pins in `package.json`/`package-lock.json`:
Vitest 5.1.0, compatible Vite 8.3.7, Playwright Test 1.65.0, Node declarations
22.20.5, and Zod 4.6.7 for fixture tooling and core schema authoring. Zod is
absent from the core runtime graph.

```sh
npm run check             # formatting, package/demo/test types, schema agreement and drift
npm run build
npm run pack:check        # inventory only; not independent packed consumers
npm run test:packed-core  # independent @synvista/core tarball consumer (NodeNext, ES2022)
npm run test:packed       # independent @synvista/core + @synvista/browser tarball consumers
npm run demo              # local multi-view linked Vite developer demo
npm run demo:build        # production build of demo/ into demo/dist/
npm test                  # deterministic Vitest run, no watch or empty-test pass
npm run fixtures:check    # committed manifest/hash/JSON integrity; never writes
npm run test:browser      # Chromium/Firefox/WebKit product, a11y, and demo Playwright suite
```

Vitest discovers `tests/**/*.test.ts` and `packages/*/tests/**/*.test.ts` in a Node
environment; import `test`/`expect` explicitly from `vitest`. Browser tests belong
in `tests/browser/**/*.spec.ts`, import from `@playwright/test`, and are not loaded
by Vitest. `tsconfig.tests.json` alone opts test/config code into Node/DOM types.
`packages/core/tsconfig.json` still inherits only `ES2022` and `types: []`.
Focused-only tests fail in both runners; neither runner retries failures.

## Pinned engine installation

After `npm ci`, use the workspace CLI, never an unpinned `@latest` invocation:

```sh
npm exec -- playwright --version
npm exec -- playwright install chromium firefox webkit
npm run test:browser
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

## Coverage boundaries

- **Implemented:** fixture CLI behavior against disposable real files, including
  corrupt/missing/malformed artifacts, expectation/evidence consistency, path
  safety, and external retrieval status. No filesystem or runner mocks.
- **Core & S2 correction acceptance:** [T04 fixture matrix](../packages/core/tests/README.md),
  operation/layout suites, and `tests/fixtures/s2-correction-acceptance.test.ts` cover canonical
  shape and semantics, ownership, fingerprints, schema drift, indexed selections, pure shared-scale
  layout, and all 14 S2 correction-ledger assertions.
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
- **Independent packed consumers:** `npm run test:packed` builds actual `.tgz` tarballs for both
  `@synvista/core` and `@synvista/browser`, installs them outside the workspace via `file:` +
  `overrides` without workspace symlinks or tsconfig aliases, and verifies Node ESM bare import
  without browser globals, DOM-free `NodeNext` TypeScript compilation, `bundler` TypeScript
  compilation (`skipLibCheck: false`), Vite production bundling, and Playwright execution across
  both `auto` and forced `canvas` backends.
- Playwright engine automation is complementary to the S4 native-browser matrix.
  Patched Firefox/WebKit results do not establish native Firefox/Safari support,
  keyboard acceptance, GPU rendering, or performance budgets (tracked in T13).

## Primary documentation checked November 10, 2026

- Vitest configuration and requirements: <https://vitest.dev/guide/> and
  <https://vitest.dev/config/>.
- Playwright engine installation/revisions/native-browser limitations:
  <https://playwright.dev/docs/browsers>.
- Playwright projects, failure options and test artifact settings:
  <https://playwright.dev/docs/test-configuration> and CLI dependency dry-run:
  <https://playwright.dev/docs/test-cli>.
- Zod strict objects, JSON values and validation:
  <https://zod.dev/api>.
- CI actions: <https://github.com/actions/checkout> and
  <https://github.com/actions/setup-node>. CI uses complete v7.0.0 commit pins,
  read-only repository permissions, and no persisted checkout credential.
