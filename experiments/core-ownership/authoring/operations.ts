import { z } from "zod";
import {
  authorities as canonical,
  idSchema,
  coordinateSchema,
  sequenceRefSchema,
  featureSchema,
  regionSchema,
  anchorPairSchema,
  observationSchema,
  blockSchema,
  membershipSchema,
  orientationSchema,
  coverageSchema,
  datasetSchema,
} from "./dataset.ts";

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const finite = z.number();
const mode = z.enum(["contained", "overlap"]);
const backing = z.enum(["ordinary", "typed"]);
const reference = z.strictObject({ datasetId: idSchema, revision: idSchema });
const diagnostic = z.strictObject({
  code: z.string().min(1),
  severity: z.enum(["error", "warning"]),
  path: z.array(z.union([z.string(), count])),
  record: z
    .strictObject({ collection: z.string(), index: count, id: z.string().optional() })
    .optional(),
  message: z.string(),
});
const failure = z.strictObject({ ok: z.literal(false), diagnostics: z.array(diagnostic) });
const success = z.strictObject({
  ok: z.literal(true),
  value: datasetSchema,
  diagnostics: z.array(diagnostic),
});
const regionRequest = z.strictObject({
  query: regionSchema,
  subject: regionSchema,
  queryMode: mode.optional(),
  subjectMode: mode.optional(),
});
const stores = z.strictObject({
  coordinates: backing.optional(),
  indexes: backing.optional(),
  adjacency: backing.optional(),
  selections: backing.optional(),
});
const detailFactor = z.strictObject({
  coordinates: z.enum(["rows", "ordinary", "typed"]),
  keys: z.enum(["serialized", "cached", "ordinal"]),
});
const prepareOptions = z.strictObject({
  stores: stores.optional(),
  detail: detailFactor.optional(),
  ownership: z.enum(["rows", "compact"]).optional(),
  construction: z.enum(["descriptor", "dense"]).optional(),
});
const extent = z.strictObject({ start: coordinateSchema, end: coordinateSchema });
const sequenceSummary = z.strictObject({
  sequence: sequenceRefSchema,
  length: count.nullable(),
  observedExtent: extent.nullable(),
  dataExtent: extent.nullable(),
  displayDomain: extent.nullable(),
  extentBasis: z.enum(["full-length", "data-extent", "unavailable"]),
  featureCount: count,
});
const counts = z.strictObject({
  queryFeatures: count,
  subjectFeatures: count,
  pairs: count,
  observations: count,
});
const regionSelection = reference.extend({
  queryMode: mode,
  subjectMode: mode,
  queryFeatures: z.array(featureSchema),
  subjectFeatures: z.array(featureSchema),
  pairs: z.array(anchorPairSchema),
  observations: z.array(observationSchema),
});
const relation = z.enum(["contained", "overlapping", "outside"]);
const blockSelection = reference.extend({
  block: blockSchema,
  membershipCoverage: coverageSchema,
  memberships: z.array(membershipSchema),
  pairs: z.array(anchorPairSchema),
  observations: z.array(observationSchema),
  queryFeatures: z.array(featureSchema),
  subjectFeatures: z.array(featureSchema),
  relations: z.array(z.strictObject({ pairId: idSchema, query: relation, subject: relation })),
});
const summary = reference.extend({
  counts: z.strictObject({
    features: count,
    pairs: count,
    observations: count,
    blocks: count,
    memberships: count,
  }),
  orientationCounts: z.strictObject({ forward: count, reverse: count, unknown: count }),
  coverageCounts: z.strictObject({ complete: count, partial: count, unavailable: count }),
  query: z.array(sequenceSummary),
  subject: z.array(sequenceSummary),
});
const inspection = regionSelection.extend({
  totals: counts,
  truncated: z.boolean(),
  truncation: z.strictObject({
    queryFeatures: z.boolean(),
    subjectFeatures: z.boolean(),
    pairs: z.boolean(),
    observations: z.boolean(),
  }),
});
const detailFeature = featureSchema.omit({ label: true });
const table = reference.extend({
  queryFeatures: z.array(detailFeature),
  subjectFeatures: z.array(detailFeature),
  pairs: z.array(
    z.strictObject({
      id: idSchema,
      query: detailFeature,
      subject: detailFeature,
      observationIds: z.array(idSchema),
    }),
  ),
  observations: z.array(observationSchema),
});
const pathCommand = z.union([
  z.tuple([z.enum(["M", "L"]), finite, finite]),
  z.tuple([z.literal("C"), finite, finite, finite, finite, finite, finite]),
  z.tuple([z.literal("Z")]),
]);
const track = z.strictObject({
  side: z.enum(["query", "subject"]),
  sequence: sequenceRefSchema,
  domain: extent,
  x: finite,
  y: finite,
  width: finite,
  height: finite,
  extentBasis: z.enum(["full-length", "data-extent", "unavailable"]),
});
const ribbon = z.strictObject({
  blockId: idSchema,
  order: count,
  orientation: orientationSchema,
  dashed: z.boolean(),
  label: z.string(),
  commands: z.array(pathCommand),
  bounds: z.strictObject({ x: finite, y: finite, width: finite, height: finite }),
  fillRule: z.literal("nonzero"),
  opacity: finite,
});
const layoutOptions = z.strictObject({
  width: finite,
  height: finite,
  horizontalPadding: finite.optional(),
  verticalPadding: finite.optional(),
  gap: finite.optional(),
  trackHeight: finite.optional(),
  visibleBlockIds: z.array(idSchema).nullable().optional(),
});
const geometryBase = z.strictObject({
  tracks: z.array(track),
  ribbons: z.array(ribbon),
  scale: finite,
  effectiveGap: finite,
});
const geometry = z.union([
  geometryBase.extend({ status: z.literal("suspended"), reason: z.literal("insufficient-size") }),
  geometryBase.extend({
    status: z.literal("ready"),
    emptyLabel: z.enum(["No blocks", "No available extents"]).nullable(),
    unavailable: z.strictObject({
      query: z.array(sequenceRefSchema),
      subject: z.array(sequenceRefSchema),
    }),
  }),
]);

export const authorities = {
  ...canonical,
  DiagnosticRecord: diagnostic,
  OperationFailure: failure,
  SuccessEnvelope: success,
  DatasetReference: reference,
  RegionRequestData: regionRequest,
  StoreOptionsData: stores,
  DetailFactorData: detailFactor,
  PrepareOptionsData: prepareOptions,
  SequenceSummary: sequenceSummary,
  DatasetSummary: summary,
  SelectionCounts: counts,
  RegionSelection: regionSelection,
  BlockSelection: blockSelection,
  Inspection: inspection,
  DetailTable: table,
  GeometryTrack: track,
  GeometryRibbon: ribbon,
  GeometryPathCommand: pathCommand,
  LayoutOptionsData: layoutOptions,
  ParallelGeometry: geometry,
};
