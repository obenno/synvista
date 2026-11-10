# S2 — Executed reference evidence and canonical fixture conversion

Part of A0. Reference capture and conversion are alpha deliverables; a general-purpose MCscan importer is later work. This specifies work to execute, not captures already obtained.

## Evidence boundary and environment

Pin ShinySyn to `0d48d7b9778084a5c3ec5488926e4b49c33c7e8b`. Use an isolated checkout and a committed Pixi manifest/lockfile. Installation and capture run through locked Pixi tasks, including R and required system tools. Record R packages, their exact versions, and `sessionInfo()`. If a package is unavailable through the selected environment channel, document and pin its installation source within a reproducible Pixi task; an undocumented global R installation does not satisfy the gate.

Run the pinned application's actual server handlers and the asset the application loads, including `synteny.min.js`. Preserve hashes of both served and readable JavaScript. Instrumentation may intercept messages, inputs, and state, but must not reimplement the tested transformation. Record every harness patch and verify that instrumentation does not alter biological inputs/results. If a legacy dependency prevents execution, record the failure and proposed compatibility patch; do not relabel a TypeScript/Python reconstruction as R output.

Prefer a real app session for the full macro-click-to-micro round trip. A controlled R/Shiny harness may invoke the same pinned handlers for small cases when the UI cannot express them; label these captures separately. Capture options, action order, outgoing message type/payload, incoming selection input, subsequent R result, warnings, and errors. Never construct the expected payload in the assertion that claims to capture it.

## Fixture manifest and artifacts

Every reference fixture manifest records:

- Fixture ID, purpose, evidence class (`executed-reference`, `synthetic`, or `source-inspection`), and capture timestamp.
- Repository revision, exact source-file hashes, instrumentation patch/hash, commands, environment platform, Pixi version/lock hash, R/package inventory, browser/asset versions.
- Input artifact names, SHA-256 hashes, local retrieval instructions, attribution, and known producer metadata; unknown accessions/generator versions stay null.
- Query/subject roles, sequence order, selected input options, full versus subset input, and source row/group references for extracted witnesses.
- Raw messages/results, serialization shape (columnar arrays, nulls, numbers/strings), action log, screenshots where useful, and output hashes.
- Converter version/options, canonical output hash, diagnostics, and a correction ledger mapping each intentional change to its reason and assertions.

Store compact redistributable fixtures in the repository. Larger inputs/captures may be content-addressed external artifacts with a documented retrieval command; routine tests must use an available small fixture set. Preserve upstream attribution for retained code and data. A source-code license alone does not establish the redistribution terms of its bundled datasets.

Regeneration is explicit. Tests compare committed expected outputs; they must never refresh them automatically. Repeat captures compare stable semantic payloads after a documented removal of transport timestamps/session IDs; raw artifacts remain available. Sorting or removing biological rows is not transport normalization.

## Required capture cases

1. Full Arabidopsis reference macro payload with default sequence order, the actual 30-feature span filter, forward/reverse blocks, and actual resulting ribbon count. The prior count of 72 is a reconstruction to check, not an expected R truth to impose.
2. Click a forward block and a reverse block; capture `selected_macroRegion` and `plotSelectedMicroSynteny`. Confirm ascending bounds and serialized orientation independently of drawing direction.
3. Capture the cross-block regional witness: block 22's selected regions include lifted observations associated with source block 23. Establish the actual result rather than assuming the earlier read-only count survives all chosen options.
4. Differing seed/lifted raw scores, seed-only pairs, recruited `L` tokens, one-to-many matches, ties, and `oneBestSubject` on/off. Preserve the reference's actual inferred score type and tie ordering.
5. Small executed inputs for unmatched features, missing references, duplicate identifiers, overlapping features, tiny/boundary intervals, empty selections, and insufficient orientation evidence. A legacy error is a valid recorded outcome; it need not be manufactured into a successful payload.
6. Sequence reorder, unequal row extents, self-comparison where expressible, and unavailable full sequence lengths. Synthetic fixtures cover canonical cases the reference cannot express, including different-annotation self-comparisons and block-only input.

Capture export/dot messages only when they help explain existing data behavior; their production views remain later objectives. The macro and selected-region round trip is mandatory.

## Explicit fixture conversion algorithm

### Sources, coordinates, and identity

Parse fixture text independently of file I/O. Preserve each source artifact's hash and every physical evidence-row identity. An observation ID derives from artifact identity plus physical row number, retaining repeated rows separately. Source-group IDs derive from that artifact and its separator ordinal; that ordinal is never a cross-artifact identity.

Use the documented BED zero-based half-open coordinates directly. Do not subtract one because the reference reports `end - start + 1`; record corrected canonical widths as `end - start` beside captured legacy widths. Require valid positive spans and resolved features. Conversion with bad coordinates, duplicate feature identity, or unresolved endpoints fails with a diagnostic and raw evidence retained; no success dataset is produced by dropping bad rows.

Specify assembly/annotation IDs in conversion options; do not infer a verified assembly accession from a filename or species label. Preserve feature IDs and strand (`+`, `-`, unknown mapped explicitly). Set feature kind from documented input metadata/options; otherwise `unknown`. Record any supplied full sequence lengths with their sources; BED maxima alone do not supply them. Role sequence order is an explicit option, defaulting to first appearance in that role's BED records.

Consolidate canonical pairs by qualified ordered endpoint tuple. Generate pair IDs from an unambiguous serialized tuple; detect hash collisions if hashing is used. Preserve observations in artifact-list order then source-row order. Document ID generation/version. Block IDs derive from the seed artifact-local group identity and qualified sequence pair, not filtered array positions. Reordering display arrays or changing view filters must leave these IDs unchanged. Regenerated source artifacts require an explicit lineage map to claim continuing block identity across dataset revisions.

### Seed-derived blocks

For each seed group, partition distinct pairs by query/subject sequence pair. Each nonempty partition creates one block with per-side minimum feature start and maximum feature end. Preserve the original group and explicit partition mapping. Order blocks by seed group appearance and then first occurrence of each sequence pair. Splitting a group is recorded, not hidden as extra independent upstream discoveries.

Rank all fully contained features on each side by start, end, then exact ID; obtain the two ranks for each distinct seed pair. Use the sign of centered rank covariance (equivalently the sign of the least-squares slope when query variance is positive) for forward/reverse. Fewer than two informative pairs, zero query variance, zero covariance, or nonfinite arithmetic yields `unknown` with a diagnostic. Use numerically stable accumulation. Retain captured R orientation separately, compare it by verified block mapping, and explain any tie/degeneracy discrepancy. This is a documented display-block derivation, not new synteny discovery.

Expose a fixture-conversion option `minimumContainedFeaturesPerSide`, default zero; a value of 30 reproduces the reference display eligibility rule for comparison. A filtered block is reported with its ID/reason; all pairs, observations, and features remain preserved. Produce both unfiltered canonical fixtures and a reference-filtered comparison when needed. In a filtered canonical output, remove membership records for excluded blocks and restrict mapping targets to remaining blocks; omit mappings with no remaining target while preserving the complete derivation/filter ledger externally. Do not leave dangling block references or rewrite other IDs. Never install this cutoff in core or browser defaults.

Record derived span-feature counts and any legacy `floor(sqrt(queryCount * subjectCount))` as named block metrics with their formula/source. They are not alignment scores. Preserve score tokens without numeric interpretation by default; adding numeric values requires a supplied score definition with known semantics.

### Cross-artifact mapping and membership

1. Map seed groups directly to their sequence-partition blocks, citing seed observations and the partition rule.
2. For a lifted group, find its qualified pairs also present in seed groups. Automatic mapping is allowed only if the shared-pair evidence identifies exactly one seed group and every informative shared pair belongs exclusively to that seed group. Any conflicting group evidence, zero shared pairs, or shared pairs with ambiguous seed membership requires an explicit evidence-backed mapping or an ambiguity diagnostic.
3. Within a verified group correspondence, assign each lifted observation only to the seed-derived block with matching respective sequences. If no such partition exists, preserve the observation as unassigned and diagnose it. Do not fabricate a new seed span or use interval proximity to force assignment.
4. Mapping records cite both source sides of the shared-pair evidence and state the algorithm/version. Explicit externally supplied mappings carry their justification. Identical separator numbers alone are insufficient.
5. Construct one membership per `(blockId, pairId)` with all observations explicitly supporting that association. Seed-only members remain; mapped lifted members outside the declared bounds remain. A pair may support several blocks. All other observations remain available without invented memberships.
6. Conversion options designate the evidence account: available source IDs, expected missing source labels, and whether each source applies to all seed blocks or an explicit list. Record this account as transformation options and in the conversion report. `complete` means that account is fully available and resolved for the block, not that the evidence is biologically exhaustive. An unresolved lifted group marks every block with the same observed query/subject sequence pair as `partial`, as does a missing designated source within its declared scope. If a nonempty unresolved group has no sequence-compatible seed block, preserve it unassigned with a diagnostic without changing unrelated blocks' coverage; it cannot support them under S1. Empty source groups carry no pair evidence and alone do not make coverage partial. A block with declared support and incomplete applicable evidence is `partial`; a separately supplied block with unknown/unprovided support is `unavailable`; an explicitly complete empty account may be `complete` with zero members. Malformed or unresolved feature endpoints still fail conversion rather than using coverage to excuse them.

For the pinned full sample, regression checks should investigate the previously audited 22,675 seed observations, 37,889 lifted observations, 37,891 unique pairs, 705 differing raw-score pairs, and 406 lifted members outside seed bounds. These counts describe those hashed inputs before filtering; mismatches need explanation, not hard-coded repair. The historical sample-generating JCVI version remains unknown.

## Correction ledger

Each difference records legacy evidence, canonical expected behavior, rationale, and fixture/assertion IDs. Required entries cover half-open arithmetic, shared row scale, explicit cutoff, block versus regional membership, preservation of unmatched features/all ties, source observations rather than one score, outside members, unknown orientation, and explicit errors instead of silent joins/drops. Synthetic-only cases must say that no executed legacy equivalence is claimed.

## Acceptance and execution

- T02: locked clean environment installs and executes a minimal R/Shiny dependency smoke task.
- T03: actual raw capture and browser round trip are repeatable with provenance; legacy failures are retained.
- T05: conversion regenerates deterministic validated fixtures, mapping evidence, diagnostics, and the correction ledger. Shifted/ambiguous groups and multi-sequence splitting have small behavioral fixtures.
- T12/T13: selected biological results and geometry are checked against these fixtures; screenshots supplement exact bounds/identity assertions.

Source basis: the pinned ShinySyn handlers and utilities in the architecture source map, ADRs 0001–0005, and the dated anchor-provenance research note. Pixi lock behavior: `https://pixi.prefix.dev/latest/workspace/lock_file/`, checked November 10, 2026. This document does not claim an R capture or environment installation has occurred.
