import type { SequenceRef, SyntenyDataset } from "@axonflux/synvista-core";

export type McscanDiagnosticSeverity = "error" | "warning" | "info";

export type McscanDiagnosticCode =
  | "invalid-options"
  | "invalid-bed"
  | "invalid-interval"
  | "duplicate-id"
  | "invalid-anchor"
  | "unresolved-endpoint"
  | "invalid-chrom-sizes"
  | "out-of-bounds"
  | "invalid-score"
  | "unknown-orientation"
  | "ambiguous-lifted-group"
  | "unassigned-lifted-partition"
  | "missing-evidence"
  | "io-error";

export interface McscanDiagnostic {
  readonly severity: McscanDiagnosticSeverity;
  readonly code: McscanDiagnosticCode;
  readonly message: string;
  readonly sourceId?: string;
  readonly row?: number;
  readonly field?: string;
  readonly raw?: string;
  readonly groupId?: string;
  readonly blockIds?: readonly string[];
  readonly sequencePair?: {
    readonly query: SequenceRef;
    readonly subject: SequenceRef;
  };
  readonly path?: string;
}

export interface ParseBedOptions {
  readonly sourceId?: string;
}

export interface BedRecord {
  readonly sequenceId: string;
  readonly id: string;
  readonly start: number;
  readonly end: number;
  readonly score: string | null;
  readonly strand: "forward" | "reverse" | "unknown";
  readonly row: number;
  readonly raw: string;
}

export interface ParseBedResult {
  readonly ok: boolean;
  readonly records: readonly BedRecord[];
  readonly diagnostics: readonly McscanDiagnostic[];
}

export interface ParseAnchorsOptions {
  readonly sourceId?: string;
}

export interface AnchorEntry {
  readonly queryId: string;
  readonly subjectId: string;
  readonly score: string;
  readonly row: number;
  readonly raw: string;
}

export interface AnchorGroup {
  readonly ordinal: number;
  readonly row: number;
  readonly rawHeader: string;
  readonly entries: readonly AnchorEntry[];
}

export interface ParseAnchorsResult {
  readonly ok: boolean;
  readonly groups: readonly AnchorGroup[];
  readonly diagnostics: readonly McscanDiagnostic[];
}

export interface ParseChromSizesOptions {
  readonly sourceId?: string;
  readonly sourceLabel?: string;
}

export interface SequenceLengthEntry {
  readonly sequenceId: string;
  readonly length: number;
  readonly source: string;
  readonly row?: number;
}

export interface ParseChromSizesResult {
  readonly ok: boolean;
  readonly lengths: readonly SequenceLengthEntry[];
  readonly diagnostics: readonly McscanDiagnostic[];
}

export interface ScoreDefinitionInput {
  readonly id: string;
  readonly direction: "higher" | "lower" | "unspecified";
  readonly name?: string;
  readonly description?: string;
  readonly units?: string | null;
}

export interface McscanSourceInput {
  readonly text: string;
  readonly id?: string;
  readonly kind?: "file" | "manual" | "synthetic";
  readonly label?: string;
  readonly uri?: string | null;
  readonly sha256?: string | null;
  readonly producer?: {
    readonly name?: string | null;
    readonly version?: string | null;
  };
}

export type McscanTextSource = string | McscanSourceInput;

export interface SequenceLengthInput {
  readonly sequenceId: string;
  readonly length: number;
  readonly source?: string;
}

export interface McscanRoleInput {
  readonly bed: McscanTextSource;
  readonly assemblyId: string;
  readonly annotationSetId?: string;
  readonly assemblyLabel?: string;
  readonly assemblyAccession?: string | null;
  readonly annotationSetLabel?: string;
  readonly annotationSetVersion?: string | null;
  readonly featureKind?: string;
  readonly sequenceOrder?: readonly string[];
  readonly chromSizes?: McscanTextSource;
  readonly fullLengths?: Readonly<Record<string, number>> | readonly SequenceLengthInput[];
}

export interface McscanExplicitMapping {
  readonly artifactId?: string;
  readonly liftedIndex?: number;
  readonly liftedOrdinal: number;
  readonly seedOrdinal: number;
  readonly justification: string;
  readonly evidenceLine?: number;
}

export interface McscanInput {
  readonly datasetId: string;
  readonly revision?: string;
  readonly query: McscanRoleInput;
  readonly subject: McscanRoleInput;
  readonly seed: McscanTextSource;
  readonly lifted?: readonly McscanTextSource[];
  readonly minimumContainedFeaturesPerSide?: number;
  readonly scoreDefinition?: ScoreDefinitionInput;
  readonly explicitMappings?: readonly McscanExplicitMapping[];
  readonly mappingEvidence?: McscanTextSource;
}

export type McscanConversionResult =
  | {
      readonly ok: true;
      readonly dataset: SyntenyDataset;
      readonly diagnostics: readonly McscanDiagnostic[];
    }
  | {
      readonly ok: false;
      readonly diagnostics: readonly McscanDiagnostic[];
    };
