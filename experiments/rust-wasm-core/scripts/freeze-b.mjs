import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const repository = resolve(root, "../..");
const output = resolve(process.argv[2] ?? join(root, ".local/freeze-b.json"));
const qualificationPath = process.env.CO_B_QUALIFICATION
  ? resolve(process.env.CO_B_QUALIFICATION)
  : null;
const safariReceiptPath = process.env.CO_B_SAFARI_RECEIPT
  ? resolve(process.env.CO_B_SAFARI_RECEIPT)
  : null;
const representativeDirectory = process.env.CO_C_REPRESENTATIVE_DIR
  ? resolve(process.env.CO_C_REPRESENTATIVE_DIR)
  : null;
const representativeApprovalPath = process.env.CO_C_REPRESENTATIVE_APPROVAL
  ? resolve(process.env.CO_C_REPRESENTATIVE_APPROVAL)
  : null;
const memoryMethodsPath = process.env.CO_C_MEMORY_METHODS
  ? resolve(process.env.CO_C_MEMORY_METHODS)
  : null;
const hostPolicyPath = process.env.CO_C_HOST_POLICY ? resolve(process.env.CO_C_HOST_POLICY) : null;
const effortEstimatePath = process.env.CO_C_EFFORT_ESTIMATE
  ? resolve(process.env.CO_C_EFFORT_ESTIMATE)
  : null;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const requireCondition = (condition, message) => {
  if (!condition) throw new Error(message);
};
const git = (...args) => {
  const result = spawnSync("git", ["--no-replace-objects", ...args], {
    cwd: repository,
    encoding: "utf8",
  });
  requireCondition(result.status === 0, result.stderr || `git ${args.join(" ")} failed`);
  return result.stdout.trim();
};
const artifact = async (path) => {
  const absolute = resolve(repository, path);
  const bytes = await readFile(absolute);
  return { path, bytes: bytes.byteLength, sha256: sha256(bytes) };
};
const externalArtifact = async (path) => {
  const bytes = await readFile(path);
  return { path, bytes: bytes.byteLength, sha256: sha256(bytes) };
};
const artifactFromGit = (commit, path) => {
  const result = spawnSync("git", ["--no-replace-objects", "show", `${commit}:${path}`], {
    cwd: repository,
    encoding: null,
  });
  requireCondition(result.status === 0, result.stderr?.toString() || `Missing ${commit}:${path}`);
  return { commit, path, bytes: result.stdout.byteLength, sha256: sha256(result.stdout) };
};

const implementationCommit = git("rev-parse", "HEAD");
requireCondition(
  git("status", "--porcelain=v1") === "",
  "Freeze B requires a clean committed working tree.",
);
requireCondition(qualificationPath, "Set CO_B_QUALIFICATION to the final CO-B qualification.json.");
requireCondition(
  safariReceiptPath,
  "Set CO_B_SAFARI_RECEIPT to the completed native Safari qualification receipt.",
);
requireCondition(
  representativeDirectory,
  "Set CO_C_REPRESENTATIVE_DIR to the approved hash-pinned representative directory.",
);
requireCondition(
  representativeApprovalPath,
  "Set CO_C_REPRESENTATIVE_APPROVAL to the original hash-pinned local-study approval.",
);
requireCondition(
  memoryMethodsPath,
  "Set CO_C_MEMORY_METHODS to the qualified memory-method receipt.",
);
requireCondition(hostPolicyPath, "Set CO_C_HOST_POLICY to the frozen host/machine policy receipt.");
requireCondition(
  effortEstimatePath,
  "Set CO_C_EFFORT_ESTIMATE to the pre-outcome effort estimate.",
);

const qualification = await readJson(qualificationPath);
const safariReceipt = await readJson(safariReceiptPath);
const memoryMethods = await readJson(memoryMethodsPath);
const hostPolicy = await readJson(hostPolicyPath);
const effortEstimate = await readJson(effortEstimatePath);
const requiredHostKeys = [
  "bunPacked",
  "bunDirectTs",
  "nodePacked",
  "chrome",
  "firefox",
  "nativeSafari",
];
for (const key of requiredHostKeys) {
  requireCondition(hostPolicy.hosts?.[key], `Host policy is missing ${key}.`);
}
for (const key of [
  "balanced100k",
  "evidenceHeavy100k",
  "balanced200k",
  "evidenceHeavy200k",
  "representative",
]) {
  requireCondition(
    Number.isSafeInteger(hostPolicy.memoryAdoptionAbsoluteFloorBytesByInput?.[key]) &&
      hostPolicy.memoryAdoptionAbsoluteFloorBytesByInput[key] > 0,
    `Host policy is missing a positive memory adoption floor for ${key}.`,
  );
}
for (const key of ["capacityBudgets", "representativeBudgets", "balanced200kBudgets"]) {
  requireCondition(hostPolicy[key], `Host policy is missing ${key}.`);
}
for (const key of ["processTreeRss", "managedMemory", "wasmAndRust", "nativeProcess"]) {
  requireCondition(memoryMethods.methods?.[key], `Memory-method receipt is missing ${key}.`);
}
const expectedRepresentative = {
  dataset: {
    path: "dataset.json",
    bytes: 68_620_821,
    sha256: "eba678ff692fec58daf8b4523b5f6e7409fb1ba3b782cfbd4f26c336be40f9b7",
  },
  report: {
    path: "report.json",
    bytes: 24_230_836,
    sha256: "cbafd4e330488efeb73b41b4528ec70289f45f7378ca12aca55f8a58a76c9079",
  },
  manifest: {
    path: "manifest.json",
    sha256: "76547443b6e6d0aec4444ea0e757c3dead259bdc5b6ad58cc53b4bb448d2f584",
  },
  approval: {
    path: representativeApprovalPath,
    sha256: "45b94a2be4d7a85ae26522e1d8b86f6b3b2f27896b31ae318f72b4d9a478bf7c",
  },
};
const representative = {};
for (const [name, expected] of Object.entries(expectedRepresentative)) {
  const path = name === "approval" ? expected.path : join(representativeDirectory, expected.path);
  const actual = await externalArtifact(path);
  requireCondition(actual.sha256 === expected.sha256, `Representative ${name} SHA-256 mismatch.`);
  if (expected.bytes !== undefined)
    requireCondition(
      actual.bytes === expected.bytes,
      `Representative ${name} byte count mismatch.`,
    );
  representative[name] = actual;
}

const qualifiedTarball = await externalArtifact(qualification.tarball);
requireCondition(
  qualifiedTarball.sha256 === qualification.tarballSha256,
  "CO-B qualification tarball changed after qualification.",
);
const packagedWasmSha256 = qualification.installedWasmSha256;
requireCondition(
  safariReceipt.tarballSha256 === qualification.tarballSha256,
  "Native Safari did not use the final qualified CO-B tarball.",
);
requireCondition(
  safariReceipt.wasmSha256 === packagedWasmSha256,
  "Native Safari did not use the final qualified CO-B Wasm bytes.",
);
requireCondition(
  safariReceipt.ok === true && safariReceipt.nativeSafari === true,
  "Native Safari receipt does not record a passing actual Safari run.",
);
requireCondition(memoryMethods.ok === true, "Memory-method receipt is not qualified.");
requireCondition(hostPolicy.ok === true, "Host/machine policy receipt is not qualified.");
requireCondition(effortEstimate.preOutcome === true, "Effort estimate is not marked pre-outcome.");

const selectedTypeScriptPaths = [
  "experiments/core-ownership/src/core.ts",
  "experiments/core-ownership/src/numeric.ts",
  "experiments/core-ownership/consumers/generate.mjs",
  "experiments/core-ownership/consumers/corpus.mjs",
  "experiments/core-ownership/consumers/sessions.mjs",
  "experiments/core-ownership/consumers/literals.mjs",
  "experiments/core-ownership/CONTRACT.md",
  "experiments/core-ownership/STORES.md",
];
const selectedTypeScriptCommit = "4bae00304269e16d1813346b8d294161e587e3c2";
const selectedTypeScriptArtifacts = selectedTypeScriptPaths.map((path) =>
  artifactFromGit(selectedTypeScriptCommit, path),
);

const artifacts = await Promise.all(
  [
    "experiments/rust-wasm-core/rust/lib.rs",
    "experiments/rust-wasm-core/rust/native.rs",
    "experiments/rust-wasm-core/src/index.ts",
    "experiments/rust-wasm-core/src/types.ts",
    "experiments/rust-wasm-core/src/wire.ts",
    "experiments/rust-wasm-core/contract/authority.json",
    "experiments/rust-wasm-core/dist/core.wasm",
    "experiments/rust-wasm-core/target/release/native-core-check",
    "experiments/rust-wasm-core/package-lock.json",
    "experiments/rust-wasm-core/package.json",
    "experiments/rust-wasm-core/BOUNDARY.md",
    "experiments/rust-wasm-core/QUALIFICATION.md",
  ].map(artifact),
);
const freeze = {
  version: 2,
  frozenAt: new Date().toISOString(),
  scope: "CO-C Freeze B; frozen before any admitted comparative outcome",
  implementation: {
    commit: implementationCommit,
    cleanCommittedTree: true,
    integrationBase: "c698fd33bdd405177c962f97915445e523979f22",
  },
  selectedDesign: {
    id: "TS-row-optimized",
    stage1SelectedCommit: "c698fd33bdd405177c962f97915445e523979f22",
    stage1MeasuredCommit: "4bae00304269e16d1813346b8d294161e587e3c2",
    stage1SuiteSha256: "0966101c06f71909285efb8c220d0f6388048fa142c41ee68ee4e9d3f96adbba",
    configurationSha256: "a99ba8cf6aeaeed0d953882648ae3824c44b1496fbb9986cbe21fa1af9bdea45",
    options: {
      construction: "dense",
      ownership: "rows",
      stores: {
        coordinates: "typed",
        indexes: "typed",
        adjacency: "typed",
        selections: "typed",
      },
    },
  },
  selectedTypeScriptArtifacts,
  artifacts,
  qualification: {
    receipt: await externalArtifact(qualificationPath),
    tarball: qualifiedTarball,
    packagedWasmSha256,
    nativeSafariReceipt: await externalArtifact(safariReceiptPath),
  },
  cap: {
    maximumFeaturesPerDatasetRevision: 200_000,
    sharedSelfComparisonCountedOnce: true,
    aggregateRetainedCopiesReportedSeparately: true,
    overCapRequestsFailBeforeExecution: true,
  },
  inputs: {
    synthetic: {
      sizes: [10_000, 100_000, 200_000],
      profiles: ["balanced", "evidence-heavy"],
      seeds: [11, 23, 37, 51, 71],
      generator: selectedTypeScriptArtifacts.find((entry) =>
        entry.path.endsWith("consumers/generate.mjs"),
      ),
    },
    representative: {
      datasetId: "co-a-shinysyn-t03-full-local",
      counts: { features: 58_489, blocks: 140, anchorPairs: 37_891, observations: 60_564 },
      artifacts: representative,
      permittedUse: "local study only; no public redistribution permission established",
      subsetPolicy: "none; approved full representative is below the 200000-feature cap",
    },
    adversarial: "complete independent literal/oracle corpus plus direct malformed-wire corpus",
  },
  operations: ["V", "P", "S", "Q", "I", "B", "R", "L", "lookup", "detail"],
  operationDefinitions:
    "CO #33 completed-work table; useful output and independent oracle remain outside primary timers",
  sessions: {
    primary: "Interactive100",
    Short: "fresh module/init + P + S + B + two L + release",
    Interactive100: "setup then 40Q/25I/20B/10R/5L + release",
    Reuse1000: "Interactive100 trace repeated ten times",
    Revisions10:
      "ten revisions, 20 actions/revision, two consumers, old revision live until commit",
  },
  hosts: hostPolicy,
  runtimePolicy: {
    concurrency: 1,
    threads: 1,
    samePortableCompiledBytesAcrossBunNode: true,
    sameWasmBytesAcrossAllWasmHosts: true,
    pairedFreshRuntimeBlocks: 10,
    permittedIncreaseToBlocks: 20,
    increaseOnlyFromNonDecisionPilot: true,
    pairedOrders: "both TS→Rust and Rust→TS within each fixed-seed stratum",
    syntheticSeedsReceiveEqualWeight: true,
    warmCallsPerClass: 200,
    distinctRegionRequests: 120,
    startupAndBridgeCharged: true,
  },
  statistics: {
    independentUnit: "paired fresh-runtime block",
    resampling: "whole blocks within fixed-seed strata with equal seed weight",
    family: "all predeclared primary speed, retained-memory and peak-memory contrasts",
    adjustedFamilyAlpha: 0.05,
    stopping: "no outcome-driven optional stopping; inadequate precision is inconclusive",
    readback: "independent raw-sample readback recomputes every decision-bearing statistic",
  },
  budgets: {
    balanced100k: {
      initializationPreparationSummaryMedianMs: 2_000,
      queryInspectionBlockLookupP95Ms: 100,
      layoutP95Ms: 100,
      broadRegionP95Ms: 500,
      preparedRetainedIncrementBytes: 512 * 1024 * 1024,
      preparationTwoRevisionPeakIncrementBytes: 1024 * 1024 * 1024,
    },
    machineCapacity: hostPolicy.capacityBudgets,
    representative: hostPolicy.representativeBudgets,
    balanced200k: hostPolicy.balanced200kBudgets,
  },
  thresholds: {
    rustSpeedAdoption: {
      adjustedLowerRelativeSaving: 0.2,
      adjustedLowerAbsoluteSavingMs: 100,
      session: "Interactive100",
    },
    rustMemoryAdoption: {
      adjustedLowerRelativeSaving: 0.25,
      absoluteFloorBytesByInput: hostPolicy.memoryAdoptionAbsoluteFloorBytesByInput,
    },
    preparationBenefit: { adjustedLowerRelativeSaving: 0.2, absoluteSavingMs: 100 },
    taskBenefit: {
      adjustedLowerRelativeSaving: 0.2,
      absoluteSavingMs: 1,
      approvedSessionRelativeSaving: 0.1,
      approvedSessionAbsoluteSavingMs: 100,
    },
    memoryBenefit100k: { adjustedLowerRelativeSaving: 0.2, absoluteSavingBytes: 32 * 1024 * 1024 },
    speedChoiceMemoryNonRegression: {
      relativeUpperRegression: 0.1,
      absoluteBytes: 16 * 1024 * 1024,
    },
    memoryChoiceLatencyNonRegression: {
      relativeUpperRegression: 0.1,
      perActionAbsoluteMs: 1,
      perSessionAbsoluteMs: 20,
    },
  },
  memory: memoryMethods,
  effortEstimate,
  excludedEvidence: {
    developmentSmoke: {
      status: "excluded",
      reason: "unfrozen, uncontrolled, no admitted schedule/memory methods/readback",
      observedAt: "2026-11-25",
      mayEnterDecisionStatistics: false,
    },
    stage1Timings: {
      status: "historical-context-only",
      reason: "selected TypeScript is rerun in this same campaign",
      mayReplaceStage2Control: false,
    },
  },
  finalOutcomePrerequisites: {
    nativeSafari: true,
    approvedRepresentative: true,
    qualifiedMemoryMethods: true,
    independentReadback: true,
    allRequiredHosts: true,
  },
};

await writeFile(output, JSON.stringify(freeze, null, 2) + "\n", { flag: "wx" });
console.log(
  JSON.stringify({
    output,
    relativeOutput: relative(repository, output),
    file: basename(output),
    sha256: sha256(await readFile(output)),
    implementationCommit,
    artifacts: artifacts.length,
  }),
);
