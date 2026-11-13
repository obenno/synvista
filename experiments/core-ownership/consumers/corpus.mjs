import { tiny, broad } from "../test/fixtures.mjs";
import { oracleRegions, oracleBlock, oracleSummary, oracleDetail } from "../test/oracle.mjs";
import { qualifyLiterals } from "./literals.mjs";
import { generateDataset, generateRequests } from "./generate.mjs";
import { createRevisionRegistry } from "./revisions.mjs";

export const candidates = [
  { id: "TS-reference", options: {} },
  { id: "TS-dense", options: { construction: "dense" } },
  ...["coordinates", "indexes", "adjacency", "selections"].map((family) => ({
    id: `TS-${family}-typed`,
    options: { stores: { [family]: "typed" } },
  })),
  {
    id: "TS-row-optimized",
    options: {
      construction: "dense",
      stores: { coordinates: "typed", indexes: "typed", adjacency: "typed", selections: "typed" },
    },
  },
  ...["ordinary", "typed"].map((backing) => ({
    id: backing === "typed" ? "TS-store-optimized" : "TS-store-ordinary",
    options: {
      ownership: "compact",
      construction: "dense",
      stores: { coordinates: backing, indexes: backing, adjacency: backing, selections: backing },
    },
  })),
  ...["rows", "ordinary", "typed"].flatMap((coordinates) =>
    ["serialized", "cached", "ordinal"].map((keys) => ({
      id: `table-${coordinates}-${keys}`,
      options: { detail: { coordinates, keys } },
    })),
  ),
];
const ok = (condition, label) => {
  if (!condition) throw new Error(label);
};
const unwrap = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
};
function equal(a, b, label) {
  if (Object.is(a, b)) return;
  ok(
    a !== null &&
      b !== null &&
      typeof a === "object" &&
      typeof b === "object" &&
      Array.isArray(a) === Array.isArray(b),
    label,
  );
  const ak = Object.keys(a),
    bk = Object.keys(b);
  ok(ak.length === bk.length && ak.every((k) => Object.hasOwn(b, k)), `${label}: own keys`);
  for (const key of ak) equal(a[key], b[key], `${label}.${key}`);
}

export function qualify(core) {
  let assertions = 0;
  const check = (condition, label) => {
    assertions++;
    ok(condition, label);
  };
  const literal = tiny(),
    expected = oracleRegions(literal, broad),
    reference = unwrap(core.prepareDataset(literal));
  const expectedBlock = oracleBlock(literal, "b"),
    expectedSummary = oracleSummary(literal),
    expectedLayout = unwrap(core.layoutParallel(reference, { width: 232, height: 200 }));
  for (const candidate of candidates) {
    qualifyLiterals(core, candidate.options);
    const p = unwrap(core.prepareDataset(literal, candidate.options));
    equal(unwrap(core.selectRegions(p, broad)), expected, `${candidate.id}: region`);
    equal(unwrap(core.selectBlock(p, "b")), expectedBlock, `${candidate.id}: block`);
    equal(unwrap(core.summarizeDataset(p)), expectedSummary, `${candidate.id}: summary`);
    equal(
      unwrap(core.layoutParallel(p, { width: 232, height: 200 })),
      expectedLayout,
      `${candidate.id}: layout`,
    );
    equal(unwrap(core.exportSnapshot(p)), literal, `${candidate.id}: full snapshot`);
    const detail = unwrap(core.buildRegionDetailTable(p, broad, true));
    equal(detail.table, oracleDetail(literal, broad), `${candidate.id}: detail`);
    if (candidate.options.detail) {
      const { coordinates, keys } = candidate.options.detail;
      check(
        detail.probe.coordinateReads[coordinates] === 22 &&
          detail.probe.keyReads[keys] === 6 &&
          detail.probe.serializations === (keys === "serialized" ? 6 : 0),
        "actual detail source/key reads",
      );
    }
    check(p.fingerprint === reference.fingerprint, `${candidate.id}: fingerprint`);
    const selected = unwrap(core.selectRegionHandle(p, broad)),
      materialized = unwrap(core.materializeSelection(selected));
    equal(
      unwrap(core.selectionCounts(selected)),
      { queryFeatures: 3, subjectFeatures: 2, pairs: 3, observations: 4 },
      "counts",
    );
    check(!unwrap(core.inspectSelection(selected)).truncated, "small inspection");
    const block = unwrap(core.selectBlockHandle(p, "b"));
    core.disposePrepared(p);
    core.disposePrepared(p);
    equal(unwrap(core.materializeSelection(selected)), materialized, "retained selection");
    equal(unwrap(core.materializeBlockSelection(block)), expectedBlock, "retained block");
    check(!core.selectRegions(p, broad).ok, "disposed prepared");
    core.disposeSelection(selected);
    core.disposeSelection(block);
    check(!core.materializeSelection(selected).ok, "disposed selection");
    check(Object.isFrozen(materialized.queryFeatures[0]), "deep immutable result");
  }
  const invalids = [
    (d) => {
      d.features[0].end = d.features[0].start;
    },
    (d) => {
      d.features[0].start = NaN;
    },
    (d) => {
      d.features[0].extra = true;
    },
    (d) => {
      delete d.sources[0].uri;
    },
    (d) => {
      d.observations[0].pairId = "missing";
    },
    (d) => {
      d.memberships[0].observationIds = ["extra"];
      d.sourceMappings = [];
    },
    (d) => {
      d.sourceMappings[0].basis.kind = "shared-pairs";
    },
    (d) => {
      d.anchorPairs.push({ ...d.anchorPairs[0], id: "duplicate" });
    },
    (d) => {
      d.blocks[0].membershipCoverage = "unavailable";
    },
    (d) => {
      d.observations[0].scores[0].definitionId = null;
    },
    (d) => {
      d.assemblies[0].label = undefined;
    },
    (d) => {
      d.provenance.transformations[0].options.fn = () => 0;
    },
  ];
  for (const mutate of invalids) {
    const input = tiny();
    mutate(input);
    check(!core.validateDataset(input).ok, "invalid canonical input");
  }
  let getterCalls = 0;
  const accessors = tiny();
  Object.defineProperty(accessors, "features", {
    get() {
      getterCalls++;
      return [];
    },
    enumerable: true,
  });
  check(!core.validateDataset(accessors).ok && getterCalls === 0, "getters not invoked");
  const adversarial = tiny();
  adversarial.features[1].start = -0;
  adversarial.features.push(
    { ...adversarial.features[0], id: "long", start: 0, end: 2 ** 40 },
    ...["\ud800", "😀", "\ue000", "__proto__"].map((id) => ({ ...adversarial.features[0], id })),
  );
  adversarial.provenance.transformations[0].options = JSON.parse(
    '{"__proto__":{"10":"\\ud800","2":[true,null]}}',
  );
  for (const ownership of ["rows", "compact"]) {
    const p = unwrap(core.prepareDataset(adversarial, { ownership }));
    check(
      Object.is(unwrap(core.exportSnapshot(p)).features[1].start, -0),
      "negative zero preserved",
    );
    for (const queryMode of ["contained", "overlap"])
      for (const subjectMode of ["contained", "overlap"])
        for (const [start, end] of [
          [0, 14],
          [14, 15],
          [100, 101],
        ]) {
          const r = { ...broad, query: { ...broad.query, start, end }, queryMode, subjectMode };
          equal(
            unwrap(core.selectRegions(p, r)),
            oracleRegions(adversarial, r),
            "adversarial oracle",
          );
        }
    core.disposePrepared(p);
  }
  for (const profile of ["balanced", "evidence-heavy"]) {
    const data = generateDataset({ features: 200, profile, seed: 23 }),
      requests = generateRequests(data);
    for (const ownership of ["rows", "compact"]) {
      const p = unwrap(
        core.prepareDataset(data, {
          ownership,
          stores: {
            coordinates: "typed",
            indexes: "typed",
            adjacency: "typed",
            selections: "typed",
          },
        }),
      );
      for (const request of requests)
        equal(
          unwrap(core.selectRegions(p, request)),
          oracleRegions(data, request),
          "synthetic indexed oracle",
        );
      const g = unwrap(core.layoutParallel(p, { width: 1000, height: 400 }));
      check(g.ribbons.length === data.blocks.length, "actual block count");
      core.disposePrepared(p);
    }
  }
  const registry = createRevisionRegistry();
  registry.commit(reference);
  const conflict = tiny();
  conflict.features[0].end++;
  const conflictHandle = unwrap(core.prepareDataset(conflict));
  check(
    !registry.commit(conflictHandle).ok && registry.current === reference,
    "revision conflict atomic",
  );
  registry.dispose();
  core.disposePrepared(conflictHandle);
  core.disposePrepared(reference);
  // Independent S3 G2 conditional threshold, included in every installed-host lane.
  const g2 = tiny();
  g2.features = [];
  g2.anchorPairs = [];
  g2.observations = [];
  g2.memberships = [];
  g2.blocks = [];
  g2.sourceMappings = [];
  g2.sequences = ["chr", "two", "three"].map((id) => ({ assemblyId: "a", id, length: 10 }));
  g2.comparison.query.sequenceIds = ["chr", "two", "three"];
  const gp = unwrap(core.prepareDataset(g2));
  check(
    unwrap(core.layoutParallel(gp, { width: 132, height: 200, gap: 49 })).effectiveGap === 49,
    "G2 below clamp",
  );
  check(
    unwrap(core.layoutParallel(gp, { width: 132, height: 200, gap: 50 })).effectiveGap === 25,
    "G2 threshold clamp",
  );
  core.disposePrepared(gp);
  return {
    ok: true,
    candidates: candidates.map((c) => c.id),
    assertions,
    syntheticProfiles: ["balanced200", "evidence-heavy200"],
    oracleRequests: 480,
    finalMeasurement: false,
  };
}
