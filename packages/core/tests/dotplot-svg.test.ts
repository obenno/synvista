import { describe, expect, it } from "vitest";
import {
  layoutDotplot,
  prepareDataset,
  serializeDotplotSvg,
  type SyntenyDataset,
} from "../src/index.js";

function makeDotplotDataset(pairCount = 6): SyntenyDataset {
  const features: SyntenyDataset["features"] = [];
  const anchorPairs: SyntenyDataset["anchorPairs"] = [];
  const observations: SyntenyDataset["observations"] = [];
  const memberships: SyntenyDataset["memberships"] = [];

  for (let i = 0; i < pairCount; i++) {
    const qSeq = i < Math.ceil(pairCount / 2) ? "Q1" : "Q2";
    const sSeq = i % 2 === 0 ? "S1" : "S2";
    const qId = `q_${i}`;
    const sId = `s_${i}`;
    const pId = `p_${i}`;
    const oId = `o_${i}`;
    features.push(
      {
        annotationSetId: "annq",
        id: qId,
        sequence: { assemblyId: "aq", sequenceId: qSeq },
        start: i * 100,
        end: i * 100 + 50,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: sId,
        sequence: { assemblyId: "as", sequenceId: sSeq },
        start: i * 120,
        end: i * 120 + 60,
        kind: "gene",
        strand: "forward",
      },
    );
    anchorPairs.push({
      id: pId,
      query: { annotationSetId: "annq", featureId: qId },
      subject: { annotationSetId: "anns", featureId: sId },
    });
    observations.push({
      id: oId,
      pairId: pId,
      sourceId: "src1",
      sourceGroup: null,
      sourceRecord: String(i),
      tags: ["seed"],
      scores: [
        {
          raw: i === pairCount - 1 ? "NA" : String((i + 1) * 10),
          definitionId: "score",
          numericValue: i === pairCount - 1 ? null : (i + 1) * 10,
        },
      ],
    });
    if (i === 0) {
      memberships.push({ blockId: "blk-fwd", pairId: pId, observationIds: [oId] });
    } else if (i === 1) {
      memberships.push({ blockId: "blk-rev", pairId: pId, observationIds: [oId] });
    }
  }

  return {
    schemaVersion: "0.1.0",
    datasetId: "dotplot-svg-test",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1", "Q2"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1", "S2"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", label: `Q1 <A & "B">`, length: 1000 },
      { assemblyId: "aq", id: "Q2", label: "Q2 'Prime'", length: 1000 },
      { assemblyId: "as", id: "S1", label: "S1", length: 1200 },
      { assemblyId: "as", id: "S2", label: "S2", length: 1200 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features,
    anchorPairs,
    observations,
    blocks: [
      {
        id: "blk-fwd",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 500 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 500 },
        orientation: "forward",
        membershipCoverage: "complete",
        sourceIds: ["src1"],
        metrics: [],
      },
      {
        id: "blk-rev",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 500 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S2" }, start: 0, end: 500 },
        orientation: "reverse",
        membershipCoverage: "complete",
        sourceIds: ["src1"],
        metrics: [],
      },
    ],
    memberships,
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "SVG Test Source",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      { id: "score", name: "Score", description: "Test score", units: null, direction: "higher" },
    ],
    provenance: { sourceIds: ["src1"], transformations: [] },
  };
}

function mustLayout(dataset: SyntenyDataset, opts: Parameters<typeof layoutDotplot>[1]) {
  const prep = prepareDataset(dataset);
  expect(prep.ok).toBe(true);
  if (!prep.ok) throw new Error("prep failed");
  const geom = layoutDotplot(prep.value, opts);
  expect(geom.ok).toBe(true);
  if (!geom.ok) throw new Error("layout failed");
  return geom.value;
}

describe("serializeDotplotSvg", () => {
  it("emits pure XML-escaped vector SVG with semantic layers, dashed gridlines, and clipped labels", () => {
    const geom = mustLayout(makeDotplotDataset(6), { width: 500, height: 450 });
    const res = serializeDotplotSvg(geom, {
      title: `Dotplot <Q & S>`,
      description: `A "quoted" & 'single' desc`,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const { svg, width, height, totalPoints, emittedPoints, truncated } = res.value;
    expect(width).toBe(500);
    expect(height).toBe(450);
    expect(totalPoints).toBe(6);
    expect(emittedPoints).toBe(6);
    expect(truncated).toBe(false);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.includes("foreignObject")).toBe(false);
    expect(svg).toContain("<title>Dotplot &lt;Q &amp; S&gt;</title>");
    expect(svg).toContain("<desc>A &quot;quoted&quot; &amp; &apos;single&apos; desc</desc>");
    expect(svg).toContain("Q1 &lt;A &amp; &quot;B&quot;&gt;");
    expect(svg).toContain("Q2 &apos;Prime&apos;");
    expect(svg).toContain('data-layer="plot-frame"');
    expect(svg).not.toMatch(/figure-key|Uniform ·|scale\(/);
    expect(svg).toContain('aria-label="X query [0,2000] · Y subject [0,2400] accumulated bp');
    expect(svg).toContain('data-layer="gridlines"');
    expect(svg).toContain("stroke-dasharray=");
    expect(svg).toContain('data-layer="points"');
    expect(svg).toContain('data-layer="labels"');
    expect((svg.match(/<circle /g) ?? []).length).toBe(6);
  });

  it("applies colorBy uniform, orientation, and score colors accurately", () => {
    const ds = makeDotplotDataset(4);

    const orientGeom = mustLayout(ds, { width: 400, height: 400, colorBy: "orientation" });
    const orientSvg = serializeDotplotSvg(orientGeom, {
      colors: { forwardFill: "#11aa22", reverseFill: "#dd2233", unknownFill: "#7755cc" },
    });
    expect(orientSvg.ok).toBe(true);
    if (orientSvg.ok) {
      expect(orientSvg.value.svg).not.toContain("− reverse");
      // Orientation changes the fill, never the shape or the sequence label.
      expect(orientSvg.value.svg).toMatch(/<circle [^>]*data-orientation="reverse"/);
      expect(orientSvg.value.svg).not.toContain("<path");
      expect(orientSvg.value.svg).toContain(">Q2 &apos;Prime&apos;</text>");
      expect(orientSvg.value.svg).toContain('fill="#11aa22"');
      expect(orientSvg.value.svg).toContain('fill="#dd2233"');
      expect(orientSvg.value.svg).toContain('fill="#7755cc"');
    }

    const scoreGeom = mustLayout(ds, {
      width: 400,
      height: 400,
      colorBy: "score",
      scoreDefinitionId: "score",
    });
    const scoreSvg = serializeDotplotSvg(scoreGeom, {
      colors: { scoreLowFill: "#0000ff", scoreHighFill: "#ff0000", unscoredFill: "#cccccc" },
    });
    expect(scoreSvg.ok).toBe(true);
    if (scoreSvg.ok) {
      expect(scoreSvg.value.svg).not.toContain(">Score ");
      expect(scoreSvg.value.svg).toContain('fill="#0000ff"');
      expect(scoreSvg.value.svg).toContain('fill="#ff0000"');
      expect(scoreSvg.value.svg).toContain('fill="#cccccc"');
    }
  });

  it("enforces maxVectorPoints with overflowPolicy error, truncate, and allow", () => {
    const geom = mustLayout(makeDotplotDataset(10), { width: 400, height: 400 });

    // Below limit -> ok
    const under = serializeDotplotSvg(geom, { maxVectorPoints: 10 });
    expect(under.ok).toBe(true);
    if (under.ok) {
      expect(under.diagnostics).toEqual([]);
      expect(under.value.emittedPoints).toBe(10);
      expect(under.value.truncated).toBe(false);
    }

    // Above limit with default overflowPolicy ("error") -> resource-limit error
    const errDefault = serializeDotplotSvg(geom, { maxVectorPoints: 4 });
    expect(errDefault.ok).toBe(false);
    if (!errDefault.ok) {
      expect(errDefault.diagnostics[0]?.code).toBe("resource-limit");
      expect(errDefault.diagnostics[0]?.severity).toBe("error");
    }

    // Above limit with explicit overflowPolicy: "truncate" -> ok with warning & exact cap
    const trunc = serializeDotplotSvg(geom, { maxVectorPoints: 4, overflowPolicy: "truncate" });
    expect(trunc.ok).toBe(true);
    if (trunc.ok) {
      expect(trunc.value.totalPoints).toBe(10);
      expect(trunc.value.emittedPoints).toBe(4);
      expect(trunc.value.truncated).toBe(true);
      expect((trunc.value.svg.match(/<circle /g) ?? []).length).toBe(4);
      expect(trunc.diagnostics[0]?.code).toBe("resource-limit");
      expect(trunc.diagnostics[0]?.severity).toBe("warning");
    }

    // Above limit with overflowPolicy: "allow" -> ok with all points emitted
    const allow = serializeDotplotSvg(geom, { maxVectorPoints: 4, overflowPolicy: "allow" });
    expect(allow.ok).toBe(true);
    if (allow.ok) {
      expect(allow.value.totalPoints).toBe(10);
      expect(allow.value.emittedPoints).toBe(10);
      expect(allow.value.truncated).toBe(false);
      expect((allow.value.svg.match(/<circle /g) ?? []).length).toBe(10);
      expect(allow.diagnostics).toEqual([]);
    }
  });

  it("rejects suspended geometry and invalid options with structured diagnostics", () => {
    const suspended = mustLayout(makeDotplotDataset(4), { width: 10, height: 10 });
    expect(suspended.status).toBe("suspended");
    const res = serializeDotplotSvg(suspended);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics[0]?.code).toBe("insufficient-size");
    }

    const ready = mustLayout(makeDotplotDataset(4), { width: 400, height: 400 });
    const badLimit = serializeDotplotSvg(ready, { maxVectorPoints: -1 });
    expect(badLimit.ok).toBe(false);
    if (!badLimit.ok) {
      expect(badLimit.diagnostics[0]?.code).toBe("invalid-shape");
    }

    const badRot = serializeDotplotSvg(ready, {
      labelRotation: "diagonal" as unknown as "auto",
    });
    expect(badRot.ok).toBe(false);
    if (!badRot.ok) {
      expect(badRot.diagnostics[0]).toMatchObject({
        code: "invalid-shape",
        path: ["labelRotation"],
      });
    }
  });

  it("auto-rotates overlapping X (-45/-90) and Y (0) axis labels while respecting labelRotation: 'none'", () => {
    const makeMultiChrDataset = (count: number, prefix: string): SyntenyDataset => {
      const qIds = Array.from(
        { length: count },
        (_, i) => `${prefix}${String(i + 1).padStart(3, "0")}`,
      );
      const sIds = Array.from(
        { length: count },
        (_, i) => `${prefix}S${String(i + 1).padStart(2, "0")}`,
      );
      const features: SyntenyDataset["features"] = [];
      const anchorPairs: SyntenyDataset["anchorPairs"] = [];
      for (let i = 0; i < count; i++) {
        features.push(
          {
            annotationSetId: "ann-q",
            id: `qf-${i}`,
            sequence: { assemblyId: "aq", sequenceId: qIds[i]! },
            start: 200,
            end: 400,
            kind: "gene",
            strand: "forward",
          },
          {
            annotationSetId: "ann-s",
            id: `sf-${i}`,
            sequence: { assemblyId: "as", sequenceId: sIds[i]! },
            start: 200,
            end: 400,
            kind: "gene",
            strand: "forward",
          },
        );
        anchorPairs.push({
          id: `p-${i}`,
          query: { annotationSetId: "ann-q", featureId: `qf-${i}` },
          subject: { annotationSetId: "ann-s", featureId: `sf-${i}` },
        });
      }
      return {
        schemaVersion: "0.1.0",
        datasetId: "multi-chr-dot",
        revision: "r1",
        coordinateSystem: "zero-based-half-open",
        assemblies: [
          { id: "aq", accession: null },
          { id: "as", accession: null },
        ],
        sequences: [
          ...qIds.map((id) => ({ assemblyId: "aq", id, length: 1_000 })),
          ...sIds.map((id) => ({ assemblyId: "as", id, length: 1_000 })),
        ],
        annotationSets: [
          { id: "ann-q", assemblyId: "aq", version: null },
          { id: "ann-s", assemblyId: "as", version: null },
        ],
        features,
        comparison: {
          query: { assemblyId: "aq", annotationSetId: "ann-q", sequenceIds: qIds },
          subject: { assemblyId: "as", annotationSetId: "ann-s", sequenceIds: sIds },
        },
        sources: [
          {
            id: "src-1",
            kind: "synthetic",
            label: "Test",
            uri: null,
            sha256: null,
            producer: { name: "test", version: null },
          },
        ],
        scoreDefinitions: [],
        sourceGroups: [],
        sourceMappings: [],
        provenance: { sourceIds: ["src-1"], transformations: [] },
        anchorPairs,
        blocks: [],
        observations: [],
        memberships: [],
      };
    };

    // 12 scaffolds on wide canvas (gap >= 22px, left margin clears diagonal) -> X -45deg, Y 0deg
    const geom12 = mustLayout(makeMultiChrDataset(12, "scaffold_"), {
      width: 680,
      height: 520,
      paddingLeft: 100,
      paddingBottom: 90,
    });
    const svgAuto12 = serializeDotplotSvg(geom12);
    expect(svgAuto12.ok).toBe(true);
    if (svgAuto12.ok) {
      expect(svgAuto12.value.svg).toContain(
        'data-side="query" data-sequence-id="scaffold_001" data-rotation="-45"',
      );
      expect(svgAuto12.value.svg).toContain("rotate(-45)");
      expect(svgAuto12.value.svg).toContain(
        'data-side="subject" data-sequence-id="scaffold_S01" data-rotation="0"',
      );
      expect(svgAuto12.value.svg).toContain('text-anchor="end"');
    }

    // 20 tightly packed accessions (gap < 22px) -> X -90deg, Y 0deg
    const geom20 = mustLayout(makeMultiChrDataset(20, "CP126648."), {
      width: 480,
      height: 480,
      paddingLeft: 90,
      paddingBottom: 90,
    });
    const svgAuto20 = serializeDotplotSvg(geom20);
    expect(svgAuto20.ok).toBe(true);
    if (svgAuto20.ok) {
      expect(svgAuto20.value.svg).toContain(
        'data-side="query" data-sequence-id="CP126648.001" data-rotation="-90"',
      );
      expect(svgAuto20.value.svg).toContain(
        'data-side="subject" data-sequence-id="CP126648.S01" data-rotation="0"',
      );
    }

    // Explicit labelRotation: "none" restores horizontal X (0) and vertical Y (-90)
    const svgNone = serializeDotplotSvg(geom12, { labelRotation: "none" });
    expect(svgNone.ok).toBe(true);
    if (svgNone.ok) {
      expect(svgNone.value.svg).toContain(
        'data-side="query" data-sequence-id="scaffold_001" data-rotation="0"',
      );
      expect(svgNone.value.svg).toContain(
        'data-side="subject" data-sequence-id="scaffold_S01" data-rotation="-90"',
      );
    }
  });
});
