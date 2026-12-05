# Gap-closure test review

Reviewed changed tests against independent scan/literal fixtures and production
seams. No subagents used.

- **Count-only evidence fixed:** `test/capacity-oracle.test.mjs` mutates revision,
  raw score, source group, endpoint, mode and order without changing counts.
  Geometry mutations preserve ribbon counts but change coordinates, topology,
  style, identity/domains and scale. Equal but mutable retained content also fails.
- **Allocation regressions reproduced:** `test/arrow-vector-access.test.mjs`
  exposed per-row vector wrappers, then full-length sparse views. It checks full
  row content, freezing and no decoded cache. Instrumentation is intentionally
  coupled to this pinned third-party allocation boundary; public file/ownership
  fixtures remain the semantic authority. Red logs are preserved externally.
- **Sampler race fixed:** interval ticks could replace the active sample promise
  with a resolved skipped call. Shutdown now awaits the actual read and rejects
  late samples. Touched parent/thread/child controls verify descendants without
  thread double-counting, failure CPU and raw cadence. Observation windows are
  intentional; shared-host scheduling still precludes exact peaks.
- **Portable bounded tests:** temporary files honor TMPDIR; private tests run
  serially to avoid concurrent Wasm pressure. Root/private checks stay distinct.
- **Independent audit negative controls:** Python rejects changed seed argv,
  fabricated admission/CPU and exact-peak claims. It imports no JS arithmetic.
- **Replay lifetime:** `consumers/completed-replay.mjs` retains original input/
  request references and reconstructs expectations on demand. Both retained full
  results and rematerialized pinned revisions must remain deeply frozen.
- **Construction retention:** red/green stored-factory regression observes 434
  premature view reads before the fix, zero after it; a real selection still
  reads the backing view and equals the independent scan.
- **Cancellation:** actual killed-process test exposed exit-signal shadowing of
  AbortSignal. The promise must settle and the abort listener must be removed.
- **OPFS boundary:** exact byte tests cover bounded coalesced writes and one-page
  locked reads, cross-page/random access and EOF. This is an owned IO boundary,
  not proof of actual browser storage: real engine fixtures must also verify
  adapter/DuckDB counters, borrowed mutation, corrupt-file cleanup and replay.
- **Audit review:** raw fd3 records are independently reconstructed; categories,
  receipt/stdout identities, candidate/source/runtime bindings, chronological
  nonoverlap and preserved residual files are checked. Pre-change diagnostics
  lacking new resource fields remain explicitly incompatible with the new audit.

Browser qualification requires installed real-engine execution, codec/file-I/O
evidence, corrupt-file cleanup and full replay. Mocked OPFS cannot establish these.
Final outcomes belong in the gap report. No fixture proves exclusive-host memory,
native Safari or missing historical approvals.
