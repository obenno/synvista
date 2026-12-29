# @axonflux/synvista-cli

Zero-parser-dependency Node (`>=22.12.0`) command-line interface (`synvista`) for converting MCscan outputs, validating and querying canonical `0.1.0` synteny datasets, and rendering pure-vector SVG or self-contained offline interactive HTML figures for [SynVista](https://obenno.github.io/synvista/).

[Documentation](https://obenno.github.io/synvista/) · [CLI Reference](https://obenno.github.io/synvista/v0.2.2/cli-reference.html) · [Quick Starts](https://obenno.github.io/synvista/v0.2.2/quick-starts.html) · [GitHub](https://github.com/obenno/synvista)

Built on `@axonflux/synvista-core`, `@axonflux/synvista-mcscan`, and Node built-ins (`node:util` `parseArgs`, `node:fs/promises`, `node:crypto`), plus a build-time-copied `@axonflux/synvista-browser/bundle` asset for `--format html` (zero `pixi.js` npm dependencies).

## Installation & Quick Start

```sh
npm install -g @axonflux/synvista-cli
synvista --version

# Copy all 6 bundled synthetic example datasets into the current directory
synvista example copy .

# Convert MCscan BED + anchors -> canonical JSON -> pure vector SVG
synvista convert \
  --query-bed mcscan-query.bed \
  --subject-bed mcscan-subject.bed \
  --seed mcscan-seed.anchors \
  | synvista render parallel - --out macro.svg

# Render a self-contained offline 3-panel interactive HTML explorer
synvista render linked linked-inversion.json --format html --out explorer.html
```

All dataset-consuming commands accept either a file path (`<file>` or `--input <file>`) or `-` to read UTF-8 JSON from `stdin`, enabling composable shell and HPC pipelines:

```sh
synvista convert \
  --query-bed query.bed \
  --subject-bed subject.bed \
  --seed seed.anchors \
  --lifted lifted.anchors \
  --query-chrom-sizes query.chrom.sizes \
  --subject-chrom-sizes subject.fai \
  | synvista validate - \
  | synvista render parallel - --width 1200 --height 640 --out macro.svg
```

## Subcommands

### `synvista convert`

Convert MCscan BED + seed `.anchors` (+ optional `.lifted.anchors`, `.chrom.sizes`/`.fai`, and opt-in score definition) into canonical `0.1.0` JSON.

Use `-` for one BED, seed, lifted, or sequence sizes path to read UTF-8 from stdin, for example `synvista convert --query-bed query.bed --subject-bed subject.bed --seed - < seed.anchors`. The dataset records a manual source labeled `stdin` with a content hash and no file URI. Multiple `-` inputs are a usage error.

- Required: `--query-bed <path>`, `--subject-bed <path>`, `--seed <path>`
- Optional:
  - `--lifted <path>` (repeatable)
  - `--query-chrom-sizes <path>`, `--subject-chrom-sizes <path>`
  - `--dataset-id <id>`, `--revision <rev>`
  - `--query-assembly <id>`, `--subject-assembly <id>`
  - `--query-annotation-set <id>`, `--subject-annotation-set <id>`
  - `--query-feature-kind <kind>`, `--subject-feature-kind <kind>`
  - `--min-contained <n>` (default `0`)
  - `--score-definition <id>`, `--score-direction <higher|lower|unspecified>`, `--score-name <name>`, `--score-description <text>`, `--score-units <units>` (anchor scores stay opaque unless `--score-definition` is explicitly provided)
  - `-o, --out <file>`, `--pretty`

Without `--out`, writes canonical `0.1.0` JSON to `stdout`. With `--out`, writes canonical JSON to `<file>` and prints a SHA-256 JSON receipt to `stdout`.

### `synvista validate <file|->`

Strictly validate canonical `0.1.0` JSON via `@axonflux/synvista-core`'s `validateDataset()`.

- `--pass-through`: emit raw canonical `0.1.0` JSON instead of the `ValidationResult` envelope
- `--summary-only`: omit `value` from the `ValidationResult` envelope
- `-o, --out <file>`, `--pretty`

### `synvista summarize <file|->`

Emit `summarizeDataset()` counts/extents and dataset metadata (`datasetId`, `revision`, `schemaVersion`, `fingerprint`, `coordinateSystem`, `comparison`, `scoreDefinitions`, `sourceCount`).

### `synvista blocks <file|->`

List synteny blocks (`listBlocks()`) with optional filters and pagination:

- `--orientation <forward|reverse|unknown>`
- `--query-seq <id>`, `--subject-seq <id>`
- `--offset <n>` (default `0`), `--limit <n>`
- `-o, --out <file>`, `--pretty`

### `synvista lookup <file|->`

Look up a qualified annotation feature (`lookupFeature()`):

- `--feature <id>` (or `--feature-id <id>`)
- `--annotation-set <id>` (or `--annotation-set-id <id>`) OR `--side <query|subject>`
- `-o, --out <file>`, `--pretty`

### `synvista select block <file|->`

Inspect declared block memberships, pairs, observations, features, and relations (`selectBlock()`):

- `--block <id>` (or `--block-id <id>`)
- `--limit <n>`, `--summary-only`
- `-o, --out <file>`, `--pretty`

### `synvista select regions <file|->`

Select features, anchor pairs, and observations within explicit 0-based half-open `[start, end)` intervals (`selectRegions()`):

- `--query-seq <id>`, `--query-start <n>`, `--query-end <n>` (optional `--query-assembly <id>`)
- `--subject-seq <id>`, `--subject-start <n>`, `--subject-end <n>` (optional `--subject-assembly <id>`)
- `--query-mode <contained|overlap>`, `--subject-mode <contained|overlap>`
- `--limit <n>`, `--summary-only`
- `-o, --out <file>`, `--pretty`

### `synvista reduce <file|->`

Run one-best-hit reduction (`reduceOneBestHit()`):

- `--score-definition <id>` (required)
- `--direction <higher-is-better|lower-is-better>`
- `--source <id>`
- `--missing-score <rank-last|exclude>`
- `--ties <canonical-first|keep-all-ties>`
- `--pair-id <id>` (repeatable)
- `-o, --out <file>`, `--pretty`

### `synvista render <parallel|circular|density|micro|dotplot|linked> <file|->`

Render standalone pure-vector SVG (`--format svg`, default for the five single views; zero `<foreignObject>`) or self-contained offline interactive HTML (`--format html`, default for `linked`; embeds `@axonflux/synvista-browser/bundle` and an XSS-safe JSON payload with built-in **Save SVG** / **Save PNG** controls).

- Without `--out`: emits raw SVG or HTML directly to `stdout`.
- With `--out <file>`: writes SVG or HTML to `<file>` and prints a JSON artifact receipt (`ok`, `format`, `path`, `bytes`, `sha256`, `view`, `width`, `height`, `warnings`) to `stdout`.
- Common flags: `--format <svg|html>`, `--backend <auto|canvas>` (HTML only, default `auto`), `--no-controls` (HTML only), `--show-summary` (HTML only), `--width <n>`, `--height <n>`, `--title <text>`, `--description <text>`, `--background <color|transparent|none>`, `--no-labels`, `-o, --out <file>`, `--pretty`.
- `parallel`: `--opacity`, `--gap`, `--track-height`, `--horizontal-padding`, `--vertical-padding`, `--visible-block <id>`, `--selected-block <id>` (HTML includes a Parallel/Circular toggle).
- `circular`: `--allocation <shared-scale|half-circle>`, `--ring-thickness`, `--padding`, `--start-angle`, `--opacity`, `--visible-block <id>`, `--query-seq <id>`, `--subject-seq <id>`, `--selected-block <id>`, `--no-ticks`, `--no-tick-labels`.
- `density`: `--side <query|subject>`, `--assembly <id>`, `--sequence <id>`, `--start <n>`, `--end <n>`, `--region-mode <contained|overlap>`, `--metric <feature-count|anchor-count>`, `--mode` / `--style <heatmap|bars>`, `--binning <auto|fixed-count|fixed-size>`, `--bin-count <n>`, `--bin-size <n>`, `--brush-start <n>`, `--brush-end <n>`, `--no-ticks`, `--no-tick-labels`.
- `micro`: `--query-seq`, `--query-start`, `--query-end` (optional `--query-assembly`, `--subject-seq`, `--subject-start`, `--subject-end`, `--subject-assembly`) OR `--block <id>` (HTML derives the first query sequence domain if omitted); `--region-mode`, `--scale-mode <independent|shared>`, `--glyph <arrow|rect>`, `--opacity`, `--pair-id <id>`, `--score-definition` (+ `--direction`, `--source`, `--missing-score`, `--ties`), `--no-ticks`, `--no-tick-labels`.
- `dotplot`: `--max-vector-points <n>`, `--overflow-policy <error|truncate|allow>`, `--color-by <uniform|orientation|score>`, `--score-definition <id>`, `--one-best-hit` (+ `--direction`, `--missing-score`, `--ties`), `--source <id>`, `--tag <tag>`, `--in-block-only`, `--block <id>`, `--query-seq <id>`, `--subject-seq <id>`, `--point-radius <n>`, `--opacity <n>`, `--no-gridlines`.
- `linked` (`--format html` only; rejects `--format svg` with exit `2`): 3-panel synchronized Macrosynteny + Density + Microsynteny report supporting `--selected-block <id>`, `--side <query|subject>`, `--metric <feature-count|anchor-count>`, `--mode` / `--style <heatmap|bars>`, `--binning <auto|fixed-count|fixed-size>`, `--bin-count <n>`, `--bin-size <n>`.

### `synvista example <list|path|copy>`

Inspect or materialize the six bundled example datasets shipped in `@axonflux/synvista-core/examples/`:

- `synvista example list [--pretty]`: list all bundled examples (`mixed-orientations.json`, `declared-vs-contained.json`, `linked-inversion.json`, `mcscan-query.bed`, `mcscan-subject.bed`, `mcscan-seed.anchors`) with byte sizes and resolved paths.
- `synvista example path <name>`: print the absolute path of one bundled example to `stdout`.
- `synvista example copy [dir] [--file <name>] [--force] [--pretty]`: copy all bundled examples (or repeatable `--file <name>` targets) into `[dir]` (default `.`), refusing to overwrite existing files unless `--force` is set.

## Output & Exit-Code Contract

- **`0`**: Success.
- **`1`**: Validation or domain operation failure (e.g., invalid canonical `0.1.0` dataset, MCscan parse/unresolved-endpoint error, unknown feature/block, dotplot `maxVectorPoints` overflow with `overflowPolicy: "error"`, suspended layout).
- **`2`**: CLI usage or I/O error (e.g., unknown command/flag, missing required option, invalid option value, unreadable/missing file, invalid UTF-8 or JSON syntax, unwritable `--out` path).

On exit `1` or `2`, `stdout` remains empty and `stderr` receives a structured JSON error envelope:

```json
{
  "ok": false,
  "command": "validate",
  "exitCode": 1,
  "error": { "code": "validation-failed", "message": "..." },
  "diagnostics": []
}
```

## Programmatic API

`@axonflux/synvista-cli` also exports `runCli(argv, options?)`, `CLI_VERSION`, exit code constants (`EXIT_OK`, `EXIT_DOMAIN_ERROR`, `EXIT_USAGE_OR_IO_ERROR`), and receipt/envelope TypeScript types from its main entrypoint (`dist/index.js` + `dist/index.d.ts`).

## Scope & License

- `synvista render` emits pure-vector SVG (`--format svg`) via `@axonflux/synvista-core` or self-contained offline interactive HTML (`--format html`) embedding `@axonflux/synvista-browser/bundle` (with client-side SVG and 2× PNG download buttons); headless PNG rasterization is out of scope.
- `synvista convert` supports BED 4–6, `.anchors`, `.lifted.anchors`, and `.chrom.sizes`/`.fai` via `@axonflux/synvista-mcscan` targeting canonical schema `0.1.0`.

MIT License — see [LICENSE](https://github.com/obenno/synvista/blob/main/LICENSE).
