# @synvista/mcp

Model Context Protocol (MCP) stdio server (`synvista-mcp`) and programmatic server factory (`createSynvistaMcpServer`) for bounded, read-safe comparative-genomics synteny inspection and pure-vector SVG rendering over SynVista canonical `0.1.0` datasets.

Built on exact-pinned `@modelcontextprotocol/sdk`, `zod`, `@synvista/core`, and `@synvista/mcscan`.

## CLI Usage (`synvista-mcp`)

After publication, run `npm install @synvista/mcp@0.1.0` and `npx --no-install synvista-mcp --version`. In a checkout, `npm run test:packed` tests the local archive.

`synvista-mcp` speaks MCP JSON-RPC exclusively over `StdioServerTransport` (`process.stdin` / `process.stdout`). All CLI diagnostics, `--help`, and `--version` output go to `process.stderr` so `process.stdout` never carries non-protocol bytes.

```bash
synvista-mcp --allow-root /path/to/datasets --output-dir /path/to/figures
```

### CLI Flags

| Flag                         | Default               | Description                                                                                                                                                        |
| ---------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--allow-root <dir>`         | `process.cwd()`       | Permitted root directory for file reads. Repeatable (`--allow-root dirA --allow-root dirB`).                                                                       |
| `--output-dir <dir>`         | disabled              | Explicit directory where disk writes (`outputPath` on `render_svg` / `convert_mcscan`) are permitted. Relative `outputPath` values resolve against `--output-dir`. |
| `--allow-write`              | `false`               | Permit disk writes inside `--allow-root` directories (in addition to `--output-dir` if set).                                                                       |
| `--max-cache-entries <n>`    | `16`                  | Maximum prepared datasets retained in the bounded LRU cache (`1..256`).                                                                                            |
| `--max-inline-svg-bytes <n>` | `524288` (512 KiB)    | Maximum UTF-8 byte length for inline `render_svg` output.                                                                                                          |
| `--max-read-bytes <n>`       | `134217728` (128 MiB) | Maximum UTF-8 file size accepted by read operations.                                                                                                               |
| `-h`, `--help`               | —                     | Print usage to `stderr` and exit `0`.                                                                                                                              |
| `-v`, `--version`            | —                     | Print version to `stderr` and exit `0`.                                                                                                                            |

## Programmatic API

```ts
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createSynvistaMcpServer } from "@synvista/mcp";

const { server, getCacheStats } = createSynvistaMcpServer({
  allowRoots: ["/path/to/data"],
  outputDir: "/path/to/out",
  maxCacheEntries: 16,
  maxInlineSvgBytes: 512 * 1024,
});

const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await server.connect(serverTransport);
```

## Hybrid Dataset Reference & Bounded LRU Cache

- `load_dataset` and `convert_mcscan` validate, prepare, and cache datasets in a bounded LRU cache keyed by input realpaths and SHA-256 hashes plus the converted dataset fingerprint for MCscan. Both return a `datasetRef`: `{ refId, datasetId, revision, fingerprint }`.
- Query and render tools accept **either** `datasetPath` (canonical `0.1.0` JSON, transparently cached by realpath + SHA-256) **or** `datasetRef` (either the `refId` string or the `{ refId, ... }` object).
- **Automatic invalidation:** Each `datasetRef` lookup rechecks the canonical file or all conversion inputs (both BED files, seed, and any sizes, lifted anchors, or mapping evidence). A changed or missing input invalidates the entry with `stale-dataset-ref`. Reload the canonical file via `datasetPath` or rerun `convert_mcscan` to get a fresh ref.

## Tools, Schemas, Pagination & Annotations

Every tool publishes explicit JSON `inputSchema`, `outputSchema`, and MCP `annotations` (`readOnlyHint`, `idempotentHint`, `destructiveHint` — `false` in read-only mode and `true` on write-capable tools when disk writes are enabled, `openWorldHint: false`), returning validated `structuredContent` alongside a concise text summary. All list and selection tools enforce bounded pagination (`limit` default `100`, max `1000`, `offset`, `totalCount`, `truncated`).

| Tool                  | Inputs                                                                                                                                                                                                                      | Behavior                                                                                                                                                                                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `load_dataset`        | `datasetPath`                                                                                                                                                                                                               | Validate, prepare, and cache canonical `0.1.0` JSON; returns `datasetRef`, `counts`, `cacheHit`, `diagnostics`.                                                                                                                                                    |
| `convert_mcscan`      | `datasetId`, `queryBedPath`, `subjectBedPath`, `seedAnchorsPath`, `queryAssemblyId`, `subjectAssemblyId`, optional lifted/chrom.sizes/`scoreDefinition`/`explicitMappings`/`outputPath`/`overwrite`                         | Convert MCscan inputs via `@synvista/mcscan`, validate & cache dataset, optionally write canonical JSON when writes are enabled.                                                                                                                                   |
| `validate_dataset`    | `datasetPath` or `datasetRef`                                                                                                                                                                                               | Validate canonical `0.1.0` dataset and report structured diagnostics (`valid: true/false`).                                                                                                                                                                        |
| `summarize_dataset`   | `datasetPath` or `datasetRef`, `limit`, `offset`                                                                                                                                                                            | Return counts, orientation/coverage totals, and bounded query/subject sequence summaries.                                                                                                                                                                          |
| `list_blocks`         | `datasetPath` or `datasetRef`, optional `orientation`/`membershipCoverage`/`querySequenceId`/`subjectSequenceId`, `limit`, `offset`                                                                                         | Return filtered, paginated synteny blocks.                                                                                                                                                                                                                         |
| `lookup_feature`      | `datasetPath` or `datasetRef`, `annotationSetId`, `featureId`                                                                                                                                                               | Look up a single annotation feature by qualified reference.                                                                                                                                                                                                        |
| `select_block`        | `datasetPath` or `datasetRef`, `blockId`, `summaryOnly`, `limit`, `offset`                                                                                                                                                  | Return block metadata, collection counts, and paginated memberships, pairs, observations, features, and endpoint relations.                                                                                                                                        |
| `select_regions`      | `datasetPath` or `datasetRef`, `query`, `subject`, `queryMode`, `subjectMode`, `summaryOnly`, `limit`, `offset`                                                                                                             | Return paired coordinate-region selection with bounded pagination.                                                                                                                                                                                                 |
| `reduce_one_best_hit` | `datasetPath` or `datasetRef`, `scoreDefinitionId`, optional `pairIds`/`sourceId`/`direction`/`missingScore`/`ties`/`includeDroppedPairIds`, `limit`, `offset`                                                              | Reduce anchor pairs to best hit per query feature with paginated pair IDs and counts.                                                                                                                                                                              |
| `render_svg`          | `datasetPath` or `datasetRef`, `view` (`parallel` \| `circular` \| `density` \| `micro` \| `dotplot`), `width`, `height`, optional `layoutOptions`/`svgOptions`/`maxVectorPoints`/`overflowPolicy`/`outputPath`/`overwrite` | Render headless pure-vector SVG (`<foreignObject>`-free) via `@synvista/core`, returning bounded inline SVG (`<= 512 KiB` default) or writing to a gated `outputPath` with an artifact receipt (`path`, `bytes`, `sha256`, `view`, `width`, `height`, `warnings`). |

## Security Model

- **Read containment:** Every file read resolves symlinks via `realpath` and verifies containment within at least one `--allow-root` directory before reading. Path traversal (`..`) and symlinks escaping `--allow-root` are rejected (`path-not-allowed`). Files are decoded with `TextDecoder("utf-8", { fatal: true })` and bounded by `--max-read-bytes`.
- **Gated writes:** Disk writes are disabled by default. Both tools advertise `readOnlyHint: true`; `convert_mcscan` rejects `outputPath` with `write-disabled`. Enabling `--output-dir <dir>` restricts writes strictly to that directory; enabling `--allow-write` permits writes inside `--allow-root`.
- **Symlink & overwrite protection:** Writes reject symbolic links (including dangling symlinks and symlinked parent directories escaping write roots) and refuse to overwrite existing files unless `overwrite: true` is explicitly passed.
- **Inline SVG cap:** When disk writes are disabled or `outputPath` is omitted, `render_svg` returns bounded inline pure-vector SVG with `artifact.path: null`. SVG exceeding `--max-inline-svg-bytes` fails with `svg-inline-limit-exceeded`. When writes are enabled and a path is supplied, write errors are reported directly.

## Scope & Limits

- Milestone 4 ships `StdioServerTransport` (`synvista-mcp`) and the programmatic `createSynvistaMcpServer()` factory; streamable HTTP transport and remote authentication/TLS remain deferred post-M4.
- `render_svg` emits pure-vector SVG via `@synvista/core`; headless PNG rasterization is out of scope in Milestone 4.
