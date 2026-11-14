// Host harness only: no registry belongs to core computation.
export function createRevisionRegistry() {
  const digests = new Map();
  let current = null,
    disposed = false;
  return {
    get current() {
      return current;
    },
    get size() {
      return digests.size;
    },
    commit(prepared) {
      if (disposed) return { ok: false, diagnostics: [{ code: "disposed-instance" }] };
      const key = JSON.stringify([prepared.datasetId, prepared.revision]);
      if (digests.has(key) && digests.get(key) !== prepared.fingerprint)
        return { ok: false, diagnostics: [{ code: "revision-conflict" }] };
      digests.set(key, prepared.fingerprint);
      current = prepared;
      return { ok: true };
    },
    dispose() {
      disposed = true;
      current = null;
      digests.clear();
    },
  };
}
