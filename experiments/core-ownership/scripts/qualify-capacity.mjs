import { createHash } from "node:crypto";
import { writeSync } from "node:fs";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../dist/index.js";
import { candidates } from "../consumers/corpus.mjs";
import { generateDataset, generateRequests, inventory } from "../consumers/generate.mjs";
import { oracleRegions } from "../test/oracle.mjs";
import { equal, unwrap } from "../consumers/assert.mjs";
import { planCapacity } from "../consumers/benchmark-input.mjs";
import {
  verifyRetained,
  verifyCapacityGeometry,
  verifyCapacitySummaryCounts,
} from "../consumers/capacity-oracle.mjs";
import { jsonIdentity, independentFingerprint } from "./json-identity.mjs";
import { createArrowFileCandidate, createParquetFileCandidate } from "../adapters/storage-node.mjs";
import { runBounded, resourcePolicy } from "./capacity-process.mjs";
import { createPhaseTimer, timingScope } from "./capacity-timing.mjs";
import { storageRuntimeHashes } from "./storage-identities.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const configs = [
  "TS-reference",
  "TS-row-optimized",
  "TS-store-optimized",
  "TS-arrow",
  "TS-parquet-db",
];
if (process.argv[2] === "--worker") {
  const timing = createPhaseTimer((event) => {
    if (process.env.CO_CAPACITY_PROGRESS_FD === "3") writeSync(3, JSON.stringify(event) + "\n");
  });
  const [features, profile, candidateId, rawSeed = "11"] = process.argv.slice(3);
  const seed = Number(rawSeed);
  planCapacity(Number(features), profile, seed);
  if (!configs.includes(candidateId)) throw new Error("Unknown capacity candidate");
  const candidate = candidates.find((c) => c.id === candidateId) ?? { options: {} };
  const api =
    candidateId === "TS-arrow"
      ? createArrowFileCandidate({ onStage: (e) => timing.detail(e) })
      : candidateId === "TS-parquet-db"
        ? createParquetFileCandidate({ onStage: (e) => timing.detail(e) })
        : core;
  let input = await timing.phase("input-generation", "overhead", () =>
    generateDataset({ features: Number(features), profile, seed }),
  );
  const requests = await timing.phase("request-generation", "overhead", () =>
    generateRequests(input),
  );
  const serializedIdentity = await timing.phase("input-serialization", "overhead", () =>
    jsonIdentity(input),
  );
  const inputIdentity = await timing.phase("input-identity", "overhead", () => ({
    ...serializedIdentity,
    counts: inventory(input),
    requestsSha256: hash(JSON.stringify(requests)),
  }));
  const p = await timing.phase("prepare", "processing", async () =>
    unwrap(await api.prepareDataset(input, candidate.options)),
  );
  await timing.phase("independent-fingerprint", "oracle", () =>
    equal(p.fingerprint, independentFingerprint(input), "independent fingerprint"),
  );
  const summary = await timing.phase("summarize", "processing", async () =>
    unwrap(await api.summarizeDataset(p)),
  );
  const counts = [];
  await timing.phase("count-query-batch-120", "processing", async () => {
    for (const r of requests) counts.push(unwrap(await api.countRegions(p, r)));
  });
  const summaryCountsVerification = await timing.phase("independent-summary-counts", "oracle", () =>
    verifyCapacitySummaryCounts(summary, counts, input, requests),
  );
  // Bounded independent scans; never use the candidate to produce expectations.
  for (const i of [0, 1]) {
    const selected = await timing.phase(`full-selection-${i}`, "processing", async () =>
      unwrap(await api.selectRegions(p, requests[i])),
    );
    await timing.phase(`independent-oracle-${i}`, "oracle", () =>
      equal(selected, oracleRegions(input, requests[i]), `capacity request ${i}`),
    );
  }
  const viewport = { width: 1024, height: 400 };
  const visibleBlockIds = input.blocks.slice(0, 1000).map((b) => b.id);
  const layout = await timing.phase("layout", "processing", async () =>
    unwrap(
      await api.layoutParallel(p, {
        ...viewport,
        visibleBlockIds,
      }),
    ),
  );
  const geometryVerification = await timing.phase("independent-geometry", "oracle", () =>
    verifyCapacityGeometry(layout, input, viewport, visibleBlockIds),
  );
  globalThis.Bun?.gc?.(true); // Natural lifecycle boundary before the full output graph.
  let snapshot = await timing.phase("snapshot-export", "processing", async () =>
    unwrap(await api.exportSnapshot(p)),
  );
  const snapshotSha256 = await timing.phase(
    "snapshot-serialization-hash-validation",
    "overhead",
    () => {
      equal(snapshot, input, "full snapshot");
      const digest = jsonIdentity(snapshot).sha256;
      if (digest !== inputIdentity.sha256) throw new Error("Full snapshot identity mismatch");
      return digest;
    },
  );
  snapshot = null; // Full output demanded/verified; no harness mirror retained into later API work.
  globalThis.Bun?.gc?.(true); // Release verified snapshot pages before retained-result work.
  const storeInventory = await timing.phase("allocation-inventory", "processing", async () =>
    unwrap(await api.allocationInventory(p)),
  );
  const [pairFanout, blockFanout] = await timing.phase("harness-fanout-build", "overhead", () => {
    const ordinal = (id, prefix, rows) => {
      if (!id.startsWith(prefix)) throw new Error(`Invalid generated ${prefix} identifier`);
      const value = Number(id.slice(prefix.length));
      if (!Number.isSafeInteger(value) || value < 0 || rows[value]?.id !== id)
        throw new Error(`Unresolved generated ${prefix} identifier`);
      return value;
    };
    const pairs = new Uint32Array(input.anchorPairs.length),
      blocks = new Uint32Array(input.blocks.length);
    for (const observation of input.observations)
      pairs[ordinal(observation.pairId, "p", input.anchorPairs)]++;
    for (const membership of input.memberships)
      blocks[ordinal(membership.blockId, "b", input.blocks)]++;
    return [pairs, blocks];
  });
  const quantiles = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return {
      min: sorted[0],
      p50: sorted[Math.floor((sorted.length - 1) * 0.5)],
      p95: sorted[Math.floor((sorted.length - 1) * 0.95)],
      max: sorted.at(-1),
    };
  };
  const s = await timing.phase("pinned-selection", "processing", async () =>
    unwrap(await api.selectRegionHandle(p, requests[3])),
  );
  await timing.phase("dispose-prepared", "processing", async () =>
    unwrap(await api.disposePrepared(p)),
  );
  const retained = await timing.phase("pinned-materialization", "processing", async () =>
    unwrap(await api.materializeSelection(s)),
  );
  const retainedVerification = await timing.phase(
    "independent-retained-before-release",
    "oracle",
    () => verifyRetained(retained, input, requests[3]),
  );
  await timing.phase("dispose-selection", "processing", async () =>
    unwrap(await api.disposeSelection(s)),
  );
  const releasedVerification = await timing.phase(
    "independent-retained-after-release",
    "oracle",
    () => verifyRetained(retained, input, requests[3]),
  );
  const verificationIdentities = await timing.phase("verification-identities", "overhead", () => ({
    retainedSha256: jsonIdentity(retained).sha256,
    geometrySha256: jsonIdentity(layout).sha256,
    originalInputSha256: inputIdentity.sha256,
    requestSha256: jsonIdentity(requests[3]).sha256,
  }));
  const fanout = await timing.phase("harness-fanout-quantiles", "overhead", () => ({
    observationsPerPair: quantiles(pairFanout),
    membershipsPerBlock: quantiles(blockFanout),
  }));
  const completedTiming = timing.finish();
  console.log(
    JSON.stringify({
      ok: true,
      candidate: candidateId,
      profile,
      seed,
      features: Number(features),
      ...inputIdentity,
      snapshotSha256,
      fingerprint: p.fingerprint,
      summary,
      selectivity: counts,
      layoutBlocks: layout.ribbons.length,
      verification: {
        summaryCountsVerification,
        geometryVerification,
        retainedVerification,
        releasedVerification,
        ...verificationIdentities,
      },
      storeInventory,
      fanout,
      timing: completedTiming,
      processMemory: process.memoryUsage(),
      resourceUsage: process.resourceUsage(),
      finalMeasurement: false,
    }),
  );
} else {
  const destination = resolve(process.argv[2]);
  const features = Number(process.argv[3] ?? 10000),
    profile = process.argv[4] ?? "balanced",
    seed = Number(process.argv[5] ?? 11);
  planCapacity(features, profile, seed);
  await mkdir(destination);
  const results = [];
  const artifactHashes = {};
  for (const entry of await readdir(join(root, "dist")))
    artifactHashes[`dist/${entry}`] = hash(await readFile(join(root, "dist", entry)));
  for (const entry of await readdir(join(root, "adapters")))
    artifactHashes[`adapters/${entry}`] = hash(await readFile(join(root, "adapters", entry)));
  for (const name of [
    "scripts/qualify-capacity.mjs",
    "scripts/capacity-process.mjs",
    "scripts/resource-observer.mjs",
    "scripts/capacity-timing.mjs",
    "scripts/json-identity.mjs",
    "scripts/storage-identities.mjs",
    "consumers/generate.mjs",
    "consumers/benchmark-input.mjs",
    "consumers/corpus.mjs",
    "consumers/assert.mjs",
    "consumers/capacity-oracle.mjs",
    "consumers/literals.mjs",
    "consumers/revisions.mjs",
    "test/fixtures.mjs",
    "test/oracle.mjs",
    "test/session-oracle.mjs",
    "package-lock.json",
    "package.json",
  ])
    artifactHashes[name] = hash(await readFile(join(root, name)));
  for (const candidate of configs) {
    const tempRoot = join(destination, `${candidate}-files`);
    await mkdir(tempRoot);
    const environment = {
      CO_CAPACITY_PROGRESS_FD: "3",
      CO_STORAGE_TEMP_ROOT: tempRoot,
      TMPDIR: tempRoot,
    };
    const args = [
      ...(process.versions.bun ? [] : [`--max-old-space-size=${resourcePolicy.nodeOldSpaceMiB}`]),
      fileURLToPath(import.meta.url),
      "--worker",
      String(features),
      profile,
      candidate,
      String(seed),
    ];
    const run = await runBounded(args, { cwd: root, environment });
    const result = {
      candidate,
      command: [process.execPath, ...args],
      environmentOverrides: environment,
      status: run.status,
      signal: run.signal,
      error: run.error?.message ?? null,
      stdout: run.stdout,
      stderr: run.stderr,
      observedPeakBytes: run.observedPeakBytes,
      processWallSeconds: run.processWallSeconds,
      processWallScope: run.processWallScope,
      phaseTiming: run.phaseTiming,
      resourceObservation: run.resourceObservation,
      nodeOldSpaceMiB: process.versions.bun ? null : resourcePolicy.nodeOldSpaceMiB,
    };
    if (run.status === 0) result.output = JSON.parse(run.stdout);
    results.push(result);
    await writeFile(
      join(destination, `${candidate}.json`),
      JSON.stringify(result, null, 2) + "\n",
      { flag: "wx" },
    );
  }
  const receipt = {
    scope: "correctness/capacity only; uncontrolled host, no latency/memory benefit conclusion",
    features,
    profile,
    seed,
    caseId: `${process.versions.bun ? "bun" : "node"}-${features}-${profile}-seed${seed}`,
    recordedUTC: new Date().toISOString(),
    runtime: process.versions,
    artifactHashes,
    runtimeHashes: await storageRuntimeHashes(root),
    executable: process.execPath,
    executableSha256: hash(await readFile(process.execPath)),
    hostMeminfo: await readFile("/proc/meminfo", "utf8"),
    results,
    ok: results.every((r) => r.status === 0),
    featureCap: 200000,
    resourcePolicy,
    timingScope,
    progressTransport:
      "dedicated fd 3; synchronous newline JSON worker writes; parent drains through close",
    peakScope:
      "100ms sampled same-process RSS including threads; lower bound, not total application peak qualification",
    finalMeasurement: false,
  };
  await writeFile(join(destination, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n", {
    flag: "wx",
  });
  console.log(
    JSON.stringify({
      receipt: join(destination, "receipt.json"),
      ok: receipt.ok,
      features,
      profile,
      seed,
    }),
  );
  if (!receipt.ok) process.exitCode = 1;
}
