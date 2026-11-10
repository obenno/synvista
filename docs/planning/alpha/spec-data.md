# S1 — Canonical dataset, validation, and core operations

Part of A0. Implements agreed Q1–Q57 semantics; record names and mechanics below are delegated draft choices, not existing APIs.

## Host and contract boundary

`packages/core` uses ECMAScript-only types and has no DOM, Node, Shiny, file/network I/O, or global mutable dataset store. Public biological records are JSON-compatible rows. Derived indexes, summaries, extents, geometry, and runtime handles are separate from canonical input.

Use Zod 4 declarations in `packages/core/src/schema/` as the structural source of truth: infer TypeScript types and generate JSON Schema Draft 2020-12 from them. Use strict objects without coercion, trimming, silent key stripping, or defaults that change canonical data. Cross-record rules live in one semantic validator over inferred types. Generated JSON Schema documents structural validation only; it cannot substitute for reference/membership checks. Fail generation on unrepresentable structural types. Zod's official docs establish inference and JSON Schema export, not execution of SynVista's proposed semantics. [D1, D2]

Initial `schemaVersion` is `0.1.0`, independent of package versions and dataset revisions. Exactly supported versions are accepted. Unknown versions fail before semantic interpretation. Future conversion is explicit.

## Common values

- IDs: nonempty strings, case-sensitive, preserved exactly. Display labels are optional strings and never identifiers. Do not concatenate scoped IDs with an unescaped delimiter; use tuple/nested-map keys.
- Coordinates: nonnegative safe integers; feature/block spans require `start < end`. Full sequence length, when known, is a positive safe integer. Reject nonfinite, fractional, negative, reversed, and zero-width spans.
- `SequenceRef = { assemblyId, sequenceId }`; `FeatureRef = { annotationSetId, featureId }`; `GroupRef = { sourceId, groupId }`.
- `Region = { sequence: SequenceRef, start, end }`. Bounds stay ascending for every orientation.
- Unknown nullable metadata uses `null`; omission means an optional field was not supplied. Required coverage/orientation fields must be explicit. Core does not infer provenance from display text.
- Canonical arrays retain supplied order. Read-only results use deterministic order defined below.

## Dataset envelope and row records

`SyntenyDataset` requires `schemaVersion`, `datasetId`, `revision`, `coordinateSystem: 'zero-based-half-open'`, `comparison`, and every collection below (empty arrays allowed). `comparison` has exactly `query` and `subject` roles; each role contains `assemblyId`, `annotationSetId`, and ordered `sequenceIds`.

| Collection         | Row fields and meaning                                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assemblies`       | `id`, optional `label`, `accession: string \| null`                                                                                                                                                                       |
| `sequences`        | `assemblyId`, `id`, optional `label`, `length: number \| null`                                                                                                                                                            |
| `annotationSets`   | `id`, `assemblyId`, optional `label`, `version: string \| null`                                                                                                                                                           |
| `features`         | `annotationSetId`, `id`, `sequence: SequenceRef`, `start`, `end`, `kind: string` (nonempty; conventional values include `gene`, `transcript`, `unknown`), `strand: 'forward' \| 'reverse' \| 'unknown'`, optional `label` |
| `anchorPairs`      | `id`, `query: FeatureRef`, `subject: FeatureRef`                                                                                                                                                                          |
| `observations`     | `id`, `pairId`, `sourceId`, `sourceGroup: GroupRef \| null`, `sourceRecord: string \| null`, `tags: string[]`, `scores: ObservationScore[]`                                                                               |
| `blocks`           | `id`, `query: Region`, `subject: Region`, `orientation: 'forward' \| 'reverse' \| 'unknown'`, `membershipCoverage: 'complete' \| 'partial' \| 'unavailable'`, `sourceIds: string[]`, `metrics: BlockMetric[]`             |
| `memberships`      | `blockId`, `pairId`, nonempty `observationIds: string[]`                                                                                                                                                                  |
| `sources`          | `id`, `kind: 'file' \| 'manual' \| 'synthetic'`, `label`, `uri: string \| null`, `sha256: string \| null`, `producer: { name: string \| null, version: string \| null }`                                                  |
| `sourceGroups`     | `sourceId`, `id`, `rawHeader: string \| null`, `ordinal: number \| null`                                                                                                                                                  |
| `sourceMappings`   | `id`, `sourceGroup: GroupRef`, nonempty `blockIds: string[]`, `basis: { kind: 'shared-pairs' \| 'explicit', observationIds: string[], description: string }`                                                              |
| `scoreDefinitions` | `id`, `name`, `description`, `units: string \| null`, `direction: 'higher' \| 'lower' \| 'unspecified'`                                                                                                                   |
| `provenance`       | Object with nonempty `sourceIds: string[]` and `transformations: Transformation[]`                                                                                                                                        |

`ObservationScore = { raw: string, definitionId: string | null, numericValue: number | null }`. A numeric value must be finite and cite a definition. Unknown/unparsed semantics remain raw with null interpretation. Core neither strips `L` nor ranks scores. `BlockMetric = { name, value: number, description, sourceIds }` is a finite explicitly named derived metric, not an observation score.

`Transformation = { name, version: string | null, inputSourceIds: string[], options: JSON object, description }`. The single JSON-value schema is reused for options. It is an explicitly designated extension area; arbitrary unknown top-level biological fields are errors. Manual/synthetic origins can use null URI/hash/producer details. Fixture manifests in S2 have stronger provenance requirements than generic in-memory datasets.

## Semantic invariants

1. Assembly, annotation-set, pair, observation, block, source, mapping, and score-definition IDs are unique within their corresponding collections. Sequence IDs are unique within an assembly; feature IDs within an annotation set; group IDs within a source. Membership `(blockId, pairId)` is unique, with unique observation citations.
2. Each annotation set belongs to an existing assembly. A role's annotation set belongs to its assembly. Sequence lists contain unique existing sequences in that assembly, in desired order. All features in a role's annotation set and all role-side block intervals reference sequences included in that role's list; display filtering is a separate option. Unused registry rows are allowed but still validated.
3. Feature sequence assembly matches its annotation set. Pair endpoints belong to the respective role's annotation set. Same assembly/set in both roles is valid; `(A,B)` and `(B,A)` remain distinct ordered pairs. Exact self-pairs are not silently removed.
4. Exactly one canonical pair record may represent a fully qualified ordered endpoint tuple. Multiple source observations, including repeated original rows, may refer to it. Every observation resolves its pair/source and optional group; group source agrees with observation source. Pair records with no observations remain valid, but cannot provide observation-backed membership on their own.
5. Every member resolves its block and pair; cited observations describe that pair. Endpoints reference the block's respective sequences but may be contained, partly overlapping, or outside its spans. Return these three relations per endpoint; boundary touching is outside. Do not change coordinates or membership.
6. If a cited observation has a source group, an explicit verified mapping must associate that group with the block. An observation without a group can support manually declared membership through its source. Cross-source group equality is never inferred. Mapping validation checks references and declared evidence consistency, not truth of upstream scientific claims.
7. `unavailable` coverage requires no declared memberships. `partial` permits any supplied subset, including zero. `complete` permits zero or more and states the producer supplied its complete membership account; core cannot verify undisclosed evidence. Blocks always have nonempty valid provenance source references.
8. Feature and block bounds cannot exceed a known sequence length. Full containment of block members is not required. Overlapping distinct features are valid, including same-strand overlaps. Unmatched features are retained. Missing references are errors, not missing matches.
9. All optional numeric values must be finite. A numeric observation score without a known definition is invalid. Source hashes, when present, are SHA-256 hex strings; hash correctness is an import/capture concern, not a file read by core.
10. Empty features/pairs/blocks are valid with the structural role/assembly/annotation/source envelope. No fabricated spans, partners, or score values. Unknown orientation/strand is valid; no one-best-hit projection or implicit block-size threshold.
11. Every source, score-definition, mapping-block, transformation-input, and provenance reference resolves; ID-reference arrays are unique within their field. Source-group ordinals, when supplied, are positive safe integers; physical record identifiers remain strings. A `shared-pairs` mapping cites observations on both source sides identifying the same pair(s); its description names the derivation rule. An `explicit` mapping may cite no observations when justified by other recorded provenance. Reject contradictory declared evidence; core does not independently re-run a producer's inference algorithm.

## Validation, ownership, and revisions

`validateDataset(unknown)` returns a discriminated result with either a detached deeply read-only canonical snapshot or structured diagnostics. Diagnostics contain `code`, `severity`, path segments, optional record reference, and message. Codes include `unsupported-schema`, `invalid-shape`, `duplicate-id`, `duplicate-pair`, `unresolved-reference`, `role-mismatch`, `invalid-interval`, `out-of-bounds`, `invalid-membership`, and `invalid-score`. Warnings about unknown metadata do not invalidate a valid dataset; conversion ambiguities belong to the converter report.

`prepareDataset(unknown)` validates once and returns an opaque read-only `PreparedDataset` containing the snapshot, revision reference, content fingerprint, and private indexes. Results must not permit mutation of internal arrays/maps. Caller mutation after preparation cannot change the prepared snapshot. Returned records may share immutable snapshot storage.

Fingerprint canonical content using deterministic JSON serialization: object keys sorted by UTF-16 code units, preserved array order, standard JSON number/string encoding, then SHA-256 over UTF-8 bytes. Serialize sorted keys explicitly; rebuilding an object and calling `JSON.stringify` alone can restore numeric-key enumeration order. JSON number equivalence treats negative zero as zero; no coordinate rounding is permitted. Use a portable implementation such as `@noble/hashes`'s SHA-256 submodule; do not add Node crypto, DOM globals, or WebCrypto to core. Pin the selected compatible dependency and verify byte-encoding/import behavior, including escaped lone surrogates. The fingerprint is internal conflict detection, not a schema revision or a producer authenticity claim. [D3]

Each chart keeps a local `(datasetId, revision) → fingerprint` registry for accepted snapshots during its lifetime; reject reuse with different content as `revision-conflict`. Retain digests rather than historical datasets, release them on disposal, and measure growth with revision count. Producers remain responsible for immutable revisions across processes; no global database is implied. Styling, sizing, selection, and explicit view filters do not alter a dataset revision.

## Core operation surface

These signatures express the draft API; implementation types are inferred from schema declarations where applicable:

```ts
validateDataset(input: unknown): Result<ReadonlyDataset>;
prepareDataset(input: unknown): Result<PreparedDataset>;
summarizeDataset(data: PreparedDataset): DatasetSummary;
lookupFeature(data: PreparedDataset, ref: FeatureRef): Result<ReadonlyFeature>;
selectBlock(data: PreparedDataset, blockId: string): Result<BlockSelection>;
selectRegions(data: PreparedDataset, request: RegionRequest): Result<RegionSelection>;
```

`Result<T>` carries `{ ok: true, value, diagnostics }` or `{ ok: false, diagnostics }`; expected invalid data is not an exception. Opaque runtime handles are not JSON schemas. Operation result records, options, and diagnostics use reusable structural schemas/inferred types.

### Summaries and extents

Report counts separately for features, distinct pairs, observations, blocks, and memberships; role counts stay distinct in self-comparisons and do not imply the dataset holds duplicate feature rows. Include orientation/coverage counts and per-role ordered sequence summaries.

For each role/sequence report:

- `length`: supplied full length or null.
- `observedExtent`: min/max over features in that role's annotation set, or null.
- `dataExtent`: min/max over those features and declared blocks on that side, or null.
- `displayDomain`: `[0,length)` when known; otherwise data extent; otherwise null.
- `extentBasis`: `full-length`, `data-extent`, or `unavailable`.

Compute extents from the complete prepared dataset, not the currently visible block subset; filtering must not silently rescale biological coordinates. Data extent can include out-of-span supporting features. Roles using different annotation sets can have different observed/data extents on the same assembly.

### Block selection

Return dataset/revision reference, block record, membership coverage, memberships in input order, distinct declared pairs, their endpoint features grouped by role, and only observations cited by those memberships. Pairs and observations retain their canonical array order; features use the role/sequence/start/end/ID order defined for region results below. Include per-member endpoint relations to bounds. Do not add regional matches. Other observations remain available in the snapshot for explicit queries; membership support is not all evidence for the pair.

### Region selection

`RegionRequest` contains one query `Region`, one subject `Region`, and independent `queryMode`/`subjectMode` (`contained` default, or `overlap`). Validate roles, positive spans, and known-length bounds; queries beyond unknown data extents are valid and may return no features. Do not clamp silently.

Contained: `region.start <= feature.start && feature.end <= region.end`. Overlap: `max(starts) < min(ends)`. Include all pairs whose two features pass their respective rules, regardless of source-block membership; include all observations of those pairs. Return separate role feature collections, preserving unmatched features without fake opposite-side rows.

Order features by role sequence order, start, end, then exact ID using code-unit comparison, not locale-sensitive collation. Pairs and observations follow their canonical array order after filtering. All results carry the dataset/revision reference and applied modes. Repeated calls with identical inputs are deterministic.

### Indexing expectations

Build feature/pair/block/observation lookup maps once during preparation. Use per-role/per-sequence interval indexes for containment/overlap; account for long overlapping intervals (a start-only binary search with an arbitrary cutoff is incorrect). Build pair adjacency and membership/evidence indexes. Test indexed results against a simple brute-force oracle over deterministic adversarial fixtures. Document measured preparation/query cost; no unverified complexity promise substitutes for behavior.

## Acceptance

- Positive tiny intervals at zero/large safe offsets; touching versus overlapping boundaries; known-length violations; empty/block-only data; same-strand overlap.
- Same IDs across assemblies/annotation sets, different-annotation self-comparisons, exact self-pairs, and swapped ordered pairs.
- Duplicate records/references and unresolved references fail without input mutation or silent deletion.
- Distinct observations with conflicting raw scores, one-to-many pairs/ties, unassigned pairs, shared block membership, unavailable/partial coverage, outside members, and ambiguous unmapped source groups remain represented according to the rules.
- Block/region results differ in the cross-block fixture; no implicit best-hit reduction. Snapshot mutation and revision-conflict tests pass.
- Generated shape schema matches source declarations; semantic-only rules have their own tests and documentation. Core imports and declarations work without browser or Node ambient globals.

Execution: T04 and T06; conversion evidence T05; layout T07. Sources checked November 10, 2026: D1 `https://zod.dev/basics`; D2 `https://zod.dev/json-schema`; D3 `https://github.com/paulmillr/noble-hashes`.
