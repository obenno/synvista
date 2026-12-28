import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { summarizeDataset, validateDataset, type SyntenyDataset } from "@axonflux/synvista-core";
import {
  SYNVISTA_COLUMNAR_FORMAT,
  packSynvistaColumnar,
  prepareSynvistaPayload,
  unpackSynvistaPayload,
  type SynvistaColumnarEnvelope,
} from "../src/index.js";
import { makeTestDataset } from "./helpers/test-env.js";

function loadCompactFixtures(): Record<string, Record<string, SyntenyDataset>> {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), "fixtures/canonical/compact/datasets.json"), "utf8"),
  ) as Record<string, Record<string, SyntenyDataset>>;
}

describe("unpackSynvistaPayload & columnar transport", () => {
  it("passes through canonical 0.1.0 JSON objects and raw JSON strings", () => {
    const fixture = loadCompactFixtures()["eligible-reverse-unequal"]!.unfiltered!;

    const fromObj = unpackSynvistaPayload(fixture);
    expect(fromObj.ok).toBe(true);
    if (!fromObj.ok) return;
    expect(fromObj.value).toEqual(fixture);

    const fromString = unpackSynvistaPayload(JSON.stringify(fixture));
    expect(fromString.ok).toBe(true);
    if (!fromString.ok) return;
    expect(fromString.value).toEqual(fixture);

    const prepared = prepareSynvistaPayload(JSON.stringify(fixture));
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(summarizeDataset(prepared.value).counts.pairs).toBe(fixture.anchorPairs.length);
  });

  it("unpacks a hand-crafted synvista-columnar/1 envelope covering every canonical collection", () => {
    const envelope: SynvistaColumnarEnvelope = {
      format: SYNVISTA_COLUMNAR_FORMAT,
      schemaVersion: "0.1.0",
      datasetId: "ds-col-full",
      revision: "r1",
      coordinateSystem: "zero-based-half-open",
      comparison: {
        query: { assemblyId: "asm-q", annotationSetId: "ann-q", sequenceIds: ["chrQ1"] },
        subject: { assemblyId: "asm-s", annotationSetId: "ann-s", sequenceIds: ["chrS1"] },
      },
      assemblies: {
        id: ["asm-q", "asm-s"],
        label: ["Query Genome", null],
        accession: ["GCA_0001", null],
      },
      sequences: {
        assemblyId: ["asm-q", "asm-s"],
        id: ["chrQ1", "chrS1"],
        label: ["Q1", null],
        length: [10000, null],
      },
      annotationSets: {
        id: ["ann-q", "ann-s"],
        assemblyId: ["asm-q", "asm-s"],
        label: ["Query Genes", null],
        version: ["v1", null],
      },
      features: {
        annotationSetId: ["ann-q", "ann-q", "ann-s", "ann-s"],
        id: ["qf1", "qf2", "sf1", "sf2"],
        assemblyId: ["asm-q", "asm-q", "asm-s", "asm-s"],
        sequenceId: ["chrQ1", "chrQ1", "chrS1", "chrS1"],
        start: [100, 500, 200, 700],
        end: [300, 800, 400, 950],
        kind: ["gene", "gene", "gene", "gene"],
        strand: ["forward", "reverse", "forward", "unknown"],
        label: ["GeneA", null, "GeneB", null],
      },
      anchorPairs: {
        id: ["p1", "p2"],
        queryFeatureId: ["qf1", "qf2"],
        subjectFeatureId: ["sf1", "sf2"],
      },
      observations: {
        id: ["o1", "o2"],
        pairId: ["p1", "p2"],
        sourceId: ["src-seed", "src-seed"],
        sourceGroupId: ["g1", null],
        sourceRecord: ["row:1", "row:2"],
        tags: [["L"], []],
        scoreRaw: ["120.5", "95.0"],
        scoreDefinitionId: ["bitscore", "bitscore"],
        scoreNumericValue: [120.5, 95.0],
      },
      blocks: {
        id: ["b1"],
        querySequenceId: ["chrQ1"],
        queryStart: [100],
        queryEnd: [800],
        subjectSequenceId: ["chrS1"],
        subjectStart: [200],
        subjectEnd: [950],
        orientation: ["forward"],
        membershipCoverage: ["complete"],
        sourceIds: [["src-seed"]],
        metrics: [
          [
            {
              name: "anchor-count",
              value: 2,
              description: "Supporting anchor pairs",
              sourceIds: ["src-seed"],
            },
          ],
        ],
      },
      memberships: {
        blockId: ["b1", "b1"],
        pairId: ["p1", "p2"],
        observationIds: [["o1"], ["o2"]],
      },
      sources: {
        id: ["src-seed"],
        kind: ["file"],
        label: ["seed.anchors"],
        uri: ["file:///seed.anchors"],
        sha256: ["a".repeat(64)],
        producerName: ["jcvi"],
        producerVersion: ["1.4"],
      },
      sourceGroups: {
        sourceId: ["src-seed"],
        id: ["g1"],
        rawHeader: ["###"],
        ordinal: [1],
      },
      sourceMappings: {
        id: ["map1"],
        sourceId: ["src-seed"],
        groupId: ["g1"],
        blockIds: [["b1"]],
        basisKind: ["explicit"],
        basisObservationIds: [["o1"]],
        basisDescription: ["Explicit mapping evidence"],
      },
      scoreDefinitions: {
        id: ["bitscore"],
        name: ["bitscore"],
        description: ["Alignment bitscore"],
        units: ["bits"],
        direction: ["higher"],
      },
      provenance: {
        sourceIds: ["src-seed"],
        transformations: [
          {
            name: "r-builder",
            version: "0.0.0",
            inputSourceIds: ["src-seed"],
            options: { minPairs: 2 },
            description: "Constructed in R",
          },
        ],
      },
    };

    const unpacked = unpackSynvistaPayload(envelope);
    expect(unpacked.ok, JSON.stringify(unpacked)).toBe(true);
    if (!unpacked.ok) return;

    const validated = validateDataset(unpacked.value);
    expect(validated.ok).toBe(true);

    expect(unpacked.value.assemblies).toEqual([
      { id: "asm-q", label: "Query Genome", accession: "GCA_0001" },
      { id: "asm-s", accession: null },
    ]);
    expect(unpacked.value.sequences[1]).toEqual({
      assemblyId: "asm-s",
      id: "chrS1",
      length: null,
    });
    expect(unpacked.value.features[0]).toEqual({
      annotationSetId: "ann-q",
      id: "qf1",
      sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" },
      start: 100,
      end: 300,
      kind: "gene",
      strand: "forward",
      label: "GeneA",
    });
    expect(unpacked.value.features[1]).not.toHaveProperty("label");
    expect(unpacked.value.anchorPairs[0]).toEqual({
      id: "p1",
      query: { annotationSetId: "ann-q", featureId: "qf1" },
      subject: { annotationSetId: "ann-s", featureId: "sf1" },
    });
    expect(unpacked.value.observations[0]).toEqual({
      id: "o1",
      pairId: "p1",
      sourceId: "src-seed",
      sourceGroup: { sourceId: "src-seed", groupId: "g1" },
      sourceRecord: "row:1",
      tags: ["L"],
      scores: [{ raw: "120.5", definitionId: "bitscore", numericValue: 120.5 }],
    });
    expect(unpacked.value.observations[1]?.sourceGroup).toBeNull();
    expect(unpacked.value.sourceMappings[0]).toEqual({
      id: "map1",
      sourceGroup: { sourceId: "src-seed", groupId: "g1" },
      blockIds: ["b1"],
      basis: {
        kind: "explicit",
        observationIds: ["o1"],
        description: "Explicit mapping evidence",
      },
    });
  });

  it("supports shorthand columns (blocks.sourceId, memberships.observationId) and nested observations.scores", () => {
    const envelope: SynvistaColumnarEnvelope = {
      format: SYNVISTA_COLUMNAR_FORMAT,
      schemaVersion: "0.1.0",
      datasetId: "ds-shorthand",
      revision: "r1",
      comparison: {
        query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1"] },
        subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1"] },
      },
      assemblies: { id: ["aq", "as"] },
      sequences: { assemblyId: ["aq", "as"], id: ["Q1", "S1"], length: [5000, 5000] },
      annotationSets: { id: ["annq", "anns"], assemblyId: ["aq", "as"] },
      features: {
        annotationSetId: ["annq", "anns"],
        id: ["qf1", "sf1"],
        assemblyId: ["aq", "as"],
        sequenceId: ["Q1", "S1"],
        start: [100, 200],
        end: [300, 400],
        kind: ["gene", "gene"],
        strand: ["forward", "forward"],
      },
      anchorPairs: { id: ["p1"], queryFeatureId: ["qf1"], subjectFeatureId: ["sf1"] },
      observations: {
        id: ["o1"],
        pairId: ["p1"],
        sourceId: ["s1"],
        scores: [
          [
            { raw: "1e-20", definitionId: "evalue", numericValue: 1e-20 },
            { raw: "120", definitionId: "bitscore", numericValue: 120 },
          ],
        ],
      },
      blocks: {
        id: ["b1"],
        querySequenceId: ["Q1"],
        queryStart: [100],
        queryEnd: [300],
        subjectSequenceId: ["S1"],
        subjectStart: [200],
        subjectEnd: [400],
        orientation: ["forward"],
        membershipCoverage: ["complete"],
        sourceId: ["s1"],
      },
      memberships: {
        blockId: ["b1"],
        pairId: ["p1"],
        observationId: ["o1"],
      },
      sources: { id: ["s1"], kind: ["synthetic"], label: ["Synth"] },
      scoreDefinitions: {
        id: ["evalue", "bitscore"],
        name: ["E-value", "Bitscore"],
        direction: ["lower", "higher"],
      },
      provenance: { sourceIds: ["s1"], transformations: [] },
    };

    const res = unpackSynvistaPayload(envelope);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.observations[0]?.scores).toHaveLength(2);
    expect(res.value.blocks[0]?.sourceIds).toEqual(["s1"]);
    expect(res.value.memberships[0]?.observationIds).toEqual(["o1"]);
  });

  it("round-trips sealed compact canonical fixtures through packSynvistaColumnar and unpackSynvistaPayload", () => {
    const fixtures = loadCompactFixtures();
    for (const [name, variants] of Object.entries(fixtures)) {
      for (const [variantName, ds] of Object.entries(variants)) {
        const label = `${name}.${variantName}`;
        const packed = packSynvistaColumnar(ds);
        expect(packed.format, label).toBe(SYNVISTA_COLUMNAR_FORMAT);
        const unpacked = unpackSynvistaPayload(packed);
        expect(unpacked.ok, `${label}: ${JSON.stringify(unpacked)}`).toBe(true);
        if (!unpacked.ok) continue;
        expect(unpacked.value, label).toEqual(ds);
      }
    }
  });

  it("returns structured diagnostics for malformed JSON, unsupported format, length mismatches, bad types, and conflicting columns", () => {
    const badJson = unpackSynvistaPayload("{not-valid-json");
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.diagnostics[0]?.code).toBe("invalid-payload");
    }

    const badFormat = unpackSynvistaPayload({ format: "synvista-columnar/999" });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) {
      expect(badFormat.diagnostics[0]?.code).toBe("unsupported-envelope");
    }

    const fixture = loadCompactFixtures()["eligible-reverse-unequal"]!.unfiltered!;
    const mismatch = packSynvistaColumnar(fixture);
    const mismatchFeatures = mismatch.features!;
    const mismatchObservations = mismatch.observations!;
    const badMismatch = {
      ...mismatch,
      features: {
        ...mismatchFeatures,
        end: mismatchFeatures.end.slice(0, -1),
      },
    };
    const mismatchRes = unpackSynvistaPayload(badMismatch);
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.diagnostics.some((d) => d.code === "column-length-mismatch")).toBe(true);
      expect(mismatchRes.diagnostics[0]?.path).toEqual(["features", "end"]);
    }

    const badColumnType = {
      ...mismatch,
      assemblies: { id: "not-an-array" },
    };
    const colTypeRes = unpackSynvistaPayload(badColumnType);
    expect(colTypeRes.ok).toBe(false);
    if (!colTypeRes.ok) {
      expect(colTypeRes.diagnostics.some((d) => d.code === "invalid-column")).toBe(true);
    }

    const conflictObs = {
      ...mismatch,
      observations: {
        ...mismatchObservations,
        scoreRaw: mismatchObservations.id.map(() => "10"),
      },
    };
    const conflictRes = unpackSynvistaPayload(conflictObs);
    expect(conflictRes.ok).toBe(false);
    if (!conflictRes.ok) {
      expect(conflictRes.diagnostics.some((d) => d.code === "invalid-column")).toBe(true);
    }

    // Semantic validation error propagated from @axonflux/synvista-core (start >= end)
    const inverted = {
      ...mismatch,
      features: {
        ...mismatchFeatures,
        start: mismatchFeatures.end.map((e) => e + 10),
      },
    };
    const invertedRes = unpackSynvistaPayload(inverted);
    expect(invertedRes.ok).toBe(false);
    if (!invertedRes.ok) {
      expect(invertedRes.diagnostics.some((d) => d.code === "invalid-interval")).toBe(true);
    }
  });

  // Allow time for fixture setup on CI; preparation still has its own 10-second limit.
  it("unpacks and prepares a 100,000-pair columnar envelope cleanly and quickly", () => {
    const N = 100_000;
    const featAnn = new Array<string>(N * 2);
    const featId = new Array<string>(N * 2);
    const featAsm = new Array<string>(N * 2);
    const featSeq = new Array<string>(N * 2);
    const featStart = new Array<number>(N * 2);
    const featEnd = new Array<number>(N * 2);
    const featKind = new Array<string>(N * 2);
    const featStrand = new Array<"forward" | "reverse" | "unknown">(N * 2);

    const pairId = new Array<string>(N);
    const pairQ = new Array<string>(N);
    const pairS = new Array<string>(N);

    const obsId = new Array<string>(N);
    const obsSrc = new Array<string>(N);
    const obsRaw = new Array<string>(N);
    const obsDef = new Array<string>(N);
    const obsNum = new Array<number>(N);

    for (let i = 0; i < N; i += 1) {
      const qid = `q${i}`;
      const sid = `s${i}`;
      const pos = i * 100;

      featAnn[i] = "annq";
      featId[i] = qid;
      featAsm[i] = "aq";
      featSeq[i] = "Q1";
      featStart[i] = pos;
      featEnd[i] = pos + 50;
      featKind[i] = "gene";
      featStrand[i] = "forward";

      const si = N + i;
      featAnn[si] = "anns";
      featId[si] = sid;
      featAsm[si] = "as";
      featSeq[si] = "S1";
      featStart[si] = pos;
      featEnd[si] = pos + 50;
      featKind[si] = "gene";
      featStrand[si] = "forward";

      pairId[i] = `p${i}`;
      pairQ[i] = qid;
      pairS[i] = sid;

      obsId[i] = `o${i}`;
      obsSrc[i] = "src1";
      obsRaw[i] = "100";
      obsDef[i] = "score";
      obsNum[i] = 100;
    }

    const envelope: SynvistaColumnarEnvelope = {
      format: SYNVISTA_COLUMNAR_FORMAT,
      schemaVersion: "0.1.0",
      datasetId: "stress-100k",
      revision: "r1",
      comparison: {
        query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1"] },
        subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1"] },
      },
      assemblies: { id: ["aq", "as"] },
      sequences: {
        assemblyId: ["aq", "as"],
        id: ["Q1", "S1"],
        length: [N * 100 + 100, N * 100 + 100],
      },
      annotationSets: { id: ["annq", "anns"], assemblyId: ["aq", "as"] },
      features: {
        annotationSetId: featAnn,
        id: featId,
        assemblyId: featAsm,
        sequenceId: featSeq,
        start: featStart,
        end: featEnd,
        kind: featKind,
        strand: featStrand,
      },
      anchorPairs: {
        id: pairId,
        queryFeatureId: pairQ,
        subjectFeatureId: pairS,
      },
      observations: {
        id: obsId,
        pairId: pairId,
        sourceId: obsSrc,
        scoreRaw: obsRaw,
        scoreDefinitionId: obsDef,
        scoreNumericValue: obsNum,
      },
      blocks: {
        id: ["b0"],
        querySequenceId: ["Q1"],
        queryStart: [0],
        queryEnd: [N * 100],
        subjectSequenceId: ["S1"],
        subjectStart: [0],
        subjectEnd: [N * 100],
        orientation: ["forward"],
        membershipCoverage: ["partial"],
        sourceId: ["src1"],
      },
      memberships: {
        blockId: ["b0"],
        pairId: ["p0"],
        observationId: ["o0"],
      },
      sources: { id: ["src1"], kind: ["synthetic"], label: ["100k stress"] },
      scoreDefinitions: { id: ["score"], name: ["score"], direction: ["higher"] },
      provenance: { sourceIds: ["src1"], transformations: [] },
    };

    const t0 = performance.now();
    const prep = prepareSynvistaPayload(envelope);
    const elapsedMs = performance.now() - t0;

    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    const summary = summarizeDataset(prep.value);
    expect(summary.counts.features).toBe(200_000);
    expect(summary.counts.pairs).toBe(100_000);
    expect(summary.counts.observations).toBe(100_000);
    expect(summary.counts.blocks).toBe(1);
    expect(elapsedMs).toBeLessThan(10_000);
  }, 30_000);

  it("rejects non-array nested list-column cells with structured invalid-column diagnostics instead of throwing or splitting strings", () => {
    const base = packSynvistaColumnar({
      ...makeTestDataset(),
      sourceGroups: [{ sourceId: "src1", id: "g1", rawHeader: "###", ordinal: 1 }],
      sourceMappings: [
        {
          id: "m1",
          sourceGroup: { sourceId: "src1", groupId: "g1" },
          blockIds: ["blk-1"],
          basis: {
            kind: "shared-pairs",
            observationIds: ["o1"],
            description: "shared",
          },
        },
      ],
    });

    const badCases: Array<{
      name: string;
      mutate: (copy: Record<string, unknown>) => void;
      expectedPathPrefix: [string, string, number];
    }> = [
      {
        name: "observations.scores non-array object",
        mutate: (c) => {
          const obs = { ...(c.observations as Record<string, unknown>) };
          delete obs.scoreRaw;
          delete obs.scoreDefinitionId;
          delete obs.scoreNumericValue;
          obs.scores = [{ raw: "10", definitionId: null, numericValue: null }, [], [], []];
          c.observations = obs;
        },
        expectedPathPrefix: ["observations", "scores", 0],
      },
      {
        name: "observations.tags scalar string",
        mutate: (c) => {
          const obs = { ...(c.observations as Record<string, unknown>) };
          obs.tags = ["tag1", null, null, null];
          c.observations = obs;
        },
        expectedPathPrefix: ["observations", "tags", 0],
      },
      {
        name: "blocks.sourceIds null",
        mutate: (c) => {
          const blk = { ...(c.blocks as Record<string, unknown>) };
          delete blk.sourceId;
          blk.sourceIds = [null, ["src1"]];
          c.blocks = blk;
        },
        expectedPathPrefix: ["blocks", "sourceIds", 0],
      },
      {
        name: "blocks.sourceIds scalar string",
        mutate: (c) => {
          const blk = { ...(c.blocks as Record<string, unknown>) };
          delete blk.sourceId;
          blk.sourceIds = ["src1", ["src1"]];
          c.blocks = blk;
        },
        expectedPathPrefix: ["blocks", "sourceIds", 0],
      },
      {
        name: "blocks.metrics number",
        mutate: (c) => {
          const blk = { ...(c.blocks as Record<string, unknown>) };
          blk.metrics = [42, null];
          c.blocks = blk;
        },
        expectedPathPrefix: ["blocks", "metrics", 0],
      },
      {
        name: "memberships.observationIds null",
        mutate: (c) => {
          const mem = { ...(c.memberships as Record<string, unknown>) };
          delete mem.observationId;
          mem.observationIds = [null, ["o2"], ["o4"]];
          c.memberships = mem;
        },
        expectedPathPrefix: ["memberships", "observationIds", 0],
      },
      {
        name: "memberships.observationIds scalar string",
        mutate: (c) => {
          const mem = { ...(c.memberships as Record<string, unknown>) };
          delete mem.observationId;
          mem.observationIds = ["o1", ["o2"], ["o4"]];
          c.memberships = mem;
        },
        expectedPathPrefix: ["memberships", "observationIds", 0],
      },
      {
        name: "sourceMappings.blockIds null",
        mutate: (c) => {
          const sm = { ...(c.sourceMappings as Record<string, unknown>) };
          sm.blockIds = [null];
          c.sourceMappings = sm;
        },
        expectedPathPrefix: ["sourceMappings", "blockIds", 0],
      },
      {
        name: "sourceMappings.basisObservationIds scalar string",
        mutate: (c) => {
          const sm = { ...(c.sourceMappings as Record<string, unknown>) };
          sm.basisObservationIds = ["o1"];
          c.sourceMappings = sm;
        },
        expectedPathPrefix: ["sourceMappings", "basisObservationIds", 0],
      },
    ];

    for (const tc of badCases) {
      const copy = structuredClone(base) as unknown as Record<string, unknown>;
      tc.mutate(copy);
      const res = unpackSynvistaPayload(copy);
      expect(res.ok, `expected failure for ${tc.name}`).toBe(false);
      if (!res.ok) {
        const diag = res.diagnostics.find((d) => d.code === "invalid-column");
        expect(diag, `expected invalid-column for ${tc.name}`).toBeDefined();
        expect(diag?.path).toEqual(tc.expectedPathPrefix);
      }
    }

    // Nullable list columns still accept null cleanly
    const nullableOk = structuredClone(base) as unknown as Record<string, unknown>;
    const obsOk = { ...(nullableOk.observations as Record<string, unknown>) };
    delete obsOk.scoreRaw;
    delete obsOk.scoreDefinitionId;
    delete obsOk.scoreNumericValue;
    obsOk.scores = [null, null, null, null];
    obsOk.tags = [null, null, null, null];
    nullableOk.observations = obsOk;
    const blkOk = { ...(nullableOk.blocks as Record<string, unknown>) };
    blkOk.metrics = [null, null];
    nullableOk.blocks = blkOk;
    const smOk = { ...(nullableOk.sourceMappings as Record<string, unknown>) };
    smOk.basisKind = ["explicit"];
    smOk.basisObservationIds = [null];
    nullableOk.sourceMappings = smOk;
    const okRes = unpackSynvistaPayload(nullableOk);
    expect(okRes.ok, okRes.ok ? "" : JSON.stringify(okRes.diagnostics)).toBe(true);
  });
});
