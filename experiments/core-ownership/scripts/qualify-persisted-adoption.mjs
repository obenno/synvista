import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../dist/index.js";
import { fingerprint } from "../dist/fingerprint.js";
import { generateDataset, generateRequests } from "../consumers/generate.mjs";
import { planCapacity } from "../consumers/benchmark-input.mjs";
import { unwrap } from "../consumers/assert.mjs";
import {
  createArrowFileCandidate,
  createPagedArrowFileCandidate,
  createParquetFileCandidate,
} from "../adapters/storage-node.mjs";
import { runBounded, resourcePolicy } from "./capacity-process.mjs";

const root = fileURLToPath(new URL("../", import.meta.url)),
  contractVersion = 2,
  cases = [
    [100_000, "balanced"],
    [100_000, "evidence-heavy"],
    [200_000, "balanced"],
    [200_000, "evidence-heavy"],
  ],
  candidates = ["TS-row-optimized", "Arrow-paged", "Parquet-relational"],
  persistedCandidates = candidates.slice(1),
  seed = 11;

const measure = async (operation) => {
  const started = performance.now(),
    value = await operation();
  return { value, wallMs: performance.now() - started };
};

const summarizeInventory = (inventory) =>
  inventory
    ? {
        canonicalOwner: inventory.canonicalOwner ?? null,
        construction: inventory.construction ?? null,
        engine: inventory.engine ?? null,
        stores: inventory.stores ?? null,
        indexes: inventory.indexes ?? null,
        memoryContract: inventory.memoryContract ?? null,
        queryScratch: inventory.queryScratch ?? null,
        storage: inventory.storage
          ? {
              type: inventory.storage.type,
              format: inventory.storage.format,
              files: inventory.storage.files?.length ?? null,
              retainedSerializedBytes: inventory.storage.retainedSerializedBytes,
              decodedWorkingSet: inventory.storage.decodedWorkingSet,
            }
          : null,
        databaseMemory: inventory.memory
          ? {
              wasmCommittedBytes: inventory.memory.wasmCommittedBytes,
              worker: inventory.memory.worker,
            }
          : null,
        timings: inventory.timings ?? null,
      }
    : null;

const executePrepared = async (api, prepared, request) => {
  const count5 = await measure(async () => {
      let value;
      for (let i = 0; i < 5; i++) value = unwrap(await api.countRegions(prepared, request));
      return value;
    }),
    inspection = await measure(async () => {
      const selection = unwrap(await api.selectRegionHandle(prepared, request));
      try {
        return unwrap(await api.inspectSelection(selection));
      } finally {
        await api.disposeSelection(selection);
      }
    }),
    inventory = api.allocationInventory
      ? summarizeInventory(unwrap(await api.allocationInventory(prepared)))
      : null;
  return {
    count5Ms: count5.wallMs,
    inspectionMs: inspection.wallMs,
    counts: count5.value,
    inspectionFingerprint: fingerprint(inspection.value),
    inventory,
    finalMemory: process.memoryUsage(),
  };
};

const mode = process.argv[2];
if (mode === "--resident-worker") {
  const [featuresText, profile] = process.argv.slice(3),
    features = Number(featuresText);
  planCapacity(features, profile, seed);
  const input = generateDataset({ features, profile, seed }),
    request = generateRequests(input)[3],
    preparation = await measure(() =>
      unwrap(
        core.prepareDataset(input, {
          construction: "dense",
          stores: {
            coordinates: "typed",
            indexes: "typed",
            adjacency: "typed",
            selections: "typed",
          },
        }),
      ),
    ),
    prepared = preparation.value;
  try {
    console.log(
      JSON.stringify({
        contractVersion,
        features,
        profile,
        seed,
        candidate: "TS-row-optimized",
        preparationMs: preparation.wallMs,
        ...(await executePrepared(core, prepared, request)),
      }),
    );
  } finally {
    core.disposePrepared(prepared);
  }
} else if (mode === "--persist-worker") {
  const [featuresText, profile, candidate, tempRoot] = process.argv.slice(3),
    features = Number(featuresText);
  planCapacity(features, profile, seed);
  if (!persistedCandidates.includes(candidate))
    throw new Error("Unknown persisted qualification candidate");
  await mkdir(tempRoot, { recursive: true });
  const input = generateDataset({ features, profile, seed }),
    request = generateRequests(input)[3],
    writer =
      candidate === "Arrow-paged"
        ? createArrowFileCandidate({ tempRoot })
        : createParquetFileCandidate({ tempRoot }),
    persistence = await measure(() => writer.persistFiles(input, join(tempRoot, "source"))),
    manifest = unwrap(persistence.value);
  await writeFile(join(tempRoot, "manifest.json"), JSON.stringify(manifest) + "\n");
  await writeFile(join(tempRoot, "request.json"), JSON.stringify(request) + "\n");
  console.log(
    JSON.stringify({
      contractVersion,
      features,
      profile,
      seed,
      candidate,
      persistenceMs: persistence.wallMs,
      persistedBytes: manifest.files.reduce((bytes, file) => bytes + file.byteLength, 0),
      finalMemory: process.memoryUsage(),
    }),
  );
} else if (mode === "--persisted-worker") {
  const [featuresText, profile, candidate, tempRoot] = process.argv.slice(3),
    features = Number(featuresText);
  planCapacity(features, profile, seed);
  if (!persistedCandidates.includes(candidate))
    throw new Error("Unknown persisted qualification candidate");
  const manifest = JSON.parse(await readFile(join(tempRoot, "manifest.json"), "utf8")),
    request = JSON.parse(await readFile(join(tempRoot, "request.json"), "utf8")),
    api =
      candidate === "Arrow-paged"
        ? createPagedArrowFileCandidate({ tempRoot })
        : createParquetFileCandidate({ tempRoot }),
    preparation = await measure(async () => unwrap(await api.loadFiles(manifest))),
    prepared = preparation.value;
  try {
    console.log(
      JSON.stringify({
        contractVersion,
        features,
        profile,
        seed,
        candidate,
        preparationMs: preparation.wallMs,
        persistedBytes: manifest.files.reduce((bytes, file) => bytes + file.byteLength, 0),
        ...(await executePrepared(api, prepared, request)),
      }),
    );
  } finally {
    await api.disposePrepared(prepared);
  }
} else {
  const destination = resolve(process.argv[2] ?? "/data/tmp/opencode/synvista-persisted-adoption");
  await mkdir(destination, { recursive: true });
  const results = [];
  const runWorker = (workerMode, args) =>
    runBounded(
      [
        `--max-old-space-size=${resourcePolicy.nodeOldSpaceMiB}`,
        fileURLToPath(import.meta.url),
        workerMode,
        ...args,
      ],
      { cwd: root },
    );
  for (const [features, profile] of cases)
    for (const candidate of candidates) {
      const resultPath = join(destination, `${features}-${profile}-${candidate}.json`);
      try {
        const previous = JSON.parse(await readFile(resultPath, "utf8"));
        if (
          previous.contractVersion === contractVersion &&
          previous.features === features &&
          previous.profile === profile &&
          previous.seed === seed &&
          previous.candidate === candidate
        ) {
          results.push(previous);
          continue;
        }
      } catch {
        // Missing or incompatible partial receipt: run the cell.
      }
      let result;
      if (candidate === "TS-row-optimized") {
        const run = await runWorker("--resident-worker", [String(features), profile]);
        result = {
          contractVersion,
          features,
          profile,
          seed,
          candidate,
          status: run.status,
          signal: run.signal,
          error: run.error?.message ?? null,
          observedPeakBytes: run.observedPeakBytes,
          processWallSeconds: run.processWallSeconds,
          output: run.status === 0 ? JSON.parse(run.stdout) : null,
          stderr: run.stderr,
          resourceObservation: run.resourceObservation,
        };
      } else {
        const candidateRoot = join(destination, `${features}-${profile}-${candidate}-artifacts`);
        await rm(candidateRoot, { recursive: true, force: true });
        const persisted = await runWorker("--persist-worker", [
          String(features),
          profile,
          candidate,
          candidateRoot,
        ]);
        let executed = null;
        if (persisted.status === 0)
          executed = await runWorker("--persisted-worker", [
            String(features),
            profile,
            candidate,
            candidateRoot,
          ]);
        result = {
          contractVersion,
          features,
          profile,
          seed,
          candidate,
          status: executed?.status ?? persisted.status,
          signal: executed?.signal ?? persisted.signal,
          error: executed?.error?.message ?? persisted.error?.message ?? null,
          observedPeakBytes: executed?.observedPeakBytes ?? null,
          processWallSeconds: executed?.processWallSeconds ?? null,
          output:
            persisted.status === 0 && executed?.status === 0
              ? {
                  ...JSON.parse(executed.stdout),
                  persistence: JSON.parse(persisted.stdout),
                }
              : null,
          stderr: [persisted.stderr, executed?.stderr].filter(Boolean).join("\n"),
          resourceObservation: executed?.resourceObservation ?? null,
          persistenceObservation: {
            status: persisted.status,
            signal: persisted.signal,
            error: persisted.error?.message ?? null,
            observedPeakBytes: persisted.observedPeakBytes,
            processWallSeconds: persisted.processWallSeconds,
            resourceObservation: persisted.resourceObservation,
          },
        };
        await rm(candidateRoot, { recursive: true, force: true });
      }
      results.push(result);
      await writeFile(resultPath, JSON.stringify(result, null, 2) + "\n");
    }
  const decisions = [];
  for (const [features, profile] of cases) {
    const rows = results.filter((row) => row.features === features && row.profile === profile),
      baseline = rows.find((row) => row.candidate === "TS-row-optimized");
    for (const row of rows.filter((entry) => entry !== baseline)) {
      const completed = baseline?.status === 0 && row.status === 0,
        parity =
          completed &&
          JSON.stringify(baseline.output.counts) === JSON.stringify(row.output.counts) &&
          baseline.output.inspectionFingerprint === row.output.inspectionFingerprint,
        speedBenefit = parity ? baseline.output.count5Ms / row.output.count5Ms : null,
        memoryBenefit = parity ? baseline.observedPeakBytes / row.observedPeakBytes : null,
        openCostRatio = parity ? row.output.preparationMs / baseline.output.preparationMs : null,
        adopt = parity && (speedBenefit >= 1.25 || memoryBenefit >= 1.25);
      decisions.push({
        features,
        profile,
        candidate: row.candidate,
        completed,
        parity,
        speedBenefit,
        memoryBenefit,
        openCostRatio,
        adopt,
      });
    }
  }
  const receipt = {
    contractVersion,
    generatedAt: new Date().toISOString(),
    scope:
      "fresh sequential bounded processes; persisted serialization and resident canonical input are isolated from certified open/query RSS; compares certified open, five exact counts, bounded inspection, and sampled process-tree RSS against TS-row-optimized on 100k/200k balanced/evidence-heavy seed 11; exact count and bounded-inspection parity are mandatory; candidate qualification requires >=1.25x controlled count speed or >=1.25x sampled RSS benefit",
    seed,
    resourcePolicy,
    results,
    decisions,
    adoptionQualified: decisions.length === 8 && decisions.every((decision) => decision.adopt),
  };
  await writeFile(join(destination, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
  console.log(JSON.stringify({ receipt: join(destination, "receipt.json"), ...receipt }, null, 2));
  if (!receipt.adoptionQualified) process.exitCode = 2;
}
