# CO-B Rust/Wasm core experiment

Private Stage 2 experiment implementing the CO-D-selected `TS-row-optimized`
storage design in Rust/Wasm. It is qualification evidence, not a production
`packages/core` dependency.

## Public experimental seam

```js
import { readFile } from "node:fs/promises";
import { createCore } from "@synvista-experiment/rust-wasm-core";

const wasm = await readFile("./node_modules/@synvista-experiment/rust-wasm-core/dist/core.wasm");
const core = await createCore(wasm);
```

`Core` owns validation, canonical rows, fingerprints, typed coordinates/indexes/
adjacency, summaries, lookup, selections, detail output, and parallel layout in
Rust. The TypeScript bridge performs descriptor-safe, lossless UTF-16 wire ingress
and immutable response reconstruction. No persistent complete JavaScript row mirror
is retained by the primary prepared path.

`createCoreWithStats()` is an experimental instrumentation seam. Its canonical
wire-equivalent/logical store counters are not total heap or RSS measurements;
allocator, Wasm committed-memory and process-memory fields remain separate.

## Checks

```sh
npm run build
npm run typecheck
npm test
cargo test --offline --release --all-targets
cargo clippy --offline --release --all-targets -- -D warnings
npm run qualify:hosts -- .local/qualification-01
```

Qualification is capped at 200,000 total canonical features per dataset/revision.
Native Safari requires a real macOS Safari handoff and cannot be substituted by
Linux WebKit. `CO_SAFARI_HANDOFF` creates the hash-pinned handoff and
`CO_SAFARI_RECEIPT_INPUT` validates/imports the completed receipt. See root
`DEVELOPMENT.md` and generated qualification receipts for the exact evidence
boundary.
