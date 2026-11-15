// Optional observer failures cannot interfere with resource ownership/cleanup.
export function storageStages(options = {}) {
  let next = 0;
  const notify = (e) => {
    try {
      options.onStage?.(Object.freeze(e));
    } catch {
      /* Observer only. */
    }
  };
  const begin = (name, table = null) => {
    const operationId = ++next,
      start = performance.now();
    let ended = false;
    notify({ type: "start", name, table, operationId });
    return (error = false) => {
      if (ended) return;
      ended = true;
      notify({
        type: error ? "error" : "complete",
        name,
        table,
        operationId,
        wallSeconds: (performance.now() - start) / 1000,
      });
    };
  };
  const stage = async (name, operation, table = null) => {
    const end = begin(name, table);
    try {
      const result = await operation();
      end();
      return result;
    } catch (e) {
      end(true);
      throw e;
    }
  };
  stage.begin = begin;
  return stage;
}
