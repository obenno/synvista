# CO-A experiment

Acquisition/preflight checkpoint; comparator implementation is in progress.
`coverage.json` enumerates unmet gates. Passing acquisition is not comparator qualification.

## Commands

From the repository root:

```sh
npm test --prefix experiments/core-ownership
node experiments/core-ownership/scripts/preflight.mjs verify
mkdir -p experiments/core-ownership/.local
node experiments/core-ownership/scripts/preflight.mjs acquire --destination experiments/core-ownership/.local/acquisition-01
node experiments/core-ownership/scripts/preflight.mjs preflight
```

CLI stdout is one JSON receipt. Exit 0: requested verification/acquisition passed;
1: failed input or pending prerequisite; 2: malformed invocation/manifest. Preflight
always reports the unimplemented gates and cannot qualify the comparator. Tool
availability is probed, not inferred from the parent's earlier receipt. Executable
hashes identify the resolved launcher where applicable, not its entire runtime.

`--manifest FILE` selects an inventory; repeat `--root NAME=PATH` to relocate
acquisition paths without changing identities. `preflight --ledger FILE` selects a
coverage ledger. `acquire --destination NEW_DIRECTORY` refuses existing output,
copies verified artifacts, archives exact Git objects, and writes the original
manifest plus receipt. Source trees are pinned separately from newly recorded
selected-path tar SHA-256s. The latter are **CO acquisition identities**, not old
SO seals. Dirty source worktrees are never the source of Git archives.

Keep `.local/` evidence private to the experiment. Extraction for inspection is
explicit; no acquired source executes during acquisition. Original evidence is
opened read-only. No hash-update/reseal command exists. An incomplete acquisition
keeps its failed receipt; use a new destination rather than overwriting evidence.

## Reconciliation / handoff

| Input                                                   | Authority and disposition                                                                                                                                                                                                                                      |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live #2/#4 snapshots                                    | Full S1/S3 biological, input, ownership, ordering, fingerprint and geometry authority. Byte hashes cover the supplied wrapper/comments too; body-only hashes are separately retained in `live-body-identities`.                                                |
| Live #33/#34 snapshots                                  | CO ownership/storage/consumer/qualification requirements. Current execution instruction supersedes publication-era “not authorized” status only. Measurement approvals remain separate.                                                                        |
| Reviewed T04 `bdb61c7` / `d1544fd`                      | Derivative Zod/validation/fingerprint/immutability candidates. Identical core subtree; not integrated production dependencies. Preserve MIT notices on copies.                                                                                                 |
| Authority exploration                                   | Parent accepted Zod build-time authority → generated precise vendor-free types/runtime. Authoring may use host types; complete core source/public declarations must pass ES2022, empty ambient types, no skipped libraries. No public Zod builder requirement. |
| Reviewed SO `9a23b1`                                    | Algorithm/hypothesis input only. Projected schema, narrowed output/checksum consumers and historical timings cannot qualify CO.                                                                                                                                |
| Unapproved TypeBox / rejected T04 declaration prototype | Excluded from structural authority and product dependencies. No source copied.                                                                                                                                                                                 |
| Historical 11-artifact inventory                        | Verify exact published hashes. Old protocol/tarball/raw-tree identities are disclosed as unverified by this command. No raw-tree audit or archived seal is invented.                                                                                           |

Next: generated boundary qualification, full S1 semantic/operation fixtures,
independent oracle, S3 layout, lifetime/store/consumer factors and installed-host
qualification. Ticket acceptance stays unchecked until those gates have actual
receipts. Representative-input/Safari/final-campaign prerequisites have distinct
owners and cannot be replaced with synthetic/Linux success.
