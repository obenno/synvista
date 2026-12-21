// M3-T07 microsynteny layout options and geometry structural schemas.
import { z } from "zod";
import {
  coordinateSchema,
  featureRefSchema,
  idSchema,
  orientationSchema,
  regionSchema,
  sequenceRefSchema,
} from "./dataset.ts";
import { operationAuthorities } from "./operations.ts";
import { datasetReferenceSchema } from "./results.ts";

const nonNegativeNumber = z.number().min(0);
const unitInterval = z.number().min(0).max(1);

const microScaleMode = z.enum(["independent", "shared"]);
const microGlyphKind = z.enum(["arrow", "rect"]);

const microLayoutOptions = z.strictObject({
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  queryRegion: regionSchema,
  subjectRegion: regionSchema.nullable().optional(),
  regionMode: operationAuthorities.RegionMode.optional(),
  pairIds: z.array(idSchema).nullable().optional(),
  oneBestHit: operationAuthorities.OneBestHitRequest.nullable().optional(),
  scaleMode: microScaleMode.optional(),
  domainPaddingFraction: unitInterval.optional(),
  glyph: microGlyphKind.optional(),
  minArrowWidth: nonNegativeNumber.optional(),
  horizontalPadding: nonNegativeNumber.optional(),
  topPadding: nonNegativeNumber.optional(),
  bottomPadding: nonNegativeNumber.optional(),
  trackHeight: nonNegativeNumber.optional(),
  tickTargetCount: coordinateSchema.optional(),
  opacity: unitInterval.optional(),
  hitTolerance: nonNegativeNumber.optional(),
  curvature: unitInterval.optional(),
});

const microPoint = z.strictObject({
  x: z.number(),
  y: z.number(),
});

const microTick = z.strictObject({
  position: coordinateSchema,
  label: z.string(),
  x: z.number(),
  y1: z.number(),
  y2: z.number(),
  labelY: z.number(),
});

const microTrack = z.strictObject({
  side: operationAuthorities.GeometrySide,
  sequence: sequenceRefSchema,
  label: z.string().nullable(),
  region: regionSchema,
  domainStart: z.number(),
  domainEnd: z.number(),
  scale: nonNegativeNumber,
  x: z.number(),
  y: z.number(),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  axisY: z.number(),
  ticks: z.array(microTick),
});

const microFeatureGlyph = z.strictObject({
  side: operationAuthorities.GeometrySide,
  annotationSetId: idSchema,
  featureId: idSchema,
  sequence: sequenceRefSchema,
  start: coordinateSchema,
  end: coordinateSchema,
  strand: orientationSchema,
  kind: idSchema,
  label: z.string().nullable(),
  glyphKind: microGlyphKind,
  fallbackToRect: z.boolean(),
  x: z.number(),
  y: z.number(),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  points: z.array(microPoint),
  bounds: operationAuthorities.GeometryBounds,
  subpixel: z.boolean(),
});

const microRibbonLobe = z.strictObject({
  points: z.array(microPoint),
  bounds: operationAuthorities.GeometryBounds,
});

const microRibbon = z.strictObject({
  pairId: idSchema,
  order: coordinateSchema,
  queryFeature: featureRefSchema,
  subjectFeature: featureRefSchema,
  queryStrand: orientationSchema,
  subjectStrand: orientationSchema,
  orientation: orientationSchema,
  twisted: z.boolean(),
  dashed: z.boolean(),
  crossingPoint: microPoint.nullable(),
  commands: z.array(operationAuthorities.GeometryPathCommand),
  lobes: z.array(microRibbonLobe),
  bounds: operationAuthorities.GeometryBounds,
  fillRule: z.literal("nonzero"),
  opacity: unitInterval,
  subpixel: z.boolean(),
  displayTreatment: operationAuthorities.RibbonDisplayTreatment,
});

const microGeometryBase = datasetReferenceSchema.extend({
  coordinateSystem: z.literal("zero-based-half-open"),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  scaleMode: microScaleMode,
  glyph: microGlyphKind,
  regionMode: operationAuthorities.RegionMode,
  domainPaddingFraction: unitInterval,
  curvature: unitInterval,
  opacity: unitInterval,
  hitTolerance: nonNegativeNumber,
  queryRegion: regionSchema,
  subjectRegion: regionSchema.nullable(),
  subjectRegionDerived: z.boolean(),
  matchedSubjectSequences: z.array(sequenceRefSchema),
  oneBestHitApplied: z.boolean(),
  oneBestHitCounts: operationAuthorities.OneBestHitCounts.nullable(),
  queryTrack: microTrack.nullable(),
  subjectTrack: microTrack.nullable(),
  queryFeatures: z.array(microFeatureGlyph),
  subjectFeatures: z.array(microFeatureGlyph),
  ribbons: z.array(microRibbon),
});

const readyMicroGeometry = microGeometryBase.extend({
  status: z.literal("ready"),
  reason: z.null(),
  emptyLabel: z.enum(["No features", "No anchor pairs"]).nullable(),
});

const suspendedMicroGeometry = microGeometryBase.extend({
  status: z.literal("suspended"),
  reason: z.literal("insufficient-size"),
  emptyLabel: z.null(),
});

const microGeometry = z.union([readyMicroGeometry, suspendedMicroGeometry]);

export const microAuthorities = {
  MicroScaleMode: microScaleMode,
  MicroGlyphKind: microGlyphKind,
  MicroLayoutOptions: microLayoutOptions,
  MicroPoint: microPoint,
  MicroTick: microTick,
  MicroTrack: microTrack,
  MicroFeatureGlyph: microFeatureGlyph,
  MicroRibbonLobe: microRibbonLobe,
  MicroRibbon: microRibbon,
  MicroGeometry: microGeometry,
};
