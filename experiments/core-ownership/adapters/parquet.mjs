import * as core from "../dist/index.js";
import { validateRequest, validatePrepareOptions } from "../dist/core.js";
import { layoutFromStore } from "../dist/layout.js";
import { fingerprint } from "../dist/fingerprint.js";
import { success, failure, deepFreeze } from "../dist/ownership.js";
import { detachJson } from "../dist/input.js";
import { structuralDiagnostics } from "../dist/structure.js";
import { tupleKey } from "../dist/semantics.js";
import { canonicalTables, assertTableMapping } from "./arrow.mjs";
import { decode, sequenceKey, orderKey } from "./encoding.mjs";
import { admitDataset, assertFeatureCount, admitArtifacts } from "../consumers/benchmark-input.mjs";

const identifier = (name) => `"${name.replaceAll('"', '""')}"`;
const literal = (value) => `'${value.replaceAll("'", "''")}'`;
const invalid = () => failure("invalid-prepared", "Handle is not a live prepared dataset.");
const badSelection = () => failure("invalid-selection", "Selection is unknown or disposed.");
const ids = (values) => (values.length ? values.join(",") : "NULL");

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
  async function ordinals(s, sql) {
    return Array.from((await s.db.query(sql)).getChildAt(0), Number);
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
  async function finish(db, artifacts, data, storage, cleanup) {
    const handle = Object.freeze({
      datasetId: data.datasetId,
      revision: data.revision,
      fingerprint: fingerprint(data),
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
    };
    prepared.set(handle, s);
    known.add(handle);
    return success(handle);
  }
  async function release(s) {
    if (--s.pins === 0) {
      try {
        await s.db.close();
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
      const regionSQL = (side) => {
        const b = r[side];
        return `SELECT ordinal FROM features WHERE "annotationSetId"=${literal(orderKey(s.meta.comparison[side].annotationSetId))} AND sequence=${literal(sequenceKey(b.sequence))} AND ${r[side + "Mode"] === "contained" ? `start>=${b.start} AND "end"<=${b.end}` : `start<${b.end} AND "end">${b.start}`} ORDER BY start,"end",id`;
      };
      const qSql = regionSQL("query"),
        subSql = regionSQL("subject");
      const q = await ordinals(s, qSql),
        sub = await ordinals(s, subSql);
      const pairSQL = `SELECT ordinal FROM "anchorPairs" WHERE "queryOrdinal" IN (${qSql}) AND "subjectOrdinal" IN (${subSql})`;
      const pairs = await ordinals(s, `${pairSQL} ORDER BY ordinal`);
      const observations = await ordinals(
        s,
        `SELECT ordinal FROM observations WHERE "pairOrdinal" IN (${pairSQL}) ORDER BY ordinal`,
      );
      const selected = Object.freeze({ datasetId: handle.datasetId, revision: handle.revision });
      s.pins++;
      selections.set(selected, { s, q, sub, pairs, observations, request: r });
      knownSelections.add(selected);
      return success(selected);
    },
    async materializeSelection(handle) {
      const x = selections.get(handle);
      if (!x || x.kind === "block") return badSelection();
      return success(await regionOutput(x));
    },
    async selectionCounts(handle) {
      const x = selections.get(handle);
      if (!x || x.kind === "block") return badSelection();
      return success({
        queryFeatures: x.q.length,
        subjectFeatures: x.sub.length,
        pairs: x.pairs.length,
        observations: x.observations.length,
      });
    },
    async inspectSelection(handle) {
      const x = selections.get(handle);
      if (!x || x.kind === "block") return badSelection();
      const pairs = x.pairs.slice(0, 25);
      const observations = await ordinals(
        x.s,
        `SELECT ordinal FROM observations WHERE "pairOrdinal" IN (${ids(pairs)}) ORDER BY ordinal LIMIT 50`,
      );
      const truncation = {
        queryFeatures: x.q.length > 25,
        subjectFeatures: x.sub.length > 25,
        pairs: x.pairs.length > 25,
        observations: observations.length < x.observations.length,
      };
      return success({
        ...(await regionOutput({
          ...x,
          q: x.q.slice(0, 25),
          sub: x.sub.slice(0, 25),
          pairs,
          observations,
        })),
        totals: (await api.selectionCounts(handle)).value,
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
      const selected = await api.selectRegionHandle(handle, request);
      if (!selected.ok) return selected;
      try {
        return await api.selectionCounts(selected.value);
      } finally {
        await api.disposeSelection(selected.value);
      }
    },
    async selectBlockHandle(handle, blockId) {
      const s = prepared.get(handle);
      if (!s) return invalid();
      if (typeof blockId !== "string")
        return failure("unresolved-reference", "Block does not exist.", ["blockId"]);
      const block = await ordinals(
        s,
        `SELECT ordinal FROM blocks WHERE id=${literal(orderKey(blockId))}`,
      );
      if (!block.length)
        return failure("unresolved-reference", "Block does not exist.", ["blockId"]);
      const membersSQL = `SELECT ordinal FROM memberships WHERE "blockOrdinal"=${block[0]}`;
      const memberships = await ordinals(s, `${membersSQL} ORDER BY ordinal`);
      const pairs = await ordinals(
        s,
        `SELECT DISTINCT "pairOrdinal" FROM memberships WHERE "blockOrdinal"=${block[0]} ORDER BY "pairOrdinal"`,
      );
      const observations = await ordinals(
        s,
        `SELECT DISTINCT "observationOrdinal" FROM citations WHERE "membershipOrdinal" IN (${membersSQL}) ORDER BY "observationOrdinal"`,
      );
      const selected = Object.freeze({ datasetId: handle.datasetId, revision: handle.revision });
      s.pins++;
      selections.set(selected, {
        s,
        kind: "block",
        block: block[0],
        memberships,
        pairs,
        observations,
      });
      knownSelections.add(selected);
      return success(selected);
    },
    async materializeBlockSelection(handle) {
      const x = selections.get(handle);
      if (x?.kind !== "block") return badSelection();
      const block = (await records(x.s, "blocks", `ordinal=${x.block}`))[0];
      const memberships = await records(x.s, "memberships", `ordinal IN (${ids(x.memberships)})`);
      const pairs = await records(x.s, "anchorPairs", `ordinal IN (${ids(x.pairs)})`);
      const endpoints = async (side) => {
        const rows = await records(
          x.s,
          "features",
          `ordinal IN (SELECT "${side}Ordinal" FROM "anchorPairs" WHERE ordinal IN (${ids(x.pairs)}))`,
          'start,"end",id',
        );
        const order = x.s.meta.comparison[side].sequenceIds;
        return rows.sort(
          (a, b) => order.indexOf(a.sequence.sequenceId) - order.indexOf(b.sequence.sequenceId),
        );
      };
      const queryFeatures = await endpoints("query"),
        subjectFeatures = await endpoints("subject");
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
        observations: await records(x.s, "observations", `ordinal IN (${ids(x.observations)})`),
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
          const key = Object.keys(target).find((k) => orderKey(k) === row.value);
          target[key] = Number(row.n);
        }
      }
      const roles = {};
      for (const side of ["query", "subject"]) {
        const role = s.meta.comparison[side];
        roles[side] = [];
        for (const sequenceId of role.sequenceIds) {
          const sequence = { assemblyId: role.assemblyId, sequenceId };
          const declared = s.meta.sequences.find(
            (r) => r.assemblyId === role.assemblyId && r.id === sequenceId,
          );
          const where = `"annotationSetId"=${literal(orderKey(role.annotationSetId))} AND sequence=${literal(sequenceKey(sequence))}`;
          const extent = async (sql) => {
            const row = (
              await s.db.query(
                `SELECT min(start) AS lo, max("end") AS hi, max(startneg) AS neg, count(*) AS n FROM (${sql})`,
              )
            ).get(0);
            return {
              count: Number(row.n),
              extent:
                row.lo === null
                  ? null
                  : { start: row.lo === 0 && row.neg ? -0 : row.lo, end: row.hi },
            };
          };
          const features = `SELECT start,"end",startneg FROM features WHERE ${where}`;
          const observed = await extent(features);
          const data = await extent(
            `${features} UNION ALL SELECT ${side}start AS start, ${side}end AS "end", ${side}startneg AS startneg FROM blocks WHERE ${side}sequence=${literal(sequenceKey(sequence))}`,
          );
          roles[side].push({
            sequence,
            length: declared.length,
            observedExtent: observed.extent,
            dataExtent: data.extent,
            featureCount: observed.count,
            displayDomain:
              declared.length === null ? data.extent : { start: 0, end: declared.length },
            extentBasis:
              declared.length !== null
                ? "full-length"
                : data.extent
                  ? "data-extent"
                  : "unavailable",
          });
        }
      }
      return success({
        datasetId: handle.datasetId,
        revision: handle.revision,
        counts,
        orientationCounts,
        coverageCounts,
        ...roles,
      });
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
        indexes: "Parquet scans, ordinal joins; no persisted secondary indexes",
        spill: "disabled",
        pinCount: s.pins,
        memory: s.db.memory ? await s.db.memory() : null,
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
    return {
      datasetId: x.s.handle.datasetId,
      revision: x.s.handle.revision,
      queryMode: x.request.queryMode,
      subjectMode: x.request.subjectMode,
      queryFeatures: await records(x.s, "features", `ordinal IN (${ids(x.q)})`, featureOrder),
      subjectFeatures: await records(x.s, "features", `ordinal IN (${ids(x.sub)})`, featureOrder),
      pairs: await records(x.s, "anchorPairs", `ordinal IN (${ids(x.pairs)})`),
      observations: await records(x.s, "observations", `ordinal IN (${ids(x.observations)})`),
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
