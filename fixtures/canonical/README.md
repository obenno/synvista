# Canonical behavioral fixtures (S2 / T05)

Load a variant from [`compact/datasets.json`](compact/datasets.json) and pass it
to `@synvista/core`'s `prepareDataset`. The top-level keys are case IDs. Use
`unfiltered` for downstream layout and selection tests; `referenceFiltered`
derives a separate comparison with at least 30 fully contained features on each
side. `block-only` contains explicitly supplied spans and has no filtered variant.
The four deliberately invalid compact cases appear only in
[`compact/diagnostics.json`](compact/diagnostics.json), with typed errors and raw
physical rows.

[`expected.json`](expected.json) contains independently chosen literal behavior
assertions. Assertion IDs match [`compact/correction-ledger.json`](compact/correction-ledger.json)
entries. Each executed entry identifies the T03 recording, artifact, case and
reviewed reference assertions; synthetic entries explicitly have no legacy
equivalence. The shared-scale entry records actual legacy SVG widths and the
canonical extent/ratio for later layout tests; T05 makes no canonical render claim.
The [T03 compact manifest](../reference/compact/manifest.json) and
[full manifest](../reference/full/manifest.json) retain exact capture timestamps,
commands, source/environment/instrumentation hashes, roles, options, and raw
serialization. [`compact/inventory.json`](compact/inventory.json) binds those
manifests and the exact bytes used by this conversion to the output hashes.

## Regenerate explicitly

```sh
npm ci
npm run fixtures:convert -- --output /data/tmp/opencode/t05-compact-a
npm run fixtures:convert -- --output /data/tmp/opencode/t05-compact-b
diff -r /data/tmp/opencode/t05-compact-a /data/tmp/opencode/t05-compact-b
diff -r fixtures/canonical/compact /data/tmp/opencode/t05-compact-a
npm test -- tests/fixtures/converter.test.ts tests/fixtures/conversion-cli.test.ts
npm run fixtures:check
```

The command builds the workspace core and validates every published dataset using
S1. The T03 manifest pins come from the accepted recordings; the synthetic input
is checked against the hash in the repository's canonical manifest. It requires a
new output directory under an existing parent; an existing directory is never
overwritten. Routine CLI tests build and convert in disposable directories, so
running tests alone leaves workspace build output and checked-in fixtures
untouched. Regeneration does not invoke R or a browser. Review the literal
expectations, error/coverage records and provenance alongside a byte diff before
manually replacing the committed files and updating their manifest hashes.

### Optional full run

Use an approved local content store with the `<sha256>/<name>` layout. Replace
the store and scratch paths below with approved paths on your machine. The
retrieval command verifies the content hash and copies the file into the
recording's ignored `.external` directory. These seven artifacts suffice for
`--full`; the separate `fixtures:check -- --require-external` gate requires all
18 externals (retrieve the remaining IDs from the full manifest the same way).
The [T03 manifests](../reference/README.md) retain the original commands for
provenance, including their historical store path.

```sh
store=/path/to/approved/content-store
scratch=$(mktemp -d /path/to/approved/scratch/t05-replay.XXXXXX)
recording=fixtures/reference/full
for artifact in input-Athaliana167.bed input-Alyrata384.bed \
  input-Athaliana167.Alyrata384.anchors input-Athaliana167.Alyrata384.lifted.anchors \
  raw-results r-results reconciliation; do
  python3 -B tools/reference/artifacts.py retrieve \
    --manifest "$recording/manifest.json" --artifact "$artifact" --store "$store"
done
npm run fixtures:convert -- --full --reference "$recording" --output "$scratch/full-a"
npm run fixtures:convert -- --full --reference "$recording" --output "$scratch/full-b"
diff -r "$scratch/full-a" "$scratch/full-b"
cmp fixtures/canonical/full-audit.json "$scratch/full-a/audit.json"
```

`--reference` accepts a byte-exact copy of the corresponding T03 fixture
directory. Keep the manifest and declared artifacts at their original relative
paths, as independent files. The runner verifies the pinned manifest and artifact
bytes, including present optional copies, and rejects symlinked artifacts and
hard-linked aliases. The inventory lists the bytes consumed by conversion.
Future recordings require explicit review of their provenance, assertions and
pins before they can be used as conversion evidence; `--reference` only changes
where the accepted recording is read. See the
[T03 capture and review procedure](../../tools/reference/CAPTURE.md#recorded-fixtures-and-review).

Full outputs contain sample-derived rows. Keep them outside the worktree under
approved local storage; neither the bundled-data licensing terms nor the
historical generator version are known. Only the identity-free
[`full-audit.json`](full-audit.json) is checked in. It records file hashes and
aggregate verified comparisons. This local, in-memory fixture runner materializes
both variants and may use about 2 GiB RAM on the full sample; it is not a benchmark.

The full audit verifies all physical seed rows against the captured R seed join
before using the R block IDs. Bounds, span counts, orientation, and native click
inputs are compared to those verified blocks. The observed cutoff gives 72 ribbons
(44 forward, 28 reverse) from 140 blocks. There are 22,675 seed observations,
37,889 lifted observations, 37,891 distinct pairs, and 705 shared pairs with
differing raw score tokens. The 406 lifted rows counted as out of bounds in the
historical audit include four overlapping overhangs; 402 have a strictly outside
endpoint. For block 22, canonical block selection returns 1,343 pairs, while
region selection returns 1,384, including 41 from lifted group 23. Actual T03
one-best off also returned those 41; legacy one-best on retained six. Group 23
is excluded from the 30-feature macro view but its observations remain available.

## Conversion contract

- Pure `tools/fixtures/converter.ts` accepts text and supplied artifact identities,
  hashes and role metadata. File reads, UTF-8 decoding and byte verification are
  outside parsing. The fixture subset uses tab-separated BED (named features;
  optional strand) and three-column anchors within `###` groups, including empty
  groups. A separator occupies a single field: a three-field row whose first ID
  is `###` is still an observation. Preserve exact identifiers, physical row
  positions and raw score tokens.
  An `L` suffix is a tag, not score interpretation. Duplicate feature IDs,
  unresolved endpoints or malformed intervals invalidate the case.
- BED bounds are already half-open. With no sourced length, S1 reports the data
  extent rather than inferring full length from BED maxima. Feature kind defaults
  to `unknown`. Orders default to BED first appearance; compact R cases which
  displayed a subset retain that order first, then append remaining BED sequences.
- Version 1 IDs pair a namespace prefix with a JSON tuple (no hash truncation or
  delimiter collision). A source ID binds its label-independent artifact key and
  exact SHA-256; group and observation IDs add a local separator ordinal or
  physical one-based row respectively. Pair IDs are ordered annotation/feature
  tuples. Block IDs use the seed artifact key/hash, group ordinal and qualified
  sequence pair; blocks appear in seed-group order then first occurrence of their
  sequence pair. View reordering/filtering does not rewrite IDs. Changed seed
  bytes establish new artifact-local IDs: an external lineage map is required to
  claim continuation. The CLI binds output revisions to evidence and conversion
  options, including the cutoff on the materialized comparison.
- Distinct seed pairs determine bounds. Fully contained features are ranked by
  start, end, then exact ID; centered rank covariance is computed exactly with
  integer arithmetic. Insufficient evidence, zero query variance or zero
  covariance yields `unknown`. Span-feature counts and their legacy floored
  geometric mean are named display metrics, not observation scores.
- Automatic lifted mapping requires exclusive shared-pair evidence for one seed
  group. The proof cites both artifacts and uses the matching sequence partition;
  if it has no local shared pair, S1 accepts the verified remote seed group through
  its explicit mapping to that partition. Observations without such a target
  remain unassigned. Repeated rows remain separate; pairs may support several blocks.
- With ambiguous or absent shared pairs, the text converter accepts a declared
  `explicitMappings` entry with a justification and a one-based `evidenceLine`
  in a separate, independently supplied `mappingEvidence` text artifact. That
  JSON line records the correspondence: `lifted` and `seed` each name an
  `artifactId`, `sha256` and physical observation `row`. Both citations must
  resolve to the exact declared groups; the rows need not represent the same
  pair. The converter records the evidence source, line and observations and
  rejects contradictions to unanimous shared-pair evidence. Matching ordinals
  and free text alone cannot establish a correspondence.
- The evidence account records supplied source IDs and expected missing labels,
  with `all` or an explicit list of seed partitions as scopes. Missing sources or
  ambiguous lifted groups mark only the applicable blocks partial. `complete`
  covers that declared account, not biology at large. Filtering prunes memberships
  and mapping targets, never features, pairs or observations. The diagnostics
  artifact retains the unfiltered derivation and excluded partition IDs/reasons.
  For `block-only`, the supplied account and coverage by block ID appear in both
  transformation options and diagnostics: no supporting sources are available,
  and the missing-source label applies only to `explicit-unavailable`.
