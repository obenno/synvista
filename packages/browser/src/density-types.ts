import type {
  DensityBinningOptions,
  DensityDisplayMode,
  DensityMetric,
  GeometrySide,
  PreparedDataset,
  Region,
  RegionMode,
  SequenceRef,
  SyntenyDataset,
} from "@axonflux/synvista-core";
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

export interface DensityChartColors {
  readonly backgroundColor: string;
  readonly emptyBinFill: string;
  readonly heatmapLow: string;
  readonly heatmapHigh: string;
  readonly barFill: string;
  readonly barStroke: string;
  readonly plotBorder: string;
  readonly axisColor: string;
  readonly labelColor: string;
  readonly tickLabelColor: string;
  readonly brushFill: string;
  readonly brushStroke: string;
  readonly hoverStroke: string;
  readonly emptyLabelColor: string;
}

export interface DensityBrushRange {
  readonly start: number;
  readonly end: number;
}

export interface DensityBrushWindow {
  readonly side: GeometrySide;
  readonly sequence: SequenceRef;
  readonly start: number;
  readonly end: number;
}

export interface SetBrushWindowOptions {
  readonly silent?: boolean;
}

export type DensityBrushChangeReason =
  "pointer" | "keyboard" | "api" | "region-changed" | "dataset-replaced";

export interface DensityBrushChangeEvent {
  readonly datasetId: string;
  readonly revision: string;
  readonly window: DensityBrushWindow | null;
  readonly reason: DensityBrushChangeReason;
}

export interface DensityChartStatus {
  readonly instanceId: string;
  readonly label: string;
  readonly state: ChartLifecycleState;
  readonly requestedBackend: BackendPreference;
  readonly activeBackend: ActiveBackend;
  readonly datasetId: string | null;
  readonly revision: string | null;
  readonly generation: number;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly side: GeometrySide;
  readonly sequence: SequenceRef | null;
  readonly domain: DensityBrushRange | null;
  readonly metric: DensityMetric;
  readonly displayMode: DensityDisplayMode;
  readonly binCount: number;
  readonly totalCount: number;
  readonly maxCount: number;
  readonly emptyLabel: "No available extents" | null;
  readonly diagnostics: readonly BrowserDiagnostic[];
}

export interface DensityStatusChangeEvent {
  readonly status: DensityChartStatus;
  readonly reason: StatusChangeReason;
}

export interface DensityChartEventMap {
  readonly brushchange: DensityBrushChangeEvent;
  readonly statuschange: DensityStatusChangeEvent;
  readonly diagnostic: BrowserDiagnostic;
}

export interface DensitySvgExportOptions extends ChartSvgExportOptions {
  /** Whether to draw the active brush selection overlay in exported SVG (default: true). */
  readonly includeBrush?: boolean;
}

export interface DensityPngExportOptions extends ChartPngExportOptions {
  /** Whether to draw the active brush selection overlay in exported PNG (default: true). */
  readonly includeBrush?: boolean;
}

export interface DensityChartOptions {
  readonly dataset: SyntenyDataset | PreparedDataset;
  /** Accessible name for this density chart instance (must be a non-empty string). */
  readonly label: string;
  /** Explicit height in CSS pixels (default: 120). */
  readonly height?: number;
  /** Explicit width in CSS pixels. When omitted, measured from host container. */
  readonly width?: number;
  /** Observe host container size and DPR changes automatically (default: true). */
  readonly autoSize?: boolean;
  /** Target comparison side (`"query"` default or `"subject"`). */
  readonly side?: GeometrySide;
  /** Target reference sequence on `side` (uses displayDomain if `region` omitted). */
  readonly sequence?: SequenceRef;
  /** Explicit genomic interval on `side` to bin. */
  readonly region?: Region;
  /** Feature selection mode for the target region (`"contained"` default or `"overlap"`). */
  readonly regionMode?: RegionMode;
  /** Optional opposite-side region filter for `metric: "anchor-count"`. */
  readonly pairedRegion?: Region | null;
  /** Feature selection mode for `pairedRegion`. */
  readonly pairedRegionMode?: RegionMode;
  /** Optional anchor pair ID subset filter for `metric: "anchor-count"`. */
  readonly pairIds?: readonly string[] | null;
  /** Binning metric (`"feature-count"` default or `"anchor-count"`). */
  readonly metric?: DensityMetric;
  /** Visual display mode (`"heatmap"` default or `"bars"`). */
  readonly displayMode?: DensityDisplayMode;
  /** Binning strategy (`auto` default, `fixed-count`, or `fixed-size`). */
  readonly binning?: DensityBinningOptions;
  /** Whether pointer/keyboard brush interactions snap to bin boundaries (default: false). */
  readonly snapToBins?: boolean;
  /** Optional initial brush window in `[domain.start, domain.end]`. */
  readonly initialBrush?: DensityBrushRange | null;
  /** Partial override of hex color tokens (`#RGB` or `#RRGGBB`). */
  readonly colors?: Partial<DensityChartColors>;
  /** Translucent fill opacity for the active brush overlay in `[0, 1]` (default: 0.22). */
  readonly brushOpacity?: number;
  /** Horizontal plot padding in CSS pixels (default: 16). */
  readonly horizontalPadding?: number;
  /** Top plot padding in CSS pixels (default: 22). */
  readonly topPadding?: number;
  /** Bottom plot padding in CSS pixels (default: 8). */
  readonly bottomPadding?: number;
  /** Reserved height for the horizontal genomic axis in CSS pixels (default: 24). */
  readonly axisHeight?: number;
  /** Approximate target number of horizontal base-pair ticks (default: 6; 0 disables ticks). */
  readonly tickTargetCount?: number;
  /** Gap between adjacent bars in `"bars"` display mode in CSS pixels (default: 1). */
  readonly barGap?: number;
  /** Backend selection policy (`"auto"` uses PixiJS WebGL + Canvas 2D fallback; `"canvas"` uses Canvas 2D). */
  readonly backend?: BackendPreference;
  /** Optional sequence display label overrides keyed by `${assemblyId}\0${sequenceId}` or `sequenceId`. */
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  /** Whether to show interactive brush controls below the canvas (default: true). */
  readonly showControls?: boolean;
  /** Whether to show brush summary, interaction hint, and status text below the canvas (default: false). */
  readonly showSummary?: boolean;
}

export interface DensityChartUpdateOptions {
  readonly label?: string;
  readonly height?: number;
  readonly width?: number | null;
  readonly autoSize?: boolean;
  readonly side?: GeometrySide;
  readonly sequence?: SequenceRef | null;
  readonly region?: Region | null;
  readonly regionMode?: RegionMode;
  readonly pairedRegion?: Region | null;
  readonly pairedRegionMode?: RegionMode;
  readonly pairIds?: readonly string[] | null;
  readonly metric?: DensityMetric;
  readonly displayMode?: DensityDisplayMode;
  readonly binning?: DensityBinningOptions;
  readonly snapToBins?: boolean;
  readonly colors?: Partial<DensityChartColors>;
  readonly brushOpacity?: number;
  readonly horizontalPadding?: number;
  readonly topPadding?: number;
  readonly bottomPadding?: number;
  readonly axisHeight?: number;
  readonly tickTargetCount?: number;
  readonly barGap?: number;
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  readonly showControls?: boolean;
  readonly showSummary?: boolean;
}

export interface DensityChartUpdateInput {
  readonly dataset?: SyntenyDataset | PreparedDataset;
  readonly options?: DensityChartUpdateOptions;
}

export interface DensityChart {
  readonly instanceId: string;
  update(input: DensityChartUpdateInput): Promise<BrowserResult<DensityChartStatus>>;
  setBrushWindow(
    window: DensityBrushRange | DensityBrushWindow | null,
    options?: SetBrushWindowOptions,
  ): BrowserResult<DensityBrushWindow | null>;
  getBrushWindow(): DensityBrushWindow | null;
  clearBrush(options?: SetBrushWindowOptions): BrowserResult<null>;
  getStatus(): DensityChartStatus;
  resize(): BrowserResult<DensityChartStatus>;
  exportSvg(options?: DensitySvgExportOptions): BrowserResult<ChartSvgExportResult>;
  exportPng(options?: DensityPngExportOptions): Promise<BrowserResult<ChartPngExportResult>>;
  on<K extends keyof DensityChartEventMap>(
    event: K,
    listener: (payload: DensityChartEventMap[K]) => void,
  ): BrowserResult<() => void>;
  dispose(): BrowserResult<null>;
}

export interface ResolvedDensityStyle {
  readonly colors: DensityChartColors;
  readonly brushOpacity: number;
}

export interface DensityRenderFrameState {
  readonly hoveredBinIndex: number | null;
  readonly brushWindow: DensityBrushWindow | null;
  readonly style: ResolvedDensityStyle;
  readonly generation: number;
}
