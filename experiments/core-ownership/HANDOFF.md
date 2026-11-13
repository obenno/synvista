# CO-A available-host handoff — November 13, 2026

**Implemented and qualified within the scopes below; #34 acceptance remains
incomplete. No final performance, memory-benefit or adoption conclusion.**

## Exact implementation and artifact

- Branch: `experiment/co-a-typescript`; implementation commit
  `9a83da004a635e0bdd5f11e6a14370a14f6382f5`.
- Acquisition checkpoint: `7e3298486a1f3f415bc77f63ddd5619e767803e2`.
- Frozen source/configuration identity:
  `6751cfe365d8c1500b09c90c705f0cee5ad82482f245c5d28414b734bd2508b9`.
- Full manifest: `.local/freeze-01/manifest.json`, SHA-256
  `64fd1c3e8b479669df82c65099c239df0fc0ced016cf5df64406a853e667ea36`.
  It records 86 source/generated/consumer/artifact files, 18 option configurations,
  resource limits, execution inputs and eight original derivative-file hashes.
  Subsequent coverage/handoff/development records are outside that source identity.
- Tarball: `.local/installed-05/synvista-experiment-core-ownership-0.0.0.tgz`,
  SHA-256 `1d8f19f41fde5508793fb54de9cbbdbf2ad2e079b65ba588aa2d11dcbf97b786`.
  Packed/installed from the clean implementation commit. Private experiment only.
- `CONTRACT.md` maps semantics to witnesses; `STORES.md` records actual storage,
  algorithms, temporary allocations and lifetimes. `coverage.json` is the
  machine-readable qualified/partial/blocked ledger.

Principal configuration hashes (same complete frozen source):

| Configuration      | Explicit options                                                   | SHA-256 of configuration                                           |
| ------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| TS-reference       | Defaults: descriptor construction, rows, ordinary families         | `c52b4b4d057e91fc3d0c53903dbd3afbc3b9c5047ad2b1e29cca98634b693d3e` |
| TS-row-optimized   | Dense construction; coordinates/indexes/adjacency/selections typed | `a99ba8cf6aeaeed0d953882648ae3824c44b1496fbb9986cbe21fa1af9bdea45` |
| TS-store-optimized | Compact ownership, dense construction, all four families typed     | `528d0f10766e117509c514db76e7ed5670650f568d8bfa3a90bc6915bca27345` |

All 18 exact option/hash records, including compact ordinary, one-family controls
and nine coordinate/key cells, are retained in `candidates.json` and the full local
freeze manifest. Names do not imply
performance winners. These records support downstream implementation; final CO-B/C
comparison admission still depends on unresolved capacity/host/campaign gates.

## Executed qualification

- **44 tests**, experiment build, authority generation checks and separate strict
  core/authoring graphs. Installed positive, unsuppressed negative and complete
  direct-source typechecks pass with ES2022, empty ambient types and no skipped
  dependency declaration checking.
- **18 synthetic configurations**: independently installed Node v24.19.0 ESM,
  Bun 1.4.0 ESM, Bun installed-source TS, Linux Chrome 156.0.8078.47 and native
  Firefox 158.0.1. Browser headless runs qualify core ESM, not a renderer/GPU.
- **Balanced100k and evidence-heavy100k**: Node/Bun, seed11, three principal
  configurations. Fresh-process completion, complete snapshot identity, 120 counts,
  two independent region scans, layout, retained selection and fanout receipts.
- **Dry runs**: 30 sessions plus 100 prepare/query/dispose cycles per Node/Bun.
  Useful output retained through timer endpoint, independent output replay/hash
  outside timers. Startup exclusion and unqualified application peak are explicit.
- **Natural input**: approved local ShinySyn/T03 conversion03, independently pinned
  converter `adbbe5903cf93826e32f4952f631eeb1252f01aa`. Three principal configurations
  on installed03 Node/Bun ESM pass all 140 blocks, 37,891 recorded relations, six
  regional and 72 macro witnesses, four independent region scans, summary/detail/
  lookup, 388 tracks/140 ribbons, full snapshot and retained reconstruction.
  Runtime/source/dependency bytes match installed05; differing package documentation
  accounts for separate tarball identities. No biological rows are committed/packed.

Natural input has 58,489 features, 37,891 pairs, 60,564 observations and 37,891
memberships. S1 fingerprint:
`1b64332da95a732292eff9e2d3c79553210c6aad537c9fa7243abffa3c25a7f2`.
Six runs agree on complete-output digest:
`cf8c7fddb4f76754f34e145d8693e01c671a2dd2c2596353b9dfec0ff3454e2a`.
This is corrected source conversion against recorded evidence, not R recapture or
historical geometry equivalence.

## Receipt index

Paths below are relative to `experiments/core-ownership/`. Evidence stays local and
exclusive; hashes provide identity, not availability on another machine. Preserve
these directories when transferring this work. `coverage.json` repeats the exact
receipt pins next to their qualified scopes.

| Receipt                                          | SHA-256                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| `.local/implementation-checks-01/receipt.json`   | `1269001e5ac5bfa8bc845a49ff7a85172f79bfbc57c37d31e38794e1ab4d9372` |
| `.local/root-checks-01/receipt.json`             | `4405d9511806af787c3dcd3d07efd2eff5626d978b20237a8bfe4985977d5bb7` |
| `.local/installed-05/qualification.json`         | `0ae531eea1124d33d3f7c3a114c16725e11d49bb55d5e743441c53c3e6a6ac42` |
| `.local/capacity-node-100k-02/receipt.json`      | `b2012cd50980cd7cd53e35b5057df76496cbdef28d40f68cd2878ef10c55733d` |
| `.local/capacity-bun-100k-02/receipt.json`       | `9682eed13c19495c40edeffdf7be4475b748cb03ef462d4481d1f24caed2a6d3` |
| `.local/capacity-node-heavy100k-02/receipt.json` | `5e6493424b5064ea3313c4ce3ebc0b84849501cbec9581d02306d066cf62752a` |
| `.local/capacity-bun-heavy100k-02/receipt.json`  | `55c1f56ca820844625f26cc983755a5b34c9d809c664ec689cb4117874ad290e` |
| `.local/dry-node-02/receipt.json`                | `00ab93e0f068899e99984b1dae6fa72307181c0cd3dfcc840dfd107a6b3ae205` |
| `.local/dry-bun-02/receipt.json`                 | `bec9ac6f6db49931e7c89ac2201d0cbf66d1e5eee590e656945c43ade38b7aec` |
| `.local/representative-node-01/receipt.json`     | `3ebab7987888aeb54f64c79f4a27c486035bd5f06b9303a78e398f58eca46d60` |
| `.local/representative-bun-01/receipt.json`      | `0f8511c5ced884e8e251b94e0e2508a97d071001e76884d12fdd16a673a28480` |
| `.local/reconciliation-01/receipt.json`          | `038af24d97bf5c695960a0d81044786f4fe670d6b7417773b0223a5fe8d0fdd5` |
| `.local/provenance-checks-02/receipt.json`       | `9014c27020cc00036eec72c224459002e564128e3b94c06cfab09c4879285abe` |
| `.local/integration-merge-01/receipt.json`       | `5758916582095108f81a7382c483f406db385bb0107532095c055e7f47b977fa` |

Final report-stage receipts: `.local/root-checks-02/receipt.json` SHA-256
`2cf95aae5a890be83e27f011d7dcc7eb0337321326ca543c59aab70f58f18732`;
`.local/preflight-final-01/receipt.json` SHA-256
`555ddfbc0095d1c120fe152b6de111ad8a126340ad971499bd6d9f34015a13a1`.
Preflight verifies all 19 credited gates and preserves seven scoped open gates
(plus the default current-workflow hash mismatch).

The reconciliation receipt records **535 passing identity checks** across current,
frozen, installed, capacity, dry-run and representative artifacts. Previous
namespaces are preserved: installed01 Firefox launcher failure; installed02 and
early dry runs superseded by corrections; capacity01 lacks explicit artifact pins;
installed03 remains the actual representative-run package.

## Remaining gates / integration

1. **Safari:** no native host, so all-host acceptance cannot pass.
2. **1m capacity:** guards admit record counts arithmetically; actual allocations
   and operations await an approved controlled resource envelope.
3. **Instrumentation/campaign:** application/stage/browser process-tree peaks,
   calibrated timing/memory, startup-inclusive sessions, representative budgets,
   exact campaign/effort freeze, Freeze A/B and final comparator selection pending.
4. **Representative matrix:** browser/direct-TS and remaining factor configurations
   unqualified on the natural input. Local-study permission does not grant public
   data redistribution.
5. **Biological integration:** converter commit/output exists and passes this core,
   but parent `experiment/core-ownership` is still `371784a`. Merge of the current
   parent returned “Already up to date.” Parent must integrate the biological slice;
   its subtree and separate development append have not been edited here.
6. **Current context drift:** default preflight rejects the amended working
   `workflow.md`. The original acquired copy still matches its historical pin;
   current workflow identity is separately frozen. Use the archived-context root
   override for original provenance verification. Neither historical SO seals nor
   original expected identities have been rewritten.

No push, GitHub write or issue-state change was performed. Product packages retain
their scaffold scope. Keep incomplete acceptance unchecked.
