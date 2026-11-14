import { Worker } from "node:worker_threads";
import { tableToIPC, tableFromIPC } from "apache-arrow";

// Named Node/Bun deployment: identical EH engine, worker and local-extension bridge.
// Each instance owns a worker: upstream NODE_RUNTIME global maps cannot couple instances.
export async function openDatabase() {
  const worker = new Worker(new URL("./duckdb-worker.mjs", import.meta.url), { execArgv: [] });
  let next = 0,
    closed = false;
  const pending = new Map();
  const fail = (error) => {
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    pending.clear();
  };
  worker.on("error", fail);
  worker.on("exit", (code) => {
    if (!closed) fail(new Error(`Database worker exited ${code}`));
  });
  worker.on("message", ({ id, value, error }) => {
    const job = pending.get(id);
    if (!job) return;
    pending.delete(id);
    clearTimeout(job.timer);
    if (error) job.reject(new Error(error));
    else job.resolve(value);
  });
  const call = (method, args = []) =>
    new Promise((resolve, reject) => {
      const id = next++;
      const timer = setTimeout(() => {
        fail(new Error(`Database ${method} timeout`));
        worker.terminate();
      }, 30_000);
      pending.set(id, { resolve, reject, timer });
      worker.postMessage({ id, method, args });
    });
  try {
    const version = await call("open");
    return {
      version,
      query: async (sql) => tableFromIPC(await call("query", [sql])),
      insert: (table, name, create = true) =>
        call("insert", [tableToIPC(table, "stream"), name, create]),
      registerPath: (name, path) => call("registerPath", [name, path]),
      flush: () => call("flush"),
      file: (name) => call("file", [name]),
      register: (name, bytes) => call("register", [name, bytes]),
      drop: (name) => call("drop", [name]),
      memory: () => call("memory"),
      close: async () => {
        if (closed) return;
        try {
          await call("close");
        } finally {
          closed = true;
          await worker.terminate();
        }
      },
    };
  } catch (e) {
    closed = true;
    await worker.terminate();
    throw e;
  }
}
