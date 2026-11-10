# Executed ShinySyn reference — November 10, 2026

**Status:** actual pinned R and served Chromium execution; no canonical conversion,
product renderer, biological pipeline or native-platform acceptance claim.
Source pin: `0d48d7b9778084a5c3ec5488926e4b49c33c7e8b`. Commands and instrumentation
are documented in [`tools/reference/CAPTURE.md`](../../tools/reference/CAPTURE.md).

## Measured full-sample results

The actual server parses **22,675 seed rows** and **37,889 lifted rows**; all seed
endpoints survive the captured R inner joins. **140** seed groups precede the
unchanged 30-contained-feature-per-side filter. With all **7 query / 381 subject**
sequences selected in server-supplied order, actual macro output has **72 ribbons**:
**44 `+`, 28 `-`**. This confirms the prior source reconstruction's 72 for these
options; capture never asserts that count before observing execution. The UI
starts with no multiselect choices selected, so "default order" means choosing
all supplied choices without reordering, not silently choosing only chromosomes
1–5 or scaffolds 1–8. The many minor scaffolds make the legacy labels crowded.

Actual served asset: SHA-256
`0845f810e5edb4dd50ed2128a51c3a247059f70d972e1733aef1f1934412af80`;
readable source:
`4b17be33f204f850402711c678372f7be1f6a2d5e4f25ebeffd64654473d0cad`.
Chromium **158.0.8127.18**, Playwright **1.65.0**, R **4.4.3**, Shiny **1.14.0**,
vroom **1.7.1**; full inventories/session/lock hashes accompany each fixture.
Pixi **0.77.1**; **235 Conda / 139 R packages**. Node **24.19.0**, npm **11.17.0**.

| Actual native click    | Orientation | Query features | Subject features | Joined micro rows | Paired rows |
| ---------------------- | ----------- | -------------: | ---------------: | ----------------: | ----------: |
| Block 81, one-best on  | `+`         |          2,198 |            2,386 |             2,779 |       1,930 |
| Block 101, one-best on | `-`         |          1,759 |            1,838 |             2,033 |       1,652 |
| Block 22, one-best off | `-`         |            585 |              704 |             1,554 |       1,384 |
| Block 22, one-best on  | `-`         |            585 |              704 |               819 |         540 |

Both orientations emit ascending bounds. `selected_macroRegion` has **no orientation
field**; orientation is separately captured from macro/DOM data. Every input is
cross-checked against the actually hit ribbon, R-observed input/options and its
returned payload. The minified renderer draws descending query-span order;
original macro payload order stays unchanged.

### Cross-group, scores and outside-member evidence

- Block-22 off includes **41** lifted-group-23 pairs, confirming the prior regional
  audit for off; on includes **6**, so 41 is not an option-independent truth.
  Known pair `PAC:19652873` → `AL2G13290.t1.v2.1` (seed row 4463/lifted row 7886)
  survives on. Results are region membership, not declared group-22 membership.
- **37,891 distinct pairs**, **22,673 shared**, **705 differing raw scores**,
  **2 seed-only**, **15,216 L-suffixed recruited tokens**. Seed row 148 score
  `5170` versus lifted row 175 `5160` remains in raw source evidence. The original
  R macro join discards seed scores; captured lifted state is numeric. No fake
  "R raw token" output substitutes for absent runtime information.
- Locked `vroom` infers full-sample and compact `L`-containing scores as
  **numeric**; `7L` becomes runtime `7`. Exact source tokens are retained separately.
  Compact numeric 9/10 and ties prove numeric descending ordering; equal-score
  selection uses first source occurrence (`q1→s2`, `q2→s1` in numeric case).
- Audit of **actual captured R seed-joined coordinates**, with independently
  verified shared-pair group correspondence, finds **406** outside lifted members
  in **98** groups. This is labeled read-only source reconciliation, not another
  implementation of macro transformation or T05 conversion.
- Concrete rendered block 1 bounds stay query `[3630,422258)` / subject
  `[1,538652)`. Lifted row 120 (`136L`) has subject `[555079,556952)`, outside;
  actual block-1 region click omits it. Group-140 overlapping witness row 38026
  also remains in the audit, despite group 140 being filtered out of macro output.

## S2 coverage and real legacy outcomes

| Required case                          | Execution / result                                                                                                 | Evidence                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Full macro, filter, forward/reverse    | Real app; 72 actual ribbons; source and served hashes                                                              | Full manifest `raw-results`, `r-results`, `raw-messages`, six screenshots |
| Forward/reverse macro→micro            | Native mouse→served handler→actual R; ascending bounds                                                             | Full action log, `clicks`, raw transport                                  |
| Block 22 cross-group                   | Off 41 / on 6 group-23 rows                                                                                        | `reconciliation.regional`, original rows/groups                           |
| Differing scores, seed-only, L         | Full source tokens and captured numeric R state                                                                    | Reconciliation + hashed original input files                              |
| Alternatives/ties/repeated rows        | Compact actual R, on/off; duplicate row retained off                                                               | `scores-overlap`, `numeric-ties`                                          |
| Unmatched/overlap                      | Actual full joins preserve role-only rows via null partner; overlapping distinct features accepted                 | Compact `all-off`, boundary                                               |
| Missing feature references             | Seed inner joins silently omit absent endpoints; lifted table retains unresolved pair, regional filter excludes it | `missing-references`                                                      |
| Duplicate IDs                          | Accepted and multiplies joins; actual many-to-many warning retained                                                | `duplicate-identifiers`                                                   |
| Invalid coordinates                    | Negative/fractional/reversed/zero-width accepted by legacy                                                         | `invalid-coordinates`                                                     |
| Missing coordinate                     | Actual R orientation fit errors (`0 (non-NA) cases`), session closes                                               | `missing-coordinate`                                                      |
| Tiny/boundary/empty selection          | Actual R payloads for each; one-base pair succeeds in R, empty arrays serialized                                   | `scores-overlap` steps                                                    |
| Empty/tiny/unmatched served JS         | Controlled replay of exact R payloads; actual JS TypeErrors recorded, not success                                  | Full local `served-replay.json`                                           |
| Insufficient/zero-variance orientation | Actual R error: missing value where TRUE/FALSE needed                                                              | Compact cases 5/6                                                         |
| Zero covariance                        | 30-feature eligible case serializes `+`, not unknown                                                               | `eligible-zero-covariance`                                                |
| Sequence reorder                       | Real app rerun reverses both role sequences; same 72 block IDs                                                     | `reorderedMacro`                                                          |
| Unequal extents                        | R widths 296/586; served renderer stretches both rows to 740 SVG units                                             | `eligible-reverse-unequal`, controlled replay                             |
| Self-comparison                        | Same input BED in both roles; different order, valid self pairs and unmatched rows                                 | `self-comparison`                                                         |
| Unavailable full lengths               | BED-derived extents only; length metadata absent, explicitly null                                                  | Both contexts/options                                                     |
| Different-annotation self / block-only | **Not expressible by legacy**; canonical-only synthetic work belongs to T04/T05                                    | No executed equivalence claimed                                           |

Controlled served replay is explicitly **not** a full app round trip. It invokes
the same minified functions with captured compact R messages because the fixed
macro cutoff cannot expose these tiny cases. In replay, empty/tiny regions throw
`Cannot read properties of undefined (reading 'start')`; unmatched all-region
messages can throw `Cannot read properties of null (reading 'getAttribute')`.
Boundary case renders. Separate R results remain successful where JS fails.

## Determinism, instrumentation and integrity

Two complete locked captures (each contains tapped and untapped full app plus
tapped/untapped compact R) agree on every semantic result, row order, score type,
null, warning and replay error. No transport-only rule sorts or drops biology.
Earlier probes retained harness errors (locked method replacement, static routing,
capture-directory shadowing, waiter-overlay race); those were harness defects,
not patched upstream behavior. Polling now waits for a real exposed pointer target.
Source files were never edited. Logs from failed probes remain external.

Reviewed expectations: **36 compact** assertions plus **21 full** assertions;
literal counts/joins/ties/errors accompany exact semantic hashes. Expected files
were authored/reviewed separately after raw execution. Tests never regenerate
or stage them. A hash-consistent changed null partner fails semantic checking.

Complete reproducibility directories and final hashes are recorded in root
`DEVELOPMENT.md`; content-addressed retrieval is in each full manifest artifact.
Routine small-fixture checks need neither R nor network. Strict full-fixture checks
require explicitly retrieved external bytes. No hosted archival service is
provisioned; parent must preserve/transfer the local store before removing it.

Independent T03 review subsequently reproduced the frozen semantic bytes with the
original harness, then hardened three tooling boundaries without changing recorded
evidence: compare complete full R state as well as the browser projection, reject
empty/no-comparison expectation sets, and reject staging with post-capture hook
drift. Current-tool captures and exact hashes are recorded in `DEVELOPMENT.md`.
Committed `harness/` remains the original execution snapshot; it is not rewritten
to imply the hardened comparer was used for the historical capture.

The full raw transport also retains empty-message `shiny.silent.error`/`validation`
responses for the unpopulated `microAnchor_out` table around initial load/reorder.
Their occurrence can vary between sessions; these are not JavaScript exceptions
or failed macro/micro captures. They remain in raw frames, not removed from them.

## Correction handoff (T05, not implemented here)

Use raw legacy evidence unchanged and implement canonical expectations separately:
half-open `end-start`, shared row scale, explicit cutoff option, block versus
regional membership, separate unmatched feature collections, all alternatives/ties,
per-source raw observations, independent outside bounds/membership, unknown
degenerate orientation and explicit invalid-reference/identity errors. This note
is a capture correction checklist, **not** the T05 conversion/correction ledger.

## Attribution and limits

Retained `LICENSE` is ShinySyn MIT, copyright **2021 obenno**, verbatim.
Retained readable JS includes its original Visual Cinnamon, D3/sankey, SynVisio,
Observable and other source-attribution comments. ShinySyn README requests citation:
Zhixia Xiao and Hon-Ming Lam, “ShinySyn: a Shiny/R application for the interactive
visualization and integration of macro- and micro-synteny data”, Bioinformatics
(2022), btac503, DOI `10.1093/bioinformatics/btac503`.

Compact inputs are self-authored SynVista/MIT. Full dataset redistribution terms,
historical JCVI producer version, verified assembly accessions remain **null**.
Full inputs/screenshots/raw biological capture stay external. Pipeline JCVI/LAST,
export/dot production views, canonical conversion, native Safari, GPU performance
and browser-platform acceptance remain outside T03. Local WebKit media dependency
gap is unchanged and irrelevant to this Chromium reference execution.
