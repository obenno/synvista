import type {
  BackendPreference,
  ParallelChart,
  ParallelChartColors,
  StatusChangeEvent,
} from "@synvista/browser";
import {
  layoutParallel,
  prepareDataset,
  type ParallelGeometry,
  type PreparedDataset,
  type SyntenyDataset,
} from "@synvista/core";
import {
  DEFAULT_RENDER_STYLE,
  buildRepresentativeProbes,
  evaluateRasterAgainstOracle,
  pickRibbonOracle,
} from "../oracle.js";
import type {
  ActionTraceStep,
  CandidateId,
  ChartStatus,
  PanZoomFrame,
  ProbePoint,
  RasterCheckResult,
  RendererCapabilities,
  ResourceCounts,
  StageTimingBreakdown,
  SynvistaBenchApi,
  WorkloadScenarioSpec,
} from "../types.js";
import { SCENARIO_CATALOG, buildSyntheticDataset, getScenarioSpec } from "../workloads.js";

declare const __SYNVISTA_CORE_PREPARE_SHA256__: string | undefined;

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
  getPickingDiagnostics(chartIndex: 0 | 1): null;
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

interface PerfWithMemory extends Performance {
  readonly memory?: {
    readonly usedJSHeapSize: number;
  };
}

const CHART_WIDTH = 800;
const CHART_HEIGHT = 400;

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

function flushMicrotasks(depth = 4): Promise<void> {
  let p = Promise.resolve();
  for (let i = 0; i < depth; i++) {
    p = p.then(() => undefined);
  }
  return p;
}

function dispatchExactClick(target: EventTarget, clientX: number, clientY: number): void {
  // MouseEventInit truncates clientX/clientY to integer WebIDL long; preserve exact float CSS coordinates
  const ev = new Event("click", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "clientX", { value: clientX });
  Object.defineProperty(ev, "clientY", { value: clientY });
  target.dispatchEvent(ev);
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

  const activeIsWebgl = status.activeBackend === "pixi-webgl";
  if (activeIsWebgl) {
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

interface MountedProductionSlot {
  readonly chart: ParallelChart;
  readonly candidateId: CandidateId;
  readonly capabilities: RendererCapabilities;
  readonly dpr: number;
  readonly geometry: ParallelGeometry | null;
  readonly probes: ProbePoint[];
  readonly dataset: SyntenyDataset;
  readonly datasetId: string;
  readonly blockCount: number;
  readonly observationCount: number;
  readonly initialSequenceLabels: Record<string, string>;
  lastHoveredBlockId: string | null;
  readonly cleanupListeners: () => void;
}

interface ArmedTrustedStep {
  readonly stepId: string | number;
  readonly chartIndex: 0 | 1;
  readonly kind: "hover" | "select-pointer" | "select-keyboard";
  startedAtMs: number | null;
  committed: boolean;
  semanticCommitMs: number | null;
  lastPointerClient: { readonly clientX: number; readonly clientY: number } | null;
  fallbackTimer: ReturnType<typeof setTimeout> | null;
  resolve: () => void;
  readonly promise: Promise<void>;
}

let armedTrustedStep: ArmedTrustedStep | null = null;
const slots: [MountedProductionSlot | null, MountedProductionSlot | null] = [null, null];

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

function extractSeqLabels(ds: SyntenyDataset): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of ds.sequences) {
    if (typeof s.label === "string" && s.label.length > 0) {
      out[`${s.assemblyId}\0${s.id}`] = s.label;
    }
  }
  return out;
}

function commitArmedStep(armed: ArmedTrustedStep): void {
  if (armed.committed) return;
  if (armed.fallbackTimer !== null) {
    clearTimeout(armed.fallbackTimer);
    armed.fallbackTimer = null;
  }
  const commitMark = `synvista:action-commit-${armed.stepId}`;
  armed.semanticCommitMs =
    armed.startedAtMs !== null ? Math.max(0, performance.now() - armed.startedAtMs) : 0;
  performance.clearMarks(commitMark);
  performance.mark(commitMark);
  armed.committed = true;
  armed.resolve();
}

function attachCaptureTimingListeners(chartIndex: 0 | 1, container: HTMLElement): () => void {
  const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
  const selectEl = container.querySelector("select") as HTMLSelectElement | null;

  const onPointerMoveCapture = (ev: Event): void => {
    const armed = armedTrustedStep;
    if (!armed || armed.chartIndex !== chartIndex || armed.kind !== "hover") return;
    if (armed.startedAtMs === null) {
      const startMark = `synvista:action-start-${armed.stepId}`;
      performance.clearMarks(startMark);
      performance.mark(startMark);
      armed.startedAtMs = performance.now();
      const pe = ev as PointerEvent;
      armed.lastPointerClient = { clientX: pe.clientX, clientY: pe.clientY };
      void flushMicrotasks(4).then(() => commitArmedStep(armed));
    }
  };

  const onClickCapture = (): void => {
    const armed = armedTrustedStep;
    if (!armed || armed.chartIndex !== chartIndex || armed.kind !== "select-pointer") return;
    if (armed.startedAtMs === null) {
      const startMark = `synvista:action-start-${armed.stepId}`;
      performance.clearMarks(startMark);
      performance.mark(startMark);
      armed.startedAtMs = performance.now();
      void flushMicrotasks(4).then(() => commitArmedStep(armed));
    }
  };

  const onSelectKeyDownCapture = (ev: Event): void => {
    const armed = armedTrustedStep;
    if (!armed || armed.chartIndex !== chartIndex || armed.kind !== "select-keyboard") return;
    if (armed.startedAtMs === null) {
      const startMark = `synvista:action-start-${armed.stepId}`;
      performance.clearMarks(startMark);
      performance.mark(startMark);
      armed.startedAtMs = performance.now();
      const kev = ev as KeyboardEvent;
      if (kev.key === "Escape" || kev.key === "Enter" || kev.key === " ") {
        void flushMicrotasks(2).then(() => commitArmedStep(armed));
      } else {
        armed.fallbackTimer = setTimeout(() => commitArmedStep(armed), 12);
      }
    }
  };

  const onSelectChangeBubble = (): void => {
    const armed = armedTrustedStep;
    if (!armed || armed.chartIndex !== chartIndex || armed.kind !== "select-keyboard") return;
    if (armed.startedAtMs === null) {
      const startMark = `synvista:action-start-${armed.stepId}`;
      performance.clearMarks(startMark);
      performance.mark(startMark);
      armed.startedAtMs = performance.now();
    }
    void flushMicrotasks(2).then(() => commitArmedStep(armed));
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

const fetchedDatasetJsonCache = new Map<string, string>();
const fetchedDatasetCache = new Map<string, SyntenyDataset>();

async function resolveScenarioRawJson(spec: WorkloadScenarioSpec): Promise<string> {
  const cached = fetchedDatasetJsonCache.get(spec.id);
  if (cached) return cached;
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
  if (cached) return cached;
  const raw = await resolveScenarioRawJson(spec);
  const ds = JSON.parse(raw) as SyntenyDataset;
  fetchedDatasetCache.set(spec.id, ds);
  return ds;
}

function disposeAllSlots(): void {
  for (let i = 0; i < 2; i++) {
    const slot = slots[i];
    if (slot) {
      slot.cleanupListeners();
      slot.chart.dispose();
      slots[i] = null;
    }
    const container = document.getElementById(`chart-${i}`);
    if (container) container.replaceChildren();
  }
}

function computeCanvasResourceCounts(
  chartIndex: 0 | 1,
  slot: MountedProductionSlot | null,
): ResourceCounts {
  const container = getChartContainer(chartIndex);
  const st = slot?.chart.getStatus() ?? null;
  const isDisposed = !slot || st?.state === "disposed";
  const canvases = container.querySelectorAll("canvas").length;
  return {
    canvases,
    listeners: isDisposed ? 0 : 1,
    observers: 0,
    gpuBuffers: 0,
    textures: 0,
    graphicsObjects: 0,
    estimatedGpuBytes: 0,
    disposed: isDisposed,
  };
}

const benchApi: SynvistaBenchApi = {
  version: "0.1.0-production",

  async mountScene(config) {
    disposeAllSlots();

    const dpr = config.dpr ?? (window.devicePixelRatio || 2);
    const sharedPrepared = config.sharedPreparedDataset ?? true;
    const spec = getScenarioSpec(config.scenarioId);
    const backendPref = candidateToBackendPreference(config.candidateId);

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

    // S4: lazy module import remains INSIDE the first-display clock after validated snapshot
    const { mod: browserMod, coldModuleLoadMs } = await loadProductionBrowserModule();
    const seqLabels0 = extractSeqLabels(dataset0);
    const seqLabels1 = extractSeqLabels(dataset1);

    const tCreateStart = performance.now();
    const res0 = await withGetContextBlocking(
      {
        blockWebgl: Boolean(config.failureHooks0?.failInit && config.candidateId === "pixi-webgl"),
        block2d: Boolean(
          (config.failureHooks0?.failInit && config.candidateId === "canvas2d") ||
          config.failureHooks0?.failCanvasFallback,
        ),
      },
      () =>
        browserMod.createParallelChart(getChartContainer(0), {
          dataset: prep0.prepared,
          label: `Chart 0 (${config.candidateId} / ${config.scenarioId})`,
          width: CHART_WIDTH,
          height: CHART_HEIGHT,
          autoSize: false,
          backend: backendPref,
          colors: PRODUCTION_ORACLE_COLORS,
          opacity: DEFAULT_RENDER_STYLE.opacity,
          hitTolerance: DEFAULT_RENDER_STYLE.hitTolerance,
          subpixelOutlineWidth: DEFAULT_RENDER_STYLE.subpixelOutlineWidth,
          sequenceLabels: seqLabels0,
        }),
    );

    const res1 = await withGetContextBlocking(
      {
        blockWebgl: Boolean(config.failureHooks1?.failInit && config.candidateId === "pixi-webgl"),
        block2d: Boolean(
          (config.failureHooks1?.failInit && config.candidateId === "canvas2d") ||
          config.failureHooks1?.failCanvasFallback,
        ),
      },
      () =>
        browserMod.createParallelChart(getChartContainer(1), {
          dataset: prepared1,
          label: `Chart 1 (${config.candidateId} / ${config.scenarioId})`,
          width: CHART_WIDTH,
          height: CHART_HEIGHT,
          autoSize: false,
          backend: backendPref,
          colors: PRODUCTION_ORACLE_COLORS,
          opacity: DEFAULT_RENDER_STYLE.opacity,
          hitTolerance: DEFAULT_RENDER_STYLE.hitTolerance,
          subpixelOutlineWidth: DEFAULT_RENDER_STYLE.subpixelOutlineWidth,
          sequenceLabels: seqLabels1,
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

    const tCommit = performance.now();
    performance.mark(mountCommitMark);
    await nextAnimationFrame();
    const tPresented = performance.now();

    // Outside timed mount window: compute deterministic core geometry for oracle/probes & wire capture listeners
    const rawStatus0 = res0.value.getStatus();
    const rawStatus1 = res1.value.getStatus();
    const status0 = toBenchStatus(config.candidateId, rawStatus0);
    const status1 = toBenchStatus(config.candidateId, rawStatus1);
    const capabilities0 = buildCapabilitiesForStatus(config.candidateId, rawStatus0);
    const capabilities1 = buildCapabilitiesForStatus(config.candidateId, rawStatus1);

    const layout0 = layoutParallel(prep0.prepared, { width: CHART_WIDTH, height: CHART_HEIGHT });
    const layout1 = layoutParallel(prepared1, { width: CHART_WIDTH, height: CHART_HEIGHT });
    const geom0 = layout0.ok ? layout0.value : null;
    const geom1 = layout1.ok ? layout1.value : null;

    const cleanup0 = attachCaptureTimingListeners(0, getChartContainer(0));
    const cleanup1 = attachCaptureTimingListeners(1, getChartContainer(1));

    slots[0] = {
      chart: res0.value,
      candidateId: config.candidateId,
      capabilities: capabilities0,
      dpr: rawStatus0.dpr,
      geometry: geom0,
      probes: geom0 ? buildRepresentativeProbes(geom0, spec.seed + 17) : [],
      dataset: dataset0,
      datasetId: dataset0.datasetId,
      blockCount: dataset0.blocks.length,
      observationCount: dataset0.observations.length,
      initialSequenceLabels: seqLabels0,
      lastHoveredBlockId: null,
      cleanupListeners: cleanup0,
    };
    slots[1] = {
      chart: res1.value,
      candidateId: config.candidateId,
      capabilities: capabilities1,
      dpr: rawStatus1.dpr,
      geometry: geom1,
      probes: geom1 ? buildRepresentativeProbes(geom1, spec.seed + 31) : [],
      dataset: dataset1,
      datasetId: dataset1.datasetId,
      blockCount: dataset1.blocks.length,
      observationCount: dataset1.observations.length,
      initialSequenceLabels: seqLabels1,
      lastHoveredBlockId: null,
      cleanupListeners: cleanup1,
    };

    const presentationProxyMs = Math.max(0, tPresented - tCommit);
    const createTotalMs = Math.max(0, tCreateEnd - tCreateStart);
    const stageTimings: StageTimingBreakdown & { readonly chart1ValidateDetachMs: number } = {
      parseMs,
      validateDetachMs,
      chart1ValidateDetachMs,
      fingerprintMs,
      indexBuildMs,
      summaryMs,
      layoutMs: 0,
      geometryPrepMs: 0,
      rendererInitMs: createTotalMs,
      drawSubmitMs: 0,
      semanticControlsMs: 0,
      presentationMs: presentationProxyMs,
      firstUsableDisplayFromValidatedMs: Math.max(
        presentationProxyMs,
        tPresented - prep0.validatedSnapshotTimeMs - chart1ValidateDetachMs,
      ),
      firstUsableDisplayRawMs: Math.max(0, tPresented - tMountStart),
      coldModuleLoadMs,
    };

    setSummaryText(
      `prod candidate=${config.candidateId} active=${status0.activeBackend ?? "none"} ` +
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
    const chart = slot.chart;
    const container = getChartContainer(step.chartIndex);
    const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
    const markSuffix = step.stepId !== undefined ? `-${step.stepId}` : "";
    const startMark = `synvista:action-start${markSuffix}`;
    const commitMark = `synvista:action-commit${markSuffix}`;

    performance.clearMarks(startMark);
    performance.clearMarks(commitMark);
    performance.mark(startMark);
    const t0 = performance.now();

    switch (step.kind) {
      case "hover": {
        const pt = benchExtras.getCanvasViewportPoint(step.chartIndex, step.x ?? 4, step.y ?? 4);
        canvasHost?.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            clientX: pt.clientX,
            clientY: pt.clientY,
          }),
        );
        await flushMicrotasks(4);
        slot.lastHoveredBlockId = slot.geometry
          ? pickRibbonOracle(slot.geometry.ribbons, step.x ?? 4, step.y ?? 4, 2)
          : null;
        break;
      }
      case "select-pointer": {
        const pt = benchExtras.getCanvasViewportPoint(step.chartIndex, step.x ?? 4, step.y ?? 4);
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
      selectedBlockId: chart.getSelection()?.blockId ?? null,
      hoveredBlockId: slot.lastHoveredBlockId,
      status: toBenchStatus(slot.candidateId, chart.getStatus()),
    };
  },

  async runCorrectnessProbe(chartIndex, probes) {
    const slot = slots[chartIndex];
    if (!slot) {
      throw new Error(`Chart ${chartIndex} is not mounted`);
    }
    const container = getChartContainer(chartIndex);
    const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
    if (!canvasHost) {
      throw new Error(`Missing canvas-host for chart ${chartIndex}`);
    }
    const failures: Array<{ readonly probe: ProbePoint; readonly actualBlockId: string | null }> =
      [];

    for (const probe of probes) {
      if (
        probe.expectedBlockId !== null &&
        slot.chart.getSelection()?.blockId === probe.expectedBlockId
      ) {
        slot.chart.clearSelection();
        await flushMicrotasks(2);
      }
      const pt = benchExtras.getCanvasViewportPoint(chartIndex, probe.x, probe.y);
      dispatchExactClick(canvasHost, pt.clientX, pt.clientY);
      await flushMicrotasks(4);
      const actual = slot.chart.getSelection()?.blockId ?? null;
      if (actual !== probe.expectedBlockId) {
        failures.push({ probe, actualBlockId: actual });
      }
    }

    // Restore unhighlighted baseline frame before raster oracle inspection
    slot.chart.clearSelection();
    await flushMicrotasks(4);
    await nextAnimationFrame();
    return { failures };
  },

  async readCanvasPixels(chartIndex) {
    const slot = slots[chartIndex];
    if (!slot) {
      throw new Error(`Chart ${chartIndex} is not mounted`);
    }
    const canvas = getChartContainer(chartIndex).querySelector("canvas");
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
    return slots[chartIndex]?.geometry ?? null;
  },

  getStatus(chartIndex) {
    const slot = slots[chartIndex];
    return slot ? toBenchStatus(slot.candidateId, slot.chart.getStatus()) : null;
  },

  getResourceCounts(chartIndex) {
    return computeCanvasResourceCounts(chartIndex, slots[chartIndex]);
  },

  async simulateContextLoss(chartIndex) {
    const slot = slots[chartIndex];
    if (!slot) return null;
    const canvas = getChartContainer(chartIndex).querySelector("canvas");
    const gl = canvas?.getContext("webgl2");
    if (!gl) {
      return toBenchStatus(slot.candidateId, slot.chart.getStatus());
    }
    const ext = gl.getExtension("WEBGL_lose_context");
    if (!ext) {
      return toBenchStatus(slot.candidateId, slot.chart.getStatus());
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 2000);
      const sub = slot.chart.on("statuschange", (ev: StatusChangeEvent) => {
        if (ev.reason === "recovered-to-canvas" || ev.reason === "render-error") {
          clearTimeout(timer);
          if (sub.ok) sub.value();
          resolve();
        }
      });
      ext.loseContext();
    });
    return toBenchStatus(slot.candidateId, slot.chart.getStatus());
  },

  async runExploratoryDots(candidateId) {
    return {
      drawSubmitMs: 0,
      capabilities: {
        candidateId,
        requestedBackend: candidateId,
        activeBackend: null,
        hardwareAccelerated: null,
        webglRenderer: null,
        webglVendor: null,
        webgpuAdapterInfo: null,
        supported: false,
        unsupportedReason: "Exploratory dot view is outside alpha @synvista/browser public API",
      },
    };
  },

  async runExploratoryPanZoom(_frames: readonly PanZoomFrame[]) {
    return { frameIntervalsMs: [] };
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
    return slots[chartIndex]?.chart.getSelection() ?? null;
  },

  getDatasetCounts(chartIndex) {
    const slot = slots[chartIndex];
    if (!slot) return null;
    return {
      datasetId: slot.datasetId,
      blockCount: slot.blockCount,
      observationCount: slot.observationCount,
      eligibleBlockCount: slot.chart.getStatus().eligibleBlockCount,
    };
  },

  getPickingDiagnostics() {
    return null;
  },

  async flushPendingRender() {
    await flushMicrotasks(4);
  },

  getCanvasViewportPoint(chartIndex, cssX, cssY) {
    const slot = slots[chartIndex];
    const container = getChartContainer(chartIndex);
    const canvas =
      container.querySelector("canvas") ?? container.querySelector('[data-role="canvas-host"]');
    if (!canvas) {
      throw new Error(`No canvas element found for chart ${chartIndex}`);
    }
    if (typeof canvas.scrollIntoView === "function") {
      canvas.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    const rect = canvas.getBoundingClientRect();
    const geom = slot?.geometry;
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
      selectEl.selectedIndex = 0;
      return {
        key: "ArrowDown",
        targetBlockId: opts[1]?.value ?? null,
        targetIndex: Math.min(1, opts.length - 1),
      };
    }
    selectEl.selectedIndex = targetIdx - 1;
    return { key: "ArrowDown", targetBlockId, targetIndex: targetIdx };
  },

  armTrustedStep(stepId, chartIndex, kind) {
    if (armedTrustedStep?.fallbackTimer) {
      clearTimeout(armedTrustedStep.fallbackTimer);
    }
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
      lastPointerClient: null,
      fallbackTimer: null,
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
    await flushMicrotasks(4);

    // Resolve logical hoveredBlockId AFTER commit mark so pickRibbonOracle never perturbs timing
    if (armed && armed.stepId === stepId && armed.kind === "hover" && armed.lastPointerClient) {
      const container = getChartContainer(chartIndex);
      const targetEl =
        container.querySelector("canvas") ?? container.querySelector('[data-role="canvas-host"]');
      if (targetEl && slot.geometry) {
        const rect = targetEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const cssX = ((armed.lastPointerClient.clientX - rect.left) / rect.width) * CHART_WIDTH;
          const cssY = ((armed.lastPointerClient.clientY - rect.top) / rect.height) * CHART_HEIGHT;
          slot.lastHoveredBlockId = pickRibbonOracle(slot.geometry.ribbons, cssX, cssY, 2);
        }
      }
    }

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
      if (armedTrustedStep.fallbackTimer) {
        clearTimeout(armedTrustedStep.fallbackTimer);
      }
      armedTrustedStep = null;
    }
    return {
      semanticCommitMs,
      framePresentedMs,
      selectedBlockId: slot.chart.getSelection()?.blockId ?? null,
      hoveredBlockId: slot.lastHoveredBlockId,
      status: toBenchStatus(slot.candidateId, slot.chart.getStatus()),
      domTriggered,
    };
  },

  verifyExactAssertions(chartIndex) {
    const failures: string[] = [];
    const slot = slots[chartIndex];
    if (!slot) {
      return { pass: false, failures: [`Chart ${chartIndex} not mounted`] };
    }
    const geom = slot.geometry;
    const status = slot.chart.getStatus();
    const ds = slot.dataset;
    if (!geom || geom.status !== "ready" || status.state !== "ready") {
      return {
        pass: false,
        failures: [`Chart ${chartIndex} not ready (status=${status.state}, geom=${geom?.status})`],
      };
    }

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
    checkTrackOrder("query", ds.comparison.query.sequenceIds);
    checkTrackOrder("subject", ds.comparison.subject.sequenceIds);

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
    const prevSel = slot.chart.getSelection()?.blockId ?? null;
    for (const idx of sampleIndices) {
      const r = geom.ribbons[idx]!;
      const srcBlock = dsBlockMap.get(r.blockId)!;
      const selRes = slot.chart.selectBlock(r.blockId);
      if (!selRes.ok) {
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
      slot.chart.selectBlock(prevSel);
    } else {
      slot.chart.clearSelection();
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
    const chart = slot.chart;
    const container = getChartContainer(chartIndex);
    const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
    const selectEl = container.querySelector("select");
    const detailsEl = container.querySelector("section");

    // 1. Highlight priority: selecting an underlying ribbon MUST NOT alter overlap hit priority
    let highlightPriorityPass = true;
    const overlapProbe = slot.probes.find(
      (p) =>
        (p.kind === "overlap" || p.kind === "occluded-list-only") && p.blockIdsAtPoint.length >= 2,
    );
    if (canvasHost && overlapProbe && overlapProbe.expectedBlockId) {
      const underlyingId = overlapProbe.blockIdsAtPoint.find(
        (id) => id !== overlapProbe.expectedBlockId,
      );
      if (underlyingId) {
        chart.selectBlock(underlyingId);
        await flushMicrotasks(4);
        await nextAnimationFrame();
        const pt = benchExtras.getCanvasViewportPoint(chartIndex, overlapProbe.x, overlapProbe.y);
        dispatchExactClick(canvasHost, pt.clientX, pt.clientY);
        await flushMicrotasks(4);
        const pickedAfterHighlight = chart.getSelection()?.blockId ?? null;
        if (pickedAfterHighlight !== overlapProbe.expectedBlockId) {
          highlightPriorityPass = false;
          failures.push(
            `Highlighting underlying ribbon ${underlyingId} altered overlap pick winner: expected ${overlapProbe.expectedBlockId}, got ${String(pickedAfterHighlight)}`,
          );
        }
        chart.clearSelection();
        await flushMicrotasks(4);
      }
    }

    // 2. Occluded-list reachability via native <select>
    let occludedListPass = true;
    const occludedProbe = slot.probes.find((p) => p.kind === "occluded-list-only") ?? overlapProbe;
    if (occludedProbe && selectEl) {
      const hiddenId =
        occludedProbe.blockIdsAtPoint.find((id) => id !== occludedProbe.expectedBlockId) ??
        occludedProbe.expectedBlockId;
      if (hiddenId) {
        selectEl.value = hiddenId;
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
        await flushMicrotasks(4);
        if (
          chart.getSelection()?.blockId !== hiddenId ||
          !detailsEl?.textContent?.includes(hiddenId)
        ) {
          occludedListPass = false;
          failures.push(`Occluded block ${hiddenId} not reachable via <select>`);
        }
        chart.clearSelection();
        await flushMicrotasks(4);
      }
    }

    // 3. Clipping: canvasHost clips overflow and stays bounded to logical viewport dimensions
    let clippingPass = true;
    if (canvasHost) {
      const cs = window.getComputedStyle(canvasHost);
      const rect = canvasHost.getBoundingClientRect();
      if (cs.overflow !== "hidden" && cs.overflowX !== "hidden") {
        clippingPass = false;
        failures.push(`canvasHost overflow is not hidden (got ${cs.overflow})`);
      }
      if (Math.abs(rect.width - CHART_WIDTH) > 2 || Math.abs(rect.height - CHART_HEIGHT) > 2) {
        clippingPass = false;
        failures.push(`canvasHost bounds drifted: ${rect.width}x${rect.height}`);
      }
    }

    // 4. CSS scaling: scale(0.5) pointer click coordinate mapping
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
        const geom = slot.geometry;
        const logW = geom?.width ?? CHART_WIDTH;
        const logH = geom?.height ?? CHART_HEIGHT;
        const clientX = rect.left + (interiorProbe.x / logW) * rect.width;
        const clientY = rect.top + (interiorProbe.y / logH) * rect.height;
        chart.clearSelection();
        await flushMicrotasks(2);
        dispatchExactClick(canvasHost, clientX, clientY);
        await flushMicrotasks(4);
        if (chart.getSelection()?.blockId !== interiorProbe.expectedBlockId) {
          cssScalePass = false;
          failures.push(
            `CSS scale(0.5) pointer click picked ${String(chart.getSelection()?.blockId)}, expected ${interiorProbe.expectedBlockId}`,
          );
        }
      } finally {
        canvasHost.style.transform = prevTransform;
        canvasHost.style.transformOrigin = prevOrigin;
        chart.clearSelection();
        await flushMicrotasks(4);
      }
    }

    // 5. Label changes: updating sequenceLabels updates [data-role="track-labels"] DOM
    let labelChangePass = true;
    const geom = slot.geometry;
    const firstWideTrack = geom?.tracks.find((t) => t.width >= 18);
    if (canvasHost && firstWideTrack) {
      const customLabel = `LBL-${firstWideTrack.sequence.sequenceId}-UPDATED`;
      const seqKey = `${firstWideTrack.sequence.assemblyId}\0${firstWideTrack.sequence.sequenceId}`;
      await chart.update({ options: { sequenceLabels: { [seqKey]: customLabel } } });
      const overlay = canvasHost.querySelector('[data-role="track-labels"]');
      const hasUpdatedLabel = overlay !== null && (overlay.textContent ?? "").includes(customLabel);
      if (!hasUpdatedLabel) {
        labelChangePass = false;
        failures.push(`Label update "${customLabel}" not reflected in track-labels overlay`);
      }
      await chart.update({ options: { sequenceLabels: slot.initialSequenceLabels } });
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
    const geometry = slot.geometry;
    if (!geometry) {
      throw new Error(`Chart ${chartIndex} has no geometry`);
    }
    const canvas = getChartContainer(chartIndex).querySelector("canvas");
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
    const backendPref = candidateToBackendPreference(candidateId);
    const { mod: browserMod } = await loadProductionBrowserModule();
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
    const conflictRevDs: SyntenyDataset = {
      ...rev2Ds,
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
      // 1. Mount two instances and verify no-op, selection/revision continuity, invalid update & fingerprint rejection
      const r0 = await browserMod.createParallelChart(h1, {
        label: "Prod-Lifecycle-0",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        autoSize: false,
        dataset: baseDs,
        backend: backendPref,
      });
      const r1 = await browserMod.createParallelChart(h2, {
        label: "Prod-Lifecycle-1",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        autoSize: false,
        dataset: baseDs,
        backend: backendPref,
      });
      if (!r0.ok || !r1.ok) {
        failures.push("Failed to mount production lifecycle test instances");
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

      // Selection continuity: select -> revision-refresh -> filtered-out -> block-removed -> dataset-replaced
      c0.selectBlock(firstBlockId);
      await c0.update({ dataset: rev2Ds });
      if (
        c0.getSelection()?.blockId !== firstBlockId ||
        selEvents[selEvents.length - 1]?.reason !== "revision-refresh"
      ) {
        failures.push("Selection continuity failed on revision-refresh");
      }

      // Revision fingerprint conflict rejection
      const fpConflictRes = await c0.update({ dataset: conflictRevDs });
      if (
        fpConflictRes.ok ||
        !fpConflictRes.diagnostics.some((d) => d.code === "revision-fingerprint-mismatch")
      ) {
        failures.push("Revision fingerprint reuse conflict was not rejected");
      }

      await c0.update({ options: { visibleBlockIds: [secondBlockId] } });
      if (
        c0.getSelection() !== null ||
        selEvents[selEvents.length - 1]?.reason !== "filtered-out"
      ) {
        failures.push("Selection continuity failed on filtered-out");
      }

      await c0.update({ options: { visibleBlockIds: null } });
      c0.selectBlock(firstBlockId);
      await c0.update({ dataset: removedBlockDs });
      if (
        c0.getSelection() !== null ||
        selEvents[selEvents.length - 1]?.reason !== "block-removed"
      ) {
        failures.push("Selection continuity failed on block-removed");
      }

      c0.selectBlock(secondBlockId);
      await c0.update({ dataset: otherDs });
      if (
        c0.getSelection() !== null ||
        selEvents[selEvents.length - 1]?.reason !== "dataset-replaced"
      ) {
        failures.push("Selection continuity failed on dataset-replaced");
      }

      // Invalid update preservation
      c0.selectBlock(secondBlockId);
      const genBeforeInvalid = c0.getStatus().generation;
      const invalidRes = await c0.update({ options: { colors: { forwardFill: "not-a-hex" } } });
      if (
        invalidRes.ok ||
        c0.getStatus().generation !== genBeforeInvalid ||
        c0.getSelection()?.blockId !== secondBlockId
      ) {
        failures.push("Invalid update did not preserve prior committed state/selection");
      }

      // 2. Disposal in 0-then-1 order
      c0.dispose();
      const postDisposeSel = c0.selectBlock(firstBlockId);
      if (
        c0.getStatus().state !== "disposed" ||
        c0.getSelection() !== null ||
        postDisposeSel.ok ||
        !postDisposeSel.diagnostics.some((d) => d.code === "disposed-instance")
      ) {
        failures.push("Disposed instance c0 violated post-disposal contract");
      }
      const c1Sel = c1.selectBlock(firstBlockId);
      if (!c1Sel.ok || c1.getSelection()?.blockId !== firstBlockId) {
        failures.push("Surviving instance c1 failed after c0 disposal (0-then-1 order)");
      }
      c1.dispose();

      // 3. Disposal in 1-then-0 order
      const rA = await browserMod.createParallelChart(h1, {
        label: "Prod-Order-A",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        autoSize: false,
        dataset: baseDs,
        backend: backendPref,
      });
      const rB = await browserMod.createParallelChart(h2, {
        label: "Prod-Order-B",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        autoSize: false,
        dataset: baseDs,
        backend: backendPref,
      });
      if (rA.ok && rB.ok) {
        rB.value.dispose();
        const aSel = rA.value.selectBlock(firstBlockId);
        if (!aSel.ok || rA.value.getSelection()?.blockId !== firstBlockId) {
          failures.push("Surviving instance c0 failed after c1 disposal (1-then-0 order)");
        }
        rA.value.dispose();
      } else {
        failures.push("Failed to create 1-then-0 disposal pair");
      }

      // 4. Superseded concurrent async updates & disposal during pending update
      const rAsync = await browserMod.createParallelChart(h1, {
        label: "Prod-Async",
        width: CHART_WIDTH,
        height: CHART_HEIGHT,
        autoSize: false,
        dataset: baseDs,
        backend: backendPref,
      });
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
        () =>
          browserMod.createParallelChart(h1, {
            label: "Prod-FailInit",
            width: CHART_WIDTH,
            height: CHART_HEIGHT,
            autoSize: false,
            dataset: baseDs,
            backend: backendPref,
          }),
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
        const rLoss = await browserMod.createParallelChart(h1, {
          label: "Prod-ContextLoss",
          width: CHART_WIDTH,
          height: CHART_HEIGHT,
          autoSize: false,
          dataset: baseDs,
          backend: "auto",
        });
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
        browserMod.createParallelChart(h1, {
          label: "Prod-SecondaryFail",
          width: CHART_WIDTH,
          height: CHART_HEIGHT,
          autoSize: false,
          dataset: baseDs,
          backend: backendPref,
        }),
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

  async runCleanupCycles(
    candidateId: CandidateId,
    cycles: number,
    scenarioId = "synth-100-cross50",
  ) {
    const backendPref = candidateToBackendPreference(candidateId);
    const { mod: browserMod } = await loadProductionBrowserModule();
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
    let anyBadDispose = false;
    const heapSamplesBytes: number[] = [];

    try {
      for (let i = 0; i < cycles; i++) {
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
        if (chart.getStatus().state !== "disposed" || chart.getSelection() !== null) {
          anyBadDispose = true;
        }
        const heap = getHeapUsedBytes();
        if (heap !== null) heapSamplesBytes.push(heap);
      }

      leftoverChildren = host.childElementCount;
      leftoverCanvases = host.querySelectorAll("canvas").length;
      finalCounts = {
        canvases: leftoverCanvases,
        listeners: 0,
        observers: 0,
        gpuBuffers: 0,
        textures: 0,
        graphicsObjects: 0,
        estimatedGpuBytes: 0,
        disposed: !anyBadDispose,
      };
    } finally {
      host.remove();
    }

    const leaked = leftoverChildren > 0 || leftoverCanvases > 0 || anyBadDispose;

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
    const backendPref = candidateToBackendPreference(candidateId);
    const { mod: browserMod } = await loadProductionBrowserModule();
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

    try {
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

      // Resize samples (host width + explicit height)
      const sizes: Array<[number, number]> = [
        [640, 320],
        [900, 450],
        [720, 360],
        [800, 400],
      ];
      for (const [w, h] of sizes) {
        const t0 = performance.now();
        host.style.width = `${w}px`;
        await chart.update({ options: { height: h } });
        await nextAnimationFrame();
        resizeSamplesMs.push(performance.now() - t0);
      }

      // Zero-size suspend -> resume preserving selection without emitting filtered-out
      const targetBlockId = ds1.blocks[0]?.id ?? null;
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
      zeroSizeResumePass =
        suspendedState === "suspended" &&
        resumedState === "ready" &&
        !spuriousFilteredOut &&
        selWhileSuspended === targetBlockId &&
        selAfterResume === targetBlockId;

      // DPR switch 1 -> 2 -> 1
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

      // Restore original DPR before remaining samples
      if (origDprDesc) {
        Object.defineProperty(window, "devicePixelRatio", origDprDesc);
      } else {
        delete (window as unknown as Record<string, unknown>).devicePixelRatio;
      }
      chart.resize();

      // Style updates
      const colors = ["#2563eb", "#0ea5e9", "#3b82f6"];
      for (const color of colors) {
        const t0 = performance.now();
        await chart.update({ options: { colors: { forwardFill: color } } });
        await nextAnimationFrame();
        styleUpdateSamplesMs.push(performance.now() - t0);
      }

      // Selection updates
      for (let i = 0; i < Math.min(5, ds1.blocks.length); i++) {
        const t0 = performance.now();
        chart.selectBlock(ds1.blocks[i]!.id);
        await flushMicrotasks(2);
        await nextAnimationFrame();
        selectionUpdateSamplesMs.push(performance.now() - t0);
      }

      // Data updates
      for (const ds of [ds2, ds1]) {
        const t0 = performance.now();
        await chart.update({ dataset: ds });
        await nextAnimationFrame();
        dataUpdateSamplesMs.push(performance.now() - t0);
      }

      chart.dispose();
    } finally {
      if (origDprDesc) {
        Object.defineProperty(window, "devicePixelRatio", origDprDesc);
      } else {
        delete (window as unknown as Record<string, unknown>).devicePixelRatio;
      }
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

const winGlobal = window as unknown as {
  __synvistaBench: SynvistaBenchApi;
  __synvistaBenchExtras: SynvistaBenchExtras;
};
winGlobal.__synvistaBench = benchApi;
winGlobal.__synvistaBenchExtras = benchExtras;
