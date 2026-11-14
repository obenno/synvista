# Amended CO-A review — November 14, 2026

## Standards

Independent standards review used the staged change against checkpoint base
`92e4e17188849f214ab08554e9a4b3263e7158d6`, concentrating on the delta from imported
`b88c129a64641071672996e94638a05dcb53fe03`. Sources: global/repository AGENTS,
architecture, glossary and the experiment contract.

Two confirmed violations, one behavioral-test gap and one duplication concern:

- Node Buffer `.slice()` aliases persisted bytes. Replaced with owning Uint8Array
  copies; Buffer subview mutation is covered before/after async loading.
- Invalid Parquet lookup diagnostics were mutable. Deep-freeze both failure paths;
  regression checks returned diagnostics/path ownership.
- Cap tests exercised a helper without the generator/session entry points. Added
  public entry-point rejection and a preparation spy; no oversized rows allocated.
- Synchronous/async revision producers duplicated provenance deltas. A shared
  revision-delta producer now serves both; expected values remain independent.

Follow-up review verified the fixes and five focused tests, with no remaining
blockers in this review scope.

## Spec

Independent specification review used live #34, amended #33 and S1/S3, with the
same base/import delta. Four concrete findings:

- Buffer aliasing (also found by standards review).
- Disposal could close DuckDB during accepted asynchronous work. Public operations
  now lease the prepared/selection state through completion using private aliases;
  public disposal immediately rejects new requests. Real-engine regression covers
  overlapping selection creation and materialization/disposal.
- Row-storage options were accepted but ignored by fixed Arrow/Parquet candidates.
  Runtime and declarations now restrict them to an empty configuration.
- Retained replay compared two candidate results instead of an independent old
  revision. It now records the original revision's row-scan expectation per selection
  and validates both retained outputs. An injected wrong-revision fault is rejected.

Follow-up review exercised region/block handles, composite queries, summary,
snapshot, lookup, layout, detail, inspection, materialization and overlapping
disposal against the real engine. The worker closed once after the last pin.
Valid replay passes; injected corruption fails. No remaining blockers in these
findings. Full ticket acceptance remains limited by the gates in
`qualification-amended.json`.

## Test review and validation boundary

Regressions target the three agreed seams: preparation → completed public work,
persisted round trips/loading, and run/generator preflight. Arrow IPC and SQL are
used to produce deliberately corrupted external artifacts, not as candidate-result
oracles. Canonical expected outputs come from handwritten literals/simple scans.
The async literal derivative is generated and drift-checked rather than maintaining
a second manually edited oracle. Removed the timing-dependent sleep assertion from
the completion test; a microtask boundary verifies awaited sequencing.

The full Node suite passed 67 tests after fixes, and Bun passed 16 targeted tests.
Installed host/type/calibration and bounded capacity receipts are independently
hashed. Missing external evidence, Safari and controlled peak-memory instrumentation
are qualification gaps, not review waivers or passing results.
