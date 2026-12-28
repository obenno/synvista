import { beforeEach, describe, expect, it } from "vitest";
import { prepareDataset, type SyntenyDataset } from "@axonflux/synvista-core";
import { createDotplotChartInternal } from "../src/dotplot-chart.js";
import { createDotplotChart } from "../src/index.js";
import type { DotplotRenderFrameState, DotplotRenderScene } from "../src/dotplot-spatial.js";
import type { RendererAdapter, RendererCallbacks } from "../src/renderer-types.js";
import { createFakeContainer, FakeDocument, FakeResizeObserver } from "./helpers/fake-dom.js";

function makeDotplotTestDataset(revision = "r1", extraPair = false): SyntenyDataset {
  const features: SyntenyDataset["features"] = [
    {
      annotationSetId: "annq",
      id: "qf1",
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 100,
      end: 200,
      kind: "gene",
      strand: "forward",
    },
    {
      annotationSetId: "annq",
      id: "qf2",
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 600,
      end: 700,
      kind: "gene",
      strand: "forward",
    },
    {
      annotationSetId: "annq",
      id: "qf3",
      sequence: { assemblyId: "aq", sequenceId: "Q2" },
      start: 200,
      end: 400,
      kind: "gene",
      strand: "reverse",
    },
    {
      annotationSetId: "anns",
      id: "sf1",
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 100,
      end: 300,
      kind: "gene",
      strand: "forward",
    },
    {
      annotationSetId: "anns",
      id: "sf2",
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 600,
      end: 800,
      kind: "gene",
      strand: "forward",
    },
    {
      annotationSetId: "anns",
      id: "sf3",
      sequence: { assemblyId: "as", sequenceId: "S2" },
      start: 200,
      end: 400,
      kind: "gene",
      strand: "reverse",
    },
  ];
  const anchorPairs: SyntenyDataset["anchorPairs"] = [
    {
      id: "p1",
      query: { annotationSetId: "annq", featureId: "qf1" },
      subject: { annotationSetId: "anns", featureId: "sf1" },
    },
    {
      id: "p2",
      query: { annotationSetId: "annq", featureId: "qf2" },
      subject: { annotationSetId: "anns", featureId: "sf2" },
    },
    {
      id: "p3",
      query: { annotationSetId: "annq", featureId: "qf3" },
      subject: { annotationSetId: "anns", featureId: "sf3" },
    },
  ];
  const observations: SyntenyDataset["observations"] = [
    {
      id: "o1",
      pairId: "p1",
      sourceId: "seed",
      sourceGroup: null,
      sourceRecord: "1",
      tags: ["seed", "gold"],
      scores: [{ raw: "100", definitionId: "score", numericValue: 100 }],
    },
    {
      id: "o2",
      pairId: "p2",
      sourceId: "seed",
      sourceGroup: null,
      sourceRecord: "2",
      tags: ["seed"],
      scores: [{ raw: "250", definitionId: "score", numericValue: 250 }],
    },
    {
      id: "o3",
      pairId: "p3",
      sourceId: "lifted",
      sourceGroup: null,
      sourceRecord: "3",
      tags: ["lifted"],
      scores: [{ raw: "50", definitionId: "score", numericValue: 50 }],
    },
  ];

  if (extraPair) {
    anchorPairs.push({
      id: "p4",
      query: { annotationSetId: "annq", featureId: "qf1" },
      subject: { annotationSetId: "anns", featureId: "sf2" },
    });
    observations.push({
      id: "o4",
      pairId: "p4",
      sourceId: "seed",
      sourceGroup: null,
      sourceRecord: "4",
      tags: ["seed"],
      scores: [{ raw: "300", definitionId: "score", numericValue: 300 }],
    });
  }

  return {
    schemaVersion: "0.1.0",
    datasetId: "browser-dotplot-ds",
    revision,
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
      { assemblyId: "aq", id: "Q1", label: "<img src=x onerror=1>", length: 1000 },
      { assemblyId: "aq", id: "Q2", label: "Q2", length: 1000 },
      { assemblyId: "as", id: "S1", label: "S1", length: 1000 },
      { assemblyId: "as", id: "S2", label: "S2", length: 1000 },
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
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 1000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 1000 },
        orientation: "forward",
        membershipCoverage: "complete",
        sourceIds: ["seed"],
        metrics: [],
      },
      {
        id: "blk-rev",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 0, end: 1000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S2" }, start: 0, end: 1000 },
        orientation: "reverse",
        membershipCoverage: "complete",
        sourceIds: ["lifted"],
        metrics: [],
      },
    ],
    memberships: [
      { blockId: "blk-fwd", pairId: "p1", observationIds: ["o1"] },
      { blockId: "blk-fwd", pairId: "p2", observationIds: ["o2"] },
      { blockId: "blk-rev", pairId: "p3", observationIds: ["o3"] },
    ],
    sources: [
      {
        id: "seed",
        kind: "synthetic",
        label: "Seed",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
      {
        id: "lifted",
        kind: "synthetic",
        label: "Lifted",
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
    provenance: { sourceIds: ["seed", "lifted"], transformations: [] },
  };
}

function createDotplotMockWebGLAdapter(opts?: { failInit?: boolean }): {
  adapter: RendererAdapter<DotplotRenderScene, DotplotRenderFrameState>;
  triggerContextLost: (reason?: string) => void;
  getRenderCount: () => number;
  getLastScene: () => DotplotRenderScene | null;
} {
  let callbacks: RendererCallbacks | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let renderCount = 0;
  let lastScene: DotplotRenderScene | null = null;

  const adapter: RendererAdapter<DotplotRenderScene, DotplotRenderFrameState> = {
    backendId: "pixi-webgl",
    async init(host, size, _dpr, cbs) {
      if (opts?.failInit) {
        return { supported: false, activeBackend: null, reason: "Injected WebGL init failure." };
      }
      callbacks = cbs;
      canvas = host.ownerDocument.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      host.appendChild(canvas);
      return { supported: true, activeBackend: "pixi-webgl", reason: null };
    },
    async render(scene) {
      renderCount++;
      lastScene = scene;
    },
    resize(w, h) {
      if (canvas) {
        canvas.width = w;
        canvas.height = h;
      }
    },
    getCanvas() {
      return canvas;
    },
    dispose() {
      canvas?.remove();
      canvas = null;
    },
  };

  return {
    adapter,
    triggerContextLost: (reason = "Simulated webglcontextlost") => callbacks?.onContextLost(reason),
    getRenderCount: () => renderCount,
    getLastScene: () => lastScene,
  };
}

describe("createDotplotChart: lifecycle, 2D zoom, compact events, on-demand lookup, recovery, and export", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("validates container, options, colors, and colorBy=score without touching DOM", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 500, height: 500 });
    const raw = makeDotplotTestDataset();

    const badContainer = await createDotplotChart(null as unknown as HTMLElement, {
      dataset: raw,
      label: "Dotplot A",
      backend: "canvas",
    });
    expect(badContainer.ok).toBe(false);
    if (!badContainer.ok) expect(badContainer.diagnostics[0]?.code).toBe("invalid-container");

    const badColor = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Dotplot A",
      backend: "canvas",
      colors: { pointFill: "rgb(1,2,3)" },
    });
    expect(badColor.ok).toBe(false);
    if (!badColor.ok) expect(badColor.diagnostics[0]?.code).toBe("invalid-style");
    expect(container.children).toHaveLength(0);

    const missingScoreDef = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Dotplot A",
      backend: "canvas",
      colorBy: "score",
    });
    expect(missingScoreDef.ok).toBe(false);
    if (!missingScoreDef.ok) expect(missingScoreDef.diagnostics[0]?.code).toBe("invalid-score");
    expect(container.children).toHaveLength(0);
  });

  it("keeps exact bounds through rounded announcements and reset, preserving drafts during redraw", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 500, height: 500 });
    const res = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: makeDotplotTestDataset(),
      label: "Genome Dotplot",
      backend: "canvas",
    });
    if (!res.ok) throw new Error(JSON.stringify(res.diagnostics));
    const chart = res.value;
    const fields = container.querySelectorAll("input");
    const check = (x0: number, x1: number, y0: number, y1: number) => {
      expect(chart.getViewport()).toMatchObject({
        xDomain: { start: x0, end: x1 },
        yDomain: { start: y0, end: y1 },
      });
      expect(fields.map((f) => f.value)).toEqual([x0, x1, y0, y1].map(String));
      const svg = chart.exportSvg();
      if (!svg.ok) throw new Error(JSON.stringify(svg.diagnostics));
      expect(svg.value.svg).toContain(`X query [${x0},${x1}`);
      expect(svg.value.svg).toContain(`Y subject [${y0},${y1}`);
    };
    for (const start of [588.1, 588.4]) {
      expect(
        chart.setViewport({ xDomain: { start, end: 1030 }, yDomain: { start: 580, end: 1462 } }).ok,
      ).toBe(true);
      check(start, 1030, 580, 1462);
    }
    fields[1]!.value = "800.1";
    expect((await chart.update({ options: { label: "New title" } })).ok).toBe(true);
    expect(fields[1]!.value).toBe("800.1");
    expect(
      chart.setViewport({ xDomain: { start: 0.1, end: 2000 }, yDomain: { start: 0, end: 2000 } })
        .ok,
    ).toBe(true);
    check(0.1, 2000, 0, 2000);
    expect(chart.resetZoom().ok).toBe(true);
    check(0, 2000, 0, 2000);
    chart.dispose();
  });

  it("includes visual edge midpoints in IDs, counts and SVG up to the exact viewport end", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 500, height: 500 });
    const res = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: makeDotplotTestDataset(),
      label: "Genome Dotplot",
      backend: "canvas",
    });
    if (!res.ok) throw new Error(JSON.stringify(res.diagnostics));
    const chart = res.value;
    // p2 has query [600,700) and subject [600,800), so its midpoint is (650,700).
    for (const [x, y, pairIds] of [
      [650, 700, ["p1", "p2"]],
      [649.9, 700, ["p1"]],
      [650, 699.9, ["p1"]],
      [650.1, 700.1, ["p1", "p2"]],
    ] as const) {
      expect(
        chart.setViewport({ xDomain: { start: 0, end: x }, yDomain: { start: 0, end: y } }).ok,
      ).toBe(true);
      expect(chart.getVisiblePairIds()).toMatchObject({ ok: true, value: { pairIds } });
      expect(chart.getViewport().visiblePairCount).toBe(pairIds.length);
      const svg = chart.exportSvg();
      if (!svg.ok) throw new Error(JSON.stringify(svg.diagnostics));
      expect(svg.value.svg.match(/<circle\b/g)).toHaveLength(pairIds.length);
      expect(svg.value.svg).toContain(`X query [0,${x}] · Y subject [0,${y}]`);
    }
    expect(container.querySelector('[role="group"]')?.getAttribute("aria-label")).toContain(
      "inclusive",
    );
    expect(
      container
        .querySelectorAll('[aria-live="polite"]')
        .some((el) => el.textContent?.includes("X [0, 650]")),
    ).toBe(true);
    chart.dispose();
  });

  it("supports 2D setViewport/resetZoom, compact viewportchange, getVisiblePairIds, and queryVisiblePairs", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 500, height: 500 });
    const res = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: makeDotplotTestDataset(),
      label: "Genome Dotplot",
      width: 500,
      height: 500,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getStatus().activeBackend).toBe("canvas2d");

    const initialVp = chart.getViewport();
    expect(initialVp.isZoomed).toBe(false);
    expect(initialVp.fullXDomain).toEqual({ start: 0, end: 2000 });
    expect(initialVp.fullYDomain).toEqual({ start: 0, end: 2000 });
    expect(initialVp.totalFilteredPairs).toBe(3);
    expect(initialVp.visiblePairCount).toBe(3);

    const events: unknown[] = [];
    chart.on("viewportchange", (ev) => events.push(ev));

    // Zoom into Q1 x S1 ([0, 1000] x [0, 1000]) -> should contain p1 and p2
    const zoomRes = chart.setViewport({
      xDomain: { start: 0, end: 1000 },
      yDomain: { start: 0, end: 1000 },
    });
    expect(zoomRes.ok).toBe(true);
    if (zoomRes.ok) {
      expect(zoomRes.value.isZoomed).toBe(true);
      expect(zoomRes.value.visiblePairCount).toBe(2);
    }

    // Compact viewportchange payload contains only domains/counts/reason (no full pair arrays!)
    expect(events).toHaveLength(1);
    const ev = events[0] as Record<string, unknown>;
    expect(Object.keys(ev).sort()).toEqual([
      "datasetId",
      "isZoomed",
      "reason",
      "revision",
      "totalFilteredPairs",
      "visiblePairCount",
      "xDomain",
      "yDomain",
    ]);
    expect(ev.visiblePairCount).toBe(2);
    expect(ev.reason).toBe("api");
    expect(Object.isFrozen(ev)).toBe(true);

    // On-demand IDs (full and truncated)
    const idsAll = chart.getVisiblePairIds();
    expect(idsAll.ok).toBe(true);
    if (idsAll.ok) {
      expect(idsAll.value.pairIds).toEqual(["p1", "p2"]);
      expect(idsAll.value.totalVisible).toBe(2);
      expect(idsAll.value.truncated).toBe(false);
    }
    const idsCap = chart.getVisiblePairIds(1);
    expect(idsCap.ok).toBe(true);
    if (idsCap.ok) {
      expect(idsCap.value.pairIds).toEqual(["p1"]);
      expect(idsCap.value.truncated).toBe(true);
    }

    // On-demand full pair lookup backed by PreparedDataset
    const queried = chart.queryVisiblePairs({ offset: 1, limit: 1 });
    expect(queried.ok).toBe(true);
    if (queried.ok) {
      expect(queried.value.totalVisible).toBe(2);
      expect(queried.value.pairs).toHaveLength(1);
      expect(queried.value.pairs[0]?.pairId).toBe("p2");
      expect(queried.value.pairs[0]?.queryFeature.id).toBe("qf2");
      expect(queried.value.pairs[0]?.subjectFeature.id).toBe("sf2");
      expect(queried.value.truncated).toBe(false);
    }

    // resetZoom restores full domain
    const resetRes = chart.resetZoom();
    expect(resetRes.ok).toBe(true);
    if (resetRes.ok) {
      expect(resetRes.value.isZoomed).toBe(false);
      expect(resetRes.value.visiblePairCount).toBe(3);
    }
    expect(events).toHaveLength(2);
    expect((events[1] as { reason: string }).reason).toBe("reset");

    chart.dispose();
    expect(chart.getStatus().state).toBe("disposed");
    expect(chart.dispose().ok).toBe(true);
  });

  it("handles 2D pointer brush drag, double-click reset, nearest-pair hover tooltip (XSS-safe), and labels", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 500, height: 500 });
    const res = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: makeDotplotTestDataset(),
      label: "Interactive Dotplot",
      width: 500,
      height: 500,
      paddingLeft: 50,
      paddingRight: 50,
      paddingTop: 50,
      paddingBottom: 50,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    const canvas = container.querySelector("canvas")!;
    canvas.setRect({ left: 0, top: 0, width: 500, height: 500 });

    // p1 is at accX=150, accY=200 on [0,2000]x[0,2000] in plot [50..450]x[50..450]
    // screenX = 50 + (150/2000)*400 = 80; screenY = 450 - (200/2000)*400 = 410
    canvasHost.dispatchEvent("pointermove", { clientX: 81, clientY: 410 });
    const tooltip = container.querySelector('[data-role="hover-tooltip"]')!;
    expect(tooltip.style.display).toBe("block");
    expect(tooltip.textContent).toContain("qf1");
    expect(tooltip.textContent).toContain("sf1");
    // XSS-safe textContent: literal angle brackets preserved, no injected <img> element!
    expect(tooltip.textContent).toContain("<img src=x onerror=1>");
    expect(tooltip.querySelector("img")).toBeNull();

    canvasHost.dispatchEvent("pointerleave");
    expect(tooltip.style.display).toBe("none");

    // 2D brush drag over lower-left quadrant [50..250] x [250..450] -> acc [0..1000] x [0..1000]
    const reasons: string[] = [];
    chart.on("viewportchange", (ev) => reasons.push(ev.reason));
    canvasHost.dispatchEvent("pointerdown", { clientX: 50, clientY: 250, button: 0 });
    canvasHost.dispatchEvent("pointermove", { clientX: 250, clientY: 450 });
    canvasHost.dispatchEvent("pointerup", { clientX: 250, clientY: 450, button: 0 });

    expect(chart.getViewport().isZoomed).toBe(true);
    expect(chart.getViewport().visiblePairCount).toBe(2);
    expect(reasons).toContain("brush");

    // Double-click restores full zoom
    canvasHost.dispatchEvent("dblclick", { clientX: 150, clientY: 300 });
    expect(chart.getViewport().isZoomed).toBe(false);
    expect(chart.getViewport().visiblePairCount).toBe(3);
    expect(reasons).toContain("double-click");

    chart.dispose();
  });

  it("handles atomic updates, revision fingerprint registry, suspend/resume, fallback latch, and context-loss recovery", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 500, height: 500 });
    const mockWebgl = createDotplotMockWebGLAdapter();

    const res = await createDotplotChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: makeDotplotTestDataset("r1", false),
        label: "Lifecycle Dotplot",
        width: 500,
        height: 500,
        backend: "auto",
      },
      { createWebglAdapter: () => mockWebgl.adapter },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;
    expect(chart.getStatus().activeBackend).toBe("pixi-webgl");

    // Revision fingerprint mismatch rejected atomically while preserving valid state
    const badRev = await chart.update({ dataset: makeDotplotTestDataset("r1", true) });
    expect(badRev.ok).toBe(false);
    if (!badRev.ok) expect(badRev.diagnostics[0]?.code).toBe("revision-fingerprint-mismatch");
    expect(chart.getViewport().totalFilteredPairs).toBe(3);

    // Valid new revision + filter/colorBy update succeeds
    const goodUpd = await chart.update({
      dataset: makeDotplotTestDataset("r2", true),
      options: { colorBy: "orientation", sourceId: "seed" },
    });
    expect(goodUpd.ok).toBe(true);
    expect(chart.getViewport().totalFilteredPairs).toBe(3); // p1, p2, p4 are "seed"

    // Zero-size suspend & resume
    const suspendUpd = await chart.update({ options: { width: 0, height: 0 } });
    expect(suspendUpd.ok).toBe(true);
    expect(chart.getStatus().state).toBe("suspended");

    const resumeUpd = await chart.update({ options: { width: 500, height: 500 } });
    expect(resumeUpd.ok).toBe(true);
    expect(chart.getStatus().state).toBe("ready");

    // Context-loss recovery permanently latches Canvas 2D
    const statuses: string[] = [];
    chart.on("statuschange", (ev) => statuses.push(ev.reason));
    mockWebgl.triggerContextLost("Simulated GPU reset");
    await new Promise((r) => setTimeout(r, 15));
    expect(chart.getStatus().activeBackend).toBe("canvas2d");
    expect(chart.getStatus().state).toBe("ready");
    expect(statuses).toContain("context-loss");
    expect(statuses).toContain("recovered-to-canvas");

    chart.dispose();

    // WebGL init failure -> permanent Canvas 2D fallback latch
    const { container: c2 } = createFakeContainer(new FakeDocument(), { width: 400, height: 400 });
    const failingWebgl = createDotplotMockWebGLAdapter({ failInit: true });
    const fbRes = await createDotplotChartInternal(
      c2 as unknown as HTMLElement,
      {
        dataset: makeDotplotTestDataset(),
        label: "Fallback Dotplot",
        width: 400,
        height: 400,
        backend: "auto",
      },
      { createWebglAdapter: () => failingWebgl.adapter },
    );
    expect(fbRes.ok).toBe(true);
    if (fbRes.ok) {
      expect(fbRes.value.getStatus().activeBackend).toBe("canvas2d");
      expect(fbRes.value.getStatus().state).toBe("ready");
      fbRes.value.dispose();
    }

    // Secondary Canvas 2D failure -> render-error retaining accessible controls
    const errDoc = new FakeDocument();
    errDoc.failAllCanvas2D = true;
    const { container: c3 } = createFakeContainer(errDoc, { width: 400, height: 400 });
    const errRes = await createDotplotChartInternal(
      c3 as unknown as HTMLElement,
      {
        dataset: makeDotplotTestDataset(),
        label: "Render Error Dotplot",
        width: 400,
        height: 400,
        backend: "auto",
      },
      { createWebglAdapter: () => createDotplotMockWebGLAdapter({ failInit: true }).adapter },
    );
    expect(errRes.ok).toBe(true);
    if (errRes.ok) {
      expect(errRes.value.getStatus().state).toBe("render-error");
      expect(c3.querySelector('[data-role="error"]')?.style.display).not.toBe("none");
      expect(c3.querySelector('[data-role="reset-zoom"]')).not.toBeNull();
      errRes.value.dispose();
    }
  });

  it("enforces exportSvg maxVectorPoints/overflowPolicy and reports diagnostics on disposed/suspended export", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 500, height: 500 });
    const prep = prepareDataset(makeDotplotTestDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const res = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: prep.value,
      label: "Export Dotplot",
      width: 500,
      height: 500,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    // queryVisiblePairs works even when constructed from a PreparedDataset handle
    const queried = chart.queryVisiblePairs({ limit: 2 });
    expect(queried.ok).toBe(true);
    if (queried.ok) {
      expect(queried.value.pairs).toHaveLength(2);
      expect(queried.value.pairs[0]?.queryFeature.id).toBe("qf1");
      expect(queried.value.truncated).toBe(true);
    }

    const svgOk = chart.exportSvg({ title: "My Dotplot" });
    expect(svgOk.ok).toBe(true);
    if (svgOk.ok) {
      expect(svgOk.value.svg).toContain("<svg ");
      expect(svgOk.value.svg.includes("foreignObject")).toBe(false);
      expect(svgOk.value.emittedPoints).toBe(3);
    }

    const svgErr = chart.exportSvg({ maxVectorPoints: 2, overflowPolicy: "error" });
    expect(svgErr.ok).toBe(false);
    if (!svgErr.ok) expect(svgErr.diagnostics[0]?.code).toBe("resource-limit");

    const svgTrunc = chart.exportSvg({ maxVectorPoints: 2, overflowPolicy: "truncate" });
    expect(svgTrunc.ok).toBe(true);
    if (svgTrunc.ok) {
      expect(svgTrunc.value.emittedPoints).toBe(2);
      expect(svgTrunc.value.truncated).toBe(true);
      expect(svgTrunc.diagnostics[0]?.code).toBe("resource-limit");
    }

    // Disposed exports return structured failure without throwing
    chart.dispose();
    const afterDisposeSvg = chart.exportSvg();
    expect(afterDisposeSvg.ok).toBe(false);
    if (!afterDisposeSvg.ok) expect(afterDisposeSvg.diagnostics[0]?.code).toBe("disposed-instance");

    const afterDisposePng = await chart.exportPng();
    expect(afterDisposePng.ok).toBe(false);
    if (!afterDisposePng.ok) expect(afterDisposePng.diagnostics[0]?.code).toBe("disposed-instance");
  });

  it("HV-6: expands 3-digit #RGB brushFill shorthand to a valid CSS color during brush drag", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 500, height: 500 });
    const res = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: makeDotplotTestDataset(),
      label: "Short Hex Brush",
      width: 500,
      height: 500,
      backend: "canvas",
      colors: { brushFill: "#09f" },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    canvasHost.setRect({ left: 0, top: 0, width: 500, height: 500 });
    canvasHost.dispatchEvent("pointerdown", { button: 0, clientX: 120, clientY: 120 });
    canvasHost.dispatchEvent("pointermove", { clientX: 240, clientY: 240 });

    const brushEl = container.querySelector('[data-role="dotplot-brush"]')!;
    expect(brushEl.style.backgroundColor).not.toBe("#09f26");
    expect(brushEl.style.backgroundColor).toMatch(
      /^(#[0-9a-fA-F]{8}|rgba\(\d+,\s*\d+,\s*\d+,\s*[\d.]+\))$/,
    );

    chart.dispose();
  });

  it("B1: re-reads live surface and live viewport domains across await prepareCandidate()", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 500, height: 400 });
    const mock = createDotplotMockWebGLAdapter();
    let releasePrepare!: () => void;
    let prepareEntered!: () => void;
    const prepareEnteredPromise = new Promise<void>((resolve) => {
      prepareEntered = resolve;
    });
    mock.adapter.prepare = async () => {
      prepareEntered();
      await new Promise<void>((resolve) => {
        releasePrepare = resolve;
      });
    };

    const res = await createDotplotChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: makeDotplotTestDataset(),
        label: "Concurrent Dotplot",
        backend: "auto",
      },
      { createWebglAdapter: () => mock.adapter },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const updatePromise = chart.update({
      options: { colorBy: "score", scoreDefinitionId: "score" },
    });
    await prepareEnteredPromise;

    // Concurrent resize + viewport zoom while prepareCandidate() is awaiting
    container.setRect({ width: 760, height: 480 });
    const resizeRes = chart.resize();
    expect(resizeRes.ok).toBe(true);
    const vpRes = chart.setViewport({
      xDomain: { start: 100, end: 500 },
      yDomain: { start: 50, end: 450 },
    });
    expect(vpRes.ok).toBe(true);

    releasePrepare();
    const updRes = await updatePromise;
    expect(updRes.ok).toBe(true);
    expect(chart.getStatus().width).toBe(760);
    expect(chart.getStatus().height).toBe(480);
    expect(chart.getViewport().xDomain).toEqual({ start: 100, end: 500 });
    expect(chart.getViewport().yDomain).toEqual({ start: 50, end: 450 });
    expect(mock.getLastScene()?.width).toBe(760);
    expect(mock.getLastScene()?.height).toBe(480);
    expect(mock.getLastScene()?.xDomain).toEqual({ start: 100, end: 500 });

    chart.dispose();
  });

  it("B4: triggers clearing render on backend when padding options suspend layout without resizing", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 500, height: 400 });
    const mock = createDotplotMockWebGLAdapter();
    const res = await createDotplotChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: makeDotplotTestDataset(),
        label: "Suspend Padding WebGL",
        width: 500,
        height: 400,
        backend: "auto",
      },
      { createWebglAdapter: () => mock.adapter },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;
    const countBefore = mock.getRenderCount();
    expect(mock.getLastScene()?.status).toBe("ready");

    const suspendRes = await chart.update({
      options: { paddingLeft: 260, paddingRight: 260 },
    });
    expect(suspendRes.ok).toBe(true);
    expect(chart.getStatus().state).toBe("suspended");
    expect(mock.getRenderCount()).toBe(countBefore + 1);
    expect(mock.getLastScene()?.status).toBe("suspended");
    chart.dispose();

    // Also verify Canvas 2D backend executes a clearing fillRect without drawing points on suspend
    const doc2 = new FakeDocument();
    const { container: c2 } = createFakeContainer(doc2, { width: 500, height: 400 });
    const res2 = await createDotplotChart(c2 as unknown as HTMLElement, {
      dataset: makeDotplotTestDataset(),
      label: "Suspend Padding Canvas",
      width: 500,
      height: 400,
      backend: "canvas",
    });
    expect(res2.ok).toBe(true);
    if (!res2.ok) return;
    const canvas = c2.querySelector("canvas") as unknown as {
      ctx2dCalls: Array<{ method: string; args: unknown[] }>;
    };
    const callsBefore = canvas.ctx2dCalls.length;
    const suspendCanvas = await res2.value.update({
      options: { paddingLeft: 260, paddingRight: 260 },
    });
    expect(suspendCanvas.ok).toBe(true);
    const callsAfter = canvas.ctx2dCalls.slice(callsBefore);
    expect(callsAfter.some((c) => c.method === "fillRect")).toBe(true);
    expect(callsAfter.some((c) => c.method === "arc")).toBe(false);
    res2.value.dispose();
  });

  it("S1 & S4: emits viewportchange -> statuschange -> diagnostic on update() and validates exportSvg font", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 500, height: 400 });
    const res = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: makeDotplotTestDataset(),
      label: "Order & Font Dotplot",
      width: 500,
      height: 400,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    // Validate exportSvg font option via shared validateSvgExportOptions
    const badFontSize = chart.exportSvg({ font: { size: -4 } });
    expect(badFontSize.ok).toBe(false);
    if (!badFontSize.ok) {
      expect(badFontSize.diagnostics[0]?.code).toBe("invalid-option");
    }
    const badFontColor = chart.exportSvg({ font: { color: "not-hex" } });
    expect(badFontColor.ok).toBe(false);
    if (!badFontColor.ok) {
      expect(badFontColor.diagnostics[0]?.code).toBe("invalid-style");
    }

    const order: string[] = [];
    chart.on("viewportchange", () => order.push("viewportchange"));
    chart.on("statuschange", () => order.push("statuschange"));
    chart.on("diagnostic", (d) => order.push(`diagnostic:${d.code}`));

    // Suspend via excessive padding so visibleCount drops to 0 (viewportchange) and insufficient-size fires
    const upd = await chart.update({ options: { paddingLeft: 260, paddingRight: 260 } });
    expect(upd.ok).toBe(true);
    expect(order).toEqual(["viewportchange", "statuschange", "diagnostic:insufficient-size"]);

    chart.dispose();
  });

  it("B2: recovers full domains after unavailable extents when xDomain/yDomain are omitted, while still rejecting explicit {0, 0}", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 500, height: 400 });
    const base = makeDotplotTestDataset();
    const ds: SyntenyDataset = {
      ...base,
      comparison: {
        query: { ...base.comparison.query, sequenceIds: ["Q1", "Q2", "Q_EMPTY"] },
        subject: { ...base.comparison.subject, sequenceIds: ["S1", "S2", "S_EMPTY"] },
      },
      sequences: [
        ...base.sequences,
        { assemblyId: "aq", id: "Q_EMPTY", label: "Empty Query", length: null },
        { assemblyId: "as", id: "S_EMPTY", label: "Empty Subject", length: null },
      ],
    };

    const res = await createDotplotChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Unavailable Extents Recovery",
      width: 500,
      height: 400,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const initialVp = chart.getViewport();
    expect(initialVp.fullXDomain.end).toBeGreaterThan(0);
    expect(initialVp.fullYDomain.end).toBeGreaterThan(0);

    // Filter to sequences with unavailable extents -> { start: 0, end: 0 }
    const emptyRes = await chart.update({
      options: {
        querySequenceIds: ["Q_EMPTY"],
        subjectSequenceIds: ["S_EMPTY"],
      },
    });
    expect(emptyRes.ok).toBe(true);
    expect(chart.getStatus().emptyLabel).toBe("No available extents");
    expect(chart.getViewport().fullXDomain).toEqual({ start: 0, end: 0 });
    expect(chart.getViewport().xDomain).toEqual({ start: 0, end: 0 });
    expect(chart.getViewport().fullYDomain).toEqual({ start: 0, end: 0 });
    expect(chart.getViewport().yDomain).toEqual({ start: 0, end: 0 });

    // Updating another option while extents are {0, 0} without specifying domains succeeds
    const styleRes = await chart.update({ options: { colorBy: "orientation" } });
    expect(styleRes.ok).toBe(true);

    // Clearing the sequence filters without passing xDomain/yDomain restores full domains
    const restoreRes = await chart.update({
      options: {
        querySequenceIds: null,
        subjectSequenceIds: null,
      },
    });
    expect(restoreRes.ok).toBe(true);
    const restoredVp = chart.getViewport();
    expect(restoredVp.xDomain).toEqual(initialVp.fullXDomain);
    expect(restoredVp.yDomain).toEqual(initialVp.fullYDomain);
    expect(chart.getStatus().emptyLabel).toBeNull();
    expect(chart.getStatus().visiblePairCount).toBe(3);

    // Explicitly passing invalid { start: 0, end: 0 } still fails with invalid-interval
    const badX = await chart.update({ options: { xDomain: { start: 0, end: 0 } } });
    expect(badX.ok).toBe(false);
    if (!badX.ok) {
      expect(badX.diagnostics[0]?.code).toBe("invalid-interval");
    }
    const badY = await chart.update({ options: { yDomain: { start: 0, end: 0 } } });
    expect(badY.ok).toBe(false);
    if (!badY.ok) {
      expect(badY.diagnostics[0]?.code).toBe("invalid-interval");
    }

    chart.dispose();
  });
});
