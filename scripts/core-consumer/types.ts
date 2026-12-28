import {
  DEFAULT_DENSITY_SVG_COLORS,
  DEFAULT_DOTPLOT_MAX_VECTOR_POINTS,
  DEFAULT_MICRO_SVG_COLORS,
  circularChordWindingNumber,
  decomposeCircularChord,
  densityBpToX,
  densityXToBp,
  distanceToCircularChordBoundary,
  escapeXml,
  formatSvgNumber,
  hitTestCircularChord,
  interpolateDensityHexColor,
  layoutCircular,
  layoutDensity,
  layoutDotplot,
  layoutMicro,
  layoutParallel,
  listBlocks,
  lookupFeature,
  pickCircularChord,
  pickDensityBin,
  pointOnCircle,
  prepareDataset,
  reduceOneBestHit,
  selectBlock,
  selectRegions,
  serializeCircularSvg,
  serializeDensitySvg,
  serializeDotplotSvg,
  serializeMicroSvg,
  serializeParallelSvg,
  summarizeDataset,
  svgDocument,
  svgElement,
  svgLayer,
  svgText,
  validateDataset,
  type BlockSelection,
  type CircularChordDecomposition,
  type CircularGeometry,
  type CircularLayoutOptions,
  type CircularMeshLobe,
  type DatasetReference,
  type DatasetSummary,
  type DensityGeometry,
  type DensityLayoutOptions,
  type Diagnostic,
  type DotplotGeometry,
  type DotplotLayoutOptions,
  type DotplotSvgExportArtifact,
  type FeatureRef,
  type LayoutOptions,
  type MicroGeometry,
  type MicroLayoutOptions,
  type OneBestHitCounts,
  type OneBestHitReduction,
  type OneBestHitRequest,
  type OperationFailure,
  type ParallelGeometry,
  type PreparedDataset,
  type ReadonlyBlock,
  type ReadonlyDataset,
  type ReadonlyFeature,
  type RegionRequest,
  type RegionSelection,
  type SvgExportArtifact,
  type SyntenyDataset,
  type ValidationResult,
  type ValidationSuccess,
} from "@axonflux/synvista-core";
// @ts-expect-error implementation modules are not exported
import { buildPreparedIndex } from "@axonflux/synvista-core/dist/prepared-index.js";

export function consumer(
  input: SyntenyDataset,
  ref: FeatureRef,
  blockId: string,
  request: RegionRequest,
) {
  const omittedLabel: SyntenyDataset["assemblies"][number] = { id: "asm", accession: null };
  const defaultModes: RegionRequest = { query: request.query, subject: request.subject };
  const defaultLayout: LayoutOptions = { width: 400, height: 300 };
  const defaultReduction: OneBestHitRequest = { scoreDefinitionId: "score" };
  const defaultCircular: CircularLayoutOptions = { width: 500, height: 500 };
  const defaultDensity: DensityLayoutOptions = { width: 500, height: 120 };
  const defaultMicro: MicroLayoutOptions = { width: 500, height: 300, queryRegion: request.query };
  const defaultDotplot: DotplotLayoutOptions = { width: 500, height: 500 };
  // @ts-expect-error an absent label is omitted, not present with undefined
  const undefinedLabel: SyntenyDataset["assemblies"][number] = {
    ...omittedLabel,
    label: undefined,
  };
  // @ts-expect-error an absent mode is omitted, not present with undefined
  const undefinedMode: RegionRequest = { ...defaultModes, queryMode: undefined };
  // @ts-expect-error an absent layout option is omitted, not present with undefined
  const undefinedGap: LayoutOptions = { ...defaultLayout, gap: undefined };
  // @ts-expect-error an absent reduction option is omitted, not present with undefined
  const undefinedSource: OneBestHitRequest = { ...defaultReduction, sourceId: undefined };
  // @ts-expect-error an absent circular option is omitted, not present with undefined
  const undefinedArc: CircularLayoutOptions = { ...defaultCircular, arcAllocation: undefined };
  // @ts-expect-error an absent dotplot option is omitted, not present with undefined
  const undefinedColorBy: DotplotLayoutOptions = { ...defaultDotplot, colorBy: undefined };
  const checked: ValidationResult = validateDataset(input);
  const diagnostics: readonly Diagnostic[] = checked.diagnostics;
  // @ts-expect-error the public result has immutable diagnostics
  checked.diagnostics.length = 0;
  if (checked.ok) {
    const success: ValidationSuccess = checked;
    const snapshot: ReadonlyDataset = success.value;
    // @ts-expect-error a successful validation exposes the readonly snapshot
    success.value.features.pop();
    const prepared = prepareDataset(snapshot);
    // @ts-expect-error detached nested arrays are readonly
    snapshot.comparison.query.sequenceIds.push("different");
    // @ts-expect-error coordinates in owned rows are readonly
    snapshot.features[0]!.start = 1;
    // @ts-expect-error recursive options are readonly
    snapshot.provenance.transformations[0]!.options.changed = true;
    if (prepared.ok) {
      const handle: PreparedDataset = prepared.value;
      const revision: DatasetReference = handle;
      // @ts-expect-error metadata alone cannot satisfy the opaque handle
      const forged: PreparedDataset = { datasetId: "d", revision: "r", fingerprint: "d" };
      // @ts-expect-error prepared handles do not expose private indexes
      handle.indexes;
      // @ts-expect-error fingerprint cannot be reassigned
      handle.fingerprint = "changed";

      const summary: DatasetSummary = summarizeDataset(handle);
      const seqLabel: string | undefined = summary.query[0]!.label;
      // @ts-expect-error the summary is direct, not a Result
      summary.ok;
      // @ts-expect-error domains in the generated summary are readonly
      summary.query[0]!.displayDomain!.end = 1;
      const blocks: readonly ReadonlyBlock[] = listBlocks(handle);
      // @ts-expect-error listed blocks are readonly
      blocks.push(blocks[0]!);
      // @ts-expect-error listed block fields are readonly
      blocks[0]!.id = "changed";
      const feature = lookupFeature(handle, ref);
      const block = selectBlock(handle, blockId);
      const regions = selectRegions(handle, request);
      const layout = layoutParallel(handle, defaultLayout);
      const reduction = reduceOneBestHit(handle, defaultReduction);
      const circular = layoutCircular(handle, defaultCircular);
      const density = layoutDensity(handle, defaultDensity);
      const micro = layoutMicro(handle, defaultMicro);
      const dotplot = layoutDotplot(handle, defaultDotplot);

      if (
        feature.ok &&
        block.ok &&
        regions.ok &&
        layout.ok &&
        reduction.ok &&
        circular.ok &&
        density.ok &&
        micro.ok &&
        dotplot.ok
      ) {
        const found: ReadonlyFeature = feature.value;
        const selectedBlock: BlockSelection = block.value;
        const selectedRegions: RegionSelection = regions.value;
        const geometry: ParallelGeometry = layout.value;
        const reduced: OneBestHitReduction = reduction.value;
        const counts: OneBestHitCounts = reduced.counts;
        const circularGeom: CircularGeometry = circular.value;
        const densityGeom: DensityGeometry = density.value;
        const microGeom: MicroGeometry = micro.value;
        const dotplotGeom: DotplotGeometry = dotplot.value;

        // @ts-expect-error attached evidence keeps the readonly boundary
        selectedBlock.memberships[0]!.observationIds.push("other");
        // @ts-expect-error selected features are readonly
        selectedRegions.queryFeatures[0]!.sequence.sequenceId = "changed";
        // @ts-expect-error computed geometry tracks and commands are readonly
        geometry.tracks[0]!.x = 0;
        // @ts-expect-error computed ribbon path commands are readonly
        geometry.ribbons[0]!.commands.push({ type: "Z" });
        // @ts-expect-error reduction results and counts are readonly
        reduced.retainedPairIds.push("other");
        // @ts-expect-error reduction counts are readonly
        counts.inputPairs = 0;

        // Exercise SVG serializers, geometry helpers, and SVG primitive exports
        const pSvg = serializeParallelSvg(geometry);
        const cSvg = serializeCircularSvg(circularGeom);
        const dSvg = serializeDensitySvg(densityGeom, { colors: DEFAULT_DENSITY_SVG_COLORS });
        const mSvg = serializeMicroSvg(microGeom, { colors: DEFAULT_MICRO_SVG_COLORS });
        const dpSvg = serializeDotplotSvg(dotplotGeom, {
          maxVectorPoints: DEFAULT_DOTPLOT_MAX_VECTOR_POINTS,
          overflowPolicy: "truncate",
        });

        const svgArtifacts: readonly (SvgExportArtifact | DotplotSvgExportArtifact | null)[] = [
          pSvg.ok ? pSvg.value : null,
          cSvg.ok ? cSvg.value : null,
          dSvg.ok ? dSvg.value : null,
          mSvg.ok ? mSvg.value : null,
          dpSvg.ok ? dpSvg.value : null,
        ];

        const helperSample = {
          escaped: escapeXml("<tag>"),
          num: formatSvgNumber(1.2345),
          doc: svgDocument({
            width: 100,
            height: 100,
            layers: [
              svgLayer("root", [svgElement("rect", { width: 10, height: 10 }), svgText("x", {})]),
            ],
          }),
          pt: pointOnCircle({ x: 50, y: 50 }, 20, 0),
          hex: interpolateDensityHexColor("#ffffff", "#000000", 0.5),
          bpX: densityGeom.status === "ready" ? densityBpToX(densityGeom, 0) : 0,
          xBp: densityGeom.status === "ready" ? densityXToBp(densityGeom, 0) : 0,
          bin: densityGeom.status === "ready" ? pickDensityBin(densityGeom, 0, 0) : null,
          pickedChord:
            circularGeom.status === "ready" ? pickCircularChord(circularGeom, 0, 0, 2) : null,
        };

        let decomp: CircularChordDecomposition | null = null;
        let lobe: CircularMeshLobe | null = null;
        if (circularGeom.status === "ready" && circularGeom.chords[0]) {
          const chord = circularGeom.chords[0];
          decomp = decomposeCircularChord(chord, circularGeom.center);
          lobe = decomp.lobes[0] ?? null;
          circularChordWindingNumber(0, 0, chord, circularGeom.center);
          distanceToCircularChordBoundary(0, 0, chord, circularGeom.center);
          hitTestCircularChord(0, 0, chord, circularGeom.center, 2);
        }

        return {
          revision,
          diagnostics,
          found,
          selectedBlock,
          selectedRegions,
          geometry,
          reduced,
          summary,
          seqLabel,
          blocks,
          svgArtifacts,
          helperSample,
          decomp,
          lobe,
        };
      }
      return {
        revision,
        diagnostics,
        forged,
        summary,
        undefinedGap,
        undefinedSource,
        undefinedArc,
        undefinedColorBy,
      };
    }
  } else {
    const failure: OperationFailure = checked;
    // @ts-expect-error structured failures do not return a value
    failure.value;
  }
  // @ts-expect-error no DOM ambient type graph
  document;
  // @ts-expect-error no Node ambient type graph
  process;
  // @ts-expect-error no host encoder ambient type graph
  TextEncoder;
  return { diagnostics };
}
