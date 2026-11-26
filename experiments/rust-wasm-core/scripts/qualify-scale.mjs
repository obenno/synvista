import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SCALE_MODES,
  SCALE_CELL_SCHEMA_VERSION,
  SCALE_DIAGNOSTIC_CELL,
  SCALE_CELL_TIMEOUT_MS,
  SCALE_FEATURE_CAP,
  SCALE_PROFILES,
  SCALE_QUALIFICATION_SCHEMA_VERSION,
  SCALE_REQUIRED_BUILD_FILES,
  SCALE_REQUIRED_SOURCE_FILES,
  SCALE_REQUIRED_TOOLCHAIN_IDS,
  SCALE_BINDING_KEYS,
  SCALE_SEEDS,
  SCALE_SELECTED_OPTIONS,
  SCALE_SIZES,
  SCALE_WORKER_SCHEMA_VERSION,
  assertDevelopmentSourceManifest,
  assertScaleInfeasibilityReceipt,
  assertScaleQualificationReceipt,
  canonicalJsonSha256,
  developmentSourceFiles,
  finalizeScaleCellReceipt,
  hashManifest,
  writeScaleQualificationReceipt,
  writeScaleInfeasibilityReceipt,
} from "./freeze-contract.mjs";
import { captureRustBuildProvenance, verifyRustBuildProvenance } from "./rust-build-provenance.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const repository = resolve(root, "../..");
const destination = resolve(process.argv[2] ?? join(root, ".local/scale-qualification-01"));
const worker = process.argv[2] === "--worker";
const onlyCell = process.env.CO_B_SCALE_ONLY_CELL
  ? (() => {
      const [features, profile, seed, mode] = process.env.CO_B_SCALE_ONLY_CELL.split(":");
      const cell = { features: Number(features), profile, seed: Number(seed), mode };
      if (
        !SCALE_SIZES.includes(cell.features) ||
        !SCALE_PROFILES.includes(cell.profile) ||
        !SCALE_SEEDS.includes(cell.seed) ||
        !SCALE_MODES.includes(cell.mode)
      )
        throw new Error("CO_B_SCALE_ONLY_CELL must identify one frozen matrix cell");
      return cell;
    })()
  : null;
const qualificationLimit = onlyCell
  ? { kind: "cell", cell: onlyCell }
  : process.env.CO_B_SCALE_ONLY_SIZE
    ? (() => {
        const features = Number(process.env.CO_B_SCALE_ONLY_SIZE);
        if (!SCALE_SIZES.includes(features))
          throw new Error("CO_B_SCALE_ONLY_SIZE must be one frozen matrix size");
        return { kind: "size", features };
      })()
    : null;
const developmentSourceManifestPath = process.env.CO_B_DEVELOPMENT_SOURCE_MANIFEST
  ? resolve(process.env.CO_B_DEVELOPMENT_SOURCE_MANIFEST)
  : null;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const selectedOptions = SCALE_SELECTED_OPTIONS;
const allowedDirtyPaths = new Set(
  (process.env.CO_B_ALLOW_DIRTY_PATHS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);
const normalizedDirtyPaths = (stdout) =>
  stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3))
    .map((path) => (path.includes(" -> ") ? path.split(" -> ").at(-1) : path))
    .sort();
const trackedComparatorFiles = () => {
  const result = spawnSync(
    "git",
    ["--no-replace-objects", "ls-files", "experiments/core-ownership"],
    {
      cwd: repository,
      encoding: "utf8",
      timeout: 30_000,
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (result.status !== 0)
    throw new Error("Could not inventory selected TypeScript comparator source");
  return result.stdout.split("\n").filter(Boolean);
};
const unwrap = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
};
const isSha256 = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const isGitCommit = (value) => typeof value === "string" && /^[0-9a-f]{40,64}$/.test(value);
const identifyTool = async (id, command, args, executable) => {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  let executablePath = null;
  for (const candidate of isAbsolute(executable ?? command)
    ? [executable ?? command]
    : (process.env.PATH ?? "")
        .split(delimiter)
        .map((directory) => join(directory, executable ?? command))) {
    try {
      executablePath = await realpath(candidate);
      await readFile(executablePath);
      break;
    } catch {
      executablePath = null;
    }
  }
  const executableSha256 = executablePath ? sha256(await readFile(executablePath)) : null;
  return {
    id,
    command: [command, ...args],
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error?.message ?? null,
    version: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim(),
    executablePath,
    executableSha256,
  };
};
if (worker) {
  const [, featuresText, profile, seedText, mode, bindingsText] = process.argv.slice(2);
  const features = Number(featuresText);
  const seed = Number(seedText);
  if (!SCALE_SIZES.includes(features)) throw new Error("Unsupported scale");
  if (!SCALE_PROFILES.includes(profile)) throw new Error("Unsupported profile");
  if (!SCALE_SEEDS.includes(seed)) throw new Error("Unsupported fixed seed");
  if (!SCALE_MODES.includes(mode)) throw new Error("Unsupported qualification mode");
  const bindings = JSON.parse(bindingsText);
  if (
    !bindings ||
    typeof bindings !== "object" ||
    Array.isArray(bindings) ||
    JSON.stringify(Object.keys(bindings).sort()) !==
      JSON.stringify(SCALE_BINDING_KEYS.slice().sort()) ||
    !isGitCommit(bindings.implementationCommit) ||
    !isSha256(bindings.sourceTreeSha256) ||
    !isSha256(bindings.rustBuildProvenanceManifestSha256) ||
    !isSha256(bindings.wasmSha256) ||
    typeof bindings.nodeExecutablePath !== "string" ||
    bindings.nodeExecutablePath.length === 0 ||
    !isSha256(bindings.nodeExecutableSha256)
  )
    throw new Error("Scale worker is missing source/build bindings");
  const workerCommit = spawnSync("git", ["--no-replace-objects", "rev-parse", "HEAD"], {
    cwd: repository,
    encoding: "utf8",
  });
  if (workerCommit.status !== 0 || workerCommit.stdout.trim() !== bindings.implementationCommit)
    throw new Error("Scale worker implementation commit does not match the frozen binding");
  const workerSourceTreeSha256 = hashManifest(
    await Promise.all(
      SCALE_REQUIRED_SOURCE_FILES.map(async (path) => [
        path,
        sha256(await readFile(join(repository, path))),
      ]),
    ),
  );
  if (workerSourceTreeSha256 !== bindings.sourceTreeSha256)
    throw new Error("Scale worker source bytes do not match the frozen binding");
  const effectiveNodePath = await realpath(process.execPath);
  if (
    effectiveNodePath !== bindings.nodeExecutablePath ||
    sha256(await readFile(effectiveNodePath)) !== bindings.nodeExecutableSha256
  )
    throw new Error("Scale worker Node executable does not match the frozen runtime binding");
  const { createCoreWithStats } = await import("../dist/src/index.js");
  const { generateDataset, generateRequests, inventory } =
    await import("../../core-ownership/consumers/generate.mjs");
  const { sessionRevision } = await import("../../core-ownership/consumers/session-contract.mjs");
  const wasm = await readFile(new URL("../dist/core.wasm", import.meta.url));
  if (sha256(wasm) !== bindings.wasmSha256)
    throw new Error("Scale worker Wasm bytes do not match the frozen build binding");
  const workerRustBuildProvenance = await captureRustBuildProvenance({ root, build: true });
  if (workerRustBuildProvenance.manifestSha256 !== bindings.rustBuildProvenanceManifestSha256)
    throw new Error("Scale worker Rust build provenance does not match the frozen binding");
  const runtime = await createCoreWithStats(wasm);
  const data = generateDataset({ features, profile, seed });
  const requests = generateRequests(data);
  const inputInventory = inventory(data);
  const expectedInventory = {
    assemblies: 1,
    sequences: 1,
    annotationSets: 2,
    features,
    anchorPairs: features * (profile === "balanced" ? 0.5 : 1.5),
    observations:
      features * (profile === "balanced" ? 0.5 : 1.5) * (profile === "balanced" ? 2 : 4),
    blocks: features * (profile === "balanced" ? 0.01 : 0.02),
    memberships: features * (profile === "balanced" ? 0.6 : 2),
    sources: 2,
    sourceGroups: 2,
    sourceMappings: 2,
    scoreDefinitions: 1,
  };
  if (
    JSON.stringify(inputInventory) !== JSON.stringify(expectedInventory) ||
    features > SCALE_FEATURE_CAP
  )
    throw new Error("Generated input violates the frozen feature cap");
  const callerJson = JSON.stringify(data);
  const callerJsonCodeUnits = callerJson.length;
  const callerJsonUtf8Bytes = Buffer.byteLength(callerJson);
  const before = unwrap(runtime.memoryStats());
  let result;
  if (mode === "lifecycle") {
    const prepared = unwrap(runtime.core.prepareDataset(data, selectedOptions));
    const region = unwrap(runtime.core.selectRegionHandle(prepared, requests[3]));
    const block = unwrap(runtime.core.selectBlockHandle(prepared, data.blocks[0].id));
    const retained = unwrap(runtime.memoryStats());
    const regionCounts = unwrap(runtime.core.selectionCounts(region));
    const blockMaterialized = unwrap(runtime.core.materializeBlockSelection(block));
    unwrap(runtime.core.disposePrepared(prepared));
    const afterPreparedRelease = unwrap(runtime.memoryStats());
    const retainedRegionCounts = unwrap(runtime.core.selectionCounts(region));
    const retainedBlockMaterialized = unwrap(runtime.core.materializeBlockSelection(block));
    unwrap(runtime.core.disposeSelection(region));
    unwrap(runtime.core.disposeSelection(block));
    const disposed = unwrap(runtime.memoryStats());
    result = {
      regionCounts,
      blockMaterializedCounts: {
        pairs: blockMaterialized.pairs.length,
        observations: blockMaterialized.observations.length,
        memberships: blockMaterialized.memberships.length,
      },
      retainedRegionCounts,
      retainedBlockMaterializedCounts: {
        pairs: retainedBlockMaterialized.pairs.length,
        observations: retainedBlockMaterialized.observations.length,
        memberships: retainedBlockMaterialized.memberships.length,
      },
      before,
      retained,
      afterPreparedRelease,
      disposed,
      ownerChecks: {
        oneUniqueRevisionWhileThreeHandles:
          retained.uniqueRevisionOwners === 1 && retained.aggregateRetainedRevisionCopies === 3,
        selectionPinnedAfterPreparedRelease:
          afterPreparedRelease.uniqueRevisionOwners === 1 &&
          afterPreparedRelease.livePreparedHandles === 0 &&
          afterPreparedRelease.liveSelectionHandles === 2,
        logicalOwnersDisposed:
          disposed.uniqueRevisionOwners === 0 &&
          disposed.livePreparedHandles === 0 &&
          disposed.liveSelectionHandles === 0 &&
          disposed.estimatedLiveRustOwnedBytes === 0,
      },
    };
  } else if (mode === "shared-session") {
    const prepared = unwrap(runtime.core.prepareDataset(data, selectedOptions));
    const consumerA = unwrap(runtime.core.selectRegionHandle(prepared, requests[1]));
    const consumerB = unwrap(runtime.core.selectRegionHandle(prepared, requests[3]));
    const blockConsumer = unwrap(
      runtime.core.selectBlockHandle(prepared, data.blocks[Math.min(1, data.blocks.length - 1)].id),
    );
    const retained = unwrap(runtime.memoryStats());
    const consumerACounts = unwrap(runtime.core.selectionCounts(consumerA));
    const consumerBCounts = unwrap(runtime.core.selectionCounts(consumerB));
    const blockMaterialized = unwrap(runtime.core.materializeBlockSelection(blockConsumer));
    unwrap(runtime.core.disposeSelection(consumerB));
    unwrap(runtime.core.disposeSelection(blockConsumer));
    unwrap(runtime.core.disposePrepared(prepared));
    const pinnedByConsumerA = unwrap(runtime.memoryStats());
    const retainedConsumerACounts = unwrap(runtime.core.selectionCounts(consumerA));
    unwrap(runtime.core.disposeSelection(consumerA));
    const disposed = unwrap(runtime.memoryStats());
    result = {
      consumerACounts,
      consumerBCounts,
      retainedConsumerACounts,
      blockMaterializedCounts: {
        pairs: blockMaterialized.pairs.length,
        observations: blockMaterialized.observations.length,
        memberships: blockMaterialized.memberships.length,
      },
      retained,
      pinnedByConsumerA,
      disposed,
      ownerChecks: {
        twoConsumersShareOneRevision:
          retained.uniqueRevisionOwners === 1 &&
          retained.livePreparedHandles === 1 &&
          retained.liveSelectionHandles === 3 &&
          retained.aggregateRetainedRevisionCopies === 4,
        lastConsumerPinsRevision:
          pinnedByConsumerA.uniqueRevisionOwners === 1 &&
          pinnedByConsumerA.livePreparedHandles === 0 &&
          pinnedByConsumerA.liveSelectionHandles === 1 &&
          pinnedByConsumerA.aggregateRetainedRevisionCopies === 1,
        logicalOwnersDisposed:
          disposed.uniqueRevisionOwners === 0 &&
          disposed.livePreparedHandles === 0 &&
          disposed.liveSelectionHandles === 0 &&
          disposed.estimatedLiveRustOwnedBytes === 0,
      },
    };
  } else if (mode === "overlap-history") {
    const history = sessionRevision(data, 1);
    const oldPrepared = unwrap(runtime.core.prepareDataset(data, selectedOptions));
    const oldSelection = unwrap(runtime.core.selectRegionHandle(oldPrepared, requests[2]));
    const newPrepared = unwrap(runtime.core.prepareDataset(history, selectedOptions));
    const newSelection = unwrap(runtime.core.selectRegionHandle(newPrepared, requests[2]));
    const overlap = unwrap(runtime.memoryStats());
    const oldCounts = unwrap(runtime.core.selectionCounts(oldSelection));
    const newCounts = unwrap(runtime.core.selectionCounts(newSelection));
    unwrap(runtime.core.disposePrepared(oldPrepared));
    unwrap(runtime.core.disposePrepared(newPrepared));
    const historyPinned = unwrap(runtime.memoryStats());
    const retainedOldCounts = unwrap(runtime.core.selectionCounts(oldSelection));
    const retainedNewCounts = unwrap(runtime.core.selectionCounts(newSelection));
    unwrap(runtime.core.disposeSelection(oldSelection));
    const newOnly = unwrap(runtime.memoryStats());
    unwrap(runtime.core.disposeSelection(newSelection));
    const disposed = unwrap(runtime.memoryStats());
    result = {
      callerJsonCodeUnitsPerRevision: callerJsonCodeUnits,
      callerJsonUtf8BytesPerRevision: callerJsonUtf8Bytes,
      oldCounts,
      newCounts,
      retainedOldCounts,
      retainedNewCounts,
      overlap,
      historyPinned,
      newOnly,
      disposed,
      ownerChecks: {
        twoDistinctRevisionOwners:
          overlap.uniqueRevisionOwners === 2 &&
          overlap.livePreparedHandles === 2 &&
          overlap.liveSelectionHandles === 2 &&
          overlap.aggregateRetainedRevisionCopies === 4,
        selectionsPinBothHistoricalRevisions:
          historyPinned.uniqueRevisionOwners === 2 &&
          historyPinned.livePreparedHandles === 0 &&
          historyPinned.liveSelectionHandles === 2 &&
          historyPinned.aggregateRetainedRevisionCopies === 2,
        releasingOldHistoryLeavesNewRevision:
          newOnly.uniqueRevisionOwners === 1 &&
          newOnly.livePreparedHandles === 0 &&
          newOnly.liveSelectionHandles === 1,
        logicalOwnersDisposed:
          disposed.uniqueRevisionOwners === 0 &&
          disposed.livePreparedHandles === 0 &&
          disposed.liveSelectionHandles === 0 &&
          disposed.estimatedLiveRustOwnedBytes === 0,
      },
    };
  } else if (mode === "revisions10-retained") {
    let prepared = unwrap(runtime.core.prepareDataset(data, selectedOptions));
    const retainedHistory = [];
    const snapshots = [];
    let maximumLivePreparedHandles = 1;
    let maximumLiveSelectionHandles = 0;
    let maximumUniqueRevisionOwners = 1;
    let maximumAggregateRetainedRevisionCopies = 1;
    for (let revision = 0; revision < 10; revision++) {
      const consumers = [
        unwrap(
          runtime.core.selectRegionHandle(prepared, requests[(revision * 2) % requests.length]),
        ),
        unwrap(
          runtime.core.selectRegionHandle(prepared, requests[(revision * 2 + 1) % requests.length]),
        ),
      ];
      let stats = unwrap(runtime.memoryStats());
      maximumLivePreparedHandles = Math.max(maximumLivePreparedHandles, stats.livePreparedHandles);
      maximumLiveSelectionHandles = Math.max(
        maximumLiveSelectionHandles,
        stats.liveSelectionHandles,
      );
      maximumUniqueRevisionOwners = Math.max(
        maximumUniqueRevisionOwners,
        stats.uniqueRevisionOwners,
      );
      maximumAggregateRetainedRevisionCopies = Math.max(
        maximumAggregateRetainedRevisionCopies,
        stats.aggregateRetainedRevisionCopies,
      );
      if (revision < 9) {
        const candidate = unwrap(
          runtime.core.prepareDataset(sessionRevision(data, revision + 1), selectedOptions),
        );
        stats = unwrap(runtime.memoryStats());
        maximumLivePreparedHandles = Math.max(
          maximumLivePreparedHandles,
          stats.livePreparedHandles,
        );
        maximumLiveSelectionHandles = Math.max(
          maximumLiveSelectionHandles,
          stats.liveSelectionHandles,
        );
        maximumUniqueRevisionOwners = Math.max(
          maximumUniqueRevisionOwners,
          stats.uniqueRevisionOwners,
        );
        maximumAggregateRetainedRevisionCopies = Math.max(
          maximumAggregateRetainedRevisionCopies,
          stats.aggregateRetainedRevisionCopies,
        );
        retainedHistory.push(consumers[0]);
        snapshots.push(unwrap(runtime.core.materializeSelection(consumers[1])));
        unwrap(runtime.core.disposeSelection(consumers[1]));
        if (retainedHistory.length > 3)
          unwrap(runtime.core.disposeSelection(retainedHistory.shift()));
        if (snapshots.length > 3) snapshots.shift();
        unwrap(runtime.core.disposePrepared(prepared));
        prepared = candidate;
        for (const selection of retainedHistory) unwrap(runtime.core.selectionCounts(selection));
      } else {
        unwrap(runtime.core.disposeSelection(consumers[0]));
        unwrap(runtime.core.disposeSelection(consumers[1]));
      }
    }
    const retained = unwrap(runtime.memoryStats());
    unwrap(runtime.core.disposePrepared(prepared));
    for (const selection of retainedHistory) unwrap(runtime.core.disposeSelection(selection));
    const disposed = unwrap(runtime.memoryStats());
    result = {
      revisions: 10,
      callerJsonCodeUnitsPerRevision: callerJsonCodeUnits,
      callerJsonUtf8BytesPerRevision: callerJsonUtf8Bytes,
      retainedCompactSelections: retainedHistory.length,
      retainedMaterializedResults: snapshots.length,
      retainedMaterializedCounts: snapshots.map((snapshot) => ({
        queryFeatures: snapshot.queryFeatures.length,
        subjectFeatures: snapshot.subjectFeatures.length,
        pairs: snapshot.pairs.length,
        observations: snapshot.observations.length,
      })),
      retained,
      disposed,
      maximumLivePreparedHandles,
      maximumLiveSelectionHandles,
      maximumUniqueRevisionOwners,
      maximumAggregateRetainedRevisionCopies,
      ownerChecks: {
        overlapReachedTwoPreparedRevisions: maximumLivePreparedHandles === 2,
        retainedHistoryBoundedToThree: retainedHistory.length === 3 && snapshots.length === 3,
        retainedRevisionOwnersBounded:
          maximumUniqueRevisionOwners <= 5 && maximumAggregateRetainedRevisionCopies <= 7,
        retainedOwnersReportedSeparately:
          retained.livePreparedHandles === 1 &&
          retained.liveSelectionHandles === 3 &&
          retained.uniqueRevisionOwners === 4 &&
          retained.aggregateRetainedRevisionCopies === 4,
        logicalOwnersDisposed:
          disposed.uniqueRevisionOwners === 0 &&
          disposed.livePreparedHandles === 0 &&
          disposed.liveSelectionHandles === 0 &&
          disposed.estimatedLiveRustOwnedBytes === 0,
      },
    };
  } else {
    const prepared = unwrap(runtime.core.prepareDataset(data, selectedOptions));
    const retained = unwrap(runtime.memoryStats());
    const committedBytes = [];
    for (let cycle = 0; cycle < 100; cycle++) {
      const selection = unwrap(
        runtime.core.selectRegionHandle(prepared, requests[cycle % requests.length]),
      );
      unwrap(runtime.core.selectionCounts(selection));
      unwrap(runtime.core.disposeSelection(selection));
      const stats = unwrap(runtime.memoryStats());
      if (
        stats.uniqueRevisionOwners !== 1 ||
        stats.livePreparedHandles !== 1 ||
        stats.liveSelectionHandles !== 0 ||
        stats.aggregateRetainedRevisionCopies !== 1
      )
        throw new Error(`Cycle ${cycle} retained the wrong logical owners`);
      committedBytes.push(stats.wasmCommittedBytes);
    }
    unwrap(runtime.core.disposePrepared(prepared));
    const disposed = unwrap(runtime.memoryStats());
    result = {
      cycles: 100,
      retained,
      committedBytes: {
        first: committedBytes[0],
        last: committedBytes.at(-1),
        maximum: Math.max(...committedBytes),
      },
      disposed,
      ownerChecks: {
        onePreparedOwnerDuringCycles:
          retained.uniqueRevisionOwners === 1 &&
          retained.livePreparedHandles === 1 &&
          retained.liveSelectionHandles === 0 &&
          retained.aggregateRetainedRevisionCopies === 1,
        allSelectionsDisposed: true,
        logicalOwnersDisposed:
          disposed.uniqueRevisionOwners === 0 &&
          disposed.livePreparedHandles === 0 &&
          disposed.liveSelectionHandles === 0 &&
          disposed.estimatedLiveRustOwnedBytes === 0,
      },
    };
  }
  const output = {
    schemaVersion: SCALE_WORKER_SCHEMA_VERSION,
    ok: Object.values(result.ownerChecks).every(Boolean),
    features,
    profile,
    mode,
    seed,
    bindings,
    inventory: inputInventory,
    callerCopies: mode === "overlap-history" ? 2 : mode === "revisions10-retained" ? 10 : 1,
    callerJsonCodeUnits,
    callerJsonUtf8Bytes,
    result,
    runtime: {
      executablePath: effectiveNodePath,
      executableSha256: bindings.nodeExecutableSha256,
    },
    processMemory: process.memoryUsage(),
    note: "process.memoryUsage is development qualification telemetry, not a qualified peak method",
  };
  console.log(JSON.stringify(output));
  process.exit(output.ok ? 0 : 1);
}

await mkdir(destination);
const status = spawnSync("git", ["--no-replace-objects", "status", "--porcelain=v1"], {
  cwd: repository,
  encoding: "utf8",
});
const dirtyPaths = normalizedDirtyPaths(status.stdout);
if (status.status !== 0 || dirtyPaths.some((path) => !allowedDirtyPaths.has(path)))
  throw new Error("CO-B scale qualification requires a clean committed source tree");
const developmentRun = dirtyPaths.length > 0;
if (developmentRun && !developmentSourceManifestPath)
  throw new Error(
    "Dirty scale qualification requires CO_B_DEVELOPMENT_SOURCE_MANIFEST from a prior unchanged-source run.",
  );
const commit = spawnSync("git", ["--no-replace-objects", "rev-parse", "HEAD"], {
  cwd: repository,
  encoding: "utf8",
});
if (commit.status !== 0) throw new Error("Could not identify the implementation commit");
const typescriptExecutable = join(root, "node_modules/typescript/bin/tsc");
const toolchain = await Promise.all([
  identifyTool("rustc", "rustc", ["--version", "--verbose"], null),
  identifyTool("cargo", "cargo", ["--version", "--verbose"], null),
  identifyTool("node", process.execPath, ["--version"], process.execPath),
  identifyTool("npm", "npm", ["--version"], null),
  identifyTool(
    "typescript",
    process.execPath,
    [typescriptExecutable, "--version"],
    typescriptExecutable,
  ),
]);
for (const id of SCALE_REQUIRED_TOOLCHAIN_IDS) {
  const tool = toolchain.find((candidate) => candidate.id === id);
  if (!tool || tool.exitCode !== 0 || !tool.version)
    throw new Error(`Could not identify scale toolchain ${id}`);
}
const build = spawnSync("npm", ["run", "build", "--", "--fresh"], {
  cwd: root,
  encoding: "utf8",
  timeout: 300_000,
  maxBuffer: 64 * 1024 * 1024,
});
if (build.status !== 0) {
  await writeFile(
    join(destination, "build.json"),
    JSON.stringify(
      {
        command: ["npm", "run", "build", "--", "--fresh"],
        exitCode: build.status,
        signal: build.signal,
        stdout: build.stdout,
        stderr: build.stderr,
        error: build.error?.message ?? null,
        bindingsSha256: null,
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  throw new Error("CO-B scale qualification build failed");
}
const rustBuildProvenance = await captureRustBuildProvenance({ root, build: true });
const sourceHashes = Object.fromEntries(
  await Promise.all(
    SCALE_REQUIRED_SOURCE_FILES.map(async (path) => [
      path,
      sha256(await readFile(join(repository, path))),
    ]),
  ),
);
let developmentSourceInventory = null;
let developmentSourceHashes = null;
if (developmentRun) {
  const developmentSourceManifest = JSON.parse(
    await readFile(developmentSourceManifestPath, "utf8"),
  );
  developmentSourceInventory = developmentSourceFiles(trackedComparatorFiles());
  developmentSourceHashes = Object.fromEntries(
    await Promise.all(
      developmentSourceInventory.map(async (path) => [
        path,
        sha256(await readFile(join(repository, path))),
      ]),
    ),
  );
  assertDevelopmentSourceManifest(
    developmentSourceManifest,
    commit.stdout.trim(),
    developmentSourceHashes,
  );
  if (JSON.stringify(dirtyPaths) !== JSON.stringify(developmentSourceManifest.allowedDirtyPaths))
    throw new Error("Partial scale qualification dirty-path inventory changed after freezing.");
}
const committedSourceHashEntries = [];
let committedSourceComplete = true;
for (const path of SCALE_REQUIRED_SOURCE_FILES) {
  const committed = spawnSync(
    "git",
    ["--no-replace-objects", "show", `${commit.stdout.trim()}:${path}`],
    { cwd: repository, encoding: null, timeout: 30_000, maxBuffer: 64 * 1024 * 1024 },
  );
  if (committed.status !== 0) {
    committedSourceComplete = false;
    break;
  }
  committedSourceHashEntries.push([path, sha256(committed.stdout)]);
}
if (!committedSourceComplete && dirtyPaths.length === 0)
  throw new Error("Clean scale source is absent from HEAD");
const sourceCommitTreeSha256 = committedSourceComplete
  ? hashManifest(committedSourceHashEntries)
  : null;
const buildHashes = Object.fromEntries(
  await Promise.all(
    SCALE_REQUIRED_BUILD_FILES.map(async (path) => [
      path,
      sha256(await readFile(join(root, path))),
    ]),
  ),
);
const bindings = Object.freeze({
  implementationCommit: commit.stdout.trim(),
  sourceTreeSha256: hashManifest(Object.entries(sourceHashes)),
  rustBuildProvenanceManifestSha256: rustBuildProvenance.manifestSha256,
  wasmSha256: buildHashes["dist/core.wasm"],
  nodeExecutablePath: toolchain.find(({ id }) => id === "node").executablePath,
  nodeExecutableSha256: toolchain.find(({ id }) => id === "node").executableSha256,
});
await writeFile(
  join(destination, "build.json"),
  JSON.stringify(
    {
      command: ["npm", "run", "build", "--", "--fresh"],
      exitCode: build.status,
      signal: build.signal,
      stdout: build.stdout,
      stderr: build.stderr,
      error: build.error?.message ?? null,
      bindingsSha256: canonicalJsonSha256(bindings),
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
const buildReceiptSha256 = sha256(await readFile(join(destination, "build.json")));
const cells = [];
for (const features of SCALE_SIZES)
  for (const profile of SCALE_PROFILES)
    for (const seed of SCALE_SEEDS)
      for (const mode of SCALE_MODES) {
        const cell = { features, profile, seed, mode };
        if (
          !qualificationLimit ||
          (qualificationLimit.kind === "cell" &&
            JSON.stringify(cell) === JSON.stringify(qualificationLimit.cell)) ||
          (qualificationLimit.kind === "size" && cell.features === qualificationLimit.features)
        )
          cells.push(cell);
      }
const results = [];
for (const [index, cell] of cells.entries()) {
  const args = [
    "--max-old-space-size=6144",
    fileURLToPath(import.meta.url),
    "--worker",
    String(cell.features),
    cell.profile,
    String(cell.seed),
    cell.mode,
    JSON.stringify(bindings),
  ];
  const startedAt = new Date().toISOString();
  const run = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    timeout: SCALE_CELL_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
  });
  let output = null;
  try {
    output = JSON.parse(run.stdout);
  } catch {
    // Preserved as a failed receipt below.
  }
  const receipt = {
    schemaVersion: SCALE_CELL_SCHEMA_VERSION,
    startedAt,
    endedAt: new Date().toISOString(),
    cell,
    command: [process.execPath, ...args],
    runtime: {
      executablePath: bindings.nodeExecutablePath,
      executableSha256: bindings.nodeExecutableSha256,
    },
    exitCode: run.status,
    signal: run.signal,
    stdout: run.stdout,
    stderr: run.stderr,
    error: run.error?.message ?? null,
    errorCode: run.error?.code ?? null,
    output,
    outcome: run.status === 0 && output?.ok === true ? "pass" : "fail",
  };
  finalizeScaleCellReceipt(receipt, cell, bindings);
  const name = `${String(index + 1).padStart(3, "0")}-${cell.features}-${cell.profile}-${cell.seed}-${cell.mode}.json`;
  await writeFile(join(destination, name), JSON.stringify(receipt, null, 2) + "\n", {
    flag: "wx",
  });
  results.push({
    cell,
    outcome: receipt.outcome,
    receipt: name,
    receiptSha256: sha256(await readFile(join(destination, name))),
  });
  console.log(JSON.stringify(results.at(-1)));
}
const summary = {
  schemaVersion: SCALE_QUALIFICATION_SCHEMA_VERSION,
  status: results.every(({ outcome }) => outcome === "pass")
    ? dirtyPaths.length === 0
      ? "pass"
      : "development-pass"
    : "fail",
  implementationCommit: commit.stdout.trim(),
  cleanCommittedTree: dirtyPaths.length === 0,
  approvedDirtyPaths: dirtyPaths,
  toolchain,
  rustBuildProvenance,
  source: {
    hashes: sourceHashes,
    treeSha256: bindings.sourceTreeSha256,
    commitTreeSha256: sourceCommitTreeSha256,
  },
  build: {
    receipt: "build.json",
    receiptSha256: buildReceiptSha256,
    hashes: buildHashes,
    treeSha256: hashManifest(Object.entries(buildHashes)),
    rustBuildProvenanceManifestSha256: rustBuildProvenance.manifestSha256,
    wasmSha256: bindings.wasmSha256,
    bindings,
    receiptBindingsSha256: canonicalJsonSha256(bindings),
  },
  selectedOptions,
  featureCap: SCALE_FEATURE_CAP,
  cellTimeoutMs: SCALE_CELL_TIMEOUT_MS,
  sharedSelfComparisonCountedOnce: true,
  retainedCopiesReportedSeparately: true,
  profiles: SCALE_PROFILES,
  sizes: SCALE_SIZES,
  seeds: SCALE_SEEDS,
  modes: SCALE_MODES,
  cells: results,
  cellsManifestSha256: hashManifest(
    results.map(({ receipt: path, receiptSha256 }) => [path, receiptSha256]),
  ),
  methods: {
    logicalRustOwnership: "operation 19 memoryStats plus exact handle/revision-owner assertions",
    wasmCapacity: "WebAssembly committed pages reported by operation 19",
    processMemory:
      "Node process.memoryUsage development telemetry only; not qualified peak evidence",
    nativeBrowserProcessTree: "not measured by this script; remains a CO-C prerequisite",
    timing: "no decision timing is collected; all November 25 development timings remain excluded",
  },
  finalMeasurement: false,
};
if (developmentRun)
  summary.developmentSourceManifest = {
    path: developmentSourceManifestPath,
    sha256: sha256(await readFile(developmentSourceManifestPath)),
  };
if (qualificationLimit) {
  summary.status = results.every(({ outcome }) => outcome === "pass")
    ? developmentRun
      ? "development-partial-pass"
      : "diagnostic-pass"
    : "fail";
  summary.qualificationLimit = qualificationLimit;
} else if (summary.status === "pass") {
  assertScaleQualificationReceipt(summary, summary.implementationCommit);
}
const summaryPath = join(destination, "scale-qualification.json");
const assertQualificationUnchanged = async () => {
  const finalCommit = spawnSync("git", ["--no-replace-objects", "rev-parse", "HEAD"], {
    cwd: repository,
    encoding: "utf8",
  });
  const finalStatus = spawnSync("git", ["--no-replace-objects", "status", "--porcelain=v1"], {
    cwd: repository,
    encoding: "utf8",
  });
  const finalSourceHashes = Object.fromEntries(
    await Promise.all(
      SCALE_REQUIRED_SOURCE_FILES.map(async (path) => [
        path,
        sha256(await readFile(join(repository, path))),
      ]),
    ),
  );
  const finalBuildHashes = Object.fromEntries(
    await Promise.all(
      SCALE_REQUIRED_BUILD_FILES.map(async (path) => [
        path,
        sha256(await readFile(join(root, path))),
      ]),
    ),
  );
  const finalRustBuildProvenance = await verifyRustBuildProvenance(rustBuildProvenance, {
    root,
    build: true,
  });
  for (const tool of toolchain) {
    const path = await realpath(tool.executablePath);
    if (path !== tool.executablePath || sha256(await readFile(path)) !== tool.executableSha256)
      throw new Error(`Scale toolchain ${tool.id} changed during execution`);
  }
  const finalBuildReceiptSha256 = sha256(await readFile(join(destination, "build.json")));
  const finalDevelopmentSourceManifestSha256 = developmentRun
    ? sha256(await readFile(developmentSourceManifestPath))
    : null;
  const finalDevelopmentSourceInventory = developmentRun
    ? developmentSourceFiles(trackedComparatorFiles())
    : null;
  const finalDevelopmentSourceHashes = developmentRun
    ? Object.fromEntries(
        await Promise.all(
          finalDevelopmentSourceInventory.map(async (path) => [
            path,
            sha256(await readFile(join(repository, path))),
          ]),
        ),
      )
    : null;
  const finalCells = await Promise.all(
    results.map(async ({ receipt: path, ...result }) => ({
      ...result,
      receipt: path,
      receiptSha256: sha256(await readFile(join(destination, path))),
    })),
  );
  if (
    finalCommit.status !== 0 ||
    finalCommit.stdout.trim() !== summary.implementationCommit ||
    finalStatus.status !== 0 ||
    JSON.stringify(normalizedDirtyPaths(finalStatus.stdout)) !== JSON.stringify(dirtyPaths) ||
    JSON.stringify(finalSourceHashes) !== JSON.stringify(sourceHashes) ||
    JSON.stringify(finalBuildHashes) !== JSON.stringify(buildHashes) ||
    JSON.stringify(finalRustBuildProvenance) !== JSON.stringify(rustBuildProvenance) ||
    finalBuildReceiptSha256 !== summary.build.receiptSha256 ||
    (developmentRun &&
      (finalDevelopmentSourceManifestSha256 !== summary.developmentSourceManifest.sha256 ||
        JSON.stringify(finalDevelopmentSourceInventory) !==
          JSON.stringify(developmentSourceInventory) ||
        JSON.stringify(finalDevelopmentSourceHashes) !==
          JSON.stringify(developmentSourceHashes))) ||
    canonicalJsonSha256(finalCells) !== canonicalJsonSha256(results)
  )
    throw new Error("CO-B scale qualification source or evidence changed during execution");
};
let written;
try {
  written = await writeScaleQualificationReceipt(
    summaryPath,
    summary,
    assertQualificationUnchanged,
  );
} catch (error) {
  await rm(summaryPath, { force: true });
  throw error;
}
let infeasibility = null;
const diagnosticResult = results.length === 1 ? results[0] : null;
const diagnosticReceipt =
  diagnosticResult &&
  JSON.stringify(diagnosticResult.cell) === JSON.stringify(SCALE_DIAGNOSTIC_CELL)
    ? JSON.parse(await readFile(join(destination, diagnosticResult.receipt), "utf8"))
    : null;
if (
  summary.cleanCommittedTree &&
  JSON.stringify(qualificationLimit) ===
    JSON.stringify({ kind: "cell", cell: SCALE_DIAGNOSTIC_CELL }) &&
  diagnosticReceipt?.failureClassification === "wasm-capacity-or-allocation-trap"
) {
  const buildArtifact = {
    path: "build.json",
    bytes: (await readFile(join(destination, "build.json"))).byteLength,
    sha256: summary.build.receiptSha256,
  };
  const cellBytes = await readFile(join(destination, diagnosticResult.receipt));
  const cellArtifact = {
    path: diagnosticResult.receipt,
    bytes: cellBytes.byteLength,
    sha256: diagnosticResult.receiptSha256,
  };
  const summaryBytes = await readFile(summaryPath);
  const handoff = {
    schemaVersion: "co-b-wasm32-infeasibility/v1",
    createdAt: new Date().toISOString(),
    status: "blocked",
    scope: "CO-B/CO-C Stage 2 Wasm32 infeasibility handoff",
    implementationCommit: summary.implementationCommit,
    cleanCommittedTree: true,
    diagnosticCell: SCALE_DIAGNOSTIC_CELL,
    selectedOptions,
    featureCap: SCALE_FEATURE_CAP,
    cellTimeoutMs: SCALE_CELL_TIMEOUT_MS,
    workloadUnshortened: true,
    failureClassification: diagnosticReceipt.failureClassification,
    exitCode: diagnosticReceipt.exitCode,
    signal: diagnosticReceipt.signal,
    errorCode: diagnosticReceipt.errorCode,
    error: diagnosticReceipt.error,
    stderrSha256: sha256(Buffer.from(diagnosticReceipt.stderr)),
    sourceTreeSha256: summary.source.treeSha256,
    sourceCommitTreeSha256: summary.source.commitTreeSha256,
    rustBuildProvenanceManifestSha256: summary.rustBuildProvenance.manifestSha256,
    wasmSha256: summary.build.wasmSha256,
    nodeExecutablePath: summary.build.bindings.nodeExecutablePath,
    nodeExecutableSha256: summary.build.bindings.nodeExecutableSha256,
    summarySha256: written.sha256,
    artifacts: {
      summary: {
        path: "scale-qualification.json",
        bytes: summaryBytes.byteLength,
        sha256: written.sha256,
      },
      build: buildArtifact,
      cell: cellArtifact,
    },
    reproduction: {
      cwd: "experiments/rust-wasm-core",
      environment: {
        CO_B_SCALE_ONLY_CELL: `${SCALE_DIAGNOSTIC_CELL.features}:${SCALE_DIAGNOSTIC_CELL.profile}:${SCALE_DIAGNOSTIC_CELL.seed}:${SCALE_DIAGNOSTIC_CELL.mode}`,
      },
      command: ["npm", "run", "qualify:scale", "--", "<new-exclusive-directory>"],
    },
    nativeRustMaySubstitute: false,
    parityEquivalentSuccess: false,
    freezeBAuthorized: false,
    productionMigrationAuthorized: false,
    finalMeasurement: false,
  };
  assertScaleInfeasibilityReceipt(handoff, summary, diagnosticReceipt);
  const handoffPath = join(destination, "wasm32-infeasibility.json");
  const assertHandoffUnchanged = async () => {
    await assertQualificationUnchanged();
    if (
      sha256(await readFile(summaryPath)) !== written.sha256 ||
      sha256(await readFile(join(destination, buildArtifact.path))) !== buildArtifact.sha256 ||
      sha256(await readFile(join(destination, cellArtifact.path))) !== cellArtifact.sha256
    )
      throw new Error("CO-B Wasm32 infeasibility evidence changed during handoff creation");
  };
  const handoffWritten = await writeScaleInfeasibilityReceipt(
    handoffPath,
    handoff,
    assertHandoffUnchanged,
  );
  infeasibility = { receipt: handoffPath, sha256: handoffWritten.sha256 };
}
console.log(
  JSON.stringify({
    receipt: summaryPath,
    status: summary.status,
    cells: results.length,
    sha256: written.sha256,
    infeasibility,
  }),
);
process.exitCode = summary.status === "fail" ? 1 : 0;
