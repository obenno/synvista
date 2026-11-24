import * as core from "../dist/index.js";
import { validateRequest, validatePrepareOptions } from "../dist/core.js";
import { layoutFromStore } from "../dist/layout.js";
import { fingerprint } from "../dist/fingerprint.js";
import { success, failure, deepFreeze } from "../dist/ownership.js";
import { detachJson } from "../dist/input.js";
import { structuralDiagnostics } from "../dist/structure.js";
import { tupleKey } from "../dist/semantics.js";
import { canonicalTables, assertTableMapping } from "./arrow.mjs";
import { decode, orderKey, sequenceKey } from "./encoding.mjs";
import { persistedMemoryBudget } from "./persisted-contract.mjs";
import { admitDataset, assertFeatureCount, admitArtifacts } from "../consumers/benchmark-input.mjs";

const identifier = (name) => `"${name.replaceAll('"', '""')}"`;
const literal = (value) => `'${value.replaceAll("'", "''")}'`;
const invalid = () => failure("invalid-prepared", "Handle is not a live prepared dataset.");
const badSelection = () => failure("invalid-selection", "Selection is unknown or disposed.");

// Async experiment adapter. Engine queries own selection/count/evidence work;
// shared JS owns ingress validation, fingerprints, immutable reconstruction and geometry.
export function createParquetCandidate(openDatabase, fileStorage) {
  const prepared = new WeakMap(),
    selections = new WeakMap();
  const known = new WeakSet(),
    knownSelections = new WeakSet();
  async function records(s, table, where = "TRUE", order = "ordinal") {
    const result = await s.db.query(
      `SELECT payload FROM ${identifier(table)} WHERE ${where} ORDER BY ${order}`,
    );
    return Array.from(result.getChild("payload"), decode);
  }
  async function streamRecords(s, sql, consume) {
    if (!s.db.stream) {
      const result = await s.db.query(sql);
      for (const batch of result.batches) await consume(batch);
      return;
    }
    await s.db.stream(sql, async (batch) => {
      const buffers = new Set();
      const visit = (data) => {
        for (const buffer of data.buffers) if (buffer) buffers.add(buffer.buffer);
        for (const child of data.children) visit(child);
      };
      visit(batch.data);
      const bytes = [...buffers].reduce((n, buffer) => n + buffer.byteLength, 0);
      if (bytes > s.memoryBudget.inFlightBytes)
        throw new RangeError("Parquet result batch exceeds in-flight byte budget");
      if (bytes > s.memoryBudget.arrowBufferBytes)
        throw new RangeError("Parquet Arrow result batch exceeds Arrow-buffer byte budget");
      await consume(batch);
    });
  }
  const regionPredicate = (s, r, side) => {
    const region = r[side],
      role = s.meta.comparison[side],
      interval =
        r[side + "Mode"] === "contained"
          ? `start>=${region.start} AND "end"<=${region.end}`
          : `start<${region.end} AND "end">${region.start}`;
    return `"annotationSetId"=${literal(orderKey(role.annotationSetId))} AND sequence=${literal(sequenceKey(region.sequence))} AND ${interval}`;
  };
  const regionRelations = (s, r) => {
    const query = regionPredicate(s, r, "query"),
      subject = regionPredicate(s, r, "subject");
    return {
      query,
      subject,
      pairs: `"queryOrdinal" IN (SELECT ordinal FROM features WHERE ${query}) AND "subjectOrdinal" IN (SELECT ordinal FROM features WHERE ${subject})`,
    };
  };
  async function recordGroups(s, groups) {
    const result = await s.db.query(
      groups
        .map(
          ({ key, table, where = "TRUE", order = "ordinal" }) =>
            `SELECT ${literal(key)} AS group_key, row_number() OVER (ORDER BY ${order}) AS row_order, payload FROM ${identifier(table)} WHERE ${where}`,
        )
        .join(" UNION ALL ") + " ORDER BY group_key,row_order",
    );
    const out = Object.fromEntries(groups.map(({ key }) => [key, []]));
    for (const row of result) out[row.group_key].push(decode(row.payload));
    return out;
  }
  async function snapshot(s) {
    const out = {};
    for (const item of s.manifest)
      if (!item.auxiliary) {
        const rows = [];
        // Full snapshot remains required, but never simultaneously retain a
        // whole-table IPC response and its decoded canonical record collection.
        for (let offset = 0; offset < item.rows; offset += 2048)
          rows.push(
            ...(await records(s, item.name, `ordinal >= ${offset} AND ordinal < ${offset + 2048}`)),
          );
        Object.defineProperty(out, item.name, {
          enumerable: true,
          value: item.collection ? rows : rows[0],
        });
      }
    return out;
  }
  async function persist(db, tables) {
    const artifacts = [];
    for (const [name, { table, collection, auxiliary }] of tables) {
      await db.insert(table, `encode_${name}`);
      await db.register(`${name}.parquet`, new Uint8Array());
      await db.query(
        `COPY ${identifier(`encode_${name}`)} TO '${name}.parquet' (FORMAT PARQUET, COMPRESSION UNCOMPRESSED, ROW_GROUP_SIZE 2048, USE_TMP_FILE false)`,
      );
      artifacts.push({
        name,
        rows: table.numRows,
        collection,
        auxiliary: auxiliary ?? false,
        bytes: await db.file(`${name}.parquet`),
      });
      await db.query(`DROP TABLE ${identifier(`encode_${name}`)}`);
    }
    return artifacts;
  }
  async function loadFiles(db, artifacts) {
    admitArtifacts(artifacts);
    for (const { name, bytes } of artifacts) {
      if (!/^[a-zA-Z]+$/.test(name)) throw new Error("Invalid table name");
      await db.register(`${name}.parquet`, bytes);
      await db.query(
        `CREATE VIEW ${identifier(name)} AS SELECT * FROM read_parquet('${name}.parquet')`,
      );
    }
    const n = (await db.query("SELECT count(*) AS n FROM features")).getChild("n").get(0);
    assertFeatureCount(Number(n));
    for (const item of artifacts)
      if (
        Number(
          (await db.query(`SELECT count(*) AS n FROM ${identifier(item.name)}`))
            .getChild("n")
            .get(0),
        ) !== item.rows
      )
        throw new Error("Persisted row count mismatch");
  }
  async function finish(
    db,
    artifacts,
    data,
    storage,
    cleanup,
    queryTimings = null,
    certificate = null,
  ) {
    const handle = Object.freeze({
      datasetId: data.datasetId,
      revision: data.revision,
      fingerprint: certificate?.canonicalFingerprint ?? fingerprint(data),
    });
    const meta = { comparison: data.comparison, sequences: data.sequences };
    const s = {
      db,
      manifest: artifacts.map(({ name, rows, collection, auxiliary, bytes, byteLength }) => ({
        name,
        rows,
        collection,
        auxiliary,
        bytes: byteLength ?? bytes.byteLength,
      })),
      meta,
      sequences: new Map(data.sequences.map((r, i) => [tupleKey(r.assemblyId, r.id), i])),
      pins: 1,
      storage,
      cleanup,
      handle,
      queryTimings,
      certificate,
      memoryBudget: persistedMemoryBudget(fileStorage?.memoryBudget),
      summary: null,
    };
    prepared.set(handle, s);
    known.add(handle);
    return success(handle);
  }
  async function release(s) {
    if (--s.pins === 0) {
      try {
        if (!s.streamFailed) await s.db.close();
      } finally {
        await s.cleanup?.();
      }
    }
  }
  const api = {
    validateDataset: async (input, construction) => core.validateDataset(input, construction),
    async prepareDataset(input, options = {}) {
      admitDataset(input);
      const checked = validatePrepareOptions(options);
      if (!checked.ok) return checked;
      if (Object.keys(checked.value).length)
        return failure(
          "invalid-options",
          "Parquet has one fixed storage configuration; omit row-store options.",
        );
      const validated = core.validateDataset(input, "dense");
      if (!validated.ok) return validated;
      if (fileStorage) {
        const loaded = await fileStorage.prepare(validated.value);
        try {
          return await finish(
            loaded.db,
            loaded.artifacts,
            loaded.data,
            loaded.storage,
            loaded.cleanup,
            loaded.queryTimings,
            loaded.certificate,
          );
        } catch (e) {
          try {
            await loaded.db.close();
          } finally {
            await loaded.cleanup();
          }
          throw e;
        }
      }
      const db = await openDatabase();
      try {
        const artifacts = await persist(db, canonicalTables(validated.value));
        await loadFiles(db, artifacts);
        return await finish(db, artifacts, validated.value);
      } catch (error) {
        await db.close();
        throw error;
      }
    },
    async persist(input) {
      admitDataset(input);
      const validated = core.validateDataset(input, "dense");
      if (!validated.ok) return validated;
      const db = await openDatabase();
      try {
        return {
          ok: true,
          diagnostics: [],
          value: await persist(db, canonicalTables(validated.value)),
        };
      } finally {
        await db.close();
      }
    },
    async load(artifacts) {
      admitArtifacts(artifacts);
      artifacts = artifacts.map((item) => ({ ...item, bytes: new Uint8Array(item.bytes) }));
      const db = await openDatabase();
      try {
        await loadFiles(db, artifacts);
        const data = await snapshot({ db, manifest: artifacts });
        const validated = core.validateDataset(data, "dense");
        if (!validated.ok) {
          await db.close();
          return validated;
        }
        for (const [name, { table }] of canonicalTables(validated.value)) {
          const actual = await db.query(`SELECT * FROM ${identifier(name)} ORDER BY ordinal`);
          assertTableMapping(name, table, actual, true);
        }
        return await finish(db, artifacts, validated.value);
      } catch (error) {
        await db.close();
        throw error;
      }
    },
    async persistFiles(input, directory) {
      admitDataset(input);
      const validated = core.validateDataset(input, "dense");
      return validated.ok
        ? success(await fileStorage.persist(validated.value, directory))
        : validated;
    },
    async loadFiles(manifest) {
      const loaded = await fileStorage.load(manifest);
      try {
        return await finish(
          loaded.db,
          loaded.artifacts,
          loaded.data,
          loaded.storage,
          loaded.cleanup,
          loaded.queryTimings,
          loaded.certificate,
        );
      } catch (e) {
        try {
          await loaded.db.close();
        } finally {
          await loaded.cleanup();
        }
        throw e;
      }
    },
    async exportSnapshot(handle) {
      const s = prepared.get(handle);
      return s ? success(await snapshot(s)) : invalid();
    },
    async lookupFeature(handle, ref) {
      const s = prepared.get(handle);
      if (!s) return invalid();
      const copy = detachJson(ref);
      if (copy.diagnostics.length) return deepFreeze({ ok: false, diagnostics: copy.diagnostics });
      const errors = structuralDiagnostics(copy.value, "FeatureRef");
      if (errors.length) return deepFreeze({ ok: false, diagnostics: errors });
      const rows = await records(
        s,
        "features",
        `"annotationSetId"=${literal(orderKey(copy.value.annotationSetId))} AND id=${literal(orderKey(copy.value.featureId))}`,
      );
      return rows.length
        ? success(rows[0])
        : failure("unresolved-reference", "Feature does not exist.");
    },
    async selectRegionHandle(handle, request) {
      const s = prepared.get(handle);
      if (!s) return invalid();
      const checked = validateRequest({ data: s.meta, sequences: s.sequences }, request);
      if (!checked.ok) return checked;
      const r = checked.value;
      const selected = Object.freeze({ datasetId: handle.datasetId, revision: handle.revision });
      s.pins++;
      selections.set(selected, { s, kind: "region", request: r });
      knownSelections.add(selected);
      return success(selected);
    },
    async materializeSelection(handle) {
      const x = selections.get(handle);
      if (!x || x.kind === "block") return badSelection();
      return success(await regionOutput(x));
    },
    async streamSelection(handle, consume) {
      const x = selections.get(handle);
      if (!x || x.kind === "block") return badSelection();
      if (typeof consume !== "function")
        return failure("invalid-options", "streamSelection requires a page consumer.");
      const relations = regionRelations(x.s, x.request),
        queries = [
          [
            "queryFeatures",
            `SELECT payload FROM features WHERE ${relations.query} ORDER BY start,"end",id`,
          ],
          [
            "subjectFeatures",
            `SELECT payload FROM features WHERE ${relations.subject} ORDER BY start,"end",id`,
          ],
          ["pairs", `SELECT payload FROM "anchorPairs" WHERE ${relations.pairs} ORDER BY ordinal`],
          [
            "observations",
            `SELECT payload FROM observations WHERE "pairOrdinal" IN (SELECT ordinal FROM "anchorPairs" WHERE ${relations.pairs}) ORDER BY ordinal`,
          ],
        ];
      let pages = 0,
        rows = 0;
      try {
        for (const [collection, sql] of queries)
          await streamRecords(x.s, sql, async (batch) => {
            const payload = batch.getChild("payload"),
              values = Array.from(payload, (text) => deepFreeze(decode(text))),
              bytes = Array.from(
                payload,
                (text) => new TextEncoder().encode(text).byteLength,
              ).reduce((sum, value) => sum + value, 0);
            if (bytes > x.s.memoryBudget.resultPageBytes || bytes > x.s.memoryBudget.resultBytes)
              throw new RangeError("Parquet result page exceeds result-page byte budget");
            await consume(deepFreeze({ collection, rows: values }));
            pages++;
            rows += values.length;
          });
      } catch (error) {
        x.s.streamFailed = true;
        throw error;
      }
      return success(deepFreeze({ pages, rows, complete: true }));
    },
    async selectionCounts(handle) {
      const x = selections.get(handle);
      if (!x || x.kind === "block") return badSelection();
      return api.countRegions(x.s.handle, x.request);
    },
    async inspectSelection(handle) {
      const x = selections.get(handle);
      if (!x || x.kind === "block") return badSelection();
      const relations = regionRelations(x.s, x.request),
        totals = (await api.countRegions(x.s.handle, x.request)).value,
        queryFeatures = await records(x.s, "features", relations.query, 'start,"end",id LIMIT 25'),
        subjectFeatures = await records(
          x.s,
          "features",
          relations.subject,
          'start,"end",id LIMIT 25',
        ),
        pairs = await records(x.s, "anchorPairs", relations.pairs, "ordinal LIMIT 25"),
        observations = await records(
          x.s,
          "observations",
          `"pairOrdinal" IN (SELECT ordinal FROM "anchorPairs" WHERE ${relations.pairs} ORDER BY ordinal LIMIT 25)`,
          "ordinal LIMIT 50",
        );
      const truncation = {
        queryFeatures: totals.queryFeatures > 25,
        subjectFeatures: totals.subjectFeatures > 25,
        pairs: totals.pairs > 25,
        observations: totals.observations > 50,
      };
      return success({
        datasetId: x.s.handle.datasetId,
        revision: x.s.handle.revision,
        queryMode: x.request.queryMode,
        subjectMode: x.request.subjectMode,
        queryFeatures,
        subjectFeatures,
        pairs,
        observations,
        totals,
        truncation,
        truncated: Object.values(truncation).some(Boolean),
      });
    },
    async selectRegions(handle, request) {
      const selection = await api.selectRegionHandle(handle, request);
      if (!selection.ok) return selection;
      try {
        return await api.materializeSelection(selection.value);
      } finally {
        await api.disposeSelection(selection.value);
      }
    },
    async countRegions(handle, request) {
      const s = prepared.get(handle);
      if (!s) return invalid();
      const checked = validateRequest({ data: s.meta, sequences: s.sequences }, request);
      if (!checked.ok) return checked;
      const relations = regionRelations(s, checked.value),
        row = (
          await s.db.query(`
            SELECT
              (SELECT count(*) FROM features WHERE ${relations.query}) AS queryFeatures,
              (SELECT count(*) FROM features WHERE ${relations.subject}) AS subjectFeatures,
              (SELECT count(*) FROM "anchorPairs" WHERE ${relations.pairs}) AS pairs,
              (SELECT count(*) FROM observations WHERE "pairOrdinal" IN (SELECT ordinal FROM "anchorPairs" WHERE ${relations.pairs})) AS observations
          `)
        ).get(0);
      return success({
        queryFeatures: Number(row.queryFeatures),
        subjectFeatures: Number(row.subjectFeatures),
        pairs: Number(row.pairs),
        observations: Number(row.observations),
      });
    },
    async selectBlockHandle(handle, blockId) {
      const s = prepared.get(handle);
      if (!s) return invalid();
      if (typeof blockId !== "string")
        return failure("unresolved-reference", "Block does not exist.", ["blockId"]);
      const block = await s.db.query(
        `SELECT ordinal FROM blocks WHERE id=${literal(orderKey(blockId))} LIMIT 1`,
      );
      if (!block.numRows)
        return failure("unresolved-reference", "Block does not exist.", ["blockId"]);
      const selected = Object.freeze({ datasetId: handle.datasetId, revision: handle.revision });
      s.pins++;
      selections.set(selected, {
        s,
        kind: "block",
        blockId,
      });
      knownSelections.add(selected);
      return success(selected);
    },
    async materializeBlockSelection(handle) {
      const x = selections.get(handle);
      if (x?.kind !== "block") return badSelection();
      const blockPredicate = `id=${literal(orderKey(x.blockId))}`,
        membershipPredicate = `"blockOrdinal" IN (SELECT ordinal FROM blocks WHERE ${blockPredicate})`,
        pairPredicate = `ordinal IN (SELECT "pairOrdinal" FROM memberships WHERE ${membershipPredicate})`,
        citationPredicate = `ordinal IN (SELECT "observationOrdinal" FROM citations WHERE "membershipOrdinal" IN (SELECT ordinal FROM memberships WHERE ${membershipPredicate}))`,
        rows = {
          block: await records(x.s, "blocks", blockPredicate, "ordinal LIMIT 1"),
          memberships: await records(x.s, "memberships", membershipPredicate),
          pairs: await records(x.s, "anchorPairs", pairPredicate),
          observations: await records(x.s, "observations", citationPredicate),
          queryFeatures: await records(
            x.s,
            "features",
            `ordinal IN (SELECT "queryOrdinal" FROM "anchorPairs" WHERE ${pairPredicate})`,
            'start,"end",id',
          ),
          subjectFeatures: await records(
            x.s,
            "features",
            `ordinal IN (SELECT "subjectOrdinal" FROM "anchorPairs" WHERE ${pairPredicate})`,
            'start,"end",id',
          ),
        },
        block = rows.block[0],
        memberships = rows.memberships,
        pairs = rows.pairs,
        queryFeatures = rows.queryFeatures,
        subjectFeatures = rows.subjectFeatures;
      const q = new Map(queryFeatures.map((f) => [f.id, f])),
        sub = new Map(subjectFeatures.map((f) => [f.id, f])),
        byPair = new Map(pairs.map((p) => [p.id, p]));
      const relation = (f, r) =>
        r.start <= f.start && f.end <= r.end
          ? "contained"
          : f.start < r.end && r.start < f.end
            ? "overlapping"
            : "outside";
      return success({
        datasetId: handle.datasetId,
        revision: handle.revision,
        block,
        membershipCoverage: block.membershipCoverage,
        memberships,
        pairs,
        observations: rows.observations,
        queryFeatures,
        subjectFeatures,
        relations: memberships.map((m) => ({
          pairId: m.pairId,
          query: relation(q.get(byPair.get(m.pairId).query.featureId), block.query),
          subject: relation(sub.get(byPair.get(m.pairId).subject.featureId), block.subject),
        })),
      });
    },
    async selectBlock(handle, blockId) {
      const selected = await api.selectBlockHandle(handle, blockId);
      if (!selected.ok) return selected;
      try {
        return await api.materializeBlockSelection(selected.value);
      } finally {
        await api.disposeSelection(selected.value);
      }
    },
    async summarizeDataset(handle) {
      const s = prepared.get(handle);
      if (!s) return invalid();
      if (s.summary) return success(s.summary);
      const counts = {};
      for (const [name, table] of Object.entries({
        features: "features",
        pairs: "anchorPairs",
        observations: "observations",
        blocks: "blocks",
        memberships: "memberships",
      }))
        counts[name] = Number(
          (await s.db.query(`SELECT count(*) AS n FROM ${identifier(table)}`)).getChild("n").get(0),
        );
      const orientationCounts = { forward: 0, reverse: 0, unknown: 0 },
        coverageCounts = { complete: 0, partial: 0, unavailable: 0 };
      for (const [column, target] of [
        ["orientation", orientationCounts],
        ["membershipCoverage", coverageCounts],
      ]) {
        const result = await s.db.query(
          `SELECT ${identifier(column)} AS value, count(*) AS n FROM blocks GROUP BY ${identifier(column)}`,
        );
        for (const row of result) {
          const key = Object.keys(target).find((value) => orderKey(value) === row.value);
          target[key] = Number(row.n);
        }
      }
      const roles = {};
      for (const side of ["query", "subject"]) {
        const role = s.meta.comparison[side];
        roles[side] = [];
        for (const sequenceId of role.sequenceIds) {
          const sequence = { assemblyId: role.assemblyId, sequenceId },
            declared = s.meta.sequences.find(
              (row) => row.assemblyId === role.assemblyId && row.id === sequenceId,
            ),
            where = `"annotationSetId"=${literal(orderKey(role.annotationSetId))} AND sequence=${literal(sequenceKey(sequence))}`,
            observed = (
              await s.db.query(
                `SELECT min(start) AS lo, max("end") AS hi, count(*) AS n FROM features WHERE ${where}`,
              )
            ).get(0),
            data = (
              await s.db.query(
                `SELECT min(start) AS lo, max("end") AS hi FROM (SELECT start,"end" FROM features WHERE ${where} UNION ALL SELECT ${side}start AS start, ${side}end AS "end" FROM blocks WHERE ${side}sequence=${literal(sequenceKey(sequence))})`,
              )
            ).get(0),
            observedExtent = observed.lo === null ? null : { start: observed.lo, end: observed.hi },
            dataExtent = data.lo === null ? null : { start: data.lo, end: data.hi };
          roles[side].push({
            sequence,
            length: declared.length,
            observedExtent,
            dataExtent,
            featureCount: Number(observed.n),
            displayDomain:
              declared.length === null ? dataExtent : { start: 0, end: declared.length },
            extentBasis:
              declared.length !== null ? "full-length" : dataExtent ? "data-extent" : "unavailable",
          });
        }
      }
      s.summary = deepFreeze({
        datasetId: handle.datasetId,
        revision: handle.revision,
        counts,
        orientationCounts,
        coverageCounts,
        ...roles,
      });
      return success(s.summary);
    },
    async layoutParallel(handle, options) {
      const s = prepared.get(handle);
      if (!s) return invalid();
      const blocks = await records(s, "blocks"),
        summary = await api.summarizeDataset(handle);
      const bounds = {};
      for (const side of ["query", "subject"])
        for (const field of ["start", "end"])
          bounds[side + field[0].toUpperCase() + field.slice(1)] = blocks.map(
            (b) => b[side][field],
          );
      return layoutFromStore(
        { data: { blocks }, blocks: new Map(blocks.map((b, i) => [b.id, i])), bounds },
        () => summary,
        options,
      );
    },
    async buildRegionDetailTable(handle, request) {
      const result = await api.selectRegions(handle, request);
      if (!result.ok) return result;
      const r = result.value,
        feature = ({ label, ...rest }) => rest;
      const q = new Map(r.queryFeatures.map((f) => [f.id, feature(f)])),
        s = new Map(r.subjectFeatures.map((f) => [f.id, feature(f)]));
      return success({
        table: {
          datasetId: handle.datasetId,
          revision: handle.revision,
          queryFeatures: r.queryFeatures.map(feature),
          subjectFeatures: r.subjectFeatures.map(feature),
          pairs: r.pairs.map((p) => ({
            id: p.id,
            query: q.get(p.query.featureId),
            subject: s.get(p.subject.featureId),
            observationIds: r.observations.filter((o) => o.pairId === p.id).map((o) => o.id),
          })),
          observations: r.observations,
        },
        probe: null,
      });
    },
    async allocationInventory(handle) {
      const s = prepared.get(handle);
      if (!s) return invalid();
      const plan = await s.db.query("EXPLAIN SELECT count(*) FROM features WHERE start < 10");
      return success({
        canonicalOwner: "parquet-duckdb-wasm",
        engine: s.db.version,
        canonicalRowMirror: false,
        storage: s.storage ?? { type: "legacy-memory-file-buffers" },
        tables: s.manifest,
        plan: Array.from(plan, (r) => r.toJSON()),
        threads: 1,
        workers: 1,
        cache: "engine-managed; no JS row cache",
        rowGroupSize: 2048,
        codec: s.storage?.codec ?? "UNCOMPRESSED",
        indexes: {
          kind: "persisted-relational",
          retainedBytes: 0,
          budgetBytes: s.memoryBudget.indexBytes,
          selectionHandles: "revision-bound SQL query descriptors",
        },
        spill:
          fileStorage?.spill ??
          Object.freeze({
            enabled: false,
            qualification: "not-configured",
          }),
        pinCount: s.pins,
        memory: s.db.memory ? await s.db.memory() : null,
        timings: s.queryTimings?.() ?? null,
        cachedSummary: { present: true, constructionWallMs: 0 },
        memoryContract: {
          mainHeap:
            "metadata, query descriptors, one result page; full materialization is output-sized",
          decodedCacheBytes: 0,
          indexBytes: { retained: 0, budget: s.memoryBudget.indexBytes },
          resultPageBytes: s.memoryBudget.resultPageBytes,
          inFlightBytes: s.memoryBudget.inFlightBytes,
          heapBytes: {
            budget: s.memoryBudget.heapBytes,
            enforcement:
              "declared application-state budget; process heap is separately measured by qualification",
          },
          arrowBufferBytes: {
            budget: s.memoryBudget.arrowBufferBytes,
            ownership: "one streamed DuckDB Arrow result batch",
          },
          duckdbWorkerWasmBytes: s.memoryBudget.duckdbMemoryBytes,
          duckdbTemporaryStorageBytes: s.memoryBudget.duckdbTempBytes,
          resultBytes: {
            budget: s.memoryBudget.resultBytes,
            streamed: "pull-based pages",
            materialized: "output-sized compatibility operation",
          },
        },
      });
    },
    async disposePrepared(handle) {
      if (!known.has(handle)) return invalid();
      const s = prepared.get(handle);
      if (s) {
        prepared.delete(handle);
        await release(s);
      }
      return success(null);
    },
    async disposeSelection(handle) {
      if (!knownSelections.has(handle)) return badSelection();
      const x = selections.get(handle);
      if (x) {
        selections.delete(handle);
        await release(x.s);
      }
      return success(null);
    },
  };
  async function regionOutput(x) {
    const featureOrder = 'start,"end",id';
    const relations = regionRelations(x.s, x.request),
      rows = {
        queryFeatures: await records(x.s, "features", relations.query, featureOrder),
        subjectFeatures: await records(x.s, "features", relations.subject, featureOrder),
        pairs: await records(x.s, "anchorPairs", relations.pairs),
        observations: await records(
          x.s,
          "observations",
          `"pairOrdinal" IN (SELECT ordinal FROM "anchorPairs" WHERE ${relations.pairs})`,
        ),
      };
    return {
      datasetId: x.s.handle.datasetId,
      revision: x.s.handle.revision,
      queryMode: x.request.queryMode,
      subjectMode: x.request.subjectMode,
      queryFeatures: rows.queryFeatures,
      subjectFeatures: rows.subjectFeatures,
      pairs: rows.pairs,
      observations: rows.observations,
    };
  }
  // An operation accepted while its handle is live owns a lease through completion.
  // Private aliases keep nested operations valid after public disposal, without
  // admitting new work on the disposed public handle or publishing mutable state.
  const exposed = { ...api };
  for (const name of [
    "exportSnapshot",
    "lookupFeature",
    "selectRegionHandle",
    "selectBlockHandle",
    "selectRegions",
    "countRegions",
    "selectBlock",
    "summarizeDataset",
    "layoutParallel",
    "buildRegionDetailTable",
    "allocationInventory",
  ]) {
    exposed[name] = async (handle, ...args) => {
      const s = prepared.get(handle);
      if (!s) return invalid();
      const lease = Object.freeze({ ...handle });
      prepared.set(lease, s);
      s.pins++;
      try {
        return await api[name](lease, ...args);
      } finally {
        prepared.delete(lease);
        await release(s);
      }
    };
  }
  for (const name of [
    "materializeSelection",
    "streamSelection",
    "selectionCounts",
    "inspectSelection",
    "materializeBlockSelection",
  ]) {
    exposed[name] = async (handle, ...args) => {
      const x = selections.get(handle);
      if (!x) return badSelection();
      const lease = Object.freeze({ ...handle });
      selections.set(lease, x);
      x.s.pins++;
      try {
        return await api[name](lease, ...args);
      } finally {
        selections.delete(lease);
        await release(x.s);
      }
    };
  }
  return exposed;
}
