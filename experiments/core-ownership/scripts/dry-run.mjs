import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../dist/index.js";
import { generateDataset, generateRequests, inventory } from "../consumers/generate.mjs";
import { runSession } from "../consumers/sessions.mjs";
import { oracleRegions, oracleBlock, oracleSummary, oracleDetail } from "../test/oracle.mjs";
import { equal, unwrap } from "../consumers/assert.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(process.argv[2] ?? join(root, ".local/dry-run-01"));
await mkdir(destination);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const measurements = [];
const timerDeltas = [];
for (let i = 0; i < 1000; i++) {
  const a = performance.now(),
    b = performance.now();
  timerDeltas.push(b - a);
}
const beforeBuffer = process.memoryUsage();
let instrumentationBuffer = new Uint8Array(16 * 1024 * 1024);
for (let i = 0; i < instrumentationBuffer.length; i += 4096) instrumentationBuffer[i] = 1;
const withBuffer = process.memoryUsage();
instrumentationBuffer = null;
for (const profile of ["balanced", "evidence-heavy"]) {
  const data = generateDataset({ features: 1000, profile, seed: 11 });
  const requests = generateRequests(data),
    encoded = JSON.stringify(data);
  const p = core.prepareDataset(data);
  if (!p.ok) throw new Error(JSON.stringify(p));
  const selectivity = requests.map((request) => {
    const r = core.countRegions(p.value, request);
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.value;
  });
  core.disposePrepared(p.value);
  // Complete-output oracle/hash replay stays outside every session timer.
  const verified = unwrap(core.prepareDataset(data));
  equal(unwrap(core.summarizeDataset(verified)), oracleSummary(data), "dry summary");
  equal(
    unwrap(core.selectBlock(verified, data.blocks[0].id)),
    oracleBlock(data, data.blocks[0].id),
    "dry block",
  );
  const outputHash = createHash("sha256");
  for (const request of requests) {
    const result = unwrap(core.selectRegions(verified, request));
    equal(result, oracleRegions(data, request), "dry region replay");
    outputHash.update(JSON.stringify(result));
  }
  equal(
    unwrap(core.buildRegionDetailTable(verified, requests[3])).table,
    oracleDetail(data, requests[3]),
    "dry detail",
  );
  const taskSamples = [];
  for (const [id, operation] of [
    ["V", () => core.validateDataset(data)],
    ["lookup-cold", () => core.lookupFeature(verified, data.anchorPairs[0].query)],
    ["lookup-warm", () => core.lookupFeature(verified, data.anchorPairs[0].query)],
    ["detail", () => core.buildRegionDetailTable(verified, requests[3])],
    ["snapshot", () => core.exportSnapshot(verified)],
  ]) {
    const start = performance.now(),
      value = unwrap(operation()),
      elapsedMs = performance.now() - start;
    taskSamples.push({
      id,
      elapsedMs,
      outputSha256: digest(JSON.stringify(value)),
      hashingOutsideTimer: true,
    });
  }
  core.disposePrepared(verified);
  for (const [id, options] of [
    ["TS-reference", {}],
    [
      "TS-row-optimized",
      {
        construction: "dense",
        stores: { coordinates: "typed", indexes: "typed", adjacency: "typed", selections: "typed" },
      },
    ],
    [
      "TS-store-optimized",
      {
        ownership: "compact",
        construction: "dense",
        stores: { coordinates: "typed", indexes: "typed", adjacency: "typed", selections: "typed" },
      },
    ],
  ]) {
    const sessions = [
      "Short",
      "Interactive100",
      "Reuse1000",
      "Revisions10",
      "Revisions10-retained",
    ].map((name) => runSession(core, data, requests, name, options));
    measurements.push({
      profile,
      candidate: id,
      counts: inventory(data),
      inputBytes: Buffer.byteLength(encoded),
      inputSha256: digest(encoded),
      requestsSha256: digest(JSON.stringify(requests)),
      actualSelectivity: selectivity,
      verification: {
        requests: 120,
        completeOutputSha256: outputHash.copy().digest("hex"),
        independentOracle: true,
      },
      taskSamples,
      sessions,
    });
  }
}
const memory = [];
function memorySample(stage) {
  memory.push({ stage, ...process.memoryUsage(), resourceUsage: process.resourceUsage() });
}
memorySample("after-session-corpus-not-module-baseline");
let input = generateDataset({ features: 1000, profile: "evidence-heavy", seed: 11 });
memorySample("input-live");
const prepared = core.prepareDataset(input);
if (!prepared.ok) throw new Error(JSON.stringify(prepared));
memorySample("prepared-input-live");
const requests = generateRequests(input);
input = null;
if (globalThis.Bun?.gc) Bun.gc(true);
else if (globalThis.gc) globalThis.gc();
memorySample("caller-input-released");
const selected = core.selectRegionHandle(prepared.value, requests[0]);
if (!selected.ok) throw new Error(JSON.stringify(selected));
memorySample("selection-live");
let materialized = core.materializeSelection(selected.value);
memorySample("materialized-live");
core.disposePrepared(prepared.value);
memorySample("prepared-disposed-selection-live");
core.disposeSelection(selected.value);
memorySample("all-handles-disposed-result-live");
const retainedResultSurvives = materialized.ok;
materialized = null;
if (globalThis.Bun?.gc) Bun.gc(true);
else if (globalThis.gc) globalThis.gc();
memorySample("materialized-result-released");
let growthCompleted = 0;
for (let i = 0; i < 100; i++) {
  const p = core.prepareDataset(generateDataset({ features: 200, seed: 11 }));
  if (!p.ok) throw new Error(JSON.stringify(p));
  core.countRegions(p.value, generateRequests(generateDataset({ features: 200, seed: 11 }))[0]);
  core.disposePrepared(p.value);
  growthCompleted++;
}
memorySample("100-prepare-query-dispose-cycles");
const artifactHashes = {};
async function recordTree(path, prefix) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.isDirectory()) await recordTree(join(path, entry.name), `${prefix}/${entry.name}`);
    else artifactHashes[`${prefix}/${entry.name}`] = digest(await readFile(join(path, entry.name)));
  }
}
for (const part of ["dist", "consumers"]) await recordTree(join(root, part), part);
artifactHashes["scripts/dry-run.mjs"] = digest(await readFile(fileURLToPath(import.meta.url)));
const receipt = {
  date: new Date().toISOString(),
  runtime: process.versions,
  executable: process.execPath,
  executableSha256: digest(await readFile(process.execPath)),
  artifactHashes,
  timer: {
    name: "performance.now",
    deltas: timerDeltas,
    minPositiveMs: Math.min(...timerDeltas.filter((x) => x > 0)),
    calibratedForFinalLatency: false,
  },
  bufferInstrumentationProbe: {
    touchedBytes: 16 * 1024 * 1024,
    before: beforeBuffer,
    after: withBuffer,
    noCounterEquivalenceAssumed: true,
  },
  scope:
    "1000-feature non-decision harness/instrumentation dry run; not final comparative measurements",
  finalMeasurement: false,
  measurements,
  memory,
  retainedResultSurvives,
  growthCompleted,
  memoryQualification: {
    processCountersAvailable: true,
    explicitGcAvailable: Boolean(globalThis.Bun?.gc || globalThis.gc),
    sampledHighWater: "process.resourceUsage().maxRSS; lifetime process peak, not stage-isolated",
    applicationPeakQualified: false,
    browserMemoryQualified: false,
    reason:
      "Pilot/controlled baseline/process-tree sampling and instrumentation-error bounds remain pending",
  },
};
await writeFile(join(destination, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n", {
  flag: "wx",
});
console.log(
  JSON.stringify({
    receipt: join(destination, "receipt.json"),
    sessions: measurements.reduce((n, m) => n + m.sessions.length, 0),
    growthCompleted,
    finalMeasurement: false,
  }),
);
