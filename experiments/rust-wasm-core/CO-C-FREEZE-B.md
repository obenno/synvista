# CO-C Freeze B

`scripts/freeze-b.mjs` writes the machine-readable Stage 2 freeze before any
comparative outcome is collected. It binds the selected `TS-row-optimized`
configuration, implementation commit, clean-tree state, TypeScript/Rust/bridge/
native/Wasm/package/qualification identities, capped dataset and request manifests,
operations, sessions, host matrix, paired schedule, statistical family, exact
budgets, memory methods, effort estimate and external prerequisites.

The freeze deliberately retains native Safari as a hard prerequisite. This Linux
host may run calibration and qualification, but it must not produce a final
all-host ownership recommendation. Stage 1 timings are not reused as the Stage 2
TypeScript control; the selected TypeScript artifact is rerun in the same campaign.
The approved representative dataset/report/manifest and local-study approval are
also hard inputs. A missing hash-matching artifact prevents an admitted Freeze B.

After committing the final CO-B implementation, package qualification, native
Safari receipt, representative reacquisition and memory-method qualification,
create an exclusive freeze artifact:

```sh
node scripts/freeze-b.mjs /data/tmp/opencode/co-c-freeze-b.json
```

Any post-freeze artifact or contract correction requires a new freeze identity and
rerunning affected cells. Never overwrite or silently amend a prior freeze file.
Development smoke timings—including the November 25 preparation probes—are
explicitly excluded and cannot be imported into an admitted campaign.
