// S1 subset of the frozen operation authority at ce43993 (MIT).
import { z } from "zod";
import {
  anchorPairSchema,
  blockSchema,
  coordinateSchema,
  coverageSchema,
  featureSchema,
  idSchema,
  membershipSchema,
  observationSchema,
  regionSchema,
  sequenceRefSchema,
  sequenceSchema,
} from "./dataset.ts";
import { datasetReferenceSchema } from "./results.ts";

const extent = z.strictObject({ start: coordinateSchema, end: coordinateSchema });
const sequenceSummary = z.strictObject({
  sequence: sequenceRefSchema,
  length: sequenceSchema.shape.length,
  observedExtent: extent.nullable(),
  dataExtent: extent.nullable(),
  displayDomain: extent.nullable(),
  extentBasis: z.enum(["full-length", "data-extent", "unavailable"]),
  featureCount: coordinateSchema,
});
const datasetSummary = datasetReferenceSchema.extend({
  counts: z.strictObject({
    features: coordinateSchema,
    pairs: coordinateSchema,
    observations: coordinateSchema,
    blocks: coordinateSchema,
    memberships: coordinateSchema,
  }),
  orientationCounts: z.strictObject({
    forward: coordinateSchema,
    reverse: coordinateSchema,
    unknown: coordinateSchema,
  }),
  coverageCounts: z.strictObject({
    complete: coordinateSchema,
    partial: coordinateSchema,
    unavailable: coordinateSchema,
  }),
  query: z.array(sequenceSummary),
  subject: z.array(sequenceSummary),
});
const mode = z.enum(["contained", "overlap"]);
const regionRequest = z.strictObject({
  query: regionSchema,
  subject: regionSchema,
  queryMode: mode.optional(),
  subjectMode: mode.optional(),
});
const regionSelection = datasetReferenceSchema.extend({
  queryMode: mode,
  subjectMode: mode,
  queryFeatures: z.array(featureSchema),
  subjectFeatures: z.array(featureSchema),
  pairs: z.array(anchorPairSchema),
  observations: z.array(observationSchema),
});
const endpointRelation = z.enum(["contained", "overlapping", "outside"]);
const blockSelection = datasetReferenceSchema.extend({
  block: blockSchema,
  membershipCoverage: coverageSchema,
  memberships: z.array(membershipSchema),
  pairs: z.array(anchorPairSchema),
  observations: z.array(observationSchema),
  queryFeatures: z.array(featureSchema),
  subjectFeatures: z.array(featureSchema),
  relations: z.array(
    z.strictObject({ pairId: idSchema, query: endpointRelation, subject: endpointRelation }),
  ),
});

export const operationAuthorities = {
  SequenceSummary: sequenceSummary,
  DatasetSummary: datasetSummary,
  RegionMode: mode,
  RegionRequest: regionRequest,
  RegionSelection: regionSelection,
  BlockId: idSchema.clone(), // Name the argument without renaming every canonical ID type.
  EndpointRelation: endpointRelation,
  BlockSelection: blockSelection,
};
