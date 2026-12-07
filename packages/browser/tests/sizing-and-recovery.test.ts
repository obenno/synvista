import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { prepareDataset, type ParallelGeometry, type SyntenyDataset } from "@synvista/core";
import { createParallelChartInternal } from "../src/chart.js";
import {
  createParallelChart,
  type SelectionChangeEvent,
  type StatusChangeEvent,
} from "../src/index.js";
import { pickRibbon } from "../src/geometry-math.js";
import type {
  RenderFrameState,
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
} from "../src/renderer-types.js";
import {
  createFakeContainer,
  FakeDocument,
  FakeElement,
  FakeResizeObserver,
} from "./helpers/fake-dom.js";

const compactDatasets = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixtures/canonical/compact/datasets.json"), "utf8"),
) as Record<string, { unfiltered: SyntenyDataset; referenceFiltered: SyntenyDataset }>;

interface MockWebGLTracker {
  readonly adapter: RendererAdapter;
  readonly renderedStates: RenderFrameState[];
  readonly resizedCalls: Array<{ width: number; height: number; dpr: number }>;
  disposed: boolean;
  triggerLost(reason?: string): void;
}

function createMockWebGLAdapter(doc: FakeDocument): MockWebGLTracker {
  let canvas: FakeElement | null = null;
  let callbacks: RendererCallbacks | null = null;
  let lastGeom: ParallelGeometry | null = null;
  let lastStyleTol = 2;
  const renderedStates: RenderFrameState[] = [];
  const resizedCalls: Array<{ width: number; height: number; dpr: number }> = [];

  const tracker: MockWebGLTracker = {
    renderedStates,
    resizedCalls,
    disposed: false,
    triggerLost(reason = "Simulated WebGL context lost") {
      callbacks?.onContextLost(reason);
    },
    adapter: {
      backendId: "pixi-webgl",
      async init(host, size, dpr, cbs): Promise<RendererInitResult> {
        callbacks = cbs;
        canvas = doc.createElement("canvas");
        canvas.width = Math.max(1, Math.round(size.width * dpr));
        canvas.height = Math.max(1, Math.round(size.height * dpr));
        canvas.setRect({ left: 0, top: 0, width: size.width, height: size.height });
        (host as unknown as FakeElement).replaceChildren(canvas);
        return { supported: true, activeBackend: "pixi-webgl", reason: null };
      },
      async render(geometry, state): Promise<void> {
        lastGeom = geometry;
        lastStyleTol = state.style.hitTolerance;
        renderedStates.push(state);
      },
      resize(width, height, dpr): void {
        resizedCalls.push({ width, height, dpr });
        if (canvas) {
          canvas.width = width > 0 ? Math.max(1, Math.round(width * dpr)) : 0;
          canvas.height = height > 0 ? Math.max(1, Math.round(height * dpr)) : 0;
          canvas.setRect({ width, height });
        }
      },
      async pick(cssX, cssY): Promise<string | null> {
        if (!lastGeom || lastGeom.status !== "ready") return null;
        return pickRibbon(lastGeom.ribbons, cssX, cssY, lastStyleTol);
      },
      getCanvas(): HTMLCanvasElement | null {
        return tracker.disposed ? null : (canvas as unknown as HTMLCanvasElement);
      },
      getResourceCounts() {
        return {
          canvases: tracker.disposed || !canvas ? 0 : 1,
          listeners: tracker.disposed ? 0 : 1,
          gpuBuffers: tracker.disposed ? 0 : 3,
          disposed: tracker.disposed,
        };
      },
      dispose(): void {
        tracker.disposed = true;
        if (canvas) {
          canvas.remove();
          canvas = null;
        }
      },
    },
  };
  return tracker;
}

describe("sizing, DPR, zero-size suspend/resume, and ResizeObserver", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("suspends on zero-size via ResizeObserver and resumes without changing revision or selection", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const raw = compactDatasets["scope-mapping"]!.unfiltered;

    const res = await createParallelChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Resize Chart",
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const block0 = raw.blocks[0]!.id;
    expect(chart.selectBlock(block0).ok).toBe(true);

    const selEvents: SelectionChangeEvent[] = [];
    const statusEvents: StatusChangeEvent[] = [];
    chart.on("selectionchange", (e) => selEvents.push(e));
    chart.on("statuschange", (e) => statusEvents.push(e));

    expect(FakeResizeObserver.instances).toHaveLength(1);
    const observer = FakeResizeObserver.instances[0]!;

    // Shrink container to 0 width -> suspended (insufficient-size)
    container.setRect({ width: 0, height: 400 });
    observer.triggerFor(container);

    const suspendedStatus = chart.getStatus();
    expect(suspendedStatus.state).toBe("suspended");
    expect(suspendedStatus.revision).toBe(raw.revision);
    expect(suspendedStatus.eligibleBlockCount).toBe(raw.blocks.length);
    expect(suspendedStatus.diagnostics.some((d) => d.code === "insufficient-size")).toBe(true);
    const statusEl = container.querySelector('[data-role="status"]')!;
    expect(statusEl.textContent).toContain("[insufficient-size]");
    expect(chart.getSelection()?.blockId).toBe(block0);
    expect(selEvents).toHaveLength(0);
    expect(statusEvents[statusEvents.length - 1]?.status.state).toBe("suspended");

    // Restore adequate width -> resumes ready with same revision, preserved selection, and cleared insufficient-size diagnostic
    container.setRect({ width: 640, height: 400 });
    observer.triggerFor(container);

    const resumedStatus = chart.getStatus();
    expect(resumedStatus.state).toBe("ready");
    expect(resumedStatus.width).toBe(640);
    expect(resumedStatus.revision).toBe(raw.revision);
    expect(resumedStatus.diagnostics.some((d) => d.code === "insufficient-size")).toBe(false);
    expect(statusEl.textContent).not.toContain("[insufficient-size]");
    expect(chart.getSelection()?.blockId).toBe(block0);
    expect(selEvents).toHaveLength(0);

    // DPR change reallocates backing store without selectionchange
    doc.defaultView.setDevicePixelRatio(2);
    expect(chart.getStatus().dpr).toBe(2);
    const canvas = container.querySelector("canvas");
    expect(canvas).not.toBeNull();
    expect(canvas!.width).toBe(Math.round(640 * 2));
    expect(canvas!.height).toBe(Math.round(400 * 2));
    expect(selEvents).toHaveLength(0);

    // Dispose disconnects ResizeObserver and removes DPR listener
    chart.dispose();
    expect(observer.disconnected).toBe(true);
    for (const mql of doc.defaultView.mediaQueries) {
      expect(mql.listenerCount).toBe(0);
    }
  });

  it("suspends detached containers at creation and resumes once connected and resized", async () => {
    const doc = new FakeDocument();
    const detached = doc.createElement("div");
    detached.setRect({ width: 800, height: 400 });
    detached.setConnected(false);

    const raw = compactDatasets["scores-overlap"]!.unfiltered;
    const res = await createParallelChart(detached as unknown as HTMLElement, {
      dataset: raw,
      label: "Detached Chart",
      backend: "canvas",
      autoSize: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    // autoSize: false -> no ResizeObserver attached
    expect(FakeResizeObserver.instances).toHaveLength(0);
    expect(chart.getStatus().state).toBe("suspended");
    expect(chart.getStatus().eligibleBlockCount).toBe(raw.blocks.length);

    // Can still select via semantic controls / API while suspended
    const block0 = raw.blocks[0]!.id;
    expect(chart.selectBlock(block0).ok).toBe(true);
    expect(chart.getSelection()?.blockId).toBe(block0);

    // Connect container and call resize() -> transitions to ready preserving selection
    detached.setConnected(true);
    doc.body.appendChild(detached);
    const resizeRes = chart.resize();
    expect(resizeRes.ok).toBe(true);
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getStatus().width).toBe(800);
    expect(chart.getStatus().diagnostics.some((d) => d.code === "insufficient-size")).toBe(false);
    expect(detached.querySelector('[data-role="status"]')!.textContent).not.toContain(
      "[insufficient-size]",
    );
    expect(chart.getSelection()?.blockId).toBe(block0);

    // Suspend via update(width: 0) then resume via update(width: 640) clears transient insufficient-size
    const suspendUpd = await chart.update({ options: { width: 0 } });
    expect(suspendUpd.ok).toBe(true);
    expect(chart.getStatus().state).toBe("suspended");
    expect(chart.getStatus().diagnostics.some((d) => d.code === "insufficient-size")).toBe(true);

    const resumeUpd = await chart.update({ options: { width: 640 } });
    expect(resumeUpd.ok).toBe(true);
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getStatus().diagnostics.some((d) => d.code === "insufficient-size")).toBe(false);
    expect(detached.querySelector('[data-role="status"]')!.textContent).not.toContain(
      "[insufficient-size]",
    );

    chart.dispose();
  });

  it("maps pointer clicks through CSS-scaled canvas bounding rect and clears selection on background click", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const raw = compactDatasets["eligible-reverse-unequal"]!.unfiltered;
    const blockId = raw.blocks[0]!.id;

    const res = await createParallelChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Pointer Chart",
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const selEvents: SelectionChangeEvent[] = [];
    chart.on("selectionchange", (e) => selEvents.push(e));

    // Simulate a CSS-transformed canvas scaled 0.5x and shifted (+100, +50)
    const canvas = container.querySelector("canvas")!;
    canvas.setRect({ left: 100, top: 50, width: 400, height: 200 });

    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    // In CSS space (800x400), top track ends at y=44 and query span starts at x=16; midpoint around (200, 60)
    // Mapped through 0.5x scale + (100, 50) offset -> clientX = 100 + 200*0.5 = 200, clientY = 50 + 60*0.5 = 80
    canvasHost.dispatchEvent("click", { clientX: 200, clientY: 80 });
    await new Promise((r) => setTimeout(r, 10));

    expect(chart.getSelection()?.blockId).toBe(blockId);
    expect(selEvents).toHaveLength(1);
    expect(selEvents[0]!.reason).toBe("pointer");

    // Click empty background (near far right corner outside ribbon) -> clears selection with reason "pointer"
    canvasHost.dispatchEvent("click", { clientX: 100 + 795 * 0.5, clientY: 50 + 10 * 0.5 });
    await new Promise((r) => setTimeout(r, 10));

    expect(chart.getSelection()).toBeNull();
    expect(selEvents).toHaveLength(2);
    expect(selEvents[1]!.blockId).toBeNull();
    expect(selEvents[1]!.reason).toBe("pointer");

    chart.dispose();
  });
});

describe("backend fallback, proactive webglcontextlost recovery, and secondary failure", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("falls back from failed WebGL init to Canvas 2D without losing valid state", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const prep = prepareDataset(compactDatasets["eligible-reverse-unequal"]!.unfiltered);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const res = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: prep.value, label: "Fallback Chart", backend: "auto" },
      { failWebglInit: "Injected WebGL unavailable" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const chart = res.value;
    const status = chart.getStatus();
    expect(status.state).toBe("ready");
    expect(status.requestedBackend).toBe("auto");
    expect(status.activeBackend).toBe("canvas2d");
    expect(status.diagnostics.some((d) => d.code === "backend-init-failed")).toBe(true);

    chart.dispose();
  });

  it("recovers proactively from WebGL context loss to Canvas 2D, preserves selection made during recovery, fences stale picks, and stays on Canvas", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const raw = compactDatasets["scope-mapping"]!.unfiltered;
    const mockGl = createMockWebGLAdapter(doc);

    let canvasRenderCalls: RenderFrameState[] = [];
    let resolveDelayedCanvasInit: () => void = () => {};
    const canvasInitStarted = new Promise<void>((resolve) => {
      resolveDelayedCanvasInit = resolve;
    });
    let releaseCanvasInit: () => void = () => {};
    const canvasInitGate = new Promise<void>((resolve) => {
      releaseCanvasInit = resolve;
    });
    let resolveRecoveryDone: () => void = () => {};
    const recoveryDone = new Promise<void>((resolve) => {
      resolveRecoveryDone = resolve;
    });

    const res = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: raw, label: "Recovery Chart", backend: "auto" },
      {
        delayPickMs: 30,
        webglAdapterFactory: () => mockGl.adapter,
        canvasAdapterFactory: () => {
          const fakeCanvas = doc.createElement("canvas");
          return {
            backendId: "canvas2d",
            async init(host) {
              resolveDelayedCanvasInit?.();
              await canvasInitGate;
              (host as unknown as FakeElement).replaceChildren(fakeCanvas);
              return { supported: true, activeBackend: "canvas2d", reason: null };
            },
            async render(_geom, state) {
              canvasRenderCalls.push(state);
            },
            resize() {},
            async pick() {
              return null;
            },
            getCanvas() {
              return fakeCanvas as unknown as HTMLCanvasElement;
            },
            getResourceCounts() {
              return { canvases: 1, listeners: 0, gpuBuffers: 0, disposed: false };
            },
            dispose() {
              fakeCanvas.remove();
            },
          };
        },
        onRenderSettled: (info) => {
          if (info.backend === "canvas2d" && info.state === "ready") {
            resolveRecoveryDone?.();
          }
        },
      },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const chart = res.value;
    expect(chart.getStatus().activeBackend).toBe("pixi-webgl");

    const block0 = raw.blocks[0]!.id;
    const block1 = raw.blocks[1]!.id;
    expect(chart.selectBlock(block0).ok).toBe(true);

    const selEvents: SelectionChangeEvent[] = [];
    const statusHistory: Array<{ state: string; reason: string; backend: string | null }> = [];
    chart.on("selectionchange", (e) => selEvents.push(e));
    chart.on("statuschange", (e) =>
      statusHistory.push({
        state: e.status.state,
        reason: e.reason,
        backend: e.status.activeBackend,
      }),
    );

    // Start a delayed pointer click BEFORE context loss (should be fenced and ignored!)
    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    canvasHost.dispatchEvent("click", { clientX: 50, clientY: 50 });

    // Trigger proactive WebGL context loss
    mockGl.triggerLost("WEBGL_lose_context fired");

    await canvasInitStarted;

    // While recovering: state is recovering, activeBackend is null, lost WebGL disposed
    expect(chart.getStatus().state).toBe("recovering");
    expect(chart.getStatus().activeBackend).toBeNull();
    expect(mockGl.disposed).toBe(true);

    // Semantic controls remain usable DURING recovery! Switch selection to block1.
    expect(chart.selectBlock(block1).ok).toBe(true);
    expect(chart.getSelection()?.blockId).toBe(block1);
    expect(selEvents).toHaveLength(1);
    expect(selEvents[0]!.blockId).toBe(block1);

    // Release Canvas 2D fallback init and wait for recovery completion
    releaseCanvasInit();
    await recoveryDone;
    // Allow delayed pre-loss click timer to flush to prove it was fenced
    await new Promise((r) => setTimeout(r, 50));

    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getStatus().activeBackend).toBe("canvas2d");
    // Selection made during recovery survived AND was painted onto Canvas 2D; fenced pick did NOT clear it!
    expect(chart.getSelection()?.blockId).toBe(block1);
    expect(canvasRenderCalls[canvasRenderCalls.length - 1]?.selectedBlockId).toBe(block1);
    // Recovery itself emitted NO extra selectionchange event
    expect(selEvents).toHaveLength(1);
    expect(statusHistory.map((s) => s.state)).toEqual(["recovering", "ready"]);

    // Subsequent update stays permanently on Canvas 2D (no automatic GPU retry in alpha)
    const upd = await chart.update({ options: { opacity: 0.75 } });
    expect(upd.ok).toBe(true);
    expect(chart.getStatus().activeBackend).toBe("canvas2d");

    chart.dispose();
  });

  it("enters render-error with usable semantic controls and preserved selection on dual-backend or secondary Canvas failure", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const raw = compactDatasets["scores-overlap"]!.unfiltered;
    const block0 = raw.blocks[0]!.id;

    // Case A: Initial dual-backend failure on valid dataset still returns usable semantic chart
    const dualFailRes = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: raw, label: "Dual Fail Chart", backend: "auto" },
      { failWebglInit: true, failCanvasInit: true },
    );
    expect(dualFailRes.ok).toBe(true);
    if (!dualFailRes.ok) return;

    const chartA = dualFailRes.value;
    expect(chartA.getStatus().state).toBe("render-error");
    expect(chartA.getStatus().activeBackend).toBeNull();
    expect(chartA.getStatus().eligibleBlockCount).toBe(raw.blocks.length);

    // Semantic selection & details remain fully usable in render-error
    expect(chartA.selectBlock(block0).ok).toBe(true);
    expect(chartA.getSelection()?.blockId).toBe(block0);
    expect(container.querySelector('[data-role="details"]')!.textContent).toContain(block0);
    chartA.dispose();

    // Case B: Runtime WebGL loss followed by secondary Canvas failure preserves existing selection without retry loop
    const { container: cB } = createFakeContainer(doc);
    const mockGl = createMockWebGLAdapter(doc);
    let canvasInitAttempts = 0;
    let resolveErr: (() => void) | null = null;
    const errSettled = new Promise<void>((resolve) => {
      resolveErr = resolve;
    });

    const resB = await createParallelChartInternal(
      cB as unknown as HTMLElement,
      { dataset: raw, label: "Secondary Fail Chart", backend: "auto" },
      {
        webglAdapterFactory: () => mockGl.adapter,
        canvasAdapterFactory: () => {
          canvasInitAttempts++;
          return {
            backendId: "canvas2d",
            async init() {
              return { supported: false, activeBackend: null, reason: "Canvas unavailable" };
            },
            async render() {},
            resize() {},
            async pick() {
              return null;
            },
            getCanvas: () => null,
            getResourceCounts: () => ({ canvases: 0, listeners: 0, gpuBuffers: 0, disposed: true }),
            dispose() {},
          };
        },
        onRenderSettled: (info) => {
          if (info.state === "render-error") resolveErr?.();
        },
      },
    );
    expect(resB.ok).toBe(true);
    if (!resB.ok) return;

    const chartB = resB.value;
    expect(chartB.selectBlock(block0).ok).toBe(true);

    mockGl.triggerLost("GPU device lost");
    await errSettled;

    expect(chartB.getStatus().state).toBe("render-error");
    expect(chartB.getStatus().activeBackend).toBeNull();
    expect(chartB.getSelection()?.blockId).toBe(block0);
    expect(canvasInitAttempts).toBe(1);

    // Subsequent semantic operations do NOT trigger unbounded backend retries
    expect(chartB.clearSelection().ok).toBe(true);
    expect(chartB.selectBlock(block0).ok).toBe(true);
    expect(canvasInitAttempts).toBe(1);

    chartB.dispose();
  });
});
