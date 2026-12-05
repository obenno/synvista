import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../dist/index.js";
import { generateDataset, generateRequests, inventory } from "../consumers/generate.mjs";
import { runSession } from "../consumers/sessions.mjs";
import { candidates } from "../consumers/corpus.mjs";
import { verifySession, regionCounts, expectedFingerprint } from "../consumers/replay.mjs";
import { oracleRegions, oracleBlock, oracleSummary, oracleDetail } from "../test/oracle.mjs";
import { equal, unwrap } from "../consumers/assert.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(process.argv[2] ?? join(root, ".local/dry-run-01"));
const features = Number(process.argv[3] ?? 1000);
if (![200, 1000].includes(features))
  throw new Error("Dry-run features must be 200 (regression) or 1000 (qualification)");
const configurations = ["TS-reference", "TS-row-optimized", "TS-store-optimized"].map((id) => {
  const candidate = candidates.find((candidate) => candidate.id === id);
  if (!candidate) throw new Error(`Missing manifest candidate: ${id}`);
  return candidate;
});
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
  const data = generateDataset({ features, profile, seed: 11 });
  const requests = generateRequests(data),
    encoded = JSON.stringify(data);
  const expectedRegions = requests.map((request) => oracleRegions(data, request));
  const selectivity = expectedRegions.map(regionCounts);
  let referenceVerification;
  for (const configuration of configurations) {
    const { id, options } = configuration;
    const configurationSha256 = digest(JSON.stringify(configuration));
    // Each sample has its own candidate preparation, including compact reconstruction.
    const verified = unwrap(core.prepareDataset(data, options));
    const allocation = unwrap(core.allocationInventory(verified));
    equal(
      allocation.canonicalOwner,
      options.ownership === "compact" ? "compact-token-store" : "rows",
      "candidate owner",
    );
    equal(allocation.construction, options.construction ?? "descriptor", "candidate construction");
    for (const family of ["coordinates", "indexes", "adjacency", "selections"])
      equal(
        allocation.stores[family].backing,
        options.stores?.[family] ?? "ordinary",
        `candidate ${family}`,
      );
    equal(verified.fingerprint, expectedFingerprint(data), "dry fingerprint");
    const taskSamples = [];
    const ref = data.anchorPairs[0].query;
    const feature = data.features.find(
      (f) => f.annotationSetId === ref.annotationSetId && f.id === ref.featureId,
    );
    for (const [task, operation, expected] of [
      ["V", () => core.validateDataset(data, options.construction), data],
      ["lookup-cold", () => core.lookupFeature(verified, ref), feature],
      ["lookup-warm", () => core.lookupFeature(verified, ref), feature],
      [
        "detail",
        () => core.buildRegionDetailTable(verified, requests[3]),
        { table: oracleDetail(data, requests[3]), probe: null },
      ],
      ["snapshot", () => core.exportSnapshot(verified), data],
    ]) {
      const start = performance.now(),
        value = unwrap(operation()),
        elapsedMs = performance.now() - start;
      equal(value, expected, `dry ${task} useful output`);
      taskSamples.push({
        id: task,
        configurationSha256,
        elapsedMs,
        outputSha256: digest(JSON.stringify(value)),
        outputVerified: true,
        hashingOutsideTimer: true,
      });
    }
    // Complete-output oracle/hash replay stays outside every session timer.
    equal(unwrap(core.summarizeDataset(verified)), oracleSummary(data), "dry summary");
    equal(
      unwrap(core.selectBlock(verified, data.blocks[0].id)),
      oracleBlock(data, data.blocks[0].id),
      "dry block",
    );
    const outputHash = createHash("sha256");
    for (const [index, request] of requests.entries()) {
      const result = unwrap(core.selectRegions(verified, request));
      equal(result, expectedRegions[index], "dry region replay");
      equal(unwrap(core.countRegions(verified, request)), selectivity[index], "dry counts");
      outputHash.update(JSON.stringify(result));
    }
    core.disposePrepared(verified);
    const names = ["Short", "Interactive100", "Reuse1000", "Revisions10", "Revisions10-retained"];
    const sessions = names.map((name) => runSession(core, data, requests, name, options));
    const replays = names.map((name, i) => {
      const replay = verifySession(core, data, requests, name, options);
      equal(replay.actions, sessions[i].actions, "timed/replayed actions");
      equal(replay.completedOutputs, sessions[i].completedOutputs, "timed/replayed outputs");
      equal(replay.preparations.length, sessions[i].revisions, "timed/replayed revisions");
      return replay;
    });
    const completeOutputSha256 = outputHash.digest("hex");
    const comparison = {
      completeOutputSha256,
      sessions: replays,
      taskHashes: taskSamples.map((s) => s.outputSha256),
    };
    if (referenceVerification)
      equal(comparison, referenceVerification, "candidate full-output parity");
    else referenceVerification = comparison;
    measurements.push({
      profile,
      candidate: id,
      configuration,
      configurationSha256,
      counts: inventory(data),
      inputBytes: Buffer.byteLength(encoded),
      inputSha256: digest(encoded),
      requestsSha256: digest(JSON.stringify(requests)),
      actualSelectivity: selectivity,
      verification: {
        requests: requests.length,
        completeOutputSha256,
        inventory: allocation,
        sessions: replays,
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
let input = generateDataset({ features, profile: "evidence-heavy", seed: 11 });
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
for (const part of ["test/oracle.mjs", "test/session-oracle.mjs", "package-lock.json"])
  artifactHashes[part] = digest(await readFile(join(root, part)));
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
  scope: `${features}-feature non-decision harness/instrumentation dry run; not final comparative measurements`,
  finalMeasurement: false,
  measurements,
  memory,
  memoryEvidence: {
    candidate: "TS-reference",
    scope:
      "shared reference-only lifecycle, touched-buffer and 100-cycle probes; not per-candidate memory qualification",
  },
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
