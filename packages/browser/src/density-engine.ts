import {
  layoutDensity,
  pickDensityBin,
  prepareDataset,
  summarizeDataset,
  type DensityBinningOptions,
  type DensityDisplayMode,
  type DensityGeometry,
  type DensityLayoutOptions,
  type DensityMetric,
  type GeometrySide,
  type PreparedDataset,
  type Region,
  type RegionMode,
  type SequenceRef,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import {
  formatDensityBinTooltip,
  type DensityDomProjection,
  type DensityViewportPort,
} from "./density-dom.js";
import { exportDensityPng, exportDensitySvg } from "./density-export.js";
import { misplacedCreation, misplacedUpdate } from "./option-placement.js";
import type {
  DensityBrushChangeEvent,
  DensityBrushChangeReason,
  DensityBrushRange,
  DensityBrushWindow,
  DensityChart,
  DensityChartColors,
  DensityChartEventMap,
  DensityChartOptions,
  DensityChartStatus,
  DensityChartUpdateInput,
  DensityChartUpdateOptions,
  DensityPngExportOptions,
  DensityRenderFrameState,
  DensitySvgExportOptions,
  ResolvedDensityStyle,
  SetBrushWindowOptions,
} from "./density-types.js";
import {
  DEFAULT_DENSITY_AXIS_HEIGHT,
  DEFAULT_DENSITY_BAR_GAP,
  DEFAULT_DENSITY_BOTTOM_PADDING,
  DEFAULT_DENSITY_BRUSH_OPACITY,
  DEFAULT_DENSITY_COLORS,
  DEFAULT_DENSITY_HEIGHT,
  DEFAULT_DENSITY_HORIZONTAL_PADDING,
  DEFAULT_DENSITY_TICK_TARGET_COUNT,
  DEFAULT_DENSITY_TOP_PADDING,
  sameBrushWindow,
  validateDensityColors,
} from "./density-validation.js";
import type { HostContainerValidation, ValidatedHostContainer } from "./dom.js";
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
  ChartPngExportResult,
  ChartSvgExportResult,
  StatusChangeReason,
} from "./types.js";
import {
  DEFAULT_SHOW_CONTROLS,
  DEFAULT_SHOW_SUMMARY,
  failResult,
  fromCoreDiagnostic,
  makeDiagnostic,
  revisionConflict,
  okResult,
  qualifiedSequenceKey,
  sameSurfaceMetrics,
} from "./validation.js";

interface ResolvedDensityLayoutConfig {
  readonly side: GeometrySide;
  readonly sequence: SequenceRef | null;
  readonly region: Region | null;
  readonly regionMode: RegionMode;
  readonly pairedRegion: Region | null;
  readonly pairedRegionMode: RegionMode;
  readonly pairIds: readonly string[] | null;
  readonly metric: DensityMetric;
  readonly displayMode: DensityDisplayMode;
  readonly binning: DensityBinningOptions;
  readonly horizontalPadding: number;
  readonly topPadding: number;
  readonly bottomPadding: number;
  readonly axisHeight: number;
  readonly tickTargetCount: number;
  readonly barGap: number;
}

interface ResolvedDensityConfig {
  readonly label: string;
  readonly explicitWidth: number | null;
  readonly explicitHeight: number;
  readonly autoSize: boolean;
  readonly showControls: boolean;
  readonly showSummary: boolean;
  readonly snapToBins: boolean;
  readonly style: ResolvedDensityStyle;
  readonly layoutConfig: ResolvedDensityLayoutConfig;
}

const DEFAULT_DENSITY_CONFIG: ResolvedDensityConfig = Object.freeze({
  label: "",
  explicitWidth: null,
  explicitHeight: DEFAULT_DENSITY_HEIGHT,
  autoSize: true,
  showControls: DEFAULT_SHOW_CONTROLS,
  showSummary: DEFAULT_SHOW_SUMMARY,
  snapToBins: false,
  style: Object.freeze({
    colors: DEFAULT_DENSITY_COLORS,
    brushOpacity: DEFAULT_DENSITY_BRUSH_OPACITY,
  }),
  layoutConfig: Object.freeze({
    side: "query",
    sequence: null,
    region: null,
    regionMode: "contained",
    pairedRegion: null,
    pairedRegionMode: "contained",
    pairIds: null,
    metric: "feature-count",
    displayMode: "heatmap",
    binning: Object.freeze({ mode: "auto" }),
    horizontalPadding: DEFAULT_DENSITY_HORIZONTAL_PADDING,
    topPadding: DEFAULT_DENSITY_TOP_PADDING,
    bottomPadding: DEFAULT_DENSITY_BOTTOM_PADDING,
    axisHeight: DEFAULT_DENSITY_AXIS_HEIGHT,
    tickTargetCount: DEFAULT_DENSITY_TICK_TARGET_COUNT,
    barGap: DEFAULT_DENSITY_BAR_GAP,
  }),
});

let nextDensityInstanceNumber = 1;

function datasetRevisionKey(datasetId: string, revision: string): string {
  return `${datasetId}\0${revision}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateLabel(label: unknown): BrowserDiagnostic[] {
  if (typeof label !== "string" || label.trim().length === 0) {
    return [
      makeDiagnostic(
        "invalid-option",
        "error",
        ["label"],
        "Density chart label must be a non-empty string.",
      ),
    ];
  }
  return [];
}

function validateSequenceLabels(
  raw: unknown,
):
  | { readonly ok: true; readonly value: Readonly<Record<string, string>> }
  | { readonly ok: false; readonly diagnostics: readonly BrowserDiagnostic[] } {
  if (raw === undefined) {
    return { ok: true, value: Object.freeze(Object.create(null) as Record<string, string>) };
  }
  if (!isPlainRecord(raw)) {
    return {
      ok: false,
      diagnostics: [
        makeDiagnostic(
          "invalid-option",
          "error",
          ["sequenceLabels"],
          "sequenceLabels must be a plain string record.",
        ),
      ],
    };
  }
  const clean: Record<string, string> = Object.create(null) as Record<string, string>;
  const errors: BrowserDiagnostic[] = [];
  for (const key of Object.keys(raw)) {
    const val = raw[key];
    if (typeof val !== "string" || val.trim().length === 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["sequenceLabels", key],
          "Sequence label override must be a non-empty string.",
        ),
      );
    } else {
      clean[key] = val;
    }
  }
  if (errors.length > 0) return { ok: false, diagnostics: errors };
  return { ok: true, value: Object.freeze(clean) };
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

function resolveDataset(input: unknown):
  | {
      readonly ok: true;
      readonly prepared: PreparedDataset;
      readonly diagnostics: readonly BrowserDiagnostic[];
    }
  | { readonly ok: false; readonly diagnostics: readonly BrowserDiagnostic[] } {
  if (isPreparedHandle(input)) {
    try {
      summarizeDataset(input);
      return { ok: true, prepared: input, diagnostics: [] };
    } catch {
      return {
        ok: false,
        diagnostics: [
          makeDiagnostic(
            "invalid-prepared",
            "error",
            ["dataset"],
            "Expected a PreparedDataset produced by prepareDataset().",
          ),
        ],
      };
    }
  }
  const prep = prepareDataset(input as SyntenyDataset);
  if (!prep.ok) {
    return { ok: false, diagnostics: prep.diagnostics.map(fromCoreDiagnostic) };
  }
  return {
    ok: true,
    prepared: prep.value,
    diagnostics: prep.diagnostics.map(fromCoreDiagnostic),
  };
}

function validateAndMergeConfig(
  base: ResolvedDensityConfig,
  patch: Partial<DensityChartOptions> | DensityChartUpdateOptions,
  isInitial: boolean,
):
  | { readonly ok: true; readonly config: ResolvedDensityConfig }
  | { readonly ok: false; readonly diagnostics: readonly BrowserDiagnostic[] } {
  const errors: BrowserDiagnostic[] = [];

  let label = base.label;
  if (isInitial || patch.label !== undefined) {
    errors.push(...validateLabel(patch.label));
    if (typeof patch.label === "string") label = patch.label.trim();
  }

  let explicitHeight = base.explicitHeight;
  if (patch.height !== undefined) {
    if (typeof patch.height !== "number" || !Number.isFinite(patch.height) || patch.height <= 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["height"],
          "height must be a positive finite number.",
        ),
      );
    } else {
      explicitHeight = patch.height;
    }
  }

  let explicitWidth = base.explicitWidth;
  if (patch.width !== undefined) {
    if (patch.width === null) {
      explicitWidth = null;
    } else if (
      typeof patch.width !== "number" ||
      !Number.isFinite(patch.width) ||
      patch.width <= 0
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["width"],
          "width must be a positive finite number.",
        ),
      );
    } else {
      explicitWidth = patch.width;
    }
  }

  let autoSize = base.autoSize;
  if (patch.autoSize !== undefined) {
    if (typeof patch.autoSize !== "boolean") {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["autoSize"], "autoSize must be a boolean."),
      );
    } else {
      autoSize = patch.autoSize;
    }
  }

  let showControls = base.showControls;
  if (patch.showControls !== undefined) {
    if (typeof patch.showControls !== "boolean") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["showControls"],
          "showControls must be a boolean.",
        ),
      );
    } else {
      showControls = patch.showControls;
    }
  }

  let showSummary = base.showSummary;
  if (patch.showSummary !== undefined) {
    if (typeof patch.showSummary !== "boolean") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["showSummary"],
          "showSummary must be a boolean.",
        ),
      );
    } else {
      showSummary = patch.showSummary;
    }
  }

  let snapToBins = base.snapToBins;
  if (patch.snapToBins !== undefined) {
    if (typeof patch.snapToBins !== "boolean") {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["snapToBins"], "snapToBins must be a boolean."),
      );
    } else {
      snapToBins = patch.snapToBins;
    }
  }

  let side = base.layoutConfig.side;
  if (patch.side !== undefined) {
    if (patch.side !== "query" && patch.side !== "subject") {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["side"], 'side must be "query" or "subject".'),
      );
    } else {
      side = patch.side;
    }
  }

  let metric = base.layoutConfig.metric;
  if (patch.metric !== undefined) {
    if (patch.metric !== "feature-count" && patch.metric !== "anchor-count") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["metric"],
          'metric must be "feature-count" or "anchor-count".',
        ),
      );
    } else {
      metric = patch.metric;
    }
  }

  let displayMode = base.layoutConfig.displayMode;
  if (patch.displayMode !== undefined) {
    if (patch.displayMode !== "heatmap" && patch.displayMode !== "bars") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["displayMode"],
          'displayMode must be "heatmap" or "bars".',
        ),
      );
    } else {
      displayMode = patch.displayMode;
    }
  }

  let regionMode = base.layoutConfig.regionMode;
  if (patch.regionMode !== undefined) {
    if (patch.regionMode !== "contained" && patch.regionMode !== "overlap") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["regionMode"],
          'regionMode must be "contained" or "overlap".',
        ),
      );
    } else {
      regionMode = patch.regionMode;
    }
  }

  let pairedRegionMode = base.layoutConfig.pairedRegionMode;
  if (patch.pairedRegionMode !== undefined) {
    if (patch.pairedRegionMode !== "contained" && patch.pairedRegionMode !== "overlap") {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["pairedRegionMode"],
          'pairedRegionMode must be "contained" or "overlap".',
        ),
      );
    } else {
      pairedRegionMode = patch.pairedRegionMode;
    }
  }

  let sequence = base.layoutConfig.sequence;
  if (patch.sequence !== undefined) {
    sequence = patch.sequence === null ? null : { ...patch.sequence };
  }

  let region = base.layoutConfig.region;
  if (patch.region !== undefined) {
    region =
      patch.region === null
        ? null
        : {
            sequence: { ...patch.region.sequence },
            start: patch.region.start,
            end: patch.region.end,
          };
  }

  let pairedRegion = base.layoutConfig.pairedRegion;
  if (patch.pairedRegion !== undefined) {
    pairedRegion =
      patch.pairedRegion === null
        ? null
        : {
            sequence: { ...patch.pairedRegion.sequence },
            start: patch.pairedRegion.start,
            end: patch.pairedRegion.end,
          };
  }

  let pairIds = base.layoutConfig.pairIds;
  if (patch.pairIds !== undefined) {
    if (patch.pairIds === null) {
      pairIds = null;
    } else if (!Array.isArray(patch.pairIds)) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["pairIds"],
          "pairIds must be an array of strings or null.",
        ),
      );
    } else {
      pairIds = Object.freeze([...patch.pairIds]);
    }
  }

  let binning = base.layoutConfig.binning;
  if (patch.binning !== undefined) {
    if (!isPlainRecord(patch.binning)) {
      errors.push(
        makeDiagnostic("invalid-option", "error", ["binning"], "binning must be an object."),
      );
    } else {
      binning = Object.freeze({ ...patch.binning });
    }
  }

  const checkNonNeg = (val: unknown, name: string, fallback: number): number => {
    if (val === undefined) return fallback;
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          [name],
          `${name} must be a non-negative finite number.`,
        ),
      );
      return fallback;
    }
    return val;
  };

  const horizontalPadding = checkNonNeg(
    patch.horizontalPadding,
    "horizontalPadding",
    base.layoutConfig.horizontalPadding,
  );
  const topPadding = checkNonNeg(patch.topPadding, "topPadding", base.layoutConfig.topPadding);
  const bottomPadding = checkNonNeg(
    patch.bottomPadding,
    "bottomPadding",
    base.layoutConfig.bottomPadding,
  );
  const axisHeight = checkNonNeg(patch.axisHeight, "axisHeight", base.layoutConfig.axisHeight);
  const barGap = checkNonNeg(patch.barGap, "barGap", base.layoutConfig.barGap);

  let tickTargetCount = base.layoutConfig.tickTargetCount;
  if (patch.tickTargetCount !== undefined) {
    if (
      typeof patch.tickTargetCount !== "number" ||
      !Number.isSafeInteger(patch.tickTargetCount) ||
      patch.tickTargetCount < 0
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
      tickTargetCount = patch.tickTargetCount;
    }
  }

  let brushOpacity = base.style.brushOpacity;
  if (patch.brushOpacity !== undefined) {
    if (
      typeof patch.brushOpacity !== "number" ||
      !Number.isFinite(patch.brushOpacity) ||
      patch.brushOpacity < 0 ||
      patch.brushOpacity > 1
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-style",
          "error",
          ["brushOpacity"],
          "brushOpacity must be in [0, 1].",
        ),
      );
    } else {
      brushOpacity = patch.brushOpacity;
    }
  }

  let colors: DensityChartColors = base.style.colors;
  if (patch.colors !== undefined) {
    if (!isPlainRecord(patch.colors)) {
      errors.push(
        makeDiagnostic("invalid-style", "error", ["colors"], "colors must be a plain object."),
      );
    } else {
      colors = Object.freeze({ ...base.style.colors, ...patch.colors });
      errors.push(...validateDensityColors(colors));
    }
  }

  if (errors.length > 0) {
    return { ok: false, diagnostics: errors };
  }

  return {
    ok: true,
    config: Object.freeze({
      label,
      explicitWidth,
      explicitHeight,
      autoSize,
      showControls,
      showSummary,
      snapToBins,
      style: Object.freeze({ colors, brushOpacity }),
      layoutConfig: Object.freeze({
        side,
        sequence,
        region,
        regionMode,
        pairedRegion,
        pairedRegionMode,
        pairIds,
        metric,
        displayMode,
        binning,
        horizontalPadding,
        topPadding,
        bottomPadding,
        axisHeight,
        tickTargetCount,
        barGap,
      }),
    }),
  };
}

function buildCoreLayoutOptions(
  cfg: ResolvedDensityLayoutConfig,
  width: number,
  height: number,
): DensityLayoutOptions {
  return {
    width,
    height,
    side: cfg.side,
    ...(cfg.sequence !== null ? { sequence: cfg.sequence } : {}),
    ...(cfg.region !== null ? { region: cfg.region } : {}),
    regionMode: cfg.regionMode,
    ...(cfg.pairedRegion !== null ? { pairedRegion: cfg.pairedRegion } : {}),
    pairedRegionMode: cfg.pairedRegionMode,
    ...(cfg.pairIds !== null ? { pairIds: [...cfg.pairIds] } : {}),
    metric: cfg.metric,
    displayMode: cfg.displayMode,
    binning: {
      mode: cfg.binning.mode,
      ...(cfg.binning.count !== undefined ? { count: cfg.binning.count } : {}),
      ...(cfg.binning.size !== undefined ? { size: cfg.binning.size } : {}),
    },
    horizontalPadding: cfg.horizontalPadding,
    topPadding: cfg.topPadding,
    bottomPadding: cfg.bottomPadding,
    axisHeight: cfg.axisHeight,
    tickTargetCount: cfg.tickTargetCount,
    barGap: cfg.barGap,
  };
}

function validateBrushRangeAgainstGeometry(
  raw: unknown,
  geometry: DensityGeometry,
):
  | { readonly ok: true; readonly window: DensityBrushWindow | null }
  | { readonly ok: false; readonly diagnostics: readonly BrowserDiagnostic[] } {
  if (raw === null) {
    return { ok: true, window: null };
  }
  if (!isPlainRecord(raw)) {
    return {
      ok: false,
      diagnostics: [
        makeDiagnostic(
          "invalid-option",
          "error",
          ["brushWindow"],
          "Brush window must be an object with start and end, or null.",
        ),
      ],
    };
  }
  if (geometry.domain === null || geometry.sequence === null) {
    return {
      ok: false,
      diagnostics: [
        makeDiagnostic(
          "out-of-bounds",
          ["brushWindow"].length ? "error" : "error",
          ["brushWindow"],
          "Cannot set brush window when density chart has no available genomic domain.",
        ),
      ],
    };
  }
  const { start, end, side, sequence } = raw;
  if (side !== undefined && side !== geometry.side) {
    return {
      ok: false,
      diagnostics: [
        makeDiagnostic(
          "role-mismatch",
          "error",
          ["brushWindow", "side"],
          `Brush window side (${String(side)}) does not match chart side (${geometry.side}).`,
        ),
      ],
    };
  }
  if (sequence !== undefined) {
    if (
      !isPlainRecord(sequence) ||
      sequence.assemblyId !== geometry.sequence.assemblyId ||
      sequence.sequenceId !== geometry.sequence.sequenceId
    ) {
      return {
        ok: false,
        diagnostics: [
          makeDiagnostic(
            "role-mismatch",
            "error",
            ["brushWindow", "sequence"],
            "Brush window sequence does not match the displayed density sequence.",
          ),
        ],
      };
    }
  }
  if (
    typeof start !== "number" ||
    typeof end !== "number" ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end)
  ) {
    return {
      ok: false,
      diagnostics: [
        makeDiagnostic(
          "invalid-interval",
          "error",
          ["brushWindow"],
          "Brush window start and end must be safe integers.",
        ),
      ],
    };
  }
  if (start >= end) {
    return {
      ok: false,
      diagnostics: [
        makeDiagnostic(
          "invalid-interval",
          "error",
          ["brushWindow"],
          `Brush window start (${start}) must be strictly less than end (${end}).`,
        ),
      ],
    };
  }
  if (start < geometry.domain.start || end > geometry.domain.end) {
    return {
      ok: false,
      diagnostics: [
        makeDiagnostic(
          "out-of-bounds",
          "error",
          ["brushWindow"],
          `Brush window [${start}, ${end}) lies outside domain [${geometry.domain.start}, ${geometry.domain.end}).`,
        ),
      ],
    };
  }

  return {
    ok: true,
    window: Object.freeze({
      side: geometry.side,
      sequence: Object.freeze({ ...geometry.sequence }),
      start,
      end,
    }),
  };
}

function mergeSequenceLabelsFromPrepared(
  prepared: PreparedDataset,
  overrides: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const merged: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const key of Object.keys(overrides)) {
    merged[key] = overrides[key]!;
  }
  const summary = summarizeDataset(prepared);
  for (const row of [...summary.query, ...summary.subject]) {
    const qual = qualifiedSequenceKey(row.sequence.assemblyId, row.sequence.sequenceId);
    if (
      !Object.hasOwn(overrides, qual) &&
      !Object.hasOwn(overrides, row.sequence.sequenceId) &&
      typeof row.label === "string" &&
      row.label.length > 0
    ) {
      merged[qual] = row.label;
    }
  }
  return Object.freeze(merged);
}

export interface DensityChartEngine {
  readonly instanceId: string;
  readonly validatedHost: ValidatedHostContainer;
  readonly requestedBackend: BackendPreference;
  getLabel(): string;
  getGeometry(): DensityGeometry;
  getBrushWindow(): DensityBrushWindow | null;
  isSnapToBins(): boolean;
  isInNotification(): boolean;
  asBackendStatePort(): BackendStatePort<DensityGeometry, DensityRenderFrameState>;
  handlePointerHover(cssX: number, cssY: number): void;
  handlePointerLeave(): void;
  handleBrushPreview(range: DensityBrushRange | null): void;
  handleBrushCommit(range: DensityBrushRange | null, reason: "pointer" | "keyboard"): void;
  handleViewportResize(reason: "resize-observer" | "dpr-change"): void;
  boot(
    viewport: DensityViewportPort,
    backend: RenderBackendPort<DensityGeometry>,
  ): Promise<BrowserResult<DensityChart>>;
}

export function createDensityEngine(
  hostValidation: HostContainerValidation,
  options: DensityChartOptions,
): BrowserResult<DensityChartEngine> {
  if (!hostValidation.ok) {
    return failResult(hostValidation.diagnostics);
  }
  if (!isPlainRecord(options)) {
    return failResult([
      makeDiagnostic(
        "invalid-option",
        "error",
        ["options"],
        "Density chart options must be an object.",
      ),
    ]);
  }

  const misplaced = misplacedCreation("density", options);
  if (misplaced) return failResult([misplaced]);
  const backendPref: BackendPreference = options.backend ?? "auto";
  if (backendPref !== "auto" && backendPref !== "canvas") {
    return failResult([
      makeDiagnostic("invalid-option", "error", ["backend"], 'backend must be "auto" or "canvas".'),
    ]);
  }

  const dsRes = resolveDataset(options.dataset);
  const cfgRes = validateAndMergeConfig(DEFAULT_DENSITY_CONFIG, options, true);
  const seqLabelsRes = validateSequenceLabels(options.sequenceLabels);

  const preErrors: BrowserDiagnostic[] = [];
  if (!dsRes.ok) preErrors.push(...dsRes.diagnostics);
  if (!cfgRes.ok) preErrors.push(...cfgRes.diagnostics);
  if (!seqLabelsRes.ok) preErrors.push(...seqLabelsRes.diagnostics);
  if (preErrors.length > 0) {
    return failResult(preErrors);
  }

  const initialPrepared = (
    dsRes as { ok: true; prepared: PreparedDataset; diagnostics: readonly BrowserDiagnostic[] }
  ).prepared;
  const initialConfig = (cfgRes as { ok: true; config: ResolvedDensityConfig }).config;
  const initialSeqOverrides = (
    seqLabelsRes as { ok: true; value: Readonly<Record<string, string>> }
  ).value;

  const initialSurface = hostValidation.host.measureSurface(
    initialConfig.explicitWidth,
    initialConfig.explicitHeight,
  );
  const initialLayoutRes = layoutDensity(
    initialPrepared,
    buildCoreLayoutOptions(initialConfig.layoutConfig, initialSurface.width, initialSurface.height),
  );
  if (!initialLayoutRes.ok) {
    return failResult(initialLayoutRes.diagnostics.map(fromCoreDiagnostic));
  }

  let initialBrushWindow: DensityBrushWindow | null = null;
  if (options.initialBrush !== undefined && options.initialBrush !== null) {
    const bwRes = validateBrushRangeAgainstGeometry(options.initialBrush, initialLayoutRes.value);
    if (!bwRes.ok) {
      return failResult(bwRes.diagnostics);
    }
    initialBrushWindow = bwRes.window;
  }

  const instanceId = `synvista-density-${nextDensityInstanceNumber++}`;
  const validatedHost = hostValidation.host;

  // Committed state
  let prepared: PreparedDataset = initialPrepared;
  let config: ResolvedDensityConfig = initialConfig;
  let sequenceLabelOverrides: Readonly<Record<string, string>> = initialSeqOverrides;
  let mergedSequenceLabels: Readonly<Record<string, string>> = mergeSequenceLabelsFromPrepared(
    initialPrepared,
    initialSeqOverrides,
  );
  let surface: SurfaceMetrics = initialSurface;
  let geometry: DensityGeometry = initialLayoutRes.value;
  let brushWindow: DensityBrushWindow | null = initialBrushWindow;
  let hoveredBinIndex: number | null = null;

  type BackendPhase = "initializing" | "ready" | "recovering" | "render-error";
  let backendPhase: BackendPhase = "initializing";
  let activeBackend: ActiveBackend = null;
  let disposed = false;
  let generation = 0;
  let updateSeqCounter = 0;
  let notificationDepth = 0;
  let lastErrorMessage: string | null = null;
  let currentDiagnostics: readonly BrowserDiagnostic[] = [
    ...(dsRes as { ok: true; diagnostics: readonly BrowserDiagnostic[] }).diagnostics,
    ...initialLayoutRes.diagnostics.map(fromCoreDiagnostic),
  ];

  // Chart-local revision fingerprint registry
  const revisionRegistry = new Map<string, string>();
  revisionRegistry.set(
    datasetRevisionKey(initialPrepared.datasetId, initialPrepared.revision),
    initialPrepared.fingerprint,
  );

  // Event listeners
  const listeners: {
    [K in keyof DensityChartEventMap]: Set<(payload: DensityChartEventMap[K]) => void>;
  } = {
    brushchange: new Set(),
    statuschange: new Set(),
    diagnostic: new Set(),
  };

  let viewport: DensityViewportPort | null = null;
  let backend: RenderBackendPort<DensityGeometry> | null = null;
  let activeCandidateResource: CandidateResourceHandle | null = null;

  const computeLifecycleState = (): ChartLifecycleState => {
    if (disposed) return "disposed";
    if (backendPhase === "initializing") return "initializing";
    if (backendPhase === "render-error") return "render-error";
    if (backendPhase === "recovering") return "recovering";
    if (geometry.status === "suspended") return "suspended";
    return "ready";
  };

  const buildStatusSnapshot = (): DensityChartStatus =>
    Object.freeze({
      instanceId,
      label: config.label,
      state: computeLifecycleState(),
      requestedBackend: backendPref,
      activeBackend,
      datasetId: disposed ? null : prepared.datasetId,
      revision: disposed ? null : prepared.revision,
      generation,
      width: surface.width,
      height: surface.height,
      dpr: surface.dpr,
      side: geometry.side,
      sequence: geometry.sequence ? Object.freeze({ ...geometry.sequence }) : null,
      domain: geometry.domain ? Object.freeze({ ...geometry.domain }) : null,
      metric: geometry.metric,
      displayMode: geometry.displayMode,
      binCount: geometry.bins.length,
      totalCount: geometry.totalCount,
      maxCount: geometry.maxCount,
      emptyLabel: geometry.emptyLabel,
      diagnostics: Object.freeze([...currentDiagnostics]),
    });

  const emitDiagnostic = (diag: BrowserDiagnostic): void => {
    if (disposed || listeners.diagnostic.size === 0) return;
    const frozen = Object.freeze({ ...diag, path: Object.freeze([...diag.path]) });
    notificationDepth++;
    try {
      for (const fn of [...listeners.diagnostic]) {
        try {
          fn(frozen);
        } catch {
          // Never re-throw from diagnostic listeners
        }
      }
    } finally {
      notificationDepth--;
    }
  };

  const emitEvent = <K extends "brushchange" | "statuschange">(
    event: K,
    payload: DensityChartEventMap[K],
  ): void => {
    if (disposed) return;
    const set = listeners[event];
    if (set.size === 0) return;
    notificationDepth++;
    try {
      for (const fn of [...set]) {
        try {
          fn(payload);
        } catch (err) {
          emitDiagnostic(
            makeDiagnostic(
              "listener-error",
              "error",
              [event],
              `Listener for "${event}" threw: ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
        }
      }
    } finally {
      notificationDepth--;
    }
  };

  const emitBrushChange = (reason: DensityBrushChangeReason): void => {
    const payload: DensityBrushChangeEvent = Object.freeze({
      datasetId: prepared.datasetId,
      revision: prepared.revision,
      window: brushWindow
        ? Object.freeze({ ...brushWindow, sequence: Object.freeze({ ...brushWindow.sequence }) })
        : null,
      reason,
    });
    emitEvent("brushchange", payload);
  };

  const emitStatusChange = (reason: StatusChangeReason): void => {
    emitEvent(
      "statuschange",
      Object.freeze({
        status: buildStatusSnapshot(),
        reason,
      }),
    );
  };

  const buildFrameState = (): DensityRenderFrameState => ({
    hoveredBinIndex,
    brushWindow,
    style: config.style,
    generation,
  });

  const syncDom = (): void => {
    if (!viewport || disposed) return;
    const projection: DensityDomProjection = {
      label: config.label,
      state: computeLifecycleState(),
      geometry,
      brushWindow,
      sequenceLabels: mergedSequenceLabels,
      labelColor: config.style.colors.labelColor,
      tickLabelColor: config.style.colors.tickLabelColor,
      emptyLabelColor: config.style.colors.emptyLabelColor,
      errorMessage: lastErrorMessage,
      showControls: config.showControls,
      showSummary: config.showSummary,
    };
    viewport.sync(projection);
  };

  const requestRender = (): void => {
    if (disposed || !backend) return;
    if (backendPhase !== "ready") return;
    if (geometry.status !== "ready") return;
    void backend.render(generation);
  };

  const guardWritable = (): BrowserDiagnostic | null => {
    if (disposed) {
      return makeDiagnostic(
        "disposed-instance",
        "error",
        [],
        "Cannot operate on a disposed density chart instance.",
      );
    }
    if (notificationDepth > 0) {
      return makeDiagnostic(
        "reentrant-mutation",
        "error",
        [],
        "Cannot mutate density chart state synchronously inside an event listener.",
      );
    }
    return null;
  };

  const applyResize = (
    nextSurface: SurfaceMetrics,
    reason: StatusChangeReason,
    forceEmit: boolean,
  ): BrowserResult<DensityChartStatus> => {
    if (disposed) {
      return failResult([
        makeDiagnostic("disposed-instance", "error", [], "Cannot resize a disposed density chart."),
      ]);
    }
    if (sameSurfaceMetrics(surface, nextSurface) && !forceEmit) {
      return okResult(buildStatusSnapshot());
    }

    const layoutRes = layoutDensity(
      prepared,
      buildCoreLayoutOptions(config.layoutConfig, nextSurface.width, nextSurface.height),
    );
    if (!layoutRes.ok) {
      return failResult(layoutRes.diagnostics.map(fromCoreDiagnostic));
    }

    surface = nextSurface;
    geometry = layoutRes.value;
    hoveredBinIndex = null;
    generation++;
    currentDiagnostics = layoutRes.diagnostics.map(fromCoreDiagnostic);

    viewport?.setSurface(surface);
    viewport?.reconcileObservers(config.autoSize, surface.dpr);
    backend?.resize(surface);
    syncDom();
    requestRender();

    const status = buildStatusSnapshot();
    emitStatusChange(reason);
    return okResult(status, currentDiagnostics);
  };

  const setBrushWindowInternal = (
    rawWindow: DensityBrushRange | DensityBrushWindow | null,
    opts: SetBrushWindowOptions | undefined,
    reason: DensityBrushChangeReason,
  ): BrowserResult<DensityBrushWindow | null> => {
    const blocked = guardWritable();
    if (blocked) return failResult([blocked]);

    if (opts !== undefined) {
      if (!isPlainRecord(opts) || (opts.silent !== undefined && typeof opts.silent !== "boolean")) {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["silent"],
            "options.silent must be a boolean.",
          ),
        ]);
      }
    }
    const silent = opts?.silent === true;

    const validated = validateBrushRangeAgainstGeometry(rawWindow, geometry);
    if (!validated.ok) {
      return failResult(validated.diagnostics);
    }

    const nextWindow = validated.window;
    const changed = !sameBrushWindow(brushWindow, nextWindow);
    brushWindow = nextWindow;
    syncDom();
    requestRender();

    if (changed && !silent) {
      emitBrushChange(reason);
    }

    return okResult(
      brushWindow
        ? Object.freeze({ ...brushWindow, sequence: Object.freeze({ ...brushWindow.sequence }) })
        : null,
    );
  };

  const publicChart: DensityChart = {
    instanceId,

    async update(input: DensityChartUpdateInput): Promise<BrowserResult<DensityChartStatus>> {
      const blocked = guardWritable();
      if (blocked) return failResult([blocked]);
      if (!isPlainRecord(input)) {
        return failResult([
          makeDiagnostic("invalid-option", "error", ["input"], "update input must be an object."),
        ]);
      }

      const misplaced = misplacedUpdate("density", input);
      if (misplaced) return failResult([misplaced]);
      const candidateDatasetInput = input.dataset;
      const candidateOptionsInput = input.options;
      const errors: BrowserDiagnostic[] = [];

      let nextPrepared = prepared;
      let dsDiags: readonly BrowserDiagnostic[] = [];
      if (candidateDatasetInput !== undefined) {
        const dsResInner = resolveDataset(candidateDatasetInput);
        if (!dsResInner.ok) {
          errors.push(...dsResInner.diagnostics);
        } else {
          nextPrepared = dsResInner.prepared;
          dsDiags = dsResInner.diagnostics;
          const regKey = datasetRevisionKey(nextPrepared.datasetId, nextPrepared.revision);
          const existingFp = revisionRegistry.get(regKey);
          if (existingFp !== undefined && existingFp !== nextPrepared.fingerprint) {
            errors.push(revisionConflict(nextPrepared));
          }
        }
      }

      let nextConfig = config;
      let nextSeqOverrides = sequenceLabelOverrides;
      if (candidateOptionsInput !== undefined) {
        if (!isPlainRecord(candidateOptionsInput)) {
          errors.push(
            makeDiagnostic(
              "invalid-option",
              "error",
              ["options"],
              "update.options must be an object.",
            ),
          );
        } else {
          const mergedRes = validateAndMergeConfig(config, candidateOptionsInput, false);
          if (!mergedRes.ok) {
            errors.push(...mergedRes.diagnostics);
          } else {
            nextConfig = mergedRes.config;
          }
          if (candidateOptionsInput.sequenceLabels !== undefined) {
            const slRes = validateSequenceLabels(candidateOptionsInput.sequenceLabels);
            if (!slRes.ok) {
              errors.push(...slRes.diagnostics);
            } else {
              nextSeqOverrides = slRes.value;
            }
          }
        }
      }

      if (errors.length > 0) {
        return failResult(errors);
      }

      const nextSurface = validatedHost.measureSurface(
        nextConfig.explicitWidth,
        nextConfig.explicitHeight,
      );
      const nextLayoutRes = layoutDensity(
        nextPrepared,
        buildCoreLayoutOptions(nextConfig.layoutConfig, nextSurface.width, nextSurface.height),
      );
      if (!nextLayoutRes.ok) {
        return failResult(nextLayoutRes.diagnostics.map(fromCoreDiagnostic));
      }

      const myUpdateSeq = ++updateSeqCounter;
      let stagedHandle: CandidateResourceHandle | null = null;
      if (backend && nextLayoutRes.value.status === "ready") {
        try {
          stagedHandle = await backend.prepareCandidate({
            updateSeq: myUpdateSeq,
            datasetId: nextPrepared.datasetId,
            revision: nextPrepared.revision,
            geometry: nextLayoutRes.value,
          });
        } catch (err) {
          return failResult([
            makeDiagnostic(
              "candidate-prepare-failed",
              "error",
              [],
              `Candidate prepare failed: ${err instanceof Error ? err.message : String(err)}`,
            ),
          ]);
        }
      }

      if (disposed) {
        stagedHandle?.release();
        return failResult([
          makeDiagnostic("disposed-instance", "error", [], "Chart disposed during update."),
        ]);
      }
      if (myUpdateSeq !== updateSeqCounter) {
        stagedHandle?.release();
        return failResult([
          makeDiagnostic(
            "superseded-update",
            "warning",
            [],
            "Update was superseded by a newer update.",
          ),
        ]);
      }

      const commitSurface = validatedHost.measureSurface(
        nextConfig.explicitWidth,
        nextConfig.explicitHeight,
      );
      let commitLayoutRes = nextLayoutRes;
      if (
        commitSurface.width !== nextSurface.width ||
        commitSurface.height !== nextSurface.height
      ) {
        const reLayout = layoutDensity(
          nextPrepared,
          buildCoreLayoutOptions(
            nextConfig.layoutConfig,
            commitSurface.width,
            commitSurface.height,
          ),
        );
        if (!reLayout.ok) {
          stagedHandle?.release();
          return failResult(reLayout.diagnostics.map(fromCoreDiagnostic));
        }
        commitLayoutRes = reLayout;
      }
      if (commitLayoutRes.value.status !== "ready") {
        stagedHandle?.release();
        stagedHandle = null;
      }

      // Commit atomically
      const prevDatasetId = prepared.datasetId;
      const prevRevision = prepared.revision;
      const prevGeometry = geometry;

      activeCandidateResource?.release();
      activeCandidateResource = stagedHandle;

      prepared = nextPrepared;
      config = nextConfig;
      sequenceLabelOverrides = nextSeqOverrides;
      mergedSequenceLabels = mergeSequenceLabelsFromPrepared(nextPrepared, nextSeqOverrides);
      surface = commitSurface;
      geometry = commitLayoutRes.value;
      hoveredBinIndex = null;
      generation++;
      currentDiagnostics = [...dsDiags, ...commitLayoutRes.diagnostics.map(fromCoreDiagnostic)];
      revisionRegistry.set(
        datasetRevisionKey(prepared.datasetId, prepared.revision),
        prepared.fingerprint,
      );

      // Reconcile active brush window against new domain/sequence
      let brushClearedReason: DensityBrushChangeReason | null = null;
      if (brushWindow !== null) {
        const sameTarget =
          geometry.domain !== null &&
          geometry.sequence !== null &&
          geometry.side === brushWindow.side &&
          geometry.sequence.assemblyId === brushWindow.sequence.assemblyId &&
          geometry.sequence.sequenceId === brushWindow.sequence.sequenceId &&
          brushWindow.start >= geometry.domain.start &&
          brushWindow.end <= geometry.domain.end;

        if (!sameTarget) {
          brushWindow = null;
          brushClearedReason =
            prevDatasetId !== prepared.datasetId || prevRevision !== prepared.revision
              ? "dataset-replaced"
              : prevGeometry.side !== geometry.side ||
                  prevGeometry.sequence?.sequenceId !== geometry.sequence?.sequenceId ||
                  prevGeometry.domain?.start !== geometry.domain?.start ||
                  prevGeometry.domain?.end !== geometry.domain?.end
                ? "region-changed"
                : "dataset-replaced";
        }
      }

      viewport?.setSurface(surface);
      viewport?.reconcileObservers(config.autoSize, surface.dpr);
      backend?.resize(surface);
      syncDom();
      requestRender();

      if (brushClearedReason !== null) {
        emitBrushChange(brushClearedReason);
      }

      const status = buildStatusSnapshot();
      emitStatusChange("update");
      for (const diag of currentDiagnostics) {
        if (disposed) break;
        emitDiagnostic(diag);
      }
      return okResult(status, currentDiagnostics);
    },

    setBrushWindow(
      window: DensityBrushRange | DensityBrushWindow | null,
      opts?: SetBrushWindowOptions,
    ): BrowserResult<DensityBrushWindow | null> {
      return setBrushWindowInternal(window, opts, "api");
    },

    getBrushWindow(): DensityBrushWindow | null {
      if (disposed || brushWindow === null) return null;
      return Object.freeze({
        ...brushWindow,
        sequence: Object.freeze({ ...brushWindow.sequence }),
      });
    },

    clearBrush(opts?: SetBrushWindowOptions): BrowserResult<null> {
      const res = setBrushWindowInternal(null, opts, "api");
      if (!res.ok) return res;
      return okResult(null, res.diagnostics);
    },

    getStatus(): DensityChartStatus {
      return buildStatusSnapshot();
    },

    resize(): BrowserResult<DensityChartStatus> {
      const blocked = guardWritable();
      if (blocked) return failResult([blocked]);
      const measured = validatedHost.measureSurface(config.explicitWidth, config.explicitHeight);
      return applyResize(measured, "resize", false);
    },

    exportSvg(opts?: DensitySvgExportOptions): BrowserResult<ChartSvgExportResult> {
      if (disposed) {
        return failResult([
          makeDiagnostic(
            "disposed-instance",
            "error",
            [],
            "Cannot export SVG from a disposed density chart instance.",
          ),
        ]);
      }
      if (backendPhase === "render-error") {
        return failResult([
          makeDiagnostic(
            "render-error",
            "error",
            [],
            "Cannot export SVG while density chart is in render-error state.",
          ),
        ]);
      }
      return exportDensitySvg({
        prepared,
        geometry,
        style: config.style,
        sequenceLabels: sequenceLabelOverrides,
        brushWindow,
        ...(opts !== undefined ? { options: opts } : {}),
      });
    },

    async exportPng(opts?: DensityPngExportOptions): Promise<BrowserResult<ChartPngExportResult>> {
      if (disposed) {
        return failResult([
          makeDiagnostic(
            "disposed-instance",
            "error",
            [],
            "Cannot export PNG from a disposed density chart instance.",
          ),
        ]);
      }
      if (backendPhase === "render-error") {
        return failResult([
          makeDiagnostic(
            "render-error",
            "error",
            [],
            "Cannot export PNG while density chart is in render-error state.",
          ),
        ]);
      }
      return exportDensityPng({
        ownerDocument: validatedHost.getOwnerDocument(),
        prepared,
        geometry,
        style: config.style,
        sequenceLabels: sequenceLabelOverrides,
        brushWindow,
        ...(opts !== undefined ? { options: opts } : {}),
      });
    },

    on<K extends keyof DensityChartEventMap>(
      event: K,
      listener: (payload: DensityChartEventMap[K]) => void,
    ): BrowserResult<() => void> {
      if (disposed) {
        return failResult([
          makeDiagnostic(
            "disposed-instance",
            "error",
            [],
            "Cannot subscribe to a disposed density chart instance.",
          ),
        ]);
      }
      if (event !== "brushchange" && event !== "statuschange" && event !== "diagnostic") {
        return failResult([
          makeDiagnostic("invalid-option", "error", ["event"], `Unknown event "${String(event)}".`),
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
      const set = listeners[event] as Set<(payload: DensityChartEventMap[K]) => void>;
      set.add(listener);
      return okResult(() => {
        set.delete(listener);
      });
    },

    dispose(): BrowserResult<null> {
      if (disposed) return okResult(null);
      if (notificationDepth > 0) {
        return failResult([
          makeDiagnostic(
            "reentrant-mutation",
            "error",
            [],
            "Cannot dispose density chart synchronously inside an event listener.",
          ),
        ]);
      }
      disposed = true;
      hoveredBinIndex = null;
      activeCandidateResource?.release();
      activeCandidateResource = null;
      listeners.brushchange.clear();
      listeners.statuschange.clear();
      listeners.diagnostic.clear();
      backend?.dispose();
      backend = null;
      viewport?.destroy();
      viewport = null;
      activeBackend = null;
      return okResult(null);
    },
  };

  const engine: DensityChartEngine = {
    instanceId,
    validatedHost,
    requestedBackend: backendPref,

    getLabel: () => config.label,
    getGeometry: () => geometry,
    getBrushWindow: () => brushWindow,
    isSnapToBins: () => config.snapToBins,
    isInNotification: () => notificationDepth > 0,

    asBackendStatePort(): BackendStatePort<DensityGeometry, DensityRenderFrameState> {
      return {
        readRenderSnapshot(): RenderSnapshot<DensityGeometry, DensityRenderFrameState> {
          return {
            disposed,
            generation,
            surface,
            geometry,
            frameState: buildFrameState(),
          };
        },
        isCurrentGeneration(gen: number): boolean {
          return !disposed && gen === generation;
        },
        completeBoot(outcome): {
          readonly shouldInitialRender: boolean;
          readonly generation: number;
        } {
          activeBackend = outcome.activeBackend;
          if (outcome.diagnostics.length > 0) {
            currentDiagnostics = [...currentDiagnostics, ...outcome.diagnostics];
          }
          if (activeBackend === null) {
            backendPhase = "render-error";
            lastErrorMessage =
              outcome.diagnostics[outcome.diagnostics.length - 1]?.message ??
              "Renderer initialization failed.";
            syncDom();
            return { shouldInitialRender: false, generation };
          }
          backendPhase = "ready";
          lastErrorMessage = null;
          syncDom();
          return {
            shouldInitialRender: geometry.status === "ready",
            generation,
          };
        },
        beginRecovery(reason: string): {
          readonly disposed: boolean;
          readonly surface: SurfaceMetrics;
        } {
          if (disposed) return { disposed: true, surface };
          backendPhase = "recovering";
          const diag = makeDiagnostic(
            "context-lost",
            "warning",
            [],
            `WebGL context lost: ${reason}`,
          );
          currentDiagnostics = [...currentDiagnostics, diag];
          emitDiagnostic(diag);
          syncDom();
          emitStatusChange("context-loss");
          return { disposed: false, surface };
        },
        completeRecovery(nextBackend: ActiveBackend): void {
          if (disposed) return;
          activeBackend = nextBackend;
          backendPhase = "ready";
          lastErrorMessage = null;
          syncDom();
          emitStatusChange("recovered-to-canvas");
        },
        enterRenderError(reason, priorDiagnostics, opts): void {
          if (disposed) return;
          if (opts.bumpGeneration) generation++;
          activeBackend = null;
          backendPhase = "render-error";
          lastErrorMessage = reason;
          const errDiag = makeDiagnostic("render-error", "error", [], reason);
          currentDiagnostics = [...priorDiagnostics, errDiag];
          emitDiagnostic(errDiag);
          syncDom();
          emitStatusChange("render-error");
        },
        markRenderUnavailable(): void {
          if (disposed) return;
          activeBackend = null;
          backendPhase = "render-error";
          syncDom();
        },
      };
    },

    handlePointerHover(cssX: number, cssY: number): void {
      if (disposed || geometry.status !== "ready" || backendPhase !== "ready") return;
      const hit = pickDensityBin(geometry, cssX, cssY);
      const nextIdx = hit ? hit.index : null;
      if (nextIdx !== hoveredBinIndex) {
        hoveredBinIndex = nextIdx;
        requestRender();
      }
      if (hit && viewport) {
        const seqName =
          geometry.sequence &&
          Object.hasOwn(
            mergedSequenceLabels,
            qualifiedSequenceKey(geometry.sequence.assemblyId, geometry.sequence.sequenceId),
          )
            ? mergedSequenceLabels[
                qualifiedSequenceKey(geometry.sequence.assemblyId, geometry.sequence.sequenceId)
              ]!
            : geometry.sequence && Object.hasOwn(mergedSequenceLabels, geometry.sequence.sequenceId)
              ? mergedSequenceLabels[geometry.sequence.sequenceId]!
              : (geometry.sequenceLabel ?? geometry.sequence?.sequenceId ?? geometry.side);
        viewport.showTooltip(formatDensityBinTooltip(hit, geometry, seqName, brushWindow), {
          x: cssX,
          y: cssY,
          boundsWidth: surface.width,
          boundsHeight: surface.height,
        });
      } else {
        viewport?.hideTooltip();
      }
    },

    handlePointerLeave(): void {
      if (disposed) return;
      viewport?.hideTooltip();
      if (hoveredBinIndex !== null) {
        hoveredBinIndex = null;
        requestRender();
      }
    },

    handleBrushPreview(range: DensityBrushRange | null): void {
      if (disposed || geometry.status !== "ready") return;
      const validated = validateBrushRangeAgainstGeometry(range, geometry);
      if (!validated.ok) return;
      if (!sameBrushWindow(brushWindow, validated.window)) {
        brushWindow = validated.window;
        syncDom();
        requestRender();
      }
    },

    handleBrushCommit(range: DensityBrushRange | null, reason: "pointer" | "keyboard"): void {
      if (disposed || geometry.status !== "ready") return;
      const validated = validateBrushRangeAgainstGeometry(range, geometry);
      if (!validated.ok) return;
      brushWindow = validated.window;
      syncDom();
      requestRender();
      emitBrushChange(reason);
    },

    handleViewportResize(reason: "resize-observer" | "dpr-change"): void {
      if (disposed || notificationDepth > 0) return;
      const measured = validatedHost.measureSurface(config.explicitWidth, config.explicitHeight);
      applyResize(measured, reason, false);
    },

    async boot(
      mountedViewport: DensityViewportPort,
      supervisor: RenderBackendPort<DensityGeometry>,
    ): Promise<BrowserResult<DensityChart>> {
      viewport = mountedViewport;
      backend = supervisor;
      viewport.setSurface(surface);
      syncDom();
      await supervisor.initialize();
      if (disposed) {
        return failResult([
          makeDiagnostic("disposed-instance", "error", [], "Chart disposed during initialization."),
        ]);
      }
      viewport.enableObservers(config.autoSize, surface.dpr);
      return okResult(publicChart, currentDiagnostics);
    },
  };

  return okResult(engine);
}
