import { describe, expect, test } from "vitest";
import {
  layoutDotplot,
  prepareDataset,
  reduceOneBestHit,
  selectBlock,
  summarizeDataset,
  validateDataset,
} from "@axonflux/synvista-core";
import { convertMcscan, sha256Utf8 } from "../src/index.js";

const BASE_QUERY_BED = [
  "qChr1\t0\t100\tq1\t0\t+",
  "qChr1\t100\t200\tq2\t0\t+",
  "qChr1\t200\t300\tq3\t0\t-",
  "#qChr2\t50\t150\t#qHash1\t0\t+",
  "#qChr2\t200\t300\t###qHash2\t0\t-",
].join("\n");

const BASE_SUBJECT_BED = [
  "sChr1\t0\t100\ts1\t0\t+",
  "sChr1\t100\t200\ts2\t0\t+",
  "sChr1\t200\t300\ts3\t0\t-",
  "#sChr2\t10\t110\t#sHash1\t0\t+",
  "#sChr2\t150\t250\t###sHash2\t0\t+",
].join("\n");

describe("convertMcscan — core canonical derivation & orientation", () => {
  test("derives a validated, prepared canonical 0.1.0 dataset preserving #-prefixed IDs and forward/reverse orientations", () => {
    const seed = [
      "###",
      "q1\ts1\t100",
      "q2\ts2\t80",
      "q3\ts3\t60",
      "###",
      "#qHash1\t###sHash2\t55",
      "###qHash2\t#sHash1\t45",
    ].join("\n");

    const res = convertMcscan({
      datasetId: "basic-mcscan",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ", annotationSetId: "annQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS", annotationSetId: "annS" },
      seed,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const validated = validateDataset(res.dataset);
    expect(validated.ok).toBe(true);
    const prepared = prepareDataset(res.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const summary = summarizeDataset(prepared.value);
    expect(summary.counts.features).toBe(10);
    expect(summary.counts.pairs).toBe(5);
    expect(summary.counts.blocks).toBe(2);
    expect(summary.orientationCounts).toEqual({ forward: 1, reverse: 1, unknown: 0 });
    expect(res.dataset.blocks[0]?.orientation).toBe("forward");
    expect(res.dataset.blocks[0]?.query).toEqual({
      sequence: { assemblyId: "asmQ", sequenceId: "qChr1" },
      start: 0,
      end: 300,
    });
    expect(res.dataset.blocks[1]?.orientation).toBe("reverse");
    expect(res.dataset.blocks[1]?.query.sequence.sequenceId).toBe("#qChr2");
    expect(res.dataset.blocks[1]?.subject.sequence.sequenceId).toBe("#sChr2");
    // Full sequence lengths are never inferred from BED feature maxima.
    expect(res.dataset.sequences.every((s) => s.length === null)).toBe(true);
    expect(summary.query.every((s) => s.extentBasis === "data-extent")).toBe(true);
  });

  test("derives unknown orientation with warnings for <2 pairs, zero query variance, and zero covariance ties", () => {
    const seed = [
      // Group 1: single pair (<2 pairs)
      "###",
      "q1\ts1\t100",
      // Group 2: zero query variance (same query feature paired with two subjects)
      "###",
      "q1\ts1\t90",
      "q1\ts2\t80",
      // Group 3: exact zero covariance tie (q1->s1, q1->s3, q3->s1, q3->s3)
      "###",
      "q1\ts1\t10",
      "q1\ts3\t10",
      "q3\ts1\t10",
      "q3\ts3\t10",
    ].join("\n");

    const res = convertMcscan({
      datasetId: "orientation-unknown",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.dataset).ok).toBe(true);
    expect(res.dataset.blocks.map((b) => b.orientation)).toEqual(["unknown", "unknown", "unknown"]);
    const warnings = res.diagnostics.filter((d) => d.code === "unknown-orientation");
    expect(warnings.map((w) => w.message)).toEqual([
      "insufficient-pairs",
      "zero-query-variance",
      "zero-covariance",
    ]);
  });

  test("rejects unresolved anchor endpoints with structured error diagnostics", () => {
    const seed = ["###", "q1\tmissingS\t100", "missingQ\ts1\t90"].join("\n");

    const res = convertMcscan({
      datasetId: "unresolved",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed,
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.diagnostics.map((d) => [d.row, d.code, d.field])).toEqual([
      [2, "unresolved-endpoint", "subject"],
      [3, "unresolved-endpoint", "query"],
    ]);
  });

  test("supports self-comparison with shared annotationSetId without duplicating features", () => {
    const seed = ["###", "q1\tq2\t100", "q2\tq3\t90"].join("\n");

    const res = convertMcscan({
      datasetId: "self-cmp",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ", annotationSetId: "genes" },
      subject: { bed: BASE_QUERY_BED, assemblyId: "asmQ", annotationSetId: "genes" },
      seed,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.dataset).ok).toBe(true);
    expect(res.dataset.assemblies).toHaveLength(1);
    expect(res.dataset.annotationSets).toHaveLength(1);
    expect(res.dataset.features).toHaveLength(5);
  });
});

describe("convertMcscan — lifted mapping, filtering, and sequence lengths", () => {
  test("maps shifted lifted groups strictly by unanimous shared-pairs and preserves outside-bounds members without expanding block bounds", () => {
    const queryBed = [BASE_QUERY_BED, "#qChr2\t400\t450\t#qOut\t0\t+"].join("\n");
    const subjectBed = [BASE_SUBJECT_BED, "#sChr2\t400\t450\t#sOut\t0\t+"].join("\n");

    const seed = [
      "###",
      "q1\ts1\t100",
      "q2\ts2\t80",
      "###",
      "#qHash1\t###sHash2\t55",
      "###qHash2\t#sHash1\t45",
    ].join("\n");

    // Lifted group 1 corresponds to SEED group 2 (shifted!) + adds outside-bounds pair (#qOut, #sOut).
    // Lifted group 2 corresponds to SEED group 1.
    const lifted = [
      "###",
      "#qHash1\t###sHash2\t55",
      "#qOut\t#sOut\t12L",
      "###",
      "q1\ts1\t100",
      "q3\ts3\t9L",
    ].join("\n");

    const res = convertMcscan({
      datasetId: "shifted-lifted",
      query: { bed: queryBed, assemblyId: "asmQ" },
      subject: { bed: subjectBed, assemblyId: "asmS" },
      seed,
      lifted: [lifted],
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.dataset).ok).toBe(true);
    const prepared = prepareDataset(res.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const block1 = res.dataset.blocks[0]!;
    const block2 = res.dataset.blocks[1]!;

    // Seed-derived bounds on block2 must NOT expand to 450.
    expect(block2.query).toEqual({
      sequence: { assemblyId: "asmQ", sequenceId: "#qChr2" },
      start: 50,
      end: 300,
    });

    const sharedMappings = res.dataset.sourceMappings.filter(
      (m) => m.basis.kind === "shared-pairs",
    );
    expect(sharedMappings).toHaveLength(2);
    expect(sharedMappings[0]?.blockIds).toEqual([block2.id]);
    expect(sharedMappings[1]?.blockIds).toEqual([block1.id]);

    // Verify outside-bounds lifted member is preserved in block2 with "outside" relation.
    const sel2 = selectBlock(prepared.value, block2.id);
    expect(sel2.ok).toBe(true);
    if (!sel2.ok) return;
    const outRel = sel2.value.relations.find((r) => {
      const pair = sel2.value.pairs.find((p) => p.id === r.pairId);
      return pair?.query.featureId === "#qOut";
    });
    expect(outRel?.query).toBe("outside");
    expect(outRel?.subject).toBe("outside");
  });

  test("marks ambiguous lifted groups partial with warning, supports explicitMappings + mappingEvidence, and rejects contradictions", () => {
    const seed = ["###", "q1\ts1\t100", "q2\ts2\t80"].join("\n");
    const unsharedLifted = ["###", "q3\ts3\t7L"].join("\n");

    const ambig = convertMcscan({
      datasetId: "ambig-lifted",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed,
      lifted: [unsharedLifted],
    });
    expect(ambig.ok).toBe(true);
    if (!ambig.ok) return;
    expect(validateDataset(ambig.dataset).ok).toBe(true);
    expect(ambig.dataset.blocks[0]?.membershipCoverage).toBe("partial");
    expect(ambig.diagnostics.some((d) => d.code === "ambiguous-lifted-group")).toBe(true);

    // Resolve with explicitMapping + mappingEvidence.
    const seedSha = sha256Utf8(seed);
    const liftedSha = sha256Utf8(unsharedLifted);
    const evidence = JSON.stringify({
      lifted: { artifactId: "lifted.anchors", sha256: liftedSha, row: 2 },
      seed: { artifactId: "seed.anchors", sha256: seedSha, row: 2 },
    });
    const resolved = convertMcscan({
      datasetId: "explicit-lifted",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: { id: "seed.anchors", text: seed },
      lifted: [{ id: "lifted.anchors", text: unsharedLifted }],
      explicitMappings: [
        {
          artifactId: "lifted.anchors",
          liftedOrdinal: 1,
          seedOrdinal: 1,
          evidenceLine: 1,
          justification: "Curated manual linkage.",
        },
      ],
      mappingEvidence: { id: "evidence.jsonl", text: evidence },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(validateDataset(resolved.dataset).ok).toBe(true);
    expect(resolved.dataset.blocks[0]?.membershipCoverage).toBe("complete");
    expect(resolved.dataset.memberships).toHaveLength(3);

    // Reject explicitMapping that contradicts unanimous shared-pairs evidence.
    const twoSeed = [
      "###",
      "q1\ts1\t100",
      "q2\ts2\t80",
      "###",
      "#qHash1\t###sHash2\t55",
      "###qHash2\t#sHash1\t45",
    ].join("\n");
    const liftedMatchesSeed1 = ["###", "q1\ts1\t100"].join("\n");
    const contradicted = convertMcscan({
      datasetId: "contradicted",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: twoSeed,
      lifted: [liftedMatchesSeed1],
      explicitMappings: [
        {
          liftedOrdinal: 1,
          seedOrdinal: 2,
          justification: "Wrong group",
        },
      ],
    });
    expect(contradicted.ok).toBe(false);
    if (contradicted.ok) return;
    expect(contradicted.diagnostics.some((d) => d.code === "invalid-options")).toBe(true);
  });

  test("disambiguates same-basename lifted files by liftedIndex and rejects ambiguous artifactId in explicitMappings", () => {
    const queryBed = `${BASE_QUERY_BED}\n#qChr2\t320\t420\t#qOut\t0\t+`;
    const subjectBed = `${BASE_SUBJECT_BED}\n#sChr2\t280\t380\t#sOut\t0\t+`;
    const twoSeed = [
      "###",
      "q1\ts1\t100",
      "q2\ts2\t80",
      "###",
      "#qHash1\t#sHash1\t55",
      "###qHash2\t###sHash2\t45",
    ].join("\n");
    const liftedA = ["###", "q3\ts3\t7L"].join("\n");
    const liftedB = ["###", "#qOut\t#sOut\t9L"].join("\n");

    // Two distinct lifted files sharing the same basename ("lifted.anchors") differentiated via liftedIndex
    const disambiguated = convertMcscan({
      datasetId: "same-basename-lifted",
      query: { bed: queryBed, assemblyId: "asmQ" },
      subject: { bed: subjectBed, assemblyId: "asmS" },
      seed: { id: "seed.anchors", text: twoSeed },
      lifted: [
        { id: "lifted.anchors", text: liftedA },
        { id: "lifted.anchors", text: liftedB },
      ],
      explicitMappings: [
        {
          liftedIndex: 0,
          liftedOrdinal: 1,
          seedOrdinal: 1,
          justification: "First dirA/lifted.anchors maps to seed block 1",
        },
        {
          liftedIndex: 1,
          artifactId: "lifted.anchors",
          liftedOrdinal: 1,
          seedOrdinal: 2,
          justification: "Second dirB/lifted.anchors maps to seed block 2",
        },
      ],
    });
    expect(disambiguated.ok).toBe(true);
    if (!disambiguated.ok) return;
    expect(validateDataset(disambiguated.dataset).ok).toBe(true);
    expect(disambiguated.dataset.blocks).toHaveLength(2);
    expect(disambiguated.dataset.blocks.every((b) => b.membershipCoverage === "complete")).toBe(
      true,
    );

    const block1 = disambiguated.dataset.blocks.find(
      (b) => b.query.sequence.sequenceId === "qChr1",
    )!;
    const block2 = disambiguated.dataset.blocks.find(
      (b) => b.query.sequence.sequenceId === "#qChr2",
    )!;
    const pairById = new Map(disambiguated.dataset.anchorPairs.map((p) => [p.id, p]));
    const block1QueryFeatures = disambiguated.dataset.memberships
      .filter((m) => m.blockId === block1.id)
      .map((m) => pairById.get(m.pairId)?.query.featureId)
      .sort();
    const block2QueryFeatures = disambiguated.dataset.memberships
      .filter((m) => m.blockId === block2.id)
      .map((m) => pairById.get(m.pairId)?.query.featureId)
      .sort();
    expect(block1QueryFeatures).toEqual(["q1", "q2", "q3"]);
    expect(block2QueryFeatures).toEqual(["###qHash2", "#qHash1", "#qOut"]);

    // Referencing ambiguous artifactId without liftedIndex must produce invalid-options
    const ambiguousRef = convertMcscan({
      datasetId: "ambiguous-artifact-id",
      query: { bed: queryBed, assemblyId: "asmQ" },
      subject: { bed: subjectBed, assemblyId: "asmS" },
      seed: { id: "seed.anchors", text: twoSeed },
      lifted: [
        { id: "lifted.anchors", text: liftedA },
        { id: "lifted.anchors", text: liftedB },
      ],
      explicitMappings: [
        {
          artifactId: "lifted.anchors",
          liftedOrdinal: 1,
          seedOrdinal: 1,
          justification: "Ambiguous artifactId without liftedIndex",
        },
      ],
    });
    expect(ambiguousRef.ok).toBe(false);
    if (ambiguousRef.ok) return;
    expect(ambiguousRef.diagnostics.some((d) => d.code === "invalid-options")).toBe(true);

    // Mismatched liftedIndex and artifactId must also produce invalid-options
    const mismatchedRef = convertMcscan({
      datasetId: "mismatched-index-artifact",
      query: { bed: queryBed, assemblyId: "asmQ" },
      subject: { bed: subjectBed, assemblyId: "asmS" },
      seed: { id: "seed.anchors", text: twoSeed },
      lifted: [
        { id: "lifted.anchors", text: liftedA },
        { id: "lifted.anchors", text: liftedB },
      ],
      explicitMappings: [
        {
          liftedIndex: 0,
          artifactId: "other.anchors",
          liftedOrdinal: 1,
          seedOrdinal: 1,
          justification: "Mismatched artifactId",
        },
      ],
    });
    expect(mismatchedRef.ok).toBe(false);
    if (mismatchedRef.ok) return;
    expect(mismatchedRef.diagnostics.some((d) => d.code === "invalid-options")).toBe(true);
  });

  test("minimumContainedFeaturesPerSide filters only blocks/memberships/mappings and preserves all features, pairs, and observations", () => {
    const seed = [
      // Block 1: spans q1..q3 (3 contained) and s1..s3 (3 contained)
      "###",
      "q1\ts1\t100",
      "q3\ts3\t90",
      // Block 2: spans #qHash1..###qHash2 (2 contained) and #sHash1..###sHash2 (2 contained)
      "###",
      "#qHash1\t#sHash1\t50",
      "###qHash2\t###sHash2\t40",
    ].join("\n");

    const filtered = convertMcscan({
      datasetId: "min-contained",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed,
      minimumContainedFeaturesPerSide: 3,
    });

    expect(filtered.ok).toBe(true);
    if (!filtered.ok) return;
    expect(validateDataset(filtered.dataset).ok).toBe(true);
    expect(filtered.dataset.blocks).toHaveLength(1);
    expect(filtered.dataset.memberships).toHaveLength(2);
    expect(filtered.dataset.sourceMappings).toHaveLength(1);
    // Features, anchorPairs, and observations are NEVER dropped.
    expect(filtered.dataset.features).toHaveLength(10);
    expect(filtered.dataset.anchorPairs).toHaveLength(4);
    expect(filtered.dataset.observations).toHaveLength(4);
  });

  test("applies .chrom.sizes/.fai TSV and structured fullLengths map and rejects out-of-bounds BED features", () => {
    const seed = ["###", "q1\ts1\t100", "q2\ts2\t80"].join("\n");
    const queryFai = [
      "qChr1\t1000\t6\t60\t61",
      "#qChr2\t500\t1020\t60\t61",
      "qExtra\t250\t1530\t60\t61",
    ].join("\n");

    const valid = convertMcscan({
      datasetId: "with-lengths",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ", chromSizes: queryFai },
      subject: {
        bed: BASE_SUBJECT_BED,
        assemblyId: "asmS",
        fullLengths: { sChr1: 900, "#sChr2": 600 },
      },
      seed,
    });

    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(validateDataset(valid.dataset).ok).toBe(true);
    const prepared = prepareDataset(valid.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const summary = summarizeDataset(prepared.value);
    expect(summary.query.find((s) => s.sequence.sequenceId === "qChr1")?.extentBasis).toBe(
      "full-length",
    );
    expect(summary.query.find((s) => s.sequence.sequenceId === "qChr1")?.length).toBe(1000);
    expect(summary.query.find((s) => s.sequence.sequenceId === "qExtra")?.length).toBe(250);
    expect(summary.subject.find((s) => s.sequence.sequenceId === "sChr1")?.length).toBe(900);

    // Out-of-bounds feature: q3 ends at 300 > 250.
    const oob = convertMcscan({
      datasetId: "oob",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ", chromSizes: "qChr1\t250\n#qChr2\t500\n" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed,
    });
    expect(oob.ok).toBe(false);
    if (oob.ok) return;
    expect(oob.diagnostics.some((d) => d.code === "out-of-bounds" && d.row === 3)).toBe(true);
  });
});

describe("convertMcscan — opaque scores default & opt-in scoreDefinition integration", () => {
  test("keeps scores opaque by default with L tag preserved and empty scoreDefinitions", () => {
    const seed = ["###", "q1\ts1\t100", "q2\ts2\t7L"].join("\n");

    const res = convertMcscan({
      datasetId: "opaque-scores",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.dataset).ok).toBe(true);
    expect(res.dataset.scoreDefinitions).toEqual([]);
    expect(res.dataset.observations[0]?.scores).toEqual([
      { raw: "100", definitionId: null, numericValue: null },
    ]);
    expect(res.dataset.observations[0]?.tags).toEqual([]);
    expect(res.dataset.observations[1]?.scores).toEqual([
      { raw: "7L", definitionId: null, numericValue: null },
    ]);
    expect(res.dataset.observations[1]?.tags).toEqual(["L"]);
  });

  test("parses opt-in numeric scores (including trailing L), warns on unparseable values, and drives reduceOneBestHit and layoutDotplot(colorBy=score)", () => {
    const seed = [
      "###",
      "q1\ts1\t1e-50",
      "q1\ts2\t1e-10",
      "q2\ts2\t5.5L",
      "q3\ts3\tNA",
      "#qHash1\t#sHash1\t1e400",
    ].join("\n");

    const res = convertMcscan({
      datasetId: "scored-mcscan",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed,
      scoreDefinition: {
        id: "blast-evalue",
        direction: "lower",
        name: "BLAST E-value",
        description: "Expected random match frequency",
        units: "e-value",
      },
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.dataset).ok).toBe(true);
    expect(res.dataset.scoreDefinitions).toEqual([
      {
        id: "blast-evalue",
        name: "BLAST E-value",
        description: "Expected random match frequency",
        units: "e-value",
        direction: "lower",
      },
    ]);

    const scores = res.dataset.observations.map((o) => ({
      raw: o.scores[0]?.raw,
      val: o.scores[0]?.numericValue,
      tags: o.tags,
    }));
    expect(scores).toEqual([
      { raw: "1e-50", val: 1e-50, tags: [] },
      { raw: "1e-10", val: 1e-10, tags: [] },
      { raw: "5.5L", val: 5.5, tags: ["L"] },
      { raw: "NA", val: null, tags: [] },
      { raw: "1e400", val: null, tags: [] },
    ]);

    const scoreWarnings = res.diagnostics.filter((d) => d.code === "invalid-score");
    expect(scoreWarnings).toHaveLength(2);
    expect(scoreWarnings.every((w) => w.severity === "warning")).toBe(true);
    expect(scoreWarnings.map((w) => w.row)).toEqual([5, 6]);

    // End-to-end integration with @axonflux/synvista-core reduceOneBestHit() & layoutDotplot({ colorBy: "score" }).
    const prepared = prepareDataset(res.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const reduced = reduceOneBestHit(prepared.value, {
      scoreDefinitionId: "blast-evalue",
      missingScore: "exclude",
    });
    expect(reduced.ok).toBe(true);
    if (!reduced.ok) return;
    expect(reduced.value.direction).toBe("lower-is-better");
    // q1 had s1 (1e-50) vs s2 (1e-10); lower-is-better retains s1 and drops s2; NA and 1e400 excluded.
    expect(reduced.value.counts.retainedPairs).toBe(2);
    expect(reduced.value.counts.excludedUnscoredPairs).toBe(2);
    const retainedSet = new Set(reduced.value.retainedPairIds);
    const q1s1Pair = res.dataset.anchorPairs.find(
      (p) => p.query.featureId === "q1" && p.subject.featureId === "s1",
    )!;
    const q1s2Pair = res.dataset.anchorPairs.find(
      (p) => p.query.featureId === "q1" && p.subject.featureId === "s2",
    )!;
    expect(retainedSet.has(q1s1Pair.id)).toBe(true);
    expect(retainedSet.has(q1s2Pair.id)).toBe(false);

    const dotplot = layoutDotplot(prepared.value, {
      width: 400,
      height: 400,
      colorBy: "score",
      scoreDefinitionId: "blast-evalue",
    });
    expect(dotplot.ok).toBe(true);
    if (!dotplot.ok) return;
    expect(dotplot.value.status).toBe("ready");
    if (dotplot.value.status !== "ready") return;
    expect(dotplot.value.scoreRange).toEqual({ min: 1e-50, max: 5.5 });
    expect(dotplot.value.points.filter((p) => p.score !== null)).toHaveLength(3);
  });

  test("handles split seed groups, unassigned lifted partitions, explicitMappings without mappingEvidence, same seed+lifted deduplication, conflicting shared-assembly lengths, and empty seed anchors", () => {
    // 1. Split seed group: one ### group spanning two sequence pairs
    const splitSeed = [
      "###",
      "q1\ts1\t100",
      "q2\ts2\t90",
      "#qHash1\t#sHash1\t80",
      "###qHash2\t###sHash2\t70",
    ].join("\n");
    // Lifted group shares only (q1, s1) on qChr1/sChr1, plus an unassigned pair on qChr1/#sChr2
    const splitLifted = ["###", "q1\ts1\t100", "q3\t#sHash1\t5L"].join("\n");

    const splitRes = convertMcscan({
      datasetId: "split-seed",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: splitSeed,
      lifted: [splitLifted],
    });
    expect(splitRes.ok).toBe(true);
    if (!splitRes.ok) return;
    expect(validateDataset(splitRes.dataset).ok).toBe(true);
    expect(splitRes.dataset.blocks).toHaveLength(2);
    expect(splitRes.diagnostics.some((d) => d.code === "unassigned-lifted-partition")).toBe(true);

    // 2. Explicit mapping without mappingEvidence (justification-only)
    const simpleSeed = ["###", "q1\ts1\t100", "q2\ts2\t90"].join("\n");
    const unshared = ["###", "q3\ts3\t7L"].join("\n");
    const explicitOnly = convertMcscan({
      datasetId: "explicit-justification-only",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: simpleSeed,
      lifted: [unshared],
      explicitMappings: [{ liftedOrdinal: 1, seedOrdinal: 1, justification: "Manual curation" }],
    });
    expect(explicitOnly.ok).toBe(true);
    if (!explicitOnly.ok) return;
    expect(validateDataset(explicitOnly.dataset).ok).toBe(true);
    expect(explicitOnly.dataset.memberships).toHaveLength(3);

    // 3. Passing the exact same seed source also in lifted does not duplicate observations
    const sharedArtifact = { id: "same.anchors", text: simpleSeed };
    const dedup = convertMcscan({
      datasetId: "dedup-seed-lifted",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: sharedArtifact,
      lifted: [sharedArtifact],
    });
    expect(dedup.ok).toBe(true);
    if (!dedup.ok) return;
    expect(dedup.dataset.observations).toHaveLength(2);

    // 4. Conflicting lengths on a shared assembly must fail
    const conflict = convertMcscan({
      datasetId: "conflict-lengths",
      query: {
        bed: BASE_QUERY_BED,
        assemblyId: "sharedAsm",
        annotationSetId: "ann1",
        fullLengths: { qChr1: 500 },
      },
      subject: {
        bed: BASE_QUERY_BED,
        assemblyId: "sharedAsm",
        annotationSetId: "ann2",
        fullLengths: { qChr1: 600 },
      },
      seed: "###\nq1\tq2\t10\n",
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.diagnostics.some((d) => d.code === "invalid-options")).toBe(true);
    }

    // 5. Empty seed anchors produces a valid canonical dataset with zero blocks
    const emptySeed = convertMcscan({
      datasetId: "empty-seed",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: "###\n",
    });
    expect(emptySeed.ok).toBe(true);
    if (!emptySeed.ok) return;
    expect(validateDataset(emptySeed.dataset).ok).toBe(true);
    expect(emptySeed.dataset.blocks).toHaveLength(0);
  });

  test("auto revisions include normalized source metadata and respect explicit revisions", () => {
    const input = {
      datasetId: "source-rev",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: { id: "seed", text: "###\nq1\ts1\t100\nq2\ts2\t90\n" },
    };
    const revisions = [
      {},
      { label: "renamed" },
      { uri: "seed.anchors" },
      { producer: { name: "JCVI", version: "1" } },
      { producer: { name: "JCVI", version: "2" } },
    ].map((metadata) => {
      const converted = convertMcscan({ ...input, seed: { ...input.seed, ...metadata } });
      if (!converted.ok) throw new Error(JSON.stringify(converted.diagnostics));
      return converted.dataset.revision;
    });
    expect(new Set(revisions).size).toBe(5);
    expect(
      convertMcscan({ ...input, seed: { ...input.seed, label: "seed", uri: null } }),
    ).toMatchObject({ ok: true, dataset: { revision: revisions[0] } });
    expect(convertMcscan({ ...input, revision: "pinned" })).toMatchObject({
      ok: true,
      dataset: { revision: "pinned" },
    });
  });

  test("auto-generated revision changes when fullLengths, featureKind, or assembly/annotation metadata change", () => {
    const simpleSeed = ["###", "q1\ts1\t100", "q2\ts2\t90"].join("\n");
    const base = convertMcscan({
      datasetId: "rev-sensitivity",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: simpleSeed,
    });
    const withLengths = convertMcscan({
      datasetId: "rev-sensitivity",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ", fullLengths: { qChr1: 5000 } },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: simpleSeed,
    });
    const withFeatureKind = convertMcscan({
      datasetId: "rev-sensitivity",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ", featureKind: "gene" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: simpleSeed,
    });
    const withAsmLabel = convertMcscan({
      datasetId: "rev-sensitivity",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ", assemblyLabel: "Query Assembly" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: simpleSeed,
    });
    const withAnnVersion = convertMcscan({
      datasetId: "rev-sensitivity",
      query: { bed: BASE_QUERY_BED, assemblyId: "asmQ", annotationSetVersion: "v2" },
      subject: { bed: BASE_SUBJECT_BED, assemblyId: "asmS" },
      seed: simpleSeed,
    });

    expect(
      base.ok && withLengths.ok && withFeatureKind.ok && withAsmLabel.ok && withAnnVersion.ok,
    ).toBe(true);
    if (
      !base.ok ||
      !withLengths.ok ||
      !withFeatureKind.ok ||
      !withAsmLabel.ok ||
      !withAnnVersion.ok
    )
      return;

    const revisions = new Set([
      base.dataset.revision,
      withLengths.dataset.revision,
      withFeatureKind.dataset.revision,
      withAsmLabel.dataset.revision,
      withAnnVersion.dataset.revision,
    ]);
    expect(revisions.size).toBe(5);
  });
});
