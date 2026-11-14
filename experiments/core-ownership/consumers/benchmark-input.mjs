// Campaign admission policy, not a restriction on the production biological schema.
export const featureCap = 200_000;
export const requiredSizes = Object.freeze([10_000, 100_000, 200_000]);
export const fixedSeeds = Object.freeze([11, 23, 37, 51, 71]);
export function assertSeed(seed) {
  if (!fixedSeeds.includes(seed)) throw new RangeError("Use a fixed seed: 11, 23, 37, 51, 71");
  return seed;
}
export function planCapacity(features, profile, seed = 11) {
  const plan = planDataset(features, profile);
  assertSeed(seed);
  if (!requiredSizes.includes(features)) throw new RangeError("Use a required 10k/100k/200k scale");
  return { ...plan, features, profile, seed };
}
export function assertFeatureCount(features) {
  if (!Number.isSafeInteger(features) || features < 0 || features > featureCap)
    throw new RangeError(`Dataset/revision requires 0..${featureCap} total canonical features`);
  return features;
}
export function planDataset(features, profile) {
  assertFeatureCount(features);
  if (features < 200 || features % 100 || !["balanced", "evidence-heavy"].includes(profile))
    throw new RangeError("Use a multiple of 100 features >=200 and a named profile");
  const heavy = profile === "evidence-heavy";
  return Object.freeze({
    featureCap,
    counts: Object.freeze({
      features,
      anchorPairs: features * (heavy ? 1.5 : 0.5),
      observations: features * (heavy ? 6 : 1),
      blocks: features * (heavy ? 0.02 : 0.01),
      memberships: features * (heavy ? 2 : 0.6),
    }),
  });
}
export function admitDataset(input) {
  if (input === null || typeof input !== "object") return;
  const features = Object.getOwnPropertyDescriptor(input, "features")?.value;
  if (!Array.isArray(features)) return; // Canonical validator reports invalid shapes without getters.
  // Counts all stored annotation sets once, including shared self-comparison stores.
  assertFeatureCount(features.length);
}

export const artifactByteCap = 1_073_741_824;
export const tableNames = Object.freeze([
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
  "citations",
]);
const scalars = new Set([
  "schemaVersion",
  "datasetId",
  "revision",
  "coordinateSystem",
  "comparison",
  "provenance",
]);
export function admitArtifacts(artifacts) {
  if (!Array.isArray(artifacts) || artifacts.length !== tableNames.length)
    throw new Error("Incomplete persisted table manifest");
  const names = new Set();
  let bytes = 0;
  for (const item of artifacts) {
    if (!item || !tableNames.includes(item.name) || names.has(item.name))
      throw new Error("Invalid or duplicate persisted table");
    names.add(item.name);
    if (
      !(item.bytes instanceof Uint8Array) ||
      !Number.isSafeInteger(item.rows) ||
      item.rows < 0 ||
      item.rows > 8_000_000 ||
      item.collection !== !scalars.has(item.name) ||
      item.auxiliary !== (item.name === "citations")
    )
      throw new Error("Invalid persisted table metadata");
    if (scalars.has(item.name) && item.rows !== 1) throw new Error("Scalar table requires one row");
    if (item.name === "features") assertFeatureCount(item.rows);
    bytes += item.bytes.byteLength;
  }
  if (bytes > artifactByteCap)
    throw new RangeError("Persisted input exceeds 1 GiB byte-delivery ceiling");
}
