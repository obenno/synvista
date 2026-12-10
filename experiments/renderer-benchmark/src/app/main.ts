import type { ParallelGeometry, SyntenyDataset } from "@synvista/core";
import {
  CHART_HEIGHT,
  CHART_WIDTH,
  buildLifecycleDatasets,
  getChartContainer,
  installBenchmarkHarness,
  makeLifecycleHost,
  nextAnimationFrame,
  runCommonLifecycleChecks,
  type BenchmarkAppStrategy,
  type LifecycleInstanceAdapter,
  type MountedChartSlotBase,
  type TrustedStepControl,
} from "../app-shared.js";
import { buildRepresentativeProbes } from "../oracle.js";
import { createBenchmarkChartController } from "../semantic-controller.js";
import type {
  ActionTraceStep,
  BenchmarkChartController,
  CandidateId,
  ChartStatus,
  PanZoomFrame,
  RenderState,
  RendererAdapter,
  RendererCapabilities,
  ResourceCounts,
} from "../types.js";
import { buildDotCloud } from "../workloads.js";

interface InstrumentedAdapter extends RendererAdapter {
  getLastGeometryPrepMs?(): number;
}

const VALID_CANDIDATES: ReadonlySet<CandidateId> = new Set<CandidateId>([
  "canvas2d",
  "zrender-canvas",
  "pixi-webgl",
  "pixi-webgl-corrective",
  "pixi-webgpu",
]);

// Dynamic candidate loaders ensure clean production code splitting per candidate
const loadedModuleCache = new Map<string, Promise<unknown>>();

function getCachedImport<T>(key: string, loader: () => Promise<T>): Promise<T> {
  let p = loadedModuleCache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = loader();
    loadedModuleCache.set(key, p);
  }
  return p;
}

function createLazyCanvasFallbackAdapter(): InstrumentedAdapter {
  let inner: InstrumentedAdapter | null = null;
  let disposed = false;
  return {
    candidateId: "canvas2d",
    async init(container, size, dpr, hooks) {
      const mod = await getCachedImport("canvas2d", () => import("../candidates/canvas2d.js"));
      inner = mod.createCanvas2DAdapter();
      if (disposed) {
        inner.dispose();
        return inner.getCapabilities();
      }
      return await inner.init(container, size, dpr, hooks);
    },
    render(geometry, state) {
      return inner?.render(geometry, state);
    },
    pick(x, y) {
      return inner ? inner.pick(x, y) : null;
    },
    resize(w, h, dpr) {
      return inner?.resize(w, h, dpr);
    },
    simulateContextLoss() {
      return inner?.simulateContextLoss();
    },
    renderDots(points, width, height, dpr) {
      return inner?.renderDots?.(points, width, height, dpr);
    },
    setTransform(tx, ty, scale) {
      return inner?.setTransform?.(tx, ty, scale);
    },
    getCapabilities() {
      return (
        inner?.getCapabilities() ?? {
          candidateId: "canvas2d",
          requestedBackend: "canvas2d",
          activeBackend: null,
          hardwareAccelerated: false,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: false,
          unsupportedReason: "Lazy Canvas fallback not initialized",
        }
      );
    },
    getResourceCounts() {
      return (
        inner?.getResourceCounts() ?? {
          canvases: 0,
          listeners: 0,
          observers: 0,
          gpuBuffers: 0,
          textures: 0,
          graphicsObjects: 0,
          estimatedGpuBytes: 0,
          disposed,
        }
      );
    },
    getCanvas() {
      return inner?.getCanvas?.() ?? null;
    },
    getPickingDiagnostics() {
      return (
        inner?.getPickingDiagnostics?.() ?? {
          nativeContainHits: 0,
          nativeDiscrepancies: 0,
          analyticalToleranceFallbackHits: 0,
        }
      );
    },
    getLastGeometryPrepMs() {
      return inner?.getLastGeometryPrepMs?.() ?? 0;
    },
    dispose() {
      disposed = true;
      inner?.dispose();
    },
  };
}

async function loadCandidateAdapter(candidateId: CandidateId): Promise<{
  adapter: InstrumentedAdapter;
  loadMs: number;
}> {
  const start = performance.now();
  if (candidateId === "canvas2d") {
    const mod = await getCachedImport("canvas2d", () => import("../candidates/canvas2d.js"));
    return { adapter: mod.createCanvas2DAdapter(), loadMs: performance.now() - start };
  }
  if (candidateId === "zrender-canvas") {
    const [mod] = await Promise.all([
      getCachedImport("zrender-canvas", () => import("../candidates/zrender-canvas.js")),
      getCachedImport("zrender-lib", () => import("zrender")),
    ]);
    return { adapter: mod.createZRenderCanvasAdapter(), loadMs: performance.now() - start };
  }
  const [mod] = await Promise.all([
    getCachedImport("pixi-gpu", () => import("../candidates/pixi-gpu.js")),
    getCachedImport("pixi-lib", () => import("pixi.js")),
  ]);
  return { adapter: mod.createPixiGpuAdapter(candidateId), loadMs: performance.now() - start };
}

async function preloadAdapterFactory(candidateId: CandidateId): Promise<{
  factory: (id: CandidateId) => InstrumentedAdapter;
  fallbackFactory: () => InstrumentedAdapter;
  coldModuleLoadMs: number;
}> {
  // Load ONLY the requested candidate and its underlying library (never preload canvas2d for GPU/ZRender candidates!)
  const start = performance.now();
  let canvasMod: typeof import("../candidates/canvas2d.js") | null = null;
  let zrenderMod: typeof import("../candidates/zrender-canvas.js") | null = null;
  let pixiMod: typeof import("../candidates/pixi-gpu.js") | null = null;

  if (candidateId === "canvas2d") {
    canvasMod = await getCachedImport("canvas2d", () => import("../candidates/canvas2d.js"));
  } else if (candidateId === "zrender-canvas") {
    const [mod] = await Promise.all([
      getCachedImport("zrender-canvas", () => import("../candidates/zrender-canvas.js")),
      getCachedImport("zrender-lib", () => import("zrender")),
    ]);
    zrenderMod = mod;
  } else {
    const [mod] = await Promise.all([
      getCachedImport("pixi-gpu", () => import("../candidates/pixi-gpu.js")),
      getCachedImport("pixi-lib", () => import("pixi.js")),
    ]);
    pixiMod = mod;
  }

  const coldModuleLoadMs = performance.now() - start;

  const factory = (id: CandidateId): InstrumentedAdapter => {
    if (id === "canvas2d" && canvasMod) return canvasMod.createCanvas2DAdapter();
    if (id === "zrender-canvas" && zrenderMod) return zrenderMod.createZRenderCanvasAdapter();
    if (
      (id === "pixi-webgl" || id === "pixi-webgl-corrective" || id === "pixi-webgpu") &&
      pixiMod
    ) {
      return pixiMod.createPixiGpuAdapter(id);
    }
    return createLazyCanvasFallbackAdapter();
  };

  return {
    factory,
    fallbackFactory: () =>
      canvasMod ? canvasMod.createCanvas2DAdapter() : createLazyCanvasFallbackAdapter(),
    coldModuleLoadMs,
  };
}

interface MountMetrics {
  initMs: number;
  drawSubmitMs: number;
  geometryPrepMs: number;
  primaryCaps: RendererCapabilities | null;
  lastCaps: RendererCapabilities | null;
  activeAdapterRef: { current: InstrumentedAdapter | null };
}

function createMountMetrics(): MountMetrics {
  return {
    initMs: 0,
    drawSubmitMs: 0,
    geometryPrepMs: 0,
    primaryCaps: null,
    lastCaps: null,
    activeAdapterRef: { current: null },
  };
}

function wrapAdapterForTiming(
  inner: InstrumentedAdapter,
  isPrimary: boolean,
  metrics: MountMetrics,
): InstrumentedAdapter {
  return {
    candidateId: inner.candidateId,
    async init(container, size, dpr, hooks) {
      const t0 = performance.now();
      const caps = await inner.init(container, size, dpr, hooks);
      metrics.initMs += performance.now() - t0;
      if (isPrimary) {
        metrics.primaryCaps = caps;
      }
      metrics.lastCaps = caps;
      if (caps.supported) {
        metrics.activeAdapterRef.current = inner;
      }
      return caps;
    },
    async render(geometry: ParallelGeometry, state: RenderState) {
      const t0 = performance.now();
      await inner.render(geometry, state);
      const totalRenderMs = performance.now() - t0;
      const prep = inner.getLastGeometryPrepMs?.() ?? 0;
      metrics.geometryPrepMs += prep;
      metrics.drawSubmitMs += Math.max(0, totalRenderMs - prep);
    },
    pick(x, y) {
      return inner.pick(x, y);
    },
    resize(w, h, dpr) {
      return inner.resize(w, h, dpr);
    },
    simulateContextLoss() {
      return inner.simulateContextLoss();
    },
    ...(inner.renderDots ? { renderDots: inner.renderDots.bind(inner) } : {}),
    ...(inner.setTransform ? { setTransform: inner.setTransform.bind(inner) } : {}),
    getCapabilities() {
      return inner.getCapabilities();
    },
    getResourceCounts() {
      return inner.getResourceCounts();
    },
    ...(inner.getCanvas ? { getCanvas: inner.getCanvas.bind(inner) } : {}),
    ...(inner.getPickingDiagnostics
      ? { getPickingDiagnostics: inner.getPickingDiagnostics.bind(inner) }
      : {}),
    dispose() {
      inner.dispose();
    },
    getLastGeometryPrepMs() {
      return inner.getLastGeometryPrepMs?.() ?? 0;
    },
  };
}

function resolveReportedCaps(
  id: CandidateId,
  status: ChartStatus,
  metrics: MountMetrics,
): RendererCapabilities {
  if (metrics.primaryCaps) {
    return { ...metrics.primaryCaps, activeBackend: status.activeBackend };
  }
  if (metrics.lastCaps) {
    return {
      ...metrics.lastCaps,
      candidateId: id,
      requestedBackend: id,
      activeBackend: status.activeBackend,
    };
  }
  return {
    candidateId: id,
    requestedBackend: id,
    activeBackend: status.activeBackend,
    hardwareAccelerated: null,
    webglRenderer: null,
    webglVendor: null,
    webgpuAdapterInfo: null,
    supported: status.activeBackend !== null,
    unsupportedReason: status.activeBackend === null ? "No active backend" : null,
  };
}

function createComparisonSlot(
  controller: BenchmarkChartController,
  adapter: InstrumentedAdapter | null,
  capabilities: RendererCapabilities,
  dpr: number,
  dataset: SyntenyDataset,
  probeSeed: number,
): MountedChartSlotBase {
  const geom = controller.getGeometry();
  const probes = geom ? buildRepresentativeProbes(geom, probeSeed) : [];

  return {
    capabilities,
    dpr,
    probes,
    dataset,
    datasetId: dataset.datasetId,
    blockCount: dataset.blocks.length,
    observationCount: dataset.observations.length,
    getGeometry: () => controller.getGeometry(),
    getStatus: () => controller.getStatus(),
    getSelection: () => controller.getSelection(),
    getHoveredBlockId: () => controller.getHoveredBlockId(),
    getCanvas: (container) => adapter?.getCanvas?.() ?? container.querySelector("canvas"),
    getResourceCounts: () => controller.getResourceCounts(),
    getPickingDiagnostics: () => adapter?.getPickingDiagnostics?.() ?? null,
    selectBlock: (blockId) => controller.selectBlock(blockId, "api"),
    clearSelection: () => {
      controller.clearSelection("api");
    },
    flushPendingRender: () => controller.flushPendingRender(),
    async updateSequenceLabels(labels) {
      await controller.update({ sequenceLabels: labels });
    },
    async restoreSequenceLabels() {
      await controller.update({ sequenceLabels: {} });
    },
    async simulateContextLoss() {
      const res = await controller.simulateContextLoss();
      return res.value ?? controller.getStatus();
    },
    async runInteractionKind(step: ActionTraceStep, { container }) {
      switch (step.kind) {
        case "hover":
          await controller.hoverAt(step.x ?? 4, step.y ?? 4);
          break;
        case "select-pointer":
          await controller.clickAt(step.x ?? 4, step.y ?? 4);
          break;
        case "select-keyboard": {
          const selectEl = container.querySelector("select");
          if (!selectEl) {
            throw new Error(`Missing accessible <select> in chart ${step.chartIndex}`);
          }
          selectEl.value = step.targetBlockId ?? "";
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
          await controller.flushPendingRender();
          break;
        }
        case "select-api":
        case "noop-select":
          if (step.targetBlockId !== null) {
            controller.selectBlock(step.targetBlockId, "api");
          } else {
            controller.clearSelection("api");
          }
          await controller.flushPendingRender();
          break;
        case "clear":
        case "noop-clear":
          controller.clearSelection("api");
          await controller.flushPendingRender();
          break;
        case "noop-update":
          await controller.update({});
          break;
      }
    },
    async probePoint(_chartIndex, probe) {
      return adapter
        ? await adapter.pick(probe.x, probe.y)
        : await controller.hoverAt(probe.x, probe.y);
    },
    async pickOverlapAfterHighlight(_chartIndex, probe) {
      return adapter
        ? await adapter.pick(probe.x, probe.y)
        : await controller.hoverAt(probe.x, probe.y);
    },
    async testClipping(canvasHost) {
      const rectBefore = canvasHost.getBoundingClientRect();
      if (adapter?.setTransform) {
        await adapter.setTransform(200, 100, 2);
        const rectAfter = canvasHost.getBoundingClientRect();
        await adapter.setTransform(0, 0, 1);
        if (
          Math.abs(rectAfter.width - rectBefore.width) > 1 ||
          Math.abs(rectAfter.height - rectBefore.height) > 1
        ) {
          return {
            pass: false,
            failure: "Overflowing transformed scene expanded canvasHost layout box",
          };
        }
      }
      return { pass: true };
    },
    async clickCanvasHostForCssScale(canvasHost, clientX, clientY) {
      canvasHost.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX, clientY }));
      await new Promise((r) => setTimeout(r, 15));
      await controller.flushPendingRender();
    },
    async runExploratoryPanZoom(frames: readonly PanZoomFrame[]) {
      if (!adapter?.setTransform) {
        return { frameIntervalsMs: [] };
      }
      const intervals: number[] = [];
      let prev = performance.now();
      for (const frame of frames) {
        await adapter.setTransform(frame.tx, frame.ty, frame.scale);
        await nextAnimationFrame();
        const now = performance.now();
        intervals.push(now - prev);
        prev = now;
      }
      await adapter.setTransform(0, 0, 1);
      return { frameIntervalsMs: intervals };
    },
    dispose() {
      controller.dispose();
    },
  };
}

function makeDomInteractionHook(chartIndex: 0 | 1, trustedStep: TrustedStepControl) {
  return (ev: {
    readonly kind: "hover" | "select-pointer" | "select-keyboard";
    readonly phase: "start" | "commit";
  }) => {
    const armed = trustedStep.getArmedStep();
    if (!armed || armed.chartIndex !== chartIndex || armed.kind !== ev.kind) return;
    if (ev.phase === "start" && armed.startedAtMs === null) {
      trustedStep.startArmedStep(armed);
    } else if (ev.phase === "commit" && !armed.committed) {
      trustedStep.commitArmedStep(armed);
    }
  };
}

function wrapControllerForLifecycle(ctrl: BenchmarkChartController): LifecycleInstanceAdapter {
  return {
    getGeneration: () => ctrl.getStatus().generation,
    getSelectionBlockId: () => ctrl.getSelection()?.blockId ?? null,
    onSelectionChange: (cb) => {
      ctrl.on("selectionchange", (ev) => cb({ blockId: ev.blockId, reason: ev.reason }));
    },
    updateNoop: () => ctrl.update({}),
    selectBlock: (blockId) => ctrl.selectBlock(blockId, "api"),
    updateDataset: (ds) => ctrl.update({ dataset: ds }),
    updateVisibleBlockIds: (ids) => ctrl.update({ visibleBlockIds: ids }),
    updateInvalidColor: () => ctrl.update({ style: { forwardFill: "not-a-hex" } }),
    dispose: () => ctrl.dispose(),
  };
}

const comparisonStrategy: BenchmarkAppStrategy = {
  version: "0.1.0",
  summaryPrefix: "",
  defaultDpr: () => 2,

  async mountCharts(req) {
    // S4: required lazy backend module import remains INSIDE the first-display clock after validated snapshot
    const { factory, fallbackFactory, coldModuleLoadMs } = await preloadAdapterFactory(
      req.candidateId,
    );

    const mountMetrics0 = createMountMetrics();
    const mountMetrics1 = createMountMetrics();
    const initTimings0 = { layoutMs: 0, semanticControlsMs: 0 };
    const initTimings1 = { layoutMs: 0, semanticControlsMs: 0 };

    const res0 = await createBenchmarkChartController(getChartContainer(0), {
      instanceId: "bench-chart-0",
      label: `Chart 0 (${req.candidateId} / ${req.scenarioId})`,
      width: CHART_WIDTH,
      height: CHART_HEIGHT,
      dpr: req.dpr,
      dataset: req.prepared0,
      sequenceLabels: req.seqLabels0,
      candidateId: req.candidateId,
      adapterFactory: (id) => wrapAdapterForTiming(factory(id), true, mountMetrics0),
      fallbackAdapterFactory: () => wrapAdapterForTiming(fallbackFactory(), false, mountMetrics0),
      onInitTimings: (t) => {
        initTimings0.layoutMs = t.layoutMs;
        initTimings0.semanticControlsMs = t.semanticControlsMs;
      },
      onDomInteraction: makeDomInteractionHook(0, req.trustedStep),
      ...(req.failureHooks0 ? { failureHooks: req.failureHooks0 } : {}),
    });

    const res1 = await createBenchmarkChartController(getChartContainer(1), {
      instanceId: "bench-chart-1",
      label: `Chart 1 (${req.candidateId} / ${req.scenarioId})`,
      width: CHART_WIDTH,
      height: CHART_HEIGHT,
      dpr: req.dpr,
      dataset: req.prepared1,
      sequenceLabels: req.seqLabels1,
      candidateId: req.candidateId,
      adapterFactory: (id) => wrapAdapterForTiming(factory(id), true, mountMetrics1),
      fallbackAdapterFactory: () => wrapAdapterForTiming(fallbackFactory(), false, mountMetrics1),
      onInitTimings: (t) => {
        initTimings1.layoutMs = t.layoutMs;
        initTimings1.semanticControlsMs = t.semanticControlsMs;
      },
      onDomInteraction: makeDomInteractionHook(1, req.trustedStep),
      ...(req.failureHooks1 ? { failureHooks: req.failureHooks1 } : {}),
    });

    if (!res0.ok || !res0.value) {
      throw new Error(`Chart 0 mount failed: ${JSON.stringify(res0.diagnostics)}`);
    }
    if (!res1.ok || !res1.value) {
      res0.value.dispose();
      throw new Error(`Chart 1 mount failed: ${JSON.stringify(res1.diagnostics)}`);
    }

    const ctrl0 = res0.value;
    const ctrl1 = res1.value;

    return {
      coldModuleLoadMs,
      layoutMs: initTimings0.layoutMs + initTimings1.layoutMs,
      geometryPrepMs: mountMetrics0.geometryPrepMs + mountMetrics1.geometryPrepMs,
      rendererInitMs: mountMetrics0.initMs + mountMetrics1.initMs,
      drawSubmitMs: mountMetrics0.drawSubmitMs + mountMetrics1.drawSubmitMs,
      semanticControlsMs: initTimings0.semanticControlsMs + initTimings1.semanticControlsMs,
      finalizeAfterPresent() {
        const capabilities0 = resolveReportedCaps(
          req.candidateId,
          ctrl0.getStatus(),
          mountMetrics0,
        );
        const capabilities1 = resolveReportedCaps(
          req.candidateId,
          ctrl1.getStatus(),
          mountMetrics1,
        );
        return {
          slot0: createComparisonSlot(
            ctrl0,
            mountMetrics0.activeAdapterRef.current,
            capabilities0,
            req.dpr,
            req.dataset0,
            req.seed + 17,
          ),
          slot1: createComparisonSlot(
            ctrl1,
            mountMetrics1.activeAdapterRef.current,
            capabilities1,
            req.dpr,
            req.dataset1,
            req.seed + 31,
          ),
        };
      },
    };
  },

  async runExploratoryDots(candidateId, count, seed) {
    const dots = buildDotCloud(count, seed);
    const { adapter } = await loadCandidateAdapter(candidateId);
    const sandbox = document.getElementById("lifecycle-sandbox")!;
    const host = makeLifecycleHost(sandbox);

    try {
      const caps = await adapter.init(host, { width: CHART_WIDTH, height: CHART_HEIGHT }, 2);
      if (!caps.supported) {
        return { drawSubmitMs: 0, capabilities: caps };
      }
      const t0 = performance.now();
      await adapter.renderDots?.(dots, CHART_WIDTH, CHART_HEIGHT, 2);
      const drawSubmitMs = performance.now() - t0;
      return { drawSubmitMs, capabilities: caps };
    } finally {
      adapter.dispose();
      host.remove();
    }
  },

  async runLifecycleGate(candidateId) {
    const failures: string[] = [];
    const notes: string[] = [];
    const { factory, fallbackFactory } = await preloadAdapterFactory(candidateId);
    const sandbox = document.getElementById("lifecycle-sandbox")!;
    const datasets = buildLifecycleDatasets();
    const { baseDs, firstBlockId, secondBlockId } = datasets;
    const h1 = makeLifecycleHost(sandbox);
    const h2 = makeLifecycleHost(sandbox);

    const mountController = (
      host: HTMLElement,
      label: string,
      dpr = 1,
      failureHooks?: {
        delayRenderMs?: number;
        delayPickMs?: number;
        failInit?: boolean;
        failCanvasFallback?: boolean;
      },
    ) =>
      createBenchmarkChartController(host, {
        label,
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        dpr,
        dataset: baseDs,
        candidateId,
        adapterFactory: factory,
        fallbackAdapterFactory: fallbackFactory,
        ...(failureHooks ? { failureHooks } : {}),
      });

    try {
      const commonOk = await runCommonLifecycleChecks({
        datasets,
        h1,
        h2,
        failures,
        async createInstance(host, label, dpr) {
          const r = await mountController(host, label, dpr);
          return r.ok && r.value ? wrapControllerForLifecycle(r.value) : null;
        },
      });
      if (!commonOk) {
        return { pass: false, failures, notes };
      }

      // 4. Superseded/delayed async render & pick fencing
      const rDelayed = await mountController(h1, "Delayed", 1, {
        delayRenderMs: 25,
        delayPickMs: 25,
      });
      if (rDelayed.ok && rDelayed.value) {
        const cd = rDelayed.value;
        const p1 = cd.update({ width: 700, height: 350 });
        const p2 = cd.update({ width: 760, height: 380 });
        const [u1, u2] = await Promise.all([p1, p2]);
        if (u1.ok || !u1.diagnostics.some((d) => d.code === "superseded-update")) {
          failures.push("Superseded async update was not fenced cleanly");
        }
        if (!u2.ok || cd.getStatus().width !== 760) {
          failures.push("Latest async update did not win after superseding");
        }
        const pickPromise = cd.hoverAt(100, 200);
        cd.dispose();
        const pickAfterDispose = await pickPromise;
        if (pickAfterDispose !== null) {
          failures.push("Delayed pick resolved non-null after disposal");
        }
      } else {
        failures.push("Failed to mount delayed async fencing instance");
      }

      // 5. GPU/backend init failure -> Canvas 2D fallback (non-canvas2d) OR render-error (canvas2d)
      const rFailInit = await mountController(h1, "FailInit", 1, { failInit: true });
      if (rFailInit.ok && rFailInit.value) {
        const st = rFailInit.value.getStatus();
        if (candidateId === "canvas2d") {
          if (st.state !== "render-error") {
            failures.push(`Expected canvas2d failInit -> render-error, got ${st.state}`);
          }
        } else if (st.activeBackend !== "canvas2d" || st.state !== "ready") {
          failures.push(
            `Expected ${candidateId} failInit -> canvas2d fallback ready, got backend=${st.activeBackend} state=${st.state}`,
          );
        }
        rFailInit.value.dispose();
      } else {
        failures.push(
          "failInit controller creation unexpectedly rejected instead of fallback/render-error",
        );
      }

      // 6. Runtime context loss -> Canvas 2D fallback preserving selection without fabricating selectionchange
      const rLoss = await mountController(h1, "ContextLoss", 1);
      if (rLoss.ok && rLoss.value) {
        const cl = rLoss.value;
        cl.selectBlock(firstBlockId, "api");
        let extraSelEvents = 0;
        cl.on("selectionchange", () => {
          extraSelEvents++;
        });
        await cl.simulateContextLoss();
        const stAfter = cl.getStatus();
        if (cl.getSelection()?.blockId !== firstBlockId) {
          failures.push("Context loss did not preserve selected block");
        }
        if (extraSelEvents !== 0) {
          failures.push(`Context loss fabricated ${extraSelEvents} selectionchange event(s)`);
        }
        if (candidateId !== "canvas2d") {
          if (stAfter.activeBackend !== "canvas2d" || stAfter.state !== "ready") {
            failures.push(
              `Expected ${candidateId} context loss -> canvas2d fallback ready, got backend=${stAfter.activeBackend} state=${stAfter.state}`,
            );
          }
        } else {
          notes.push(`canvas2d context loss transitioned cleanly to state=${stAfter.state}`);
        }
        cl.dispose();
      } else {
        failures.push("Failed to mount context loss test instance");
      }

      // 6b. Semantic interaction DURING recovering state (S4)
      if (candidateId !== "canvas2d") {
        const rRecov = await mountController(h1, "RecoveringInteraction", 1, {
          delayRenderMs: 35,
        });
        if (rRecov.ok && rRecov.value) {
          const cr = rRecov.value;
          cr.selectBlock(firstBlockId, "api");
          const lossPromise = cr.simulateContextLoss();
          await new Promise((r) => setTimeout(r, 5));
          const stateDuring = cr.getStatus().state;
          const hoverDuring = await cr.hoverAt(100, 100);
          const selDuring = cr.selectBlock(secondBlockId, "keyboard");
          await lossPromise;
          if (stateDuring === "recovering" && hoverDuring !== null) {
            failures.push("Visual picking remained active during recovering state");
          }
          if (!selDuring.ok || cr.getSelection()?.blockId !== secondBlockId) {
            failures.push("Semantic selection failed during recovering state");
          }
          if (cr.getStatus().state !== "ready" || cr.getStatus().activeBackend !== "canvas2d") {
            failures.push(
              `Recovery did not finish cleanly after in-recovery selection: state=${cr.getStatus().state}`,
            );
          }
          cr.dispose();
        } else {
          failures.push("Failed to mount recovering-interaction test instance");
        }
      }

      // 7. Secondary Canvas failure -> render-error while semantic selection controls still work
      const rDoubleFail = await mountController(h1, "SecondaryFail", 1, {
        failInit: true,
        failCanvasFallback: true,
      });
      if (rDoubleFail.ok && rDoubleFail.value) {
        const cdf = rDoubleFail.value;
        if (cdf.getStatus().state !== "render-error" || cdf.getStatus().activeBackend !== null) {
          failures.push(
            `Expected secondary Canvas failure -> render-error, got state=${cdf.getStatus().state}`,
          );
        }
        const semSel = cdf.selectBlock(firstBlockId, "keyboard");
        if (!semSel.ok || cdf.getSelection()?.blockId !== firstBlockId) {
          failures.push("Semantic controls failed in render-error state");
        }
        cdf.dispose();
      } else {
        failures.push("Secondary Canvas failure controller creation failed");
      }
    } finally {
      h1.remove();
      h2.remove();
    }

    return { pass: failures.length === 0, failures, notes };
  },

  async createCleanupSession(candidateId) {
    const { factory, fallbackFactory } = await preloadAdapterFactory(candidateId);
    return {
      async runCycle(host, i, dataset) {
        let trackedAdapter: InstrumentedAdapter | null = null;
        const res = await createBenchmarkChartController(host, {
          label: `Cleanup-${i}`,
          width: CHART_WIDTH,
          height: CHART_HEIGHT,
          dpr: 2,
          dataset,
          candidateId,
          adapterFactory: (id) => {
            const a = factory(id);
            trackedAdapter = a;
            return a;
          },
          fallbackAdapterFactory: () => {
            const a = fallbackFactory();
            trackedAdapter = a;
            return a;
          },
        });
        if (!res.ok || !res.value) {
          throw new Error(`Cleanup cycle ${i} failed to mount`);
        }
        let activeBackend: string | null | undefined;
        let supported: boolean | undefined;
        let initialCounts: ResourceCounts | undefined;
        if (i === 0) {
          const st = res.value.getStatus();
          activeBackend = st.activeBackend;
          const primaryCaps =
            (trackedAdapter as InstrumentedAdapter | null)?.getCapabilities() ?? null;
          supported = activeBackend === candidateId && (primaryCaps ? primaryCaps.supported : true);
          if (trackedAdapter) {
            initialCounts = (trackedAdapter as InstrumentedAdapter).getResourceCounts();
          }
        }
        // S4: every create/update/dispose cycle MUST execute an update() before dispose()
        await res.value.update({
          style: { forwardFill: i % 2 === 0 ? "#2563eb" : "#1d4ed8" },
        });
        res.value.dispose();
        const finalCounts = trackedAdapter
          ? (trackedAdapter as InstrumentedAdapter).getResourceCounts()
          : undefined;
        return {
          ...(activeBackend !== undefined ? { activeBackend } : {}),
          ...(supported !== undefined ? { supported } : {}),
          ...(initialCounts ? { initialCounts } : {}),
          ...(finalCounts ? { finalCounts } : {}),
        };
      },
    };
  },

  async createResizeProbeSession(candidateId, host, ds1) {
    const { factory, fallbackFactory } = await preloadAdapterFactory(candidateId);
    let activeAdapter: InstrumentedAdapter | null = null;
    const res = await createBenchmarkChartController(host, {
      label: "ResizeProbe",
      width: CHART_WIDTH,
      height: CHART_HEIGHT,
      dpr: 1,
      dataset: ds1,
      candidateId,
      adapterFactory: (id) => {
        const a = factory(id);
        activeAdapter = a;
        return a;
      },
      fallbackAdapterFactory: () => {
        const a = fallbackFactory();
        activeAdapter = a;
        return a;
      },
    });
    if (!res.ok || !res.value) {
      throw new Error("ResizeProbe failed to mount");
    }
    const ctrl = res.value;

    return {
      async resizeTo(w, h, dpr) {
        await ctrl.resize(w, h, dpr);
      },
      async testZeroSizeSuspendResume(targetBlockId) {
        let spuriousFilteredOut = false;
        ctrl.on("selectionchange", (ev) => {
          if (ev.reason === "filtered-out") spuriousFilteredOut = true;
        });
        if (targetBlockId) {
          ctrl.selectBlock(targetBlockId, "api");
        }
        await ctrl.resize(0, 0, 2);
        const suspendedState = ctrl.getStatus().state;
        const selWhileSuspended = ctrl.getSelection()?.blockId ?? null;
        await ctrl.resize(800, 400, 2);
        const resumedState = ctrl.getStatus().state;
        const selAfterResume = ctrl.getSelection()?.blockId ?? null;
        return (
          suspendedState === "suspended" &&
          resumedState === "ready" &&
          !spuriousFilteredOut &&
          selWhileSuspended === targetBlockId &&
          selAfterResume === targetBlockId
        );
      },
      async testDprSwitch() {
        await ctrl.resize(800, 400, 1);
        const wDpr1 = activeAdapter?.getCanvas?.()?.width ?? 0;
        await ctrl.resize(800, 400, 2);
        const wDpr2 = activeAdapter?.getCanvas?.()?.width ?? 0;
        await ctrl.resize(800, 400, 1);
        const wDpr1Back = activeAdapter?.getCanvas?.()?.width ?? 0;
        return wDpr1 === 800 && wDpr2 === 1600 && wDpr1Back === 800;
      },
      async updateForwardColor(color) {
        await ctrl.update({ style: { forwardFill: color } });
      },
      async selectBlockAndFlush(blockId) {
        ctrl.selectBlock(blockId, "api");
        await ctrl.flushPendingRender();
      },
      async updateDataset(ds) {
        await ctrl.update({ dataset: ds });
      },
      dispose() {
        ctrl.dispose();
      },
    };
  },
};

const { benchApi } = installBenchmarkHarness(comparisonStrategy);

// Optional URL query parameter auto-mount for quick interactive inspection:
// ?candidate=canvas2d&scenario=main-1000&dpr=2
const params = new URLSearchParams(window.location.search);
const autoCandidateRaw = params.get("candidate");
const autoCandidate =
  autoCandidateRaw && VALID_CANDIDATES.has(autoCandidateRaw as CandidateId)
    ? (autoCandidateRaw as CandidateId)
    : null;
const autoScenario = params.get("scenario");
const autoDprRaw = params.get("dpr");
if (autoCandidate && autoScenario) {
  const autoDpr: 1 | 2 = autoDprRaw === "1" ? 1 : 2;
  void benchApi.mountScene({
    candidateId: autoCandidate,
    scenarioId: autoScenario,
    dpr: autoDpr,
  });
}
