# SynVista release runbook

The active target version is `0.2.2` for six public npm packages under the `@axonflux` scope (`@axonflux/synvista-{core,browser,mcscan,shiny,cli,mcp}`, `latest`) and R package `synvista` on `https://obenno.r-universe.dev`. The root stays private. See the [name check](name-check.md) for scope ownership history (`@synvista/*@0.1.0` deprecated in favor of `@axonflux/synvista-*@0.2.0`). Automated OIDC Trusted Publishing runs via `.github/workflows/release.yml` bound to the `npm-publish` GitHub environment.

## Prepare a change

1. Update the private root and six `packages/*/package.json` versions together. Pin internal dependencies to the same exact version. Update `CLI_VERSION`, `SERVER_VERSION` and `MCSCAN_CONVERTER_VERSION` in `packages/{cli/src/types,mcp/src/types,mcscan/src/convert}.ts`, binary expectations and `tests/release.test.ts`. Keep dataset schema `0.1.0` independent. Review any changes to conversion provenance.
2. Update `r/DESCRIPTION`, `r/inst/htmlwidgets/synvista.yaml`, [R news](../r/NEWS.md), the [changelog](../CHANGELOG.md), package READMEs, site, examples and the versioned commands below. Keep `obenno <obenno@users.noreply.github.com>` as the R maintainer. Reconfirm contact and destinations with the maintainer before release.
3. Run `npm install --package-lock-only --ignore-scripts`, `npm ci`, `npm run build` and `npm run shiny:sync`. Review the dependency, notice, bundle and lock diffs. Commit the intended files on a branch for review into `dev`. Keep credentials and all rehearsal outputs outside the checkout.

## Rehearse on one clean commit

Use Linux, Node 24, npm 11.17.0, Python ≥3.12, GNU tar, Git, Pixi and the [locked Playwright engines and OS libraries](../tests/README.md#pinned-engine-installation). Use a fresh checkout with no parent `node_modules` and an empty external output directory. Run in order; concurrent builds can race Vitest. Record the commit, tool versions, logs and generated R environment lock. Set `npm_config_offline=true` if all dependencies are cached.

```bash
set -euo pipefail
out=$(mktemp -d)
git rev-parse HEAD
test -z "$(git status --porcelain)"
pixi install --manifest-path r/pixi.toml
cp r/pixi.lock "$out/r-pixi.lock"
export PATH="$PWD/r/.pixi/envs/default/bin:$PATH"
export R_LIBS_USER="$out/lib" R_ENVIRON_USER=/dev/null R_PROFILE_USER=/dev/null
mkdir "$R_LIBS_USER"
export SYNVISTA_REQUIRE_R=1 SYNVISTA_RSCRIPT="$PWD/r/.pixi/envs/default/bin/Rscript"
npm ci
npm run check
npm run build
npm run pack:check
npm run shiny:sync:check
npm test
npm run fixtures:check
npm run demo:build
npm run test:browser
npm run test:packed-core
npm run test:packed
npm test -- tests/r/r-package-contract.test.ts
Rscript --vanilla -e 'testthat::test_local("r", stop_on_failure = TRUE)'
python3 scripts/rehearse.py build "$out/a"
export SYNVISTA_R_ARCHIVE="$out/a/synvista_0.2.2.tar.gz"
R CMD check --no-manual --output="$out" "$SYNVISTA_R_ARCHIVE"
cat "$out/synvista.Rcheck/00check.log"
python3 scripts/rehearse.py verify "$out/a"
npm run test:shiny-e2e
python3 scripts/rehearse.py build "$out/b"
python3 scripts/rehearse.py compare "$out/a" "$out/b"
(cd "$out/a" && sha256sum -c SHA256SUMS)
npm run test:packed -- --tarballs "$out/a"
R CMD INSTALL --library="$R_LIBS_USER" "$SYNVISTA_R_ARCHIVE"
Rscript --vanilla -e 'library(synvista); print(find.package("synvista")); stopifnot(packageVersion("synvista")=="0.2.2"); sessionInfo()'
```

Stop for any error, warning in `R CMD check` or unexplained difference. Record and disposition every NOTE. The R archive is installed into fresh temporary libraries for live widget tests. The npm consumers install the exact six retained archives in isolated projects and test host-neutral and browser declarations, bare imports, all five views, linking, exports, CLI and MCP stdio. The default packed checks also log freshly built archive hashes. Compare both sets to the manifest.

Each build runs a separate `git archive` and `npm ci`, builds from tracked inputs, checks the committed widget, packs the workspaces and runs `R CMD build`. `manifest.json` records the commit, environment, commands, registry digest, versions, archive names, sizes, SHA-256 and per-file inventory. `SHA256SUMS` covers the manifest, registry and seven archives. Record its hash and the manifest hash independently in the review record. Keep both builds; designate **a** for testing and approval. R can insert a different UTC `Packaged` time. `compare` requires byte-identical npm archives and compares the entire decompressed R tar stream allowing just that timestamp; it never rewrites the originals.

`packages.json` follows the [R-universe registry format](https://docs.r-universe.dev/publish/set-up.html#registry-file): `package: synvista`, `url: https://github.com/obenno/synvista`, `subdir: r`, `branch: v0.2.2`. The proposed immutable tag is simulated by `manifest.json` → `simulatedRefs` → full commit SHA. `verify` checks the mapping, reads the pinned `r/DESCRIPTION` and script directly from Git, and compares the version and widget bytes with both archives. No tag or registry is created. A moving branch, default ref or `*release` is unacceptable.

## Redistribution review

- All workspaces include the repository MIT license, README, public TypeScript sources, compiled files and relative source maps. Core includes the 23 published schemas and excludes the Zod authoring sources. External npm dependencies retain their own licenses. Review `npm ls --all`, the lock diff and every archive inventory before accepting a dependency change.
- The standalone widget and its npm map redistribute code from `@noble/hashes`, `@xmldom/xmldom`, `colord`, `eventemitter3`, `ismobilejs`, `parse-svg-path` and `pixi.js` (MIT), `earcut` (ISC) and `tiny-lru` (BSD-3-Clause). The build appends their installed license texts, versions and SynVista's MIT license to the script. `tests/release.test.ts` checks the notices against the bundle map. The R archive includes the identical script without a map URL; the npm bundle map embeds sources. Keep these attributions with redistributed copies.
- Fonts are host-provided. Package examples and R tests use project examples and synthetic data; the packages exclude the site, fixtures, external datasets, evidence and participant records. Inspect filenames, source map paths and embedded sources for local paths, user files, credentials, unreviewed code, data or assets. Stop on any unexplained content. Separately review site assets and example data with [#74](https://github.com/obenno/synvista/issues/74).

## Handoff and manual gates

1. Confirm scope rights privately and repeat the [name checks](name-check.md). Confirm the R-universe owner, public source URL, contact, versions and channels. Revisit researcher access before candidate review; record the maintainer's disposition if no sessions are available. Attach passing Node 22.12.0/24 and R/Shiny CI for the exact source, commands, digests, logs and site verification. Any source or artifact change needs renewed evidence and approval.
2. Only after the freeze, give [#75](https://github.com/obenno/synvista/issues/75) the full SHA, manifest and separately recorded digest, archive set **a**, registry file and matching site. Verify the manifest digest and `SHA256SUMS` before installation. Use `test:packed -- --tarballs` and `SYNVISTA_R_ARCHIVE` as above; retain the built browser consumer for native checks using `buildPackedBrowserConsumer` in `scripts/check-packed.mjs` with explicit `coreTgz`, `browserTgz`, `shinyTgz`. Record native browser/OS, physical display, backend, inputs, outputs and failures. Playwright alone cannot close this gate.
3. [#77](https://github.com/obenno/synvista/issues/77) requires separate explicit maintainer approval of the exact tested SHA, versions, artifacts and digests, immutable tag, release ref, channels, destinations and **each** action below, including any external build trigger. No publishing workflow is installed. Keep release credentials away from build and test jobs.

### Authorized operators only, after #77 approval

- Promote tested `dev` to `main` preserving the approved commit; stop for a new SHA. Check for tag collisions, then apply the approved immutable tag to that commit. Never move an existing tag.
- For each `@axonflux/synvista-*` package, check `npm view "@axonflux/synvista-$name@0.2.2" version dist.integrity dist.tarball --registry=https://registry.npmjs.org/` and inspect existing versions and dist-tags before any attempt. Resolve permission and network errors explicitly. Only publish absent versions, from the approved `.tgz` files with public access and explicit `latest`. Order: `core` → `browser`, `mcscan` → `shiny` (needs browser), `cli`, `mcp` (need mcscan). Wait for each dependency to be publicly available and verify downloaded SHA-256 before proceeding. In an empty project install all six explicit versions without overrides, check resolved versions and rerun the consumers and site examples.
- Verify the approved tag resolves to the recorded SHA before R-universe registration or any registry edit. Preserve unrelated entries in `obenno/obenno.r-universe.dev`. Check any existing `synvista` entry and build first. Apply only the approved mapping. Record the actual build URL, logs, upstream URL, ref, commit, subdirectory, version and public source archive URL and hash. Reconcile generated metadata and archive differences against the local inventory, including the exact bundled script. Stop if provenance or content cannot be established.
- With dependencies already available, use a new empty R library and `install.packages("synvista", repos="https://obenno.r-universe.dev", type="source", destdir=downloads, lib=lib)` with fresh `downloads` and `lib` directories. Preserve the fetch log, compare the downloaded bytes to the public source and verify `find.package`, `packageVersion`, installed metadata and script digest. Rerun widget checks and `npm run test:shiny-e2e` with `SYNVISTA_R_ARCHIVE` pointing to that download.
- Deploy only the approved site to GitHub Project Pages at `/synvista/`; verify live tutorials, gallery, assets, exported figures and installation instructions. Record public URLs, dates, checks and limitations. Obtain final maintainer sign-off before closing the release.

### Partial publication

Stop dependent steps. Record each attempted action and observed public state. Recheck exact versions, integrity and tags after propagation. Skip an existing version only when its bytes and destination match approval. An unexpected owner, hash or version blocks the release. Never overwrite a version or retarget a tag. With fresh authorization, contain errors by deprecating affected npm versions, restoring a previous good channel, site or approved R-universe ref where available, and communicating the affected versions. Rehearse a new version for changed content. Get explicit approval for recovery actions, retries and any resulting external builds.
