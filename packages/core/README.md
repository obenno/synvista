# @synvista/core

Host-neutral canonical data validation and preparation for SynVista, implementing T04 of [S1](https://github.com/obenno/synvista/issues/2).

## Canonical input

- `validateDataset(input: unknown)` returns `{ ok: true, value, diagnostics }` with detached, deeply read-only canonical rows, or `{ ok: false, diagnostics }`. Diagnostics identify the code, severity, field path, and collection/row where known.
- `prepareDataset(input: unknown)` uses the same validation pass and returns an opaque `PreparedDataset`. Its immutable `datasetId`, `revision`, and `fingerprint` identify the content; its snapshot and reference indexes are private. T06 adds operations over this handle. No process-wide revision registry is used.
- `SyntenyDataset` and its row types describe the input; `ReadonlyDataset` describes the owned snapshot. The supported `schemaVersion` is `0.1.0`. Dataset revisions are supplied by the producer.

Pass plain JSON data: ordinary dense arrays and plain objects (including null-prototype objects) with own enumerable data properties. Omit absent optional fields; explicit `undefined` is invalid. Validation preserves strings, array order, and nested JSON option keys. It rejects unexpected fields, nonfinite numbers, accessors, cycles, and non-JSON values rather than normalizing them. Core adds no benchmark-specific depth or row caps; available host memory still applies.

The fingerprint is SHA-256 over the canonical UTF-8 JSON of the snapshot, with object keys sorted by UTF-16 code units, array order preserved, lone surrogates escaped, and negative zero encoded as zero. It detects content changes; it does not authenticate the producer.

## Structural versus semantic validation

The package exports structural Draft 2020-12 documents at `@synvista/core/schemas/{dataset,dataset-reference,diagnostic,validation-result}.schema.json`. A shape check alone cannot establish valid references, namespace uniqueness, interval ordering, or consistency of declared membership, mappings, and scores. Use `validateDataset` or `prepareDataset` for the full S1 rules.

Zod 4 declarations under `src/schema/` are the authoring source. The generator derives the plain TypeScript row types and JSON Schema from them. The separate authoring typecheck proves the generated public row types agree with `z.infer`; its declaration libraries do not enter the production graph. The package ships neither authoring sources nor public raw Zod objects. This lets the source and installed declarations compile with ES2022 only, `types: []`, and `skipLibCheck: false`. Runtime uses the generated schema and does not require Zod, Node, DOM, or WebCrypto globals.

Maintainers: after changing declarations, run `npm run schema:generate` explicitly and review the generated diff. `npm run schema:check` detects drift and rejects constructs that cannot be faithfully projected. Run `npm run build` before `npm run test:packed-core` to check a fresh installed tarball. See the [storage decision](../../docs/adr/0006-select-row-optimized-core-storage-for-v1.md) and [validation fixtures](tests/README.md) in the repository.
