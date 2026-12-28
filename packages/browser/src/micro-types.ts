import type {
  FeatureRef,
  MicroGlyphKind,
  MicroScaleMode,
  OneBestHitRequest,
  PreparedDataset,
  ReadonlyFeature,
  Region,
  RegionMode,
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
  SelectionReason,
  StatusChangeReason,
} from "./types.js";

export interface MicroChartColors {
  readonly forwardFeatureFill: string;
  readonly reverseFeatureFill: string;
  readonly unknownFeatureFill: string;
  readonly unknownFeatureStroke: string;
  readonly featureStroke: string;
  readonly forwardRibbonFill: string;
  readonly reverseRibbonFill: string;
  readonly unknownRibbonFill: string;
  readonly unknownRibbonStroke: string;
  readonly axisStroke: string;
  readonly tickLabelColor: string;
  readonly labelColor: string;
  readonly hoverStroke: string;
  readonly selectedStroke: string;
  readonly focusedFeatureFill: string;
  readonly focusedFeatureStroke: string;
  readonly backgroundColor: string;
}

export const DEFAULT_MICRO_CHART_COLORS: MicroChartColors = Object.freeze({
  forwardFeatureFill: "#af8dc3",
  reverseFeatureFill: "#7fbf7b",
  unknownFeatureFill: "#cbd5e1",
  unknownFeatureStroke: "#475569",
  featureStroke: "#64748b",
  forwardRibbonFill: "#10218b",
  reverseRibbonFill: "#10218b",
  unknownRibbonFill: "#94a3b8",
  unknownRibbonStroke: "#475569",
  axisStroke: "#808080",
  tickLabelColor: "#475569",
  labelColor: "#0f172a",
  hoverStroke: "#1e293b",
  selectedStroke: "#10218b",
  focusedFeatureFill: "#c86d58",
  focusedFeatureStroke: "#7f2d1d",
  backgroundColor: "#ffffff",
});

export const MICRO_COLOR_KEYS = Object.keys(DEFAULT_MICRO_CHART_COLORS) as ReadonlyArray<
  keyof MicroChartColors
>;

export interface ResolvedMicroChartStyle {
  readonly colors: MicroChartColors;
  readonly opacity: number;
  readonly hitTolerance: number;
  readonly subpixelOutlineWidth: number;
}

export interface MicroZoomState {
  readonly scale: number;
  readonly translateX: number;
  readonly minScale: number;
  readonly maxScale: number;
}

export type MicroZoomReason = "wheel" | "drag" | "api" | "reset" | "keyboard" | "center" | "update";

export interface MicroZoomChangeEvent extends MicroZoomState {
  readonly datasetId: string;
  readonly revision: string;
  readonly reason: MicroZoomReason;
}

export type MicroSelectionReference =
  | {
      readonly kind: "feature";
      readonly datasetId: string;
      readonly revision: string;
      readonly side: "query" | "subject";
      readonly feature: FeatureRef;
    }
  | {
      readonly kind: "pair";
      readonly datasetId: string;
      readonly revision: string;
      readonly pairId: string;
    };

export type MicroSelectionReason = SelectionReason | "feature-removed" | "pair-removed";

export interface MicroSelectionChangeEvent {
  readonly datasetId: string;
  readonly revision: string;
  readonly selection: MicroSelectionReference | null;
  readonly reason: MicroSelectionReason;
}

export interface MicroPairSelection {
  readonly datasetId: string;
  readonly revision: string;
  readonly pairId: string;
  readonly queryFeature: ReadonlyFeature;
  readonly subjectFeature: ReadonlyFeature;
  readonly orientation: "forward" | "reverse" | "unknown";
}

export interface MicroCenterOnFeatureOptions {
  /** Desired query window span in bp (defaults to current query region span). */
  readonly windowSpan?: number;
  /** Highlight the centered feature with focused styling (default: true). */
  readonly highlight?: boolean;
  /** Also select the centered feature (default: false). */
  readonly select?: boolean;
  /** Suppress public `focuschange` event emission (default: false). */
  readonly silent?: boolean;
  /** Reset horizontal zoom to 1x when centering (default: true). */
  readonly resetZoom?: boolean;
}

export interface MicroFocusChangeEvent {
  readonly datasetId: string;
  readonly revision: string;
  readonly feature: FeatureRef;
  readonly side: "query" | "subject";
  readonly queryRegion: Region;
  readonly subjectRegion: Region | null;
  readonly reason: "center-on-feature";
}

export interface MicroFocusResult {
  readonly feature: FeatureRef;
  readonly side: "query" | "subject";
  readonly queryRegion: Region;
  readonly subjectRegion: Region | null;
  readonly status: MicroChartStatus;
}

export interface MicroChartStatus {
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
  readonly scaleMode: MicroScaleMode;
  readonly glyph: MicroGlyphKind;
  readonly queryRegion: Region | null;
  readonly subjectRegion: Region | null;
  readonly subjectRegionDerived: boolean;
  readonly queryFeatureCount: number;
  readonly subjectFeatureCount: number;
  readonly ribbonCount: number;
  readonly zoom: MicroZoomState;
  readonly emptyLabel: "No features" | "No anchor pairs" | null;
  readonly diagnostics: readonly BrowserDiagnostic[];
}

export interface MicroStatusChangeEvent {
  readonly status: MicroChartStatus;
  readonly reason: StatusChangeReason;
}

export interface MicroChartEventMap {
  readonly selectionchange: MicroSelectionChangeEvent;
  readonly focuschange: MicroFocusChangeEvent;
  readonly zoomchange: MicroZoomChangeEvent;
  readonly statuschange: MicroStatusChangeEvent;
  readonly diagnostic: BrowserDiagnostic;
}

export interface MicroChartOptions {
  readonly dataset: SyntenyDataset | PreparedDataset;
  /** Accessible name for this chart instance (must be a non-empty string). */
  readonly label: string;
  /** Explicit query genomic interval (`[start, end)`). */
  readonly queryRegion: Region;
  /** Optional explicit subject genomic interval (`null`/omitted auto-derives from matched pairs). */
  readonly subjectRegion?: Region | null;
  /** Interval inclusion rule (`"contained"` default or `"overlap"`). */
  readonly regionMode?: RegionMode;
  /** Optional explicit filter of anchor pair IDs (`null` includes all matched pairs). */
  readonly pairIds?: readonly string[] | null;
  /** Opt-in one-best-hit reduction delegating to `@axonflux/synvista-core` `reduceOneBestHit`. */
  readonly oneBestHit?: OneBestHitRequest | null;
  /** Track scaling mode (`"independent"` default or `"shared"`). */
  readonly scaleMode?: MicroScaleMode;
  /** Fractional padding added to each track domain (default: 0.02). */
  readonly domainPaddingFraction?: number;
  /** Feature glyph style (`"arrow"` default with narrow/unknown rect fallback, or `"rect"`). */
  readonly glyph?: MicroGlyphKind;
  /** Minimum pixel width for directional arrow polygons before falling back to rect (default: 8). */
  readonly minArrowWidth?: number;
  /** Explicit height in CSS pixels (default: 320). */
  readonly height?: number;
  /** Explicit width in CSS pixels. When omitted, measured from the host container. */
  readonly width?: number;
  /** Observe host container size and DPR changes automatically (default: true). */
  readonly autoSize?: boolean;
  /** Horizontal margin in CSS pixels (default: 24). */
  readonly horizontalPadding?: number;
  /** Top reserved margin in CSS pixels (default: 44). */
  readonly topPadding?: number;
  /** Bottom reserved margin in CSS pixels (default: 44). */
  readonly bottomPadding?: number;
  /** Feature track height in CSS pixels (default: 16). */
  readonly trackHeight?: number;
  /** Target tick count per track axis (default: 6; 0 disables ticks). */
  readonly tickTargetCount?: number;
  /** Ribbon fill opacity in `[0, 1]` (default: 0.6). */
  readonly opacity?: number;
  /** Pointer boundary hit tolerance in CSS pixels (default: 2). */
  readonly hitTolerance?: number;
  /** Minimum display outline width for subpixel elements (default: 1). */
  readonly subpixelOutlineWidth?: number;
  /** Configurable horizontal zoom extent `[minScale, maxScale]` (default: `[1, 10]`). */
  readonly zoomExtent?: readonly [number, number];
  /** Partial override of hex color tokens (`#RGB` or `#RRGGBB`). */
  readonly colors?: Partial<MicroChartColors>;
  /** Backend selection policy (`"auto"` or `"canvas"`). */
  readonly backend?: BackendPreference;
  /** Optional sequence display label overrides keyed by `${assemblyId}\0${sequenceId}` or `sequenceId`. */
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  /** Whether to show interactive selection and zoom controls below the canvas (default: true). */
  readonly showControls?: boolean;
  /** Whether to show selection details and status text below the canvas (default: false). */
  readonly showSummary?: boolean;
}

export interface MicroChartUpdateOptions {
  readonly label?: string;
  readonly queryRegion?: Region;
  readonly subjectRegion?: Region | null;
  readonly regionMode?: RegionMode;
  readonly pairIds?: readonly string[] | null;
  readonly oneBestHit?: OneBestHitRequest | null;
  readonly scaleMode?: MicroScaleMode;
  readonly domainPaddingFraction?: number;
  readonly glyph?: MicroGlyphKind;
  readonly minArrowWidth?: number;
  readonly height?: number;
  readonly width?: number | null;
  readonly autoSize?: boolean;
  readonly horizontalPadding?: number;
  readonly topPadding?: number;
  readonly bottomPadding?: number;
  readonly trackHeight?: number;
  readonly tickTargetCount?: number;
  readonly opacity?: number;
  readonly hitTolerance?: number;
  readonly subpixelOutlineWidth?: number;
  readonly zoomExtent?: readonly [number, number];
  readonly colors?: Partial<MicroChartColors>;
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  readonly showControls?: boolean;
  readonly showSummary?: boolean;
}

export interface MicroChartUpdateInput {
  readonly dataset?: SyntenyDataset | PreparedDataset;
  readonly options?: MicroChartUpdateOptions;
}

export interface MicroChart {
  readonly instanceId: string;
  update(input: MicroChartUpdateInput): Promise<BrowserResult<MicroChartStatus>>;
  selectFeature(featureRef: FeatureRef): BrowserResult<ReadonlyFeature>;
  selectPair(pairId: string): BrowserResult<MicroPairSelection>;
  clearSelection(): BrowserResult<null>;
  getSelection(): MicroSelectionReference | null;
  centerOnFeature(
    featureRef: FeatureRef,
    options?: MicroCenterOnFeatureOptions,
  ): BrowserResult<MicroFocusResult>;
  getFocusedFeature(): FeatureRef | null;
  clearFocus(): BrowserResult<null>;
  setZoom(zoom: {
    readonly scale: number;
    readonly translateX?: number;
  }): BrowserResult<MicroZoomState>;
  resetZoom(): BrowserResult<MicroZoomState>;
  getZoom(): MicroZoomState;
  getStatus(): MicroChartStatus;
  resize(): BrowserResult<MicroChartStatus>;
  exportSvg(options?: ChartSvgExportOptions): BrowserResult<ChartSvgExportResult>;
  exportPng(options?: ChartPngExportOptions): Promise<BrowserResult<ChartPngExportResult>>;
  on<K extends keyof MicroChartEventMap>(
    event: K,
    listener: (payload: MicroChartEventMap[K]) => void,
  ): BrowserResult<() => void>;
  dispose(): BrowserResult<null>;
}

/** Internal frame state passed to microsynteny renderer adapters (never exported publicly). */
export interface MicroRenderFrameState {
  readonly hoveredFeature: FeatureRef | null;
  readonly selectedFeature: FeatureRef | null;
  readonly focusedFeature: FeatureRef | null;
  readonly hoveredPairId: string | null;
  readonly selectedPairId: string | null;
  readonly zoom: MicroZoomState;
  readonly style: ResolvedMicroChartStyle;
  readonly generation: number;
}
