import { beforeEach, describe, expect, it } from "vitest";
import type { DensityGeometry, SyntenyDataset } from "@axonflux/synvista-core";
import { createDensityChartInternal } from "../src/density-chart.js";
import { createDensityChart, type DensityBrushChangeEvent } from "../src/index.js";
import type { DensityRenderFrameState } from "../src/density-types.js";
import type {
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
} from "../src/renderer-types.js";
import {
  createFakeContainer,
  createFailingAdapter,
  FakeDocument,
  FakeElement,
  FakeResizeObserver,
  loadCompactDatasets,
} from "./helpers/fake-dom.js";

const compactDatasets = loadCompactDatasets();

function makeDensityDataset(opts?: {
  readonly featureCount?: number;
  readonly revision?: string;
}): SyntenyDataset {
  const base = structuredClone(compactDatasets["eligible-reverse-unequal"]!.unfiltered);
  const count = opts?.featureCount ?? 12;
  const qSeq = base.comparison.query.sequenceIds[0]!;
  const sSeq = base.comparison.subject.sequenceIds[0]!;
  const qAsm = base.comparison.query.assemblyId;
  const sAsm = base.comparison.subject.assemblyId;
  const qAnn = base.comparison.query.annotationSetId;
  const sAnn = base.comparison.subject.annotationSetId;

  const features: SyntenyDataset["features"] = [];
  const pairs: SyntenyDataset["anchorPairs"] = [];
  for (let i = 0; i < count; i++) {
    const start = i * 80;
    const end = start + 40;
    features.push({
      annotationSetId: qAnn,
      id: `qf_${i}`,
      sequence: { assemblyId: qAsm, sequenceId: qSeq },
      start,
      end,
      kind: "gene",
      strand: "forward",
    });
    features.push({
      annotationSetId: sAnn,
      id: `sf_${i}`,
      sequence: { assemblyId: sAsm, sequenceId: sSeq },
      start: start * 2,
      end: start * 2 + 60,
      kind: "gene",
      strand: "forward",
    });
    pairs.push({
      id: `pair_${i}`,
      query: { annotationSetId: qAnn, featureId: `qf_${i}` },
      subject: { annotationSetId: sAnn, featureId: `sf_${i}` },
    });
  }

  return {
    ...base,
    revision: opts?.revision ?? "rev-density-1",
    sequences: [
      { assemblyId: qAsm, id: qSeq, label: "Query 1", length: 1000 },
      { assemblyId: sAsm, id: sSeq, label: "Subject 1", length: 2000 },
    ],
    comparison: {
      query: { assemblyId: qAsm, annotationSetId: qAnn, sequenceIds: [qSeq] },
      subject: { assemblyId: sAsm, annotationSetId: sAnn, sequenceIds: [sSeq] },
    },
    features,
    anchorPairs: pairs,
    observations: [],
    blocks: [],
    memberships: [],
    sourceMappings: [],
  };
}

function createMockDensityWebGLAdapter(opts?: { readonly failInit?: boolean }): {
  readonly adapter: RendererAdapter<DensityGeometry, DensityRenderFrameState>;
  readonly renderCalls: Array<{
    readonly geometry: DensityGeometry;
    readonly state: DensityRenderFrameState;
  }>;
  readonly triggerContextLost: (reason?: string) => void;
} {
  let canvas: FakeElement | null = null;
  let callbacks: RendererCallbacks | null = null;
  const renderCalls: Array<{
    readonly geometry: DensityGeometry;
    readonly state: DensityRenderFrameState;
  }> = [];

  const adapter: RendererAdapter<DensityGeometry, DensityRenderFrameState> = {
    backendId: "pixi-webgl",
    async init(host, size, _dpr, cbs): Promise<RendererInitResult> {
      callbacks = cbs;
      if (opts?.failInit) {
        return { supported: false, activeBackend: null, reason: "Mock WebGL init failed" };
      }
      const doc = (host as unknown as FakeElement).ownerDocument;
      canvas = doc.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      canvas.setRect({ left: 0, top: 0, width: size.width, height: size.height });
      (host as unknown as FakeElement).appendChild(canvas);
      return { supported: true, activeBackend: "pixi-webgl", reason: null };
    },
    async render(geometry, state): Promise<void> {
      renderCalls.push({ geometry, state });
    },
    resize(width, height): void {
      if (canvas) {
        canvas.width = width;
        canvas.height = height;
        canvas.setRect({ left: 0, top: 0, width, height });
      }
    },
    getCanvas(): HTMLCanvasElement | null {
      return canvas as unknown as HTMLCanvasElement | null;
    },
    dispose(): void {
      canvas?.remove();
      canvas = null;
    },
  };

  return {
    adapter,
    renderCalls,
    triggerContextLost: (reason = "WEBGL_lose_context") => {
      callbacks?.onContextLost(reason);
    },
  };
}

describe("createDensityChart lifecycle, brush, recovery, and export", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("validates container/options without touching DOM and renders heatmap, bars, <100, and 0-feature intervals", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 140 });
    const ds = makeDensityDataset({ featureCount: 12 });

    const badContainer = await createDensityChart(null as unknown as HTMLElement, {
      dataset: ds,
      label: "Density",
      backend: "canvas",
    });
    expect(badContainer.ok).toBe(false);
    if (!badContainer.ok) expect(badContainer.diagnostics[0]?.code).toBe("invalid-container");

    const badColor = await createDensityChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Density",
      backend: "canvas",
      colors: { brushFill: "not-a-hex" },
    });
    expect(badColor.ok).toBe(false);
    if (!badColor.ok) expect(badColor.diagnostics[0]?.code).toBe("invalid-style");
    expect(container.children).toHaveLength(0);

    // 0-feature dataset in bars mode still renders cleanly
    const zeroDs = makeDensityDataset({ featureCount: 0, revision: "rev-zero" });
    const res = await createDensityChart(container as unknown as HTMLElement, {
      dataset: zeroDs,
      label: "Empty Density",
      width: 600,
      height: 140,
      displayMode: "bars",
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.getStatus().state).toBe("ready");
    expect(res.value.getStatus().binCount).toBe(5);
    expect(res.value.getStatus().totalCount).toBe(0);

    // Atomic update to 12-feature heatmap + anchor-count
    const upd = await res.value.update({
      dataset: ds,
      options: { displayMode: "heatmap", metric: "anchor-count" },
    });
    expect(upd.ok).toBe(true);
    expect(res.value.getStatus().totalCount).toBe(12);
    expect(res.value.getStatus().displayMode).toBe("heatmap");
    expect(res.value.getStatus().metric).toBe("anchor-count");

    // Invalid update preserves committed state
    const badUpd = await res.value.update({
      options: { colors: { barFill: "bad" } },
    });
    expect(badUpd.ok).toBe(false);
    expect(res.value.getStatus().totalCount).toBe(12);

    // Idempotent dispose
    expect(res.value.dispose().ok).toBe(true);
    expect(res.value.dispose().ok).toBe(true);
    expect(res.value.getStatus().state).toBe("disposed");
    expect(container.children).toHaveLength(0);
  });

  it("supports setBrushWindow (including silent), getBrushWindow, clearBrush, and keyboard nudge/resize/clear", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 140 });
    const ds = makeDensityDataset({ featureCount: 12 });
    const res = await createDensityChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Brush Density",
      width: 600,
      height: 140,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const events: DensityBrushChangeEvent[] = [];
    chart.on("brushchange", (ev) => events.push(ev));

    // Programmatic set emits brushchange
    const setRes = chart.setBrushWindow({ start: 100, end: 300 });
    expect(setRes.ok).toBe(true);
    expect(chart.getBrushWindow()).toMatchObject({ start: 100, end: 300, side: "query" });
    expect(events).toHaveLength(1);
    expect(events[0]?.reason).toBe("api");

    // Silent set updates brush without emitting brushchange
    const silentRes = chart.setBrushWindow({ start: 200, end: 450 }, { silent: true });
    expect(silentRes.ok).toBe(true);
    expect(chart.getBrushWindow()).toMatchObject({ start: 200, end: 450 });
    expect(events).toHaveLength(1);

    // Invalid brush range rejected without mutating brush
    const badBrush = chart.setBrushWindow({ start: 500, end: 200 });
    expect(badBrush.ok).toBe(false);
    expect(chart.getBrushWindow()).toMatchObject({ start: 200, end: 450 });

    // Keyboard nudge right & Shift+ArrowRight resize & Escape clear
    const brushControl = container.querySelector('[data-role="brush-control"]');
    expect(brushControl).not.toBeNull();
    brushControl!.dispatchEvent("keydown", { key: "ArrowRight", preventDefault() {} });
    const afterNudge = chart.getBrushWindow()!;
    expect(afterNudge.start).toBeGreaterThan(200);
    expect(afterNudge.end - afterNudge.start).toBe(250);
    expect(events[events.length - 1]?.reason).toBe("keyboard");

    brushControl!.dispatchEvent("keydown", {
      key: "ArrowRight",
      shiftKey: true,
      preventDefault() {},
    });
    const afterResize = chart.getBrushWindow()!;
    expect(afterResize.start).toBe(afterNudge.start);
    expect(afterResize.end).toBeGreaterThan(afterNudge.end);

    brushControl!.dispatchEvent("keydown", { key: "Escape", preventDefault() {} });
    expect(chart.getBrushWindow()).toBeNull();

    // Set again then clearBrush() via API
    chart.setBrushWindow({ start: 50, end: 250 });
    const clearRes = chart.clearBrush();
    expect(clearRes.ok).toBe(true);
    expect(chart.getBrushWindow()).toBeNull();

    chart.dispose();
  });

  it("latches fallback on WebGL init failure, preserves brush across context-loss recovery & zero-size suspend/resume", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 140 });
    const ds = makeDensityDataset({ featureCount: 12 });

    // 1. WebGL init failure latches Canvas 2D fallback
    const failWebgl = createMockDensityWebGLAdapter({ failInit: true });
    const fallbackRes = await createDensityChartInternal(
      container as unknown as HTMLElement,
      { dataset: ds, label: "Fallback", width: 600, height: 140, backend: "auto" },
      { createWebglAdapter: () => failWebgl.adapter },
    );
    expect(fallbackRes.ok).toBe(true);
    if (!fallbackRes.ok) return;
    expect(fallbackRes.value.getStatus().activeBackend).toBe("canvas2d");
    fallbackRes.value.dispose();

    // 2. Context loss recovery preserves active brush window
    const liveWebgl = createMockDensityWebGLAdapter();
    const recRes = await createDensityChartInternal(
      container as unknown as HTMLElement,
      { dataset: ds, label: "Recovery", height: 140, backend: "auto" },
      { createWebglAdapter: () => liveWebgl.adapter },
    );
    expect(recRes.ok).toBe(true);
    if (!recRes.ok) return;
    const chart = recRes.value;
    expect(chart.getStatus().activeBackend).toBe("pixi-webgl");

    chart.setBrushWindow({ start: 120, end: 420 }, { silent: true });
    liveWebgl.triggerContextLost("simulated-loss");
    await new Promise((r) => setTimeout(r, 20));
    expect(chart.getStatus().activeBackend).toBe("canvas2d");
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getBrushWindow()).toMatchObject({ start: 120, end: 420 });

    // 3. Zero-size suspend & resume preserves brush and fails export gracefully while suspended
    container.setRect({ width: 0, height: 140 });
    chart.resize();
    expect(chart.getStatus().state).toBe("suspended");
    expect(chart.getBrushWindow()).toMatchObject({ start: 120, end: 420 });

    const susSvg = chart.exportSvg();
    expect(susSvg.ok).toBe(false);
    if (!susSvg.ok) expect(susSvg.diagnostics[0]?.code).toBe("insufficient-size");
    const susPng = await chart.exportPng();
    expect(susPng.ok).toBe(false);

    container.setRect({ width: 600, height: 140 });
    chart.resize();
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getBrushWindow()).toMatchObject({ start: 120, end: 420 });

    // Export SVG reflects active brush window
    const svgRes = chart.exportSvg();
    expect(svgRes.ok).toBe(true);
    if (svgRes.ok) {
      expect(svgRes.value.svg).toContain('data-layer="brush"');
      expect(svgRes.value.svg).toContain('data-start="120"');
      expect(svgRes.value.svg).toContain('data-end="420"');
    }

    // Disposed chart returns disposed-instance diagnostic without throwing
    chart.dispose();
    const dispSvg = chart.exportSvg();
    expect(dispSvg.ok).toBe(false);
    if (!dispSvg.ok) expect(dispSvg.diagnostics[0]?.code).toBe("disposed-instance");
    const dispPng = await chart.exportPng();
    expect(dispPng.ok).toBe(false);
    if (!dispPng.ok) expect(dispPng.diagnostics[0]?.code).toBe("disposed-instance");
  });

  it("supports pointer drag create/move/resize, snapToBins, hover tooltip, revision registry, and reentrancy guard", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 140 });
    const ds = makeDensityDataset({ featureCount: 12 });
    const res = await createDensityChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Interactive Density",
      width: 600,
      height: 140,
      backend: "canvas",
      binning: { mode: "fixed-count", count: 5 },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    const canvas = container.querySelector("canvas")!;
    canvas.setRect({ left: 0, top: 0, width: 600, height: 140 });
    canvasHost.setRect({ left: 0, top: 0, width: 600, height: 140 });

    const events: DensityBrushChangeEvent[] = [];
    chart.on("brushchange", (ev) => {
      events.push(ev);
      // Re-entrant mutation inside listener must fail cleanly
      const reent = chart.clearBrush();
      expect(reent.ok).toBe(false);
      if (!reent.ok) expect(reent.diagnostics[0]?.code).toBe("reentrant-mutation");
    });

    // Pointer hover inside plotArea shows tooltip with bin interval & count
    canvasHost.dispatchEvent("pointermove", { clientX: 100, clientY: 50 });
    const tooltip = container.querySelector('[data-role="hover-tooltip"]')!;
    expect(tooltip.style.display).toBe("block");
    expect(tooltip.textContent).toContain("Interval:");
    expect(tooltip.textContent).toContain("Features:");

    canvasHost.dispatchEvent("pointerleave", {});
    expect(tooltip.style.display).toBe("none");

    // Pointer drag create brush (plotArea x: 16..584, width 568 for domain [0, 1000))
    canvasHost.dispatchEvent("pointerdown", { button: 0, clientX: 100, clientY: 50, pointerId: 1 });
    canvasHost.dispatchEvent("pointermove", { clientX: 300, clientY: 50, pointerId: 1 });
    canvasHost.dispatchEvent("pointerup", { clientX: 300, clientY: 50, pointerId: 1 });
    const created = chart.getBrushWindow()!;
    expect(created).not.toBeNull();
    expect(created.start).toBeGreaterThan(100);
    expect(created.end).toBeLessThan(600);
    expect(events[events.length - 1]?.reason).toBe("pointer");

    // Pointer drag move preserves exact bp width
    const widthBeforeMove = created.end - created.start;
    const midX = 16 + ((created.start + created.end) / 2 / 1000) * 568;
    canvasHost.dispatchEvent("pointerdown", {
      button: 0,
      clientX: midX,
      clientY: 50,
      pointerId: 2,
    });
    canvasHost.dispatchEvent("pointermove", { clientX: midX + 56.8, clientY: 50, pointerId: 2 });
    canvasHost.dispatchEvent("pointerup", { clientX: midX + 56.8, clientY: 50, pointerId: 2 });
    const moved = chart.getBrushWindow()!;
    expect(moved.end - moved.start).toBe(widthBeforeMove);
    expect(moved.start).toBeGreaterThan(created.start);

    // Enable snapToBins and drag-resize right edge -> snaps to 200-bp bin boundary
    await chart.update({ options: { snapToBins: true } });
    const rightHandleX = 16 + (moved.end / 1000) * 568;
    canvasHost.dispatchEvent("pointerdown", {
      button: 0,
      clientX: rightHandleX,
      clientY: 50,
      pointerId: 3,
    });
    canvasHost.dispatchEvent("pointermove", {
      clientX: rightHandleX + 60,
      clientY: 50,
      pointerId: 3,
    });
    canvasHost.dispatchEvent("pointerup", {
      clientX: rightHandleX + 60,
      clientY: 50,
      pointerId: 3,
    });
    const snapped = chart.getBrushWindow()!;
    expect(snapped.start % 200).toBe(0);
    expect(snapped.end % 200).toBe(0);

    // Revision fingerprint mismatch rejected atomically
    const tamperedSameRev = makeDensityDataset({ featureCount: 5, revision: ds.revision });
    const mismatchRes = await chart.update({ dataset: tamperedSameRev });
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.diagnostics.some((d) => d.code === "revision-fingerprint-mismatch")).toBe(
        true,
      );
    }

    // Switching side clears brush with reason "region-changed"
    const sideRes = await chart.update({ options: { side: "subject" } });
    expect(sideRes.ok).toBe(true);
    expect(chart.getBrushWindow()).toBeNull();
    expect(events[events.length - 1]?.reason).toBe("region-changed");

    chart.dispose();
  });

  it("B1: re-layouts against live surface when container resizes during await prepareCandidate()", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 140 });
    const mock = createMockDensityWebGLAdapter();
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

    const res = await createDensityChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: makeDensityDataset(),
        label: "Concurrent Density",
        height: 140,
        backend: "auto",
      },
      { createWebglAdapter: () => mock.adapter },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const updatePromise = chart.update({ options: { displayMode: "bars" } });
    await prepareEnteredPromise;

    // Resize container to a wider size while prepareCandidate is pending
    container.setRect({ width: 840, height: 140 });
    expect(chart.resize().ok).toBe(true);

    releasePrepare();
    const updRes = await updatePromise;
    expect(updRes.ok).toBe(true);
    expect(chart.getStatus().width).toBe(840);
    expect(mock.renderCalls[mock.renderCalls.length - 1]?.geometry.width).toBe(840);

    // Also test resize to zero-size during prepareCandidate -> commits suspended geometry
    let releasePrepare2!: () => void;
    let prepareEntered2!: () => void;
    const prepareEnteredPromise2 = new Promise<void>((resolve) => {
      prepareEntered2 = resolve;
    });
    mock.adapter.prepare = async () => {
      prepareEntered2();
      await new Promise<void>((resolve) => {
        releasePrepare2 = resolve;
      });
    };

    const updatePromise2 = chart.update({ options: { displayMode: "heatmap" } });
    await prepareEnteredPromise2;
    container.setRect({ width: 0, height: 140 });
    expect(chart.resize().ok).toBe(true);
    releasePrepare2();

    const updRes2 = await updatePromise2;
    expect(updRes2.ok).toBe(true);
    expect(chart.getStatus().state).toBe("suspended");
    expect(chart.getStatus().width).toBe(0);

    chart.dispose();
  });

  it("S1: emits brushchange -> statuschange -> diagnostic during update()", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 140 });
    const res = await createDensityChart(container as unknown as HTMLElement, {
      dataset: makeDensityDataset(),
      label: "Order Density",
      width: 600,
      height: 140,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    expect(chart.setBrushWindow({ start: 100, end: 400 }).ok).toBe(true);

    const order: string[] = [];
    chart.on("brushchange", () => order.push("brushchange"));
    chart.on("statuschange", () => order.push("statuschange"));
    chart.on("diagnostic", (d) => order.push(`diagnostic:${d.code}`));

    // Switch side (clears brush) and shrink width to trigger insufficient-size warning
    const upd = await chart.update({ options: { side: "subject", width: 20 } });
    expect(upd.ok).toBe(true);
    expect(order).toEqual(["brushchange", "statuschange", "diagnostic:insufficient-size"]);

    chart.dispose();
  });

  it("enters render-error on dual-backend failure while retaining accessible brush controls and clean dispose", async () => {
    const ds = makeDensityDataset({ featureCount: 12 });

    // 1. Initial boot dual-backend failure -> render-error with activeBackend: null and usable controls
    const doc1 = new FakeDocument();
    const { container: c1 } = createFakeContainer(doc1, { width: 600, height: 140 });
    const initErrRes = await createDensityChartInternal(
      c1 as unknown as HTMLElement,
      { dataset: ds, label: "Render Error Density Init", width: 600, height: 140, backend: "auto" },
      {
        createWebglAdapter: () =>
          createFailingAdapter<DensityGeometry, DensityRenderFrameState>(
            "pixi-webgl",
            "Mock WebGL unavailable",
          ),
        createCanvasAdapter: () =>
          createFailingAdapter<DensityGeometry, DensityRenderFrameState>(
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

    // Accessible brush controls remain functional in render-error
    expect(errChart1.setBrushWindow({ start: 100, end: 400 }).ok).toBe(true);
    expect(errChart1.getBrushWindow()).toMatchObject({ start: 100, end: 400 });
    const brushControl1 = c1.querySelector('[data-role="brush-control"]');
    expect(brushControl1).not.toBeNull();
    brushControl1!.dispatchEvent("keydown", { key: "ArrowRight", preventDefault() {} });
    expect(errChart1.getBrushWindow()!.start).toBeGreaterThan(100);
    brushControl1!.dispatchEvent("keydown", { key: "Escape", preventDefault() {} });
    expect(errChart1.getBrushWindow()).toBeNull();

    errChart1.dispose();
    expect(errChart1.getStatus().state).toBe("disposed");

    // 2. Runtime WebGL context loss with Canvas 2D recovery failure -> emits statuschange + diagnostic
    const doc2 = new FakeDocument();
    const { container: c2 } = createFakeContainer(doc2, { width: 600, height: 140 });
    const mockGl = createMockDensityWebGLAdapter();
    const runtimeRes = await createDensityChartInternal(
      c2 as unknown as HTMLElement,
      {
        dataset: ds,
        label: "Render Error Density Runtime",
        width: 600,
        height: 140,
        backend: "auto",
      },
      {
        createWebglAdapter: () => mockGl.adapter,
        createCanvasAdapter: () =>
          createFailingAdapter<DensityGeometry, DensityRenderFrameState>(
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

    mockGl.triggerContextLost("Simulated WebGL loss");
    await new Promise((r) => setTimeout(r, 20));

    expect(errChart2.getStatus().state).toBe("render-error");
    expect(errChart2.getStatus().activeBackend).toBeNull();
    expect(statusEvents).toContainEqual({
      state: "render-error",
      activeBackend: null,
      reason: "render-error",
    });
    expect(diagCodes).toContain("render-error");

    // Semantic brush controls remain usable after runtime transition into render-error
    const brushEvents: Array<{ start: number | null; reason: string }> = [];
    errChart2.on("brushchange", (e) => {
      brushEvents.push({ start: e.window?.start ?? null, reason: e.reason });
    });
    expect(errChart2.setBrushWindow({ start: 200, end: 500 }).ok).toBe(true);
    const brushControl2 = c2.querySelector('[data-role="brush-control"]');
    expect(brushControl2).not.toBeNull();
    brushControl2!.dispatchEvent("keydown", { key: "ArrowRight", preventDefault() {} });
    expect(errChart2.getBrushWindow()!.start).toBeGreaterThan(200);
    expect(brushEvents.some((e) => e.reason === "keyboard")).toBe(true);

    errChart2.dispose();
    expect(errChart2.getStatus().state).toBe("disposed");
  });
});
