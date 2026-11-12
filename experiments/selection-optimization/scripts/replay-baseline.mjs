import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [directory, output, label] = process.argv.slice(2);
assert(["historical-original", "followup-control"].includes(label));
const root = resolve(directory);
const load = (file) => import(pathToFileURL(`${root}/${file}`).href);
const { prepareFixture } = await load("dist/index.js");
const { fixture, requests, checksum } = await load("bench/fixture.mjs");
const { oracle } = await load("bench/oracle.mjs");
const wasm = new WebAssembly.Module(readFileSync(`${root}/dist/kernel.wasm`));
const value = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.value;
};
const tiny = fixture(0);
for (const side of ["query", "subject"])
  for (const [id, start, end] of [
    ["match", 0, 10],
    ["touch", 10, 20],
    ["unmatched", 2, 3],
  ])
    tiny.features.push({
      annotationSetId: side,
      id,
      sequence: { assemblyId: side, sequenceId: "c0" },
      start,
      end,
      kind: "gene",
      strand: "unknown",
    });
tiny.anchorPairs.push({
  id: "paired",
  query: { annotationSetId: "query", featureId: "match" },
  subject: { annotationSetId: "subject", featureId: "match" },
});
const region = (side) => ({
  sequence: { assemblyId: side, sequenceId: "c0" },
  start: 0,
  end: 10,
});
const literalRequest = { query: region("query"), subject: region("subject") };
const tinyExpected = {
  query: ["match", "unmatched"],
  subject: ["match", "unmatched"],
  pairs: ["paired"],
};
const dataset = fixture(10000);
const reqs = ["sparse", "medium", "broad"].flatMap((kind) => requests(dataset, kind, 4));
const records = [];
for (const [backend, module] of [
  ["typescript", "typescript"],
  ["rust-wasm", wasm],
]) {
  const small = value(prepareFixture(tiny, module));
  const selected = value(small.selectRegions(literalRequest));
  const literal = {
    query: selected.queryFeatures.map((row) => row.id),
    subject: selected.subjectFeatures.map((row) => row.id),
    pairs: selected.anchorPairs.map((row) => row.id),
  };
  assert.deepEqual(literal, tinyExpected);
  const modes = {};
  for (const key of ["queryMode", "subjectMode"])
    for (const [name, mode] of [
      ["null", null],
      ["undefined", undefined],
    ]) {
      const result = small.selectRegions({ ...literalRequest, [key]: mode });
      assert.equal(result.ok, label === "historical-original" && name === "null");
      modes[`${key}:${name}`] = result;
    }
  const prepared = value(prepareFixture(dataset, module));
  const queries = reqs.map((request) => {
    const result = value(prepared.selectRegions(request));
    assert.deepEqual(result, oracle(dataset, request));
    return {
      request,
      counts: [
        result.queryFeatures.length,
        result.subjectFeatures.length,
        result.anchorPairs.length,
      ],
      checksum: checksum(result),
    };
  });
  small.dispose();
  prepared.dispose();
  records.push({ backend, literal, modes, queries });
}
const hash = (data) => createHash("sha256").update(data).digest("hex");
writeFileSync(
  output,
  JSON.stringify(
    {
      label,
      implementationCommit: null,
      sourceIdentity: JSON.parse(readFileSync(`${root}/baseline.json`, "utf8")),
      node: process.version,
      fixtureHash: hash(JSON.stringify(dataset)),
      requestsHash: hash(JSON.stringify(reqs)),
      wasmHash: hash(readFileSync(`${root}/dist/kernel.wasm`)),
      records,
      parityQueries: records.length * reqs.length,
      timingClaim: "Correctness/provenance replay only; not a historical wall-time control.",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(
  JSON.stringify({ label, backends: records.length, parityQueries: records.length * reqs.length }),
);
