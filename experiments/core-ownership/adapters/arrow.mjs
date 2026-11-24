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
import {
  encode,
  decodeBytes,
  matchesEncodedBytes,
  orderKey,
  sequenceKey,
  arrayView,
} from "./encoding.mjs";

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
const fieldTypes = Object.freeze({
  ordinal: "Uint32",
  payload: "Utf8",
  start: "Float64",
  end: "Float64",
  startneg: "Uint32",
  endneg: "Uint32",
  id: "Utf8",
  annotationSetId: "Utf8",
  sequence: "Utf8",
  querystart: "Float64",
  queryend: "Float64",
  subjectstart: "Float64",
  subjectend: "Float64",
  querystartneg: "Uint32",
  queryendneg: "Uint32",
  subjectstartneg: "Uint32",
  subjectendneg: "Uint32",
  querysequence: "Utf8",
  subjectsequence: "Utf8",
  orientation: "Utf8",
  membershipCoverage: "Utf8",
  queryOrdinal: "Uint32",
  subjectOrdinal: "Uint32",
  pairOrdinal: "Uint32",
  blockOrdinal: "Uint32",
  membershipOrdinal: "Uint32",
  observationOrdinal: "Uint32",
});
const canonicalFields = (name) => {
  const fields = ["ordinal", "payload"];
  if (name === "features")
    fields.push("start", "end", "startneg", "endneg", "id", "annotationSetId", "sequence");
  if (name === "blocks")
    fields.push(
      "querystart",
      "querystartneg",
      "queryend",
      "queryendneg",
      "subjectstart",
      "subjectstartneg",
      "subjectend",
      "subjectendneg",
      "querysequence",
      "subjectsequence",
      "id",
      "orientation",
      "membershipCoverage",
    );
  if (name === "anchorPairs") fields.push("queryOrdinal", "subjectOrdinal");
  if (name === "observations" || name === "memberships") fields.push("pairOrdinal");
  if (name === "memberships") fields.push("blockOrdinal");
  return fields;
};
const mismatch = (name) => {
  throw new Error(`Persisted mapping mismatch: ${name}`);
};
const columns = (name, table, fields) => {
  if (
    table.numCols !== fields.length ||
    table.schema.fields.some(
      (field, i) => field.name !== fields[i] || field.type.toString() !== fieldTypes[field.name],
    )
  )
    mismatch(name);
  return Object.fromEntries(fields.map((field) => [field, table.getChild(field)]));
};
const same = (name, actual, expected) => {
  if (!Object.is(actual, expected)) mismatch(name);
};
const utf8Rows = (name, vector) => {
  let chunkIndex = 0,
    chunkStart = 0;
  return (ordinal) => {
    if (ordinal < chunkStart) {
      chunkIndex = 0;
      chunkStart = 0;
    }
    while (
      chunkIndex < vector.data.length &&
      ordinal >= chunkStart + vector.data[chunkIndex].length
    ) {
      chunkStart += vector.data[chunkIndex].length;
      chunkIndex++;
    }
    const data = vector.data[chunkIndex];
    if (!data || ordinal < chunkStart) mismatch(name);
    const row = data.offset + ordinal - chunkStart,
      start = data.valueOffsets[row],
      end = data.valueOffsets[row + 1];
    if (start === undefined || end === undefined) mismatch(name);
    return data.values.subarray(start, end);
  };
};

// Validate reopened vectors directly against the already validated canonical rows.
// This keeps the full projection contract while avoiding a second set of expected
// Arrow vectors and their relation maps during stored preparation.
export function assertCanonicalTables(data, tables, indexes) {
  indexes ??= {
    features: new Map(
      data.features.map((row, i) => [JSON.stringify([row.annotationSetId, row.id]), i]),
    ),
    pairs: new Map(data.anchorPairs.map((row, i) => [row.id, i])),
    blocks: new Map(data.blocks.map((row, i) => [row.id, i])),
    observations: new Map(data.observations.map((row, i) => [row.id, i])),
  };
  for (const [name, value] of Object.entries(data)) {
    const rows = Array.isArray(value) ? value : [value],
      table = tables.get(name)?.table,
      fields = canonicalFields(name);
    if (!table || table.numRows !== rows.length) mismatch(name);
    const projected = columns(name, table, fields),
      payloadBytes = utf8Rows(name, projected.payload);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      same(name, projected.ordinal.get(i), i);
      if (!matchesEncodedBytes(row, payloadBytes(i))) mismatch(name);
      if (name === "features") {
        same(name, projected.start.get(i), row.start);
        same(name, projected.end.get(i), row.end);
        same(name, projected.startneg.get(i), Object.is(row.start, -0) ? 1 : 0);
        same(name, projected.endneg.get(i), Object.is(row.end, -0) ? 1 : 0);
        same(name, projected.id.get(i), orderKey(row.id));
        same(name, projected.annotationSetId.get(i), orderKey(row.annotationSetId));
        same(name, projected.sequence.get(i), sequenceKey(row.sequence));
      } else if (name === "blocks") {
        for (const side of ["query", "subject"]) {
          for (const field of ["start", "end"]) {
            const column = side + field;
            same(name, projected[column].get(i), row[side][field]);
            same(name, projected[column + "neg"].get(i), Object.is(row[side][field], -0) ? 1 : 0);
          }
          same(name, projected[side + "sequence"].get(i), sequenceKey(row[side].sequence));
        }
        same(name, projected.id.get(i), orderKey(row.id));
        same(name, projected.orientation.get(i), orderKey(row.orientation));
        same(name, projected.membershipCoverage.get(i), orderKey(row.membershipCoverage));
      } else if (name === "anchorPairs") {
        same(
          name,
          projected.queryOrdinal.get(i),
          indexes.features.get(JSON.stringify([row.query.annotationSetId, row.query.featureId])),
        );
        same(
          name,
          projected.subjectOrdinal.get(i),
          indexes.features.get(
            JSON.stringify([row.subject.annotationSetId, row.subject.featureId]),
          ),
        );
      } else if (name === "observations")
        same(name, projected.pairOrdinal.get(i), indexes.pairs.get(row.pairId));
      else if (name === "memberships") {
        same(name, projected.pairOrdinal.get(i), indexes.pairs.get(row.pairId));
        same(name, projected.blockOrdinal.get(i), indexes.blocks.get(row.blockId));
      }
    }
  }
  const citation = tables.get("citations")?.table,
    count = data.memberships.reduce((n, membership) => n + membership.observationIds.length, 0),
    projected = citation
      ? columns("citations", citation, ["ordinal", "membershipOrdinal", "observationOrdinal"])
      : null;
  if (!citation || citation.numRows !== count) mismatch("citations");
  let ordinal = 0;
  data.memberships.forEach((membership, membershipOrdinal) => {
    for (const observationId of membership.observationIds) {
      same("citations", projected.ordinal.get(ordinal), ordinal);
      same("citations", projected.membershipOrdinal.get(ordinal), membershipOrdinal);
      same(
        "citations",
        projected.observationOrdinal.get(ordinal),
        indexes.observations.get(observationId),
      );
      ordinal++;
    }
  });
}
export function arrowStore(tables, version = "17.0.0") {
  const citations = tables.get("citations")?.table,
    citationMemberships = citations?.getChild("membershipOrdinal"),
    citationObservations = citations?.getChild("observationOrdinal");
  tables = new Map([...tables].filter(([, entry]) => !entry.auxiliary));
  const data = {};
  // getChild builds a Vector across every record batch. Cache only these column
  // wrappers, never decoded rows: per-row reconstruction must not be O(batches).
  const payloads = new Map(
    [...tables].map(([name, { table }]) => [name, table.getChild("payload")]),
  );
  const payloadBytes = new Map(
    [...payloads].map(([name, vector]) => [name, utf8Rows(name, vector)]),
  );
  const relationColumns = Object.freeze({
    pairQuery: tables.get("anchorPairs")?.table.getChild("queryOrdinal"),
    pairSubject: tables.get("anchorPairs")?.table.getChild("subjectOrdinal"),
    observationPair: tables.get("observations")?.table.getChild("pairOrdinal"),
    membershipPair: tables.get("memberships")?.table.getChild("pairOrdinal"),
    membershipBlock: tables.get("memberships")?.table.getChild("blockOrdinal"),
  });
  const omittedPairEndpoints = new Set(["query", "subject"]),
    omittedObservationRelation = new Set(["pairId"]),
    omittedMembershipRelations = new Set(["pairId", "blockId", "observationIds"]);
  const snapshotPools = (full = false) => ({
    sequences: new Map(),
    groups: new Map(),
    stringArrays: new Map(),
    scores: new Map(),
    featureRefs: null,
    pairSourceRecords: full ? null : [],
    pairSourceRecordSet: full
      ? null
      : new Uint8Array(tables.get("anchorPairs")?.table.numRows ?? 0),
    pairSourceRecordOrdinals: full
      ? new Uint32Array(tables.get("anchorPairs")?.table.numRows ?? 0)
      : null,
    pairObservationIds: full ? null : [],
    pairObservationIdsSet: full
      ? null
      : new Uint8Array(tables.get("anchorPairs")?.table.numRows ?? 0),
    pairMembershipOrdinals: full
      ? new Uint32Array(tables.get("anchorPairs")?.table.numRows ?? 0)
      : null,
    citationOffsets:
      full && citationMemberships
        ? (() => {
            const offsets = new Uint32Array((tables.get("memberships")?.table.numRows ?? 0) + 1);
            for (let i = 0; i < citationMemberships.length; i++) {
              const membership = citationMemberships.get(i);
              if (membership >= offsets.length - 1) throw new Error("Persisted citation mismatch");
              offsets[membership + 1]++;
            }
            for (let i = 1; i < offsets.length; i++) offsets[i] += offsets[i - 1];
            return offsets;
          })()
        : null,
    smallStrings: new Map(),
  });
  const pooledString = (root, value) => {
    const existing = root.get(value);
    if (existing !== undefined) return existing;
    root.set(value, value);
    return value;
  };
  const pooled2 = (root, first, second, value) => {
    let next = root.get(first);
    if (!next) root.set(first, (next = new Map()));
    const existing = next.get(second);
    if (existing !== undefined) return existing;
    next.set(second, value);
    return value;
  };
  const pooledArray = (root, keys, value) => {
    let node = root;
    for (const key of keys) {
      let next = node.get(key);
      if (!next) node.set(key, (next = new Map()));
      node = next;
    }
    const existing = node.get(keys.length);
    if (existing !== undefined) return existing;
    node.set(keys.length, value);
    return value;
  };
  const pooledScores = (root, scores, value) => {
    let node = root;
    const descend = (key) => {
      let next = node.get(key);
      if (!next) node.set(key, (next = new Map()));
      node = next;
    };
    for (const score of scores) {
      descend(score.raw);
      descend(score.definitionId);
      descend(score.numericValue);
    }
    const existing = node.get(scores.length);
    if (existing !== undefined) return existing;
    node.set(scores.length, value);
    return value;
  };
  const intern = (name, row, pools, snapshot, ordinal) => {
    if (!pools) return row;
    const sequence = (value) => pooled2(pools.sequences, value.assemblyId, value.sequenceId, value),
      group = (value) => pooled2(pools.groups, value.sourceId, value.groupId, value),
      strings = (value) => pooledArray(pools.stringArrays, value, value),
      scores = (value) => pooledScores(pools.scores, value, value);
    if (name === "features") {
      row.sequence = sequence(row.sequence);
      row.annotationSetId = pooledString(pools.smallStrings, row.annotationSetId);
      row.kind = pooledString(pools.smallStrings, row.kind);
      row.strand = pooledString(pools.smallStrings, row.strand);
    } else if (name === "anchorPairs") {
      if (relationColumns.pairQuery && relationColumns.pairSubject) {
        pools.featureRefs ??= [];
        for (const [side, column] of [
          ["query", relationColumns.pairQuery],
          ["subject", relationColumns.pairSubject],
        ]) {
          const featureOrdinal = column.get(ordinal),
            source = snapshot.features?.[featureOrdinal];
          if (!source && !row[side]) throw new Error("Persisted feature relation mismatch");
          row[side] = pools.featureRefs[featureOrdinal] ??= source
            ? { annotationSetId: source.annotationSetId, featureId: source.id }
            : row[side];
        }
      }
    } else if (name === "observations") {
      if (snapshot.anchorPairs && relationColumns.observationPair) {
        const pairOrdinal = relationColumns.observationPair.get(ordinal);
        row.pairId = snapshot.anchorPairs[pairOrdinal].id;
        if (pools.pairSourceRecordOrdinals) {
          const first = pools.pairSourceRecordOrdinals[pairOrdinal];
          if (!first) pools.pairSourceRecordOrdinals[pairOrdinal] = ordinal + 1;
          else if (row.sourceRecord === snapshot.observations[first - 1].sourceRecord)
            row.sourceRecord = snapshot.observations[first - 1].sourceRecord;
        } else if (!pools.pairSourceRecordSet[pairOrdinal]) {
          pools.pairSourceRecords[pairOrdinal] = row.sourceRecord;
          pools.pairSourceRecordSet[pairOrdinal] = 1;
        } else if (row.sourceRecord === pools.pairSourceRecords[pairOrdinal])
          row.sourceRecord = pools.pairSourceRecords[pairOrdinal];
      }
      row.sourceId = pooledString(pools.smallStrings, row.sourceId);
      if (row.sourceGroup) row.sourceGroup = group(row.sourceGroup);
      row.tags = strings(row.tags);
      row.scores = scores(row.scores);
    } else if (name === "blocks") {
      row.orientation = pooledString(pools.smallStrings, row.orientation);
      row.membershipCoverage = pooledString(pools.smallStrings, row.membershipCoverage);
      row.query.sequence = sequence(row.query.sequence);
      row.subject.sequence = sequence(row.subject.sequence);
      row.sourceIds = strings(row.sourceIds);
      for (const metric of row.metrics) metric.sourceIds = strings(metric.sourceIds);
    } else if (name === "memberships") {
      const pairOrdinal = relationColumns.membershipPair?.get(ordinal);
      if (snapshot.anchorPairs && pairOrdinal !== undefined)
        row.pairId = snapshot.anchorPairs[pairOrdinal].id;
      if (snapshot.blocks && relationColumns.membershipBlock)
        row.blockId = snapshot.blocks[relationColumns.membershipBlock.get(ordinal)].id;
      if (snapshot.observations && citationMemberships && citationObservations) {
        if (!row.observationIds && pools.citationOffsets) {
          const start = pools.citationOffsets[ordinal],
            end = pools.citationOffsets[ordinal + 1];
          row.observationIds = new Array(end - start);
          for (let i = start; i < end; i++) {
            if (citationMemberships.get(i) !== ordinal)
              throw new Error("Persisted citation mapping mismatch");
            row.observationIds[i - start] = snapshot.observations[citationObservations.get(i)].id;
          }
        }
        for (let i = 0; i < row.observationIds.length; i++) {
          if (!pools.citationOffsets) {
            if (citationMemberships.get(pools.citationOffset) !== ordinal)
              throw new Error("Persisted citation mapping mismatch");
            row.observationIds[i] =
              snapshot.observations[citationObservations.get(pools.citationOffset)].id;
            pools.citationOffset++;
          }
        }
      }
      if (snapshot.anchorPairs && pairOrdinal !== undefined) {
        if (pools.pairMembershipOrdinals) {
          const first = pools.pairMembershipOrdinals[pairOrdinal];
          if (!first) pools.pairMembershipOrdinals[pairOrdinal] = ordinal + 1;
          else {
            const existing = snapshot.memberships[first - 1].observationIds;
            if (
              existing.length === row.observationIds.length &&
              existing.every((id, index) => id === row.observationIds[index])
            )
              row.observationIds = existing;
          }
        } else if (!pools.pairObservationIdsSet[pairOrdinal]) {
          pools.pairObservationIds[pairOrdinal] = row.observationIds;
          pools.pairObservationIdsSet[pairOrdinal] = 1;
        } else {
          const existing = pools.pairObservationIds[pairOrdinal];
          if (
            existing.length === row.observationIds.length &&
            existing.every((id, index) => id === row.observationIds[index])
          )
            row.observationIds = existing;
        }
      }
    } else if (name === "sourceMappings") {
      row.sourceGroup = group(row.sourceGroup);
    }
    return row;
  };
  const rows = (name, i, pools, snapshot = {}, full = false) => {
    const omitted =
      name === "anchorPairs" && snapshot.features
        ? omittedPairEndpoints
        : name === "observations" && snapshot.anchorPairs
          ? omittedObservationRelation
          : name === "memberships" && full
            ? omittedMembershipRelations
            : undefined;
    return deepFreeze(
      intern(name, decodeBytes(payloadBytes.get(name)(i), omitted), pools, snapshot, i),
    );
  };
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
    materializeRows: (name, ordinals) => {
      const pools = snapshotPools();
      return Array.from(ordinals, (ordinal) => rows(name, ordinal, pools));
    },
    materializeSelection: (query, subject, pairs, observations) => {
      const pools = snapshotPools(),
        snapshot = { features: [], anchorPairs: [] };
      const materialize = (name, ordinals, target) =>
        Array.from(ordinals, (ordinal) => {
          if (target[ordinal]) return target[ordinal];
          const row = rows(name, ordinal, pools, snapshot);
          target[ordinal] = row;
          return row;
        });
      return {
        queryFeatures: materialize("features", query, snapshot.features),
        subjectFeatures: materialize("features", subject, snapshot.features),
        pairs: materialize("anchorPairs", pairs, snapshot.anchorPairs),
        observations: Array.from(observations, (ordinal) =>
          rows("observations", ordinal, pools, snapshot),
        ),
      };
    },
    snapshot: () => {
      const pools = { ...snapshotPools(true), citationOffset: 0 },
        snapshot = {};
      for (const [name, { table, collection }] of tables) {
        if (!collection) snapshot[name] = rows(name, 0, pools, snapshot);
        else {
          const values = new Array(table.numRows);
          snapshot[name] = values;
          for (let i = 0; i < values.length; i++) values[i] = rows(name, i, pools, snapshot, true);
        }
      }
      if (
        citationMemberships &&
        !pools.citationOffsets &&
        pools.citationOffset !== citationMemberships.length
      )
        throw new Error("Persisted citation mapping mismatch");
      return deepFreeze(snapshot);
    },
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
