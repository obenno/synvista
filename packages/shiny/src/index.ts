/**
 * Standard `htmlwidgets` and Shiny JavaScript bridge for SynVista (`@axonflux/synvista-shiny`).
 *
 * Bare ESM import is strictly free of browser/Shiny globals and emits zero `pixi.js`
 * types in `dist/**\/*.d.ts`.
 */
export { SYNVISTA_COLUMNAR_FORMAT, SYNVISTA_PROXY_MESSAGE_TYPE } from "./types.js";
export { packSynvistaColumnar, prepareSynvistaPayload, unpackSynvistaPayload } from "./columnar.js";
export { createLinkRegistry } from "./linking-registry.js";
export { DEFAULT_CHART_FACTORIES, createSynvistaWidget } from "./widget.js";
export { createSynvistaBridge } from "./shiny-bridge.js";
export type {
  AnySynvistaChart,
  AnySynvistaChartStatus,
  CircularWidgetOptions,
  ColumnarAnchorPairsTable,
  ColumnarAnnotationSetsTable,
  ColumnarAssembliesTable,
  ColumnarBlocksTable,
  ColumnarFeaturesTable,
  ColumnarMembershipsTable,
  ColumnarObservationsTable,
  ColumnarScoreDefinitionsTable,
  ColumnarSequencesTable,
  ColumnarSourceGroupsTable,
  ColumnarSourceMappingsTable,
  ColumnarSourcesTable,
  DeclarativeDensityMicroOptions,
  DeclarativeMacroDensityMicroOptions,
  DensityWidgetOptions,
  DotplotWidgetOptions,
  MicroWidgetOptions,
  ParallelWidgetOptions,
  SerializedInitialBrushStrategy,
  ShinyDiagnostic,
  ShinyDiagnosticCode,
  ShinyResult,
  ShinyRuntimeLike,
  SynvistaColumnarEnvelope,
  SynvistaDatasetInput,
  SynvistaLinkDeclaration,
  SynvistaProxyMessage,
  SynvistaViewType,
  SynvistaWidgetPayload,
} from "./types.js";
export type {
  LinkRegistryEntryInfo,
  LinkRegistryOptions,
  LinkRegistryStatus,
  RegisteredWidgetEntry,
  SynvistaLinkRegistry,
} from "./linking-registry.js";
export type {
  SynvistaChartFactories,
  SynvistaWidgetController,
  SynvistaWidgetControllerOptions,
} from "./widget.js";
export type {
  CreateWidgetOptions,
  HtmlWidgetDefinition,
  HtmlWidgetInstance,
  SynvistaBridge,
  SynvistaBridgeOptions,
} from "./shiny-bridge.js";
