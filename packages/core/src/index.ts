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
export type * from "./types.js";
