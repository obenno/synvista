# Separate follow-up test review — November 15, 2026

Original generation audits completed before edits. New checks target public
behavior and independent oracle boundaries:

- `test/nonempty-history.test.mjs`: fixed positive/empty cardinalities; complete
  200-action/203-output replay, bounded three-revision history, 24 observations and
  nine post-release witnesses. Count-preserving score/order/revision corruption,
  mutable outputs, and frozen getters corrupting only after final handle release
  reject. This last control guards the new post-release seam rather than merely
  rechecking pre-disposal equality.
- `test/browser-identity.test.mjs`: known empty/abc SHA256 literals, Node crypto,
  WebCrypto, random chunk partitions, 55/56/64/65-byte boundaries, large Unicode,
  lone surrogates, negative zero, nested key ordering, and count-preserving changes.
  Candidate noble hashing is not reused as its own oracle.
- `test/browser-timing.test.mjs`: raw sequence/pairing/rejected-operation semantics,
  nonexclusive nested stages and observer failure isolation. Complete processing
  totals exclude rejected attempts and nested detail.
- `consumers/browser-controls.mjs`: independently declared real-browser cells.
  Valid hashes on malformed compressed projections cannot pass by failing only a
  delivery hash; raw IPC footer/prefix parsing is independent of the validator.
  Borrowed byte identities and root inventory are rechecked after rejection.
  Missing/duplicate/overcap manifests use a nonexistent directory to distinguish
  admission from I/O. Ownership controls compare full original-input output after
  prepared/selection disposal, including idempotence and rejection of later use.

Real-engine cells are evidence only after frozen qualification. Unit tests alone
do not qualify OPFS, native Safari, exclusive retained memory, or broader lifecycle
profiles/seeds. Failures and timeouts remain explicit. Existing full literal and
replay browser cells are retained alongside isolated controls.

Audit review: the follow-up Python auditor reuses immutable resource arithmetic
but independently derives request-3 feature cardinalities with the original LCG,
requires exact revision witness order, reconstructs raw browser API/file nesting,
and rehashes distinct before/after source/build/tool and installed inventories.
Actual-receipt mutation controls run after qualification; they are verifier tests,
not measurement substitutes.
