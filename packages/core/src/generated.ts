// Generated from src/schema. Do not edit.
export type SyntenyDataset = {
  schemaVersion: "0.1.0";
  datasetId: string;
  revision: string;
  coordinateSystem: "zero-based-half-open";
  comparison: { query: ComparisonRole; subject: ComparisonRole };
  assemblies: Array<GenomeAssembly>;
  sequences: Array<ReferenceSequence>;
  annotationSets: Array<AnnotationSet>;
  features: Array<AnnotationFeature>;
  anchorPairs: Array<AnchorPair>;
  observations: Array<AnchorObservation>;
  blocks: Array<SyntenyBlock>;
  memberships: Array<Membership>;
  sources: Array<SourceArtifact>;
  sourceGroups: Array<SourceGroup>;
  sourceMappings: Array<SourceMapping>;
  scoreDefinitions: Array<ScoreDefinition>;
  provenance: Provenance;
};
export type GenomeAssembly = { id: string; label?: string; accession: string | null };
export type ReferenceSequence = {
  assemblyId: string;
  id: string;
  label?: string;
  length: number | null;
};
export type AnnotationSet = {
  id: string;
  assemblyId: string;
  label?: string;
  version: string | null;
};
export type ComparisonRole = {
  assemblyId: string;
  annotationSetId: string;
  sequenceIds: Array<string>;
};
export type SequenceRef = { assemblyId: string; sequenceId: string };
export type FeatureRef = { annotationSetId: string; featureId: string };
export type GroupRef = { sourceId: string; groupId: string };
export type Region = { sequence: SequenceRef; start: number; end: number };
export type AnnotationFeature = {
  annotationSetId: string;
  id: string;
  sequence: SequenceRef;
  start: number;
  end: number;
  kind: string;
  strand: "forward" | "reverse" | "unknown";
  label?: string;
};
export type AnchorPair = { id: string; query: FeatureRef; subject: FeatureRef };
export type AnchorObservation = {
  id: string;
  pairId: string;
  sourceId: string;
  sourceGroup: GroupRef | null;
  sourceRecord: string | null;
  tags: Array<string>;
  scores: Array<ObservationScore>;
};
export type SyntenyBlock = {
  id: string;
  query: Region;
  subject: Region;
  orientation: "forward" | "reverse" | "unknown";
  membershipCoverage: "complete" | "partial" | "unavailable";
  sourceIds: Array<string>;
  metrics: Array<BlockMetric>;
};
export type Membership = { blockId: string; pairId: string; observationIds: Array<string> };
export type SourceArtifact = {
  id: string;
  kind: "file" | "manual" | "synthetic";
  label: string;
  uri: string | null;
  sha256: string | null;
  producer: { name: string | null; version: string | null };
};
export type SourceGroup = {
  sourceId: string;
  id: string;
  rawHeader: string | null;
  ordinal: number | null;
};
export type SourceMapping = {
  id: string;
  sourceGroup: GroupRef;
  blockIds: Array<string>;
  basis: { kind: "shared-pairs" | "explicit"; observationIds: Array<string>; description: string };
};
export type ObservationScore = {
  raw: string;
  definitionId: string | null;
  numericValue: number | null;
};
export type BlockMetric = {
  name: string;
  value: number;
  description: string;
  sourceIds: Array<string>;
};
export type ScoreDefinition = {
  id: string;
  name: string;
  description: string;
  units: string | null;
  direction: "higher" | "lower" | "unspecified";
};
export type Transformation = {
  name: string;
  version: string | null;
  inputSourceIds: Array<string>;
  options: { [key: string]: JsonValue };
  description: string;
};
export type Provenance = { sourceIds: Array<string>; transformations: Array<Transformation> };
export type JsonValue =
  string | number | boolean | null | Array<JsonValue> | { [key: string]: JsonValue };
export type DatasetReferenceData = { datasetId: string; revision: string };
export type DiagnosticRecord = {
  code:
    | "unsupported-schema"
    | "invalid-prepared"
    | "invalid-shape"
    | "duplicate-id"
    | "duplicate-pair"
    | "unresolved-reference"
    | "role-mismatch"
    | "invalid-interval"
    | "out-of-bounds"
    | "invalid-membership"
    | "invalid-score"
    | "invalid-mapping"
    | "insufficient-size"
    | "resource-limit";
  severity: "error" | "warning";
  path: Array<string | number>;
  record?: { collection: string; index: number; id?: string };
  message: string;
};
export type OperationFailure = { ok: false; diagnostics: Array<DiagnosticRecord> };
export type ValidationSuccess = {
  ok: true;
  value: SyntenyDataset;
  diagnostics: Array<DiagnosticRecord>;
};
export type ValidationResult = ValidationSuccess | OperationFailure;
export type SequenceSummary = {
  sequence: SequenceRef;
  label?: string;
  length: number | null;
  observedExtent: { start: number; end: number } | null;
  dataExtent: { start: number; end: number } | null;
  displayDomain: { start: number; end: number } | null;
  extentBasis: "full-length" | "data-extent" | "unavailable";
  featureCount: number;
};
export type DatasetSummary = {
  datasetId: string;
  revision: string;
  counts: {
    features: number;
    pairs: number;
    observations: number;
    blocks: number;
    memberships: number;
  };
  orientationCounts: { forward: number; reverse: number; unknown: number };
  coverageCounts: { complete: number; partial: number; unavailable: number };
  query: Array<SequenceSummary>;
  subject: Array<SequenceSummary>;
};
export type RegionMode = "contained" | "overlap";
export type RegionRequest = {
  query: Region;
  subject: Region;
  queryMode?: RegionMode;
  subjectMode?: RegionMode;
};
export type RegionSelection = {
  datasetId: string;
  revision: string;
  queryMode: RegionMode;
  subjectMode: RegionMode;
  queryFeatures: Array<AnnotationFeature>;
  subjectFeatures: Array<AnnotationFeature>;
  pairs: Array<AnchorPair>;
  observations: Array<AnchorObservation>;
};
export type BlockId = string;
export type EndpointRelation = "contained" | "overlapping" | "outside";
export type BlockSelection = {
  datasetId: string;
  revision: string;
  block: SyntenyBlock;
  membershipCoverage: "complete" | "partial" | "unavailable";
  memberships: Array<Membership>;
  pairs: Array<AnchorPair>;
  observations: Array<AnchorObservation>;
  queryFeatures: Array<AnnotationFeature>;
  subjectFeatures: Array<AnnotationFeature>;
  relations: Array<{ pairId: string; query: EndpointRelation; subject: EndpointRelation }>;
};
export type OneBestHitDirection = "higher-is-better" | "lower-is-better";
export type OneBestHitMissingScore = "rank-last" | "exclude";
export type OneBestHitTies = "canonical-first" | "keep-all-ties";
export type OneBestHitRequest = {
  scoreDefinitionId: string;
  pairIds?: Array<string>;
  sourceId?: string;
  direction?: OneBestHitDirection;
  missingScore?: OneBestHitMissingScore;
  ties?: OneBestHitTies;
};
export type OneBestHitCounts = {
  inputPairs: number;
  retainedPairs: number;
  droppedPairs: number;
  queryFeatures: number;
  tiedQueries: number;
  unscoredPairs: number;
  excludedUnscoredPairs: number;
};
export type OneBestHitReduction = {
  datasetId: string;
  revision: string;
  scoreDefinitionId: string;
  sourceId: string | null;
  direction: OneBestHitDirection;
  missingScore: OneBestHitMissingScore;
  ties: OneBestHitTies;
  retainedPairIds: Array<string>;
  droppedPairIds: Array<string>;
  counts: OneBestHitCounts;
};
export type LayoutOptions = {
  width: number;
  height: number;
  horizontalPadding?: number;
  verticalPadding?: number;
  topPadding?: number;
  bottomPadding?: number;
  gap?: number;
  trackHeight?: number;
  opacity?: number;
  hitTolerance?: number;
  visibleBlockIds?: Array<string> | null;
};
export type GeometrySide = "query" | "subject";
export type GeometryBounds = { x: number; y: number; width: number; height: number };
export type GeometryPathCommand =
  | { type: "M"; x: number; y: number }
  | { type: "L"; x: number; y: number }
  | { type: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: "Z" };
export type GeometryTrack = {
  side: GeometrySide;
  sequence: SequenceRef;
  domain: { start: number; end: number };
  extentBasis: "full-length" | "data-extent";
  x: number;
  y: number;
  width: number;
  height: number;
  subpixel: boolean;
};
export type RibbonDisplayTreatment = "none" | "subpixel-outline";
export type GeometryRibbon = {
  blockId: string;
  order: number;
  orientation: "forward" | "reverse" | "unknown";
  dashed: boolean;
  orientationLabel: "orientation unknown" | null;
  commands: Array<GeometryPathCommand>;
  bounds: GeometryBounds;
  fillRule: "nonzero";
  opacity: number;
  subpixel: boolean;
  displayTreatment: RibbonDisplayTreatment;
};
export type ParallelGeometry =
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      width: number;
      height: number;
      curvature: 0.45;
      opacity: number;
      hitTolerance: number;
      scale: number;
      effectiveGap: number;
      tracks: Array<GeometryTrack>;
      ribbons: Array<GeometryRibbon>;
      unavailable: { query: Array<SequenceRef>; subject: Array<SequenceRef> };
      status: "ready";
      reason: null;
      emptyLabel: "No blocks" | "No available extents" | null;
    }
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      width: number;
      height: number;
      curvature: 0.45;
      opacity: number;
      hitTolerance: number;
      scale: number;
      effectiveGap: number;
      tracks: Array<GeometryTrack>;
      ribbons: Array<GeometryRibbon>;
      unavailable: { query: Array<SequenceRef>; subject: Array<SequenceRef> };
      status: "suspended";
      reason: "insufficient-size";
      emptyLabel: null;
    };
export type CircularArcAllocation = "shared-scale" | "half-circle";
export type CircularLayoutOptions = {
  width: number;
  height: number;
  padding?: number;
  ringThickness?: number;
  gapAngle?: number;
  roleGapAngle?: number;
  startAngle?: number;
  arcAllocation?: CircularArcAllocation;
  tickTargetCount?: number;
  opacity?: number;
  hitTolerance?: number;
  visibleBlockIds?: Array<string> | null;
  querySequenceIds?: Array<string> | null;
  subjectSequenceIds?: Array<string> | null;
};
export type CircularPoint = { x: number; y: number };
export type CircularPathCommand =
  | { type: "M"; x: number; y: number }
  | { type: "L"; x: number; y: number }
  | { type: "Q"; x1: number; y1: number; x: number; y: number }
  | {
      type: "A";
      rx: number;
      ry: number;
      xAxisRotation: number;
      largeArc: boolean;
      sweep: boolean;
      x: number;
      y: number;
    }
  | { type: "Z" };
export type CircularTick = {
  position: number;
  label: string;
  angle: number;
  innerPoint: CircularPoint;
  outerPoint: CircularPoint;
  labelPoint: CircularPoint;
  rotationDeg: number;
  textAnchor: "start" | "end";
};
export type CircularLabelAnchor = {
  angle: number;
  radius: number;
  x: number;
  y: number;
  rotationDeg: number;
  flipped: boolean;
  textAnchor: "middle";
};
export type CircularArc = {
  side: GeometrySide;
  sequence: SequenceRef;
  label: string | null;
  domain: { start: number; end: number };
  extentBasis: "full-length" | "data-extent";
  startAngle: number;
  endAngle: number;
  padAngle: number;
  innerRadius: number;
  outerRadius: number;
  radiansPerBp: number;
  subpixel: boolean;
  labelAnchor: CircularLabelAnchor;
  ticks: Array<CircularTick>;
};
export type CircularChordEndpoint = {
  sequence: SequenceRef;
  startAngle: number;
  endAngle: number;
  anticlockwise: boolean;
};
export type CircularChordLobe = { commands: Array<CircularPathCommand>; bounds: GeometryBounds };
export type CircularChord = {
  blockId: string;
  order: number;
  orientation: "forward" | "reverse" | "unknown";
  dashed: boolean;
  orientationLabel: "orientation unknown" | null;
  source: CircularChordEndpoint;
  target: CircularChordEndpoint;
  radius: number;
  twisted: boolean;
  crossingPoint: CircularPoint | null;
  commands: Array<CircularPathCommand>;
  lobes: Array<CircularChordLobe>;
  bounds: GeometryBounds;
  fillRule: "nonzero";
  opacity: number;
  subpixel: boolean;
  displayTreatment: RibbonDisplayTreatment;
};
export type CircularGeometry =
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      width: number;
      height: number;
      center: CircularPoint;
      innerRadius: number;
      outerRadius: number;
      chordRadius: number;
      arcAllocation: CircularArcAllocation;
      startAngle: number;
      effectiveGapAngle: number;
      effectiveRoleGapAngle: number;
      queryRadiansPerBp: number;
      subjectRadiansPerBp: number;
      opacity: number;
      hitTolerance: number;
      arcs: Array<CircularArc>;
      chords: Array<CircularChord>;
      unavailable: { query: Array<SequenceRef>; subject: Array<SequenceRef> };
      status: "ready";
      reason: null;
      emptyLabel: "No blocks" | "No available extents" | null;
    }
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      width: number;
      height: number;
      center: CircularPoint;
      innerRadius: number;
      outerRadius: number;
      chordRadius: number;
      arcAllocation: CircularArcAllocation;
      startAngle: number;
      effectiveGapAngle: number;
      effectiveRoleGapAngle: number;
      queryRadiansPerBp: number;
      subjectRadiansPerBp: number;
      opacity: number;
      hitTolerance: number;
      arcs: Array<CircularArc>;
      chords: Array<CircularChord>;
      unavailable: { query: Array<SequenceRef>; subject: Array<SequenceRef> };
      status: "suspended";
      reason: "insufficient-size";
      emptyLabel: null;
    };
export type DensityMetric = "feature-count" | "anchor-count";
export type DensityDisplayMode = "heatmap" | "bars";
export type DensityBinningMode = "auto" | "fixed-count" | "fixed-size";
export type DensityBinningOptions = { mode: DensityBinningMode; count?: number; size?: number };
export type DensityLayoutOptions = {
  width: number;
  height: number;
  side?: "query" | "subject";
  sequence?: SequenceRef;
  region?: Region;
  regionMode?: "contained" | "overlap";
  pairedRegion?: Region | null;
  pairedRegionMode?: "contained" | "overlap";
  pairIds?: Array<string> | null;
  metric?: DensityMetric;
  displayMode?: DensityDisplayMode;
  binning?: DensityBinningOptions;
  padding?: number;
  horizontalPadding?: number;
  topPadding?: number;
  bottomPadding?: number;
  axisHeight?: number;
  tickTargetCount?: number;
  barGap?: number;
};
export type DensityExtentBasis = "explicit-region" | "full-length" | "data-extent" | "unavailable";
export type DensityBin = {
  index: number;
  start: number;
  end: number;
  count: number;
  normalized: number;
  x: number;
  width: number;
  heatmapRect: { x: number; y: number; width: number; height: number };
  barRect: { x: number; y: number; width: number; height: number };
};
export type DensityTick = { position: number; x: number; label: string };
export type DensityGeometry =
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      width: number;
      height: number;
      side: "query" | "subject";
      sequence: SequenceRef | null;
      sequenceLabel: string | null;
      domain: { start: number; end: number } | null;
      extentBasis: DensityExtentBasis;
      metric: DensityMetric;
      displayMode: DensityDisplayMode;
      binningMode: DensityBinningMode;
      binSizeBp: number;
      plotArea: { x: number; y: number; width: number; height: number };
      axisY: number;
      pxPerBp: number;
      totalCount: number;
      maxCount: number;
      featureCountInDomain: number;
      bins: Array<DensityBin>;
      ticks: Array<DensityTick>;
      status: "ready";
      reason: null;
      emptyLabel: "No available extents" | null;
    }
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      width: number;
      height: number;
      side: "query" | "subject";
      sequence: SequenceRef | null;
      sequenceLabel: string | null;
      domain: { start: number; end: number } | null;
      extentBasis: DensityExtentBasis;
      metric: DensityMetric;
      displayMode: DensityDisplayMode;
      binningMode: DensityBinningMode;
      binSizeBp: number;
      plotArea: { x: number; y: number; width: number; height: number };
      axisY: number;
      pxPerBp: number;
      totalCount: number;
      maxCount: number;
      featureCountInDomain: number;
      bins: Array<DensityBin>;
      ticks: Array<DensityTick>;
      status: "suspended";
      reason: "insufficient-size";
      emptyLabel: null;
    };
export type MicroScaleMode = "independent" | "shared";
export type MicroGlyphKind = "arrow" | "rect";
export type MicroLayoutOptions = {
  width: number;
  height: number;
  queryRegion: Region;
  subjectRegion?: Region | null;
  regionMode?: RegionMode;
  pairIds?: Array<string> | null;
  oneBestHit?: OneBestHitRequest | null;
  scaleMode?: MicroScaleMode;
  domainPaddingFraction?: number;
  glyph?: MicroGlyphKind;
  minArrowWidth?: number;
  horizontalPadding?: number;
  topPadding?: number;
  bottomPadding?: number;
  trackHeight?: number;
  tickTargetCount?: number;
  opacity?: number;
  hitTolerance?: number;
  curvature?: number;
};
export type MicroPoint = { x: number; y: number };
export type MicroTick = {
  position: number;
  label: string;
  x: number;
  y1: number;
  y2: number;
  labelY: number;
};
export type MicroTrack = {
  side: GeometrySide;
  sequence: SequenceRef;
  label: string | null;
  region: Region;
  domainStart: number;
  domainEnd: number;
  scale: number;
  x: number;
  y: number;
  width: number;
  height: number;
  axisY: number;
  ticks: Array<MicroTick>;
};
export type MicroFeatureGlyph = {
  side: GeometrySide;
  annotationSetId: string;
  featureId: string;
  sequence: SequenceRef;
  start: number;
  end: number;
  strand: "forward" | "reverse" | "unknown";
  kind: string;
  label: string | null;
  glyphKind: MicroGlyphKind;
  fallbackToRect: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  points: Array<MicroPoint>;
  bounds: GeometryBounds;
  subpixel: boolean;
};
export type MicroRibbonLobe = { points: Array<MicroPoint>; bounds: GeometryBounds };
export type MicroRibbon = {
  pairId: string;
  order: number;
  queryFeature: FeatureRef;
  subjectFeature: FeatureRef;
  queryStrand: "forward" | "reverse" | "unknown";
  subjectStrand: "forward" | "reverse" | "unknown";
  orientation: "forward" | "reverse" | "unknown";
  twisted: boolean;
  dashed: boolean;
  crossingPoint: MicroPoint | null;
  commands: Array<GeometryPathCommand>;
  lobes: Array<MicroRibbonLobe>;
  bounds: GeometryBounds;
  fillRule: "nonzero";
  opacity: number;
  subpixel: boolean;
  displayTreatment: RibbonDisplayTreatment;
};
export type MicroGeometry =
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      width: number;
      height: number;
      scaleMode: MicroScaleMode;
      glyph: MicroGlyphKind;
      regionMode: RegionMode;
      domainPaddingFraction: number;
      curvature: number;
      opacity: number;
      hitTolerance: number;
      queryRegion: Region;
      subjectRegion: Region | null;
      subjectRegionDerived: boolean;
      matchedSubjectSequences: Array<SequenceRef>;
      oneBestHitApplied: boolean;
      oneBestHitCounts: OneBestHitCounts | null;
      queryTrack: MicroTrack | null;
      subjectTrack: MicroTrack | null;
      queryFeatures: Array<MicroFeatureGlyph>;
      subjectFeatures: Array<MicroFeatureGlyph>;
      ribbons: Array<MicroRibbon>;
      status: "ready";
      reason: null;
      emptyLabel: "No features" | "No anchor pairs" | null;
    }
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      width: number;
      height: number;
      scaleMode: MicroScaleMode;
      glyph: MicroGlyphKind;
      regionMode: RegionMode;
      domainPaddingFraction: number;
      curvature: number;
      opacity: number;
      hitTolerance: number;
      queryRegion: Region;
      subjectRegion: Region | null;
      subjectRegionDerived: boolean;
      matchedSubjectSequences: Array<SequenceRef>;
      oneBestHitApplied: boolean;
      oneBestHitCounts: OneBestHitCounts | null;
      queryTrack: MicroTrack | null;
      subjectTrack: MicroTrack | null;
      queryFeatures: Array<MicroFeatureGlyph>;
      subjectFeatures: Array<MicroFeatureGlyph>;
      ribbons: Array<MicroRibbon>;
      status: "suspended";
      reason: "insufficient-size";
      emptyLabel: null;
    };
export type DotplotColorBy = "uniform" | "orientation" | "score";
export type DotplotDomain = { start: number; end: number };
export type DotplotScoreRange = { min: number; max: number };
export type DotplotOneBestHitOptions = {
  scoreDefinitionId: string;
  sourceId?: string;
  direction?: "higher-is-better" | "lower-is-better";
  missingScore?: "rank-last" | "exclude";
  ties?: "canonical-first" | "keep-all-ties";
};
export type DotplotLayoutOptions = {
  width: number;
  height: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  pointRadius?: number;
  opacity?: number;
  xDomain?: DotplotDomain | null;
  yDomain?: DotplotDomain | null;
  querySequenceIds?: Array<string> | null;
  subjectSequenceIds?: Array<string> | null;
  sourceId?: string | null;
  tag?: string | null;
  blockIds?: Array<string> | null;
  inBlockOnly?: boolean;
  oneBestHit?: DotplotOneBestHitOptions | null;
  colorBy?: DotplotColorBy;
  scoreDefinitionId?: string | null;
  scoreRange?: DotplotScoreRange | null;
};
export type DotplotAxisSequence = {
  side: "query" | "subject";
  sequence: SequenceRef;
  label: string | null;
  domain: { start: number; end: number };
  extentBasis: "full-length" | "data-extent";
  accumulatedStart: number;
  accumulatedEnd: number;
  visible: boolean;
  clippedStartBp: number;
  clippedEndBp: number;
  startPx: number;
  endPx: number;
  clippedStartPx: number;
  clippedEndPx: number;
  labelPositionPx: number;
  labelVisible: boolean;
};
export type DotplotGridline = {
  axis: "x" | "y";
  accumulatedPosition: number;
  pixelPosition: number;
  dashed: true;
  beforeSequence: SequenceRef;
  afterSequence: SequenceRef;
};
export type DotplotPoint = {
  pairId: string;
  queryFeatureId: string;
  subjectFeatureId: string;
  querySequenceId: string;
  subjectSequenceId: string;
  queryMidpoint: number;
  subjectMidpoint: number;
  accumulatedX: number;
  accumulatedY: number;
  x: number;
  y: number;
  orientation: "forward" | "reverse" | "unknown";
  blockId: string | null;
  score: number | null;
  normalizedScore: number | null;
};
export type DotplotGeometry =
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      queryAnnotationSetId: string;
      subjectAnnotationSetId: string;
      width: number;
      height: number;
      plotBounds: { x: number; y: number; width: number; height: number };
      pointRadius: number;
      opacity: number;
      colorBy: DotplotColorBy;
      scoreDefinitionId: string | null;
      scoreDirection: "higher" | "lower" | "unspecified" | null;
      scoreRange: DotplotScoreRange | null;
      fullXDomain: DotplotDomain;
      fullYDomain: DotplotDomain;
      xDomain: DotplotDomain;
      yDomain: DotplotDomain;
      isZoomed: boolean;
      totalFilteredPoints: number;
      visiblePointCount: number;
      oneBestHitCounts: {
        inputPairs: number;
        retainedPairs: number;
        droppedPairs: number;
        queryFeatures: number;
        tiedQueries: number;
        unscoredPairs: number;
        excludedUnscoredPairs: number;
      } | null;
      querySequences: Array<DotplotAxisSequence>;
      subjectSequences: Array<DotplotAxisSequence>;
      gridlines: Array<DotplotGridline>;
      points: Array<DotplotPoint>;
      unavailable: { query: Array<SequenceRef>; subject: Array<SequenceRef> };
      status: "ready";
      reason: null;
      emptyLabel: "No anchor pairs" | "No visible pairs" | "No available extents" | null;
    }
  | {
      datasetId: string;
      revision: string;
      coordinateSystem: "zero-based-half-open";
      queryAnnotationSetId: string;
      subjectAnnotationSetId: string;
      width: number;
      height: number;
      plotBounds: { x: number; y: number; width: number; height: number };
      pointRadius: number;
      opacity: number;
      colorBy: DotplotColorBy;
      scoreDefinitionId: string | null;
      scoreDirection: "higher" | "lower" | "unspecified" | null;
      scoreRange: DotplotScoreRange | null;
      fullXDomain: DotplotDomain;
      fullYDomain: DotplotDomain;
      xDomain: DotplotDomain;
      yDomain: DotplotDomain;
      isZoomed: boolean;
      totalFilteredPoints: number;
      visiblePointCount: number;
      oneBestHitCounts: {
        inputPairs: number;
        retainedPairs: number;
        droppedPairs: number;
        queryFeatures: number;
        tiedQueries: number;
        unscoredPairs: number;
        excludedUnscoredPairs: number;
      } | null;
      querySequences: Array<DotplotAxisSequence>;
      subjectSequences: Array<DotplotAxisSequence>;
      gridlines: Array<DotplotGridline>;
      points: Array<DotplotPoint>;
      unavailable: { query: Array<SequenceRef>; subject: Array<SequenceRef> };
      status: "suspended";
      reason: "insufficient-size";
      emptyLabel: null;
    };
export const schemaVersion = "0.1.0";
export const shapes = {
  SyntenyDataset: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      schemaVersion: { type: "string", const: "0.1.0" },
      datasetId: { type: "string", minLength: 1 },
      revision: { type: "string", minLength: 1 },
      coordinateSystem: { type: "string", const: "zero-based-half-open" },
      comparison: {
        type: "object",
        properties: {
          query: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              annotationSetId: { type: "string", minLength: 1 },
              sequenceIds: { type: "array", items: { type: "string", minLength: 1 } },
            },
            required: ["assemblyId", "annotationSetId", "sequenceIds"],
            additionalProperties: false,
          },
          subject: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              annotationSetId: { type: "string", minLength: 1 },
              sequenceIds: { type: "array", items: { type: "string", minLength: 1 } },
            },
            required: ["assemblyId", "annotationSetId", "sequenceIds"],
            additionalProperties: false,
          },
        },
        required: ["query", "subject"],
        additionalProperties: false,
      },
      assemblies: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            label: { type: "string" },
            accession: { type: ["string", "null"] },
          },
          required: ["id", "accession"],
          additionalProperties: false,
        },
      },
      sequences: {
        type: "array",
        items: {
          type: "object",
          properties: {
            assemblyId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            label: { type: "string" },
            length: {
              anyOf: [{ type: "integer", minimum: 1, maximum: 9007199254740991 }, { type: "null" }],
            },
          },
          required: ["assemblyId", "id", "length"],
          additionalProperties: false,
        },
      },
      annotationSets: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            assemblyId: { type: "string", minLength: 1 },
            label: { type: "string" },
            version: { type: ["string", "null"] },
          },
          required: ["id", "assemblyId", "version"],
          additionalProperties: false,
        },
      },
      features: {
        type: "array",
        items: {
          type: "object",
          properties: {
            annotationSetId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            sequence: {
              type: "object",
              properties: {
                assemblyId: { type: "string", minLength: 1 },
                sequenceId: { type: "string", minLength: 1 },
              },
              required: ["assemblyId", "sequenceId"],
              additionalProperties: false,
            },
            start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            kind: { type: "string", minLength: 1 },
            strand: { type: "string", enum: ["forward", "reverse", "unknown"] },
            label: { type: "string" },
          },
          required: ["annotationSetId", "id", "sequence", "start", "end", "kind", "strand"],
          additionalProperties: false,
        },
      },
      anchorPairs: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            query: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
            subject: {
              type: "object",
              properties: {
                annotationSetId: { type: "string", minLength: 1 },
                featureId: { type: "string", minLength: 1 },
              },
              required: ["annotationSetId", "featureId"],
              additionalProperties: false,
            },
          },
          required: ["id", "query", "subject"],
          additionalProperties: false,
        },
      },
      observations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            pairId: { type: "string", minLength: 1 },
            sourceId: { type: "string", minLength: 1 },
            sourceGroup: {
              anyOf: [
                {
                  type: "object",
                  properties: {
                    sourceId: { type: "string", minLength: 1 },
                    groupId: { type: "string", minLength: 1 },
                  },
                  required: ["sourceId", "groupId"],
                  additionalProperties: false,
                },
                { type: "null" },
              ],
            },
            sourceRecord: { type: ["string", "null"] },
            tags: { type: "array", items: { type: "string" } },
            scores: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  raw: { type: "string" },
                  definitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
                  numericValue: { type: ["number", "null"] },
                },
                required: ["raw", "definitionId", "numericValue"],
                additionalProperties: false,
              },
            },
          },
          required: ["id", "pairId", "sourceId", "sourceGroup", "sourceRecord", "tags", "scores"],
          additionalProperties: false,
        },
      },
      blocks: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            query: {
              type: "object",
              properties: {
                sequence: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
                start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              },
              required: ["sequence", "start", "end"],
              additionalProperties: false,
            },
            subject: {
              type: "object",
              properties: {
                sequence: {
                  type: "object",
                  properties: {
                    assemblyId: { type: "string", minLength: 1 },
                    sequenceId: { type: "string", minLength: 1 },
                  },
                  required: ["assemblyId", "sequenceId"],
                  additionalProperties: false,
                },
                start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
                end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              },
              required: ["sequence", "start", "end"],
              additionalProperties: false,
            },
            orientation: { type: "string", enum: ["forward", "reverse", "unknown"] },
            membershipCoverage: { type: "string", enum: ["complete", "partial", "unavailable"] },
            sourceIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
            metrics: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  name: { type: "string", minLength: 1 },
                  value: { type: "number" },
                  description: { type: "string" },
                  sourceIds: { type: "array", items: { type: "string", minLength: 1 } },
                },
                required: ["name", "value", "description", "sourceIds"],
                additionalProperties: false,
              },
            },
          },
          required: [
            "id",
            "query",
            "subject",
            "orientation",
            "membershipCoverage",
            "sourceIds",
            "metrics",
          ],
          additionalProperties: false,
        },
      },
      memberships: {
        type: "array",
        items: {
          type: "object",
          properties: {
            blockId: { type: "string", minLength: 1 },
            pairId: { type: "string", minLength: 1 },
            observationIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
          },
          required: ["blockId", "pairId", "observationIds"],
          additionalProperties: false,
        },
      },
      sources: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            kind: { type: "string", enum: ["file", "manual", "synthetic"] },
            label: { type: "string" },
            uri: { type: ["string", "null"] },
            sha256: { anyOf: [{ type: "string", pattern: "^[0-9a-fA-F]{64}$" }, { type: "null" }] },
            producer: {
              type: "object",
              properties: {
                name: { type: ["string", "null"] },
                version: { type: ["string", "null"] },
              },
              required: ["name", "version"],
              additionalProperties: false,
            },
          },
          required: ["id", "kind", "label", "uri", "sha256", "producer"],
          additionalProperties: false,
        },
      },
      sourceGroups: {
        type: "array",
        items: {
          type: "object",
          properties: {
            sourceId: { type: "string", minLength: 1 },
            id: { type: "string", minLength: 1 },
            rawHeader: { type: ["string", "null"] },
            ordinal: {
              anyOf: [{ type: "integer", minimum: 1, maximum: 9007199254740991 }, { type: "null" }],
            },
          },
          required: ["sourceId", "id", "rawHeader", "ordinal"],
          additionalProperties: false,
        },
      },
      sourceMappings: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            sourceGroup: {
              type: "object",
              properties: {
                sourceId: { type: "string", minLength: 1 },
                groupId: { type: "string", minLength: 1 },
              },
              required: ["sourceId", "groupId"],
              additionalProperties: false,
            },
            blockIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
            basis: {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["shared-pairs", "explicit"] },
                observationIds: { type: "array", items: { type: "string", minLength: 1 } },
                description: { type: "string", minLength: 1 },
              },
              required: ["kind", "observationIds", "description"],
              additionalProperties: false,
            },
          },
          required: ["id", "sourceGroup", "blockIds", "basis"],
          additionalProperties: false,
        },
      },
      scoreDefinitions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            name: { type: "string", minLength: 1 },
            description: { type: "string" },
            units: { type: ["string", "null"] },
            direction: { type: "string", enum: ["higher", "lower", "unspecified"] },
          },
          required: ["id", "name", "description", "units", "direction"],
          additionalProperties: false,
        },
      },
      provenance: {
        type: "object",
        properties: {
          sourceIds: { minItems: 1, type: "array", items: { type: "string", minLength: 1 } },
          transformations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string", minLength: 1 },
                version: { type: ["string", "null"] },
                inputSourceIds: { type: "array", items: { type: "string", minLength: 1 } },
                options: {
                  type: "object",
                  propertyNames: { type: "string" },
                  additionalProperties: { $ref: "#/$defs/__schema0" },
                },
                description: { type: "string" },
              },
              required: ["name", "version", "inputSourceIds", "options", "description"],
              additionalProperties: false,
            },
          },
        },
        required: ["sourceIds", "transformations"],
        additionalProperties: false,
      },
    },
    required: [
      "schemaVersion",
      "datasetId",
      "revision",
      "coordinateSystem",
      "comparison",
      "assemblies",
      "sequences",
      "annotationSets",
      "features",
      "anchorPairs",
      "observations",
      "blocks",
      "memberships",
      "sources",
      "sourceGroups",
      "sourceMappings",
      "scoreDefinitions",
      "provenance",
    ],
    additionalProperties: false,
    $defs: {
      __schema0: {
        anyOf: [
          { type: "string" },
          { type: "number" },
          { type: "boolean" },
          { type: "null" },
          { type: "array", items: { $ref: "#/$defs/__schema0" } },
          {
            type: "object",
            propertyNames: { type: "string" },
            additionalProperties: { $ref: "#/$defs/__schema0" },
          },
        ],
      },
    },
  },
  FeatureRef: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      annotationSetId: { type: "string", minLength: 1 },
      featureId: { type: "string", minLength: 1 },
    },
    required: ["annotationSetId", "featureId"],
    additionalProperties: false,
  },
  RegionRequest: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      query: {
        type: "object",
        properties: {
          sequence: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              sequenceId: { type: "string", minLength: 1 },
            },
            required: ["assemblyId", "sequenceId"],
            additionalProperties: false,
          },
          start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["sequence", "start", "end"],
        additionalProperties: false,
      },
      subject: {
        type: "object",
        properties: {
          sequence: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              sequenceId: { type: "string", minLength: 1 },
            },
            required: ["assemblyId", "sequenceId"],
            additionalProperties: false,
          },
          start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["sequence", "start", "end"],
        additionalProperties: false,
      },
      queryMode: { type: "string", enum: ["contained", "overlap"] },
      subjectMode: { type: "string", enum: ["contained", "overlap"] },
    },
    required: ["query", "subject"],
    additionalProperties: false,
  },
  BlockId: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "string",
    minLength: 1,
  },
  OneBestHitRequest: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      scoreDefinitionId: { type: "string", minLength: 1 },
      pairIds: { type: "array", items: { type: "string", minLength: 1 } },
      sourceId: { type: "string", minLength: 1 },
      direction: { type: "string", enum: ["higher-is-better", "lower-is-better"] },
      missingScore: { type: "string", enum: ["rank-last", "exclude"] },
      ties: { type: "string", enum: ["canonical-first", "keep-all-ties"] },
    },
    required: ["scoreDefinitionId"],
    additionalProperties: false,
  },
  LayoutOptions: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      width: { type: "number", minimum: 0 },
      height: { type: "number", minimum: 0 },
      horizontalPadding: { type: "number", minimum: 0 },
      verticalPadding: { type: "number", minimum: 0 },
      topPadding: { type: "number", minimum: 0 },
      bottomPadding: { type: "number", minimum: 0 },
      gap: { type: "number", minimum: 0 },
      trackHeight: { type: "number", minimum: 0 },
      opacity: { type: "number", minimum: 0, maximum: 1 },
      hitTolerance: { type: "number", minimum: 0 },
      visibleBlockIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
    },
    required: ["width", "height"],
    additionalProperties: false,
  },
  CircularLayoutOptions: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      width: { type: "number", minimum: 0 },
      height: { type: "number", minimum: 0 },
      padding: { type: "number", minimum: 0 },
      ringThickness: { type: "number", minimum: 0 },
      gapAngle: { type: "number", minimum: 0 },
      roleGapAngle: { type: "number", minimum: 0 },
      startAngle: { type: "number" },
      arcAllocation: { type: "string", enum: ["shared-scale", "half-circle"] },
      tickTargetCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      opacity: { type: "number", minimum: 0, maximum: 1 },
      hitTolerance: { type: "number", minimum: 0 },
      visibleBlockIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
      querySequenceIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
      subjectSequenceIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
    },
    required: ["width", "height"],
    additionalProperties: false,
  },
  DensityLayoutOptions: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      width: { type: "number", minimum: 0 },
      height: { type: "number", minimum: 0 },
      side: { type: "string", enum: ["query", "subject"] },
      sequence: {
        type: "object",
        properties: {
          assemblyId: { type: "string", minLength: 1 },
          sequenceId: { type: "string", minLength: 1 },
        },
        required: ["assemblyId", "sequenceId"],
        additionalProperties: false,
      },
      region: {
        type: "object",
        properties: {
          sequence: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              sequenceId: { type: "string", minLength: 1 },
            },
            required: ["assemblyId", "sequenceId"],
            additionalProperties: false,
          },
          start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["sequence", "start", "end"],
        additionalProperties: false,
      },
      regionMode: { type: "string", enum: ["contained", "overlap"] },
      pairedRegion: {
        anyOf: [
          {
            type: "object",
            properties: {
              sequence: {
                type: "object",
                properties: {
                  assemblyId: { type: "string", minLength: 1 },
                  sequenceId: { type: "string", minLength: 1 },
                },
                required: ["assemblyId", "sequenceId"],
                additionalProperties: false,
              },
              start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            },
            required: ["sequence", "start", "end"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      pairedRegionMode: { type: "string", enum: ["contained", "overlap"] },
      pairIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
      metric: { type: "string", enum: ["feature-count", "anchor-count"] },
      displayMode: { type: "string", enum: ["heatmap", "bars"] },
      binning: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["auto", "fixed-count", "fixed-size"] },
          count: { type: "integer", minimum: 1, maximum: 9007199254740991 },
          size: { type: "integer", minimum: 1, maximum: 9007199254740991 },
        },
        required: ["mode"],
        additionalProperties: false,
      },
      padding: { type: "number", minimum: 0 },
      horizontalPadding: { type: "number", minimum: 0 },
      topPadding: { type: "number", minimum: 0 },
      bottomPadding: { type: "number", minimum: 0 },
      axisHeight: { type: "number", minimum: 0 },
      tickTargetCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      barGap: { type: "number", minimum: 0 },
    },
    required: ["width", "height"],
    additionalProperties: false,
  },
  MicroLayoutOptions: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      width: { type: "number", minimum: 0 },
      height: { type: "number", minimum: 0 },
      queryRegion: {
        type: "object",
        properties: {
          sequence: {
            type: "object",
            properties: {
              assemblyId: { type: "string", minLength: 1 },
              sequenceId: { type: "string", minLength: 1 },
            },
            required: ["assemblyId", "sequenceId"],
            additionalProperties: false,
          },
          start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
          end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
        },
        required: ["sequence", "start", "end"],
        additionalProperties: false,
      },
      subjectRegion: {
        anyOf: [
          {
            type: "object",
            properties: {
              sequence: {
                type: "object",
                properties: {
                  assemblyId: { type: "string", minLength: 1 },
                  sequenceId: { type: "string", minLength: 1 },
                },
                required: ["assemblyId", "sequenceId"],
                additionalProperties: false,
              },
              start: { type: "integer", minimum: 0, maximum: 9007199254740991 },
              end: { type: "integer", minimum: 0, maximum: 9007199254740991 },
            },
            required: ["sequence", "start", "end"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      regionMode: { type: "string", enum: ["contained", "overlap"] },
      pairIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
      oneBestHit: {
        anyOf: [
          {
            type: "object",
            properties: {
              scoreDefinitionId: { type: "string", minLength: 1 },
              pairIds: { type: "array", items: { type: "string", minLength: 1 } },
              sourceId: { type: "string", minLength: 1 },
              direction: { type: "string", enum: ["higher-is-better", "lower-is-better"] },
              missingScore: { type: "string", enum: ["rank-last", "exclude"] },
              ties: { type: "string", enum: ["canonical-first", "keep-all-ties"] },
            },
            required: ["scoreDefinitionId"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      scaleMode: { type: "string", enum: ["independent", "shared"] },
      domainPaddingFraction: { type: "number", minimum: 0, maximum: 1 },
      glyph: { type: "string", enum: ["arrow", "rect"] },
      minArrowWidth: { type: "number", minimum: 0 },
      horizontalPadding: { type: "number", minimum: 0 },
      topPadding: { type: "number", minimum: 0 },
      bottomPadding: { type: "number", minimum: 0 },
      trackHeight: { type: "number", minimum: 0 },
      tickTargetCount: { type: "integer", minimum: 0, maximum: 9007199254740991 },
      opacity: { type: "number", minimum: 0, maximum: 1 },
      hitTolerance: { type: "number", minimum: 0 },
      curvature: { type: "number", minimum: 0, maximum: 1 },
    },
    required: ["width", "height", "queryRegion"],
    additionalProperties: false,
  },
  DotplotLayoutOptions: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      width: { type: "number", minimum: 0 },
      height: { type: "number", minimum: 0 },
      paddingTop: { type: "number", minimum: 0 },
      paddingRight: { type: "number", minimum: 0 },
      paddingBottom: { type: "number", minimum: 0 },
      paddingLeft: { type: "number", minimum: 0 },
      pointRadius: { type: "number", minimum: 0 },
      opacity: { type: "number", minimum: 0, maximum: 1 },
      xDomain: {
        anyOf: [
          {
            type: "object",
            properties: {
              start: { type: "number", minimum: 0 },
              end: { type: "number", minimum: 0 },
            },
            required: ["start", "end"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      yDomain: {
        anyOf: [
          {
            type: "object",
            properties: {
              start: { type: "number", minimum: 0 },
              end: { type: "number", minimum: 0 },
            },
            required: ["start", "end"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      querySequenceIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
      subjectSequenceIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
      sourceId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
      tag: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
      blockIds: {
        anyOf: [{ type: "array", items: { type: "string", minLength: 1 } }, { type: "null" }],
      },
      inBlockOnly: { type: "boolean" },
      oneBestHit: {
        anyOf: [
          {
            type: "object",
            properties: {
              scoreDefinitionId: { type: "string", minLength: 1 },
              sourceId: { type: "string", minLength: 1 },
              direction: { type: "string", enum: ["higher-is-better", "lower-is-better"] },
              missingScore: { type: "string", enum: ["rank-last", "exclude"] },
              ties: { type: "string", enum: ["canonical-first", "keep-all-ties"] },
            },
            required: ["scoreDefinitionId"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
      colorBy: { type: "string", enum: ["uniform", "orientation", "score"] },
      scoreDefinitionId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
      scoreRange: {
        anyOf: [
          {
            type: "object",
            properties: { min: { type: "number" }, max: { type: "number" } },
            required: ["min", "max"],
            additionalProperties: false,
          },
          { type: "null" },
        ],
      },
    },
    required: ["width", "height"],
    additionalProperties: false,
  },
} as const;
