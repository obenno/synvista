# CO-A full-contract TypeScript experiment

Isolated implementation for #34 under #33. Zod-authoritative vendor-free core,
indexed immutable rows, compact ownership, full evidence/geometry operations,
18 row/compact/factor configurations plus Arrow and Parquet/database candidates,
with independent installed-host qualification.
Product workspace packages remain scaffolds. This package is private experimental
source, not a production migration or performance/adoption verdict.

**November 15 completed evidence handoff:**
Parent actual-evidence acceptance and its provenance limits are recorded in
`reports/PARENT-GAP-CLOSURE-2026-11-15.md`.
`reports/gap-closure-2026-11-15/README.md` and its machine ledger/CSV tables account
for all 614 original and separate follow-up cells: **331 pass / 52 fail / 231 skip**.
Nonempty history passed 19/30; browser follow-up passed 22/66, with all 38 new
ownership/identity controls admission-skipped. Twenty successful browser capacity
cells match sealed original identity expectations. Hardened actual audits and
synchronized report controls passed; broad qualification remains partial. Original
failures/skips and exact 24-missing-artifact handoff remain preserved. Final seal
digests and outside-root verification accompany the delivery; no adoption verdict.

**November 15 gap-closure implementation:** capacity independently checks complete
retained outputs before/after release, all counts/summary, fingerprints and full
geometry; five seeds are admitted explicitly. `storage-browser` adds worker-only
compressed OPFS with installed-engine qualification. `GAP-TEST-REVIEW.md` records
regression/audit coverage. Final campaign results require their separately sealed
receipts; implementation alone is not a passing capacity or host claim.

**November 14 amendment:** `AMENDMENT-2026-11-14.md` and
`qualification-amended.json` describe the current Arrow/Parquet candidates,
200,000-feature ceiling, initial amendment evidence and qualification gaps.
`CAPACITY-RSS4G-2026-11-14.md` records the subsequent 4 GiB capacity rerun:
29/35 passed, six failed, zero skipped, with per-candidate resource observations
and independently verified receipt identities.
`CAPACITY-RSS6G-2026-11-14.md` records the later isolated-worktree 6 GiB rerun:
31/35 passed, four failed, zero skipped, including per-implementation lifecycle
and processing times with failure-stage attribution.
`HANDOFF.md`, `coverage.json`, `candidates.json`, and `provenance.json` retain their
November 13 historical identities; they do not qualify this changed source.
Native Safari, complete acquisition, representative requalification and controlled
peak-memory instrumentation remain open. CO-D #38 owns storage selection.

**Compressed disk revision:** Node/Bun capacity now defaults to `storage-node`:
Arrow IPC LZ4_FRAME and Parquet ZSTD level 3 on OS files. See
`DISK-STORAGE-2026-11-14.md` for pinned codecs, the narrow Arrow writer correction,
working sets, ownership and timing. Legacy byte/browser paths and their previous
receipts remain earlier baselines; new OPFS receipts qualify the separate
`storage-browser` deployment only.

`CAPACITY-DISK-2026-11-14.md` records the corrected-loader clean-worktree campaign
at `8e6f346`: **32/35 passed, three failed, zero skipped**, seed 11, seven established
cases, no retries. Arrow 200k balanced now passes; full phases, CPU/RSS, compressed
file inventories and failure artifacts are pinned. This is not full five-seed/all-host
qualification; retained-output equality and full geometry are fixture-tested but
not asserted at capacity scale by the unchanged runner.

## Build and test

From this directory (package-local pinned lockfile):

```sh
npm ci --ignore-scripts --offline --workspaces=false
npm run schema:check
npm run build
npm run typecheck
node scripts/acquire-extension.mjs
npm test
```

After an intentional authority change, run `npm run schema:generate` and review
the generated diff. Build/test never updates expected historical hashes or literal
expected outputs. Strict authoring and complete core/declaration graphs are separate.

The locked Zod 4.6.7 guard explicitly admits only implemented source checks:
nonempty strings/array minima, inclusive finite numeric bounds, safe integers and
flagless regex patterns. Conditional checks, property/custom checks, transforms,
other formats and unsupported export keywords fail before writing any artifacts.
String minima above one are unqualified (Zod code-point versus interpreter UTF-16
length); the existing authority uses one. Additional constructs need explicit
generator/runtime fidelity work, not a library upgrade or a new authority.

```js
import {
  prepareDataset,
  selectRegions,
  summarizeDataset,
  layoutParallel,
  selectRegionHandle,
  materializeSelection,
  disposeSelection,
  disposePrepared,
} from "@synvista-experiment/core-ownership";

const prepared = prepareDataset(canonicalData, {
  construction: "dense",
  stores: { coordinates: "typed", indexes: "typed", adjacency: "typed", selections: "typed" },
});
if (!prepared.ok) throw new Error(JSON.stringify(prepared.diagnostics));
const summary = summarizeDataset(prepared.value);
const geometry = layoutParallel(prepared.value, { width: 1024, height: 400 });
const full = selectRegions(prepared.value, regionRequest);
const selected = selectRegionHandle(prepared.value, regionRequest);
disposePrepared(prepared.value);
if (selected.ok) {
  const retained = materializeSelection(selected.value); // exact old revision still alive
  disposeSelection(selected.value);
}
```

Core operations are synchronous and host-neutral. Legacy Arrow exposes that API;
Node/Bun file preparation is awaited, and Parquet awaits a host-owned DuckDB worker. The experimental
completed-session consumer awaits every candidate. Selection handles pin the entire
prepared canonical/index store; returned full values survive handle disposal.
Explicit `exportSnapshot` reconstructs compact content in full. Result types are
deeply read-only and runtime-frozen. There is no public mutable buffer/view API.

## Reproducible qualification

Every destination must be new; failed/stale evidence is preserved under `.local/`.

```sh
node scripts/preflight.mjs verify
node scripts/preflight.mjs acquire --destination .local/acquisition-next
node scripts/preflight.mjs preflight
CO_FIREFOX=/snap/firefox/current/usr/lib/firefox/firefox node scripts/qualify-storage-hosts.mjs .local/installed-next
node scripts/qualify-capacity.mjs .local/capacity-next 100000 balanced
bun run scripts/qualify-capacity.mjs .local/capacity-bun-next 100000 evidence-heavy
node --expose-gc scripts/dry-run.mjs .local/dry-node-next
bun run scripts/dry-run.mjs .local/dry-bun-next
node scripts/qualify-representative.mjs .local/representative-node-next
bun run scripts/qualify-representative.mjs .local/representative-bun-next
node scripts/freeze.mjs .local/freeze-next
node scripts/qualify-opfs.mjs .local/opfs-next
node scripts/qualify-storage-hosts.mjs .local/installed-server-next --server-only
node scripts/calibrate-resources.mjs .local/resource-calibration-next
node scripts/lifecycle-probe.mjs .local/lifecycle-probes-next
node scripts/qualify-lifecycle.mjs .local/lifecycle-sessions-next
node scripts/gap-campaign.mjs .local/campaign-next FULL_COMMITTED_HEAD
python3 scripts/audit-gap-campaign.py .local/campaign-next .local/campaign-next/audit.json
```

The gap campaign refuses dirty source/existing destinations and freezes 60 cases /
300 fresh sequential processes, one attempt/cell. Do not run competing heavy jobs.
Its overall watchdog covers all per-candidate budgets plus per-case/build overhead.
Named sessions remain unshortened; timeout is failure. Raw samples disclose cadence,
process/thread scopes, lower-bound failure CPU and uncontrolled host/cache/swap.
No sampled high-water observation establishes exact retained/process-tree peaks.

Preflight always returns a nonqualifying report; a passed evidence hash verifies
the recorded receipt, not a rerun. `verify/acquire` use read-only original evidence
and exact Git objects. Relocate with `--root NAME=PATH`; expected pins never change.
Old SO raw-tree/protocol/tarball seals remain explicitly unverified by this tool.

The original external acquisition paths are unavailable in this checkout.
`provenance.json` retains their expected identities; current Git source and live
issue identities are recorded in `provenance-amended.json`. Missing historical
files remain failed gates, even where a current live specification is readable.

Installed qualification packs an actual tarball, installs independently offline,
then runs Node ESM, Bun ESM, Bun installed-source TS, Chrome and native Linux
Firefox. Direct Firefox avoids the local snap launcher's profile-folder failure;
the failed earlier receipt is preserved. Strict installed positive, unsuppressed
negative and complete direct-source declaration checks are separate. Browser
execution uses loopback ESM, fresh profiles, pinned noble import map; no OS-cache
or production rendering claim. Exact executable/artifact hashes are in receipts.

Capacity runner admits only 10k/100k/200k correctness checks per fresh process. It is
not a controlled final benchmark. Session dry runs separately disclose startup
exclusion, timer observations and unqualified peak-memory instrumentation.

Current capacity policy: 6 GiB sampled process RSS guard, 3 GiB host reserve
(admission ≥9 GiB), 100 ms sampling, 300 seconds/candidate; Node workers explicitly
use 5120 MiB old-space. Old-space is separate from total RSS; the nominal 1 GiB
headroom is not a guarantee. Bun has no V8 old-space override. Database limits
remain 512MB/one thread/no spill/30-second command watchdog. Historical 2 GiB and
4 GiB receipts retain their original identities and settings. The recorded 6 GiB
buffer-backed campaign also used the earlier 120-second limit; the 300-second
limit applies to subsequent attempts.

The November 22 persisted Parquet lane has a separate current database contract:
300 MiB and one thread in Node and browsers. Node additionally owns a private
1 GiB-capped scratch directory and is qualified for fixed-width external
intermediates with spill write/read/result/cleanup evidence. Arbitrary wide-row
external sorts remain excluded. Browser spill and browser capacity are deferred;
the historical capacity receipts above retain their original 512MB/no-spill scope.

Every attempt records parent-monotonic spawn-to-close `processWallSeconds` (null
for preflight skips). Awaited worker API phase timings separate processing from
independent oracle checks and harness generation/serialization/hash/fanout overhead.
Successful worker-body totals exclude static imports and final stdout/exit; gaps
are reported explicitly. Synchronous fd 3 progress preserves completed phases and
interrupted-phase lower bounds on failures, without inventing completed totals.
Stdout remains one JSON result. See the amendment's timing scopes and failure rules.
Budget/instrumentation changes preclude controlled old/new timing comparisons.

Representative qualification verifies the converter commit `adbbe59`, its pinned
external manifest/dataset/report and converter snapshot, then exercises three
configurations from the independently installed `installed-03` ESM package on
Node/Bun. All declared blocks/citations/relations and full snapshot are checked;
regional report witnesses, scan-oracle summary/detail, shared-scale paths and
retained selections are checked separately. This runner is intentionally pinned
to that handoff and its local paths. It neither reruns conversion nor replaces the
parent's integration merge. Browser representative qualification remains open.

## Handoff records

- `CONTRACT.md`: S1/S3 requirements, exact diagnostics, independent witnesses,
  geometry tolerances and resource rules.
- `STORES.md`: configurations, actual stores/owners/capacities/consumers, algorithms,
  demand costs and lifetimes.
- `provenance.json`: immutable acquisition pins; T04 derivative and SO hypotheses.
- `.local/freeze-*/manifest.json`: exact current source/generated/consumer hashes,
  configuration hashes and separate execution-decision provenance.
- `coverage.json`: historical qualified/partial/blocked gates and receipt paths.
- `qualification-amended.json`: amendment candidate inventory, source/host receipts,
  historical 2 GiB capacity receipts and explicit unresolved gates.
- `CAPACITY-RSS4G-2026-11-14.md`: subsequent 4 GiB capacity outcomes, resource
  matrix, measurement limits and pinned external evidence.
- `CAPACITY-RSS6G-2026-11-14.md`: isolated 6 GiB capacity outcomes, per-candidate
  lifecycle/API phase timings, RSS, failure attribution and pinned evidence.
- `CAPACITY-DISK-2026-11-14.md`: corrected compressed OS-file 35-attempt campaign,
  CPU/RSS/file-stage tables, preserved failures, source/receipt pins and open gates.
- Root `DEVELOPMENT.md`: implementation intent, red/green corrections, checks and
  remaining acceptance limits.

The maintainer approved ShinySyn/T03 for the **local** representative study and
#33 §6/§9 defaults, including Interactive100. This does not establish public raw-data
redistribution permission or approve an exact final campaign. The separately owned
`biological/` converter is integrated through the parent branch; no raw biological
dataset belongs in this package or tarball.
