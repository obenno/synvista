import {
  layoutMicro,
  lookupFeature,
  prepareDataset,
  selectRegions,
  summarizeDataset,
  type FeatureRef,
  type MicroFeatureGlyph,
  type MicroGeometry,
  type MicroGlyphKind,
  type MicroLayoutOptions,
  type MicroRibbon,
  type MicroScaleMode,
  type OneBestHitRequest,
  type PreparedDataset,
  type ReadonlyFeature,
  type Region,
  type RegionMode,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import { resolveChartSequenceLabels } from "./export.js";
import {
  decodeMicroSelectionValue,
  formatMicroFeatureTooltip,
  formatMicroPairTooltip,
  type MicroViewport,
} from "./micro-dom.js";
import { exportMicroPng, exportMicroSvg } from "./micro-export.js";
import { misplacedCreation, misplacedUpdate } from "./option-placement.js";
import {
  clampMicroZoom,
  microPlotFrame,
  pickMicroTarget,
  sameFeatureRef,
  zoomAroundCssX,
} from "./micro-math.js";
import {
  DEFAULT_MICRO_CHART_COLORS,
  MICRO_COLOR_KEYS,
  type MicroCenterOnFeatureOptions,
  type MicroChart,
  type MicroChartColors,
  type MicroChartEventMap,
  type MicroChartOptions,
  type MicroChartStatus,
  type MicroChartUpdateInput,
  type MicroChartUpdateOptions,
  type MicroFocusChangeEvent,
  type MicroFocusResult,
  type MicroPairSelection,
  type MicroRenderFrameState,
  type MicroSelectionChangeEvent,
  type MicroSelectionReason,
  type MicroSelectionReference,
  type MicroZoomChangeEvent,
  type MicroZoomReason,
  type MicroZoomState,
  type ResolvedMicroChartStyle,
} from "./micro-types.js";
import type {
  BackendStatePort,
  CandidateResourceHandle,
  RenderBackendPort,
  RenderSnapshot,
  SurfaceMetrics,
} from "./renderer-types.js";
import type {
  ActiveBackend,
  BackendPreference,
  BrowserDiagnostic,
  BrowserResult,
  ChartLifecycleState,
  ChartPngExportOptions,
  ChartPngExportResult,
  ChartSvgExportOptions,
  ChartSvgExportResult,
  StatusChangeReason,
} from "./types.js";
import {
  DEFAULT_HIT_TOLERANCE,
  DEFAULT_SHOW_CONTROLS,
  DEFAULT_SHOW_SUMMARY,
  DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  failResult,
  fromCoreDiagnostic,
  isValidHexColor,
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

const DEFAULT_MICRO_HEIGHT = 320;
const DEFAULT_MICRO_HORIZONTAL_PADDING = 24;
const DEFAULT_MICRO_TOP_PADDING = 54;
const DEFAULT_MICRO_BOTTOM_PADDING = 54;
const DEFAULT_MICRO_TRACK_HEIGHT = 16;
const DEFAULT_MICRO_DOMAIN_PADDING_FRACTION = 0.02;
const DEFAULT_MICRO_MIN_ARROW_WIDTH = 8;
const DEFAULT_MICRO_TICK_TARGET_COUNT = 6;
const DEFAULT_MICRO_OPACITY = 0.35;
const DEFAULT_ZOOM_EXTENT: readonly [number, number] = [1, 10];

let nextMicroInstanceCounter = 1;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPreparedHandle(value: unknown): value is PreparedDataset {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { datasetId?: unknown }).datasetId === "string" &&
    typeof (value as { revision?: unknown }).revision === "string" &&
    typeof (value as { fingerprint?: unknown }).fingerprint === "string" &&
    !("schemaVersion" in value)
  );
}

function normalizeDataset(input: unknown): BrowserResult<PreparedDataset> {
  if (isPreparedHandle(input)) {
    try {
      summarizeDataset(input);
      return okResult(input);
    } catch {
      return failResult([
        makeDiagnostic(
          "invalid-prepared",
          "error",
          ["dataset"],
          "Dataset handle is not a valid PreparedDataset from prepareDataset().",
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

function cloneRegion(region: Region): Region {
  return Object.freeze({
    sequence: Object.freeze({
      assemblyId: region.sequence.assemblyId,
      sequenceId: region.sequence.sequenceId,
    }),
    start: region.start,
    end: region.end,
  });
}

function validateRegionField(
  raw: unknown,
  path: readonly (string | number)[],
  errors: BrowserDiagnostic[],
): Region | null {
  if (
    !isPlainRecord(raw) ||
    !isPlainRecord(raw.sequence) ||
    typeof raw.sequence.assemblyId !== "string" ||
    raw.sequence.assemblyId.length === 0 ||
    typeof raw.sequence.sequenceId !== "string" ||
    raw.sequence.sequenceId.length === 0 ||
    typeof raw.start !== "number" ||
    !Number.isSafeInteger(raw.start) ||
    raw.start < 0 ||
    typeof raw.end !== "number" ||
    !Number.isSafeInteger(raw.end) ||
    raw.end < 0
  ) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        path,
        `${path.join(".")} must be a valid genomic Region ({ sequence, start, end }).`,
      ),
    );
    return null;
  }
  return cloneRegion({
    sequence: {
      assemblyId: raw.sequence.assemblyId,
      sequenceId: raw.sequence.sequenceId,
    },
    start: raw.start,
    end: raw.end,
  });
}

interface NormalizedMicroConfig {
  readonly label: string;
  readonly queryRegion: Region;
  readonly subjectRegion: Region | null;
  readonly regionMode: RegionMode;
  readonly pairIds: readonly string[] | null;
  readonly oneBestHit: OneBestHitRequest | null;
  readonly scaleMode: MicroScaleMode;
  readonly domainPaddingFraction: number;
  readonly glyph: MicroGlyphKind;
  readonly minArrowWidth: number;
  readonly height: number;
  readonly width: number | null;
  readonly autoSize: boolean;
  readonly showControls: boolean;
  readonly showSummary: boolean;
  readonly horizontalPadding: number;
  readonly topPadding: number;
  readonly bottomPadding: number;
  readonly trackHeight: number;
  readonly tickTargetCount: number;
  readonly zoomExtent: readonly [number, number];
  readonly backend: BackendPreference;
  readonly style: ResolvedMicroChartStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
}

function validateSequenceLabels(
  raw: unknown,
  errors: BrowserDiagnostic[],
): Readonly<Record<string, string>> {
  const out: Record<string, string> = Object.create(null);
  if (raw === undefined) return Object.freeze(out);
  if (!isPlainRecord(raw)) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["sequenceLabels"],
        "sequenceLabels must be a plain string record.",
      ),
    );
    return Object.freeze(out);
  }
  for (const key of Object.keys(raw)) {
    const val = raw[key];
    if (typeof val !== "string") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["sequenceLabels", key],
          "sequenceLabels entries must be strings.",
        ),
      );
    } else {
      out[key] = val;
    }
  }
  return Object.freeze(out);
}

function validateMicroColors(
  raw: unknown,
  base: MicroChartColors,
  errors: BrowserDiagnostic[],
): MicroChartColors {
  if (raw === undefined) return base;
  if (!isPlainRecord(raw)) {
    errors.push(makeDiagnostic("invalid-style", "error", ["colors"], "colors must be an object."));
    return base;
  }
  const merged: Record<string, string> = { ...base };
  for (const key of Object.keys(raw)) {
    if (!MICRO_COLOR_KEYS.includes(key as keyof MicroChartColors)) {
      errors.push(
        makeDiagnostic("invalid-style", "error", ["colors", key], `Unknown micro color "${key}".`),
      );
      continue;
    }
    const val = raw[key];
    if (val === undefined) continue;
    if (!isValidHexColor(val)) {
      errors.push(
        makeDiagnostic(
          "invalid-style",
          "error",
          ["colors", key],
          `Color "${key}" must be a #RGB or #RRGGBB hex string.`,
        ),
      );
    } else {
      merged[key] = val;
    }
  }
  return Object.freeze(merged as unknown as MicroChartColors);
}

function validateNonNegNumber(
  raw: unknown,
  fallback: number,
  field: string,
  errors: BrowserDiagnostic[],
): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        [field],
        `${field} must be a non-negative finite number.`,
      ),
    );
    return fallback;
  }
  return raw;
}

function validateUnitNumber(
  raw: unknown,
  fallback: number,
  field: string,
  errors: BrowserDiagnostic[],
): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 1) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        [field],
        `${field} must be a finite number in [0, 1].`,
      ),
    );
    return fallback;
  }
  return raw;
}

function validateZoomExtent(
  raw: unknown,
  fallback: readonly [number, number],
  errors: BrowserDiagnostic[],
): readonly [number, number] {
  if (raw === undefined) return fallback;
  if (
    !Array.isArray(raw) ||
    raw.length !== 2 ||
    typeof raw[0] !== "number" ||
    typeof raw[1] !== "number" ||
    !Number.isFinite(raw[0]) ||
    !Number.isFinite(raw[1]) ||
    raw[0] < 1 ||
    raw[1] < raw[0]
  ) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["zoomExtent"],
        "zoomExtent must be a [minScale, maxScale] pair with 1 <= minScale <= maxScale.",
      ),
    );
    return fallback;
  }
  return Object.freeze([raw[0], raw[1]] as const);
}

function validateInitialOptions(options: unknown): BrowserResult<NormalizedMicroConfig> {
  if (!isPlainRecord(options)) {
    return failResult([
      makeDiagnostic("invalid-option", "error", ["options"], "Chart options must be an object."),
    ]);
  }
  const misplaced = misplacedCreation("micro", options);
  if (misplaced) return failResult([misplaced]);
  const errors: BrowserDiagnostic[] = [];

  let label = "";
  if (typeof options.label !== "string" || options.label.trim().length === 0) {
    errors.push(
      makeDiagnostic("invalid-option", "error", ["label"], "label must be a non-empty string."),
    );
  } else {
    label = options.label.trim();
  }

  const queryRegion = validateRegionField(options.queryRegion, ["queryRegion"], errors);

  let subjectRegion: Region | null = null;
  if (options.subjectRegion !== undefined && options.subjectRegion !== null) {
    subjectRegion = validateRegionField(options.subjectRegion, ["subjectRegion"], errors);
  }

  let regionMode: RegionMode = "contained";
  if (options.regionMode !== undefined) {
    if (options.regionMode !== "contained" && options.regionMode !== "overlap") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["regionMode"],
          'regionMode must be "contained" or "overlap".',
        ),
      );
    } else {
      regionMode = options.regionMode;
    }
  }

  let pairIds: readonly string[] | null = null;
  if (options.pairIds !== undefined && options.pairIds !== null) {
    if (
      !Array.isArray(options.pairIds) ||
      !options.pairIds.every((id) => typeof id === "string" && id.length > 0)
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["pairIds"],
          "pairIds must be an array of non-empty strings or null.",
        ),
      );
    } else {
      pairIds = Object.freeze([...options.pairIds]);
    }
  }

  let oneBestHit: OneBestHitRequest | null = null;
  if (options.oneBestHit !== undefined && options.oneBestHit !== null) {
    if (!isPlainRecord(options.oneBestHit)) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["oneBestHit"],
          "oneBestHit must be an object or null.",
        ),
      );
    } else {
      oneBestHit = structuredClone(options.oneBestHit) as unknown as OneBestHitRequest;
    }
  }

  let scaleMode: MicroScaleMode = "independent";
  if (options.scaleMode !== undefined) {
    if (options.scaleMode !== "independent" && options.scaleMode !== "shared") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["scaleMode"],
          'scaleMode must be "independent" or "shared".',
        ),
      );
    } else {
      scaleMode = options.scaleMode;
    }
  }

  let glyph: MicroGlyphKind = "arrow";
  if (options.glyph !== undefined) {
    if (options.glyph !== "arrow" && options.glyph !== "rect") {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["glyph"], 'glyph must be "arrow" or "rect".'),
      );
    } else {
      glyph = options.glyph;
    }
  }

  let height = DEFAULT_MICRO_HEIGHT;
  if (options.height !== undefined) {
    if (
      typeof options.height !== "number" ||
      !Number.isFinite(options.height) ||
      options.height < 0
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["height"],
          "height must be a non-negative finite number.",
        ),
      );
    } else {
      height = options.height;
    }
  }

  let width: number | null = null;
  if (options.width !== undefined) {
    if (typeof options.width !== "number" || !Number.isFinite(options.width) || options.width < 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["width"],
          "width must be a non-negative finite number.",
        ),
      );
    } else {
      width = options.width;
    }
  }

  let autoSize = true;
  if (options.autoSize !== undefined) {
    if (typeof options.autoSize !== "boolean") {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["autoSize"], "autoSize must be a boolean."),
      );
    } else {
      autoSize = options.autoSize;
    }
  }

  let showControls = DEFAULT_SHOW_CONTROLS;
  if (options.showControls !== undefined) {
    if (typeof options.showControls !== "boolean") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["showControls"],
          "showControls must be a boolean.",
        ),
      );
    } else {
      showControls = options.showControls;
    }
  }

  let showSummary = DEFAULT_SHOW_SUMMARY;
  if (options.showSummary !== undefined) {
    if (typeof options.showSummary !== "boolean") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["showSummary"],
          "showSummary must be a boolean.",
        ),
      );
    } else {
      showSummary = options.showSummary;
    }
  }

  let backend: BackendPreference = "auto";
  if (options.backend !== undefined) {
    if (options.backend !== "auto" && options.backend !== "canvas") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["backend"],
          'backend must be "auto" or "canvas".',
        ),
      );
    } else {
      backend = options.backend;
    }
  }

  const domainPaddingFraction = validateUnitNumber(
    options.domainPaddingFraction,
    DEFAULT_MICRO_DOMAIN_PADDING_FRACTION,
    "domainPaddingFraction",
    errors,
  );
  const minArrowWidth = validateNonNegNumber(
    options.minArrowWidth,
    DEFAULT_MICRO_MIN_ARROW_WIDTH,
    "minArrowWidth",
    errors,
  );
  const horizontalPadding = validateNonNegNumber(
    options.horizontalPadding,
    DEFAULT_MICRO_HORIZONTAL_PADDING,
    "horizontalPadding",
    errors,
  );
  const topPadding = validateNonNegNumber(
    options.topPadding,
    DEFAULT_MICRO_TOP_PADDING,
    "topPadding",
    errors,
  );
  const bottomPadding = validateNonNegNumber(
    options.bottomPadding,
    DEFAULT_MICRO_BOTTOM_PADDING,
    "bottomPadding",
    errors,
  );
  const trackHeight = validateNonNegNumber(
    options.trackHeight,
    DEFAULT_MICRO_TRACK_HEIGHT,
    "trackHeight",
    errors,
  );

  let tickTargetCount = DEFAULT_MICRO_TICK_TARGET_COUNT;
  if (options.tickTargetCount !== undefined) {
    if (
      typeof options.tickTargetCount !== "number" ||
      !Number.isSafeInteger(options.tickTargetCount) ||
      options.tickTargetCount < 0
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["tickTargetCount"],
          "tickTargetCount must be a non-negative safe integer.",
        ),
      );
    } else {
      tickTargetCount = options.tickTargetCount;
    }
  }

  const opacity = validateUnitNumber(options.opacity, DEFAULT_MICRO_OPACITY, "opacity", errors);
  const hitTolerance = validateNonNegNumber(
    options.hitTolerance,
    DEFAULT_HIT_TOLERANCE,
    "hitTolerance",
    errors,
  );
  const subpixelOutlineWidth = validateNonNegNumber(
    options.subpixelOutlineWidth,
    DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
    "subpixelOutlineWidth",
    errors,
  );
  const zoomExtent = validateZoomExtent(options.zoomExtent, DEFAULT_ZOOM_EXTENT, errors);
  const colors = validateMicroColors(options.colors, DEFAULT_MICRO_CHART_COLORS, errors);
  const sequenceLabels = validateSequenceLabels(options.sequenceLabels, errors);

  if (errors.length > 0 || !queryRegion) {
    return failResult(errors);
  }

  return okResult({
    label,
    queryRegion,
    subjectRegion,
    regionMode,
    pairIds,
    oneBestHit,
    scaleMode,
    domainPaddingFraction,
    glyph,
    minArrowWidth,
    height,
    width,
    autoSize,
    showControls,
    showSummary,
    horizontalPadding,
    topPadding,
    bottomPadding,
    trackHeight,
    tickTargetCount,
    zoomExtent,
    backend,
    style: Object.freeze({ colors, opacity, hitTolerance, subpixelOutlineWidth }),
    sequenceLabels,
  });
}

function mergeUpdateOptions(
  current: NormalizedMicroConfig,
  raw: unknown,
): BrowserResult<NormalizedMicroConfig> {
  if (raw === undefined) return okResult(current);
  if (!isPlainRecord(raw)) {
    return failResult([
      makeDiagnostic("invalid-option", "error", ["options"], "update options must be an object."),
    ]);
  }
  const errors: BrowserDiagnostic[] = [];

  let label = current.label;
  if (raw.label !== undefined) {
    if (typeof raw.label !== "string" || raw.label.trim().length === 0) {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["label"], "label must be a non-empty string."),
      );
    } else {
      label = raw.label.trim();
    }
  }

  let queryRegion = current.queryRegion;
  if (raw.queryRegion !== undefined) {
    const parsed = validateRegionField(raw.queryRegion, ["queryRegion"], errors);
    if (parsed) queryRegion = parsed;
  }

  let subjectRegion = current.subjectRegion;
  if (raw.subjectRegion !== undefined) {
    subjectRegion =
      raw.subjectRegion === null
        ? null
        : validateRegionField(raw.subjectRegion, ["subjectRegion"], errors);
  }

  let regionMode = current.regionMode;
  if (raw.regionMode !== undefined) {
    if (raw.regionMode !== "contained" && raw.regionMode !== "overlap") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["regionMode"],
          'regionMode must be "contained" or "overlap".',
        ),
      );
    } else {
      regionMode = raw.regionMode;
    }
  }

  let pairIds = current.pairIds;
  if (raw.pairIds !== undefined) {
    if (raw.pairIds === null) {
      pairIds = null;
    } else if (
      !Array.isArray(raw.pairIds) ||
      !raw.pairIds.every((id) => typeof id === "string" && id.length > 0)
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["pairIds"],
          "pairIds must be an array of non-empty strings or null.",
        ),
      );
    } else {
      pairIds = Object.freeze([...raw.pairIds]);
    }
  }

  let oneBestHit = current.oneBestHit;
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
      oneBestHit = structuredClone(raw.oneBestHit) as unknown as OneBestHitRequest;
    }
  }

  let scaleMode = current.scaleMode;
  if (raw.scaleMode !== undefined) {
    if (raw.scaleMode !== "independent" && raw.scaleMode !== "shared") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["scaleMode"],
          'scaleMode must be "independent" or "shared".',
        ),
      );
    } else {
      scaleMode = raw.scaleMode;
    }
  }

  let glyph = current.glyph;
  if (raw.glyph !== undefined) {
    if (raw.glyph !== "arrow" && raw.glyph !== "rect") {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["glyph"], 'glyph must be "arrow" or "rect".'),
      );
    } else {
      glyph = raw.glyph;
    }
  }

  const height = validateNonNegNumber(raw.height, current.height, "height", errors);
  let width = current.width;
  if (raw.width !== undefined) {
    if (raw.width === null) {
      width = null;
    } else if (typeof raw.width !== "number" || !Number.isFinite(raw.width) || raw.width < 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["width"],
          "width must be a non-negative finite number or null.",
        ),
      );
    } else {
      width = raw.width;
    }
  }

  let autoSize = current.autoSize;
  if (raw.autoSize !== undefined) {
    if (typeof raw.autoSize !== "boolean") {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["autoSize"], "autoSize must be a boolean."),
      );
    } else {
      autoSize = raw.autoSize;
    }
  }

  let showControls = current.showControls;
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

  let showSummary = current.showSummary;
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

  const domainPaddingFraction = validateUnitNumber(
    raw.domainPaddingFraction,
    current.domainPaddingFraction,
    "domainPaddingFraction",
    errors,
  );
  const minArrowWidth = validateNonNegNumber(
    raw.minArrowWidth,
    current.minArrowWidth,
    "minArrowWidth",
    errors,
  );
  const horizontalPadding = validateNonNegNumber(
    raw.horizontalPadding,
    current.horizontalPadding,
    "horizontalPadding",
    errors,
  );
  const topPadding = validateNonNegNumber(raw.topPadding, current.topPadding, "topPadding", errors);
  const bottomPadding = validateNonNegNumber(
    raw.bottomPadding,
    current.bottomPadding,
    "bottomPadding",
    errors,
  );
  const trackHeight = validateNonNegNumber(
    raw.trackHeight,
    current.trackHeight,
    "trackHeight",
    errors,
  );

  let tickTargetCount = current.tickTargetCount;
  if (raw.tickTargetCount !== undefined) {
    if (
      typeof raw.tickTargetCount !== "number" ||
      !Number.isSafeInteger(raw.tickTargetCount) ||
      raw.tickTargetCount < 0
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["tickTargetCount"],
          "tickTargetCount must be a non-negative safe integer.",
        ),
      );
    } else {
      tickTargetCount = raw.tickTargetCount;
    }
  }

  const opacity = validateUnitNumber(raw.opacity, current.style.opacity, "opacity", errors);
  const hitTolerance = validateNonNegNumber(
    raw.hitTolerance,
    current.style.hitTolerance,
    "hitTolerance",
    errors,
  );
  const subpixelOutlineWidth = validateNonNegNumber(
    raw.subpixelOutlineWidth,
    current.style.subpixelOutlineWidth,
    "subpixelOutlineWidth",
    errors,
  );
  const zoomExtent = validateZoomExtent(raw.zoomExtent, current.zoomExtent, errors);
  const colors = validateMicroColors(raw.colors, current.style.colors, errors);
  const sequenceLabels =
    raw.sequenceLabels !== undefined
      ? validateSequenceLabels(raw.sequenceLabels, errors)
      : current.sequenceLabels;

  if (errors.length > 0) return failResult(errors);

  return okResult({
    ...current,
    label,
    queryRegion,
    subjectRegion,
    regionMode,
    pairIds,
    oneBestHit,
    scaleMode,
    domainPaddingFraction,
    glyph,
    minArrowWidth,
    height,
    width,
    autoSize,
    showControls,
    showSummary,
    horizontalPadding,
    topPadding,
    bottomPadding,
    trackHeight,
    tickTargetCount,
    zoomExtent,
    style: Object.freeze({ colors, opacity, hitTolerance, subpixelOutlineWidth }),
    sequenceLabels,
  });
}

function buildCoreLayoutOptions(
  config: NormalizedMicroConfig,
  surface: SurfaceMetrics,
): MicroLayoutOptions {
  return {
    width: surface.width,
    height: surface.height,
    queryRegion: config.queryRegion,
    subjectRegion: config.subjectRegion,
    regionMode: config.regionMode,
    pairIds: config.pairIds ? [...config.pairIds] : null,
    oneBestHit: config.oneBestHit,
    scaleMode: config.scaleMode,
    domainPaddingFraction: config.domainPaddingFraction,
    glyph: config.glyph,
    minArrowWidth: config.minArrowWidth,
    horizontalPadding: config.horizontalPadding,
    topPadding: config.topPadding,
    bottomPadding: config.bottomPadding,
    trackHeight: config.trackHeight,
    tickTargetCount: config.tickTargetCount,
    opacity: config.style.opacity,
    hitTolerance: config.style.hitTolerance,
  };
}

function centerWindowAroundFeature(
  feature: ReadonlyFeature,
  desiredSpan: number,
  seqLength: number | null,
): Region {
  const featSpan = feature.end - feature.start;
  const span = Math.max(featSpan, Math.max(1, Math.round(desiredSpan)));
  const mid = Math.floor((feature.start + feature.end) / 2);
  let start = Math.max(0, mid - Math.floor(span / 2));
  let end = start + span;
  if (seqLength !== null && seqLength > 0) {
    if (end > seqLength) {
      end = seqLength;
      start = Math.max(0, end - span);
    }
  }
  if (start > feature.start) start = feature.start;
  if (end < feature.end) end = feature.end;
  if (start >= end) end = start + 1;
  return cloneRegion({
    sequence: feature.sequence,
    start,
    end,
  });
}

export interface MicroEngine {
  readonly validatedHost: ValidatedHostContainer;
  readonly instanceId: string;
  readonly requestedBackend: BackendPreference;
  getLabel(): string;
  isInNotification(): boolean;
  asBackendStatePort(): BackendStatePort<MicroGeometry, MicroRenderFrameState>;
  boot(
    viewport: MicroViewport,
    backend: RenderBackendPort<MicroGeometry>,
  ): Promise<BrowserResult<MicroChart>>;
  handlePointerHover(cssX: number, cssY: number): void;
  handlePointerLeave(): void;
  handleCanvasClick(cssX: number, cssY: number): void;
  handleWheelZoom(deltaY: number, cssX: number): void;
  handleDragPan(deltaCssX: number): void;
  handleDomSelectValue(encodedValue: string): void;
  clearSelectionFromDom(reason: "keyboard" | "pointer"): void;
  handleZoomStep(factor: number): void;
  handleZoomReset(): void;
  handleViewportResize(reason: "resize-observer" | "dpr-change"): void;
}

export function createMicroEngine(
  hostValidation: HostContainerValidation,
  options: MicroChartOptions,
): BrowserResult<MicroEngine> {
  if (!hostValidation.ok) return failResult(hostValidation.diagnostics);
  const validatedHost = hostValidation.host;

  const optRes = validateInitialOptions(options);
  if (!optRes.ok) return optRes;
  let config = optRes.value;

  const dataRes = normalizeDataset(options.dataset);
  if (!dataRes.ok) return dataRes;
  let prepared = dataRes.value;

  const initialSurface = validatedHost.measureSurface(config.width, config.height);
  const initialGeomRes = layoutMicro(prepared, buildCoreLayoutOptions(config, initialSurface));
  if (!initialGeomRes.ok) {
    return failResult(initialGeomRes.diagnostics.map(fromCoreDiagnostic));
  }

  let geometry: MicroGeometry = initialGeomRes.value;
  let surface: SurfaceMetrics = initialSurface;
  let latestDiagnostics: readonly BrowserDiagnostic[] = [
    ...dataRes.diagnostics,
    ...initialGeomRes.diagnostics.map(fromCoreDiagnostic),
  ];

  const instanceId = `synvista-micro-${nextMicroInstanceCounter++}`;
  const revisionRegistry = new Map<string, string>();
  revisionRegistry.set(`${prepared.datasetId}\0${prepared.revision}`, prepared.fingerprint);

  type BackendPhase = "initializing" | "ready" | "recovering" | "render-error" | "disposed";
  let backendPhase: BackendPhase = "initializing";
  let activeBackend: ActiveBackend = null;
  let generation = 1;
  let updateSeq = 0;
  let activeCandidateHandle: CandidateResourceHandle | null = null;

  let selection: MicroSelectionReference | null = null;
  let focusedFeature: FeatureRef | null = null;
  let hoveredFeature: FeatureRef | null = null;
  let hoveredPairId: string | null = null;

  const initFrame = microPlotFrame(geometry);
  let zoom: MicroZoomState = clampMicroZoom(
    config.zoomExtent[0],
    0,
    config.zoomExtent[0],
    config.zoomExtent[1],
    initFrame.plotWidth,
  );

  let viewport!: MicroViewport;
  let backend!: RenderBackendPort<MicroGeometry>;

  const listeners: {
    [K in keyof MicroChartEventMap]: Set<(payload: MicroChartEventMap[K]) => void>;
  } = {
    selectionchange: new Set(),
    focuschange: new Set(),
    zoomchange: new Set(),
    statuschange: new Set(),
    diagnostic: new Set(),
  };
  let notificationDepth = 0;

  function isDisposed(): boolean {
    return backendPhase === "disposed";
  }

  function deriveLifecycleState(): ChartLifecycleState {
    if (backendPhase === "disposed") return "disposed";
    if (backendPhase === "initializing") return "initializing";
    if (backendPhase === "recovering") return "recovering";
    if (backendPhase === "render-error") return "render-error";
    if (geometry.status === "suspended" || isZeroSizeSurface(surface)) return "suspended";
    return "ready";
  }

  function buildStatus(): MicroChartStatus {
    const disposed = backendPhase === "disposed";
    return Object.freeze({
      instanceId,
      label: config.label,
      state: deriveLifecycleState(),
      requestedBackend: config.backend,
      activeBackend: disposed ? null : activeBackend,
      datasetId: disposed ? null : prepared.datasetId,
      revision: disposed ? null : prepared.revision,
      generation,
      width: surface.width,
      height: surface.height,
      dpr: surface.dpr,
      scaleMode: config.scaleMode,
      glyph: config.glyph,
      queryRegion: disposed ? null : geometry.queryRegion,
      subjectRegion: disposed ? null : geometry.subjectRegion,
      subjectRegionDerived: geometry.subjectRegionDerived,
      queryFeatureCount: geometry.queryFeatures.length,
      subjectFeatureCount: geometry.subjectFeatures.length,
      ribbonCount: geometry.ribbons.length,
      zoom,
      emptyLabel: geometry.status === "ready" ? geometry.emptyLabel : null,
      diagnostics: Object.freeze([...latestDiagnostics]),
    });
  }

  function buildFrameState(): MicroRenderFrameState {
    return {
      hoveredFeature,
      selectedFeature: selection?.kind === "feature" ? selection.feature : null,
      focusedFeature,
      hoveredPairId,
      selectedPairId: selection?.kind === "pair" ? selection.pairId : null,
      zoom,
      style: config.style,
      generation,
    };
  }

  function emit<K extends keyof MicroChartEventMap>(
    event: K,
    payload: MicroChartEventMap[K],
  ): void {
    if (isDisposed()) return;
    const set = listeners[event];
    if (set.size === 0) return;
    const snapshot = [...set];
    notificationDepth++;
    try {
      for (const fn of snapshot) {
        if (isDisposed()) break;
        try {
          fn(payload);
        } catch (err) {
          if (event !== "diagnostic") {
            const diag = makeDiagnostic(
              "listener-error",
              "warning",
              ["event", event],
              `Event listener for "${event}" threw: ${err instanceof Error ? err.message : String(err)}`,
            );
            emit("diagnostic", diag);
          }
        }
      }
    } finally {
      notificationDepth--;
    }
  }

  function syncDom(): void {
    if (!viewport || backendPhase === "disposed") return;
    const state = deriveLifecycleState();
    viewport.setLabel(config.label);
    viewport.setSurface(surface);
    viewport.setOverlayVisible(state === "ready");
    const mergedLabels = resolveChartSequenceLabels(prepared, config.sequenceLabels);
    if (state === "ready") {
      viewport.syncOverlays(geometry, zoom, config.style, mergedLabels);
      viewport.setErrorText(null);
    } else {
      viewport.hideTooltip();
    }
    viewport.syncControls(geometry, selection, zoom, config.showControls, config.showSummary);
    viewport.setStatusText(
      `${config.label}: ${state} (${geometry.queryFeatures.length} query features, ${geometry.ribbons.length} anchor pairs, zoom ${zoom.scale.toFixed(1)}x)`,
    );
  }

  function requestRender(): void {
    if (backendPhase === "disposed" || !backend) return;
    syncDom();
    if (deriveLifecycleState() === "ready") {
      void backend.render(generation);
    }
  }

  function guardMutation<T>(): BrowserResult<T> | null {
    if (backendPhase === "disposed") {
      return failResult([
        makeDiagnostic("disposed-instance", "error", [], "MicroChart instance has been disposed."),
      ]);
    }
    if (notificationDepth > 0) {
      return failResult([
        makeDiagnostic(
          "reentrant-mutation",
          "error",
          [],
          "Cannot mutate MicroChart re-entrantly inside an event listener.",
        ),
      ]);
    }
    return null;
  }

  function applySelection(
    next: MicroSelectionReference | null,
    reason: MicroSelectionReason,
  ): void {
    const prevKey =
      selection === null
        ? ""
        : selection.kind === "pair"
          ? `p:${selection.pairId}:${selection.revision}`
          : `f:${selection.feature.annotationSetId}:${selection.feature.featureId}:${selection.revision}`;
    const nextKey =
      next === null
        ? ""
        : next.kind === "pair"
          ? `p:${next.pairId}:${next.revision}`
          : `f:${next.feature.annotationSetId}:${next.feature.featureId}:${next.revision}`;
    selection = next;
    requestRender();
    if (prevKey !== nextKey) {
      emit(
        "selectionchange",
        Object.freeze({
          datasetId: prepared.datasetId,
          revision: prepared.revision,
          selection,
          reason,
        }) as MicroSelectionChangeEvent,
      );
    }
  }

  function applyZoom(next: MicroZoomState, reason: MicroZoomReason): void {
    const changed =
      Math.abs(next.scale - zoom.scale) > 1e-9 ||
      Math.abs(next.translateX - zoom.translateX) > 1e-9 ||
      next.minScale !== zoom.minScale ||
      next.maxScale !== zoom.maxScale;
    zoom = next;
    if (changed) {
      requestRender();
      emit(
        "zoomchange",
        Object.freeze({
          datasetId: prepared.datasetId,
          revision: prepared.revision,
          ...zoom,
          reason,
        }) as MicroZoomChangeEvent,
      );
    }
  }

  function detectFeatureSide(feature: ReadonlyFeature): "query" | "subject" | null {
    const summary = summarizeDataset(prepared);
    const inQuerySeq = summary.query.some(
      (s) =>
        s.sequence.assemblyId === feature.sequence.assemblyId &&
        s.sequence.sequenceId === feature.sequence.sequenceId,
    );
    const inSubjectSeq = summary.subject.some(
      (s) =>
        s.sequence.assemblyId === feature.sequence.assemblyId &&
        s.sequence.sequenceId === feature.sequence.sequenceId,
    );

    if (inQuerySeq) {
      const probe = layoutMicro(prepared, {
        width: 400,
        height: 200,
        queryRegion: { sequence: feature.sequence, start: feature.start, end: feature.end },
        regionMode: "contained",
      });
      if (
        probe.ok &&
        probe.value.queryFeatures.some(
          (f) => f.annotationSetId === feature.annotationSetId && f.featureId === feature.id,
        )
      ) {
        return "query";
      }
    }
    if (inSubjectSeq) {
      const sel = selectRegions(prepared, {
        query: config.queryRegion,
        subject: { sequence: feature.sequence, start: feature.start, end: feature.end },
        queryMode: "contained",
        subjectMode: "contained",
      });
      if (
        sel.ok &&
        sel.value.subjectFeatures.some(
          (f) => f.annotationSetId === feature.annotationSetId && f.id === feature.id,
        )
      ) {
        return "subject";
      }
    }
    return null;
  }

  function findMatchedQueryFeatureForSubject(
    subjectFeature: ReadonlyFeature,
  ): ReadonlyFeature | null {
    const summary = summarizeDataset(prepared);
    for (const qRow of summary.query) {
      if (!qRow.displayDomain) continue;
      const sel = selectRegions(prepared, {
        query: {
          sequence: qRow.sequence,
          start: qRow.displayDomain.start,
          end: qRow.displayDomain.end,
        },
        subject: {
          sequence: subjectFeature.sequence,
          start: subjectFeature.start,
          end: subjectFeature.end,
        },
        queryMode: "contained",
        subjectMode: "contained",
      });
      if (sel.ok && sel.value.pairs.length > 0) {
        const pair = sel.value.pairs.find(
          (p) =>
            p.subject.annotationSetId === subjectFeature.annotationSetId &&
            p.subject.featureId === subjectFeature.id,
        );
        if (pair) {
          const qFeat = lookupFeature(prepared, pair.query);
          if (qFeat.ok) return qFeat.value;
        }
      }
    }
    return null;
  }

  function lookupSeqLength(side: "query" | "subject", seq: Region["sequence"]): number | null {
    const summary = summarizeDataset(prepared);
    const row = summary[side].find(
      (s) => s.sequence.assemblyId === seq.assemblyId && s.sequence.sequenceId === seq.sequenceId,
    );
    return row?.length ?? null;
  }

  function findFeatureGlyph(ref: FeatureRef): MicroFeatureGlyph | undefined {
    for (const f of geometry.queryFeatures) {
      if (f.annotationSetId === ref.annotationSetId && f.featureId === ref.featureId) return f;
    }
    for (const f of geometry.subjectFeatures) {
      if (f.annotationSetId === ref.annotationSetId && f.featureId === ref.featureId) return f;
    }
    return undefined;
  }

  function findRibbon(pairId: string): MicroRibbon | undefined {
    return geometry.ribbons.find((r) => r.pairId === pairId);
  }

  function buildPublicChart(): MicroChart {
    return Object.freeze({
      instanceId,

      async update(input: MicroChartUpdateInput): Promise<BrowserResult<MicroChartStatus>> {
        const guard = guardMutation<MicroChartStatus>();
        if (guard) return guard;
        if (!isPlainRecord(input)) {
          return failResult([
            makeDiagnostic("invalid-option", "error", ["input"], "update input must be an object."),
          ]);
        }

        const misplaced = misplacedUpdate("micro", input);
        if (misplaced) return failResult([misplaced]);
        const nextDatasetRes =
          input.dataset !== undefined ? normalizeDataset(input.dataset) : okResult(prepared);
        if (!nextDatasetRes.ok) return nextDatasetRes;
        const candPrepared = nextDatasetRes.value;

        const revKey = `${candPrepared.datasetId}\0${candPrepared.revision}`;
        const existingFp = revisionRegistry.get(revKey);
        if (existingFp !== undefined && existingFp !== candPrepared.fingerprint) {
          return failResult([revisionConflict(candPrepared)]);
        }

        const nextConfigRes = mergeUpdateOptions(config, input.options);
        if (!nextConfigRes.ok) return nextConfigRes;
        const candConfig = nextConfigRes.value;

        const candSurface = viewport.measureSurface(candConfig.width, candConfig.height);
        const candGeomRes = layoutMicro(
          candPrepared,
          buildCoreLayoutOptions(candConfig, candSurface),
        );
        if (!candGeomRes.ok) {
          return failResult(candGeomRes.diagnostics.map(fromCoreDiagnostic));
        }
        const candGeom = candGeomRes.value;

        const mySeq = ++updateSeq;
        let handle: CandidateResourceHandle | null = null;
        try {
          handle = await backend.prepareCandidate({
            updateSeq: mySeq,
            datasetId: candPrepared.datasetId,
            revision: candPrepared.revision,
            geometry: candGeom,
          });
        } catch (err) {
          if (backendPhase === "disposed") {
            return failResult([
              makeDiagnostic(
                "disposed-instance",
                "error",
                [],
                "MicroChart disposed during update.",
              ),
            ]);
          }
          if (mySeq !== updateSeq) {
            return failResult([
              makeDiagnostic(
                "superseded-update",
                "warning",
                [],
                "Update was superseded by a newer update.",
              ),
            ]);
          }
          return failResult([
            makeDiagnostic(
              "candidate-prepare-failed",
              "error",
              [],
              `Renderer candidate preparation failed: ${err instanceof Error ? err.message : String(err)}`,
            ),
          ]);
        }

        if (backendPhase === "disposed") {
          handle?.release();
          return failResult([
            makeDiagnostic("disposed-instance", "error", [], "MicroChart disposed during update."),
          ]);
        }
        if (mySeq !== updateSeq) {
          handle?.release();
          return failResult([
            makeDiagnostic(
              "superseded-update",
              "warning",
              [],
              "Update was superseded by a newer update.",
            ),
          ]);
        }

        const commitSurface = viewport.measureSurface(candConfig.width, candConfig.height);
        let commitGeomRes = candGeomRes;
        if (
          commitSurface.width !== candSurface.width ||
          commitSurface.height !== candSurface.height
        ) {
          const reLayout = layoutMicro(
            candPrepared,
            buildCoreLayoutOptions(candConfig, commitSurface),
          );
          if (!reLayout.ok) {
            handle?.release();
            return failResult(reLayout.diagnostics.map(fromCoreDiagnostic));
          }
          commitGeomRes = reLayout;
        }
        const commitGeom = commitGeomRes.value;
        if (commitGeom.status !== "ready") {
          handle?.release();
          handle = null;
        }

        const prevDatasetId = prepared.datasetId;
        const prevRevision = prepared.revision;
        const surfaceChanged = !sameSurfaceMetrics(surface, commitSurface);

        activeCandidateHandle?.release();
        activeCandidateHandle = handle;

        prepared = candPrepared;
        revisionRegistry.set(revKey, candPrepared.fingerprint);
        config = candConfig;
        surface = commitSurface;
        geometry = commitGeom;
        latestDiagnostics = [
          ...nextDatasetRes.diagnostics,
          ...commitGeomRes.diagnostics.map(fromCoreDiagnostic),
        ];
        hoveredFeature = null;
        hoveredPairId = null;

        const frame = microPlotFrame(geometry);
        zoom = clampMicroZoom(
          zoom.scale,
          zoom.translateX,
          config.zoomExtent[0],
          config.zoomExtent[1],
          frame.plotWidth,
        );

        // Reconcile selection against updated geometry
        let nextSel: MicroSelectionReference | null = selection;
        let selReason: MicroSelectionReason | null = null;
        if (selection !== null) {
          if (prepared.datasetId !== prevDatasetId) {
            nextSel = null;
            selReason = "dataset-replaced";
          } else if (selection.kind === "pair") {
            if (!findRibbon(selection.pairId)) {
              nextSel = null;
              selReason = "pair-removed";
            } else if (prepared.revision !== prevRevision) {
              nextSel = { ...selection, revision: prepared.revision };
              selReason = "revision-refresh";
            }
          } else {
            const glyph = findFeatureGlyph(selection.feature);
            if (!glyph) {
              nextSel = null;
              selReason = "feature-removed";
            } else if (prepared.revision !== prevRevision) {
              nextSel = { ...selection, revision: prepared.revision };
              selReason = "revision-refresh";
            }
          }
        }
        selection = nextSel;

        if (
          focusedFeature !== null &&
          (prepared.datasetId !== prevDatasetId || !findFeatureGlyph(focusedFeature))
        ) {
          focusedFeature = null;
        }

        const myGen = ++generation;
        viewport.reconcileObservers(config.autoSize, surface.dpr);
        syncDom();

        if (selReason !== null) {
          emit(
            "selectionchange",
            Object.freeze({
              datasetId: prepared.datasetId,
              revision: prepared.revision,
              selection,
              reason: selReason,
            }),
          );
        }
        if (!isDisposed()) {
          const committedStatus = buildStatus();
          emit("statuschange", Object.freeze({ status: committedStatus, reason: "update" }));
        }
        for (const diag of latestDiagnostics) {
          if (isDisposed()) break;
          emit("diagnostic", diag);
        }

        if (isDisposed()) {
          return failResult([
            makeDiagnostic("disposed-instance", "error", [], "MicroChart disposed during update."),
          ]);
        }

        if (surfaceChanged) {
          backend.resize(surface);
        }
        if (deriveLifecycleState() === "ready") {
          await backend.render(myGen);
        }

        if (isDisposed()) {
          return failResult([
            makeDiagnostic("disposed-instance", "error", [], "MicroChart disposed during update."),
          ]);
        }

        return okResult(buildStatus(), latestDiagnostics);
      },

      selectFeature(featureRef: FeatureRef): BrowserResult<ReadonlyFeature> {
        const guard = guardMutation<ReadonlyFeature>();
        if (guard) return guard;
        const looked = lookupFeature(prepared, featureRef);
        if (!looked.ok) {
          return failResult(looked.diagnostics.map(fromCoreDiagnostic));
        }
        const glyph = findFeatureGlyph(featureRef);
        if (!glyph) {
          return failResult([
            makeDiagnostic(
              "unresolved-reference",
              "error",
              ["featureRef"],
              `Feature "${featureRef.featureId}" is not in the current microsynteny window.`,
            ),
          ]);
        }
        applySelection(
          Object.freeze({
            kind: "feature",
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            side: glyph.side,
            feature: Object.freeze({
              annotationSetId: glyph.annotationSetId,
              featureId: glyph.featureId,
            }),
          }),
          "api",
        );
        return okResult(looked.value);
      },

      selectPair(pairId: string): BrowserResult<MicroPairSelection> {
        const guard = guardMutation<MicroPairSelection>();
        if (guard) return guard;
        if (typeof pairId !== "string" || pairId.length === 0) {
          return failResult([
            makeDiagnostic(
              "invalid-option",
              "error",
              ["pairId"],
              "pairId must be a non-empty string.",
            ),
          ]);
        }
        const ribbon = findRibbon(pairId);
        if (!ribbon) {
          return failResult([
            makeDiagnostic(
              "unresolved-reference",
              "error",
              ["pairId"],
              `Anchor pair "${pairId}" is not visible in the current microsynteny window.`,
            ),
          ]);
        }
        const qFeat = lookupFeature(prepared, ribbon.queryFeature);
        const sFeat = lookupFeature(prepared, ribbon.subjectFeature);
        if (!qFeat.ok || !sFeat.ok) {
          return failResult([
            makeDiagnostic(
              "unresolved-reference",
              "error",
              ["pairId"],
              "Pair endpoint feature missing.",
            ),
          ]);
        }
        applySelection(
          Object.freeze({
            kind: "pair",
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            pairId: ribbon.pairId,
          }),
          "api",
        );
        return okResult(
          Object.freeze({
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            pairId: ribbon.pairId,
            queryFeature: qFeat.value,
            subjectFeature: sFeat.value,
            orientation: ribbon.orientation,
          }),
        );
      },

      clearSelection(): BrowserResult<null> {
        const guard = guardMutation<null>();
        if (guard) return guard;
        applySelection(null, "api");
        return okResult(null);
      },

      getSelection(): MicroSelectionReference | null {
        return backendPhase === "disposed" ? null : selection;
      },

      centerOnFeature(
        featureRef: FeatureRef,
        centerOpts?: MicroCenterOnFeatureOptions,
      ): BrowserResult<MicroFocusResult> {
        const guard = guardMutation<MicroFocusResult>();
        if (guard) return guard;

        if (centerOpts !== undefined && !isPlainRecord(centerOpts)) {
          return failResult([
            makeDiagnostic(
              "invalid-option",
              "error",
              ["options"],
              "centerOnFeature options must be an object.",
            ),
          ]);
        }
        if (
          centerOpts?.windowSpan !== undefined &&
          (typeof centerOpts.windowSpan !== "number" ||
            !Number.isFinite(centerOpts.windowSpan) ||
            centerOpts.windowSpan <= 0)
        ) {
          return failResult([
            makeDiagnostic(
              "invalid-option",
              "error",
              ["options", "windowSpan"],
              "windowSpan must be a positive finite number.",
            ),
          ]);
        }

        const looked = lookupFeature(prepared, featureRef);
        if (!looked.ok) {
          return failResult(looked.diagnostics.map(fromCoreDiagnostic));
        }
        const feature = looked.value;
        const side = detectFeatureSide(feature);
        if (side === null) {
          return failResult([
            makeDiagnostic(
              "role-mismatch",
              "error",
              ["featureRef"],
              `Feature "${feature.id}" does not belong to query or subject comparison role.`,
            ),
          ]);
        }

        const currentQuerySpan = config.queryRegion.end - config.queryRegion.start;
        const targetSpan = centerOpts?.windowSpan ?? currentQuerySpan;

        let nextQueryRegion: Region = config.queryRegion;
        let nextSubjectRegion: Region | null = config.subjectRegion;

        if (side === "query") {
          const seqLen = lookupSeqLength("query", feature.sequence);
          nextQueryRegion = centerWindowAroundFeature(feature, targetSpan, seqLen);
          // Re-derive subject region if it was previously auto-derived
          if (config.subjectRegion === null) {
            nextSubjectRegion = null;
          }
        } else {
          const matchedQuery = findMatchedQueryFeatureForSubject(feature);
          if (matchedQuery) {
            const qSeqLen = lookupSeqLength("query", matchedQuery.sequence);
            nextQueryRegion = centerWindowAroundFeature(matchedQuery, targetSpan, qSeqLen);
            nextSubjectRegion = null;
          } else {
            const sSeqLen = lookupSeqLength("subject", feature.sequence);
            nextSubjectRegion = centerWindowAroundFeature(feature, targetSpan, sSeqLen);
          }
        }

        const candConfig: NormalizedMicroConfig = {
          ...config,
          queryRegion: nextQueryRegion,
          subjectRegion: nextSubjectRegion,
        };
        const nextGeomRes = layoutMicro(prepared, buildCoreLayoutOptions(candConfig, surface));
        if (!nextGeomRes.ok) {
          return failResult(nextGeomRes.diagnostics.map(fromCoreDiagnostic));
        }

        updateSeq++;
        config = candConfig;
        geometry = nextGeomRes.value;
        latestDiagnostics = nextGeomRes.diagnostics.map(fromCoreDiagnostic);
        hoveredFeature = null;
        hoveredPairId = null;

        const resolvedFeatureRef: FeatureRef = Object.freeze({
          annotationSetId: feature.annotationSetId,
          featureId: feature.id,
        });

        const highlight = centerOpts?.highlight ?? true;
        focusedFeature = highlight ? resolvedFeatureRef : null;

        let zoomChanged = false;
        const resetZoomFlag = centerOpts?.resetZoom ?? true;
        if (resetZoomFlag) {
          const frame = microPlotFrame(geometry);
          const nextZoom = clampMicroZoom(
            config.zoomExtent[0],
            0,
            config.zoomExtent[0],
            config.zoomExtent[1],
            frame.plotWidth,
          );
          zoomChanged =
            Math.abs(nextZoom.scale - zoom.scale) > 1e-9 ||
            Math.abs(nextZoom.translateX - zoom.translateX) > 1e-9;
          zoom = nextZoom;
        }

        generation++;

        const targetGlyph = findFeatureGlyph(resolvedFeatureRef);
        const shouldSelectTarget = centerOpts?.select === true && targetGlyph !== undefined;

        let selectionChangeReason: MicroSelectionReason | null = null;
        if (shouldSelectTarget) {
          const nextSel: MicroSelectionReference = Object.freeze({
            kind: "feature",
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            side: targetGlyph.side,
            feature: resolvedFeatureRef,
          });
          const prevKey =
            selection === null
              ? ""
              : selection.kind === "pair"
                ? `p:${selection.pairId}:${selection.revision}`
                : `f:${selection.feature.annotationSetId}:${selection.feature.featureId}:${selection.revision}`;
          const nextKey = `f:${nextSel.feature.annotationSetId}:${nextSel.feature.featureId}:${nextSel.revision}`;
          selection = nextSel;
          if (prevKey !== nextKey) {
            selectionChangeReason = "api";
          }
        } else if (selection !== null) {
          if (selection.kind === "pair") {
            if (!findRibbon(selection.pairId)) {
              selection = null;
              selectionChangeReason = "pair-removed";
            }
          } else if (!findFeatureGlyph(selection.feature)) {
            selection = null;
            selectionChangeReason = "feature-removed";
          }
        }

        requestRender();

        if (zoomChanged) {
          emit(
            "zoomchange",
            Object.freeze({
              datasetId: prepared.datasetId,
              revision: prepared.revision,
              ...zoom,
              reason: "center",
            }) as MicroZoomChangeEvent,
          );
        }

        if (selectionChangeReason !== null) {
          emit(
            "selectionchange",
            Object.freeze({
              datasetId: prepared.datasetId,
              revision: prepared.revision,
              selection,
              reason: selectionChangeReason,
            }) as MicroSelectionChangeEvent,
          );
        }

        if (centerOpts?.silent !== true) {
          emit(
            "focuschange",
            Object.freeze({
              datasetId: prepared.datasetId,
              revision: prepared.revision,
              feature: resolvedFeatureRef,
              side,
              queryRegion: geometry.queryRegion,
              subjectRegion: geometry.subjectRegion,
              reason: "center-on-feature",
            }) as MicroFocusChangeEvent,
          );
        }

        return okResult(
          Object.freeze({
            feature: resolvedFeatureRef,
            side,
            queryRegion: geometry.queryRegion,
            subjectRegion: geometry.subjectRegion,
            status: buildStatus(),
          }),
          latestDiagnostics,
        );
      },

      getFocusedFeature(): FeatureRef | null {
        return backendPhase === "disposed" ? null : focusedFeature;
      },

      clearFocus(): BrowserResult<null> {
        const guard = guardMutation<null>();
        if (guard) return guard;
        if (focusedFeature !== null) {
          focusedFeature = null;
          requestRender();
        }
        return okResult(null);
      },

      setZoom(req: {
        readonly scale: number;
        readonly translateX?: number;
      }): BrowserResult<MicroZoomState> {
        const guard = guardMutation<MicroZoomState>();
        if (guard) return guard;
        if (
          !isPlainRecord(req) ||
          typeof req.scale !== "number" ||
          !Number.isFinite(req.scale) ||
          req.scale <= 0 ||
          (req.translateX !== undefined &&
            (typeof req.translateX !== "number" || !Number.isFinite(req.translateX)))
        ) {
          return failResult([
            makeDiagnostic(
              "invalid-option",
              "error",
              ["zoom"],
              "setZoom requires finite positive scale and optional finite translateX.",
            ),
          ]);
        }
        const frame = microPlotFrame(geometry);
        const next = clampMicroZoom(
          req.scale,
          req.translateX ?? zoom.translateX,
          config.zoomExtent[0],
          config.zoomExtent[1],
          frame.plotWidth,
        );
        applyZoom(next, "api");
        return okResult(zoom);
      },

      resetZoom(): BrowserResult<MicroZoomState> {
        const guard = guardMutation<MicroZoomState>();
        if (guard) return guard;
        const frame = microPlotFrame(geometry);
        const next = clampMicroZoom(
          config.zoomExtent[0],
          0,
          config.zoomExtent[0],
          config.zoomExtent[1],
          frame.plotWidth,
        );
        applyZoom(next, "reset");
        return okResult(zoom);
      },

      getZoom(): MicroZoomState {
        return zoom;
      },

      getStatus(): MicroChartStatus {
        return buildStatus();
      },

      resize(): BrowserResult<MicroChartStatus> {
        const guard = guardMutation<MicroChartStatus>();
        if (guard) return guard;
        performResize("resize");
        return okResult(buildStatus(), latestDiagnostics);
      },

      exportSvg(exportOpts?: ChartSvgExportOptions): BrowserResult<ChartSvgExportResult> {
        if (backendPhase === "disposed") {
          return failResult([
            makeDiagnostic(
              "disposed-instance",
              "error",
              [],
              "Cannot export SVG from a disposed MicroChart instance.",
            ),
          ]);
        }
        if (deriveLifecycleState() === "render-error") {
          return failResult([
            makeDiagnostic(
              "render-error",
              "error",
              [],
              "Cannot export SVG while MicroChart is in render-error state.",
            ),
          ]);
        }
        return exportMicroSvg(
          {
            geometry,
            prepared,
            style: config.style,
            sequenceLabels: config.sequenceLabels,
            selectedFeature: selection?.kind === "feature" ? selection.feature : null,
            focusedFeature,
            selectedPairId: selection?.kind === "pair" ? selection.pairId : null,
            zoom,
            ownerDocument: validatedHost.getOwnerDocument(),
          },
          exportOpts,
        );
      },

      async exportPng(
        exportOpts?: ChartPngExportOptions,
      ): Promise<BrowserResult<ChartPngExportResult>> {
        if (backendPhase === "disposed") {
          return failResult([
            makeDiagnostic(
              "disposed-instance",
              "error",
              [],
              "Cannot export PNG from a disposed MicroChart instance.",
            ),
          ]);
        }
        if (deriveLifecycleState() === "render-error") {
          return failResult([
            makeDiagnostic(
              "render-error",
              "error",
              [],
              "Cannot export PNG while MicroChart is in render-error state.",
            ),
          ]);
        }
        return exportMicroPng(
          {
            geometry,
            prepared,
            style: config.style,
            sequenceLabels: config.sequenceLabels,
            selectedFeature: selection?.kind === "feature" ? selection.feature : null,
            focusedFeature,
            selectedPairId: selection?.kind === "pair" ? selection.pairId : null,
            zoom,
            ownerDocument: validatedHost.getOwnerDocument(),
          },
          exportOpts,
        );
      },

      on<K extends keyof MicroChartEventMap>(
        event: K,
        listener: (payload: MicroChartEventMap[K]) => void,
      ): BrowserResult<() => void> {
        if (backendPhase === "disposed") {
          return failResult([
            makeDiagnostic("disposed-instance", "error", [], "MicroChart instance is disposed."),
          ]);
        }
        if (!Object.hasOwn(listeners, event) || typeof listener !== "function") {
          return failResult([
            makeDiagnostic("invalid-option", "error", ["event"], "Invalid event name or listener."),
          ]);
        }
        const set = listeners[event];
        set.add(listener);
        return okResult(() => {
          set.delete(listener);
        });
      },

      dispose(): BrowserResult<null> {
        if (backendPhase === "disposed") return okResult(null);
        if (notificationDepth > 0) {
          return failResult([
            makeDiagnostic(
              "reentrant-mutation",
              "error",
              [],
              "Cannot dispose MicroChart re-entrantly inside an event listener.",
            ),
          ]);
        }
        backendPhase = "disposed";
        activeBackend = null;
        selection = null;
        focusedFeature = null;
        hoveredFeature = null;
        hoveredPairId = null;
        generation++;
        updateSeq++;
        revisionRegistry.clear();
        activeCandidateHandle?.release();
        activeCandidateHandle = null;
        for (const key of Object.keys(listeners) as Array<keyof MicroChartEventMap>) {
          listeners[key].clear();
        }
        backend?.dispose();
        viewport?.destroy();
        return okResult(null);
      },
    });
  }

  function performResize(reason: "resize" | "resize-observer" | "dpr-change"): void {
    if (backendPhase === "disposed") return;
    const nextSurface = viewport.measureSurface(config.width, config.height);
    if (sameSurfaceMetrics(surface, nextSurface)) return;
    surface = nextSurface;

    const nextGeomRes = layoutMicro(prepared, buildCoreLayoutOptions(config, surface));
    if (nextGeomRes.ok) {
      geometry = nextGeomRes.value;
      latestDiagnostics = nextGeomRes.diagnostics.map(fromCoreDiagnostic);
    }

    const frame = microPlotFrame(geometry);
    zoom = clampMicroZoom(
      zoom.scale,
      zoom.translateX,
      config.zoomExtent[0],
      config.zoomExtent[1],
      frame.plotWidth,
    );

    generation++;
    viewport.reconcileObservers(config.autoSize, surface.dpr);
    backend.resize(surface);
    syncDom();
    if (deriveLifecycleState() === "ready") {
      void backend.render(generation);
    }
    emit("statuschange", Object.freeze({ status: buildStatus(), reason }));
  }

  const engine: MicroEngine = {
    validatedHost,
    instanceId,
    requestedBackend: config.backend,
    getLabel: () => config.label,
    isInNotification: () => notificationDepth > 0,

    asBackendStatePort(): BackendStatePort<MicroGeometry, MicroRenderFrameState> {
      return {
        readRenderSnapshot(): RenderSnapshot<MicroGeometry, MicroRenderFrameState> {
          return {
            disposed: backendPhase === "disposed",
            generation,
            surface,
            geometry,
            frameState: buildFrameState(),
          };
        },
        isCurrentGeneration: (g) => g === generation && backendPhase !== "disposed",
        completeBoot(outcome) {
          activeBackend = outcome.activeBackend;
          latestDiagnostics = [...latestDiagnostics, ...outcome.diagnostics];
          backendPhase = outcome.activeBackend === null ? "render-error" : "ready";
          if (backendPhase === "render-error") {
            viewport.setOverlayVisible(false);
            viewport.setErrorText(
              outcome.diagnostics[outcome.diagnostics.length - 1]?.message ??
                "Microsynteny rendering unavailable.",
            );
          }
          syncDom();
          return {
            shouldInitialRender: deriveLifecycleState() === "ready",
            generation,
          };
        },
        beginRecovery(reason) {
          if (backendPhase === "disposed") return { disposed: true, surface };
          backendPhase = "recovering";
          const diag = makeDiagnostic(
            "context-lost",
            "warning",
            [],
            `WebGL context lost: ${reason}`,
          );
          latestDiagnostics = [...latestDiagnostics, diag];
          syncDom();
          emit("statuschange", Object.freeze({ status: buildStatus(), reason: "context-loss" }));
          emit("diagnostic", diag);
          return { disposed: false, surface };
        },
        completeRecovery(nextBackend) {
          if (backendPhase === "disposed") return;
          activeBackend = nextBackend;
          backendPhase = "ready";
          syncDom();
          emit(
            "statuschange",
            Object.freeze({ status: buildStatus(), reason: "recovered-to-canvas" }),
          );
        },
        enterRenderError(reason, priorDiagnostics, opts) {
          if (backendPhase === "disposed") return;
          if (opts.bumpGeneration) generation++;
          backendPhase = "render-error";
          activeBackend = null;
          const diag = makeDiagnostic("render-error", "error", [], reason);
          latestDiagnostics = [...priorDiagnostics, diag];
          viewport.setOverlayVisible(false);
          viewport.setErrorText(reason);
          syncDom();
          emit("statuschange", Object.freeze({ status: buildStatus(), reason: "render-error" }));
          emit("diagnostic", diag);
        },
        markRenderUnavailable() {
          if (backendPhase === "disposed") return;
          backendPhase = "render-error";
          activeBackend = null;
          viewport.setOverlayVisible(false);
          syncDom();
        },
      };
    },

    async boot(
      mountedViewport: MicroViewport,
      supervisor: RenderBackendPort<MicroGeometry>,
    ): Promise<BrowserResult<MicroChart>> {
      viewport = mountedViewport;
      backend = supervisor;
      viewport.setSurface(surface);
      await backend.initialize();
      viewport.enableObservers(config.autoSize, surface.dpr);
      syncDom();
      return okResult(buildPublicChart(), latestDiagnostics);
    },

    handlePointerHover(cssX: number, cssY: number): void {
      if (deriveLifecycleState() !== "ready") return;
      const hit = pickMicroTarget(geometry, cssX, cssY, zoom, config.style.hitTolerance);
      const nextFeat =
        hit?.kind === "feature"
          ? { annotationSetId: hit.feature.annotationSetId, featureId: hit.feature.featureId }
          : null;
      const nextPair = hit?.kind === "pair" ? hit.ribbon.pairId : null;

      const changed = !sameFeatureRef(hoveredFeature, nextFeat) || hoveredPairId !== nextPair;
      hoveredFeature = nextFeat;
      hoveredPairId = nextPair;

      if (hit?.kind === "feature") {
        const mergedLabels = resolveChartSequenceLabels(prepared, config.sequenceLabels);
        const qKey = qualifiedSequenceKey(
          hit.feature.sequence.assemblyId,
          hit.feature.sequence.sequenceId,
        );
        const seqLabel =
          (Object.hasOwn(mergedLabels, qKey) ? mergedLabels[qKey] : undefined) ??
          (Object.hasOwn(mergedLabels, hit.feature.sequence.sequenceId)
            ? mergedLabels[hit.feature.sequence.sequenceId]
            : undefined) ??
          hit.feature.sequence.sequenceId;
        viewport.showTooltip(formatMicroFeatureTooltip(hit.feature, seqLabel), {
          x: cssX,
          y: cssY,
          boundsWidth: surface.width,
          boundsHeight: surface.height,
        });
      } else if (hit?.kind === "pair") {
        viewport.showTooltip(formatMicroPairTooltip(hit.ribbon), {
          x: cssX,
          y: cssY,
          boundsWidth: surface.width,
          boundsHeight: surface.height,
        });
      } else {
        viewport.hideTooltip();
      }

      if (changed) {
        void backend.render(generation);
      }
    },

    handlePointerLeave(): void {
      if (backendPhase === "disposed") return;
      viewport.hideTooltip();
      if (hoveredFeature !== null || hoveredPairId !== null) {
        hoveredFeature = null;
        hoveredPairId = null;
        if (deriveLifecycleState() === "ready") {
          void backend.render(generation);
        }
      }
    },

    handleCanvasClick(cssX: number, cssY: number): void {
      if (deriveLifecycleState() !== "ready" || notificationDepth > 0) return;
      const hit = pickMicroTarget(geometry, cssX, cssY, zoom, config.style.hitTolerance);
      if (!hit) {
        applySelection(null, "pointer");
        return;
      }
      if (hit.kind === "feature") {
        applySelection(
          Object.freeze({
            kind: "feature",
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            side: hit.feature.side,
            feature: Object.freeze({
              annotationSetId: hit.feature.annotationSetId,
              featureId: hit.feature.featureId,
            }),
          }),
          "pointer",
        );
      } else {
        applySelection(
          Object.freeze({
            kind: "pair",
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            pairId: hit.ribbon.pairId,
          }),
          "pointer",
        );
      }
    },

    handleWheelZoom(deltaY: number, cssX: number): void {
      if (deriveLifecycleState() !== "ready" || notificationDepth > 0) return;
      const factor = deltaY < 0 ? 1.25 : 1 / 1.25;
      const { plotLeft, plotWidth } = microPlotFrame(geometry);
      const next = zoomAroundCssX(zoom, zoom.scale * factor, cssX, plotLeft, plotWidth);
      applyZoom(next, "wheel");
    },

    handleDragPan(deltaCssX: number): void {
      if (deriveLifecycleState() !== "ready" || notificationDepth > 0) return;
      if (zoom.scale <= zoom.minScale + 1e-9) return;
      const { plotWidth } = microPlotFrame(geometry);
      const next = clampMicroZoom(
        zoom.scale,
        zoom.translateX + deltaCssX,
        zoom.minScale,
        zoom.maxScale,
        plotWidth,
      );
      applyZoom(next, "drag");
    },

    handleDomSelectValue(encodedValue: string): void {
      if (backendPhase === "disposed" || notificationDepth > 0) return;
      const decoded = decodeMicroSelectionValue(encodedValue);
      if (decoded.kind === "clear") {
        applySelection(null, "keyboard");
      } else if (decoded.kind === "pair") {
        if (!findRibbon(decoded.pairId)) return;
        applySelection(
          Object.freeze({
            kind: "pair",
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            pairId: decoded.pairId,
          }),
          "keyboard",
        );
      } else {
        const glyph = findFeatureGlyph({
          annotationSetId: decoded.annotationSetId,
          featureId: decoded.featureId,
        });
        if (!glyph) return;
        applySelection(
          Object.freeze({
            kind: "feature",
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            side: glyph.side,
            feature: Object.freeze({
              annotationSetId: glyph.annotationSetId,
              featureId: glyph.featureId,
            }),
          }),
          "keyboard",
        );
      }
    },

    clearSelectionFromDom(reason: "keyboard" | "pointer"): void {
      if (backendPhase === "disposed" || notificationDepth > 0) return;
      applySelection(null, reason);
    },

    handleZoomStep(factor: number): void {
      if (deriveLifecycleState() !== "ready" || notificationDepth > 0) return;
      const { plotLeft, plotWidth } = microPlotFrame(geometry);
      const centerX = plotLeft + plotWidth / 2;
      const next = zoomAroundCssX(zoom, zoom.scale * factor, centerX, plotLeft, plotWidth);
      applyZoom(next, "keyboard");
    },

    handleZoomReset(): void {
      if (backendPhase === "disposed" || notificationDepth > 0) return;
      const { plotWidth } = microPlotFrame(geometry);
      const next = clampMicroZoom(zoom.minScale, 0, zoom.minScale, zoom.maxScale, plotWidth);
      applyZoom(next, "reset");
    },

    handleViewportResize(reason: "resize-observer" | "dpr-change"): void {
      performResize(reason);
    },
  };

  return okResult(engine);
}
