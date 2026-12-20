// M3-T06 1D density layout and binning schemas (additive to canonical 0.1.0).
import { z } from "zod";
import { coordinateSchema, idSchema, regionSchema, sequenceRefSchema } from "./dataset.ts";
import { datasetReferenceSchema } from "./results.ts";

const extent = z.strictObject({ start: coordinateSchema, end: coordinateSchema });
const nonNegativeNumber = z.number().min(0);
const unitInterval = z.number().min(0).max(1);
const positiveInt = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const densitySide = z.enum(["query", "subject"]);
const densityRegionMode = z.enum(["contained", "overlap"]);
const densityBounds = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
});

const densityMetric = z.enum(["feature-count", "anchor-count"]);
const densityDisplayMode = z.enum(["heatmap", "bars"]);
const densityBinningMode = z.enum(["auto", "fixed-count", "fixed-size"]);
const densityBinningOptions = z.strictObject({
  mode: densityBinningMode,
  count: positiveInt.optional(),
  size: positiveInt.optional(),
});

const densityLayoutOptions = z.strictObject({
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  side: densitySide.optional(),
  sequence: sequenceRefSchema.optional(),
  region: regionSchema.optional(),
  regionMode: densityRegionMode.optional(),
  pairedRegion: regionSchema.nullable().optional(),
  pairedRegionMode: densityRegionMode.optional(),
  pairIds: z.array(idSchema).nullable().optional(),
  metric: densityMetric.optional(),
  displayMode: densityDisplayMode.optional(),
  binning: densityBinningOptions.optional(),
  padding: nonNegativeNumber.optional(),
  horizontalPadding: nonNegativeNumber.optional(),
  topPadding: nonNegativeNumber.optional(),
  bottomPadding: nonNegativeNumber.optional(),
  axisHeight: nonNegativeNumber.optional(),
  tickTargetCount: coordinateSchema.optional(),
  barGap: nonNegativeNumber.optional(),
});

const densityBin = z.strictObject({
  index: coordinateSchema,
  start: coordinateSchema,
  end: coordinateSchema,
  count: coordinateSchema,
  normalized: unitInterval,
  x: z.number(),
  width: nonNegativeNumber,
  heatmapRect: densityBounds,
  barRect: densityBounds,
});

const densityTick = z.strictObject({
  position: coordinateSchema,
  x: z.number(),
  label: z.string(),
});

const densityExtentBasis = z.enum(["explicit-region", "full-length", "data-extent", "unavailable"]);

const densityGeometryBase = datasetReferenceSchema.extend({
  coordinateSystem: z.literal("zero-based-half-open"),
  width: nonNegativeNumber,
  height: nonNegativeNumber,
  side: densitySide,
  sequence: sequenceRefSchema.nullable(),
  sequenceLabel: z.string().nullable(),
  domain: extent.nullable(),
  extentBasis: densityExtentBasis,
  metric: densityMetric,
  displayMode: densityDisplayMode,
  binningMode: densityBinningMode,
  binSizeBp: nonNegativeNumber,
  plotArea: densityBounds,
  axisY: z.number(),
  pxPerBp: nonNegativeNumber,
  totalCount: coordinateSchema,
  maxCount: coordinateSchema,
  featureCountInDomain: coordinateSchema,
  bins: z.array(densityBin),
  ticks: z.array(densityTick),
});

const readyDensityGeometry = densityGeometryBase.extend({
  status: z.literal("ready"),
  reason: z.null(),
  emptyLabel: z.enum(["No available extents"]).nullable(),
});

const suspendedDensityGeometry = densityGeometryBase.extend({
  status: z.literal("suspended"),
  reason: z.literal("insufficient-size"),
  emptyLabel: z.null(),
});

const densityGeometry = z.union([readyDensityGeometry, suspendedDensityGeometry]);

export const densityAuthorities = {
  DensityMetric: densityMetric,
  DensityDisplayMode: densityDisplayMode,
  DensityBinningMode: densityBinningMode,
  DensityBinningOptions: densityBinningOptions,
  DensityLayoutOptions: densityLayoutOptions,
  DensityExtentBasis: densityExtentBasis,
  DensityBin: densityBin,
  DensityTick: densityTick,
  DensityGeometry: densityGeometry,
};
