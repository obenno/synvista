import { Worker } from "node:worker_threads";
import { tableToIPC, tableFromIPC } from "apache-arrow";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Named Node/Bun deployment: identical EH engine, worker and local-extension bridge.
// Each instance owns a worker: upstream NODE_RUNTIME global maps cannot couple instances.
export async function openDatabase(options = {}) {
  const spill = options.spill !== false;
  let tempDirectory = "",
    ownsTempDirectory = false;
  if (spill) {
    const root = resolve(options.tempRoot ?? process.env.CO_STORAGE_TEMP_ROOT ?? tmpdir());
    mkdirSync(root, { recursive: true });
    tempDirectory = mkdtempSync(join(root, "synvista-duckdb-spill-"));
    ownsTempDirectory = true;
  }
  const cleanupTempDirectory = () => {
    if (ownsTempDirectory && tempDirectory) {
      rmSync(tempDirectory, { recursive: true, force: true });
      ownsTempDirectory = false;
    }
  };
  let worker;
  try {
    worker = new Worker(new URL("./duckdb-worker.mjs", import.meta.url), { execArgv: [] });
  } catch (error) {
    cleanupTempDirectory();
    throw error;
  }
  let next = 0,
    closed = false,
    terminating = null;
  const pending = new Map();
  const fail = (error) => {
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    pending.clear();
  };
  const terminateAndCleanup = () => {
    if (!terminating)
      terminating = worker.terminate().finally(() => {
        closed = true;
        cleanupTempDirectory();
      });
    return terminating;
  };
  const shutdown = async (error) => {
    closed = true;
    let failure = error;
    try {
      await terminateAndCleanup();
    } catch (cleanupError) {
      failure = new AggregateError([error, cleanupError], "Database shutdown failed");
    }
    fail(failure);
  };
  worker.on("error", (error) => {
    void shutdown(error);
  });
  worker.on("exit", (code) => {
    const unexpected = !closed;
    closed = true;
    if (unexpected) {
      let error = new Error(`Database worker exited ${code}`);
      try {
        cleanupTempDirectory();
      } catch (cleanupError) {
        error = new AggregateError([error, cleanupError], "Database worker exit cleanup failed");
      }
      fail(error);
    } else if (!terminating) {
      cleanupTempDirectory();
    }
  });
  worker.on("message", async ({ id, value, error, batch, streamDone }) => {
    if (closed) return;
    const job = pending.get(id);
    if (!job) return;
    if (batch) {
      try {
        const table = tableFromIPC(batch);
        for (const recordBatch of table.batches) await job.onBatch?.(recordBatch);
        worker.postMessage({ id, method: "streamNext" });
      } catch (streamError) {
        await shutdown(streamError);
      }
      return;
    }
    if (streamDone) {
      pending.delete(id);
      clearTimeout(job.timer);
      job.resolve(null);
      return;
    }
    pending.delete(id);
    clearTimeout(job.timer);
    if (error) job.reject(new Error(error));
    else job.resolve(value);
  });
  const call = (method, args = []) => {
    if (closed) return Promise.reject(new Error("Database closed"));
    return new Promise((resolve, reject) => {
      const id = next++;
      const timer = setTimeout(() => {
        void shutdown(new Error(`Database ${method} timeout`));
      }, 30_000);
      pending.set(id, { resolve, reject, timer });
      worker.postMessage({ id, method, args });
    });
  };
  const stream = (sql, onBatch) => {
    if (closed) return Promise.reject(new Error("Database closed"));
    return new Promise((resolve, reject) => {
      const id = next++,
        timer = setTimeout(() => {
          void shutdown(new Error("Database stream timeout"));
        }, 30_000);
      pending.set(id, { resolve, reject, timer, onBatch });
      worker.postMessage({ id, method: "stream", args: [sql] });
    });
  };
  try {
    const version = await call("open", [
      {
        ...options,
        tempDirectory: spill ? tempDirectory : "",
        databasePath: spill && options.persistent ? join(tempDirectory, "database.duckdb") : "",
      },
    ]);
    return {
      version,
      spill: Object.freeze({
        enabled: spill,
        memoryLimitBytes: options.memoryBytes ?? 300 * 1024 * 1024,
        maxTempDirectoryBytes: options.maxTempDirectoryBytes ?? 1024 * 1024 * 1024,
        directory: spill ? tempDirectory : "",
        owned: spill,
      }),
      query: async (sql) => tableFromIPC(await call("query", [sql])),
      stream,
      insert: (table, name, create = true) =>
        call("insert", [tableToIPC(table, "stream"), name, create]),
      registerPath: (name, path) => call("registerPath", [name, path]),
      flush: () => call("flush"),
      file: (name) => call("file", [name]),
      register: (name, bytes) => call("register", [name, bytes]),
      drop: (name) => call("drop", [name]),
      memory: () => call("memory"),
      close: async () => {
        if (closed) return terminateAndCleanup();
        try {
          await call("close");
        } finally {
          closed = true;
          await terminateAndCleanup();
        }
      },
    };
  } catch (e) {
    closed = true;
    await terminateAndCleanup();
    throw e;
  }
}
