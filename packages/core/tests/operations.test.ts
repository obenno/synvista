import { runInNewContext } from "node:vm";
import { expect, test } from "vitest";
import {
  listBlocks,
  lookupFeature,
  prepareDataset,
  selectBlock,
  selectRegions,
  summarizeDataset,
  type Diagnostic,
  type FeatureRef,
  type PreparedDataset,
  type RegionRequest,
} from "../src/index.js";
import { emptyDataset, evidenceDataset } from "./datasets.js";

function unwrap<T>(
  result: { ok: true; value: T } | { ok: false; diagnostics: readonly Diagnostic[] },
) {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

test("lookup distinguishes equal feature IDs in different annotation sets and returns owned rows", () => {
  const input = evidenceDataset();
  const prepared = unwrap(prepareDataset(input));
  input.features[0]!.sequence.sequenceId = "caller-edit";

  const query = unwrap(lookupFeature(prepared, { annotationSetId: "nq", featureId: "same" }));
  const subject = unwrap(lookupFeature(prepared, { annotationSetId: "ns", featureId: "same" }));
  expect([query.kind, query.sequence, subject.kind, subject.sequence]).toEqual([
    "transcript",
    { assemblyId: "aq", sequenceId: "chr1" },
    "gene",
    { assemblyId: "as", sequenceId: "chr1" },
  ]);
  expect(Object.isFrozen(query)).toBe(true);
  expect(Object.isFrozen(query.sequence)).toBe(true);
  expect(lookupFeature(prepared, { annotationSetId: "nq", featureId: "Same" })).toMatchObject({
    ok: false,
    diagnostics: [{ code: "unresolved-reference" }],
  });
});

test("summary distinguishes snapshot counts, role order, and full, feature, block or unavailable extents", () => {
  const data = evidenceDataset();
  const max = Number.MAX_SAFE_INTEGER;
  data.sequences.push(
    { assemblyId: "aq", id: "known", length: max },
    { assemblyId: "aq", id: "block-only", length: null },
    { assemblyId: "aq", id: "missing", length: null },
  );
  data.comparison.query.sequenceIds = ["known", "block-only", "missing", "chr1"];
  data.comparison.subject = {
    ...data.comparison.query,
    sequenceIds: ["chr1", "missing", "known", "block-only"],
  };
  data.features = [
    data.features[0]!,
    {
      ...data.features[0]!,
      id: "last-base",
      sequence: { assemblyId: "aq", sequenceId: "known" },
      start: max - 1,
      end: max,
    },
  ];
  data.anchorPairs[0]!.subject = { ...data.anchorPairs[0]!.query }; // exact self-pair
  data.observations.push({ ...data.observations[0]!, id: "other-observation" });
  const block = data.blocks[0]!;
  block.subject = { ...block.query, end: 20 };
  data.blocks.push({
    ...block,
    id: "block-only",
    orientation: "reverse",
    membershipCoverage: "unavailable",
    query: { sequence: { assemblyId: "aq", sequenceId: "block-only" }, start: 4, end: 5 },
  });

  const summary = summarizeDataset(unwrap(prepareDataset(data)));
  expect(summary).toMatchObject({
    datasetId: "example",
    revision: "r1",
    counts: { features: 2, pairs: 1, observations: 2, blocks: 2, memberships: 1 },
    orientationCounts: { forward: 0, reverse: 1, unknown: 1 },
    coverageCounts: { complete: 0, partial: 1, unavailable: 1 },
  });
  const known = {
    sequence: { assemblyId: "aq", sequenceId: "known" },
    length: max,
    featureCount: 1,
    observedExtent: { start: max - 1, end: max },
    dataExtent: { start: max - 1, end: max },
    displayDomain: { start: 0, end: max },
    extentBasis: "full-length",
  };
  const unavailable = (sequenceId: string) => ({
    sequence: { assemblyId: "aq", sequenceId },
    length: null,
    featureCount: 0,
    observedExtent: null,
    dataExtent: null,
    displayDomain: null,
    extentBasis: "unavailable",
  });
  const chr1 = {
    ...unavailable("chr1"),
    featureCount: 1,
    extentBasis: "data-extent",
    observedExtent: { start: 0, end: 10 },
  };
  expect(summary.query).toEqual([
    known,
    {
      ...unavailable("block-only"),
      dataExtent: { start: 4, end: 5 },
      displayDomain: { start: 4, end: 5 },
      extentBasis: "data-extent",
    },
    unavailable("missing"),
    { ...chr1, dataExtent: { start: 0, end: 10 }, displayDomain: { start: 0, end: 10 } },
  ]);
  expect(summary.subject).toEqual([
    { ...chr1, dataExtent: { start: 0, end: 20 }, displayDomain: { start: 0, end: 20 } },
    unavailable("missing"),
    known,
    unavailable("block-only"),
  ]);
  expect(Object.isFrozen(summary)).toBe(true);
  expect(Object.isFrozen(summary.counts)).toBe(true);
  expect(Object.isFrozen(summary.query)).toBe(true);
  expect(() => Object.assign(summary.query[0]!.displayDomain!, { end: 0 })).toThrow(TypeError);
  expect("label" in summary.query[0]!).toBe(false);
});

test("summary carries optional reference sequence labels and omits absent labels", () => {
  const data = evidenceDataset();
  data.sequences[0]!.label = "Chromosome 1 (Query)";
  data.sequences[1]!.label = "";
  data.sequences.push({ assemblyId: "aq", id: "unlabeled", length: 50 });
  data.comparison.query.sequenceIds = ["chr1", "unlabeled"];

  const prepared = unwrap(prepareDataset(data));
  data.sequences[0]!.label = "mutated-after-prepare";
  const summary = summarizeDataset(prepared);

  expect(summary.query[0]!.label).toBe("Chromosome 1 (Query)");
  expect("label" in summary.query[1]!).toBe(false);
  expect(summary.query[1]!.label).toBeUndefined();
  expect(summary.subject[0]!.label).toBe("");
  expect("label" in summary.subject[0]!).toBe(true);
});

test("listBlocks returns frozen blocks in canonical order without materializing membership", () => {
  const empty = unwrap(prepareDataset(emptyDataset()));
  const emptyBlocks = listBlocks(empty);
  expect(emptyBlocks).toEqual([]);
  expect(Object.isFrozen(emptyBlocks)).toBe(true);

  const data = evidenceDataset();
  const secondBlock = {
    ...data.blocks[0]!,
    id: "b-second",
    orientation: "reverse" as const,
    membershipCoverage: "unavailable" as const,
    query: { sequence: { assemblyId: "aq", sequenceId: "chr1" }, start: 1, end: 9 },
  };
  data.blocks.push(secondBlock);

  const prepared = unwrap(prepareDataset(data));
  data.blocks[0]!.id = "caller-mutated";
  data.blocks[0]!.query.end = 999;

  const blocks = listBlocks(prepared);
  expect(blocks).toBe(listBlocks(prepared));
  expect(blocks.map((block) => block.id)).toEqual(["b", "b-second"]);
  expect(blocks[0]).toEqual(unwrap(selectBlock(prepared, "b")).block);
  expect(blocks[1]).toEqual(unwrap(selectBlock(prepared, "b-second")).block);
  expect(Object.isFrozen(blocks)).toBe(true);
  expect(Object.isFrozen(blocks[0])).toBe(true);
  expect(Object.isFrozen(blocks[0]!.query)).toBe(true);
  expect(() => (blocks as unknown as unknown[]).push(secondBlock)).toThrow(TypeError);
  expect(() => Object.assign(blocks[0]!.query, { end: 0 })).toThrow(TypeError);
});

// Small cross-block witness derived from the independent literal at ce43993.
function crossBlockDataset() {
  const data = evidenceDataset();
  const [q, s] = data.features;
  data.features.push(
    { ...q!, id: "unmatched", start: 2, end: 3 },
    { ...s!, id: "alt", start: 104, end: 108 },
    { ...s!, id: "over", start: 109, end: 112 },
    { ...q!, id: "touch", start: 10, end: 11 },
  );
  const [p] = data.anchorPairs;
  data.anchorPairs.push(
    { id: "alternative", query: p!.query, subject: { annotationSetId: "ns", featureId: "alt" } },
    { id: "overlap", query: p!.query, subject: { annotationSetId: "ns", featureId: "over" } },
    { id: "touch", query: { annotationSetId: "nq", featureId: "touch" }, subject: p!.subject },
  );
  const [o] = data.observations;
  data.observations = [
    { ...o!, id: "alt-first", pairId: "alternative" },
    o!,
    { ...o!, id: "overlap", pairId: "overlap" },
    { ...o!, id: "alt-second", pairId: "alternative" },
    { ...o!, id: "same-extra", scores: [{ raw: "7", definitionId: null, numericValue: null }] },
  ];
  return data;
}

test("region selection retains unmatched features, alternatives and globally interleaved observations", () => {
  const data = crossBlockDataset();
  const prepared = unwrap(prepareDataset(data));
  const { query, subject } = data.blocks[0]!;
  expect(unwrap(selectRegions(prepared, { query, subject }))).toEqual({
    datasetId: "example",
    revision: "r1",
    queryMode: "contained",
    subjectMode: "contained",
    queryFeatures: [data.features[0], data.features[2]],
    subjectFeatures: [data.features[1], data.features[3]],
    pairs: [data.anchorPairs[0], data.anchorPairs[1]],
    observations: [
      data.observations[0],
      data.observations[1],
      data.observations[3],
      data.observations[4],
    ],
  });
  const mixed = unwrap(selectRegions(prepared, { query, subject, subjectMode: "overlap" }));
  expect(mixed.pairs.map(({ id }) => id)).toEqual(["p", "alternative", "overlap"]);
  expect(mixed.observations.map(({ id }) => id)).toEqual([
    "alt-first",
    "o",
    "overlap",
    "alt-second",
    "same-extra",
  ]);
  expect(mixed.subjectFeatures).toEqual([data.features[1], data.features[3], data.features[4]]);
  expect(Object.isFrozen(mixed)).toBe(true);
  expect(Object.isFrozen(mixed.observations)).toBe(true);
  expect(Object.isFrozen(mixed.observations[0]!.scores[0])).toBe(true);
});

test("block selection returns only declared pairs and cited observations with half-open endpoint relations", () => {
  const data = crossBlockDataset();
  const [block] = data.blocks;
  data.blocks.push({ ...block!, id: "shared", membershipCoverage: "complete" });
  data.observations.push(
    { ...data.observations[1]!, id: "touch-support", pairId: "touch" },
    { ...data.observations[1]!, id: "same-support" },
  );
  data.memberships = [
    { blockId: "b", pairId: "touch", observationIds: ["touch-support"] },
    { blockId: "shared", pairId: "p", observationIds: ["o"] },
    { blockId: "b", pairId: "overlap", observationIds: ["overlap"] },
    { blockId: "b", pairId: "p", observationIds: ["same-support", "o"] },
  ];
  const prepared = unwrap(prepareDataset(data));
  const expectedBlock = structuredClone(block!);
  block!.query.end = 1;
  data.memberships[3]!.observationIds.reverse();
  data.observations[1]!.scores[0]!.raw = "caller-edit";

  const result = unwrap(selectBlock(prepared, "b"));
  expect(result).toMatchObject({
    datasetId: "example",
    revision: "r1",
    block: expectedBlock,
    membershipCoverage: "partial",
  });
  expect(result.memberships.map(({ pairId, observationIds }) => [pairId, observationIds])).toEqual([
    ["touch", ["touch-support"]],
    ["overlap", ["overlap"]],
    ["p", ["same-support", "o"]],
  ]);
  expect(result.pairs.map(({ id }) => id)).toEqual(["p", "overlap", "touch"]);
  expect(result.observations.map(({ id }) => id)).toEqual([
    "o",
    "overlap",
    "touch-support",
    "same-support",
  ]);
  expect(result.observations[0]!.scores[0]!.raw).toBe("9L");
  expect(result.queryFeatures.map(({ id }) => id)).toEqual(["same", "touch"]);
  expect(result.subjectFeatures.map(({ id }) => id)).toEqual(["same", "over"]);
  expect(result.relations).toEqual([
    { pairId: "touch", query: "outside", subject: "contained" },
    { pairId: "overlap", query: "contained", subject: "overlapping" },
    { pairId: "p", query: "contained", subject: "contained" },
  ]);
  expect(unwrap(selectBlock(prepared, "shared")).observations.map(({ id }) => id)).toEqual(["o"]);
  expect(() => Object.assign(result.relations[0]!, { query: "contained" })).toThrow(TypeError);
  expect(() => Object.assign(result.memberships[0]!.observationIds, { 0: "extra" })).toThrow(
    TypeError,
  );
});

test("self-comparison keeps ordered pairs and separates query and subject results", () => {
  const data = evidenceDataset();
  const { sequence } = data.features[0]!;
  data.comparison.subject = data.comparison.query;
  data.features[1] = { ...data.features[0]!, id: "other", start: 20, end: 21 };
  const a = { annotationSetId: "nq", featureId: "same" };
  const b = { annotationSetId: "nq", featureId: "other" };
  data.anchorPairs = [
    { id: "aa", query: a, subject: a },
    { id: "ab", query: a, subject: b },
    { id: "ba", query: b, subject: a },
  ];
  data.observations = [];
  data.blocks = [];
  data.memberships = [];
  const prepared = unwrap(prepareDataset(data));
  const narrow = { sequence, start: 0, end: 10 };
  const wide = { sequence, start: 0, end: 21 };
  expect(unwrap(selectRegions(prepared, { query: narrow, subject: wide }))).toMatchObject({
    queryFeatures: [data.features[0]],
    subjectFeatures: data.features,
    pairs: data.anchorPairs.slice(0, 2),
    observations: [],
  });
  const swapped = unwrap(selectRegions(prepared, { query: wide, subject: narrow }));
  expect(swapped.pairs.map(({ id }) => id)).toEqual(["aa", "ba"]);
  const both = unwrap(selectRegions(prepared, { query: wide, subject: wide }));
  expect(both.queryFeatures).toEqual(both.subjectFeatures);
  expect(both.queryFeatures).not.toBe(both.subjectFeatures);
});

test("empty and unavailable evidence stays empty without fabricated regions or members", () => {
  const empty = unwrap(prepareDataset(emptyDataset()));
  expect(summarizeDataset(empty).counts).toEqual({
    features: 0,
    pairs: 0,
    observations: 0,
    blocks: 0,
    memberships: 0,
  });
  const data = evidenceDataset();
  const [block] = data.blocks;
  block!.membershipCoverage = "unavailable";
  data.memberships = [];
  expect(unwrap(selectBlock(unwrap(prepareDataset(data)), "b"))).toEqual({
    datasetId: "example",
    revision: "r1",
    block,
    membershipCoverage: "unavailable",
    memberships: [],
    pairs: [],
    observations: [],
    queryFeatures: [],
    subjectFeatures: [],
    relations: [],
  });
});

test("forged handles have no state, even if their public fields match a prepared dataset", () => {
  const data = evidenceDataset();
  const handle = unwrap(prepareDataset(data));
  const { datasetId, revision, fingerprint } = handle;
  const forged = Object.freeze({ datasetId, revision, fingerprint }) as PreparedDataset;
  const invalid = { ok: false, diagnostics: [{ code: "invalid-prepared", path: [] }] };
  expect(lookupFeature(forged, data.anchorPairs[0]!.query)).toMatchObject(invalid);
  expect(selectBlock(forged, "b")).toMatchObject(invalid);
  expect(
    selectRegions(forged, { query: data.blocks[0]!.query, subject: data.blocks[0]!.subject }),
  ).toMatchObject(invalid);
  expect(() => summarizeDataset(forged)).toThrow(TypeError);
  expect(() => listBlocks(forged)).toThrow(TypeError);
});

test("operation arguments are runtime-checked without reading accessors or coercing IDs", () => {
  const data = evidenceDataset();
  const prepared = unwrap(prepareDataset(data));
  let accessed = false;
  const ref = {
    annotationSetId: "nq",
    get featureId() {
      accessed = true;
      return "same";
    },
  };
  expect(lookupFeature(prepared, ref)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalid-shape", path: ["featureId"] }],
  });
  expect(accessed).toBe(false);
  const extra = { annotationSetId: "nq", featureId: "same", label: "not a reference field" };
  expect(lookupFeature(prepared, extra)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalid-shape", path: ["label"] }],
  });
  expect(lookupFeature(prepared, null as unknown as FeatureRef)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalid-shape", path: [] }],
  });
  for (const blockId of ["", 0, null, { id: "b" }])
    expect(selectBlock(prepared, blockId as string)).toMatchObject({
      ok: false,
      diagnostics: [{ code: "invalid-shape" }],
    });
  expect(selectBlock(prepared, "B")).toMatchObject({
    ok: false,
    diagnostics: [{ code: "unresolved-reference", path: ["blockId"] }],
  });
});

test("lookup and region selection accept plain requests parsed in another realm", () => {
  const data = evidenceDataset();
  const prepared = unwrap(prepareDataset(data));
  const json = JSON.stringify({
    ref: { annotationSetId: "nq", featureId: "same" },
    request: {
      query: data.blocks[0]!.query,
      subject: data.blocks[0]!.subject,
      queryMode: "overlap",
    },
  });
  const { ref, request }: { ref: FeatureRef; request: RegionRequest } = runInNewContext(
    "JSON.parse(json)",
    { json },
  );
  expect(unwrap(lookupFeature(prepared, ref))).toEqual(data.features[0]);
  expect(unwrap(selectRegions(prepared, request))).toMatchObject({
    queryMode: "overlap",
    subjectMode: "contained",
    pairs: [{ id: "p" }],
    observations: [{ id: "o" }],
  });
});

test("region requests reject malformed, empty, out-of-role and out-of-bounds intervals", () => {
  const data = evidenceDataset();
  data.sequences[0]!.length = 10;
  const prepared = unwrap(prepareDataset(data));
  const { query, subject } = data.blocks[0]!;
  for (const [request, code, path] of [
    [{ query, subject, subjectMode: "wrap" }, "invalid-shape", ["subjectMode"]],
    [{ query, subject, subjectMode: undefined }, "invalid-shape", ["subjectMode"]],
    [{ query: { ...query, start: -1 }, subject }, "invalid-shape", ["query", "start"]],
    [
      { query, subject: { ...subject, end: Number.MAX_SAFE_INTEGER + 1 } },
      "invalid-shape",
      ["subject", "end"],
    ],
    [{ query: { ...query, start: 10 }, subject }, "invalid-interval", ["query", "end"]],
    [{ query: { ...query, end: 11 }, subject }, "out-of-bounds", ["query", "end"]],
    [{ query: subject, subject }, "role-mismatch", ["query", "sequence"]],
    [
      { query, subject: { ...subject, sequence: { ...subject.sequence, sequenceId: "unknown" } } },
      "role-mismatch",
      ["subject", "sequence"],
    ],
  ] as const) {
    const result = selectRegions(prepared, request as RegionRequest);
    expect(result).toMatchObject({ ok: false, diagnostics: [{ code, path }] });
    expect(Object.isFrozen(result.diagnostics[0]!.path)).toBe(true);
  }
});
