# @axonflux/synvista-mcscan

Host-neutral MCscan BED, `.anchors`, `.lifted.anchors`, and `.chrom.sizes`/`.fai` parsers with canonical `0.1.0` synteny dataset derivation for [SynVista](https://obenno.github.io/synvista/), paired with a separate Node file-loader subpath (`@axonflux/synvista-mcscan/node`).

[Documentation](https://obenno.github.io/synvista/) · [Input Formats](https://obenno.github.io/synvista/v0.2.2/schema-reference.html#mcscan-input-formats) · [API Reference](https://obenno.github.io/synvista/v0.2.2/reference.html) · [GitHub](https://github.com/obenno/synvista)

## Installation

```sh
npm install @axonflux/synvista-mcscan
```

Requires Node.js `>=22.12.0` for the `@axonflux/synvista-mcscan/node` subpath. The main `@axonflux/synvista-mcscan` entrypoint is host-neutral ES2022 (`types: []`, `skipLibCheck: false`, zero Node or DOM globals).

## Main Entry (`@axonflux/synvista-mcscan`)

- `parseBed(text, options?)` — parses 4–6 column tab-separated BED (`chr, start, end, id[, score, strand]`), enforcing 0-based half-open `[start, end)` safe-integer intervals, preserving `#`-prefixed sequence and feature IDs, and reporting structured diagnostics on duplicate IDs or malformed rows.
- `parseAnchors(text, options?)` — parses 3-column tab-separated MCscan `.anchors` / `.lifted.anchors` files. Only single-column `###` lines open a new source group; `#`-prefixed feature IDs in 3-column rows are preserved verbatim. Rows appearing before `###` emit structured errors.
- `parseChromSizes(text, options?)` — parses `.chrom.sizes` (2-column) or `.fai` (5-column) TSV using the first two tab-separated columns (sequence ID and positive safe-integer full length).
- `convertMcscan(input)` — derives a canonical `0.1.0` `SyntenyDataset` validated by `@axonflux/synvista-core`'s `validateDataset()` and `prepareDataset()`:
  - Exact `BigInt` centered rank-covariance block orientation (`forward`, `reverse`, `unknown` on `< 2` pairs, zero query variance, or zero covariance).
  - Unanimous exclusive `shared-pairs` lifted-group mapping (never ordinal zipping), plus optional `explicitMappings` (with optional `mappingEvidence`).
  - `minimumContainedFeaturesPerSide` defaulting to `0` (filtering only blocks, memberships, and mappings while preserving all features, anchor pairs, and observations).
  - Never infers full sequence lengths from BED feature maxima; enforces supplied `.chrom.sizes`/`.fai` or `fullLengths` bounds.
  - Anchor scores stay opaque by default (`definitionId: null`, `numericValue: null`, trailing `"L"` recorded in `tags: ["L"]`, `scoreDefinitions: []`). Pass an explicit `scoreDefinition` (`id`, `direction`, optional metadata) to opt into finite numeric score parsing usable by `@axonflux/synvista-core`'s `reduceOneBestHit()` and `layoutDotplot({ colorBy: "score" })`, emitting warning diagnostics for unparseable tokens.

## Node File Loader (`@axonflux/synvista-mcscan/node`)

Provides disk loading helpers with fatal UTF-8 decoding (`TextDecoder("utf-8", { fatal: true })`), optional `allowRoots` realpath containment, optional `rejectSymlinks` and `maxBytes` guards, and structured `io-error` diagnostics:

- `readUtf8File(filePath, options?)`
- `loadBedFile(filePath, options?)`
- `loadAnchorsFile(filePath, options?)`
- `loadChromSizesFile(filePath, options?)`
- `loadMcscanFiles(input)`

## Usage Examples

### Host-neutral text conversion (`@axonflux/synvista-mcscan`)

```ts
import { prepareDataset } from "@axonflux/synvista-core";
import { convertMcscan } from "@axonflux/synvista-mcscan";

const result = convertMcscan({
  datasetId: "my-comparison",
  query: {
    bed: { text: queryBedText, label: "query.bed" },
    assemblyId: "asm-q",
    chromSizes: { text: querySizesText, label: "query.chrom.sizes" },
  },
  subject: {
    bed: { text: subjectBedText, label: "subject.bed" },
    assemblyId: "asm-s",
  },
  seed: { text: seedAnchorsText, label: "seed.anchors" },
  lifted: [{ text: liftedAnchorsText, label: "lifted.anchors" }],
});

if (result.ok) {
  const prepared = prepareDataset(result.dataset);
}
```

### Node file loading (`@axonflux/synvista-mcscan/node`)

```ts
import { loadMcscanFiles } from "@axonflux/synvista-mcscan/node";

const result = await loadMcscanFiles({
  datasetId: "my-comparison",
  query: {
    bedPath: "data/query.bed",
    assemblyId: "asm-q",
    chromSizesPath: "data/query.chrom.sizes",
  },
  subject: { bedPath: "data/subject.bed", assemblyId: "asm-s" },
  seedPath: "data/seed.anchors",
  liftedPaths: ["data/lifted.anchors"],
  allowRoots: ["data"],
  rejectSymlinks: true,
});
```

## Scope & Limits

- Supports 4–6 column BED, `.anchors`, `.lifted.anchors`, and `.chrom.sizes`/`.fai` inputs targeting canonical schema `0.1.0`.
- Additional genomics formats (`.simple`, `.anchors.new`, GFF3/GTF, BLAST/LAST), sequence-alignment orchestration, and schema `0.2.0` subfeature hierarchies are out of scope.

## License

MIT License — see [LICENSE](https://github.com/obenno/synvista/blob/main/LICENSE).
