# Anchor provenance — evidence for the canonical contract

**Research date:** November 10, 2026. **Status:** source/data inspection only; no R or JCVI pipeline execution. The user approved separate anchor pairs/source observations, raw-score preservation, deferral of best-hit reduction, verified source-group mapping, explicit observation-backed block membership, and independent block bounds/membership in Q38–Q49. Published S2 (`obenno/synvista` #3; snapshot `../planning/alpha/spec-reference.md`) specifies the approved conversion algorithms; no runtime schema is implemented.

## Reference sample observations

Pinned ShinySyn revision: `0d48d7b9778084a5c3ec5488926e4b49c33c7e8b`. The read-only audit inspected the complete files under `../ShinySyn/test_data/`:

| Observation                          |  Count |
| ------------------------------------ | -----: |
| Seed observations                    | 22,675 |
| Lifted-file observations             | 37,889 |
| Pairs appearing in both files        | 22,673 |
| Shared pairs with different scores   |    705 |
| Seed pairs absent from lifted output |      2 |
| New pairs with `L`-suffixed scores   | 15,216 |
| Combined distinct ordered pairs      | 37,891 |

Each sample file is internally pair-unique; this does not establish a general input guarantee. Preserving only one score and one file-presence flag per combined pair would discard observations.

Small witnesses:

- `PAC:19656409` → `AL1G11870.t1.v2.1`: seed row 148 has `5170`; lifted row 175 has `5160`.
- `PAC:19661683` → `AL3G22600.t1.v2.1`: seed row 10459; absent from lifted output.
- `PAC:19656964` → `AL1G11570.t1.v2.1`: lifted row 120 has `136L`; absent from seeds.

The files are `Athaliana167.Alyrata384.anchors` and `Athaliana167.Alyrata384.lifted.anchors`. Row numbers identify evidence, not proposed canonical IDs.

## Upstream evidence and identity trap

Examined JCVI commit: `687c5d3e62f9a60f040cf4a80b08d60dee5be6fd`. It is an inspection pin, not an identified generator for the ShinySyn sample.

- `AnchorFile.filter_blocks()` removes unaccepted pairs, replaces differing scores, and omits emptied groups. `print_to_file()` emits only `###` separators. **Inference:** file-local group ordinals can shift after liftover; matching ordinal numbers do not establish cross-file block identity. [J1]
- `liftover()` assigns recruited pairs to their nearest seed anchor's group and appends `L` to their integer score. Recruitment uses same-sequence-pair groups and BED-order distance. Reconciliation runs when qualifying alignment rows exist. These behaviors do not establish the sample's generating version or individual causes of its changed/missing pairs. [J2]
- Historical fixtures at `114f8aff91498c00c626b3ceab4f370830e06e8b` demonstrate removal of the second of six input groups. Subsequent output ordinals therefore refer to different input positions. [J3, J4]

**Agreed conversion requirement (Q43):** preserve source artifact identity and source-local group identity separately from canonical block IDs. Cross-source mapping needs a documented, validated rule or explicit mapping; never silently zip seed and lifted groups by ordinal. Ambiguous groups retain their provenance without invented canonical membership, with a diagnostic. Approved S2 specifies conservative shared-pair mapping, sequence partitioning, ambiguity propagation and an explicit evidence-account scope; executable tests remain pending.

## Block membership versus regional matches

The reference's `server/main_view.server.R:281–287,374–376` discards lifted group headers and selects pairs by membership of both endpoints in the selected feature regions. The local audit found 41 source-block-23 lifted pairs inside block 22's selected regions; one witness is `PAC:19652873` → `AL2G13290.t1.v2.1` at seed row 4463 / lifted row 7886.

The user approved distinct canonical block and region selection; see `../adr/0003-declared-block-membership-and-region-selection.md`. Separate pairs/observations and explicit score definitions are also agreed; see `../adr/0004-anchor-pairs-and-source-observations.md`. Canonical pairs are unique by qualified endpoints, observations have separate identities, and explicit observation-backed membership may link a pair to zero, one, or multiple blocks. Concrete source-mapping algorithms are specified in approved S2; agreed bounds behavior follows below.

## Source membership versus seed-derived bounds

A second read-only Python audit derived each seed group's per-side bounds using minimum feature start and maximum feature end, matching `../ShinySyn/server/main_view.server.R:188–198`. It then checked corresponding lifted-group endpoints for full containment. This audit included all 140 groups before display filtering; it was not an R capture.

- **406 lifted pairs in 98 groups** have at least one endpoint outside the seed-derived spans: 112 query-only, 106 subject-only, and 188 on both sides.
- The remaining 37,483 lifted pairs have both endpoints fully contained. All 406 outside pairs are absent from the seed file; none has a missing feature reference or mismatched sequence.
- All 140 lifted groups share retained seed pairs exclusively with the corresponding seed group in this sample, with at least four shared pairs each. This verifies the audit's sample mapping; it does not justify general ordinal-based mapping.

Witness: lifted row 38026, `PAC:19643600` → `AL3G44420.t1.v2.1`, group 140. The query feature `[260962,261307)` exceeds seed ChrM bounds `[231893,261006)` by 301 bases; the subject feature `[15377299,15378344)` starts 944 bases before seed scaffold_3 bounds `[15378243,15415042)`. Both features overlap their respective spans but are not fully contained. Relevant BED rows: `Athaliana167.bed:27378–27379`, `Alyrata384.bed:11315–11316`.

**Agreed contract (Q48–Q49):** preserve supplied block bounds and explicit supporting membership independently. Out-of-span members remain valid when their endpoints reference the block's respective sequences; report contained/overlapping/outside endpoint relationships. Blocks declare membership coverage as complete, partial, or unavailable. Valid blocks may lack available anchor evidence. See `../adr/0005-block-bounds-independent-of-supporting-members.md`.

## Fixture and follow-up implications

Proposed coverage for the capture/conversion work:

- Same pair in multiple artifacts with equal and differing scores.
- Seed-only and recruited pairs, preserving raw tokens and artifact identity.
- Deleted source groups and shifted ordinals; ambiguous cross-file group mapping.
- One-to-many matches, equal scores, unmatched features, and unresolved endpoints.
- Regional matches assigned to a different declared source block.
- Mapped source members extending beyond seed-derived bounds, including partially overlapping and disjoint endpoints.

Use actual pinned-reference R capture for its serialization, filtering, and one-best ordering. Synthetic tests can isolate provenance cases that the reference sample lacks. Determine generator version and score definition from provenance when available; otherwise preserve uncertainty explicitly. Neither current upstream behavior nor a plausible mechanism diagnoses the historical sample by itself.

## Primary sources

All accessed November 10, 2026. Function names provide stable wayfinding within the pinned sources.

- J1 — JCVI `AnchorFile` parsing, filtering, and serialization: `https://github.com/tanghaibao/jcvi/blob/687c5d3e62f9a60f040cf4a80b08d60dee5be6fd/src/jcvi/compara/base.py`
- J2 — JCVI `process_blast_for_liftover`, `synteny_liftover`, and `liftover`: `https://github.com/tanghaibao/jcvi/blob/687c5d3e62f9a60f040cf4a80b08d60dee5be6fd/src/jcvi/compara/synteny.py`
- J3 — Historical empty-group input fixture: `https://github.com/tanghaibao/jcvi/blob/114f8aff91498c00c626b3ceab4f370830e06e8b/tests/compara/synteny.py/inputs/test_empty_blocks.anchors`
- J4 — Historical expected lifted output: `https://github.com/tanghaibao/jcvi/blob/114f8aff91498c00c626b3ceab4f370830e06e8b/tests/compara/synteny.py/references/test_empty_blocks.lifted.anchors`
