import { join } from "node:path";
import * as core from "../dist/index.js";
import {
  prepareStoredDataset,
  prepareValidatedStoredDataset,
  validatePrepareOptions,
} from "../dist/core.js";
import { validateDatasetForPreparation } from "../dist/validate.js";
import { success, failure } from "../dist/ownership.js";
import { admitDataset } from "../consumers/benchmark-input.mjs";
import {
  canonicalTableBatches,
  assertCanonicalTables,
  assertTableMapping,
  arrowStore,
  createArrowCandidate,
} from "./arrow.mjs";
import { createParquetCandidate } from "./parquet.mjs";
import { createPagedArrowCandidate } from "./arrow-persisted.mjs";
import { openPagedArrow } from "./arrow-paged.mjs";
import {
  assertCertificate,
  certificateFor,
  createCanonicalFingerprintStream,
  persistedMemoryBudget,
  validatePersistedRow,
} from "./persisted-contract.mjs";
import { fingerprint } from "../dist/fingerprint.js";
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
const identifier = (name) => `"${name.replaceAll('"', '""')}"`;
// Release checkpointed writer state before the next logical table once a table
// reaches the capacity workload's large-relation range. The first such relation
// at the 175k regression boundary has 262,500 rows; small corpus workloads keep
// one writer/database and avoid repeated Wasm startup.
const parquetWriterRecycleRows = 250_000;
const retainedArrowFields = Object.freeze({
  features: ["payload", "start", "end"],
  blocks: ["payload", "querystart", "queryend", "subjectstart", "subjectend"],
  anchorPairs: ["payload", "queryOrdinal", "subjectOrdinal"],
  observations: ["payload", "pairOrdinal"],
  memberships: ["payload", "pairOrdinal", "blockOrdinal"],
  citations: ["membershipOrdinal", "observationOrdinal"],
});
const retainedArrowTables = (tables) =>
  new Map(
    [...tables]
      .filter(([name, entry]) => !entry.auxiliary || name === "citations")
      .map(([name, entry]) => [
        name,
        {
          ...entry,
          table: entry.table.select(retainedArrowFields[name] ?? ["payload"]),
        },
      ]),
  );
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
function queryTimings() {
  const totals = new Map();
  const wrap = (db) => ({
    ...db,
    query: async (sql) => {
      const start = performance.now();
      try {
        return await db.query(sql);
      } finally {
        const kind = /^\s*([a-z]+)/i.exec(sql)?.[1]?.toUpperCase() ?? "UNKNOWN";
        const current = totals.get(kind) ?? { calls: 0, wallMs: 0 };
        current.calls++;
        current.wallMs += performance.now() - start;
        totals.set(kind, current);
      }
    },
    stream: db.stream
      ? async (sql, onBatch) => {
          const start = performance.now();
          try {
            return await db.stream(sql, onBatch);
          } finally {
            const current = totals.get("STREAM") ?? { calls: 0, wallMs: 0 };
            current.calls++;
            current.wallMs += performance.now() - start;
            totals.set("STREAM", current);
          }
        }
      : undefined,
  });
  return {
    wrap,
    snapshot: () => ({
      totalCalls: [...totals.values()].reduce((n, item) => n + item.calls, 0),
      totalWallMs: [...totals.values()].reduce((n, item) => n + item.wallMs, 0),
      byKind: Object.fromEntries(
        [...totals].map(([kind, item]) => [kind, { calls: item.calls, wallMs: item.wallMs }]),
      ),
      scope: "adapter-observed database query wall; overlaps enclosing API timings",
    }),
  };
}
const checked = (input, options = {}) => {
  admitDataset(input);
  const opts = validatePrepareOptions(options);
  if (!opts.ok) return opts;
  if (Object.keys(opts.value).length)
    return failure("invalid-options", "File storage has one fixed configuration.");
  const valid = validateDatasetForPreparation(input, "dense");
  return valid.ok ? { ...valid, value: valid.data } : valid;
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
      const certificate = certificateFor(
        "arrow",
        files,
        fingerprint(data),
        Object.fromEntries(files.map(({ name, rows }) => [name, rows])),
      );
      admitFiles(manifest("arrow", files, certificate), "arrow");
      return { version: 1, format: "arrow", dir, files, certificate };
    } catch (e) {
      try {
        output?.close();
      } finally {
        remove(dir);
      }
      throw e;
    }
  }
  async function read(owned, validated = null) {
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
      const storage = storageInventory("arrow", owned.files, {
        codec: ipcCodec,
        writer: "apache-arrow 21.2.0 + pinned uncompressed-length correction",
        reader: "apache-arrow 21.2.0",
        verification,
        batchRows: 2048,
        decodedWorkingSet:
          "canonical payloads, six coordinate vectors and shared JS indexes; validation-only projections released before publication; zero canonical rows/cache after preparation",
      });
      // The stored-dataset seam validates/detaches the complete snapshot before
      // invoking this factory. Validate projections there, avoiding a redundant
      // validated canonical clone alongside the original and decoded snapshot.
      const snapshot = validated?.data ?? arrowStore(tables, "21.2.0").snapshot();
      const p = (validated ? prepareValidatedStoredDataset : prepareStoredDataset)(
        snapshot,
        (data) => {
          assertCanonicalTables(data, tables, validated?.indexes);
          const retained = retainedArrowTables(tables);
          // The projected tables share only the payload and bounds buffers used
          // by the published store. Drop the all-column validation map before
          // core builds its indexes so auxiliary and projection-only vectors do
          // not overlap that construction peak.
          tables.clear();
          return arrowStore(retained, "21.2.0");
        },
        {
          construction: "dense",
          stores: {
            coordinates: "typed",
            indexes: "typed",
            adjacency: "typed",
            selections: "typed",
          },
        },
        validated?.indexes,
        validated ? owned.certificate.canonicalFingerprint : undefined,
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
      globalThis.Bun?.gc?.(true); // Encoded batch/writer temporaries are dead before decoded tables allocate.
      return read(owned, { data: valid.value, indexes: valid.indexes });
    },
    async persistFiles(input, destination) {
      const valid = checked(input);
      if (!valid.ok) return valid;
      if (!destination) throw new Error("persistFiles requires a new destination directory");
      const result = await stage("file-encode-compress-write", () =>
        write(valid.value, destination),
      );
      return success(manifest("arrow", result.files, result.certificate));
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

export function createPagedArrowFileCandidate(options = {}) {
  const stage = stages(options),
    legacy = createArrowFileCandidate(options);
  const api = createPagedArrowCandidate(async (input) => {
    const owned = borrow(input, "arrow", options.tempRoot);
    try {
      const verification = owned.files.map((file) => ({
          name: file.name,
          ...withReader(file.path, inspectIPC),
        })),
        store = await stage("file-reopen-read-decode", () =>
          openPagedArrow(
            owned,
            {
              arrow,
              arrowHandle: (file) => arrowHandle(file.path),
              ownDecodedBatch,
            },
            { memoryBudget: options.memoryBudget },
          ),
        );
      return {
        store,
        cleanup: () => stage("file-cleanup", () => remove(owned.dir)),
        storage: storageInventory("arrow", owned.files, {
          codec: ipcCodec,
          reader: "apache-arrow 21.2.0 lazy IPC file reader",
          verification,
          decodedWorkingSet: "footer metadata plus byte-bounded decoded record-batch cache",
        }),
      };
    } catch (error) {
      remove(owned.dir);
      throw error;
    }
  });
  return {
    ...api,
    persistFiles: legacy.persistFiles,
  };
}

export function createParquetFileCandidate(options = {}) {
  const stage = stages(options);
  const queryTimer = queryTimings(),
    memoryBudget = persistedMemoryBudget(options.memoryBudget),
    openParquetDatabase = () =>
      openDatabase({
        memoryBytes: memoryBudget.duckdbMemoryBytes,
        maxTempDirectoryBytes: memoryBudget.duckdbTempBytes,
        tempRoot: options.tempRoot,
      });
  const openParquetWriterDatabase = () =>
    openDatabase({
      memoryBytes: memoryBudget.duckdbMemoryBytes,
      maxTempDirectoryBytes: memoryBudget.duckdbTempBytes,
      tempRoot: options.tempRoot,
      persistent: true,
    });
  // Separate activation: no preparation snapshot/validation reconstruction can
  // survive through a cleanup closure sharing the reader's lexical context.
  const cleanupFor = (dir) => () => stage("file-cleanup", () => remove(dir));
  async function write(data, destination) {
    const dir = directory(options.tempRoot, destination),
      files = [];
    let db;
    try {
      db = queryTimer.wrap(await openParquetWriterDatabase());
      let current,
        writerRows = 0;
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
        if (writerRows >= parquetWriterRecycleRows) {
          await db.close();
          db = null;
          writerRows = 0;
        }
        current = null;
      };
      for (const batch of canonicalTableBatches(data)) {
        const create = current?.name !== batch.name;
        if (create) {
          await flush();
          current = batch;
          db ??= queryTimer.wrap(await openParquetWriterDatabase());
        }
        await db.insert(batch.table, "encode", create);
        writerRows += batch.table.numRows;
      }
      await flush();
      await db?.close();
      db = null;
      const certificate = certificateFor(
        "parquet",
        files,
        fingerprint(data),
        Object.fromEntries(files.map(({ name, rows }) => [name, rows])),
      );
      admitFiles(manifest("parquet", files, certificate), "parquet");
      return { version: 1, format: "parquet", dir, files, certificate };
    } catch (e) {
      try {
        await db?.close();
      } finally {
        remove(dir);
      }
      throw e;
    }
  }
  async function read(owned, validatedData = null) {
    let db;
    try {
      const verification = [],
        data = validatedData ?? {};
      await stage("file-reopen-read-decode", async () => {
        db = queryTimer.wrap(await openParquetDatabase());
        for (const f of owned.files) {
          await db.registerPath(f.name + ".parquet", f.path);
          await db.query(
            `CREATE VIEW "${f.name}" AS SELECT * FROM read_parquet(${quote(f.name + ".parquet")})`,
          );
          const ordinals = await db.query(
              `SELECT count(*) AS n, count(DISTINCT ordinal) AS unique_ordinals, min(ordinal) AS first_ordinal, max(ordinal) AS last_ordinal FROM "${f.name}"`,
            ),
            n = Number(ordinals.getChild("n").get(0));
          if (n !== f.rows) throw new Error("Persisted row count mismatch");
          if (
            n &&
            (Number(ordinals.getChild("unique_ordinals").get(0)) !== n ||
              Number(ordinals.getChild("first_ordinal").get(0)) !== 0 ||
              Number(ordinals.getChild("last_ordinal").get(0)) !== n - 1)
          )
            throw new Error(`Persisted mapping mismatch: ${f.name} ordinal coverage`);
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
        }
      });
      let valid;
      if (validatedData) {
        valid = success(validatedData);
        for (const b of canonicalTableBatches(valid.value)) {
          if (b.rows !== owned.files.find((f) => f.name === b.name).rows)
            throw new Error(`Persisted mapping mismatch: ${b.name} row count`);
          const actual = await db.query(
            `SELECT * FROM "${b.name}" WHERE ordinal >= ${b.offset} AND ordinal < ${b.offset + b.table.numRows} ORDER BY ordinal`,
          );
          assertTableMapping(b.name, b.table, actual, true);
        }
      } else {
        const certificate = assertCertificate(owned, owned.files),
          fingerprintStream = createCanonicalFingerprintStream();
        for (const name of fingerprintStream.names) {
          const file = owned.files.find((entry) => entry.name === name);
          fingerprintStream.begin(name, file.collection);
          for (let offset = 0; offset < file.rows; offset += 2048) {
            const rows = await db.query(
              `SELECT * FROM "${name}" WHERE ordinal >= ${offset} AND ordinal < ${offset + 2048} ORDER BY ordinal`,
            );
            for (const row of rows) {
              const plain = row.toJSON(),
                value = validatePersistedRow(name, Number(plain.ordinal), plain.payload, plain);
              fingerprintStream.row(value);
              if (!file.collection) data[name] = value;
              else if (name === "sequences") (data.sequences ??= []).push(value);
            }
          }
          fingerprintStream.end();
        }
        if (fingerprintStream.digest() !== certificate.canonicalFingerprint)
          throw new Error("Persisted canonical fingerprint mismatch");
        const ranges = {
          anchorPairs: [
            "queryOrdinal",
            "subjectOrdinal",
            owned.files.find((f) => f.name === "features").rows,
          ],
          observations: [
            "pairOrdinal",
            null,
            owned.files.find((f) => f.name === "anchorPairs").rows,
          ],
          memberships: ["pairOrdinal", "blockOrdinal", null],
          citations: ["membershipOrdinal", "observationOrdinal", null],
        };
        for (const [name, [first, second, cap]] of Object.entries(ranges)) {
          const clauses = [];
          if (cap !== null) clauses.push(`${identifier(first)} >= ${cap}`);
          if (name === "memberships") {
            clauses.push(
              `${identifier(first)} >= ${owned.files.find((f) => f.name === "anchorPairs").rows}`,
              `${identifier(second)} >= ${owned.files.find((f) => f.name === "blocks").rows}`,
            );
          }
          if (name === "citations")
            clauses.push(
              `${identifier(first)} >= ${owned.files.find((f) => f.name === "memberships").rows}`,
              `${identifier(second)} >= ${owned.files.find((f) => f.name === "observations").rows}`,
            );
          if (second && cap !== null) clauses.push(`${identifier(second)} >= ${cap}`);
          if (
            clauses.length &&
            Number(
              (await db.query(`SELECT count(*) AS n FROM "${name}" WHERE ${clauses.join(" OR ")}`))
                .getChild("n")
                .get(0),
            )
          )
            throw new Error(`Persisted mapping mismatch: ${name}`);
        }
        valid = success(data);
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
            "DuckDB buffer manager/cache <=300MiB setting (not total RSS); comparison/sequences maps; operation result IPC; zero full row mirror",
        }),
        cleanup: cleanupFor(owned.dir),
        queryTimings: queryTimer.snapshot,
        certificate: owned.certificate,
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
  return createParquetCandidate(openParquetDatabase, {
    memoryBudget,
    spill: {
      enabled: true,
      qualification: "fixed-width external sort",
      memoryLimitBytes: memoryBudget.duckdbMemoryBytes,
      maxTempDirectoryBytes: memoryBudget.duckdbTempBytes,
      directory: "private per database; removed on close",
      io: "NODE_FS positional spill reads/writes are included in database memory inventory",
      admission:
        "qualified for bounded fixed-width intermediates; arbitrary wide-row external sorts are rejected by qualification",
    },
    prepare: async (data) =>
      read(await stage("file-encode-compress-write", () => write(data)), data),
    persist: async (data, destination) => {
      if (!destination) throw new Error("persistFiles requires a new destination directory");
      const result = await stage("file-encode-compress-write", () => write(data, destination));
      return manifest("parquet", result.files, result.certificate);
    },
    load: async (input) => read(borrow(input, "parquet", options.tempRoot)),
  });
}
