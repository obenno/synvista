import { deepFreeze } from "../dist/ownership.js";
import { decode } from "./encoding.mjs";
import {
  assertCertificate,
  createCanonicalFingerprintStream,
  persistedMemoryBudget,
  validatePersistedCitation,
  validatePersistedRow,
} from "./persisted-contract.mjs";

function batchBytes(batch) {
  const buffers = new Set();
  for (const field of batch.schema.fields)
    for (const data of batch.getChild(field.name).data)
      for (const buffer of data.buffers) if (buffer) buffers.add(buffer.buffer);
  return [...buffers].reduce((bytes, buffer) => bytes + buffer.byteLength, 0);
}

export async function openPagedArrow(owned, { arrow, arrowHandle, ownDecodedBatch }, options = {}) {
  const budget = persistedMemoryBudget(options.memoryBudget),
    certificate = assertCertificate(owned, owned.files),
    tables = new Map(),
    cache = new Map(),
    stats = { hits: 0, misses: 0, evictions: 0, rereads: 0, decodedBytes: 0 };
  let cacheBytes = 0,
    indexBytes = 0,
    largestEncodedRowBytes = 0,
    closed = false;
  const evict = () => {
    while (cacheBytes > budget.decodedCacheBytes && cache.size > 1) {
      const [key, entry] = cache.entries().next().value;
      cache.delete(key);
      cacheBytes -= entry.bytes;
      stats.evictions++;
    }
  };
  const getBatch = async (name, index) => {
    if (closed) throw new Error("Arrow paged store is closed");
    const key = `${name}:${index}`,
      cached = cache.get(key);
    if (cached) {
      stats.hits++;
      cache.delete(key);
      cache.set(key, cached);
      return cached.batch;
    }
    const table = tables.get(name);
    if (!table || index < 0 || index >= table.reader.numRecordBatches)
      throw new RangeError("Arrow record batch does not exist");
    stats.misses++;
    if (table.readBatches.has(index)) stats.rereads++;
    table.readBatches.add(index);
    const batch = ownDecodedBatch(await table.reader.readRecordBatch(index)),
      bytes = batchBytes(batch);
    if (bytes > budget.decodedCacheBytes)
      throw new RangeError("Arrow record batch exceeds decoded-cache byte budget");
    cache.set(key, { batch, bytes });
    cacheBytes += bytes;
    stats.decodedBytes += bytes;
    evict();
    return batch;
  };
  try {
    for (const file of owned.files) {
      const handle = await arrowHandle(file, owned),
        reader = await arrow.RecordBatchReader.from(handle);
      await reader.open({ autoDestroy: false });
      tables.set(file.name, {
        ...file,
        handle,
        reader,
        readBatches: new Set(),
        offsets: null,
      });
    }
    const offsets = async (table) => {
      if (table.offsets) return table.offsets;
      const result = [0];
      for (let i = 0; i < table.reader.numRecordBatches; i++)
        result.push(result.at(-1) + (await getBatch(table.name, i)).numRows);
      const next = Uint32Array.from(result);
      if (indexBytes + next.byteLength > budget.indexBytes)
        throw new RangeError("Arrow record-batch offsets exceed index byte budget");
      table.offsets = next;
      indexBytes += next.byteLength;
      return table.offsets;
    };
    const batchRow = (batch, local) => {
      const projections = {};
      for (const field of batch.schema.fields)
        if (field.name !== "payload")
          projections[field.name] = batch.getChild(field.name).get(local);
      return { payload: batch.getChild("payload")?.get(local), projections };
    };
    const projectedRow = async (name, ordinal) => {
      const table = tables.get(name),
        starts = await offsets(table);
      let low = 0,
        high = starts.length - 1;
      while (low + 1 < high) {
        const mid = (low + high) >>> 1;
        if (starts[mid] <= ordinal) low = mid;
        else high = mid;
      }
      const batch = await getBatch(name, low),
        local = ordinal - starts[low];
      if (local < 0 || local >= batch.numRows) throw new RangeError("Arrow row does not exist");
      return batchRow(batch, local);
    };
    const forEachProjected = async (name, operation) => {
      const table = tables.get(name);
      let ordinal = 0;
      for (let index = 0; index < table.reader.numRecordBatches; index++) {
        const batch = await getBatch(name, index);
        for (let local = 0; local < batch.numRows; local++)
          await operation(batchRow(batch, local), ordinal++);
      }
      if (ordinal !== table.rows) throw new Error(`Persisted row count mismatch: ${name}`);
    };
    const row = async (name, ordinal) => {
      const projected = await projectedRow(name, ordinal);
      return validatePersistedRow(name, ordinal, projected.payload, projected.projections);
    };
    const canonicalNames = createCanonicalFingerprintStream().names,
      mappingMismatch = (name) => {
        throw new Error(`Persisted mapping mismatch: ${name}`);
      },
      validateRelations = async () => {
        await forEachProjected("anchorPairs", async (projected, ordinal) => {
          validatePersistedRow("anchorPairs", ordinal, projected.payload, projected.projections);
          if (
            projected.projections.queryOrdinal >= tables.get("features").rows ||
            projected.projections.subjectOrdinal >= tables.get("features").rows
          )
            mappingMismatch("anchorPairs");
        });
        await forEachProjected("observations", async (projected, ordinal) => {
          validatePersistedRow("observations", ordinal, projected.payload, projected.projections);
          if (projected.projections.pairOrdinal >= tables.get("anchorPairs").rows)
            mappingMismatch("observations");
        });
        await forEachProjected("memberships", async (projected, ordinal) => {
          validatePersistedRow("memberships", ordinal, projected.payload, projected.projections);
          if (
            projected.projections.pairOrdinal >= tables.get("anchorPairs").rows ||
            projected.projections.blockOrdinal >= tables.get("blocks").rows
          )
            mappingMismatch("memberships");
        });
        const citationCounts = {
            memberships: tables.get("memberships").rows,
            observations: tables.get("observations").rows,
          },
          expectedCitations = { total: 0, perMembership: [] };
        await forEachProjected("memberships", async (projected) => {
          const membership = decode(projected.payload),
            count = membership.observationIds.length;
          expectedCitations.perMembership.push(count);
          expectedCitations.total += count;
        });
        if (expectedCitations.total !== tables.get("citations").rows) mappingMismatch("citations");
        let expectedMembership = 0,
          remaining = expectedCitations.perMembership[0] ?? 0;
        while (!remaining && expectedMembership < expectedCitations.perMembership.length - 1)
          remaining = expectedCitations.perMembership[++expectedMembership];
        await forEachProjected("citations", async (projected, ordinal) => {
          validatePersistedCitation(ordinal, projected.projections, citationCounts);
          while (!remaining && expectedMembership < expectedCitations.perMembership.length - 1)
            remaining = expectedCitations.perMembership[++expectedMembership];
          if (projected.projections.membershipOrdinal !== expectedMembership)
            mappingMismatch("citations");
          remaining--;
        });
        if (remaining) mappingMismatch("citations");
      },
      validate = async () => {
        const fingerprint = createCanonicalFingerprintStream();
        for (const name of fingerprint.names) {
          const table = tables.get(name);
          fingerprint.begin(name, table.collection);
          await forEachProjected(name, async (projected, ordinal) => {
            const value = validatePersistedRow(
              name,
              ordinal,
              projected.payload,
              projected.projections,
            );
            largestEncodedRowBytes = Math.max(
              largestEncodedRowBytes,
              new TextEncoder().encode(projected.payload).byteLength,
            );
            if (largestEncodedRowBytes > budget.resultPageBytes)
              throw new RangeError("Arrow canonical row exceeds result-page byte budget");
            fingerprint.row(value);
          });
          fingerprint.end();
        }
        await validateRelations();
        if (fingerprint.digest() !== certificate.canonicalFingerprint)
          throw new Error("Persisted canonical fingerprint mismatch");
      };
    await validate();
    return {
      certificate,
      budget,
      async row(name, ordinal) {
        if (closed) throw new Error("Arrow paged store is closed");
        return deepFreeze(await row(name, ordinal));
      },
      async rows(name, ordinals) {
        const values = [];
        for (const ordinal of ordinals) values.push(await this.row(name, ordinal));
        return values;
      },
      async project(name, ordinal) {
        if (closed) throw new Error("Arrow paged store is closed");
        return deepFreeze((await projectedRow(name, ordinal)).projections);
      },
      count(name) {
        return tables.get(name)?.rows ?? 0;
      },
      async snapshot() {
        const out = {};
        for (const name of canonicalNames) {
          const table = tables.get(name),
            rows = [];
          for (let ordinal = 0; ordinal < table.rows; ordinal++)
            rows.push(await this.row(name, ordinal));
          out[name] = table.collection ? rows : rows[0];
        }
        return deepFreeze(out);
      },
      validate,
      async close() {
        if (closed) return;
        closed = true;
        cache.clear();
        cacheBytes = 0;
        for (const table of tables.values()) await table.reader.cancel();
      },
      inventory() {
        return deepFreeze({
          mode: "lazy-ipc-file",
          footerMetadata: [...tables.values()].map((table) => ({
            name: table.name,
            recordBatches: table.reader.numRecordBatches,
            rows: table.rows,
          })),
          decodedCache: {
            budgetBytes: budget.decodedCacheBytes,
            retainedBytes: cacheBytes,
            ...stats,
          },
          indexes: {
            retainedBytes: indexBytes,
            budgetBytes: budget.indexBytes,
            kind: "record-batch row offsets only; biological indexes remain persisted/paged",
          },
          resultPages: { budgetBytes: budget.resultPageBytes },
          inFlight: { budgetBytes: budget.inFlightBytes },
          arrowBuffers: {
            retainedDecodedBytes: cacheBytes,
            budgetBytes: budget.decodedCacheBytes,
            ownership: "decoded record batches are cache-owned and released on eviction/close",
          },
          mainHeap:
            "cache/index/result-page budgets charged here; full snapshot/result is output-sized",
          heap: {
            budgetBytes: budget.heapBytes,
            enforcement:
              "declared application-state budget; process heap is separately measured by qualification",
          },
          results: {
            budgetBytes: budget.resultBytes,
            streamed: "bounded pages",
            materialized: "output-sized compatibility operation",
          },
          duckdbWorkerWasm: { budgetBytes: 0, applicable: false },
          largestEncodedRowBytes,
        });
      },
    };
  } catch (error) {
    for (const table of tables.values()) await table.reader.cancel();
    throw error;
  }
}
