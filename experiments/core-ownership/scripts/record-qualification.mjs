// Write a new scoped ledger from existing receipts; never changes expected
// historical hashes or promotes missing/failed evidence to qualification.
import { createHash } from "node:crypto";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { candidates } from "../consumers/corpus.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const [output, hostPath, acquisitionPath, ...capacityPaths] = process.argv.slice(2);
if (!output || !hostPath || !acquisitionPath)
  throw new Error("output host-receipt acquisition-receipt [capacity-receipt ...]");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function receipt(path) {
  const bytes = await readFile(resolve(path));
  return { path: resolve(path), sha256: hash(bytes), value: JSON.parse(bytes) };
}
const host = await receipt(hostPath),
  acquisition = await receipt(acquisitionPath);
const sourceFiles = {};
async function tree(dir, prefix) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) await tree(join(dir, entry.name), `${prefix}/${entry.name}`);
    else sourceFiles[`${prefix}/${entry.name}`] = hash(await readFile(join(dir, entry.name)));
  }
}
for (const part of ["src", "dist", "adapters", "consumers", "scripts", "test"])
  await tree(join(root, part), part);
for (const name of ["package.json", "package-lock.json", "schemas/authority.json"])
  sourceFiles[name] = hash(await readFile(join(root, name)));
const requiredHostFiles = Object.entries(sourceFiles).filter(
  ([path]) =>
    /^(src|dist|adapters|consumers)\//.test(path) ||
    ["test/fixtures.mjs", "test/oracle.mjs", "test/session-oracle.mjs"].includes(path),
);
const hostSourceMatches = requiredHostFiles.every(([path, sha]) => host.value.hashes[path] === sha);
const capacities = [];
for (const path of capacityPaths) {
  const r = await receipt(path);
  capacities.push({
    path: r.path,
    sha256: r.sha256,
    features: r.value.features,
    profile: r.value.profile,
    runtime: r.value.runtime,
    sourceMatches: Object.entries(r.value.artifactHashes).every(
      ([file, sha]) => sourceFiles[file] === sha,
    ),
    changedFiles: Object.entries(r.value.artifactHashes)
      .filter(([file, sha]) => sourceFiles[file] !== sha)
      .map(([file]) => file),
    ok: r.value.ok,
    results: r.value.results.map((result) => ({
      candidate: result.candidate,
      status: result.status,
      signal: result.signal,
      error: result.error,
      counts: result.output?.counts ?? null,
      inputSha256: result.output?.sha256 ?? null,
      stderr: result.stderr.slice(-3000),
    })),
  });
}
const hosts = host.value.receipts
  .filter((r) => !["pack", "install"].includes(r.id))
  .map((r) => ({
    id: r.id,
    passed: r.expected ?? (r.exit !== undefined ? r.exit === 0 : r.ok),
    exit: r.exit ?? null,
    sourceMatches: hostSourceMatches,
  }));
const ledger = {
  schemaVersion: 1,
  date: new Date().toISOString(),
  scope: "CO-A November 14 amendment qualification; no storage decision",
  featureCap: 200000,
  requiredSizes: [10000, 100000, 200000],
  fixedSeeds: [11, 23, 37, 51, 71],
  provenance: {
    importedCommit: "b88c129a64641071672996e94638a05dcb53fe03",
    subtree: "48728748ac59409ca8f446b2e5fbf82cbc84f740",
    archiveSha256: "2905b6f26e60b2bb85034451d4e4aa8907523eff29308793eb84ae0f8042ebfa",
    liveAndGitSourceLedger: {
      path: "provenance-amended.json",
      sha256: hash(await readFile(join(root, "provenance-amended.json"))),
    },
    historicalAcquisition: {
      path: acquisition.path,
      sha256: acquisition.sha256,
      verified: acquisition.value.acquisitionVerified,
      failedPrerequisites: acquisition.value.failedPrerequisites,
    },
  },
  sourceFiles,
  installed: {
    path: host.path,
    sha256: host.sha256,
    tarballSha256: host.value.tarballSha256,
    hosts,
    changedFiles: requiredHostFiles
      .filter(([file, sha]) => host.value.hashes[file] !== sha)
      .map(([file]) => file),
  },
  capacities,
  candidates: [
    ...candidates,
    {
      id: "TS-arrow",
      options: {},
      engine: "apache-arrow@17.0.0",
      canonicalOwner: "Arrow tagged payload and coordinate/query vectors",
      remainingJS: "validation, fingerprints, indexes, reconstruction, geometry",
    },
    {
      id: "TS-parquet-db",
      options: {},
      engine: "@duckdb/duckdb-wasm@1.32.0 / DuckDB v1.4.3 / EH",
      variants: ["node-bun-worker-local-extension", "browser-worker-local-http-extension"],
      threads: 1,
      canonicalOwner: "Parquet views",
      remainingJS: "validation, fingerprints, reconstruction, geometry",
    },
  ].map((candidate) => ({
    ...candidate,
    configurationSha256: hash(JSON.stringify(candidate)),
    performanceWinner: false,
    permittedWorkloads: "only passed exact-host/input/source receipts; no inferred capacity",
  })),
  gates: {
    fullContract: "available-host literal/oracle corpus; see installed receipt",
    storedOperations: "real Arrow vectors and Parquet-backed SQL, no canonical row mirror",
    persistedMapping:
      "canonical validation and projection/citation consistency; input byte detachment",
    nativeSafari: "blocked: macOS host unavailable",
    acquisition: "blocked: historical external receipts unavailable",
    representative:
      "blocked: locked approval and canonical conversion receipts unavailable; raw/capture bytes verified separately",
    capacity:
      "partial: inspect per-run sizes/profiles/candidates; full five-seed matrix outstanding",
    memory:
      "partial: capability probes only; controlled process-tree retained/peak instrumentation unavailable",
    decision: "CO-D #38; no winner selected",
  },
  allHostQualified: false,
  applicationMemoryQualified: false,
  handoffReady: false,
  performanceWinner: null,
  finalMeasurement: false,
};
await writeFile(resolve(output), JSON.stringify(ledger, null, 2) + "\n", { flag: "wx" });
console.log(
  JSON.stringify({
    output: resolve(output),
    hosts,
    capacities: capacities.map((r) => ({
      features: r.features,
      profile: r.profile,
      ok: r.ok,
      sourceMatches: r.sourceMatches,
    })),
    handoffReady: false,
  }),
);
