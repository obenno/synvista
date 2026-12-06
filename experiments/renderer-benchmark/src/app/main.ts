import {
  prepareDataset,
  type ParallelGeometry,
  type PreparedDataset,
  type SyntenyDataset,
} from "@synvista/core";
import {
  DEFAULT_RENDER_STYLE,
  buildRepresentativeProbes,
  evaluateRasterAgainstOracle,
} from "../oracle.js";
import { createBenchmarkChartController } from "../semantic-controller.js";
import type {
  ActionTraceStep,
  BenchmarkChartController,
  CandidateId,
  ChartStatus,
  FailureInjectionHooks,
  PanZoomFrame,
  ProbePoint,
  RasterCheckResult,
  RenderState,
  RendererAdapter,
  RendererCapabilities,
  ResourceCounts,
  StageTimingBreakdown,
  SynvistaBenchApi,
  WorkloadScenarioSpec,
} from "../types.js";
import {
  SCENARIO_CATALOG,
  buildDotCloud,
  buildSyntheticDataset,
  getScenarioSpec,
} from "../workloads.js";

declare const __SYNVISTA_CORE_PREPARE_SHA256__: string | undefined;

interface InstrumentedAdapter extends RendererAdapter {
  getLastGeometryPrepMs?(): number;
}

interface SynvistaBenchExtras {
  getProbes(chartIndex: 0 | 1): ProbePoint[];
  getSelection(chartIndex: 0 | 1): {
    readonly datasetId: string;
    readonly revision: string;
    readonly blockId: string;
  } | null;
  getDatasetCounts(chartIndex: 0 | 1): {
    readonly datasetId: string;
    readonly blockCount: number;
    readonly observationCount: number;
    readonly eligibleBlockCount: number;
  } | null;
  evaluateRaster(chartIndex: 0 | 1): Promise<RasterCheckResult>;
  runCalibrationFlash(
    delayMs: number,
    colorHex: string,
  ): Promise<{
    readonly inputMarkMs: number;
    readonly commitMarkMs: number;
    readonly rafAfterMs: number;
  }>;
  runLifecycleGate(candidateId: CandidateId): Promise<{
    readonly pass: boolean;
    readonly failures: string[];
    readonly notes: string[];
  }>;
  runCleanupCycles(
    candidateId: CandidateId,
    cycles: number,
    scenarioId?: string,
  ): Promise<{
    readonly cycles: number;
    readonly initialCounts: ResourceCounts;
    readonly finalCounts: ResourceCounts;
    readonly leaked: boolean;
    readonly heapSamplesBytes: number[];
  }>;
  runResizeAndUpdateProbe(
    candidateId: CandidateId,
    scenarioId?: string,
  ): Promise<{
    readonly resizeSamplesMs: number[];
    readonly styleUpdateSamplesMs: number[];
    readonly selectionUpdateSamplesMs: number[];
    readonly dataUpdateSamplesMs: number[];
    readonly zeroSizeResumePass: boolean;
    readonly dprSwitchPass: boolean;
    readonly longTaskCount: number;
  }>;
  getCorePrepareHash(): string | null;
  getAvailableScenarios(): string[];
  getLongTaskCount(): number;
  resetLongTaskCount(): void;
}

declare global {
  interface Window {
    __synvistaBench: SynvistaBenchApi;
    __synvistaBenchExtras: SynvistaBenchExtras;
  }
}

interface PerfWithMemory extends Performance {
  readonly memory?: {
    readonly usedJSHeapSize: number;
  };
}

const CHART_WIDTH = 800;
const CHART_HEIGHT = 400;

// Dynamic candidate loaders ensure clean production code splitting per candidate
const loadedModuleCache = new Map<string, Promise<unknown>>();

async function loadCandidateAdapter(candidateId: CandidateId): Promise<{
  adapter: InstrumentedAdapter;
  loadMs: number;
}> {
  const start = performance.now();
  if (candidateId === "canvas2d") {
    let p = loadedModuleCache.get("canvas2d");
    if (!p) {
      p = import("../candidates/canvas2d.js");
      loadedModuleCache.set("canvas2d", p);
    }
    const mod = (await p) as typeof import("../candidates/canvas2d.js");
    return { adapter: mod.createCanvas2DAdapter(), loadMs: performance.now() - start };
  }
  if (candidateId === "zrender-canvas") {
    let p = loadedModuleCache.get("zrender-canvas");
    if (!p) {
      p = import("../candidates/zrender-canvas.js");
      loadedModuleCache.set("zrender-canvas", p);
    }
    const mod = (await p) as typeof import("../candidates/zrender-canvas.js");
    return { adapter: mod.createZRenderCanvasAdapter(), loadMs: performance.now() - start };
  }
  let p = loadedModuleCache.get("pixi-gpu");
  if (!p) {
    p = import("../candidates/pixi-gpu.js");
    loadedModuleCache.set("pixi-gpu", p);
  }
  const mod = (await p) as typeof import("../candidates/pixi-gpu.js");
  return { adapter: mod.createPixiGpuAdapter(candidateId), loadMs: performance.now() - start };
}

async function preloadAdapterFactory(candidateId: CandidateId): Promise<{
  factory: (id: CandidateId) => InstrumentedAdapter;
  fallbackFactory: () => InstrumentedAdapter;
  coldModuleLoadMs: number;
}> {
  const start = performance.now();
  const canvasModPromise =
    loadedModuleCache.get("canvas2d") ??
    (() => {
      const p = import("../candidates/canvas2d.js");
      loadedModuleCache.set("canvas2d", p);
      return p;
    })();
  const canvasMod = (await canvasModPromise) as typeof import("../candidates/canvas2d.js");

  let zrenderMod: typeof import("../candidates/zrender-canvas.js") | null = null;
  let pixiMod: typeof import("../candidates/pixi-gpu.js") | null = null;

  if (candidateId === "zrender-canvas") {
    const p =
      loadedModuleCache.get("zrender-canvas") ??
      (() => {
        const next = import("../candidates/zrender-canvas.js");
        loadedModuleCache.set("zrender-canvas", next);
        return next;
      })();
    zrenderMod = (await p) as typeof import("../candidates/zrender-canvas.js");
  } else if (
    candidateId === "pixi-webgl" ||
    candidateId === "pixi-webgl-corrective" ||
    candidateId === "pixi-webgpu"
  ) {
    const p =
      loadedModuleCache.get("pixi-gpu") ??
      (() => {
        const next = import("../candidates/pixi-gpu.js");
        loadedModuleCache.set("pixi-gpu", next);
        return next;
      })();
    pixiMod = (await p) as typeof import("../candidates/pixi-gpu.js");
  }

  const coldModuleLoadMs = performance.now() - start;

  const factory = (id: CandidateId): InstrumentedAdapter => {
    if (id === "canvas2d") return canvasMod.createCanvas2DAdapter();
    if (id === "zrender-canvas" && zrenderMod) return zrenderMod.createZRenderCanvasAdapter();
    if (
      (id === "pixi-webgl" || id === "pixi-webgl-corrective" || id === "pixi-webgpu") &&
      pixiMod
    ) {
      return pixiMod.createPixiGpuAdapter(id);
    }
    return canvasMod.createCanvas2DAdapter();
  };

  return {
    factory,
    fallbackFactory: () => canvasMod.createCanvas2DAdapter(),
    coldModuleLoadMs,
  };
}

function nextAnimationFrame(): Promise<number> {
  return new Promise((resolve) => requestAnimationFrame((ts) => resolve(ts)));
}

function getHeapUsedBytes(): number | null {
  const mem = (performance as PerfWithMemory).memory;
  return mem && typeof mem.usedJSHeapSize === "number" ? mem.usedJSHeapSize : null;
}

let longTaskCount = 0;
if (typeof PerformanceObserver !== "undefined") {
  try {
    const obs = new PerformanceObserver((list) => {
      longTaskCount += list.getEntries().length;
    });
    obs.observe({ entryTypes: ["longtask"] });
  } catch {
    // longtask observer not supported in all browsers (e.g. Firefox)
  }
}

interface MountedChartSlot {
  controller: BenchmarkChartController;
  adapter: InstrumentedAdapter | null;
  capabilities: RendererCapabilities;
  dpr: number;
  probes: ProbePoint[];
  datasetId: string;
  blockCount: number;
  observationCount: number;
}

const slots: [MountedChartSlot | null, MountedChartSlot | null] = [null, null];

function getChartContainer(index: 0 | 1): HTMLElement {
  const el = document.getElementById(`chart-${index}`);
  if (!el) throw new Error(`Missing chart container #chart-${index}`);
  return el;
}

function setSummaryText(text: string): void {
  const el = document.getElementById("bench-summary");
  if (el) el.textContent = text;
}

function uint8ToBase64(bytes: Uint8Array | Uint8ClampedArray): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
}

function readRgbaFromCanvas(canvas: HTMLCanvasElement): {
  widthPx: number;
  heightPx: number;
  data: Uint8ClampedArray;
} {
  const widthPx = canvas.width;
  const heightPx = canvas.height;
  if (widthPx <= 0 || heightPx <= 0) {
    return { widthPx: 0, heightPx: 0, data: new Uint8ClampedArray(0) };
  }

  // Try direct 2D context first; for WebGL/WebGPU canvases (which return null for getContext("2d")),
  // draw onto a temporary 2D readback canvas (works cleanly with preserveDrawingBuffer: true).
  const ctx2d = canvas.getContext("2d");
  if (ctx2d) {
    const img = ctx2d.getImageData(0, 0, widthPx, heightPx);
    return { widthPx, heightPx, data: img.data };
  }

  const tmp = document.createElement("canvas");
  tmp.width = widthPx;
  tmp.height = heightPx;
  const tmpCtx = tmp.getContext("2d");
  if (!tmpCtx) {
    throw new Error("Unable to acquire 2D readback context for GPU canvas");
  }
  tmpCtx.drawImage(canvas, 0, 0, widthPx, heightPx);
  const img = tmpCtx.getImageData(0, 0, widthPx, heightPx);
  tmp.width = 0;
  tmp.height = 0;
  return { widthPx, heightPx, data: img.data };
}

function getLatestMarkTime(name: string): number | null {
  const entries = performance.getEntriesByName(name, "mark");
  if (entries.length === 0) return null;
  return entries[entries.length - 1]!.startTime;
}

function prepareDatasetMeasured(dataset: SyntenyDataset): {
  prepared: PreparedDataset;
  validateDetachMs: number;
  fingerprintMs: number;
  indexBuildMs: number;
  summaryMs: number;
  validatedSnapshotTimeMs: number;
} {
  performance.clearMarks("synvista:validated-snapshot");
  performance.clearMarks("synvista:fingerprint-done");
  performance.clearMarks("synvista:indexes-done");
  performance.clearMarks("synvista:summary-done");

  const tStart = performance.now();
  const res = prepareDataset(dataset);
  const tEnd = performance.now();
  if (!res.ok) {
    throw new Error(`prepareDataset failed: ${JSON.stringify(res.diagnostics.slice(0, 3))}`);
  }

  const tValidated = getLatestMarkTime("synvista:validated-snapshot");
  const tFp = getLatestMarkTime("synvista:fingerprint-done");
  const tIdx = getLatestMarkTime("synvista:indexes-done");
  const tSum = getLatestMarkTime("synvista:summary-done");

  if (tValidated !== null && tFp !== null && tIdx !== null && tSum !== null) {
    return {
      prepared: res.value,
      validateDetachMs: Math.max(0, tValidated - tStart),
      fingerprintMs: Math.max(0, tFp - tValidated),
      indexBuildMs: Math.max(0, tIdx - tFp),
      summaryMs: Math.max(0, tSum - tIdx),
      validatedSnapshotTimeMs: tValidated,
    };
  }

  return {
    prepared: res.value,
    validateDetachMs: 0,
    fingerprintMs: 0,
    indexBuildMs: tEnd - tStart,
    summaryMs: 0,
    validatedSnapshotTimeMs: tStart,
  };
}

function wrapAdapterForTiming(
  inner: InstrumentedAdapter,
  isPrimary: boolean,
  metrics: {
    initMs: number;
    drawSubmitMs: number;
    geometryPrepMs: number;
    primaryCaps: RendererCapabilities | null;
    lastCaps: RendererCapabilities | null;
    activeAdapterRef: { current: InstrumentedAdapter | null };
  },
): InstrumentedAdapter {
  const wrapped: InstrumentedAdapter = {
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
    dispose() {
      inner.dispose();
    },
    getLastGeometryPrepMs() {
      return inner.getLastGeometryPrepMs?.() ?? 0;
    },
  };
  return wrapped;
}

const fetchedDatasetCache = new Map<string, SyntenyDataset>();

async function resolveScenarioDataset(spec: WorkloadScenarioSpec): Promise<SyntenyDataset> {
  if (spec.kind === "synthetic") {
    return buildSyntheticDataset(spec);
  }
  const cached = fetchedDatasetCache.get(spec.id);
  if (cached) {
    return cached;
  }

  let endpoint: string;
  if (spec.kind === "reference-compact") {
    if (!spec.compactCaseId || !spec.compactVariant) {
      throw new Error(`Compact scenario ${spec.id} is missing compactCaseId or compactVariant`);
    }
    endpoint = `./api/compact-reference/${encodeURIComponent(spec.compactCaseId)}/${encodeURIComponent(spec.compactVariant)}`;
  } else if (spec.kind === "reference-full") {
    if (!spec.fullVariant) {
      throw new Error(`Full reference scenario ${spec.id} is missing fullVariant`);
    }
    endpoint = `./api/full-reference/${encodeURIComponent(spec.fullVariant)}`;
  } else {
    throw new Error(`Unsupported scenario kind for ${spec.id}`);
  }

  const resp = await fetch(endpoint, { cache: "no-store" });
  if (!resp.ok) {
    throw new Error(
      `Failed to fetch reference dataset for scenario "${spec.id}" from ${endpoint}: HTTP ${resp.status}`,
    );
  }
  const ds = (await resp.json()) as SyntenyDataset;
  fetchedDatasetCache.set(spec.id, ds);
  return ds;
}

function disposeAllSlots(): void {
  for (let i = 0; i < 2; i++) {
    const slot = slots[i];
    if (slot) {
      slot.controller.dispose();
      slots[i] = null;
    }
    const container = document.getElementById(`chart-${i}`);
    if (container) container.replaceChildren();
  }
}

const benchApi: SynvistaBenchApi = {
  version: "0.1.0",

  async mountScene(config) {
    disposeAllSlots();

    const dpr = config.dpr ?? 2;
    const sharedPrepared = config.sharedPreparedDataset ?? true;
    const spec = getScenarioSpec(config.scenarioId);
    const dataset0 = config.datasetOverride0 ?? (await resolveScenarioDataset(spec));
    const dataset1 =
      config.datasetOverride1 ??
      (sharedPrepared || spec.kind !== "synthetic"
        ? dataset0
        : buildSyntheticDataset({ ...spec, seed: spec.seed + 1000 }));

    const { factory, fallbackFactory, coldModuleLoadMs } = await preloadAdapterFactory(
      config.candidateId,
    );

    performance.clearMarks("synvista:mount-start");
    performance.clearMarks("synvista:mount-commit");
    const tMountStart = performance.now();
    performance.mark("synvista:mount-start");

    const prep0 = prepareDatasetMeasured(dataset0);
    let validateDetachMs = prep0.validateDetachMs;
    let fingerprintMs = prep0.fingerprintMs;
    let indexBuildMs = prep0.indexBuildMs;
    let summaryMs = prep0.summaryMs;

    let prepared1: PreparedDataset = prep0.prepared;
    if (!sharedPrepared) {
      const prep1 = prepareDatasetMeasured(dataset1);
      validateDetachMs += prep1.validateDetachMs;
      fingerprintMs += prep1.fingerprintMs;
      indexBuildMs += prep1.indexBuildMs;
      summaryMs += prep1.summaryMs;
      prepared1 = prep1.prepared;
    }

    const mountMetrics0 = {
      initMs: 0,
      drawSubmitMs: 0,
      geometryPrepMs: 0,
      primaryCaps: null as RendererCapabilities | null,
      lastCaps: null as RendererCapabilities | null,
      activeAdapterRef: { current: null as InstrumentedAdapter | null },
    };
    const mountMetrics1 = {
      initMs: 0,
      drawSubmitMs: 0,
      geometryPrepMs: 0,
      primaryCaps: null as RendererCapabilities | null,
      lastCaps: null as RendererCapabilities | null,
      activeAdapterRef: { current: null as InstrumentedAdapter | null },
    };

    const initTimings0 = { layoutMs: 0, semanticControlsMs: 0 };
    const initTimings1 = { layoutMs: 0, semanticControlsMs: 0 };

    const res0 = await createBenchmarkChartController(getChartContainer(0), {
      instanceId: "bench-chart-0",
      label: `Chart 0 (${config.candidateId} / ${config.scenarioId})`,
      width: CHART_WIDTH,
      height: CHART_HEIGHT,
      dpr,
      dataset: prep0.prepared,
      candidateId: config.candidateId,
      adapterFactory: (id) => wrapAdapterForTiming(factory(id), true, mountMetrics0),
      fallbackAdapterFactory: () => wrapAdapterForTiming(fallbackFactory(), false, mountMetrics0),
      onInitTimings: (t) => {
        initTimings0.layoutMs = t.layoutMs;
        initTimings0.semanticControlsMs = t.semanticControlsMs;
      },
      ...(config.failureHooks0 ? { failureHooks: config.failureHooks0 } : {}),
    });

    const res1 = await createBenchmarkChartController(getChartContainer(1), {
      instanceId: "bench-chart-1",
      label: `Chart 1 (${config.candidateId} / ${config.scenarioId})`,
      width: CHART_WIDTH,
      height: CHART_HEIGHT,
      dpr,
      dataset: prepared1,
      candidateId: config.candidateId,
      adapterFactory: (id) => wrapAdapterForTiming(factory(id), true, mountMetrics1),
      fallbackAdapterFactory: () => wrapAdapterForTiming(fallbackFactory(), false, mountMetrics1),
      onInitTimings: (t) => {
        initTimings1.layoutMs = t.layoutMs;
        initTimings1.semanticControlsMs = t.semanticControlsMs;
      },
      ...(config.failureHooks1 ? { failureHooks: config.failureHooks1 } : {}),
    });

    if (!res0.ok || !res0.value) {
      throw new Error(`Chart 0 mount failed: ${JSON.stringify(res0.diagnostics)}`);
    }
    if (!res1.ok || !res1.value) {
      res0.value.dispose();
      throw new Error(`Chart 1 mount failed: ${JSON.stringify(res1.diagnostics)}`);
    }

    const tCommit = performance.now();
    performance.mark("synvista:mount-commit");
    await nextAnimationFrame();
    const tPresented = performance.now();

    const rendererInitMs = mountMetrics0.initMs + mountMetrics1.initMs;
    const geometryPrepMs = mountMetrics0.geometryPrepMs + mountMetrics1.geometryPrepMs;
    const drawSubmitMs = mountMetrics0.drawSubmitMs + mountMetrics1.drawSubmitMs;
    const layoutMs = initTimings0.layoutMs + initTimings1.layoutMs;
    const semanticControlsMs = initTimings0.semanticControlsMs + initTimings1.semanticControlsMs;

    const defaultCaps = (id: CandidateId, status: ChartStatus): RendererCapabilities => ({
      candidateId: id,
      requestedBackend: id,
      activeBackend: status.activeBackend,
      hardwareAccelerated: null,
      webglRenderer: null,
      webglVendor: null,
      webgpuAdapterInfo: null,
      supported: status.activeBackend !== null,
      unsupportedReason: status.activeBackend === null ? "No active backend" : null,
    });

    const resolveReportedCaps = (
      id: CandidateId,
      status: ChartStatus,
      metrics: typeof mountMetrics0,
    ): RendererCapabilities => {
      if (metrics.primaryCaps) {
        return {
          ...metrics.primaryCaps,
          activeBackend: status.activeBackend,
        };
      }
      if (metrics.lastCaps) {
        return {
          ...metrics.lastCaps,
          candidateId: id,
          requestedBackend: id,
          activeBackend: status.activeBackend,
        };
      }
      return defaultCaps(id, status);
    };

    const status0 = res0.value.getStatus();
    const status1 = res1.value.getStatus();
    const capabilities0 = resolveReportedCaps(config.candidateId, status0, mountMetrics0);
    const capabilities1 = resolveReportedCaps(config.candidateId, status1, mountMetrics1);

    const geom0 = res0.value.getGeometry();
    const geom1 = res1.value.getGeometry();

    slots[0] = {
      controller: res0.value,
      adapter: mountMetrics0.activeAdapterRef.current,
      capabilities: capabilities0,
      dpr,
      probes: geom0 ? buildRepresentativeProbes(geom0, spec.seed + 17) : [],
      datasetId: dataset0.datasetId,
      blockCount: dataset0.blocks.length,
      observationCount: dataset0.observations.length,
    };
    slots[1] = {
      controller: res1.value,
      adapter: mountMetrics1.activeAdapterRef.current,
      capabilities: capabilities1,
      dpr,
      probes: geom1 ? buildRepresentativeProbes(geom1, spec.seed + 31) : [],
      datasetId: dataset1.datasetId,
      blockCount: dataset1.blocks.length,
      observationCount: dataset1.observations.length,
    };

    const stageTimings: StageTimingBreakdown = {
      parseMs: 0,
      validateDetachMs,
      fingerprintMs,
      indexBuildMs,
      summaryMs,
      layoutMs,
      geometryPrepMs,
      rendererInitMs,
      drawSubmitMs,
      semanticControlsMs,
      presentationMs: Math.max(0, tPresented - tCommit),
      firstUsableDisplayFromValidatedMs: Math.max(0, tPresented - prep0.validatedSnapshotTimeMs),
      firstUsableDisplayRawMs: Math.max(0, tPresented - tMountStart),
      coldModuleLoadMs,
    };

    setSummaryText(
      `candidate=${config.candidateId} active=${status0.activeBackend ?? "none"} ` +
        `scenario=${config.scenarioId} dpr=${dpr} blocks=${status0.eligibleBlockCount} ` +
        `fromValidated=${stageTimings.firstUsableDisplayFromValidatedMs?.toFixed(1)}ms`,
    );

    return {
      stageTimings,
      capabilities0,
      capabilities1,
      status0,
      status1,
    };
  },

  async runInteractionStep(step: ActionTraceStep) {
    const slot = slots[step.chartIndex];
    if (!slot) {
      throw new Error(`Chart ${step.chartIndex} is not mounted`);
    }
    const ctrl = slot.controller;
    const markSuffix = step.stepId !== undefined ? `-${step.stepId}` : "";
    const startMark = `synvista:action-start${markSuffix}`;
    const commitMark = `synvista:action-commit${markSuffix}`;

    performance.clearMarks(startMark);
    performance.clearMarks(commitMark);
    performance.mark(startMark);
    const t0 = performance.now();

    switch (step.kind) {
      case "hover":
        await ctrl.hoverAt(step.x ?? 4, step.y ?? 4);
        break;
      case "select-pointer":
        await ctrl.clickAt(step.x ?? 4, step.y ?? 4);
        break;
      case "select-keyboard": {
        const container = getChartContainer(step.chartIndex);
        const selectEl = container.querySelector("select");
        if (!selectEl) {
          throw new Error(`Missing accessible <select> in chart ${step.chartIndex}`);
        }
        selectEl.value = step.targetBlockId ?? "";
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
        break;
      }
      case "select-api":
      case "noop-select":
        if (step.targetBlockId !== null) {
          ctrl.selectBlock(step.targetBlockId, "api");
        } else {
          ctrl.clearSelection("api");
        }
        break;
      case "clear":
        ctrl.clearSelection("api");
        break;
      case "noop-update":
        await ctrl.update({});
        break;
    }

    const semanticCommitMs = performance.now() - t0;
    performance.mark(commitMark);

    let framePresentedMs: number | null = null;
    if (step.waitForFrame) {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 0);
        });
      });
      framePresentedMs = performance.now() - t0;
    }

    return {
      semanticCommitMs,
      framePresentedMs,
      selectedBlockId: ctrl.getSelection()?.blockId ?? null,
      hoveredBlockId: ctrl.getHoveredBlockId(),
      status: ctrl.getStatus(),
    };
  },

  async runCorrectnessProbe(chartIndex, probes) {
    const slot = slots[chartIndex];
    if (!slot) {
      throw new Error(`Chart ${chartIndex} is not mounted`);
    }
    const failures: Array<{ readonly probe: ProbePoint; readonly actualBlockId: string | null }> =
      [];

    for (const probe of probes) {
      let actual: string | null = null;
      if (slot.adapter) {
        actual = await slot.adapter.pick(probe.x, probe.y);
      } else {
        actual = await slot.controller.hoverAt(probe.x, probe.y);
      }
      if (actual !== probe.expectedBlockId) {
        failures.push({ probe, actualBlockId: actual });
      }
    }
    return { failures };
  },

  async readCanvasPixels(chartIndex) {
    const slot = slots[chartIndex];
    if (!slot) {
      throw new Error(`Chart ${chartIndex} is not mounted`);
    }
    const canvas =
      slot.adapter?.getCanvas?.() ?? getChartContainer(chartIndex).querySelector("canvas");
    if (!canvas) {
      throw new Error(`No canvas element found for chart ${chartIndex}`);
    }
    const { widthPx, heightPx, data } = readRgbaFromCanvas(canvas);
    return {
      widthPx,
      heightPx,
      dpr: slot.dpr,
      rgbaBase64: uint8ToBase64(data),
    };
  },

  getGeometry(chartIndex) {
    return slots[chartIndex]?.controller.getGeometry() ?? null;
  },

  getStatus(chartIndex) {
    return slots[chartIndex]?.controller.getStatus() ?? null;
  },

  getResourceCounts(chartIndex) {
    return slots[chartIndex]?.controller.getResourceCounts() ?? null;
  },

  async simulateContextLoss(chartIndex) {
    const slot = slots[chartIndex];
    if (!slot) return null;
    const res = await slot.controller.simulateContextLoss();
    return res.value ?? slot.controller.getStatus();
  },

  async runExploratoryDots(candidateId, count, seed = 2026) {
    const dots = buildDotCloud(count, seed);
    const { adapter } = await loadCandidateAdapter(candidateId);
    const sandbox = document.getElementById("lifecycle-sandbox")!;
    const host = document.createElement("div");
    host.style.width = `${CHART_WIDTH}px`;
    host.style.height = `${CHART_HEIGHT}px`;
    sandbox.appendChild(host);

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

  async runExploratoryPanZoom(frames: readonly PanZoomFrame[]) {
    const slot = slots[0];
    if (!slot?.adapter?.setTransform) {
      return { frameIntervalsMs: [] };
    }
    const intervals: number[] = [];
    let prev = performance.now();
    for (const frame of frames) {
      await slot.adapter.setTransform(frame.tx, frame.ty, frame.scale);
      await nextAnimationFrame();
      const now = performance.now();
      intervals.push(now - prev);
      prev = now;
    }
    // Restore identity transform
    await slot.adapter.setTransform(0, 0, 1);
    return { frameIntervalsMs: intervals };
  },

  disposeAll() {
    disposeAllSlots();
    setSummaryText("Disposed");
  },
};

const benchExtras: SynvistaBenchExtras = {
  getProbes(chartIndex) {
    return slots[chartIndex]?.probes ?? [];
  },

  getSelection(chartIndex) {
    return slots[chartIndex]?.controller.getSelection() ?? null;
  },

  getDatasetCounts(chartIndex) {
    const slot = slots[chartIndex];
    if (!slot) return null;
    return {
      datasetId: slot.datasetId,
      blockCount: slot.blockCount,
      observationCount: slot.observationCount,
      eligibleBlockCount: slot.controller.getStatus().eligibleBlockCount,
    };
  },

  async evaluateRaster(chartIndex) {
    const slot = slots[chartIndex];
    if (!slot) {
      throw new Error(`Chart ${chartIndex} is not mounted`);
    }
    const geometry = slot.controller.getGeometry();
    if (!geometry) {
      throw new Error(`Chart ${chartIndex} has no geometry`);
    }
    const canvas =
      slot.adapter?.getCanvas?.() ?? getChartContainer(chartIndex).querySelector("canvas");
    if (!canvas) {
      throw new Error(`Chart ${chartIndex} has no canvas`);
    }
    const { widthPx, heightPx, data } = readRgbaFromCanvas(canvas);
    return evaluateRasterAgainstOracle(
      data,
      widthPx,
      heightPx,
      slot.dpr,
      geometry,
      DEFAULT_RENDER_STYLE,
    );
  },

  async runCalibrationFlash(delayMs: number, colorHex: string) {
    const calCanvas = document.getElementById("calibration-canvas") as HTMLCanvasElement | null;
    if (!calCanvas) throw new Error("Missing #calibration-canvas");
    const ctx = calCanvas.getContext("2d");
    if (!ctx) throw new Error("Missing 2D context for #calibration-canvas");

    performance.clearMarks("synvista:cal-input");
    performance.clearMarks("synvista:cal-commit");

    const inputMarkMs = performance.now();
    performance.mark("synvista:cal-input");

    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    const commitMarkMs = performance.now();
    performance.mark("synvista:cal-commit");
    ctx.fillStyle = colorHex;
    ctx.fillRect(0, 0, calCanvas.width, calCanvas.height);

    await nextAnimationFrame();
    const rafAfterMs = performance.now();
    return { inputMarkMs, commitMarkMs, rafAfterMs };
  },

  async runLifecycleGate(candidateId: CandidateId) {
    const failures: string[] = [];
    const notes: string[] = [];
    const { factory, fallbackFactory } = await preloadAdapterFactory(candidateId);
    const sandbox = document.getElementById("lifecycle-sandbox")!;

    const makeHost = (): HTMLDivElement => {
      const div = document.createElement("div");
      div.style.width = `${CHART_WIDTH}px`;
      div.style.height = `${CHART_HEIGHT}px`;
      sandbox.appendChild(div);
      return div;
    };

    const baseDs = buildSyntheticDataset({
      ...getScenarioSpec("synth-100-cross50"),
      ribbonCount: 20,
      seed: 9101,
    });
    const rev2Ds: SyntenyDataset = { ...baseDs, revision: "rev-lifecycle-2" };
    const removedBlockDs: SyntenyDataset = {
      ...baseDs,
      revision: "rev-lifecycle-3",
      blocks: baseDs.blocks.slice(1),
      memberships: baseDs.memberships.filter((m) => m.blockId !== baseDs.blocks[0]!.id),
    };
    const otherDs: SyntenyDataset = {
      ...baseDs,
      datasetId: "lifecycle-other-dataset",
      revision: "rev-other-1",
    };

    const h1 = makeHost();
    const h2 = makeHost();

    try {
      // 1. Mount two instances and verify no-op update, selection/revision continuity, invalid update preservation
      const r0 = await createBenchmarkChartController(h1, {
        label: "Lifecycle-0",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        dpr: 2,
        dataset: baseDs,
        candidateId,
        adapterFactory: factory,
        fallbackAdapterFactory: fallbackFactory,
      });
      const r1 = await createBenchmarkChartController(h2, {
        label: "Lifecycle-1",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        dpr: 2,
        dataset: baseDs,
        candidateId,
        adapterFactory: factory,
        fallbackAdapterFactory: fallbackFactory,
      });

      if (!r0.ok || !r0.value || !r1.ok || !r1.value) {
        failures.push("Failed to mount lifecycle test instances");
        return { pass: false, failures, notes };
      }

      const c0 = r0.value;
      const c1 = r1.value;
      const firstBlockId = baseDs.blocks[0]!.id;
      const secondBlockId = baseDs.blocks[1]!.id;

      const selEvents: Array<{ blockId: string | null; reason: string }> = [];
      c0.on("selectionchange", (ev) => selEvents.push({ blockId: ev.blockId, reason: ev.reason }));

      // No-op update
      const genBeforeNoop = c0.getStatus().generation;
      const noopRes = await c0.update({});
      if (!noopRes.ok || c0.getStatus().generation !== genBeforeNoop) {
        failures.push("No-op update mutated generation or failed");
      }

      // Selection continuity: select -> revision-refresh -> filtered-out -> select -> block-removed -> select -> dataset-replaced
      c0.selectBlock(firstBlockId, "api");
      await c0.update({ dataset: rev2Ds });
      if (
        c0.getSelection()?.blockId !== firstBlockId ||
        selEvents[selEvents.length - 1]?.reason !== "revision-refresh"
      ) {
        failures.push("Selection continuity failed on revision-refresh");
      }

      await c0.update({ visibleBlockIds: [secondBlockId] });
      if (
        c0.getSelection() !== null ||
        selEvents[selEvents.length - 1]?.reason !== "filtered-out"
      ) {
        failures.push("Selection continuity failed on filtered-out");
      }

      await c0.update({ visibleBlockIds: null });
      c0.selectBlock(firstBlockId, "api");
      await c0.update({ dataset: removedBlockDs });
      if (
        c0.getSelection() !== null ||
        selEvents[selEvents.length - 1]?.reason !== "block-removed"
      ) {
        failures.push("Selection continuity failed on block-removed");
      }

      c0.selectBlock(secondBlockId, "api");
      await c0.update({ dataset: otherDs });
      if (
        c0.getSelection() !== null ||
        selEvents[selEvents.length - 1]?.reason !== "dataset-replaced"
      ) {
        failures.push("Selection continuity failed on dataset-replaced");
      }

      // Invalid update preservation
      c0.selectBlock(secondBlockId, "api");
      const genBeforeInvalid = c0.getStatus().generation;
      const invalidRes = await c0.update({ style: { forwardFill: "not-a-hex" } });
      if (
        invalidRes.ok ||
        c0.getStatus().generation !== genBeforeInvalid ||
        c0.getSelection()?.blockId !== secondBlockId
      ) {
        failures.push("Invalid update did not preserve prior committed state/selection");
      }

      // 2. Disposal in 0-then-1 order (c1 must stay functional after c0.dispose())
      c0.dispose();
      const c1Sel = c1.selectBlock(firstBlockId, "api");
      if (!c1Sel.ok || c1.getSelection()?.blockId !== firstBlockId) {
        failures.push("Surviving instance c1 failed after c0 disposal (0-then-1 order)");
      }
      c1.dispose();

      // 3. Disposal in 1-then-0 order
      const rA = await createBenchmarkChartController(h1, {
        label: "Order-A",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        dpr: 1,
        dataset: baseDs,
        candidateId,
        adapterFactory: factory,
        fallbackAdapterFactory: fallbackFactory,
      });
      const rB = await createBenchmarkChartController(h2, {
        label: "Order-B",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        dpr: 1,
        dataset: baseDs,
        candidateId,
        adapterFactory: factory,
        fallbackAdapterFactory: fallbackFactory,
      });
      if (rA.ok && rA.value && rB.ok && rB.value) {
        rB.value.dispose();
        const aSel = rA.value.selectBlock(firstBlockId, "api");
        if (!aSel.ok || rA.value.getSelection()?.blockId !== firstBlockId) {
          failures.push("Surviving instance c0 failed after c1 disposal (1-then-0 order)");
        }
        rA.value.dispose();
      } else {
        failures.push("Failed to create 1-then-0 disposal pair");
      }

      // 4. Superseded/delayed async render & pick fencing
      const rDelayed = await createBenchmarkChartController(h1, {
        label: "Delayed",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        dpr: 1,
        dataset: baseDs,
        candidateId,
        adapterFactory: factory,
        fallbackAdapterFactory: fallbackFactory,
        failureHooks: { delayRenderMs: 25, delayPickMs: 25 },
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
        // Delayed pick during disposal must return null cleanly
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
      const rFailInit = await createBenchmarkChartController(h1, {
        label: "FailInit",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        dpr: 1,
        dataset: baseDs,
        candidateId,
        adapterFactory: factory,
        fallbackAdapterFactory: fallbackFactory,
        failureHooks: { failInit: true },
      });
      if (rFailInit.ok && rFailInit.value) {
        const st = rFailInit.value.getStatus();
        if (candidateId === "canvas2d") {
          if (st.state !== "render-error") {
            failures.push(`Expected canvas2d failInit -> render-error, got ${st.state}`);
          }
        } else {
          if (st.activeBackend !== "canvas2d" || st.state !== "ready") {
            failures.push(
              `Expected ${candidateId} failInit -> canvas2d fallback ready, got backend=${st.activeBackend} state=${st.state}`,
            );
          }
        }
        rFailInit.value.dispose();
      } else {
        failures.push(
          "failInit controller creation unexpectedly rejected instead of fallback/render-error",
        );
      }

      // 6. Runtime context loss -> Canvas 2D fallback preserving selection without fabricating selectionchange
      const rLoss = await createBenchmarkChartController(h1, {
        label: "ContextLoss",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        dpr: 1,
        dataset: baseDs,
        candidateId,
        adapterFactory: factory,
        fallbackAdapterFactory: fallbackFactory,
      });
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

      // 7. Secondary Canvas failure -> render-error while semantic selection controls still work
      const rDoubleFail = await createBenchmarkChartController(h1, {
        label: "SecondaryFail",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        dpr: 1,
        dataset: baseDs,
        candidateId,
        adapterFactory: factory,
        fallbackAdapterFactory: fallbackFactory,
        failureHooks: { failInit: true, failCanvasFallback: true },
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

  async runCleanupCycles(
    candidateId: CandidateId,
    cycles: number,
    scenarioId = "synth-100-cross50",
  ) {
    const { factory, fallbackFactory } = await preloadAdapterFactory(candidateId);
    const spec = getScenarioSpec(scenarioId);
    const dataset = buildSyntheticDataset(spec);
    const sandbox = document.getElementById("lifecycle-sandbox")!;
    const host = document.createElement("div");
    host.style.width = `${CHART_WIDTH}px`;
    host.style.height = `${CHART_HEIGHT}px`;
    sandbox.appendChild(host);

    const zeroCounts: ResourceCounts = {
      canvases: 0,
      listeners: 0,
      observers: 0,
      gpuBuffers: 0,
      textures: 0,
      graphicsObjects: 0,
      estimatedGpuBytes: 0,
      disposed: true,
    };

    let initialCounts: ResourceCounts = zeroCounts;
    let finalCounts: ResourceCounts = zeroCounts;
    const heapSamplesBytes: number[] = [];

    try {
      for (let i = 0; i < cycles; i++) {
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
        if (i === 0 && trackedAdapter) {
          initialCounts = (trackedAdapter as InstrumentedAdapter).getResourceCounts();
        }
        res.value.dispose();
        if (trackedAdapter) {
          finalCounts = (trackedAdapter as InstrumentedAdapter).getResourceCounts();
        }
        const heap = getHeapUsedBytes();
        if (heap !== null) heapSamplesBytes.push(heap);
      }
    } finally {
      host.remove();
    }

    const leftoverNodes = sandbox.querySelectorAll("canvas").length;
    const leaked =
      leftoverNodes > 0 ||
      !finalCounts.disposed ||
      finalCounts.canvases !== 0 ||
      finalCounts.listeners !== 0 ||
      finalCounts.observers !== 0 ||
      finalCounts.gpuBuffers !== 0 ||
      finalCounts.textures !== 0 ||
      finalCounts.graphicsObjects !== 0 ||
      finalCounts.estimatedGpuBytes !== 0;

    return {
      cycles,
      initialCounts,
      finalCounts,
      leaked,
      heapSamplesBytes,
    };
  },

  async runResizeAndUpdateProbe(candidateId: CandidateId, scenarioId = "synth-100-cross50") {
    const { factory, fallbackFactory } = await preloadAdapterFactory(candidateId);
    const spec = getScenarioSpec(scenarioId);
    const ds1 = buildSyntheticDataset(spec);
    const ds2 = buildSyntheticDataset({ ...spec, seed: spec.seed + 77 });
    const sandbox = document.getElementById("lifecycle-sandbox")!;
    const host = document.createElement("div");
    host.style.width = `${CHART_WIDTH}px`;
    host.style.height = `${CHART_HEIGHT}px`;
    sandbox.appendChild(host);

    const resizeSamplesMs: number[] = [];
    const styleUpdateSamplesMs: number[] = [];
    const selectionUpdateSamplesMs: number[] = [];
    const dataUpdateSamplesMs: number[] = [];
    let zeroSizeResumePass = false;
    let dprSwitchPass = false;
    const startLongTasks = longTaskCount;

    try {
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

      // Resize samples
      const sizes: Array<[number, number]> = [
        [640, 320],
        [900, 450],
        [720, 360],
        [800, 400],
      ];
      for (const [w, h] of sizes) {
        const t0 = performance.now();
        await ctrl.resize(w, h, 2);
        await nextAnimationFrame();
        resizeSamplesMs.push(performance.now() - t0);
      }

      // Zero-size suspend -> resume
      await ctrl.resize(0, 0, 2);
      const suspendedState = ctrl.getStatus().state;
      await ctrl.resize(800, 400, 2);
      const resumedState = ctrl.getStatus().state;
      zeroSizeResumePass = suspendedState === "suspended" && resumedState === "ready";

      // DPR switch 1 -> 2 -> 1
      await ctrl.resize(800, 400, 1);
      const c1 = (activeAdapter as InstrumentedAdapter | null)?.getCanvas?.();
      const wDpr1 = c1?.width ?? 0;
      await ctrl.resize(800, 400, 2);
      const c2 = (activeAdapter as InstrumentedAdapter | null)?.getCanvas?.();
      const wDpr2 = c2?.width ?? 0;
      dprSwitchPass = wDpr1 === 800 && wDpr2 === 1600;

      // Style updates
      const colors = ["#2563eb", "#0ea5e9", "#3b82f6"];
      for (const color of colors) {
        const t0 = performance.now();
        await ctrl.update({ style: { forwardFill: color } });
        await nextAnimationFrame();
        styleUpdateSamplesMs.push(performance.now() - t0);
      }

      // Selection updates
      for (let i = 0; i < Math.min(5, ds1.blocks.length); i++) {
        const t0 = performance.now();
        ctrl.selectBlock(ds1.blocks[i]!.id, "api");
        await nextAnimationFrame();
        selectionUpdateSamplesMs.push(performance.now() - t0);
      }

      // Data updates
      for (const ds of [ds2, ds1]) {
        const t0 = performance.now();
        await ctrl.update({ dataset: ds });
        await nextAnimationFrame();
        dataUpdateSamplesMs.push(performance.now() - t0);
      }

      ctrl.dispose();
    } finally {
      host.remove();
    }

    return {
      resizeSamplesMs,
      styleUpdateSamplesMs,
      selectionUpdateSamplesMs,
      dataUpdateSamplesMs,
      zeroSizeResumePass,
      dprSwitchPass,
      longTaskCount: longTaskCount - startLongTasks,
    };
  },

  getCorePrepareHash(): string | null {
    return typeof __SYNVISTA_CORE_PREPARE_SHA256__ === "string"
      ? __SYNVISTA_CORE_PREPARE_SHA256__
      : null;
  },

  getAvailableScenarios(): string[] {
    return SCENARIO_CATALOG.map((s) => s.id);
  },

  getLongTaskCount(): number {
    return longTaskCount;
  },

  resetLongTaskCount(): void {
    longTaskCount = 0;
  },
};

window.__synvistaBench = benchApi;
window.__synvistaBenchExtras = benchExtras;

// Optional URL query parameter auto-mount for quick interactive inspection:
// ?candidate=canvas2d&scenario=main-1000&dpr=2
const params = new URLSearchParams(window.location.search);
const autoCandidate = params.get("candidate") as CandidateId | null;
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
