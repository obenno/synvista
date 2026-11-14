import {
  Table,
  vectorFromArray,
  Utf8,
  Float64,
  Uint32,
  tableToIPC,
  tableFromIPC,
} from "apache-arrow";
import * as core from "../dist/index.js";
import { prepareStoredDataset, validatePrepareOptions } from "../dist/core.js";
import { deepFreeze, failure } from "../dist/ownership.js";
import { admitDataset, assertFeatureCount, admitArtifacts } from "../consumers/benchmark-input.mjs";
import { encode, decode, orderKey, sequenceKey, arrayView } from "./encoding.mjs";

export function* canonicalTableBatches(
  data,
  arrow = { Table, vectorFromArray, Utf8, Float64, Uint32 },
  batchRows = 2048,
) {
  const { Table, vectorFromArray, Utf8, Float64, Uint32 } = arrow;
  const features = new Map(data.features.map((f, i) => [encode([f.annotationSetId, f.id]), i]));
  const pairs = new Map(data.anchorPairs.map((p, i) => [p.id, i]));
  const blocks = new Map(data.blocks.map((b, i) => [b.id, i]));
  for (const [name, value] of Object.entries(data)) {
    const all = Array.isArray(value) ? value : [value];
    for (let offset = 0; offset < Math.max(1, all.length); offset += batchRows) {
      const rows = all.slice(offset, offset + batchRows);
      const columns = {
        ordinal: vectorFromArray(
          rows.map((_, i) => offset + i),
          new Uint32(),
        ),
        payload: vectorFromArray(rows.map(encode), new Utf8()),
      };
      if (name === "features") {
        for (const field of ["start", "end"])
          columns[field] = vectorFromArray(
            rows.map((r) => r[field]),
            new Float64(),
          );
        for (const field of ["start", "end"])
          columns[field + "neg"] = vectorFromArray(
            rows.map((r) => (Object.is(r[field], -0) ? 1 : 0)),
            new Uint32(),
          );
        for (const field of ["id", "annotationSetId"])
          columns[field] = vectorFromArray(
            rows.map((r) => orderKey(r[field])),
            new Utf8(),
          );
        columns.sequence = vectorFromArray(
          rows.map((r) => sequenceKey(r.sequence)),
          new Utf8(),
        );
      }
      if (name === "blocks") {
        for (const side of ["query", "subject"])
          for (const field of ["start", "end"]) {
            columns[side + field] = vectorFromArray(
              rows.map((r) => r[side][field]),
              new Float64(),
            );
            columns[side + field + "neg"] = vectorFromArray(
              rows.map((r) => (Object.is(r[side][field], -0) ? 1 : 0)),
              new Uint32(),
            );
          }
        for (const side of ["query", "subject"])
          columns[side + "sequence"] = vectorFromArray(
            rows.map((r) => sequenceKey(r[side].sequence)),
            new Utf8(),
          );
        for (const field of ["id", "orientation", "membershipCoverage"])
          columns[field] = vectorFromArray(
            rows.map((r) => orderKey(r[field])),
            new Utf8(),
          );
      }
      if (name === "anchorPairs")
        for (const side of ["query", "subject"])
          columns[side + "Ordinal"] = vectorFromArray(
            rows.map((r) => features.get(encode([r[side].annotationSetId, r[side].featureId]))),
            new Uint32(),
          );
      if (name === "observations" || name === "memberships")
        columns.pairOrdinal = vectorFromArray(
          rows.map((r) => pairs.get(r.pairId)),
          new Uint32(),
        );
      if (name === "memberships")
        columns.blockOrdinal = vectorFromArray(
          rows.map((r) => blocks.get(r.blockId)),
          new Uint32(),
        );
      yield {
        name,
        offset,
        rows: all.length,
        table: new Table(columns),
        collection: Array.isArray(value),
        auxiliary: false,
      };
    }
  }
  const observations = new Map(data.observations.map((o, i) => [o.id, i]));
  let ordinal = 0,
    chunk = [];
  const count = data.memberships.reduce((n, m) => n + m.observationIds.length, 0);
  const table = (rows) => ({
    name: "citations",
    offset: ordinal - rows.length,
    rows: count,
    collection: true,
    auxiliary: true,
    table: new Table({
      ordinal: vectorFromArray(
        rows.map((_, i) => ordinal - rows.length + i),
        new Uint32(),
      ),
      membershipOrdinal: vectorFromArray(
        rows.map((r) => r[0]),
        new Uint32(),
      ),
      observationOrdinal: vectorFromArray(
        rows.map((r) => r[1]),
        new Uint32(),
      ),
    }),
  });
  for (let i = 0; i < data.memberships.length; i++) {
    for (const id of data.memberships[i].observationIds) {
      chunk.push([i, observations.get(id)]);
      ordinal++;
      if (chunk.length === batchRows) {
        yield table(chunk);
        chunk = [];
      }
    }
  }
  if (chunk.length || !count) yield table(chunk);
}
export function canonicalTables(data) {
  const tables = new Map();
  for (const { name, table, collection, auxiliary } of canonicalTableBatches(
    data,
    undefined,
    Infinity,
  ))
    tables.set(name, { table, collection, auxiliary });
  return tables;
}
// Persisted projections are untrusted. Validate every query column (including
// citation ordinals) against the validated canonical payload before publication.
export function assertTableMapping(name, expected, actual, normalizeZero = false) {
  const mismatch = () => {
    throw new Error(`Persisted mapping mismatch: ${name}`);
  };
  if (actual.numRows !== expected.numRows || actual.numCols !== expected.numCols) mismatch();
  for (const field of expected.schema.fields) {
    const a = actual.getChild(field.name),
      e = expected.getChild(field.name);
    if (!a || a.type.toString() !== e.type.toString()) mismatch();
    for (let i = 0; i < e.length; i++) {
      const av = a.get(i),
        ev = e.get(i);
      if (!Object.is(av, ev) && !(normalizeZero && av === 0 && ev === 0)) mismatch();
    }
  }
}
export function arrowStore(tables, version = "17.0.0") {
  tables = new Map([...tables].filter(([, entry]) => !entry.auxiliary));
  const data = {};
  // getChild builds a Vector across every record batch. Cache only these column
  // wrappers, never decoded rows: per-row reconstruction must not be O(batches).
  const payloads = new Map(
    [...tables].map(([name, { table }]) => [name, table.getChild("payload")]),
  );
  const rows = (name, i) => deepFreeze(decode(payloads.get(name).get(i)));
  for (const [name, { table, collection }] of tables) {
    // One sparse proxy per collection. Recreating new Array(numRows) on every
    // d.features[i] / d.observations[i] access makes materialization quadratic
    // in allocated slots even though no decoded row cache is retained.
    const view = collection ? arrayView(table.numRows, (i) => rows(name, i)) : null;
    Object.defineProperty(data, name, {
      enumerable: true,
      get: () => (collection ? view : rows(name, 0)),
    });
  }
  const numeric = (name, field) => {
    const vector = tables.get(name).table.getChild(field);
    return arrayView(vector.length, (i) => vector.get(i));
  };
  const buffers = new Set();
  for (const { table } of tables.values())
    for (const field of table.schema.fields)
      for (const chunk of table.getChild(field.name).data)
        for (const buffer of chunk.buffers) if (buffer) buffers.add(buffer.buffer);
  return {
    data,
    snapshot: () =>
      deepFreeze(
        Object.fromEntries(
          [...tables].map(([name, { table, collection }]) => [
            name,
            collection
              ? Array.from({ length: table.numRows }, (_, i) => rows(name, i))
              : rows(name, 0),
          ]),
        ),
      ),
    bounds: {
      featureStart: numeric("features", "start"),
      featureEnd: numeric("features", "end"),
      queryStart: numeric("blocks", "querystart"),
      queryEnd: numeric("blocks", "queryend"),
      subjectStart: numeric("blocks", "subjectstart"),
      subjectEnd: numeric("blocks", "subjectend"),
    },
    inventory: {
      kind: "apache-arrow",
      version,
      tables: tables.size,
      uniqueBufferBytes: [...buffers].reduce((n, b) => n + b.byteLength, 0),
      rowCacheEntries: 0,
      coordinatePayloadMirror: true,
      algorithms: "shared indexed JS; bounds and materialized values read Arrow vectors",
    },
  };
}
export function createArrowCandidate() {
  return {
    ...core,
    prepareDataset(input, options = {}) {
      admitDataset(input);
      const checked = validatePrepareOptions(options);
      if (!checked.ok) return checked;
      if (Object.keys(checked.value).length)
        return failure(
          "invalid-options",
          "Arrow has one fixed storage configuration; omit row-store options.",
        );
      return prepareStoredDataset(input, (data) => arrowStore(canonicalTables(data)), options);
    },
    persist(input) {
      admitDataset(input);
      const validated = core.validateDataset(input);
      if (!validated.ok) return validated;
      return {
        ok: true,
        diagnostics: [],
        value: [...canonicalTables(validated.value)].map(
          ([name, { table, collection, auxiliary }]) => ({
            name,
            rows: table.numRows,
            collection,
            auxiliary: auxiliary ?? false,
            bytes: tableToIPC(table, "file"),
          }),
        ),
      };
    },
    load(artifacts) {
      admitArtifacts(artifacts);
      const tables = new Map(
        artifacts.map(({ name, collection, auxiliary, bytes }) => [
          name,
          { collection, auxiliary, table: tableFromIPC(new Uint8Array(bytes)) },
        ]),
      );
      for (const item of artifacts)
        if (tables.get(item.name).table.numRows !== item.rows)
          throw new Error("Persisted row count mismatch");
      assertFeatureCount(tables.get("features").table.numRows);
      const store = arrowStore(tables);
      const snapshot = store.snapshot();
      admitDataset(snapshot);
      const validated = core.validateDataset(snapshot);
      if (!validated.ok) return validated;
      for (const [name, { table }] of canonicalTables(validated.value))
        assertTableMapping(name, table, tables.get(name).table);
      return prepareStoredDataset(validated.value, () => store);
    },
  };
}
