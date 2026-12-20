import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";
import {
  prepareDataset,
  reduceOneBestHit,
  selectRegions,
  type AnchorObservation,
  type AnchorPair,
  type AnnotationFeature,
  type Diagnostic,
  type OneBestHitRequest,
  type PreparedDataset,
  type SyntenyDataset,
} from "../src/index.js";
import { emptyDataset } from "./datasets.js";

function unwrap<T>(
  result: { ok: true; value: T } | { ok: false; diagnostics: readonly Diagnostic[] },
) {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

function makeFeature(
  annotationSetId: string,
  assemblyId: string,
  sequenceId: string,
  id: string,
  start: number,
  end: number,
  strand: AnnotationFeature["strand"] = "forward",
): AnnotationFeature {
  return {
    annotationSetId,
    id,
    sequence: { assemblyId, sequenceId },
    start,
    end,
    kind: "gene",
    strand,
  };
}

function scoredDataset(): SyntenyDataset {
  const data = emptyDataset();
  data.features = [
    makeFeature("nq", "aq", "chr1", "q1", 0, 10),
    makeFeature("nq", "aq", "chr1", "q2", 20, 30),
    makeFeature("ns", "as", "chr1", "s1", 0, 10),
    makeFeature("ns", "as", "chr1", "s2", 20, 30),
    makeFeature("ns", "as", "chr1", "s3", 40, 50),
  ];
  data.scoreDefinitions = [
    {
      id: "bitscore",
      name: "bitscore",
      description: "Higher is better alignment score",
      units: "bits",
      direction: "higher",
    },
    {
      id: "evalue",
      name: "evalue",
      description: "Lower is better expectation value",
      units: null,
      direction: "lower",
    },
    {
      id: "custom",
      name: "custom",
      description: "Directionless custom score",
      units: null,
      direction: "unspecified",
    },
  ];
  data.sources.push({
    id: "lifted",
    kind: "file",
    label: "Lifted source",
    uri: null,
    sha256: null,
    producer: { name: null, version: null },
  });
  data.provenance.sourceIds.push("lifted");
  data.anchorPairs = [
    {
      id: "p1",
      query: { annotationSetId: "nq", featureId: "q1" },
      subject: { annotationSetId: "ns", featureId: "s1" },
    },
    {
      id: "p2",
      query: { annotationSetId: "nq", featureId: "q1" },
      subject: { annotationSetId: "ns", featureId: "s2" },
    },
    {
      id: "p3",
      query: { annotationSetId: "nq", featureId: "q1" },
      subject: { annotationSetId: "ns", featureId: "s3" },
    },
  ];
  data.observations = [
    {
      id: "o1",
      pairId: "p1",
      sourceId: "manual",
      sourceGroup: null,
      sourceRecord: null,
      tags: [],
      scores: [
        { raw: "50", definitionId: "bitscore", numericValue: 50 },
        { raw: "1e-20", definitionId: "evalue", numericValue: 1e-20 },
      ],
    },
    {
      id: "o2",
      pairId: "p2",
      sourceId: "manual",
      sourceGroup: null,
      sourceRecord: null,
      tags: [],
      scores: [
        { raw: "100", definitionId: "bitscore", numericValue: 100 },
        { raw: "1e-5", definitionId: "evalue", numericValue: 1e-5 },
      ],
    },
    {
      id: "o3",
      pairId: "p3",
      sourceId: "manual",
      sourceGroup: null,
      sourceRecord: null,
      tags: [],
      scores: [
        { raw: "50", definitionId: "bitscore", numericValue: 50 },
        { raw: "1e-120", definitionId: "evalue", numericValue: 1e-120 },
      ],
    },
  ];
  return data;
}

describe("reduceOneBestHit validation and handle security", () => {
  test("forged or non-handle prepared dataset throws TypeError before inspecting request", () => {
    const handle = unwrap(prepareDataset(scoredDataset()));
    const { datasetId, revision, fingerprint } = handle;
    const forged = Object.freeze({ datasetId, revision, fingerprint }) as PreparedDataset;

    expect(() => reduceOneBestHit(forged, { scoreDefinitionId: "bitscore" })).toThrowError(
      new TypeError("Expected a handle from prepareDataset."),
    );
    expect(() => reduceOneBestHit(forged, null as unknown as OneBestHitRequest)).toThrowError(
      new TypeError("Expected a handle from prepareDataset."),
    );
    expect(() =>
      reduceOneBestHit(null as unknown as PreparedDataset, { scoreDefinitionId: "bitscore" }),
    ).toThrowError(new TypeError("Expected a handle from prepareDataset."));
  });

  test("returns structured diagnostics for unknown score definitions, missing direction, unknown sourceId, and unknown/duplicate pairIds", () => {
    const prepared = unwrap(prepareDataset(scoredDataset()));

    expect(reduceOneBestHit(prepared, { scoreDefinitionId: "missing-score" })).toMatchObject({
      ok: false,
      diagnostics: [{ code: "unresolved-reference", path: ["scoreDefinitionId"] }],
    });

    expect(reduceOneBestHit(prepared, { scoreDefinitionId: "custom" })).toMatchObject({
      ok: false,
      diagnostics: [{ code: "invalid-score", path: ["direction"] }],
    });

    expect(
      reduceOneBestHit(prepared, { scoreDefinitionId: "bitscore", sourceId: "unknown-source" }),
    ).toMatchObject({
      ok: false,
      diagnostics: [{ code: "unresolved-reference", path: ["sourceId"] }],
    });

    expect(
      reduceOneBestHit(prepared, {
        scoreDefinitionId: "bitscore",
        pairIds: ["p1", "no-such-pair"],
      }),
    ).toMatchObject({
      ok: false,
      diagnostics: [{ code: "unresolved-reference", path: ["pairIds", 1] }],
    });

    expect(
      reduceOneBestHit(prepared, { scoreDefinitionId: "bitscore", pairIds: ["p1", "p2", "p1"] }),
    ).toMatchObject({
      ok: false,
      diagnostics: [{ code: "duplicate-id", path: ["pairIds", 2] }],
    });

    // Collects multiple independent semantic request diagnostics without throwing.
    const multi = reduceOneBestHit(prepared, {
      scoreDefinitionId: "custom",
      sourceId: "nope",
      pairIds: ["ghost", "ghost"],
    });
    expect(multi.ok).toBe(false);
    if (!multi.ok) {
      expect(multi.diagnostics.map((d) => [d.code, d.path])).toEqual([
        ["invalid-score", ["direction"]],
        ["unresolved-reference", ["sourceId"]],
        ["unresolved-reference", ["pairIds", 0]],
        ["duplicate-id", ["pairIds", 1]],
      ]);
      expect(Object.isFrozen(multi)).toBe(true);
      expect(Object.isFrozen(multi.diagnostics)).toBe(true);
      expect(Object.isFrozen(multi.diagnostics[0]!.path)).toBe(true);
    }
  });

  test("rejects malformed requests and accessors without throwing or invoking getters", () => {
    const prepared = unwrap(prepareDataset(scoredDataset()));
    let accessed = false;
    const withGetter = {
      get scoreDefinitionId() {
        accessed = true;
        return "bitscore";
      },
    };
    expect(reduceOneBestHit(prepared, withGetter as OneBestHitRequest)).toMatchObject({
      ok: false,
      diagnostics: [{ code: "invalid-shape", path: ["scoreDefinitionId"] }],
    });
    expect(accessed).toBe(false);

    for (const [bad, path] of [
      [null, []],
      [{}, ["scoreDefinitionId"]],
      [{ scoreDefinitionId: "" }, ["scoreDefinitionId"]],
      [{ scoreDefinitionId: "bitscore", extra: true }, ["extra"]],
      [{ scoreDefinitionId: "bitscore", direction: "higher" }, ["direction"]],
      [{ scoreDefinitionId: "bitscore", missingScore: "drop" }, ["missingScore"]],
      [{ scoreDefinitionId: "bitscore", ties: "first" }, ["ties"]],
      [{ scoreDefinitionId: "bitscore", sourceId: undefined }, ["sourceId"]],
      [{ scoreDefinitionId: "bitscore", pairIds: ["p1", ""] }, ["pairIds", 1]],
      [{ scoreDefinitionId: "bitscore", pairIds: "p1" }, ["pairIds"]],
    ] as const) {
      expect(reduceOneBestHit(prepared, bad as unknown as OneBestHitRequest)).toMatchObject({
        ok: false,
        diagnostics: [{ code: "invalid-shape", path }],
      });
    }
  });

  test("accepts plain request objects parsed in another realm", () => {
    const prepared = unwrap(prepareDataset(scoredDataset()));
    const request: OneBestHitRequest = runInNewContext(
      'JSON.parse(\'{"scoreDefinitionId":"bitscore","pairIds":["p3","p1"]}\')',
    );
    const reduced = unwrap(reduceOneBestHit(prepared, request));
    expect(reduced.retainedPairIds).toEqual(["p1"]);
    expect(reduced.droppedPairIds).toEqual(["p3"]);
    expect(reduced.counts.tiedQueries).toBe(1);
  });
});

describe("reduceOneBestHit scoring, direction, multi-observation, missing-score, and tie semantics", () => {
  test("supports higher-is-better, lower-is-better, and explicit direction override or unspecified resolution", () => {
    const data = scoredDataset();
    data.observations[0]!.scores.push({
      raw: "-10.5",
      definitionId: "custom",
      numericValue: -10.5,
    });
    data.observations[1]!.scores.push({ raw: "0", definitionId: "custom", numericValue: 0 });
    data.observations[2]!.scores.push({ raw: "-25", definitionId: "custom", numericValue: -25 });
    const prepared = unwrap(prepareDataset(data));

    // Higher-is-better (derived): p2=100 beats p1=50 and p3=50 (second-place tie is NOT a winning tie).
    const high = unwrap(reduceOneBestHit(prepared, { scoreDefinitionId: "bitscore" }));
    expect(high).toEqual({
      datasetId: "example",
      revision: "r1",
      scoreDefinitionId: "bitscore",
      sourceId: null,
      direction: "higher-is-better",
      missingScore: "rank-last",
      ties: "canonical-first",
      retainedPairIds: ["p2"],
      droppedPairIds: ["p1", "p3"],
      counts: {
        inputPairs: 3,
        retainedPairs: 1,
        droppedPairs: 2,
        queryFeatures: 1,
        tiedQueries: 0,
        unscoredPairs: 0,
        excludedUnscoredPairs: 0,
      },
    });

    // Lower-is-better (derived): p3=1e-120 beats p1=1e-20 and p2=1e-5.
    const low = unwrap(reduceOneBestHit(prepared, { scoreDefinitionId: "evalue" }));
    expect(low.direction).toBe("lower-is-better");
    expect(low.retainedPairIds).toEqual(["p3"]);
    expect(low.droppedPairIds).toEqual(["p1", "p2"]);
    expect(low.counts.tiedQueries).toBe(0);

    // Explicit direction overrides definition direction: bitscore with lower-is-better ties p1=50 & p3=50.
    const overridden = unwrap(
      reduceOneBestHit(prepared, {
        scoreDefinitionId: "bitscore",
        direction: "lower-is-better",
        ties: "keep-all-ties",
      }),
    );
    expect(overridden.direction).toBe("lower-is-better");
    expect(overridden.retainedPairIds).toEqual(["p1", "p3"]);
    expect(overridden.droppedPairIds).toEqual(["p2"]);
    expect(overridden.counts.tiedQueries).toBe(1);

    // Unspecified direction succeeds when explicit direction is provided (handles negative scores & 0).
    const customLow = unwrap(
      reduceOneBestHit(prepared, { scoreDefinitionId: "custom", direction: "lower-is-better" }),
    );
    expect(customLow.retainedPairIds).toEqual(["p3"]); // -25 < -10.5 < 0
    const customHigh = unwrap(
      reduceOneBestHit(prepared, { scoreDefinitionId: "custom", direction: "higher-is-better" }),
    );
    expect(customHigh.retainedPairIds).toEqual(["p2"]); // 0 > -10.5 > -25
  });

  test("aggregates multiple matching observations per anchor pair using best score by direction and respects sourceId filtering", () => {
    const data = scoredDataset();
    // Add second observations on p1 and p2 from both "manual" and "lifted", plus raw-only and other-def scores.
    data.observations = [
      {
        id: "o1-manual-low",
        pairId: "p1",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [
          { raw: "10", definitionId: "bitscore", numericValue: 10 },
          { raw: "1e-3", definitionId: "evalue", numericValue: 1e-3 },
          { raw: "999L", definitionId: "bitscore", numericValue: null }, // non-numeric ignored
        ],
      },
      {
        id: "o1-manual-high",
        pairId: "p1",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [
          { raw: "80", definitionId: "bitscore", numericValue: 80 },
          { raw: "80", definitionId: "bitscore", numericValue: 80 }, // same pair duplicate score -> not a tie across pairs
          { raw: "1e-40", definitionId: "evalue", numericValue: 1e-40 },
        ],
      },
      {
        id: "o2-manual",
        pairId: "p2",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [
          { raw: "70", definitionId: "bitscore", numericValue: 70 },
          { raw: "1e-30", definitionId: "evalue", numericValue: 1e-30 },
        ],
      },
      {
        id: "o2-lifted",
        pairId: "p2",
        sourceId: "lifted",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [
          { raw: "200", definitionId: "bitscore", numericValue: 200 },
          { raw: "1e-2", definitionId: "evalue", numericValue: 1e-2 },
        ],
      },
      {
        id: "o3-lifted",
        pairId: "p3",
        sourceId: "lifted",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [{ raw: "5", definitionId: "bitscore", numericValue: 5 }],
      },
    ];
    const prepared = unwrap(prepareDataset(data));

    // Unfiltered higher-is-better: p1=max(10,80)=80, p2=max(70,200)=200, p3=5 -> p2 wins.
    const allHigh = unwrap(reduceOneBestHit(prepared, { scoreDefinitionId: "bitscore" }));
    expect(allHigh.retainedPairIds).toEqual(["p2"]);
    expect(allHigh.counts).toEqual({
      inputPairs: 3,
      retainedPairs: 1,
      droppedPairs: 2,
      queryFeatures: 1,
      tiedQueries: 0,
      unscoredPairs: 0,
      excludedUnscoredPairs: 0,
    });

    // Filtered to manual higher-is-better: p1=max(10,80)=80, p2=70, p3=unscored -> p1 wins, 1 unscored.
    const manualHigh = unwrap(
      reduceOneBestHit(prepared, { scoreDefinitionId: "bitscore", sourceId: "manual" }),
    );
    expect(manualHigh.sourceId).toBe("manual");
    expect(manualHigh.retainedPairIds).toEqual(["p1"]);
    expect(manualHigh.droppedPairIds).toEqual(["p2", "p3"]);
    expect(manualHigh.counts).toEqual({
      inputPairs: 3,
      retainedPairs: 1,
      droppedPairs: 2,
      queryFeatures: 1,
      tiedQueries: 0,
      unscoredPairs: 1,
      excludedUnscoredPairs: 0,
    });

    // Unfiltered lower-is-better: p1=min(1e-3,1e-40)=1e-40, p2=min(1e-30,1e-2)=1e-30, p3=unscored -> p1 wins.
    const allLow = unwrap(reduceOneBestHit(prepared, { scoreDefinitionId: "evalue" }));
    expect(allLow.retainedPairIds).toEqual(["p1"]);
    expect(allLow.counts.unscoredPairs).toBe(1);
    expect(allLow.counts.tiedQueries).toBe(0);
  });

  test("distinguishes rank-last vs exclude for missing and non-numeric scores with exact summary counts", () => {
    const data = emptyDataset();
    data.features = [
      makeFeature("nq", "aq", "chr1", "qMix", 0, 10),
      makeFeature("nq", "aq", "chr1", "qAllUnscored", 20, 30),
      makeFeature("nq", "aq", "chr1", "qSingleUnscored", 40, 50),
      makeFeature("ns", "as", "chr1", "s1", 0, 10),
      makeFeature("ns", "as", "chr1", "s2", 20, 30),
    ];
    data.scoreDefinitions = [
      { id: "score", name: "score", description: "Score", units: null, direction: "higher" },
    ];
    // Put unscored pair FIRST for qMix to ensure scored pair still beats earlier unscored pair under rank-last.
    data.anchorPairs = [
      {
        id: "mix-unscored",
        query: { annotationSetId: "nq", featureId: "qMix" },
        subject: { annotationSetId: "ns", featureId: "s1" },
      },
      {
        id: "mix-scored",
        query: { annotationSetId: "nq", featureId: "qMix" },
        subject: { annotationSetId: "ns", featureId: "s2" },
      },
      {
        id: "all-u1",
        query: { annotationSetId: "nq", featureId: "qAllUnscored" },
        subject: { annotationSetId: "ns", featureId: "s1" },
      },
      {
        id: "all-u2",
        query: { annotationSetId: "nq", featureId: "qAllUnscored" },
        subject: { annotationSetId: "ns", featureId: "s2" },
      },
      {
        id: "single-u",
        query: { annotationSetId: "nq", featureId: "qSingleUnscored" },
        subject: { annotationSetId: "ns", featureId: "s1" },
      },
    ];
    data.observations = [
      {
        id: "obs-raw-only",
        pairId: "mix-unscored",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [{ raw: "NA", definitionId: "score", numericValue: null }],
      },
      {
        id: "obs-scored",
        pairId: "mix-scored",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [{ raw: "-5", definitionId: "score", numericValue: -5 }],
      },
      {
        id: "obs-unlinked-def",
        pairId: "all-u1",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [{ raw: "100", definitionId: null, numericValue: null }],
      },
      // all-u2 and single-u have zero observations at all
    ];
    const prepared = unwrap(prepareDataset(data));

    // 1. rank-last + canonical-first (default):
    //    qMix -> mix-scored (-5 beats unscored even though negative!)
    //    qAllUnscored -> all-u1 (tied unscored, canonical-first)
    //    qSingleUnscored -> single-u (single unscored, not tied)
    const rankLastFirst = unwrap(
      reduceOneBestHit(prepared, {
        scoreDefinitionId: "score",
        missingScore: "rank-last",
        ties: "canonical-first",
      }),
    );
    expect(rankLastFirst.retainedPairIds).toEqual(["mix-scored", "all-u1", "single-u"]);
    expect(rankLastFirst.droppedPairIds).toEqual(["mix-unscored", "all-u2"]);
    expect(rankLastFirst.counts).toEqual({
      inputPairs: 5,
      retainedPairs: 3,
      droppedPairs: 2,
      queryFeatures: 3,
      tiedQueries: 1,
      unscoredPairs: 4,
      excludedUnscoredPairs: 0,
    });

    // 2. rank-last + keep-all-ties:
    //    qMix -> mix-scored
    //    qAllUnscored -> all-u1, all-u2
    //    qSingleUnscored -> single-u
    const rankLastAll = unwrap(
      reduceOneBestHit(prepared, {
        scoreDefinitionId: "score",
        missingScore: "rank-last",
        ties: "keep-all-ties",
      }),
    );
    expect(rankLastAll.retainedPairIds).toEqual(["mix-scored", "all-u1", "all-u2", "single-u"]);
    expect(rankLastAll.droppedPairIds).toEqual(["mix-unscored"]);
    expect(rankLastAll.counts).toEqual({
      inputPairs: 5,
      retainedPairs: 4,
      droppedPairs: 1,
      queryFeatures: 3,
      tiedQueries: 1,
      unscoredPairs: 4,
      excludedUnscoredPairs: 0,
    });

    // 3. exclude + keep-all-ties:
    //    only mix-scored is eligible; all 4 unscored pairs are excluded; 0 tied queries.
    const excludeAll = unwrap(
      reduceOneBestHit(prepared, {
        scoreDefinitionId: "score",
        missingScore: "exclude",
        ties: "keep-all-ties",
      }),
    );
    expect(excludeAll.retainedPairIds).toEqual(["mix-scored"]);
    expect(excludeAll.droppedPairIds).toEqual(["mix-unscored", "all-u1", "all-u2", "single-u"]);
    expect(excludeAll.counts).toEqual({
      inputPairs: 5,
      retainedPairs: 1,
      droppedPairs: 4,
      queryFeatures: 3,
      tiedQueries: 0,
      unscoredPairs: 4,
      excludedUnscoredPairs: 4,
    });
  });

  test("preserves canonical dataset order regardless of caller pairIds ordering and handles empty subsets, self-comparisons, and non-mutation", () => {
    const data = emptyDataset();
    data.comparison.subject = data.comparison.query;
    data.features = [
      makeFeature("nq", "aq", "chr1", "g1", 0, 10),
      makeFeature("nq", "aq", "chr1", "g2", 20, 30),
      makeFeature("nq", "aq", "chr1", "g3", 40, 50),
    ];
    data.scoreDefinitions = [
      { id: "s", name: "s", description: "Score", units: null, direction: "higher" },
    ];
    data.anchorPairs = [
      {
        id: "g1-g1",
        query: { annotationSetId: "nq", featureId: "g1" },
        subject: { annotationSetId: "nq", featureId: "g1" },
      },
      {
        id: "g2-g1",
        query: { annotationSetId: "nq", featureId: "g2" },
        subject: { annotationSetId: "nq", featureId: "g1" },
      },
      {
        id: "g1-g2",
        query: { annotationSetId: "nq", featureId: "g1" },
        subject: { annotationSetId: "nq", featureId: "g2" },
      },
      {
        id: "g1-g3",
        query: { annotationSetId: "nq", featureId: "g1" },
        subject: { annotationSetId: "nq", featureId: "g3" },
      },
    ];
    data.observations = [
      {
        id: "o-g1-g1",
        pairId: "g1-g1",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [{ raw: "10", definitionId: "s", numericValue: 10 }],
      },
      {
        id: "o-g2-g1",
        pairId: "g2-g1",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [{ raw: "1", definitionId: "s", numericValue: 1 }],
      },
      {
        id: "o-g1-g2",
        pairId: "g1-g2",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [{ raw: "10", definitionId: "s", numericValue: 10 }],
      },
      {
        id: "o-g1-g3",
        pairId: "g1-g3",
        sourceId: "manual",
        sourceGroup: null,
        sourceRecord: null,
        tags: [],
        scores: [{ raw: "5", definitionId: "s", numericValue: 5 }],
      },
    ];

    const prepared = unwrap(prepareDataset(data));

    // Caller supplies pairIds in reverse order; canonical-first MUST still retain g1-g1 (not g1-g2),
    // and caller's request / pairIds array must never be mutated.
    const pairIds = ["g1-g3", "g1-g2", "g2-g1", "g1-g1"];
    const request: OneBestHitRequest = { scoreDefinitionId: "s", pairIds };
    const canonicalFirst = unwrap(reduceOneBestHit(prepared, request));
    expect(pairIds).toEqual(["g1-g3", "g1-g2", "g2-g1", "g1-g1"]);
    expect(canonicalFirst.retainedPairIds).toEqual(["g1-g1", "g2-g1"]);
    expect(canonicalFirst.droppedPairIds).toEqual(["g1-g2", "g1-g3"]);
    expect(canonicalFirst.counts).toEqual({
      inputPairs: 4,
      retainedPairs: 2,
      droppedPairs: 2,
      queryFeatures: 2,
      tiedQueries: 1,
      unscoredPairs: 0,
      excludedUnscoredPairs: 0,
    });

    const keepAll = unwrap(
      reduceOneBestHit(prepared, { scoreDefinitionId: "s", pairIds, ties: "keep-all-ties" }),
    );
    expect(keepAll.retainedPairIds).toEqual(["g1-g1", "g2-g1", "g1-g2"]);
    expect(keepAll.droppedPairIds).toEqual(["g1-g3"]);
    expect(keepAll.counts.tiedQueries).toBe(1);

    // Empty pairIds subset yields zeroed counts.
    const emptySubset = unwrap(reduceOneBestHit(prepared, { scoreDefinitionId: "s", pairIds: [] }));
    expect(emptySubset.retainedPairIds).toEqual([]);
    expect(emptySubset.droppedPairIds).toEqual([]);
    expect(emptySubset.counts).toEqual({
      inputPairs: 0,
      retainedPairs: 0,
      droppedPairs: 0,
      queryFeatures: 0,
      tiedQueries: 0,
      unscoredPairs: 0,
      excludedUnscoredPairs: 0,
    });

    // Returned structures are deep-frozen.
    expect(() => (canonicalFirst.retainedPairIds as string[]).push("x")).toThrow(TypeError);
    expect(() => (canonicalFirst.droppedPairIds as string[]).push("x")).toThrow(TypeError);
    expect(() => Object.assign(canonicalFirst.counts, { inputPairs: 99 })).toThrow(TypeError);
  });
});

describe("T03 compact reference fixture oneBestSubject on/off parity", () => {
  const fixtureRoot = resolve(process.cwd(), "fixtures/reference/compact");

  function parseBed(
    filename: string,
    annotationSetId: string,
    assemblyId: string,
  ): AnnotationFeature[] {
    const lines = readFileSync(resolve(fixtureRoot, "inputs", filename), "utf8")
      .trim()
      .split(/\r?\n/);
    return lines.map((line) => {
      const [sequenceId, startRaw, endRaw, id, , strandRaw] = line.split("\t");
      return {
        annotationSetId,
        id: id!,
        sequence: { assemblyId, sequenceId: sequenceId! },
        start: Number(startRaw),
        end: Number(endRaw),
        kind: "gene",
        strand: strandRaw === "+" ? "forward" : strandRaw === "-" ? "reverse" : "unknown",
      };
    });
  }

  function parseAnchors(
    filename: string,
    sourceId: string,
    pairByKey: Map<string, AnchorPair>,
    pairs: AnchorPair[],
    observations: AnchorObservation[],
  ) {
    const lines = readFileSync(resolve(fixtureRoot, "inputs", filename), "utf8")
      .trim()
      .split(/\r?\n/)
      .filter((line) => line.length > 0 && !line.startsWith("#"));
    lines.forEach((line, rowIndex) => {
      const [qGene, sGene, rawScore] = line.split("\t");
      const key = `${qGene}\0${sGene}`;
      let pair = pairByKey.get(key);
      if (!pair) {
        pair = {
          id: `${qGene}--${sGene}`,
          query: { annotationSetId: "nq", featureId: qGene! },
          subject: { annotationSetId: "ns", featureId: sGene! },
        };
        pairByKey.set(key, pair);
        pairs.push(pair);
      }
      // Match T03 R numeric coercion behavior (`sub("L$", "", score)` -> numeric).
      const numeric = Number(rawScore!.replace(/L$/, ""));
      observations.push({
        id: `${sourceId}-obs-${rowIndex}`,
        pairId: pair.id,
        sourceId,
        sourceGroup: null,
        sourceRecord: String(rowIndex + 1),
        tags: rawScore!.endsWith("L") ? ["L"] : [],
        scores: [
          {
            raw: rawScore!,
            definitionId: "mcscan-score",
            numericValue: Number.isFinite(numeric) ? numeric : null,
          },
        ],
      });
    });
  }

  function buildCompactT03Dataset(liftedFilename: string, includeSeed: boolean): SyntenyDataset {
    const data = emptyDataset();
    data.comparison = {
      query: { assemblyId: "aq", annotationSetId: "nq", sequenceIds: ["Q1", "Q2"] },
      subject: { assemblyId: "as", annotationSetId: "ns", sequenceIds: ["S1", "S2"] },
    };
    data.sequences = [
      { assemblyId: "aq", id: "Q1", length: null },
      { assemblyId: "aq", id: "Q2", length: null },
      { assemblyId: "as", id: "S1", length: null },
      { assemblyId: "as", id: "S2", length: null },
    ];
    data.sources = [
      {
        id: "lifted",
        kind: "file",
        label: liftedFilename,
        uri: null,
        sha256: null,
        producer: { name: "mcscan", version: null },
      },
    ];
    data.provenance.sourceIds = ["lifted"];
    if (includeSeed) {
      data.sources.push({
        id: "seed",
        kind: "file",
        label: "seed.anchors",
        uri: null,
        sha256: null,
        producer: { name: "mcscan", version: null },
      });
      data.provenance.sourceIds.push("seed");
    }
    data.scoreDefinitions = [
      {
        id: "mcscan-score",
        name: "MCscan score",
        description: "Captured T03 numeric anchor score",
        units: null,
        direction: "higher",
      },
    ];
    data.features = [...parseBed("query.bed", "nq", "aq"), ...parseBed("subject.bed", "ns", "as")];
    const pairByKey = new Map<string, AnchorPair>();
    const pairs: AnchorPair[] = [];
    const observations: AnchorObservation[] = [];
    // Parse lifted first to preserve canonical anchor_full order from T03 capture.
    parseAnchors(liftedFilename, "lifted", pairByKey, pairs, observations);
    if (includeSeed) parseAnchors("seed.anchors", "seed", pairByKey, pairs, observations);
    data.anchorPairs = pairs;
    data.observations = observations;
    return data;
  }

  function matchedReferencePairs(microAnchors: {
    q_Gene: (string | null)[];
    s_Gene: (string | null)[];
  }): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < microAnchors.q_Gene.length; i++) {
      const q = microAnchors.q_Gene[i];
      const s = microAnchors.s_Gene[i];
      if (q !== null && s !== null) {
        const id = `${q}--${s}`;
        if (!seen.has(id)) {
          seen.add(id);
          out.push(id);
        }
      }
    }
    return out;
  }

  test("matches T03 compact case 0 (scores-overlap) oneBestSubject off/on and demonstrates sourceId isolation from seed.anchors", () => {
    const captured = JSON.parse(
      readFileSync(resolve(fixtureRoot, "raw/results.json"), "utf8"),
    ) as Array<{
      id: string;
      steps: Array<{
        id: string;
        oneBestSubject: boolean;
        result: { microAnchors: { q_Gene: (string | null)[]; s_Gene: (string | null)[] } };
      }>;
    }>;
    const case0 = captured[0]!;
    expect(case0.id).toBe("scores-overlap");

    const refOffPairs = matchedReferencePairs(case0.steps[0]!.result.microAnchors);
    const refOnPairs = matchedReferencePairs(case0.steps[1]!.result.microAnchors);

    const dataset = buildCompactT03Dataset("lifted.anchors", true);
    const prepared = unwrap(prepareDataset(dataset));

    // Region Q1:[0,60), S1:[0,120) matching T03 steps 0 and 1.
    const region = unwrap(
      selectRegions(prepared, {
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 60 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 120 },
      }),
    );

    // Filter pairs that have lifted observations (the anchor_full set in ShinySyn).
    const liftedPairIds = new Set(
      region.observations.filter((o) => o.sourceId === "lifted").map((o) => o.pairId),
    );
    const regionalLiftedPairs = region.pairs
      .filter((p) => liftedPairIds.has(p.id))
      .map((p) => p.id);

    // oneBestSubject: OFF — exact set parity with T03 step 0 (all-off).
    expect([...regionalLiftedPairs].sort()).toEqual([...refOffPairs].sort());

    // oneBestSubject: ON — scoped to lifted source, exact match with T03 step 1 (all-on)!
    const reduced = unwrap(
      reduceOneBestHit(prepared, {
        scoreDefinitionId: "mcscan-score",
        sourceId: "lifted",
        pairIds: regionalLiftedPairs,
      }),
    );
    expect(reduced.retainedPairIds).toEqual(refOnPairs);
    expect(reduced.retainedPairIds).toEqual([
      "q1--s2",
      "q2--s2",
      "qOverlap--sOverlap",
      "qTiny--sTiny",
    ]);
    expect(reduced.droppedPairIds).toEqual(["q1--s1", "q1--sOverlap", "q2--s1"]);
    expect(reduced.counts).toEqual({
      inputPairs: 7,
      retainedPairs: 4,
      droppedPairs: 3,
      queryFeatures: 4,
      tiedQueries: 1, // q2--s2 (7) tied with q2--s1 (7)
      unscoredPairs: 0,
      excludedUnscoredPairs: 0,
    });

    // Without sourceId isolation, seed.anchors (q1--s1 = 100) collides and ties with lifted (q1--s2 = 100),
    // changing q1's canonical-first winner to q1--s1!
    const unfiltered = unwrap(
      reduceOneBestHit(prepared, {
        scoreDefinitionId: "mcscan-score",
        pairIds: regionalLiftedPairs,
      }),
    );
    expect(unfiltered.retainedPairIds).toEqual([
      "q1--s1",
      "q2--s2",
      "qOverlap--sOverlap",
      "qTiny--sTiny",
    ]);
    expect(unfiltered.counts.tiedQueries).toBe(2);
  });

  test("matches T03 compact case 1 (numeric-ties) oneBestSubject off/on and supports keep-all-ties", () => {
    const captured = JSON.parse(
      readFileSync(resolve(fixtureRoot, "raw/results.json"), "utf8"),
    ) as Array<{
      id: string;
      steps: Array<{
        id: string;
        oneBestSubject: boolean;
        result: { microAnchors: { q_Gene: (string | null)[]; s_Gene: (string | null)[] } };
      }>;
    }>;
    const case1 = captured[1]!;
    expect(case1.id).toBe("numeric-ties");

    const refOffPairs = matchedReferencePairs(case1.steps[0]!.result.microAnchors);
    const refOnPairs = matchedReferencePairs(case1.steps[1]!.result.microAnchors);

    const dataset = buildCompactT03Dataset("numeric.anchors", false);
    const prepared = unwrap(prepareDataset(dataset));

    const region = unwrap(
      selectRegions(prepared, {
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 60 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 120 },
      }),
    );

    // oneBestSubject: OFF
    expect(region.pairs.map((p) => p.id)).toEqual(refOffPairs);

    // oneBestSubject: ON (canonical-first default)
    const reduced = unwrap(
      reduceOneBestHit(prepared, {
        scoreDefinitionId: "mcscan-score",
        sourceId: "lifted",
        pairIds: region.pairs.map((p) => p.id),
      }),
    );
    expect(reduced.retainedPairIds).toEqual(refOnPairs);
    expect(reduced.retainedPairIds).toEqual(["q1--s2", "q2--s1"]);
    expect(reduced.droppedPairIds).toEqual(["q1--s1", "q1--sOverlap", "q2--s2"]);
    expect(reduced.counts).toEqual({
      inputPairs: 5,
      retainedPairs: 2,
      droppedPairs: 3,
      queryFeatures: 2,
      tiedQueries: 2,
      unscoredPairs: 0,
      excludedUnscoredPairs: 0,
    });

    // Opt-in keep-all-ties retains both tied winners for q1 and both for q2.
    const keepTies = unwrap(
      reduceOneBestHit(prepared, {
        scoreDefinitionId: "mcscan-score",
        sourceId: "lifted",
        pairIds: region.pairs.map((p) => p.id),
        ties: "keep-all-ties",
      }),
    );
    expect(keepTies.retainedPairIds).toEqual(["q1--s2", "q1--sOverlap", "q2--s1", "q2--s2"]);
    expect(keepTies.droppedPairIds).toEqual(["q1--s1"]);
    expect(keepTies.counts.tiedQueries).toBe(2);
  });
});
