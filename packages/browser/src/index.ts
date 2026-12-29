/**
 * Browser visualization package for SynVista (`@axonflux/synvista-browser`).
 *
 * Defers browser DOM, Canvas, and PixiJS WebGL access until `createParallelChart(...)`
 * executes so bare ESM import stays strictly free of browser globals.
 */
export { createParallelChart } from "./chart.js";
export { createCircularChart } from "./circular-chart.js";
export { createDensityChart } from "./density-chart.js";
export { DEFAULT_DENSITY_COLORS } from "./density-validation.js";
export { createMicroChart } from "./micro-chart.js";
export { DEFAULT_MICRO_CHART_COLORS } from "./micro-types.js";
export { createDotplotChart } from "./dotplot-chart.js";
export { DEFAULT_DOTPLOT_COLORS } from "./dotplot-types.js";
export { linkDensityMicro, linkMacroDensityMicro } from "./linking.js";
export { downloadBlob } from "./export.js";
export {
  DEFAULT_CHART_COLORS,
  HEX_COLOR_PATTERN,
  SHINYSYN_CHART_COLORS,
  SHINYSYN_CHART_STYLE,
} from "./validation.js";
export type {
  MicroCenterOnFeatureOptions,
  MicroChart,
  MicroChartColors,
  MicroChartEventMap,
  MicroChartOptions,
  MicroChartStatus,
  MicroChartUpdateInput,
  MicroChartUpdateOptions,
  MicroFocusChangeEvent,
  MicroFocusResult,
  MicroPairSelection,
  MicroSelectionChangeEvent,
  MicroSelectionReason,
  MicroSelectionReference,
  MicroStatusChangeEvent,
  MicroZoomChangeEvent,
  MicroZoomReason,
  MicroZoomState,
} from "./micro-types.js";
export type {
  ActiveBackend,
  BackendPreference,
  BrowserDiagnostic,
  BrowserDiagnosticCode,
  BrowserDiagnosticRecordRef,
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
  ParallelChart,
  ParallelChartColors,
  ParallelChartOptions,
  ParallelChartUpdateInput,
  ParallelChartUpdateOptions,
  SelectionChangeEvent,
  SelectionReason,
  SelectionReference,
  StatusChangeEvent,
  StatusChangeReason,
} from "./types.js";
export type {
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
  DensityStatusChangeEvent,
  DensitySvgExportOptions,
  SetBrushWindowOptions,
} from "./density-types.js";
export type {
  CrossViewLink,
  DensityBrushClearBehavior,
  InitialBrushContext,
  InitialBrushStrategy,
  LinkableDensityChart,
  LinkableMacroChart,
  LinkableMicroChart,
  LinkDatasetSource,
  LinkDensityMicroOptions,
  LinkDiagnosticContext,
  LinkDiagnosticHandler,
  LinkDiagnosticOperation,
  LinkDiagnosticSource,
  LinkMacroDensityMicroOptions,
  MacroDeselectBehavior,
  MacroSelectionMode,
} from "./linking.js";
