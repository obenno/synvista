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

## Completed external acceptance and integration

Both frozen matrices and their original dependent audit chain completed on
November 15, 2026. Nonempty history: 19 pass / eight fail / three skip. Browser:
22 pass / six fail / 38 skip. The 38 new engine controls all admission-skipped;
their implementation and unit tests do not establish actual-engine qualification.

External V4 hardening adds exact role-bound provenance/installed inventories,
available-clock chronology, bounded disjoint API timing, exact successful nested
file/table inventories, authenticated independent report derivation and separate
final-process/sampled-tree CPU scopes. Original 8,100 API and 900 file report slots
and failure states remain preserved. Actual successful browser comparisons match
all 20 available capacity cells to sealed original identity expectations.

Regression design: synchronized before/after provenance, telemetry counts/hashes,
CSV/ledger values and embedded audit objects reach the intended semantic boundary.
Tests require genuine completed baselines for actual controls; a closed gate
rejects before reading any follow-up inputs. Explicitly synthetic report inputs
are never attempts and fail final qualification. Optional empty Node library
metadata has a red/green regression; engine versions/digests/roles still validate.

Actual acceptance controls: 19 legacy checks/15 invalid rejected, 134 whole-cell/
68 invalid, 52 provenance/44 invalid, 44 identity/44 invalid, and 22 completed-report/
21 invalid. The first report-control run hit an outer tool timeout; its partial
artifacts remain, with a separately completed audit-only generation. Parent
original evidence and V3 synthetic corrections are accepted in their own scopes;
final parent actual/integration acceptance remains separate.
