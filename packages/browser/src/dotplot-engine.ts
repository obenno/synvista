import {
  layoutDotplot,
  lookupFeature,
  prepareDataset,
  summarizeDataset,
  type DotplotColorBy,
  type DotplotDomain,
  type DotplotLabelRotation,
  type DotplotLayoutOptions,
  type DotplotOneBestHitOptions,
  type DotplotScoreRange,
  type PreparedDataset,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import type { DotplotViewportPort } from "./dotplot-dom.js";
import { exportDotplotPng, exportDotplotSvg } from "./dotplot-export.js";
import { computeDotplotAutoPadding } from "./dotplot-labels.js";
import { misplacedCreation, misplacedUpdate } from "./option-placement.js";
import {
  DotplotSpatialIndex,
  buildFilteredCacheFromGeometry,
  orientationFromCode,
  projectDotplotScene,
  type DotplotFilteredCache,
  type DotplotRenderFrameState,
  type DotplotRenderScene,
  type ResolvedDotplotStyle,
} from "./dotplot-spatial.js";
import {
  DEFAULT_DOTPLOT_COLORS,
  DOTPLOT_COLOR_KEYS,
  type DotplotChart,
  type DotplotChartColors,
  type DotplotChartEventMap,
  type DotplotChartOptions,
  type DotplotChartPngExportOptions,
  type DotplotChartStatus,
  type DotplotChartSvgExportOptions,
  type DotplotChartSvgExportResult,
  type DotplotChartUpdateInput,
  type DotplotChartUpdateOptions,
  type DotplotViewport,
  type DotplotViewportChangeEvent,
  type DotplotViewportReason,
  type DotplotViewportRequest,
  type DotplotVisiblePairIds,
  type DotplotVisiblePairQuery,
  type DotplotVisiblePairQueryOptions,
  type DotplotVisiblePairRecord,
} from "./dotplot-types.js";
import type {
  BackendStatePort,
  CandidateResourceHandle,
  RenderBackendPort,
  RenderSnapshot,
  SurfaceMetrics,
} from "./renderer-types.js";
import { formatBpLength, type TooltipContent, type TooltipField } from "./tooltip.js";
import type {
  ActiveBackend,
  BackendPreference,
  BrowserDiagnostic,
  BrowserResult,
  ChartLifecycleState,
  ChartPngExportResult,
  StatusChangeReason,
} from "./types.js";
import {
  failResult,
  fromCoreDiagnostic,
  isValidHexColor,
  DEFAULT_SHOW_CONTROLS,
  DEFAULT_SHOW_SUMMARY,
  makeDiagnostic,
  revisionConflict,
  okResult,
  qualifiedSequenceKey,
  sameSurfaceMetrics,
} from "./validation.js";
import {
  isZeroSizeSurface,
  type HostContainerValidation,
  type ValidatedHostContainer,
} from "./viewport-host.js";

const DEFAULT_DOTPLOT_HEIGHT = 480;
const DEFAULT_PADDING_TOP = 16;
const DEFAULT_PADDING_RIGHT = 16;
const DEFAULT_PADDING_BOTTOM = 44;
const DEFAULT_PADDING_LEFT = 56;
const DEFAULT_POINT_RADIUS = 2;
const DEFAULT_OPACITY = 0.85;
const DEFAULT_HIT_TOLERANCE = 10;
const DOMAIN_BOUND_EPSILON = 1e-6;

interface ResolvedDotplotConfig {
  readonly label: string;
  readonly explicitWidth: number | null;
  readonly explicitHeight: number;
  readonly autoSize: boolean;
  readonly showControls: boolean;
  readonly showSummary: boolean;
  readonly labelRotation: DotplotLabelRotation;
  readonly paddingTop: number;
  readonly paddingRight: number;
  readonly paddingBottom: number;
  readonly paddingLeft: number;
  readonly querySequenceIds: readonly string[] | null;
  readonly subjectSequenceIds: readonly string[] | null;
  readonly sourceId: string | null;
  readonly tag: string | null;
  readonly blockIds: readonly string[] | null;
  readonly inBlockOnly: boolean;
  readonly oneBestHit: DotplotOneBestHitOptions | null;
  readonly colorBy: DotplotColorBy;
  readonly scoreDefinitionId: string | null;
  readonly scoreRange: DotplotScoreRange | null;
  readonly style: ResolvedDotplotStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
}

let nextDotplotInstanceNumber = 1;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPreparedDatasetHandle(value: unknown): value is PreparedDataset {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { datasetId?: unknown }).datasetId === "string" &&
    typeof (value as { revision?: unknown }).revision === "string" &&
    typeof (value as { fingerprint?: unknown }).fingerprint === "string" &&
    !("schemaVersion" in value)
  );
}

function resolvePreparedDataset(
  input: SyntenyDataset | PreparedDataset,
): BrowserResult<PreparedDataset> {
  if (isPreparedDatasetHandle(input)) {
    try {
      summarizeDataset(input);
      return okResult(input);
    } catch (err) {
      return failResult([
        makeDiagnostic(
          "invalid-prepared",
          "error",
          ["dataset"],
          err instanceof Error ? err.message : "Invalid PreparedDataset handle.",
        ),
      ]);
    }
  }
  const prep = prepareDataset(input as SyntenyDataset);
  if (!prep.ok) {
    return failResult(prep.diagnostics.map(fromCoreDiagnostic));
  }
  return okResult(prep.value, prep.diagnostics.map(fromCoreDiagnostic));
}

function validateNonNegativeFinite(
  value: unknown,
  path: readonly string[],
  errors: BrowserDiagnostic[],
  fallback: number,
): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        path,
        `${path.join(".")} must be a non-negative finite number.`,
      ),
    );
    return fallback;
  }
  return value;
}

function validateDomainOption(
  raw: unknown,
  pathKey: "xDomain" | "yDomain",
  errors: BrowserDiagnostic[],
): DotplotDomain | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (
    !isPlainRecord(raw) ||
    typeof raw.start !== "number" ||
    !Number.isFinite(raw.start) ||
    raw.start < 0 ||
    typeof raw.end !== "number" ||
    !Number.isFinite(raw.end) ||
    raw.end < 0
  ) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        [pathKey],
        `${pathKey} must be { start, end } with non-negative numbers.`,
      ),
    );
    return undefined;
  }
  if (!(raw.start < raw.end)) {
    errors.push(
      makeDiagnostic(
        "invalid-interval",
        "error",
        [pathKey, "end"],
        `${pathKey} requires start < end.`,
      ),
    );
    return undefined;
  }
  return Object.freeze({ start: raw.start, end: raw.end });
}

function validateStringArrayOrNull(
  raw: unknown,
  pathKey: string,
  errors: BrowserDiagnostic[],
  fallback: readonly string[] | null,
): readonly string[] | null {
  if (raw === undefined) return fallback;
  if (raw === null) return null;
  if (!Array.isArray(raw) || raw.some((item) => typeof item !== "string" || item.length === 0)) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        [pathKey],
        `${pathKey} must be an array of non-empty strings or null.`,
      ),
    );
    return fallback;
  }
  return Object.freeze([...raw]);
}

function validateDotplotColors(
  raw: unknown,
  base: DotplotChartColors,
  errors: BrowserDiagnostic[],
): DotplotChartColors {
  if (raw === undefined) return base;
  if (!isPlainRecord(raw)) {
    errors.push(makeDiagnostic("invalid-style", "error", ["colors"], "colors must be an object."));
    return base;
  }
  const allowed = new Set<string>(DOTPLOT_COLOR_KEYS);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) {
      errors.push(
        makeDiagnostic(
          "invalid-style",
          "error",
          ["colors", key],
          `Unknown dotplot color token "${key}".`,
        ),
      );
    }
  }
  const merged: Record<string, string> = { ...base };
  for (const key of DOTPLOT_COLOR_KEYS) {
    const value = raw[key];
    if (value === undefined) continue;
    if (!isValidHexColor(value)) {
      errors.push(
        makeDiagnostic(
          "invalid-style",
          "error",
          ["colors", key],
          `colors.${key} must be a #RGB or #RRGGBB hex string.`,
        ),
      );
    } else {
      merged[key] = value;
    }
  }
  return Object.freeze(merged as unknown as DotplotChartColors);
}

function validateSequenceLabels(
  raw: unknown,
  fallback: Readonly<Record<string, string>>,
  errors: BrowserDiagnostic[],
): Readonly<Record<string, string>> {
  if (raw === undefined) return fallback;
  if (!isPlainRecord(raw)) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["sequenceLabels"],
        "sequenceLabels must be an object.",
      ),
    );
    return fallback;
  }
  const copy: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const key of Object.keys(raw)) {
    const val = raw[key];
    if (typeof val !== "string") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["sequenceLabels", key],
          "sequenceLabels values must be strings.",
        ),
      );
    } else {
      copy[key] = val;
    }
  }
  return Object.freeze(copy);
}

const BASE_CONFIG: ResolvedDotplotConfig = Object.freeze({
  label: "",
  explicitWidth: null,
  explicitHeight: DEFAULT_DOTPLOT_HEIGHT,
  autoSize: true,
  showControls: DEFAULT_SHOW_CONTROLS,
  showSummary: DEFAULT_SHOW_SUMMARY,
  labelRotation: "auto",
  paddingTop: DEFAULT_PADDING_TOP,
  paddingRight: DEFAULT_PADDING_RIGHT,
  paddingBottom: DEFAULT_PADDING_BOTTOM,
  paddingLeft: DEFAULT_PADDING_LEFT,
  querySequenceIds: null,
  subjectSequenceIds: null,
  sourceId: null,
  tag: null,
  blockIds: null,
  inBlockOnly: false,
  oneBestHit: null,
  colorBy: "uniform",
  scoreDefinitionId: null,
  scoreRange: null,
  style: Object.freeze({
    colors: DEFAULT_DOTPLOT_COLORS,
    pointRadius: DEFAULT_POINT_RADIUS,
    opacity: DEFAULT_OPACITY,
    hitTolerance: DEFAULT_HIT_TOLERANCE,
  }),
  sequenceLabels: Object.freeze(Object.create(null) as Record<string, string>),
});

function parseConfigOptions(
  raw: DotplotChartOptions | DotplotChartUpdateOptions,
  base: ResolvedDotplotConfig,
  requireLabel: boolean,
): BrowserResult<{
  readonly config: ResolvedDotplotConfig;
  readonly requestedXDomain: DotplotDomain | null | undefined;
  readonly requestedYDomain: DotplotDomain | null | undefined;
  readonly backend: BackendPreference;
}> {
  const errors: BrowserDiagnostic[] = [];

  let label = base.label;
  if (raw.label !== undefined || requireLabel) {
    if (typeof raw.label !== "string" || raw.label.trim().length === 0) {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["label"], "label must be a non-empty string."),
      );
    } else {
      label = raw.label;
    }
  }

  let explicitWidth = base.explicitWidth;
  if (raw.width !== undefined) {
    if (raw.width === null) {
      explicitWidth = null;
    } else if (typeof raw.width !== "number" || !Number.isFinite(raw.width) || raw.width < 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["width"],
          "width must be a non-negative finite number.",
        ),
      );
    } else {
      explicitWidth = raw.width;
    }
  }

  const explicitHeight = validateNonNegativeFinite(
    raw.height,
    ["height"],
    errors,
    base.explicitHeight,
  );

  let autoSize = base.autoSize;
  if (raw.autoSize !== undefined) {
    if (typeof raw.autoSize !== "boolean") {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["autoSize"], "autoSize must be a boolean."),
      );
    } else {
      autoSize = raw.autoSize;
    }
  }

  let showControls = base.showControls;
  if (raw.showControls !== undefined) {
    if (typeof raw.showControls !== "boolean") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["showControls"],
          "showControls must be a boolean.",
        ),
      );
    } else {
      showControls = raw.showControls;
    }
  }

  let showSummary = base.showSummary;
  if (raw.showSummary !== undefined) {
    if (typeof raw.showSummary !== "boolean") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["showSummary"],
          "showSummary must be a boolean.",
        ),
      );
    } else {
      showSummary = raw.showSummary;
    }
  }

  let labelRotation: DotplotLabelRotation = base.labelRotation;
  if (raw.labelRotation !== undefined) {
    if (raw.labelRotation !== "auto" && raw.labelRotation !== "none") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["labelRotation"],
          'labelRotation must be "auto" or "none".',
        ),
      );
    } else {
      labelRotation = raw.labelRotation;
    }
  }

  const paddingTop = validateNonNegativeFinite(
    raw.paddingTop,
    ["paddingTop"],
    errors,
    base.paddingTop,
  );
  const paddingRight = validateNonNegativeFinite(
    raw.paddingRight,
    ["paddingRight"],
    errors,
    base.paddingRight,
  );
  const paddingBottom = validateNonNegativeFinite(
    raw.paddingBottom,
    ["paddingBottom"],
    errors,
    base.paddingBottom,
  );
  const paddingLeft = validateNonNegativeFinite(
    raw.paddingLeft,
    ["paddingLeft"],
    errors,
    base.paddingLeft,
  );
  const pointRadius = validateNonNegativeFinite(
    raw.pointRadius,
    ["pointRadius"],
    errors,
    base.style.pointRadius,
  );
  const hitTolerance = validateNonNegativeFinite(
    raw.hitTolerance,
    ["hitTolerance"],
    errors,
    base.style.hitTolerance,
  );

  let opacity = base.style.opacity;
  if (raw.opacity !== undefined) {
    if (
      typeof raw.opacity !== "number" ||
      !Number.isFinite(raw.opacity) ||
      raw.opacity < 0 ||
      raw.opacity > 1
    ) {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["opacity"], "opacity must be in [0, 1]."),
      );
    } else {
      opacity = raw.opacity;
    }
  }

  const querySequenceIds = validateStringArrayOrNull(
    raw.querySequenceIds,
    "querySequenceIds",
    errors,
    base.querySequenceIds,
  );
  const subjectSequenceIds = validateStringArrayOrNull(
    raw.subjectSequenceIds,
    "subjectSequenceIds",
    errors,
    base.subjectSequenceIds,
  );
  const blockIds = validateStringArrayOrNull(raw.blockIds, "blockIds", errors, base.blockIds);

  let sourceId = base.sourceId;
  if (raw.sourceId !== undefined) {
    if (raw.sourceId === null) sourceId = null;
    else if (typeof raw.sourceId !== "string" || raw.sourceId.length === 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["sourceId"],
          "sourceId must be a non-empty string or null.",
        ),
      );
    } else sourceId = raw.sourceId;
  }

  let tag = base.tag;
  if (raw.tag !== undefined) {
    if (raw.tag === null) tag = null;
    else if (typeof raw.tag !== "string" || raw.tag.length === 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["tag"],
          "tag must be a non-empty string or null.",
        ),
      );
    } else tag = raw.tag;
  }

  let inBlockOnly = base.inBlockOnly;
  if (raw.inBlockOnly !== undefined) {
    if (typeof raw.inBlockOnly !== "boolean") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["inBlockOnly"],
          "inBlockOnly must be a boolean.",
        ),
      );
    } else inBlockOnly = raw.inBlockOnly;
  }

  let colorBy = base.colorBy;
  if (raw.colorBy !== undefined) {
    if (raw.colorBy !== "uniform" && raw.colorBy !== "orientation" && raw.colorBy !== "score") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["colorBy"],
          'colorBy must be "uniform", "orientation", or "score".',
        ),
      );
    } else colorBy = raw.colorBy;
  }

  let scoreDefinitionId = base.scoreDefinitionId;
  if (raw.scoreDefinitionId !== undefined) {
    if (raw.scoreDefinitionId === null) scoreDefinitionId = null;
    else if (typeof raw.scoreDefinitionId !== "string" || raw.scoreDefinitionId.length === 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["scoreDefinitionId"],
          "scoreDefinitionId must be a non-empty string or null.",
        ),
      );
    } else scoreDefinitionId = raw.scoreDefinitionId;
  }

  let scoreRange = base.scoreRange;
  if (raw.scoreRange !== undefined) {
    if (raw.scoreRange === null) {
      scoreRange = null;
    } else if (
      !isPlainRecord(raw.scoreRange) ||
      typeof raw.scoreRange.min !== "number" ||
      !Number.isFinite(raw.scoreRange.min) ||
      typeof raw.scoreRange.max !== "number" ||
      !Number.isFinite(raw.scoreRange.max)
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["scoreRange"],
          "scoreRange must be { min, max } with finite numbers.",
        ),
      );
    } else if (raw.scoreRange.min > raw.scoreRange.max) {
      errors.push(
        makeDiagnostic(
          "invalid-interval",
          "error",
          ["scoreRange", "max"],
          "scoreRange requires min <= max.",
        ),
      );
    } else {
      scoreRange = Object.freeze({ min: raw.scoreRange.min, max: raw.scoreRange.max });
    }
  }

  let oneBestHit = base.oneBestHit;
  if (raw.oneBestHit !== undefined) {
    if (raw.oneBestHit === null) {
      oneBestHit = null;
    } else if (!isPlainRecord(raw.oneBestHit)) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["oneBestHit"],
          "oneBestHit must be an object or null.",
        ),
      );
    } else {
      oneBestHit = Object.freeze({ ...(raw.oneBestHit as DotplotOneBestHitOptions) });
    }
  }

  const requestedXDomain = validateDomainOption(raw.xDomain, "xDomain", errors);
  const requestedYDomain = validateDomainOption(raw.yDomain, "yDomain", errors);
  const colors = validateDotplotColors(raw.colors, base.style.colors, errors);
  const sequenceLabels = validateSequenceLabels(raw.sequenceLabels, base.sequenceLabels, errors);

  let backend: BackendPreference = "auto";
  if ("backend" in raw && raw.backend !== undefined) {
    if (raw.backend !== "auto" && raw.backend !== "canvas") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["backend"],
          'backend must be "auto" or "canvas".',
        ),
      );
    } else {
      backend = raw.backend;
    }
  }

  if (errors.length > 0) return failResult(errors);

  return okResult({
    config: Object.freeze({
      label,
      explicitWidth,
      explicitHeight,
      autoSize,
      showControls,
      showSummary,
      labelRotation,
      paddingTop,
      paddingRight,
      paddingBottom,
      paddingLeft,
      querySequenceIds,
      subjectSequenceIds,
      sourceId,
      tag,
      blockIds,
      inBlockOnly,
      oneBestHit,
      colorBy,
      scoreDefinitionId,
      scoreRange,
      style: Object.freeze({ colors, pointRadius, opacity, hitTolerance }),
      sequenceLabels,
    }),
    requestedXDomain,
    requestedYDomain,
    backend,
  });
}

function buildCoreLayoutOptions(
  config: ResolvedDotplotConfig,
  width: number,
  height: number,
): DotplotLayoutOptions {
  return {
    width,
    height,
    paddingTop: config.paddingTop,
    paddingRight: config.paddingRight,
    paddingBottom: config.paddingBottom,
    paddingLeft: config.paddingLeft,
    pointRadius: config.style.pointRadius,
    opacity: config.style.opacity,
    querySequenceIds: config.querySequenceIds ? [...config.querySequenceIds] : null,
    subjectSequenceIds: config.subjectSequenceIds ? [...config.subjectSequenceIds] : null,
    sourceId: config.sourceId,
    tag: config.tag,
    blockIds: config.blockIds ? [...config.blockIds] : null,
    inBlockOnly: config.inBlockOnly,
    oneBestHit: config.oneBestHit,
    colorBy: config.colorBy,
    scoreDefinitionId: config.scoreDefinitionId,
    scoreRange: config.scoreRange,
    xDomain: null,
    yDomain: null,
  };
}

function clampDomainToFull(
  requested: DotplotDomain | null | undefined,
  full: DotplotDomain,
  pathKey: "xDomain" | "yDomain",
): BrowserResult<DotplotDomain> {
  if (requested === undefined || requested === null) {
    return okResult(full);
  }
  if (!(requested.start < requested.end)) {
    return failResult([
      makeDiagnostic(
        "invalid-interval",
        "error",
        [pathKey, "end"],
        `${pathKey} requires start < end.`,
      ),
    ]);
  }
  if (full.end <= 0) {
    return failResult([
      makeDiagnostic(
        "out-of-bounds",
        "error",
        [pathKey],
        `${pathKey} cannot be applied when no sequence extents are available.`,
      ),
    ]);
  }
  if (requested.start < -DOMAIN_BOUND_EPSILON || requested.end > full.end + DOMAIN_BOUND_EPSILON) {
    return failResult([
      makeDiagnostic(
        "out-of-bounds",
        "error",
        [pathKey],
        `${pathKey} [${requested.start}, ${requested.end}] exceeds full domain [0, ${full.end}].`,
      ),
    ]);
  }
  const start = Math.max(0, Math.min(full.end, requested.start));
  const end = Math.max(0, Math.min(full.end, requested.end));
  if (!(start < end)) {
    return failResult([
      makeDiagnostic(
        "invalid-interval",
        "error",
        [pathKey, "end"],
        `${pathKey} requires start < end.`,
      ),
    ]);
  }
  return okResult(Object.freeze({ start, end }));
}

export interface DotplotEngine {
  readonly instanceId: string;
  readonly validatedHost: ValidatedHostContainer;
  readonly requestedBackend: BackendPreference;
  getLabel(): string;
  isInNotification(): boolean;
  getPlotBounds(): {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  asBackendStatePort(): BackendStatePort<DotplotRenderScene, DotplotRenderFrameState>;
  handlePointerHover(cssX: number, cssY: number): void;
  handlePointerLeave(): void;
  handleBrushCommit(x0Px: number, y0Px: number, x1Px: number, y1Px: number): void;
  handleDoubleClick(): void;
  handleResetZoomClick(): void;
  applyBounds(x: DotplotDomain, y: DotplotDomain): string;
  handleViewportResize(reason: "resize-observer" | "dpr-change"): void;
  boot(
    viewport: DotplotViewportPort,
    backend: RenderBackendPort<DotplotRenderScene>,
  ): Promise<BrowserResult<DotplotChart>>;
}

export function createDotplotEngine(
  containerValidation: HostContainerValidation,
  options: DotplotChartOptions,
): BrowserResult<DotplotEngine> {
  if (!containerValidation.ok) {
    return failResult(containerValidation.diagnostics);
  }
  if (!isPlainRecord(options)) {
    return failResult([
      makeDiagnostic(
        "invalid-option",
        "error",
        ["options"],
        "Dotplot chart options must be an object.",
      ),
    ]);
  }

  const misplaced = misplacedCreation("dotplot", options);
  if (misplaced) return failResult([misplaced]);
  const parsed = parseConfigOptions(options, BASE_CONFIG, true);
  if (!parsed.ok) return parsed;
  const {
    config: initialConfig,
    requestedXDomain,
    requestedYDomain,
    backend: requestedBackend,
  } = parsed.value;

  const prepRes = resolvePreparedDataset(options.dataset);
  if (!prepRes.ok) return prepRes;
  const initialPrepared = prepRes.value;

  const validatedHost = containerValidation.host;
  const initialSurface = validatedHost.measureSurface(
    initialConfig.explicitWidth,
    initialConfig.explicitHeight,
  );

  // Compute full-genome core dotplot layout (using fallback valid box if initially zero-sized
  // so filters, scoreDefinitionId, and oneBestHit validate strictly before DOM mount!)
  const probeW = Math.max(
    initialSurface.width,
    initialConfig.paddingLeft + initialConfig.paddingRight + 100,
  );
  const probeH = Math.max(
    initialSurface.height,
    initialConfig.paddingTop + initialConfig.paddingBottom + 100,
  );
  const coreRes = layoutDotplot(
    initialPrepared,
    buildCoreLayoutOptions(initialConfig, probeW, probeH),
  );
  if (!coreRes.ok) {
    return failResult(coreRes.diagnostics.map(fromCoreDiagnostic));
  }

  const initialCache = buildFilteredCacheFromGeometry(coreRes.value);
  const initXRes = clampDomainToFull(requestedXDomain, initialCache.fullXDomain, "xDomain");
  if (!initXRes.ok) return initXRes;
  const initYRes = clampDomainToFull(requestedYDomain, initialCache.fullYDomain, "yDomain");
  if (!initYRes.ok) return initYRes;

  const instanceId = `synvista-dotplot-${nextDotplotInstanceNumber++}`;

  // Committed mutable engine state
  let viewportPort: DotplotViewportPort | null = null;
  let backendPort: RenderBackendPort<DotplotRenderScene> | null = null;

  let config: ResolvedDotplotConfig = initialConfig;
  let prepared: PreparedDataset = initialPrepared;
  let cache: DotplotFilteredCache = initialCache;
  let xDomain: DotplotDomain = initXRes.value;
  let yDomain: DotplotDomain = initYRes.value;
  let surface: SurfaceMetrics = initialSurface;
  const projectSceneForConfig = (params: {
    readonly targetCache: DotplotFilteredCache;
    readonly targetConfig: ResolvedDotplotConfig;
    readonly targetSurface: SurfaceMetrics;
    readonly targetX: DotplotDomain;
    readonly targetY: DotplotDomain;
    readonly key: number;
    readonly labelRotationOverride?: DotplotLabelRotation;
  }): DotplotRenderScene => {
    const {
      targetCache,
      targetConfig,
      targetSurface,
      targetX,
      targetY,
      key,
      labelRotationOverride,
    } = params;
    const effectiveRotation = labelRotationOverride ?? targetConfig.labelRotation;
    const autoPad = computeDotplotAutoPadding({
      width: targetSurface.width,
      height: targetSurface.height,
      paddingTop: targetConfig.paddingTop,
      paddingRight: targetConfig.paddingRight,
      paddingBottom: targetConfig.paddingBottom,
      paddingLeft: targetConfig.paddingLeft,
      baseQuerySequences: targetCache.baseQuerySequences,
      baseSubjectSequences: targetCache.baseSubjectSequences,
      xDomain: targetX,
      yDomain: targetY,
      sequenceLabels: targetConfig.sequenceLabels,
      labelRotation: effectiveRotation,
    });
    return projectDotplotScene({
      cache: targetCache,
      sceneKey: key,
      width: targetSurface.width,
      height: targetSurface.height,
      paddingTop: targetConfig.paddingTop,
      paddingRight: targetConfig.paddingRight,
      paddingBottom: autoPad.paddingBottom,
      paddingLeft: autoPad.paddingLeft,
      pointRadius: targetConfig.style.pointRadius,
      opacity: targetConfig.style.opacity,
      xDomain: targetX,
      yDomain: targetY,
    });
  };

  let sceneKeyCounter = 1;
  let scene: DotplotRenderScene = projectSceneForConfig({
    targetCache: cache,
    targetConfig: config,
    targetSurface: surface,
    targetX: xDomain,
    targetY: yDomain,
    key: sceneKeyCounter,
  });
  let spatialIndex: DotplotSpatialIndex | null =
    scene.status === "ready" ? new DotplotSpatialIndex(scene) : null;

  let backendPhase: "initializing" | "ready" | "recovering" | "render-error" | "disposed" =
    "initializing";
  let activeBackend: ActiveBackend = null;
  let generation = 0;
  let hoveredVisibleIndex = -1;
  let inNotification = false;
  let updateSeqCounter = 0;
  let latestUpdateSeq = 0;
  let activeResourceHandle: CandidateResourceHandle | null = null;

  const revisionRegistry = new Map<string, string>();
  revisionRegistry.set(`${prepared.datasetId}\0${prepared.revision}`, prepared.fingerprint);

  let committedDiagnostics: readonly BrowserDiagnostic[] = Object.freeze([
    ...prepRes.diagnostics,
    ...coreRes.diagnostics.map(fromCoreDiagnostic),
  ]);

  const listeners: {
    [K in keyof DotplotChartEventMap]: Set<(payload: DotplotChartEventMap[K]) => void>;
  } = {
    viewportchange: new Set(),
    statuschange: new Set(),
    diagnostic: new Set(),
  };

  const deriveLifecycleState = (): ChartLifecycleState => {
    if (backendPhase === "disposed") return "disposed";
    if (backendPhase === "render-error") return "render-error";
    if (backendPhase === "recovering") return "recovering";
    if (backendPhase === "initializing") return "initializing";
    return scene.status === "suspended" || isZeroSizeSurface(surface) ? "suspended" : "ready";
  };

  const buildViewportSnapshot = (): DotplotViewport =>
    Object.freeze({
      datasetId: prepared.datasetId,
      revision: prepared.revision,
      fullXDomain: Object.freeze({ ...cache.fullXDomain }),
      fullYDomain: Object.freeze({ ...cache.fullYDomain }),
      xDomain: Object.freeze({ ...xDomain }),
      yDomain: Object.freeze({ ...yDomain }),
      isZoomed: scene.isZoomed,
      totalFilteredPairs: cache.count,
      visiblePairCount: scene.visibleCount,
    });

  const buildStatus = (): DotplotChartStatus => {
    const disposed = backendPhase === "disposed";
    return Object.freeze({
      instanceId,
      label: config.label,
      state: deriveLifecycleState(),
      requestedBackend,
      activeBackend,
      datasetId: disposed ? null : prepared.datasetId,
      revision: disposed ? null : prepared.revision,
      generation,
      width: surface.width,
      height: surface.height,
      dpr: surface.dpr,
      colorBy: config.colorBy,
      isZoomed: scene.isZoomed,
      totalFilteredPairs: cache.count,
      visiblePairCount: scene.visibleCount,
      emptyLabel: scene.emptyLabel,
      diagnostics: committedDiagnostics,
    });
  };

  const emitDiagnostic = (diag: BrowserDiagnostic): void => {
    if (listeners.diagnostic.size === 0) return;
    const prev = inNotification;
    inNotification = true;
    try {
      for (const listener of [...listeners.diagnostic]) {
        try {
          listener(diag);
        } catch {
          // Swallow diagnostic listener error to avoid infinite recursion
        }
      }
    } finally {
      inNotification = prev;
    }
  };

  const emitEvent = <K extends keyof DotplotChartEventMap>(
    event: K,
    payload: DotplotChartEventMap[K],
  ): void => {
    const set = listeners[event];
    if (set.size === 0) return;
    const prev = inNotification;
    inNotification = true;
    try {
      for (const listener of [...set]) {
        try {
          listener(payload);
        } catch (err) {
          if (event !== "diagnostic") {
            emitDiagnostic(
              makeDiagnostic(
                "listener-error",
                "warning",
                [event],
                err instanceof Error ? err.message : String(err),
              ),
            );
          }
        }
      }
    } finally {
      inNotification = prev;
    }
  };

  const syncDom = (announcement: string | null = null): void => {
    if (!viewportPort || backendPhase === "disposed") return;
    const state = deriveLifecycleState();
    viewportPort.sync({
      label: config.label,
      scene,
      sequenceLabels: config.sequenceLabels,
      labelColor: config.style.colors.labelColor,
      brushFill: config.style.colors.brushFill,
      brushStroke: config.style.colors.brushStroke,
      state,
      activeBackend,
      diagnostics: committedDiagnostics,
      announcement,
      surface,
      labelsVisible: state === "ready" && scene.status === "ready",
      autoSize: config.autoSize,
      showControls: config.showControls,
      showSummary: config.showSummary,
      labelRotation: config.labelRotation,
    });
  };

  const buildFrameState = (): DotplotRenderFrameState => ({
    hoveredVisibleIndex,
    style: config.style,
    generation,
    viewportKey: `${xDomain.start}:${xDomain.end}:${yDomain.start}:${yDomain.end}`,
  });

  const scheduleRender = (): void => {
    if (!backendPort || backendPhase !== "ready") return;
    if (isZeroSizeSurface(surface)) return;
    void backendPort.render(generation);
  };

  const rebuildScene = (
    nextX: DotplotDomain,
    nextY: DotplotDomain,
    nextSurface: SurfaceMetrics,
  ): void => {
    xDomain = nextX;
    yDomain = nextY;
    surface = nextSurface;
    sceneKeyCounter++;
    hoveredVisibleIndex = -1;
    viewportPort?.hideTooltip();
    scene = projectSceneForConfig({
      targetCache: cache,
      targetConfig: config,
      targetSurface: surface,
      targetX: xDomain,
      targetY: yDomain,
      key: sceneKeyCounter,
    });
    spatialIndex = scene.status === "ready" ? new DotplotSpatialIndex(scene) : null;
  };

  const applyViewportChange = (
    nextX: DotplotDomain,
    nextY: DotplotDomain,
    reason: DotplotViewportReason,
  ): DotplotViewport => {
    generation++;
    rebuildScene(nextX, nextY, surface);
    syncDom();
    scheduleRender();
    const vp = buildViewportSnapshot();
    const event: DotplotViewportChangeEvent = Object.freeze({
      datasetId: prepared.datasetId,
      revision: prepared.revision,
      xDomain: vp.xDomain,
      yDomain: vp.yDomain,
      isZoomed: vp.isZoomed,
      totalFilteredPairs: vp.totalFilteredPairs,
      visiblePairCount: vp.visiblePairCount,
      reason,
    });
    emitEvent("viewportchange", event);
    return vp;
  };

  const resolveSeqLabelForTooltip = (side: "query" | "subject", sequenceId: string): string => {
    const seqList = side === "query" ? cache.baseQuerySequences : cache.baseSubjectSequences;
    const found = seqList.find((s) => s.sequence.sequenceId === sequenceId);
    if (!found) return sequenceId;
    const qual = qualifiedSequenceKey(found.sequence.assemblyId, sequenceId);
    const override = Object.hasOwn(config.sequenceLabels, qual)
      ? config.sequenceLabels[qual]
      : Object.hasOwn(config.sequenceLabels, sequenceId)
        ? config.sequenceLabels[sequenceId]
        : undefined;
    if (typeof override === "string" && override.length > 0) return override;
    if (typeof found.label === "string" && found.label.length > 0) return found.label;
    return sequenceId;
  };

  const formatPointTooltip = (visIdx: number): TooltipContent => {
    const ci = scene.visibleIndices[visIdx]!;
    const qSeqLabel = resolveSeqLabelForTooltip("query", cache.querySequenceIds[ci]!);
    const sSeqLabel = resolveSeqLabelForTooltip("subject", cache.subjectSequenceIds[ci]!);
    const qId = cache.queryFeatureIds[ci]!;
    const sId = cache.subjectFeatureIds[ci]!;
    const fields: TooltipField[] = [
      {
        label: "Query",
        value: `${qSeqLabel} · ${qId} (${formatBpLength(cache.queryMidpoints[ci]!)})`,
      },
      {
        label: "Subject",
        value: `${sSeqLabel} · ${sId} (${formatBpLength(cache.subjectMidpoints[ci]!)})`,
      },
      { label: "Orientation", value: orientationFromCode(cache.orientationCode[ci]!) },
    ];
    const blkId = cache.blockIds[ci] ?? null;
    if (blkId !== null) {
      fields.push({ label: "Block", value: blkId });
    }
    if (cache.hasScore[ci] === 1) {
      fields.push({ label: "Score", value: String(cache.scores[ci]!) });
    }
    return {
      title: `${qId} ↔ ${sId}`,
      fields,
    };
  };

  const guardAliveAndNotReentrant = <T>(): BrowserResult<T> | null => {
    if (backendPhase === "disposed") {
      return failResult([
        makeDiagnostic(
          "disposed-instance",
          "error",
          [],
          "Dotplot chart instance has been disposed.",
        ),
      ]);
    }
    if (inNotification) {
      return failResult([
        makeDiagnostic(
          "reentrant-mutation",
          "error",
          [],
          "Cannot mutate dotplot chart from inside an event listener.",
        ),
      ]);
    }
    return null;
  };

  const handleResizeInternal = (
    reason: "resize" | "resize-observer" | "dpr-change",
  ): BrowserResult<DotplotChartStatus> => {
    const blocked = guardAliveAndNotReentrant<DotplotChartStatus>();
    if (blocked) return blocked;
    if (!viewportPort) {
      return okResult(buildStatus());
    }

    const nextSurface = viewportPort.measureSurface(config.explicitWidth, config.explicitHeight);
    if (sameSurfaceMetrics(surface, nextSurface)) {
      return okResult(buildStatus());
    }

    generation++;
    rebuildScene(xDomain, yDomain, nextSurface);
    backendPort?.resize(nextSurface);
    syncDom();
    scheduleRender();

    const status = buildStatus();
    emitEvent("statuschange", Object.freeze({ status, reason }));
    return okResult(status);
  };

  const chartApi: DotplotChart = {
    instanceId,

    async update(input: DotplotChartUpdateInput): Promise<BrowserResult<DotplotChartStatus>> {
      const blocked = guardAliveAndNotReentrant<DotplotChartStatus>();
      if (blocked) return blocked;

      if (!isPlainRecord(input)) {
        return failResult([
          makeDiagnostic("invalid-option", "error", ["input"], "update input must be an object."),
        ]);
      }
      const misplaced = misplacedUpdate("dotplot", input);
      if (misplaced) return failResult([misplaced]);
      const typedInput = input as DotplotChartUpdateInput;

      let nextConfig = config;
      let reqX: DotplotDomain | null | undefined = undefined;
      let reqY: DotplotDomain | null | undefined = undefined;
      if (typedInput.options !== undefined) {
        if (!isPlainRecord(typedInput.options)) {
          return failResult([
            makeDiagnostic(
              "invalid-option",
              "error",
              ["options"],
              "update options must be an object.",
            ),
          ]);
        }
        const parsedUpd = parseConfigOptions(typedInput.options, config, false);
        if (!parsedUpd.ok) return parsedUpd;
        nextConfig = parsedUpd.value.config;
        reqX = parsedUpd.value.requestedXDomain;
        reqY = parsedUpd.value.requestedYDomain;
      }

      let nextPrepared = prepared;
      let prepDiags: readonly BrowserDiagnostic[] = [];
      const datasetChanged = typedInput.dataset !== undefined;
      if (typedInput.dataset !== undefined) {
        const resPrep = resolvePreparedDataset(typedInput.dataset);
        if (!resPrep.ok) return resPrep;
        nextPrepared = resPrep.value;
        prepDiags = resPrep.diagnostics;

        const revKey = `${nextPrepared.datasetId}\0${nextPrepared.revision}`;
        const seenFp = revisionRegistry.get(revKey);
        if (seenFp !== undefined && seenFp !== nextPrepared.fingerprint) {
          return failResult([revisionConflict(nextPrepared)]);
        }
      }

      const nextSurface = viewportPort
        ? viewportPort.measureSurface(nextConfig.explicitWidth, nextConfig.explicitHeight)
        : surface;

      const probeWidth = Math.max(
        nextSurface.width,
        nextConfig.paddingLeft + nextConfig.paddingRight + 100,
      );
      const probeHeight = Math.max(
        nextSurface.height,
        nextConfig.paddingTop + nextConfig.paddingBottom + 100,
      );

      const coreLayoutRes = layoutDotplot(
        nextPrepared,
        buildCoreLayoutOptions(nextConfig, probeWidth, probeHeight),
      );
      if (!coreLayoutRes.ok) {
        return failResult(coreLayoutRes.diagnostics.map(fromCoreDiagnostic));
      }

      const nextCache = buildFilteredCacheFromGeometry(coreLayoutRes.value);
      const resolveCommitDomain = (
        req: DotplotDomain | null | undefined,
        live: DotplotDomain,
        full: DotplotDomain,
        pathKey: "xDomain" | "yDomain",
      ): BrowserResult<DotplotDomain> => {
        if (req !== undefined) {
          return clampDomainToFull(req, full, pathKey);
        }
        const canCarryLive =
          !datasetChanged && live.start < live.end && live.end <= full.end + DOMAIN_BOUND_EPSILON;
        return clampDomainToFull(canCarryLive ? live : null, full, pathKey);
      };

      const nextXRes = resolveCommitDomain(reqX, xDomain, nextCache.fullXDomain, "xDomain");
      if (!nextXRes.ok) return nextXRes;
      const nextYRes = resolveCommitDomain(reqY, yDomain, nextCache.fullYDomain, "yDomain");
      if (!nextYRes.ok) return nextYRes;

      const updateSeq = ++updateSeqCounter;
      latestUpdateSeq = updateSeq;

      const nextScene = projectSceneForConfig({
        targetCache: nextCache,
        targetConfig: nextConfig,
        targetSurface: nextSurface,
        targetX: nextXRes.value,
        targetY: nextYRes.value,
        key: sceneKeyCounter + 1,
      });

      let stagedHandle: CandidateResourceHandle | null = null;
      if (backendPort && backendPhase === "ready" && nextScene.status === "ready") {
        try {
          stagedHandle = await backendPort.prepareCandidate({
            updateSeq,
            datasetId: nextPrepared.datasetId,
            revision: nextPrepared.revision,
            geometry: nextScene,
          });
        } catch (err) {
          return failResult([
            makeDiagnostic(
              "candidate-prepare-failed",
              "error",
              [],
              err instanceof Error ? err.message : String(err),
            ),
          ]);
        }
      }

      if (backendPhase === "disposed") {
        stagedHandle?.release();
        return failResult([
          makeDiagnostic("disposed-instance", "error", [], "Dotplot chart disposed during update."),
        ]);
      }
      if (updateSeq !== latestUpdateSeq) {
        stagedHandle?.release();
        return failResult([
          makeDiagnostic(
            "superseded-update",
            "warning",
            [],
            "Dotplot update was superseded by a newer update.",
          ),
        ]);
      }

      const commitSurface = viewportPort
        ? viewportPort.measureSurface(nextConfig.explicitWidth, nextConfig.explicitHeight)
        : surface;
      const commitXRes =
        reqX === undefined && !datasetChanged
          ? resolveCommitDomain(undefined, xDomain, nextCache.fullXDomain, "xDomain")
          : nextXRes;
      if (!commitXRes.ok) {
        stagedHandle?.release();
        return commitXRes;
      }
      const commitYRes =
        reqY === undefined && !datasetChanged
          ? resolveCommitDomain(undefined, yDomain, nextCache.fullYDomain, "yDomain")
          : nextYRes;
      if (!commitYRes.ok) {
        stagedHandle?.release();
        return commitYRes;
      }

      const commitX = commitXRes.value;
      const commitY = commitYRes.value;
      const needsReproject =
        commitSurface.width !== nextSurface.width ||
        commitSurface.height !== nextSurface.height ||
        commitX.start !== nextXRes.value.start ||
        commitX.end !== nextXRes.value.end ||
        commitY.start !== nextYRes.value.start ||
        commitY.end !== nextYRes.value.end;

      const commitScene = needsReproject
        ? projectSceneForConfig({
            targetCache: nextCache,
            targetConfig: nextConfig,
            targetSurface: commitSurface,
            targetX: commitX,
            targetY: commitY,
            key: sceneKeyCounter + 1,
          })
        : nextScene;

      if (commitScene.status !== "ready") {
        stagedHandle?.release();
        stagedHandle = null;
      }

      // Commit atomically
      activeResourceHandle?.release();
      activeResourceHandle = stagedHandle;

      const prevDomainKey = `${xDomain.start}:${xDomain.end}:${yDomain.start}:${yDomain.end}:${scene.visibleCount}`;
      const sizeChanged = !sameSurfaceMetrics(surface, commitSurface);

      revisionRegistry.set(
        `${nextPrepared.datasetId}\0${nextPrepared.revision}`,
        nextPrepared.fingerprint,
      );
      config = nextConfig;
      prepared = nextPrepared;
      cache = nextCache;
      xDomain = commitX;
      yDomain = commitY;
      surface = commitSurface;
      sceneKeyCounter++;
      scene = { ...commitScene, sceneKey: sceneKeyCounter };
      spatialIndex = scene.status === "ready" ? new DotplotSpatialIndex(scene) : null;
      hoveredVisibleIndex = -1;
      viewportPort?.hideTooltip();
      generation++;

      const nextDiags: BrowserDiagnostic[] = [
        ...prepDiags,
        ...coreLayoutRes.diagnostics.map(fromCoreDiagnostic),
      ];
      if (scene.status === "suspended") {
        nextDiags.push(
          makeDiagnostic(
            "insufficient-size",
            "warning",
            [],
            "Available width or height is too small to lay out the dotplot.",
          ),
        );
      }
      committedDiagnostics = Object.freeze(nextDiags);

      if (sizeChanged) {
        backendPort?.resize(surface);
      }
      syncDom();
      scheduleRender();

      const nextDomainKey = `${xDomain.start}:${xDomain.end}:${yDomain.start}:${yDomain.end}:${scene.visibleCount}`;
      if (nextDomainKey !== prevDomainKey || datasetChanged) {
        const vp = buildViewportSnapshot();
        emitEvent(
          "viewportchange",
          Object.freeze({
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            xDomain: vp.xDomain,
            yDomain: vp.yDomain,
            isZoomed: vp.isZoomed,
            totalFilteredPairs: vp.totalFilteredPairs,
            visiblePairCount: vp.visiblePairCount,
            reason: "update",
          }),
        );
      }

      const status = buildStatus();
      emitEvent("statuschange", Object.freeze({ status, reason: "update" }));
      for (const diag of committedDiagnostics) {
        emitDiagnostic(diag);
      }

      return okResult(status, committedDiagnostics);
    },

    getViewport(): DotplotViewport {
      return buildViewportSnapshot();
    },

    setViewport(viewport: DotplotViewportRequest): BrowserResult<DotplotViewport> {
      const blocked = guardAliveAndNotReentrant<DotplotViewport>();
      if (blocked) return blocked;
      if (!isPlainRecord(viewport)) {
        return failResult([
          makeDiagnostic("invalid-option", "error", ["viewport"], "viewport must be an object."),
        ]);
      }

      const errors: BrowserDiagnostic[] = [];
      const reqX = validateDomainOption(viewport.xDomain, "xDomain", errors);
      const reqY = validateDomainOption(viewport.yDomain, "yDomain", errors);
      if (errors.length > 0) return failResult(errors);

      const nextXRes =
        reqX === undefined
          ? okResult(xDomain)
          : clampDomainToFull(reqX, cache.fullXDomain, "xDomain");
      if (!nextXRes.ok) return nextXRes;
      const nextYRes =
        reqY === undefined
          ? okResult(yDomain)
          : clampDomainToFull(reqY, cache.fullYDomain, "yDomain");
      if (!nextYRes.ok) return nextYRes;

      return okResult(applyViewportChange(nextXRes.value, nextYRes.value, "api"));
    },

    resetZoom(): BrowserResult<DotplotViewport> {
      const blocked = guardAliveAndNotReentrant<DotplotViewport>();
      if (blocked) return blocked;
      return okResult(applyViewportChange(cache.fullXDomain, cache.fullYDomain, "reset"));
    },

    getVisiblePairIds(limit?: number): BrowserResult<DotplotVisiblePairIds> {
      if (backendPhase === "disposed") {
        return failResult([
          makeDiagnostic(
            "disposed-instance",
            "error",
            [],
            "Dotplot chart instance has been disposed.",
          ),
        ]);
      }
      if (
        limit !== undefined &&
        (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 0)
      ) {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["limit"],
            "limit must be a non-negative safe integer.",
          ),
        ]);
      }

      const totalVisible = scene.visibleCount;
      const take = limit !== undefined ? Math.min(limit, totalVisible) : totalVisible;
      const pairIds: string[] = new Array(take);
      const visIdx = scene.visibleIndices;
      for (let i = 0; i < take; i++) {
        pairIds[i] = cache.pairIds[visIdx[i]!]!;
      }

      return okResult(
        Object.freeze({
          datasetId: prepared.datasetId,
          revision: prepared.revision,
          pairIds: Object.freeze(pairIds),
          totalVisible,
          truncated: take < totalVisible,
        }),
      );
    },

    queryVisiblePairs(
      options?: DotplotVisiblePairQueryOptions,
    ): BrowserResult<DotplotVisiblePairQuery> {
      if (backendPhase === "disposed") {
        return failResult([
          makeDiagnostic(
            "disposed-instance",
            "error",
            [],
            "Dotplot chart instance has been disposed.",
          ),
        ]);
      }
      if (options !== undefined && !isPlainRecord(options)) {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["options"],
            "Query options must be an object.",
          ),
        ]);
      }
      const offset = options?.offset ?? 0;
      const limit = options?.limit;
      if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["offset"],
            "offset must be a non-negative safe integer.",
          ),
        ]);
      }
      if (
        limit !== undefined &&
        (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 0)
      ) {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["limit"],
            "limit must be a non-negative safe integer.",
          ),
        ]);
      }

      const totalVisible = scene.visibleCount;
      const start = Math.min(offset, totalVisible);
      const end = limit !== undefined ? Math.min(totalVisible, start + limit) : totalVisible;
      const out: DotplotVisiblePairRecord[] = [];
      const visIdx = scene.visibleIndices;

      for (let i = start; i < end; i++) {
        const ci = visIdx[i]!;
        const qFeatRes = lookupFeature(prepared, {
          annotationSetId: cache.queryAnnotationSetId,
          featureId: cache.queryFeatureIds[ci]!,
        });
        const sFeatRes = lookupFeature(prepared, {
          annotationSetId: cache.subjectAnnotationSetId,
          featureId: cache.subjectFeatureIds[ci]!,
        });
        if (!qFeatRes.ok || !sFeatRes.ok) continue;
        out.push(
          Object.freeze({
            pairId: cache.pairIds[ci]!,
            queryFeature: qFeatRes.value,
            subjectFeature: sFeatRes.value,
            queryMidpoint: cache.queryMidpoints[ci]!,
            subjectMidpoint: cache.subjectMidpoints[ci]!,
            accumulatedX: cache.accX[ci]!,
            accumulatedY: cache.accY[ci]!,
            orientation: orientationFromCode(cache.orientationCode[ci]!),
            blockId: cache.blockIds[ci]!,
            score: cache.hasScore[ci] === 1 ? cache.scores[ci]! : null,
          }),
        );
      }

      return okResult(
        Object.freeze({
          datasetId: prepared.datasetId,
          revision: prepared.revision,
          pairs: Object.freeze(out),
          totalVisible,
          offset: start,
          truncated: end < totalVisible,
        }),
      );
    },

    getStatus(): DotplotChartStatus {
      return buildStatus();
    },

    resize(): BrowserResult<DotplotChartStatus> {
      return handleResizeInternal("resize");
    },

    exportSvg(options?: DotplotChartSvgExportOptions): BrowserResult<DotplotChartSvgExportResult> {
      if (backendPhase === "disposed") {
        return failResult([
          makeDiagnostic(
            "disposed-instance",
            "error",
            [],
            "Cannot export SVG from a disposed chart.",
          ),
        ]);
      }
      if (deriveLifecycleState() === "suspended" || scene.status !== "ready") {
        return failResult([
          makeDiagnostic(
            "insufficient-size",
            "error",
            [],
            "Cannot export SVG from a suspended chart.",
          ),
        ]);
      }
      const exportScene =
        options?.labelRotation === "auto" || options?.labelRotation === "none"
          ? options.labelRotation === config.labelRotation
            ? scene
            : projectSceneForConfig({
                targetCache: cache,
                targetConfig: config,
                targetSurface: surface,
                targetX: xDomain,
                targetY: yDomain,
                key: scene.sceneKey,
                labelRotationOverride: options.labelRotation,
              })
          : scene;
      return exportDotplotSvg({
        prepared,
        cache,
        scene: exportScene,
        style: config.style,
        sequenceLabels: config.sequenceLabels,
        labelRotation: config.labelRotation,
        ...(options !== undefined ? { options } : {}),
      });
    },

    async exportPng(
      options?: DotplotChartPngExportOptions,
    ): Promise<BrowserResult<ChartPngExportResult>> {
      if (backendPhase === "disposed") {
        return failResult([
          makeDiagnostic(
            "disposed-instance",
            "error",
            [],
            "Cannot export PNG from a disposed chart.",
          ),
        ]);
      }
      if (deriveLifecycleState() === "suspended" || scene.status !== "ready") {
        return failResult([
          makeDiagnostic(
            "insufficient-size",
            "error",
            [],
            "Cannot export PNG from a suspended chart.",
          ),
        ]);
      }
      const exportScene =
        options?.labelRotation === "auto" || options?.labelRotation === "none"
          ? options.labelRotation === config.labelRotation
            ? scene
            : projectSceneForConfig({
                targetCache: cache,
                targetConfig: config,
                targetSurface: surface,
                targetX: xDomain,
                targetY: yDomain,
                key: scene.sceneKey,
                labelRotationOverride: options.labelRotation,
              })
          : scene;
      return exportDotplotPng({
        ownerDocument: validatedHost.getOwnerDocument(),
        prepared,
        scene: exportScene,
        style: config.style,
        sequenceLabels: config.sequenceLabels,
        labelRotation: config.labelRotation,
        ...(options !== undefined ? { options } : {}),
      });
    },

    on<K extends keyof DotplotChartEventMap>(
      event: K,
      listener: (payload: DotplotChartEventMap[K]) => void,
    ): BrowserResult<() => void> {
      if (backendPhase === "disposed") {
        return failResult([
          makeDiagnostic("disposed-instance", "error", [], "Cannot subscribe to a disposed chart."),
        ]);
      }
      if (!Object.hasOwn(listeners, event)) {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["event"],
            `Unsupported event "${String(event)}".`,
          ),
        ]);
      }
      if (typeof listener !== "function") {
        return failResult([
          makeDiagnostic("invalid-option", "error", ["listener"], "listener must be a function."),
        ]);
      }
      const set = listeners[event];
      set.add(listener);
      return okResult(() => {
        set.delete(listener);
      });
    },

    dispose(): BrowserResult<null> {
      if (backendPhase === "disposed") {
        return okResult(null);
      }
      if (inNotification) {
        return failResult([
          makeDiagnostic(
            "reentrant-mutation",
            "error",
            [],
            "Cannot dispose dotplot chart from inside an event listener.",
          ),
        ]);
      }
      backendPhase = "disposed";
      generation++;
      activeResourceHandle?.release();
      activeResourceHandle = null;
      backendPort?.dispose();
      backendPort = null;
      viewportPort?.destroy();
      viewportPort = null;
      spatialIndex = null;
      listeners.viewportchange.clear();
      listeners.statuschange.clear();
      listeners.diagnostic.clear();
      return okResult(null);
    },
  };

  const engine: DotplotEngine = {
    instanceId,
    validatedHost,
    requestedBackend,

    getLabel: () => config.label,
    isInNotification: () => inNotification,

    getPlotBounds() {
      return scene.status === "ready" ? scene.plotBounds : null;
    },

    asBackendStatePort(): BackendStatePort<DotplotRenderScene, DotplotRenderFrameState> {
      return {
        readRenderSnapshot(): RenderSnapshot<DotplotRenderScene, DotplotRenderFrameState> {
          return {
            disposed: backendPhase === "disposed",
            generation,
            surface,
            geometry: scene,
            frameState: buildFrameState(),
          };
        },
        isCurrentGeneration: (gen: number) => backendPhase !== "disposed" && gen === generation,
        completeBoot(outcome) {
          activeBackend = outcome.activeBackend;
          if (outcome.diagnostics.length > 0) {
            committedDiagnostics = Object.freeze([...committedDiagnostics, ...outcome.diagnostics]);
            for (const d of outcome.diagnostics) emitDiagnostic(d);
          }
          backendPhase = activeBackend !== null ? "ready" : "render-error";
          syncDom();
          return {
            shouldInitialRender:
              backendPhase === "ready" && scene.status === "ready" && !isZeroSizeSurface(surface),
            generation,
          };
        },
        beginRecovery(reason) {
          const diag = makeDiagnostic("context-lost", "warning", [], reason);
          committedDiagnostics = Object.freeze([...committedDiagnostics, diag]);
          if (backendPhase !== "disposed") {
            backendPhase = "recovering";
            syncDom(`Recovering dotplot renderer: ${reason}`);
            emitDiagnostic(diag);
            emitEvent(
              "statuschange",
              Object.freeze({ status: buildStatus(), reason: "context-loss" }),
            );
          }
          return { disposed: backendPhase === "disposed", surface };
        },
        completeRecovery(nextBackend) {
          if (backendPhase === "disposed") return;
          activeBackend = nextBackend;
          backendPhase = "ready";
          syncDom("Recovered dotplot renderer using Canvas 2D fallback.");
          emitEvent(
            "statuschange",
            Object.freeze({ status: buildStatus(), reason: "recovered-to-canvas" }),
          );
        },
        enterRenderError(reason, priorDiagnostics, opts) {
          if (backendPhase === "disposed") return;
          if (opts.bumpGeneration) generation++;
          activeBackend = null;
          backendPhase = "render-error";
          const diag = makeDiagnostic("render-error", "error", [], reason);
          committedDiagnostics = Object.freeze([
            ...committedDiagnostics,
            ...priorDiagnostics,
            diag,
          ]);
          syncDom(reason);
          for (const d of priorDiagnostics) emitDiagnostic(d);
          emitDiagnostic(diag);
          emitEvent(
            "statuschange",
            Object.freeze({ status: buildStatus(), reason: "render-error" }),
          );
        },
        markRenderUnavailable() {
          if (backendPhase === "disposed") return;
          activeBackend = null;
          backendPhase = "render-error";
        },
      };
    },

    handlePointerHover(cssX: number, cssY: number): void {
      if (backendPhase !== "ready" || scene.status !== "ready" || !spatialIndex) return;
      const pb = scene.plotBounds;
      if (cssX < pb.x || cssX > pb.x + pb.width || cssY < pb.y || cssY > pb.y + pb.height) {
        if (hoveredVisibleIndex !== -1) {
          hoveredVisibleIndex = -1;
          viewportPort?.hideTooltip();
          scheduleRender();
        }
        return;
      }

      const radius = Math.max(config.style.hitTolerance, config.style.pointRadius + 4);
      const picked = spatialIndex.pickNearest(cssX, cssY, radius);
      if (picked !== hoveredVisibleIndex) {
        hoveredVisibleIndex = picked;
        scheduleRender();
      }
      if (picked >= 0) {
        viewportPort?.showTooltip(formatPointTooltip(picked), cssX, cssY);
      } else {
        viewportPort?.hideTooltip();
      }
    },

    handlePointerLeave(): void {
      viewportPort?.hideTooltip();
      if (hoveredVisibleIndex !== -1) {
        hoveredVisibleIndex = -1;
        scheduleRender();
      }
    },

    handleBrushCommit(x0Px: number, y0Px: number, x1Px: number, y1Px: number): void {
      if (backendPhase !== "ready" || scene.status !== "ready" || inNotification) return;
      const pb = scene.plotBounds;
      if (!(pb.width > 0 && pb.height > 0)) return;
      const xSpan = xDomain.end - xDomain.start;
      const ySpan = yDomain.end - yDomain.start;
      if (!(xSpan > 0 && ySpan > 0)) return;

      const tX0 = Math.max(0, Math.min(1, (x0Px - pb.x) / pb.width));
      const tX1 = Math.max(0, Math.min(1, (x1Px - pb.x) / pb.width));
      // Y pixel axis is inverted (bottom = yDomain.start, top = yDomain.end)
      const tY0 = Math.max(0, Math.min(1, (pb.y + pb.height - y1Px) / pb.height));
      const tY1 = Math.max(0, Math.min(1, (pb.y + pb.height - y0Px) / pb.height));

      const nextXStart = xDomain.start + tX0 * xSpan;
      const nextXEnd = xDomain.start + tX1 * xSpan;
      const nextYStart = yDomain.start + tY0 * ySpan;
      const nextYEnd = yDomain.start + tY1 * ySpan;
      if (!(nextXStart < nextXEnd && nextYStart < nextYEnd)) return;

      applyViewportChange(
        Object.freeze({ start: nextXStart, end: nextXEnd }),
        Object.freeze({ start: nextYStart, end: nextYEnd }),
        "brush",
      );
    },

    handleDoubleClick(): void {
      if (backendPhase !== "ready" || inNotification) return;
      if (!scene.isZoomed) return;
      applyViewportChange(cache.fullXDomain, cache.fullYDomain, "double-click");
    },

    applyBounds(xDomain, yDomain) {
      const result = chartApi.setViewport({ xDomain, yDomain });
      return result.ok ? "" : result.diagnostics.map((d) => d.message).join(" ");
    },

    handleResetZoomClick(): void {
      if (backendPhase !== "ready" || inNotification) return;
      if (!scene.isZoomed) return;
      applyViewportChange(cache.fullXDomain, cache.fullYDomain, "reset");
    },

    handleViewportResize(reason: "resize-observer" | "dpr-change"): void {
      if (backendPhase === "disposed" || inNotification) return;
      handleResizeInternal(reason);
    },

    async boot(
      viewport: DotplotViewportPort,
      backend: RenderBackendPort<DotplotRenderScene>,
    ): Promise<BrowserResult<DotplotChart>> {
      viewportPort = viewport;
      backendPort = backend;

      surface = viewport.measureSurface(config.explicitWidth, config.explicitHeight);
      rebuildScene(xDomain, yDomain, surface);
      syncDom();

      await backend.initialize();
      if (backendPhase === "disposed") {
        return failResult([
          makeDiagnostic(
            "disposed-instance",
            "error",
            [],
            "Dotplot chart disposed during initialization.",
          ),
        ]);
      }

      viewport.enableObservers(config.autoSize, surface.dpr);
      syncDom();
      return okResult(chartApi, committedDiagnostics);
    },
  };

  return okResult(engine);
}
