# CO-A full-contract TypeScript experiment

Isolated implementation for #34 under #33. Zod-authoritative vendor-free core,
indexed immutable rows, compact ownership, full evidence/geometry operations,
18 candidate configurations and independent installed-host qualification.
Product workspace packages remain scaffolds. This package is private experimental
source, not a production migration or performance/adoption verdict.

**Qualification is host- and input-scoped.** `coverage.json` records the actual
gates and hash-pinned receipts. Native Safari is unavailable; required 1m profiles,
controlled peak-memory instrumentation and final campaign freezes remain open.
No unqualified candidate is approved for CO-B/C final comparison by this README.

## Build and test

From this directory (package-local pinned lockfile):

```sh
npm ci --ignore-scripts --offline --workspaces=false
npm run schema:check
npm run build
npm run typecheck
npm test
```

After an intentional authority change, run `npm run schema:generate` and review
the generated diff. Build/test never updates expected historical hashes or literal
expected outputs. Strict authoring and complete core/declaration graphs are separate.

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

All operations are synchronous and host-neutral. Selection handles pin the entire
prepared canonical/index store; returned full values survive handle disposal.
Explicit `exportSnapshot` reconstructs compact content in full. Result types are
deeply read-only and runtime-frozen. There is no public mutable buffer/view API.

## Reproducible qualification

Every destination must be new; failed/stale evidence is preserved under `.local/`.

```sh
node scripts/preflight.mjs verify
node scripts/preflight.mjs acquire --destination .local/acquisition-next
node scripts/preflight.mjs preflight
CO_FIREFOX=/snap/firefox/current/usr/lib/firefox/firefox node scripts/qualify-hosts.mjs .local/installed-next
node scripts/qualify-capacity.mjs .local/capacity-next 100000 balanced
bun run scripts/qualify-capacity.mjs .local/capacity-bun-next 100000 evidence-heavy
node --expose-gc scripts/dry-run.mjs .local/dry-node-next
bun run scripts/dry-run.mjs .local/dry-bun-next
node scripts/qualify-representative.mjs .local/representative-node-next
bun run scripts/qualify-representative.mjs .local/representative-bun-next
node scripts/freeze.mjs .local/freeze-next
```

Preflight always returns a nonqualifying report; a passed evidence hash verifies
the recorded receipt, not a rerun. `verify/acquire` use read-only original evidence
and exact Git objects. Relocate with `--root NAME=PATH`; expected pins never change.
Old SO raw-tree/protocol/tarball seals remain explicitly unverified by this tool.

At final handoff, default verification detects a changed parent `workflow.md`.
The original acquired copy remains hash-valid; `provenance.json` retains its
historical expected identity. For that original acquisition set, use
`--root context=.local/provenance-checks-02/acquired-context`. The new workflow is
recorded independently among the freeze's execution inputs. This is an explicit
historical/current distinction, not a replacement expected hash.

Installed qualification packs an actual tarball, installs independently offline,
then runs Node ESM, Bun ESM, Bun installed-source TS, Chrome and native Linux
Firefox. Direct Firefox avoids the local snap launcher's profile-folder failure;
the failed earlier receipt is preserved. Strict installed positive, unsuppressed
negative and complete direct-source declaration checks are separate. Browser
execution uses loopback ESM, fresh profiles, pinned noble import map; no OS-cache
or production rendering claim. Exact executable/artifact hashes are in receipts.

Capacity runner runs bounded 10k/100k correctness checks per fresh process. It is
not a controlled final benchmark. Session dry runs separately disclose startup
exclusion, timer observations and unqualified peak-memory instrumentation.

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
- `coverage.json`: actual qualified/partial/blocked gates and exact receipt paths.
- Root `DEVELOPMENT.md`: implementation intent, red/green corrections, checks and
  remaining acceptance limits.

The maintainer approved ShinySyn/T03 for the **local** representative study and
#33 §6/§9 defaults, including Interactive100. This does not establish public raw-data
redistribution permission or approve an exact final campaign. The separately owned
`biological/` converter is integrated through the parent branch; no raw biological
dataset belongs in this package or tarball.
