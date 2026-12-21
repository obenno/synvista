import { describe, expect, it } from "vitest";
import {
  layoutMicro,
  prepareDataset,
  schemaVersion,
  serializeMicroSvg,
  type SyntenyDataset,
} from "../src/index.js";

function makeSvgMicroDataset(): SyntenyDataset {
  return {
    schemaVersion,
    datasetId: "micro-svg-test",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", label: `Query <"1"> & 'A'`, length: 20000 },
      { assemblyId: "as", id: "S1", label: "Subject 1", length: 20000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "qf_fwd",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 3000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "annq",
        id: "qf_rev",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 4000,
        end: 6000,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "annq",
        id: "qf_unk",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 7000,
        end: 9000,
        kind: "gene",
        strand: "unknown",
      },
      {
        annotationSetId: "anns",
        id: "sf_fwd",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 1000,
        end: 3000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf_rev",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 4000,
        end: 6000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf_unk",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 7000,
        end: 9000,
        kind: "gene",
        strand: "unknown",
      },
    ],
    anchorPairs: [
      {
        id: "p_fwd",
        query: { annotationSetId: "annq", featureId: "qf_fwd" },
        subject: { annotationSetId: "anns", featureId: "sf_fwd" },
      },
      {
        id: "p_rev",
        query: { annotationSetId: "annq", featureId: "qf_rev" },
        subject: { annotationSetId: "anns", featureId: "sf_rev" },
      },
      {
        id: "p_unk",
        query: { annotationSetId: "annq", featureId: "qf_unk" },
        subject: { annotationSetId: "anns", featureId: "sf_unk" },
      },
    ],
    observations: [],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "SVG Test",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["src1"], transformations: [] },
  };
}

function assertWellFormedXml(xml: string): void {
  const stack: string[] = [];
  const tokenRe = /<(\/?)([A-Za-z_][\w:.-]*)([^<>]*?)(\/?)>/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(xml)) !== null) {
    const text = xml.slice(lastIndex, match.index);
    expect(text).not.toMatch(/[<>&](?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[\da-fA-F]+;)/);
    lastIndex = tokenRe.lastIndex;
    const isClose = match[1] === "/";
    const tag = match[2]!;
    const attrs = match[3]!;
    const isSelfClose = match[4] === "/";
    expect(attrs).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[\da-fA-F]+;)/);
    if (isClose) {
      expect(stack.pop()).toBe(tag);
    } else if (!isSelfClose) {
      stack.push(tag);
    }
  }
  expect(stack).toEqual([]);
  expect(lastIndex).toBe(xml.length);
}

describe("serializeMicroSvg", () => {
  it("emits strictly well-formed pure vector SVG with zero foreignObject, semantic layers, escaped metadata, and distinct unknown styling", () => {
    const prepared = prepareDataset(makeSvgMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const geom = layoutMicro(prepared.value, {
      width: 640,
      height: 300,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
    });
    expect(geom.ok).toBe(true);
    if (!geom.ok) return;

    const res = serializeMicroSvg(geom.value, {
      title: `Micro <"View"> & '1'`,
      description: `A & B < C`,
      selectedPairId: "p_rev",
      focusedFeatureRef: { annotationSetId: "annq", featureId: "qf_fwd" },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const { svg, width, height } = res.value;
    expect(width).toBe(640);
    expect(height).toBe(300);
    expect(svg).not.toContain("foreignObject");
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 640 300"');
    expect(svg).toContain("<title>Micro &lt;&quot;View&quot;&gt; &amp; &apos;1&apos;</title>");
    expect(svg).toContain("<desc>A &amp; B &lt; C</desc>");
    expect(svg).toContain("Query &lt;&quot;1&quot;&gt; &amp; &apos;A&apos;");
    expect(svg).toContain('data-layer="ribbons"');
    expect(svg).toContain('data-layer="axes"');
    expect(svg).toContain('data-layer="features"');
    expect(svg).toContain('data-layer="highlights"');
    expect(svg).toContain('data-layer="labels"');
    // Unknown ribbon has dashed stroke; unknown strand has distinct fill
    expect(svg).toContain('data-pair-id="p_unk"');
    expect(svg).toContain('stroke-dasharray="4 3"');
    expect(svg).toContain('data-feature-id="qf_unk"');
    expect(svg).toContain('data-glyph="rect"');
    expect(svg).toContain('data-feature-id="qf_fwd"');
    expect(svg).toContain('data-glyph="arrow"');
    expect(svg).toContain("#ff5733");
    assertWellFormedXml(svg);
  });

  it("rejects suspended geometry and invalid color options", () => {
    const prepared = prepareDataset(makeSvgMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const suspended = layoutMicro(prepared.value, {
      width: 10,
      height: 10,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
    });
    expect(suspended.ok).toBe(true);
    if (!suspended.ok) return;
    const susSvg = serializeMicroSvg(suspended.value);
    expect(susSvg.ok).toBe(false);
    if (!susSvg.ok) expect(susSvg.diagnostics[0]?.code).toBe("insufficient-size");

    const ready = layoutMicro(prepared.value, {
      width: 640,
      height: 300,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
    });
    expect(ready.ok).toBe(true);
    if (!ready.ok) return;

    const badColor = serializeMicroSvg(ready.value, {
      colors: { forwardFeatureFill: "not-a-hex" },
    });
    expect(badColor.ok).toBe(false);
    if (!badColor.ok) expect(badColor.diagnostics[0]?.code).toBe("invalid-shape");
  });

  it("clips zoomed plot layers with a micro-viewport-clip clipPath", () => {
    const prepared = prepareDataset(makeSvgMicroDataset());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const geom = layoutMicro(prepared.value, {
      width: 640,
      height: 300,
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
    });
    expect(geom.ok).toBe(true);
    if (!geom.ok) return;

    const res = serializeMicroSvg(geom.value, {
      zoom: { scale: 4, translateX: -120 },
      selectedPairId: "p_rev",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const { svg } = res.value;
    expect(svg).toContain('<defs><clipPath id="micro-viewport-clip">');
    expect(svg).toContain('data-layer="ribbons" clip-path="url(#micro-viewport-clip)"');
    expect(svg).toContain('data-layer="axes" clip-path="url(#micro-viewport-clip)"');
    expect(svg).toContain('data-layer="features" clip-path="url(#micro-viewport-clip)"');
    expect(svg).toContain('data-layer="highlights" clip-path="url(#micro-viewport-clip)"');
    expect(svg).not.toContain('data-layer="labels" clip-path=');
    assertWellFormedXml(svg);
  });
});
