import assert from "node:assert/strict";
import test from "node:test";
import * as core from "../dist/index.js";
import { tiny, broad, unwrap } from "./fixtures.mjs";
import { oracleRegions, oracleBlock, oracleSummary } from "./oracle.mjs";

test("Arrow-owned canonical input supplies full ordered evidence and survives caller mutation", async () => {
  const { createArrowCandidate } = await import("../adapters/arrow.mjs");
  const candidate = createArrowCandidate();
  const input = tiny();
  input.features[1].start = -0;
  input.features[0].label = "\ud800😀\u0000";
  input.provenance.transformations[0].options = JSON.parse(
    '{"__proto__":[null,{"2":"two","10":"ten"}]}',
  );
  input.provenance.transformations[0].options.zero = -0;
  const expected = structuredClone(input);
  const p = unwrap(await candidate.prepareDataset(input));
  input.features.length = 0;
  assert.deepEqual(unwrap(await candidate.exportSnapshot(p)), expected);
  assert.deepEqual(unwrap(await candidate.selectRegions(p, broad)), oracleRegions(expected, broad));
  assert.deepEqual(unwrap(await candidate.selectBlock(p, "b")), oracleBlock(expected, "b"));
  assert.deepEqual(unwrap(await candidate.summarizeDataset(p)), oracleSummary(expected));
  const reference = unwrap(core.prepareDataset(expected));
  assert.deepEqual(
    unwrap(await candidate.layoutParallel(p, { width: 1024, height: 400 })),
    unwrap(core.layoutParallel(reference, { width: 1024, height: 400 })),
  );
  const retained = unwrap(await candidate.selectRegionHandle(p, broad));
  unwrap(await candidate.disposePrepared(p));
  assert.deepEqual(
    unwrap(await candidate.materializeSelection(retained)),
    oracleRegions(expected, broad),
  );
  unwrap(await candidate.disposeSelection(retained));
  assert.equal((await candidate.selectRegions(p, broad)).ok, false);
  core.disposePrepared(reference);
});

test("persisted Arrow rejects query columns inconsistent with canonical payload", async () => {
  const { createArrowCandidate } = await import("../adapters/arrow.mjs");
  const { tableFromIPC, tableToIPC } = await import("apache-arrow");
  const c = createArrowCandidate(),
    files = unwrap(c.persist(tiny()));
  const entry = files.find((f) => f.name === "features");
  const table = tableFromIPC(entry.bytes);
  table.getChild("start").set(0, 999);
  entry.bytes = tableToIPC(table, "file");
  assert.throws(() => c.load(files), /mapping/);
});

test("persisted Arrow input rejects an oversized declared dataset before decoding rows", async () => {
  const { createArrowCandidate } = await import("../adapters/arrow.mjs");
  const c = createArrowCandidate();
  const files = unwrap(c.persist(tiny()));
  const feature = files.find((f) => f.name === "features");
  feature.rows = 200001;
  assert.throws(() => c.load(files), /200000/);
});

test("Arrow detaches Buffer-backed persisted input including byte-offset views", async () => {
  const { createArrowCandidate } = await import("../adapters/arrow.mjs");
  const c = createArrowCandidate(),
    input = tiny();
  const files = unwrap(c.persist(input)).map((item) => {
    const backing = Buffer.alloc(item.bytes.byteLength + 16);
    const bytes = backing.subarray(8, backing.length - 8);
    bytes.set(item.bytes);
    return { ...item, bytes };
  });
  const p = unwrap(c.load(files));
  try {
    for (const item of files) item.bytes.fill(0);
    assert.deepEqual(unwrap(c.exportSnapshot(p)), input);
  } finally {
    c.disposePrepared(p);
  }
});

test("Arrow full snapshots share repeated immutable nested values only within the returned DTO", async () => {
  const { createArrowCandidate } = await import("../adapters/arrow.mjs"),
    { generateDataset, generateRequests } = await import("../consumers/generate.mjs"),
    input = generateDataset({ features: 200, profile: "evidence-heavy", seed: 11 }),
    candidate = createArrowCandidate(),
    prepared = unwrap(candidate.prepareDataset(input)),
    snapshot = unwrap(candidate.exportSnapshot(prepared)),
    selected = unwrap(candidate.selectRegions(prepared, generateRequests(input)[3]));
  try {
    assert.deepEqual(snapshot, input);
    assert.strictEqual(snapshot.features[0].sequence, snapshot.features[1].sequence);
    assert.strictEqual(snapshot.anchorPairs[0].query, snapshot.anchorPairs[100].query);
    assert.strictEqual(snapshot.observations[0].scores, snapshot.observations[28].scores);
    assert.strictEqual(
      snapshot.memberships[0].observationIds,
      snapshot.memberships[300].observationIds,
    );
    const repeated = new Map();
    let shared;
    for (const observation of selected.observations) {
      const key = JSON.stringify(observation.scores),
        previous = repeated.get(key);
      if (previous) {
        shared = [previous, observation];
        break;
      }
      repeated.set(key, observation);
    }
    assert.ok(shared);
    assert.strictEqual(shared[0].scores, shared[1].scores);
    assert.strictEqual(selected.observations[0].pairId, selected.pairs[0].id);
    assert.notStrictEqual(snapshot.features[0].sequence, input.features[0].sequence);
    assert.ok(Object.isFrozen(snapshot.features[0].sequence));
    assert.ok(Object.isFrozen(snapshot.observations[0].scores));
  } finally {
    candidate.disposePrepared(prepared);
  }
});

test("Arrow rejects row-storage factor options that do not describe its fixed mapping", async () => {
  const { createArrowCandidate } = await import("../adapters/arrow.mjs");
  const result = createArrowCandidate().prepareDataset(tiny(), {
    detail: { coordinates: "ordinary", keys: "cached" },
  });
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "invalid-options");
});
