import { parentPort } from "node:worker_threads";
import { createRequire } from "node:module";
import { constants, existsSync, fstatSync, openSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  createDuckDB,
  ConsoleLogger,
  LogLevel,
  NODE_RUNTIME,
  DuckDBDataProtocol,
  DuckDBAccessMode,
  FileFlags,
} from "@duckdb/duckdb-wasm/blocking";
const require = createRequire(import.meta.url);
// DuckDB's Node binding returns CJS Arrow instances; serialize with that same module identity.
const { tableToIPC, Table } = require("apache-arrow");
let db, conn;
let tempDirectory = "";
const streams = new Map();
const fileIO = new Map();
// The Wasm ABI accepts false when directory enumeration is unavailable. The
// pinned Node runtime instead calls failWith("Not Implemented"), poisoning
// external operators and reset/cleanup after they touch temporary storage.
NODE_RUNTIME.listDirectoryEntries = () => false;
// DuckDB-Wasm 1.32.0's Node bridge predates the complete file-flag support
// needed to create a writable database. In particular it returns "missing"
// for every NULL_IF_NOT_EXISTS probe, even after the database file exists.
// Preserve that behavior only for genuinely absent files; all other opens use
// the requested read/write/create flags instead of unconditionally creating.
NODE_RUNTIME.openFile = (mod, fileId, flags) => {
  NODE_RUNTIME._fileInfoCache.delete(fileId);
  const info = NODE_RUNTIME.resolveFileInfo(mod, fileId);
  if (info?.dataProtocol !== DuckDBDataProtocol.NODE_FS)
    throw new Error("Unsupported data protocol");
  const path = info.dataUrl;
  if (flags & FileFlags.FILE_FLAGS_NULL_IF_EXISTS && existsSync(path)) return 0;
  let openFlags = 0;
  if (flags & FileFlags.FILE_FLAGS_WRITE) openFlags |= constants.O_RDWR;
  else openFlags |= constants.O_RDONLY;
  if (flags & FileFlags.FILE_FLAGS_FILE_CREATE) openFlags |= constants.O_CREAT;
  if (flags & FileFlags.FILE_FLAGS_FILE_CREATE_NEW)
    openFlags |= constants.O_CREAT | constants.O_TRUNC;
  if (flags & FileFlags.FILE_FLAGS_EXCLUSIVE_CREATE)
    openFlags |= constants.O_CREAT | constants.O_EXCL;
  if (flags & FileFlags.FILE_FLAGS_APPEND) openFlags |= constants.O_APPEND;
  try {
    const fd = openSync(path, openFlags, 0o600),
      fileSize = fstatSync(fd).size,
      result = mod._malloc(2 * 8);
    NODE_RUNTIME._filesById.set(fileId, fd);
    mod.HEAPF64[(result >> 3) + 0] = fileSize;
    mod.HEAPF64[(result >> 3) + 1] = 0;
    return result;
  } catch (error) {
    if (error?.code === "ENOENT" && flags & FileFlags.FILE_FLAGS_NULL_IF_NOT_EXISTS) return 0;
    throw error;
  }
};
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
    if (method === "streamNext") {
      const stream = streams.get(id),
        next = stream ? await stream.next() : { done: true };
      if (!stream || next.done) {
        streams.delete(id);
        parentPort.postMessage({ id, streamDone: true });
      } else
        parentPort.postMessage({
          id,
          batch: tableToIPC(new Table(next.value.schema, [next.value]), "stream"),
        });
      return;
    }
    if (method === "open") {
      const options = args[0] ?? {},
        memoryBytes = options.memoryBytes ?? 300 * 1024 * 1024,
        configuredTempDirectory = options.tempDirectory ?? "",
        maxTempDirectoryBytes = options.maxTempDirectoryBytes ?? 1024 * 1024 * 1024;
      if (!Number.isSafeInteger(memoryBytes) || memoryBytes < 1)
        throw new RangeError("Invalid DuckDB memory budget");
      if (!Number.isSafeInteger(maxTempDirectoryBytes) || maxTempDirectoryBytes < 1)
        throw new RangeError("Invalid DuckDB temporary-storage budget");
      tempDirectory = configuredTempDirectory;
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
      db.open({
        maximumThreads: 1,
        ...(options.databasePath
          ? { path: options.databasePath, accessMode: DuckDBAccessMode.READ_WRITE }
          : {}),
      });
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
          `LOAD parquet; SET threads=1; SET memory_limit='${memoryBytes}B'; SET temp_directory='${String(tempDirectory).replaceAll("'", "''")}'; SET max_temp_directory_size='${maxTempDirectoryBytes}B'; SET preserve_insertion_order=false; SET autoload_known_extensions=false;`,
        );
      } finally {
        delete globalThis.XMLHttpRequest;
      }
      value = db.getVersion();
    } else if (method === "query") value = tableToIPC(conn.query(args[0]), "stream");
    else if (method === "stream") {
      streams.set(id, (await conn.send(args[0], true))[Symbol.iterator]());
      const next = await streams.get(id).next();
      if (next.done) {
        streams.delete(id);
        parentPort.postMessage({ id, streamDone: true });
      } else
        parentPort.postMessage({
          id,
          batch: tableToIPC(new Table(next.value.schema, [next.value]), "stream"),
        });
      return;
    } else if (method === "insert")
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
        spillIO: [...fileIO.values()].filter(
          ({ path }) => tempDirectory && path.startsWith(tempDirectory),
        ),
      };
    else if (method === "close") {
      conn.close();
      db.reset();
      db.dropFiles();
    } else throw new Error("Unknown database action");
    parentPort.postMessage({ id, value });
  } catch (e) {
    streams.delete(id);
    parentPort.postMessage({ id, error: String(e) });
  }
});
