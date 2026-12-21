// S1 operation authority (from ce43993, MIT) plus S3/T07 parallel layout contracts.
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
  orientationSchema,
  regionSchema,
  sequenceRefSchema,
  sequenceSchema,
} from "./dataset.ts";
import { datasetReferenceSchema } from "./results.ts";
import { densityAuthorities } from "./density.ts";

const extent = z.strictObject({ start: coordinateSchema, end: coordinateSchema });
const sequenceSummary = z.strictObject({
  sequence: sequenceRefSchema,
  label: sequenceSchema.shape.label,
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
const oneBestHitDirection = z.enum(["higher-is-better", "lower-is-better"]);
const oneBestHitMissingScore = z.enum(["rank-last", "exclude"]);
const oneBestHitTies = z.enum(["canonical-first", "keep-all-ties"]);
const oneBestHitRequest = z.strictObject({
  scoreDefinitionId: idSchema,
  pairIds: z.array(idSchema).optional(),
  sourceId: idSchema.optional(),
  direction: oneBestHitDirection.optional(),
  missingScore: oneBestHitMissingScore.optional(),
  ties: oneBestHitTies.optional(),
});
const oneBestHitCounts = z.strictObject({
  inputPairs: coordinateSchema,
  retainedPairs: coordinateSchema,
  droppedPairs: coordinateSchema,
  queryFeatures: coordinateSchema,
  tiedQueries: coordinateSchema,
  unscoredPairs: coordinateSchema,
  excludedUnscoredPairs: coordinateSchema,
});
const oneBestHitReduction = datasetReferenceSchema.extend({
  scoreDefinitionId: idSchema,
  sourceId: idSchema.nullable(),
  direction: oneBestHitDirection,
  missingScore: oneBestHitMissingScore,
  ties: oneBestHitTies,
  retainedPairIds: z.array(idSchema),
  droppedPairIds: z.array(idSchema),
  counts: oneBestHitCounts,
});

const nonNegativeNumber = z.number().min(0);
const unitInterval = z.number().min(0).max(1);
const layoutOptions = z.strictObject({
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  horizontalPadding: nonNegativeNumber.optional(),
  verticalPadding: nonNegativeNumber.optional(),
  topPadding: nonNegativeNumber.optional(),
  bottomPadding: nonNegativeNumber.optional(),
  gap: nonNegativeNumber.optional(),
  trackHeight: nonNegativeNumber.optional(),
  opacity: unitInterval.optional(),
  hitTolerance: nonNegativeNumber.optional(),
  visibleBlockIds: z.array(idSchema).nullable().optional(),
});
const geometrySide = z.enum(["query", "subject"]);
const geometryBounds = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
});
const geometryPathCommand = z.union([
  z.strictObject({ type: z.literal("M"), x: z.number(), y: z.number() }),
  z.strictObject({ type: z.literal("L"), x: z.number(), y: z.number() }),
  z.strictObject({
    type: z.literal("C"),
    x1: z.number(),
    y1: z.number(),
    x2: z.number(),
    y2: z.number(),
    x: z.number(),
    y: z.number(),
  }),
  z.strictObject({ type: z.literal("Z") }),
]);
const geometryTrack = z.strictObject({
  side: geometrySide,
  sequence: sequenceRefSchema,
  domain: extent,
  extentBasis: z.enum(["full-length", "data-extent"]),
  x: z.number(),
  y: z.number(),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  subpixel: z.boolean(),
});
const ribbonDisplayTreatment = z.enum(["none", "subpixel-outline"]);
const geometryRibbon = z.strictObject({
  blockId: idSchema,
  order: coordinateSchema,
  orientation: orientationSchema,
  dashed: z.boolean(),
  orientationLabel: z.literal("orientation unknown").nullable(),
  commands: z.array(geometryPathCommand),
  bounds: geometryBounds,
  fillRule: z.literal("nonzero"),
  opacity: unitInterval,
  subpixel: z.boolean(),
  displayTreatment: ribbonDisplayTreatment,
});
const unavailableSequences = z.strictObject({
  query: z.array(sequenceRefSchema),
  subject: z.array(sequenceRefSchema),
});
const parallelGeometryBase = datasetReferenceSchema.extend({
  coordinateSystem: z.literal("zero-based-half-open"),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  curvature: z.literal(0.45),
  opacity: unitInterval,
  hitTolerance: nonNegativeNumber,
  scale: nonNegativeNumber,
  effectiveGap: nonNegativeNumber,
  tracks: z.array(geometryTrack),
  ribbons: z.array(geometryRibbon),
  unavailable: unavailableSequences,
});
const readyParallelGeometry = parallelGeometryBase.extend({
  status: z.literal("ready"),
  reason: z.null(),
  emptyLabel: z.enum(["No blocks", "No available extents"]).nullable(),
});
const suspendedParallelGeometry = parallelGeometryBase.extend({
  status: z.literal("suspended"),
  reason: z.literal("insufficient-size"),
  emptyLabel: z.null(),
});
const parallelGeometry = z.union([readyParallelGeometry, suspendedParallelGeometry]);

const circularArcAllocation = z.enum(["shared-scale", "half-circle"]);
const circularLayoutOptions = z.strictObject({
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  padding: nonNegativeNumber.optional(),
  ringThickness: nonNegativeNumber.optional(),
  gapAngle: nonNegativeNumber.optional(),
  roleGapAngle: nonNegativeNumber.optional(),
  startAngle: z.number().optional(),
  arcAllocation: circularArcAllocation.optional(),
  tickTargetCount: coordinateSchema.optional(),
  opacity: unitInterval.optional(),
  hitTolerance: nonNegativeNumber.optional(),
  visibleBlockIds: z.array(idSchema).nullable().optional(),
  querySequenceIds: z.array(idSchema).nullable().optional(),
  subjectSequenceIds: z.array(idSchema).nullable().optional(),
});
const circularPoint = z.strictObject({
  x: z.number(),
  y: z.number(),
});
const circularPathCommand = z.union([
  z.strictObject({ type: z.literal("M"), x: z.number(), y: z.number() }),
  z.strictObject({ type: z.literal("L"), x: z.number(), y: z.number() }),
  z.strictObject({
    type: z.literal("Q"),
    x1: z.number(),
    y1: z.number(),
    x: z.number(),
    y: z.number(),
  }),
  z.strictObject({
    type: z.literal("A"),
    rx: nonNegativeNumber,
    ry: nonNegativeNumber,
    xAxisRotation: z.number(),
    largeArc: z.boolean(),
    sweep: z.boolean(),
    x: z.number(),
    y: z.number(),
  }),
  z.strictObject({ type: z.literal("Z") }),
]);
const circularTick = z.strictObject({
  position: coordinateSchema,
  label: z.string(),
  angle: z.number(),
  innerPoint: circularPoint,
  outerPoint: circularPoint,
  labelPoint: circularPoint,
  rotationDeg: z.number(),
  textAnchor: z.enum(["start", "end"]),
});
const circularLabelAnchor = z.strictObject({
  angle: z.number(),
  radius: nonNegativeNumber,
  x: z.number(),
  y: z.number(),
  rotationDeg: z.number(),
  flipped: z.boolean(),
  textAnchor: z.literal("middle"),
});
const circularArc = z.strictObject({
  side: geometrySide,
  sequence: sequenceRefSchema,
  label: z.string().nullable(),
  domain: extent,
  extentBasis: z.enum(["full-length", "data-extent"]),
  startAngle: z.number(),
  endAngle: z.number(),
  padAngle: nonNegativeNumber,
  innerRadius: nonNegativeNumber,
  outerRadius: nonNegativeNumber,
  radiansPerBp: nonNegativeNumber,
  subpixel: z.boolean(),
  labelAnchor: circularLabelAnchor,
  ticks: z.array(circularTick),
});
const circularChordEndpoint = z.strictObject({
  sequence: sequenceRefSchema,
  startAngle: z.number(),
  endAngle: z.number(),
  anticlockwise: z.boolean(),
});
const circularChordLobe = z.strictObject({
  commands: z.array(circularPathCommand),
  bounds: geometryBounds,
});
const circularChord = z.strictObject({
  blockId: idSchema,
  order: coordinateSchema,
  orientation: orientationSchema,
  dashed: z.boolean(),
  orientationLabel: z.literal("orientation unknown").nullable(),
  source: circularChordEndpoint,
  target: circularChordEndpoint,
  radius: nonNegativeNumber,
  twisted: z.boolean(),
  crossingPoint: circularPoint.nullable(),
  commands: z.array(circularPathCommand),
  lobes: z.array(circularChordLobe),
  bounds: geometryBounds,
  fillRule: z.literal("nonzero"),
  opacity: unitInterval,
  subpixel: z.boolean(),
  displayTreatment: ribbonDisplayTreatment,
});
const circularGeometryBase = datasetReferenceSchema.extend({
  coordinateSystem: z.literal("zero-based-half-open"),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  center: circularPoint,
  innerRadius: nonNegativeNumber,
  outerRadius: nonNegativeNumber,
  chordRadius: nonNegativeNumber,
  arcAllocation: circularArcAllocation,
  startAngle: z.number(),
  effectiveGapAngle: nonNegativeNumber,
  effectiveRoleGapAngle: nonNegativeNumber,
  queryRadiansPerBp: nonNegativeNumber,
  subjectRadiansPerBp: nonNegativeNumber,
  opacity: unitInterval,
  hitTolerance: nonNegativeNumber,
  arcs: z.array(circularArc),
  chords: z.array(circularChord),
  unavailable: unavailableSequences,
});
const readyCircularGeometry = circularGeometryBase.extend({
  status: z.literal("ready"),
  reason: z.null(),
  emptyLabel: z.enum(["No blocks", "No available extents"]).nullable(),
});
const suspendedCircularGeometry = circularGeometryBase.extend({
  status: z.literal("suspended"),
  reason: z.literal("insufficient-size"),
  emptyLabel: z.null(),
});
const circularGeometry = z.union([readyCircularGeometry, suspendedCircularGeometry]);

export const operationAuthorities = {
  SequenceSummary: sequenceSummary,
  DatasetSummary: datasetSummary,
  RegionMode: mode,
  RegionRequest: regionRequest,
  RegionSelection: regionSelection,
  BlockId: idSchema.clone(), // Name the argument without renaming every canonical ID type.
  EndpointRelation: endpointRelation,
  BlockSelection: blockSelection,
  OneBestHitDirection: oneBestHitDirection,
  OneBestHitMissingScore: oneBestHitMissingScore,
  OneBestHitTies: oneBestHitTies,
  OneBestHitRequest: oneBestHitRequest,
  OneBestHitCounts: oneBestHitCounts,
  OneBestHitReduction: oneBestHitReduction,
  LayoutOptions: layoutOptions,
  GeometrySide: geometrySide,
  GeometryBounds: geometryBounds,
  GeometryPathCommand: geometryPathCommand,
  GeometryTrack: geometryTrack,
  RibbonDisplayTreatment: ribbonDisplayTreatment,
  GeometryRibbon: geometryRibbon,
  ParallelGeometry: parallelGeometry,
  CircularArcAllocation: circularArcAllocation,
  CircularLayoutOptions: circularLayoutOptions,
  CircularPoint: circularPoint,
  CircularPathCommand: circularPathCommand,
  CircularTick: circularTick,
  CircularLabelAnchor: circularLabelAnchor,
  CircularArc: circularArc,
  CircularChordEndpoint: circularChordEndpoint,
  CircularChordLobe: circularChordLobe,
  CircularChord: circularChord,
  CircularGeometry: circularGeometry,
  ...densityAuthorities,
};
