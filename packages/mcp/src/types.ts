import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export const SERVER_NAME = "synvista-mcp";
export const SERVER_VERSION = "0.1.0";

export const DEFAULT_PAGINATION_LIMIT = 100;
export const MAX_PAGINATION_LIMIT = 1000;
export const DEFAULT_MAX_CACHE_ENTRIES = 16;
export const MAX_CACHE_ENTRIES_LIMIT = 256;
export const DEFAULT_MAX_INLINE_SVG_BYTES = 512 * 1024;
export const DEFAULT_MAX_READ_BYTES = 128 * 1024 * 1024;
export const DEFAULT_MAX_APP_DATASET_BYTES = 32 * 1024 * 1024;

export interface DatasetRef {
  readonly refId: string;
  readonly datasetId: string;
  readonly revision: string;
  readonly fingerprint: string;
}

export interface PaginationMetadata {
  readonly limit: number;
  readonly offset: number;
  readonly totalCount: number;
  readonly truncated: boolean;
}

export interface WrittenFileReceipt {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface CacheStats {
  readonly size: number;
  readonly maxEntries: number;
  readonly hits: number;
  readonly misses: number;
  readonly invalidations: number;
  readonly evictions: number;
}

export interface SynvistaMcpServerOptions {
  /** Permitted root directories for file reads (default: `[process.cwd()]`). */
  readonly allowRoots?: readonly string[];
  /** Explicit directory where disk writes (`outputPath`) are permitted. */
  readonly outputDir?: string;
  /** Allow disk writes inside `allowRoots` (default: `false`). */
  readonly allowWrite?: boolean;
  /** Maximum number of prepared datasets kept in the bounded LRU cache (default: `16`). */
  readonly maxCacheEntries?: number;
  /** Maximum UTF-8 byte length for inline SVG responses (default: `524288` = 512 KiB). */
  readonly maxInlineSvgBytes?: number;
  /** Maximum file read size in bytes (default: `134217728` = 128 MiB). */
  readonly maxReadBytes?: number;
  /** Maximum UTF-8 JSON byte length served to an MCP App viewer via fetch_app_dataset (default: `33554432` = 32 MiB). */
  readonly maxAppDatasetBytes?: number;
  /** Override reported MCP server name (default: `"synvista-mcp"`). */
  readonly name?: string;
  /** Override reported MCP server version (defaults to SERVER_VERSION). */
  readonly version?: string;
}

export interface SynvistaMcpServerHandle {
  readonly server: McpServer;
  readonly getCacheStats: () => CacheStats;
}

export interface ParsedCliArgs {
  readonly help: boolean;
  readonly version: boolean;
  readonly options: SynvistaMcpServerOptions;
}
