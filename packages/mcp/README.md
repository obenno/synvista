# @axonflux/synvista-mcp

Model Context Protocol (MCP) stdio server (`synvista-mcp`) and programmatic server factory (`createSynvistaMcpServer`) for bounded, read-safe comparative-genomics synteny inspection, pure-vector SVG rendering, self-contained offline interactive HTML generation, and inline MCP Apps (`SEP-1865`) interactive chart rendering over [SynVista](https://obenno.github.io/synvista/) canonical `0.1.0` datasets.

[Documentation](https://obenno.github.io/synvista/) · [MCP Guide](https://obenno.github.io/synvista/v0.2.1/mcp.html) · [MCP Reference](https://obenno.github.io/synvista/v0.2.1/mcp-reference.html) · [GitHub](https://github.com/obenno/synvista)

Built on `@modelcontextprotocol/sdk`, `zod`, `@axonflux/synvista-core`, and `@axonflux/synvista-mcscan`, plus a build-time-copied `@axonflux/synvista-browser/bundle` asset for offline HTML and MCP Apps (zero `pixi.js` npm dependencies). Requires Node.js `>=22.12.0`.

## Installation & CLI Usage (`synvista-mcp`)

```sh
npm install -g @axonflux/synvista-mcp
synvista-mcp --version
synvista-mcp --allow-root /path/to/datasets --output-dir /path/to/figures
```

`synvista-mcp` speaks MCP JSON-RPC exclusively over `StdioServerTransport` (`process.stdin` / `process.stdout`). All CLI diagnostics, `--help`, and `--version` output go to `process.stderr` so `process.stdout` never carries non-protocol bytes.

### Host Configuration Example

```json
{
  "mcpServers": {
    "synvista": {
      "command": "synvista-mcp",
      "args": [
        "--allow-root",
        "/absolute/path/to/datasets",
        "--output-dir",
        "/absolute/path/to/figures"
      ]
    }
  }
}
```

### CLI Flags

| Flag                          | Default               | Description                                                                                                                                                                         |
| ----------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--allow-root <dir>`          | `process.cwd()`       | Permitted root directory for file reads. Repeatable (`--allow-root dirA --allow-root dirB`).                                                                                        |
| `--output-dir <dir>`          | disabled              | Explicit directory where disk writes (`outputPath` on `render_svg`, `render_html`, or `convert_mcscan`) are permitted. Relative `outputPath` values resolve against `--output-dir`. |
| `--allow-write`               | `false`               | Permit disk writes inside `--allow-root` directories (in addition to `--output-dir` if set).                                                                                        |
| `--max-cache-entries <n>`     | `16`                  | Maximum prepared datasets retained in the bounded LRU cache (`1..256`).                                                                                                             |
| `--max-inline-svg-bytes <n>`  | `524288` (512 KiB)    | Maximum UTF-8 byte length for inline `render_svg` output.                                                                                                                           |
| `--max-read-bytes <n>`        | `134217728` (128 MiB) | Maximum UTF-8 file size accepted by read operations.                                                                                                                                |
| `--max-app-dataset-bytes <n>` | `33554432` (32 MiB)   | Maximum UTF-8 JSON byte length served to the MCP App viewer iframe by `fetch_app_dataset`.                                                                                          |
| `-h`, `--help`                | —                     | Print usage to `stderr` and exit `0`.                                                                                                                                               |
| `-v`, `--version`             | —                     | Print version to `stderr` and exit `0`.                                                                                                                                             |

## Programmatic API

```ts
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createSynvistaMcpServer } from "@axonflux/synvista-mcp";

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

| Tool                  | Inputs                                                                                                                                                                                                                                               | Behavior                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `load_dataset`        | `datasetPath`                                                                                                                                                                                                                                        | Validate, prepare, and cache canonical `0.1.0` JSON; returns `datasetRef`, `counts`, `cacheHit`, `diagnostics`.                                                                                                                                                                                                                                                                                        |
| `convert_mcscan`      | `datasetId`, `queryBedPath`, `subjectBedPath`, `seedAnchorsPath`, `queryAssemblyId`, `subjectAssemblyId`, optional lifted/chrom.sizes/`scoreDefinition`/`explicitMappings`/`outputPath`/`overwrite`                                                  | Convert MCscan inputs via `@axonflux/synvista-mcscan`, validate & cache dataset, optionally write canonical JSON when writes are enabled.                                                                                                                                                                                                                                                              |
| `validate_dataset`    | `datasetPath` or `datasetRef`                                                                                                                                                                                                                        | Validate canonical `0.1.0` dataset and report structured diagnostics (`valid: true/false`).                                                                                                                                                                                                                                                                                                            |
| `summarize_dataset`   | `datasetPath` or `datasetRef`, `limit`, `offset`                                                                                                                                                                                                     | Return counts, orientation/coverage totals, and bounded query/subject sequence summaries.                                                                                                                                                                                                                                                                                                              |
| `list_blocks`         | `datasetPath` or `datasetRef`, optional `orientation`/`membershipCoverage`/`querySequenceId`/`subjectSequenceId`, `limit`, `offset`                                                                                                                  | Return filtered, paginated synteny blocks.                                                                                                                                                                                                                                                                                                                                                             |
| `lookup_feature`      | `datasetPath` or `datasetRef`, `annotationSetId`, `featureId`                                                                                                                                                                                        | Look up a single annotation feature by qualified reference.                                                                                                                                                                                                                                                                                                                                            |
| `select_block`        | `datasetPath` or `datasetRef`, `blockId`, `summaryOnly`, `limit`, `offset`                                                                                                                                                                           | Return block metadata, collection counts, and paginated memberships, pairs, observations, features, and endpoint relations.                                                                                                                                                                                                                                                                            |
| `select_regions`      | `datasetPath` or `datasetRef`, `query`, `subject`, `queryMode`, `subjectMode`, `summaryOnly`, `limit`, `offset`                                                                                                                                      | Return paired coordinate-region selection with bounded pagination.                                                                                                                                                                                                                                                                                                                                     |
| `reduce_one_best_hit` | `datasetPath` or `datasetRef`, `scoreDefinitionId`, optional `pairIds`/`sourceId`/`direction`/`missingScore`/`ties`/`includeDroppedPairIds`, `limit`, `offset`                                                                                       | Reduce anchor pairs to best hit per query feature with paginated pair IDs and counts.                                                                                                                                                                                                                                                                                                                  |
| `render_svg`          | `datasetPath` or `datasetRef`, `view` (`parallel` \| `circular` \| `density` \| `micro` \| `dotplot`), `width`, `height`, optional `layoutOptions`/`svgOptions`/`maxVectorPoints`/`overflowPolicy`/`outputPath`/`overwrite`                          | Render headless pure-vector SVG (`<foreignObject>`-free) via `@axonflux/synvista-core`, returning bounded inline SVG (`<= 512 KiB` default) or writing to a gated `outputPath` with an artifact receipt (`path`, `bytes`, `sha256`, `view`, `width`, `height`, `warnings`).                                                                                                                            |
| `render_html`         | `datasetPath` or `datasetRef`, `view` (`parallel` \| `circular` \| `density` \| `micro` \| `dotplot` \| `linked`), required `outputPath`, optional `width`, `height`, `title`, `description`, `backend` (`auto` \| `canvas`), `options`, `overwrite` | Render a self-contained offline interactive HTML file (with built-in Save SVG / Save PNG controls and `linked` 3-panel support) to `outputPath` (file-only; requires `--output-dir` or `--allow-write`, returns `write-disabled` when writes are off so bundled JS never floods LLM context). Also attaches `_meta.ui.resourceUri` so MCP-Apps hosts render the chart inline alongside the saved file. |
| `show_plot`           | `datasetPath` or `datasetRef`, `view` (`parallel` \| `circular` \| `density` \| `micro` \| `dotplot` \| `linked`), optional `width`, `height`, `title`, `description`, `backend` (`auto` \| `canvas`), `options`                                     | Read-only inline interactive chart tool for MCP-Apps (`SEP-1865`) hosts (`_meta.ui.resourceUri: "ui://synvista/viewer.html"`). Works in default read-only mode (no `--output-dir` required), returns only a compact viewer descriptor (`< 2 KiB`) to the LLM, and gracefully directs non-UI clients to `render_html` or `render_svg`.                                                                  |
| `fetch_app_dataset`   | `datasetRef`                                                                                                                                                                                                                                         | App-only (`_meta.ui.visibility: ["app"]`) tool invoked by the `ui://synvista/viewer.html` iframe over the host bridge to load the cached dataset without entering LLM context. Re-verifies source file SHA-256 hashes and enforces `--max-app-dataset-bytes`.                                                                                                                                          |

## MCP Apps Inline Viewer (`ui://synvista/viewer.html`)

- **Resource:** `synvista-mcp` registers the static MCP Apps resource `ui://synvista/viewer.html` (`mimeType: "text/html;profile=mcp-app"`, empty `_meta.ui.csp: {}` for strictly offline execution) embedding the same Shiny-free `synvista-browser.js` IIFE used by `render_html` plus a dependency-free `SEP-1865` (`2026-01-26`) `postMessage` JSON-RPC 2.0 bridge.
- **Zero LLM context flood:** `show_plot` and `render_html` return only compact viewer metadata (`datasetRef`, `view`, dimensions, options) to the model; the sandboxed iframe fetches the cached dataset directly via `fetch_app_dataset` (`visibility: ["app"]`).
- **Bi-directional context sync:** Clicking a macro block, brushing density, selecting/focusing a micro feature, or zooming a dotplot sends debounced `ui/update-model-context` notifications back to the host so the agent sees the user's current visual selection.
- **Lifecycle:** Emits deduplicated `ui/notifications/size-changed` updates via `ResizeObserver`, applies `ui/notifications/host-context-changed` (theme/safe-area padding while preserving white plot paper), and disposes active WebGL/Canvas charts on `ui/resource-teardown`.

## Security Model

- **Read containment:** Every file read resolves symlinks via `realpath` and verifies containment within at least one `--allow-root` directory before reading. Path traversal (`..`) and symlinks escaping `--allow-root` are rejected (`path-not-allowed`). Files are decoded with `TextDecoder("utf-8", { fatal: true })` and bounded by `--max-read-bytes`.
- **Gated writes:** Disk writes are disabled by default. Write-capable tools (`convert_mcscan`, `render_svg`, `render_html`) advertise `readOnlyHint: true` when writes are disabled; `convert_mcscan` (with `outputPath`) and `render_html` return `write-disabled`. Enabling `--output-dir <dir>` restricts writes strictly to that directory; enabling `--allow-write` permits writes inside `--allow-root`.
- **Symlink & overwrite protection:** Writes reject symbolic links (including dangling symlinks and symlinked parent directories escaping write roots) and refuse to overwrite existing files unless `overwrite: true` is explicitly passed.
- **Inline SVG cap:** When disk writes are disabled or `outputPath` is omitted, `render_svg` returns bounded inline pure-vector SVG with `artifact.path: null`. SVG exceeding `--max-inline-svg-bytes` fails with `svg-inline-limit-exceeded`. When writes are enabled and a path is supplied, write errors are reported directly.

## Scope & License

- Ships `StdioServerTransport` (`synvista-mcp`) and the programmatic `createSynvistaMcpServer()` factory; Streamable HTTP transport and remote authentication/TLS are currently out of scope.
- `render_svg` emits pure-vector SVG via `@axonflux/synvista-core` and `render_html`/`show_plot` provide interactive browser views with client-side SVG and 2× PNG export; headless PNG rasterization is out of scope.

MIT License — see [LICENSE](https://github.com/obenno/synvista/blob/main/LICENSE).
