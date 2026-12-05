// Generated bidirectional checks against Zod inference.
import { z } from "zod";
import { authorities } from "./operations.js";
import type * as Generated from "../src/generated.js";
type Assert<T extends true> = T;
type SyntenyDatasetForward = Assert<
  [Generated.SyntenyDataset] extends [z.infer<typeof authorities.SyntenyDataset>] ? true : false
>;
type SyntenyDatasetReverse = Assert<
  [z.infer<typeof authorities.SyntenyDataset>] extends [Generated.SyntenyDataset] ? true : false
>;
type GenomeAssemblyForward = Assert<
  [Generated.GenomeAssembly] extends [z.infer<typeof authorities.GenomeAssembly>] ? true : false
>;
type GenomeAssemblyReverse = Assert<
  [z.infer<typeof authorities.GenomeAssembly>] extends [Generated.GenomeAssembly] ? true : false
>;
type ReferenceSequenceForward = Assert<
  [Generated.ReferenceSequence] extends [z.infer<typeof authorities.ReferenceSequence>]
    ? true
    : false
>;
type ReferenceSequenceReverse = Assert<
  [z.infer<typeof authorities.ReferenceSequence>] extends [Generated.ReferenceSequence]
    ? true
    : false
>;
type AnnotationSetForward = Assert<
  [Generated.AnnotationSet] extends [z.infer<typeof authorities.AnnotationSet>] ? true : false
>;
type AnnotationSetReverse = Assert<
  [z.infer<typeof authorities.AnnotationSet>] extends [Generated.AnnotationSet] ? true : false
>;
type ComparisonRoleForward = Assert<
  [Generated.ComparisonRole] extends [z.infer<typeof authorities.ComparisonRole>] ? true : false
>;
type ComparisonRoleReverse = Assert<
  [z.infer<typeof authorities.ComparisonRole>] extends [Generated.ComparisonRole] ? true : false
>;
type SequenceRefForward = Assert<
  [Generated.SequenceRef] extends [z.infer<typeof authorities.SequenceRef>] ? true : false
>;
type SequenceRefReverse = Assert<
  [z.infer<typeof authorities.SequenceRef>] extends [Generated.SequenceRef] ? true : false
>;
type FeatureRefForward = Assert<
  [Generated.FeatureRef] extends [z.infer<typeof authorities.FeatureRef>] ? true : false
>;
type FeatureRefReverse = Assert<
  [z.infer<typeof authorities.FeatureRef>] extends [Generated.FeatureRef] ? true : false
>;
type GroupRefForward = Assert<
  [Generated.GroupRef] extends [z.infer<typeof authorities.GroupRef>] ? true : false
>;
type GroupRefReverse = Assert<
  [z.infer<typeof authorities.GroupRef>] extends [Generated.GroupRef] ? true : false
>;
type RegionForward = Assert<
  [Generated.Region] extends [z.infer<typeof authorities.Region>] ? true : false
>;
type RegionReverse = Assert<
  [z.infer<typeof authorities.Region>] extends [Generated.Region] ? true : false
>;
type AnnotationFeatureForward = Assert<
  [Generated.AnnotationFeature] extends [z.infer<typeof authorities.AnnotationFeature>]
    ? true
    : false
>;
type AnnotationFeatureReverse = Assert<
  [z.infer<typeof authorities.AnnotationFeature>] extends [Generated.AnnotationFeature]
    ? true
    : false
>;
type AnchorPairForward = Assert<
  [Generated.AnchorPair] extends [z.infer<typeof authorities.AnchorPair>] ? true : false
>;
type AnchorPairReverse = Assert<
  [z.infer<typeof authorities.AnchorPair>] extends [Generated.AnchorPair] ? true : false
>;
type AnchorObservationForward = Assert<
  [Generated.AnchorObservation] extends [z.infer<typeof authorities.AnchorObservation>]
    ? true
    : false
>;
type AnchorObservationReverse = Assert<
  [z.infer<typeof authorities.AnchorObservation>] extends [Generated.AnchorObservation]
    ? true
    : false
>;
type SyntenyBlockForward = Assert<
  [Generated.SyntenyBlock] extends [z.infer<typeof authorities.SyntenyBlock>] ? true : false
>;
type SyntenyBlockReverse = Assert<
  [z.infer<typeof authorities.SyntenyBlock>] extends [Generated.SyntenyBlock] ? true : false
>;
type MembershipForward = Assert<
  [Generated.Membership] extends [z.infer<typeof authorities.Membership>] ? true : false
>;
type MembershipReverse = Assert<
  [z.infer<typeof authorities.Membership>] extends [Generated.Membership] ? true : false
>;
type SourceArtifactForward = Assert<
  [Generated.SourceArtifact] extends [z.infer<typeof authorities.SourceArtifact>] ? true : false
>;
type SourceArtifactReverse = Assert<
  [z.infer<typeof authorities.SourceArtifact>] extends [Generated.SourceArtifact] ? true : false
>;
type SourceGroupForward = Assert<
  [Generated.SourceGroup] extends [z.infer<typeof authorities.SourceGroup>] ? true : false
>;
type SourceGroupReverse = Assert<
  [z.infer<typeof authorities.SourceGroup>] extends [Generated.SourceGroup] ? true : false
>;
type SourceMappingForward = Assert<
  [Generated.SourceMapping] extends [z.infer<typeof authorities.SourceMapping>] ? true : false
>;
type SourceMappingReverse = Assert<
  [z.infer<typeof authorities.SourceMapping>] extends [Generated.SourceMapping] ? true : false
>;
type ObservationScoreForward = Assert<
  [Generated.ObservationScore] extends [z.infer<typeof authorities.ObservationScore>] ? true : false
>;
type ObservationScoreReverse = Assert<
  [z.infer<typeof authorities.ObservationScore>] extends [Generated.ObservationScore] ? true : false
>;
type BlockMetricForward = Assert<
  [Generated.BlockMetric] extends [z.infer<typeof authorities.BlockMetric>] ? true : false
>;
type BlockMetricReverse = Assert<
  [z.infer<typeof authorities.BlockMetric>] extends [Generated.BlockMetric] ? true : false
>;
type ScoreDefinitionForward = Assert<
  [Generated.ScoreDefinition] extends [z.infer<typeof authorities.ScoreDefinition>] ? true : false
>;
type ScoreDefinitionReverse = Assert<
  [z.infer<typeof authorities.ScoreDefinition>] extends [Generated.ScoreDefinition] ? true : false
>;
type TransformationForward = Assert<
  [Generated.Transformation] extends [z.infer<typeof authorities.Transformation>] ? true : false
>;
type TransformationReverse = Assert<
  [z.infer<typeof authorities.Transformation>] extends [Generated.Transformation] ? true : false
>;
type ProvenanceForward = Assert<
  [Generated.Provenance] extends [z.infer<typeof authorities.Provenance>] ? true : false
>;
type ProvenanceReverse = Assert<
  [z.infer<typeof authorities.Provenance>] extends [Generated.Provenance] ? true : false
>;
type JsonValueForward = Assert<
  [Generated.JsonValue] extends [z.infer<typeof authorities.JsonValue>] ? true : false
>;
type JsonValueReverse = Assert<
  [z.infer<typeof authorities.JsonValue>] extends [Generated.JsonValue] ? true : false
>;
type DiagnosticRecordForward = Assert<
  [Generated.DiagnosticRecord] extends [z.infer<typeof authorities.DiagnosticRecord>] ? true : false
>;
type DiagnosticRecordReverse = Assert<
  [z.infer<typeof authorities.DiagnosticRecord>] extends [Generated.DiagnosticRecord] ? true : false
>;
type OperationFailureForward = Assert<
  [Generated.OperationFailure] extends [z.infer<typeof authorities.OperationFailure>] ? true : false
>;
type OperationFailureReverse = Assert<
  [z.infer<typeof authorities.OperationFailure>] extends [Generated.OperationFailure] ? true : false
>;
type SuccessEnvelopeForward = Assert<
  [Generated.SuccessEnvelope] extends [z.infer<typeof authorities.SuccessEnvelope>] ? true : false
>;
type SuccessEnvelopeReverse = Assert<
  [z.infer<typeof authorities.SuccessEnvelope>] extends [Generated.SuccessEnvelope] ? true : false
>;
type DatasetReferenceForward = Assert<
  [Generated.DatasetReference] extends [z.infer<typeof authorities.DatasetReference>] ? true : false
>;
type DatasetReferenceReverse = Assert<
  [z.infer<typeof authorities.DatasetReference>] extends [Generated.DatasetReference] ? true : false
>;
type RegionRequestDataForward = Assert<
  [Generated.RegionRequestData] extends [z.infer<typeof authorities.RegionRequestData>]
    ? true
    : false
>;
type RegionRequestDataReverse = Assert<
  [z.infer<typeof authorities.RegionRequestData>] extends [Generated.RegionRequestData]
    ? true
    : false
>;
type StoreOptionsDataForward = Assert<
  [Generated.StoreOptionsData] extends [z.infer<typeof authorities.StoreOptionsData>] ? true : false
>;
type StoreOptionsDataReverse = Assert<
  [z.infer<typeof authorities.StoreOptionsData>] extends [Generated.StoreOptionsData] ? true : false
>;
type DetailFactorDataForward = Assert<
  [Generated.DetailFactorData] extends [z.infer<typeof authorities.DetailFactorData>] ? true : false
>;
type DetailFactorDataReverse = Assert<
  [z.infer<typeof authorities.DetailFactorData>] extends [Generated.DetailFactorData] ? true : false
>;
type PrepareOptionsDataForward = Assert<
  [Generated.PrepareOptionsData] extends [z.infer<typeof authorities.PrepareOptionsData>]
    ? true
    : false
>;
type PrepareOptionsDataReverse = Assert<
  [z.infer<typeof authorities.PrepareOptionsData>] extends [Generated.PrepareOptionsData]
    ? true
    : false
>;
type SequenceSummaryForward = Assert<
  [Generated.SequenceSummary] extends [z.infer<typeof authorities.SequenceSummary>] ? true : false
>;
type SequenceSummaryReverse = Assert<
  [z.infer<typeof authorities.SequenceSummary>] extends [Generated.SequenceSummary] ? true : false
>;
type DatasetSummaryForward = Assert<
  [Generated.DatasetSummary] extends [z.infer<typeof authorities.DatasetSummary>] ? true : false
>;
type DatasetSummaryReverse = Assert<
  [z.infer<typeof authorities.DatasetSummary>] extends [Generated.DatasetSummary] ? true : false
>;
type SelectionCountsForward = Assert<
  [Generated.SelectionCounts] extends [z.infer<typeof authorities.SelectionCounts>] ? true : false
>;
type SelectionCountsReverse = Assert<
  [z.infer<typeof authorities.SelectionCounts>] extends [Generated.SelectionCounts] ? true : false
>;
type RegionSelectionForward = Assert<
  [Generated.RegionSelection] extends [z.infer<typeof authorities.RegionSelection>] ? true : false
>;
type RegionSelectionReverse = Assert<
  [z.infer<typeof authorities.RegionSelection>] extends [Generated.RegionSelection] ? true : false
>;
type BlockSelectionForward = Assert<
  [Generated.BlockSelection] extends [z.infer<typeof authorities.BlockSelection>] ? true : false
>;
type BlockSelectionReverse = Assert<
  [z.infer<typeof authorities.BlockSelection>] extends [Generated.BlockSelection] ? true : false
>;
type InspectionForward = Assert<
  [Generated.Inspection] extends [z.infer<typeof authorities.Inspection>] ? true : false
>;
type InspectionReverse = Assert<
  [z.infer<typeof authorities.Inspection>] extends [Generated.Inspection] ? true : false
>;
type DetailTableForward = Assert<
  [Generated.DetailTable] extends [z.infer<typeof authorities.DetailTable>] ? true : false
>;
type DetailTableReverse = Assert<
  [z.infer<typeof authorities.DetailTable>] extends [Generated.DetailTable] ? true : false
>;
type GeometryTrackForward = Assert<
  [Generated.GeometryTrack] extends [z.infer<typeof authorities.GeometryTrack>] ? true : false
>;
type GeometryTrackReverse = Assert<
  [z.infer<typeof authorities.GeometryTrack>] extends [Generated.GeometryTrack] ? true : false
>;
type GeometryRibbonForward = Assert<
  [Generated.GeometryRibbon] extends [z.infer<typeof authorities.GeometryRibbon>] ? true : false
>;
type GeometryRibbonReverse = Assert<
  [z.infer<typeof authorities.GeometryRibbon>] extends [Generated.GeometryRibbon] ? true : false
>;
type GeometryPathCommandForward = Assert<
  [Generated.GeometryPathCommand] extends [z.infer<typeof authorities.GeometryPathCommand>]
    ? true
    : false
>;
type GeometryPathCommandReverse = Assert<
  [z.infer<typeof authorities.GeometryPathCommand>] extends [Generated.GeometryPathCommand]
    ? true
    : false
>;
type LayoutOptionsDataForward = Assert<
  [Generated.LayoutOptionsData] extends [z.infer<typeof authorities.LayoutOptionsData>]
    ? true
    : false
>;
type LayoutOptionsDataReverse = Assert<
  [z.infer<typeof authorities.LayoutOptionsData>] extends [Generated.LayoutOptionsData]
    ? true
    : false
>;
type ParallelGeometryForward = Assert<
  [Generated.ParallelGeometry] extends [z.infer<typeof authorities.ParallelGeometry>] ? true : false
>;
type ParallelGeometryReverse = Assert<
  [z.infer<typeof authorities.ParallelGeometry>] extends [Generated.ParallelGeometry] ? true : false
>;
