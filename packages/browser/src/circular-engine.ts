import {
  layoutCircular,
  listBlocks,
  pickCircularChord,
  prepareDataset,
  selectBlock as coreSelectBlock,
  summarizeDataset,
  type BlockSelection,
  type CircularArcAllocation,
  type CircularGeometry,
  type CircularLayoutOptions,
  type PreparedDataset,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import type { CircularDomProjection, CircularViewportPort } from "./circular-dom.js";
import type { DomSyncOptions, HostContainerValidation, ValidatedHostContainer } from "./dom.js";
import { exportCircularPng, exportCircularSvg } from "./export.js";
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
  CircularChart,
  CircularChartColors,
  CircularChartOptions,
  CircularChartUpdateInput,
  CircularChartUpdateOptions,
  SelectionChangeEvent,
  SelectionReference,
  StatusChangeReason,
} from "./types.js";
import {
  COLOR_KEYS,
  DEFAULT_CHART_COLORS,
  DEFAULT_CHART_OPACITY,
  DEFAULT_CIRCULAR_HEIGHT,
  DEFAULT_CIRCULAR_PADDING,
  DEFAULT_CIRCULAR_RING_THICKNESS,
  DEFAULT_CIRCULAR_TICK_TARGET_COUNT,
  DEFAULT_HIT_TOLERANCE,
  DEFAULT_SHOW_CONTROLS,
  DEFAULT_SHOW_EXTENT_BASIS,
  DEFAULT_SHOW_SUMMARY,
  DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  DEFAULT_TRACK_CORNER_RADIUS,
  DEFAULT_TRACK_OPACITY,
  DEFAULT_TRACK_STROKE_WIDTH,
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

interface ResolvedCircularLayoutConfig {
  readonly arcAllocation: CircularArcAllocation;
  readonly padding: number;
  readonly ringThickness: number;
  readonly gapAngle: number | null;
  readonly roleGapAngle: number | null;
  readonly startAngle: number;
  readonly tickTargetCount: number;
  readonly querySequenceIds: readonly string[] | null;
  readonly subjectSequenceIds: readonly string[] | null;
}

interface ResolvedCircularChartConfig {
  readonly label: string;
  readonly explicitWidth: number | null;
  readonly explicitHeight: number;
  readonly autoSize: boolean;
  readonly showControls: boolean;
  readonly showSummary: boolean;
  readonly showExtentBasis: boolean;
  readonly visibleBlockIds: readonly string[] | null;
  readonly style: ResolvedChartStyle;
  readonly layoutConfig: ResolvedCircularLayoutConfig;
}

const DEFAULT_CIRCULAR_CONFIG: ResolvedCircularChartConfig = Object.freeze({
  label: "",
  explicitWidth: null,
  explicitHeight: DEFAULT_CIRCULAR_HEIGHT,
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
    arcAllocation: "shared-scale",
    padding: DEFAULT_CIRCULAR_PADDING,
    ringThickness: DEFAULT_CIRCULAR_RING_THICKNESS,
    gapAngle: null,
    roleGapAngle: null,
    startAngle: 0,
    tickTargetCount: DEFAULT_CIRCULAR_TICK_TARGET_COUNT,
    querySequenceIds: null,
    subjectSequenceIds: null,
  }),
});

let nextCircularInstanceNumber = 1;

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

function validateColors(colors: CircularChartColors): BrowserDiagnostic[] {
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

function validateOptionalStringList(
  value: unknown,
  field: string,
  fallback: readonly string[] | null,
  diags: BrowserDiagnostic[],
): readonly string[] | null {
  if (value === undefined) return fallback;
  if (value === null) return null;
  if (!Array.isArray(value)) {
    diags.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        [field],
        `${field} must be an array of strings or null.`,
      ),
    );
    return fallback;
  }
  return [...value];
}

function resolveAndValidateCircularOptions(
  opts: CircularChartUpdateOptions | undefined,
  base: ResolvedCircularChartConfig,
  requireLabel: boolean,
): { readonly config: ResolvedCircularChartConfig; readonly diagnostics: BrowserDiagnostic[] } {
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

  if (opts?.gap !== undefined) {
    diags.push(...validateNonNegativeFinite(opts.gap, "gap"));
  }
  if (opts?.trackHeight !== undefined) {
    diags.push(...validateNonNegativeFinite(opts.trackHeight, "trackHeight"));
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

  const colors: CircularChartColors = hasValidColorPatch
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

  const arcAllocation =
    opts?.arcAllocation !== undefined ? opts.arcAllocation : base.layoutConfig.arcAllocation;
  if (arcAllocation !== "shared-scale" && arcAllocation !== "half-circle") {
    diags.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["arcAllocation"],
        `Invalid arcAllocation: expected "shared-scale" or "half-circle" (got ${String(arcAllocation)}).`,
      ),
    );
  }

  const padding = opts?.padding !== undefined ? opts.padding : base.layoutConfig.padding;
  const ringThickness =
    opts?.ringThickness !== undefined
      ? opts.ringThickness
      : opts?.trackHeight !== undefined
        ? opts.trackHeight
        : base.layoutConfig.ringThickness;
  const gapAngle = opts?.gapAngle !== undefined ? opts.gapAngle : base.layoutConfig.gapAngle;
  const roleGapAngle =
    opts?.roleGapAngle !== undefined ? opts.roleGapAngle : base.layoutConfig.roleGapAngle;
  const startAngle =
    opts?.startAngle !== undefined ? opts.startAngle : base.layoutConfig.startAngle;
  const tickTargetCount =
    opts?.tickTargetCount !== undefined ? opts.tickTargetCount : base.layoutConfig.tickTargetCount;

  diags.push(...validateNonNegativeFinite(padding, "padding"));
  diags.push(...validateNonNegativeFinite(ringThickness, "ringThickness"));
  diags.push(...validateNonNegativeFinite(gapAngle, "gapAngle", true));
  diags.push(...validateNonNegativeFinite(roleGapAngle, "roleGapAngle", true));
  if (typeof startAngle !== "number" || !Number.isFinite(startAngle)) {
    diags.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["startAngle"],
        `startAngle must be a finite number (got ${String(startAngle)}).`,
      ),
    );
  }
  if (
    typeof tickTargetCount !== "number" ||
    !Number.isSafeInteger(tickTargetCount) ||
    tickTargetCount < 0
  ) {
    diags.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["tickTargetCount"],
        `tickTargetCount must be a non-negative safe integer (got ${String(tickTargetCount)}).`,
      ),
    );
  }

  const visibleBlockIds = validateOptionalStringList(
    opts?.visibleBlockIds,
    "visibleBlockIds",
    base.visibleBlockIds,
    diags,
  );
  const querySequenceIds = validateOptionalStringList(
    opts?.querySequenceIds,
    "querySequenceIds",
    base.layoutConfig.querySequenceIds,
    diags,
  );
  const subjectSequenceIds = validateOptionalStringList(
    opts?.subjectSequenceIds,
    "subjectSequenceIds",
    base.layoutConfig.subjectSequenceIds,
    diags,
  );

  const layoutConfig: ResolvedCircularLayoutConfig = Object.freeze({
    arcAllocation:
      arcAllocation === "half-circle" || arcAllocation === "shared-scale"
        ? arcAllocation
        : base.layoutConfig.arcAllocation,
    padding,
    ringThickness,
    gapAngle,
    roleGapAngle,
    startAngle,
    tickTargetCount,
    querySequenceIds,
    subjectSequenceIds,
  });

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

function sameCircularLayoutConfig(
  a: ResolvedCircularLayoutConfig,
  b: ResolvedCircularLayoutConfig,
): boolean {
  return (
    a.arcAllocation === b.arcAllocation &&
    a.padding === b.padding &&
    a.ringThickness === b.ringThickness &&
    a.gapAngle === b.gapAngle &&
    a.roleGapAngle === b.roleGapAngle &&
    a.startAngle === b.startAngle &&
    a.tickTargetCount === b.tickTargetCount &&
    sameStringArrayOrNull(a.querySequenceIds, b.querySequenceIds) &&
    sameStringArrayOrNull(a.subjectSequenceIds, b.subjectSequenceIds)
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

function buildCoreCircularOptions(
  width: number,
  height: number,
  layoutConfig: ResolvedCircularLayoutConfig,
  style: ResolvedChartStyle,
  visibleBlockIds: readonly string[] | null,
): CircularLayoutOptions {
  return {
    width,
    height,
    arcAllocation: layoutConfig.arcAllocation,
    padding: layoutConfig.padding,
    ringThickness: layoutConfig.ringThickness,
    startAngle: layoutConfig.startAngle,
    tickTargetCount: layoutConfig.tickTargetCount,
    opacity: style.opacity,
    hitTolerance: style.hitTolerance,
    visibleBlockIds: visibleBlockIds === null ? null : [...visibleBlockIds],
    querySequenceIds:
      layoutConfig.querySequenceIds === null ? null : [...layoutConfig.querySequenceIds],
    subjectSequenceIds:
      layoutConfig.subjectSequenceIds === null ? null : [...layoutConfig.subjectSequenceIds],
    ...(layoutConfig.gapAngle !== null ? { gapAngle: layoutConfig.gapAngle } : {}),
    ...(layoutConfig.roleGapAngle !== null ? { roleGapAngle: layoutConfig.roleGapAngle } : {}),
  };
}

function runCircularLayout(
  prepared: PreparedDataset,
  surface: SurfaceMetrics,
  cfg: ResolvedCircularChartConfig,
): BrowserResult<CircularGeometry> {
  const res = layoutCircular(
    prepared,
    buildCoreCircularOptions(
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
  querySequenceIds: readonly string[] | null,
  subjectSequenceIds: readonly string[] | null,
): string[] {
  if (visibleBlockIds !== null && visibleBlockIds.length === 0) {
    return [];
  }
  const summary = summarizeDataset(prepared);
  const availableQuery = new Set(
    summary.query.filter((s) => s.displayDomain !== null).map((s) => s.sequence.sequenceId),
  );
  const availableSubject = new Set(
    summary.subject.filter((s) => s.displayDomain !== null).map((s) => s.sequence.sequenceId),
  );
  const allowedQuery =
    querySequenceIds === null
      ? availableQuery
      : new Set(querySequenceIds.filter((id) => availableQuery.has(id)));
  const allowedSubject =
    subjectSequenceIds === null
      ? availableSubject
      : new Set(subjectSequenceIds.filter((id) => availableSubject.has(id)));
  const visibleSet = visibleBlockIds === null ? null : new Set(visibleBlockIds);

  const eligible: string[] = [];
  for (const block of listBlocks(prepared)) {
    if (visibleSet !== null && !visibleSet.has(block.id)) continue;
    if (!allowedQuery.has(block.query.sequence.sequenceId)) continue;
    if (!allowedSubject.has(block.subject.sequence.sequenceId)) continue;
    eligible.push(block.id);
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

export interface UnbootedCircularEngine {
  readonly instanceId: string;
  readonly requestedBackend: BackendPreference;
  readonly validatedHost: ValidatedHostContainer;
  getLabel(): string;
  isInNotification(): boolean;
  asBackendStatePort(): BackendStatePort<CircularGeometry, RenderFrameState>;
  handlePointerHover(cssX: number, cssY: number): void;
  handlePointerLeave(): void;
  handleCanvasClick(cssX: number, cssY: number): void;
  handleDomSelectChange(blockId: string): void;
  clearSelectionFromDom(reason: "pointer" | "keyboard"): void;
  handleViewportResize(reason: "resize-observer" | "dpr-change"): void;
  boot(
    viewport: CircularViewportPort,
    backend: RenderBackendPort<CircularGeometry>,
  ): Promise<BrowserResult<CircularChart>>;
}

type BackendPhase = "initializing" | "attached" | "recovering" | "render-error" | "disposed";

interface ListenerEntry<T> {
  readonly fn: (payload: T) => void;
  active: boolean;
}

export function createCircularEngine(
  hostValidation: HostContainerValidation,
  options: CircularChartOptions,
): BrowserResult<UnbootedCircularEngine> {
  const preErrors: BrowserDiagnostic[] = hostValidation.ok ? [] : [...hostValidation.diagnostics];

  if (typeof options !== "object" || options === null) {
    preErrors.push(
      makeDiagnostic("invalid-option", "error", ["options"], "Chart options must be an object."),
    );
    return failResult(preErrors);
  }

  const misplaced = misplacedCreation("circular", options);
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

  const initialResolved = resolveAndValidateCircularOptions(options, DEFAULT_CIRCULAR_CONFIG, true);
  preErrors.push(...initialResolved.diagnostics);

  if (preErrors.length > 0 || !hostValidation.ok) {
    return failResult(preErrors);
  }

  const prepRes = resolvePreparedDataset(options.dataset);
  if (!prepRes.ok) {
    return failResult(prepRes.diagnostics);
  }

  const validatedHost = hostValidation.host;
  const instanceId = `synvista-circular-${nextCircularInstanceNumber++}`;
  let config: ResolvedCircularChartConfig = initialResolved.config;
  let prepared = prepRes.value;
  let curSequenceLabels = normalizeSequenceLabels(options.sequenceLabels);

  let curSurface: SurfaceMetrics = validatedHost.measureSurface(
    config.explicitWidth,
    config.explicitHeight,
  );

  const initialLayoutRes = runCircularLayout(prepared, curSurface, config);
  if (!initialLayoutRes.ok) {
    return failResult(initialLayoutRes.diagnostics);
  }

  let geometry: CircularGeometry = initialLayoutRes.value;
  let activeCandidateHandle: CandidateResourceHandle | null = null;
  let eligibleBlockOrder: string[] =
    geometry.status === "ready"
      ? geometry.chords.map((c) => c.blockId)
      : resolveEligibleBlockOrder(
          prepared,
          config.visibleBlockIds,
          config.layoutConfig.querySequenceIds,
          config.layoutConfig.subjectSequenceIds,
        );
  let eligibleBlockIds = new Set(eligibleBlockOrder);

  const revisionRegistry = new Map<string, string>();
  revisionRegistry.set(
    datasetRevisionKey(prepared.datasetId, prepared.revision),
    prepared.fingerprint,
  );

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

  let viewport: CircularViewportPort | null = null;
  let backend: RenderBackendPort<CircularGeometry> | null = null;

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

  const buildDomProjection = (): CircularDomProjection => ({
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
    labelsVisible:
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
    const picked = pickCircularChord(geometry, cssX, cssY, config.style.hitTolerance);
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

    const nextLayoutRes = runCircularLayout(prepared, nextSurface, config);
    if (!nextLayoutRes.ok) {
      return failResult(nextLayoutRes.diagnostics);
    }

    const gen = ++committedGeneration;
    curSurface = nextSurface;
    geometry = nextLayoutRes.value;
    hoveredBlockId = null;
    viewport?.hideHoverTooltip();

    if (geometry.status === "ready") {
      eligibleBlockOrder = geometry.chords.map((c) => c.blockId);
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

  const backendStatePort: BackendStatePort<CircularGeometry, RenderFrameState> = {
    readRenderSnapshot(): RenderSnapshot<CircularGeometry, RenderFrameState> {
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

  const chart: CircularChart = {
    instanceId,

    async update(input: CircularChartUpdateInput): Promise<BrowserResult<ChartStatus>> {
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

      const misplaced = misplacedUpdate("circular", input);
      if (misplaced) return failResult([misplaced]);
      const opts = input.options;
      const resolvedUpdate = resolveAndValidateCircularOptions(opts, config, false);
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

      const nextLayoutRes = runCircularLayout(nextPrepared, nextSurface, nextConfig);
      if (!nextLayoutRes.ok) {
        return failResult(nextLayoutRes.diagnostics);
      }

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
        sameCircularLayoutConfig(nextConfig.layoutConfig, config.layoutConfig) &&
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

      const commitSurface = (viewport ?? validatedHost).measureSurface(
        nextConfig.explicitWidth,
        nextConfig.explicitHeight,
      );
      let commitLayoutRes = nextLayoutRes;
      if (
        commitSurface.width !== nextSurface.width ||
        commitSurface.height !== nextSurface.height
      ) {
        const reLayout = runCircularLayout(nextPrepared, commitSurface, nextConfig);
        if (!reLayout.ok) {
          candidateHandle?.release();
          return failResult(reLayout.diagnostics);
        }
        commitLayoutRes = reLayout;
      }

      const prevDatasetId = prepared.datasetId;
      const prevRevision = prepared.revision;
      const prevVisible = config.visibleBlockIds;
      const prevQuerySeqs = config.layoutConfig.querySequenceIds;
      const prevSubjectSeqs = config.layoutConfig.subjectSequenceIds;
      const prevSelected = selectedBlockId;
      const sizeChanged = !sameSurfaceMetrics(commitSurface, curSurface);

      const myGen = ++committedGeneration;
      activeCandidateHandle?.release();
      activeCandidateHandle = candidateHandle;
      config = nextConfig;
      prepared = nextPrepared;
      geometry = commitLayoutRes.value;
      curSurface = commitSurface;
      curSequenceLabels = nextSequenceLabels;

      const preserveOnSizeSuspend =
        geometry.status === "suspended" &&
        prepared.datasetId === prevDatasetId &&
        prepared.revision === prevRevision &&
        sameStringArrayOrNull(config.visibleBlockIds, prevVisible) &&
        sameStringArrayOrNull(config.layoutConfig.querySequenceIds, prevQuerySeqs) &&
        sameStringArrayOrNull(config.layoutConfig.subjectSequenceIds, prevSubjectSeqs);

      if (!preserveOnSizeSuspend) {
        eligibleBlockOrder =
          geometry.status === "ready"
            ? geometry.chords.map((c) => c.blockId)
            : resolveEligibleBlockOrder(
                prepared,
                config.visibleBlockIds,
                config.layoutConfig.querySequenceIds,
                config.layoutConfig.subjectSequenceIds,
              );
        eligibleBlockIds = new Set(eligibleBlockOrder);
      }

      revisionRegistry.set(
        datasetRevisionKey(prepared.datasetId, prepared.revision),
        prepared.fingerprint,
      );
      hoveredBlockId = null;
      viewport?.hideHoverTooltip();
      reconcileLifecycleState();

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
      return exportCircularSvg({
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
      return exportCircularPng({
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

    asBackendStatePort(): BackendStatePort<CircularGeometry, RenderFrameState> {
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
      mountedViewport: CircularViewportPort,
      mountedBackend: RenderBackendPort<CircularGeometry>,
    ): Promise<BrowserResult<CircularChart>> {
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
