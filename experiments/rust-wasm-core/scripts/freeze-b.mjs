import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  FREEZE_SCHEMA_VERSION,
  assertArtifactUnchanged,
  assertArtifactsUnchanged,
  assertEffortEstimateReceipt,
  assertHostPolicyReceipt,
  assertMemoryMethodsReceipt,
  assertRepresentativeEvidence,
  assertScaleBuildReceipt,
  assertScaleCellReceipt,
  assertScaleQualificationReceipt,
  assertThresholdPolicyReceipt,
  assertTypeScriptComparatorReceipt,
  writeFreezeBReceipt,
} from "./freeze-contract.mjs";
import { assertQualificationReceipt, assertSafariReceipt } from "./qualification-contract.mjs";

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
const typeScriptComparatorPath = process.env.CO_C_TYPESCRIPT_COMPARATOR
  ? resolve(process.env.CO_C_TYPESCRIPT_COMPARATOR)
  : null;
const thresholdPolicyPath = process.env.CO_C_THRESHOLD_POLICY
  ? resolve(process.env.CO_C_THRESHOLD_POLICY)
  : null;
const scaleQualificationPath = process.env.CO_B_SCALE_QUALIFICATION
  ? resolve(process.env.CO_B_SCALE_QUALIFICATION)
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
const requireBoundReceipt = async (path, receipt, schemaVersion, label) => {
  const absolute = await realpath(path);
  requireCondition((await lstat(absolute)).isFile(), `${label} is not a regular file.`);
  const bytes = await readFile(absolute);
  requireCondition(
    receipt?.schemaVersion === schemaVersion &&
      receipt.ok === true &&
      receipt.preOutcome === true &&
      receipt.outcomeBlind === true &&
      receipt.implementationCommit === implementationCommit,
    `${label} is not an exact, successful, outcome-blind receipt bound to this implementation.`,
  );
  return { path: absolute, bytes: bytes.byteLength, sha256: sha256(bytes) };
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
requireCondition(
  typeScriptComparatorPath,
  "Set CO_C_TYPESCRIPT_COMPARATOR to the built/packed selected TypeScript comparator receipt.",
);
requireCondition(
  thresholdPolicyPath,
  "Set CO_C_THRESHOLD_POLICY to the independently approved pre-outcome threshold-policy receipt.",
);
requireCondition(
  scaleQualificationPath,
  "Set CO_B_SCALE_QUALIFICATION to the clean committed five-seed lifecycle receipt.",
);

const qualification = await readJson(qualificationPath);
const safariReceipt = await readJson(safariReceiptPath);
const memoryMethods = await readJson(memoryMethodsPath);
const hostPolicy = await readJson(hostPolicyPath);
const effortEstimate = await readJson(effortEstimatePath);
const typeScriptComparator = await readJson(typeScriptComparatorPath);
const thresholdPolicy = await readJson(thresholdPolicyPath);
const scaleQualification = await readJson(scaleQualificationPath);
const qualificationArtifact = await externalArtifact(qualificationPath);
const safariArtifact = await externalArtifact(safariReceiptPath);
const comparatorArtifact = await externalArtifact(typeScriptComparatorPath);
const comparatorTarballArtifact = await externalArtifact(typeScriptComparator.tarball);
const thresholdArtifact = await externalArtifact(thresholdPolicyPath);
const scaleArtifact = await externalArtifact(scaleQualificationPath);
const thresholdApprovalEvidenceArtifact = await externalArtifact(
  resolve(thresholdPolicy.approvalEvidencePath),
);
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
const representativeManifest = await readJson(
  join(representativeDirectory, expectedRepresentative.manifest.path),
);
const representativeApproval = await readJson(representativeApprovalPath);
const representativeManifestBytes = await readFile(
  join(representativeDirectory, expectedRepresentative.manifest.path),
);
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
requireCondition(
  sha256(representativeManifestBytes) === expectedRepresentative.manifest.sha256,
  "Representative manifest SHA-256 mismatch.",
);
assertRepresentativeEvidence(
  representativeManifest,
  representativeApproval,
  expectedRepresentative,
  representative,
);

const qualifiedTarball = await externalArtifact(qualification.tarball);
assertQualificationReceipt(qualification);
requireCondition(
  qualifiedTarball.sha256 === qualification.tarballSha256,
  "CO-B qualification tarball changed after qualification.",
);
const packagedWasmSha256 = qualification.installedWasmSha256;
assertSafariReceipt(safariReceipt, qualification);
requireCondition(
  safariReceipt.bindings.qualificationReceiptSha256 === qualificationArtifact.sha256,
  "Native Safari receipt does not bind the exact CO-B qualification receipt file.",
);
requireCondition(
  qualification.source.commit === implementationCommit,
  "CO-B qualification does not bind the current clean implementation commit.",
);
assertTypeScriptComparatorReceipt(typeScriptComparator);
assertThresholdPolicyReceipt(thresholdPolicy, implementationCommit);
requireCondition(
  thresholdApprovalEvidenceArtifact.sha256 === thresholdPolicy.approvalEvidenceSha256,
  "Threshold policy approval evidence changed after approval.",
);
assertScaleQualificationReceipt(scaleQualification, implementationCommit, {
  sourceTreeSha256: qualification.source.treeSha256,
  wasmSha256: qualification.installedWasmSha256,
  rustBuildProvenanceManifestSha256: qualification.rustBuildProvenance.manifestSha256,
});
const scaleBuildReceipt = await readJson(
  resolve(scaleQualificationPath, "..", scaleQualification.build.receipt),
);
const scaleBuildReceiptArtifact = await externalArtifact(
  resolve(scaleQualificationPath, "..", scaleQualification.build.receipt),
);
requireCondition(
  scaleQualification.build.receiptSha256 === scaleBuildReceiptArtifact.sha256,
  "Scale qualification build receipt changed after qualification.",
);
assertScaleBuildReceipt(scaleBuildReceipt, scaleQualification);
const scaleBindings = {
  ...scaleQualification.build.bindings,
};
const scaleCellArtifacts = [];
for (const cell of scaleQualification.cells) {
  const cellPath = resolve(scaleQualificationPath, "..", cell.receipt);
  const cellBytes = await readFile(cellPath);
  requireCondition(
    sha256(cellBytes) === cell.receiptSha256,
    `Scale qualification cell changed after qualification: ${cell.receipt}.`,
  );
  assertScaleCellReceipt(JSON.parse(cellBytes.toString("utf8")), cell.cell, scaleBindings);
  scaleCellArtifacts.push({
    path: cellPath,
    bytes: cellBytes.byteLength,
    sha256: cell.receiptSha256,
  });
}
requireCondition(
  typeScriptComparator.sourceCommit === implementationCommit,
  "Selected TypeScript comparator does not bind the current implementation commit.",
);
requireCondition(
  comparatorTarballArtifact.sha256 === typeScriptComparator.tarballSha256,
  "Selected TypeScript comparator tarball changed after qualification.",
);
requireCondition(
  comparatorArtifact.sha256 === sha256(await readFile(typeScriptComparatorPath)),
  "Selected TypeScript comparator receipt changed during Freeze B validation.",
);
assertMemoryMethodsReceipt(memoryMethods, implementationCommit);
const memoryMethodsArtifact = await requireBoundReceipt(
  memoryMethodsPath,
  memoryMethods,
  "co-c-memory-methods/v1",
  "Memory-method receipt",
);
assertHostPolicyReceipt(hostPolicy, implementationCommit);
const hostPolicyArtifact = await requireBoundReceipt(
  hostPolicyPath,
  hostPolicy,
  "co-c-host-policy/v1",
  "Host/machine policy receipt",
);
requireCondition(
  JSON.stringify(hostPolicy.memoryAdoptionAbsoluteFloorBytesByInput) ===
    JSON.stringify(thresholdPolicy.policy.rustMemoryAdoption.absoluteFloorBytesByInput),
  "Host policy memory floors do not match the independently approved threshold policy.",
);
assertEffortEstimateReceipt(effortEstimate, implementationCommit);
const effortEstimateArtifact = await requireBoundReceipt(
  effortEstimatePath,
  effortEstimate,
  "co-c-effort-estimate/v1",
  "Effort estimate receipt",
);
requireCondition(
  thresholdArtifact.sha256 === sha256(await readFile(thresholdPolicyPath)),
  "Threshold-policy receipt changed during Freeze B validation.",
);
requireCondition(
  scaleArtifact.sha256 === sha256(await readFile(scaleQualificationPath)),
  "Scale qualification summary changed during Freeze B validation.",
);

const recheckExternalArtifact = async (initial, label) =>
  assertArtifactUnchanged(initial, await externalArtifact(initial.path), label);
await recheckExternalArtifact(qualificationArtifact, "CO-B qualification receipt");
await recheckExternalArtifact(safariArtifact, "Native Safari receipt");
await recheckExternalArtifact(comparatorArtifact, "Selected TypeScript comparator receipt");
await recheckExternalArtifact(thresholdArtifact, "Threshold-policy receipt");
await recheckExternalArtifact(scaleArtifact, "Scale qualification summary");
await recheckExternalArtifact(memoryMethodsArtifact, "Memory-method receipt");
await recheckExternalArtifact(hostPolicyArtifact, "Host/machine policy receipt");
await recheckExternalArtifact(effortEstimateArtifact, "Effort-estimate receipt");
for (const [name, initial] of Object.entries(representative))
  await recheckExternalArtifact(initial, `Representative ${name}`);

const selectedTypeScriptArtifacts = typeScriptComparator.artifacts;
requireCondition(
  Array.isArray(selectedTypeScriptArtifacts) && selectedTypeScriptArtifacts.length > 0,
  "TypeScript comparator receipt has no frozen artifacts.",
);

const extractionDirectory = await mkdtemp(join(tmpdir(), "co-b-qualified-package-"));
try {
  const extract = spawnSync("tar", ["-xzf", qualifiedTarball.path, "-C", extractionDirectory], {
    cwd: repository,
    encoding: "utf8",
  });
  requireCondition(extract.status === 0, extract.stderr || "Qualified tarball extraction failed.");
  const extractedPackage = join(extractionDirectory, "package");
  const qualifiedPackageArtifacts = await Promise.all(
    [
      "dist/core.wasm",
      "dist/src/index.js",
      "dist/src/index.d.ts",
      "dist/src/types.d.ts",
      "dist/src/wire.js",
      "contract/authority.json",
      "contract/generated.ts",
      "src/index.ts",
      "src/types.ts",
      "src/wire.ts",
      "scripts/qualification-contract.mjs",
      "scripts/freeze-development-source.mjs",
      "scripts/freeze-contract.mjs",
      "scripts/qualify-scale.mjs",
      "scripts/freeze-typescript-comparator.mjs",
      "scripts/freeze-b.mjs",
      "package.json",
    ].map(async (path) => {
      const absolute = join(extractedPackage, path);
      const bytes = await readFile(absolute);
      return { packagePath: path, bytes: bytes.byteLength, sha256: sha256(bytes) };
    }),
  );
  requireCondition(
    qualifiedPackageArtifacts.find(({ packagePath }) => packagePath === "dist/core.wasm")
      ?.sha256 === packagedWasmSha256,
    "Qualified tarball Wasm does not match the qualification receipt.",
  );

  const artifacts = await Promise.all(
    [
      "experiments/rust-wasm-core/rust/lib.rs",
      "experiments/rust-wasm-core/rust/native.rs",
      "experiments/rust-wasm-core/src/index.ts",
      "experiments/rust-wasm-core/src/types.ts",
      "experiments/rust-wasm-core/src/wire.ts",
      "experiments/rust-wasm-core/contract/authority.json",
      "experiments/rust-wasm-core/package-lock.json",
      "experiments/rust-wasm-core/package.json",
      "experiments/rust-wasm-core/BOUNDARY.md",
      "experiments/rust-wasm-core/QUALIFICATION.md",
      "experiments/rust-wasm-core/CO-C-FREEZE-B.md",
    ].map(artifact),
  );
  const finalArtifacts = await Promise.all(artifacts.map(({ path }) => artifact(path)));
  assertArtifactsUnchanged(
    artifacts,
    finalArtifacts,
    "Freeze B committed-source artifact inventory",
  );
  const finalQualifiedPackageArtifacts = await Promise.all(
    qualifiedPackageArtifacts.map(async ({ packagePath }) => {
      const bytes = await readFile(join(extractedPackage, packagePath));
      return { packagePath, bytes: bytes.byteLength, sha256: sha256(bytes) };
    }),
  );
  requireCondition(
    JSON.stringify(finalQualifiedPackageArtifacts) === JSON.stringify(qualifiedPackageArtifacts),
    "Freeze B extracted qualified-package artifact inventory changed during validation.",
  );
  requireCondition(
    git("rev-parse", "HEAD") === implementationCommit && git("status", "--porcelain=v1") === "",
    "Freeze B implementation source changed during validation.",
  );
  const freeze = {
    schemaVersion: FREEZE_SCHEMA_VERSION,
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
    selectedTypeScriptComparator: {
      receipt: comparatorArtifact,
      ...typeScriptComparator,
    },
    artifacts,
    qualifiedPackageArtifacts,
    rustBuildProvenance: {
      hostQualification: qualification.rustBuildProvenance,
      scaleQualification: scaleQualification.rustBuildProvenance,
    },
    executionTrees: {
      selectedTypeScript: typeScriptComparator.executionTrees,
    },
    qualification: {
      receipt: qualificationArtifact,
      tarball: qualifiedTarball,
      packagedWasmSha256,
      nativeSafariReceipt: safariArtifact,
      scale: {
        receipt: scaleArtifact,
        ...scaleQualification,
      },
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
        generator:
          selectedTypeScriptArtifacts.find((entry) =>
            (entry.path ?? entry.packagePath ?? "").endsWith("consumers/generate.mjs"),
          ) ?? typeScriptComparator.generator,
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
    hostPolicyReceipt: hostPolicyArtifact,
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
      provenance: {
        receipt: thresholdArtifact,
        ...thresholdPolicy,
      },
      ...thresholdPolicy.policy,
    },
    memory: { receipt: memoryMethodsArtifact, ...memoryMethods },
    effortEstimate: { receipt: effortEstimateArtifact, ...effortEstimate },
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

  const assertFreezeInputsUnchanged = async () => {
    await recheckExternalArtifact(qualificationArtifact, "CO-B qualification receipt");
    await recheckExternalArtifact(safariArtifact, "Native Safari receipt");
    await recheckExternalArtifact(comparatorArtifact, "Selected TypeScript comparator receipt");
    await recheckExternalArtifact(
      comparatorTarballArtifact,
      "Selected TypeScript comparator tarball",
    );
    await recheckExternalArtifact(thresholdArtifact, "Threshold-policy receipt");
    await recheckExternalArtifact(scaleArtifact, "Scale qualification summary");
    await recheckExternalArtifact(memoryMethodsArtifact, "Memory-method receipt");
    await recheckExternalArtifact(hostPolicyArtifact, "Host/machine policy receipt");
    await recheckExternalArtifact(effortEstimateArtifact, "Effort-estimate receipt");
    await recheckExternalArtifact(qualifiedTarball, "CO-B qualified tarball");
    await recheckExternalArtifact(
      thresholdApprovalEvidenceArtifact,
      "Threshold-policy approval evidence",
    );
    await recheckExternalArtifact(scaleBuildReceiptArtifact, "Scale qualification build receipt");
    for (const [name, initial] of Object.entries(representative))
      await recheckExternalArtifact(initial, `Representative ${name}`);
    for (const [index, initial] of scaleCellArtifacts.entries())
      await recheckExternalArtifact(
        initial,
        `Scale qualification cell ${scaleQualification.cells[index].receipt}`,
      );
    const currentArtifacts = await Promise.all(artifacts.map(({ path }) => artifact(path)));
    assertArtifactsUnchanged(
      artifacts,
      currentArtifacts,
      "Freeze B committed-source artifact inventory",
    );
    const currentQualifiedPackageArtifacts = await Promise.all(
      qualifiedPackageArtifacts.map(async ({ packagePath }) => {
        const bytes = await readFile(join(extractedPackage, packagePath));
        return { packagePath, bytes: bytes.byteLength, sha256: sha256(bytes) };
      }),
    );
    requireCondition(
      JSON.stringify(currentQualifiedPackageArtifacts) ===
        JSON.stringify(qualifiedPackageArtifacts),
      "Freeze B extracted qualified-package artifact inventory changed during validation.",
    );
    requireCondition(
      git("rev-parse", "HEAD") === implementationCommit && git("status", "--porcelain=v1") === "",
      "Freeze B implementation source changed during validation.",
    );
  };
  const written = await writeFreezeBReceipt(output, freeze, assertFreezeInputsUnchanged);
  console.log(
    JSON.stringify({
      output,
      relativeOutput: relative(repository, output),
      file: basename(output),
      sha256: written.sha256,
      implementationCommit,
      artifacts: artifacts.length,
    }),
  );
} finally {
  await rm(extractionDirectory, { recursive: true, force: true });
}
