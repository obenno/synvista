# CO-B (#35): Chrome/Linux handoff to #36

**December 2, 2026 — pass.** Both independently installed packages passed all 11 groups
of the shared [public literal corpus](../core-ownership/consumers/literals.mjs). Both
also passed the [independent F witness](../core-ownership/test/independent-literals.test.mjs)
and the shared supplemental cases from the [CO-A installed corpus](../core-ownership/consumers/corpus.mjs):
unsafe/invalid ingress, exact values, revision conflict, G2, and 240 independent region
oracle requests over seed-23 `balanced` and `evidence-heavy` inputs of 200 features
each. The browser adapter keeps
the expected values unchanged and exercises only the selected row design.

[ADR 0006](../../docs/adr/0006-select-row-optimized-core-storage-for-v1.md) selects
`TS-row-optimized`. The comparison uses dense construction, row ownership, and typed
coordinates, indexes, adjacency, and selections. The TypeScript package is the frozen
`ce43993f2281720039e7ddf9911156ca8c4fdc1b` build; its sources are unchanged on the
`863433c6806875a930aa99babcf1a2d1aa957873` integration base. The historical Rust
artifact grouped interleaved regional observations by pair and failed the F
witness. `b4fc47195a0701eeb4e88b316a3a030b7ef09662` restores canonical observation order
in the Rust core for region output, inspection/materialization, and detail tables.
It sorts selected observation ordinals in place; count-only calls skip that sort.
TS counts pairs and observations directly through adjacency; Rust's count path still
collects ordinals. The packed JS bridge and schema are byte-identical
to the historical pack. The historical Rust/Wasm tarball is a failing control.

## Exact #36 inputs

Resolve the paths below against:

```text
/home/xzx/.cache/synvista-brief-33.ree5Cw/evidence/co35
```

| Input/reference                                                   | SHA-256                                                            |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| `ts/synvista-experiment-core-ownership-0.0.0.tgz`                 | `453d087a385a32e98a5ffa3d595d2c1d73a07df092f192fac5ec00d02a04996d` |
| `ts/typescript-comparator.json`                                   | `5173a809f81ea0e4142f021044f82c618856d829cd1bb03db2f78b1b4946c859` |
| `rust-fixed/synvista-experiment-rust-wasm-core-0.0.0.tgz`         | `00af594a948f844953c07ec615d52810a9ee7168baec7a3131356725a69c096e` |
| `rust-fixed/core.wasm` (extracted copy; use the installed export) | `165a308277637b39ba951c1927957a7d8f1a70252b26115ae1ecb116f4d6c9ba` |
| `rust-fixed/build-identity.json`                                  | `4adccfcd2982d385e043201c9b228c3d526fcc66fbbe9b6d2c3816273e8bd4ad` |
| `chrome-corpus/qualification.json`                                | `30b6d1db7d7e75e01163d94bf694411def4b159a3d4dd4750732c82d63aa24f3` |
| `handoff-replay/qualification.json` (#36 runner input)            | `908378ee4c98dcd08c9445265b2e995f03da98b1afe76d15185596ee8932ba3e` |

Install each tarball with its colocated `package.json` and `package-lock.json` using
offline `npm ci --ignore-scripts --omit=dev`. Serve the packed `.` entries from
`@synvista-experiment/core-ownership` and `@synvista-experiment/rust-wasm-core`. The TS
import map also resolves `@noble/hashes/sha2.js` from locked `@noble/hashes` 2.4.0.
Fetch the Rust package's `./core.wasm` export and instantiate with `createCore(bytes)`.
The receipt binds packed, installed, and HTTP-served files, the installed Noble tree,
and the Cargo/dist/browser-fetched Wasm bytes. Both lanes used separate fresh headless
profiles on Ubuntu 26.04.1/Linux x86-64, Google Chrome **156.0.8078.47**, with live
`/proc/<pid>/exe` resolving to `/opt/google/chrome/chrome` (SHA-256
`95dc9473b4f904cb3ab0800fc7206081fcae12abc094a088bd741a13f1747b72`).

Keep #36's workload wiring on the existing canonical synthetic [generator](../core-ownership/consumers/generate.mjs),
[Interactive100 session](../core-ownership/consumers/sessions.mjs), and [untimed replay oracle](../core-ownership/consumers/completed-replay.mjs).
The prior Stage 2 work's `stage2-measure.mjs` and `stage2-verify-output.mjs` at `91b5b45`
are source references only; no historical timings or freeze receipts are applicable.

## Reproduce and verify

Replay **qualification** from a clean checkout of `8380026ab0cc518d21b0425794d18310e001565f`.
The source guard rejects the later #36 integration tree. The local Git object
`108a0630354214d8bb06bba4f9552110cef7d1d7` must be available for the off-branch
`.github/ts-packed-qualification/{browser,inputs}.mjs` helpers. Use the recorded Linux
Chrome, the retained `replay.sh` and `qualify-chrome.mjs`, the tarballs and consumer
manifests/locks in `ts/` and `rust-fixed/`, the references above, and the original
`rust/qualification.json`. The offline npm cache must contain the locked dependency.

```sh
E=/home/xzx/.cache/synvista-brief-33.ree5Cw/evidence/co35
git worktree add --detach "$E/qualification-checkout" 8380026ab0cc518d21b0425794d18310e001565f
cd "$E/qualification-checkout"
CO35_RUST_INPUT=rust-fixed bash "$E/replay.sh" "$E/qualification-repeat"  # new directory
```

For the benchmark rerun and the Git-only audit of existing measurements, see
[CHROME-BENCHMARK.md](CHROME-BENCHMARK.md#recompute-or-rerun). The qualification replay
uses the same packed Wasm loader pattern as `scripts/qualify-hosts.mjs`. Build commands:
from `experiments/rust-wasm-core`, `RUSTUP_TOOLCHAIN=1.98.1 npm run build`, then
`npm pack --json --pack-destination <external-directory>`. The host uses Node 24.19.0
and npm 11.17.0. `/data` failed with `ENOSPC`; the worktree and raw receipts are on
the home filesystem and independent installs use temporary storage. See
`frozen-control/rust-chrome-observed.json` and `regression-frozen-red.log` for the
original failure; `rust-fixed/` holds the replacement build and passing checks.

Checks: 66 Rust/Wasm experiment Node tests, 5 release Rust tests, 2 selected TypeScript
literal tests, and 61 root tests passed; release Clippy, rustfmt, build, typecheck, and
root pack check passed. This receipt qualifies Chrome/Linux correctness for #36 only.
No benchmark latency or memory samples were collected; other hosts and full-matrix
evidence remain outside this receipt.
