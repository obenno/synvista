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
export {
  circularChordWindingNumber,
  decomposeCircularChord,
  distanceToCircularChordBoundary,
  hitTestCircularChord,
  pickCircularChord,
  pointOnCircle,
} from "./circular-geometry.js";
export type { CircularChordDecomposition, CircularMeshLobe } from "./circular-geometry.js";
export type * from "./types.js";
