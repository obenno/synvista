import type {
  BlockMetric,
  ComparisonRole,
  Diagnostic as CoreDiagnostic,
  FeatureRef,
  GeometrySide,
  MicroGlyphKind,
  MicroScaleMode,
  ObservationScore,
  OneBestHitRequest,
  PreparedDataset,
  Provenance,
  Region,
  RegionMode,
  SyntenyDataset,
} from "@axonflux/synvista-core";
import type {
  BrowserDiagnostic,
  BrowserDiagnosticCode,
  BrowserDiagnosticRecordRef,
  ChartStatus,
  CircularChart,
  CircularChartOptions,
  DensityBrushClearBehavior,
  DensityBrushRange,
  DensityBrushWindow,
  DensityChart,
  DensityChartOptions,
  DensityChartStatus,
  DotplotChart,
  DotplotChartOptions,
  DotplotChartStatus,
  DotplotViewportRequest,
  MacroDeselectBehavior,
  MacroSelectionMode,
  MicroCenterOnFeatureOptions,
  MicroChart,
  MicroChartOptions,
  MicroChartStatus,
  ParallelChart,
  ParallelChartOptions,
} from "@axonflux/synvista-browser";

export const SYNVISTA_COLUMNAR_FORMAT = "synvista-columnar/1" as const;
export const SYNVISTA_PROXY_MESSAGE_TYPE = "synvista:proxy" as const;

export type SynvistaViewType = "parallel" | "circular" | "density" | "micro" | "dotplot";

export type AnySynvistaChart =
  ParallelChart | CircularChart | DensityChart | MicroChart | DotplotChart;

export type AnySynvistaChartStatus =
  ChartStatus | DensityChartStatus | MicroChartStatus | DotplotChartStatus;

export type ShinyDiagnosticCode =
  | BrowserDiagnosticCode
  | "invalid-payload"
  | "unsupported-envelope"
  | "column-length-mismatch"
  | "invalid-column"
  | "unsupported-view"
  | "unknown-widget"
  | "unsupported-action"
  | "invalid-proxy-message"
  | "link-error";

export interface ShinyDiagnostic {
  readonly code: ShinyDiagnosticCode;
  readonly severity: "error" | "warning";
  readonly path: readonly (string | number)[];
  readonly record?: BrowserDiagnosticRecordRef;
  readonly message: string;
}

export type ShinyResult<T> =
  | {
      readonly ok: true;
      readonly value: T;
      readonly diagnostics: readonly ShinyDiagnostic[];
    }
  | {
      readonly ok: false;
      readonly diagnostics: readonly ShinyDiagnostic[];
    };

export function makeShinyDiagnostic(
  code: ShinyDiagnosticCode,
  severity: "error" | "warning",
  path: readonly (string | number)[],
  message: string,
  record?: BrowserDiagnosticRecordRef,
): ShinyDiagnostic {
  const diag: ShinyDiagnostic =
    record !== undefined
      ? { code, severity, path: Object.freeze([...path]), record, message }
      : { code, severity, path: Object.freeze([...path]), message };
  return Object.freeze(diag);
}

export function fromCoreOrBrowserDiagnostic(
  diag: CoreDiagnostic | BrowserDiagnostic,
): ShinyDiagnostic {
  const record: BrowserDiagnosticRecordRef | undefined = diag.record
    ? diag.record.id !== undefined
      ? { collection: diag.record.collection, index: diag.record.index, id: diag.record.id }
      : { collection: diag.record.collection, index: diag.record.index }
    : undefined;
  return makeShinyDiagnostic(diag.code, diag.severity, diag.path, diag.message, record);
}

export function shinyOk<T>(value: T, diagnostics: readonly ShinyDiagnostic[] = []): ShinyResult<T> {
  return { ok: true, value, diagnostics: Object.freeze([...diagnostics]) };
}

export function shinyFail<T = never>(diagnostics: readonly ShinyDiagnostic[]): ShinyResult<T> {
  return { ok: false, diagnostics: Object.freeze([...diagnostics]) };
}

/* -------------------------------------------------------------------------- */
/* Columnar Transport Envelope (synvista-columnar/1)                          */
/* -------------------------------------------------------------------------- */

export interface ColumnarAssembliesTable {
  readonly id: readonly string[];
  readonly label?: readonly (string | null | undefined)[];
  readonly accession?: readonly (string | null)[];
}

export interface ColumnarSequencesTable {
  readonly assemblyId: readonly string[];
  readonly id: readonly string[];
  readonly label?: readonly (string | null | undefined)[];
  readonly length?: readonly (number | null)[];
}

export interface ColumnarAnnotationSetsTable {
  readonly id: readonly string[];
  readonly assemblyId: readonly string[];
  readonly label?: readonly (string | null | undefined)[];
  readonly version?: readonly (string | null)[];
}

export interface ColumnarFeaturesTable {
  readonly annotationSetId: readonly string[];
  readonly id: readonly string[];
  readonly assemblyId: readonly string[];
  readonly sequenceId: readonly string[];
  readonly start: readonly number[];
  readonly end: readonly number[];
  readonly kind: readonly string[];
  readonly strand: readonly ("forward" | "reverse" | "unknown")[];
  readonly label?: readonly (string | null | undefined)[];
}

export interface ColumnarAnchorPairsTable {
  readonly id: readonly string[];
  readonly queryAnnotationSetId?: readonly string[];
  readonly queryFeatureId: readonly string[];
  readonly subjectAnnotationSetId?: readonly string[];
  readonly subjectFeatureId: readonly string[];
}

export interface ColumnarObservationsTable {
  readonly id: readonly string[];
  readonly pairId: readonly string[];
  readonly sourceId: readonly string[];
  readonly sourceGroupSourceId?: readonly (string | null)[];
  readonly sourceGroupId?: readonly (string | null)[];
  readonly sourceRecord?: readonly (string | null)[];
  readonly tags?: readonly (readonly string[] | null)[];
  /** Nested score lists per observation (mutually exclusive with `scoreRaw`). */
  readonly scores?: readonly (readonly ObservationScore[] | null)[];
  /** Flat single-score shorthand for fast R data frames (mutually exclusive with `scores`). */
  readonly scoreRaw?: readonly (string | null)[];
  readonly scoreDefinitionId?: readonly (string | null)[];
  readonly scoreNumericValue?: readonly (number | null)[];
}

export interface ColumnarBlocksTable {
  readonly id: readonly string[];
  readonly queryAssemblyId?: readonly string[];
  readonly querySequenceId: readonly string[];
  readonly queryStart: readonly number[];
  readonly queryEnd: readonly number[];
  readonly subjectAssemblyId?: readonly string[];
  readonly subjectSequenceId: readonly string[];
  readonly subjectStart: readonly number[];
  readonly subjectEnd: readonly number[];
  readonly orientation: readonly ("forward" | "reverse" | "unknown")[];
  readonly membershipCoverage: readonly ("complete" | "partial" | "unavailable")[];
  /** Full per-block source ID arrays (mutually exclusive with `sourceId`). */
  readonly sourceIds?: readonly (readonly string[])[];
  /** Single-source shorthand per block (mutually exclusive with `sourceIds`). */
  readonly sourceId?: readonly string[];
  readonly metrics?: readonly (readonly BlockMetric[] | null)[];
}

export interface ColumnarMembershipsTable {
  readonly blockId: readonly string[];
  readonly pairId: readonly string[];
  /** Full observation ID arrays (mutually exclusive with `observationId`). */
  readonly observationIds?: readonly (readonly string[])[];
  /** Single-observation shorthand (mutually exclusive with `observationIds`). */
  readonly observationId?: readonly string[];
}

export interface ColumnarSourcesTable {
  readonly id: readonly string[];
  readonly kind: readonly ("file" | "manual" | "synthetic")[];
  readonly label: readonly string[];
  readonly uri?: readonly (string | null)[];
  readonly sha256?: readonly (string | null)[];
  readonly producerName?: readonly (string | null)[];
  readonly producerVersion?: readonly (string | null)[];
}

export interface ColumnarSourceGroupsTable {
  readonly sourceId: readonly string[];
  readonly id: readonly string[];
  readonly rawHeader?: readonly (string | null)[];
  readonly ordinal?: readonly (number | null)[];
}

export interface ColumnarSourceMappingsTable {
  readonly id: readonly string[];
  readonly sourceId: readonly string[];
  readonly groupId: readonly string[];
  readonly blockIds: readonly (readonly string[])[];
  readonly basisKind: readonly ("shared-pairs" | "explicit")[];
  readonly basisObservationIds?: readonly (readonly string[] | null)[];
  readonly basisDescription: readonly string[];
}

export interface ColumnarScoreDefinitionsTable {
  readonly id: readonly string[];
  readonly name: readonly string[];
  readonly description?: readonly string[];
  readonly units?: readonly (string | null)[];
  readonly direction: readonly ("higher" | "lower" | "unspecified")[];
}

export interface SynvistaColumnarEnvelope {
  readonly format: typeof SYNVISTA_COLUMNAR_FORMAT;
  readonly schemaVersion: "0.1.0";
  readonly datasetId: string;
  readonly revision: string;
  readonly coordinateSystem?: "zero-based-half-open";
  readonly comparison: {
    readonly query: ComparisonRole;
    readonly subject: ComparisonRole;
  };
  readonly assemblies: ColumnarAssembliesTable;
  readonly sequences: ColumnarSequencesTable;
  readonly annotationSets: ColumnarAnnotationSetsTable;
  readonly features?: ColumnarFeaturesTable;
  readonly anchorPairs?: ColumnarAnchorPairsTable;
  readonly observations?: ColumnarObservationsTable;
  readonly blocks?: ColumnarBlocksTable;
  readonly memberships?: ColumnarMembershipsTable;
  readonly sources: ColumnarSourcesTable;
  readonly sourceGroups?: ColumnarSourceGroupsTable;
  readonly sourceMappings?: ColumnarSourceMappingsTable;
  readonly scoreDefinitions?: ColumnarScoreDefinitionsTable;
  readonly provenance: Provenance;
}

export type SynvistaDatasetInput =
  SyntenyDataset | PreparedDataset | SynvistaColumnarEnvelope | string;

/* -------------------------------------------------------------------------- */
/* Declarative Cross-View Linking Declarations                                */
/* -------------------------------------------------------------------------- */

export type SerializedInitialBrushStrategy =
  | "full"
  | "none"
  | { readonly kind: "full" }
  | { readonly kind: "none" }
  | {
      readonly kind: "fraction";
      readonly fraction?: number;
      readonly align?: "start" | "center" | "end";
    }
  | {
      readonly kind: "span";
      readonly spanBp: number;
      readonly align?: "start" | "center" | "end";
    };

export interface DeclarativeDensityMicroOptions {
  readonly regionMode?: RegionMode;
  readonly scaleMode?: MicroScaleMode;
  readonly glyph?: MicroGlyphKind;
  readonly oneBestHit?: OneBestHitRequest | null;
  readonly pairIds?: readonly string[] | null;
  readonly subjectRegion?: Region | null;
  readonly onBrushClear?: DensityBrushClearBehavior;
  readonly syncInitial?: boolean;
}

export interface DeclarativeMacroDensityMicroOptions extends DeclarativeDensityMicroOptions {
  readonly selectionMode?: MacroSelectionMode;
  readonly densitySide?: GeometrySide;
  readonly initialBrush?: SerializedInitialBrushStrategy;
  readonly constrainSubjectToBlock?: boolean;
  readonly onMacroDeselect?: MacroDeselectBehavior;
}

export type SynvistaLinkDeclaration =
  | {
      readonly kind: "density-micro";
      readonly id?: string;
      readonly densityId: string;
      readonly microId: string;
      readonly options?: DeclarativeDensityMicroOptions;
    }
  | {
      readonly kind: "macro-density-micro";
      readonly id?: string;
      readonly macroId: string;
      readonly densityId: string;
      readonly microId: string;
      readonly options?: DeclarativeMacroDensityMicroOptions;
    };

/* -------------------------------------------------------------------------- */
/* Widget Payloads, Proxy Messages & Shiny Runtime Types                      */
/* -------------------------------------------------------------------------- */

export type ParallelWidgetOptions = Omit<ParallelChartOptions, "dataset" | "label"> & {
  readonly label?: string;
};
export type CircularWidgetOptions = Omit<CircularChartOptions, "dataset" | "label"> & {
  readonly label?: string;
};
export type DensityWidgetOptions = Omit<DensityChartOptions, "dataset" | "label"> & {
  readonly label?: string;
};
export type MicroWidgetOptions = Omit<MicroChartOptions, "dataset" | "label"> & {
  readonly label?: string;
};
export type DotplotWidgetOptions = Omit<DotplotChartOptions, "dataset" | "label"> & {
  readonly label?: string;
};

export interface SynvistaWidgetPayload {
  readonly view: SynvistaViewType;
  readonly dataset: SynvistaDatasetInput;
  readonly options?: Readonly<Record<string, unknown>>;
  readonly links?: readonly SynvistaLinkDeclaration[];
  readonly outputId?: string;
}

export type SynvistaProxyMessage =
  | {
      readonly id: string;
      readonly action: "update";
      readonly view?: SynvistaViewType;
      readonly dataset?: SynvistaDatasetInput;
      readonly options?: Readonly<Record<string, unknown>>;
      readonly links?: readonly SynvistaLinkDeclaration[];
    }
  | {
      readonly id: string;
      readonly action: "selectBlock";
      readonly blockId: string | null;
    }
  | {
      readonly id: string;
      readonly action: "setBrushWindow";
      readonly window: DensityBrushRange | DensityBrushWindow | null;
      readonly silent?: boolean;
    }
  | {
      readonly id: string;
      readonly action: "clearBrush";
      readonly silent?: boolean;
    }
  | {
      readonly id: string;
      readonly action: "centerOnFeature";
      readonly feature: FeatureRef;
      readonly options?: MicroCenterOnFeatureOptions;
    }
  | {
      readonly id: string;
      readonly action: "setViewport";
      readonly viewport: DotplotViewportRequest;
    }
  | {
      readonly id: string;
      readonly action: "resetZoom";
    }
  | {
      readonly id: string;
      readonly action: "exportSvg";
      readonly options?: Readonly<Record<string, unknown>>;
      readonly filename?: string;
      readonly download?: boolean;
    }
  | {
      readonly id: string;
      readonly action: "exportPng";
      readonly options?: Readonly<Record<string, unknown>>;
      readonly filename?: string;
      readonly download?: boolean;
    };

export interface ShinyRuntimeLike {
  readonly setInputValue?: (
    name: string,
    value: unknown,
    options?: { readonly priority?: "event" | "deferred" },
  ) => void;
  readonly addCustomMessageHandler?: (type: string, handler: (message: unknown) => void) => void;
}
