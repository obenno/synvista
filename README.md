# SynVista

**Synteny visualization for humans and agents.**

SynVista is the planned standalone TypeScript extraction of ShinySyn's macro-synteny, micro-synteny, and dot-plot visualization. Its design centers on a shared, host-neutral data model with browser rendering and automation adapters.

**Status: canonical data validation, immutable preparation, and indexed core operations.** Visualization, parsers, and agent tools are planned. Package names are provisional until the npm scope is registered.

## Development

Use Node.js 24 (see `.nvmrc`) and npm. The configured minimum Node.js version is 22.12.

```sh
npm ci
npm run check
npm run build
npm run pack:check
npm run test:packed-core
npm test
npm run fixtures:check
# Install browsers associated with the pinned Playwright version, not @latest:
npm exec -- playwright install chromium firefox webkit
npm run test:browser
```

`npm run format` formats the workspace. Each package emits ESM JavaScript, type declarations, and source maps into its own `dist/` directory.

`npm run check` includes schema drift detection. `npm test` exercises core validation, preparation, queries, schema tooling, and the fixture-integrity CLI. Browser tests currently
prove **engine/harness startup only**, not SynVista rendering or biological
correctness. See [test conventions and pinned browser setup](tests/README.md)
and [fixture manifests, retrieval and review rules](fixtures/README.md).

CI runs the checks above for PRs targeting `dev` and pushes to `dev`. The packed-core check installs a tarball outside the workspace and checks strict ECMAScript-only declarations and a runtime smoke test. Conversion and product browser qualification are separate milestones.

## Workspace

| Package             | Responsibility                                                              | Status                                               |
| ------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------- |
| `@synvista/core`    | Host-neutral data contracts, validation, selection, and layout calculations | [Validation and operations](packages/core/README.md) |
| `@synvista/browser` | Instance-based SVG/canvas renderers and interactions                        | Empty module scaffold                                |

MCscan parsing, Shiny integration, CLI, and MCP packages will be added when their implementations begin. Browser consumers and headless consumers will share the core operations.

## Documentation

- [Architecture and extraction roadmap](docs/architecture.md)
- [Name-check evidence](docs/name-check.md)
- [Implementation records](DEVELOPMENT.md)
- [Agent contribution instructions](AGENTS.md)
- [Fixture provenance requirements](fixtures/README.md)

## Isolated experiments

[Selection optimization](experiments/selection-optimization/README.md) compares
completed TypeScript and Rust/Wasm consumers across row builders (control vs.
indexed-fill results, control vs. dense snapshots), opaque compact selections,
caller-owned coordinate batches, direct counts, and private numeric consumer
columns, backed by offline installed Node/Chromium/Firefox qualification and the
[SO09 decision report](experiments/selection-optimization/report/decision-report.md).
It is not production package functionality, a backend/language decision, or final
performance/memory acceptance.

## Branches

`dev` is the integration branch; create feature branches from `dev` and target pull requests there. Promote tested changes from `dev` to the release branch, `main`.

## Origins

The reference implementation is the neighboring `../ShinySyn` repository, reviewed at commit `0d48d7b`. Its rendering lives in `www/js/synteny.js`; data preparation lives in `server/main_view.server.R` and `utils.R`.

ShinySyn publication: Zhixia Xiao and Hon-Ming Lam, _ShinySyn: a Shiny/R application for the interactive visualization and integration of macro- and micro-synteny data_, Bioinformatics (2022), DOI `10.1093/bioinformatics/btac503`.

## License

MIT. Preserve the original ShinySyn copyright and third-party attributions when porting source code; see the extraction roadmap.
