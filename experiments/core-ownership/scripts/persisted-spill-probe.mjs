import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { openDatabase } from "../adapters/duckdb-node.mjs";

const root = process.argv[2] ?? "/data/tmp/opencode/synvista-persisted-spill",
  rows = Number(process.argv[3] ?? 20_000_000),
  memoryMB = Number(process.argv[4] ?? 300),
  memoryLimitBytes = memoryMB * 1024 * 1024,
  maxTempDirectoryBytes = 1024 * 1024 * 1024,
  extension = readFileSync(
    process.env.CO_PARQUET_EXTENSION ??
      new URL("../.local/extensions/wasm_eh.wasm", import.meta.url),
  );

if (!Number.isSafeInteger(rows) || rows < 1)
  throw new RangeError("Rows must be a positive integer");
if (!Number.isSafeInteger(memoryMB) || memoryMB < 1)
  throw new RangeError("Memory MiB must be a positive integer");

rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });

let db,
  spillDirectory = null,
  result = null,
  memory = null,
  error = null,
  cleanupError = null;
const started = performance.now();
try {
  db = await openDatabase({
    memoryBytes: memoryLimitBytes,
    maxTempDirectoryBytes,
    tempRoot: root,
  });
  spillDirectory = db.spill.directory;
  result = db
    .query(
      `SELECT count(*)::DOUBLE AS rows, first(i)::DOUBLE AS first_value, last(i)::DOUBLE AS last_value, min(i)::DOUBLE AS minimum, max(i)::DOUBLE AS maximum, sum(i::DOUBLE) AS checksum FROM (SELECT i FROM range(${rows}) t(i) ORDER BY i DESC) ordered`,
    )
    .then((table) => table.get(0)?.toJSON() ?? null);
  result = await result;
  const settings = Array.from(
    await db.query(
      "SELECT name, value FROM duckdb_settings() WHERE name IN ('memory_limit','max_temp_directory_size','temp_directory','preserve_insertion_order') ORDER BY name",
    ),
    (row) => row.toJSON(),
  );
  memory = await db.memory();
  memory.settings = settings;
} catch (caught) {
  error = String(caught);
}

const spill = memory?.spillIO ?? [],
  filesBeforeClose =
    spillDirectory && existsSync(spillDirectory)
      ? readdirSync(spillDirectory).map((name) => ({
          name,
          bytes: statSync(`${spillDirectory}/${name}`).size,
        }))
      : [];
try {
  await db?.close();
} catch (caught) {
  cleanupError = String(caught);
}
const filesAfterClose = readdirSync(root).map((name) => ({
    name,
    bytes: statSync(`${root}/${name}`).size,
  })),
  receipt = {
    engine: db?.version ?? null,
    extensionSha256: createHash("sha256").update(extension).digest("hex"),
    rows,
    memoryMB,
    maxTempDirectoryBytes,
    wallMs: performance.now() - started,
    result,
    error,
    memory: memory
      ? {
          wasmCommittedBytes: memory.wasmCommittedBytes,
          worker: memory.worker,
          settings: memory.settings,
        }
      : null,
    spill,
    filesBeforeClose,
    filesAfterClose,
    cleanupError,
  };
receipt.completedWithSpill =
  error === null &&
  result?.rows === rows &&
  result?.first_value === rows - 1 &&
  result?.last_value === 0 &&
  result?.minimum === 0 &&
  result?.maximum === rows - 1 &&
  result?.checksum === (rows * (rows - 1)) / 2 &&
  spill.some((entry) => entry.writeBytes > 0) &&
  spill.some((entry) => entry.readBytes > 0) &&
  filesAfterClose.length === 0 &&
  cleanupError === null;

console.log(JSON.stringify(receipt, null, 2));
process.exitCode = receipt.completedWithSpill ? 0 : 2;
