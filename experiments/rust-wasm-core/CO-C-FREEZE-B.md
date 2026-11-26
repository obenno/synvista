# CO-C Freeze B

`scripts/freeze-b.mjs` writes the machine-readable Stage 2 freeze before any
comparative outcome is collected. It binds the selected `TS-row-optimized`
configuration, implementation commit, clean-tree state, TypeScript/Rust/bridge/
native/Wasm/package/qualification identities, capped dataset and request manifests,
operations, sessions, host matrix, paired schedule, statistical family, exact
budgets, memory methods, effort estimate and external prerequisites.

The script now accepts only versioned successful receipts: clean committed CO-B
qualification, clean built/packed selected-TypeScript comparator, native Safari
bound to that exact qualification, independently approved pre-outcome/outcome-blind
threshold provenance, frozen host policy, qualified memory methods, pre-outcome
effort estimate, and approved representative manifest/data/report. It extracts the
qualified tarball and binds the actual packaged executable/declaration/authority
bytes; ambient build output cannot substitute for the tarball.

The freeze deliberately retains native Safari as a hard prerequisite. This Linux
host may run calibration and qualification, but it must not produce a final
all-host ownership recommendation. Stage 1 timings are not reused as the Stage 2
TypeScript control; the selected TypeScript artifact is rerun in the same campaign.
The approved representative dataset/report/manifest and local-study approval are
also hard inputs. A missing hash-matching artifact prevents an admitted Freeze B.

After committing the final CO-B implementation, run `freeze:typescript`, final
`qualify:hosts`, final `qualify:scale`, obtain the matching native Safari receipt,
representative reacquisition/approval, outcome-blind threshold approval and
qualified memory/host/effort receipts, then create an exclusive freeze artifact:

```sh
CO_B_QUALIFICATION=<qualification.json> \
CO_B_SCALE_QUALIFICATION=<scale-qualification.json> \
CO_B_SAFARI_RECEIPT=<native-safari-receipt.json> \
CO_C_TYPESCRIPT_COMPARATOR=<typescript-comparator.json> \
CO_C_THRESHOLD_POLICY=<threshold-policy.json> \
CO_C_REPRESENTATIVE_DIR=<approved-directory> \
CO_C_REPRESENTATIVE_APPROVAL=<approval.json> \
CO_C_MEMORY_METHODS=<memory-methods.json> \
CO_C_HOST_POLICY=<host-policy.json> \
CO_C_EFFORT_ESTIMATE=<effort-estimate.json> \
node scripts/freeze-b.mjs /data/tmp/opencode/co-c-freeze-b.json
```

Any post-freeze artifact or contract correction requires a new freeze identity and
rerunning affected cells. Never overwrite or silently amend a prior freeze file.
Development smoke timings—including the November 25 preparation probes—are
explicitly excluded and cannot be imported into an admitted campaign.
