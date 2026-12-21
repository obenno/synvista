// Generated bidirectional checks against Zod inference at the JSON boundary.
import type { z } from "zod";
import type { authorities } from "./dataset.ts";
import type { dotplotAuthorities } from "./dotplot.ts";
import type { resultAuthorities } from "./results.ts";
import type { operationAuthorities } from "./operations.ts";
import type { microAuthorities } from "./micro.ts";
import type * as Public from "../index.js";
import type * as Generated from "../generated.js";
type Assert<T extends true> = T;
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
// Preserve optional keys, removing undefined from their values. The recursive
// JSON-value authority has no optional fields; don't expand it indefinitely.
type JsonValue = z.infer<typeof authorities.JsonValue>;
type JsonBoundary<T> = DefinedJson<Exclude<T, undefined>>;
type DefinedJson<T> = [JsonValue] extends [T]
  ? T
  : T extends object
    ? {
        [K in keyof T]: JsonBoundary<T[K]>;
      }
    : T;
type Matches<P, S extends z.ZodType> =
  Equal<P, JsonBoundary<z.infer<S>>> extends true ? Equal<P, JsonBoundary<z.input<S>>> : false;
type SyntenyDatasetMatches = Assert<
  Matches<Public.SyntenyDataset, typeof authorities.SyntenyDataset>
>;
type GenomeAssemblyMatches = Assert<
  Matches<Public.GenomeAssembly, typeof authorities.GenomeAssembly>
>;
type ReferenceSequenceMatches = Assert<
  Matches<Public.ReferenceSequence, typeof authorities.ReferenceSequence>
>;
type AnnotationSetMatches = Assert<Matches<Public.AnnotationSet, typeof authorities.AnnotationSet>>;
type ComparisonRoleMatches = Assert<
  Matches<Public.ComparisonRole, typeof authorities.ComparisonRole>
>;
type SequenceRefMatches = Assert<Matches<Public.SequenceRef, typeof authorities.SequenceRef>>;
type FeatureRefMatches = Assert<Matches<Public.FeatureRef, typeof authorities.FeatureRef>>;
type GroupRefMatches = Assert<Matches<Public.GroupRef, typeof authorities.GroupRef>>;
type RegionMatches = Assert<Matches<Public.Region, typeof authorities.Region>>;
type AnnotationFeatureMatches = Assert<
  Matches<Public.AnnotationFeature, typeof authorities.AnnotationFeature>
>;
type AnchorPairMatches = Assert<Matches<Public.AnchorPair, typeof authorities.AnchorPair>>;
type AnchorObservationMatches = Assert<
  Matches<Public.AnchorObservation, typeof authorities.AnchorObservation>
>;
type SyntenyBlockMatches = Assert<Matches<Public.SyntenyBlock, typeof authorities.SyntenyBlock>>;
type MembershipMatches = Assert<Matches<Public.Membership, typeof authorities.Membership>>;
type SourceArtifactMatches = Assert<
  Matches<Public.SourceArtifact, typeof authorities.SourceArtifact>
>;
type SourceGroupMatches = Assert<Matches<Public.SourceGroup, typeof authorities.SourceGroup>>;
type SourceMappingMatches = Assert<Matches<Public.SourceMapping, typeof authorities.SourceMapping>>;
type ObservationScoreMatches = Assert<
  Matches<Public.ObservationScore, typeof authorities.ObservationScore>
>;
type BlockMetricMatches = Assert<Matches<Public.BlockMetric, typeof authorities.BlockMetric>>;
type ScoreDefinitionMatches = Assert<
  Matches<Public.ScoreDefinition, typeof authorities.ScoreDefinition>
>;
type TransformationMatches = Assert<
  Matches<Public.Transformation, typeof authorities.Transformation>
>;
type ProvenanceMatches = Assert<Matches<Public.Provenance, typeof authorities.Provenance>>;
type JsonValueMatches = Assert<Matches<Public.JsonValue, typeof authorities.JsonValue>>;
type DatasetReferenceDataMatches = Assert<
  Matches<Generated.DatasetReferenceData, typeof resultAuthorities.DatasetReferenceData>
>;
type DiagnosticRecordMatches = Assert<
  Matches<Generated.DiagnosticRecord, typeof resultAuthorities.DiagnosticRecord>
>;
type OperationFailureMatches = Assert<
  Matches<Generated.OperationFailure, typeof resultAuthorities.OperationFailure>
>;
type ValidationSuccessMatches = Assert<
  Matches<Generated.ValidationSuccess, typeof resultAuthorities.ValidationSuccess>
>;
type ValidationResultMatches = Assert<
  Matches<Generated.ValidationResult, typeof resultAuthorities.ValidationResult>
>;
type SequenceSummaryMatches = Assert<
  Matches<Generated.SequenceSummary, typeof operationAuthorities.SequenceSummary>
>;
type DatasetSummaryMatches = Assert<
  Matches<Generated.DatasetSummary, typeof operationAuthorities.DatasetSummary>
>;
type RegionModeMatches = Assert<
  Matches<Generated.RegionMode, typeof operationAuthorities.RegionMode>
>;
type RegionRequestMatches = Assert<
  Matches<Generated.RegionRequest, typeof operationAuthorities.RegionRequest>
>;
type RegionSelectionMatches = Assert<
  Matches<Generated.RegionSelection, typeof operationAuthorities.RegionSelection>
>;
type BlockIdMatches = Assert<Matches<Generated.BlockId, typeof operationAuthorities.BlockId>>;
type EndpointRelationMatches = Assert<
  Matches<Generated.EndpointRelation, typeof operationAuthorities.EndpointRelation>
>;
type BlockSelectionMatches = Assert<
  Matches<Generated.BlockSelection, typeof operationAuthorities.BlockSelection>
>;
type OneBestHitDirectionMatches = Assert<
  Matches<Generated.OneBestHitDirection, typeof operationAuthorities.OneBestHitDirection>
>;
type OneBestHitMissingScoreMatches = Assert<
  Matches<Generated.OneBestHitMissingScore, typeof operationAuthorities.OneBestHitMissingScore>
>;
type OneBestHitTiesMatches = Assert<
  Matches<Generated.OneBestHitTies, typeof operationAuthorities.OneBestHitTies>
>;
type OneBestHitRequestMatches = Assert<
  Matches<Generated.OneBestHitRequest, typeof operationAuthorities.OneBestHitRequest>
>;
type OneBestHitCountsMatches = Assert<
  Matches<Generated.OneBestHitCounts, typeof operationAuthorities.OneBestHitCounts>
>;
type OneBestHitReductionMatches = Assert<
  Matches<Generated.OneBestHitReduction, typeof operationAuthorities.OneBestHitReduction>
>;
type LayoutOptionsMatches = Assert<
  Matches<Generated.LayoutOptions, typeof operationAuthorities.LayoutOptions>
>;
type GeometrySideMatches = Assert<
  Matches<Generated.GeometrySide, typeof operationAuthorities.GeometrySide>
>;
type GeometryBoundsMatches = Assert<
  Matches<Generated.GeometryBounds, typeof operationAuthorities.GeometryBounds>
>;
type GeometryPathCommandMatches = Assert<
  Matches<Generated.GeometryPathCommand, typeof operationAuthorities.GeometryPathCommand>
>;
type GeometryTrackMatches = Assert<
  Matches<Generated.GeometryTrack, typeof operationAuthorities.GeometryTrack>
>;
type RibbonDisplayTreatmentMatches = Assert<
  Matches<Generated.RibbonDisplayTreatment, typeof operationAuthorities.RibbonDisplayTreatment>
>;
type GeometryRibbonMatches = Assert<
  Matches<Generated.GeometryRibbon, typeof operationAuthorities.GeometryRibbon>
>;
type ParallelGeometryMatches = Assert<
  Matches<Generated.ParallelGeometry, typeof operationAuthorities.ParallelGeometry>
>;
type CircularArcAllocationMatches = Assert<
  Matches<Generated.CircularArcAllocation, typeof operationAuthorities.CircularArcAllocation>
>;
type CircularLayoutOptionsMatches = Assert<
  Matches<Generated.CircularLayoutOptions, typeof operationAuthorities.CircularLayoutOptions>
>;
type CircularPointMatches = Assert<
  Matches<Generated.CircularPoint, typeof operationAuthorities.CircularPoint>
>;
type CircularPathCommandMatches = Assert<
  Matches<Generated.CircularPathCommand, typeof operationAuthorities.CircularPathCommand>
>;
type CircularTickMatches = Assert<
  Matches<Generated.CircularTick, typeof operationAuthorities.CircularTick>
>;
type CircularLabelAnchorMatches = Assert<
  Matches<Generated.CircularLabelAnchor, typeof operationAuthorities.CircularLabelAnchor>
>;
type CircularArcMatches = Assert<
  Matches<Generated.CircularArc, typeof operationAuthorities.CircularArc>
>;
type CircularChordEndpointMatches = Assert<
  Matches<Generated.CircularChordEndpoint, typeof operationAuthorities.CircularChordEndpoint>
>;
type CircularChordLobeMatches = Assert<
  Matches<Generated.CircularChordLobe, typeof operationAuthorities.CircularChordLobe>
>;
type CircularChordMatches = Assert<
  Matches<Generated.CircularChord, typeof operationAuthorities.CircularChord>
>;
type CircularGeometryMatches = Assert<
  Matches<Generated.CircularGeometry, typeof operationAuthorities.CircularGeometry>
>;
type DensityMetricMatches = Assert<
  Matches<Generated.DensityMetric, typeof operationAuthorities.DensityMetric>
>;
type DensityDisplayModeMatches = Assert<
  Matches<Generated.DensityDisplayMode, typeof operationAuthorities.DensityDisplayMode>
>;
type DensityBinningModeMatches = Assert<
  Matches<Generated.DensityBinningMode, typeof operationAuthorities.DensityBinningMode>
>;
type DensityBinningOptionsMatches = Assert<
  Matches<Generated.DensityBinningOptions, typeof operationAuthorities.DensityBinningOptions>
>;
type DensityLayoutOptionsMatches = Assert<
  Matches<Generated.DensityLayoutOptions, typeof operationAuthorities.DensityLayoutOptions>
>;
type DensityExtentBasisMatches = Assert<
  Matches<Generated.DensityExtentBasis, typeof operationAuthorities.DensityExtentBasis>
>;
type DensityBinMatches = Assert<
  Matches<Generated.DensityBin, typeof operationAuthorities.DensityBin>
>;
type DensityTickMatches = Assert<
  Matches<Generated.DensityTick, typeof operationAuthorities.DensityTick>
>;
type DensityGeometryMatches = Assert<
  Matches<Generated.DensityGeometry, typeof operationAuthorities.DensityGeometry>
>;
type MicroScaleModeMatches = Assert<
  Matches<Generated.MicroScaleMode, typeof microAuthorities.MicroScaleMode>
>;
type MicroGlyphKindMatches = Assert<
  Matches<Generated.MicroGlyphKind, typeof microAuthorities.MicroGlyphKind>
>;
type MicroLayoutOptionsMatches = Assert<
  Matches<Generated.MicroLayoutOptions, typeof microAuthorities.MicroLayoutOptions>
>;
type MicroPointMatches = Assert<Matches<Generated.MicroPoint, typeof microAuthorities.MicroPoint>>;
type MicroTickMatches = Assert<Matches<Generated.MicroTick, typeof microAuthorities.MicroTick>>;
type MicroTrackMatches = Assert<Matches<Generated.MicroTrack, typeof microAuthorities.MicroTrack>>;
type MicroFeatureGlyphMatches = Assert<
  Matches<Generated.MicroFeatureGlyph, typeof microAuthorities.MicroFeatureGlyph>
>;
type MicroRibbonLobeMatches = Assert<
  Matches<Generated.MicroRibbonLobe, typeof microAuthorities.MicroRibbonLobe>
>;
type MicroRibbonMatches = Assert<
  Matches<Generated.MicroRibbon, typeof microAuthorities.MicroRibbon>
>;
type MicroGeometryMatches = Assert<
  Matches<Generated.MicroGeometry, typeof microAuthorities.MicroGeometry>
>;
type DotplotColorByMatches = Assert<
  Matches<Generated.DotplotColorBy, typeof dotplotAuthorities.DotplotColorBy>
>;
type DotplotDomainMatches = Assert<
  Matches<Generated.DotplotDomain, typeof dotplotAuthorities.DotplotDomain>
>;
type DotplotScoreRangeMatches = Assert<
  Matches<Generated.DotplotScoreRange, typeof dotplotAuthorities.DotplotScoreRange>
>;
type DotplotOneBestHitOptionsMatches = Assert<
  Matches<Generated.DotplotOneBestHitOptions, typeof dotplotAuthorities.DotplotOneBestHitOptions>
>;
type DotplotLayoutOptionsMatches = Assert<
  Matches<Generated.DotplotLayoutOptions, typeof dotplotAuthorities.DotplotLayoutOptions>
>;
type DotplotAxisSequenceMatches = Assert<
  Matches<Generated.DotplotAxisSequence, typeof dotplotAuthorities.DotplotAxisSequence>
>;
type DotplotGridlineMatches = Assert<
  Matches<Generated.DotplotGridline, typeof dotplotAuthorities.DotplotGridline>
>;
type DotplotPointMatches = Assert<
  Matches<Generated.DotplotPoint, typeof dotplotAuthorities.DotplotPoint>
>;
type DotplotGeometryMatches = Assert<
  Matches<Generated.DotplotGeometry, typeof dotplotAuthorities.DotplotGeometry>
>;
