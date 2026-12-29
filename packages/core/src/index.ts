/** Host-neutral canonical data contract. */
export { schemaVersion } from "./generated.js";
export { validateDataset } from "./ingress.js";
export { prepareDataset } from "./prepare.js";
export type { PreparedDataset } from "./prepare.js";
export {
  listBlocks,
  lookupFeature,
  reduceOneBestHit,
  selectBlock,
  selectRegions,
  summarizeDataset,
} from "./operations.js";
export { layoutParallel } from "./layout.js";
export { layoutCircular } from "./circular-layout.js";
export { layoutMicro } from "./layout-micro.js";
export { layoutDotplot } from "./layout-dotplot.js";
export {
  densityBpToX,
  densityXToBp,
  interpolateDensityHexColor,
  layoutDensity,
  pickDensityBin,
} from "./layout-density.js";
export {
  circularChordWindingNumber,
  decomposeCircularChord,
  distanceToCircularChordBoundary,
  hitTestCircularChord,
  pickCircularChord,
  pointOnCircle,
} from "./circular-geometry.js";
export type { CircularChordDecomposition, CircularMeshLobe } from "./circular-geometry.js";
export {
  escapeXml,
  formatSvgNumber,
  serializeCircularSvg,
  serializeParallelSvg,
  svgDocument,
  svgElement,
  svgLayer,
  svgText,
} from "./svg.js";
export type {
  CircularSvgOptions,
  MacroSvgColors,
  ParallelSvgOptions,
  SvgAttributes,
  SvgAttributeValue,
  SvgDocumentOptions,
  SvgExportArtifact,
  SvgFontOptions,
  SvgSerializeBaseOptions,
} from "./svg.js";
export { DEFAULT_DENSITY_SVG_COLORS, serializeDensitySvg } from "./svg-density.js";
export type { DensitySvgBrushWindow, DensitySvgColors, DensitySvgOptions } from "./svg-density.js";
export { DEFAULT_MICRO_SVG_COLORS, serializeMicroSvg } from "./svg-micro.js";
export type { MicroSvgColors, MicroSvgOptions, MicroSvgZoomTransform } from "./svg-micro.js";
export { DEFAULT_DOTPLOT_MAX_VECTOR_POINTS, serializeDotplotSvg } from "./svg-dotplot.js";
export type {
  DotplotLabelRotation,
  DotplotSvgColors,
  DotplotSvgExportArtifact,
  DotplotSvgOptions,
  DotplotSvgOverflowPolicy,
} from "./svg-dotplot.js";
export type * from "./types.js";
