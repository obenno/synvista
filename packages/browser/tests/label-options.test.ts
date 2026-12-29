import type { SyntenyDataset } from "@axonflux/synvista-core";
import { describe, expect, it } from "vitest";
import { createCircularChart, createDotplotChart, createParallelChart } from "../src/index.js";
import { createFakeContainer, FakeDocument } from "./helpers/fake-dom.js";

function makeMacroBedOnlyDataset(): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: "macro-bed-only",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Chr1", label: "Chr1", length: null },
      { assemblyId: "aq", id: "Chr2", label: "Chr2", length: null },
      { assemblyId: "as", id: "scaffold_1", length: null },
      { assemblyId: "as", id: "scaffold_2", length: null },
    ],
    annotationSets: [
      { id: "ann-q", assemblyId: "aq", version: null },
      { id: "ann-s", assemblyId: "as", version: null },
    ],
    features: [],
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "ann-q", sequenceIds: ["Chr1", "Chr2"] },
      subject: {
        assemblyId: "as",
        annotationSetId: "ann-s",
        sequenceIds: ["scaffold_1", "scaffold_2"],
      },
    },
    sources: [
      {
        id: "src-1",
        kind: "synthetic",
        label: "MCscan",
        uri: null,
        sha256: null,
        producer: { name: "test", version: null },
      },
    ],
    scoreDefinitions: [],
    sourceGroups: [],
    sourceMappings: [],
    provenance: { sourceIds: ["src-1"], transformations: [] },
    anchorPairs: [],
    blocks: [
      {
        id: "blk-1",
        query: { sequence: { assemblyId: "aq", sequenceId: "Chr1" }, start: 0, end: 5_000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "scaffold_1" }, start: 0, end: 5_000 },
        orientation: "forward",
        membershipCoverage: "unavailable",
        sourceIds: ["src-1"],
        metrics: [],
      },
      {
        id: "blk-2",
        query: { sequence: { assemblyId: "aq", sequenceId: "Chr2" }, start: 0, end: 5_000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "scaffold_2" }, start: 0, end: 5_000 },
        orientation: "reverse",
        membershipCoverage: "unavailable",
        sourceIds: ["src-1"],
        metrics: [],
      },
    ],
    observations: [],
    memberships: [],
  };
}

function makePlantDotplotDataset(
  count: number,
  queryPrefix: string,
  subjectPrefix: string,
): SyntenyDataset {
  const qIds = Array.from(
    { length: count },
    (_, i) => `${queryPrefix}${String(i + 1).padStart(2, "0")}`,
  );
  const sIds = Array.from(
    { length: count },
    (_, i) => `${subjectPrefix}${String(i + 1).padStart(2, "0")}`,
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
    datasetId: `plant-dot-${count}`,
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
        label: "MCscan",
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
}

function capturePngCanvasCalls(doc: FakeDocument): Array<{
  readonly ctx2dCalls: Array<{ readonly method: string; readonly args: unknown[] }>;
}> {
  const canvases: Array<{
    readonly ctx2dCalls: Array<{ readonly method: string; readonly args: unknown[] }>;
  }> = [];
  const orig = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const el = orig(tag);
    if (tag.toLowerCase() === "canvas") {
      canvases.push(
        el as unknown as {
          readonly ctx2dCalls: Array<{ readonly method: string; readonly args: unknown[] }>;
        },
      );
    }
    return el;
  };
  return canvases;
}

describe("Parallel & Circular showExtentBasis across DOM, SVG, PNG, validation, and update()", () => {
  it("hides (data)/(full) by default on parallel DOM/SVG/PNG while preserving aria-label, title, summary, and toggles via update()", async () => {
    const { doc, container } = createFakeContainer(new FakeDocument(), { width: 700, height: 340 });
    const canvases = capturePngCanvasCalls(doc);

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: makeMacroBedOnlyDataset(),
      label: "Parallel Extent Basis",
      width: 700,
      height: 340,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // 1. Default (showExtentBasis: false): bare labels everywhere
    const domLabelsDefault = container.querySelectorAll('[data-role="track-label"]');
    expect(domLabelsDefault.length).toBe(4);
    expect(domLabelsDefault.map((el) => el.textContent)).toEqual([
      "Chr1",
      "Chr2",
      "scaffold_1",
      "scaffold_2",
    ]);
    // Provenance retained in DOM attributes & semantic summary
    expect(domLabelsDefault[0]!.getAttribute("aria-label")).toContain("(data)");
    expect(domLabelsDefault[0]!.getAttribute("title")).toContain("data-extent");
    expect(domLabelsDefault[0]!.getAttribute("data-extent-basis")).toBe("data-extent");
    expect(container.querySelector('[data-role="semantic-summary"]')!.textContent).toContain(
      "data-extent",
    );

    const svgDefault = chart.exportSvg();
    expect(svgDefault.ok).toBe(true);
    if (svgDefault.ok) {
      expect(svgDefault.value.svg).toContain(">Chr1</text>");
      expect(svgDefault.value.svg).toContain(">scaffold_1</text>");
      expect(svgDefault.value.svg).not.toContain(">Chr1 (data)</text>");
      expect(svgDefault.value.svg).toContain('aria-label="query: Chr1 · aq:Chr1 (data)"');
    }

    const pngDefault = await chart.exportPng({ scale: 1 });
    expect(pngDefault.ok).toBe(true);
    const pngDefaultTexts = canvases[canvases.length - 1]!.ctx2dCalls.filter(
      (c) => c.method === "fillText",
    ).map((c) => String(c.args[0]));
    expect(pngDefaultTexts).toContain("Chr1");
    expect(pngDefaultTexts).toContain("scaffold_1");
    expect(pngDefaultTexts.some((t) => t.includes("(data)"))).toBe(false);

    // Per-export override showExtentBasis: true on a false chart
    const svgOverride = chart.exportSvg({ showExtentBasis: true });
    expect(svgOverride.ok).toBe(true);
    if (svgOverride.ok) {
      expect(svgOverride.value.svg).toContain(">Chr1 (data)</text>");
    }

    // 2. Live update({ options: { showExtentBasis: true } }) updates DOM, SVG, and PNG
    const updOn = await chart.update({ options: { showExtentBasis: true } });
    expect(updOn.ok).toBe(true);
    const domLabelsOn = container.querySelectorAll('[data-role="track-label"]');
    expect(domLabelsOn.map((el) => el.textContent)).toEqual([
      "Chr1 (data)",
      "Chr2 (data)",
      "scaffold_1 (data)",
      "scaffold_2 (data)",
    ]);

    const svgOn = chart.exportSvg();
    expect(svgOn.ok).toBe(true);
    if (svgOn.ok) {
      expect(svgOn.value.svg).toContain(">Chr1 (data)</text>");
      expect(svgOn.value.svg).toContain(">scaffold_1 (data)</text>");
    }

    const pngOn = await chart.exportPng({ scale: 1 });
    expect(pngOn.ok).toBe(true);
    const pngOnTexts = canvases[canvases.length - 1]!.ctx2dCalls.filter(
      (c) => c.method === "fillText",
    ).map((c) => String(c.args[0]));
    expect(pngOnTexts).toContain("Chr1 (data)");
    expect(pngOnTexts).toContain("scaffold_1 (data)");

    // 3. Live update back to false
    const updOff = await chart.update({ options: { showExtentBasis: false } });
    expect(updOff.ok).toBe(true);
    expect(
      container.querySelectorAll('[data-role="track-label"]').map((el) => el.textContent),
    ).toEqual(["Chr1", "Chr2", "scaffold_1", "scaffold_2"]);

    // 4. Rejects non-boolean showExtentBasis on update, exportSvg, exportPng, and create
    const badUpd = await chart.update({
      options: { showExtentBasis: "yes" as unknown as boolean },
    });
    expect(badUpd.ok).toBe(false);
    if (!badUpd.ok) {
      expect(badUpd.diagnostics[0]).toMatchObject({
        code: "invalid-option",
        path: ["showExtentBasis"],
      });
    }

    const badSvg = chart.exportSvg({ showExtentBasis: 1 as unknown as boolean });
    expect(badSvg.ok).toBe(false);
    if (!badSvg.ok) {
      expect(badSvg.diagnostics[0]).toMatchObject({
        code: "invalid-option",
        path: ["showExtentBasis"],
      });
    }

    const badPng = await chart.exportPng({ showExtentBasis: "no" as unknown as boolean });
    expect(badPng.ok).toBe(false);
    if (!badPng.ok) {
      expect(badPng.diagnostics[0]).toMatchObject({
        code: "invalid-option",
        path: ["showExtentBasis"],
      });
    }

    chart.dispose();

    const { container: cBad } = createFakeContainer(new FakeDocument(), {
      width: 600,
      height: 300,
    });
    const badCreate = await createParallelChart(cBad as unknown as HTMLElement, {
      dataset: makeMacroBedOnlyDataset(),
      label: "Invalid Parallel",
      backend: "canvas",
      showExtentBasis: "false" as unknown as boolean,
    });
    expect(badCreate.ok).toBe(false);
    if (!badCreate.ok) {
      expect(badCreate.diagnostics[0]).toMatchObject({
        code: "invalid-option",
        path: ["showExtentBasis"],
      });
    }
  });

  it("hides (data)/(full) by default on circular DOM/SVG/PNG while preserving provenance and toggles via update()", async () => {
    const { doc, container } = createFakeContainer(new FakeDocument(), { width: 620, height: 620 });
    const canvases = capturePngCanvasCalls(doc);

    const created = await createCircularChart(container as unknown as HTMLElement, {
      dataset: makeMacroBedOnlyDataset(),
      label: "Circular Extent Basis",
      width: 620,
      height: 620,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // 1. Default (showExtentBasis: false): bare labels across DOM, SVG, PNG
    const arcLabelsDefault = container.querySelectorAll('[data-role="arc-label"]');
    expect(arcLabelsDefault.length).toBe(4);
    expect(arcLabelsDefault.map((el) => el.textContent).sort()).toEqual([
      "Chr1",
      "Chr2",
      "scaffold_1",
      "scaffold_2",
    ]);
    const chr1Arc = arcLabelsDefault.find((el) => el.getAttribute("data-sequence-id") === "Chr1")!;
    expect(chr1Arc.getAttribute("aria-label")).toContain("(data)");
    expect(chr1Arc.getAttribute("title")).toContain("data-extent");
    expect(chr1Arc.getAttribute("data-extent-basis")).toBe("data-extent");

    const svgDefault = chart.exportSvg();
    expect(svgDefault.ok).toBe(true);
    if (svgDefault.ok) {
      expect(svgDefault.value.svg).toContain(">Chr1</text>");
      expect(svgDefault.value.svg).toContain(">scaffold_1</text>");
      expect(svgDefault.value.svg).not.toContain(">Chr1 (data)</text>");
      expect(svgDefault.value.svg).toContain('aria-label="query: Chr1 · aq:Chr1 (data)"');
    }

    const pngDefault = await chart.exportPng({ scale: 1 });
    expect(pngDefault.ok).toBe(true);
    const pngDefaultTexts = canvases[canvases.length - 1]!.ctx2dCalls.filter(
      (c) => c.method === "fillText",
    ).map((c) => String(c.args[0]));
    expect(pngDefaultTexts).toContain("Chr1");
    expect(pngDefaultTexts).toContain("scaffold_1");
    expect(pngDefaultTexts.some((t) => t.includes("(data)"))).toBe(false);

    // 2. Toggle ON via update()
    const updOn = await chart.update({ options: { showExtentBasis: true } });
    expect(updOn.ok).toBe(true);
    expect(
      container
        .querySelectorAll('[data-role="arc-label"]')
        .map((el) => el.textContent)
        .sort(),
    ).toEqual(["Chr1 (data)", "Chr2 (data)", "scaffold_1 (data)", "scaffold_2 (data)"]);

    const svgOn = chart.exportSvg();
    expect(svgOn.ok).toBe(true);
    if (svgOn.ok) {
      expect(svgOn.value.svg).toContain(">Chr1 (data)</text>");
    }

    const pngOn = await chart.exportPng({ scale: 1 });
    expect(pngOn.ok).toBe(true);
    const pngOnTexts = canvases[canvases.length - 1]!.ctx2dCalls.filter(
      (c) => c.method === "fillText",
    ).map((c) => String(c.args[0]));
    expect(pngOnTexts).toContain("Chr1 (data)");

    // Per-export override false on a true chart
    const pngOverrideOff = await chart.exportPng({ scale: 1, showExtentBasis: false });
    expect(pngOverrideOff.ok).toBe(true);
    const pngOverrideTexts = canvases[canvases.length - 1]!.ctx2dCalls.filter(
      (c) => c.method === "fillText",
    ).map((c) => String(c.args[0]));
    expect(pngOverrideTexts).toContain("Chr1");
    expect(pngOverrideTexts.some((t) => t.includes("(data)"))).toBe(false);

    // Rejects invalid non-boolean on update & create
    const badUpd = await chart.update({
      options: { showExtentBasis: 0 as unknown as boolean },
    });
    expect(badUpd.ok).toBe(false);
    if (!badUpd.ok) {
      expect(badUpd.diagnostics[0]).toMatchObject({
        code: "invalid-option",
        path: ["showExtentBasis"],
      });
    }

    chart.dispose();

    const { container: cBad } = createFakeContainer(new FakeDocument(), {
      width: 600,
      height: 600,
    });
    const badCreate = await createCircularChart(cBad as unknown as HTMLElement, {
      dataset: makeMacroBedOnlyDataset(),
      label: "Invalid Circular",
      backend: "canvas",
      showExtentBasis: "true" as unknown as boolean,
    });
    expect(badCreate.ok).toBe(false);
    if (!badCreate.ok) {
      expect(badCreate.diagnostics[0]).toMatchObject({
        code: "invalid-option",
        path: ["showExtentBasis"],
      });
    }
  });
});

describe("Dotplot auto-rotating axis labels across DOM, SVG, and PNG", () => {
  it("rotates colliding 12-scaffold X labels to -45deg and Y labels to 0deg with expanded padding across DOM, SVG, and PNG", async () => {
    const { doc, container } = createFakeContainer(new FakeDocument(), { width: 640, height: 520 });
    const canvases = capturePngCanvasCalls(doc);

    const created = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: makePlantDotplotDataset(12, "scaffold_0", "scaffold_s"),
      label: "Plant 12-scaffold Dotplot",
      width: 640,
      height: 520,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // DOM overlay: X at -45deg (anchored right), Y at 0deg (right-aligned)
    const xDom = container.querySelectorAll('[data-role="dotplot-x-label"]');
    const yDom = container.querySelectorAll('[data-role="dotplot-y-label"]');
    expect(xDom).toHaveLength(12);
    expect(yDom).toHaveLength(12);
    expect(xDom[0]!.getAttribute("data-rotation")).toBe("-45");
    expect(xDom[0]!.style.transform).toContain("rotate(-45deg)");
    expect(yDom[0]!.getAttribute("data-rotation")).toBe("0");
    expect(yDom[0]!.style.textAlign).toBe("right");

    // SVG export matches DOM rotation and auto-expanded plotBounds
    const svgRes = chart.exportSvg();
    expect(svgRes.ok).toBe(true);
    if (svgRes.ok) {
      expect(svgRes.value.svg).toContain(
        'data-side="query" data-sequence-id="scaffold_001" data-rotation="-45"',
      );
      expect(svgRes.value.svg).toContain(
        'data-side="subject" data-sequence-id="scaffold_s01" data-rotation="0"',
      );
      // Effective paddingLeft expanded beyond default 56
      const frameMatch = svgRes.value.svg.match(/<g data-layer="plot-frame"><rect x="([0-9.]+)"/);
      expect(Number(frameMatch?.[1])).toBeGreaterThan(56);
    }

    // PNG export uses -45deg rotation (-PI/4) on X and unrotated right-aligned Y
    const pngRes = await chart.exportPng({ scale: 1 });
    expect(pngRes.ok).toBe(true);
    const pngCalls = canvases[canvases.length - 1]!.ctx2dCalls;
    expect(
      pngCalls.some(
        (c) => c.method === "rotate" && Math.abs(Number(c.args[0]) - -Math.PI / 4) < 1e-6,
      ),
    ).toBe(true);
    expect(pngCalls.some((c) => c.method === "fillText" && c.args[0] === "scaffold_001")).toBe(
      true,
    );
    expect(pngCalls.some((c) => c.method === "fillText" && c.args[0] === "scaffold_s01")).toBe(
      true,
    );

    // Live update to labelRotation: "none" restores 0deg X and -90deg Y and default padding
    const updNone = await chart.update({ options: { labelRotation: "none" } });
    expect(updNone.ok).toBe(true);
    expect(
      container.querySelector('[data-role="dotplot-x-label"]')!.getAttribute("data-rotation"),
    ).toBe("0");
    expect(
      container.querySelector('[data-role="dotplot-y-label"]')!.getAttribute("data-rotation"),
    ).toBe("-90");
    const svgNone = chart.exportSvg();
    expect(svgNone.ok).toBe(true);
    if (svgNone.ok) {
      expect(svgNone.value.svg).toContain(
        'data-side="query" data-sequence-id="scaffold_001" data-rotation="0"',
      );
      expect(svgNone.value.svg).toContain(
        'data-side="subject" data-sequence-id="scaffold_s01" data-rotation="-90"',
      );
      const frameMatch = svgNone.value.svg.match(/<g data-layer="plot-frame"><rect x="([0-9.]+)"/);
      expect(Number(frameMatch?.[1])).toBe(56);
    }

    // Reject invalid labelRotation on update, exportSvg, exportPng
    const badUpd = await chart.update({
      options: { labelRotation: "vertical" as unknown as "auto" },
    });
    expect(badUpd.ok).toBe(false);
    if (!badUpd.ok) {
      expect(badUpd.diagnostics[0]).toMatchObject({
        code: "invalid-option",
        path: ["labelRotation"],
      });
    }
    const badSvg = chart.exportSvg({ labelRotation: "bad" as unknown as "auto" });
    expect(badSvg.ok).toBe(false);
    const badPng = await chart.exportPng({ labelRotation: "bad" as unknown as "auto" });
    expect(badPng.ok).toBe(false);

    chart.dispose();
  });

  it("switches tightly packed 20-accession X labels to -90deg and truncates ultra-long names with ellipsis + title", async () => {
    const { doc, container } = createFakeContainer(new FakeDocument(), { width: 500, height: 480 });
    const canvases = capturePngCanvasCalls(doc);

    const created = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: makePlantDotplotDataset(20, "CP126648.", "CP998877."),
      label: "Dense 20-accession Dotplot",
      width: 500,
      height: 480,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const xDom = container.querySelectorAll('[data-role="dotplot-x-label"]');
    const yDom = container.querySelectorAll('[data-role="dotplot-y-label"]');
    expect(xDom[0]!.getAttribute("data-rotation")).toBe("-90");
    expect(yDom[0]!.getAttribute("data-rotation")).toBe("0");

    const pngRes = await chart.exportPng({ scale: 1 });
    expect(pngRes.ok).toBe(true);
    const pngCalls = canvases[canvases.length - 1]!.ctx2dCalls;
    expect(
      pngCalls.some(
        (c) => c.method === "rotate" && Math.abs(Number(c.args[0]) - -Math.PI / 2) < 1e-6,
      ),
    ).toBe(true);

    chart.dispose();

    // Ultra-long accession names cap auto-padding and apply ellipsis while preserving full title/aria-label
    const { container: cLong } = createFakeContainer(new FakeDocument(), {
      width: 500,
      height: 480,
    });
    const longCreated = await createDotplotChart(cLong as unknown as HTMLElement, {
      dataset: makePlantDotplotDataset(
        10,
        "GCA_000001405_GRCh38_ultra_long_scaffold_",
        "GCF_000001735_TAIR10_ultra_long_contig_",
      ),
      label: "Ultra-long Names Dotplot",
      width: 500,
      height: 480,
      backend: "canvas",
    });
    expect(longCreated.ok).toBe(true);
    if (!longCreated.ok) return;

    const longX = cLong.querySelector('[data-role="dotplot-x-label"]')!;
    const longY = cLong.querySelector('[data-role="dotplot-y-label"]')!;
    expect(longX.textContent).toContain("…");
    expect(longX.getAttribute("title")).toBe("GCA_000001405_GRCh38_ultra_long_scaffold_01");
    expect(longX.getAttribute("aria-label")).toBe("GCA_000001405_GRCh38_ultra_long_scaffold_01");
    expect(longY.textContent).toContain("…");
    expect(longY.getAttribute("title")).toBe("GCF_000001735_TAIR10_ultra_long_contig_01");

    // Auto-padding stays capped so plot frame does not collapse
    const longSvg = longCreated.value.exportSvg();
    expect(longSvg.ok).toBe(true);
    if (longSvg.ok) {
      const frameMatch = longSvg.value.svg.match(
        /<g data-layer="plot-frame"><rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"/,
      );
      expect(Number(frameMatch?.[1])).toBeLessThanOrEqual(140);
      expect(Number(frameMatch?.[3])).toBeGreaterThanOrEqual(300);
      expect(Number(frameMatch?.[4])).toBeGreaterThanOrEqual(300);
    }

    longCreated.value.dispose();
  });
});
