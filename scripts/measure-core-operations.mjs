import assert from "node:assert/strict";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import {
  lookupFeature,
  prepareDataset,
  selectBlock,
  selectRegions,
  summarizeDataset,
} from "../packages/core/dist/index.js";
// Time the actual production stages without adding a clock or hooks to core.
import { buildOperationIndexes } from "../packages/core/dist/operation-indexes.js";
import { buildSummary } from "../packages/core/dist/summary.js";
import { checkDataset } from "../packages/core/dist/validate.js";

const sequenceCount = 4;
const samples = 7;

function fixture(size) {
  const sequenceIds = Array.from({ length: sequenceCount }, (_, at) => `sequence-${at}`);
  const roles = ["query", "subject"].map((annotationSetId) => ({
    assemblyId: "synthetic",
    annotationSetId,
    sequenceIds,
  }));
  const sequenceAt = (at) => ({ assemblyId: "synthetic", sequenceId: sequenceIds[at] });
  const features = [];
  const anchorPairs = [];
  const early = [];
  const late = [];
  const memberships = [];
  const offset = 2 ** 33;
  for (let i = size - 1; i >= 0; i--) {
    const sequenceOrdinal = i % sequenceCount;
    const start = offset + Math.floor(i / sequenceCount) * 20;
    for (const role of roles)
      features.push({
        annotationSetId: role.annotationSetId,
        id: `feature-${i}`,
        sequence: sequenceAt(sequenceOrdinal),
        start,
        end: start + 12,
        kind: "gene",
        strand: "unknown",
      });

    const id = `pair-${i}`;
    anchorPairs.push({
      id,
      query: { annotationSetId: "query", featureId: `feature-${i}` },
      subject: { annotationSetId: "subject", featureId: `feature-${i}` },
    });
    const evidence = {
      pairId: id,
      sourceId: "synthetic",
      sourceGroup: null,
      sourceRecord: null,
      tags: [],
      scores: [{ raw: "9L", definitionId: null, numericValue: null }],
    };
    early.push({ id: `early-${i}`, ...evidence });
    late.push({ id: `late-${i}`, ...evidence });
    memberships.push({
      blockId: `block-${sequenceOrdinal}`,
      pairId: id,
      observationIds: [`late-${i}`],
    });
  }

  const region = (at, start, end) => ({ sequence: sequenceAt(at), start, end });
  return {
    schemaVersion: "0.1.0",
    datasetId: `local-${size}`,
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: { query: roles[0], subject: roles[1] },
    assemblies: [{ id: "synthetic", accession: null }],
    sequences: sequenceIds.map((id) => ({ assemblyId: "synthetic", id, length: null })),
    annotationSets: roles.map(({ annotationSetId, assemblyId }) => ({
      id: annotationSetId,
      assemblyId,
      version: null,
    })),
    features,
    anchorPairs,
    observations: early.concat(late),
    blocks: sequenceIds.map((_, at) => ({
      id: `block-${at}`,
      query: region(at, offset, offset + (size / sequenceCount) * 20),
      subject: region(at, offset, offset + (size / sequenceCount) * 20),
      membershipCoverage: "partial",
      orientation: "forward",
      sourceIds: ["synthetic"],
      metrics: [],
    })),
    memberships,
    sources: [
      {
        id: "synthetic",
        kind: "synthetic",
        label: "Local operations timing",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["synthetic"], transformations: [] },
  };
}

function unwrap(result) {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

let checksum = 0;
function measure(label, calls, run) {
  for (let i = 0; i < Math.max(calls, 2); i++) checksum += run(i);
  const timings = [];
  for (let sample = 0; sample < samples; sample++) {
    const start = performance.now();
    for (let i = 0; i < calls; i++) checksum += run(i);
    timings.push((performance.now() - start) / calls);
  }
  timings.sort((a, b) => a - b);
  const ms = (value) => value.toFixed(6);
  console.log(
    `${label}: ${ms(timings[Math.floor(samples / 2)])} ms/call [${ms(timings[0])}–${ms(timings.at(-1))}]; ${calls}/sample`,
  );
}

function checkShape(input) {
  const checked = checkDataset(input);
  if (!checked.ok) throw new Error(JSON.stringify(checked.diagnostics));
  return checked;
}

function selectedRows(selection) {
  return (
    selection.queryFeatures.length +
    selection.subjectFeatures.length +
    selection.pairs.length +
    selection.observations.length
  );
}

console.log(
  `${process.version}, ${process.platform}/${process.arch}, ${cpus()[0]?.model}; ${samples} samples`,
);
for (const size of [2_000, 20_000]) {
  const input = fixture(size);
  const { data, indexes } = checkShape(input);
  const blockSize = size / sequenceCount;
  console.log(
    `\n${input.features.length} features, ${size} pairs, ${input.observations.length} observations, ${size} memberships, ${input.blocks.length} blocks`,
  );

  measure("Full prepare", 1, () => unwrap(prepareDataset(input)).fingerprint.length);
  measure(
    "Detach + structure + semantics/reference maps",
    1,
    () => checkShape(input).data.features.length,
  );
  measure(
    "Operation index build (already checked)",
    1,
    () => buildOperationIndexes(data, indexes).pairFeatures.query.length,
  );
  const operationIndexes = buildOperationIndexes(data, indexes);
  measure(
    "Summary build (already indexed)",
    200,
    () => buildSummary(data, operationIndexes.roles).query.length,
  );

  const handle = unwrap(prepareDataset(input));
  const narrow = input.blocks.map(({ query, subject }) => ({
    query: { ...query, end: query.start + 20 * 12 },
    subject: { ...subject, end: subject.start + 20 * 12 },
    subjectMode: "overlap",
  }));
  const wide = input.blocks.map(({ query, subject }) => ({ query, subject }));
  assert.equal(selectedRows(unwrap(selectRegions(handle, narrow[0]))), 5 * 12);
  assert.equal(selectedRows(unwrap(selectRegions(handle, wide[0]))), 5 * blockSize);
  assert.equal(unwrap(selectBlock(handle, input.blocks[0].id)).observations.length, blockSize);
  const refs = input.anchorPairs.slice(-1_000).map((pair) => pair.query);

  measure("Repeated summary read", 100_000, () => summarizeDataset(handle).counts.features);
  measure(
    "Repeated feature lookup",
    4_000,
    (i) => unwrap(lookupFeature(handle, refs[i % refs.length])).end % 20,
  );
  measure("Repeated narrow region (12 pairs / 24 observations)", 400, (i) =>
    selectedRows(unwrap(selectRegions(handle, narrow[i % sequenceCount]))),
  );
  measure("Repeated whole-sequence region", 40, (i) =>
    selectedRows(unwrap(selectRegions(handle, wide[i % sequenceCount]))),
  );
  measure("Repeated block", 40, (i) => {
    const result = unwrap(selectBlock(handle, input.blocks[i % sequenceCount].id));
    return selectedRows(result) + result.memberships.length + result.relations.length;
  });
}
console.log(`\nConsumed result checksum: ${checksum}`);
