import { describe, expect, it } from "vitest";
import {
  densityBpToX,
  layoutDensity,
  prepareDataset,
  serializeDensitySvg,
  type DensityGeometry,
  type SyntenyDataset,
} from "../src/index.js";
import { emptyDataset } from "./datasets.js";

function assertStrictXmlWellFormed(xml: string): {
  rootTag: string;
  tags: string[];
} {
  let pos = 0;
  const len = xml.length;
  const stack: string[] = [];
  const tags: string[] = [];
  let rootTag: string | null = null;
  let rootClosed = false;

  const isWs = (ch: string) => ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
  const skipWs = () => {
    while (pos < len && isWs(xml[pos]!)) pos++;
  };
  const validateEntities = (text: string, context: string) => {
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "&") {
        const semi = text.indexOf(";", i + 1);
        if (semi < 0) throw new Error(`Unescaped '&' in ${context}`);
        const ent = text.slice(i + 1, semi);
        const ok =
          ent === "amp" ||
          ent === "lt" ||
          ent === "gt" ||
          ent === "quot" ||
          ent === "apos" ||
          /^#[0-9]+$/.test(ent) ||
          /^#x[0-9a-fA-F]+$/.test(ent);
        if (!ok) throw new Error(`Invalid XML entity &${ent}; in ${context}`);
        i = semi;
      }
    }
  };

  skipWs();
  while (pos < len) {
    if (xml[pos] !== "<") {
      const next = xml.indexOf("<", pos);
      const text = next < 0 ? xml.slice(pos) : xml.slice(pos, next);
      if (stack.length === 0 && text.trim().length > 0) {
        throw new Error(`Unexpected text outside root: ${text}`);
      }
      if (text.includes(">")) throw new Error(`Unescaped '>' in text`);
      validateEntities(text, "text");
      pos = next < 0 ? len : next;
      continue;
    }
    if (rootClosed) throw new Error("Content after closing root tag");
    if (xml[pos + 1] === "/") {
      const end = xml.indexOf(">", pos + 2);
      if (end < 0) throw new Error("Unclosed end tag");
      const name = xml.slice(pos + 2, end).trim();
      const top = stack.pop();
      if (top !== name) throw new Error(`Mismatched </${name}> expected </${top ?? "none"}>`);
      if (stack.length === 0) rootClosed = true;
      pos = end + 1;
      continue;
    }
    pos++;
    const nameStart = pos;
    while (pos < len && !isWs(xml[pos]!) && xml[pos] !== "/" && xml[pos] !== ">") pos++;
    const tag = xml.slice(nameStart, pos);
    if (!/^[A-Za-z_][A-Za-z0-9._:-]*$/.test(tag)) throw new Error(`Invalid tag: ${tag}`);
    if (rootTag === null) rootTag = tag;
    tags.push(tag);
    while (pos < len) {
      skipWs();
      if (xml[pos] === "/" && xml[pos + 1] === ">") {
        pos += 2;
        if (stack.length === 0) rootClosed = true;
        break;
      }
      if (xml[pos] === ">") {
        pos++;
        stack.push(tag);
        break;
      }
      const attrStart = pos;
      while (pos < len && !isWs(xml[pos]!) && xml[pos] !== "=") pos++;
      const attrName = xml.slice(attrStart, pos);
      if (!/^[A-Za-z_][A-Za-z0-9._:-]*$/.test(attrName))
        throw new Error(`Invalid attr: ${attrName}`);
      skipWs();
      if (xml[pos] !== "=") throw new Error(`Expected '=' after ${attrName}`);
      pos++;
      skipWs();
      const quote = xml[pos];
      if (quote !== '"' && quote !== "'") throw new Error(`Expected quote for ${attrName}`);
      pos++;
      const valStart = pos;
      const valEnd = xml.indexOf(quote, pos);
      if (valEnd < 0) throw new Error(`Unclosed attr ${attrName}`);
      const val = xml.slice(valStart, valEnd);
      if (val.includes("<")) throw new Error(`Unescaped '<' in attr ${attrName}`);
      validateEntities(val, `attr ${attrName}`);
      pos = valEnd + 1;
    }
  }
  if (stack.length > 0 || !rootClosed || rootTag === null) {
    throw new Error("Incomplete XML document");
  }
  return { rootTag, tags };
}

function makeGeometry(
  opts?: Partial<Parameters<typeof layoutDensity>[1]> & { readonly zeroFeatures?: boolean },
): DensityGeometry {
  const base = emptyDataset();
  const dataset: SyntenyDataset = {
    ...base,
    sequences: [
      { assemblyId: "aq", id: "Q1", label: 'Chr <1> & "A"', length: 1000 },
      { assemblyId: "as", id: "S1", length: 1000 },
    ],
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "nq", sequenceIds: ["Q1"] },
      subject: { assemblyId: "as", annotationSetId: "ns", sequenceIds: ["S1"] },
    },
    features: opts?.zeroFeatures
      ? []
      : [
          {
            annotationSetId: "nq",
            id: "g1",
            sequence: { assemblyId: "aq", sequenceId: "Q1" },
            start: 50,
            end: 150,
            kind: "gene",
            strand: "forward",
          },
          {
            annotationSetId: "nq",
            id: "g2",
            sequence: { assemblyId: "aq", sequenceId: "Q1" },
            start: 600,
            end: 700,
            kind: "gene",
            strand: "reverse",
          },
          {
            annotationSetId: "nq",
            id: "g3",
            sequence: { assemblyId: "aq", sequenceId: "Q1" },
            start: 650,
            end: 750,
            kind: "gene",
            strand: "unknown",
          },
        ],
  };
  const prep = prepareDataset(dataset);
  if (!prep.ok) throw new Error("prepare failed");
  const { zeroFeatures: _ignored, ...layoutOpts } = opts ?? {};
  const res = layoutDensity(prep.value, { width: 500, height: 120, ...layoutOpts });
  if (!res.ok) throw new Error("layout failed");
  return res.value;
}

describe("serializeDensitySvg", () => {
  it("emits strict pure vector SVG without foreignObject for heatmap and bars with XML escaping", () => {
    const heatmapGeo = makeGeometry({ displayMode: "heatmap" });
    const res = serializeDensitySvg(heatmapGeo, {
      title: 'Density <Q1> & "test"',
      description: "Line '1' <ok>",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const { svg, width, height } = res.value;
    expect(width).toBe(500);
    expect(height).toBe(120);
    expect(svg).not.toContain("<foreignObject");
    expect(svg).toContain('data-layer="density-bins"');
    expect(svg).toContain('data-display-mode="heatmap"');
    expect(svg).toContain("&lt;Q1&gt; &amp; &quot;test&quot;");
    expect(svg).toContain("Chr &lt;1&gt; &amp; &quot;A&quot;");
    const parsed = assertStrictXmlWellFormed(svg);
    expect(parsed.rootTag).toBe("svg");

    const barsGeo = makeGeometry({ displayMode: "bars" });
    const barsRes = serializeDensitySvg(barsGeo);
    expect(barsRes.ok).toBe(true);
    if (!barsRes.ok) return;
    expect(barsRes.value.svg).toContain('data-display-mode="bars"');
    assertStrictXmlWellFormed(barsRes.value.svg);
  });

  it("renders active brush overlay accurately and supports empty 0-feature intervals", () => {
    const geo = makeGeometry({ zeroFeatures: true, displayMode: "heatmap" });
    const res = serializeDensitySvg(geo, {
      brushWindow: { start: 200, end: 600 },
      includeTickLabels: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const { svg } = res.value;
    expect(svg).toContain('data-layer="brush"');
    expect(svg).toContain('data-role="brush-selection"');
    expect(svg).not.toMatch(/figure-key|per bin|scale\(/);
    expect(svg).toContain('aria-label="Brush [200,600) bp"');
    expect(svg).toContain('data-count="0"');
    expect(svg).toContain("Features: 0</text>");
    expect(svg).not.toContain(">0</text>");
    const expectedX = densityBpToX(geo, 200)!;
    expect(svg).toContain(`x="${Number(expectedX.toFixed(3))}"`);
    assertStrictXmlWellFormed(svg);

    const hiddenBrush = serializeDensitySvg(geo, {
      brushWindow: { start: 200, end: 600 },
      includeBrush: false,
    });
    expect(hiddenBrush.ok).toBe(true);
    if (hiddenBrush.ok) {
      expect(hiddenBrush.value.svg).not.toContain('data-layer="brush"');
      expect(hiddenBrush.value.svg).not.toContain("Brush [");
    }
  });

  it("rejects suspended geometry and invalid brush windows with structured diagnostics", () => {
    const suspended = makeGeometry({ width: 0, height: 120 });
    const susRes = serializeDensitySvg(suspended);
    expect(susRes.ok).toBe(false);
    if (!susRes.ok) expect(susRes.diagnostics[0]?.code).toBe("insufficient-size");

    const ready = makeGeometry();
    const badBrush = serializeDensitySvg(ready, { brushWindow: { start: 700, end: 300 } });
    expect(badBrush.ok).toBe(false);
    if (!badBrush.ok) expect(badBrush.diagnostics[0]?.code).toBe("invalid-interval");

    const oobBrush = serializeDensitySvg(ready, { brushWindow: { start: 0, end: 2000 } });
    expect(oobBrush.ok).toBe(false);
    if (!oobBrush.ok) expect(oobBrush.diagnostics[0]?.code).toBe("out-of-bounds");
  });

  it("rejects malformed sequenceLabels with structured diagnostics instead of throwing", () => {
    const ready = makeGeometry();

    const nonRecord = serializeDensitySvg(ready, {
      sequenceLabels: ["bad"] as unknown as Record<string, string>,
    });
    expect(nonRecord.ok).toBe(false);
    if (!nonRecord.ok) {
      expect(nonRecord.diagnostics[0]?.code).toBe("invalid-shape");
      expect(nonRecord.diagnostics[0]?.path).toEqual(["sequenceLabels"]);
    }

    const nonStringValue = serializeDensitySvg(ready, {
      sequenceLabels: { Q1: ["not-a-string"] } as unknown as Record<string, string>,
    });
    expect(nonStringValue.ok).toBe(false);
    if (!nonStringValue.ok) {
      expect(nonStringValue.diagnostics[0]?.code).toBe("invalid-shape");
      expect(nonStringValue.diagnostics[0]?.path).toEqual(["sequenceLabels", "Q1"]);
    }
  });
});
