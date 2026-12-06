import type {
  BlockSelection,
  Diagnostic,
  LayoutOptions,
  ParallelGeometry,
  PreparedDataset,
  Result,
  SyntenyDataset,
} from "@synvista/core";

export type CandidateId =
  "canvas2d" | "zrender-canvas" | "pixi-webgl" | "pixi-webgl-corrective" | "pixi-webgpu";

export type ActiveBackendId =
  "canvas2d" | "zrender-canvas" | "pixi-webgl" | "pixi-webgl-corrective" | "pixi-webgpu" | null;

export type ChartLifecycleState =
  "initializing" | "ready" | "suspended" | "recovering" | "render-error" | "disposed";

export interface RenderStyle {
  readonly forwardFill: string;
  readonly reverseFill: string;
  readonly unknownFill: string;
  readonly unknownStroke: string;
  readonly trackQueryFill: string;
  readonly trackSubjectFill: string;
  readonly trackStroke: string;
  readonly hoverStroke: string;
  readonly selectedStroke: string;
  readonly highlightFill: string;
  readonly backgroundColor: string;
  readonly opacity: number;
  readonly hitTolerance: number;
  readonly subpixelOutlineWidth: number;
}

export interface RendererCapabilities {
  readonly candidateId: CandidateId;
  readonly requestedBackend: CandidateId;
  readonly activeBackend: ActiveBackendId;
  readonly hardwareAccelerated: boolean | null;
  readonly webglRenderer: string | null;
  readonly webglVendor: string | null;
  readonly webgpuAdapterInfo: Record<string, unknown> | null;
  readonly supported: boolean;
  readonly unsupportedReason: string | null;
}

export interface FailureInjectionHooks {
  readonly failInit?: boolean;
  readonly failCanvasFallback?: boolean;
  readonly delayRenderMs?: number;
  readonly delayPickMs?: number;
}

export interface RenderState {
  readonly hoveredBlockId: string | null;
  readonly selectedBlockId: string | null;
  readonly style: RenderStyle;
  readonly generation: number;
  readonly sequenceLabels?: Readonly<Record<string, string>>;
}

export interface ResourceCounts {
  readonly canvases: number;
  readonly listeners: number;
  readonly observers: number;
  readonly gpuBuffers: number;
  readonly textures: number;
  readonly graphicsObjects: number;
  readonly estimatedGpuBytes: number;
  readonly disposed: boolean;
}

export interface DotCloudData {
  readonly count: number;
  readonly seed: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly category: Uint8Array;
}

export interface PanZoomFrame {
  readonly frameIndex: number;
  readonly tx: number;
  readonly ty: number;
  readonly scale: number;
}

export interface RendererAdapter {
  readonly candidateId: CandidateId;
  init(
    container: HTMLElement | null,
    size: { width: number; height: number },
    dpr: number,
    hooks?: FailureInjectionHooks,
  ): Promise<RendererCapabilities>;
  render(geometry: ParallelGeometry, state: RenderState): Promise<void> | void;
  pick(cssX: number, cssY: number): Promise<string | null> | string | null;
  resize(width: number, height: number, dpr: number): Promise<void> | void;
  simulateContextLoss(): Promise<void> | void;
  renderDots?(
    points: DotCloudData,
    width: number,
    height: number,
    dpr: number,
  ): Promise<void> | void;
  setTransform?(tx: number, ty: number, scale: number): Promise<void> | void;
  getCapabilities(): RendererCapabilities;
  getResourceCounts(): ResourceCounts;
  getCanvas?(): HTMLCanvasElement | null;
  getPickingDiagnostics?(): {
    readonly nativeContainHits: number;
    readonly nativeDiscrepancies: number;
    readonly analyticalToleranceFallbackHits: number;
  };
  dispose(): void;
}

export type WorkloadKind = "synthetic" | "reference-compact" | "reference-full";

export interface WorkloadScenarioSpec {
  readonly id: string;
  readonly label: string;
  readonly kind: WorkloadKind;
  readonly seed: number;
  readonly ribbonCount: number;
  readonly forwardFraction: number;
  readonly reverseFraction: number;
  readonly unknownFraction: number;
  readonly sequencesPerRole: number;
  readonly overlapDensity: "low" | "seeded" | "adversarial-high";
  readonly thinSpans: boolean;
  readonly payloadMultiplier: 1 | 10;
  readonly dpr: 1 | 2;
  readonly width: number;
  readonly height: number;
  readonly compactCaseId?: string;
  readonly compactVariant?: "unfiltered" | "referenceFiltered";
  readonly fullVariant?: "unfiltered" | "referenceFiltered";
  readonly includeEdgeCases?: boolean;
  readonly emptyBlocks?: boolean;
  readonly blockOnly?: boolean;
}

export type ProbeKind = "interior" | "overlap" | "boundary-2px" | "miss" | "occluded-list-only";

export interface ProbePoint {
  readonly kind: ProbeKind;
  readonly x: number;
  readonly y: number;
  readonly expectedBlockId: string | null;
  readonly blockIdsAtPoint: readonly string[];
}

export interface WorkloadBundle {
  readonly spec: WorkloadScenarioSpec;
  readonly dataset: SyntenyDataset;
  readonly datasetSha256: string;
  readonly prepared: PreparedDataset;
  readonly geometry: ParallelGeometry;
  readonly probes: readonly ProbePoint[];
}

export type ActionTraceStepKind =
  | "hover"
  | "select-pointer"
  | "select-keyboard"
  | "select-api"
  | "clear"
  | "noop-clear"
  | "noop-select"
  | "noop-update";

export interface ActionTraceStep {
  readonly kind: ActionTraceStepKind;
  readonly chartIndex: 0 | 1;
  readonly targetBlockId: string | null;
  readonly x?: number;
  readonly y?: number;
  readonly stepId?: string | number;
  readonly waitForFrame?: boolean;
}

export interface StageTimingBreakdown {
  readonly parseMs: number;
  readonly validateDetachMs: number;
  readonly fingerprintMs: number;
  readonly indexBuildMs: number;
  readonly summaryMs: number;
  readonly layoutMs: number;
  readonly geometryPrepMs: number;
  readonly rendererInitMs: number;
  readonly drawSubmitMs: number;
  readonly semanticControlsMs: number;
  readonly presentationMs: number | null;
  readonly firstUsableDisplayFromValidatedMs: number | null;
  readonly firstUsableDisplayRawMs: number | null;
  readonly coldModuleLoadMs: number | null;
}

export interface RasterSampleFailure {
  readonly xCss: number;
  readonly yCss: number;
  readonly kind:
    "color-mismatch" | "interior-missing" | "background-leak" | "edge-deviation" | "seam-hole";
  readonly expectedRgba: readonly [number, number, number, number];
  readonly actualRgba: readonly [number, number, number, number];
  readonly maxChannelError: number;
  readonly contourDeviationPx?: number;
}

export interface RasterCheckResult {
  readonly pass: boolean;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly dpr: number;
  readonly totalNonEdgePixels: number;
  readonly failedNonEdgePixels: number;
  readonly maxChannelError: number;
  readonly channelTolerance: number;
  readonly interiorWitnessCount: number;
  readonly interiorWitnessFailures: number;
  readonly edgeBandSamples: number;
  readonly maxContourDeviationPx: number;
  readonly contourDeviationTolerancePx: number;
  readonly seamHoleCount: number;
  readonly failingSamples: readonly RasterSampleFailure[];
}

export interface CorrectnessGateReport {
  readonly candidateId: CandidateId;
  readonly scenarioId: string;
  readonly pass: boolean;
  readonly exactAssertionsPass: boolean;
  readonly pickingPass: boolean;
  readonly pickingProbeCount: number;
  readonly pickingFailures: readonly {
    readonly probe: ProbePoint;
    readonly actualBlockId: string | null;
  }[];
  readonly raster: RasterCheckResult | null;
  readonly lifecyclePass: boolean;
  readonly lifecycleFailures: readonly string[];
  readonly accessibilityPass: boolean;
  readonly accessibilityFailures: readonly string[];
  readonly notes: readonly string[];
}

export interface CalibrationResult {
  readonly method: string;
  readonly targetDelayMs: number;
  readonly measuredDelayMs: number;
  readonly biasMs: number;
  readonly uncertaintyMs: number;
  readonly sampleCount: number;
  readonly pass: boolean;
  readonly traceRef: string | null;
  readonly notes: readonly string[];
}

export interface LatencyDistribution {
  readonly count: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly uncertaintyMs: number | null;
  readonly samplesMs: readonly number[];
}

export interface BenchmarkRunRecord {
  readonly runId: string;
  readonly timestampUtc: string;
  readonly candidateId: CandidateId;
  readonly scenarioId: string;
  readonly lane: "scored" | "warmup" | "diagnostic" | "fallback" | "exploratory";
  readonly sharedPreparedDataset: boolean;
  readonly capabilities: RendererCapabilities;
  readonly stageTimings: StageTimingBreakdown | null;
  readonly hoverLatency: LatencyDistribution | null;
  readonly pointerSelectLatency: LatencyDistribution | null;
  readonly keyboardSelectLatency: LatencyDistribution | null;
  readonly apiSelectLatency: LatencyDistribution | null;
  readonly noopLatency: LatencyDistribution | null;
  readonly resourceCountsAfter: ResourceCounts | null;
  readonly longTaskCount: number | null;
  readonly heapUsedBytes: number | null;
  readonly correctnessPass: boolean;
  readonly errors: readonly string[];
}

export interface EnvironmentManifest {
  readonly manifestVersion: string;
  readonly createdAtUtc: string;
  readonly gitCommit: string;
  readonly lockfileSha256: string;
  readonly workloadCatalogSha256: string;
  readonly nodeVersion: string;
  readonly osPlatform: string;
  readonly osRelease: string;
  readonly kernelVersion: string;
  readonly cpuModel: string;
  readonly cpuCores: number;
  readonly totalMemoryBytes: number;
  readonly gpuDevice: string;
  readonly gpuDriver: string;
  readonly displayResolution: string;
  readonly displayRefreshHz: number | null;
  readonly virtualMonitor?: boolean;
  readonly dpr: number;
  readonly powerMode: string;
  readonly browserName: string;
  readonly browserVersion: string;
  readonly browserChannel: string;
  readonly browserBinaryPath: string;
  readonly launchArgs: readonly string[];
  readonly hardwareAccelerationVerified: boolean;
  readonly activeBackendByCandidate: Record<CandidateId, RendererCapabilities>;
  readonly libraryVersions: {
    readonly synvistaCore: string;
    readonly zrender: string;
    readonly pixiJs: string;
  };
  readonly protocol: {
    readonly warmupRuns: number;
    readonly firstDisplayScoredRuns: number;
    readonly interactionRuns: number;
    readonly hoverTransitionsPerRun: number;
    readonly selectionsPerModalityPerRun: number;
    readonly lifecycleCycles: number;
    readonly nearestRankP95: true;
  };
  readonly blockedReasons: readonly string[];
}

export type SelectionReason =
  | "pointer"
  | "keyboard"
  | "api"
  | "revision-refresh"
  | "block-removed"
  | "filtered-out"
  | "dataset-replaced";

export interface SelectionChangeEvent {
  readonly datasetId: string;
  readonly revision: string;
  readonly blockId: string | null;
  readonly reason: SelectionReason;
}

export interface ChartDiagnostic {
  readonly code: string;
  readonly severity: "error" | "warning" | "info";
  readonly message: string;
}

export interface ChartStatus {
  readonly instanceId: string;
  readonly label: string;
  readonly state: ChartLifecycleState;
  readonly requestedBackend: CandidateId;
  readonly activeBackend: ActiveBackendId;
  readonly datasetId: string | null;
  readonly revision: string | null;
  readonly generation: number;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly eligibleBlockCount: number;
  readonly emptyLabel: "No blocks" | "No available extents" | null;
  readonly diagnostics: readonly ChartDiagnostic[];
}

export interface StatusChangeEvent {
  readonly status: ChartStatus;
  readonly reason: string;
}

export interface ChartControllerEventMap {
  readonly selectionchange: SelectionChangeEvent;
  readonly statuschange: StatusChangeEvent;
  readonly diagnostic: ChartDiagnostic;
}

export interface ChartControllerOptions {
  readonly instanceId?: string;
  readonly label: string;
  readonly width?: number;
  readonly height?: number;
  readonly dpr?: number;
  readonly visibleBlockIds?: readonly string[] | null;
  readonly layoutOptions?: Partial<Omit<LayoutOptions, "width" | "height" | "visibleBlockIds">>;
  readonly style?: Partial<RenderStyle>;
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  readonly candidateId: CandidateId;
  readonly adapterFactory: (candidateId: CandidateId) => RendererAdapter;
  readonly fallbackAdapterFactory?: () => RendererAdapter;
  readonly failureHooks?: FailureInjectionHooks;
  readonly onInitTimings?: (timings: {
    readonly layoutMs: number;
    readonly semanticControlsMs: number;
  }) => void;
  readonly onDomInteraction?: (ev: {
    readonly kind: "hover" | "select-pointer" | "select-keyboard";
    readonly phase: "start" | "commit";
    readonly blockId?: string | null;
  }) => void;
}

export interface ChartControllerUpdate {
  readonly dataset?: SyntenyDataset | PreparedDataset;
  readonly visibleBlockIds?: readonly string[] | null;
  readonly width?: number;
  readonly height?: number;
  readonly dpr?: number;
  readonly style?: Partial<RenderStyle>;
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  readonly failureHooks?: FailureInjectionHooks;
}

export interface ChartOperationResult<T> {
  readonly ok: boolean;
  readonly value?: T;
  readonly diagnostics: readonly ChartDiagnostic[];
}

export interface BenchmarkChartController {
  readonly instanceId: string;
  update(patch: ChartControllerUpdate): Promise<ChartOperationResult<ChartStatus>>;
  selectBlock(
    blockId: string,
    reason?: "pointer" | "keyboard" | "api",
  ): ChartOperationResult<BlockSelection>;
  clearSelection(reason?: "pointer" | "keyboard" | "api"): ChartOperationResult<null>;
  hoverAt(cssX: number, cssY: number): Promise<string | null>;
  clickAt(cssX: number, cssY: number): Promise<ChartOperationResult<BlockSelection | null>>;
  flushPendingRender(): Promise<void>;
  getSelection(): {
    readonly datasetId: string;
    readonly revision: string;
    readonly blockId: string;
  } | null;
  getSelectedBlockDetail(): BlockSelection | null;
  getHoveredBlockId(): string | null;
  getGeometry(): ParallelGeometry | null;
  getStatus(): ChartStatus;
  getResourceCounts(): ResourceCounts | null;
  resize(width: number, height: number, dpr?: number): Promise<ChartOperationResult<ChartStatus>>;
  simulateContextLoss(): Promise<ChartOperationResult<ChartStatus>>;
  on<K extends keyof ChartControllerEventMap>(
    event: K,
    listener: (payload: ChartControllerEventMap[K]) => void,
  ): ChartOperationResult<() => void>;
  dispose(): ChartOperationResult<null>;
}

export interface SynvistaBenchApi {
  readonly version: string;
  mountScene(config: {
    readonly candidateId: CandidateId;
    readonly scenarioId: string;
    readonly dpr?: 1 | 2;
    readonly sharedPreparedDataset?: boolean;
    readonly datasetOverride0?: SyntenyDataset;
    readonly datasetOverride1?: SyntenyDataset;
    readonly failureHooks0?: FailureInjectionHooks;
    readonly failureHooks1?: FailureInjectionHooks;
    readonly markSuffix?: string | number;
  }): Promise<{
    readonly stageTimings: StageTimingBreakdown;
    readonly capabilities0: RendererCapabilities;
    readonly capabilities1: RendererCapabilities;
    readonly status0: ChartStatus;
    readonly status1: ChartStatus;
  }>;
  runInteractionStep(step: ActionTraceStep): Promise<{
    readonly semanticCommitMs: number;
    readonly framePresentedMs?: number | null;
    readonly selectedBlockId: string | null;
    readonly hoveredBlockId: string | null;
    readonly status: ChartStatus;
  }>;
  runCorrectnessProbe(
    chartIndex: 0 | 1,
    probes: readonly ProbePoint[],
  ): Promise<{
    readonly failures: readonly {
      readonly probe: ProbePoint;
      readonly actualBlockId: string | null;
    }[];
  }>;
  readCanvasPixels(chartIndex: 0 | 1): Promise<{
    readonly widthPx: number;
    readonly heightPx: number;
    readonly dpr: number;
    readonly rgbaBase64: string;
  }>;
  getGeometry(chartIndex: 0 | 1): ParallelGeometry | null;
  getStatus(chartIndex: 0 | 1): ChartStatus | null;
  getResourceCounts(chartIndex: 0 | 1): ResourceCounts | null;
  simulateContextLoss(chartIndex: 0 | 1): Promise<ChartStatus | null>;
  runExploratoryDots(
    candidateId: CandidateId,
    count: 100_000 | 1_000_000,
    seed?: number,
  ): Promise<{ readonly drawSubmitMs: number; readonly capabilities: RendererCapabilities }>;
  runExploratoryPanZoom(
    frames: readonly PanZoomFrame[],
  ): Promise<{ readonly frameIntervalsMs: readonly number[] }>;
  disposeAll(): void;
}

export type CoreResult<T> = Result<T>;
export type CoreDiagnostic = Diagnostic;
