# CO-B Rust/Wasm core experiment

Private Stage 2 experiment implementing the CO-D-selected `TS-row-optimized`
storage design in Rust/Wasm. It is qualification evidence, not a production
`packages/core` dependency.

## Public experimental seam

```js
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createCore } from "@synvista-experiment/rust-wasm-core";

const require = createRequire(import.meta.url);
const wasm = await readFile(require.resolve("@synvista-experiment/rust-wasm-core/core.wasm"));
const core = await createCore(wasm);
```

`Core` owns validation, canonical rows, fingerprints, typed coordinates/indexes/
adjacency, summaries, lookup, selections, detail output, and parallel layout in
Rust. The TypeScript bridge performs descriptor-safe, lossless UTF-16 wire ingress
and immutable response reconstruction. The raw Wasm input is released after Rust
staging and before semantic execution, fingerprinting, or prepared-index creation;
the staged request executes once and commits only after JS decodes the response and
Rust releases the exact authenticated response allocation. Trap, invalid/decode/
release/commit failure discards the transaction, rolling back created handles or
restoring disposals. No persistent complete JavaScript row mirror is retained by the
primary prepared path.

Prepared and selection handles are nominal opaque types in declarations; callers
cannot forge them from public fields. `compileCoreModule()` converts bytes into the
nominal compiled-module type accepted by `createCore()`. `allocationInventory()`
returns the exact Rust row/coordinate/index/adjacency/selection inventory rather
than `unknown`.

`createCoreWithStats()` is an experimental instrumentation seam. Its canonical
wire-equivalent, lookup-index and logical-store counters are not total heap or RSS
measurements. Lookup inventory separates independently allocated UTF-16 keys from
the exact hash-table entry/control/padding allocation; allocator, Wasm
committed-memory and process-memory fields remain separate.

Targeted dirty-tree scale probes require a prior `freeze:development-source`
manifest. The manifest and qualifier bind one shared inventory covering scale sources,
the governing experiment documentation and root development record, the complete
tracked selected-TypeScript comparator tree, the implementation commit, and exact
dirty paths. Partial receipts are development-only and never satisfy Freeze B.

## Checks

```sh
npm run build
npm run typecheck
npm test
cargo test --offline --release --all-targets
cargo clippy --offline --release --all-targets -- -D warnings
npm run qualify:hosts -- .local/qualification-01
npm run freeze:typescript -- .local/typescript-comparator-01
npm run qualify:scale -- .local/scale-qualification-01
```

Dirty-tree host/comparator checks and partial scale probes are development-only and
must first freeze the unchanged source and dirty-path inventory outside the tree:

```sh
npm run freeze:development-source -- /data/tmp/opencode/co-b-development-source.json
CO_B_DEVELOPMENT_SOURCE_MANIFEST=/data/tmp/opencode/co-b-development-source.json \
  CO_B_ALLOW_DIRTY_PATHS="$(git status --porcelain=v1 | sed 's/^...//' | paste -sd, -)" \
  CO_B_SCALE_ONLY_CELL=200000:evidence-heavy:11:revisions10-retained \
  npm run qualify:scale -- /data/tmp/opencode/co-b-scale-probe
```

Any source or dirty-path change invalidates the run. Partial output is marked
`development-partial-pass` at best and is never admissible to Freeze B.

After the source is committed and clean, the same `CO_B_SCALE_ONLY_CELL` command
needs no development manifest. A successful run is `diagnostic-pass`, not the full
150-cell qualification. A verified Wasm allocation trap for that exact unshortened
diagnostic writes `wasm32-infeasibility.json` beside the failed scale summary. The
receipt is a reproducible blocked handoff only; it does not qualify parity, Freeze B,
native substitution, or migration.

Qualification is capped at 200,000 total canonical features per dataset/revision.
Native Safari requires a real macOS Safari handoff and cannot be substituted by
Linux WebKit. `CO_SAFARI_HANDOFF` creates the hash-pinned handoff and
`CO_SAFARI_RECEIPT_INPUT` validates/imports the completed receipt. See root
`DEVELOPMENT.md` and generated qualification receipts for the exact evidence
boundary.
