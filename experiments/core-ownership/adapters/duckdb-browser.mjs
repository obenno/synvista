import { AsyncDuckDB, ConsoleLogger, LogLevel, DuckDBDataProtocol } from "@duckdb/duckdb-wasm";

// Browser EH variant: one worker, one compute thread, locally served extension.
export async function openDatabase() {
  const root = new URL("/node_modules/@duckdb/duckdb-wasm/dist/", location.href);
  const worker = new Worker(new URL("duckdb-browser-eh.worker.js", root));
  const db = new AsyncDuckDB(new ConsoleLogger(LogLevel.ERROR), worker);
  let dead = false;
  const bounded = async (operation) => {
    if (dead) throw new Error("Database closed");
    let timer;
    try {
      return await Promise.race([
        operation(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            dead = true;
            worker.terminate();
            reject(new Error("DuckDB command watchdog (30000ms)"));
          }, 30000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  const registered = new Set();
  try {
    await bounded(() => db.instantiate(new URL("duckdb-eh.wasm", root).href));
    await bounded(() => db.open({ maximumThreads: 1 }));
    const conn = await bounded(() => db.connect());
    await bounded(() =>
      conn.query(
        `SET threads=1; SET memory_limit='512MB'; SET temp_directory=''; SET custom_extension_repository='${new URL("/extensions", location.href).href}'; LOAD parquet; SET autoload_known_extensions=false;`,
      ),
    );
    return {
      query: (sql) => bounded(() => conn.query(sql)),
      insert: (table, name, create = true) =>
        bounded(() => conn.insertArrowTable(table, { name, create })),
      registerHandle: async (name, handle) => {
        await bounded(() =>
          db.registerFileHandle(name, handle, DuckDBDataProtocol.BROWSER_FSACCESS, true),
        );
        registered.add(name);
        await bounded(() => db.collectFileStatistics(name, true));
      },
      statistics: (name) => bounded(() => db.exportFileStatistics(name)),
      file: (name) => bounded(() => db.copyFileToBuffer(name)),
      register: (name, bytes) => bounded(() => db.registerFileBuffer(name, new Uint8Array(bytes))),
      drop: async (name) => {
        await bounded(() => db.dropFile(name));
        registered.delete(name);
      },
      version: await bounded(() => db.getVersion()),
      close: async () => {
        if (dead) return;
        try {
          await bounded(() => conn.close());
          for (const name of registered) await bounded(() => db.dropFile(name));
          await bounded(() => db.terminate());
        } finally {
          dead = true;
          worker.terminate();
        }
      },
    };
  } catch (e) {
    dead = true;
    worker.terminate();
    throw e;
  }
}
