// Derivative: SynVista T04 bdb61c70099b9d059ab26fe479ed56d9e294d56c,
// packages/core/src/schema/dataset.ts. MIT, copyright 2026 obenno.
import { z } from "zod";

export const schemaVersion = "0.1.0" as const;
export const idSchema = z.string().min(1);
export const coordinateSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positiveInteger = coordinateSchema.min(1);
const ids = z.array(idSchema);
const nonemptyIds = ids.min(1);
export const orientationSchema = z.enum(["forward", "reverse", "unknown"]);
export const coverageSchema = z.enum(["complete", "partial", "unavailable"]);
export const sequenceRefSchema = z.strictObject({ assemblyId: idSchema, sequenceId: idSchema });
export const featureRefSchema = z.strictObject({ annotationSetId: idSchema, featureId: idSchema });
export const groupRefSchema = z.strictObject({ sourceId: idSchema, groupId: idSchema });
export const regionSchema = z.strictObject({
  sequence: sequenceRefSchema,
  start: coordinateSchema,
  end: coordinateSchema,
});
export const roleSchema = z.strictObject({
  assemblyId: idSchema,
  annotationSetId: idSchema,
  sequenceIds: ids,
});
export const assemblySchema = z.strictObject({
  id: idSchema,
  label: z.string().optional(),
  accession: z.string().nullable(),
});
export const sequenceSchema = z.strictObject({
  assemblyId: idSchema,
  id: idSchema,
  label: z.string().optional(),
  length: positiveInteger.nullable(),
});
export const annotationSetSchema = z.strictObject({
  id: idSchema,
  assemblyId: idSchema,
  label: z.string().optional(),
  version: z.string().nullable(),
});
export const featureSchema = z.strictObject({
  annotationSetId: idSchema,
  id: idSchema,
  sequence: sequenceRefSchema,
  start: coordinateSchema,
  end: coordinateSchema,
  kind: idSchema,
  strand: orientationSchema,
  label: z.string().optional(),
});
export const anchorPairSchema = z.strictObject({
  id: idSchema,
  query: featureRefSchema,
  subject: featureRefSchema,
});
export const observationScoreSchema = z.strictObject({
  raw: z.string(),
  definitionId: idSchema.nullable(),
  numericValue: z.number().nullable(),
});
export const observationSchema = z.strictObject({
  id: idSchema,
  pairId: idSchema,
  sourceId: idSchema,
  sourceGroup: groupRefSchema.nullable(),
  sourceRecord: z.string().nullable(),
  tags: z.array(z.string()),
  scores: z.array(observationScoreSchema),
});
export const blockMetricSchema = z.strictObject({
  name: idSchema,
  value: z.number(),
  description: z.string(),
  sourceIds: ids,
});
export const blockSchema = z.strictObject({
  id: idSchema,
  query: regionSchema,
  subject: regionSchema,
  orientation: orientationSchema,
  membershipCoverage: coverageSchema,
  sourceIds: nonemptyIds,
  metrics: z.array(blockMetricSchema),
});
export const membershipSchema = z.strictObject({
  blockId: idSchema,
  pairId: idSchema,
  observationIds: nonemptyIds,
});
export const sourceSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(["file", "manual", "synthetic"]),
  label: z.string(),
  uri: z.string().nullable(),
  sha256: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .nullable(),
  producer: z.strictObject({ name: z.string().nullable(), version: z.string().nullable() }),
});
export const sourceGroupSchema = z.strictObject({
  sourceId: idSchema,
  id: idSchema,
  rawHeader: z.string().nullable(),
  ordinal: positiveInteger.nullable(),
});
export const sourceMappingSchema = z.strictObject({
  id: idSchema,
  sourceGroup: groupRefSchema,
  blockIds: nonemptyIds,
  basis: z.strictObject({
    kind: z.enum(["shared-pairs", "explicit"]),
    observationIds: ids,
    description: z.string().min(1),
  }),
});
export const scoreDefinitionSchema = z.strictObject({
  id: idSchema,
  name: idSchema,
  description: z.string(),
  units: z.string().nullable(),
  direction: z.enum(["higher", "lower", "unspecified"]),
});
export const jsonValueSchema = z.json();
export const transformationSchema = z.strictObject({
  name: idSchema,
  version: z.string().nullable(),
  inputSourceIds: ids,
  options: z.record(z.string(), jsonValueSchema),
  description: z.string(),
});
export const provenanceSchema = z.strictObject({
  sourceIds: nonemptyIds,
  transformations: z.array(transformationSchema),
});
export const datasetSchema = z.strictObject({
  schemaVersion: z.literal(schemaVersion),
  datasetId: idSchema,
  revision: idSchema,
  coordinateSystem: z.literal("zero-based-half-open"),
  comparison: z.strictObject({ query: roleSchema, subject: roleSchema }),
  assemblies: z.array(assemblySchema),
  sequences: z.array(sequenceSchema),
  annotationSets: z.array(annotationSetSchema),
  features: z.array(featureSchema),
  anchorPairs: z.array(anchorPairSchema),
  observations: z.array(observationSchema),
  blocks: z.array(blockSchema),
  memberships: z.array(membershipSchema),
  sources: z.array(sourceSchema),
  sourceGroups: z.array(sourceGroupSchema),
  sourceMappings: z.array(sourceMappingSchema),
  scoreDefinitions: z.array(scoreDefinitionSchema),
  provenance: provenanceSchema,
});

export const authorities = {
  SyntenyDataset: datasetSchema,
  GenomeAssembly: assemblySchema,
  ReferenceSequence: sequenceSchema,
  AnnotationSet: annotationSetSchema,
  ComparisonRole: roleSchema,
  SequenceRef: sequenceRefSchema,
  FeatureRef: featureRefSchema,
  GroupRef: groupRefSchema,
  Region: regionSchema,
  AnnotationFeature: featureSchema,
  AnchorPair: anchorPairSchema,
  AnchorObservation: observationSchema,
  SyntenyBlock: blockSchema,
  Membership: membershipSchema,
  SourceArtifact: sourceSchema,
  SourceGroup: sourceGroupSchema,
  SourceMapping: sourceMappingSchema,
  ObservationScore: observationScoreSchema,
  BlockMetric: blockMetricSchema,
  ScoreDefinition: scoreDefinitionSchema,
  Transformation: transformationSchema,
  Provenance: provenanceSchema,
  JsonValue: jsonValueSchema,
};
