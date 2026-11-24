// Explicit worker-only compressed OPFS deployment; legacy byte adapters remain
// separately named. No registerFileBuffer/copyFileToBuffer or silent fallback.
import * as core from "../dist/index.js";
import {
  prepareStoredDataset,
  prepareValidatedStoredDataset,
  validatePrepareOptions,
} from "../dist/core.js";
import { success, failure } from "../dist/ownership.js";
import { canonicalTableBatches, assertTableMapping, arrowStore } from "./arrow.mjs";
import { createParquetCandidate } from "./parquet.mjs";
import { createPagedArrowCandidate } from "./arrow-persisted.mjs";
import { openPagedArrow } from "./arrow-paged.mjs";
import { openDatabase } from "./duckdb-browser.mjs";
import { arrow, ipcWriter, ipcCodec, inspectIPC, ownDecodedBatch } from "./arrow-ipc.mjs";
import { admitDataset } from "../consumers/benchmark-input.mjs";
import {
  assertCertificate,
  certificateFor,
  createCanonicalFingerprintStream,
  persistedMemoryBudget,
  validatePersistedRow,
} from "./persisted-contract.mjs";
import { fingerprint } from "../dist/fingerprint.js";
import * as fs from "./files-browser.mjs";
import { storageStages } from "./storage-stages.mjs";
const checked = (input, opts = {}) => {
  admitDataset(input);
  const v = validatePrepareOptions(opts);
  if (!v.ok) return v;
  if (Object.keys(v.value).length)
    return failure("invalid-options", "OPFS has one fixed configuration");
  return core.validateDataset(input, "dense");
};
const inventory = (format, owned, verification) => ({
  type: "browser-opfs",
  format,
  directory: owned.dir.name,
  files: owned.files,
  verification,
  adapterIO: { ...owned.dir.io },
  databaseIO: owned.databaseIO ?? null,
  retainedSerializedBytes: 0,
  canonicalRowMirror: false,
  adapterIOChunkBytes: fs.chunkBytes,
  closeReopen: true,
  freshReader: true,
  cache: "Browser/OS caches uncontrolled; OPFS logical bytes not RSS",
  codec: format === "arrow" ? ipcCodec : "ZSTD",
  compressionLevel: format === "parquet" ? 3 : null,
});
const fileStatistics = (s) =>
  Object.fromEntries(
    [
      "totalFileReadsCold",
      "totalFileReadsAhead",
      "totalFileReadsCached",
      "totalFileWrites",
      "totalPageAccesses",
      "totalPageLoads",
      "blockSize",
    ].map((key) => [key, s[key]]),
  );

async function writeArrow(data, stage) {
  const dir = await fs.directory(),
    files = [];
  let output, current, writer, endTable;
  async function flush() {
    if (!current) return;
    writer.close();
    output.close();
    output = null;
    files.push({
      name: current.name,
      rows: current.rows,
      collection: current.collection,
      auxiliary: current.auxiliary,
      ...(await fs.fileIdentity(dir, `${current.name}.arrow`)),
    });
    endTable();
    endTable = null;
  }
  try {
    for (const batch of canonicalTableBatches(data, arrow)) {
      if (current?.name !== batch.name) {
        await flush();
        current = batch;
        endTable = stage.begin("table-encode-compress-write", batch.name);
        output = await fs.writer(dir, `${batch.name}.arrow`);
        writer = ipcWriter(output.write);
      }
      writer.write(batch.table);
    }
    await flush();
    return {
      dir,
      files,
      certificate: certificateFor(
        "arrow",
        files,
        fingerprint(data),
        Object.fromEntries(files.map(({ name, rows }) => [name, rows])),
      ),
    };
  } catch (e) {
    endTable?.(true);
    try {
      output?.close();
    } finally {
      await stage("file-cleanup", () => fs.remove(dir));
    }
    throw e;
  }
}
export function createArrowOPFSCandidate(options = {}) {
  const stage = storageStages(options);
  const prepared = new WeakMap(),
    selections = new WeakMap(),
    known = new WeakSet(),
    knownSelections = new WeakSet();
  async function read(owned, validatedData = null) {
    try {
      const tables = new Map(),
        verification = [];
      for (const f of owned.files) {
        await stage(
          "table-reopen-read-decode",
          async () => {
            const filename = `${f.name}.arrow`,
              { h } = await fs.open(owned.dir, filename);
            try {
              verification.push({
                name: f.name,
                ...inspectIPC((o, n) => fs.readAt(h, o, n), h.getSize()),
              });
            } finally {
              h.close();
            }
            const handle = await fs.arrowHandle(owned.dir, filename);
            let reader;
            try {
              reader = await arrow.RecordBatchReader.from(handle);
              await reader.open({ autoDestroy: false });
              const batches = [];
              for (let i = 0; i < reader.numRecordBatches; i++)
                batches.push(ownDecodedBatch(await reader.readRecordBatch(i)));
              const table = new arrow.Table(reader.schema, batches);
              if (table.numRows !== f.rows) throw new Error("Persisted row count mismatch");
              tables.set(f.name, { ...f, table });
            } finally {
              if (reader) await reader.cancel();
              else await handle.close();
            }
          },
          f.name,
        );
      }
      const store = arrowStore(tables, "21.2.0");
      const snapshot = validatedData ?? store.snapshot();
      const p = (validatedData ? prepareValidatedStoredDataset : prepareStoredDataset)(
        snapshot,
        (data) => {
          for (const b of canonicalTableBatches(data, arrow)) {
            if (b.rows !== tables.get(b.name).table.numRows)
              throw new Error("Persisted mapping row count mismatch");
            assertTableMapping(
              b.name,
              b.table,
              tables.get(b.name).table.slice(b.offset, b.offset + b.table.numRows),
            );
          }
          return store;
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
      );
      if (!p.ok) throw new Error("Invalid persisted canonical payload");
      prepared.set(p.value, { pins: 1, owned, storage: inventory("arrow", owned, verification) });
      known.add(p.value);
      return p;
    } catch (e) {
      await stage("file-cleanup", () => fs.remove(owned.dir));
      throw e;
    }
  }
  const release = async (s) => {
    if (--s.pins === 0) await stage("file-cleanup", () => fs.remove(s.owned.dir));
  };
  const api = {
    ...core,
    async prepareDataset(input, opts) {
      const v = checked(input, opts);
      if (!v.ok) return v;
      const owned = await stage("file-encode-compress-write", () => writeArrow(v.value, stage));
      return stage("file-reopen-read-decode", () => read(owned, v.value));
    },
    async persistFiles(input) {
      const v = checked(input);
      if (!v.ok) return v;
      const o = await stage("file-encode-compress-write", () => writeArrow(v.value, stage));
      return success(fs.manifest("arrow", o.dir, o.files, o.certificate));
    },
    async loadFiles(manifest) {
      const owned = await stage("file-borrow-copy-hash", () => fs.borrow(manifest, "arrow", stage));
      return stage("file-reopen-read-decode", () => read(owned));
    },
    allocationInventory(p) {
      const s = prepared.get(p);
      return s
        ? success({ ...core.allocationInventory(p).value, storage: s.storage })
        : failure("invalid-prepared", "Disposed");
    },
    async disposePrepared(p) {
      if (!known.has(p)) return failure("invalid-prepared", "Unknown");
      const s = prepared.get(p);
      if (s) {
        prepared.delete(p);
        core.disposePrepared(p);
        await release(s);
      }
      return success(null);
    },
    async disposeSelection(p) {
      if (!knownSelections.has(p)) return failure("invalid-selection", "Unknown");
      const s = selections.get(p);
      if (s) {
        selections.delete(p);
        core.disposeSelection(p);
        await release(s);
      }
      return success(null);
    },
  };
  for (const method of ["selectRegionHandle", "selectBlockHandle"])
    api[method] = (p, ...args) => {
      const s = prepared.get(p);
      if (!s) return failure("invalid-prepared", "Disposed");
      const r = core[method](p, ...args);
      if (r.ok) {
        s.pins++;
        selections.set(r.value, s);
        knownSelections.add(r.value);
      }
      return r;
    };
  const persisted = createPagedArrowCandidate(async (manifest) => {
    const owned = await stage("file-borrow-copy-hash", () => fs.borrow(manifest, "arrow", stage));
    try {
      const verification = [];
      for (const file of owned.files) {
        const { h } = await fs.open(owned.dir, `${file.name}.arrow`);
        try {
          verification.push({
            name: file.name,
            ...inspectIPC((offset, length) => fs.readAt(h, offset, length), h.getSize()),
          });
        } finally {
          h.close();
        }
      }
      const store = await stage("file-reopen-read-decode", () =>
        openPagedArrow(
          owned,
          {
            arrow,
            arrowHandle: (file) => fs.arrowHandle(owned.dir, `${file.name}.arrow`),
            ownDecodedBatch,
          },
          { memoryBudget: options.memoryBudget },
        ),
      );
      return {
        store,
        cleanup: () => stage("file-cleanup", () => fs.remove(owned.dir)),
        storage: inventory("arrow", owned, verification),
      };
    } catch (error) {
      await stage("file-cleanup", () => fs.remove(owned.dir));
      throw error;
    }
  });
  const pagedPrepared = new WeakSet(),
    pagedSelections = new WeakSet();
  const loadFiles = async (manifest) => {
    const result = await persisted.loadFiles(manifest);
    if (result.ok) pagedPrepared.add(result.value);
    return result;
  };
  const selectRegionHandle = async (handle, request) => {
    const result = pagedPrepared.has(handle)
      ? await persisted.selectRegionHandle(handle, request)
      : await api.selectRegionHandle(handle, request);
    if (result.ok && pagedPrepared.has(handle)) pagedSelections.add(result.value);
    return result;
  };
  return {
    ...api,
    loadFiles,
    exportSnapshot: (handle) =>
      pagedPrepared.has(handle) ? persisted.exportSnapshot(handle) : api.exportSnapshot(handle),
    lookupFeature: (handle, ref) =>
      pagedPrepared.has(handle)
        ? persisted.lookupFeature(handle, ref)
        : api.lookupFeature(handle, ref),
    selectRegionHandle,
    selectionCounts: (handle) =>
      pagedSelections.has(handle) ? persisted.selectionCounts(handle) : api.selectionCounts(handle),
    materializeSelection: (handle) =>
      pagedSelections.has(handle)
        ? persisted.materializeSelection(handle)
        : api.materializeSelection(handle),
    inspectSelection: (handle) =>
      pagedSelections.has(handle)
        ? persisted.inspectSelection(handle)
        : api.inspectSelection(handle),
    async selectRegions(handle, request) {
      if (!pagedPrepared.has(handle)) return api.selectRegions(handle, request);
      const selected = await selectRegionHandle(handle, request);
      if (!selected.ok) return selected;
      try {
        return await persisted.materializeSelection(selected.value);
      } finally {
        await persisted.disposeSelection(selected.value);
      }
    },
    countRegions: (handle, request) =>
      pagedPrepared.has(handle)
        ? persisted.countRegions(handle, request)
        : api.countRegions(handle, request),
    allocationInventory: (handle) =>
      pagedPrepared.has(handle)
        ? persisted.allocationInventory(handle)
        : api.allocationInventory(handle),
    async disposePrepared(handle) {
      if (!pagedPrepared.has(handle)) return api.disposePrepared(handle);
      const result = await persisted.disposePrepared(handle);
      pagedPrepared.delete(handle);
      return result;
    },
    async disposeSelection(handle) {
      if (!pagedSelections.has(handle)) return api.disposeSelection(handle);
      const result = await persisted.disposeSelection(handle);
      pagedSelections.delete(handle);
      return result;
    },
  };
}

async function writeParquet(data, stage, memoryBudget = persistedMemoryBudget()) {
  const dir = await fs.directory(),
    files = [],
    databaseIO = {
      writes: [],
      reads: [],
      scope: "DuckDB file statistics; distinct from adapter hash/copy IO and physical disk IO",
    };
  let db, endTable;
  try {
    db = await openDatabase({ memoryBytes: memoryBudget.duckdbMemoryBytes });
    let current;
    async function flush() {
      if (!current) return;
      const filename = `${current.name}.parquet`,
        file = await dir.handle.getFileHandle(filename, { create: true });
      await db.registerHandle(filename, file);
      await db.query(
        `COPY encode TO '${filename}' (FORMAT PARQUET, COMPRESSION ZSTD, COMPRESSION_LEVEL 3, ROW_GROUP_SIZE 2048, USE_TMP_FILE false)`,
      );
      await db.query("DROP TABLE encode");
      databaseIO.writes.push({
        name: current.name,
        ...fileStatistics(await db.statistics(filename)),
      });
      await db.drop(filename);
      files.push({
        name: current.name,
        rows: current.rows,
        collection: current.collection,
        auxiliary: current.auxiliary,
        ...(await fs.fileIdentity(dir, filename)),
      });
      endTable();
      endTable = null;
    }
    for (const b of canonicalTableBatches(data)) {
      const create = current?.name !== b.name;
      if (create) {
        await flush();
        current = b;
        endTable = stage.begin("table-encode-compress-write", b.name);
      }
      await db.insert(b.table, "encode", create);
    }
    await flush();
    await db.close();
    db = null;
    return {
      dir,
      files,
      databaseIO,
      certificate: certificateFor(
        "parquet",
        files,
        fingerprint(data),
        Object.fromEntries(files.map(({ name, rows }) => [name, rows])),
      ),
    };
  } catch (e) {
    endTable?.(true);
    try {
      await db?.close();
    } finally {
      await stage("file-cleanup", () => fs.remove(dir));
    }
    throw e;
  }
}
export function createParquetOPFSCandidate(options = {}) {
  const stage = storageStages(options),
    memoryBudget = persistedMemoryBudget(options.memoryBudget),
    openParquetDatabase = () => openDatabase({ memoryBytes: memoryBudget.duckdbMemoryBytes });
  const cleanup = (dir) => () => stage("file-cleanup", () => fs.remove(dir));
  async function read(owned, validatedData = null) {
    let db;
    try {
      db = await openParquetDatabase();
      const data = validatedData ?? {},
        verification = [];
      for (const f of owned.files) {
        await stage(
          "table-reopen-read-decode",
          async () => {
            const name = `${f.name}.parquet`;
            await db.registerHandle(name, await owned.dir.handle.getFileHandle(name));
            await db.query(`CREATE VIEW "${f.name}" AS SELECT * FROM read_parquet('${name}')`);
            const ordinals = await db.query(
              `SELECT count(*) AS n, count(DISTINCT ordinal) AS unique_ordinals, min(ordinal) AS first_ordinal, max(ordinal) AS last_ordinal FROM "${f.name}"`,
            );
            const n = Number(ordinals.getChild("n").get(0));
            if (n !== f.rows) throw new Error("Persisted row count mismatch");
            if (
              n &&
              (Number(ordinals.getChild("unique_ordinals").get(0)) !== n ||
                Number(ordinals.getChild("first_ordinal").get(0)) !== 0 ||
                Number(ordinals.getChild("last_ordinal").get(0)) !== n - 1)
            )
              throw new Error(`Persisted mapping mismatch: ${f.name} ordinal coverage`);
            const codecs = Array.from(
              await db.query(`SELECT DISTINCT compression FROM parquet_metadata('${name}')`),
              (r) => r.compression,
            );
            if (codecs.some((c) => c !== "ZSTD") || (n && !codecs.length))
              throw new Error("ZSTD required");
            verification.push({
              name: f.name,
              codecs,
              protocol: "BROWSER_FSACCESS",
              registeredHandle: true,
            });
          },
          f.name,
        );
      }
      let valid;
      if (validatedData) {
        valid = success(validatedData);
        for (const b of canonicalTableBatches(valid.value)) {
          if (b.rows !== owned.files.find((f) => f.name === b.name).rows)
            throw new Error("Persisted mapping row count mismatch");
          assertTableMapping(
            b.name,
            b.table,
            await db.query(
              `SELECT * FROM "${b.name}" WHERE ordinal >= ${b.offset} AND ordinal < ${b.offset + b.table.numRows} ORDER BY ordinal`,
            ),
            true,
          );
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
        const identifier = (name) => `"${name.replaceAll('"', '""')}"`;
        for (const [name, [first, second, cap]] of Object.entries(ranges)) {
          const clauses = [];
          if (cap !== null) clauses.push(`${identifier(first)} >= ${cap}`);
          if (name === "memberships")
            clauses.push(
              `${identifier(first)} >= ${owned.files.find((f) => f.name === "anchorPairs").rows}`,
              `${identifier(second)} >= ${owned.files.find((f) => f.name === "blocks").rows}`,
            );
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
      owned.databaseIO ??= {
        writes: [],
        reads: [],
        scope:
          "DuckDB file statistics; borrowed-copy writes counted in adapterIO; not physical disk IO",
      };
      for (const f of owned.files)
        owned.databaseIO.reads.push({
          name: f.name,
          ...fileStatistics(await db.statistics(`${f.name}.parquet`)),
        });
      return {
        db,
        data: valid.value,
        artifacts: owned.files,
        storage: inventory("parquet", owned, verification),
        cleanup: cleanup(owned.dir),
        certificate: owned.certificate,
      };
    } catch (e) {
      try {
        await db?.close();
      } finally {
        await stage("file-cleanup", () => fs.remove(owned.dir));
      }
      throw e;
    }
  }
  return createParquetCandidate(openParquetDatabase, {
    memoryBudget,
    spill: {
      enabled: false,
      qualification: "deferred",
      reason: "browser OPFS spill belongs to later production implementation",
    },
    prepare: async (data) => {
      const owned = await stage("file-encode-compress-write", () =>
        writeParquet(data, stage, memoryBudget),
      );
      return stage("file-reopen-read-decode", () => read(owned, data));
    },
    persist: async (data) => {
      const o = await stage("file-encode-compress-write", () =>
        writeParquet(data, stage, memoryBudget),
      );
      return fs.manifest("parquet", o.dir, o.files, o.certificate);
    },
    load: async (m) => {
      const owned = await stage("file-borrow-copy-hash", () => fs.borrow(m, "parquet", stage));
      return stage("file-reopen-read-decode", () => read(owned));
    },
  });
}
