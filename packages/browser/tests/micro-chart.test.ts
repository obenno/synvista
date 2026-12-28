import { beforeEach, describe, expect, it } from "vitest";
import {
  layoutMicro,
  prepareDataset,
  schemaVersion,
  type MicroGeometry,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import {
  buildMicroRibbonScreenCommands,
  createMicroFeatureLookup,
  microPlotFrame,
  transformMicroFeaturePoints,
} from "../src/micro-math.js";
import { createMicroChartInternal } from "../src/micro-chart.js";
import type { MicroRenderFrameState } from "../src/micro-types.js";
import { createMicroChart } from "../src/index.js";
import {
  createFakeContainer,
  createFailingAdapter,
  createMockWebGLAdapter,
  FakeDocument,
  FakeResizeObserver,
} from "./helpers/fake-dom.js";

function makeMicroTestDataset(revision = "r1"): SyntenyDataset {
  return {
    schemaVersion,
    datasetId: "micro-browser-ds",
    revision,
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
      { assemblyId: "aq", id: "Q1", label: "Query 1", length: 50000 },
      { assemblyId: "as", id: "S1", label: "Subject 1", length: 80000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "qf1",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 3000,
        kind: "gene",
        strand: "forward",
        label: "Alpha",
      },
      {
        annotationSetId: "annq",
        id: "qf2",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 4000,
        end: 6000,
        kind: "gene",
        strand: "reverse",
        label: "Beta",
      },
      {
        annotationSetId: "annq",
        id: "qf3",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 7000,
        end: 9000,
        kind: "gene",
        strand: "unknown",
        label: "Gamma",
      },
      {
        annotationSetId: "annq",
        id: "qf_far",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 24000,
        end: 26000,
        kind: "gene",
        strand: "forward",
        label: "DeltaFar",
      },
      {
        annotationSetId: "anns",
        id: "sf1",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 2000,
        end: 6000,
        kind: "gene",
        strand: "forward",
        label: "SAlpha",
      },
      {
        annotationSetId: "anns",
        id: "sf2",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 8000,
        end: 12000,
        kind: "gene",
        strand: "forward",
        label: "SBeta",
      },
      {
        annotationSetId: "anns",
        id: "sf3",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 14000,
        end: 18000,
        kind: "gene",
        strand: "unknown",
        label: "SGamma",
      },
      {
        annotationSetId: "anns",
        id: "sf_far",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 48000,
        end: 52000,
        kind: "gene",
        strand: "forward",
        label: "SDeltaFar",
      },
    ],
    anchorPairs: [
      {
        id: "p_fwd",
        query: { annotationSetId: "annq", featureId: "qf1" },
        subject: { annotationSetId: "anns", featureId: "sf1" },
      },
      {
        id: "p_rev",
        query: { annotationSetId: "annq", featureId: "qf2" },
        subject: { annotationSetId: "anns", featureId: "sf2" },
      },
      {
        id: "p_unk",
        query: { annotationSetId: "annq", featureId: "qf3" },
        subject: { annotationSetId: "anns", featureId: "sf3" },
      },
      {
        id: "p_far",
        query: { annotationSetId: "annq", featureId: "qf_far" },
        subject: { annotationSetId: "anns", featureId: "sf_far" },
      },
    ],
    observations: [
      {
        id: "o1",
        pairId: "p_fwd",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "1",
        tags: [],
        scores: [{ raw: "900", definitionId: "score", numericValue: 900 }],
      },
      {
        id: "o2",
        pairId: "p_rev",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "2",
        tags: [],
        scores: [{ raw: "800", definitionId: "score", numericValue: 800 }],
      },
    ],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "Micro Test",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      { id: "score", name: "score", description: "Score", units: null, direction: "higher" },
    ],
    provenance: { sourceIds: ["src1"], transformations: [] },
  };
}

const DEFAULT_QUERY_REGION = {
  sequence: { assemblyId: "aq", sequenceId: "Q1" },
  start: 0,
  end: 10000,
};

describe("createMicroChart: lifecycle, zoom/pan, centerOnFeature, selection, recovery, export", () => {
  it("keeps Unicode label suffixes and narrow zoom ticks aligned across DOM, SVG and PNG", async () => {
    const canvases: ReturnType<FakeDocument["createElement"]>[] = [];
    class RecordingDocument extends FakeDocument {
      override createElement(tag: string) {
        const element = super.createElement(tag);
        if (tag === "canvas") canvases.push(element);
        return element;
      }
    }
    const { container } = createFakeContainer(new RecordingDocument(), { width: 300, height: 360 });
    const title = "🧬".repeat(50) + "-末";
    const result = await createMicroChart(container as unknown as HTMLElement, {
      dataset: makeMicroTestDataset(),
      backend: "canvas",
      label: "Narrow view",
      queryRegion: DEFAULT_QUERY_REGION,
      sequenceLabels: { Q1: title },
      tickTargetCount: 30,
    });
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    const chart = result.value;
    expect(chart.setZoom({ scale: 2, translateX: -120 }).ok).toBe(true);
    const svg = chart.exportSvg({ font: { size: 11 } });
    if (!svg.ok) throw new Error(JSON.stringify(svg.diagnostics));
    expect((await chart.exportPng({ font: { size: 11 } })).ok).toBe(true);
    const drawn = canvases
      .at(-1)!
      .ctx2dCalls.filter((c) => c.method === "fillText")
      .map((c) => String(c.args[0]));
    const labels = [
      ...svg.value.svg.matchAll(/<text [^>]*data-track-label="\w+"[^>]*>([^<]+)<\/text>/g),
    ].map((m) => m[1]!);
    expect(labels[0]).toMatch(/^🧬+…🧬*-末: 0–10000$/u);
    expect(drawn.filter((text) => text.includes("–"))).toEqual(labels);
    const ticks = container.querySelectorAll("[data-tick-side]").map((el) => el.textContent);
    expect(ticks.length).toBeGreaterThan(2);
    expect(ticks.length).toBeLessThan(30);
    expect(drawn.filter((text) => !text.includes("–"))).toEqual(ticks);
    const svgTicks = [
      ...svg.value.svg.matchAll(/<text [^>]*text-anchor="middle"[^>]*>([^<]+)<\/text>/g),
    ].map((m) => m[1]);
    expect(svgTicks).toEqual(ticks);
    chart.dispose();
  });
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("validates container, options, colors, and zoomExtent without touching DOM, and disposes cleanly", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 800, height: 320 });
    const raw = makeMicroTestDataset();

    const badContainer = await createMicroChart(null as unknown as HTMLElement, {
      dataset: raw,
      label: "Micro",
      queryRegion: DEFAULT_QUERY_REGION,
      backend: "canvas",
    });
    expect(badContainer.ok).toBe(false);
    if (!badContainer.ok) expect(badContainer.diagnostics[0]?.code).toBe("invalid-container");

    const badZoom = await createMicroChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Micro",
      queryRegion: DEFAULT_QUERY_REGION,
      zoomExtent: [5, 2],
      backend: "canvas",
    });
    expect(badZoom.ok).toBe(false);
    if (!badZoom.ok)
      expect(badZoom.diagnostics.some((d) => d.code === "invalid-option")).toBe(true);
    expect(container.children).toHaveLength(0);

    const badColor = await createMicroChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Micro",
      queryRegion: DEFAULT_QUERY_REGION,
      colors: { forwardFeatureFill: "red" },
      backend: "canvas",
    });
    expect(badColor.ok).toBe(false);
    if (!badColor.ok)
      expect(badColor.diagnostics.some((d) => d.code === "invalid-style")).toBe(true);
    expect(container.children).toHaveLength(0);

    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Micro A",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getStatus().activeBackend).toBe("canvas2d");
    expect(chart.getStatus().queryFeatureCount).toBe(3);
    expect(chart.getStatus().ribbonCount).toBe(3);

    const d1 = chart.dispose();
    const d2 = chart.dispose();
    expect(d1.ok).toBe(true);
    expect(d2.ok).toBe(true);
    expect(chart.getStatus().state).toBe("disposed");
    expect(container.children).toHaveLength(0);
  });

  it("supports horizontal setZoom / resetZoom within zoomExtent and keeps pointer hit-testing aligned", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const raw = makeMicroTestDataset();
    const prepared = prepareDataset(raw);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: prepared.value,
      label: "Micro Zoom",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      zoomExtent: [1, 10],
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const zoomEvents: Array<{ scale: number; translateX: number; reason: string }> = [];
    chart.on("zoomchange", (ev) =>
      zoomEvents.push({ scale: ev.scale, translateX: ev.translateX, reason: ev.reason }),
    );

    // Compute unzoomed geometry to know exact feature qf2 center
    const baseGeom = layoutMicro(prepared.value, {
      width: 800,
      height: 320,
      queryRegion: DEFAULT_QUERY_REGION,
    });
    expect(baseGeom.ok).toBe(true);
    if (!baseGeom.ok || baseGeom.value.status !== "ready") return;
    const qf2 = baseGeom.value.queryFeatures.find((f) => f.featureId === "qf2")!;
    const plotLeft = baseGeom.value.queryTrack!.x;

    // Zoom to 4x and pan by -400px
    const zRes = chart.setZoom({ scale: 4, translateX: -400 });
    expect(zRes.ok).toBe(true);
    if (!zRes.ok) return;
    expect(zRes.value.scale).toBe(4);
    expect(zRes.value.translateX).toBe(-400);
    expect(zoomEvents).toHaveLength(1);

    // Clamp above maxScale (10)
    const clamped = chart.setZoom({ scale: 25, translateX: 500 });
    expect(clamped.ok).toBe(true);
    if (!clamped.ok) return;
    expect(clamped.value.scale).toBe(10);
    expect(clamped.value.translateX).toBe(0);

    // Set 3x zoom and click directly on qf2's zoomed screen coordinates -> selects qf2!
    chart.setZoom({ scale: 3, translateX: -200 });
    const qf2MidLayoutX = qf2.x + qf2.width / 2;
    const qf2ScreenX = plotLeft + (qf2MidLayoutX - plotLeft) * 3 - 200;
    const qf2ScreenY = qf2.y + qf2.height / 2;

    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    const selEvents: Array<{ kind: string | null; id: string | null }> = [];
    chart.on("selectionchange", (ev) =>
      selEvents.push({
        kind: ev.selection?.kind ?? null,
        id:
          ev.selection?.kind === "feature"
            ? ev.selection.feature.featureId
            : ev.selection?.kind === "pair"
              ? ev.selection.pairId
              : null,
      }),
    );

    const canvas = container.querySelector("canvas")!;
    canvas.setRect({ left: 0, top: 0, width: 800, height: 320 });
    canvasHost.dispatchEvent("click", { clientX: qf2ScreenX, clientY: qf2ScreenY });
    expect(selEvents.at(-1)).toEqual({ kind: "feature", id: "qf2" });

    // Hovering qf2 shows tooltip
    canvasHost.dispatchEvent("pointermove", { clientX: qf2ScreenX, clientY: qf2ScreenY });
    const tooltip = container.querySelector('[data-role="hover-tooltip"]');
    expect(tooltip?.style.display).toBe("block");
    expect(tooltip?.textContent).toContain("qf2");

    // Wheel zoom + drag pan update zoom state
    canvasHost.dispatchEvent("wheel", { deltaY: -100, clientX: qf2ScreenX, clientY: qf2ScreenY });
    expect(chart.getZoom().scale).toBeGreaterThan(3);
    const prevTx = chart.getZoom().translateX;
    canvasHost.dispatchEvent("pointerdown", { button: 0, clientX: 400 });
    canvasHost.dispatchEvent("pointermove", { clientX: 430 });
    canvasHost.dispatchEvent("pointerup", {});
    expect(chart.getZoom().translateX).not.toBe(prevTx);

    // Reset zoom
    const reset = chart.resetZoom();
    expect(reset.ok).toBe(true);
    if (!reset.ok) return;
    expect(reset.value.scale).toBe(1);
    expect(reset.value.translateX).toBe(0);

    chart.dispose();
  });

  it("centerOnFeature centers query window, highlights feature, and emits focuschange for linkDensityMicro", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 800, height: 320 });
    const raw = makeMicroTestDataset();
    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Micro Center",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const focusEvents: Array<{ featureId: string; start: number; end: number; seq: string }> = [];
    chart.on("focuschange", (ev) =>
      focusEvents.push({
        featureId: ev.feature.featureId,
        start: ev.queryRegion.start,
        end: ev.queryRegion.end,
        seq: ev.queryRegion.sequence.sequenceId,
      }),
    );

    const res = chart.centerOnFeature({ annotationSetId: "annq", featureId: "qf_far" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // qf_far is [24000, 26000) midpoint 25000, span 10000 -> [20000, 30000)
    expect(res.value.queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 20000,
      end: 30000,
    });
    expect(res.value.subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 48000,
      end: 52000,
    });
    expect(chart.getFocusedFeature()).toEqual({ annotationSetId: "annq", featureId: "qf_far" });
    expect(focusEvents).toEqual([{ featureId: "qf_far", start: 20000, end: 30000, seq: "Q1" }]);

    // silent: true suppresses focuschange
    const silentRes = chart.centerOnFeature(
      { annotationSetId: "annq", featureId: "qf1" },
      { silent: true, windowSpan: 8000 },
    );
    expect(silentRes.ok).toBe(true);
    expect(focusEvents).toHaveLength(1);

    // Unknown feature returns diagnostic without corrupting state
    const bad = chart.centerOnFeature({ annotationSetId: "annq", featureId: "nonexistent" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.diagnostics[0]?.code).toBe("unresolved-reference");
    expect(chart.getFocusedFeature()).toEqual({ annotationSetId: "annq", featureId: "qf1" });

    chart.dispose();
  });

  it("supports API, pointer, and keyboard selection for features and anchor pairs, atomic update, and revision registry", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 800, height: 320 });
    const raw = makeMicroTestDataset("r1");
    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Micro Select",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const selPair = chart.selectPair("p_rev");
    expect(selPair.ok).toBe(true);
    expect(chart.getSelection()).toEqual({
      kind: "pair",
      datasetId: "micro-browser-ds",
      revision: "r1",
      pairId: "p_rev",
    });

    const selFeat = chart.selectFeature({ annotationSetId: "annq", featureId: "qf1" });
    expect(selFeat.ok).toBe(true);
    expect(chart.getSelection()).toEqual({
      kind: "feature",
      datasetId: "micro-browser-ds",
      revision: "r1",
      side: "query",
      feature: { annotationSetId: "annq", featureId: "qf1" },
    });

    // Keyboard select via accessible <select>
    const selectEl = container.querySelector('[data-role="micro-item-list"]') as unknown as {
      value: string;
      dispatchEvent: (type: string, ev?: Record<string, unknown>) => void;
    };
    expect(selectEl).not.toBeNull();
    selectEl.value = "pair:p_fwd";
    selectEl.dispatchEvent("change");
    const selAfterKeyboard = chart.getSelection();
    expect(selAfterKeyboard?.kind).toBe("pair");
    if (selAfterKeyboard?.kind === "pair") {
      expect(selAfterKeyboard.pairId).toBe("p_fwd");
    }

    // Atomic update: invalid option preserves state
    const badUpdate = await chart.update({ options: { opacity: 5 } });
    expect(badUpdate.ok).toBe(false);
    expect(chart.getSelection()?.kind).toBe("pair");

    // Revision fingerprint mismatch rejected
    const mutatedSameRev = makeMicroTestDataset("r1");
    mutatedSameRev.features[0]!.end = 3100;
    const mismatch = await chart.update({ dataset: mutatedSameRev });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.diagnostics[0]?.code).toBe("revision-fingerprint-mismatch");
    }

    // Valid update to shared scale + rect glyph
    const goodUpdate = await chart.update({
      options: { scaleMode: "shared", glyph: "rect" },
    });
    expect(goodUpdate.ok).toBe(true);
    expect(chart.getStatus().scaleMode).toBe("shared");
    expect(chart.getStatus().glyph).toBe("rect");

    chart.dispose();
  });

  it("handles fallback latch, context-loss recovery, suspend/resume, and exportSvg/exportPng diagnostics", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const raw = makeMicroTestDataset();

    // 1. WebGL init failure latches to Canvas 2D
    const fallbackRes = await createMicroChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: raw,
        label: "Micro Fallback",
        queryRegion: DEFAULT_QUERY_REGION,
        width: 800,
        height: 320,
      },
      {
        createWebglAdapter: () =>
          createFailingAdapter("pixi-webgl") as unknown as ReturnType<
            NonNullable<Parameters<typeof createMicroChartInternal>[2]>["createWebglAdapter"] & {}
          >,
      },
    );
    expect(fallbackRes.ok).toBe(true);
    if (!fallbackRes.ok) return;
    expect(fallbackRes.value.getStatus().activeBackend).toBe("canvas2d");
    fallbackRes.value.dispose();

    // 2. Context-loss recovery from WebGL to Canvas 2D
    const mockWebgl = createMockWebGLAdapter<MicroGeometry, MicroRenderFrameState>(doc);
    const recRes = await createMicroChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: raw,
        label: "Micro Recovery",
        queryRegion: DEFAULT_QUERY_REGION,
        height: 320,
      },
      { createWebglAdapter: () => mockWebgl.adapter },
    );
    expect(recRes.ok).toBe(true);
    if (!recRes.ok) return;
    const chart = recRes.value;
    expect(chart.getStatus().activeBackend).toBe("pixi-webgl");

    const recovered = new Promise<void>((resolve) => {
      chart.on("statuschange", (ev) => {
        if (ev.reason === "recovered-to-canvas") resolve();
      });
    });
    mockWebgl.triggerLost("simulated-loss");
    await recovered;
    expect(chart.getStatus().activeBackend).toBe("canvas2d");
    expect(chart.getStatus().state).toBe("ready");

    // 3. exportSvg succeeds while ready
    const svgRes = chart.exportSvg({ title: "Micro <Export>" });
    expect(svgRes.ok).toBe(true);
    if (svgRes.ok) {
      expect(svgRes.value.svg).toContain("Micro &lt;Export&gt;");
      expect(svgRes.value.svg).not.toContain("foreignObject");
    }

    // 4. Zero-size suspend -> exportSvg & exportPng return ok: false
    container.setRect({ width: 0, height: 320 });
    chart.resize();
    expect(chart.getStatus().state).toBe("suspended");
    expect(chart.exportSvg().ok).toBe(false);
    expect((await chart.exportPng()).ok).toBe(false);

    // 5. Resume
    container.setRect({ width: 800, height: 320 });
    chart.resize();
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.exportSvg().ok).toBe(true);

    // 6. Dispose -> exportSvg & exportPng return disposed-instance
    chart.dispose();
    const dispSvg = chart.exportSvg();
    expect(dispSvg.ok).toBe(false);
    if (!dispSvg.ok) expect(dispSvg.diagnostics[0]?.code).toBe("disposed-instance");
    const dispPng = await chart.exportPng();
    expect(dispPng.ok).toBe(false);
    if (!dispPng.ok) expect(dispPng.diagnostics[0]?.code).toBe("disposed-instance");
  });

  it("HV-7: drag ending without a click event does not swallow the next legitimate click", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const raw = makeMicroTestDataset();
    const prepared = prepareDataset(raw);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: prepared.value,
      label: "Micro Drag Click",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const baseGeom = layoutMicro(prepared.value, {
      width: 800,
      height: 320,
      queryRegion: DEFAULT_QUERY_REGION,
    });
    expect(baseGeom.ok).toBe(true);
    if (!baseGeom.ok || baseGeom.value.status !== "ready") return;
    const qf1 = baseGeom.value.queryFeatures.find((f) => f.featureId === "qf1")!;
    const cx = qf1.x + qf1.width / 2;
    const cy = qf1.y + qf1.height / 2;

    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    const canvas = container.querySelector("canvas")!;
    canvas.setRect({ left: 0, top: 0, width: 800, height: 320 });

    // Drag > 4px and release WITHOUT dispatching a click event (e.g. released outside canvas)
    canvasHost.dispatchEvent("pointerdown", { button: 0, clientX: 200, clientY: 160 });
    canvasHost.dispatchEvent("pointermove", { clientX: 240, clientY: 160 });
    canvasHost.dispatchEvent("pointerup", { button: 0, clientX: 240, clientY: 160 });

    // Next fresh click (pointerdown -> pointerup -> click) MUST NOT be swallowed
    canvasHost.dispatchEvent("pointerdown", { button: 0, clientX: cx, clientY: cy });
    canvasHost.dispatchEvent("pointerup", { button: 0, clientX: cx, clientY: cy });
    canvasHost.dispatchEvent("click", { clientX: cx, clientY: cy });

    const selAfterDrag = chart.getSelection();
    expect(selAfterDrag?.kind).toBe("feature");
    if (selAfterDrag?.kind === "feature") {
      expect(selAfterDrag.feature.featureId).toBe("qf1");
    }

    // Also verify timer fallback clears suppressedClick even if a click arrives without pointerdown
    chart.clearSelection();
    canvasHost.dispatchEvent("pointerdown", { button: 0, clientX: 200, clientY: 160 });
    canvasHost.dispatchEvent("pointermove", { clientX: 240, clientY: 160 });
    canvasHost.dispatchEvent("pointerup", { button: 0, clientX: 240, clientY: 160 });
    await new Promise((r) => setTimeout(r, 5));
    canvasHost.dispatchEvent("click", { clientX: cx, clientY: cy });
    expect(chart.getSelection()?.kind).toBe("feature");

    chart.dispose();
  });

  it("F-03: centerOnFeature for a subject feature matches exact subject feature identity rather than nested/same-span features", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const ds: SyntenyDataset = {
      schemaVersion,
      datasetId: "micro-nested-subject",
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
        { assemblyId: "aq", id: "Q1", label: "Q1", length: 50000 },
        { assemblyId: "as", id: "S1", label: "S1", length: 50000 },
      ],
      annotationSets: [
        { id: "annq", assemblyId: "aq", version: null },
        { id: "anns", assemblyId: "as", version: null },
      ],
      features: [
        {
          annotationSetId: "annq",
          id: "qf_inner",
          sequence: { assemblyId: "aq", sequenceId: "Q1" },
          start: 1000,
          end: 2000,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "annq",
          id: "qf_outer",
          sequence: { assemblyId: "aq", sequenceId: "Q1" },
          start: 30000,
          end: 32000,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "anns",
          id: "sf_outer",
          sequence: { assemblyId: "as", sequenceId: "S1" },
          start: 1000,
          end: 5000,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "anns",
          id: "sf_inner",
          sequence: { assemblyId: "as", sequenceId: "S1" },
          start: 2000,
          end: 3000,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "anns",
          id: "sf_unpaired",
          sequence: { assemblyId: "as", sequenceId: "S1" },
          start: 2000,
          end: 3000,
          kind: "gene",
          strand: "forward",
        },
      ],
      anchorPairs: [
        // Deliberately placed BEFORE p_outer in canonical order
        {
          id: "p_inner",
          query: { annotationSetId: "annq", featureId: "qf_inner" },
          subject: { annotationSetId: "anns", featureId: "sf_inner" },
        },
        {
          id: "p_outer",
          query: { annotationSetId: "annq", featureId: "qf_outer" },
          subject: { annotationSetId: "anns", featureId: "sf_outer" },
        },
      ],
      observations: [],
      blocks: [],
      memberships: [],
      sources: [
        {
          id: "src1",
          kind: "synthetic",
          label: "Nested Subject",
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

    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Micro Nested Subject",
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // Centering on sf_outer must frame qf_outer (midpoint 31000 -> [26000, 36000)), NOT nested sf_inner's partner qf_inner (~1500)
    const outerRes = await chart.centerOnFeature({
      annotationSetId: "anns",
      featureId: "sf_outer",
    });
    expect(outerRes.ok).toBe(true);
    const qRegAfterOuter = chart.getStatus().queryRegion!;
    expect(qRegAfterOuter.start).toBe(26000);
    expect(qRegAfterOuter.end).toBe(36000);

    // Centering on sf_unpaired (same span as sf_inner, but no anchor pair) must NOT jump queryRegion to qf_inner
    const unpairedRes = await chart.centerOnFeature({
      annotationSetId: "anns",
      featureId: "sf_unpaired",
    });
    expect(unpairedRes.ok).toBe(true);
    expect(chart.getStatus().queryRegion).toEqual(qRegAfterOuter);

    chart.dispose();
  });

  it("B1: invalid concurrent update does not supersede an in-flight valid update", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const raw = makeMicroTestDataset("r1");
    const mockWebgl = createMockWebGLAdapter<MicroGeometry, MicroRenderFrameState>(doc);

    const created = await createMicroChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: raw,
        label: "Micro Concurrent",
        queryRegion: DEFAULT_QUERY_REGION,
        width: 800,
        height: 320,
      },
      { createWebglAdapter: () => mockWebgl.adapter },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    let resolvePrepare!: () => void;
    mockWebgl.onPrepare = () =>
      new Promise<void>((resolve) => {
        resolvePrepare = resolve;
      });

    const validUpdatePromise = chart.update({ options: { glyph: "rect" } });
    // Invalid concurrent update must fail validation without bumping updateSeq
    const invalidRes = await chart.update({ options: { opacity: 5 } });
    expect(invalidRes.ok).toBe(false);
    if (!invalidRes.ok) {
      expect(invalidRes.diagnostics.some((d) => d.code === "invalid-option")).toBe(true);
    }

    resolvePrepare();
    const validRes = await validUpdatePromise;
    expect(validRes.ok).toBe(true);
    if (validRes.ok) {
      expect(validRes.value.glyph).toBe("rect");
    }
    expect(chart.getStatus().glyph).toBe("rect");

    chart.dispose();
  });

  it("B1: committed prepareCandidate handles are released on subsequent commit and on dispose", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const raw = makeMicroTestDataset("r1");
    const mockWebgl = createMockWebGLAdapter<MicroGeometry, MicroRenderFrameState>(doc);

    const releaseCounts: number[] = [];
    mockWebgl.onPrepare = async () => {
      const idx = releaseCounts.length;
      releaseCounts.push(0);
      return {
        release() {
          releaseCounts[idx] = (releaseCounts[idx] ?? 0) + 1;
        },
      };
    };

    const created = await createMicroChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: raw,
        label: "Micro Handles",
        queryRegion: DEFAULT_QUERY_REGION,
        width: 800,
        height: 320,
      },
      { createWebglAdapter: () => mockWebgl.adapter },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const u1 = await chart.update({ options: { glyph: "rect" } });
    expect(u1.ok).toBe(true);
    expect(releaseCounts).toEqual([0]);

    const u2 = await chart.update({ options: { scaleMode: "shared" } });
    expect(u2.ok).toBe(true);
    expect(releaseCounts).toEqual([1, 0]);

    chart.dispose();
    expect(releaseCounts).toEqual([1, 1]);
  });

  it("B1: disposal while backend.render() is awaiting inside update() emits no stale events and returns disposed-instance", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const raw = makeMicroTestDataset("r1");
    const mockWebgl = createMockWebGLAdapter<MicroGeometry, MicroRenderFrameState>(doc);

    const created = await createMicroChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: raw,
        label: "Micro Dispose During Render",
        queryRegion: DEFAULT_QUERY_REGION,
        width: 800,
        height: 320,
      },
      { createWebglAdapter: () => mockWebgl.adapter },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    let disposedDuringRender = false;
    const postDisposeEvents: string[] = [];
    const seenStates: string[] = [];
    chart.on("statuschange", (ev) => {
      seenStates.push(ev.status.state);
      if (disposedDuringRender) postDisposeEvents.push(`statuschange:${ev.status.state}`);
    });
    chart.on("selectionchange", () => {
      if (disposedDuringRender) postDisposeEvents.push("selectionchange");
    });
    chart.on("diagnostic", () => {
      if (disposedDuringRender) postDisposeEvents.push("diagnostic");
    });

    let resolveRender!: () => void;
    let renderStarted!: () => void;
    const renderStartedPromise = new Promise<void>((resolve) => {
      renderStarted = resolve;
    });
    mockWebgl.onBeforeRender = async () => {
      renderStarted();
      await new Promise<void>((resolve) => {
        resolveRender = resolve;
      });
    };

    const updatePromise = chart.update({ options: { glyph: "rect" } });
    await renderStartedPromise;

    disposedDuringRender = true;
    chart.dispose();
    resolveRender();

    const res = await updatePromise;
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.diagnostics[0]?.code).toBe("disposed-instance");
    }
    expect(postDisposeEvents).toEqual([]);
    expect(seenStates).not.toContain("disposed");
  });

  it("B4: pointercancel clears active drag state so subsequent pointermove does not pan and restores hover", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const raw = makeMicroTestDataset();
    const prepared = prepareDataset(raw);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: prepared.value,
      label: "Micro PointerCancel",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      zoomExtent: [1, 10],
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const baseGeom = layoutMicro(prepared.value, {
      width: 800,
      height: 320,
      queryRegion: DEFAULT_QUERY_REGION,
    });
    expect(baseGeom.ok).toBe(true);
    if (!baseGeom.ok || baseGeom.value.status !== "ready") return;
    const qf2 = baseGeom.value.queryFeatures.find((f) => f.featureId === "qf2")!;
    const plotLeft = baseGeom.value.queryTrack!.x;

    chart.setZoom({ scale: 3, translateX: -200 });
    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    const canvas = container.querySelector("canvas")!;
    canvas.setRect({ left: 0, top: 0, width: 800, height: 320 });

    // Start dragging and pan once
    canvasHost.dispatchEvent("pointerdown", { button: 0, clientX: 400, clientY: 160 });
    canvasHost.dispatchEvent("pointermove", { clientX: 430, clientY: 160 });
    const txAfterDrag = chart.getZoom().translateX;
    expect(txAfterDrag).not.toBe(-200);

    // OS/touch cancels pointer without pointerup
    canvasHost.dispatchEvent("pointercancel", { pointerId: 1 });

    // Subsequent pointermove over qf2 must NOT pan further and MUST restore hover tooltip
    const qf2ScreenX = plotLeft + (qf2.x + qf2.width / 2 - plotLeft) * 3 + txAfterDrag;
    const qf2ScreenY = qf2.y + qf2.height / 2;
    canvasHost.dispatchEvent("pointermove", { clientX: qf2ScreenX, clientY: qf2ScreenY });

    expect(chart.getZoom().translateX).toBe(txAfterDrag);
    const tooltip = container.querySelector('[data-role="hover-tooltip"]');
    expect(tooltip?.style.display).toBe("block");
    expect(tooltip?.textContent).toContain("qf2");

    chart.dispose();
  });

  it("B1: fences pending update() against concurrent centerOnFeature() and re-layouts on concurrent resize", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const mockWebgl = createMockWebGLAdapter<MicroGeometry, MicroRenderFrameState>(doc);

    let releasePrepare!: () => void;
    let prepareEntered!: () => void;
    const prepareEnteredPromise = new Promise<void>((resolve) => {
      prepareEntered = resolve;
    });
    mockWebgl.onPrepare = async () => {
      prepareEntered();
      await new Promise<void>((resolve) => {
        releasePrepare = resolve;
      });
    };

    const created = await createMicroChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: makeMicroTestDataset(),
        label: "Micro Concurrent",
        queryRegion: DEFAULT_QUERY_REGION,
        height: 320,
        backend: "auto",
      },
      { createWebglAdapter: () => mockWebgl.adapter },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // 1. Concurrent centerOnFeature() during pending update() supersedes the stale update
    const upd1Promise = chart.update({ options: { glyph: "rect" } });
    await prepareEnteredPromise;

    const focusRes = chart.centerOnFeature(
      { annotationSetId: "annq", featureId: "qf_far" },
      { windowSpan: 6000 },
    );
    expect(focusRes.ok).toBe(true);
    const focusedQueryRegion = focusRes.ok ? focusRes.value.queryRegion : null;

    releasePrepare();
    const upd1Res = await upd1Promise;
    expect(upd1Res.ok).toBe(false);
    if (!upd1Res.ok) {
      expect(upd1Res.diagnostics[0]?.code).toBe("superseded-update");
    }
    // Focus window & glyph must NOT have been overwritten by the superseded update
    const svgAfterFocus = chart.exportSvg();
    expect(svgAfterFocus.ok).toBe(true);
    if (svgAfterFocus.ok && focusedQueryRegion) {
      expect(svgAfterFocus.value.svg).toContain(
        `${focusedQueryRegion.start}–${focusedQueryRegion.end}`,
      );
      expect(svgAfterFocus.value.svg).toContain('data-focused="true"');
    }

    // 2. Concurrent resize during pending update() re-layouts against the live surface
    let releasePrepare2!: () => void;
    let prepareEntered2!: () => void;
    const prepareEnteredPromise2 = new Promise<void>((resolve) => {
      prepareEntered2 = resolve;
    });
    mockWebgl.onPrepare = async () => {
      prepareEntered2();
      await new Promise<void>((resolve) => {
        releasePrepare2 = resolve;
      });
    };

    const upd2Promise = chart.update({ options: { glyph: "rect" } });
    await prepareEnteredPromise2;

    container.setRect({ width: 960, height: 320 });
    expect(chart.resize().ok).toBe(true);

    releasePrepare2();
    const upd2Res = await upd2Promise;
    expect(upd2Res.ok).toBe(true);
    expect(chart.getStatus().width).toBe(960);
    expect(mockWebgl.renderedFrames[mockWebgl.renderedFrames.length - 1]?.geometry.width).toBe(960);

    chart.dispose();
  });

  it("B3: clears focusedFeature on dataset replacement even when (annotationSetId, featureId) collides", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const mockWebgl = createMockWebGLAdapter<MicroGeometry, MicroRenderFrameState>(doc);

    const ds1 = makeMicroTestDataset("r1");
    const created = await createMicroChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: ds1,
        label: "Micro Focus Leak",
        queryRegion: DEFAULT_QUERY_REGION,
        width: 800,
        height: 320,
        backend: "auto",
      },
      { createWebglAdapter: () => mockWebgl.adapter },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const focusRes = chart.centerOnFeature({ annotationSetId: "annq", featureId: "qf1" });
    expect(focusRes.ok).toBe(true);
    expect(
      mockWebgl.renderedFrames[mockWebgl.renderedFrames.length - 1]?.state.focusedFeature,
    ).toEqual({
      annotationSetId: "annq",
      featureId: "qf1",
    });

    // Replace with a distinct datasetId that reuses identical (annq, qf1) feature reference
    const ds2: SyntenyDataset = {
      ...makeMicroTestDataset("r1"),
      datasetId: "micro-browser-ds-replaced",
    };
    const upd = await chart.update({ dataset: ds2 });
    expect(upd.ok).toBe(true);
    expect(
      mockWebgl.renderedFrames[mockWebgl.renderedFrames.length - 1]?.state.focusedFeature,
    ).toBeNull();
    const svgRes = chart.exportSvg();
    expect(svgRes.ok).toBe(true);
    if (svgRes.ok) {
      expect(svgRes.value.svg).not.toContain('data-focused="true"');
    }

    chart.dispose();
  });

  it("S1: emits selectionchange -> statuschange -> diagnostic during update()", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: makeMicroTestDataset("r1"),
      label: "Micro Event Order",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    expect(chart.selectFeature({ annotationSetId: "annq", featureId: "qf1" }).ok).toBe(true);

    const order: string[] = [];
    chart.on("selectionchange", () => order.push("selectionchange"));
    chart.on("statuschange", () => order.push("statuschange"));
    chart.on("diagnostic", (d) => order.push(`diagnostic:${d.code}`));

    // Replace dataset (clears selection) and shrink width to trigger insufficient-size diagnostic
    const ds2: SyntenyDataset = {
      ...makeMicroTestDataset("r1"),
      datasetId: "micro-browser-ds-other",
    };
    const upd = await chart.update({ dataset: ds2, options: { width: 20 } });
    expect(upd.ok).toBe(true);
    expect(order).toEqual(["selectionchange", "statuschange", "diagnostic:insufficient-size"]);

    chart.dispose();
  });

  it("B3: centerOnFeature rejects a feature from a non-comparison annotation set on a subject sequence with role-mismatch", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const base = makeMicroTestDataset("r1");
    const ds: SyntenyDataset = {
      ...base,
      annotationSets: [
        ...base.annotationSets,
        { id: "anns_extra", assemblyId: "as", version: null },
      ],
      features: [
        ...base.features,
        {
          annotationSetId: "anns_extra",
          id: "sf_extra",
          sequence: { assemblyId: "as", sequenceId: "S1" },
          start: 2500,
          end: 4500,
          kind: "gene",
          strand: "forward",
          label: "ExtraNonComparisonSubject",
        },
      ],
    };

    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Micro Subject Role Check",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const rejected = chart.centerOnFeature({
      annotationSetId: "anns_extra",
      featureId: "sf_extra",
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.diagnostics[0]?.code).toBe("role-mismatch");
    }

    const accepted = chart.centerOnFeature({ annotationSetId: "anns", featureId: "sf1" });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.value.side).toBe("subject");
      expect(accepted.value.feature).toEqual({ annotationSetId: "anns", featureId: "sf1" });
    }

    chart.dispose();
  });

  it("B4: centerOnFeature reconciles stale selection, syncs DOM <select>, and avoids selecting excluded features", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: makeMicroTestDataset("r1"),
      label: "Micro Center Reconcile",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const selectEl = container.querySelector('[data-role="micro-item-list"]')!;
    const readOptionValues = (): string[] =>
      selectEl.children.map((opt) => (opt as unknown as { value?: string }).value ?? "");

    // (a) Feature selection cleared and DOM <select> updated when centering far away with select omitted
    expect(chart.selectFeature({ annotationSetId: "annq", featureId: "qf1" }).ok).toBe(true);
    expect(readOptionValues()).toContain("feature:annq\0qf1");

    const selEvents: Array<{ selection: unknown; reason: string }> = [];
    chart.on("selectionchange", (e) => {
      selEvents.push({ selection: e.selection, reason: e.reason });
    });

    const farRes = chart.centerOnFeature({ annotationSetId: "annq", featureId: "qf_far" });
    expect(farRes.ok).toBe(true);
    expect(chart.getSelection()).toBeNull();
    expect(selEvents[selEvents.length - 1]).toEqual({
      selection: null,
      reason: "feature-removed",
    });
    expect((selectEl as unknown as { value?: string }).value).toBe("");
    expect(readOptionValues()).toContain("feature:annq\0qf_far");
    expect(readOptionValues()).not.toContain("feature:annq\0qf1");

    // Pair selection cleared with pair-removed when centering back with select: false
    expect(chart.selectPair("p_far").ok).toBe(true);
    const backRes = chart.centerOnFeature(
      { annotationSetId: "annq", featureId: "qf1" },
      { select: false },
    );
    expect(backRes.ok).toBe(true);
    expect(chart.getSelection()).toBeNull();
    expect(selEvents[selEvents.length - 1]).toEqual({
      selection: null,
      reason: "pair-removed",
    });
    expect((selectEl as unknown as { value?: string }).value).toBe("");
    expect(readOptionValues()).toContain("feature:annq\0qf1");
    expect(readOptionValues()).not.toContain("pair:p_far");
    chart.dispose();

    // (b) select: true does NOT select a feature absent from rendered geometry (excluded by pairIds)
    const doc2 = new FakeDocument();
    const { container: c2 } = createFakeContainer(doc2, { width: 800, height: 320 });
    const filteredCreated = await createMicroChart(c2 as unknown as HTMLElement, {
      dataset: makeMicroTestDataset("r1"),
      label: "Micro Center Excluded Select",
      queryRegion: DEFAULT_QUERY_REGION,
      pairIds: ["p_fwd"],
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(filteredCreated.ok).toBe(true);
    if (!filteredCreated.ok) return;
    const filteredChart = filteredCreated.value;

    expect(filteredChart.selectPair("p_fwd").ok).toBe(true);
    const filteredSelEvents: Array<{ selection: unknown; reason: string }> = [];
    filteredChart.on("selectionchange", (e) => {
      filteredSelEvents.push({ selection: e.selection, reason: e.reason });
    });

    // Centering on sf_far routes through matched qf_far, but p_far is excluded by pairIds:["p_fwd"]
    // so subjectRegion derives null and sf_far is absent from rendered geometry
    const exclRes = filteredChart.centerOnFeature(
      { annotationSetId: "anns", featureId: "sf_far" },
      { select: true },
    );
    expect(exclRes.ok).toBe(true);
    expect(filteredChart.getSelection()).toBeNull();
    expect(filteredSelEvents).toEqual([{ selection: null, reason: "pair-removed" }]);
    const selectEl2 = c2.querySelector('[data-role="micro-item-list"]')!;
    expect((selectEl2 as unknown as { value?: string }).value).toBe("");

    // When target IS present in rendered geometry (qf_far), select: true selects it cleanly
    const presentRes = filteredChart.centerOnFeature(
      { annotationSetId: "annq", featureId: "qf_far" },
      { select: true },
    );
    expect(presentRes.ok).toBe(true);
    expect(filteredChart.getSelection()).toMatchObject({
      kind: "feature",
      feature: { annotationSetId: "annq", featureId: "qf_far" },
    });
    expect((selectEl2 as unknown as { value?: string }).value).toBe("feature:annq\0qf_far");

    filteredChart.dispose();
  });

  it("enters render-error on dual-backend failure while retaining accessible controls and clean dispose", async () => {
    const raw = makeMicroTestDataset("r1");

    // 1. Initial dual-backend failure -> render-error with activeBackend: null and usable controls
    const doc1 = new FakeDocument();
    const { container: c1 } = createFakeContainer(doc1, { width: 800, height: 320 });
    const initErrRes = await createMicroChartInternal(
      c1 as unknown as HTMLElement,
      {
        dataset: raw,
        label: "Render Error Micro Init",
        queryRegion: DEFAULT_QUERY_REGION,
        width: 800,
        height: 320,
        backend: "auto",
      },
      {
        createWebglAdapter: () =>
          createFailingAdapter<MicroGeometry, MicroRenderFrameState>(
            "pixi-webgl",
            "Mock WebGL unavailable",
          ),
        createCanvasAdapter: () =>
          createFailingAdapter<MicroGeometry, MicroRenderFrameState>(
            "canvas2d",
            "Mock Canvas 2D unavailable",
          ),
      },
    );
    expect(initErrRes.ok).toBe(true);
    if (!initErrRes.ok) return;
    expect(initErrRes.diagnostics.some((d) => d.code === "backend-init-failed")).toBe(true);
    expect(initErrRes.diagnostics.some((d) => d.code === "fallback-init-failed")).toBe(true);
    const errChart1 = initErrRes.value;
    expect(errChart1.getStatus().state).toBe("render-error");
    expect(errChart1.getStatus().activeBackend).toBeNull();
    expect(c1.querySelector('[data-role="error"]')?.style.display).not.toBe("none");

    // Accessible semantic controls remain functional in render-error
    const selectEl1 = c1.querySelector('[data-role="micro-item-list"]')!;
    (selectEl1 as unknown as { value: string }).value = "feature:annq\0qf1";
    selectEl1.dispatchEvent("change", {});
    expect(errChart1.getSelection()).toMatchObject({
      kind: "feature",
      feature: { annotationSetId: "annq", featureId: "qf1" },
    });
    expect(errChart1.selectPair("p_fwd").ok).toBe(true);
    expect(errChart1.getSelection()).toMatchObject({ kind: "pair", pairId: "p_fwd" });
    c1.querySelector('[data-role="clear-selection"]')!.dispatchEvent("click", {});
    expect(errChart1.getSelection()).toBeNull();

    errChart1.dispose();
    expect(errChart1.getStatus().state).toBe("disposed");

    // 2. Runtime WebGL context loss with Canvas 2D recovery failure -> emits statuschange + diagnostic
    const doc2 = new FakeDocument();
    const { container: c2 } = createFakeContainer(doc2, { width: 800, height: 320 });
    const mockGl = createMockWebGLAdapter<MicroGeometry, MicroRenderFrameState>(doc2);
    const runtimeRes = await createMicroChartInternal(
      c2 as unknown as HTMLElement,
      {
        dataset: raw,
        label: "Render Error Micro Runtime",
        queryRegion: DEFAULT_QUERY_REGION,
        width: 800,
        height: 320,
        backend: "auto",
      },
      {
        createWebglAdapter: () => mockGl.adapter,
        createCanvasAdapter: () =>
          createFailingAdapter<MicroGeometry, MicroRenderFrameState>(
            "canvas2d",
            "Mock Canvas 2D recovery failure",
          ),
      },
    );
    expect(runtimeRes.ok).toBe(true);
    if (!runtimeRes.ok) return;
    const errChart2 = runtimeRes.value;
    expect(errChart2.getStatus().state).toBe("ready");
    expect(errChart2.getStatus().activeBackend).toBe("pixi-webgl");

    const statusEvents: Array<{ state: string; activeBackend: string | null; reason: string }> = [];
    const diagCodes: string[] = [];
    errChart2.on("statuschange", (e) => {
      statusEvents.push({
        state: e.status.state,
        activeBackend: e.status.activeBackend,
        reason: e.reason,
      });
    });
    errChart2.on("diagnostic", (d) => diagCodes.push(d.code));

    mockGl.triggerLost("Simulated micro WebGL loss");
    await new Promise((r) => setTimeout(r, 20));

    expect(errChart2.getStatus().state).toBe("render-error");
    expect(errChart2.getStatus().activeBackend).toBeNull();
    expect(statusEvents).toContainEqual({
      state: "render-error",
      activeBackend: null,
      reason: "render-error",
    });
    expect(diagCodes).toContain("render-error");

    // Accessible semantic controls remain usable after runtime transition into render-error
    const selectEl2 = c2.querySelector('[data-role="micro-item-list"]')!;
    (selectEl2 as unknown as { value: string }).value = "pair:p_fwd";
    selectEl2.dispatchEvent("change", {});
    expect(errChart2.getSelection()).toMatchObject({ kind: "pair", pairId: "p_fwd" });
    expect(c2.querySelector('[data-role="selection-details"]')?.textContent).toContain("p_fwd");

    errChart2.dispose();
    expect(errChart2.getStatus().state).toBe("disposed");
  });

  it("renders DOM track title labels vertically clear of axis tick labels on both tracks", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 320 });
    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: makeMicroTestDataset(),
      label: "Micro Label Separation",
      queryRegion: DEFAULT_QUERY_REGION,
      width: 800,
      height: 320,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const queryTitle = container.querySelector('[data-track-label="query"]');
    const subjectTitle = container.querySelector('[data-track-label="subject"]');
    const queryTick = container.querySelector('[data-tick-side="query"]');
    const subjectTick = container.querySelector('[data-tick-side="subject"]');
    expect(queryTitle).not.toBeNull();
    expect(subjectTitle).not.toBeNull();
    expect(queryTick).not.toBeNull();
    expect(subjectTick).not.toBeNull();

    const px = (el: { style: Record<string, string> }) => Number.parseFloat(el.style.top ?? "NaN");
    // Query title (14px tall) clears query tick (12px tall) above it
    expect(px(queryTitle!) + 14).toBeLessThan(px(queryTick!));
    // Subject tick (12px tall) clears subject title (14px tall) below it
    expect(px(subjectTick!) + 12).toBeLessThan(px(subjectTitle!));

    created.value.dispose();
  });

  it("keeps arrow head shape constant in screen pixels and ribbons flush across 1x-10x zoom", () => {
    const prep = prepareDataset(makeMicroTestDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const geomRes = layoutMicro(prep.value, {
      width: 800,
      height: 320,
      queryRegion: DEFAULT_QUERY_REGION,
      glyph: "arrow",
    });
    expect(geomRes.ok).toBe(true);
    if (!geomRes.ok || geomRes.value.status !== "ready") return;
    const geom = geomRes.value;
    const { plotLeft } = microPlotFrame(geom);
    const lookup = createMicroFeatureLookup(geom);

    const fwdFeat = geom.queryFeatures.find(
      (f) => f.strand === "forward" && f.glyphKind === "arrow",
    )!;
    const revFeat = geom.queryFeatures.find(
      (f) => f.strand === "reverse" && f.glyphKind === "arrow",
    )!;
    expect(fwdFeat).toBeDefined();
    expect(revFeat).toBeDefined();

    const expectedHead = fwdFeat.height * 0.6;
    for (const scale of [1, 4, 10]) {
      const zoom = { scale, translateX: -120 };
      const fwdPts = transformMicroFeaturePoints(fwdFeat, plotLeft, zoom);
      expect(fwdPts).toHaveLength(5);
      // Forward arrow head stays constant (~9.6px), never stretches by 4x or 10x
      expect(fwdPts[2]!.x - fwdPts[1]!.x).toBeCloseTo(expectedHead, 6);

      const revPts = transformMicroFeaturePoints(revFeat, plotLeft, zoom);
      expect(revPts).toHaveLength(5);
      // Reverse arrow head stays constant (~9.6px)
      expect(revPts[0]!.x - revPts[4]!.x).toBeCloseTo(expectedHead, 6);

      // Connected ribbons stay flush to the zoomed arrow shaft endpoints
      for (const ribbon of geom.ribbons) {
        const qf = lookup.query.get(
          `${ribbon.queryFeature.annotationSetId}\0${ribbon.queryFeature.featureId}`,
        )!;
        const qPts = transformMicroFeaturePoints(qf, plotLeft, zoom);
        const { commands } = buildMicroRibbonScreenCommands(geom, ribbon, plotLeft, zoom, lookup);
        const m = commands[0]!;
        const c2 = commands[3]!;
        expect(m.type === "M" && m.x).toBeCloseTo(qPts[0]!.x, 6);
        expect(c2.type === "C" && c2.x).toBeCloseTo(qPts[1]!.x, 6);
      }
    }
  });
});
