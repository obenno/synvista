import type {
  JsonValue,
  SyntenyDataset,
  AnnotationFeature,
  SyntenyBlock,
  DatasetSummary as DatasetSummaryShape,
  SequenceSummary as SequenceSummaryShape,
  RegionSelection as RegionSelectionShape,
  BlockSelection as BlockSelectionShape,
  OneBestHitCounts as OneBestHitCountsShape,
  OneBestHitReduction as OneBestHitReductionShape,
  GeometryBounds as GeometryBoundsShape,
  GeometryPathCommand as GeometryPathCommandShape,
  GeometryTrack as GeometryTrackShape,
  GeometryRibbon as GeometryRibbonShape,
  ParallelGeometry as ParallelGeometryShape,
  CircularPoint as CircularPointShape,
  CircularPathCommand as CircularPathCommandShape,
  CircularTick as CircularTickShape,
  CircularLabelAnchor as CircularLabelAnchorShape,
  CircularArc as CircularArcShape,
  CircularChordEndpoint as CircularChordEndpointShape,
  CircularChordLobe as CircularChordLobeShape,
  CircularChord as CircularChordShape,
  CircularGeometry as CircularGeometryShape,
  DensityBin as DensityBinShape,
  DensityTick as DensityTickShape,
  DensityGeometry as DensityGeometryShape,
  MicroPoint as MicroPointShape,
  MicroTick as MicroTickShape,
  MicroTrack as MicroTrackShape,
  MicroFeatureGlyph as MicroFeatureGlyphShape,
  MicroRibbonLobe as MicroRibbonLobeShape,
  MicroRibbon as MicroRibbonShape,
  MicroGeometry as MicroGeometryShape,
  DotplotDomain as DotplotDomainShape,
  DotplotScoreRange as DotplotScoreRangeShape,
  DotplotOneBestHitOptions as DotplotOneBestHitOptionsShape,
  DotplotAxisSequence as DotplotAxisSequenceShape,
  DotplotGridline as DotplotGridlineShape,
  DotplotPoint as DotplotPointShape,
  DotplotGeometry as DotplotGeometryShape,
  DatasetReferenceData,
  DiagnosticRecord,
  ValidationResult as ValidationResultShape,
} from "./generated.js";
export type * from "./generated.js";

interface ReadonlyJsonArray extends ReadonlyArray<ReadonlyJsonValue> {}
interface ReadonlyJsonObject {
  readonly [key: string]: ReadonlyJsonValue;
}
export type ReadonlyJsonValue = Exclude<JsonValue, object> | ReadonlyJsonArray | ReadonlyJsonObject;
export type DeepReadonly<T> = [JsonValue] extends [T]
  ? ReadonlyJsonValue
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;
export type ReadonlyDataset = DeepReadonly<SyntenyDataset>;
export type ReadonlyFeature = DeepReadonly<AnnotationFeature>;
export type ReadonlyBlock = DeepReadonly<SyntenyBlock>;
export type DatasetSummary = DeepReadonly<DatasetSummaryShape>;
export type SequenceSummary = DeepReadonly<SequenceSummaryShape>;
export type RegionSelection = DeepReadonly<RegionSelectionShape>;
export type BlockSelection = DeepReadonly<BlockSelectionShape>;
export type OneBestHitCounts = DeepReadonly<OneBestHitCountsShape>;
export type OneBestHitReduction = DeepReadonly<OneBestHitReductionShape>;
export type GeometryBounds = DeepReadonly<GeometryBoundsShape>;
export type GeometryPathCommand = DeepReadonly<GeometryPathCommandShape>;
export type GeometryTrack = DeepReadonly<GeometryTrackShape>;
export type GeometryRibbon = DeepReadonly<GeometryRibbonShape>;
export type ParallelGeometry = DeepReadonly<ParallelGeometryShape>;
export type CircularPoint = DeepReadonly<CircularPointShape>;
export type CircularPathCommand = DeepReadonly<CircularPathCommandShape>;
export type CircularTick = DeepReadonly<CircularTickShape>;
export type CircularLabelAnchor = DeepReadonly<CircularLabelAnchorShape>;
export type CircularArc = DeepReadonly<CircularArcShape>;
export type CircularChordEndpoint = DeepReadonly<CircularChordEndpointShape>;
export type CircularChordLobe = DeepReadonly<CircularChordLobeShape>;
export type CircularChord = DeepReadonly<CircularChordShape>;
export type CircularGeometry = DeepReadonly<CircularGeometryShape>;
export type DensityBin = DeepReadonly<DensityBinShape>;
export type DensityTick = DeepReadonly<DensityTickShape>;
export type DensityGeometry = DeepReadonly<DensityGeometryShape>;
export type MicroPoint = DeepReadonly<MicroPointShape>;
export type MicroTick = DeepReadonly<MicroTickShape>;
export type MicroTrack = DeepReadonly<MicroTrackShape>;
export type MicroFeatureGlyph = DeepReadonly<MicroFeatureGlyphShape>;
export type MicroRibbonLobe = DeepReadonly<MicroRibbonLobeShape>;
export type MicroRibbon = DeepReadonly<MicroRibbonShape>;
export type MicroGeometry = DeepReadonly<MicroGeometryShape>;
export type DotplotDomain = DeepReadonly<DotplotDomainShape>;
export type DotplotScoreRange = DeepReadonly<DotplotScoreRangeShape>;
export type DotplotOneBestHitOptions = DeepReadonly<DotplotOneBestHitOptionsShape>;
export type DotplotAxisSequence = DeepReadonly<DotplotAxisSequenceShape>;
export type DotplotGridline = DeepReadonly<DotplotGridlineShape>;
export type DotplotPoint = DeepReadonly<DotplotPointShape>;
export type DotplotGeometry = DeepReadonly<DotplotGeometryShape>;
export type DatasetReference = DeepReadonly<DatasetReferenceData>;
export type Diagnostic = DeepReadonly<DiagnosticRecord>;
export type ValidationResult = DeepReadonly<ValidationResultShape>;
export type ValidationSuccess = Extract<ValidationResult, { ok: true }>;
export type OperationFailure = Extract<ValidationResult, { ok: false }>;
export type Result<T> =
  (Omit<ValidationSuccess, "value"> & { readonly value: DeepReadonly<T> }) | OperationFailure;
