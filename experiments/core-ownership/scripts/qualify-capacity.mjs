import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../dist/index.js";
import { candidates } from "../consumers/corpus.mjs";
import { generateDataset, generateRequests, inventory } from "../consumers/generate.mjs";
import { oracleRegions } from "../test/oracle.mjs";
import { equal, unwrap } from "../consumers/assert.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const configs = ["TS-reference", "TS-row-optimized", "TS-store-optimized"];

if (process.argv[2] === "--worker") {
  const [features, profile, candidateId] = process.argv.slice(3);
  const candidate = candidates.find((c) => c.id === candidateId);
  const input = generateDataset({ features: Number(features), profile, seed: 11 });
  const requests = generateRequests(input);
  const inputBytes = JSON.stringify(input);
  const inputIdentity = {
    sha256: hash(inputBytes),
    bytes: Buffer.byteLength(inputBytes),
    counts: inventory(input),
    requestsSha256: hash(JSON.stringify(requests)),
  };
  const p = unwrap(core.prepareDataset(input, candidate.options));
  const summary = unwrap(core.summarizeDataset(p));
  const counts = requests.map((r) => unwrap(core.countRegions(p, r)));
  // Bounded independent scans; never use the candidate to produce expectations.
  for (const i of [0, 1])
    equal(
      unwrap(core.selectRegions(p, requests[i])),
      oracleRegions(input, requests[i]),
      `capacity request ${i}`,
    );
  const layout = unwrap(
    core.layoutParallel(p, {
      width: 1024,
      height: 400,
      visibleBlockIds: input.blocks.slice(0, 1000).map((b) => b.id),
    }),
  );
  const snapshot = unwrap(core.exportSnapshot(p));
  const snapshotSha256 = hash(JSON.stringify(snapshot));
  if (snapshotSha256 !== inputIdentity.sha256) throw new Error("Full snapshot identity mismatch");
  const storeInventory = unwrap(core.allocationInventory(p));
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
  const s = unwrap(core.selectRegionHandle(p, requests[3]));
  core.disposePrepared(p);
  unwrap(core.materializeSelection(s));
  core.disposeSelection(s);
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
  if (![10000, 100000].includes(features) || !["balanced", "evidence-heavy"].includes(profile))
    throw new Error(
      "Non-decision capacity qualification permits 10k/100k named profiles; 1m needs the approved host envelope",
    );
  await mkdir(destination);
  const results = [];
  const artifactHashes = {};
  for (const entry of await readdir(join(root, "dist")))
    artifactHashes[`dist/${entry}`] = hash(await readFile(join(root, "dist", entry)));
  for (const name of [
    "scripts/qualify-capacity.mjs",
    "consumers/generate.mjs",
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
    const run = spawnSync(process.execPath, args, {
      cwd: root,
      encoding: "utf8",
      timeout: 120000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const result = {
      candidate,
      command: [process.execPath, ...args],
      status: run.status,
      signal: run.signal,
      error: run.error?.message ?? null,
      stdout: run.stdout,
      stderr: run.stderr,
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
    required1mQualified: false,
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
