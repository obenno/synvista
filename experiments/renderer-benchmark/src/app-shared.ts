import {
  prepareDataset,
  type ParallelGeometry,
  type PreparedDataset,
  type SyntenyDataset,
} from "@synvista/core";
import { DEFAULT_RENDER_STYLE, evaluateRasterAgainstOracle } from "./oracle.js";
import type {
  ActionTraceStep,
  CandidateId,
  ChartStatus,
  FailureInjectionHooks,
  PanZoomFrame,
  ProbePoint,
  RasterCheckResult,
  RendererCapabilities,
  ResourceCounts,
  StageTimingBreakdown,
  SynvistaBenchApi,
  WorkloadScenarioSpec,
} from "./types.js";
import { SCENARIO_CATALOG, buildSyntheticDataset, getScenarioSpec } from "./workloads.js";

declare const __SYNVISTA_CORE_PREPARE_SHA256__: string | undefined;

export const CHART_WIDTH = 800;
export const CHART_HEIGHT = 400;

export const ZERO_RESOURCE_COUNTS: ResourceCounts = {
  canvases: 0,
  listeners: 0,
  observers: 0,
  gpuBuffers: 0,
  textures: 0,
  graphicsObjects: 0,
  estimatedGpuBytes: 0,
  disposed: true,
};

export interface SynvistaBenchExtras {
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

export interface ArmedTrustedStep {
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

export interface TrustedStepControl {
  getArmedStep(): ArmedTrustedStep | null;
  startArmedStep(armed: ArmedTrustedStep): void;
  commitArmedStep(armed: ArmedTrustedStep): void;
}

export interface ViewportPoint {
  readonly clientX: number;
  readonly clientY: number;
  readonly rectWidth: number;
  readonly rectHeight: number;
}

export interface SlotInteractionHelpers {
  readonly container: HTMLElement;
  getCanvasViewportPoint(chartIndex: 0 | 1, cssX: number, cssY: number): ViewportPoint;
}

export interface MountedChartSlotBase {
  readonly capabilities: RendererCapabilities;
  readonly dpr: number;
  readonly probes: ProbePoint[];
  readonly dataset: SyntenyDataset;
  readonly datasetId: string;
  readonly blockCount: number;
  readonly observationCount: number;
  getGeometry(): ParallelGeometry | null;
  getStatus(): ChartStatus;
  getSelection(): {
    readonly datasetId: string;
    readonly revision: string;
    readonly blockId: string;
  } | null;
  getHoveredBlockId(): string | null;
  getCanvas(container: HTMLElement): HTMLCanvasElement | null;
  getResourceCounts(chartIndex: 0 | 1): ResourceCounts | null;
  getPickingDiagnostics(): {
    readonly nativeContainHits: number;
    readonly nativeDiscrepancies: number;
    readonly analyticalToleranceFallbackHits: number;
  } | null;
  selectBlock(blockId: string): {
    readonly ok: boolean;
    readonly value?: {
      readonly block: {
        readonly query: { readonly start: number; readonly end: number };
        readonly subject: { readonly start: number; readonly end: number };
      };
    };
  };
  clearSelection(): void;
  flushPendingRender(): Promise<void>;
  updateSequenceLabels(labels: Record<string, string>): Promise<void>;
  restoreSequenceLabels(): Promise<void>;
  simulateContextLoss(chartIndex: 0 | 1): Promise<ChartStatus>;
  runInteractionKind(step: ActionTraceStep, helpers: SlotInteractionHelpers): Promise<void>;
  probePoint(
    chartIndex: 0 | 1,
    probe: ProbePoint,
    helpers: SlotInteractionHelpers,
  ): Promise<string | null>;
  afterCorrectnessProbes?(): Promise<void>;
  pickOverlapAfterHighlight(
    chartIndex: 0 | 1,
    probe: ProbePoint,
    helpers: SlotInteractionHelpers,
  ): Promise<string | null>;
  testClipping(
    canvasHost: HTMLElement,
  ): Promise<{ readonly pass: boolean; readonly failure?: string }>;
  clickCanvasHostForCssScale(
    canvasHost: HTMLElement,
    clientX: number,
    clientY: number,
  ): Promise<void>;
  afterTrustedStepCommit?(armed: ArmedTrustedStep, chartIndex: 0 | 1): void;
  runExploratoryPanZoom?(
    frames: readonly PanZoomFrame[],
  ): Promise<{ readonly frameIntervalsMs: number[] }>;
  dispose(): void;
}

export interface MountChartsRequest {
  readonly candidateId: CandidateId;
  readonly scenarioId: string;
  readonly seed: number;
  readonly dpr: number;
  readonly dataset0: SyntenyDataset;
  readonly dataset1: SyntenyDataset;
  readonly prepared0: PreparedDataset;
  readonly prepared1: PreparedDataset;
  readonly seqLabels0: Record<string, string>;
  readonly seqLabels1: Record<string, string>;
  readonly failureHooks0?: FailureInjectionHooks;
  readonly failureHooks1?: FailureInjectionHooks;
  readonly trustedStep: TrustedStepControl;
}

export interface MountChartsResult {
  readonly coldModuleLoadMs: number;
  readonly layoutMs: number;
  readonly geometryPrepMs: number;
  readonly rendererInitMs: number;
  readonly drawSubmitMs: number;
  readonly semanticControlsMs: number;
  finalizeAfterPresent(): {
    readonly slot0: MountedChartSlotBase;
    readonly slot1: MountedChartSlotBase;
  };
}

export interface CleanupSession {
  runCycle(
    host: HTMLElement,
    index: number,
    dataset: SyntenyDataset,
  ): Promise<{
    readonly activeBackend?: string | null;
    readonly supported?: boolean;
    readonly initialCounts?: ResourceCounts;
    readonly finalCounts?: ResourceCounts;
    readonly badDispose?: boolean;
  }>;
  computeFinalResult?(input: {
    readonly leftoverChildren: number;
    readonly leftoverCanvases: number;
    readonly anyBadDispose: boolean;
    readonly lastCounts: ResourceCounts;
  }): {
    readonly finalCounts: ResourceCounts;
    readonly leaked: boolean;
  };
}

export interface ResizeProbeSession {
  resizeTo(width: number, height: number, dpr: number): Promise<void>;
  testZeroSizeSuspendResume(targetBlockId: string | null): Promise<boolean>;
  testDprSwitch(): Promise<boolean>;
  updateForwardColor(color: string): Promise<void>;
  selectBlockAndFlush(blockId: string): Promise<void>;
  updateDataset(dataset: SyntenyDataset): Promise<void>;
  dispose(): void;
}

export interface BenchmarkAppStrategy {
  readonly version: string;
  readonly summaryPrefix: string;
  defaultDpr(): number;
  validateCandidate?(candidateId: CandidateId): void;
  mountCharts(req: MountChartsRequest): Promise<MountChartsResult>;
  runExploratoryDots?(
    candidateId: CandidateId,
    count: 100_000 | 1_000_000,
    seed: number,
  ): Promise<{ readonly drawSubmitMs: number; readonly capabilities: RendererCapabilities }>;
  runLifecycleGate(candidateId: CandidateId): Promise<{
    readonly pass: boolean;
    readonly failures: string[];
    readonly notes: string[];
  }>;
  createCleanupSession(candidateId: CandidateId): Promise<CleanupSession>;
  createResizeProbeSession(
    candidateId: CandidateId,
    host: HTMLElement,
    ds1: SyntenyDataset,
  ): Promise<ResizeProbeSession>;
}

export interface LifecycleDatasets {
  readonly baseDs: SyntenyDataset;
  readonly rev2Ds: SyntenyDataset;
  readonly removedBlockDs: SyntenyDataset;
  readonly conflictRevDs: SyntenyDataset;
  readonly otherDs: SyntenyDataset;
  readonly firstBlockId: string;
  readonly secondBlockId: string;
}

export interface LifecycleInstanceAdapter {
  getGeneration(): number;
  getSelectionBlockId(): string | null;
  onSelectionChange(
    cb: (ev: { readonly blockId: string | null; readonly reason: string }) => void,
  ): void;
  updateNoop(): Promise<{ readonly ok: boolean }>;
  selectBlock(blockId: string): { readonly ok: boolean };
  updateDataset(
    ds: SyntenyDataset,
  ): Promise<{ readonly ok: boolean; readonly diagnostics: readonly { readonly code: string }[] }>;
  updateVisibleBlockIds(ids: readonly string[] | null): Promise<{ readonly ok: boolean }>;
  updateInvalidColor(): Promise<{ readonly ok: boolean }>;
  dispose(): void;
}

export function nextAnimationFrame(): Promise<number> {
  return new Promise((resolve) => requestAnimationFrame((ts) => resolve(ts)));
}

export function flushMicrotasks(depth = 4): Promise<void> {
  let p = Promise.resolve();
  for (let i = 0; i < depth; i++) {
    p = p.then(() => undefined);
  }
  return p;
}

export function getHeapUsedBytes(): number | null {
  const mem = (performance as PerfWithMemory).memory;
  return mem && typeof mem.usedJSHeapSize === "number" ? mem.usedJSHeapSize : null;
}

export function getChartContainer(index: 0 | 1): HTMLElement {
  const el = document.getElementById(`chart-${index}`);
  if (!el) throw new Error(`Missing chart container #chart-${index}`);
  return el;
}

export function setSummaryText(text: string): void {
  const el = document.getElementById("bench-summary");
  if (el) el.textContent = text;
}

export function makeLifecycleHost(sandbox: HTMLElement): HTMLDivElement {
  const div = document.createElement("div");
  div.style.width = `${CHART_WIDTH}px`;
  div.style.height = `${CHART_HEIGHT}px`;
  sandbox.appendChild(div);
  return div;
}

export function extractSeqLabels(ds: SyntenyDataset): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of ds.sequences) {
    if (typeof s.label === "string" && s.label.length > 0) {
      out[`${s.assemblyId}\0${s.id}`] = s.label;
    }
  }
  return out;
}

export function dispatchExactClick(target: EventTarget, clientX: number, clientY: number): void {
  // MouseEventInit truncates clientX/clientY to integer WebIDL long; preserve exact float CSS coordinates
  const ev = new Event("click", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "clientX", { value: clientX });
  Object.defineProperty(ev, "clientY", { value: clientY });
  target.dispatchEvent(ev);
}

export function uint8ToBase64(bytes: Uint8Array | Uint8ClampedArray): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
}

export function readRgbaFromCanvas(canvas: HTMLCanvasElement): {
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

export function prepareDatasetMeasured(dataset: SyntenyDataset): {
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

const fetchedDatasetJsonCache = new Map<string, string>();
const fetchedDatasetCache = new Map<string, SyntenyDataset>();

export async function resolveScenarioRawJson(spec: WorkloadScenarioSpec): Promise<string> {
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

export async function resolveScenarioDataset(spec: WorkloadScenarioSpec): Promise<SyntenyDataset> {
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

export function buildLifecycleDatasets(): LifecycleDatasets {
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
  return {
    baseDs,
    rev2Ds,
    removedBlockDs,
    conflictRevDs,
    otherDs,
    firstBlockId: baseDs.blocks[0]!.id,
    secondBlockId: baseDs.blocks[1]!.id,
  };
}

export async function runCommonLifecycleChecks(opts: {
  readonly datasets: LifecycleDatasets;
  readonly h1: HTMLElement;
  readonly h2: HTMLElement;
  readonly failures: string[];
  readonly createInstance: (
    host: HTMLElement,
    label: string,
    dpr: number,
  ) => Promise<LifecycleInstanceAdapter | null>;
  readonly checkRevisionConflict?: boolean;
  readonly verifyPostDispose?: (
    instance: LifecycleInstanceAdapter,
    firstBlockId: string,
  ) => string | null;
}): Promise<boolean> {
  const { datasets, h1, h2, failures, createInstance } = opts;
  const { baseDs, rev2Ds, removedBlockDs, conflictRevDs, otherDs, firstBlockId, secondBlockId } =
    datasets;

  // 1. Mount two instances and verify no-op update, selection/revision continuity, invalid update preservation
  const c0 = await createInstance(h1, "Lifecycle-0", 2);
  const c1 = await createInstance(h2, "Lifecycle-1", 2);
  if (!c0 || !c1) {
    c0?.dispose();
    c1?.dispose();
    failures.push("Failed to mount lifecycle test instances");
    return false;
  }

  const selEvents: Array<{ blockId: string | null; reason: string }> = [];
  c0.onSelectionChange((ev) => selEvents.push({ blockId: ev.blockId, reason: ev.reason }));

  // No-op update
  const genBeforeNoop = c0.getGeneration();
  const noopRes = await c0.updateNoop();
  if (!noopRes.ok || c0.getGeneration() !== genBeforeNoop) {
    failures.push("No-op update mutated generation or failed");
  }

  // Selection continuity: select -> revision-refresh -> [optional fingerprint conflict] -> filtered-out -> block-removed -> dataset-replaced
  c0.selectBlock(firstBlockId);
  await c0.updateDataset(rev2Ds);
  if (
    c0.getSelectionBlockId() !== firstBlockId ||
    selEvents[selEvents.length - 1]?.reason !== "revision-refresh"
  ) {
    failures.push("Selection continuity failed on revision-refresh");
  }

  if (opts.checkRevisionConflict) {
    const fpConflictRes = await c0.updateDataset(conflictRevDs);
    if (
      fpConflictRes.ok ||
      !fpConflictRes.diagnostics.some((d) => d.code === "revision-fingerprint-mismatch")
    ) {
      failures.push("Revision fingerprint reuse conflict was not rejected");
    }
  }

  await c0.updateVisibleBlockIds([secondBlockId]);
  if (
    c0.getSelectionBlockId() !== null ||
    selEvents[selEvents.length - 1]?.reason !== "filtered-out"
  ) {
    failures.push("Selection continuity failed on filtered-out");
  }

  await c0.updateVisibleBlockIds(null);
  c0.selectBlock(firstBlockId);
  await c0.updateDataset(removedBlockDs);
  if (
    c0.getSelectionBlockId() !== null ||
    selEvents[selEvents.length - 1]?.reason !== "block-removed"
  ) {
    failures.push("Selection continuity failed on block-removed");
  }

  c0.selectBlock(secondBlockId);
  await c0.updateDataset(otherDs);
  if (
    c0.getSelectionBlockId() !== null ||
    selEvents[selEvents.length - 1]?.reason !== "dataset-replaced"
  ) {
    failures.push("Selection continuity failed on dataset-replaced");
  }

  // Invalid update preservation
  c0.selectBlock(secondBlockId);
  const genBeforeInvalid = c0.getGeneration();
  const invalidRes = await c0.updateInvalidColor();
  if (
    invalidRes.ok ||
    c0.getGeneration() !== genBeforeInvalid ||
    c0.getSelectionBlockId() !== secondBlockId
  ) {
    failures.push("Invalid update did not preserve prior committed state/selection");
  }

  // 2. Disposal in 0-then-1 order (c1 must stay functional after c0.dispose())
  c0.dispose();
  if (opts.verifyPostDispose) {
    const postErr = opts.verifyPostDispose(c0, firstBlockId);
    if (postErr) {
      failures.push(postErr);
    }
  }
  const c1Sel = c1.selectBlock(firstBlockId);
  if (!c1Sel.ok || c1.getSelectionBlockId() !== firstBlockId) {
    failures.push("Surviving instance c1 failed after c0 disposal (0-then-1 order)");
  }
  c1.dispose();

  // 3. Disposal in 1-then-0 order
  const cA = await createInstance(h1, "Order-A", 1);
  const cB = await createInstance(h2, "Order-B", 1);
  if (cA && cB) {
    cB.dispose();
    const aSel = cA.selectBlock(firstBlockId);
    if (!aSel.ok || cA.getSelectionBlockId() !== firstBlockId) {
      failures.push("Surviving instance c0 failed after c1 disposal (1-then-0 order)");
    }
    cA.dispose();
  } else {
    cA?.dispose();
    cB?.dispose();
    failures.push("Failed to create 1-then-0 disposal pair");
  }

  void baseDs;
  return true;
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

export function installBenchmarkHarness(strategy: BenchmarkAppStrategy): {
  readonly benchApi: SynvistaBenchApi;
  readonly benchExtras: SynvistaBenchExtras;
} {
  let armedTrustedStep: ArmedTrustedStep | null = null;
  const slots: [MountedChartSlotBase | null, MountedChartSlotBase | null] = [null, null];

  const trustedStep: TrustedStepControl = {
    getArmedStep() {
      return armedTrustedStep;
    },
    startArmedStep(armed) {
      const startMark = `synvista:action-start-${armed.stepId}`;
      performance.clearMarks(startMark);
      performance.mark(startMark);
      armed.startedAtMs = performance.now();
    },
    commitArmedStep(armed) {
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
    },
  };

  function disposeAllSlots(): void {
    for (let i = 0; i < 2; i++) {
      const slot = slots[i];
      if (slot) {
        slot.dispose();
        slots[i] = null;
      }
      const container = document.getElementById(`chart-${i}`);
      if (container) container.replaceChildren();
    }
  }

  function getCanvasViewportPoint(chartIndex: 0 | 1, cssX: number, cssY: number): ViewportPoint {
    const slot = slots[chartIndex];
    const container = getChartContainer(chartIndex);
    const canvas =
      slot?.getCanvas(container) ??
      container.querySelector("canvas") ??
      container.querySelector('[data-role="canvas-host"]');
    if (!canvas) {
      throw new Error(`No canvas element found for chart ${chartIndex}`);
    }
    if (typeof canvas.scrollIntoView === "function") {
      canvas.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    const rect = canvas.getBoundingClientRect();
    const geom = slot?.getGeometry();
    const logicalW = geom?.width && geom.width > 0 ? geom.width : CHART_WIDTH;
    const logicalH = geom?.height && geom.height > 0 ? geom.height : CHART_HEIGHT;
    return {
      clientX: rect.left + (cssX / logicalW) * rect.width,
      clientY: rect.top + (cssY / logicalH) * rect.height,
      rectWidth: rect.width,
      rectHeight: rect.height,
    };
  }

  const benchApi: SynvistaBenchApi = {
    version: strategy.version,

    async mountScene(config) {
      disposeAllSlots();

      const dpr = config.dpr ?? strategy.defaultDpr();
      const sharedPrepared = config.sharedPreparedDataset ?? true;
      const spec = getScenarioSpec(config.scenarioId);
      strategy.validateCandidate?.(config.candidateId);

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

      const mountRes = await strategy.mountCharts({
        candidateId: config.candidateId,
        scenarioId: config.scenarioId,
        seed: spec.seed,
        dpr,
        dataset0,
        dataset1,
        prepared0: prep0.prepared,
        prepared1,
        seqLabels0: extractSeqLabels(dataset0),
        seqLabels1: extractSeqLabels(dataset1),
        ...(config.failureHooks0 ? { failureHooks0: config.failureHooks0 } : {}),
        ...(config.failureHooks1 ? { failureHooks1: config.failureHooks1 } : {}),
        trustedStep,
      });

      const tCommit = performance.now();
      performance.mark(mountCommitMark);
      await nextAnimationFrame();
      const tPresented = performance.now();

      const { slot0, slot1 } = mountRes.finalizeAfterPresent();
      slots[0] = slot0;
      slots[1] = slot1;

      const status0 = slot0.getStatus();
      const status1 = slot1.getStatus();
      const presentationProxyMs = Math.max(0, tPresented - tCommit);
      const stageTimings: StageTimingBreakdown & { readonly chart1ValidateDetachMs: number } = {
        parseMs,
        validateDetachMs,
        chart1ValidateDetachMs,
        fingerprintMs,
        indexBuildMs,
        summaryMs,
        layoutMs: mountRes.layoutMs,
        geometryPrepMs: mountRes.geometryPrepMs,
        rendererInitMs: mountRes.rendererInitMs,
        drawSubmitMs: mountRes.drawSubmitMs,
        semanticControlsMs: mountRes.semanticControlsMs,
        presentationMs: presentationProxyMs,
        firstUsableDisplayFromValidatedMs: Math.max(
          presentationProxyMs,
          tPresented - prep0.validatedSnapshotTimeMs - chart1ValidateDetachMs,
        ),
        firstUsableDisplayRawMs: Math.max(0, tPresented - tMountStart),
        coldModuleLoadMs: mountRes.coldModuleLoadMs,
      };

      setSummaryText(
        `${strategy.summaryPrefix}candidate=${config.candidateId} active=${status0.activeBackend ?? "none"} ` +
          `scenario=${config.scenarioId} dpr=${dpr} blocks=${status0.eligibleBlockCount} ` +
          `fromValidated=${stageTimings.firstUsableDisplayFromValidatedMs?.toFixed(1)}ms`,
      );

      return {
        stageTimings,
        capabilities0: slot0.capabilities,
        capabilities1: slot1.capabilities,
        status0,
        status1,
      };
    },

    async runInteractionStep(step: ActionTraceStep) {
      const slot = slots[step.chartIndex];
      if (!slot) {
        throw new Error(`Chart ${step.chartIndex} is not mounted`);
      }
      const container = getChartContainer(step.chartIndex);
      const markSuffix = step.stepId !== undefined ? `-${step.stepId}` : "";
      const startMark = `synvista:action-start${markSuffix}`;
      const commitMark = `synvista:action-commit${markSuffix}`;

      performance.clearMarks(startMark);
      performance.clearMarks(commitMark);
      performance.mark(startMark);
      const t0 = performance.now();

      await slot.runInteractionKind(step, { container, getCanvasViewportPoint });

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
        selectedBlockId: slot.getSelection()?.blockId ?? null,
        hoveredBlockId: slot.getHoveredBlockId(),
        status: slot.getStatus(),
      };
    },

    async runCorrectnessProbe(chartIndex, probes) {
      const slot = slots[chartIndex];
      if (!slot) {
        throw new Error(`Chart ${chartIndex} is not mounted`);
      }
      const container = getChartContainer(chartIndex);
      const helpers: SlotInteractionHelpers = { container, getCanvasViewportPoint };
      const failures: Array<{
        readonly probe: ProbePoint;
        readonly actualBlockId: string | null;
      }> = [];

      for (const probe of probes) {
        const actual = await slot.probePoint(chartIndex, probe, helpers);
        if (actual !== probe.expectedBlockId) {
          failures.push({ probe, actualBlockId: actual });
        }
      }

      await slot.afterCorrectnessProbes?.();
      return { failures };
    },

    async readCanvasPixels(chartIndex) {
      const slot = slots[chartIndex];
      if (!slot) {
        throw new Error(`Chart ${chartIndex} is not mounted`);
      }
      const container = getChartContainer(chartIndex);
      const canvas = slot.getCanvas(container) ?? container.querySelector("canvas");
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
      return slots[chartIndex]?.getGeometry() ?? null;
    },

    getStatus(chartIndex) {
      return slots[chartIndex]?.getStatus() ?? null;
    },

    getResourceCounts(chartIndex) {
      const slot = slots[chartIndex];
      if (!slot) return null;
      return slot.getResourceCounts(chartIndex);
    },

    async simulateContextLoss(chartIndex) {
      const slot = slots[chartIndex];
      if (!slot) return null;
      return await slot.simulateContextLoss(chartIndex);
    },

    async runExploratoryDots(candidateId, count, seed = 2026) {
      if (strategy.runExploratoryDots) {
        return await strategy.runExploratoryDots(candidateId, count, seed);
      }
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

    async runExploratoryPanZoom(frames: readonly PanZoomFrame[]) {
      const slot = slots[0];
      if (!slot?.runExploratoryPanZoom) {
        return { frameIntervalsMs: [] };
      }
      return await slot.runExploratoryPanZoom(frames);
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
      return slots[chartIndex]?.getSelection() ?? null;
    },

    getDatasetCounts(chartIndex) {
      const slot = slots[chartIndex];
      if (!slot) return null;
      return {
        datasetId: slot.datasetId,
        blockCount: slot.blockCount,
        observationCount: slot.observationCount,
        eligibleBlockCount: slot.getStatus().eligibleBlockCount,
      };
    },

    getPickingDiagnostics(chartIndex) {
      return slots[chartIndex]?.getPickingDiagnostics() ?? null;
    },

    async flushPendingRender(chartIndex) {
      await slots[chartIndex]?.flushPendingRender();
    },

    getCanvasViewportPoint,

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
      await slot.flushPendingRender();

      if (armed && armed.stepId === stepId) {
        slot.afterTrustedStepCommit?.(armed, chartIndex);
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
        selectedBlockId: slot.getSelection()?.blockId ?? null,
        hoveredBlockId: slot.getHoveredBlockId(),
        status: slot.getStatus(),
        domTriggered,
      };
    },

    verifyExactAssertions(chartIndex) {
      const failures: string[] = [];
      const slot = slots[chartIndex];
      if (!slot) {
        return { pass: false, failures: [`Chart ${chartIndex} not mounted`] };
      }
      const geom = slot.getGeometry();
      const status = slot.getStatus();
      const ds = slot.dataset;
      if (!geom || geom.status !== "ready" || status.state !== "ready") {
        return {
          pass: false,
          failures: [
            `Chart ${chartIndex} not ready (status=${status.state}, geom=${geom?.status})`,
          ],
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
        const expectedOrientLabel =
          srcBlock.orientation === "unknown" ? "orientation unknown" : null;
        if (r.orientationLabel !== expectedOrientLabel) {
          failures.push(
            `orientationLabel mismatch on ${r.blockId}: got ${String(r.orientationLabel)}`,
          );
        }
      }

      // 2. Role sequence order matches comparison.query / comparison.subject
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
      const prevSel = slot.getSelection()?.blockId ?? null;
      for (const idx of sampleIndices) {
        const r = geom.ribbons[idx]!;
        const srcBlock = dsBlockMap.get(r.blockId)!;
        const selRes = slot.selectBlock(r.blockId);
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
        slot.selectBlock(prevSel);
      } else {
        slot.clearSelection();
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
      const container = getChartContainer(chartIndex);
      const canvasHost = container.querySelector('[data-role="canvas-host"]') as HTMLElement | null;
      const selectEl = container.querySelector("select");
      const detailsEl = container.querySelector("section");
      const helpers: SlotInteractionHelpers = { container, getCanvasViewportPoint };

      // 1. Highlight priority: selecting/highlighting an underlying ribbon MUST NOT alter overlap hit priority
      let highlightPriorityPass = true;
      const overlapProbe = slot.probes.find(
        (p) =>
          (p.kind === "overlap" || p.kind === "occluded-list-only") &&
          p.blockIdsAtPoint.length >= 2,
      );
      if (overlapProbe && overlapProbe.expectedBlockId) {
        const underlyingId = overlapProbe.blockIdsAtPoint.find(
          (id) => id !== overlapProbe.expectedBlockId,
        );
        if (underlyingId) {
          slot.selectBlock(underlyingId);
          await slot.flushPendingRender();
          const pickedAfterHighlight = await slot.pickOverlapAfterHighlight(
            chartIndex,
            overlapProbe,
            helpers,
          );
          if (pickedAfterHighlight !== overlapProbe.expectedBlockId) {
            highlightPriorityPass = false;
            failures.push(
              `Highlighting underlying ribbon ${underlyingId} altered overlap pick winner: expected ${overlapProbe.expectedBlockId}, got ${String(pickedAfterHighlight)}`,
            );
          }
          slot.clearSelection();
          await slot.flushPendingRender();
        }
      }

      // 2. Occluded-list reachability: select occluded/underlying block through the <select> control
      let occludedListPass = true;
      const occludedProbe =
        slot.probes.find((p) => p.kind === "occluded-list-only") ?? overlapProbe;
      if (occludedProbe && selectEl) {
        const hiddenId =
          occludedProbe.blockIdsAtPoint.find((id) => id !== occludedProbe.expectedBlockId) ??
          occludedProbe.expectedBlockId;
        if (hiddenId) {
          selectEl.value = hiddenId;
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
          await slot.flushPendingRender();
          if (
            slot.getSelection()?.blockId !== hiddenId ||
            !detailsEl?.textContent?.includes(hiddenId)
          ) {
            occludedListPass = false;
            failures.push(`Occluded block ${hiddenId} not reachable via <select>`);
          }
          slot.clearSelection();
          await slot.flushPendingRender();
        }
      }

      // 3. Clipping: canvasHost must clip overflow and remain bounded to logical viewport dimensions
      let clippingPass = true;
      if (canvasHost) {
        const cs = window.getComputedStyle(canvasHost);
        if (cs.overflow !== "hidden" && cs.overflowX !== "hidden") {
          clippingPass = false;
          failures.push(`canvasHost overflow is not hidden (got ${cs.overflow})`);
        }
        const clipRes = await slot.testClipping(canvasHost);
        if (!clipRes.pass) {
          clippingPass = false;
          if (clipRes.failure) failures.push(clipRes.failure);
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
          const geom = slot.getGeometry();
          const logW = geom?.width ?? CHART_WIDTH;
          const logH = geom?.height ?? CHART_HEIGHT;
          const clientX = rect.left + (interiorProbe.x / logW) * rect.width;
          const clientY = rect.top + (interiorProbe.y / logH) * rect.height;
          slot.clearSelection();
          await slot.flushPendingRender();
          await slot.clickCanvasHostForCssScale(canvasHost, clientX, clientY);
          if (slot.getSelection()?.blockId !== interiorProbe.expectedBlockId) {
            cssScalePass = false;
            failures.push(
              `CSS scale(0.5) pointer click picked ${String(slot.getSelection()?.blockId)}, expected ${interiorProbe.expectedBlockId}`,
            );
          }
        } finally {
          canvasHost.style.transform = prevTransform;
          canvasHost.style.transformOrigin = prevOrigin;
          slot.clearSelection();
          await slot.flushPendingRender();
        }
      }

      // 5. Label changes: updating sequenceLabels must immediately update [data-role="track-labels"] DOM
      let labelChangePass = true;
      const geom = slot.getGeometry();
      const firstWideTrack = geom?.tracks.find((t) => t.width >= 18);
      if (canvasHost && firstWideTrack) {
        const customLabel = `LBL-${firstWideTrack.sequence.sequenceId}-UPDATED`;
        const seqKey = `${firstWideTrack.sequence.assemblyId}\0${firstWideTrack.sequence.sequenceId}`;
        await slot.updateSequenceLabels({ [seqKey]: customLabel });
        const overlay = canvasHost.querySelector('[data-role="track-labels"]');
        const hasUpdatedLabel =
          overlay !== null && (overlay.textContent ?? "").includes(customLabel);
        if (!hasUpdatedLabel) {
          labelChangePass = false;
          failures.push(`Label update "${customLabel}" not reflected in track-labels overlay`);
        }
        await slot.restoreSequenceLabels();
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
      const geometry = slot.getGeometry();
      if (!geometry) {
        throw new Error(`Chart ${chartIndex} has no geometry`);
      }
      const container = getChartContainer(chartIndex);
      const canvas = slot.getCanvas(container) ?? container.querySelector("canvas");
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
      return await strategy.runLifecycleGate(candidateId);
    },

    async runCleanupCycles(
      candidateId: CandidateId,
      cycles: number,
      scenarioId = "synth-100-cross50",
    ) {
      const session = await strategy.createCleanupSession(candidateId);
      const spec = getScenarioSpec(scenarioId);
      const dataset = await resolveScenarioDataset(spec);
      const sandbox = document.getElementById("lifecycle-sandbox")!;
      const host = makeLifecycleHost(sandbox);

      let initialCounts: ResourceCounts = ZERO_RESOURCE_COUNTS;
      let lastCounts: ResourceCounts = ZERO_RESOURCE_COUNTS;
      let activeBackend: string | null = null;
      let supported = false;
      let leftoverChildren = 0;
      let leftoverCanvases = 0;
      let anyBadDispose = false;
      const heapSamplesBytes: number[] = [];

      try {
        for (let i = 0; i < cycles; i++) {
          const cycleRes = await session.runCycle(host, i, dataset);
          if (i === 0) {
            if (cycleRes.activeBackend !== undefined) activeBackend = cycleRes.activeBackend;
            if (cycleRes.supported !== undefined) supported = cycleRes.supported;
            if (cycleRes.initialCounts) initialCounts = cycleRes.initialCounts;
          }
          if (cycleRes.finalCounts) lastCounts = cycleRes.finalCounts;
          if (cycleRes.badDispose) anyBadDispose = true;
          const heap = getHeapUsedBytes();
          if (heap !== null) heapSamplesBytes.push(heap);
        }

        // Check leaked DOM nodes inside host BEFORE removing host
        leftoverChildren = host.childElementCount;
        leftoverCanvases = host.querySelectorAll("canvas").length;
      } finally {
        host.remove();
      }

      const { finalCounts, leaked } = session.computeFinalResult
        ? session.computeFinalResult({
            leftoverChildren,
            leftoverCanvases,
            anyBadDispose,
            lastCounts,
          })
        : {
            finalCounts: lastCounts,
            leaked:
              leftoverChildren > 0 ||
              leftoverCanvases > 0 ||
              anyBadDispose ||
              !lastCounts.disposed ||
              lastCounts.canvases !== 0 ||
              lastCounts.listeners !== 0 ||
              lastCounts.observers !== 0 ||
              lastCounts.gpuBuffers !== 0 ||
              lastCounts.textures !== 0 ||
              lastCounts.graphicsObjects !== 0 ||
              lastCounts.estimatedGpuBytes !== 0,
          };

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
      const spec = getScenarioSpec(scenarioId);
      const ds1 = await resolveScenarioDataset(spec);
      const ds2 =
        spec.kind === "synthetic"
          ? buildSyntheticDataset({ ...spec, seed: spec.seed + 77 })
          : { ...ds1, revision: `${ds1.revision}-probe-2` };
      const sandbox = document.getElementById("lifecycle-sandbox")!;
      const host = makeLifecycleHost(sandbox);

      const resizeSamplesMs: number[] = [];
      const styleUpdateSamplesMs: number[] = [];
      const selectionUpdateSamplesMs: number[] = [];
      const dataUpdateSamplesMs: number[] = [];
      let zeroSizeResumePass = false;
      let dprSwitchPass = false;
      const startLongTasks = longTaskCount;

      try {
        const probe = await strategy.createResizeProbeSession(candidateId, host, ds1);
        try {
          // Resize samples
          const sizes: Array<[number, number]> = [
            [640, 320],
            [900, 450],
            [720, 360],
            [800, 400],
          ];
          for (const [w, h] of sizes) {
            const t0 = performance.now();
            await probe.resizeTo(w, h, 2);
            await nextAnimationFrame();
            resizeSamplesMs.push(performance.now() - t0);
          }

          // Zero-size suspend -> resume preserving selection without emitting filtered-out (S3)
          zeroSizeResumePass = await probe.testZeroSizeSuspendResume(ds1.blocks[0]?.id ?? null);

          // Full DPR switch 1 -> 2 -> 1
          dprSwitchPass = await probe.testDprSwitch();

          // Style updates
          const colors = ["#2563eb", "#0ea5e9", "#3b82f6"];
          for (const color of colors) {
            const t0 = performance.now();
            await probe.updateForwardColor(color);
            await nextAnimationFrame();
            styleUpdateSamplesMs.push(performance.now() - t0);
          }

          // Selection updates
          for (let i = 0; i < Math.min(5, ds1.blocks.length); i++) {
            const t0 = performance.now();
            await probe.selectBlockAndFlush(ds1.blocks[i]!.id);
            await nextAnimationFrame();
            selectionUpdateSamplesMs.push(performance.now() - t0);
          }

          // Data updates
          for (const ds of [ds2, ds1]) {
            const t0 = performance.now();
            await probe.updateDataset(ds);
            await nextAnimationFrame();
            dataUpdateSamplesMs.push(performance.now() - t0);
          }
        } finally {
          probe.dispose();
        }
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

  return { benchApi, benchExtras };
}
