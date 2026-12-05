import { detachJson } from "../dist/input.js";
import { structuralDiagnostics } from "../dist/structure.js";
import { success, failure, deepFreeze } from "../dist/ownership.js";
import { validateRequest } from "../dist/core.js";
import { orderKey, sequenceKey } from "./encoding.mjs";

const invalid = () => failure("invalid-prepared", "Handle is not a live prepared dataset.");
const badSelection = () => failure("invalid-selection", "Selection is unknown or disposed.");
const tuple = (...values) => JSON.stringify(values);
const bitsFor = (length) => new Uint32Array(Math.ceil(length / 32));
const setBit = (bits, ordinal) => {
  bits[ordinal >>> 5] |= 1 << (ordinal & 31);
};
const hasBit = (bits, ordinal) => (bits[ordinal >>> 5] & (1 << (ordinal & 31))) !== 0;

export function createPagedArrowCandidate(openFiles) {
  const prepared = new WeakMap(),
    selections = new WeakMap(),
    known = new WeakSet(),
    knownSelections = new WeakSet();
  const release = async (state) => {
    if (--state.pins !== 0) return;
    try {
      await state.store.close();
    } finally {
      await state.cleanup?.();
    }
  };
  const withPreparedLease = (handle, operation) => {
    const state = prepared.get(handle);
    if (!state) return invalid();
    state.pins++;
    return (async () => {
      try {
        return await operation(state);
      } finally {
        await release(state);
      }
    })();
  };
  const withSelectionLease = (handle, operation) => {
    const selection = selections.get(handle);
    if (!selection) return badSelection();
    selection.state.pins++;
    return (async () => {
      try {
        return await operation(selection);
      } finally {
        await release(selection.state);
      }
    })();
  };
  const metaFor = async (store) => {
    const comparison = await store.row("comparison", 0),
      sequences = [];
    for (let i = 0; i < store.count("sequences"); i++)
      sequences.push(await store.row("sequences", i));
    return {
      comparison,
      sequences,
      sequenceMap: new Map(sequences.map((row, i) => [tuple(row.assemblyId, row.id), i])),
    };
  };
  const open = async (manifest) => {
    const loaded = await openFiles(manifest),
      store = loaded.store,
      meta = await metaFor(store),
      datasetId = await store.row("datasetId", 0),
      revision = await store.row("revision", 0),
      handle = Object.freeze({
        datasetId,
        revision,
        fingerprint: store.certificate.canonicalFingerprint,
      }),
      state = { ...loaded, store, meta, handle, pins: 1 };
    prepared.set(handle, state);
    known.add(handle);
    return success(handle);
  };
  const featureOrder = (a, b) =>
    a.projected.start - b.projected.start ||
    a.projected.end - b.projected.end ||
    (a.projected.id < b.projected.id ? -1 : a.projected.id > b.projected.id ? 1 : 0) ||
    a.ordinal - b.ordinal;
  const matchesFeature = (state, side, request, projected) => {
    const role = state.meta.comparison[side],
      matchesRole =
        projected.annotationSetId === orderKey(role.annotationSetId) &&
        projected.sequence === sequenceKey(request.sequence);
    if (!matchesRole) return false;
    return request.mode === "contained"
      ? projected.start >= request.start && projected.end <= request.end
      : projected.start < request.end && projected.end > request.start;
  };
  const describeRegion = (request) => ({ kind: "region", request });
  const scanRegion = async (state, descriptor, limits = {}) => {
    const request = descriptor.request,
      queryBits = bitsFor(state.store.count("features")),
      subjectBits = bitsFor(state.store.count("features")),
      pairBits = bitsFor(state.store.count("anchorPairs")),
      scratchBytes = queryBits.byteLength + subjectBits.byteLength + pairBits.byteLength;
    if (scratchBytes > state.store.budget.indexBytes)
      throw new RangeError("Arrow query scratch exceeds index byte budget");
    const query = { count: 0, rows: [] },
      subject = { count: 0, rows: [] },
      pairs = { count: 0, rows: [] },
      observations = { count: 0, rows: [] },
      queryRequest = { ...request.query, mode: request.queryMode },
      subjectRequest = { ...request.subject, mode: request.subjectMode };
    for (let ordinal = 0; ordinal < state.store.count("features"); ordinal++) {
      const projected = await state.store.project("features", ordinal);
      for (const [side, region, bits, selected, limit] of [
        ["query", queryRequest, queryBits, query, limits.queryFeatures ?? 0],
        ["subject", subjectRequest, subjectBits, subject, limits.subjectFeatures ?? 0],
      ]) {
        if (!matchesFeature(state, side, region, projected)) continue;
        setBit(bits, ordinal);
        selected.count++;
        if (!limit) continue;
        selected.rows.push({ ordinal, projected });
        selected.rows.sort(featureOrder);
        if (limit !== Infinity && selected.rows.length > limit) selected.rows.pop();
      }
    }
    for (let ordinal = 0; ordinal < state.store.count("anchorPairs"); ordinal++) {
      const projected = await state.store.project("anchorPairs", ordinal);
      if (
        !hasBit(queryBits, projected.queryOrdinal) ||
        !hasBit(subjectBits, projected.subjectOrdinal)
      )
        continue;
      setBit(pairBits, ordinal);
      pairs.count++;
      const limit = limits.pairs ?? 0;
      if (limit && (limit === Infinity || pairs.rows.length < limit))
        pairs.rows.push({ ordinal, value: await state.store.row("anchorPairs", ordinal) });
    }
    const allowedPairs = new Set(pairs.rows.map(({ ordinal }) => ordinal));
    for (let ordinal = 0; ordinal < state.store.count("observations"); ordinal++) {
      const projected = await state.store.project("observations", ordinal);
      if (!hasBit(pairBits, projected.pairOrdinal)) continue;
      observations.count++;
      const limit = limits.observations ?? 0;
      if (
        limit &&
        (limits.pairs === Infinity || allowedPairs.has(projected.pairOrdinal)) &&
        (limit === Infinity || observations.rows.length < limit)
      )
        observations.rows.push({
          ordinal,
          value: await state.store.row("observations", ordinal),
        });
    }
    return { query, subject, pairs, observations, scratchBytes };
  };
  const counts = async (state, descriptor) => {
    const selected = await scanRegion(state, descriptor);
    return {
      queryFeatures: selected.query.count,
      subjectFeatures: selected.subject.count,
      pairs: selected.pairs.count,
      observations: selected.observations.count,
    };
  };
  const materializeRegion = async (state, descriptor) => {
    const request = descriptor.request,
      selected = await scanRegion(state, descriptor, {
        queryFeatures: Infinity,
        subjectFeatures: Infinity,
        pairs: Infinity,
        observations: Infinity,
      });
    return deepFreeze({
      datasetId: state.handle.datasetId,
      revision: state.handle.revision,
      queryMode: request.queryMode,
      subjectMode: request.subjectMode,
      queryFeatures: await state.store.rows(
        "features",
        selected.query.rows.map(({ ordinal }) => ordinal),
      ),
      subjectFeatures: await state.store.rows(
        "features",
        selected.subject.rows.map(({ ordinal }) => ordinal),
      ),
      pairs: selected.pairs.rows.map(({ value }) => value),
      observations: selected.observations.rows.map(({ value }) => value),
    });
  };
  const api = {
    async loadFiles(manifest) {
      return open(manifest);
    },
    async exportSnapshot(handle) {
      return withPreparedLease(handle, async (state) => success(await state.store.snapshot()));
    },
    async lookupFeature(handle, ref) {
      return withPreparedLease(handle, async (state) => {
        const copy = detachJson(ref);
        if (copy.diagnostics.length)
          return deepFreeze({ ok: false, diagnostics: copy.diagnostics });
        const diagnostics = structuralDiagnostics(copy.value, "FeatureRef");
        if (diagnostics.length) return deepFreeze({ ok: false, diagnostics });
        for (let i = 0; i < state.store.count("features"); i++) {
          const feature = await state.store.row("features", i);
          if (
            feature.annotationSetId === copy.value.annotationSetId &&
            feature.id === copy.value.featureId
          )
            return success(feature);
        }
        return failure("unresolved-reference", "Feature does not exist.");
      });
    },
    async selectRegionHandle(handle, request) {
      const state = prepared.get(handle);
      if (!state) return invalid();
      const checked = validateRequest(
        { data: state.meta, sequences: state.meta.sequenceMap },
        request,
      );
      if (!checked.ok) return checked;
      const selected = Object.freeze({ datasetId: handle.datasetId, revision: handle.revision });
      state.pins++;
      selections.set(selected, { state, descriptor: describeRegion(checked.value) });
      knownSelections.add(selected);
      return success(selected);
    },
    async selectionCounts(handle) {
      return withSelectionLease(handle, async (selection) =>
        success(await counts(selection.state, selection.descriptor)),
      );
    },
    async materializeSelection(handle) {
      return withSelectionLease(handle, async (selection) =>
        success(await materializeRegion(selection.state, selection.descriptor)),
      );
    },
    async inspectSelection(handle) {
      return withSelectionLease(handle, async (selection) => {
        const selected = await scanRegion(selection.state, selection.descriptor, {
            queryFeatures: 25,
            subjectFeatures: 25,
            pairs: 25,
            observations: 50,
          }),
          totals = {
            queryFeatures: selected.query.count,
            subjectFeatures: selected.subject.count,
            pairs: selected.pairs.count,
            observations: selected.observations.count,
          },
          value = deepFreeze({
            datasetId: selection.state.handle.datasetId,
            revision: selection.state.handle.revision,
            queryMode: selection.descriptor.request.queryMode,
            subjectMode: selection.descriptor.request.subjectMode,
            queryFeatures: await selection.state.store.rows(
              "features",
              selected.query.rows.map(({ ordinal }) => ordinal),
            ),
            subjectFeatures: await selection.state.store.rows(
              "features",
              selected.subject.rows.map(({ ordinal }) => ordinal),
            ),
            pairs: selected.pairs.rows.map(({ value }) => value),
            observations: selected.observations.rows.map(({ value }) => value),
            totals,
            truncation: {
              queryFeatures: totals.queryFeatures > 25,
              subjectFeatures: totals.subjectFeatures > 25,
              pairs: totals.pairs > 25,
              observations: totals.observations > 50,
            },
          });
        return success(
          deepFreeze({
            ...value,
            truncated: Object.values(value.truncation).some(Boolean),
          }),
        );
      });
    },
    async selectRegions(handle, request) {
      const selected = await api.selectRegionHandle(handle, request);
      if (!selected.ok) return selected;
      try {
        return await api.materializeSelection(selected.value);
      } finally {
        await api.disposeSelection(selected.value);
      }
    },
    async countRegions(handle, request) {
      return withPreparedLease(handle, async (state) => {
        const checked = validateRequest(
          { data: state.meta, sequences: state.meta.sequenceMap },
          request,
        );
        return checked.ok ? success(await counts(state, describeRegion(checked.value))) : checked;
      });
    },
    async allocationInventory(handle) {
      const state = prepared.get(handle);
      return state
        ? success({
            canonicalOwner: "paged-arrow-ipc",
            canonicalRowMirror: false,
            storage: state.storage,
            certificate: state.store.certificate,
            memoryContract: state.store.inventory(),
            queryScratch: {
              kind: "transient feature/pair membership bitsets",
              bytes:
                2 * bitsFor(state.store.count("features")).byteLength +
                bitsFor(state.store.count("anchorPairs")).byteLength,
              budgetBytes: state.store.budget.indexBytes,
              retained: false,
            },
            pinCount: state.pins,
          })
        : invalid();
    },
    async disposePrepared(handle) {
      if (!known.has(handle)) return invalid();
      const state = prepared.get(handle);
      if (state) {
        prepared.delete(handle);
        await release(state);
      }
      return success(null);
    },
    async disposeSelection(handle) {
      if (!knownSelections.has(handle)) return badSelection();
      const selection = selections.get(handle);
      if (selection) {
        selections.delete(handle);
        await release(selection.state);
      }
      return success(null);
    },
  };
  return api;
}
