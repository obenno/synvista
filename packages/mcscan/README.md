# @synvista/mcscan

Host-neutral MCscan BED, `.anchors`, `.lifted.anchors`, and `.chrom.sizes`/`.fai` parsers and canonical `0.1.0` synteny dataset derivation for SynVista, paired with a separate Node file-loader subpath (`@synvista/mcscan/node`).

## Main entry (`@synvista/mcscan`)

Compiles strictly under `ES2022` with `types: []` and `skipLibCheck: false` (zero Node or DOM globals).

- `parseBed(text, options?)` — parses 4–6 column tab-separated BED (`chr, start, end, id[, score, strand]`), enforcing 0-based half-open `[start, end)` safe-integer intervals, preserving `#`-prefixed sequence and feature IDs, and reporting structured diagnostics on duplicate IDs or malformed rows.
- `parseAnchors(text, options?)` — parses 3-column tab-separated MCscan `.anchors` / `.lifted.anchors` files. Only single-column `###` lines open a new source group; `#`-prefixed feature IDs in 3-column rows are preserved verbatim. Rows appearing before `###` emit structured errors.
- `parseChromSizes(text, options?)` — parses `.chrom.sizes` (2-column) or `.fai` (5-column) TSV using the first two tab-separated columns (sequence ID and positive safe-integer full length).
- `convertMcscan(input)` — derives a canonical `0.1.0` `SyntenyDataset` validated by `@synvista/core`'s `validateDataset()` and `prepareDataset()`:
  - Exact `BigInt` centered rank-covariance block orientation (`forward`, `reverse`, `unknown` on `< 2` pairs, zero query variance, or zero covariance).
  - Unanimous exclusive `shared-pairs` lifted-group mapping (never ordinal zipping), plus optional `explicitMappings` (with optional `mappingEvidence`).
  - `minimumContainedFeaturesPerSide` defaulting to `0` (filtering only blocks, memberships, and mappings while preserving all features, anchor pairs, and observations).
  - Never infers full sequence lengths from BED feature maxima; enforces supplied `.chrom.sizes`/`.fai` or `fullLengths` bounds.
  - Anchor scores stay opaque by default (`definitionId: null`, `numericValue: null`, trailing `"L"` recorded in `tags: ["L"]`, `scoreDefinitions: []`). Pass an explicit `scoreDefinition` (`id`, `direction`, optional metadata) to opt into finite numeric score parsing usable by `@synvista/core`'s `reduceOneBestHit()` and `layoutDotplot({ colorBy: "score" })`, emitting warning diagnostics for unparseable tokens.

## Node file loader (`@synvista/mcscan/node`)

Provides disk loading helpers with fatal UTF-8 decoding (`TextDecoder("utf-8", { fatal: true })`), optional `allowRoots` realpath containment, optional `rejectSymlinks` and `maxBytes` guards, and structured `io-error` diagnostics:

- `readUtf8File(filePath, options?)`
- `loadBedFile(filePath, options?)`
- `loadAnchorsFile(filePath, options?)`
- `loadChromSizesFile(filePath, options?)`
- `loadMcscanFiles(input)`
