import { AsyncDuckDB, ConsoleLogger, LogLevel } from "@duckdb/duckdb-wasm";

// Browser EH variant: one worker, one compute thread. Extension bytes served locally.
export async function openDatabase() {
  const root = new URL("/node_modules/@duckdb/duckdb-wasm/dist/", location.href);
  const worker = new Worker(new URL("duckdb-browser-eh.worker.js", root));
  const db = new AsyncDuckDB(new ConsoleLogger(LogLevel.ERROR), worker);
  try {
    await db.instantiate(new URL("duckdb-eh.wasm", root).href);
    await db.open({ maximumThreads: 1 });
    const conn = await db.connect();
    await conn.query(
      `SET threads=1; SET memory_limit='512MB'; SET temp_directory=''; SET custom_extension_repository='${new URL("/extensions", location.href).href}'; LOAD parquet; SET autoload_known_extensions=false;`,
    );
    return {
      query: (sql) => conn.query(sql),
      insert: (table, name) => conn.insertArrowTable(table, { name }),
      file: (name) => db.copyFileToBuffer(name),
      register: (name, bytes) => db.registerFileBuffer(name, new Uint8Array(bytes)),
      drop: (name) => db.dropFile(name),
      version: await db.getVersion(),
      close: async () => {
        await conn.close();
        await db.terminate();
        worker.terminate();
      },
    };
  } catch (e) {
    await db.terminate();
    worker.terminate();
    throw e;
  }
}
