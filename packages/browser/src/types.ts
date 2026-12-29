import type {
  BlockSelection,
  CircularArcAllocation,
  Diagnostic as CoreDiagnostic,
  PreparedDataset,
  SvgFontOptions,
  SyntenyDataset,
} from "@axonflux/synvista-core";

export type BackendPreference = "auto" | "canvas";

export type ActiveBackend = "pixi-webgl" | "canvas2d" | null;

export type ChartLifecycleState =
  "initializing" | "ready" | "suspended" | "recovering" | "render-error" | "disposed";

export type SelectionReason =
  | "pointer"
  | "keyboard"
  | "api"
  | "revision-refresh"
  | "block-removed"
  | "filtered-out"
  | "dataset-replaced";

export type BrowserDiagnosticCode =
  | CoreDiagnostic["code"]
  | "invalid-container"
  | "invalid-option"
  | "invalid-style"
  | "disposed-instance"
  | "reentrant-mutation"
  | "ineligible-block"
  | "revision-fingerprint-mismatch"
  | "superseded-update"
  | "candidate-prepare-failed"
  | "backend-init-failed"
  | "context-lost"
  | "render-failed"
  | "fallback-init-failed"
  | "fallback-render-failed"
  | "render-error"
  | "export-failed"
  | "listener-error";

export interface BrowserDiagnosticRecordRef {
  readonly collection: string;
  readonly index: number;
  readonly id?: string;
}

export interface BrowserDiagnostic {
  readonly code: BrowserDiagnosticCode;
  readonly severity: "error" | "warning";
  readonly path: readonly (string | number)[];
  readonly record?: BrowserDiagnosticRecordRef;
  readonly message: string;
}

export type BrowserResult<T> =
  | {
      readonly ok: true;
      readonly value: T;
      readonly diagnostics: readonly BrowserDiagnostic[];
    }
  | {
      readonly ok: false;
      readonly diagnostics: readonly BrowserDiagnostic[];
    };

/**
 * Supported color syntax: 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hexadecimal color strings.
 * Validated at runtime before creation or update commits.
 */
export interface ParallelChartColors {
  readonly forwardFill: string;
  readonly reverseFill: string;
  readonly unknownFill: string;
  readonly unknownStroke: string;
  readonly trackQueryFill: string;
  readonly trackSubjectFill: string;
  readonly trackStroke: string;
  /** Optional fill hex highlight for hovered ribbons (`null`/omitted keeps outline-only). */
  readonly hoverFill?: string | null;
  readonly hoverStroke: string;
  /** Optional fill hex highlight for selected ribbons (`null`/omitted keeps outline-only). */
  readonly selectedFill?: string | null;
  readonly selectedStroke: string;
  readonly backgroundColor: string;
}

export interface ParallelChartOptions {
  readonly dataset: SyntenyDataset | PreparedDataset;
  /** Accessible name for this chart instance (must be a non-empty string). */
  readonly label: string;
  /** Explicit height in CSS pixels (default: 400). */
  readonly height?: number;
  /** Explicit width in CSS pixels. When omitted, measured from the host container. */
  readonly width?: number;
  /** Observe host container size and DPR changes automatically (default: true). */
  readonly autoSize?: boolean;
  /** Optional explicit filter of block IDs to display (`null` displays all blocks). */
  readonly visibleBlockIds?: readonly string[] | null;
  /** Partial override of hex color tokens (`#RGB` or `#RRGGBB`). */
  readonly colors?: Partial<ParallelChartColors>;
  /** Ribbon fill opacity in `[0, 1]` (default: 0.6). */
  readonly opacity?: number;
  /** Shared horizontal margin in CSS pixels (default: 16). */
  readonly horizontalPadding?: number;
  /** Shared vertical margin in CSS pixels (default: 32). */
  readonly verticalPadding?: number;
  /** Explicit top reserved space in CSS pixels (overrides `verticalPadding`). */
  readonly topPadding?: number;
  /** Explicit bottom reserved space in CSS pixels (overrides `verticalPadding`). */
  readonly bottomPadding?: number;
  /** Shared inter-sequence gap in CSS pixels (default: 12). */
  readonly gap?: number;
  /** Sequence track height in CSS pixels (default: 12). */
  readonly trackHeight?: number;
  /** Sequence track rounded corner radius in CSS pixels (default: 0). */
  readonly trackCornerRadius?: number;
  /** Sequence track border stroke width in CSS pixels (default: 1). */
  readonly trackStrokeWidth?: number;
  /** Sequence track fill/stroke opacity in `[0, 1]` (default: 1). */
  readonly trackOpacity?: number;
  /** Pointer boundary hit tolerance in CSS pixels (default: 2). */
  readonly hitTolerance?: number;
  /** Minimum-width display outline width in CSS pixels for subpixel ribbons/tracks (default: 1). */
  readonly subpixelOutlineWidth?: number;
  /** Backend selection policy (`"auto"` uses PixiJS WebGL + Canvas 2D fallback; `"canvas"` uses Canvas 2D). */
  readonly backend?: BackendPreference;
  /** Optional sequence display label overrides keyed by `${assemblyId}\0${sequenceId}` or `sequenceId`. */
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  /** Whether to show interactive DOM controls below the canvas (default: true). */
  readonly showControls?: boolean;
  /** Whether to show semantic summary, details, and status text below the canvas (default: false). */
  readonly showSummary?: boolean;
  /** Whether to append `" (full)"` or `" (data)"` extent-basis suffixes to wide track labels (default: false). */
  readonly showExtentBasis?: boolean;
}

export interface ParallelChartUpdateOptions {
  readonly label?: string;
  readonly height?: number;
  readonly width?: number | null;
  readonly autoSize?: boolean;
  readonly visibleBlockIds?: readonly string[] | null;
  readonly colors?: Partial<ParallelChartColors>;
  readonly opacity?: number;
  readonly horizontalPadding?: number;
  readonly verticalPadding?: number;
  readonly topPadding?: number;
  readonly bottomPadding?: number;
  readonly gap?: number;
  readonly trackHeight?: number;
  readonly trackCornerRadius?: number;
  readonly trackStrokeWidth?: number;
  readonly trackOpacity?: number;
  readonly hitTolerance?: number;
  readonly subpixelOutlineWidth?: number;
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  readonly showControls?: boolean;
  readonly showSummary?: boolean;
  readonly showExtentBasis?: boolean;
}

export interface ParallelChartUpdateInput {
  readonly dataset?: SyntenyDataset | PreparedDataset;
  readonly options?: ParallelChartUpdateOptions;
}

export interface SelectionReference {
  readonly datasetId: string;
  readonly revision: string;
  readonly blockId: string;
}

export interface SelectionChangeEvent {
  readonly datasetId: string;
  readonly revision: string;
  readonly blockId: string | null;
  readonly reason: SelectionReason;
}

export type StatusChangeReason =
  | "update"
  | "resize"
  | "resize-observer"
  | "dpr-change"
  | "context-loss"
  | "recovered-to-canvas"
  | "render-error";

export interface StatusChangeEvent {
  readonly status: ChartStatus;
  readonly reason: StatusChangeReason;
}

export interface ChartEventMap {
  readonly selectionchange: SelectionChangeEvent;
  readonly statuschange: StatusChangeEvent;
  readonly diagnostic: BrowserDiagnostic;
}

export interface ChartStatus {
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
  readonly eligibleBlockCount: number;
  readonly emptyLabel: "No blocks" | "No available extents" | null;
  readonly diagnostics: readonly BrowserDiagnostic[];
}

export interface ChartSvgExportOptions {
  readonly title?: string;
  readonly description?: string;
  /** Hex color (`#RGB` / `#RRGGBB`), `"transparent"`, or `null` to omit background rect. Defaults to chart backgroundColor. */
  readonly background?: string | null;
  readonly font?: SvgFontOptions;
  /** Whether to include sequence text labels (default: true). */
  readonly includeLabels?: boolean;
  /** Whether to highlight the active block selection (default: true). */
  readonly includeSelection?: boolean;
  /** Whether to include radial ticks on circular charts (default: true). */
  readonly includeTicks?: boolean;
  /** Whether to include radial tick labels on circular charts (default: true). */
  readonly includeTickLabels?: boolean;
  /** Whether to append `" (full)"` or `" (data)"` extent-basis suffixes to macro track/arc labels (defaults to chart setting, or false). */
  readonly showExtentBasis?: boolean;
}

export interface ChartSvgExportResult {
  readonly svg: string;
  readonly width: number;
  readonly height: number;
}

export interface ChartPngExportOptions {
  /** Positive finite pixel scale multiplier (default: 2). */
  readonly scale?: number;
  /** Hex color (`#RGB` / `#RRGGBB`), `"transparent"`, or `null` for transparent background. Defaults to chart backgroundColor. */
  readonly background?: string | null;
  readonly font?: SvgFontOptions;
  /** Whether to draw crisp text labels (default: true). */
  readonly includeLabels?: boolean;
  /** Whether to highlight the active block selection (default: true). */
  readonly includeSelection?: boolean;
  /** Whether to draw radial ticks on circular charts (default: true). */
  readonly includeTicks?: boolean;
  /** Whether to draw radial tick labels on circular charts (default: true). */
  readonly includeTickLabels?: boolean;
  /** Whether to append `" (full)"` or `" (data)"` extent-basis suffixes to macro track/arc labels (defaults to chart setting, or false). */
  readonly showExtentBasis?: boolean;
}

export interface ChartPngExportResult {
  readonly blob: Blob;
  readonly width: number;
  readonly height: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly scale: number;
}

export interface ParallelChart {
  readonly instanceId: string;
  update(input: ParallelChartUpdateInput): Promise<BrowserResult<ChartStatus>>;
  selectBlock(blockId: string): BrowserResult<BlockSelection>;
  clearSelection(): BrowserResult<null>;
  getSelection(): SelectionReference | null;
  getStatus(): ChartStatus;
  resize(): BrowserResult<ChartStatus>;
  exportSvg(options?: ChartSvgExportOptions): BrowserResult<ChartSvgExportResult>;
  exportPng(options?: ChartPngExportOptions): Promise<BrowserResult<ChartPngExportResult>>;
  on<K extends keyof ChartEventMap>(
    event: K,
    listener: (payload: ChartEventMap[K]) => void,
  ): BrowserResult<() => void>;
  dispose(): BrowserResult<null>;
}

export type CircularChartColors = ParallelChartColors;

export interface CircularChartOptions {
  readonly dataset: SyntenyDataset | PreparedDataset;
  /** Accessible name for this chart instance (must be a non-empty string). */
  readonly label: string;
  /** Explicit height in CSS pixels (default: 400). */
  readonly height?: number;
  /** Explicit width in CSS pixels. When omitted, measured from the host container. */
  readonly width?: number;
  /** Observe host container size and DPR changes automatically (default: true). */
  readonly autoSize?: boolean;
  /** Angular allocation mode (`"shared-scale"` default, or `"half-circle"` for ShinySyn parity). */
  readonly arcAllocation?: CircularArcAllocation;
  /** Outer margin in CSS pixels around the outer arc radius for ticks and labels (default: 64). */
  readonly padding?: number;
  /** Radial thickness of sequence arcs in CSS pixels (default: 12; falls back to `trackHeight` if supplied). */
  readonly ringThickness?: number;
  /** Inter-sequence gap angle in radians (defaults to adaptive `5 / innerRadius`). */
  readonly gapAngle?: number;
  /** Inter-role gap angle in radians separating query and subject arc groups. */
  readonly roleGapAngle?: number;
  /** Clockwise starting angle in radians from 12 o'clock (default: 0). */
  readonly startAngle?: number;
  /** Approximate target number of radial base-pair ticks (default: 40; 0 disables ticks). */
  readonly tickTargetCount?: number;
  /** Optional explicit filter of block IDs to display (`null` displays all blocks). */
  readonly visibleBlockIds?: readonly string[] | null;
  /** Optional explicit ordered subset of query comparison sequence IDs (`null` displays all). */
  readonly querySequenceIds?: readonly string[] | null;
  /** Optional explicit ordered subset of subject comparison sequence IDs (`null` displays all). */
  readonly subjectSequenceIds?: readonly string[] | null;
  /** Partial override of hex color tokens (`#RGB` or `#RRGGBB`). */
  readonly colors?: Partial<CircularChartColors>;
  /** Chord fill opacity in `[0, 1]` (default: 0.6). */
  readonly opacity?: number;
  /** Optional alias compatible with `SHINYSYN_CHART_STYLE` spread (used if `ringThickness` omitted). */
  readonly trackHeight?: number;
  /** Optional alias compatible with `SHINYSYN_CHART_STYLE` spread (used as pixel arc gap if `gapAngle` omitted). */
  readonly gap?: number;
  /** Optional alias compatible with `SHINYSYN_CHART_STYLE` spread. */
  readonly trackCornerRadius?: number;
  /** Sequence arc border stroke width in CSS pixels (default: 1). */
  readonly trackStrokeWidth?: number;
  /** Sequence arc fill/stroke opacity in `[0, 1]` (default: 1). */
  readonly trackOpacity?: number;
  /** Pointer boundary hit tolerance in CSS pixels (default: 2). */
  readonly hitTolerance?: number;
  /** Minimum-width display outline width in CSS pixels for subpixel chords/arcs (default: 1). */
  readonly subpixelOutlineWidth?: number;
  /** Backend selection policy (`"auto"` uses PixiJS WebGL + Canvas 2D fallback; `"canvas"` uses Canvas 2D). */
  readonly backend?: BackendPreference;
  /** Optional sequence display label overrides keyed by `${assemblyId}\0${sequenceId}` or `sequenceId`. */
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  /** Whether to show interactive DOM controls below the canvas (default: true). */
  readonly showControls?: boolean;
  /** Whether to show semantic summary, details, and status text below the canvas (default: false). */
  readonly showSummary?: boolean;
  /** Whether to append `" (full)"` or `" (data)"` extent-basis suffixes to wide arc labels (default: false). */
  readonly showExtentBasis?: boolean;
}

export interface CircularChartUpdateOptions {
  readonly label?: string;
  readonly height?: number;
  readonly width?: number | null;
  readonly autoSize?: boolean;
  readonly arcAllocation?: CircularArcAllocation;
  readonly padding?: number;
  readonly ringThickness?: number;
  readonly gapAngle?: number | null;
  readonly roleGapAngle?: number | null;
  readonly startAngle?: number;
  readonly tickTargetCount?: number;
  readonly visibleBlockIds?: readonly string[] | null;
  readonly querySequenceIds?: readonly string[] | null;
  readonly subjectSequenceIds?: readonly string[] | null;
  readonly colors?: Partial<CircularChartColors>;
  readonly opacity?: number;
  readonly trackHeight?: number;
  readonly gap?: number;
  readonly trackCornerRadius?: number;
  readonly trackStrokeWidth?: number;
  readonly trackOpacity?: number;
  readonly hitTolerance?: number;
  readonly subpixelOutlineWidth?: number;
  readonly sequenceLabels?: Readonly<Record<string, string>>;
  readonly showControls?: boolean;
  readonly showSummary?: boolean;
  readonly showExtentBasis?: boolean;
}

export interface CircularChartUpdateInput {
  readonly dataset?: SyntenyDataset | PreparedDataset;
  readonly options?: CircularChartUpdateOptions;
}

export interface CircularChart {
  readonly instanceId: string;
  update(input: CircularChartUpdateInput): Promise<BrowserResult<ChartStatus>>;
  selectBlock(blockId: string): BrowserResult<BlockSelection>;
  clearSelection(): BrowserResult<null>;
  getSelection(): SelectionReference | null;
  getStatus(): ChartStatus;
  resize(): BrowserResult<ChartStatus>;
  exportSvg(options?: ChartSvgExportOptions): BrowserResult<ChartSvgExportResult>;
  exportPng(options?: ChartPngExportOptions): Promise<BrowserResult<ChartPngExportResult>>;
  on<K extends keyof ChartEventMap>(
    event: K,
    listener: (payload: ChartEventMap[K]) => void,
  ): BrowserResult<() => void>;
  dispose(): BrowserResult<null>;
}

export type {
  DotplotChart,
  DotplotChartColors,
  DotplotChartEventMap,
  DotplotChartOptions,
  DotplotChartPngExportOptions,
  DotplotChartStatus,
  DotplotChartSvgExportOptions,
  DotplotChartSvgExportResult,
  DotplotChartUpdateInput,
  DotplotChartUpdateOptions,
  DotplotLabelRotation,
  DotplotStatusChangeEvent,
  DotplotViewport,
  DotplotViewportChangeEvent,
  DotplotViewportReason,
  DotplotViewportRequest,
  DotplotVisiblePairIds,
  DotplotVisiblePairQuery,
  DotplotVisiblePairQueryOptions,
  DotplotVisiblePairRecord,
} from "./dotplot-types.js";
