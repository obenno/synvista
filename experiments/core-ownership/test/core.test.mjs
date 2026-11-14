import assert from "node:assert/strict";
import test from "node:test";
import { tiny, broad, unwrap } from "./fixtures.mjs";

test("independent same-label prepared instances never share mutable state or disposal", async () => {
  const c = await import("../dist/index.js"),
    left = tiny(),
    right = tiny();
  right.features[0].end = 13;
  const a = unwrap(c.prepareDataset(left, { ownership: "compact" }));
  const b = unwrap(c.prepareDataset(right, { ownership: "compact" }));
  assert.notEqual(a.fingerprint, b.fingerprint);
  assert.equal(unwrap(c.lookupFeature(a, { annotationSetId: "q", featureId: "z" })).end, 14);
  c.disposePrepared(a);
  assert.equal(unwrap(c.lookupFeature(b, { annotationSetId: "q", featureId: "z" })).end, 13);
  assert.equal(c.selectRegions(b, broad).ok, true);
  c.disposePrepared(b);
});

test("prepared row control returns indexed, ordered full region and declared block evidence", async () => {
  const core = await import("../dist/index.js");
  const data = tiny();
  const prepared = unwrap(core.prepareDataset(data));
  const region = unwrap(core.selectRegions(prepared, broad));
  assert.deepEqual(
    region.queryFeatures.map((f) => f.id),
    ["a", "unmatched", "z"],
  );
  assert.deepEqual(
    region.subjectFeatures.map((f) => f.id),
    ["a", "z"],
  );
  assert.deepEqual(
    region.pairs.map((p) => p.id),
    ["p2", "p1", "alt"],
  );
  assert.deepEqual(
    region.observations.map((o) => o.id),
    ["o2", "o1", "extra", "alternative"],
  );
  const block = unwrap(core.selectBlock(prepared, "b"));
  assert.deepEqual(
    block.memberships.map((m) => m.pairId),
    ["p1", "p2"],
  );
  assert.deepEqual(
    block.pairs.map((p) => p.id),
    ["p2", "p1"],
  );
  assert.deepEqual(
    block.observations.map((o) => o.id),
    ["o2", "o1"],
  );
  assert.deepEqual(block.relations, [
    { pairId: "p1", query: "contained", subject: "contained" },
    { pairId: "p2", query: "overlapping", subject: "outside" },
  ]);
  const summary = unwrap(core.summarizeDataset(prepared));
  assert.deepEqual(summary.counts, {
    features: 5,
    pairs: 3,
    observations: 4,
    blocks: 2,
    memberships: 3,
  });
  assert.deepEqual(summary.query[0].observedExtent, { start: 0, end: 14 });
  assert.deepEqual(summary.subject[0].displayDomain, { start: 20, end: 40 });
  assert.equal(
    unwrap(core.lookupFeature(prepared, { annotationSetId: "q", featureId: "a" })).start,
    0,
  );
  assert.deepEqual(unwrap(core.exportSnapshot(prepared)), data);
  assert.match(prepared.fingerprint, /^[a-f0-9]{64}$/);
});

test("compact selections pin their revision after prepared disposal and disposal is permanent", async () => {
  const c = await import("../dist/index.js");
  const input = tiny(),
    p = unwrap(c.prepareDataset(input));
  const selected = unwrap(c.selectRegionHandle(p, broad));
  assert.deepEqual(unwrap(c.selectionCounts(selected)), {
    queryFeatures: 3,
    subjectFeatures: 2,
    pairs: 3,
    observations: 4,
  });
  const full = unwrap(c.materializeSelection(selected));
  const inspection = unwrap(c.inspectSelection(selected));
  assert.deepEqual(inspection.totals, {
    queryFeatures: 3,
    subjectFeatures: 2,
    pairs: 3,
    observations: 4,
  });
  assert.equal(inspection.truncated, false);
  assert.equal(c.disposePrepared(p).ok, true);
  assert.equal(c.disposePrepared(p).ok, true);
  assert.equal(c.selectRegions(p, broad).diagnostics[0].code, "invalid-prepared");
  assert.deepEqual(unwrap(c.materializeSelection(selected)), full);
  assert.equal(c.disposeSelection(selected).ok, true);
  assert.equal(c.disposeSelection(selected).ok, true);
  assert.equal(c.materializeSelection(selected).diagnostics[0].code, "invalid-selection");
  assert.deepEqual(
    full.queryFeatures.map((f) => f.id),
    ["a", "unmatched", "z"],
  );
  const p2 = unwrap(c.prepareDataset(input)),
    s2 = unwrap(c.selectRegionHandle(p2, broad));
  c.disposeSelection(s2);
  assert.equal(c.selectRegions(p2, broad).ok, true);
  c.disposePrepared(p2);
});

test("direct counts avoid result materialization; bounded inspection reports exact totals and truncation", async () => {
  const c = await import("../dist/index.js"),
    input = tiny();
  input.features.push(
    ...Array.from({ length: 30 }, (_, i) => ({ ...input.features[0], id: `extra${i}` })),
  );
  input.observations.push(
    ...Array.from({ length: 60 }, (_, i) => ({ ...input.observations[1], id: `extra${i}` })),
  );
  const p = unwrap(c.prepareDataset(input));
  assert.deepEqual(unwrap(c.countRegions(p, broad)), {
    queryFeatures: 33,
    subjectFeatures: 2,
    pairs: 3,
    observations: 64,
  });
  const selected = unwrap(c.selectRegionHandle(p, broad)),
    details = unwrap(c.inspectSelection(selected));
  assert.equal(details.queryFeatures.length, 25);
  assert.equal(details.observations.length, 50);
  assert.equal(details.totals.observations, 64);
  assert.equal(details.truncated, true);
  assert.equal(details.observations[0].id, "o2");
});

test("block handles retain declared evidence with matched selected-ordinal ownership", async () => {
  const c = await import("../dist/index.js"),
    p = unwrap(c.prepareDataset(tiny(), { stores: { selections: "typed" } }));
  const expected = unwrap(c.selectBlock(p, "b")),
    selected = unwrap(c.selectBlockHandle(p, "b"));
  c.disposePrepared(p);
  assert.deepEqual(unwrap(c.materializeBlockSelection(selected)), expected);
  assert.equal(c.materializeSelection(selected).diagnostics[0].code, "invalid-selection");
  c.disposeSelection(selected);
  assert.equal(c.materializeBlockSelection(selected).ok, false);
});
