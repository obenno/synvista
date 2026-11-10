# T02 reference environment — executed November 10, 2026

## Result and boundary

**Passed:** a generated/locked Pixi environment executes the unmodified pinned
ShinySyn app, serves its real assets, opens a real Shiny session, and responds to
an idle main-view input. This is environment evidence, **not biological capture**
and not browser JavaScript execution. T03 owns those gates.

Source: ShinySyn `0d48d7b9778084a5c3ec5488926e4b49c33c7e8b`. All 22 declared
source/input/asset files match `tools/reference/source-pin.json`; all five JS
assets served over HTTP match their pinned bytes, including readable
`synteny.js` and application-loaded `synteny.min.js`. No source changes,
instrumentation patches or compatibility patches were required. Neighboring
`/home/xzx/Development/ShinySyn` remains unchanged, including its untracked
`research/standalone-typescript-library-memo.md`.

## Reproducibility record

Initial branch/worktree ancestry: `feat/t02-reference-environment` at
`371784afe07a6578a3f86e81fd3de38f3ada01d1`, the reviewed `dev` and integration tip
when work started. Worktree: `/data/tmp/opencode/synvista-alpha/t02`.

A second, initially empty location reproduced the environment:

- Source/harness copy: `/data/tmp/opencode/synvista-alpha/t02-clean-repro`.
- Empty-before-install cache: `/data/tmp/opencode/synvista-alpha/t02-clean-cache`.
- No `.pixi/` prefix and no `.reference/` checkout existed before installation.
- The pinned ShinySyn checkout was fetched independently over HTTPS, **not**
  copied from the neighboring checkout.

Actual commands from that directory:

```bash
export PIXI_CACHE_DIR=/data/tmp/opencode/synvista-alpha/t02-clean-cache
export TMPDIR=/data/tmp/opencode
pixi install --locked --no-config
pixi run --locked --no-config reference-smoke --output /data/tmp/opencode/synvista-alpha/t02-evidence/clean-smoke
pixi run --locked --no-config reference-test
```

Install reported `The default environment has been installed.` Smoke reported
`Reference environment smoke passed`. Four behavioral tests passed in 4.381 s:
missing checkout fails, altered served asset fails, real idle session passes,
and inherited R profiles/libraries cannot supply dependencies. Earlier red runs
were observed before implementing the missing-checkout guard, asset-integrity
guard and actual session execution; the harness does not assert a reconstructed
biological payload.

The source/harness formatting was then cleaned without changing the lock or
runtime behavior. Final worktree rerun also passed (four tests, 4.422 s; recorded
in `tests-final.log`). All cold-run and final evidence stays external; no full
biological input, binary screenshot or checkout is committed.

An additional clean Git clone at
`/data/tmp/opencode/synvista-alpha/t02-committed-repro` then reproduced committed
implementation `0c634af85c96f6e736c99bf37efea8481a210936`. Its fresh prefix and
independent HTTPS ShinySyn clone passed locked installation, smoke and all four
tests (4.266 s); the previously populated cold-run download cache was reused.
`committed-install.log`, `committed-smoke.log`, `committed-tests.log` and
`committed-smoke/` retain these results. The clone stayed Git-clean. Read-only
live issue checks confirmed #8 and #3 still match the supplied November 10
snapshot; neither issue was written or closed.

## Environment and inventory

Measured host: Ubuntu 26.04.1 LTS, Linux `7.0.0-38-generic`, x86-64, glibc 2.43.
Declared lock platform: Linux x86-64, kernel ≥4.18, glibc ≥2.28; other platforms
are not claimed. Process locale is `C.UTF-8`, time zone UTC. Pixi is `0.77.1`;
its executable SHA-256 is
`5115a89a9189a2e4e7e8d2f04236a7be586d8f6091dfc9ea869fb3c4a52b6935`.

Generated lock SHA-256:
`cbea7e35d362d85877e185ead5a0570958ca3720ae82d488a4a1fb6a3dcd435e`.
Manifest SHA-256:
`0fb73baf0d5957552d7217109af31b7387e7cbe8f65f5b41a5ab7eddb59c7029`.
`pixi lock --no-config` subsequently reported the lock already up to date.

Installed inventory: **235 Conda packages**, **139 R packages** (including base
R packages). R is `4.4.3`; Python is `3.12.16`; websocket-client `1.9.2`; Git
`2.56.0`; GNU awk `5.4.1`; GNU coreutils `9.12`. Full build/URL/hash inventory is
retained in `pixi.lock` and each smoke's `conda-packages.json`; actual installed R
versions/paths are in `r-packages.tsv`, not inferred from filenames.

| Required R package | Executed version |
| ------------------ | ---------------- |
| shiny              | 1.14.0           |
| bslib              | 0.12.0           |
| shinyWidgets       | 0.9.1            |
| shinyjs            | 2.1.1            |
| DT                 | 0.34.0           |
| shinyalert         | 3.1.0            |
| waiter             | 0.2.5.1          |
| tidyverse          | 2.0.0            |
| vroom              | 1.7.1            |
| colourpicker       | 1.3.0            |
| fs                 | 2.1.0            |
| markdown           | 2.0              |
| jsonlite           | 2.0.0            |

All R libraries and loaded namespace paths resolve inside the Pixi prefix.
`Rscript --vanilla` plus library/startup isolation excludes user/global R. No
separate CRAN/GitHub package installs or undocumented global R are involved.
The system does not expose `R`/`Rscript` on its normal command path.

## Execution and hashes

The actual `app.R` UI referenced `js/synteny.min.js`. A loopback HTTP/WebSocket
session was configured, `macroChrFontSize` changed from 12 to 15, and the pinned
`server/main_view.server.R:469–471` returned `updateChrFontSize: 15`, then idle.
No `macroSynteny`, `mcscan_go`, upload, or biological action was sent. R was
terminated and reaped before recording artifact hashes.

- Readable `www/js/synteny.js`:
  `4b17be33f204f850402711c678372f7be1f6a2d5e4f25ebeffd64654473d0cad`.
- Served `www/js/synteny.min.js`:
  `0845f810e5edb4dd50ed2128a51c3a247059f70d972e1733aef1f1934412af80`.
- Final worktree `smoke.json`:
  `81e3333f29a82c37311b6e4bc2a1f30cd85101887b8b12e112d659646ec64c49`.
- Final `sessionInfo.txt`:
  `15dbfa8248a6f387cabd13fc3b0912d26202bb9fa99ea15a880d793126f949a4`.
- Final `r-packages.tsv`:
  `a40da1db171c2ae1d17c47bb8915867a130cbb751990405c95899749b93ee762`.
- Final `conda-packages.json`:
  `296f270611f842d21a1b821a698d982d9f152c5c67a9f6cb0f080bb390e5f3f2`.

All source/input hashes, served hashes, command arguments, Pixi/lock/harness
hashes and raw session messages are available in the smoke record. Raw session
identifiers are retained and are not expected to repeat.

## Output locations and limitations

Evidence directory: `/data/tmp/opencode/synvista-alpha/t02-evidence`.

- `clean-install.log`, `clean-smoke.log`, `clean-tests.log`: cold reproduction.
- `clean-smoke/`: full clean-prefix report, `sessionInfo()`, installed inventory,
  UI/transport/log evidence and hashes.
- `smoke-final/`, `smoke-final.log`, `tests-final.log`, `commands-final.json`:
  final worktree run and command results.
- `red-execution.log`, `smoke-attempt-1/`, `smoke-attempt-2/`: real initial harness
  failures retained. The first inventory attempt called `getNamespaceInfo()` on
  `base`, which R disallows; using public `find.package()` fixed the harness.
  The first WebSocket attempt assumed a native context manager; official docs
  require `contextlib.closing()`. Neither required a reference compatibility
  patch or dependency change.
- `build.log`, `typecheck.log`, `pack-check.log`: root scaffold build,
  type-check and dry-run package inventories passed; no reference environment,
  checkout or smoke file appeared in either package.

Preserved upstream warnings: obsolete `useShinyalert()` call and help Markdown's
`images/Aly_info.png` embedding lookup. These do not fail the session. Future
biological handlers may expose additional incompatibilities; no biological
parity is claimed. Browser JS was served/hash-checked but **not executed**. JCVI,
LAST/gffread pipeline execution is deliberately not provisioned or claimed.
Unknown generating JCVI version, assembly accessions and sample redistribution
terms remain null. No full sample data or binary capture is redistributed here.

Root `npm run check` initially failed **only** because Prettier tried to format
machine-generated `pixi.lock`. T01 owns root tooling; its additive ignore must
be integrated before that aggregate check can pass. Do not reformat the
generated lockfile. Root checks will be recorded again after integration when
available.

Commands, API-source references and behavior details are in
`tools/reference/README.md`. The primary documentation was checked live on
November 10, 2026. No GitHub writes, pushes or nested agents were used.
