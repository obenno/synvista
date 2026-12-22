import { z } from "zod";
import {
  DEFAULT_PAGINATION_LIMIT,
  MAX_PAGINATION_LIMIT,
  type PaginationMetadata,
} from "./types.js";

export const datasetRefOutputSchema = z.object({
  refId: z.string().min(1),
  datasetId: z.string().min(1),
  revision: z.string().min(1),
  fingerprint: z.string().min(1),
});

export const datasetRefInputSchema = z
  .union([
    z.string().min(1).describe("Cached dataset reference ID (refId)"),
    z.object({
      refId: z.string().min(1),
      datasetId: z.string().optional(),
      revision: z.string().optional(),
      fingerprint: z.string().optional(),
    }),
  ])
  .describe("Cached dataset reference returned by load_dataset or convert_mcscan");

export const datasetSourceInputShape = {
  datasetPath: z
    .string()
    .min(1)
    .optional()
    .describe("Path to a canonical 0.1.0 JSON dataset within --allow-root"),
  datasetRef: datasetRefInputSchema.optional(),
};

export const paginationInputShape = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGINATION_LIMIT)
    .optional()
    .describe(
      `Maximum items to return (default ${DEFAULT_PAGINATION_LIMIT}, max ${MAX_PAGINATION_LIMIT})`,
    ),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe("Zero-based offset into the result collection (default 0)"),
};

export const paginationMetaSchema = z.object({
  limit: z.number().int().min(1).max(MAX_PAGINATION_LIMIT),
  offset: z.number().int().min(0),
  totalCount: z.number().int().min(0),
  truncated: z.boolean(),
});

export const writtenFileReceiptSchema = z.object({
  path: z.string().min(1),
  bytes: z.number().int().min(0),
  sha256: z.string().min(1),
});

export const diagnosticOutputSchema = z.object({
  code: z.string(),
  severity: z.enum(["error", "warning", "info"]),
  message: z.string(),
  path: z.array(z.union([z.string(), z.number()])).optional(),
  record: z
    .object({
      collection: z.string(),
      index: z.number().int(),
      id: z.string().optional(),
    })
    .optional(),
  sourceId: z.string().optional(),
  row: z.number().int().optional(),
  field: z.string().optional(),
});

export const sequenceRefSchema = z.object({
  assemblyId: z.string().min(1),
  sequenceId: z.string().min(1),
});

export const featureRefSchema = z.object({
  annotationSetId: z.string().min(1),
  featureId: z.string().min(1),
});

export const regionSchema = z.object({
  sequence: sequenceRefSchema,
  start: z.number().int().min(0),
  end: z.number().int().min(1),
});

export const annotationFeatureOutputSchema = z.object({
  annotationSetId: z.string(),
  id: z.string(),
  sequence: sequenceRefSchema,
  start: z.number().int().min(0),
  end: z.number().int().min(1),
  kind: z.string(),
  strand: z.enum(["forward", "reverse", "unknown"]),
  label: z.string().optional(),
});

export const anchorPairOutputSchema = z.object({
  id: z.string(),
  query: featureRefSchema,
  subject: featureRefSchema,
});

export const observationScoreOutputSchema = z.object({
  raw: z.string(),
  definitionId: z.string().nullable(),
  numericValue: z.number().nullable(),
});

export const anchorObservationOutputSchema = z.object({
  id: z.string(),
  pairId: z.string(),
  sourceId: z.string(),
  sourceGroup: z.object({ sourceId: z.string(), groupId: z.string() }).nullable(),
  sourceRecord: z.string().nullable(),
  tags: z.array(z.string()),
  scores: z.array(observationScoreOutputSchema),
});

export const blockMetricOutputSchema = z.object({
  name: z.string(),
  value: z.number(),
  description: z.string(),
  sourceIds: z.array(z.string()),
});

export const syntenyBlockOutputSchema = z.object({
  id: z.string(),
  query: regionSchema,
  subject: regionSchema,
  orientation: z.enum(["forward", "reverse", "unknown"]),
  membershipCoverage: z.enum(["complete", "partial", "unavailable"]),
  sourceIds: z.array(z.string()),
  metrics: z.array(blockMetricOutputSchema),
});

export const membershipOutputSchema = z.object({
  blockId: z.string(),
  pairId: z.string(),
  observationIds: z.array(z.string()),
});

export const endpointRelationOutputSchema = z.object({
  pairId: z.string(),
  query: z.enum(["contained", "overlapping", "outside"]),
  subject: z.enum(["contained", "overlapping", "outside"]),
});

export const datasetCountsSchema = z.object({
  features: z.number().int().min(0),
  pairs: z.number().int().min(0),
  observations: z.number().int().min(0),
  blocks: z.number().int().min(0),
  memberships: z.number().int().min(0),
});

export const sequenceSummaryOutputSchema = z.object({
  sequence: sequenceRefSchema,
  label: z.string().optional(),
  length: z.number().int().min(1).nullable(),
  observedExtent: z.object({ start: z.number().int(), end: z.number().int() }).nullable(),
  dataExtent: z.object({ start: z.number().int(), end: z.number().int() }).nullable(),
  displayDomain: z.object({ start: z.number().int(), end: z.number().int() }).nullable(),
  extentBasis: z.enum(["full-length", "data-extent", "unavailable"]),
  featureCount: z.number().int().min(0),
});

export const datasetSummaryOutputSchema = z.object({
  datasetId: z.string(),
  revision: z.string(),
  counts: datasetCountsSchema,
  orientationCounts: z.object({
    forward: z.number().int().min(0),
    reverse: z.number().int().min(0),
    unknown: z.number().int().min(0),
  }),
  coverageCounts: z.object({
    complete: z.number().int().min(0),
    partial: z.number().int().min(0),
    unavailable: z.number().int().min(0),
  }),
  query: z.array(sequenceSummaryOutputSchema),
  subject: z.array(sequenceSummaryOutputSchema),
});

export function resolvePagination(
  limit: number | undefined,
  offset: number | undefined,
): { readonly limit: number; readonly offset: number } {
  return {
    limit: limit ?? DEFAULT_PAGINATION_LIMIT,
    offset: offset ?? 0,
  };
}

export function paginateArray<T>(
  items: readonly T[],
  limit: number,
  offset: number,
): { readonly items: T[]; readonly pagination: PaginationMetadata } {
  const totalCount = items.length;
  const sliced = items.slice(offset, offset + limit);
  const truncated = offset + sliced.length < totalCount;
  return {
    items: [...sliced],
    pagination: {
      limit,
      offset,
      totalCount,
      truncated,
    },
  };
}
