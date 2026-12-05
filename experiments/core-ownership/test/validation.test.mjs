import assert from "node:assert/strict";
import test from "node:test";
import { tiny, unwrap } from "./fixtures.mjs";

test("resource admission distinguishes ordinal exhaustion and deeply nested JSON without large allocation", async () => {
  const { validateDataset, resourceLimits } = await import("../dist/index.js");
  const sparse = tiny();
  sparse.observations = new Array(0xffff_ffff);
  assert.equal(validateDataset(sparse).diagnostics[0].code, "resource-limit");
  assert.equal(resourceLimits.collectionRows, 8_000_000);
  for (const [extra, accepted] of [
    [123, true],
    [124, false],
  ]) {
    const data = tiny();
    let node = data.provenance.transformations[0].options;
    for (let i = 0; i < extra; i++) node = node.child = {};
    node.leaf = null;
    const result = validateDataset(data);
    assert.equal(result.ok, accepted);
    if (!accepted) assert.equal(result.diagnostics[0].code, "resource-limit");
  }
});

test("SHA-256 metadata requires exactly 64 hexadecimal code units", async () => {
  const { validateDataset } = await import("../dist/index.js");
  for (const suffix of ["", "\n", "\r", "\r\n", "g"]) {
    const data = tiny();
    data.sources[0].sha256 = "aB".repeat(32) + suffix;
    assert.equal(validateDataset(data).ok, suffix === "", JSON.stringify(suffix));
  }
});

test("full canonical validation preserves all evidence and detaches immutable rows", async () => {
  const { validateDataset } = await import("../dist/index.js");
  const input = tiny();
  const snapshot = unwrap(validateDataset(input));
  assert.deepEqual(snapshot, input);
  input.features[0].start = 99;
  assert.equal(snapshot.features[0].start, 8);
  assert.throws(() => {
    snapshot.features[0].start = 3;
  }, TypeError);
  assert.throws(() => {
    snapshot.provenance.transformations[0].options.nested.push(2);
  }, TypeError);
});

test("owned detachment preserves repeated immutable subtrees without preserving caller ownership", async () => {
  const { validateDataset } = await import("../dist/index.js"),
    { generateDataset } = await import("../consumers/generate.mjs"),
    input = generateDataset({ features: 200, profile: "evidence-heavy", seed: 11 }),
    owned = unwrap(validateDataset(input, "dense"));
  assert.notStrictEqual(owned.features[0].sequence, input.features[0].sequence);
  assert.strictEqual(owned.features[0].sequence, owned.features[1].sequence);
  assert.strictEqual(owned.observations[0].scores, owned.observations[28].scores);
  assert.ok(Object.isFrozen(owned.features[0].sequence));
  assert.ok(Object.isFrozen(owned.observations[0].scores));
});

test("resource failures and bounded multi-error diagnostics are distinct from invalid biology", async () => {
  const { validateDataset, resourceLimits } = await import("../dist/index.js");
  const input = tiny();
  input.features[0].start = 14;
  input.anchorPairs.push({ ...input.anchorPairs[0], id: "duplicate-endpoints" });
  input.memberships[0].observationIds = ["missing"];
  const result = validateDataset(input);
  assert.equal(result.ok, false);
  assert.deepEqual(
    result.diagnostics.map((d) => [d.code, d.path]),
    [
      ["invalid-interval", ["features", 0, "end"]],
      ["duplicate-pair", ["anchorPairs", 3]],
      ["unresolved-reference", ["memberships", 0, "observationIds", 0]],
    ],
  );
  assert.deepEqual(result.diagnostics[0].record, { collection: "features", index: 0, id: "z" });
  const nested = tiny();
  let options = nested.provenance.transformations[0].options;
  for (let i = 0; i < resourceLimits.depth + 1; i++) {
    options.child = {};
    options = options.child;
  }
  assert.equal(validateDataset(nested).diagnostics[0].code, "resource-limit");
  const many = tiny();
  many.features = Array.from({ length: 1200 }, () => ({ ...many.features[0], start: -1 }));
  assert.equal(validateDataset(many).diagnostics.length, resourceLimits.diagnostics);
  assert.equal(validateDataset(many).diagnostics.at(-1).code, "resource-limit");
});

test("strict input does not invoke accessors or erase undefined, sparse arrays or reserved keys", async () => {
  const { validateDataset } = await import("../dist/index.js");
  let calls = 0;
  const getter = tiny();
  Object.defineProperty(getter.features[0], "label", {
    enumerable: true,
    get() {
      calls++;
      return "hidden";
    },
  });
  assert.equal(validateDataset(getter).ok, false);
  assert.equal(calls, 0);
  for (const mutate of [
    (d) => {
      d.assemblies[0].label = undefined;
    },
    (d) => {
      delete d.assemblies[0].accession;
    },
    (d) => {
      d.features[0].unexpected = 1;
    },
    (d) => {
      d.features[0].start = Infinity;
    },
    (d) => {
      delete d.features[1];
    },
    (d) => {
      d.features.extra = 1;
    },
    (d) => {
      d.provenance.transformations[0].options.cycle = d;
    },
    (d) => {
      d.provenance.transformations[0].options.fn = () => 1;
    },
  ]) {
    const data = tiny();
    mutate(data);
    assert.equal(validateDataset(data).ok, false);
  }
  const data = tiny();
  data.provenance.transformations[0].options = JSON.parse(
    '{"__proto__":{"constructor":["\\ud800",null]},"10":2,"2":1}',
  );
  assert.deepEqual(unwrap(validateDataset(data)), data);
});

test("every S1 reference namespace and duplicate identity is enforced", async () => {
  const { validateDataset } = await import("../dist/index.js");
  const cases = [
    ["assemblies", (d) => d.assemblies.push({ ...d.assemblies[0] }), "duplicate-id"],
    ["sequences", (d) => d.sequences.push({ ...d.sequences[0] }), "duplicate-id"],
    ["annotationSets", (d) => (d.annotationSets[0].assemblyId = "absent"), "unresolved-reference"],
    ["comparison", (d) => (d.comparison.query.annotationSetId = "absent"), "unresolved-reference"],
    ["features", (d) => (d.features[0].annotationSetId = "absent"), "unresolved-reference"],
    ["anchorPairs", (d) => (d.anchorPairs[0].subject.featureId = "absent"), "unresolved-reference"],
    ["observations", (d) => (d.observations[0].sourceId = "absent"), "unresolved-reference"],
    ["blocks", (d) => (d.blocks[0].sourceIds = ["absent"]), "unresolved-reference"],
    ["memberships", (d) => (d.memberships[0].pairId = "absent"), "unresolved-reference"],
    ["sourceGroups", (d) => (d.sourceGroups[0].sourceId = "absent"), "unresolved-reference"],
    ["sourceMappings", (d) => (d.sourceMappings[0].blockIds = ["absent"]), "unresolved-reference"],
    ["observations", (d) => (d.observations[0].scores[0].definitionId = null), "invalid-score"],
    ["memberships", (d) => (d.blocks[0].membershipCoverage = "unavailable"), "invalid-membership"],
    ["features", (d) => (d.sequences[0].length = 5), "out-of-bounds"],
    [
      "provenance",
      (d) => (d.provenance.transformations[0].inputSourceIds = ["absent"]),
      "unresolved-reference",
    ],
    ["sourceMappings", (d) => (d.sourceMappings[0].basis.kind = "shared-pairs"), "invalid-mapping"],
    [
      "observations",
      (d) => (d.observations[0].sourceGroup.sourceId = "lift"),
      "invalid-membership",
    ],
  ];
  for (const [collection, mutate, code] of cases) {
    const data = tiny();
    mutate(data);
    const result = validateDataset(data);
    assert.equal(result.ok, false);
    assert.ok(
      result.diagnostics.some((d) => d.code === code && d.path[0] === collection),
      JSON.stringify(result),
    );
  }
});
