# Actual pinned reference fixtures

`compact/` is small, redistributable executed R evidence over self-authored inputs,
not canonical data. `full/` records the mandatory app/Chromium click round trip;
full sample/raw biological results/screenshots stay external because bundled-data
redistribution permission is unknown. Missing external files mean unavailable,
not verified. Strict integrity requires manual retrieval.

**Full recording witness erratum:** The group list in the sealed manifest omits
group 2 for physical row 175 of the lifted anchor input. The
[reviewed row-to-group correction](full-witness-erratum.json) identifies the
manifest and input by SHA-256. It was checked by counting `###` separators in
the verified input. It corrects witness metadata only; the original capture,
its manifest pin, and the canonical replay inventory remain byte-exact.

Run `node tools/reference/check-recorded.mjs` for compact semantic assertions and
`npm run fixtures:check` for all bookkeeping/hashes. Both are read-only. Routine
`npm test` also checks reviewed compact results and rejects a hash-consistent
invented partner. Expected files never update during capture/tests/checks.

Reproduce, compare twice, retrieve, or explicitly stage a reviewed new recording:
[`tools/reference/CAPTURE.md`](../../tools/reference/CAPTURE.md).
Measured cases, legacy errors and attribution:
[`docs/research/reference-capture-2026-11-10.md`](../../docs/research/reference-capture-2026-11-10.md).
All original source notices are retained under each `source/` tree; no biological
transformation is ported into the capture harness. Conversion is `null`; T05 owns
canonical conversion and its correction ledger.
