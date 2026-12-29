import {
  layoutParallel,
  listBlocks,
  prepareDataset,
  selectBlock as coreSelectBlock,
  summarizeDataset,
  type BlockSelection,
  type LayoutOptions,
  type ParallelGeometry,
  type PreparedDataset,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import type {
  DomProjection,
  DomSyncOptions,
  HostContainerValidation,
  HostViewportPort,
  ValidatedHostContainer,
} from "./dom.js";
import { exportParallelPng, exportParallelSvg } from "./export.js";
import { createRibbonHitIndex, type RibbonHitIndex } from "./geometry-math.js";
import { misplacedCreation, misplacedUpdate } from "./option-placement.js";
import type {
  BackendStatePort,
  CandidateResourceHandle,
  RenderBackendPort,
  RenderFrameState,
  RenderSnapshot,
  SurfaceMetrics,
} from "./renderer-types.js";
import type {
  ActiveBackend,
  BackendPreference,
  BrowserDiagnostic,
  BrowserResult,
  ChartEventMap,
  ChartLifecycleState,
  ChartPngExportOptions,
  ChartPngExportResult,
  ChartStatus,
  ChartSvgExportOptions,
  ChartSvgExportResult,
  ParallelChart,
  ParallelChartColors,
  ParallelChartOptions,
  ParallelChartUpdateInput,
  ParallelChartUpdateOptions,
  SelectionChangeEvent,
  SelectionReference,
  StatusChangeReason,
} from "./types.js";
import {
  COLOR_KEYS,
  DEFAULT_CHART_COLORS,
  DEFAULT_CHART_HEIGHT,
  DEFAULT_CHART_OPACITY,
  DEFAULT_GAP,
  DEFAULT_HIT_TOLERANCE,
  DEFAULT_HORIZONTAL_PADDING,
  DEFAULT_SHOW_CONTROLS,
  DEFAULT_SHOW_EXTENT_BASIS,
  DEFAULT_SHOW_SUMMARY,
  DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  DEFAULT_TRACK_CORNER_RADIUS,
  DEFAULT_TRACK_HEIGHT,
  DEFAULT_TRACK_OPACITY,
  DEFAULT_TRACK_STROKE_WIDTH,
  DEFAULT_VERTICAL_PADDING,
  OPTIONAL_COLOR_KEYS,
  failResult,
  fromCoreDiagnostic,
  isValidHexColor,
  makeDiagnostic,
  revisionConflict,
  okResult,
  sameSurfaceMetrics,
  type ResolvedChartStyle,
} from "./validation.js";

interface ResolvedLayoutConfig {
  readonly horizontalPadding: number;
  readonly verticalPadding: number;
  readonly topPadding: number | null;
  readonly bottomPadding: number | null;
  readonly gap: number;
  readonly trackHeight: number;
}

interface ResolvedChartConfig {
  readonly label: string;
  readonly explicitWidth: number | null;
  readonly explicitHeight: number;
  readonly autoSize: boolean;
  readonly showControls: boolean;
  readonly showSummary: boolean;
  readonly showExtentBasis: boolean;
  readonly visibleBlockIds: readonly string[] | null;
  readonly style: ResolvedChartStyle;
  readonly layoutConfig: ResolvedLayoutConfig;
}

const DEFAULT_CHART_CONFIG: ResolvedChartConfig = Object.freeze({
  label: "",
  explicitWidth: null,
  explicitHeight: DEFAULT_CHART_HEIGHT,
  autoSize: true,
  showControls: DEFAULT_SHOW_CONTROLS,
  showSummary: DEFAULT_SHOW_SUMMARY,
  showExtentBasis: DEFAULT_SHOW_EXTENT_BASIS,
  visibleBlockIds: null,
  style: Object.freeze({
    colors: DEFAULT_CHART_COLORS,
    opacity: DEFAULT_CHART_OPACITY,
    trackCornerRadius: DEFAULT_TRACK_CORNER_RADIUS,
    trackStrokeWidth: DEFAULT_TRACK_STROKE_WIDTH,
    trackOpacity: DEFAULT_TRACK_OPACITY,
    hitTolerance: DEFAULT_HIT_TOLERANCE,
    subpixelOutlineWidth: DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  }),
  layoutConfig: Object.freeze({
    horizontalPadding: DEFAULT_HORIZONTAL_PADDING,
    verticalPadding: DEFAULT_VERTICAL_PADDING,
    topPadding: null,
    bottomPadding: null,
    gap: DEFAULT_GAP,
    trackHeight: DEFAULT_TRACK_HEIGHT,
  }),
});

let nextInstanceNumber = 1;

function datasetRevisionKey(datasetId: string, revision: string): string {
  return `${datasetId}\0${revision}`;
}

function validateBackendPreference(value: unknown): value is BackendPreference {
  return value === "auto" || value === "canvas";
}

function validateLabel(label: unknown): BrowserDiagnostic[] {
  if (typeof label !== "string" || label.trim().length === 0) {
    return [
      makeDiagnostic(
        "invalid-option",
        "error",
        ["label"],
        "Chart label must be a non-empty string.",
      ),
    ];
  }
  return [];
}

function validateColors(colors: ParallelChartColors): BrowserDiagnostic[] {
  const diags: BrowserDiagnostic[] = [];
  for (const key of COLOR_KEYS) {
    const val = colors[key];
    if (!isValidHexColor(val)) {
      diags.push(
        makeDiagnostic(
          "invalid-style",
          "error",
          ["colors", key],
          `Invalid color for colors.${key}: expected #RGB or #RRGGBB hex string (got ${String(val)}).`,
        ),
      );
    }
  }
  for (const key of OPTIONAL_COLOR_KEYS) {
    const val = colors[key];
    if (val !== undefined && val !== null && !isValidHexColor(val)) {
      diags.push(
        makeDiagnostic(
          "invalid-style",
          "error",
          ["colors", key],
          `Invalid color for colors.${key}: expected #RGB or #RRGGBB hex string or null (got ${String(val)}).`,
        ),
      );
    }
  }
  return diags;
}

function validateStyle(style: ResolvedChartStyle): BrowserDiagnostic[] {
  const diags = validateColors(style.colors);
  if (
    typeof style.opacity !== "number" ||
    !Number.isFinite(style.opacity) ||
    style.opacity < 0 ||
    style.opacity > 1
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["opacity"],
        `Opacity must be a finite number in [0, 1] (got ${String(style.opacity)}).`,
      ),
    );
  }
  if (
    typeof style.trackCornerRadius !== "number" ||
    !Number.isFinite(style.trackCornerRadius) ||
    style.trackCornerRadius < 0
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["trackCornerRadius"],
        `trackCornerRadius must be a finite number >= 0 (got ${String(style.trackCornerRadius)}).`,
      ),
    );
  }
  if (
    typeof style.trackStrokeWidth !== "number" ||
    !Number.isFinite(style.trackStrokeWidth) ||
    style.trackStrokeWidth < 0
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["trackStrokeWidth"],
        `trackStrokeWidth must be a finite number >= 0 (got ${String(style.trackStrokeWidth)}).`,
      ),
    );
  }
  if (
    typeof style.trackOpacity !== "number" ||
    !Number.isFinite(style.trackOpacity) ||
    style.trackOpacity < 0 ||
    style.trackOpacity > 1
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["trackOpacity"],
        `trackOpacity must be a finite number in [0, 1] (got ${String(style.trackOpacity)}).`,
      ),
    );
  }
  if (
    typeof style.hitTolerance !== "number" ||
    !Number.isFinite(style.hitTolerance) ||
    style.hitTolerance < 0
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["hitTolerance"],
        `hitTolerance must be a finite number >= 0 (got ${String(style.hitTolerance)}).`,
      ),
    );
  }
  if (
    typeof style.subpixelOutlineWidth !== "number" ||
    !Number.isFinite(style.subpixelOutlineWidth) ||
    style.subpixelOutlineWidth < 0
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["subpixelOutlineWidth"],
        `subpixelOutlineWidth must be a finite number >= 0 (got ${String(style.subpixelOutlineWidth)}).`,
      ),
    );
  }
  return diags;
}

function validateNonNegativeFinite(
  value: unknown,
  field: string,
  allowNull = false,
): BrowserDiagnostic[] {
  if (allowNull && value === null) return [];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return [
      makeDiagnostic(
        "invalid-option",
        "error",
        [field],
        `${field} must be a finite number >= 0 (got ${String(value)}).`,
      ),
    ];
  }
  return [];
}

function validateLayoutConfig(layout: ResolvedLayoutConfig): BrowserDiagnostic[] {
  return [
    ...validateNonNegativeFinite(layout.horizontalPadding, "horizontalPadding"),
    ...validateNonNegativeFinite(layout.verticalPadding, "verticalPadding"),
    ...validateNonNegativeFinite(layout.topPadding, "topPadding", true),
    ...validateNonNegativeFinite(layout.bottomPadding, "bottomPadding", true),
    ...validateNonNegativeFinite(layout.gap, "gap"),
    ...validateNonNegativeFinite(layout.trackHeight, "trackHeight"),
  ];
}

function resolveAndValidateChartOptions(
  opts: ParallelChartUpdateOptions | undefined,
  base: ResolvedChartConfig,
  requireLabel: boolean,
): { readonly config: ResolvedChartConfig; readonly diagnostics: BrowserDiagnostic[] } {
  const diags: BrowserDiagnostic[] = [];

  if (requireLabel || opts?.label !== undefined) {
    diags.push(...validateLabel(opts?.label));
  }
  const label =
    opts?.label !== undefined && typeof opts.label === "string" ? opts.label.trim() : base.label;

  const explicitHeight = opts?.height !== undefined ? opts.height : base.explicitHeight;
  if (requireLabel || opts?.height !== undefined) {
    diags.push(...validateNonNegativeFinite(explicitHeight, "height"));
  }

  const explicitWidth = opts?.width !== undefined ? opts.width : base.explicitWidth;
  if (opts?.width !== undefined && opts.width !== null) {
    diags.push(...validateNonNegativeFinite(opts.width, "width"));
  }

  const autoSize = opts?.autoSize !== undefined ? opts.autoSize : base.autoSize;
  if (opts?.autoSize !== undefined && typeof opts.autoSize !== "boolean") {
    diags.push(
      makeDiagnostic("invalid-option", "error", ["autoSize"], "autoSize must be a boolean."),
    );
  }

  const showControls = opts?.showControls !== undefined ? opts.showControls : base.showControls;
  if (opts?.showControls !== undefined && typeof opts.showControls !== "boolean") {
    diags.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["showControls"],
        "showControls must be a boolean.",
      ),
    );
  }

  const showSummary = opts?.showSummary !== undefined ? opts.showSummary : base.showSummary;
  if (opts?.showSummary !== undefined && typeof opts.showSummary !== "boolean") {
    diags.push(
      makeDiagnostic("invalid-option", "error", ["showSummary"], "showSummary must be a boolean."),
    );
  }

  const showExtentBasis =
    opts?.showExtentBasis !== undefined ? opts.showExtentBasis : base.showExtentBasis;
  if (opts?.showExtentBasis !== undefined && typeof opts.showExtentBasis !== "boolean") {
    diags.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["showExtentBasis"],
        "showExtentBasis must be a boolean.",
      ),
    );
  }

  const hasValidColorPatch =
    opts?.colors !== undefined &&
    typeof opts.colors === "object" &&
    opts.colors !== null &&
    !Array.isArray(opts.colors);
  if (opts?.colors !== undefined && !hasValidColorPatch) {
    diags.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["colors"],
        "colors must be an object mapping color tokens to #RGB or #RRGGBB hex strings.",
      ),
    );
  }

  const colors: ParallelChartColors = hasValidColorPatch
    ? Object.freeze({ ...base.style.colors, ...opts.colors })
    : base.style.colors;
  const style: ResolvedChartStyle = Object.freeze({
    colors,
    opacity: opts?.opacity !== undefined ? opts.opacity : base.style.opacity,
    trackCornerRadius:
      opts?.trackCornerRadius !== undefined ? opts.trackCornerRadius : base.style.trackCornerRadius,
    trackStrokeWidth:
      opts?.trackStrokeWidth !== undefined ? opts.trackStrokeWidth : base.style.trackStrokeWidth,
    trackOpacity: opts?.trackOpacity !== undefined ? opts.trackOpacity : base.style.trackOpacity,
    hitTolerance: opts?.hitTolerance !== undefined ? opts.hitTolerance : base.style.hitTolerance,
    subpixelOutlineWidth:
      opts?.subpixelOutlineWidth !== undefined
        ? opts.subpixelOutlineWidth
        : base.style.subpixelOutlineWidth,
  });
  diags.push(...validateStyle(style));

  const layoutConfig: ResolvedLayoutConfig = Object.freeze({
    horizontalPadding:
      opts?.horizontalPadding !== undefined
        ? opts.horizontalPadding
        : base.layoutConfig.horizontalPadding,
    verticalPadding:
      opts?.verticalPadding !== undefined
        ? opts.verticalPadding
        : base.layoutConfig.verticalPadding,
    topPadding: opts?.topPadding !== undefined ? opts.topPadding : base.layoutConfig.topPadding,
    bottomPadding:
      opts?.bottomPadding !== undefined ? opts.bottomPadding : base.layoutConfig.bottomPadding,
    gap: opts?.gap !== undefined ? opts.gap : base.layoutConfig.gap,
    trackHeight: opts?.trackHeight !== undefined ? opts.trackHeight : base.layoutConfig.trackHeight,
  });
  diags.push(...validateLayoutConfig(layoutConfig));

  let visibleBlockIds: readonly string[] | null = base.visibleBlockIds;
  if (opts?.visibleBlockIds !== undefined) {
    if (opts.visibleBlockIds === null) {
      visibleBlockIds = null;
    } else if (!Array.isArray(opts.visibleBlockIds)) {
      diags.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["visibleBlockIds"],
          "visibleBlockIds must be an array of strings or null.",
        ),
      );
    } else {
      visibleBlockIds = [...opts.visibleBlockIds];
    }
  }

  return {
    config: {
      label,
      explicitWidth,
      explicitHeight,
      autoSize,
      showControls,
      showSummary,
      showExtentBasis,
      visibleBlockIds,
      style,
      layoutConfig,
    },
    diagnostics: diags,
  };
}

function resolvePreparedDataset(
  input: SyntenyDataset | PreparedDataset,
): BrowserResult<PreparedDataset> {
  if (
    typeof input === "object" &&
    input !== null &&
    "fingerprint" in input &&
    typeof (input as { fingerprint?: unknown }).fingerprint === "string" &&
    !("schemaVersion" in input)
  ) {
    try {
      summarizeDataset(input as PreparedDataset);
      return okResult(input as PreparedDataset);
    } catch {
      return failResult([
        makeDiagnostic(
          "invalid-prepared",
          "error",
          ["dataset"],
          "Supplied object is not a valid @axonflux/synvista-core PreparedDataset handle.",
        ),
      ]);
    }
  }
  const prep = prepareDataset(input);
  if (!prep.ok) {
    return failResult(prep.diagnostics.map(fromCoreDiagnostic));
  }
  return okResult(prep.value, prep.diagnostics.map(fromCoreDiagnostic));
}

function normalizeSequenceLabels(
  override?: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const out: Record<string, string> = Object.create(null);
  if (override && typeof override === "object") {
    for (const [k, v] of Object.entries(override)) {
      if (typeof v === "string" && v.length > 0) {
        out[k] = v;
      }
    }
  }
  return Object.freeze(out);
}

function sameStringArrayOrNull(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameStyle(a: ResolvedChartStyle, b: ResolvedChartStyle): boolean {
  if (
    a.opacity !== b.opacity ||
    a.trackCornerRadius !== b.trackCornerRadius ||
    a.trackStrokeWidth !== b.trackStrokeWidth ||
    a.trackOpacity !== b.trackOpacity ||
    a.hitTolerance !== b.hitTolerance ||
    a.subpixelOutlineWidth !== b.subpixelOutlineWidth
  ) {
    return false;
  }
  for (const key of COLOR_KEYS) {
    if (a.colors[key] !== b.colors[key]) return false;
  }
  for (const key of OPTIONAL_COLOR_KEYS) {
    if ((a.colors[key] ?? null) !== (b.colors[key] ?? null)) return false;
  }
  return true;
}

function sameLayoutConfig(a: ResolvedLayoutConfig, b: ResolvedLayoutConfig): boolean {
  return (
    a.horizontalPadding === b.horizontalPadding &&
    a.verticalPadding === b.verticalPadding &&
    a.topPadding === b.topPadding &&
    a.bottomPadding === b.bottomPadding &&
    a.gap === b.gap &&
    a.trackHeight === b.trackHeight
  );
}

function sameRecord(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.hasOwn(b, k) || a[k] !== b[k]) return false;
  }
  return true;
}

function buildCoreLayoutOptions(
  width: number,
  height: number,
  layoutConfig: ResolvedLayoutConfig,
  style: ResolvedChartStyle,
  visibleBlockIds: readonly string[] | null,
): LayoutOptions {
  return {
    width,
    height,
    horizontalPadding: layoutConfig.horizontalPadding,
    verticalPadding: layoutConfig.verticalPadding,
    gap: layoutConfig.gap,
    trackHeight: layoutConfig.trackHeight,
    opacity: style.opacity,
    hitTolerance: style.hitTolerance,
    visibleBlockIds: visibleBlockIds === null ? null : [...visibleBlockIds],
    ...(layoutConfig.topPadding !== null ? { topPadding: layoutConfig.topPadding } : {}),
    ...(layoutConfig.bottomPadding !== null ? { bottomPadding: layoutConfig.bottomPadding } : {}),
  };
}

function runCoreLayout(
  prepared: PreparedDataset,
  surface: SurfaceMetrics,
  cfg: ResolvedChartConfig,
): BrowserResult<ParallelGeometry> {
  const res = layoutParallel(
    prepared,
    buildCoreLayoutOptions(
      surface.width,
      surface.height,
      cfg.layoutConfig,
      cfg.style,
      cfg.visibleBlockIds,
    ),
  );
  if (!res.ok) {
    return failResult(res.diagnostics.map(fromCoreDiagnostic));
  }
  return okResult(res.value, res.diagnostics.map(fromCoreDiagnostic));
}

function resolveEligibleBlockOrder(
  prepared: PreparedDataset,
  visibleBlockIds: readonly string[] | null,
): string[] {
  if (visibleBlockIds !== null && visibleBlockIds.length === 0) {
    return [];
  }
  const blocks = listBlocks(prepared);
  if (visibleBlockIds === null) {
    return blocks.map((b) => b.id);
  }
  const visibleSet = new Set(visibleBlockIds);
  const eligible: string[] = [];
  for (const block of blocks) {
    if (visibleSet.has(block.id)) {
      eligible.push(block.id);
    }
  }
  return eligible;
}

function disposedFailure<T>(): BrowserResult<T> {
  return failResult([
    makeDiagnostic("disposed-instance", "error", [], "Chart instance has been disposed."),
  ]);
}

function reentrantFailure<T>(methodName: string): BrowserResult<T> {
  return failResult([
    makeDiagnostic(
      "reentrant-mutation",
      "error",
      [],
      `Cannot call ${methodName}() reentrantly inside an event listener.`,
    ),
  ]);
}

export type { BackendStatePort, RenderBackendPort, RenderSnapshot } from "./renderer-types.js";

export interface UnbootedSemanticEngine {
  readonly instanceId: string;
  readonly requestedBackend: BackendPreference;
  readonly validatedHost: ValidatedHostContainer;
  getLabel(): string;
  isInNotification(): boolean;
  asBackendStatePort(): BackendStatePort;
  handlePointerHover(cssX: number, cssY: number): void;
  handlePointerLeave(): void;
  handleCanvasClick(cssX: number, cssY: number): void;
  handleDomSelectChange(blockId: string): void;
  clearSelectionFromDom(reason: "pointer" | "keyboard"): void;
  handleViewportResize(reason: "resize-observer" | "dpr-change"): void;
  boot(
    viewport: HostViewportPort,
    backend: RenderBackendPort,
  ): Promise<BrowserResult<ParallelChart>>;
}

type BackendPhase = "initializing" | "attached" | "recovering" | "render-error" | "disposed";

interface ListenerEntry<T> {
  readonly fn: (payload: T) => void;
  active: boolean;
}

/**
 * Validates host container, chart options, synteny dataset, and initial layout before any
 * DOM mutation or backend initialization, returning an unbooted semantic state & event engine.
 */
export function createSemanticEngine(
  hostValidation: HostContainerValidation,
  options: ParallelChartOptions,
): BrowserResult<UnbootedSemanticEngine> {
  const preErrors: BrowserDiagnostic[] = hostValidation.ok ? [] : [...hostValidation.diagnostics];

  if (typeof options !== "object" || options === null) {
    preErrors.push(
      makeDiagnostic("invalid-option", "error", ["options"], "Chart options must be an object."),
    );
    return failResult(preErrors);
  }

  const misplaced = misplacedCreation("parallel", options);
  if (misplaced) return failResult([...preErrors, misplaced]);
  const requestedBackend: BackendPreference = options.backend ?? "auto";
  if (!validateBackendPreference(requestedBackend)) {
    preErrors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["backend"],
        `Invalid backend policy: expected "auto" or "canvas" (got ${String(options.backend)}).`,
      ),
    );
  }

  const initialResolved = resolveAndValidateChartOptions(options, DEFAULT_CHART_CONFIG, true);
  preErrors.push(...initialResolved.diagnostics);

  if (preErrors.length > 0 || !hostValidation.ok) {
    return failResult(preErrors);
  }

  const prepRes = resolvePreparedDataset(options.dataset);
  if (!prepRes.ok) {
    return failResult(prepRes.diagnostics);
  }

  const validatedHost = hostValidation.host;
  const instanceId = `synvista-chart-${nextInstanceNumber++}`;
  let config: ResolvedChartConfig = initialResolved.config;
  let prepared = prepRes.value;
  let curSequenceLabels = normalizeSequenceLabels(options.sequenceLabels);

  let curSurface: SurfaceMetrics = validatedHost.measureSurface(
    config.explicitWidth,
    config.explicitHeight,
  );

  const initialLayoutRes = runCoreLayout(prepared, curSurface, config);
  if (!initialLayoutRes.ok) {
    return failResult(initialLayoutRes.diagnostics);
  }

  let geometry: ParallelGeometry = initialLayoutRes.value;
  let hitIndex: RibbonHitIndex = createRibbonHitIndex(geometry);
  let activeCandidateHandle: CandidateResourceHandle | null = null;
  let eligibleBlockOrder: string[] =
    geometry.status === "ready"
      ? geometry.ribbons.map((r) => r.blockId)
      : resolveEligibleBlockOrder(prepared, config.visibleBlockIds);
  let eligibleBlockIds = new Set(eligibleBlockOrder);

  // Per-instance revision fingerprint registry (cleared on dispose)
  const revisionRegistry = new Map<string, string>();
  revisionRegistry.set(
    datasetRevisionKey(prepared.datasetId, prepared.revision),
    prepared.fingerprint,
  );

  // Two-axis lifecycle state: backendPhase x geometry.status
  let backendPhase: BackendPhase = "initializing";
  let state: ChartLifecycleState = "initializing";
  let activeBackend: ActiveBackend = null;
  let committedGeneration = 1;
  let latestUpdateSeq = 0;
  let pendingUpdateCount = 0;
  let selectedBlockId: string | null = null;
  let hoveredBlockId: string | null = null;
  let diagnostics: BrowserDiagnostic[] = [...initialLayoutRes.diagnostics];
  let lastAnnouncement: string | null = null;
  let inNotification = false;
  let inDiagnosticError = false;

  let viewport: HostViewportPort | null = null;
  let backend: RenderBackendPort | null = null;

  const listeners: {
    selectionchange: Array<ListenerEntry<SelectionChangeEvent>>;
    statuschange: Array<ListenerEntry<ChartEventMap["statuschange"]>>;
    diagnostic: Array<ListenerEntry<BrowserDiagnostic>>;
  } = {
    selectionchange: [],
    statuschange: [],
    diagnostic: [],
  };

  const isDisposed = (): boolean => backendPhase === "disposed";

  /**
   * Single site reconciling `state` from `(backendPhase, geometry.status)` and clearing
   * transient `insufficient-size` warnings whenever geometry becomes `ready`.
   */
  const reconcileLifecycleState = (): void => {
    if (backendPhase === "attached") {
      state = geometry.status === "suspended" ? "suspended" : "ready";
    } else {
      state = backendPhase;
    }
    if (geometry.status === "ready" && diagnostics.some((d) => d.code === "insufficient-size")) {
      diagnostics = diagnostics.filter((d) => d.code !== "insufficient-size");
    }
  };

  const makeStatus = (): ChartStatus =>
    Object.freeze({
      instanceId,
      label: config.label,
      state,
      requestedBackend,
      activeBackend,
      datasetId: isDisposed() ? null : prepared.datasetId,
      revision: isDisposed() ? null : prepared.revision,
      generation: committedGeneration,
      width: curSurface.width,
      height: curSurface.height,
      dpr: curSurface.dpr,
      eligibleBlockCount: isDisposed() ? 0 : eligibleBlockOrder.length,
      emptyLabel: isDisposed() ? null : geometry.emptyLabel,
      diagnostics: Object.freeze([...diagnostics]),
    });

  const buildDomProjection = (): DomProjection => ({
    label: config.label,
    prepared,
    geometry,
    sequenceLabels: curSequenceLabels,
    eligibleBlockOrder,
    selectedBlockId,
    state,
    activeBackend,
    diagnostics,
    announcement: lastAnnouncement,
    surface: curSurface,
    trackLabelsVisible:
      backendPhase === "attached" &&
      geometry.status === "ready" &&
      curSurface.width > 0 &&
      curSurface.height > 0,
    autoSize: config.autoSize,
    showControls: config.showControls,
    showSummary: config.showSummary,
    showExtentBasis: config.showExtentBasis,
  });

  const syncDom = (options?: DomSyncOptions): void => {
    if (isDisposed()) return;
    viewport?.sync(buildDomProjection(), options);
  };

  const invokeChannelListeners = <K extends keyof ChartEventMap>(
    channel: K,
    payload: ChartEventMap[K],
    collectError?: (diag: BrowserDiagnostic) => void,
  ): void => {
    const list = listeners[channel] as Array<ListenerEntry<ChartEventMap[K]>>;
    for (const entry of [...list]) {
      if (isDisposed()) break;
      if (!entry.active) continue;
      try {
        entry.fn(payload);
      } catch (err) {
        const errDiag = makeDiagnostic(
          "listener-error",
          "warning",
          ["listeners", channel],
          `${channel} listener threw: ${err instanceof Error ? err.message : String(err)}`,
        );
        diagnostics = [...diagnostics, errDiag];
        syncDom();
        collectError?.(errDiag);
      }
    }
  };

  const dispatchDiagnosticListeners = (diag: BrowserDiagnostic): void => {
    if (isDisposed() || inDiagnosticError) return;
    const prevNotif = inNotification;
    inNotification = true;
    inDiagnosticError = true;
    try {
      invokeChannelListeners("diagnostic", diag);
    } finally {
      inDiagnosticError = false;
      inNotification = prevNotif;
    }
  };

  const deliverBatch = (
    selEvent: SelectionChangeEvent | null,
    statusReason: StatusChangeReason | null,
    newDiags: readonly BrowserDiagnostic[] = [],
  ): void => {
    if (isDisposed()) return;
    const batchDiags: BrowserDiagnostic[] = [...newDiags];
    if (newDiags.length > 0) {
      diagnostics = [...diagnostics, ...newDiags];
      syncDom();
    }

    const prevNotif = inNotification;
    inNotification = true;
    try {
      if (selEvent !== null) {
        invokeChannelListeners("selectionchange", Object.freeze({ ...selEvent }), (d) =>
          batchDiags.push(d),
        );
      }

      if (statusReason !== null && !isDisposed()) {
        invokeChannelListeners(
          "statuschange",
          Object.freeze({ status: makeStatus(), reason: statusReason }),
          (d) => batchDiags.push(d),
        );
      }

      for (const d of batchDiags) {
        if (isDisposed()) return;
        dispatchDiagnosticListeners(d);
      }
    } finally {
      inNotification = prevNotif;
    }
  };

  const commitSelectionChange = (
    nextBlockId: string | null,
    announcement: string,
    reason: "pointer" | "keyboard" | "api",
  ): void => {
    selectedBlockId = nextBlockId;
    lastAnnouncement = announcement;
    syncDom();
    deliverBatch(
      {
        datasetId: prepared.datasetId,
        revision: prepared.revision,
        blockId: nextBlockId,
        reason,
      },
      null,
    );
    if (state === "ready") {
      void backend?.render(committedGeneration);
    }
  };

  const selectBlockInternal = (
    blockId: string,
    reason: "pointer" | "keyboard" | "api",
  ): BrowserResult<BlockSelection> => {
    if (isDisposed()) return disposedFailure();
    if (inNotification) return reentrantFailure("selectBlock");
    if (typeof blockId !== "string" || !eligibleBlockIds.has(blockId)) {
      return failResult([
        makeDiagnostic(
          "ineligible-block",
          "error",
          ["blockId"],
          `Block "${String(blockId)}" is not currently eligible. Choose a block ID from this chart's list.`,
        ),
      ]);
    }

    const detailRes = coreSelectBlock(prepared, blockId);
    if (!detailRes.ok) {
      return failResult(detailRes.diagnostics.map(fromCoreDiagnostic));
    }

    // Re-selecting the already-selected block is a no-op emitting nothing
    if (selectedBlockId === blockId) {
      return okResult(detailRes.value);
    }

    commitSelectionChange(blockId, `Selected block ${blockId}.`, reason);
    return okResult(detailRes.value);
  };

  const clearSelectionInternal = (reason: "pointer" | "keyboard" | "api"): BrowserResult<null> => {
    if (isDisposed()) return disposedFailure();
    if (inNotification) return reentrantFailure("clearSelection");
    if (selectedBlockId === null) {
      return okResult(null);
    }

    commitSelectionChange(null, "Selection cleared.", reason);
    return okResult(null);
  };

  const pickEligibleBlockAt = (cssX: number, cssY: number): string | null => {
    const picked = hitIndex.pick(cssX, cssY, config.style.hitTolerance);
    return picked !== null && eligibleBlockIds.has(picked) ? picked : null;
  };

  const applyResizeMeasurement = (reason: StatusChangeReason): BrowserResult<ChartStatus> => {
    if (isDisposed()) return disposedFailure();
    if (inNotification) return reentrantFailure("resize");

    const nextSurface = (viewport ?? validatedHost).measureSurface(
      config.explicitWidth,
      config.explicitHeight,
    );
    if (sameSurfaceMetrics(nextSurface, curSurface)) {
      return okResult(makeStatus());
    }

    const nextLayoutRes = runCoreLayout(prepared, nextSurface, config);
    if (!nextLayoutRes.ok) {
      return failResult(nextLayoutRes.diagnostics);
    }

    const gen = ++committedGeneration;
    curSurface = nextSurface;
    geometry = nextLayoutRes.value;
    hitIndex = createRibbonHitIndex(geometry);
    hoveredBlockId = null;
    viewport?.hideHoverTooltip();

    // Preserves dataset, eligibleBlockOrder, eligibleBlockIds, and selectedBlockId across suspend/resume
    if (geometry.status === "ready") {
      eligibleBlockOrder = geometry.ribbons.map((r) => r.blockId);
      eligibleBlockIds = new Set(eligibleBlockOrder);
    }

    reconcileLifecycleState();
    syncDom();

    if (backendPhase === "attached") {
      backend?.resize(curSurface);
    }

    deliverBatch(null, reason, nextLayoutRes.diagnostics);

    if (backendPhase === "attached") {
      void backend?.render(gen);
    }

    return okResult(makeStatus(), nextLayoutRes.diagnostics);
  };

  const backendStatePort: BackendStatePort = {
    readRenderSnapshot(): RenderSnapshot {
      return {
        disposed: isDisposed(),
        generation: committedGeneration,
        surface: curSurface,
        geometry,
        frameState: {
          hoveredBlockId,
          selectedBlockId,
          style: config.style,
          generation: committedGeneration,
        },
      };
    },

    isCurrentGeneration(generation: number): boolean {
      return !isDisposed() && generation === committedGeneration;
    },

    completeBoot(outcome): { readonly shouldInitialRender: boolean; readonly generation: number } {
      if (isDisposed()) {
        return { shouldInitialRender: false, generation: committedGeneration };
      }
      if (outcome.diagnostics.length > 0) {
        diagnostics = [...diagnostics, ...outcome.diagnostics];
      }
      if (outcome.activeBackend !== null) {
        activeBackend = outcome.activeBackend;
        backendPhase = "attached";
      } else {
        activeBackend = null;
        backendPhase = "render-error";
      }
      reconcileLifecycleState();
      syncDom();
      return {
        shouldInitialRender: backendPhase === "attached" && geometry.status === "ready",
        generation: committedGeneration,
      };
    },

    beginRecovery(reason: string): {
      readonly disposed: boolean;
      readonly surface: SurfaceMetrics;
    } {
      if (isDisposed()) {
        return { disposed: true, surface: curSurface };
      }
      activeBackend = null;
      hoveredBlockId = null;
      viewport?.hideHoverTooltip();
      committedGeneration++;
      backendPhase = "recovering";
      reconcileLifecycleState();
      syncDom();
      deliverBatch(null, "context-loss", [
        makeDiagnostic(
          "context-lost",
          "warning",
          ["backend"],
          `${reason} Transitioning permanently to Canvas 2D fallback.`,
        ),
      ]);
      return { disposed: isDisposed(), surface: curSurface };
    },

    completeRecovery(recoveredBackend: ActiveBackend): void {
      if (isDisposed()) return;
      activeBackend = recoveredBackend;
      backendPhase = "attached";
      reconcileLifecycleState();
      syncDom();
      deliverBatch(null, "recovered-to-canvas");
    },

    enterRenderError(reason, priorDiagnostics, opts): void {
      if (isDisposed()) return;
      if (opts.bumpGeneration) {
        hoveredBlockId = null;
        viewport?.hideHoverTooltip();
        committedGeneration++;
      }
      if (priorDiagnostics.length > 0) {
        diagnostics = [...diagnostics, ...priorDiagnostics];
      }
      activeBackend = null;
      backendPhase = "render-error";
      reconcileLifecycleState();
      syncDom();
      deliverBatch(null, "render-error", [
        makeDiagnostic(
          "render-error",
          "error",
          ["backend"],
          `Graphics rendering unavailable (${reason}); semantic controls remain usable.`,
        ),
      ]);
    },

    markRenderUnavailable(): void {
      if (isDisposed()) return;
      activeBackend = null;
      backendPhase = "render-error";
      reconcileLifecycleState();
      syncDom();
    },
  };

  const chart: ParallelChart = {
    instanceId,

    async update(input: ParallelChartUpdateInput): Promise<BrowserResult<ChartStatus>> {
      if (isDisposed()) return disposedFailure();
      if (inNotification) return reentrantFailure("update");
      if (typeof input !== "object" || input === null || Array.isArray(input)) {
        return failResult([
          makeDiagnostic("invalid-option", "error", ["input"], "Update input must be an object."),
        ]);
      }

      if (
        input.options !== undefined &&
        (typeof input.options !== "object" ||
          input.options === null ||
          Array.isArray(input.options))
      ) {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["options"],
            "Update options must be an object when provided.",
          ),
        ]);
      }

      const misplaced = misplacedUpdate("parallel", input);
      if (misplaced) return failResult([misplaced]);
      const opts = input.options;
      const resolvedUpdate = resolveAndValidateChartOptions(opts, config, false);
      if (resolvedUpdate.diagnostics.length > 0) {
        return failResult(resolvedUpdate.diagnostics);
      }
      const nextConfig = resolvedUpdate.config;

      let nextPrepared = prepared;
      if (input.dataset !== undefined) {
        const res = resolvePreparedDataset(input.dataset);
        if (!res.ok) {
          return failResult(res.diagnostics);
        }
        nextPrepared = res.value;
        const regKey = datasetRevisionKey(nextPrepared.datasetId, nextPrepared.revision);
        const existingFp = revisionRegistry.get(regKey);
        if (existingFp !== undefined && existingFp !== nextPrepared.fingerprint) {
          return failResult([revisionConflict(nextPrepared)]);
        }
      }

      const normalizedSequenceLabels =
        opts?.sequenceLabels !== undefined
          ? normalizeSequenceLabels(opts.sequenceLabels)
          : curSequenceLabels;
      const nextSequenceLabels = sameRecord(normalizedSequenceLabels, curSequenceLabels)
        ? curSequenceLabels
        : normalizedSequenceLabels;

      const nextSurface = (viewport ?? validatedHost).measureSurface(
        nextConfig.explicitWidth,
        nextConfig.explicitHeight,
      );

      const nextLayoutRes = runCoreLayout(nextPrepared, nextSurface, nextConfig);
      if (!nextLayoutRes.ok) {
        return failResult(nextLayoutRes.diagnostics);
      }

      // Suppress no-op updates when nothing changed and no concurrent update is pending
      if (
        pendingUpdateCount === 0 &&
        nextPrepared.datasetId === prepared.datasetId &&
        nextPrepared.revision === prepared.revision &&
        nextPrepared.fingerprint === prepared.fingerprint &&
        sameStringArrayOrNull(nextConfig.visibleBlockIds, config.visibleBlockIds) &&
        sameSurfaceMetrics(nextSurface, curSurface) &&
        nextConfig.explicitWidth === config.explicitWidth &&
        nextConfig.explicitHeight === config.explicitHeight &&
        nextConfig.label === config.label &&
        nextConfig.autoSize === config.autoSize &&
        nextConfig.showControls === config.showControls &&
        nextConfig.showSummary === config.showSummary &&
        nextConfig.showExtentBasis === config.showExtentBasis &&
        sameStyle(nextConfig.style, config.style) &&
        sameLayoutConfig(nextConfig.layoutConfig, config.layoutConfig) &&
        sameRecord(nextSequenceLabels, curSequenceLabels)
      ) {
        return okResult(makeStatus());
      }

      const myUpdateSeq = ++latestUpdateSeq;
      pendingUpdateCount++;

      let candidateHandle: CandidateResourceHandle | null = null;
      try {
        candidateHandle = backend
          ? await backend.prepareCandidate({
              updateSeq: myUpdateSeq,
              datasetId: nextPrepared.datasetId,
              revision: nextPrepared.revision,
              geometry: nextLayoutRes.value,
            })
          : null;
      } catch (err) {
        if (isDisposed()) return disposedFailure();
        if (myUpdateSeq !== latestUpdateSeq) {
          return failResult([
            makeDiagnostic(
              "superseded-update",
              "warning",
              [],
              "Update was superseded by a newer valid update.",
            ),
          ]);
        }
        return failResult([
          makeDiagnostic(
            "candidate-prepare-failed",
            "error",
            ["update"],
            `Candidate preparation failed before commit; previous committed state preserved: ${err instanceof Error ? err.message : String(err)}`,
          ),
        ]);
      } finally {
        pendingUpdateCount = Math.max(0, pendingUpdateCount - 1);
      }

      if (isDisposed()) {
        candidateHandle?.release();
        return disposedFailure();
      }
      if (myUpdateSeq !== latestUpdateSeq) {
        candidateHandle?.release();
        return failResult([
          makeDiagnostic(
            "superseded-update",
            "warning",
            [],
            "Update was superseded by a newer valid update.",
          ),
        ]);
      }

      // Re-check effective host size/DPR in case container resized while candidate was preparing
      const commitSurface = (viewport ?? validatedHost).measureSurface(
        nextConfig.explicitWidth,
        nextConfig.explicitHeight,
      );
      let commitLayoutRes = nextLayoutRes;
      if (
        commitSurface.width !== nextSurface.width ||
        commitSurface.height !== nextSurface.height
      ) {
        const reLayout = runCoreLayout(nextPrepared, commitSurface, nextConfig);
        if (!reLayout.ok) {
          candidateHandle?.release();
          return failResult(reLayout.diagnostics);
        }
        commitLayoutRes = reLayout;
      }

      // Synchronous semantic commit using the most recent committed selection
      const prevDatasetId = prepared.datasetId;
      const prevRevision = prepared.revision;
      const prevVisible = config.visibleBlockIds;
      const prevSelected = selectedBlockId;
      const sizeChanged = !sameSurfaceMetrics(commitSurface, curSurface);

      const myGen = ++committedGeneration;
      activeCandidateHandle?.release();
      activeCandidateHandle = candidateHandle;
      config = nextConfig;
      prepared = nextPrepared;
      geometry = commitLayoutRes.value;
      hitIndex = createRibbonHitIndex(geometry);
      curSurface = commitSurface;
      curSequenceLabels = nextSequenceLabels;

      const preserveOnSizeSuspend =
        geometry.status === "suspended" &&
        prepared.datasetId === prevDatasetId &&
        prepared.revision === prevRevision &&
        sameStringArrayOrNull(config.visibleBlockIds, prevVisible);

      if (!preserveOnSizeSuspend) {
        eligibleBlockOrder =
          geometry.status === "ready"
            ? geometry.ribbons.map((r) => r.blockId)
            : resolveEligibleBlockOrder(prepared, config.visibleBlockIds);
        eligibleBlockIds = new Set(eligibleBlockOrder);
      }

      revisionRegistry.set(
        datasetRevisionKey(prepared.datasetId, prepared.revision),
        prepared.fingerprint,
      );
      hoveredBlockId = null;
      viewport?.hideHoverTooltip();
      reconcileLifecycleState();

      // Selection continuity rules (S3)
      let selEvent: SelectionChangeEvent | null = null;
      if (prevSelected !== null && !preserveOnSizeSuspend) {
        if (prepared.datasetId !== prevDatasetId) {
          selectedBlockId = null;
          selEvent = {
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            blockId: null,
            reason: "dataset-replaced",
          };
        } else if (eligibleBlockIds.has(prevSelected)) {
          if (prepared.revision !== prevRevision) {
            selEvent = {
              datasetId: prepared.datasetId,
              revision: prepared.revision,
              blockId: prevSelected,
              reason: "revision-refresh",
            };
          }
        } else {
          const existsInDataset = coreSelectBlock(prepared, prevSelected).ok;
          selectedBlockId = null;
          selEvent = {
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            blockId: null,
            reason: existsInDataset ? "filtered-out" : "block-removed",
          };
        }
      }

      if (selEvent !== null) {
        if (selEvent.reason === "revision-refresh") {
          lastAnnouncement = `Selection ${String(selEvent.blockId)} refreshed for revision ${prepared.revision}.`;
        } else if (selEvent.reason === "block-removed") {
          lastAnnouncement = `Selection cleared: block ${String(prevSelected)} was removed.`;
        } else if (selEvent.reason === "filtered-out") {
          lastAnnouncement = `Selection cleared: block ${String(prevSelected)} was filtered out.`;
        } else if (selEvent.reason === "dataset-replaced") {
          lastAnnouncement = `Selection cleared: dataset replaced with ${prepared.datasetId} (revision ${prepared.revision}).`;
        }
      } else if (prepared.datasetId !== prevDatasetId || prepared.revision !== prevRevision) {
        lastAnnouncement = `Updated to ${prepared.datasetId} revision ${prepared.revision}.`;
      }

      syncDom({ selectionChangeReason: selEvent?.reason ?? null });

      // Deliver selectionchange -> statuschange -> diagnostic before resolving update()
      deliverBatch(selEvent, "update", commitLayoutRes.diagnostics);

      if (isDisposed()) return disposedFailure();

      if (backendPhase === "attached") {
        if (sizeChanged) {
          backend?.resize(curSurface);
        }
        await backend?.render(myGen);
      }

      if (isDisposed()) return disposedFailure();
      return okResult(makeStatus(), commitLayoutRes.diagnostics);
    },

    selectBlock(blockId: string): BrowserResult<BlockSelection> {
      return selectBlockInternal(blockId, "api");
    },

    clearSelection(): BrowserResult<null> {
      return clearSelectionInternal("api");
    },

    getSelection(): SelectionReference | null {
      if (isDisposed() || selectedBlockId === null) return null;
      return Object.freeze({
        datasetId: prepared.datasetId,
        revision: prepared.revision,
        blockId: selectedBlockId,
      });
    },

    getStatus(): ChartStatus {
      return makeStatus();
    },

    resize(): BrowserResult<ChartStatus> {
      return applyResizeMeasurement("resize");
    },

    exportSvg(exportOptions?: ChartSvgExportOptions): BrowserResult<ChartSvgExportResult> {
      if (isDisposed()) return disposedFailure();
      if (state === "suspended" || geometry.status !== "ready") {
        return failResult([
          makeDiagnostic(
            "insufficient-size",
            "error",
            [],
            "Cannot export SVG while chart is suspended or zero-sized.",
          ),
        ]);
      }
      return exportParallelSvg({
        prepared,
        geometry,
        style: config.style,
        sequenceLabels: curSequenceLabels,
        selectedBlockId,
        showExtentBasis: config.showExtentBasis,
        ...(exportOptions !== undefined ? { options: exportOptions } : {}),
      });
    },

    async exportPng(
      exportOptions?: ChartPngExportOptions,
    ): Promise<BrowserResult<ChartPngExportResult>> {
      if (isDisposed()) return disposedFailure();
      if (state === "suspended" || geometry.status !== "ready") {
        return failResult([
          makeDiagnostic(
            "insufficient-size",
            "error",
            [],
            "Cannot export PNG while chart is suspended or zero-sized.",
          ),
        ]);
      }
      return exportParallelPng({
        ownerDocument: validatedHost.getOwnerDocument(),
        prepared,
        geometry,
        style: config.style,
        sequenceLabels: curSequenceLabels,
        selectedBlockId,
        showExtentBasis: config.showExtentBasis,
        ...(exportOptions !== undefined ? { options: exportOptions } : {}),
      });
    },

    on<K extends keyof ChartEventMap>(
      event: K,
      listener: (payload: ChartEventMap[K]) => void,
    ): BrowserResult<() => void> {
      if (isDisposed()) return disposedFailure();
      if (event !== "selectionchange" && event !== "statuschange" && event !== "diagnostic") {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["event"],
            `Unsupported event type: ${String(event)}.`,
          ),
        ]);
      }
      if (typeof listener !== "function") {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["listener"],
            "Event listener must be a function.",
          ),
        ]);
      }
      const list = listeners[event] as Array<ListenerEntry<ChartEventMap[K]>>;
      const entry: ListenerEntry<ChartEventMap[K]> = { fn: listener, active: true };
      list.push(entry);
      const unsubscribe = (): void => {
        if (!entry.active) return;
        entry.active = false;
        const idx = list.indexOf(entry);
        if (idx >= 0) list.splice(idx, 1);
      };
      return okResult(unsubscribe);
    },

    dispose(): BrowserResult<null> {
      if (isDisposed()) {
        return okResult(null);
      }
      backendPhase = "disposed";
      state = "disposed";
      activeBackend = null;
      selectedBlockId = null;
      hoveredBlockId = null;
      committedGeneration++;
      latestUpdateSeq++;
      revisionRegistry.clear();
      activeCandidateHandle?.release();
      activeCandidateHandle = null;
      for (const e of listeners.selectionchange) e.active = false;
      for (const e of listeners.statuschange) e.active = false;
      for (const e of listeners.diagnostic) e.active = false;
      listeners.selectionchange.length = 0;
      listeners.statuschange.length = 0;
      listeners.diagnostic.length = 0;

      if (backend) {
        backend.dispose();
        backend = null;
      }
      if (viewport) {
        viewport.destroy();
        viewport = null;
      }
      return okResult(null);
    },
  };

  return okResult({
    instanceId,
    requestedBackend,
    validatedHost,

    getLabel(): string {
      return config.label;
    },

    isInNotification(): boolean {
      return inNotification;
    },

    asBackendStatePort(): BackendStatePort {
      return backendStatePort;
    },

    handlePointerHover(cssX: number, cssY: number): void {
      if (state !== "ready") return;
      const nextHovered = pickEligibleBlockAt(cssX, cssY);
      if (nextHovered !== null) {
        viewport?.showBlockTooltip(nextHovered, cssX, cssY);
      } else {
        viewport?.hideHoverTooltip();
      }
      if (nextHovered !== hoveredBlockId) {
        hoveredBlockId = nextHovered;
        void backend?.render(committedGeneration);
      }
    },

    handlePointerLeave(): void {
      if (isDisposed()) return;
      viewport?.hideHoverTooltip();
      if (hoveredBlockId === null) return;
      hoveredBlockId = null;
      if (state === "ready") {
        void backend?.render(committedGeneration);
      }
    },

    handleCanvasClick(cssX: number, cssY: number): void {
      if (state !== "ready") return;
      const pickedBlockId = pickEligibleBlockAt(cssX, cssY);
      if (pickedBlockId === null) {
        clearSelectionInternal("pointer");
      } else {
        selectBlockInternal(pickedBlockId, "pointer");
      }
    },

    handleDomSelectChange(blockId: string): void {
      if (!blockId) {
        clearSelectionInternal("keyboard");
      } else {
        selectBlockInternal(blockId, "keyboard");
      }
    },

    clearSelectionFromDom(reason: "pointer" | "keyboard"): void {
      clearSelectionInternal(reason);
    },

    handleViewportResize(reason: "resize-observer" | "dpr-change"): void {
      applyResizeMeasurement(reason);
    },

    async boot(
      mountedViewport: HostViewportPort,
      mountedBackend: RenderBackendPort,
    ): Promise<BrowserResult<ParallelChart>> {
      viewport = mountedViewport;
      backend = mountedBackend;

      syncDom({ forceBlockListRebuild: true });
      await mountedBackend.initialize();

      if (!isDisposed()) {
        syncDom();
        mountedViewport.enableObservers(config.autoSize, curSurface.dpr);
      }

      return okResult(chart, diagnostics);
    },
  });
}
