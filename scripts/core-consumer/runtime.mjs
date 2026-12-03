import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
assert.throws(() => require.resolve("zod"), { code: "MODULE_NOT_FOUND" });
for (const asset of ["dataset", "dataset-reference", "diagnostic", "validation-result"]) {
  const schema = JSON.parse(
    await readFile(require.resolve(`@synvista/core/schemas/${asset}.schema.json`), "utf8"),
  );
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
}
for (const name of [
  "process",
  "Buffer",
  "global",
  "window",
  "document",
  "TextEncoder",
  "TextDecoder",
  "crypto",
  "URL",
  "fetch",
  "performance",
  "setTimeout",
])
  Object.defineProperty(globalThis, name, { configurable: true, value: undefined });

const { schemaVersion, validateDataset, prepareDataset } = await import("@synvista/core");
const role = { assemblyId: "asm", annotationSetId: "ann", sequenceIds: [] };
const input = {
  schemaVersion,
  datasetId: "packed-example",
  revision: "r1",
  coordinateSystem: "zero-based-half-open",
  comparison: { query: role, subject: role },
  assemblies: [{ id: "asm", accession: null }],
  sequences: [],
  annotationSets: [{ id: "ann", assemblyId: "asm", version: null }],
  features: [],
  anchorPairs: [],
  observations: [],
  blocks: [],
  memberships: [],
  sources: [
    {
      id: "source",
      kind: "synthetic",
      label: "Fixture",
      uri: null,
      sha256: null,
      producer: { name: null, version: null },
    },
  ],
  sourceGroups: [],
  sourceMappings: [],
  scoreDefinitions: [],
  provenance: { sourceIds: ["source"], transformations: [] },
};
const snapshot = validateDataset(input);
assert.equal(snapshot.ok, true);
const prepared = prepareDataset(input);
assert.equal(prepared.ok, true);
assert.equal(prepared.value.datasetId, "packed-example");
assert.match(prepared.value.fingerprint, /^[\da-f]{64}$/);
role.sequenceIds.push("caller-only");
assert.deepEqual(snapshot.value.comparison.query.sequenceIds, []);
assert.throws(() => snapshot.value.provenance.sourceIds.push("changed"), TypeError);
assert.throws(() => {
  prepared.value.revision = "forged";
}, TypeError);
