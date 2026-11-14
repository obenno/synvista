import { join } from "node:path";
import * as core from "../dist/index.js";
import { prepareStoredDataset, validatePrepareOptions } from "../dist/core.js";
import { success, failure } from "../dist/ownership.js";
import { admitDataset } from "../consumers/benchmark-input.mjs";
import {
  canonicalTableBatches,
  assertTableMapping,
  arrowStore,
  createArrowCandidate,
} from "./arrow.mjs";
import { createParquetCandidate } from "./parquet.mjs";
import { openDatabase } from "./duckdb-node.mjs";
import { arrow, ipcWriter, ipcCodec, inspectIPC, ownDecodedBatch } from "./arrow-ipc.mjs";
import {
  directory,
  remove,
  fileWriter,
  withReader,
  identity,
  manifest,
  admitFiles,
  borrow,
  arrowHandle,
  storageInventory,
} from "./files-node.mjs";
import { decode } from "./encoding.mjs";

const quote = (s) => `'${s.replaceAll("'", "''")}'`;
const invalid = () => failure("invalid-prepared", "Handle is not a live prepared dataset.");
const invalidSelection = () => failure("invalid-selection", "Selection is unknown or disposed.");
// Optional nested timing callback. The harness reports these as detail within P,
// never adds their elapsed times to the enclosing API processing total.
function stages(options) {
  const notify = (event) => {
    try {
      options.onStage?.(event);
    } catch {
      /* Observers cannot interrupt resource cleanup. */
    }
  };
  return async (name, operation) => {
    const start = performance.now();
    notify({ type: "start", name });
    try {
      const result = await operation();
      notify({
        type: "complete",
        name,
        wallSeconds: (performance.now() - start) / 1000,
      });
      return result;
    } catch (e) {
      notify({ type: "error", name, wallSeconds: (performance.now() - start) / 1000 });
      throw e;
    }
  };
}
const checked = (input, options = {}) => {
  admitDataset(input);
  const opts = validatePrepareOptions(options);
  if (!opts.ok) return opts;
  if (Object.keys(opts.value).length)
    return failure("invalid-options", "File storage has one fixed configuration.");
  return core.validateDataset(input, "dense");
};

export function createArrowFileCandidate(options = {}) {
  const stage = stages(options),
    prepared = new WeakMap(),
    selections = new WeakMap();
  const known = new WeakSet(),
    knownSelections = new WeakSet();
  async function write(data, destination) {
    const dir = directory(options.tempRoot, destination),
      files = [];
    let output;
    try {
      let current, writer, path;
      const flush = () => {
        if (!current) return;
        writer.close();
        output.close();
        output = null;
        files.push({
          name: current.name,
          rows: current.rows,
          collection: current.collection,
          auxiliary: current.auxiliary,
          ...identity(path),
        });
      };
      for (const batch of canonicalTableBatches(data, arrow)) {
        if (current?.name !== batch.name) {
          flush();
          current = batch;
          path = join(dir, `${current.name}.arrow`);
          output = fileWriter(path);
          writer = ipcWriter(output.write);
        }
        writer.write(batch.table);
      }
      flush();
      admitFiles(manifest("arrow", files), "arrow");
      return { dir, files };
    } catch (e) {
      try {
        output?.close();
      } finally {
        remove(dir);
      }
      throw e;
    }
  }
  async function read(owned) {
    const tables = new Map(),
      verification = [];
    try {
      await stage("file-reopen-read-decode", async () => {
        for (const f of owned.files) {
          verification.push({ name: f.name, ...withReader(f.path, inspectIPC) });
          const h = await arrowHandle(f.path);
          let reader;
          const batches = [];
          try {
            reader = await arrow.RecordBatchReader.from(h);
            await reader.open({ autoDestroy: false });
            for (let i = 0; i < reader.numRecordBatches; i++)
              batches.push(ownDecodedBatch(await reader.readRecordBatch(i)));
            const table = new arrow.Table(reader.schema, batches);
            if (table.numRows !== f.rows) throw new Error("Persisted row count mismatch");
            tables.set(f.name, { ...f, table });
          } finally {
            if (reader) await reader.cancel();
            else await h.close();
          }
        }
      });
      const store = arrowStore(tables, "21.2.0");
      const storage = storageInventory("arrow", owned.files, {
        codec: ipcCodec,
        writer: "apache-arrow 21.2.0 + pinned uncompressed-length correction",
        reader: "apache-arrow 21.2.0",
        verification,
        batchRows: 2048,
        decodedWorkingSet:
          "all Arrow vectors and shared JS indexes; zero canonical rows/cache after preparation",
      });
      // The stored-dataset seam validates/detaches the complete snapshot before
      // invoking this factory. Validate projections there, avoiding a redundant
      // validated canonical clone alongside the original and decoded snapshot.
      const p = prepareStoredDataset(
        store.snapshot(),
        (data) => {
          for (const b of canonicalTableBatches(data, arrow)) {
            if (b.rows !== tables.get(b.name).table.numRows)
              throw new Error(`Persisted mapping mismatch: ${b.name} row count`);
            assertTableMapping(
              b.name,
              b.table,
              tables.get(b.name).table.slice(b.offset, b.offset + b.table.numRows),
            );
          }
          return store;
        },
        { construction: "dense" },
      );
      if (!p.ok)
        throw new Error(`Invalid persisted canonical payload: ${JSON.stringify(p.diagnostics)}`);
      const state = { pins: 1, dir: owned.dir, storage };
      prepared.set(p.value, state);
      known.add(p.value);
      return p;
    } catch (e) {
      remove(owned.dir);
      throw e;
    }
  }
  async function release(s) {
    if (--s.pins === 0 && s.dir) await stage("file-cleanup", () => remove(s.dir));
  }
  const legacy = createArrowCandidate();
  const api = {
    ...legacy,
    load(artifacts) {
      const p = legacy.load(artifacts);
      if (p.ok) {
        prepared.set(p.value, {
          pins: 1,
          dir: null,
          storage: { type: "legacy-memory-file-buffers" },
        });
        known.add(p.value);
      }
      return p;
    },
    async prepareDataset(input, opts) {
      const valid = checked(input, opts); // detach before first await
      if (!valid.ok) return valid;
      const owned = await stage("file-encode-compress-write", () => write(valid.value));
      return read(owned);
    },
    async persistFiles(input, destination) {
      const valid = checked(input);
      if (!valid.ok) return valid;
      if (!destination) throw new Error("persistFiles requires a new destination directory");
      const result = await stage("file-encode-compress-write", () =>
        write(valid.value, destination),
      );
      return success(manifest("arrow", result.files));
    },
    async loadFiles(input) {
      const owned = borrow(input, "arrow", options.tempRoot); // immutable private copy before awaiting
      return read(owned);
    },
    allocationInventory(handle) {
      const s = prepared.get(handle);
      if (!s) return invalid();
      const inv = core.allocationInventory(handle);
      return inv.ok ? success({ ...inv.value, storage: s.storage }) : inv;
    },
    async disposePrepared(handle) {
      if (!known.has(handle)) return invalid();
      const s = prepared.get(handle);
      if (s) {
        prepared.delete(handle);
        core.disposePrepared(handle);
        await release(s);
      }
      return success(null);
    },
    async disposeSelection(handle) {
      if (!knownSelections.has(handle)) return invalidSelection();
      const s = selections.get(handle);
      if (s) {
        selections.delete(handle);
        core.disposeSelection(handle);
        await release(s);
      }
      return success(null);
    },
  };
  // Core operations are synchronous, including materialization; accepted work
  // completes before disposal can interleave. Selections pin OS artifacts too.
  for (const method of ["selectRegionHandle", "selectBlockHandle"]) {
    api[method] = (p, ...args) => {
      const s = prepared.get(p);
      if (!s) return invalid();
      const result = core[method](p, ...args);
      if (result.ok) {
        s.pins++;
        selections.set(result.value, s);
        knownSelections.add(result.value);
      }
      return result;
    };
  }
  return api;
}

export function createParquetFileCandidate(options = {}) {
  const stage = stages(options);
  // Separate activation: no preparation snapshot/validation reconstruction can
  // survive through a cleanup closure sharing the reader's lexical context.
  const cleanupFor = (dir) => () => stage("file-cleanup", () => remove(dir));
  async function write(data, destination) {
    const dir = directory(options.tempRoot, destination),
      files = [];
    let db;
    try {
      db = await openDatabase();
      let current;
      const flush = async () => {
        if (!current) return;
        const path = join(dir, `${current.name}.parquet`);
        await db.query(
          `COPY encode TO ${quote(path)} (FORMAT PARQUET, COMPRESSION ZSTD, COMPRESSION_LEVEL 3, ROW_GROUP_SIZE 2048, USE_TMP_FILE false)`,
        );
        await db.query("DROP TABLE encode");
        await db.flush();
        const writes = (await db.memory()).fileIO.find((f) => f.path === path);
        if (!writes?.writeBytes) throw new Error("Parquet writer did not reach OS filesystem");
        files.push({
          name: current.name,
          rows: current.rows,
          collection: current.collection,
          auxiliary: current.auxiliary,
          ...identity(path),
          writerIO: writes,
        });
      };
      for (const batch of canonicalTableBatches(data)) {
        const create = current?.name !== batch.name;
        if (create) {
          await flush();
          current = batch;
        }
        await db.insert(batch.table, "encode", create);
      }
      await flush();
      await db.close();
      db = null; // writer worker is gone before reader startup
      admitFiles(manifest("parquet", files), "parquet");
      return { dir, files };
    } catch (e) {
      try {
        await db?.close();
      } finally {
        remove(dir);
      }
      throw e;
    }
  }
  async function read(owned) {
    let db;
    try {
      const verification = [],
        data = {};
      await stage("file-reopen-read-decode", async () => {
        db = await openDatabase();
        for (const f of owned.files) {
          await db.registerPath(f.name + ".parquet", f.path);
          await db.query(
            `CREATE VIEW "${f.name}" AS SELECT * FROM read_parquet(${quote(f.name + ".parquet")})`,
          );
          const n = Number(
            (await db.query(`SELECT count(*) AS n FROM "${f.name}"`)).getChild("n").get(0),
          );
          if (n !== f.rows) throw new Error("Persisted row count mismatch");
          const m = await db.query(
            `SELECT compression, sum(total_compressed_size)::DOUBLE AS compressed, sum(total_uncompressed_size)::DOUBLE AS uncompressed FROM parquet_metadata(${quote(f.name + ".parquet")}) GROUP BY compression`,
          );
          const groups = Array.from(m, (r) => r.toJSON());
          if (groups.some((r) => r.compression !== "ZSTD") || (n && !groups.length))
            throw new Error("Parquet ZSTD required");
          const fileMeta = (
            await db.query(
              `SELECT created_by, num_row_groups::DOUBLE AS rowGroups, format_version::DOUBLE AS formatVersion FROM parquet_file_metadata(${quote(f.name + ".parquet")})`,
            )
          )
            .get(0)
            .toJSON();
          verification.push({ name: f.name, groups, ...fileMeta });
          if (!f.auxiliary) {
            const rows = [];
            for (let i = 0; i < n; i += 2048) {
              const t = await db.query(
                `SELECT payload FROM "${f.name}" WHERE ordinal >= ${i} AND ordinal < ${i + 2048} ORDER BY ordinal`,
              );
              rows.push(...Array.from(t.getChild("payload"), decode));
            }
            data[f.name] = f.collection ? rows : rows[0];
          }
        }
      });
      const valid = checked(data);
      if (!valid.ok)
        throw new Error(
          `Invalid persisted canonical payload: ${JSON.stringify(valid.diagnostics)}`,
        );
      for (const b of canonicalTableBatches(valid.value)) {
        if (b.rows !== owned.files.find((f) => f.name === b.name).rows)
          throw new Error(`Persisted mapping mismatch: ${b.name} row count`);
        const actual = await db.query(
          `SELECT * FROM "${b.name}" WHERE ordinal >= ${b.offset} AND ordinal < ${b.offset + b.table.numRows} ORDER BY ordinal`,
        );
        assertTableMapping(b.name, b.table, actual, true);
      }
      const readerIO = (await db.memory()).fileIO;
      for (const f of owned.files)
        if (!readerIO.some((io) => io.path === f.path && io.readBytes > 0))
          throw new Error("Parquet reader did not reach OS filesystem");
      return {
        db,
        artifacts: owned.files,
        data: valid.value,
        storage: storageInventory("parquet", owned.files, {
          codec: "ZSTD",
          compressionLevel: 3,
          writer: "DuckDB-Wasm 1.32.0 / DuckDB v1.4.3",
          reader: "DuckDB-Wasm 1.32.0 / DuckDB v1.4.3",
          verification,
          readerIO,
          protocol: "NODE_FS directIO requested; actual positional I/O counters included",
          batchRows: 2048,
          decodedWorkingSet:
            "DuckDB buffer manager/cache <=512MB setting (not total RSS); comparison/sequences maps; operation result IPC; zero full row mirror",
        }),
        cleanup: cleanupFor(owned.dir),
      };
    } catch (e) {
      try {
        await db?.close();
      } finally {
        remove(owned.dir);
      }
      throw e;
    }
  }
  return createParquetCandidate(openDatabase, {
    prepare: async (data) => read(await stage("file-encode-compress-write", () => write(data))),
    persist: async (data, destination) => {
      if (!destination) throw new Error("persistFiles requires a new destination directory");
      const result = await stage("file-encode-compress-write", () => write(data, destination));
      return manifest("parquet", result.files);
    },
    load: async (input) => read(borrow(input, "parquet", options.tempRoot)),
  });
}
