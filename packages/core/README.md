# @synvista/core

Host-neutral canonical data validation, preparation, and indexed operations for SynVista ([S1](https://github.com/obenno/synvista/issues/2)).

## Canonical input

- `validateDataset(input: unknown): ValidationResult` returns `{ ok: true, value, diagnostics }` with detached, deeply read-only canonical rows, or `{ ok: false, diagnostics }`. Diagnostics identify the code, severity, field path, and collection/row where known.
- `prepareDataset(input: unknown)` uses the same validation pass and returns an opaque `PreparedDataset`. Its immutable `datasetId`, `revision`, and `fingerprint` identify the content; the snapshot and indexes are private. There is no process-wide revision registry.
- `SyntenyDataset` and its row types describe the input; `ReadonlyDataset` describes the owned snapshot. The supported `schemaVersion` is `0.1.0`. Dataset revisions are supplied by the producer.

Pass plain JSON data: ordinary dense arrays and plain objects with own enumerable data properties, including null-prototype objects and ordinary data from another realm. Omit absent optional fields; explicit `undefined` is invalid. Validation preserves strings, array order, and nested JSON option keys. It rejects unexpected fields, custom classes, nonfinite numbers, accessors, cycles, and non-JSON values rather than normalizing them. Core adds no benchmark-specific depth or row caps; available host memory still applies.

The fingerprint is SHA-256 over the canonical UTF-8 JSON of the snapshot, with object keys sorted by UTF-16 code units, array order preserved, lone surrogates escaped, and negative zero encoded as zero. It detects content changes; it does not authenticate the producer.

## Operations on a prepared dataset

- `summarizeDataset(handle)` returns an immutable `DatasetSummary` directly. Dataset counts count canonical rows once; per-role sequence counts stay separate even in a self-comparison. Summaries preserve each role's sequence order. A known full length determines the display domain `[0, length)`. Otherwise, it is the data extent (the smallest span covering features and declared blocks on that side), or `null` if no extent is available. The observed extent only includes features.
- `lookupFeature(handle, { annotationSetId, featureId })` resolves the qualified ID exactly and returns the owned feature row.
- `selectBlock(handle, blockId)` returns the block, declared coverage, memberships and their endpoint relations in membership order. Only declared pairs and cited observations are included. Relations are `contained`, `overlapping`, or `outside`; touching edges are outside.
- `selectRegions(handle, { query, subject, queryMode?, subjectMode? })` uses independent modes, defaulting to `contained`. In `overlap` mode only a positive-width intersection qualifies. Both pair endpoints must qualify; unmatched features stay in their role's array, and every observation of a selected pair is included. A request may extend beyond data extent when full length is unknown.

Both selections return the dataset/revision reference and complete, deeply read-only results. Feature arrays use role sequence order, then start, end and exact ID (UTF-16 code-unit order). Pairs and observations retain their global canonical input order. Lookup and selection report invalid or unresolved arguments through `Result` diagnostics. A forged handle is invalid: `summarizeDataset` throws `TypeError` for this programmer error, since it has no result envelope.

## Structural versus semantic validation

The package exports Draft 2020-12 documents under `@synvista/core/schemas/`: `dataset`, `dataset-reference`, `diagnostic`, `validation-result`, `annotation-feature`, `feature-ref`, `dataset-summary`, `block-id`, `block-selection`, `region-request`, and `region-selection` (each with suffix `.schema.json`). These describe DTO shapes, not runtime handles. A shape check alone cannot establish valid references, namespace uniqueness, interval ordering, or consistency of declared membership, mappings, and scores. Use `validateDataset` or `prepareDataset` for the full dataset rules.

Shared-pairs mappings name a derivation rule and cite the same pairs across distinct sources. Each target needs either a cited pair on the block's respective sequences or an explicit link to a cited group from the other source. The evidence need not be within block bounds or part of declared membership. An explicit mapping without cited observations must describe its provenance. Ungrouped observations may corroborate an explicit mapping; a conflicting group from the mapped source is invalid.

Zod 4 declarations under `src/schema/` are the authoring source. The generator derives the plain TypeScript row types and JSON Schema from them. The separate authoring typecheck checks those types against Zod input/output inference with JSON omission semantics; its declaration libraries do not enter the production graph. The package ships neither authoring sources nor public raw Zod objects. This lets the source and installed declarations compile with ES2022 only, `types: []`, and `skipLibCheck: false`. Runtime uses the generated schema and does not require Zod, Node, DOM, or WebCrypto globals.

Maintainers: after changing declarations, run `npm run schema:generate` explicitly and review the generated diff. `npm run schema:check` checks the exact schema inventory, detects drift, and rejects constructs that cannot be faithfully projected. Run `npm run build` before `npm run test:packed-core` to check a fresh installed tarball. See the [storage decision](../../docs/adr/0006-select-row-optimized-core-storage-for-v1.md), [fixture matrix](tests/README.md), and [local operation timings](../../docs/research/core-operations-timing.md) in the repository.
