# CO-A biological acquisition/conversion slice

Supporting work for **CO-A #34**, based on `371784a`, subordinate to the same
core-ownership experiment. Python standard library only. Public seams:
`convert_fixture(artifacts, options)` in `converter.py`, and `cli.py`.

## Reproduce

From the repository root:

```sh
python3 -m unittest discover -s experiments/core-ownership/biological -v

python3 experiments/core-ownership/biological/cli.py acquire-t03 \
  --manifest /home/xzx/Development/synvista/fixtures/reference/full/manifest.json \
  --checkout /home/xzx/Development/synvista/.reference/ShinySyn \
  --approval /data/tmp/opencode/synvista-co/context/maintainer-decisions-2026-11-13.md \
  --output /data/tmp/opencode/synvista-co/biological-evidence/new-conversion
```

Use a **new output directory** for every run. `acquire-t03` verifies the locked
manifest, local-study approval, source revision, all 46 captured artifacts, nine
checkout source files, and four original biological inputs before conversion.
It copies the verified artifacts into its external evidence namespace and writes
the completion manifest last. `t03-lock.json` freezes the options and acquisition
identities. Paths can move; expected hashes cannot silently change.

The full sample was approved as representative and permitted for this **local
study** on November 13, 2026. Its public redistribution license remains unknown.
Keep all full biological data, captures, canonical rows and detailed reports
outside git. Only self-authored synthetic cases, implementation, metadata and
aggregate counts are tracked here. `SHINYSYN-LICENSE.txt` retains the source-code
MIT notice, copyright 2021 obenno; this is not a data license. The converter is
new S2-derived code informed by the pinned server behavior, with no copied R
implementation. The pinned source revision is
`0d48d7b9778084a5c3ec5488926e4b49c33c7e8b`.

### Self-authored fixtures

`cli.py convert --request request.json --output new-directory` accepts a JSON
object with `artifacts` and `options`. Each artifact supplies `id`, `kind` (`bed`,
`seed`, `lifted`), `role` (`query`, `subject`, or null for anchors), `label`, `uri`,
`producer: {name, version}`, exact `sha256`, and `path` relative to the request.
The pure API takes the same records with `text` instead of file access.
`test_converter.py` supplies a compact example; test fixtures are self-authored.

Options require `datasetId`, exactly two `roles` with `assemblyId`,
`annotationSetId`, `featureKind`, `sequenceIds` (null = first BED appearance), and
`evidenceAccount`. The account has `available: [{sourceId, blockIds}]` and
`missing: [{label, blockIds}]`; each scope is `"all"` or an explicit list of
unfiltered block IDs. All supplied anchor artifacts must be designated. Contradictory
support outside a source's stated scope fails. Missing scoped evidence marks its
blocks partial. Optional `provenance` holds recursively JSON-compatible metadata.
`minimumContainedFeaturesPerSide` defaults to zero; `scoreInterpretation` defaults
to and only accepts `"raw-only"`. Unknown options fail rather than pretending to
honor them. The CLI rejects duplicate JSON keys and nonfinite JSON literals.

`reference` is an optional synthetic CLI test input containing a hashed
`rResults: {path, sha256}` and `minimumContainedFeaturesPerSide`. It compares
provided recorded-shaped columns; the test's columns are explicitly self-authored,
not a claim of executed R evidence.

## Frozen conversion behavior

- Exactly six tab-separated BED fields and three anchor fields; LF/CRLF physical
  rows. `##`-prefixed separators increment artifact-local group ordinals; empty
  groups remain. Blank lines carry no records but still count toward physical row
  numbers. Malformed rows, duplicate feature IDs in one BED, unresolved endpoints,
  invalid spans or hashes fail with a structured diagnostic and **no dataset**.
  Original files/text remain with the caller; no invalid-row cleanup mode exists.
- BED coordinates pass through as nonnegative safe-integer half-open bounds.
  Strand maps `+/-/./?` to forward/reverse/unknown/unknown. Feature IDs are exact;
  supplied scopes are authoritative. Feature kind, assembly accession, annotation
  version and full lengths remain unknown unless this narrow option contract
  explicitly supplies them. Here kind is explicitly `unknown`; accessions,
  versions and lengths are null. Full-length import is unsupported.
- All features, ordered pairs and physical source observations remain. BED row
  references, raw BED score and strand are in the external report (S1 has no
  feature-score field). Observation `sourceRecord` is the one-based physical line
  string. Raw anchor tokens are unchanged; a terminal `L` also yields literal tag
  `L` without scientific or numeric interpretation. `scoreDefinitions` is empty
  because no verified numeric definition exists, not as an evidence projection.
- Identity codec: compact ASCII-escaped JSON array
  `["co-a-biological-1", kind, ...parts]`, then full SHA-256, prefixed `kind:`.
  Every emitted hash identity checks the original tuple against earlier tuples;
  collisions fail. Pair parts contain the ordered annotation/feature tuple.
  Group/observation parts contain source ID, artifact SHA-256, and ordinal/physical
  row. Block parts contain the seed group reference and both qualified sequences.
  Mapping parts contain group reference and rule. Filters and display ordering
  never determine IDs; regenerated artifacts have no presumed identity continuity.
- Blocks partition each seed group by ordered qualified sequence pair; order is
  group appearance then first partition appearance. Bounds are endpoint min-start
  and max-end. Rank all fully contained features by start/end/exact UTF-16 ID.
  Orientation is the sign of exact integer `n*sum(x*y)-sum(x)*sum(y)`, which has
  the sign of centered covariance; zero covariance/variance or insufficient pairs
  gives unknown and a diagnostic. Feature strand and score do not enter it.
  Derived span counts and integer-square-root metrics cite seed and BED sources.
- Lifted mapping requires exactly one seed group and exclusive shared-pair
  membership in it, with both sources' observations cited. Separator equality and
  coordinate proximity provide no mapping evidence. Empty groups create no
  uncertainty. Ambiguous groups remain unmapped and mark sequence-compatible
  seed blocks partial; unrelated sequences retain their coverage. A verified
  group with an unassignable partition preserves the unassigned observations and
  marks compatible blocks partial. No external mapping-override API is provided.
- Membership collects every explicitly supporting observation per block/pair.
  Seed-only and outside members remain; endpoint relations are contained,
  overlapping, or outside (touch is outside). Complete coverage describes the
  declared available/resolved account, not exhaustive biological evidence.
- Optional cutoff removes only blocks, their memberships and their mapping
  targets. Other evidence and IDs remain; the external report preserves full
  partition/mapping/filter decisions. The default full output has no cutoff.
- Revision is `conversion:` plus SHA-256 of deterministic output JSON with an
  empty revision field. Exact file hashes and this conversion revision are **not
  the S1 UTF-16-sorted content fingerprint**; CO-A computes that independently.

## Outputs and evidence

`dataset.json` contains all S1 collections. `report.json` contains physical BED
row references, partition/mapping decisions, unassigned IDs, endpoint relations,
counts, fanout quantiles, diagnostics, reference comparison and correction ledger.
`manifest.json` records source/converter/output hashes, exact encoded byte counts
per collection, capture environment, conversion environment and options. Exact
converter sources/lock are retained under `converter/`; acquired historical bytes
are under `acquired/<sha256>/`. Output encoding is compact, sorted-key,
ASCII-escaped JSON followed by LF. Collection byte counts omit that final LF.

Recorded R comparison checks every seed joined row, every lifted endpoint row,
all 140 uniquely shared-pair group correspondences, sequence order, all 72 captured
macro bounds/counts/orientations at explicit cutoff 30, and historical count
witnesses. The report retains captured inclusive widths beside half-open widths,
numeric R score type/nulls beside raw canonical scores, and actual regional
one-best on/off counts beside all canonical matches. Region-versus-membership
differences and unmatched features remain explicit. This is source conversion,
not R recapture. No benchmark timing is collected.

## Qualification limits / handoff

The main CO-A agent must validate these rows with its actual frozen S1 authority
and exercise core operations/layout against the reference report. This slice
does not certify that implementation. Shared-scale geometry is a downstream
S3 correction; no geometry is manufactured by this converter. Production
packages remain scaffolds at this branch base.

Routine tests need neither the biological inputs nor R. They exercise literal
public results: malformed inputs, shifted/ambiguous groups, split sequences,
unassigned partitions, scoped missing evidence, half-open touch/overlap, repeated
rows, all matches, raw scores, self-comparison, UTF-16 tie ranks, maximum-safe
coordinates, stable filtered identities, exact source/output hashing, failed
reference comparisons and no-overwrite behavior. SHA-256 collision rejection is
implemented; tests do not manufacture a cryptographic collision through internal
mocks. Tests use a few paired before/after public calls where immutability,
filter invariance or no-overwrite behavior is the requirement.
