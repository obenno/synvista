import assert from "node:assert/strict";
import test from "node:test";
import { tiny, broad, unwrap } from "./fixtures.mjs";
import { oracleRegions, oracleBlock, oracleSummary } from "./oracle.mjs";
import { openDatabase } from "../adapters/duckdb-node.mjs";

test("Parquet database executes ordered region and declared evidence queries with exact round trips", async () => {
  const { createParquetCandidate } = await import("../adapters/parquet.mjs");
  const c = createParquetCandidate(openDatabase);
  const input = tiny();
  input.features[1].start = -0;
  input.features[0].label = "\ud800😀\u0000";
  input.provenance.transformations[0].options.neg = -0;
  const expected = structuredClone(input);
  const request = structuredClone(broad);
  request.query.sequence = { sequenceId: "chr", assemblyId: "a" };
  const p = unwrap(await c.prepareDataset(input));
  try {
    input.features.length = 0;
    assert.deepEqual(unwrap(await c.exportSnapshot(p)), expected);
    assert.deepEqual(unwrap(await c.selectRegions(p, broad)), oracleRegions(expected, broad));
    assert.deepEqual(unwrap(await c.selectRegions(p, request)), oracleRegions(expected, request));
    assert.deepEqual(unwrap(await c.selectBlock(p, "b")), oracleBlock(expected, "b"));
    assert.deepEqual(unwrap(await c.summarizeDataset(p)), oracleSummary(expected));
    assert.deepEqual(unwrap(await c.countRegions(p, broad)), {
      queryFeatures: 3,
      subjectFeatures: 2,
      pairs: 3,
      observations: 4,
    });
    const s = unwrap(await c.selectRegionHandle(p, broad));
    unwrap(await c.disposePrepared(p));
    assert.deepEqual(unwrap(await c.materializeSelection(s)), oracleRegions(expected, broad));
    unwrap(await c.disposeSelection(s));
    assert.equal((await c.selectRegions(p, broad)).ok, false);
  } finally {
    await c.disposePrepared(p);
  }
});

test("persisted Parquet rejects citation indexes inconsistent with canonical evidence", async () => {
  const { createParquetCandidate } = await import("../adapters/parquet.mjs");
  const c = createParquetCandidate(openDatabase);
  const artifacts = unwrap(await c.persist(tiny()));
  const entry = artifacts.find((f) => f.name === "citations");
  const db = await openDatabase();
  try {
    await db.register("input.parquet", entry.bytes);
    await db.register("output.parquet", new Uint8Array());
    await db.query(
      "COPY (SELECT * REPLACE (999::UINTEGER AS \"observationOrdinal\") FROM read_parquet('input.parquet')) TO 'output.parquet' (FORMAT PARQUET, USE_TMP_FILE false)",
    );
    entry.bytes = await db.file("output.parquet");
  } finally {
    await db.close();
  }
  await assert.rejects(async () => {
    const loaded = await c.load(artifacts);
    if (loaded.ok) await c.disposePrepared(loaded.value);
  }, /mapping/);
});

test("Parquet loading owns delivered bytes before asynchronous engine startup", async () => {
  const { createParquetCandidate } = await import("../adapters/parquet.mjs");
  const c = createParquetCandidate(openDatabase),
    input = tiny();
  const artifacts = unwrap(await c.persist(input)).map((item) => {
    const backing = Buffer.alloc(item.bytes.byteLength + 16);
    const bytes = backing.subarray(8, backing.length - 8);
    bytes.set(item.bytes);
    return { ...item, bytes };
  });
  const loading = c.load(artifacts);
  for (const item of artifacts) item.bytes.fill(0);
  const p = unwrap(await loading);
  try {
    assert.deepEqual(unwrap(await c.exportSnapshot(p)), input);
  } finally {
    await c.disposePrepared(p);
  }
});

test("invalid Parquet lookup returns deeply immutable diagnostics", async () => {
  const { createParquetCandidate } = await import("../adapters/parquet.mjs");
  const c = createParquetCandidate(openDatabase),
    p = unwrap(await c.prepareDataset(tiny()));
  try {
    const result = await c.lookupFeature(p, {});
    assert.equal(result.ok, false);
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.diagnostics));
    assert.ok(Object.isFrozen(result.diagnostics[0].path));
    assert.throws(() => result.diagnostics[0].path.push("tampered"), TypeError);
  } finally {
    await c.disposePrepared(p);
  }
});

test("accepted Parquet work pins the revision across overlapping disposal", async () => {
  const { createParquetCandidate } = await import("../adapters/parquet.mjs");
  const c = createParquetCandidate(openDatabase),
    input = tiny(),
    p = unwrap(await c.prepareDataset(input));
  const selecting = c.selectRegionHandle(p, broad);
  const [selected] = await Promise.all([selecting, c.disposePrepared(p)]);
  const s = unwrap(selected);
  const materializing = c.materializeSelection(s);
  const [materialized] = await Promise.all([materializing, c.disposeSelection(s)]);
  assert.deepEqual(unwrap(materialized), oracleRegions(input, broad));
  assert.equal((await c.selectRegionHandle(p, broad)).ok, false);
  assert.equal((await c.materializeSelection(s)).ok, false);
});

test("Parquet rejects row construction and store options instead of silently ignoring them", async () => {
  const { createParquetCandidate } = await import("../adapters/parquet.mjs");
  const c = createParquetCandidate(openDatabase);
  const result = await c.prepareDataset(tiny(), { ownership: "rows", construction: "descriptor" });
  if (result.ok) await c.disposePrepared(result.value);
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "invalid-options");
});

test("Parquet uses scalar SQL counts and query-descriptor selection handles", async () => {
  const { createParquetCandidate } = await import("../adapters/parquet.mjs");
  let queries = 0;
  const c = createParquetCandidate(async () => {
    const db = await openDatabase();
    return {
      ...db,
      query(sql) {
        queries++;
        return db.query(sql);
      },
    };
  });
  const p = unwrap(await c.prepareDataset(tiny()));
  try {
    queries = 0;
    assert.deepEqual(unwrap(await c.countRegions(p, broad)), {
      queryFeatures: 3,
      subjectFeatures: 2,
      pairs: 3,
      observations: 4,
    });
    assert.equal(queries, 1);

    queries = 0;
    const region = unwrap(await c.selectRegionHandle(p, broad));
    assert.equal(queries, 0);
    queries = 0;
    assert.deepEqual(unwrap(await c.selectionCounts(region)), {
      queryFeatures: 3,
      subjectFeatures: 2,
      pairs: 3,
      observations: 4,
    });
    assert.equal(queries, 1);
    unwrap(await c.disposeSelection(region));

    queries = 0;
    const block = unwrap(await c.selectBlockHandle(p, "b"));
    assert.equal(queries, 1);
    unwrap(await c.disposeSelection(block));
  } finally {
    await c.disposePrepared(p);
  }
});
