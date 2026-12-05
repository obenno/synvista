// Generated from authoring/dataset.ts. Do not edit.
export type SyntenyDataset = {
  schemaVersion: "0.1.0";
  datasetId: string;
  revision: string;
  coordinateSystem: "zero-based-half-open";
  comparison: { query: ComparisonRole; subject: ComparisonRole };
  assemblies: Array<GenomeAssembly>;
  sequences: Array<ReferenceSequence>;
  annotationSets: Array<AnnotationSet>;
  features: Array<AnnotationFeature>;
  anchorPairs: Array<AnchorPair>;
  observations: Array<AnchorObservation>;
  blocks: Array<SyntenyBlock>;
  memberships: Array<Membership>;
  sources: Array<SourceArtifact>;
  sourceGroups: Array<SourceGroup>;
  sourceMappings: Array<SourceMapping>;
  scoreDefinitions: Array<ScoreDefinition>;
  provenance: Provenance;
};
export type GenomeAssembly = { id: string; label?: string | undefined; accession: string | null };
export type ReferenceSequence = {
  assemblyId: string;
  id: string;
  label?: string | undefined;
  length: number | null;
};
export type AnnotationSet = {
  id: string;
  assemblyId: string;
  label?: string | undefined;
  version: string | null;
};
export type ComparisonRole = {
  assemblyId: string;
  annotationSetId: string;
  sequenceIds: Array<string>;
};
export type SequenceRef = { assemblyId: string; sequenceId: string };
export type FeatureRef = { annotationSetId: string; featureId: string };
export type GroupRef = { sourceId: string; groupId: string };
export type Region = { sequence: SequenceRef; start: number; end: number };
export type AnnotationFeature = {
  annotationSetId: string;
  id: string;
  sequence: SequenceRef;
  start: number;
  end: number;
  kind: string;
  strand: "forward" | "reverse" | "unknown";
  label?: string | undefined;
};
export type AnchorPair = { id: string; query: FeatureRef; subject: FeatureRef };
export type AnchorObservation = {
  id: string;
  pairId: string;
  sourceId: string;
  sourceGroup: GroupRef | null;
  sourceRecord: string | null;
  tags: Array<string>;
  scores: Array<ObservationScore>;
};
export type SyntenyBlock = {
  id: string;
  query: Region;
  subject: Region;
  orientation: "forward" | "reverse" | "unknown";
  membershipCoverage: "complete" | "partial" | "unavailable";
  sourceIds: Array<string>;
  metrics: Array<BlockMetric>;
};
export type Membership = { blockId: string; pairId: string; observationIds: Array<string> };
export type SourceArtifact = {
  id: string;
  kind: "file" | "manual" | "synthetic";
  label: string;
  uri: string | null;
  sha256: string | null;
  producer: { name: string | null; version: string | null };
};
export type SourceGroup = {
  sourceId: string;
  id: string;
  rawHeader: string | null;
  ordinal: number | null;
};
export type SourceMapping = {
  id: string;
  sourceGroup: GroupRef;
  blockIds: Array<string>;
  basis: { kind: "shared-pairs" | "explicit"; observationIds: Array<string>; description: string };
};
export type ObservationScore = {
  raw: string;
  definitionId: string | null;
  numericValue: number | null;
};
export type BlockMetric = {
  name: string;
  value: number;
  description: string;
  sourceIds: Array<string>;
};
export type ScoreDefinition = {
  id: string;
  name: string;
  description: string;
  units: string | null;
  direction: "higher" | "lower" | "unspecified";
};
export type Transformation = {
  name: string;
  version: string | null;
  inputSourceIds: Array<string>;
  options: { [key: string]: JsonValue };
  description: string;
};
export type Provenance = { sourceIds: Array<string>; transformations: Array<Transformation> };
export type JsonValue =
  string | number | boolean | null | Array<JsonValue> | { [key: string]: JsonValue };
export type DiagnosticRecord = {
  code: string;
  severity: "error" | "warning";
  path: Array<string | number>;
  record?: { collection: string; index: number; id?: string | undefined } | undefined;
  message: string;
};
export type OperationFailure = { ok: false; diagnostics: Array<DiagnosticRecord> };
export type SuccessEnvelope = {
  ok: true;
  value: SyntenyDataset;
  diagnostics: Array<DiagnosticRecord>;
};
export type DatasetReference = { datasetId: string; revision: string };
export type RegionRequestData = {
  query: Region;
  subject: Region;
  queryMode?: "contained" | "overlap" | undefined;
  subjectMode?: "contained" | "overlap" | undefined;
};
export type StoreOptionsData = {
  coordinates?: "ordinary" | "typed" | undefined;
  indexes?: "ordinary" | "typed" | undefined;
  adjacency?: "ordinary" | "typed" | undefined;
  selections?: "ordinary" | "typed" | undefined;
};
export type DetailFactorData = {
  coordinates: "rows" | "ordinary" | "typed";
  keys: "serialized" | "cached" | "ordinal";
};
export type PrepareOptionsData = {
  stores?: StoreOptionsData | undefined;
  detail?: DetailFactorData | undefined;
  ownership?: "rows" | "compact" | undefined;
  construction?: "descriptor" | "dense" | undefined;
};
export type SequenceSummary = {
  sequence: SequenceRef;
  length: number | null;
  observedExtent: { start: number; end: number } | null;
  dataExtent: { start: number; end: number } | null;
  displayDomain: { start: number; end: number } | null;
  extentBasis: "full-length" | "data-extent" | "unavailable";
  featureCount: number;
};
export type DatasetSummary = {
  datasetId: string;
  revision: string;
  counts: {
    features: number;
    pairs: number;
    observations: number;
    blocks: number;
    memberships: number;
  };
  orientationCounts: { forward: number; reverse: number; unknown: number };
  coverageCounts: { complete: number; partial: number; unavailable: number };
  query: Array<SequenceSummary>;
  subject: Array<SequenceSummary>;
};
export type SelectionCounts = {
  queryFeatures: number;
  subjectFeatures: number;
  pairs: number;
  observations: number;
};
export type RegionSelection = {
  datasetId: string;
  revision: string;
  queryMode: "contained" | "overlap";
  subjectMode: "contained" | "overlap";
  queryFeatures: Array<AnnotationFeature>;
  subjectFeatures: Array<AnnotationFeature>;
  pairs: Array<AnchorPair>;
  observations: Array<AnchorObservation>;
};
export type BlockSelection = {
  datasetId: string;
  revision: string;
  block: SyntenyBlock;
  membershipCoverage: "complete" | "partial" | "unavailable";
  memberships: Array<Membership>;
  pairs: Array<AnchorPair>;
  observations: Array<AnchorObservation>;
  queryFeatures: Array<AnnotationFeature>;
  subjectFeatures: Array<AnnotationFeature>;
  relations: Array<{
    pairId: string;
    query: "contained" | "overlapping" | "outside";
    subject: "contained" | "overlapping" | "outside";
  }>;
};
export type Inspection = {
  datasetId: string;
  revision: string;
  queryMode: "contained" | "overlap";
  subjectMode: "contained" | "overlap";
  queryFeatures: Array<AnnotationFeature>;
  subjectFeatures: Array<AnnotationFeature>;
  pairs: Array<AnchorPair>;
  observations: Array<AnchorObservation>;
  totals: SelectionCounts;
  truncated: boolean;
  truncation: {
    queryFeatures: boolean;
    subjectFeatures: boolean;
    pairs: boolean;
    observations: boolean;
  };
};
export type DetailTable = {
  datasetId: string;
  revision: string;
  queryFeatures: Array<{
    annotationSetId: string;
    id: string;
    sequence: SequenceRef;
    start: number;
    end: number;
    kind: string;
    strand: "forward" | "reverse" | "unknown";
  }>;
  subjectFeatures: Array<{
    annotationSetId: string;
    id: string;
    sequence: SequenceRef;
    start: number;
    end: number;
    kind: string;
    strand: "forward" | "reverse" | "unknown";
  }>;
  pairs: Array<{
    id: string;
    query: {
      annotationSetId: string;
      id: string;
      sequence: SequenceRef;
      start: number;
      end: number;
      kind: string;
      strand: "forward" | "reverse" | "unknown";
    };
    subject: {
      annotationSetId: string;
      id: string;
      sequence: SequenceRef;
      start: number;
      end: number;
      kind: string;
      strand: "forward" | "reverse" | "unknown";
    };
    observationIds: Array<string>;
  }>;
  observations: Array<AnchorObservation>;
};
export type GeometryTrack = {
  side: "query" | "subject";
  sequence: SequenceRef;
  domain: { start: number; end: number };
  x: number;
  y: number;
  width: number;
  height: number;
  extentBasis: "full-length" | "data-extent" | "unavailable";
};
export type GeometryRibbon = {
  blockId: string;
  order: number;
  orientation: "forward" | "reverse" | "unknown";
  dashed: boolean;
  label: string;
  commands: Array<GeometryPathCommand>;
  bounds: { x: number; y: number; width: number; height: number };
  fillRule: "nonzero";
  opacity: number;
};
export type GeometryPathCommand =
  ["M" | "L", number, number] | ["C", number, number, number, number, number, number] | ["Z"];
export type LayoutOptionsData = {
  width: number;
  height: number;
  horizontalPadding?: number | undefined;
  verticalPadding?: number | undefined;
  gap?: number | undefined;
  trackHeight?: number | undefined;
  visibleBlockIds?: (Array<string> | null) | undefined;
};
export type ParallelGeometry =
  | {
      tracks: Array<GeometryTrack>;
      ribbons: Array<GeometryRibbon>;
      scale: number;
      effectiveGap: number;
      status: "suspended";
      reason: "insufficient-size";
    }
  | {
      tracks: Array<GeometryTrack>;
      ribbons: Array<GeometryRibbon>;
      scale: number;
      effectiveGap: number;
      status: "ready";
      emptyLabel: "No blocks" | "No available extents" | null;
      unavailable: { query: Array<SequenceRef>; subject: Array<SequenceRef> };
    };
export const shapes = {
  SyntenyDataset: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      schemaVersion: { type: "string", const: "0.1.0" },
      datasetId: { type: "string", minLength: 1 },
      revision: { type: "string", minLength: 1 },
      coordinateSystem: { type: "string", const: "zero-based-half-open" },
      comparison: {
        type: "object",
        properties: {
          query: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              annotationSetId: { type: "string", minLength: 1 },
              sequenceIds: { type: "array", items: { type: "string", minLength: 1 } },
            },
            required: ["assemblyId", "annotationSetId", "sequenceIds"],
            additionalProperties: false,
          },
          subject: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              annotationSetId: { type: "string", minLength: 1 },
              sequenceIds: { type: "array", items: { type: "string", minLength: 1 } },
            },
            required: ["assemblyId", "annotationSetId", "sequenceIds"],
            additionalProperties: false,
          },
        },
        required: ["query", "subject"],
        additionalProperties: false,
      },
      assemblies: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            label: { type: "string" },
            accession: { type: ["string", "null"] },
          },
          required: ["id", "accession"],
          additionalProperties: false,
        },
      },
      sequences: {
        type: "array",
        items: {
          type: "object",
          properties: {
            assemblyId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            label: { type: "string" },
            length: {
              anyOf: [{ type: "integer", minimum: 1, maximum: 9007199254740991 }, { type: "null" }],
            },
          },
          required: ["assemblyId", "id", "length"],
          additionalProperties: false,
        },
      },
      annotationSets: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            assemblyId: { type: "string", minLength: 1 },
            label: { type: "string" },
            version: { type: ["string", "null"] },
          },
          required: ["id", "assemblyId", "version"],
          additionalProperties: false,
        },
      },
      features: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
            label: { type: "string" },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      anchorPairs: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            query: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
            subject: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
          },
          required: ["id", "query", "subject"],
          additionalProperties: false,
        },
      },
      observations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            pairId: { type: "string", minLength: 1 },
            sourceId: { type: "string", minLength: 1 },
            sourceGroup: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    sourceId: { type: "string", minLength: 1 },
                    groupId: { type: "string", minLength: 1 },
                  },
                  required: ["sourceId", "groupId"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            sourceRecord: { type: ["string", "null"] },
            tags: { type: "array", items: { type: "string" } },
            scores: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  raw: { type: "string" },
                  definitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
                  numericValue: { type: ["number", "null"] },
                },
                required: ["raw", "definitionId", "numericValue"],
                additionalProperties: false,
              },
            },
          },
          required: ["id", "pairId", "sourceId", "sourceGroup", "sourceRecord", "tags", "scores"],
          additionalProperties: false,
        },
      },
      blocks: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            query: {
              type: "object",
              properties: {
                sequence: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
                start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              },
              required: ["sequence", "start", "end"],
              additionalProperties: false,
            },
            subject: {
              type: "object",
              properties: {
                sequence: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
                start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              },
              required: ["sequence", "start", "end"],
              additionalProperties: false,
            },
            orientation: { type: "string", enum: ["forward", "reverse", "unknown"] },
            membershipCoverage: { type: "string", enum: ["complete", "partial", "unavailable"] },
            sourceIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
            metrics: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  name: { type: "string", minLength: 1 },
                  value: { type: "number" },
                  description: { type: "string" },
                  sourceIds: { type: "array", items: { type: "string", minLength: 1 } },
                },
                required: ["name", "value", "description", "sourceIds"],
                additionalProperties: false,
              },
            },
          },
          required: [
            "id",
            "query",
            "subject",
            "orientation",
            "membershipCoverage",
            "sourceIds",
            "metrics",
          ],
          additionalProperties: false,
        },
      },
      memberships: {
        type: "array",
        items: {
          type: "object",
          properties: {
            blockId: { type: "string", minLength: 1 },
            pairId: { type: "string", minLength: 1 },
            observationIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
          },
          required: ["blockId", "pairId", "observationIds"],
          additionalProperties: false,
        },
      },
      sources: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            kind: { type: "string", enum: ["file", "manual", "synthetic"] },
            label: { type: "string" },
            uri: { type: ["string", "null"] },
            sha256: { anyOf: [{ type: "string", pattern: "^[0-9a-fA-F]{64}$" }, { type: "null" }] },
            producer: {
              type: "object",
              properties: {
                name: { type: ["string", "null"] },
                version: { type: ["string", "null"] },
              },
              required: ["name", "version"],
              additionalProperties: false,
            },
          },
          required: ["id", "kind", "label", "uri", "sha256", "producer"],
          additionalProperties: false,
        },
      },
      sourceGroups: {
        type: "array",
        items: {
          type: "object",
          properties: {
            sourceId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            rawHeader: { type: ["string", "null"] },
            ordinal: {
              anyOf: [{ type: "integer", minimum: 1, maximum: 9007199254740991 }, { type: "null" }],
            },
          },
          required: ["sourceId", "id", "rawHeader", "ordinal"],
          additionalProperties: false,
        },
      },
      sourceMappings: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            sourceGroup: {
              type: "object",
              properties: {
                sourceId: { type: "string", minLength: 1 },
                groupId: { type: "string", minLength: 1 },
              },
              required: ["sourceId", "groupId"],
              additionalProperties: false,
            },
            blockIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
            basis: {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["shared-pairs", "explicit"] },
                observationIds: { type: "array", items: { type: "string", minLength: 1 } },
                description: { type: "string", minLength: 1 },
              },
              required: ["kind", "observationIds", "description"],
              additionalProperties: false,
            },
          },
          required: ["id", "sourceGroup", "blockIds", "basis"],
          additionalProperties: false,
        },
      },
      scoreDefinitions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            name: { type: "string", minLength: 1 },
            description: { type: "string" },
            units: { type: ["string", "null"] },
            direction: { type: "string", enum: ["higher", "lower", "unspecified"] },
          },
          required: ["id", "name", "description", "units", "direction"],
          additionalProperties: false,
        },
      },
      provenance: {
        type: "object",
        properties: {
          sourceIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
          transformations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string", minLength: 1 },
                version: { type: ["string", "null"] },
                inputSourceIds: { type: "array", items: { type: "string", minLength: 1 } },
                options: {
                  type: "object",
                  propertyNames: { type: "string" },
                  additionalProperties: { $ref: "#/$defs/__schema0" },
                },
                description: { type: "string" },
              },
              required: ["name", "version", "inputSourceIds", "options", "description"],
              additionalProperties: false,
            },
          },
        },
        required: ["sourceIds", "transformations"],
        additionalProperties: false,
      },
    },
    required: [
      "schemaVersion",
      "datasetId",
      "revision",
      "coordinateSystem",
      "comparison",
      "assemblies",
      "sequences",
      "annotationSets",
      "features",
      "anchorPairs",
      "observations",
      "blocks",
      "memberships",
      "sources",
      "sourceGroups",
      "sourceMappings",
      "scoreDefinitions",
      "provenance",
    ],
    additionalProperties: false,
    $defs: {
      __schema0: {
        anyOf: [
          { type: "string" },
          { type: "number" },
          { type: "boolean" },
          { type: "null" },
          { type: "array", items: { $ref: "#/$defs/__schema0" } },
          {
            type: "object",
            propertyNames: { type: "string" },
            additionalProperties: { $ref: "#/$defs/__schema0" },
          },
        ],
      },
    },
  },
  GenomeAssembly: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      label: { type: "string" },
      accession: { type: ["string", "null"] },
    },
    required: ["id", "accession"],
    additionalProperties: false,
  },
  ReferenceSequence: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      assemblyId: { type: "string", minLength: 1 },
      id: { type: "string", minLength: 1 },
      label: { type: "string" },
      length: {
        anyOf: [{ type: "integer", minimum: 1, maximum: 9007199254740991 }, { type: "null" }],
      },
    },
    required: ["assemblyId", "id", "length"],
    additionalProperties: false,
  },
  AnnotationSet: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      assemblyId: { type: "string", minLength: 1 },
      label: { type: "string" },
      version: { type: ["string", "null"] },
    },
    required: ["id", "assemblyId", "version"],
    additionalProperties: false,
  },
  ComparisonRole: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      assemblyId: { type: "string", minLength: 1 },
      annotationSetId: { type: "string", minLength: 1 },
      sequenceIds: { type: "array", items: { type: "string", minLength: 1 } },
    },
    required: ["assemblyId", "annotationSetId", "sequenceIds"],
    additionalProperties: false,
  },
  SequenceRef: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      assemblyId: { type: "string", minLength: 1 },
      sequenceId: { type: "string", minLength: 1 },
    },
    required: ["assemblyId", "sequenceId"],
    additionalProperties: false,
  },
  FeatureRef: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      annotationSetId: { type: "string", minLength: 1 },
      featureId: { type: "string", minLength: 1 },
    },
    required: ["annotationSetId", "featureId"],
    additionalProperties: false,
  },
  GroupRef: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      sourceId: { type: "string", minLength: 1 },
      groupId: { type: "string", minLength: 1 },
    },
    required: ["sourceId", "groupId"],
    additionalProperties: false,
  },
  Region: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      sequence: {
        type: "object",
        properties: {
          assemblyId: { type: "string", minLength: 1 },
          sequenceId: { type: "string", minLength: 1 },
        },
        required: ["assemblyId", "sequenceId"],
        additionalProperties: false,
      },
      start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    },
    required: ["sequence", "start", "end"],
    additionalProperties: false,
  },
  AnnotationFeature: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      annotationSetId: { type: "string", minLength: 1 },
      id: { type: "string", minLength: 1 },
      sequence: {
        type: "object",
        properties: {
          assemblyId: { type: "string", minLength: 1 },
          sequenceId: { type: "string", minLength: 1 },
        },
        required: ["assemblyId", "sequenceId"],
        additionalProperties: false,
      },
      start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      kind: { type: "string", minLength: 1 },
      strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
      label: { type: "string" },
    },
    required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
    additionalProperties: false,
  },
  AnchorPair: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      query: {
        type: "object",
        properties: {
          annotationSetId: { type: "string", minLength: 1 },
          featureId: { type: "string", minLength: 1 },
        },
        required: ["annotationSetId", "featureId"],
        additionalProperties: false,
      },
      subject: {
        type: "object",
        properties: {
          annotationSetId: { type: "string", minLength: 1 },
          featureId: { type: "string", minLength: 1 },
        },
        required: ["annotationSetId", "featureId"],
        additionalProperties: false,
      },
    },
    required: ["id", "query", "subject"],
    additionalProperties: false,
  },
  AnchorObservation: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      pairId: { type: "string", minLength: 1 },
      sourceId: { type: "string", minLength: 1 },
      sourceGroup: {
        anyOf: [
          {
            type: "object",
            properties: {
              sourceId: { type: "string", minLength: 1 },
              groupId: { type: "string", minLength: 1 },
            },
            required: ["sourceId", "groupId"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      sourceRecord: { type: ["string", "null"] },
      tags: { type: "array", items: { type: "string" } },
      scores: {
        type: "array",
        items: {
          type: "object",
          properties: {
            raw: { type: "string" },
            definitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
            numericValue: { type: ["number", "null"] },
          },
          required: ["raw", "definitionId", "numericValue"],
          additionalProperties: false,
        },
      },
    },
    required: ["id", "pairId", "sourceId", "sourceGroup", "sourceRecord", "tags", "scores"],
    additionalProperties: false,
  },
  SyntenyBlock: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      query: {
        type: "object",
        properties: {
          sequence: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              sequenceId: { type: "string", minLength: 1 },
            },
            required: ["assemblyId", "sequenceId"],
            additionalProperties: false,
          },
          start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["sequence", "start", "end"],
        additionalProperties: false,
      },
      subject: {
        type: "object",
        properties: {
          sequence: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              sequenceId: { type: "string", minLength: 1 },
            },
            required: ["assemblyId", "sequenceId"],
            additionalProperties: false,
          },
          start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["sequence", "start", "end"],
        additionalProperties: false,
      },
      orientation: { type: "string", enum: ["forward", "reverse", "unknown"] },
      membershipCoverage: { type: "string", enum: ["complete", "partial", "unavailable"] },
      sourceIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
      metrics: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string", minLength: 1 },
            value: { type: "number" },
            description: { type: "string" },
            sourceIds: { type: "array", items: { type: "string", minLength: 1 } },
          },
          required: ["name", "value", "description", "sourceIds"],
          additionalProperties: false,
        },
      },
    },
    required: [
      "id",
      "query",
      "subject",
      "orientation",
      "membershipCoverage",
      "sourceIds",
      "metrics",
    ],
    additionalProperties: false,
  },
  Membership: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      blockId: { type: "string", minLength: 1 },
      pairId: { type: "string", minLength: 1 },
      observationIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
    },
    required: ["blockId", "pairId", "observationIds"],
    additionalProperties: false,
  },
  SourceArtifact: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      kind: { type: "string", enum: ["file", "manual", "synthetic"] },
      label: { type: "string" },
      uri: { type: ["string", "null"] },
      sha256: { anyOf: [{ type: "string", pattern: "^[0-9a-fA-F]{64}$" }, { type: "null" }] },
      producer: {
        type: "object",
        properties: { name: { type: ["string", "null"] }, version: { type: ["string", "null"] } },
        required: ["name", "version"],
        additionalProperties: false,
      },
    },
    required: ["id", "kind", "label", "uri", "sha256", "producer"],
    additionalProperties: false,
  },
  SourceGroup: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      sourceId: { type: "string", minLength: 1 },
      id: { type: "string", minLength: 1 },
      rawHeader: { type: ["string", "null"] },
      ordinal: {
        anyOf: [{ type: "integer", minimum: 1, maximum: 9007199254740991 }, { type: "null" }],
      },
    },
    required: ["sourceId", "id", "rawHeader", "ordinal"],
    additionalProperties: false,
  },
  SourceMapping: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      sourceGroup: {
        type: "object",
        properties: {
          sourceId: { type: "string", minLength: 1 },
          groupId: { type: "string", minLength: 1 },
        },
        required: ["sourceId", "groupId"],
        additionalProperties: false,
      },
      blockIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
      basis: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["shared-pairs", "explicit"] },
          observationIds: { type: "array", items: { type: "string", minLength: 1 } },
          description: { type: "string", minLength: 1 },
        },
        required: ["kind", "observationIds", "description"],
        additionalProperties: false,
      },
    },
    required: ["id", "sourceGroup", "blockIds", "basis"],
    additionalProperties: false,
  },
  ObservationScore: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      raw: { type: "string" },
      definitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
      numericValue: { type: ["number", "null"] },
    },
    required: ["raw", "definitionId", "numericValue"],
    additionalProperties: false,
  },
  BlockMetric: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      name: { type: "string", minLength: 1 },
      value: { type: "number" },
      description: { type: "string" },
      sourceIds: { type: "array", items: { type: "string", minLength: 1 } },
    },
    required: ["name", "value", "description", "sourceIds"],
    additionalProperties: false,
  },
  ScoreDefinition: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      name: { type: "string", minLength: 1 },
      description: { type: "string" },
      units: { type: ["string", "null"] },
      direction: { type: "string", enum: ["higher", "lower", "unspecified"] },
    },
    required: ["id", "name", "description", "units", "direction"],
    additionalProperties: false,
  },
  Transformation: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      name: { type: "string", minLength: 1 },
      version: { type: ["string", "null"] },
      inputSourceIds: { type: "array", items: { type: "string", minLength: 1 } },
      options: {
        type: "object",
        propertyNames: { type: "string" },
        additionalProperties: { $ref: "#/$defs/__schema0" },
      },
      description: { type: "string" },
    },
    required: ["name", "version", "inputSourceIds", "options", "description"],
    additionalProperties: false,
    $defs: {
      __schema0: {
        anyOf: [
          { type: "string" },
          { type: "number" },
          { type: "boolean" },
          { type: "null" },
          { type: "array", items: { $ref: "#/$defs/__schema0" } },
          {
            type: "object",
            propertyNames: { type: "string" },
            additionalProperties: { $ref: "#/$defs/__schema0" },
          },
        ],
      },
    },
  },
  Provenance: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      sourceIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
      transformations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string", minLength: 1 },
            version: { type: ["string", "null"] },
            inputSourceIds: { type: "array", items: { type: "string", minLength: 1 } },
            options: {
              type: "object",
              propertyNames: { type: "string" },
              additionalProperties: { $ref: "#/$defs/__schema0" },
            },
            description: { type: "string" },
          },
          required: ["name", "version", "inputSourceIds", "options", "description"],
          additionalProperties: false,
        },
      },
    },
    required: ["sourceIds", "transformations"],
    additionalProperties: false,
    $defs: {
      __schema0: {
        anyOf: [
          { type: "string" },
          { type: "number" },
          { type: "boolean" },
          { type: "null" },
          { type: "array", items: { $ref: "#/$defs/__schema0" } },
          {
            type: "object",
            propertyNames: { type: "string" },
            additionalProperties: { $ref: "#/$defs/__schema0" },
          },
        ],
      },
    },
  },
  JsonValue: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    anyOf: [
      { type: "string" },
      { type: "number" },
      { type: "boolean" },
      { type: "null" },
      { type: "array", items: { $ref: "#" } },
      { type: "object", propertyNames: { type: "string" }, additionalProperties: { $ref: "#" } },
    ],
  },
  DiagnosticRecord: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      code: { type: "string", minLength: 1 },
      severity: { type: "string", enum: ["error", "warning"] },
      path: {
        type: "array",
        items: {
          anyOf: [{ type: "string" }, { type: "integer", minimum: 0, maximum: 9007199254740991 }],
        },
      },
      record: {
        type: "object",
        properties: {
          collection: { type: "string" },
          index: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          id: { type: "string" },
        },
        required: ["collection", "index"],
        additionalProperties: false,
      },
      message: { type: "string" },
    },
    required: ["code", "severity", "path", "message"],
    additionalProperties: false,
  },
  OperationFailure: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      ok: { type: "boolean", const: false },
      diagnostics: {
        type: "array",
        items: {
          type: "object",
          properties: {
            code: { type: "string", minLength: 1 },
            severity: { type: "string", enum: ["error", "warning"] },
            path: {
              type: "array",
              items: {
                anyOf: [
                  { type: "string" },
                  { type: "integer", minimum: 0, maximum: 9007199254740991 },
                ],
              },
            },
            record: {
              type: "object",
              properties: {
                collection: { type: "string" },
                index: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                id: { type: "string" },
              },
              required: ["collection", "index"],
              additionalProperties: false,
            },
            message: { type: "string" },
          },
          required: ["code", "severity", "path", "message"],
          additionalProperties: false,
        },
      },
    },
    required: ["ok", "diagnostics"],
    additionalProperties: false,
  },
  SuccessEnvelope: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      ok: { type: "boolean", const: true },
      value: {
        type: "object",
        properties: {
          schemaVersion: { type: "string", const: "0.1.0" },
          datasetId: { type: "string", minLength: 1 },
          revision: { type: "string", minLength: 1 },
          coordinateSystem: { type: "string", const: "zero-based-half-open" },
          comparison: {
            type: "object",
            properties: {
              query: {
                type: "object",
                properties: {
                  assemblyId: { type: "string", minLength: 1 },
                  annotationSetId: { type: "string", minLength: 1 },
                  sequenceIds: { type: "array", items: { type: "string", minLength: 1 } },
                },
                required: ["assemblyId", "annotationSetId", "sequenceIds"],
                additionalProperties: false,
              },
              subject: {
                type: "object",
                properties: {
                  assemblyId: { type: "string", minLength: 1 },
                  annotationSetId: { type: "string", minLength: 1 },
                  sequenceIds: { type: "array", items: { type: "string", minLength: 1 } },
                },
                required: ["assemblyId", "annotationSetId", "sequenceIds"],
                additionalProperties: false,
              },
            },
            required: ["query", "subject"],
            additionalProperties: false,
          },
          assemblies: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", minLength: 1 },
                label: { type: "string" },
                accession: { type: ["string", "null"] },
              },
              required: ["id", "accession"],
              additionalProperties: false,
            },
          },
          sequences: {
            type: "array",
            items: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                id: { type: "string", minLength: 1 },
                label: { type: "string" },
                length: {
                  anyOf: [
                    { type: "integer", minimum: 1, maximum: 9007199254740991 },
                    { type: "null" },
                  ],
                },
              },
              required: ["assemblyId", "id", "length"],
              additionalProperties: false,
            },
          },
          annotationSets: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", minLength: 1 },
                assemblyId: { type: "string", minLength: 1 },
                label: { type: "string" },
                version: { type: ["string", "null"] },
              },
              required: ["id", "assemblyId", "version"],
              additionalProperties: false,
            },
          },
          features: {
            type: "array",
            items: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                id: { type: "string", minLength: 1 },
                sequence: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
                start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                kind: { type: "string", minLength: 1 },
                strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
                label: { type: "string" },
              },
              required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
              additionalProperties: false,
            },
          },
          anchorPairs: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", minLength: 1 },
                query: {
                  type: "object",
                  properties: {
                    annotationSetId: { type: "string", minLength: 1 },
                    featureId: { type: "string", minLength: 1 },
                  },
                  required: ["annotationSetId", "featureId"],
                  additionalProperties: false,
                },
                subject: {
                  type: "object",
                  properties: {
                    annotationSetId: { type: "string", minLength: 1 },
                    featureId: { type: "string", minLength: 1 },
                  },
                  required: ["annotationSetId", "featureId"],
                  additionalProperties: false,
                },
              },
              required: ["id", "query", "subject"],
              additionalProperties: false,
            },
          },
          observations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", minLength: 1 },
                pairId: { type: "string", minLength: 1 },
                sourceId: { type: "string", minLength: 1 },
                sourceGroup: {
                  anyOf: [
                    {
                      type: "object",
                      properties: {
                        sourceId: { type: "string", minLength: 1 },
                        groupId: { type: "string", minLength: 1 },
                      },
                      required: ["sourceId", "groupId"],
                      additionalProperties: false,
                    },
                    { type: "null" },
                  ],
                },
                sourceRecord: { type: ["string", "null"] },
                tags: { type: "array", items: { type: "string" } },
                scores: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      raw: { type: "string" },
                      definitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
                      numericValue: { type: ["number", "null"] },
                    },
                    required: ["raw", "definitionId", "numericValue"],
                    additionalProperties: false,
                  },
                },
              },
              required: [
                "id",
                "pairId",
                "sourceId",
                "sourceGroup",
                "sourceRecord",
                "tags",
                "scores",
              ],
              additionalProperties: false,
            },
          },
          blocks: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", minLength: 1 },
                query: {
                  type: "object",
                  properties: {
                    sequence: {
                      type: "object",
                      properties: {
                        assemblyId: { type: "string", minLength: 1 },
                        sequenceId: { type: "string", minLength: 1 },
                      },
                      required: ["assemblyId", "sequenceId"],
                      additionalProperties: false,
                    },
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["sequence", "start", "end"],
                  additionalProperties: false,
                },
                subject: {
                  type: "object",
                  properties: {
                    sequence: {
                      type: "object",
                      properties: {
                        assemblyId: { type: "string", minLength: 1 },
                        sequenceId: { type: "string", minLength: 1 },
                      },
                      required: ["assemblyId", "sequenceId"],
                      additionalProperties: false,
                    },
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["sequence", "start", "end"],
                  additionalProperties: false,
                },
                orientation: { type: "string", enum: ["forward", "reverse", "unknown"] },
                membershipCoverage: {
                  type: "string",
                  enum: ["complete", "partial", "unavailable"],
                },
                sourceIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
                metrics: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      name: { type: "string", minLength: 1 },
                      value: { type: "number" },
                      description: { type: "string" },
                      sourceIds: { type: "array", items: { type: "string", minLength: 1 } },
                    },
                    required: ["name", "value", "description", "sourceIds"],
                    additionalProperties: false,
                  },
                },
              },
              required: [
                "id",
                "query",
                "subject",
                "orientation",
                "membershipCoverage",
                "sourceIds",
                "metrics",
              ],
              additionalProperties: false,
            },
          },
          memberships: {
            type: "array",
            items: {
              type: "object",
              properties: {
                blockId: { type: "string", minLength: 1 },
                pairId: { type: "string", minLength: 1 },
                observationIds: {
                  minItems: 1,
                  type: "array",
                  items: { type: "string", minLength: 1 },
                },
              },
              required: ["blockId", "pairId", "observationIds"],
              additionalProperties: false,
            },
          },
          sources: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", minLength: 1 },
                kind: { type: "string", enum: ["file", "manual", "synthetic"] },
                label: { type: "string" },
                uri: { type: ["string", "null"] },
                sha256: {
                  anyOf: [{ type: "string", pattern: "^[0-9a-fA-F]{64}$" }, { type: "null" }],
                },
                producer: {
                  type: "object",
                  properties: {
                    name: { type: ["string", "null"] },
                    version: { type: ["string", "null"] },
                  },
                  required: ["name", "version"],
                  additionalProperties: false,
                },
              },
              required: ["id", "kind", "label", "uri", "sha256", "producer"],
              additionalProperties: false,
            },
          },
          sourceGroups: {
            type: "array",
            items: {
              type: "object",
              properties: {
                sourceId: { type: "string", minLength: 1 },
                id: { type: "string", minLength: 1 },
                rawHeader: { type: ["string", "null"] },
                ordinal: {
                  anyOf: [
                    { type: "integer", minimum: 1, maximum: 9007199254740991 },
                    { type: "null" },
                  ],
                },
              },
              required: ["sourceId", "id", "rawHeader", "ordinal"],
              additionalProperties: false,
            },
          },
          sourceMappings: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", minLength: 1 },
                sourceGroup: {
                  type: "object",
                  properties: {
                    sourceId: { type: "string", minLength: 1 },
                    groupId: { type: "string", minLength: 1 },
                  },
                  required: ["sourceId", "groupId"],
                  additionalProperties: false,
                },
                blockIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
                basis: {
                  type: "object",
                  properties: {
                    kind: { type: "string", enum: ["shared-pairs", "explicit"] },
                    observationIds: { type: "array", items: { type: "string", minLength: 1 } },
                    description: { type: "string", minLength: 1 },
                  },
                  required: ["kind", "observationIds", "description"],
                  additionalProperties: false,
                },
              },
              required: ["id", "sourceGroup", "blockIds", "basis"],
              additionalProperties: false,
            },
          },
          scoreDefinitions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string", minLength: 1 },
                name: { type: "string", minLength: 1 },
                description: { type: "string" },
                units: { type: ["string", "null"] },
                direction: { type: "string", enum: ["higher", "lower", "unspecified"] },
              },
              required: ["id", "name", "description", "units", "direction"],
              additionalProperties: false,
            },
          },
          provenance: {
            type: "object",
            properties: {
              sourceIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
              transformations: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string", minLength: 1 },
                    version: { type: ["string", "null"] },
                    inputSourceIds: { type: "array", items: { type: "string", minLength: 1 } },
                    options: {
                      type: "object",
                      propertyNames: { type: "string" },
                      additionalProperties: { $ref: "#/$defs/__schema0" },
                    },
                    description: { type: "string" },
                  },
                  required: ["name", "version", "inputSourceIds", "options", "description"],
                  additionalProperties: false,
                },
              },
            },
            required: ["sourceIds", "transformations"],
            additionalProperties: false,
          },
        },
        required: [
          "schemaVersion",
          "datasetId",
          "revision",
          "coordinateSystem",
          "comparison",
          "assemblies",
          "sequences",
          "annotationSets",
          "features",
          "anchorPairs",
          "observations",
          "blocks",
          "memberships",
          "sources",
          "sourceGroups",
          "sourceMappings",
          "scoreDefinitions",
          "provenance",
        ],
        additionalProperties: false,
      },
      diagnostics: {
        type: "array",
        items: {
          type: "object",
          properties: {
            code: { type: "string", minLength: 1 },
            severity: { type: "string", enum: ["error", "warning"] },
            path: {
              type: "array",
              items: {
                anyOf: [
                  { type: "string" },
                  { type: "integer", minimum: 0, maximum: 9007199254740991 },
                ],
              },
            },
            record: {
              type: "object",
              properties: {
                collection: { type: "string" },
                index: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                id: { type: "string" },
              },
              required: ["collection", "index"],
              additionalProperties: false,
            },
            message: { type: "string" },
          },
          required: ["code", "severity", "path", "message"],
          additionalProperties: false,
        },
      },
    },
    required: ["ok", "value", "diagnostics"],
    additionalProperties: false,
    $defs: {
      __schema0: {
        anyOf: [
          { type: "string" },
          { type: "number" },
          { type: "boolean" },
          { type: "null" },
          { type: "array", items: { $ref: "#/$defs/__schema0" } },
          {
            type: "object",
            propertyNames: { type: "string" },
            additionalProperties: { $ref: "#/$defs/__schema0" },
          },
        ],
      },
    },
  },
  DatasetReference: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      datasetId: { type: "string", minLength: 1 },
      revision: { type: "string", minLength: 1 },
    },
    required: ["datasetId", "revision"],
    additionalProperties: false,
  },
  RegionRequestData: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      query: {
        type: "object",
        properties: {
          sequence: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              sequenceId: { type: "string", minLength: 1 },
            },
            required: ["assemblyId", "sequenceId"],
            additionalProperties: false,
          },
          start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["sequence", "start", "end"],
        additionalProperties: false,
      },
      subject: {
        type: "object",
        properties: {
          sequence: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              sequenceId: { type: "string", minLength: 1 },
            },
            required: ["assemblyId", "sequenceId"],
            additionalProperties: false,
          },
          start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["sequence", "start", "end"],
        additionalProperties: false,
      },
      queryMode: { type: "string", enum: ["contained", "overlap"] },
      subjectMode: { type: "string", enum: ["contained", "overlap"] },
    },
    required: ["query", "subject"],
    additionalProperties: false,
  },
  StoreOptionsData: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      coordinates: { type: "string", enum: ["ordinary", "typed"] },
      indexes: { type: "string", enum: ["ordinary", "typed"] },
      adjacency: { type: "string", enum: ["ordinary", "typed"] },
      selections: { type: "string", enum: ["ordinary", "typed"] },
    },
    additionalProperties: false,
  },
  DetailFactorData: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      coordinates: { type: "string", enum: ["rows", "ordinary", "typed"] },
      keys: { type: "string", enum: ["serialized", "cached", "ordinal"] },
    },
    required: ["coordinates", "keys"],
    additionalProperties: false,
  },
  PrepareOptionsData: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      stores: {
        type: "object",
        properties: {
          coordinates: { type: "string", enum: ["ordinary", "typed"] },
          indexes: { type: "string", enum: ["ordinary", "typed"] },
          adjacency: { type: "string", enum: ["ordinary", "typed"] },
          selections: { type: "string", enum: ["ordinary", "typed"] },
        },
        additionalProperties: false,
      },
      detail: {
        type: "object",
        properties: {
          coordinates: { type: "string", enum: ["rows", "ordinary", "typed"] },
          keys: { type: "string", enum: ["serialized", "cached", "ordinal"] },
        },
        required: ["coordinates", "keys"],
        additionalProperties: false,
      },
      ownership: { type: "string", enum: ["rows", "compact"] },
      construction: { type: "string", enum: ["descriptor", "dense"] },
    },
    additionalProperties: false,
  },
  SequenceSummary: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      sequence: {
        type: "object",
        properties: {
          assemblyId: { type: "string", minLength: 1 },
          sequenceId: { type: "string", minLength: 1 },
        },
        required: ["assemblyId", "sequenceId"],
        additionalProperties: false,
      },
      length: {
        anyOf: [{ type: "integer", minimum: 0, maximum: 9007199254740991 }, { type: "null" }],
      },
      observedExtent: {
        anyOf: [
          {
            type: "object",
            properties: {
              start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            },
            required: ["start", "end"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      dataExtent: {
        anyOf: [
          {
            type: "object",
            properties: {
              start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            },
            required: ["start", "end"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      displayDomain: {
        anyOf: [
          {
            type: "object",
            properties: {
              start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            },
            required: ["start", "end"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      extentBasis: { type: "string", enum: ["full-length", "data-extent", "unavailable"] },
      featureCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    },
    required: [
      "sequence",
      "length",
      "observedExtent",
      "dataExtent",
      "displayDomain",
      "extentBasis",
      "featureCount",
    ],
    additionalProperties: false,
  },
  DatasetSummary: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      datasetId: { type: "string", minLength: 1 },
      revision: { type: "string", minLength: 1 },
      counts: {
        type: "object",
        properties: {
          features: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          pairs: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          observations: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          blocks: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          memberships: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["features", "pairs", "observations", "blocks", "memberships"],
        additionalProperties: false,
      },
      orientationCounts: {
        type: "object",
        properties: {
          forward: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          reverse: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          unknown: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["forward", "reverse", "unknown"],
        additionalProperties: false,
      },
      coverageCounts: {
        type: "object",
        properties: {
          complete: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          partial: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          unavailable: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["complete", "partial", "unavailable"],
        additionalProperties: false,
      },
      query: {
        type: "array",
        items: {
          type: "object",
          properties: {
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            length: {
              anyOf: [{ type: "integer", minimum: 0, maximum: 9007199254740991 }, { type: "null" }],
            },
            observedExtent: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["start", "end"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            dataExtent: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["start", "end"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            displayDomain: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["start", "end"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            extentBasis: { type: "string", enum: ["full-length", "data-extent", "unavailable"] },
            featureCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          },
          required: [
            "sequence",
            "length",
            "observedExtent",
            "dataExtent",
            "displayDomain",
            "extentBasis",
            "featureCount",
          ],
          additionalProperties: false,
        },
      },
      subject: {
        type: "array",
        items: {
          type: "object",
          properties: {
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            length: {
              anyOf: [{ type: "integer", minimum: 0, maximum: 9007199254740991 }, { type: "null" }],
            },
            observedExtent: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["start", "end"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            dataExtent: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["start", "end"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            displayDomain: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["start", "end"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            extentBasis: { type: "string", enum: ["full-length", "data-extent", "unavailable"] },
            featureCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          },
          required: [
            "sequence",
            "length",
            "observedExtent",
            "dataExtent",
            "displayDomain",
            "extentBasis",
            "featureCount",
          ],
          additionalProperties: false,
        },
      },
    },
    required: [
      "datasetId",
      "revision",
      "counts",
      "orientationCounts",
      "coverageCounts",
      "query",
      "subject",
    ],
    additionalProperties: false,
  },
  SelectionCounts: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      queryFeatures: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      subjectFeatures: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      pairs: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      observations: { type: "integer", minimum: 0, maximum: 9007199254740991 },
    },
    required: ["queryFeatures", "subjectFeatures", "pairs", "observations"],
    additionalProperties: false,
  },
  RegionSelection: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      datasetId: { type: "string", minLength: 1 },
      revision: { type: "string", minLength: 1 },
      queryMode: { type: "string", enum: ["contained", "overlap"] },
      subjectMode: { type: "string", enum: ["contained", "overlap"] },
      queryFeatures: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
            label: { type: "string" },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      subjectFeatures: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
            label: { type: "string" },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      pairs: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            query: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
            subject: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
          },
          required: ["id", "query", "subject"],
          additionalProperties: false,
        },
      },
      observations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            pairId: { type: "string", minLength: 1 },
            sourceId: { type: "string", minLength: 1 },
            sourceGroup: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    sourceId: { type: "string", minLength: 1 },
                    groupId: { type: "string", minLength: 1 },
                  },
                  required: ["sourceId", "groupId"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            sourceRecord: { type: ["string", "null"] },
            tags: { type: "array", items: { type: "string" } },
            scores: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  raw: { type: "string" },
                  definitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
                  numericValue: { type: ["number", "null"] },
                },
                required: ["raw", "definitionId", "numericValue"],
                additionalProperties: false,
              },
            },
          },
          required: ["id", "pairId", "sourceId", "sourceGroup", "sourceRecord", "tags", "scores"],
          additionalProperties: false,
        },
      },
    },
    required: [
      "datasetId",
      "revision",
      "queryMode",
      "subjectMode",
      "queryFeatures",
      "subjectFeatures",
      "pairs",
      "observations",
    ],
    additionalProperties: false,
  },
  BlockSelection: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      datasetId: { type: "string", minLength: 1 },
      revision: { type: "string", minLength: 1 },
      block: {
        type: "object",
        properties: {
          id: { type: "string", minLength: 1 },
          query: {
            type: "object",
            properties: {
              sequence: {
                type: "object",
                properties: {
                  assemblyId: { type: "string", minLength: 1 },
                  sequenceId: { type: "string", minLength: 1 },
                },
                required: ["assemblyId", "sequenceId"],
                additionalProperties: false,
              },
              start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            },
            required: ["sequence", "start", "end"],
            additionalProperties: false,
          },
          subject: {
            type: "object",
            properties: {
              sequence: {
                type: "object",
                properties: {
                  assemblyId: { type: "string", minLength: 1 },
                  sequenceId: { type: "string", minLength: 1 },
                },
                required: ["assemblyId", "sequenceId"],
                additionalProperties: false,
              },
              start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            },
            required: ["sequence", "start", "end"],
            additionalProperties: false,
          },
          orientation: { type: "string", enum: ["forward", "reverse", "unknown"] },
          membershipCoverage: { type: "string", enum: ["complete", "partial", "unavailable"] },
          sourceIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
          metrics: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string", minLength: 1 },
                value: { type: "number" },
                description: { type: "string" },
                sourceIds: { type: "array", items: { type: "string", minLength: 1 } },
              },
              required: ["name", "value", "description", "sourceIds"],
              additionalProperties: false,
            },
          },
        },
        required: [
          "id",
          "query",
          "subject",
          "orientation",
          "membershipCoverage",
          "sourceIds",
          "metrics",
        ],
        additionalProperties: false,
      },
      membershipCoverage: { type: "string", enum: ["complete", "partial", "unavailable"] },
      memberships: {
        type: "array",
        items: {
          type: "object",
          properties: {
            blockId: { type: "string", minLength: 1 },
            pairId: { type: "string", minLength: 1 },
            observationIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
          },
          required: ["blockId", "pairId", "observationIds"],
          additionalProperties: false,
        },
      },
      pairs: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            query: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
            subject: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
          },
          required: ["id", "query", "subject"],
          additionalProperties: false,
        },
      },
      observations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            pairId: { type: "string", minLength: 1 },
            sourceId: { type: "string", minLength: 1 },
            sourceGroup: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    sourceId: { type: "string", minLength: 1 },
                    groupId: { type: "string", minLength: 1 },
                  },
                  required: ["sourceId", "groupId"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            sourceRecord: { type: ["string", "null"] },
            tags: { type: "array", items: { type: "string" } },
            scores: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  raw: { type: "string" },
                  definitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
                  numericValue: { type: ["number", "null"] },
                },
                required: ["raw", "definitionId", "numericValue"],
                additionalProperties: false,
              },
            },
          },
          required: ["id", "pairId", "sourceId", "sourceGroup", "sourceRecord", "tags", "scores"],
          additionalProperties: false,
        },
      },
      queryFeatures: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
            label: { type: "string" },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      subjectFeatures: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
            label: { type: "string" },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      relations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            pairId: { type: "string", minLength: 1 },
            query: { type: "string", enum: ["contained", "overlapping", "outside"] },
            subject: { type: "string", enum: ["contained", "overlapping", "outside"] },
          },
          required: ["pairId", "query", "subject"],
          additionalProperties: false,
        },
      },
    },
    required: [
      "datasetId",
      "revision",
      "block",
      "membershipCoverage",
      "memberships",
      "pairs",
      "observations",
      "queryFeatures",
      "subjectFeatures",
      "relations",
    ],
    additionalProperties: false,
  },
  Inspection: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      datasetId: { type: "string", minLength: 1 },
      revision: { type: "string", minLength: 1 },
      queryMode: { type: "string", enum: ["contained", "overlap"] },
      subjectMode: { type: "string", enum: ["contained", "overlap"] },
      queryFeatures: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
            label: { type: "string" },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      subjectFeatures: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
            label: { type: "string" },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      pairs: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            query: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
            subject: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
          },
          required: ["id", "query", "subject"],
          additionalProperties: false,
        },
      },
      observations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            pairId: { type: "string", minLength: 1 },
            sourceId: { type: "string", minLength: 1 },
            sourceGroup: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    sourceId: { type: "string", minLength: 1 },
                    groupId: { type: "string", minLength: 1 },
                  },
                  required: ["sourceId", "groupId"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            sourceRecord: { type: ["string", "null"] },
            tags: { type: "array", items: { type: "string" } },
            scores: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  raw: { type: "string" },
                  definitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
                  numericValue: { type: ["number", "null"] },
                },
                required: ["raw", "definitionId", "numericValue"],
                additionalProperties: false,
              },
            },
          },
          required: ["id", "pairId", "sourceId", "sourceGroup", "sourceRecord", "tags", "scores"],
          additionalProperties: false,
        },
      },
      totals: {
        type: "object",
        properties: {
          queryFeatures: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          subjectFeatures: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          pairs: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          observations: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["queryFeatures", "subjectFeatures", "pairs", "observations"],
        additionalProperties: false,
      },
      truncated: { type: "boolean" },
      truncation: {
        type: "object",
        properties: {
          queryFeatures: { type: "boolean" },
          subjectFeatures: { type: "boolean" },
          pairs: { type: "boolean" },
          observations: { type: "boolean" },
        },
        required: ["queryFeatures", "subjectFeatures", "pairs", "observations"],
        additionalProperties: false,
      },
    },
    required: [
      "datasetId",
      "revision",
      "queryMode",
      "subjectMode",
      "queryFeatures",
      "subjectFeatures",
      "pairs",
      "observations",
      "totals",
      "truncated",
      "truncation",
    ],
    additionalProperties: false,
  },
  DetailTable: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      datasetId: { type: "string", minLength: 1 },
      revision: { type: "string", minLength: 1 },
      queryFeatures: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      subjectFeatures: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      pairs: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            query: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                id: { type: "string", minLength: 1 },
                sequence: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
                start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                kind: { type: "string", minLength: 1 },
                strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
              },
              required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
              additionalProperties: false,
            },
            subject: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                id: { type: "string", minLength: 1 },
                sequence: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
                start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                kind: { type: "string", minLength: 1 },
                strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
              },
              required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
              additionalProperties: false,
            },
            observationIds: { type: "array", items: { type: "string", minLength: 1 } },
          },
          required: ["id", "query", "subject", "observationIds"],
          additionalProperties: false,
        },
      },
      observations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            pairId: { type: "string", minLength: 1 },
            sourceId: { type: "string", minLength: 1 },
            sourceGroup: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    sourceId: { type: "string", minLength: 1 },
                    groupId: { type: "string", minLength: 1 },
                  },
                  required: ["sourceId", "groupId"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            sourceRecord: { type: ["string", "null"] },
            tags: { type: "array", items: { type: "string" } },
            scores: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  raw: { type: "string" },
                  definitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
                  numericValue: { type: ["number", "null"] },
                },
                required: ["raw", "definitionId", "numericValue"],
                additionalProperties: false,
              },
            },
          },
          required: ["id", "pairId", "sourceId", "sourceGroup", "sourceRecord", "tags", "scores"],
          additionalProperties: false,
        },
      },
    },
    required: [
      "datasetId",
      "revision",
      "queryFeatures",
      "subjectFeatures",
      "pairs",
      "observations",
    ],
    additionalProperties: false,
  },
  GeometryTrack: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      side: { type: "string", enum: ["query", "subject"] },
      sequence: {
        type: "object",
        properties: {
          assemblyId: { type: "string", minLength: 1 },
          sequenceId: { type: "string", minLength: 1 },
        },
        required: ["assemblyId", "sequenceId"],
        additionalProperties: false,
      },
      domain: {
        type: "object",
        properties: {
          start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["start", "end"],
        additionalProperties: false,
      },
      x: { type: "number" },
      y: { type: "number" },
      width: { type: "number" },
      height: { type: "number" },
      extentBasis: { type: "string", enum: ["full-length", "data-extent", "unavailable"] },
    },
    required: ["side", "sequence", "domain", "x", "y", "width", "height", "extentBasis"],
    additionalProperties: false,
  },
  GeometryRibbon: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      blockId: { type: "string", minLength: 1 },
      order: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      orientation: { type: "string", enum: ["forward", "reverse", "unknown"] },
      dashed: { type: "boolean" },
      label: { type: "string" },
      commands: {
        type: "array",
        items: {
          anyOf: [
            {
              type: "array",
              prefixItems: [
                { type: "string", enum: ["M", "L"] },
                { type: "number" },
                { type: "number" },
              ],
              items: false,
              minItems: 3,
              maxItems: 3,
            },
            {
              type: "array",
              prefixItems: [
                { type: "string", const: "C" },
                { type: "number" },
                { type: "number" },
                { type: "number" },
                { type: "number" },
                { type: "number" },
                { type: "number" },
              ],
              items: false,
              minItems: 7,
              maxItems: 7,
            },
            {
              type: "array",
              prefixItems: [{ type: "string", const: "Z" }],
              items: false,
              minItems: 1,
              maxItems: 1,
            },
          ],
        },
      },
      bounds: {
        type: "object",
        properties: {
          x: { type: "number" },
          y: { type: "number" },
          width: { type: "number" },
          height: { type: "number" },
        },
        required: ["x", "y", "width", "height"],
        additionalProperties: false,
      },
      fillRule: { type: "string", const: "nonzero" },
      opacity: { type: "number" },
    },
    required: [
      "blockId",
      "order",
      "orientation",
      "dashed",
      "label",
      "commands",
      "bounds",
      "fillRule",
      "opacity",
    ],
    additionalProperties: false,
  },
  GeometryPathCommand: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    anyOf: [
      {
        type: "array",
        prefixItems: [{ type: "string", enum: ["M", "L"] }, { type: "number" }, { type: "number" }],
        items: false,
        minItems: 3,
        maxItems: 3,
      },
      {
        type: "array",
        prefixItems: [
          { type: "string", const: "C" },
          { type: "number" },
          { type: "number" },
          { type: "number" },
          { type: "number" },
          { type: "number" },
          { type: "number" },
        ],
        items: false,
        minItems: 7,
        maxItems: 7,
      },
      {
        type: "array",
        prefixItems: [{ type: "string", const: "Z" }],
        items: false,
        minItems: 1,
        maxItems: 1,
      },
    ],
  },
  LayoutOptionsData: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      width: { type: "number" },
      height: { type: "number" },
      horizontalPadding: { type: "number" },
      verticalPadding: { type: "number" },
      gap: { type: "number" },
      trackHeight: { type: "number" },
      visibleBlockIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
    },
    required: ["width", "height"],
    additionalProperties: false,
  },
  ParallelGeometry: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    anyOf: [
      {
        type: "object",
        properties: {
          tracks: {
            type: "array",
            items: {
              type: "object",
              properties: {
                side: { type: "string", enum: ["query", "subject"] },
                sequence: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
                domain: {
                  type: "object",
                  properties: {
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["start", "end"],
                  additionalProperties: false,
                },
                x: { type: "number" },
                y: { type: "number" },
                width: { type: "number" },
                height: { type: "number" },
                extentBasis: {
                  type: "string",
                  enum: ["full-length", "data-extent", "unavailable"],
                },
              },
              required: ["side", "sequence", "domain", "x", "y", "width", "height", "extentBasis"],
              additionalProperties: false,
            },
          },
          ribbons: {
            type: "array",
            items: {
              type: "object",
              properties: {
                blockId: { type: "string", minLength: 1 },
                order: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                orientation: { type: "string", enum: ["forward", "reverse", "unknown"] },
                dashed: { type: "boolean" },
                label: { type: "string" },
                commands: {
                  type: "array",
                  items: {
                    anyOf: [
                      {
                        type: "array",
                        prefixItems: [
                          { type: "string", enum: ["M", "L"] },
                          { type: "number" },
                          { type: "number" },
                        ],
                        items: false,
                        minItems: 3,
                        maxItems: 3,
                      },
                      {
                        type: "array",
                        prefixItems: [
                          { type: "string", const: "C" },
                          { type: "number" },
                          { type: "number" },
                          { type: "number" },
                          { type: "number" },
                          { type: "number" },
                          { type: "number" },
                        ],
                        items: false,
                        minItems: 7,
                        maxItems: 7,
                      },
                      {
                        type: "array",
                        prefixItems: [{ type: "string", const: "Z" }],
                        items: false,
                        minItems: 1,
                        maxItems: 1,
                      },
                    ],
                  },
                },
                bounds: {
                  type: "object",
                  properties: {
                    x: { type: "number" },
                    y: { type: "number" },
                    width: { type: "number" },
                    height: { type: "number" },
                  },
                  required: ["x", "y", "width", "height"],
                  additionalProperties: false,
                },
                fillRule: { type: "string", const: "nonzero" },
                opacity: { type: "number" },
              },
              required: [
                "blockId",
                "order",
                "orientation",
                "dashed",
                "label",
                "commands",
                "bounds",
                "fillRule",
                "opacity",
              ],
              additionalProperties: false,
            },
          },
          scale: { type: "number" },
          effectiveGap: { type: "number" },
          status: { type: "string", const: "suspended" },
          reason: { type: "string", const: "insufficient-size" },
        },
        required: ["tracks", "ribbons", "scale", "effectiveGap", "status", "reason"],
        additionalProperties: false,
      },
      {
        type: "object",
        properties: {
          tracks: {
            type: "array",
            items: {
              type: "object",
              properties: {
                side: { type: "string", enum: ["query", "subject"] },
                sequence: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
                domain: {
                  type: "object",
                  properties: {
                    start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                    end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                  },
                  required: ["start", "end"],
                  additionalProperties: false,
                },
                x: { type: "number" },
                y: { type: "number" },
                width: { type: "number" },
                height: { type: "number" },
                extentBasis: {
                  type: "string",
                  enum: ["full-length", "data-extent", "unavailable"],
                },
              },
              required: ["side", "sequence", "domain", "x", "y", "width", "height", "extentBasis"],
              additionalProperties: false,
            },
          },
          ribbons: {
            type: "array",
            items: {
              type: "object",
              properties: {
                blockId: { type: "string", minLength: 1 },
                order: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                orientation: { type: "string", enum: ["forward", "reverse", "unknown"] },
                dashed: { type: "boolean" },
                label: { type: "string" },
                commands: {
                  type: "array",
                  items: {
                    anyOf: [
                      {
                        type: "array",
                        prefixItems: [
                          { type: "string", enum: ["M", "L"] },
                          { type: "number" },
                          { type: "number" },
                        ],
                        items: false,
                        minItems: 3,
                        maxItems: 3,
                      },
                      {
                        type: "array",
                        prefixItems: [
                          { type: "string", const: "C" },
                          { type: "number" },
                          { type: "number" },
                          { type: "number" },
                          { type: "number" },
                          { type: "number" },
                          { type: "number" },
                        ],
                        items: false,
                        minItems: 7,
                        maxItems: 7,
                      },
                      {
                        type: "array",
                        prefixItems: [{ type: "string", const: "Z" }],
                        items: false,
                        minItems: 1,
                        maxItems: 1,
                      },
                    ],
                  },
                },
                bounds: {
                  type: "object",
                  properties: {
                    x: { type: "number" },
                    y: { type: "number" },
                    width: { type: "number" },
                    height: { type: "number" },
                  },
                  required: ["x", "y", "width", "height"],
                  additionalProperties: false,
                },
                fillRule: { type: "string", const: "nonzero" },
                opacity: { type: "number" },
              },
              required: [
                "blockId",
                "order",
                "orientation",
                "dashed",
                "label",
                "commands",
                "bounds",
                "fillRule",
                "opacity",
              ],
              additionalProperties: false,
            },
          },
          scale: { type: "number" },
          effectiveGap: { type: "number" },
          status: { type: "string", const: "ready" },
          emptyLabel: {
            anyOf: [
              { type: "string", enum: ["No blocks", "No available extents"] },
              { type: "null" },
            ],
          },
          unavailable: {
            type: "object",
            properties: {
              query: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
              },
              subject: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
              },
            },
            required: ["query", "subject"],
            additionalProperties: false,
          },
        },
        required: [
          "tracks",
          "ribbons",
          "scale",
          "effectiveGap",
          "status",
          "emptyLabel",
          "unavailable",
        ],
        additionalProperties: false,
      },
    ],
  },
} as const;
