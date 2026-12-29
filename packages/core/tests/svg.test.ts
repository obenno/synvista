import { describe, expect, it } from "vitest";
import {
  escapeXml,
  formatSvgNumber,
  layoutCircular,
  layoutParallel,
  prepareDataset,
  serializeCircularSvg,
  serializeParallelSvg,
  svgDocument,
  svgElement,
  svgLayer,
  svgText,
  type SyntenyDataset,
} from "../src/index.js";

/**
 * Strict XML 1.0 well-formedness validator for pure-Node SVG verification.
 * Verifies balanced tags, valid XML attribute quoting, valid entity references,
 * single root element, and absence of unescaped `<`, `>`, `&` in text/attributes.
 */
function assertStrictXmlWellFormed(xml: string): {
  rootTag: string;
  rootAttrs: Record<string, string>;
  tags: string[];
} {
  let pos = 0;
  const len = xml.length;
  const stack: string[] = [];
  const tags: string[] = [];
  let rootTag: string | null = null;
  let rootAttrs: Record<string, string> = {};
  let rootClosed = false;

  const isWs = (ch: string) => ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
  const skipWs = () => {
    while (pos < len && isWs(xml[pos]!)) pos++;
  };

  const validateEntities = (text: string, context: string) => {
    // No disallowed XML 1.0 C0 control chars
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (
        (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
        code === 0xfffe ||
        code === 0xffff
      ) {
        throw new Error(`Disallowed XML 1.0 char code 0x${code.toString(16)} in ${context}`);
      }
    }
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "&") {
        const semi = text.indexOf(";", i + 1);
        if (semi < 0) {
          throw new Error(`Unescaped '&' in ${context}: ${text.slice(i, i + 20)}`);
        }
        const ent = text.slice(i + 1, semi);
        const validNamed =
          ent === "amp" || ent === "lt" || ent === "gt" || ent === "quot" || ent === "apos";
        const validCharRef = /^#[0-9]+$/.test(ent) || /^#x[0-9a-fA-F]+$/.test(ent);
        if (!validNamed && !validCharRef) {
          throw new Error(`Invalid XML entity '&${ent};' in ${context}`);
        }
        i = semi;
      }
    }
  };

  skipWs();
  // Optional XML declaration
  if (xml.startsWith("<?xml", pos)) {
    const endDecl = xml.indexOf("?>", pos + 5);
    if (endDecl < 0) throw new Error("Unterminated XML declaration");
    pos = endDecl + 2;
    skipWs();
  }

  while (pos < len) {
    if (xml[pos] === "<") {
      if (xml.startsWith("<!--", pos)) {
        const endComment = xml.indexOf("-->", pos + 4);
        if (endComment < 0) throw new Error("Unterminated XML comment");
        pos = endComment + 3;
        continue;
      }
      if (xml[pos + 1] === "/") {
        pos += 2;
        const start = pos;
        while (pos < len && /[A-Za-z0-9_.:-]/.test(xml[pos]!)) pos++;
        const closeName = xml.slice(start, pos);
        skipWs();
        if (xml[pos] !== ">") {
          throw new Error(`Expected '>' in closing tag </${closeName}> at ${pos}`);
        }
        pos++;
        const expected = stack.pop();
        if (expected !== closeName) {
          throw new Error(`Mismatched closing tag </${closeName}>, expected </${expected}>`);
        }
        if (stack.length === 0) {
          rootClosed = true;
        }
        continue;
      }

      if (rootClosed) {
        throw new Error(`Unexpected second root element at ${pos}`);
      }

      pos++;
      const nameStart = pos;
      if (pos >= len || !/[A-Za-z_:]/.test(xml[pos]!)) {
        throw new Error(`Invalid tag name start at ${pos}: ${xml.slice(pos, pos + 20)}`);
      }
      while (pos < len && /[A-Za-z0-9_.:-]/.test(xml[pos]!)) pos++;
      const tagName = xml.slice(nameStart, pos);
      tags.push(tagName);

      const attrs: Record<string, string> = {};
      while (pos < len) {
        const beforeWs = pos;
        skipWs();
        if (xml[pos] === "/" && xml[pos + 1] === ">") {
          pos += 2;
          if (rootTag === null) {
            rootTag = tagName;
            rootAttrs = attrs;
            rootClosed = true;
          }
          break;
        }
        if (xml[pos] === ">") {
          pos++;
          if (rootTag === null) {
            rootTag = tagName;
            rootAttrs = attrs;
          }
          stack.push(tagName);
          break;
        }
        if (pos === beforeWs) {
          throw new Error(`Missing whitespace before attribute in <${tagName}> at ${pos}`);
        }
        const attrStart = pos;
        while (pos < len && /[A-Za-z0-9_.:-]/.test(xml[pos]!)) pos++;
        const attrName = xml.slice(attrStart, pos);
        if (!attrName) {
          throw new Error(`Invalid attribute name in <${tagName}> at ${pos}`);
        }
        if (Object.hasOwn(attrs, attrName)) {
          throw new Error(`Duplicate attribute '${attrName}' on <${tagName}>`);
        }
        skipWs();
        if (xml[pos] !== "=") {
          throw new Error(`Expected '=' after attribute '${attrName}' on <${tagName}>`);
        }
        pos++;
        skipWs();
        const quote = xml[pos];
        if (quote !== '"' && quote !== "'") {
          throw new Error(`Expected quoted value for attribute '${attrName}' on <${tagName}>`);
        }
        pos++;
        const valStart = pos;
        while (pos < len && xml[pos] !== quote) {
          if (xml[pos] === "<") {
            throw new Error(`Unescaped '<' inside attribute '${attrName}' on <${tagName}>`);
          }
          pos++;
        }
        if (pos >= len) {
          throw new Error(`Unterminated attribute '${attrName}' on <${tagName}>`);
        }
        const rawVal = xml.slice(valStart, pos);
        validateEntities(rawVal, `attribute ${tagName}@${attrName}`);
        attrs[attrName] = rawVal;
        pos++;
      }
    } else {
      const textStart = pos;
      while (pos < len && xml[pos] !== "<") {
        if (xml[pos] === ">") {
          throw new Error(`Unescaped '>' in text node at ${pos}`);
        }
        pos++;
      }
      const chunk = xml.slice(textStart, pos);
      if (stack.length === 0) {
        if (chunk.trim().length > 0) {
          throw new Error(`Unexpected text outside root element: ${chunk}`);
        }
      } else {
        validateEntities(chunk, `text inside <${stack[stack.length - 1]}>`);
      }
    }
  }

  if (stack.length > 0) {
    throw new Error(`Unclosed tags at EOF: ${stack.join(", ")}`);
  }
  if (rootTag === null) {
    throw new Error("Empty XML document");
  }
  return { rootTag, rootAttrs, tags };
}

describe("SVG serialization primitives (pure ES2022, zero DOM)", () => {
  it("escapes all five XML special characters and strips disallowed control characters", () => {
    expect(escapeXml(`A & B < C > D "E" 'F'`)).toBe(
      "A &amp; B &lt; C &gt; D &quot;E&quot; &apos;F&apos;",
    );
    expect(escapeXml("ok\t\n\r\u0000\u0007\u001fend")).toBe("ok\t\n\rend");
  });

  it("formats numeric coordinates cleanly and normalizes negative zero", () => {
    expect(formatSvgNumber(-0)).toBe("0");
    expect(formatSvgNumber(12.5)).toBe("12.5");
    expect(formatSvgNumber(10.0000001)).toBe("10");
    expect(formatSvgNumber(3.1415926, 3)).toBe("3.142");
    expect(formatSvgNumber(-0.00001, 3)).toBe("0");
  });

  it("builds strict XML-valid standalone SVG envelopes with semantic layers and zero foreignObject", () => {
    const label = svgText(`Chr & <1> "Q" 'S'`, { x: 10, y: 20, "text-anchor": "middle" });
    const shape = svgElement("rect", { x: 0, y: 0, width: 100, height: 12, fill: "#3b82f6" });
    const layer = svgLayer("tracks", [shape, label]);
    const doc = svgDocument({
      width: 400,
      height: 200,
      title: `Synteny <A & B>`,
      description: `Export "test" 'v1'`,
      background: "#ffffff",
      layers: [layer],
    });

    const parsed = assertStrictXmlWellFormed(doc);
    expect(parsed.rootTag).toBe("svg");
    expect(parsed.rootAttrs.xmlns).toBe("http://www.w3.org/2000/svg");
    expect(parsed.rootAttrs.width).toBe("400");
    expect(parsed.rootAttrs.height).toBe("200");
    expect(parsed.rootAttrs.viewBox).toBe("0 0 400 200");
    expect(parsed.tags).not.toContain("foreignObject");
    expect(doc).toContain(`<g data-layer="background">`);
    expect(doc).toContain(`<g data-layer="tracks">`);
    expect(doc).toContain("Chr &amp; &lt;1&gt; &quot;Q&quot; &apos;S&apos;");
  });
});

// Helper synthetic dataset with forward, reverse, and unknown blocks plus special-char IDs/labels
function makeMacroDataset(): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: "svg-export-demo",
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
      { assemblyId: "aq", id: "Q1", length: 1000, label: `Chr & <1> "Q"` },
      { assemblyId: "aq", id: "Q2", length: 800 },
      { assemblyId: "as", id: "S1", length: 1200, label: `Chr 'S1'` },
      { assemblyId: "as", id: "S2", length: 900 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [],
    anchorPairs: [],
    observations: [],
    blocks: [
      {
        id: "blk-fwd",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 50, end: 450 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 100, end: 500 },
        orientation: "forward",
        membershipCoverage: "unavailable",
        sourceIds: ["src"],
        metrics: [],
      },
      {
        id: "blk-rev",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 500, end: 900 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S2" }, start: 100, end: 600 },
        orientation: "reverse",
        membershipCoverage: "unavailable",
        sourceIds: ["src"],
        metrics: [],
      },
      {
        id: `blk-unk<&>"'`,
        query: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 100, end: 500 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 700, end: 1100 },
        orientation: "unknown",
        membershipCoverage: "unavailable",
        sourceIds: ["src"],
        metrics: [],
      },
    ],
    memberships: [],
    sources: [
      {
        id: "src",
        kind: "synthetic",
        label: "SVG Test Source",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["src"], transformations: [] },
  };
}

describe("serializeParallelSvg (pure Node, zero DOM)", () => {
  it("serializes ready parallel geometry into strict XML-valid SVG with semantic layers, styles, labels, escaping, and selection", () => {
    const prep = prepareDataset(makeMacroDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const geomRes = layoutParallel(prep.value, { width: 800, height: 360 });
    expect(geomRes.ok).toBe(true);
    if (!geomRes.ok) return;

    const res = serializeParallelSvg(geomRes.value, {
      title: `Macro <Parallel> & "Export" 'v1'`,
      description: `A & B < C`,
      background: "#f8fafc",
      font: { family: "Inter, sans-serif", size: 13, weight: 700, color: "#111827" },
      colors: {
        forwardFill: "#1d4ed8",
        reverseFill: "#dc2626",
        unknownFill: "#7c3aed",
        unknownStroke: "#4c1d95",
        trackQueryFill: "#69a3b2",
        trackSubjectFill: "#b27869",
        trackStroke: "#000000",
        selectedFill: "#ff0000",
        selectedStroke: "#f59e0b",
      },
      trackCornerRadius: 5,
      trackStrokeWidth: 2,
      trackOpacity: 0.85,
      selectedBlockId: "blk-rev",
      sequenceLabels: {
        "aq\0Q1": `Query & <Chr1> "A" 'B'`,
        S1: `Subject <S1>`,
      },
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(Object.isFrozen(res)).toBe(true);
    expect(Object.isFrozen(res.value)).toBe(true);
    expect(res.value.width).toBe(800);
    expect(res.value.height).toBe(360);

    const parsed = assertStrictXmlWellFormed(res.value.svg);
    expect(parsed.rootTag).toBe("svg");
    expect(parsed.rootAttrs.xmlns).toBe("http://www.w3.org/2000/svg");
    expect(parsed.rootAttrs.width).toBe("800");
    expect(parsed.rootAttrs.height).toBe("360");
    expect(parsed.rootAttrs.viewBox).toBe("0 0 800 360");
    expect(parsed.tags).not.toContain("foreignObject");

    // Semantic <g> layers
    expect(res.value.svg).toContain(`<g data-layer="background">`);
    expect(res.value.svg).toContain(`<g data-layer="ribbons">`);
    expect(res.value.svg).toContain(`<g data-layer="selection">`);
    expect(res.value.svg).toContain(`<g data-layer="tracks">`);
    expect(res.value.svg).not.toMatch(/figure-key|Twist:|Selected:|scale\(/);
    expect(res.value.svg).toContain('aria-label="query:');
    expect(res.value.svg).toContain(`<g data-layer="labels">`);

    // Escaping of special characters in title, labels, and block IDs
    expect(res.value.svg).toContain(
      "Macro &lt;Parallel&gt; &amp; &quot;Export&quot; &apos;v1&apos;",
    );
    expect(res.value.svg).toContain("Query &amp; &lt;Chr1&gt; &quot;A&quot; &apos;B&apos;");
    expect(res.value.svg).toContain("Subject &lt;S1&gt;");
    expect(res.value.svg).toContain(`data-block-id="blk-unk&lt;&amp;&gt;&quot;&apos;"`);

    // Styles & unknown dashed & selection reflected
    expect(res.value.svg).toContain(`fill="#f8fafc"`);
    expect(res.value.svg).toContain(`fill="#1d4ed8"`);
    expect(res.value.svg).toContain(`fill="#ff0000"`); // selectedFill applied to blk-rev
    expect(res.value.svg).toContain(`stroke="#f59e0b"`); // selectedStroke overlay
    expect(res.value.svg).toContain(`stroke-dasharray="4 3"`); // unknown orientation dashed
    expect(res.value.svg).toContain(`rx="5"`);
    expect(res.value.svg).toContain(`fill="#69a3b2"`);
    expect(res.value.svg).toContain(`fill="#b27869"`);
    expect(res.value.svg).toContain(`font-family="Inter, sans-serif"`);
  });

  it("omits background rect when background is transparent or null and renders empty state banner", () => {
    const ds = makeMacroDataset();
    ds.blocks = [];
    const prep = prepareDataset(ds);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const geomRes = layoutParallel(prep.value, { width: 600, height: 300 });
    expect(geomRes.ok).toBe(true);
    if (!geomRes.ok) return;

    const res = serializeParallelSvg(geomRes.value, { background: "transparent" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    assertStrictXmlWellFormed(res.value.svg);
    expect(res.value.svg).not.toContain(`data-layer="background"`);
    expect(res.value.svg).toContain("No blocks");
  });

  it("returns structured diagnostics without throwing on suspended geometry or invalid inputs", () => {
    const prep = prepareDataset(makeMacroDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const suspended = layoutParallel(prep.value, { width: 0, height: 0 });
    expect(suspended.ok).toBe(true);
    if (!suspended.ok) return;

    const suspRes = serializeParallelSvg(suspended.value);
    expect(suspRes.ok).toBe(false);
    if (!suspRes.ok) {
      expect(suspRes.diagnostics[0]?.code).toBe("insufficient-size");
    }

    const badGeom = serializeParallelSvg(null as never);
    expect(badGeom.ok).toBe(false);
    if (!badGeom.ok) {
      expect(badGeom.diagnostics[0]?.code).toBe("invalid-shape");
    }

    const ready = layoutParallel(prep.value, { width: 600, height: 300 });
    expect(ready.ok).toBe(true);
    if (!ready.ok) return;

    const badOpt = serializeParallelSvg(ready.value, {
      background: "not-a-color",
      colors: { forwardFill: "red" },
      opacity: 2,
    });
    expect(badOpt.ok).toBe(false);
    if (!badOpt.ok) {
      expect(badOpt.diagnostics.length).toBeGreaterThanOrEqual(3);
      expect(badOpt.diagnostics.every((d) => d.code === "invalid-shape")).toBe(true);
    }
  });
});

describe("serializeCircularSvg (pure Node, zero DOM)", () => {
  it("serializes ready circular geometry into strict XML-valid SVG with semantic layers, ticks, rotated labels, escaping, and selection", () => {
    const prep = prepareDataset(makeMacroDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const geomRes = layoutCircular(prep.value, {
      width: 600,
      height: 600,
      arcAllocation: "shared-scale",
    });
    expect(geomRes.ok).toBe(true);
    if (!geomRes.ok) return;

    const res = serializeCircularSvg(geomRes.value, {
      title: `Circular <Macro> & "Svg" 'Test'`,
      background: "#ffffff",
      font: { family: "Helvetica, sans-serif", size: 11, weight: 700, color: "#0f172a" },
      colors: {
        forwardFill: "#2563eb",
        reverseFill: "#dc2626",
        unknownFill: "#8b5cf6",
        unknownStroke: "#4c1d95",
        trackQueryFill: "#69a3b2",
        trackSubjectFill: "#b27869",
        trackStroke: "#111827",
        selectedFill: "#ff0000",
        selectedStroke: "#f59e0b",
      },
      selectedBlockId: "blk-rev",
      sequenceLabels: {
        "aq\0Q2": `Q2 & <Alt> "Label" '2'`,
      },
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(Object.isFrozen(res)).toBe(true);
    expect(res.value.width).toBe(600);
    expect(res.value.height).toBe(600);

    const parsed = assertStrictXmlWellFormed(res.value.svg);
    expect(parsed.rootTag).toBe("svg");
    expect(parsed.rootAttrs.xmlns).toBe("http://www.w3.org/2000/svg");
    expect(parsed.rootAttrs.width).toBe("600");
    expect(parsed.rootAttrs.height).toBe("600");
    expect(parsed.rootAttrs.viewBox).toBe("0 0 600 600");
    expect(parsed.tags).not.toContain("foreignObject");

    // Semantic <g> layers
    expect(res.value.svg).toContain(`<g data-layer="background">`);
    expect(res.value.svg).toContain(`<g data-layer="chords">`);
    expect(res.value.svg).toContain(`<g data-layer="selection">`);
    expect(res.value.svg).toContain(`<g data-layer="arcs">`);
    expect(res.value.svg).not.toMatch(/figure-key|Twist:|Selected:|scale\(/);
    expect(res.value.svg).toContain('aria-label="subject:');
    expect(res.value.svg).toContain(`<g data-layer="ticks">`);
    expect(res.value.svg).toMatch(/<text [^>]*font-size="9"[^>]*>0<\/text>/);
    expect(res.value.svg).toContain(`<g data-layer="labels">`);

    // Dataset arc.label and override sequenceLabels escaped cleanly
    expect(res.value.svg).toContain("Chr &amp; &lt;1&gt; &quot;Q&quot;");
    expect(res.value.svg).toContain("Q2 &amp; &lt;Alt&gt; &quot;Label&quot; &apos;2&apos;");
    expect(res.value.svg).toContain("Chr &apos;S1&apos;");
    expect(res.value.svg).toContain(`data-block-id="blk-unk&lt;&amp;&gt;&quot;&apos;"`);

    // Radial ticks, tick labels, arc labels, selection, and dashed unknown chord
    expect(res.value.svg).toContain(`data-role="tick-label"`);
    expect(res.value.svg).toContain(`data-role="arc-label"`);
    expect(res.value.svg).toContain(`fill="#ff0000"`);
    expect(res.value.svg).toContain(`stroke="#f59e0b"`);
    expect(res.value.svg).toContain(`stroke-dasharray="4 3"`);
  });

  it("supports half-circle allocation, disabling ticks/labels, and null background", () => {
    const prep = prepareDataset(makeMacroDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const geomRes = layoutCircular(prep.value, {
      width: 520,
      height: 520,
      arcAllocation: "half-circle",
    });
    expect(geomRes.ok).toBe(true);
    if (!geomRes.ok) return;

    const res = serializeCircularSvg(geomRes.value, {
      background: null,
      includeTicks: false,
      includeLabels: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    assertStrictXmlWellFormed(res.value.svg);
    expect(res.value.svg).not.toContain(`data-layer="background"`);
    expect(res.value.svg).not.toContain(`data-role="tick-label"`);
    expect(res.value.svg).not.toContain(`data-role="arc-label"`);
  });

  it("returns structured diagnostics without throwing on suspended circular geometry or invalid inputs", () => {
    const prep = prepareDataset(makeMacroDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const suspended = layoutCircular(prep.value, { width: 40, height: 40 });
    expect(suspended.ok).toBe(true);
    if (!suspended.ok) return;

    const suspRes = serializeCircularSvg(suspended.value);
    expect(suspRes.ok).toBe(false);
    if (!suspRes.ok) {
      expect(suspRes.diagnostics[0]?.code).toBe("insufficient-size");
    }

    const badGeom = serializeCircularSvg({} as never);
    expect(badGeom.ok).toBe(false);
    if (!badGeom.ok) {
      expect(badGeom.diagnostics[0]?.code).toBe("invalid-shape");
    }
  });

  it("rejects foreignObject and invalid XML tag or attribute names in svgElement", () => {
    expect(() => svgElement("foreignObject")).toThrow();
    expect(() => svgElement("FOREIGNOBJECT")).toThrow();
    expect(() => svgElement("svg:foreignObject")).toThrow();
    expect(() => svgElement("rect><script")).toThrow();
    expect(() => svgElement("1badtag")).toThrow();
    expect(() => svgElement("rect", { 'id="x" onclick': "alert(1)" })).toThrow();
    expect(() => svgElement("rect", { "1bad": "v" })).toThrow();
    // Valid calls continue working
    expect(svgElement("rect", { x: 1, "data-role": "box", "xml:space": "preserve" })).toBe(
      '<rect x="1" data-role="box" xml:space="preserve"/>',
    );
  });

  it("controls (full)/(data) extent-basis suffixes via showExtentBasis (default false) while keeping aria-label provenance", () => {
    // BED-only data-extent dataset (no explicit sequence lengths)
    const ds = makeMacroDataset();
    ds.sequences = [
      { assemblyId: "aq", id: "Q1", label: "Chr1", length: null },
      { assemblyId: "aq", id: "Q2", label: "Chr2", length: null },
      { assemblyId: "as", id: "S1", label: "Sub1", length: null },
      { assemblyId: "as", id: "S2", length: null },
    ];
    const prep = prepareDataset(ds);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const pGeom = layoutParallel(prep.value, { width: 800, height: 360 });
    expect(pGeom.ok).toBe(true);
    if (!pGeom.ok) return;

    // Parallel default (showExtentBasis: false): bare names, aria-label retains (data)
    const pDefault = serializeParallelSvg(pGeom.value, {
      sequenceLabels: { "aq\0Q1": "Chr1", "aq\0Q2": "Chr2", "as\0S1": "Sub1" },
    });
    expect(pDefault.ok).toBe(true);
    if (pDefault.ok) {
      expect(pDefault.value.svg).toContain(">Chr1</text>");
      expect(pDefault.value.svg).toContain(">Sub1</text>");
      expect(pDefault.value.svg).not.toContain(">Chr1 (data)</text>");
      expect(pDefault.value.svg).not.toContain(">Sub1 (data)</text>");
      expect(pDefault.value.svg).toContain('aria-label="query: Chr1 · aq:Q1 (data)"');
    }

    // Parallel explicit showExtentBasis: true appends (data) on wide tracks
    const pShown = serializeParallelSvg(pGeom.value, {
      showExtentBasis: true,
      sequenceLabels: { "aq\0Q1": "Chr1", "aq\0Q2": "Chr2", "as\0S1": "Sub1" },
    });
    expect(pShown.ok).toBe(true);
    if (pShown.ok) {
      expect(pShown.value.svg).toContain(">Chr1 (data)</text>");
      expect(pShown.value.svg).toContain(">Sub1 (data)</text>");
    }

    // Circular default vs showExtentBasis: true
    const cGeom = layoutCircular(prep.value, { width: 640, height: 640 });
    expect(cGeom.ok).toBe(true);
    if (!cGeom.ok) return;

    const cDefault = serializeCircularSvg(cGeom.value);
    expect(cDefault.ok).toBe(true);
    if (cDefault.ok) {
      expect(cDefault.value.svg).toContain(">Chr1</text>");
      expect(cDefault.value.svg).not.toContain(">Chr1 (data)</text>");
      expect(cDefault.value.svg).toContain('aria-label="query: Chr1 · aq:Q1 (data)"');
    }

    const cShown = serializeCircularSvg(cGeom.value, { showExtentBasis: true });
    expect(cShown.ok).toBe(true);
    if (cShown.ok) {
      expect(cShown.value.svg).toContain(">Chr1 (data)</text>");
      expect(cShown.value.svg).toContain(">Sub1 (data)</text>");
    }

    // Non-boolean showExtentBasis rejected
    const pBad = serializeParallelSvg(pGeom.value, {
      showExtentBasis: "false" as unknown as boolean,
    });
    expect(pBad.ok).toBe(false);
    if (!pBad.ok) {
      expect(pBad.diagnostics[0]).toMatchObject({
        code: "invalid-shape",
        path: ["options", "showExtentBasis"],
      });
    }

    const cBad = serializeCircularSvg(cGeom.value, {
      showExtentBasis: 1 as unknown as boolean,
    });
    expect(cBad.ok).toBe(false);
    if (!cBad.ok) {
      expect(cBad.diagnostics[0]).toMatchObject({
        code: "invalid-shape",
        path: ["options", "showExtentBasis"],
      });
    }
  });
});
