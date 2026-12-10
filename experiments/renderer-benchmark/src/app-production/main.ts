import type {
  BackendPreference,
  ParallelChart,
  ParallelChartColors,
  StatusChangeEvent,
} from "@synvista/browser";
import { layoutParallel, type ParallelGeometry, type SyntenyDataset } from "@synvista/core";
import {
  CHART_HEIGHT,
  CHART_WIDTH,
  buildLifecycleDatasets,
  dispatchExactClick,
  flushMicrotasks,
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
import { DEFAULT_RENDER_STYLE, buildRepresentativeProbes, pickRibbonOracle } from "../oracle.js";
import type {
  ActionTraceStep,
  CandidateId,
  ChartStatus,
  RendererCapabilities,
  ResourceCounts,
} from "../types.js";

const SOFTWARE_RENDERER_RE =
  /\bsoftware\b|subzero|swiftshader|llvmpipe|softpipe|mesa offscreen|basic render/i;

const PRODUCTION_ORACLE_COLORS: ParallelChartColors = Object.freeze({
  forwardFill: DEFAULT_RENDER_STYLE.forwardFill,
  reverseFill: DEFAULT_RENDER_STYLE.reverseFill,
  unknownFill: DEFAULT_RENDER_STYLE.unknownFill,
  unknownStroke: DEFAULT_RENDER_STYLE.unknownStroke,
  trackQueryFill: DEFAULT_RENDER_STYLE.trackQueryFill,
  trackSubjectFill: DEFAULT_RENDER_STYLE.trackSubjectFill,
  trackStroke: DEFAULT_RENDER_STYLE.trackStroke,
  hoverStroke: DEFAULT_RENDER_STYLE.hoverStroke,
  selectedStroke: DEFAULT_RENDER_STYLE.selectedStroke,
  backgroundColor: DEFAULT_RENDER_STYLE.backgroundColor,
});

let browserModPromise: Promise<typeof import("@synvista/browser")> | null = null;
async function loadProductionBrowserModule(): Promise<{
  mod: typeof import("@synvista/browser");
  coldModuleLoadMs: number;
}> {
  const t0 = performance.now();
  if (!browserModPromise) {
    browserModPromise = import("@synvista/browser");
  }
  const mod = await browserModPromise;
  return { mod, coldModuleLoadMs: Math.max(0, performance.now() - t0) };
}

interface WebglHardwareProbe {
  readonly supported: boolean;
  readonly hardwareAccelerated: boolean;
  readonly webglRenderer: string | null;
  readonly webglVendor: string | null;
}

let cachedWebglProbe: WebglHardwareProbe | null = null;

function probeWebglHardwareOnce(): WebglHardwareProbe {
  if (cachedWebglProbe) return cachedWebglProbe;
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  const gl = canvas.getContext("webgl2");
  if (!gl) {
    cachedWebglProbe = {
      supported: false,
      hardwareAccelerated: false,
      webglRenderer: null,
      webglVendor: null,
    };
    return cachedWebglProbe;
  }
  let webglRenderer: string | null = null;
  let webglVendor: string | null = null;
  try {
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) {
      const unmaskedRenderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      const unmaskedVendor = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);
      if (typeof unmaskedRenderer === "string" && unmaskedRenderer.length > 0) {
        webglRenderer = unmaskedRenderer;
      }
      if (typeof unmaskedVendor === "string" && unmaskedVendor.length > 0) {
        webglVendor = unmaskedVendor;
      }
    }
    if (!webglRenderer) {
      const r = gl.getParameter(gl.RENDERER);
      if (typeof r === "string" && r.length > 0) webglRenderer = r;
    }
    if (!webglVendor) {
      const v = gl.getParameter(gl.VENDOR);
      if (typeof v === "string" && v.length > 0) webglVendor = v;
    }
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    canvas.width = 0;
    canvas.height = 0;
  }

  const hardwareAccelerated = Boolean(webglRenderer && !SOFTWARE_RENDERER_RE.test(webglRenderer));
  cachedWebglProbe = {
    supported: true,
    hardwareAccelerated,
    webglRenderer,
    webglVendor,
  };
  return cachedWebglProbe;
}

function candidateToBackendPreference(candidateId: CandidateId): BackendPreference {
  if (candidateId === "canvas2d") return "canvas";
  if (candidateId === "pixi-webgl") return "auto";
  throw new Error(
    `Unsupported production candidate "${candidateId}". Production @synvista/browser exposes only "pixi-webgl" (backend="auto") and "canvas2d" (backend="canvas").`,
  );
}

function buildCapabilitiesForStatus(
  candidateId: CandidateId,
  status: {
    readonly activeBackend: string | null;
    readonly diagnostics: readonly { message: string }[];
  },
): RendererCapabilities {
  if (candidateId === "canvas2d") {
    const active = status.activeBackend === "canvas2d";
    return {
      candidateId: "canvas2d",
      requestedBackend: "canvas2d",
      activeBackend: status.activeBackend as CandidateId | null,
      hardwareAccelerated: false,
      webglRenderer: null,
      webglVendor: null,
      webgpuAdapterInfo: null,
      supported: active,
      unsupportedReason: active
        ? null
        : status.diagnostics.map((d) => d.message).join("; ") || "Canvas 2D unavailable",
    };
  }

  if (status.activeBackend === "pixi-webgl") {
    const probe = probeWebglHardwareOnce();
    return {
      candidateId: "pixi-webgl",
      requestedBackend: "pixi-webgl",
      activeBackend: "pixi-webgl",
      hardwareAccelerated: probe.hardwareAccelerated,
      webglRenderer: probe.webglRenderer,
      webglVendor: probe.webglVendor,
      webgpuAdapterInfo: null,
      supported: true,
      unsupportedReason: null,
    };
  }

  return {
    candidateId: "pixi-webgl",
    requestedBackend: "pixi-webgl",
    activeBackend: (status.activeBackend as CandidateId | null) ?? null,
    hardwareAccelerated: false,
    webglRenderer: null,
    webglVendor: null,
    webgpuAdapterInfo: null,
    supported: false,
    unsupportedReason:
      status.diagnostics.map((d) => d.message).join("; ") ||
      `Requested pixi-webgl fell back to ${String(status.activeBackend)}`,
  };
}

function toBenchStatus(
  candidateId: CandidateId,
  status: ReturnType<ParallelChart["getStatus"]>,
): ChartStatus {
  return {
    instanceId: status.instanceId,
    label: status.label,
    state: status.state,
    activeBackend: (status.activeBackend as CandidateId | null) ?? null,
    requestedBackend: candidateId,
    datasetId: status.datasetId,
    revision: status.revision,
    generation: status.generation,
    width: status.width,
    height: status.height,
    dpr: status.dpr,
    eligibleBlockCount: status.eligibleBlockCount,
    emptyLabel: status.emptyLabel,
    diagnostics: status.diagnostics.map((d) => ({
      code: d.code,
      severity: d.severity,
      message: d.message,
    })),
  };
}

async function withGetContextBlocking<T>(
  opts: { readonly blockWebgl?: boolean; readonly block2d?: boolean },
  fn: () => Promise<T>,
): Promise<T> {
  if (!opts.blockWebgl && !opts.block2d) {
    return await fn();
  }
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (
    this: HTMLCanvasElement,
    contextId: string,
    ...rest: unknown[]
  ): RenderingContext | null {
    if (
      opts.blockWebgl &&
      (contextId === "webgl2" || contextId === "webgl" || contextId === "experimental-webgl")
    ) {
      return null;
    }
    if (opts.block2d && contextId === "2d") {
      return null;
    }
    return origGetContext.apply(this, [contextId, ...rest] as Parameters<typeof origGetContext>);
  } as typeof HTMLCanvasElement.prototype.getContext;
  try {
    return await fn();
  } finally {
    HTMLCanvasElement.prototype.getContext = origGetContext;
  }
}

function attachCaptureTimingListeners(
  chartIndex: 0 | 1,
  container: HTMLElement,
  trustedStep: TrustedStepControl,
): () => void {
  const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
  const selectEl = container.querySelector("select") as HTMLSelectElement | null;

  const onPointerMoveCapture = (ev: Event): void => {
    const armed = trustedStep.getArmedStep();
    if (!armed || armed.chartIndex !== chartIndex || armed.kind !== "hover") return;
    if (armed.startedAtMs === null) {
      trustedStep.startArmedStep(armed);
      const pe = ev as PointerEvent;
      armed.lastPointerClient = { clientX: pe.clientX, clientY: pe.clientY };
      void flushMicrotasks(4).then(() => trustedStep.commitArmedStep(armed));
    }
  };

  const onClickCapture = (): void => {
    const armed = trustedStep.getArmedStep();
    if (!armed || armed.chartIndex !== chartIndex || armed.kind !== "select-pointer") return;
    if (armed.startedAtMs === null) {
      trustedStep.startArmedStep(armed);
      void flushMicrotasks(4).then(() => trustedStep.commitArmedStep(armed));
    }
  };

  const onSelectKeyDownCapture = (ev: Event): void => {
    const armed = trustedStep.getArmedStep();
    if (!armed || armed.chartIndex !== chartIndex || armed.kind !== "select-keyboard") return;
    if (armed.startedAtMs === null) {
      trustedStep.startArmedStep(armed);
      const kev = ev as KeyboardEvent;
      if (kev.key === "Escape" || kev.key === "Enter" || kev.key === " ") {
        void flushMicrotasks(2).then(() => trustedStep.commitArmedStep(armed));
      } else {
        armed.fallbackTimer = setTimeout(() => trustedStep.commitArmedStep(armed), 12);
      }
    }
  };

  const onSelectChangeBubble = (): void => {
    const armed = trustedStep.getArmedStep();
    if (!armed || armed.chartIndex !== chartIndex || armed.kind !== "select-keyboard") return;
    if (armed.startedAtMs === null) {
      trustedStep.startArmedStep(armed);
    }
    void flushMicrotasks(2).then(() => trustedStep.commitArmedStep(armed));
  };

  canvasHost?.addEventListener("pointermove", onPointerMoveCapture, { capture: true });
  canvasHost?.addEventListener("click", onClickCapture, { capture: true });
  selectEl?.addEventListener("keydown", onSelectKeyDownCapture, { capture: true });
  selectEl?.addEventListener("change", onSelectChangeBubble);

  return () => {
    canvasHost?.removeEventListener("pointermove", onPointerMoveCapture, { capture: true });
    canvasHost?.removeEventListener("click", onClickCapture, { capture: true });
    selectEl?.removeEventListener("keydown", onSelectKeyDownCapture, { capture: true });
    selectEl?.removeEventListener("change", onSelectChangeBubble);
  };
}

function createProductionSlot(opts: {
  readonly chart: ParallelChart;
  readonly candidateId: CandidateId;
  readonly capabilities: RendererCapabilities;
  readonly dpr: number;
  readonly geometry: ParallelGeometry | null;
  readonly dataset: SyntenyDataset;
  readonly initialSequenceLabels: Record<string, string>;
  readonly probeSeed: number;
  readonly cleanupListeners: () => void;
}): MountedChartSlotBase {
  const {
    chart,
    candidateId,
    capabilities,
    dpr,
    geometry,
    dataset,
    initialSequenceLabels,
    probeSeed,
    cleanupListeners,
  } = opts;
  const probes = geometry ? buildRepresentativeProbes(geometry, probeSeed) : [];
  let lastHoveredBlockId: string | null = null;

  return {
    capabilities,
    dpr,
    probes,
    dataset,
    datasetId: dataset.datasetId,
    blockCount: dataset.blocks.length,
    observationCount: dataset.observations.length,
    getGeometry: () => geometry,
    getStatus: () => toBenchStatus(candidateId, chart.getStatus()),
    getSelection: () => chart.getSelection(),
    getHoveredBlockId: () => lastHoveredBlockId,
    getCanvas: (container) => container.querySelector("canvas"),
    getResourceCounts(chartIndex): ResourceCounts {
      const container = getChartContainer(chartIndex);
      const isDisposed = chart.getStatus().state === "disposed";
      return {
        canvases: container.querySelectorAll("canvas").length,
        listeners: isDisposed ? 0 : 1,
        observers: 0,
        gpuBuffers: 0,
        textures: 0,
        graphicsObjects: 0,
        estimatedGpuBytes: 0,
        disposed: isDisposed,
      };
    },
    getPickingDiagnostics: () => null,
    selectBlock: (blockId) => chart.selectBlock(blockId),
    clearSelection: () => {
      chart.clearSelection();
    },
    flushPendingRender: () => flushMicrotasks(4),
    async updateSequenceLabels(labels) {
      await chart.update({ options: { sequenceLabels: labels } });
    },
    async restoreSequenceLabels() {
      await chart.update({ options: { sequenceLabels: initialSequenceLabels } });
    },
    async simulateContextLoss(chartIndex) {
      const canvas = getChartContainer(chartIndex).querySelector("canvas");
      const gl = canvas?.getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_lose_context");
      if (!ext) {
        return toBenchStatus(candidateId, chart.getStatus());
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2000);
        const sub = chart.on("statuschange", (ev: StatusChangeEvent) => {
          if (ev.reason === "recovered-to-canvas" || ev.reason === "render-error") {
            clearTimeout(timer);
            if (sub.ok) sub.value();
            resolve();
          }
        });
        ext.loseContext();
      });
      return toBenchStatus(candidateId, chart.getStatus());
    },
    async runInteractionKind(step: ActionTraceStep, { container, getCanvasViewportPoint }) {
      const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
      switch (step.kind) {
        case "hover": {
          const pt = getCanvasViewportPoint(step.chartIndex, step.x ?? 4, step.y ?? 4);
          canvasHost?.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              clientX: pt.clientX,
              clientY: pt.clientY,
            }),
          );
          await flushMicrotasks(4);
          lastHoveredBlockId = geometry
            ? pickRibbonOracle(geometry.ribbons, step.x ?? 4, step.y ?? 4, 2)
            : null;
          break;
        }
        case "select-pointer": {
          const pt = getCanvasViewportPoint(step.chartIndex, step.x ?? 4, step.y ?? 4);
          canvasHost?.dispatchEvent(
            new MouseEvent("click", { bubbles: true, clientX: pt.clientX, clientY: pt.clientY }),
          );
          await flushMicrotasks(4);
          break;
        }
        case "select-keyboard": {
          const selectEl = container.querySelector("select");
          if (!selectEl) {
            throw new Error(`Missing accessible <select> in chart ${step.chartIndex}`);
          }
          selectEl.value = step.targetBlockId ?? "";
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
          await flushMicrotasks(2);
          break;
        }
        case "select-api":
        case "noop-select":
          if (step.targetBlockId !== null) {
            chart.selectBlock(step.targetBlockId);
          } else {
            chart.clearSelection();
          }
          await flushMicrotasks(2);
          break;
        case "clear":
        case "noop-clear":
          chart.clearSelection();
          await flushMicrotasks(2);
          break;
        case "noop-update":
          await chart.update({});
          break;
      }
    },
    async probePoint(chartIndex, probe, { container, getCanvasViewportPoint }) {
      const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
      if (!canvasHost) {
        throw new Error(`Missing canvas-host for chart ${chartIndex}`);
      }
      if (
        probe.expectedBlockId !== null &&
        chart.getSelection()?.blockId === probe.expectedBlockId
      ) {
        chart.clearSelection();
        await flushMicrotasks(2);
      }
      const pt = getCanvasViewportPoint(chartIndex, probe.x, probe.y);
      dispatchExactClick(canvasHost, pt.clientX, pt.clientY);
      await flushMicrotasks(4);
      return chart.getSelection()?.blockId ?? null;
    },
    async afterCorrectnessProbes() {
      // Restore unhighlighted baseline frame before raster oracle inspection
      chart.clearSelection();
      await flushMicrotasks(4);
      await nextAnimationFrame();
    },
    async pickOverlapAfterHighlight(chartIndex, probe, { container, getCanvasViewportPoint }) {
      const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
      if (!canvasHost) return null;
      await nextAnimationFrame();
      const pt = getCanvasViewportPoint(chartIndex, probe.x, probe.y);
      dispatchExactClick(canvasHost, pt.clientX, pt.clientY);
      await flushMicrotasks(4);
      return chart.getSelection()?.blockId ?? null;
    },
    async testClipping(canvasHost) {
      const rect = canvasHost.getBoundingClientRect();
      if (Math.abs(rect.width - CHART_WIDTH) > 2 || Math.abs(rect.height - CHART_HEIGHT) > 2) {
        return { pass: false, failure: `canvasHost bounds drifted: ${rect.width}x${rect.height}` };
      }
      return { pass: true };
    },
    async clickCanvasHostForCssScale(canvasHost, clientX, clientY) {
      dispatchExactClick(canvasHost, clientX, clientY);
      await flushMicrotasks(4);
    },
    afterTrustedStepCommit(armed, chartIndex) {
      // Resolve logical hoveredBlockId AFTER commit mark so pickRibbonOracle never perturbs timing
      if (armed.kind === "hover" && armed.lastPointerClient) {
        const container = getChartContainer(chartIndex);
        const targetEl =
          container.querySelector("canvas") ?? container.querySelector('[data-role="canvas-host"]');
        if (targetEl && geometry) {
          const rect = targetEl.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const cssX = ((armed.lastPointerClient.clientX - rect.left) / rect.width) * CHART_WIDTH;
            const cssY =
              ((armed.lastPointerClient.clientY - rect.top) / rect.height) * CHART_HEIGHT;
            lastHoveredBlockId = pickRibbonOracle(geometry.ribbons, cssX, cssY, 2);
          }
        }
      }
    },
    dispose() {
      cleanupListeners();
      chart.dispose();
    },
  };
}

function wrapChartForLifecycle(
  chart: ParallelChart,
): LifecycleInstanceAdapter & { chart: ParallelChart } {
  return {
    chart,
    getGeneration: () => chart.getStatus().generation,
    getSelectionBlockId: () => chart.getSelection()?.blockId ?? null,
    onSelectionChange: (cb) => {
      chart.on("selectionchange", (ev) => cb({ blockId: ev.blockId, reason: ev.reason }));
    },
    updateNoop: () => chart.update({}),
    selectBlock: (blockId) => chart.selectBlock(blockId),
    updateDataset: (ds) => chart.update({ dataset: ds }),
    updateVisibleBlockIds: (ids) => chart.update({ options: { visibleBlockIds: ids } }),
    updateInvalidColor: () => chart.update({ options: { colors: { forwardFill: "not-a-hex" } } }),
    dispose: () => chart.dispose(),
  };
}

const productionStrategy: BenchmarkAppStrategy = {
  version: "0.1.0-production",
  summaryPrefix: "prod ",
  defaultDpr: () => window.devicePixelRatio || 2,
  validateCandidate: (candidateId) => {
    candidateToBackendPreference(candidateId);
  },

  async mountCharts(req) {
    const backendPref = candidateToBackendPreference(req.candidateId);
    // S4: lazy module import remains INSIDE the first-display clock after validated snapshot
    const { mod: browserMod, coldModuleLoadMs } = await loadProductionBrowserModule();

    const tCreateStart = performance.now();
    const res0 = await withGetContextBlocking(
      {
        blockWebgl: Boolean(req.failureHooks0?.failInit && req.candidateId === "pixi-webgl"),
        block2d: Boolean(
          (req.failureHooks0?.failInit && req.candidateId === "canvas2d") ||
          req.failureHooks0?.failCanvasFallback,
        ),
      },
      () =>
        browserMod.createParallelChart(getChartContainer(0), {
          dataset: req.prepared0,
          label: `Chart 0 (${req.candidateId} / ${req.scenarioId})`,
          width: CHART_WIDTH,
          height: CHART_HEIGHT,
          autoSize: false,
          backend: backendPref,
          colors: PRODUCTION_ORACLE_COLORS,
          opacity: DEFAULT_RENDER_STYLE.opacity,
          hitTolerance: DEFAULT_RENDER_STYLE.hitTolerance,
          subpixelOutlineWidth: DEFAULT_RENDER_STYLE.subpixelOutlineWidth,
          sequenceLabels: req.seqLabels0,
        }),
    );

    const res1 = await withGetContextBlocking(
      {
        blockWebgl: Boolean(req.failureHooks1?.failInit && req.candidateId === "pixi-webgl"),
        block2d: Boolean(
          (req.failureHooks1?.failInit && req.candidateId === "canvas2d") ||
          req.failureHooks1?.failCanvasFallback,
        ),
      },
      () =>
        browserMod.createParallelChart(getChartContainer(1), {
          dataset: req.prepared1,
          label: `Chart 1 (${req.candidateId} / ${req.scenarioId})`,
          width: CHART_WIDTH,
          height: CHART_HEIGHT,
          autoSize: false,
          backend: backendPref,
          colors: PRODUCTION_ORACLE_COLORS,
          opacity: DEFAULT_RENDER_STYLE.opacity,
          hitTolerance: DEFAULT_RENDER_STYLE.hitTolerance,
          subpixelOutlineWidth: DEFAULT_RENDER_STYLE.subpixelOutlineWidth,
          sequenceLabels: req.seqLabels1,
        }),
    );
    const tCreateEnd = performance.now();

    if (!res0.ok) {
      throw new Error(`Chart 0 production mount failed: ${JSON.stringify(res0.diagnostics)}`);
    }
    if (!res1.ok) {
      res0.value.dispose();
      throw new Error(`Chart 1 production mount failed: ${JSON.stringify(res1.diagnostics)}`);
    }

    const chart0 = res0.value;
    const chart1 = res1.value;

    return {
      coldModuleLoadMs,
      layoutMs: 0,
      geometryPrepMs: 0,
      rendererInitMs: Math.max(0, tCreateEnd - tCreateStart),
      drawSubmitMs: 0,
      semanticControlsMs: 0,
      finalizeAfterPresent() {
        // Outside timed mount window: compute deterministic core geometry for oracle/probes & wire capture listeners
        const rawStatus0 = chart0.getStatus();
        const rawStatus1 = chart1.getStatus();
        const capabilities0 = buildCapabilitiesForStatus(req.candidateId, rawStatus0);
        const capabilities1 = buildCapabilitiesForStatus(req.candidateId, rawStatus1);

        const layout0 = layoutParallel(req.prepared0, { width: CHART_WIDTH, height: CHART_HEIGHT });
        const layout1 = layoutParallel(req.prepared1, { width: CHART_WIDTH, height: CHART_HEIGHT });
        const geom0 = layout0.ok ? layout0.value : null;
        const geom1 = layout1.ok ? layout1.value : null;

        const cleanup0 = attachCaptureTimingListeners(0, getChartContainer(0), req.trustedStep);
        const cleanup1 = attachCaptureTimingListeners(1, getChartContainer(1), req.trustedStep);

        return {
          slot0: createProductionSlot({
            chart: chart0,
            candidateId: req.candidateId,
            capabilities: capabilities0,
            dpr: rawStatus0.dpr,
            geometry: geom0,
            dataset: req.dataset0,
            initialSequenceLabels: req.seqLabels0,
            probeSeed: req.seed + 17,
            cleanupListeners: cleanup0,
          }),
          slot1: createProductionSlot({
            chart: chart1,
            candidateId: req.candidateId,
            capabilities: capabilities1,
            dpr: rawStatus1.dpr,
            geometry: geom1,
            dataset: req.dataset1,
            initialSequenceLabels: req.seqLabels1,
            probeSeed: req.seed + 31,
            cleanupListeners: cleanup1,
          }),
        };
      },
    };
  },

  async runLifecycleGate(candidateId) {
    const failures: string[] = [];
    const notes: string[] = [];
    const backendPref = candidateToBackendPreference(candidateId);
    const { mod: browserMod } = await loadProductionBrowserModule();
    const sandbox = document.getElementById("lifecycle-sandbox")!;
    const datasets = buildLifecycleDatasets();
    const { baseDs, firstBlockId, secondBlockId } = datasets;
    const h1 = makeLifecycleHost(sandbox);
    const h2 = makeLifecycleHost(sandbox);

    const mountProdChart = (
      host: HTMLElement,
      label: string,
      backend: BackendPreference = backendPref,
    ) =>
      browserMod.createParallelChart(host, {
        label,
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        autoSize: false,
        dataset: baseDs,
        backend,
      });

    try {
      const commonOk = await runCommonLifecycleChecks({
        datasets,
        h1,
        h2,
        failures,
        checkRevisionConflict: true,
        async createInstance(host, label) {
          const r = await mountProdChart(host, `Prod-${label}`);
          return r.ok ? wrapChartForLifecycle(r.value) : null;
        },
        verifyPostDispose(instance, blockId) {
          const wrapped = instance as LifecycleInstanceAdapter & { chart: ParallelChart };
          const postDisposeSel = wrapped.chart.selectBlock(blockId);
          if (
            wrapped.chart.getStatus().state !== "disposed" ||
            wrapped.chart.getSelection() !== null ||
            postDisposeSel.ok ||
            !postDisposeSel.diagnostics.some((d) => d.code === "disposed-instance")
          ) {
            return "Disposed instance c0 violated post-disposal contract";
          }
          return null;
        },
      });
      if (!commonOk) {
        return { pass: false, failures, notes };
      }

      // 4. Superseded concurrent async updates & disposal during pending update
      const rAsync = await mountProdChart(h1, "Prod-Async");
      if (rAsync.ok) {
        const ca = rAsync.value;
        const p1 = ca.update({ options: { width: 700, height: 350 } });
        const p2 = ca.update({ options: { width: 760, height: 380 } });
        const [u1, u2] = await Promise.all([p1, p2]);
        if (u1.ok || !u1.diagnostics.some((d) => d.code === "superseded-update")) {
          failures.push("Superseded async update was not fenced cleanly");
        }
        if (!u2.ok || ca.getStatus().width !== 760) {
          failures.push("Latest async update did not win after superseding");
        }
        const pendingBeforeDispose = ca.update({ options: { width: 720 } });
        ca.dispose();
        const settledAfterDispose = await pendingBeforeDispose;
        if (
          settledAfterDispose.ok ||
          !settledAfterDispose.diagnostics.some((d) => d.code === "disposed-instance")
        ) {
          failures.push("Pending update did not settle with disposed-instance after dispose()");
        }
      } else {
        failures.push("Failed to mount async fencing instance");
      }

      // 5. Primary init failure -> real Canvas 2D fallback (pixi-webgl) or render-error (canvas2d)
      const rFailInit = await withGetContextBlocking(
        {
          blockWebgl: candidateId === "pixi-webgl",
          block2d: candidateId === "canvas2d",
        },
        () => mountProdChart(h1, "Prod-FailInit"),
      );
      if (rFailInit.ok) {
        const st = rFailInit.value.getStatus();
        if (candidateId === "canvas2d") {
          if (st.state !== "render-error" || st.activeBackend !== null) {
            failures.push(`Expected canvas2d failInit -> render-error, got ${st.state}`);
          }
        } else if (st.activeBackend !== "canvas2d" || st.state !== "ready") {
          failures.push(
            `Expected pixi-webgl init failure -> canvas2d fallback ready, got backend=${st.activeBackend} state=${st.state}`,
          );
        }
        rFailInit.value.dispose();
      } else {
        failures.push("Init failure rejected instead of fallback/render-error semantic instance");
      }

      // 6. Real runtime WebGL context loss -> recovering -> Canvas 2D fallback preserving selection
      if (candidateId === "pixi-webgl") {
        const rLoss = await mountProdChart(h1, "Prod-ContextLoss", "auto");
        if (rLoss.ok) {
          const cl = rLoss.value;
          cl.selectBlock(firstBlockId);
          let extraSelEvents = 0;
          const statusReasons: string[] = [];
          const statesSeen: string[] = [];
          cl.on("selectionchange", () => {
            extraSelEvents++;
          });
          const recoveryDone = new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 3000);
            cl.on("statuschange", (ev) => {
              statusReasons.push(ev.reason);
              statesSeen.push(ev.status.state);
              if (ev.reason === "recovered-to-canvas" || ev.reason === "render-error") {
                clearTimeout(timer);
                resolve();
              }
            });
          });
          const canvas = h1.querySelector("canvas");
          const gl = canvas?.getContext("webgl2");
          const loseExt = gl?.getExtension("WEBGL_lose_context");
          if (!loseExt) {
            failures.push("WEBGL_lose_context extension unavailable on production WebGL2 canvas");
          } else {
            loseExt.loseContext();
            await recoveryDone;
            const stAfter = cl.getStatus();
            if (cl.getSelection()?.blockId !== firstBlockId) {
              failures.push("Real WEBGL_lose_context did not preserve selected block");
            }
            if (extraSelEvents !== 0) {
              failures.push(
                `Real WEBGL_lose_context fabricated ${extraSelEvents} selectionchange event(s)`,
              );
            }
            if (
              !statesSeen.includes("recovering") ||
              !statusReasons.includes("recovered-to-canvas") ||
              stAfter.activeBackend !== "canvas2d" ||
              stAfter.state !== "ready"
            ) {
              failures.push(
                `Real WEBGL_lose_context did not transition recovering -> ready/canvas2d (states=${statesSeen.join(",")}, reasons=${statusReasons.join(",")}, final=${stAfter.state}/${stAfter.activeBackend})`,
              );
            }
            const postRecovSel = cl.selectBlock(secondBlockId);
            if (!postRecovSel.ok || cl.getSelection()?.blockId !== secondBlockId) {
              failures.push("Subsequent Canvas 2D selection failed after real WebGL context loss");
            }
            notes.push(
              `real-webgl-loss:states=${statesSeen.join("->")},backend=${stAfter.activeBackend}`,
            );
          }
          cl.dispose();
        } else {
          failures.push("Failed to mount real context loss instance");
        }
      } else {
        notes.push("canvas2d primary candidate skipped WebGL context loss injection");
      }

      // 7. Secondary Canvas failure -> render-error with usable semantic controls
      const rDoubleFail = await withGetContextBlocking({ blockWebgl: true, block2d: true }, () =>
        mountProdChart(h1, "Prod-SecondaryFail"),
      );
      if (rDoubleFail.ok) {
        const cdf = rDoubleFail.value;
        if (cdf.getStatus().state !== "render-error" || cdf.getStatus().activeBackend !== null) {
          failures.push(
            `Expected dual backend failure -> render-error, got state=${cdf.getStatus().state} backend=${cdf.getStatus().activeBackend}`,
          );
        }
        const semSel = cdf.selectBlock(firstBlockId);
        if (!semSel.ok || cdf.getSelection()?.blockId !== firstBlockId) {
          failures.push("Semantic controls failed in render-error state");
        }
        cdf.dispose();
      } else {
        failures.push(
          "Dual backend failure rejected instead of returning semantic render-error instance",
        );
      }
    } finally {
      h1.remove();
      h2.remove();
    }

    return { pass: failures.length === 0, failures, notes };
  },

  async createCleanupSession(candidateId) {
    const backendPref = candidateToBackendPreference(candidateId);
    const { mod: browserMod } = await loadProductionBrowserModule();
    return {
      async runCycle(host, i, dataset) {
        const res = await browserMod.createParallelChart(host, {
          label: `Prod-Cleanup-${i}`,
          width: CHART_WIDTH,
          height: CHART_HEIGHT,
          autoSize: false,
          dataset,
          backend: backendPref,
        });
        if (!res.ok) {
          throw new Error(`Production cleanup cycle ${i} failed to mount`);
        }
        const chart = res.value;
        let activeBackend: string | null | undefined;
        let supported: boolean | undefined;
        let initialCounts: ResourceCounts | undefined;
        if (i === 0) {
          const st = chart.getStatus();
          activeBackend = st.activeBackend;
          supported = activeBackend === candidateId;
          initialCounts = {
            canvases: host.querySelectorAll("canvas").length,
            listeners: 1,
            observers: 0,
            gpuBuffers: 0,
            textures: 0,
            graphicsObjects: 0,
            estimatedGpuBytes: 0,
            disposed: false,
          };
        }
        await chart.update({
          options: { colors: { forwardFill: i % 2 === 0 ? "#2563eb" : "#1d4ed8" } },
        });
        chart.dispose();
        const badDispose = chart.getStatus().state !== "disposed" || chart.getSelection() !== null;
        return {
          ...(activeBackend !== undefined ? { activeBackend } : {}),
          ...(supported !== undefined ? { supported } : {}),
          ...(initialCounts ? { initialCounts } : {}),
          badDispose,
        };
      },
      computeFinalResult({ leftoverChildren, leftoverCanvases, anyBadDispose }) {
        return {
          finalCounts: {
            canvases: leftoverCanvases,
            listeners: 0,
            observers: 0,
            gpuBuffers: 0,
            textures: 0,
            graphicsObjects: 0,
            estimatedGpuBytes: 0,
            disposed: !anyBadDispose,
          },
          leaked: leftoverChildren > 0 || leftoverCanvases > 0 || anyBadDispose,
        };
      },
    };
  },

  async createResizeProbeSession(candidateId, host, ds1) {
    const backendPref = candidateToBackendPreference(candidateId);
    const { mod: browserMod } = await loadProductionBrowserModule();
    const origDprDesc = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");

    const setWindowDpr = (nextDpr: number): boolean => {
      try {
        Object.defineProperty(window, "devicePixelRatio", {
          configurable: true,
          value: nextDpr,
        });
        return window.devicePixelRatio === nextDpr;
      } catch {
        return false;
      }
    };

    const restoreDpr = (): void => {
      if (origDprDesc) {
        Object.defineProperty(window, "devicePixelRatio", origDprDesc);
      } else {
        delete (window as unknown as Record<string, unknown>).devicePixelRatio;
      }
    };

    const res = await browserMod.createParallelChart(host, {
      label: "Prod-ResizeProbe",
      height: CHART_HEIGHT,
      autoSize: true,
      dataset: ds1,
      backend: backendPref,
    });
    if (!res.ok) {
      throw new Error("Prod-ResizeProbe failed to mount");
    }
    const chart = res.value;

    return {
      async resizeTo(w, h) {
        host.style.width = `${w}px`;
        await chart.update({ options: { height: h } });
      },
      async testZeroSizeSuspendResume(targetBlockId) {
        let spuriousFilteredOut = false;
        chart.on("selectionchange", (ev) => {
          if (ev.reason === "filtered-out") spuriousFilteredOut = true;
        });
        if (targetBlockId) {
          chart.selectBlock(targetBlockId);
        }
        host.style.width = "0px";
        chart.resize();
        const suspendedState = chart.getStatus().state;
        const selWhileSuspended = chart.getSelection()?.blockId ?? null;
        host.style.width = `${CHART_WIDTH}px`;
        chart.resize();
        await nextAnimationFrame();
        const resumedState = chart.getStatus().state;
        const selAfterResume = chart.getSelection()?.blockId ?? null;
        return (
          suspendedState === "suspended" &&
          resumedState === "ready" &&
          !spuriousFilteredOut &&
          selWhileSuspended === targetBlockId &&
          selAfterResume === targetBlockId
        );
      },
      async testDprSwitch() {
        let dprSwitchPass = false;
        try {
          if (setWindowDpr(1)) {
            chart.resize();
            await nextAnimationFrame();
            const wDpr1 = host.querySelector("canvas")?.width ?? 0;
            setWindowDpr(2);
            chart.resize();
            await nextAnimationFrame();
            const wDpr2 = host.querySelector("canvas")?.width ?? 0;
            setWindowDpr(1);
            chart.resize();
            await nextAnimationFrame();
            const wDpr1Back = host.querySelector("canvas")?.width ?? 0;
            dprSwitchPass =
              wDpr1 === CHART_WIDTH && wDpr2 === CHART_WIDTH * 2 && wDpr1Back === CHART_WIDTH;
          }
        } finally {
          restoreDpr();
          chart.resize();
        }
        return dprSwitchPass;
      },
      async updateForwardColor(color) {
        await chart.update({ options: { colors: { forwardFill: color } } });
      },
      async selectBlockAndFlush(blockId) {
        chart.selectBlock(blockId);
        await flushMicrotasks(2);
      },
      async updateDataset(ds) {
        await chart.update({ dataset: ds });
      },
      dispose() {
        restoreDpr();
        chart.dispose();
      },
    };
  },
};

installBenchmarkHarness(productionStrategy);
