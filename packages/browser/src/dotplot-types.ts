import type {
  DotplotColorBy,
  DotplotDomain,
  DotplotLabelRotation,
  DotplotOneBestHitOptions,
  DotplotScoreRange,
  DotplotSvgOverflowPolicy,
  PreparedDataset,
  ReadonlyBlock,
  ReadonlyFeature,
  SvgFontOptions,
  SyntenyDataset,
} from "@axonflux/synvista-core";

export type { DotplotLabelRotation };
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

export interface DotplotChartColors {
  readonly pointFill: string;
  readonly forwardFill: string;
  readonly reverseFill: string;
  readonly unknownFill: string;
  readonly scoreLowFill: string;
  readonly scoreHighFill: string;
  readonly unscoredFill: string;
  readonly gridlineStroke: string;
  readonly frameStroke: string;
  readonly backgroundColor: string;
  readonly labelColor: string;
  readonly emptyLabelColor: string;
  readonly brushFill: string;
  readonly brushStroke: string;
  readonly hoverFill: string;
  readonly hoverStroke: string;
}

export const DOTPLOT_COLOR_KEYS = [
  "pointFill",
  "forwardFill",
  "reverseFill",
  "unknownFill",
  "scoreLowFill",
  "scoreHighFill",
  "unscoredFill",
  "gridlineStroke",
  "frameStroke",
  "backgroundColor",
  "labelColor",
  "emptyLabelColor",
  "brushFill",
  "brushStroke",
  "hoverFill",
  "hoverStroke",
] as const;

export const DEFAULT_DOTPLOT_COLORS: DotplotChartColors = Object.freeze({
  pointFill: "#2563eb",
  forwardFill: "#3b82f6",
  reverseFill: "#ef4444",
  unknownFill: "#8b5cf6",
  scoreLowFill: "#60a5fa",
  scoreHighFill: "#dc2626",
  unscoredFill: "#94a3b8",
  gridlineStroke: "#cbd5e1",
  frameStroke: "#334155",
  backgroundColor: "#ffffff",
  labelColor: "#0f172a",
  emptyLabelColor: "#475569",
  brushFill: "#3b82f6",
  brushStroke: "#1d4ed8",
  hoverFill: "#f59e0b",
  hoverStroke: "#0f172a",
});

export interface DotplotChartOptions {
  readonly dataset: SyntenyDataset | PreparedDataset;
  /** Accessible name for this chart instance (must be a non-empty string). */
  readonly label: string;
  /** Explicit height in CSS pixels (default: 480). */
  readonly height?: number;
  /** Explicit width in CSS pixels. When omitted, measured from the host container. */
  readonly width?: number;
  /** Observe host container size and DPR changes automatically (default: true). */
  readonly autoSize?: boolean;
  readonly paddingTop?: number;
  readonly paddingRight?: number;
  readonly paddingBottom?: number;
  readonly paddingLeft?: number;
  readonly pointRadius?: number;
  readonly opacity?: number;
  /** Pointer nearest-pair hover search radius in CSS pixels (default: 10). */
  readonly hitTolerance?: number;
  readonly xDomain?: DotplotDomain | null;
  readonly yDomain?: DotplotDomain | null;
  readonly querySequenceIds?: readonly string[] | null;
  readonly subjectSequenceIds?: readonly string[] | null;
  readonly sourceId?: string | null;
  readonly tag?: string | null;
  readonly blockIds?: readonly string[] | null;
  readonly inBlockOnly?: boolean;
  readonly oneBestHit?: DotplotOneBestHitOptions | null;
  readonly colorBy?: DotplotColorBy;
  readonly scoreDefinitionId?: string | null;
  readonly scoreRange?: DotplotScoreRange | null;
  readonly colors?: Partial<DotplotChartColors>;
  readonly backend?: BackendPreference;
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  /** Whether to show interactive viewport bounds and reset controls below the canvas (default: true). */
  readonly showControls?: boolean;
  /** Whether to show viewport summary and status text below the canvas (default: false). */
  readonly showSummary?: boolean;
  /** Axis label rotation strategy: `"auto"` (default) rotates/truncates colliding labels and expands margins; `"none"` keeps horizontal X and vertical Y. */
  readonly labelRotation?: DotplotLabelRotation;
}

export interface DotplotChartUpdateOptions {
  readonly label?: string;
  readonly height?: number;
  readonly width?: number | null;
  readonly autoSize?: boolean;
  readonly paddingTop?: number;
  readonly paddingRight?: number;
  readonly paddingBottom?: number;
  readonly paddingLeft?: number;
  readonly pointRadius?: number;
  readonly opacity?: number;
  readonly hitTolerance?: number;
  readonly xDomain?: DotplotDomain | null;
  readonly yDomain?: DotplotDomain | null;
  readonly querySequenceIds?: readonly string[] | null;
  readonly subjectSequenceIds?: readonly string[] | null;
  readonly sourceId?: string | null;
  readonly tag?: string | null;
  readonly blockIds?: readonly string[] | null;
  readonly inBlockOnly?: boolean;
  readonly oneBestHit?: DotplotOneBestHitOptions | null;
  readonly colorBy?: DotplotColorBy;
  readonly scoreDefinitionId?: string | null;
  readonly scoreRange?: DotplotScoreRange | null;
  readonly colors?: Partial<DotplotChartColors>;
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  readonly showControls?: boolean;
  readonly showSummary?: boolean;
  readonly labelRotation?: DotplotLabelRotation;
}

export interface DotplotChartUpdateInput {
  readonly dataset?: SyntenyDataset | PreparedDataset;
  readonly options?: DotplotChartUpdateOptions;
}

export interface DotplotViewportRequest {
  readonly xDomain?: DotplotDomain | null;
  readonly yDomain?: DotplotDomain | null;
}

export interface DotplotViewport {
  readonly datasetId: string;
  readonly revision: string;
  readonly fullXDomain: DotplotDomain;
  readonly fullYDomain: DotplotDomain;
  readonly xDomain: DotplotDomain;
  readonly yDomain: DotplotDomain;
  readonly isZoomed: boolean;
  readonly totalFilteredPairs: number;
  readonly visiblePairCount: number;
}

export type DotplotViewportReason = "brush" | "reset" | "double-click" | "api" | "update";

export interface DotplotViewportChangeEvent {
  readonly datasetId: string;
  readonly revision: string;
  readonly xDomain: DotplotDomain;
  readonly yDomain: DotplotDomain;
  readonly isZoomed: boolean;
  readonly totalFilteredPairs: number;
  readonly visiblePairCount: number;
  readonly reason: DotplotViewportReason;
}

export interface DotplotVisiblePairIds {
  readonly datasetId: string;
  readonly revision: string;
  readonly pairIds: readonly string[];
  readonly totalVisible: number;
  readonly truncated: boolean;
}

export interface DotplotVisiblePairQueryOptions {
  readonly offset?: number;
  readonly limit?: number;
}

export interface DotplotVisiblePairRecord {
  readonly pairId: string;
  readonly queryFeature: ReadonlyFeature;
  readonly subjectFeature: ReadonlyFeature;
  readonly queryMidpoint: number;
  readonly subjectMidpoint: number;
  readonly accumulatedX: number;
  readonly accumulatedY: number;
  readonly orientation: ReadonlyBlock["orientation"];
  readonly blockId: string | null;
  readonly score: number | null;
}

export interface DotplotVisiblePairQuery {
  readonly datasetId: string;
  readonly revision: string;
  readonly pairs: readonly DotplotVisiblePairRecord[];
  readonly totalVisible: number;
  readonly offset: number;
  readonly truncated: boolean;
}

export interface DotplotChartStatus {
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
  readonly colorBy: DotplotColorBy;
  readonly isZoomed: boolean;
  readonly totalFilteredPairs: number;
  readonly visiblePairCount: number;
  readonly emptyLabel: "No anchor pairs" | "No visible pairs" | "No available extents" | null;
  readonly diagnostics: readonly BrowserDiagnostic[];
}

export interface DotplotStatusChangeEvent {
  readonly status: DotplotChartStatus;
  readonly reason: StatusChangeReason;
}

export interface DotplotChartEventMap {
  readonly viewportchange: DotplotViewportChangeEvent;
  readonly statuschange: DotplotStatusChangeEvent;
  readonly diagnostic: BrowserDiagnostic;
}

export interface DotplotChartSvgExportOptions {
  readonly title?: string;
  readonly description?: string;
  readonly background?: string | null;
  readonly font?: SvgFontOptions;
  readonly includeLabels?: boolean;
  readonly includeGridlines?: boolean;
  readonly maxVectorPoints?: number;
  readonly overflowPolicy?: DotplotSvgOverflowPolicy;
  readonly labelRotation?: DotplotLabelRotation;
}

export interface DotplotChartSvgExportResult extends ChartSvgExportResult {
  readonly totalPoints: number;
  readonly emittedPoints: number;
  readonly truncated: boolean;
}

export interface DotplotChartPngExportOptions {
  readonly scale?: number;
  readonly background?: string | null;
  readonly font?: SvgFontOptions;
  readonly includeLabels?: boolean;
  readonly includeGridlines?: boolean;
  readonly labelRotation?: DotplotLabelRotation;
}

export interface DotplotChart {
  readonly instanceId: string;
  update(input: DotplotChartUpdateInput): Promise<BrowserResult<DotplotChartStatus>>;
  getViewport(): DotplotViewport;
  setViewport(viewport: DotplotViewportRequest): BrowserResult<DotplotViewport>;
  resetZoom(): BrowserResult<DotplotViewport>;
  getVisiblePairIds(limit?: number): BrowserResult<DotplotVisiblePairIds>;
  queryVisiblePairs(
    options?: DotplotVisiblePairQueryOptions,
  ): BrowserResult<DotplotVisiblePairQuery>;
  getStatus(): DotplotChartStatus;
  resize(): BrowserResult<DotplotChartStatus>;
  exportSvg(options?: DotplotChartSvgExportOptions): BrowserResult<DotplotChartSvgExportResult>;
  exportPng(options?: DotplotChartPngExportOptions): Promise<BrowserResult<ChartPngExportResult>>;
  on<K extends keyof DotplotChartEventMap>(
    event: K,
    listener: (payload: DotplotChartEventMap[K]) => void,
  ): BrowserResult<() => void>;
  dispose(): BrowserResult<null>;
}
