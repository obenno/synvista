import { parseArgs } from "node:util";
import {
  DEFAULT_MAX_APP_DATASET_BYTES,
  DEFAULT_MAX_CACHE_ENTRIES,
  DEFAULT_MAX_INLINE_SVG_BYTES,
  DEFAULT_MAX_READ_BYTES,
  MAX_CACHE_ENTRIES_LIMIT,
  SERVER_NAME,
  SERVER_VERSION,
  type ParsedCliArgs,
  type SynvistaMcpServerOptions,
} from "./types.js";

function parsePositiveInt(flag: string, raw: string, max?: number): number {
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${flag} must be a positive integer, received "${raw}".`);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${flag} must be a positive safe integer, received "${raw}".`);
  }
  if (max !== undefined && value > max) {
    throw new Error(`${flag} must be <= ${max}, received ${value}.`);
  }
  return value;
}

export function formatCliHelp(): string {
  return `${SERVER_NAME} ${SERVER_VERSION} — SynVista Model Context Protocol (MCP) stdio server

Usage:
  synvista-mcp [options]

Options:
  --allow-root <dir>            Permitted directory root for file reads (repeatable; default: cwd)
  --output-dir <dir>            Explicit directory where disk writes (outputPath) are permitted
  --allow-write                 Permit disk writes inside --allow-root directories (default: false)
  --max-cache-entries <n>       Bounded LRU dataset cache size (default: ${DEFAULT_MAX_CACHE_ENTRIES}, max: ${MAX_CACHE_ENTRIES_LIMIT})
  --max-inline-svg-bytes <n>    Max UTF-8 bytes for inline render_svg output (default: ${DEFAULT_MAX_INLINE_SVG_BYTES})
  --max-read-bytes <n>          Max UTF-8 bytes for a single file read (default: ${DEFAULT_MAX_READ_BYTES})
  --max-app-dataset-bytes <n>   Max UTF-8 JSON bytes served to MCP App viewer (default: ${DEFAULT_MAX_APP_DATASET_BYTES})
  -h, --help                    Show this help message and exit
  -v, --version                 Show version and exit
`;
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  const parsed = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      "allow-root": { type: "string", multiple: true },
      "output-dir": { type: "string" },
      "allow-write": { type: "boolean", default: false },
      "max-cache-entries": { type: "string" },
      "max-inline-svg-bytes": { type: "string" },
      "max-read-bytes": { type: "string" },
      "max-app-dataset-bytes": { type: "string" },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });

  const allowRoots = parsed.values["allow-root"];
  const outputDir = parsed.values["output-dir"];
  const allowWrite = parsed.values["allow-write"] === true;
  const maxCacheRaw = parsed.values["max-cache-entries"];
  const maxInlineRaw = parsed.values["max-inline-svg-bytes"];
  const maxReadRaw = parsed.values["max-read-bytes"];
  const maxAppDatasetRaw = parsed.values["max-app-dataset-bytes"];

  const options: SynvistaMcpServerOptions = {
    ...(allowRoots !== undefined && allowRoots.length > 0 ? { allowRoots } : {}),
    ...(outputDir !== undefined ? { outputDir } : {}),
    ...(allowWrite ? { allowWrite: true } : {}),
    ...(maxCacheRaw !== undefined
      ? {
          maxCacheEntries: parsePositiveInt(
            "--max-cache-entries",
            maxCacheRaw,
            MAX_CACHE_ENTRIES_LIMIT,
          ),
        }
      : {}),
    ...(maxInlineRaw !== undefined
      ? { maxInlineSvgBytes: parsePositiveInt("--max-inline-svg-bytes", maxInlineRaw) }
      : {}),
    ...(maxReadRaw !== undefined
      ? { maxReadBytes: parsePositiveInt("--max-read-bytes", maxReadRaw) }
      : {}),
    ...(maxAppDatasetRaw !== undefined
      ? {
          maxAppDatasetBytes: parsePositiveInt("--max-app-dataset-bytes", maxAppDatasetRaw),
        }
      : {}),
  };

  return {
    help: parsed.values.help === true,
    version: parsed.values.version === true,
    options,
  };
}
