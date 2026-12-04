import { expect, test } from "vitest";
import { prepareDataset } from "../src/index.js";
import { emptyDataset, evidenceDataset } from "./datasets.js";

test("preparation returns an independent immutable handle for its revision and content", () => {
  const input = evidenceDataset();
  const first = prepareDataset(input);
  const second = prepareDataset(input);
  if (!first.ok || !second.ok) throw new Error("valid evidence rejected");
  expect(first.value).toMatchObject({ datasetId: "example", revision: "r1" });
  expect(Reflect.ownKeys(first.value).sort()).toEqual(["datasetId", "fingerprint", "revision"]);
  expect(first.value).not.toBe(second.value);
  expect(first.value.fingerprint).toBe(second.value.fingerprint);
  input.features[0]!.start = 9;
  const updated = prepareDataset(input);
  if (!updated.ok) throw new Error("valid edit rejected");
  expect(updated.value.fingerprint).not.toBe(first.value.fingerprint);
  expect(first.value.fingerprint).toBe(second.value.fingerprint);
  expect(() => Object.assign(first.value, { fingerprint: "forged" })).toThrow(TypeError);
});
test("fingerprint matches literal canonical UTF-8 bytes, including integer and Unicode keys", async () => {
  const { createHash } = await import("node:crypto");
  const input = emptyDataset();
  input.provenance.transformations.push({
    name: "x",
    version: null,
    inputSourceIds: [],
    description: "unicode",
    options: JSON.parse('{"2":"two","10":"ten","𐀀":"𐀀","":"é","lone":"\\ud800","z":-0}'),
  });
  // Hand-authored full bytes: 10 precedes 2; U+10000 precedes U+E000;
  // the lone surrogate is six ASCII escape bytes, while a real pair is UTF-8.
  const bytes =
    '{"anchorPairs":[],"annotationSets":[{"assemblyId":"aq","id":"nq","version":null},{"assemblyId":"as","id":"ns","version":null}],"assemblies":[{"accession":null,"id":"aq"},{"accession":null,"id":"as"}],"blocks":[],"comparison":{"query":{"annotationSetId":"nq","assemblyId":"aq","sequenceIds":["chr1"]},"subject":{"annotationSetId":"ns","assemblyId":"as","sequenceIds":["chr1"]}},"coordinateSystem":"zero-based-half-open","datasetId":"example","features":[],"memberships":[],"observations":[],"provenance":{"sourceIds":["manual"],"transformations":[{"description":"unicode","inputSourceIds":[],"name":"x","options":{"10":"ten","2":"two","lone":"\\ud800","z":0,"𐀀":"𐀀","":"é"},"version":null}]},"revision":"r1","schemaVersion":"0.1.0","scoreDefinitions":[],"sequences":[{"assemblyId":"aq","id":"chr1","length":null},{"assemblyId":"as","id":"chr1","length":null}],"sourceGroups":[],"sourceMappings":[],"sources":[{"id":"manual","kind":"manual","label":"Hand supplied","producer":{"name":null,"version":null},"sha256":null,"uri":null}]}';
  const prepared = prepareDataset(input);
  if (!prepared.ok) throw new Error("valid dataset rejected");
  expect(prepared.value.fingerprint).toBe(createHash("sha256").update(bytes, "utf8").digest("hex"));
  const reordered = Object.fromEntries(Object.entries(input).reverse());
  const second = prepareDataset(reordered);
  if (!second.ok) throw new Error("valid dataset rejected");
  expect(second.value.fingerprint).toBe(prepared.value.fingerprint);
});

test("fingerprints preserve canonical array order, exact safe integers and standard JSON negative zero", () => {
  function digest(input: unknown): string {
    const result = prepareDataset(input);
    if (!result.ok) throw new Error("valid dataset rejected");
    return result.value.fingerprint;
  }
  const zero = evidenceDataset();
  const negativeZero = evidenceDataset();
  negativeZero.features[0]!.start = -0;
  expect(digest(zero)).toBe(digest(negativeZero));
  const reordered = evidenceDataset();
  reordered.features.reverse();
  expect(digest(zero)).not.toBe(digest(reordered));
  const huge = evidenceDataset();
  huge.features[0]!.start = 9007199254740989;
  huge.features[0]!.end = 9007199254740991;
  const adjacent = evidenceDataset();
  adjacent.features[0]!.start = 9007199254740990;
  adjacent.features[0]!.end = 9007199254740991;
  expect(digest(huge)).not.toBe(digest(adjacent));
  const semanticChange = evidenceDataset();
  semanticChange.observations[0]!.scores[0]!.raw = "9";
  expect(digest(zero)).not.toBe(digest(semanticChange));
});

test("invalid preparation returns the same precise validation diagnostic, with no handle", () => {
  const input = evidenceDataset();
  input.memberships[0]!.observationIds = ["missing"];
  const result = prepareDataset(input);
  expect(result.ok).toBe(false);
  expect(Object.hasOwn(result, "value")).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "unresolved-reference",
      path: ["memberships", 0, "observationIds", 0],
      record: { collection: "memberships", index: 0 },
    }),
  );
});

test("preparation fingerprints deep finite JSON options without a recursion limit", async () => {
  const { createHash } = await import("node:crypto");
  const input = emptyDataset();
  const depth = 12_000;
  let options: Record<string, import("../src/index.js").JsonValue> = { marker: "leaf" };
  for (let i = 0; i < depth; i++) options = { nested: options };
  input.provenance.transformations.push({
    name: "x",
    version: null,
    inputSourceIds: [],
    options,
    description: "deep",
  });
  const prepared = prepareDataset(input);
  if (!prepared.ok) throw new Error("valid deep JSON rejected");
  const leaf = '{"marker":"leaf"}';
  const base =
    '{"anchorPairs":[],"annotationSets":[{"assemblyId":"aq","id":"nq","version":null},{"assemblyId":"as","id":"ns","version":null}],"assemblies":[{"accession":null,"id":"aq"},{"accession":null,"id":"as"}],"blocks":[],"comparison":{"query":{"annotationSetId":"nq","assemblyId":"aq","sequenceIds":["chr1"]},"subject":{"annotationSetId":"ns","assemblyId":"as","sequenceIds":["chr1"]}},"coordinateSystem":"zero-based-half-open","datasetId":"example","features":[],"memberships":[],"observations":[],"provenance":{"sourceIds":["manual"],"transformations":[{"description":"deep","inputSourceIds":[],"name":"x","options":LEAF,"version":null}]},"revision":"r1","schemaVersion":"0.1.0","scoreDefinitions":[],"sequences":[{"assemblyId":"aq","id":"chr1","length":null},{"assemblyId":"as","id":"chr1","length":null}],"sourceGroups":[],"sourceMappings":[],"sources":[{"id":"manual","kind":"manual","label":"Hand supplied","producer":{"name":null,"version":null},"sha256":null,"uri":null}]}';
  const canonical = base.replace("LEAF", '{"nested":'.repeat(depth) + leaf + "}".repeat(depth));
  expect(prepared.value.fingerprint).toBe(createHash("sha256").update(canonical).digest("hex"));
});
