import {
  prepareDataset,
  selectBlock as coreSelectBlock,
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

const VALID_CANDIDATES: ReadonlySet<CandidateId> = new Set<CandidateId>([
  "canvas2d",
  "zrender-canvas",
  "pixi-webgl",
  "pixi-webgl-corrective",
  "pixi-webgpu",
]);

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
  getPickingDiagnostics(chartIndex: 0 | 1): {
    readonly nativeContainHits: number;
    readonly nativeDiscrepancies: number;
    readonly analyticalToleranceFallbackHits: number;
  } | null;
  flushPendingRender(chartIndex: 0 | 1): Promise<void>;
  getCanvasViewportPoint(
    chartIndex: 0 | 1,
    cssX: number,
    cssY: number,
  ): {
    readonly clientX: number;
    readonly clientY: number;
    readonly rectWidth: number;
    readonly rectHeight: number;
  };
  prepareKeyboardSelect(
    chartIndex: 0 | 1,
    targetBlockId: string | null,
  ): {
    readonly key: "ArrowDown" | "ArrowUp" | "Escape";
    readonly targetBlockId: string | null;
    readonly targetIndex: number;
  };
  armTrustedStep(
    stepId: string | number,
    chartIndex: 0 | 1,
    kind: "hover" | "select-pointer" | "select-keyboard",
  ): void;
  awaitTrustedStep(
    stepId: string | number,
    waitForFrame?: boolean,
  ): Promise<{
    readonly semanticCommitMs: number;
    readonly framePresentedMs: number | null;
    readonly selectedBlockId: string | null;
    readonly hoveredBlockId: string | null;
    readonly status: ChartStatus;
    readonly domTriggered: boolean;
  }>;
  verifyExactAssertions(chartIndex: 0 | 1): {
    readonly pass: boolean;
    readonly failures: string[];
  };
  runExtendedCorrectnessChecks(chartIndex: 0 | 1): Promise<{
    readonly pass: boolean;
    readonly highlightPriorityPass: boolean;
    readonly occludedListPass: boolean;
    readonly clippingPass: boolean;
    readonly cssScalePass: boolean;
    readonly labelChangePass: boolean;
    readonly failures: string[];
  }>;
  evaluateRaster(chartIndex: 0 | 1): Promise<RasterCheckResult>;
  runCalibrationFlash(
    delayMs: number,
    colorHex: string,
    markSuffix?: string | number,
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
    readonly scenarioId: string;
    readonly requestedBackend: CandidateId;
    readonly activeBackend: string | null;
    readonly supported: boolean;
    readonly initialCounts: ResourceCounts;
    readonly finalCounts: ResourceCounts;
    readonly leaked: boolean;
    readonly leftoverChildren: number;
    readonly leftoverCanvases: number;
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
  dataset: SyntenyDataset;
  datasetId: string;
  blockCount: number;
  observationCount: number;
}

interface ArmedTrustedStep {
  readonly stepId: string | number;
  readonly chartIndex: 0 | 1;
  readonly kind: "hover" | "select-pointer" | "select-keyboard";
  startedAtMs: number | null;
  committed: boolean;
  semanticCommitMs: number | null;
  resolve: () => void;
  readonly promise: Promise<void>;
}

let armedTrustedStep: ArmedTrustedStep | null = null;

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
  return wrapped;
}

const fetchedDatasetJsonCache = new Map<string, string>();
const fetchedDatasetCache = new Map<string, SyntenyDataset>();

async function resolveScenarioRawJson(spec: WorkloadScenarioSpec): Promise<string> {
  const cached = fetchedDatasetJsonCache.get(spec.id);
  if (cached) {
    return cached;
  }
  if (spec.kind === "synthetic") {
    const raw = JSON.stringify(buildSyntheticDataset(spec));
    fetchedDatasetJsonCache.set(spec.id, raw);
    return raw;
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
  const raw = await resp.text();
  fetchedDatasetJsonCache.set(spec.id, raw);
  return raw;
}

async function resolveScenarioDataset(spec: WorkloadScenarioSpec): Promise<SyntenyDataset> {
  if (spec.kind === "synthetic") {
    return buildSyntheticDataset(spec);
  }
  const cached = fetchedDatasetCache.get(spec.id);
  if (cached) {
    return cached;
  }
  const raw = await resolveScenarioRawJson(spec);
  const ds = JSON.parse(raw) as SyntenyDataset;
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

    // Prepare serialized JSON payload outside the clock so parseMs measures genuine JSON.parse cost
    const rawJson0 = config.datasetOverride0
      ? JSON.stringify(config.datasetOverride0)
      : await resolveScenarioRawJson(spec);
    const rawJson1 = config.datasetOverride1
      ? JSON.stringify(config.datasetOverride1)
      : sharedPrepared || spec.kind !== "synthetic"
        ? null
        : JSON.stringify(buildSyntheticDataset({ ...spec, seed: spec.seed + 1000 }));

    const markSuffixPart =
      config.markSuffix !== undefined &&
      config.markSuffix !== null &&
      String(config.markSuffix) !== ""
        ? `-${config.markSuffix}`
        : "";
    const mountStartMark = `synvista:mount-start${markSuffixPart}`;
    const mountCommitMark = `synvista:mount-commit${markSuffixPart}`;
    const validatedSnapshotMark = `synvista:validated-snapshot${markSuffixPart}`;

    performance.clearMarks(mountStartMark);
    performance.clearMarks(mountCommitMark);
    if (markSuffixPart) {
      performance.clearMarks(validatedSnapshotMark);
    }
    const tMountStart = performance.now();
    performance.mark(mountStartMark);

    const tParseStart = performance.now();
    const dataset0 = JSON.parse(rawJson0) as SyntenyDataset;
    const dataset1 = rawJson1 !== null ? (JSON.parse(rawJson1) as SyntenyDataset) : dataset0;
    const parseMs = Math.max(0, performance.now() - tParseStart);

    const prep0 = prepareDatasetMeasured(dataset0);
    if (markSuffixPart) {
      try {
        performance.mark(validatedSnapshotMark, { startTime: prep0.validatedSnapshotTimeMs });
      } catch {
        performance.mark(validatedSnapshotMark);
      }
    }
    let validateDetachMs = prep0.validateDetachMs;
    let chart1ValidateDetachMs = 0;
    let fingerprintMs = prep0.fingerprintMs;
    let indexBuildMs = prep0.indexBuildMs;
    let summaryMs = prep0.summaryMs;

    let prepared1: PreparedDataset = prep0.prepared;
    if (!sharedPrepared) {
      const prep1 = prepareDatasetMeasured(dataset1);
      chart1ValidateDetachMs = prep1.validateDetachMs;
      validateDetachMs += prep1.validateDetachMs;
      fingerprintMs += prep1.fingerprintMs;
      indexBuildMs += prep1.indexBuildMs;
      summaryMs += prep1.summaryMs;
      prepared1 = prep1.prepared;
    }

    // S4: required lazy backend module import remains INSIDE the first-display clock after validated snapshot
    const { factory, fallbackFactory, coldModuleLoadMs } = await preloadAdapterFactory(
      config.candidateId,
    );

    const makeDomInteractionHook =
      (chartIndex: 0 | 1) =>
      (ev: {
        readonly kind: "hover" | "select-pointer" | "select-keyboard";
        readonly phase: "start" | "commit";
      }) => {
        const armed = armedTrustedStep;
        if (!armed || armed.chartIndex !== chartIndex || armed.kind !== ev.kind) return;
        const startMark = `synvista:action-start-${armed.stepId}`;
        const commitMark = `synvista:action-commit-${armed.stepId}`;
        if (ev.phase === "start" && armed.startedAtMs === null) {
          performance.clearMarks(startMark);
          performance.mark(startMark);
          armed.startedAtMs = performance.now();
        } else if (ev.phase === "commit" && !armed.committed) {
          armed.semanticCommitMs =
            armed.startedAtMs !== null ? Math.max(0, performance.now() - armed.startedAtMs) : 0;
          performance.clearMarks(commitMark);
          performance.mark(commitMark);
          armed.committed = true;
          armed.resolve();
        }
      };

    const extractSeqLabels = (ds: SyntenyDataset): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const s of ds.sequences) {
        if (typeof s.label === "string" && s.label.length > 0) {
          out[`${s.assemblyId}\0${s.id}`] = s.label;
        }
      }
      return out;
    };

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
      sequenceLabels: extractSeqLabels(dataset0),
      candidateId: config.candidateId,
      adapterFactory: (id) => wrapAdapterForTiming(factory(id), true, mountMetrics0),
      fallbackAdapterFactory: () => wrapAdapterForTiming(fallbackFactory(), false, mountMetrics0),
      onInitTimings: (t) => {
        initTimings0.layoutMs = t.layoutMs;
        initTimings0.semanticControlsMs = t.semanticControlsMs;
      },
      onDomInteraction: makeDomInteractionHook(0),
      ...(config.failureHooks0 ? { failureHooks: config.failureHooks0 } : {}),
    });

    const res1 = await createBenchmarkChartController(getChartContainer(1), {
      instanceId: "bench-chart-1",
      label: `Chart 1 (${config.candidateId} / ${config.scenarioId})`,
      width: CHART_WIDTH,
      height: CHART_HEIGHT,
      dpr,
      dataset: prepared1,
      sequenceLabels: extractSeqLabels(dataset1),
      candidateId: config.candidateId,
      adapterFactory: (id) => wrapAdapterForTiming(factory(id), true, mountMetrics1),
      fallbackAdapterFactory: () => wrapAdapterForTiming(fallbackFactory(), false, mountMetrics1),
      onInitTimings: (t) => {
        initTimings1.layoutMs = t.layoutMs;
        initTimings1.semanticControlsMs = t.semanticControlsMs;
      },
      onDomInteraction: makeDomInteractionHook(1),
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
    performance.mark(mountCommitMark);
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
      dataset: dataset0,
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
      dataset: dataset1,
      datasetId: dataset1.datasetId,
      blockCount: dataset1.blocks.length,
      observationCount: dataset1.observations.length,
    };

    const presentationProxyMs = Math.max(0, tPresented - tCommit);
    const stageTimings: StageTimingBreakdown & { readonly chart1ValidateDetachMs: number } = {
      parseMs,
      validateDetachMs,
      chart1ValidateDetachMs,
      fingerprintMs,
      indexBuildMs,
      summaryMs,
      layoutMs,
      geometryPrepMs,
      rendererInitMs,
      drawSubmitMs,
      semanticControlsMs,
      presentationMs: presentationProxyMs,
      firstUsableDisplayFromValidatedMs: Math.max(
        presentationProxyMs,
        tPresented - prep0.validatedSnapshotTimeMs - chart1ValidateDetachMs,
      ),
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
        await ctrl.flushPendingRender();
        break;
      }
      case "select-api":
      case "noop-select":
        if (step.targetBlockId !== null) {
          ctrl.selectBlock(step.targetBlockId, "api");
        } else {
          ctrl.clearSelection("api");
        }
        await ctrl.flushPendingRender();
        break;
      case "clear":
      case "noop-clear":
        ctrl.clearSelection("api");
        await ctrl.flushPendingRender();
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

  getPickingDiagnostics(chartIndex) {
    return slots[chartIndex]?.adapter?.getPickingDiagnostics?.() ?? null;
  },

  async flushPendingRender(chartIndex) {
    await slots[chartIndex]?.controller.flushPendingRender();
  },

  getCanvasViewportPoint(chartIndex, cssX, cssY) {
    const slot = slots[chartIndex];
    const container = getChartContainer(chartIndex);
    const canvas =
      slot?.adapter?.getCanvas?.() ??
      container.querySelector("canvas") ??
      container.querySelector('[data-role="canvas-host"]');
    if (!canvas) {
      throw new Error(`No canvas element found for chart ${chartIndex}`);
    }
    if (typeof canvas.scrollIntoView === "function") {
      canvas.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    const rect = canvas.getBoundingClientRect();
    const geom = slot?.controller.getGeometry();
    const logicalW = geom?.width && geom.width > 0 ? geom.width : CHART_WIDTH;
    const logicalH = geom?.height && geom.height > 0 ? geom.height : CHART_HEIGHT;
    return {
      clientX: rect.left + (cssX / logicalW) * rect.width,
      clientY: rect.top + (cssY / logicalH) * rect.height,
      rectWidth: rect.width,
      rectHeight: rect.height,
    };
  },

  prepareKeyboardSelect(chartIndex, targetBlockId) {
    const container = getChartContainer(chartIndex);
    const selectEl = container.querySelector("select");
    if (!selectEl) {
      throw new Error(`Missing accessible <select> in chart ${chartIndex}`);
    }
    if (typeof selectEl.scrollIntoView === "function") {
      selectEl.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    selectEl.focus();
    const opts = Array.from(selectEl.options);
    if (targetBlockId === null) {
      return { key: "Escape", targetBlockId: null, targetIndex: 0 };
    }
    const targetIdx = opts.findIndex((o) => o.value === targetBlockId);
    if (targetIdx <= 0) {
      // Fallback: move down from index 0 if target not found
      selectEl.selectedIndex = 0;
      return {
        key: "ArrowDown",
        targetBlockId: opts[1]?.value ?? null,
        targetIndex: Math.min(1, opts.length - 1),
      };
    }
    // Position <select> immediately adjacent WITHOUT firing change, so a single trusted ArrowDown/ArrowUp selects targetBlockId
    if (targetIdx > 0) {
      selectEl.selectedIndex = targetIdx - 1;
      return { key: "ArrowDown", targetBlockId, targetIndex: targetIdx };
    }
    selectEl.selectedIndex = Math.min(opts.length - 1, targetIdx + 1);
    return { key: "ArrowUp", targetBlockId, targetIndex: targetIdx };
  },

  armTrustedStep(stepId, chartIndex, kind) {
    let resolveFn!: () => void;
    const promise = new Promise<void>((res) => {
      resolveFn = res;
    });
    const startMark = `synvista:action-start-${stepId}`;
    const commitMark = `synvista:action-commit-${stepId}`;
    performance.clearMarks(startMark);
    performance.clearMarks(commitMark);
    armedTrustedStep = {
      stepId,
      chartIndex,
      kind,
      startedAtMs: null,
      committed: false,
      semanticCommitMs: null,
      resolve: resolveFn,
      promise,
    };
  },

  async awaitTrustedStep(stepId, waitForFrame = true) {
    const armed = armedTrustedStep;
    const chartIndex = armed?.chartIndex ?? 0;
    const slot = slots[chartIndex];
    if (!slot) {
      throw new Error(`Chart ${chartIndex} is not mounted`);
    }
    let domTriggered = false;
    if (armed && armed.stepId === stepId) {
      await Promise.race([armed.promise, new Promise<void>((r) => setTimeout(r, 120))]);
      domTriggered = armed.committed;
    }
    await slot.controller.flushPendingRender();

    const startTime = armed?.startedAtMs;
    const semanticCommitMs = armed?.semanticCommitMs ?? 0;
    let framePresentedMs: number | null = null;
    if (waitForFrame) {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 0);
        });
      });
      framePresentedMs =
        startTime !== null && startTime !== undefined
          ? Math.max(semanticCommitMs, performance.now() - startTime)
          : semanticCommitMs;
    }
    if (armedTrustedStep?.stepId === stepId) {
      armedTrustedStep = null;
    }
    return {
      semanticCommitMs,
      framePresentedMs,
      selectedBlockId: slot.controller.getSelection()?.blockId ?? null,
      hoveredBlockId: slot.controller.getHoveredBlockId(),
      status: slot.controller.getStatus(),
      domTriggered,
    };
  },

  verifyExactAssertions(chartIndex) {
    const failures: string[] = [];
    const slot = slots[chartIndex];
    if (!slot) {
      return { pass: false, failures: [`Chart ${chartIndex} not mounted`] };
    }
    const geom = slot.controller.getGeometry();
    const status = slot.controller.getStatus();
    const ds = slot.dataset;
    if (!geom || geom.status !== "ready" || status.state !== "ready") {
      return {
        pass: false,
        failures: [`Chart ${chartIndex} not ready (status=${status.state}, geom=${geom?.status})`],
      };
    }

    // 1. Eligible block count & unique block IDs matching source dataset
    if (status.eligibleBlockCount !== geom.ribbons.length) {
      failures.push(
        `eligibleBlockCount mismatch: status=${status.eligibleBlockCount}, ribbons=${geom.ribbons.length}`,
      );
    }
    const dsBlockMap = new Map(ds.blocks.map((b) => [b.id, b]));
    const seenIds = new Set<string>();
    for (const r of geom.ribbons) {
      if (seenIds.has(r.blockId)) {
        failures.push(`Duplicate ribbon blockId: ${r.blockId}`);
      }
      seenIds.add(r.blockId);
      const srcBlock = dsBlockMap.get(r.blockId);
      if (!srcBlock) {
        failures.push(`Ribbon blockId ${r.blockId} missing from source dataset`);
        continue;
      }
      if (r.orientation !== srcBlock.orientation) {
        failures.push(
          `Orientation mismatch on ${r.blockId}: geom=${r.orientation}, ds=${srcBlock.orientation}`,
        );
      }
      if (r.dashed !== (srcBlock.orientation === "unknown")) {
        failures.push(`Dashed flag mismatch on ${r.blockId}: dashed=${r.dashed}`);
      }
      const expectedOrientLabel = srcBlock.orientation === "unknown" ? "orientation unknown" : null;
      if (r.orientationLabel !== expectedOrientLabel) {
        failures.push(
          `orientationLabel mismatch on ${r.blockId}: got ${String(r.orientationLabel)}`,
        );
      }
    }

    // 2. Role sequence order matches comparison.query / comparison.subject
    const querySeqOrder = ds.comparison.query.sequenceIds;
    const subjectSeqOrder = ds.comparison.subject.sequenceIds;
    const checkTrackOrder = (side: "query" | "subject", expectedOrder: readonly string[]) => {
      const tracks = geom.tracks.filter((t) => t.side === side);
      let lastIdx = -1;
      for (const tr of tracks) {
        const idx = expectedOrder.indexOf(tr.sequence.sequenceId);
        if (idx < 0) {
          failures.push(
            `${side} track ${tr.sequence.sequenceId} not in comparison.${side}.sequenceIds`,
          );
        } else if (idx <= lastIdx) {
          failures.push(`${side} track order violated at ${tr.sequence.sequenceId}`);
        }
        lastIdx = idx;
      }
    };
    checkTrackOrder("query", querySeqOrder);
    checkTrackOrder("subject", subjectSeqOrder);

    // 3. Shared-scale equal-length widths across non-subpixel tracks
    if (geom.scale > 0) {
      for (const tr of geom.tracks) {
        if (tr.subpixel) continue;
        const domainLen = tr.domain.end - tr.domain.start;
        if (domainLen > 0) {
          const expectedWidth = domainLen * geom.scale;
          if (Math.abs(tr.width - expectedWidth) > 0.5) {
            failures.push(
              `Shared-scale width mismatch on ${tr.side}:${tr.sequence.sequenceId}: got=${tr.width.toFixed(3)}, expected=${expectedWidth.toFixed(3)}`,
            );
          }
        }
      }
    }

    // 4. Exact genomic bounds (including huge 2^40+1 offsets) & selectBlock resolution + option labels
    const selectEl = getChartContainer(chartIndex).querySelector("select");
    const sampleIndices = new Set<number>();
    if (geom.ribbons.length > 0) {
      sampleIndices.add(0);
      sampleIndices.add(geom.ribbons.length - 1);
      sampleIndices.add(Math.floor(geom.ribbons.length / 2));
      for (let i = 0; i < geom.ribbons.length && sampleIndices.size < 12; i++) {
        const b = dsBlockMap.get(geom.ribbons[i]!.blockId);
        if (b && (b.orientation === "unknown" || b.query.start > 1e9)) {
          sampleIndices.add(i);
        }
      }
    }
    const prevSel = slot.controller.getSelection()?.blockId ?? null;
    for (const idx of sampleIndices) {
      const r = geom.ribbons[idx]!;
      const srcBlock = dsBlockMap.get(r.blockId)!;
      const selRes = slot.controller.selectBlock(r.blockId, "api");
      if (!selRes.ok || !selRes.value) {
        failures.push(`selectBlock(${r.blockId}) failed`);
        continue;
      }
      const det = selRes.value.block;
      if (
        det.query.start !== srcBlock.query.start ||
        det.query.end !== srcBlock.query.end ||
        det.subject.start !== srcBlock.subject.start ||
        det.subject.end !== srcBlock.subject.end
      ) {
        failures.push(`Exact genomic bounds mismatch on ${r.blockId}`);
      }
      if (selectEl && srcBlock.orientation === "unknown") {
        const opt = Array.from(selectEl.options).find((o) => o.value === r.blockId);
        if (!opt || !opt.textContent?.includes("orientation unknown")) {
          failures.push(`Option label missing "orientation unknown" for ${r.blockId}`);
        }
      }
    }
    if (prevSel) {
      slot.controller.selectBlock(prevSel, "api");
    } else {
      slot.controller.clearSelection("api");
    }

    return { pass: failures.length === 0, failures };
  },

  async runExtendedCorrectnessChecks(chartIndex) {
    const failures: string[] = [];
    const slot = slots[chartIndex];
    if (!slot) {
      return {
        pass: false,
        highlightPriorityPass: false,
        occludedListPass: false,
        clippingPass: false,
        cssScalePass: false,
        labelChangePass: false,
        failures: [`Chart ${chartIndex} not mounted`],
      };
    }
    const ctrl = slot.controller;
    const container = getChartContainer(chartIndex);
    const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
    const selectEl = container.querySelector("select");
    const detailsEl = container.querySelector("section");

    // 1. Highlight priority: selecting/highlighting an underlying ribbon MUST NOT alter overlap hit priority!
    let highlightPriorityPass = true;
    const overlapProbe = slot.probes.find(
      (p) =>
        (p.kind === "overlap" || p.kind === "occluded-list-only") && p.blockIdsAtPoint.length >= 2,
    );
    if (overlapProbe && overlapProbe.expectedBlockId) {
      const underlyingId = overlapProbe.blockIdsAtPoint.find(
        (id) => id !== overlapProbe.expectedBlockId,
      );
      if (underlyingId) {
        ctrl.selectBlock(underlyingId, "api");
        await ctrl.flushPendingRender();
        const pickedAfterHighlight = slot.adapter
          ? await slot.adapter.pick(overlapProbe.x, overlapProbe.y)
          : await ctrl.hoverAt(overlapProbe.x, overlapProbe.y);
        if (pickedAfterHighlight !== overlapProbe.expectedBlockId) {
          highlightPriorityPass = false;
          failures.push(
            `Highlighting underlying ribbon ${underlyingId} altered overlap pick winner: expected ${overlapProbe.expectedBlockId}, got ${String(pickedAfterHighlight)}`,
          );
        }
        ctrl.clearSelection("api");
        await ctrl.flushPendingRender();
      }
    }

    // 2. Occluded-list reachability: select occluded/underlying block through the <select> control
    let occludedListPass = true;
    const occludedProbe = slot.probes.find((p) => p.kind === "occluded-list-only") ?? overlapProbe;
    if (occludedProbe && selectEl) {
      const hiddenId =
        occludedProbe.blockIdsAtPoint.find((id) => id !== occludedProbe.expectedBlockId) ??
        occludedProbe.expectedBlockId;
      if (hiddenId) {
        selectEl.value = hiddenId;
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
        await ctrl.flushPendingRender();
        if (
          ctrl.getSelection()?.blockId !== hiddenId ||
          !detailsEl?.textContent?.includes(hiddenId)
        ) {
          occludedListPass = false;
          failures.push(`Occluded block ${hiddenId} not reachable via <select>`);
        }
        ctrl.clearSelection("api");
        await ctrl.flushPendingRender();
      }
    }

    // 3. Clipping: canvasHost must clip overflow and remain bounded to logical viewport dimensions
    let clippingPass = true;
    if (canvasHost) {
      const cs = window.getComputedStyle(canvasHost);
      const rectBefore = canvasHost.getBoundingClientRect();
      if (cs.overflow !== "hidden" && cs.overflowX !== "hidden") {
        clippingPass = false;
        failures.push(`canvasHost overflow is not hidden (got ${cs.overflow})`);
      }
      if (slot.adapter?.setTransform) {
        await slot.adapter.setTransform(200, 100, 2);
        const rectAfter = canvasHost.getBoundingClientRect();
        await slot.adapter.setTransform(0, 0, 1);
        if (
          Math.abs(rectAfter.width - rectBefore.width) > 1 ||
          Math.abs(rectAfter.height - rectBefore.height) > 1
        ) {
          clippingPass = false;
          failures.push("Overflowing transformed scene expanded canvasHost layout box");
        }
      }
    }

    // 4. CSS scaling: apply transform: scale(0.5) and verify DOM pointer event maps clientX/clientY accurately
    let cssScalePass = true;
    const interiorProbe = slot.probes.find(
      (p) => p.kind === "interior" && p.expectedBlockId !== null,
    );
    if (canvasHost && interiorProbe && interiorProbe.expectedBlockId) {
      const prevTransform = canvasHost.style.transform;
      const prevOrigin = canvasHost.style.transformOrigin;
      try {
        canvasHost.style.transformOrigin = "0 0";
        canvasHost.style.transform = "scale(0.5)";
        const targetEl = canvasHost.querySelector("canvas") ?? canvasHost;
        const rect = targetEl.getBoundingClientRect();
        const geom = ctrl.getGeometry();
        const logW = geom?.width ?? CHART_WIDTH;
        const logH = geom?.height ?? CHART_HEIGHT;
        const clientX = rect.left + (interiorProbe.x / logW) * rect.width;
        const clientY = rect.top + (interiorProbe.y / logH) * rect.height;
        ctrl.clearSelection("api");
        await ctrl.flushPendingRender();
        canvasHost.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX, clientY }));
        await new Promise((r) => setTimeout(r, 15));
        await ctrl.flushPendingRender();
        if (ctrl.getSelection()?.blockId !== interiorProbe.expectedBlockId) {
          cssScalePass = false;
          failures.push(
            `CSS scale(0.5) pointer click picked ${String(ctrl.getSelection()?.blockId)}, expected ${interiorProbe.expectedBlockId}`,
          );
        }
      } finally {
        canvasHost.style.transform = prevTransform;
        canvasHost.style.transformOrigin = prevOrigin;
        ctrl.clearSelection("api");
        await ctrl.flushPendingRender();
      }
    }

    // 5. Label changes: updating sequenceLabels must immediately update [data-role="track-labels"] DOM
    let labelChangePass = true;
    const geom = ctrl.getGeometry();
    const firstWideTrack = geom?.tracks.find((t) => t.width >= 18);
    if (canvasHost && firstWideTrack) {
      const customLabel = `LBL-${firstWideTrack.sequence.sequenceId}-UPDATED`;
      const seqKey = `${firstWideTrack.sequence.assemblyId}\0${firstWideTrack.sequence.sequenceId}`;
      await ctrl.update({ sequenceLabels: { [seqKey]: customLabel } });
      const overlay = canvasHost.querySelector('[data-role="track-labels"]');
      const hasUpdatedLabel = overlay !== null && (overlay.textContent ?? "").includes(customLabel);
      if (!hasUpdatedLabel) {
        labelChangePass = false;
        failures.push(`Label update "${customLabel}" not reflected in track-labels overlay`);
      }
      await ctrl.update({ sequenceLabels: {} });
    }

    return {
      pass: failures.length === 0,
      highlightPriorityPass,
      occludedListPass,
      clippingPass,
      cssScalePass,
      labelChangePass,
      failures,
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

  async runCalibrationFlash(delayMs: number, colorHex: string, markSuffix?: string | number) {
    const calCanvas = document.getElementById("calibration-canvas") as HTMLCanvasElement | null;
    if (!calCanvas) throw new Error("Missing #calibration-canvas");
    const ctx = calCanvas.getContext("2d");
    if (!ctx) throw new Error("Missing 2D context for #calibration-canvas");

    const suffixPart =
      markSuffix !== undefined && markSuffix !== null && String(markSuffix) !== ""
        ? `-${markSuffix}`
        : "";
    const inputMark = `synvista:cal-input${suffixPart}`;
    const commitMark = `synvista:cal-commit${suffixPart}`;

    performance.clearMarks(inputMark);
    performance.clearMarks(commitMark);

    // Align trial start to a fresh rAF boundary without coarse setTimeout jitter
    // so repeated calibration flashes share a consistent compositor phase.
    await nextAnimationFrame();

    const inputMarkMs = performance.now();
    performance.mark(inputMark);

    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    const commitMarkMs = performance.now();
    performance.mark(commitMark);
    ctx.fillStyle = colorHex;
    ctx.fillRect(0, 0, calCanvas.width, calCanvas.height);
    calCanvas.style.backgroundColor = colorHex;
    setSummaryText(`cal:${markSuffix ?? ""}:${colorHex}`);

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

      // 6b. Semantic interaction DURING recovering state (S4: visual picking disabled while <select>/selectBlock succeeds and recovered frame reflects new selection)
      if (candidateId !== "canvas2d") {
        const rRecov = await createBenchmarkChartController(h1, {
          label: "RecoveringInteraction",
          width: CHART_WIDTH,
          height: CHART_HEIGHT,
          dpr: 1,
          dataset: baseDs,
          candidateId,
          adapterFactory: factory,
          fallbackAdapterFactory: fallbackFactory,
          failureHooks: { delayRenderMs: 35 },
        });
        if (rRecov.ok && rRecov.value) {
          const cr = rRecov.value;
          cr.selectBlock(firstBlockId, "api");
          const lossPromise = cr.simulateContextLoss();
          // Give simulateContextLoss a microtask to enter recovering state while fallback render is delayed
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
    const dataset = await resolveScenarioDataset(spec);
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
    let activeBackend: string | null = null;
    let supported = false;
    let leftoverChildren = 0;
    let leftoverCanvases = 0;
    const heapSamplesBytes: number[] = [];

    try {
      for (let i = 0; i < cycles; i++) {
        let trackedAdapter: InstrumentedAdapter | null = null;
        let primaryCaps: RendererCapabilities | null = null;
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
        if (i === 0) {
          const st = res.value.getStatus();
          activeBackend = st.activeBackend;
          primaryCaps = (trackedAdapter as InstrumentedAdapter | null)?.getCapabilities() ?? null;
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
        if (trackedAdapter) {
          finalCounts = (trackedAdapter as InstrumentedAdapter).getResourceCounts();
        }
        const heap = getHeapUsedBytes();
        if (heap !== null) heapSamplesBytes.push(heap);
      }

      // Check leaked DOM nodes inside host BEFORE removing host!
      leftoverChildren = host.childElementCount;
      leftoverCanvases = host.querySelectorAll("canvas").length;
    } finally {
      host.remove();
    }

    const leaked =
      leftoverChildren > 0 ||
      leftoverCanvases > 0 ||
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
      scenarioId,
      requestedBackend: candidateId,
      activeBackend,
      supported,
      initialCounts,
      finalCounts,
      leaked,
      leftoverChildren,
      leftoverCanvases,
      heapSamplesBytes,
    };
  },

  async runResizeAndUpdateProbe(candidateId: CandidateId, scenarioId = "synth-100-cross50") {
    const { factory, fallbackFactory } = await preloadAdapterFactory(candidateId);
    const spec = getScenarioSpec(scenarioId);
    const ds1 = await resolveScenarioDataset(spec);
    const ds2 =
      spec.kind === "synthetic"
        ? buildSyntheticDataset({ ...spec, seed: spec.seed + 77 })
        : { ...ds1, revision: `${ds1.revision}-probe-2` };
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

      // Zero-size suspend -> resume MUST preserve active selection without emitting filtered-out (S3)
      const targetBlockId = ds1.blocks[0]?.id ?? null;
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
      zeroSizeResumePass =
        suspendedState === "suspended" &&
        resumedState === "ready" &&
        !spuriousFilteredOut &&
        selWhileSuspended === targetBlockId &&
        selAfterResume === targetBlockId;

      // Full DPR switch 1 -> 2 -> 1
      await ctrl.resize(800, 400, 1);
      const c1 = (activeAdapter as InstrumentedAdapter | null)?.getCanvas?.();
      const wDpr1 = c1?.width ?? 0;
      await ctrl.resize(800, 400, 2);
      const c2 = (activeAdapter as InstrumentedAdapter | null)?.getCanvas?.();
      const wDpr2 = c2?.width ?? 0;
      await ctrl.resize(800, 400, 1);
      const c3 = (activeAdapter as InstrumentedAdapter | null)?.getCanvas?.();
      const wDpr1Back = c3?.width ?? 0;
      dprSwitchPass = wDpr1 === 800 && wDpr2 === 1600 && wDpr1Back === 800;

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
        await ctrl.flushPendingRender();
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
