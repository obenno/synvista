import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../dist/index.js";
import { candidates } from "../consumers/corpus.mjs";
import { generateDataset, generateRequests, inventory } from "../consumers/generate.mjs";
import { oracleRegions } from "../test/oracle.mjs";
import { equal, unwrap } from "../consumers/assert.mjs";
import { planDataset, requiredSizes } from "../consumers/benchmark-input.mjs";
import { createArrowCandidate } from "../adapters/arrow.mjs";
import { createParquetCandidate } from "../adapters/parquet.mjs";
import { openDatabase } from "../adapters/duckdb-node.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const configs = [
  "TS-reference",
  "TS-row-optimized",
  "TS-store-optimized",
  "TS-arrow",
  "TS-parquet-db",
];
// Qualification guard, not an adoption budget or qualified peak instrument.
const resourcePolicy = {
  rssCeilingBytes: 2 * 1024 ** 3,
  hostReserveBytes: 3 * 1024 ** 3,
  sampleMs: 100,
  timeoutMs: 120000,
};
async function runBounded(args) {
  const available = async () =>
    Number((await readFile("/proc/meminfo", "utf8")).match(/^MemAvailable:\s+(\d+)/m)[1]) * 1024;
  if ((await available()) < resourcePolicy.hostReserveBytes + resourcePolicy.rssCeilingBytes)
    return {
      status: null,
      signal: null,
      error: { message: "host-memory-preflight" },
      stdout: "",
      stderr: "",
      observedPeakBytes: 0,
    };
  return await new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: root });
    let stdout = "",
      stderr = "",
      error = null,
      observedPeakBytes = 0,
      sampling = false;
    const stop = (reason) => {
      if (!error) {
        error = { message: reason };
        child.kill("SIGKILL");
      }
    };
    child.stdout.on("data", (b) => {
      stdout += b;
      if (stdout.length > 4 * 1024 ** 2) stop("stdout ceiling");
    });
    child.stderr.on("data", (b) => {
      stderr += b;
      if (stderr.length > 4 * 1024 ** 2) stop("stderr ceiling");
    });
    child.on("error", (e) => {
      error = { message: String(e) };
    });
    const timer = setTimeout(() => stop("capacity timeout"), resourcePolicy.timeoutMs);
    const sampler = setInterval(async () => {
      if (sampling) return;
      sampling = true;
      try {
        const status = await readFile(`/proc/${child.pid}/status`, "utf8");
        const rss = Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0) * 1024;
        observedPeakBytes = Math.max(observedPeakBytes, rss);
        if (rss > resourcePolicy.rssCeilingBytes) stop("RSS qualification ceiling");
        else if ((await available()) < resourcePolicy.hostReserveBytes) stop("host memory reserve");
      } catch {
        /* Process may have exited. */
      } finally {
        sampling = false;
      }
    }, resourcePolicy.sampleMs);
    child.on("close", (status, signal) => {
      clearTimeout(timer);
      clearInterval(sampler);
      resolve({ status, signal, error, stdout, stderr, observedPeakBytes });
    });
  });
}

if (process.argv[2] === "--worker") {
  const [features, profile, candidateId] = process.argv.slice(3);
  const candidate = candidates.find((c) => c.id === candidateId) ?? { options: {} };
  const api =
    candidateId === "TS-arrow"
      ? createArrowCandidate()
      : candidateId === "TS-parquet-db"
        ? createParquetCandidate(openDatabase)
        : core;
  const input = generateDataset({ features: Number(features), profile, seed: 11 });
  const requests = generateRequests(input);
  const inputBytes = JSON.stringify(input);
  const inputIdentity = {
    sha256: hash(inputBytes),
    bytes: Buffer.byteLength(inputBytes),
    counts: inventory(input),
    requestsSha256: hash(JSON.stringify(requests)),
  };
  const p = unwrap(await api.prepareDataset(input, candidate.options));
  const summary = unwrap(await api.summarizeDataset(p));
  const counts = [];
  for (const r of requests) counts.push(unwrap(await api.countRegions(p, r)));
  // Bounded independent scans; never use the candidate to produce expectations.
  for (const i of [0, 1])
    equal(
      unwrap(await api.selectRegions(p, requests[i])),
      oracleRegions(input, requests[i]),
      `capacity request ${i}`,
    );
  const layout = unwrap(
    await api.layoutParallel(p, {
      width: 1024,
      height: 400,
      visibleBlockIds: input.blocks.slice(0, 1000).map((b) => b.id),
    }),
  );
  const snapshot = unwrap(await api.exportSnapshot(p));
  const snapshotSha256 = hash(JSON.stringify(snapshot));
  if (snapshotSha256 !== inputIdentity.sha256) throw new Error("Full snapshot identity mismatch");
  const storeInventory = unwrap(await api.allocationInventory(p));
  const pairFanout = new Map(input.anchorPairs.map((p) => [p.id, 0]));
  const blockFanout = new Map(input.blocks.map((b) => [b.id, 0]));
  for (const o of input.observations) pairFanout.set(o.pairId, pairFanout.get(o.pairId) + 1);
  for (const m of input.memberships) blockFanout.set(m.blockId, blockFanout.get(m.blockId) + 1);
  const quantiles = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return {
      min: sorted[0],
      p50: sorted[Math.floor((sorted.length - 1) * 0.5)],
      p95: sorted[Math.floor((sorted.length - 1) * 0.95)],
      max: sorted.at(-1),
    };
  };
  const s = unwrap(await api.selectRegionHandle(p, requests[3]));
  await api.disposePrepared(p);
  unwrap(await api.materializeSelection(s));
  await api.disposeSelection(s);
  console.log(
    JSON.stringify({
      ok: true,
      candidate: candidateId,
      profile,
      features: Number(features),
      ...inputIdentity,
      snapshotSha256,
      fingerprint: p.fingerprint,
      summary,
      selectivity: counts,
      layoutBlocks: layout.ribbons.length,
      storeInventory,
      fanout: {
        observationsPerPair: quantiles(pairFanout.values()),
        membershipsPerBlock: quantiles(blockFanout.values()),
      },
      processMemory: process.memoryUsage(),
      resourceUsage: process.resourceUsage(),
      finalMeasurement: false,
    }),
  );
} else {
  const destination = resolve(process.argv[2]);
  const features = Number(process.argv[3] ?? 10000),
    profile = process.argv[4] ?? "balanced";
  planDataset(features, profile);
  if (!requiredSizes.includes(features)) throw new Error("Use a required 10k/100k/200k scale");
  await mkdir(destination);
  const results = [];
  const artifactHashes = {};
  for (const entry of await readdir(join(root, "dist")))
    artifactHashes[`dist/${entry}`] = hash(await readFile(join(root, "dist", entry)));
  for (const entry of await readdir(join(root, "adapters")))
    artifactHashes[`adapters/${entry}`] = hash(await readFile(join(root, "adapters", entry)));
  for (const name of [
    "scripts/qualify-capacity.mjs",
    "consumers/generate.mjs",
    "consumers/benchmark-input.mjs",
    "consumers/corpus.mjs",
    "consumers/assert.mjs",
    "consumers/literals.mjs",
    "consumers/revisions.mjs",
    "test/fixtures.mjs",
    "test/oracle.mjs",
    "package-lock.json",
  ])
    artifactHashes[name] = hash(await readFile(join(root, name)));
  for (const candidate of configs) {
    const args = [
      ...(process.versions.bun ? [] : ["--max-old-space-size=3072"]),
      fileURLToPath(import.meta.url),
      "--worker",
      String(features),
      profile,
      candidate,
    ];
    const run = await runBounded(args);
    const result = {
      candidate,
      command: [process.execPath, ...args],
      status: run.status,
      signal: run.signal,
      error: run.error?.message ?? null,
      stdout: run.stdout,
      stderr: run.stderr,
      observedPeakBytes: run.observedPeakBytes,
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
    runtime: process.versions,
    artifactHashes,
    executable: process.execPath,
    executableSha256: hash(await readFile(process.execPath)),
    hostMeminfo: await readFile("/proc/meminfo", "utf8"),
    results,
    ok: results.every((r) => r.status === 0),
    featureCap: 200000,
    resourcePolicy,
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
    }),
  );
  if (!receipt.ok) process.exitCode = 1;
}
