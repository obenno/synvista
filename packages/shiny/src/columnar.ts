import {
  prepareDataset,
  summarizeDataset,
  validateDataset,
  type AnchorObservation,
  type AnchorPair,
  type AnnotationFeature,
  type AnnotationSet,
  type BlockMetric,
  type GenomeAssembly,
  type Membership,
  type ObservationScore,
  type PreparedDataset,
  type ReferenceSequence,
  type ScoreDefinition,
  type SourceArtifact,
  type SourceGroup,
  type SourceMapping,
  type SyntenyBlock,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import {
  SYNVISTA_COLUMNAR_FORMAT,
  fromCoreOrBrowserDiagnostic,
  makeShinyDiagnostic,
  shinyFail,
  shinyOk,
  type ShinyDiagnostic,
  type ShinyResult,
  type SynvistaColumnarEnvelope,
} from "./types.js";

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isPreparedDatasetCandidate(input: unknown): input is PreparedDataset {
  return (
    isPlainRecord(input) &&
    typeof input.datasetId === "string" &&
    typeof input.revision === "string" &&
    typeof input.fingerprint === "string" &&
    !("schemaVersion" in input) &&
    !("format" in input)
  );
}

interface CheckedTable {
  readonly rowCount: number;
  readonly cols: Record<string, readonly unknown[]>;
}

function validateColumnarTable(
  rawTable: unknown,
  tableName: string,
  requiredCols: readonly string[],
  optionalCols: readonly string[],
  errors: ShinyDiagnostic[],
): CheckedTable | null {
  if (rawTable === undefined || rawTable === null) {
    if (requiredCols.length === 0) {
      return { rowCount: 0, cols: {} };
    }
    errors.push(
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        [tableName],
        `Missing required columnar table "${tableName}".`,
      ),
    );
    return null;
  }

  if (!isPlainRecord(rawTable)) {
    errors.push(
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        [tableName],
        `Columnar table "${tableName}" must be an object of column arrays.`,
      ),
    );
    return null;
  }

  const allowed = new Set<string>([...requiredCols, ...optionalCols]);
  const cols: Record<string, readonly unknown[]> = Object.create(null) as Record<
    string,
    readonly unknown[]
  >;
  let expectedLength: number | null = null;
  let valid = true;

  for (const colName of requiredCols) {
    if (!(colName in rawTable) || rawTable[colName] === undefined) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          [tableName, colName],
          `Missing required column "${tableName}.${colName}".`,
        ),
      );
      valid = false;
      continue;
    }
    const val = rawTable[colName];
    if (!Array.isArray(val)) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          [tableName, colName],
          `Column "${tableName}.${colName}" must be an array.`,
        ),
      );
      valid = false;
      continue;
    }
    if (expectedLength === null) {
      expectedLength = val.length;
    } else if (val.length !== expectedLength) {
      errors.push(
        makeShinyDiagnostic(
          "column-length-mismatch",
          "error",
          [tableName, colName],
          `Column "${tableName}.${colName}" has length ${val.length}, expected ${expectedLength}.`,
        ),
      );
      valid = false;
      continue;
    }
    cols[colName] = val;
  }

  for (const colName of Object.keys(rawTable)) {
    if (requiredCols.includes(colName)) continue;
    const val = rawTable[colName];
    if (val === undefined) continue;
    if (!allowed.has(colName)) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          [tableName, colName],
          `Unknown column "${tableName}.${colName}".`,
        ),
      );
      valid = false;
      continue;
    }
    if (!Array.isArray(val)) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          [tableName, colName],
          `Column "${tableName}.${colName}" must be an array.`,
        ),
      );
      valid = false;
      continue;
    }
    if (expectedLength === null) {
      expectedLength = val.length;
    } else if (val.length !== expectedLength) {
      errors.push(
        makeShinyDiagnostic(
          "column-length-mismatch",
          "error",
          [tableName, colName],
          `Column "${tableName}.${colName}" has length ${val.length}, expected ${expectedLength}.`,
        ),
      );
      valid = false;
      continue;
    }
    cols[colName] = val;
  }

  if (!valid) return null;
  return { rowCount: expectedLength ?? 0, cols };
}

function validateOptionalTable(
  rawTable: unknown,
  tableName: string,
  requiredWhenPresent: readonly string[],
  optionalCols: readonly string[],
  errors: ShinyDiagnostic[],
): CheckedTable | null {
  if (rawTable === undefined || rawTable === null) {
    return { rowCount: 0, cols: {} };
  }
  if (isPlainRecord(rawTable) && Object.keys(rawTable).length === 0) {
    return { rowCount: 0, cols: {} };
  }
  return validateColumnarTable(rawTable, tableName, requiredWhenPresent, optionalCols, errors);
}

function unpackColumnarObject(raw: Record<string, unknown>): ShinyResult<SyntenyDataset> {
  const errors: ShinyDiagnostic[] = [];

  if (raw.schemaVersion !== "0.1.0") {
    errors.push(
      makeShinyDiagnostic(
        "unsupported-schema",
        "error",
        ["schemaVersion"],
        `Unsupported columnar envelope schemaVersion "${String(raw.schemaVersion)}"; expected "0.1.0".`,
      ),
    );
  }
  if (raw.coordinateSystem !== undefined && raw.coordinateSystem !== "zero-based-half-open") {
    errors.push(
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        ["coordinateSystem"],
        `Unsupported coordinateSystem "${String(raw.coordinateSystem)}"; expected "zero-based-half-open".`,
      ),
    );
  }
  if (typeof raw.datasetId !== "string" || raw.datasetId.length === 0) {
    errors.push(
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        ["datasetId"],
        "Columnar envelope datasetId must be a non-empty string.",
      ),
    );
  }
  if (typeof raw.revision !== "string" || raw.revision.length === 0) {
    errors.push(
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        ["revision"],
        "Columnar envelope revision must be a non-empty string.",
      ),
    );
  }
  if (!isPlainRecord(raw.comparison)) {
    errors.push(
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        ["comparison"],
        "Columnar envelope comparison must be an object with query and subject roles.",
      ),
    );
  }
  if (!isPlainRecord(raw.provenance)) {
    errors.push(
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        ["provenance"],
        "Columnar envelope provenance must be an object.",
      ),
    );
  }

  const assembliesTbl = validateColumnarTable(
    raw.assemblies,
    "assemblies",
    ["id"],
    ["label", "accession"],
    errors,
  );
  const sequencesTbl = validateColumnarTable(
    raw.sequences,
    "sequences",
    ["assemblyId", "id"],
    ["label", "length"],
    errors,
  );
  const annotationSetsTbl = validateColumnarTable(
    raw.annotationSets,
    "annotationSets",
    ["id", "assemblyId"],
    ["label", "version"],
    errors,
  );
  const featuresTbl = validateOptionalTable(
    raw.features,
    "features",
    ["annotationSetId", "id", "assemblyId", "sequenceId", "start", "end", "kind", "strand"],
    ["label"],
    errors,
  );
  const anchorPairsTbl = validateOptionalTable(
    raw.anchorPairs,
    "anchorPairs",
    ["id", "queryFeatureId", "subjectFeatureId"],
    ["queryAnnotationSetId", "subjectAnnotationSetId"],
    errors,
  );
  const observationsTbl = validateOptionalTable(
    raw.observations,
    "observations",
    ["id", "pairId", "sourceId"],
    [
      "sourceGroupSourceId",
      "sourceGroupId",
      "sourceRecord",
      "tags",
      "scores",
      "scoreRaw",
      "scoreDefinitionId",
      "scoreNumericValue",
    ],
    errors,
  );
  const blocksTbl = validateOptionalTable(
    raw.blocks,
    "blocks",
    [
      "id",
      "querySequenceId",
      "queryStart",
      "queryEnd",
      "subjectSequenceId",
      "subjectStart",
      "subjectEnd",
      "orientation",
      "membershipCoverage",
    ],
    ["queryAssemblyId", "subjectAssemblyId", "sourceIds", "sourceId", "metrics"],
    errors,
  );
  const membershipsTbl = validateOptionalTable(
    raw.memberships,
    "memberships",
    ["blockId", "pairId"],
    ["observationIds", "observationId"],
    errors,
  );
  const sourcesTbl = validateColumnarTable(
    raw.sources,
    "sources",
    ["id", "kind", "label"],
    ["uri", "sha256", "producerName", "producerVersion"],
    errors,
  );
  const sourceGroupsTbl = validateOptionalTable(
    raw.sourceGroups,
    "sourceGroups",
    ["sourceId", "id"],
    ["rawHeader", "ordinal"],
    errors,
  );
  const sourceMappingsTbl = validateOptionalTable(
    raw.sourceMappings,
    "sourceMappings",
    ["id", "sourceId", "groupId", "blockIds", "basisKind", "basisDescription"],
    ["basisObservationIds"],
    errors,
  );
  const scoreDefsTbl = validateOptionalTable(
    raw.scoreDefinitions,
    "scoreDefinitions",
    ["id", "name", "direction"],
    ["description", "units"],
    errors,
  );

  // Check mutually exclusive shorthand/full columns
  if (observationsTbl && observationsTbl.rowCount > 0) {
    const hasNestedScores = "scores" in observationsTbl.cols;
    const hasFlatScore =
      "scoreRaw" in observationsTbl.cols ||
      "scoreDefinitionId" in observationsTbl.cols ||
      "scoreNumericValue" in observationsTbl.cols;
    if (hasNestedScores && hasFlatScore) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          ["observations"],
          'Columnar table "observations" cannot mix nested "scores" with flat "scoreRaw"/"scoreDefinitionId"/"scoreNumericValue" columns.',
        ),
      );
    } else if (hasFlatScore && !("scoreRaw" in observationsTbl.cols)) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          ["observations", "scoreRaw"],
          'Flat score columns on "observations" require "scoreRaw".',
        ),
      );
    }
  }

  if (blocksTbl && blocksTbl.rowCount > 0) {
    const hasSourceIds = "sourceIds" in blocksTbl.cols;
    const hasSourceId = "sourceId" in blocksTbl.cols;
    if (hasSourceIds && hasSourceId) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          ["blocks"],
          'Columnar table "blocks" cannot supply both "sourceIds" and "sourceId".',
        ),
      );
    } else if (!hasSourceIds && !hasSourceId) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          ["blocks", "sourceIds"],
          'Columnar table "blocks" requires either "sourceIds" or "sourceId".',
        ),
      );
    }
  }

  if (membershipsTbl && membershipsTbl.rowCount > 0) {
    const hasObsIds = "observationIds" in membershipsTbl.cols;
    const hasObsId = "observationId" in membershipsTbl.cols;
    if (hasObsIds && hasObsId) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          ["memberships"],
          'Columnar table "memberships" cannot supply both "observationIds" and "observationId".',
        ),
      );
    } else if (!hasObsIds && !hasObsId) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          ["memberships", "observationIds"],
          'Columnar table "memberships" requires either "observationIds" or "observationId".',
        ),
      );
    }
  }

  if (
    errors.length > 0 ||
    !assembliesTbl ||
    !sequencesTbl ||
    !annotationSetsTbl ||
    !featuresTbl ||
    !anchorPairsTbl ||
    !observationsTbl ||
    !blocksTbl ||
    !membershipsTbl ||
    !sourcesTbl ||
    !sourceGroupsTbl ||
    !sourceMappingsTbl ||
    !scoreDefsTbl
  ) {
    return shinyFail(errors);
  }

  const comparison = raw.comparison as SyntenyDataset["comparison"];
  const defaultQueryAsm = comparison.query?.assemblyId ?? "";
  const defaultSubjectAsm = comparison.subject?.assemblyId ?? "";
  const defaultQueryAnn = comparison.query?.annotationSetId ?? "";
  const defaultSubjectAnn = comparison.subject?.annotationSetId ?? "";

  // 1. assemblies
  const assemblies = new Array<GenomeAssembly>(assembliesTbl.rowCount);
  {
    const idCol = assembliesTbl.cols.id as readonly string[];
    const labelCol = assembliesTbl.cols.label as readonly (string | null | undefined)[] | undefined;
    const accCol = assembliesTbl.cols.accession as readonly (string | null)[] | undefined;
    for (let i = 0; i < assembliesTbl.rowCount; i += 1) {
      const label = labelCol?.[i];
      const item: GenomeAssembly = {
        id: idCol[i]!,
        accession: accCol ? (accCol[i] ?? null) : null,
      };
      if (label !== undefined && label !== null) {
        item.label = label;
      }
      assemblies[i] = item;
    }
  }

  // 2. sequences
  const sequences = new Array<ReferenceSequence>(sequencesTbl.rowCount);
  {
    const asmCol = sequencesTbl.cols.assemblyId as readonly string[];
    const idCol = sequencesTbl.cols.id as readonly string[];
    const labelCol = sequencesTbl.cols.label as readonly (string | null | undefined)[] | undefined;
    const lenCol = sequencesTbl.cols.length as readonly (number | null)[] | undefined;
    for (let i = 0; i < sequencesTbl.rowCount; i += 1) {
      const label = labelCol?.[i];
      const item: ReferenceSequence = {
        assemblyId: asmCol[i]!,
        id: idCol[i]!,
        length: lenCol ? (lenCol[i] ?? null) : null,
      };
      if (label !== undefined && label !== null) {
        item.label = label;
      }
      sequences[i] = item;
    }
  }

  // 3. annotationSets
  const annotationSets = new Array<AnnotationSet>(annotationSetsTbl.rowCount);
  {
    const idCol = annotationSetsTbl.cols.id as readonly string[];
    const asmCol = annotationSetsTbl.cols.assemblyId as readonly string[];
    const labelCol = annotationSetsTbl.cols.label as
      readonly (string | null | undefined)[] | undefined;
    const verCol = annotationSetsTbl.cols.version as readonly (string | null)[] | undefined;
    for (let i = 0; i < annotationSetsTbl.rowCount; i += 1) {
      const label = labelCol?.[i];
      const item: AnnotationSet = {
        id: idCol[i]!,
        assemblyId: asmCol[i]!,
        version: verCol ? (verCol[i] ?? null) : null,
      };
      if (label !== undefined && label !== null) {
        item.label = label;
      }
      annotationSets[i] = item;
    }
  }

  // 4. features
  const features = new Array<AnnotationFeature>(featuresTbl.rowCount);
  {
    const annCol = featuresTbl.cols.annotationSetId as readonly string[];
    const idCol = featuresTbl.cols.id as readonly string[];
    const asmCol = featuresTbl.cols.assemblyId as readonly string[];
    const seqCol = featuresTbl.cols.sequenceId as readonly string[];
    const startCol = featuresTbl.cols.start as readonly number[];
    const endCol = featuresTbl.cols.end as readonly number[];
    const kindCol = featuresTbl.cols.kind as readonly string[];
    const strandCol = featuresTbl.cols.strand as readonly ("forward" | "reverse" | "unknown")[];
    const labelCol = featuresTbl.cols.label as readonly (string | null | undefined)[] | undefined;
    for (let i = 0; i < featuresTbl.rowCount; i += 1) {
      const label = labelCol?.[i];
      const item: AnnotationFeature = {
        annotationSetId: annCol[i]!,
        id: idCol[i]!,
        sequence: { assemblyId: asmCol[i]!, sequenceId: seqCol[i]! },
        start: startCol[i]!,
        end: endCol[i]!,
        kind: kindCol[i]!,
        strand: strandCol[i]!,
      };
      if (label !== undefined && label !== null) {
        item.label = label;
      }
      features[i] = item;
    }
  }

  // 5. anchorPairs
  const anchorPairs = new Array<AnchorPair>(anchorPairsTbl.rowCount);
  {
    const idCol = anchorPairsTbl.cols.id as readonly string[];
    const qAnnCol = anchorPairsTbl.cols.queryAnnotationSetId as readonly string[] | undefined;
    const qFeatCol = anchorPairsTbl.cols.queryFeatureId as readonly string[];
    const sAnnCol = anchorPairsTbl.cols.subjectAnnotationSetId as readonly string[] | undefined;
    const sFeatCol = anchorPairsTbl.cols.subjectFeatureId as readonly string[];
    for (let i = 0; i < anchorPairsTbl.rowCount; i += 1) {
      anchorPairs[i] = {
        id: idCol[i]!,
        query: {
          annotationSetId: qAnnCol ? qAnnCol[i]! : defaultQueryAnn,
          featureId: qFeatCol[i]!,
        },
        subject: {
          annotationSetId: sAnnCol ? sAnnCol[i]! : defaultSubjectAnn,
          featureId: sFeatCol[i]!,
        },
      };
    }
  }

  const readListCell = <T>(
    tableName: string,
    colName: string,
    index: number,
    cell: unknown,
    nullable: boolean,
  ): T[] => {
    if (cell === null || cell === undefined) {
      if (nullable) return [];
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          [tableName, colName, index],
          `Column "${tableName}.${colName}" row ${index} must be an array.`,
        ),
      );
      return [];
    }
    if (!Array.isArray(cell)) {
      errors.push(
        makeShinyDiagnostic(
          "invalid-column",
          "error",
          [tableName, colName, index],
          `Column "${tableName}.${colName}" row ${index} must be an array${nullable ? " or null" : ""}.`,
        ),
      );
      return [];
    }
    return [...(cell as readonly T[])];
  };

  // 6. observations
  const observations = new Array<AnchorObservation>(observationsTbl.rowCount);
  {
    const idCol = observationsTbl.cols.id as readonly string[];
    const pairCol = observationsTbl.cols.pairId as readonly string[];
    const srcCol = observationsTbl.cols.sourceId as readonly string[];
    const grpSrcCol = observationsTbl.cols.sourceGroupSourceId as
      readonly (string | null)[] | undefined;
    const grpIdCol = observationsTbl.cols.sourceGroupId as readonly (string | null)[] | undefined;
    const recCol = observationsTbl.cols.sourceRecord as readonly (string | null)[] | undefined;
    const tagsCol = observationsTbl.cols.tags as readonly unknown[] | undefined;
    const scoresCol = observationsTbl.cols.scores as readonly unknown[] | undefined;
    const scoreRawCol = observationsTbl.cols.scoreRaw as readonly (string | null)[] | undefined;
    const scoreDefCol = observationsTbl.cols.scoreDefinitionId as
      readonly (string | null)[] | undefined;
    const scoreNumCol = observationsTbl.cols.scoreNumericValue as
      readonly (number | null)[] | undefined;

    for (let i = 0; i < observationsTbl.rowCount; i += 1) {
      const sourceId = srcCol[i]!;
      const groupId = grpIdCol ? (grpIdCol[i] ?? null) : null;
      const groupSourceId = grpSrcCol ? (grpSrcCol[i] ?? null) : null;
      const sourceGroup =
        groupId !== null ? { sourceId: groupSourceId ?? sourceId, groupId } : null;

      let scores: ObservationScore[];
      if (scoresCol) {
        scores = readListCell<ObservationScore>("observations", "scores", i, scoresCol[i], true);
      } else if (scoreRawCol) {
        const rawScore = scoreRawCol[i];
        scores =
          rawScore !== null && rawScore !== undefined
            ? [
                {
                  raw: rawScore,
                  definitionId: scoreDefCol ? (scoreDefCol[i] ?? null) : null,
                  numericValue: scoreNumCol ? (scoreNumCol[i] ?? null) : null,
                },
              ]
            : [];
      } else {
        scores = [];
      }

      const tags = tagsCol ? readListCell<string>("observations", "tags", i, tagsCol[i], true) : [];
      observations[i] = {
        id: idCol[i]!,
        pairId: pairCol[i]!,
        sourceId,
        sourceGroup,
        sourceRecord: recCol ? (recCol[i] ?? null) : null,
        tags,
        scores,
      };
    }
  }

  // 7. blocks
  const blocks = new Array<SyntenyBlock>(blocksTbl.rowCount);
  {
    const idCol = blocksTbl.cols.id as readonly string[];
    const qAsmCol = blocksTbl.cols.queryAssemblyId as readonly string[] | undefined;
    const qSeqCol = blocksTbl.cols.querySequenceId as readonly string[];
    const qStartCol = blocksTbl.cols.queryStart as readonly number[];
    const qEndCol = blocksTbl.cols.queryEnd as readonly number[];
    const sAsmCol = blocksTbl.cols.subjectAssemblyId as readonly string[] | undefined;
    const sSeqCol = blocksTbl.cols.subjectSequenceId as readonly string[];
    const sStartCol = blocksTbl.cols.subjectStart as readonly number[];
    const sEndCol = blocksTbl.cols.subjectEnd as readonly number[];
    const orientCol = blocksTbl.cols.orientation as readonly ("forward" | "reverse" | "unknown")[];
    const covCol = blocksTbl.cols.membershipCoverage as readonly (
      "complete" | "partial" | "unavailable"
    )[];
    const srcIdsCol = blocksTbl.cols.sourceIds as readonly unknown[] | undefined;
    const srcIdCol = blocksTbl.cols.sourceId as readonly string[] | undefined;
    const metricsCol = blocksTbl.cols.metrics as readonly unknown[] | undefined;

    for (let i = 0; i < blocksTbl.rowCount; i += 1) {
      const sourceIds = srcIdsCol
        ? readListCell<string>("blocks", "sourceIds", i, srcIdsCol[i], false)
        : [srcIdCol![i]!];
      const metrics = metricsCol
        ? readListCell<BlockMetric>("blocks", "metrics", i, metricsCol[i], true)
        : [];
      blocks[i] = {
        id: idCol[i]!,
        query: {
          sequence: {
            assemblyId: qAsmCol ? qAsmCol[i]! : defaultQueryAsm,
            sequenceId: qSeqCol[i]!,
          },
          start: qStartCol[i]!,
          end: qEndCol[i]!,
        },
        subject: {
          sequence: {
            assemblyId: sAsmCol ? sAsmCol[i]! : defaultSubjectAsm,
            sequenceId: sSeqCol[i]!,
          },
          start: sStartCol[i]!,
          end: sEndCol[i]!,
        },
        orientation: orientCol[i]!,
        membershipCoverage: covCol[i]!,
        sourceIds,
        metrics,
      };
    }
  }

  // 8. memberships
  const memberships = new Array<Membership>(membershipsTbl.rowCount);
  {
    const blkCol = membershipsTbl.cols.blockId as readonly string[];
    const pairCol = membershipsTbl.cols.pairId as readonly string[];
    const obsIdsCol = membershipsTbl.cols.observationIds as readonly unknown[] | undefined;
    const obsIdCol = membershipsTbl.cols.observationId as readonly string[] | undefined;
    for (let i = 0; i < membershipsTbl.rowCount; i += 1) {
      memberships[i] = {
        blockId: blkCol[i]!,
        pairId: pairCol[i]!,
        observationIds: obsIdsCol
          ? readListCell<string>("memberships", "observationIds", i, obsIdsCol[i], false)
          : [obsIdCol![i]!],
      };
    }
  }

  // 9. sources
  const sources = new Array<SourceArtifact>(sourcesTbl.rowCount);
  {
    const idCol = sourcesTbl.cols.id as readonly string[];
    const kindCol = sourcesTbl.cols.kind as readonly ("file" | "manual" | "synthetic")[];
    const labelCol = sourcesTbl.cols.label as readonly string[];
    const uriCol = sourcesTbl.cols.uri as readonly (string | null)[] | undefined;
    const shaCol = sourcesTbl.cols.sha256 as readonly (string | null)[] | undefined;
    const prodNameCol = sourcesTbl.cols.producerName as readonly (string | null)[] | undefined;
    const prodVerCol = sourcesTbl.cols.producerVersion as readonly (string | null)[] | undefined;
    for (let i = 0; i < sourcesTbl.rowCount; i += 1) {
      sources[i] = {
        id: idCol[i]!,
        kind: kindCol[i]!,
        label: labelCol[i]!,
        uri: uriCol ? (uriCol[i] ?? null) : null,
        sha256: shaCol ? (shaCol[i] ?? null) : null,
        producer: {
          name: prodNameCol ? (prodNameCol[i] ?? null) : null,
          version: prodVerCol ? (prodVerCol[i] ?? null) : null,
        },
      };
    }
  }

  // 10. sourceGroups
  const sourceGroups = new Array<SourceGroup>(sourceGroupsTbl.rowCount);
  {
    const srcCol = sourceGroupsTbl.cols.sourceId as readonly string[];
    const idCol = sourceGroupsTbl.cols.id as readonly string[];
    const headerCol = sourceGroupsTbl.cols.rawHeader as readonly (string | null)[] | undefined;
    const ordCol = sourceGroupsTbl.cols.ordinal as readonly (number | null)[] | undefined;
    for (let i = 0; i < sourceGroupsTbl.rowCount; i += 1) {
      sourceGroups[i] = {
        sourceId: srcCol[i]!,
        id: idCol[i]!,
        rawHeader: headerCol ? (headerCol[i] ?? null) : null,
        ordinal: ordCol ? (ordCol[i] ?? null) : null,
      };
    }
  }

  // 11. sourceMappings
  const sourceMappings = new Array<SourceMapping>(sourceMappingsTbl.rowCount);
  {
    const idCol = sourceMappingsTbl.cols.id as readonly string[];
    const srcCol = sourceMappingsTbl.cols.sourceId as readonly string[];
    const grpCol = sourceMappingsTbl.cols.groupId as readonly string[];
    const blksCol = sourceMappingsTbl.cols.blockIds as readonly unknown[];
    const kindCol = sourceMappingsTbl.cols.basisKind as readonly ("shared-pairs" | "explicit")[];
    const obsCol = sourceMappingsTbl.cols.basisObservationIds as readonly unknown[] | undefined;
    const descCol = sourceMappingsTbl.cols.basisDescription as readonly string[];
    for (let i = 0; i < sourceMappingsTbl.rowCount; i += 1) {
      const blockIds = readListCell<string>("sourceMappings", "blockIds", i, blksCol[i], false);
      const observationIds = obsCol
        ? readListCell<string>("sourceMappings", "basisObservationIds", i, obsCol[i], true)
        : [];
      sourceMappings[i] = {
        id: idCol[i]!,
        sourceGroup: { sourceId: srcCol[i]!, groupId: grpCol[i]! },
        blockIds,
        basis: {
          kind: kindCol[i]!,
          observationIds,
          description: descCol[i]!,
        },
      };
    }
  }

  // 12. scoreDefinitions
  const scoreDefinitions = new Array<ScoreDefinition>(scoreDefsTbl.rowCount);
  {
    const idCol = scoreDefsTbl.cols.id as readonly string[];
    const nameCol = scoreDefsTbl.cols.name as readonly string[];
    const descCol = scoreDefsTbl.cols.description as readonly string[] | undefined;
    const unitsCol = scoreDefsTbl.cols.units as readonly (string | null)[] | undefined;
    const dirCol = scoreDefsTbl.cols.direction as readonly ("higher" | "lower" | "unspecified")[];
    for (let i = 0; i < scoreDefsTbl.rowCount; i += 1) {
      scoreDefinitions[i] = {
        id: idCol[i]!,
        name: nameCol[i]!,
        description: descCol ? descCol[i]! : "",
        units: unitsCol ? (unitsCol[i] ?? null) : null,
        direction: dirCol[i]!,
      };
    }
  }

  if (errors.length > 0) {
    return shinyFail(errors);
  }

  const dataset: SyntenyDataset = {
    schemaVersion: "0.1.0",
    datasetId: raw.datasetId as string,
    revision: raw.revision as string,
    coordinateSystem: "zero-based-half-open",
    comparison,
    assemblies,
    sequences,
    annotationSets,
    features,
    anchorPairs,
    observations,
    blocks,
    memberships,
    sources,
    sourceGroups,
    sourceMappings,
    scoreDefinitions,
    provenance: raw.provenance as SyntenyDataset["provenance"],
  };

  return shinyOk(dataset);
}

function unpackRawCandidate(input: unknown): ShinyResult<unknown> {
  let candidate = input;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate) as unknown;
    } catch (err) {
      return shinyFail([
        makeShinyDiagnostic(
          "invalid-payload",
          "error",
          [],
          `Failed to parse JSON dataset payload: ${err instanceof Error ? err.message : String(err)}`,
        ),
      ]);
    }
  }

  if (!isPlainRecord(candidate)) {
    return shinyFail([
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        [],
        "Dataset payload must be a canonical 0.1.0 JSON object, JSON string, or synvista-columnar/1 envelope.",
      ),
    ]);
  }

  if ("format" in candidate && candidate.format !== undefined) {
    if (candidate.format !== SYNVISTA_COLUMNAR_FORMAT) {
      return shinyFail([
        makeShinyDiagnostic(
          "unsupported-envelope",
          "error",
          ["format"],
          `Unsupported transport envelope format "${String(candidate.format)}"; expected "${SYNVISTA_COLUMNAR_FORMAT}".`,
        ),
      ]);
    }
    return unpackColumnarObject(candidate);
  }

  return shinyOk(candidate);
}

/**
 * Unpacks a canonical `0.1.0` JSON object, JSON string, or `"synvista-columnar/1"`
 * transport envelope into a validated canonical `0.1.0` `SyntenyDataset`.
 */
export function unpackSynvistaPayload(input: unknown): ShinyResult<SyntenyDataset> {
  const unpacked = unpackRawCandidate(input);
  if (!unpacked.ok) return unpacked;

  const validated = validateDataset(unpacked.value);
  if (!validated.ok) {
    return shinyFail(validated.diagnostics.map(fromCoreOrBrowserDiagnostic));
  }
  return shinyOk(
    validated.value as SyntenyDataset,
    validated.diagnostics.map(fromCoreOrBrowserDiagnostic),
  );
}

/**
 * Unpacks (when needed) and prepares any supported Shiny dataset payload into an
 * immutable `@axonflux/synvista-core` `PreparedDataset` handle in a single validation pass.
 */
export function prepareSynvistaPayload(input: unknown): ShinyResult<PreparedDataset> {
  if (isPreparedDatasetCandidate(input)) {
    try {
      summarizeDataset(input);
      return shinyOk(input);
    } catch {
      return shinyFail([
        makeShinyDiagnostic(
          "invalid-prepared",
          "error",
          ["dataset"],
          "Expected a PreparedDataset produced by prepareDataset().",
        ),
      ]);
    }
  }

  const unpacked = unpackRawCandidate(input);
  if (!unpacked.ok) return unpacked;

  const prepared = prepareDataset(unpacked.value);
  if (!prepared.ok) {
    return shinyFail(prepared.diagnostics.map(fromCoreOrBrowserDiagnostic));
  }
  return shinyOk(prepared.value, prepared.diagnostics.map(fromCoreOrBrowserDiagnostic));
}

/**
 * Packs a canonical `0.1.0` `SyntenyDataset` into a `"synvista-columnar/1"` wire envelope.
 */
export function packSynvistaColumnar(dataset: SyntenyDataset): SynvistaColumnarEnvelope {
  const asmHasLabels = dataset.assemblies.some((a) => a.label !== undefined);
  const seqHasLabels = dataset.sequences.some((s) => s.label !== undefined);
  const annHasLabels = dataset.annotationSets.some((a) => a.label !== undefined);
  const featHasLabels = dataset.features.some((f) => f.label !== undefined);

  return {
    format: SYNVISTA_COLUMNAR_FORMAT,
    schemaVersion: dataset.schemaVersion,
    datasetId: dataset.datasetId,
    revision: dataset.revision,
    coordinateSystem: dataset.coordinateSystem,
    comparison: dataset.comparison,
    assemblies: {
      id: dataset.assemblies.map((a) => a.id),
      accession: dataset.assemblies.map((a) => a.accession),
      ...(asmHasLabels ? { label: dataset.assemblies.map((a) => a.label ?? null) } : {}),
    },
    sequences: {
      assemblyId: dataset.sequences.map((s) => s.assemblyId),
      id: dataset.sequences.map((s) => s.id),
      length: dataset.sequences.map((s) => s.length),
      ...(seqHasLabels ? { label: dataset.sequences.map((s) => s.label ?? null) } : {}),
    },
    annotationSets: {
      id: dataset.annotationSets.map((a) => a.id),
      assemblyId: dataset.annotationSets.map((a) => a.assemblyId),
      version: dataset.annotationSets.map((a) => a.version),
      ...(annHasLabels ? { label: dataset.annotationSets.map((a) => a.label ?? null) } : {}),
    },
    features: {
      annotationSetId: dataset.features.map((f) => f.annotationSetId),
      id: dataset.features.map((f) => f.id),
      assemblyId: dataset.features.map((f) => f.sequence.assemblyId),
      sequenceId: dataset.features.map((f) => f.sequence.sequenceId),
      start: dataset.features.map((f) => f.start),
      end: dataset.features.map((f) => f.end),
      kind: dataset.features.map((f) => f.kind),
      strand: dataset.features.map((f) => f.strand),
      ...(featHasLabels ? { label: dataset.features.map((f) => f.label ?? null) } : {}),
    },
    anchorPairs: {
      id: dataset.anchorPairs.map((p) => p.id),
      queryAnnotationSetId: dataset.anchorPairs.map((p) => p.query.annotationSetId),
      queryFeatureId: dataset.anchorPairs.map((p) => p.query.featureId),
      subjectAnnotationSetId: dataset.anchorPairs.map((p) => p.subject.annotationSetId),
      subjectFeatureId: dataset.anchorPairs.map((p) => p.subject.featureId),
    },
    observations: {
      id: dataset.observations.map((o) => o.id),
      pairId: dataset.observations.map((o) => o.pairId),
      sourceId: dataset.observations.map((o) => o.sourceId),
      sourceGroupSourceId: dataset.observations.map((o) => o.sourceGroup?.sourceId ?? null),
      sourceGroupId: dataset.observations.map((o) => o.sourceGroup?.groupId ?? null),
      sourceRecord: dataset.observations.map((o) => o.sourceRecord),
      tags: dataset.observations.map((o) => [...o.tags]),
      scores: dataset.observations.map((o) => o.scores.map((s) => ({ ...s }))),
    },
    blocks: {
      id: dataset.blocks.map((b) => b.id),
      queryAssemblyId: dataset.blocks.map((b) => b.query.sequence.assemblyId),
      querySequenceId: dataset.blocks.map((b) => b.query.sequence.sequenceId),
      queryStart: dataset.blocks.map((b) => b.query.start),
      queryEnd: dataset.blocks.map((b) => b.query.end),
      subjectAssemblyId: dataset.blocks.map((b) => b.subject.sequence.assemblyId),
      subjectSequenceId: dataset.blocks.map((b) => b.subject.sequence.sequenceId),
      subjectStart: dataset.blocks.map((b) => b.subject.start),
      subjectEnd: dataset.blocks.map((b) => b.subject.end),
      orientation: dataset.blocks.map((b) => b.orientation),
      membershipCoverage: dataset.blocks.map((b) => b.membershipCoverage),
      sourceIds: dataset.blocks.map((b) => [...b.sourceIds]),
      metrics: dataset.blocks.map((b) =>
        b.metrics.map((m) => ({ ...m, sourceIds: [...m.sourceIds] })),
      ),
    },
    memberships: {
      blockId: dataset.memberships.map((m) => m.blockId),
      pairId: dataset.memberships.map((m) => m.pairId),
      observationIds: dataset.memberships.map((m) => [...m.observationIds]),
    },
    sources: {
      id: dataset.sources.map((s) => s.id),
      kind: dataset.sources.map((s) => s.kind),
      label: dataset.sources.map((s) => s.label),
      uri: dataset.sources.map((s) => s.uri),
      sha256: dataset.sources.map((s) => s.sha256),
      producerName: dataset.sources.map((s) => s.producer.name),
      producerVersion: dataset.sources.map((s) => s.producer.version),
    },
    sourceGroups: {
      sourceId: dataset.sourceGroups.map((g) => g.sourceId),
      id: dataset.sourceGroups.map((g) => g.id),
      rawHeader: dataset.sourceGroups.map((g) => g.rawHeader),
      ordinal: dataset.sourceGroups.map((g) => g.ordinal),
    },
    sourceMappings: {
      id: dataset.sourceMappings.map((m) => m.id),
      sourceId: dataset.sourceMappings.map((m) => m.sourceGroup.sourceId),
      groupId: dataset.sourceMappings.map((m) => m.sourceGroup.groupId),
      blockIds: dataset.sourceMappings.map((m) => [...m.blockIds]),
      basisKind: dataset.sourceMappings.map((m) => m.basis.kind),
      basisObservationIds: dataset.sourceMappings.map((m) => [...m.basis.observationIds]),
      basisDescription: dataset.sourceMappings.map((m) => m.basis.description),
    },
    scoreDefinitions: {
      id: dataset.scoreDefinitions.map((d) => d.id),
      name: dataset.scoreDefinitions.map((d) => d.name),
      description: dataset.scoreDefinitions.map((d) => d.description),
      units: dataset.scoreDefinitions.map((d) => d.units),
      direction: dataset.scoreDefinitions.map((d) => d.direction),
    },
    provenance: dataset.provenance,
  };
}
