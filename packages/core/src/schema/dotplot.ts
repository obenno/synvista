import { z } from "zod";
import { coordinateSchema, idSchema, orientationSchema, sequenceRefSchema } from "./dataset.ts";
import { datasetReferenceSchema } from "./results.ts";

const nonNegativeNumber = z.number().min(0);
const unitInterval = z.number().min(0).max(1);
const extent = z.strictObject({ start: coordinateSchema, end: coordinateSchema });
const geometrySide = z.enum(["query", "subject"]);
const geometryBounds = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
});
const unavailableSequences = z.strictObject({
  query: z.array(sequenceRefSchema),
  subject: z.array(sequenceRefSchema),
});

const dotplotColorBy = z.enum(["uniform", "orientation", "score"]);
const dotplotDomain = z.strictObject({
  start: nonNegativeNumber,
  end: nonNegativeNumber,
});
const dotplotScoreRange = z.strictObject({
  min: z.number(),
  max: z.number(),
});
const dotplotOneBestHitOptions = z.strictObject({
  scoreDefinitionId: idSchema,
  sourceId: idSchema.optional(),
  direction: z.enum(["higher-is-better", "lower-is-better"]).optional(),
  missingScore: z.enum(["rank-last", "exclude"]).optional(),
  ties: z.enum(["canonical-first", "keep-all-ties"]).optional(),
});
const dotplotOneBestHitCounts = z.strictObject({
  inputPairs: coordinateSchema,
  retainedPairs: coordinateSchema,
  droppedPairs: coordinateSchema,
  queryFeatures: coordinateSchema,
  tiedQueries: coordinateSchema,
  unscoredPairs: coordinateSchema,
  excludedUnscoredPairs: coordinateSchema,
});

const dotplotLayoutOptions = z.strictObject({
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  paddingTop: nonNegativeNumber.optional(),
  paddingRight: nonNegativeNumber.optional(),
  paddingBottom: nonNegativeNumber.optional(),
  paddingLeft: nonNegativeNumber.optional(),
  pointRadius: nonNegativeNumber.optional(),
  opacity: unitInterval.optional(),
  xDomain: dotplotDomain.nullable().optional(),
  yDomain: dotplotDomain.nullable().optional(),
  querySequenceIds: z.array(idSchema).nullable().optional(),
  subjectSequenceIds: z.array(idSchema).nullable().optional(),
  sourceId: idSchema.nullable().optional(),
  tag: z.string().min(1).nullable().optional(),
  blockIds: z.array(idSchema).nullable().optional(),
  inBlockOnly: z.boolean().optional(),
  oneBestHit: dotplotOneBestHitOptions.nullable().optional(),
  colorBy: dotplotColorBy.optional(),
  scoreDefinitionId: idSchema.nullable().optional(),
  scoreRange: dotplotScoreRange.nullable().optional(),
});

const dotplotAxisSequence = z.strictObject({
  side: geometrySide,
  sequence: sequenceRefSchema,
  label: z.string().nullable(),
  domain: extent,
  extentBasis: z.enum(["full-length", "data-extent"]),
  accumulatedStart: coordinateSchema,
  accumulatedEnd: coordinateSchema,
  visible: z.boolean(),
  clippedStartBp: z.number(),
  clippedEndBp: z.number(),
  startPx: z.number(),
  endPx: z.number(),
  clippedStartPx: z.number(),
  clippedEndPx: z.number(),
  labelPositionPx: z.number(),
  labelVisible: z.boolean(),
});

const dotplotGridline = z.strictObject({
  axis: z.enum(["x", "y"]),
  accumulatedPosition: coordinateSchema,
  pixelPosition: z.number(),
  dashed: z.literal(true),
  beforeSequence: sequenceRefSchema,
  afterSequence: sequenceRefSchema,
});

const dotplotPoint = z.strictObject({
  pairId: idSchema,
  queryFeatureId: idSchema,
  subjectFeatureId: idSchema,
  querySequenceId: idSchema,
  subjectSequenceId: idSchema,
  queryMidpoint: z.number(),
  subjectMidpoint: z.number(),
  accumulatedX: z.number(),
  accumulatedY: z.number(),
  x: z.number(),
  y: z.number(),
  orientation: orientationSchema,
  blockId: idSchema.nullable(),
  score: z.number().nullable(),
  normalizedScore: unitInterval.nullable(),
});

const dotplotGeometryBase = datasetReferenceSchema.extend({
  coordinateSystem: z.literal("zero-based-half-open"),
  queryAnnotationSetId: idSchema,
  subjectAnnotationSetId: idSchema,
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  plotBounds: geometryBounds,
  pointRadius: nonNegativeNumber,
  opacity: unitInterval,
  colorBy: dotplotColorBy,
  scoreDefinitionId: idSchema.nullable(),
  scoreDirection: z.enum(["higher", "lower", "unspecified"]).nullable(),
  scoreRange: dotplotScoreRange.nullable(),
  fullXDomain: dotplotDomain,
  fullYDomain: dotplotDomain,
  xDomain: dotplotDomain,
  yDomain: dotplotDomain,
  isZoomed: z.boolean(),
  totalFilteredPoints: coordinateSchema,
  visiblePointCount: coordinateSchema,
  oneBestHitCounts: dotplotOneBestHitCounts.nullable(),
  querySequences: z.array(dotplotAxisSequence),
  subjectSequences: z.array(dotplotAxisSequence),
  gridlines: z.array(dotplotGridline),
  points: z.array(dotplotPoint),
  unavailable: unavailableSequences,
});

const readyDotplotGeometry = dotplotGeometryBase.extend({
  status: z.literal("ready"),
  reason: z.null(),
  emptyLabel: z.enum(["No anchor pairs", "No visible pairs", "No available extents"]).nullable(),
});

const suspendedDotplotGeometry = dotplotGeometryBase.extend({
  status: z.literal("suspended"),
  reason: z.literal("insufficient-size"),
  emptyLabel: z.null(),
});

const dotplotGeometry = z.union([readyDotplotGeometry, suspendedDotplotGeometry]);

export const dotplotAuthorities = {
  DotplotColorBy: dotplotColorBy,
  DotplotDomain: dotplotDomain,
  DotplotScoreRange: dotplotScoreRange,
  DotplotOneBestHitOptions: dotplotOneBestHitOptions,
  DotplotLayoutOptions: dotplotLayoutOptions,
  DotplotAxisSequence: dotplotAxisSequence,
  DotplotGridline: dotplotGridline,
  DotplotPoint: dotplotPoint,
  DotplotGeometry: dotplotGeometry,
};
