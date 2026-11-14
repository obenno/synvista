import { parentPort } from "node:worker_threads";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  createDuckDB,
  ConsoleLogger,
  LogLevel,
  NODE_RUNTIME,
  DuckDBDataProtocol,
} from "@duckdb/duckdb-wasm/blocking";
const require = createRequire(import.meta.url);
// DuckDB's Node binding returns CJS Arrow instances; serialize with that same module identity.
const { tableToIPC } = require("apache-arrow");
let db, conn;
const fileIO = new Map();
// Count actual upstream NODE_RUNTIME calls; retain metadata only, never bytes.
for (const method of ["readFile", "writeFile"]) {
  const original = NODE_RUNTIME[method];
  NODE_RUNTIME[method] = (...args) => {
    const info = NODE_RUNTIME.resolveFileInfo(args[0], args[1]);
    const result = original(...args);
    if (info?.dataProtocol === DuckDBDataProtocol.NODE_FS) {
      const path = info.dataUrl,
        entry = fileIO.get(path) ?? {
          path,
          protocol: "NODE_FS",
          readCalls: 0,
          readBytes: 0,
          maxReadBytes: 0,
          writeCalls: 0,
          writeBytes: 0,
          maxWriteBytes: 0,
        };
      const kind = method === "readFile" ? "read" : "write";
      entry[kind + "Calls"]++;
      entry[kind + "Bytes"] += result;
      const max = kind === "read" ? "maxReadBytes" : "maxWriteBytes";
      entry[max] = Math.max(entry[max], result);
      fileIO.set(path, entry);
    }
    return result;
  };
}
parentPort.on("message", async ({ id, method, args }) => {
  try {
    let value = null;
    if (method === "open") {
      const bytes = readFileSync(
        process.env.CO_PARQUET_EXTENSION ??
          new URL("../.local/extensions/wasm_eh.wasm", import.meta.url),
      );
      if (
        createHash("sha256").update(bytes).digest("hex") !==
        "22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55"
      )
        throw new Error("Parquet extension hash mismatch");
      const bundle = { mainModule: require.resolve("@duckdb/duckdb-wasm/dist/duckdb-eh.wasm") };
      db = await createDuckDB(
        { mvp: bundle, eh: bundle },
        new ConsoleLogger(LogLevel.ERROR),
        NODE_RUNTIME,
      );
      await db.instantiate();
      db.open({ maximumThreads: 1 });
      conn = db.connect();
      // Limited byte-delivery shim for exactly one pinned extension. Worker-local, removed after LOAD.
      globalThis.XMLHttpRequest = class {
        open(method, url) {
          if (
            method !== "GET" ||
            url !== "https://extensions.duckdb.org/v1.4.3/wasm_eh/parquet.duckdb_extension.wasm"
          )
            throw new Error("Unexpected extension request");
        }
        setRequestHeader() {}
        send() {
          this.status = 200;
          this.response = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        }
      };
      try {
        conn.query(
          "LOAD parquet; SET threads=1; SET memory_limit='512MB'; SET temp_directory=''; SET autoload_known_extensions=false;",
        );
      } finally {
        delete globalThis.XMLHttpRequest;
      }
      value = db.getVersion();
    } else if (method === "query") value = tableToIPC(conn.query(args[0]), "stream");
    else if (method === "insert")
      conn.insertArrowFromIPCStream(args[0], { name: args[1], create: args[2] });
    else if (method === "registerPath")
      db.registerFileURL(args[0], args[1], DuckDBDataProtocol.NODE_FS, true);
    else if (method === "flush") db.flushFiles();
    else if (method === "file") value = db.copyFileToBuffer(args[0]).slice();
    else if (method === "register") db.registerFileBuffer(args[0], args[1]);
    else if (method === "drop") db.dropFile(args[0]);
    else if (method === "memory")
      value = {
        wasmCommittedBytes: db.mod.HEAPU8.buffer.byteLength,
        worker: process.memoryUsage(),
        nativeLiveAllocation: null,
        fileIO: [...fileIO.values()],
      };
    else if (method === "close") {
      conn.close();
      db.reset();
      db.dropFiles();
    } else throw new Error("Unknown database action");
    parentPort.postMessage({ id, value });
  } catch (e) {
    parentPort.postMessage({ id, error: String(e) });
  }
});
