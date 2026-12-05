import { createHash } from "node:crypto";
import {
  SCALE_REQUIRED_SOURCE_FILES,
  assertDevelopmentSourceManifest,
  assertRustBuildProvenance,
  writeJsonWithFinalIntegrity,
} from "./freeze-contract.mjs";

export { assertDevelopmentSourceManifest, writeJsonWithFinalIntegrity };

export const writeHostQualificationReceipt = (output, value, verify) =>
  writeJsonWithFinalIntegrity(output, value, verify, "CO-B host qualification receipt");

export const QUALIFICATION_SCHEMA_VERSION = "co-b-qualification/v2";
export const SAFARI_RECEIPT_SCHEMA_VERSION = "co-b-native-safari-receipt/v1";
export const PACKAGE_ROOT = "node_modules/@synvista-experiment/rust-wasm-core/";
export const REQUIRED_QUALIFICATION_LANES = Object.freeze([
  "git-status",
  "git-rev-parse",
  "rustc-version",
  "cargo-version",
  "node-version",
  "npm-version",
  "bun-version",
  "npm-dependency-tree",
  "fresh-build",
  "pack",
  "independent-install",
  "node-packed-esm",
  "bun-packed-esm",
  "bun-direct-ts",
  "installed-positive-types",
  "installed-unsuppressed-negative-types",
  "installed-direct-source-types",
  "chrome-installed",
  "firefox-installed",
]);
export const REQUIRED_PACKAGE_FILES = Object.freeze([
  "dist/contract/generated.d.ts",
  "dist/contract/generated.js",
  "dist/core.wasm",
  "dist/src/index.d.ts",
  "dist/src/index.js",
  "dist/src/types.d.ts",
  "dist/src/types.js",
  "dist/src/wire.d.ts",
  "dist/src/wire.js",
  "contract/authority.json",
  "contract/generated.ts",
  "scripts/freeze-development-source.mjs",
  "scripts/qualification-contract.mjs",
  "scripts/freeze-contract.mjs",
  "scripts/qualify-scale.mjs",
  "scripts/rust-build-provenance.mjs",
  "scripts/freeze-typescript-comparator.mjs",
  "scripts/freeze-b.mjs",
  "src/index.ts",
  "src/types.ts",
  "src/wire.ts",
  "BOUNDARY.md",
  "QUALIFICATION.md",
  "CO-C-FREEZE-B.md",
  "README.md",
  "LICENSE",
  "package.json",
]);
export const REQUIRED_HARNESS_FILES = Object.freeze([
  "package-lock.json",
  "run.mjs",
  "run.ts",
  "browser.html",
  "consumer.ts",
  "consumer-negative.ts",
  "tsconfig.json",
  "tsconfig.negative.json",
  "tsconfig.source.json",
  "literals.mjs",
  "assert.mjs",
  "test/fixtures.mjs",
  "test/oracle.mjs",
]);
export const REQUIRED_TOOLCHAIN_FIELDS = Object.freeze(["rustc", "cargo", "node", "npm", "bun"]);
export const REQUIRED_RUNTIME_IDS = Object.freeze(["node", "bun", "chrome", "firefox"]);
export const REQUIRED_LITERAL_GROUPS = Object.freeze([
  "independent-full-values",
  "invalid-atomic",
  "lifecycle",
  "self",
  "diagnostic-boundaries",
  "G1",
  "G3",
  "G4",
  "G5",
  "G6",
  "G7",
]);
export const REQUIRED_SOURCE_BUILD_FILES = SCALE_REQUIRED_SOURCE_FILES;

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const isSha256 = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
export const isGitCommit = (value) => typeof value === "string" && /^[0-9a-f]{40,64}$/.test(value);
export const hashManifest = (entries) =>
  sha256(
    Buffer.from(
      entries
        .slice()
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([path, digest]) => `${path}\0${digest}\n`)
        .join(""),
    ),
  );

const requireCondition = (condition, message) => {
  if (!condition) throw new Error(message);
};
const lanePassed = (lane) =>
  lane.id === "installed-unsuppressed-negative-types"
    ? lane.expectedErrorsObserved === true
    : lane.ok !== undefined
      ? lane.ok === true
      : lane.exitCode === 0;
const receiptDigest = (lane) =>
  sha256(
    Buffer.from(
      JSON.stringify({
        id: lane.id,
        command: lane.command,
        cwd: lane.cwd,
        exitCode: lane.exitCode,
        signal: lane.signal ?? null,
        stdout: lane.stdout ?? "",
        stderr: lane.stderr ?? "",
        error: lane.error ?? null,
        ok: lane.ok ?? null,
        reason: lane.reason ?? null,
        userAgent: lane.userAgent ?? null,
        groups: lane.groups ?? null,
        expectedErrorsObserved: lane.expectedErrorsObserved ?? null,
      }),
    ),
  );

const exactObjectKeys = (value, required) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  JSON.stringify(Object.keys(value).sort()) === JSON.stringify(required.slice().sort());

const runtimeIdentityDigest = (runtime) =>
  sha256(
    Buffer.from(
      JSON.stringify({
        id: runtime.id,
        laneId: runtime.laneId,
        command: runtime.command,
        launcherPath: runtime.launcherPath,
        launcherSha256: runtime.launcherSha256,
        launcherKind: runtime.launcherKind,
        effectiveExecutablePath: runtime.effectiveExecutablePath,
        effectiveExecutableSha256: runtime.effectiveExecutableSha256,
        effectiveExecutableKind: runtime.effectiveExecutableKind,
        version: runtime.version,
        versionStderr: runtime.versionStderr ?? null,
        observedUserAgent: runtime.observedUserAgent ?? null,
      }),
    ),
  );

export const runtimeIdentityManifestSha256 = (runtimes) =>
  hashManifest(runtimes.map((runtime) => [runtime.id, runtimeIdentityDigest(runtime)]));

const normalizedPackageFiles = (files) =>
  files
    .map(({ path, size, mode }) => ({ path, size, mode }))
    .sort((left, right) => left.path.localeCompare(right.path));
export const installedHashKey = (path) => {
  const installedPrefix = path.startsWith("dist/")
    ? "installed-dist/"
    : path.startsWith("src/")
      ? "direct-source/"
      : path.startsWith("contract/")
        ? "installed-contract/"
        : path.startsWith("scripts/")
          ? "installed-scripts/"
          : "installed-root/";
  return `${installedPrefix}${
    installedPrefix === "installed-root/" ? path : path.slice(path.indexOf("/") + 1)
  }`;
};

export const packageManifestSha256 = (name, version, files) =>
  sha256(
    Buffer.from(
      JSON.stringify({
        name,
        version,
        files: normalizedPackageFiles(files),
      }),
    ),
  );
const assertLiteralLane = (lane, id) => {
  let payload = null;
  if (lane.ok !== undefined) {
    payload = lane;
  } else {
    try {
      payload = JSON.parse(lane.stdout);
    } catch {
      // Reported by the condition below.
    }
  }
  requireCondition(
    payload?.ok === true &&
      JSON.stringify(payload.groups) === JSON.stringify(REQUIRED_LITERAL_GROUPS),
    `CO-B qualification lane ${id} did not prove the complete literal corpus.`,
  );
};

export function assertQualificationReceipt(receipt) {
  requireCondition(
    receipt?.schemaVersion === QUALIFICATION_SCHEMA_VERSION,
    "CO-B qualification has an unsupported schemaVersion.",
  );
  requireCondition(receipt.status === "pass", "CO-B qualification is not successful.");
  requireCondition(
    isGitCommit(receipt.source?.commit) &&
      receipt.source?.cleanCommittedTree === true &&
      Array.isArray(receipt.source?.approvedDirtyPaths) &&
      receipt.source.approvedDirtyPaths.length === 0,
    "CO-B qualification is not bound to one clean implementation commit.",
  );
  requireCondition(
    assertRustBuildProvenance(receipt.rustBuildProvenance, "CO-B qualification") &&
      receipt.build?.rustBuildProvenanceManifestSha256 ===
        receipt.rustBuildProvenance.manifestSha256 &&
      receipt.build?.cargoAndDistWasmSame === true &&
      receipt.build?.hashes &&
      typeof receipt.build.hashes === "object" &&
      !Array.isArray(receipt.build.hashes) &&
      Object.keys(receipt.build.hashes).length > 0 &&
      Object.entries(receipt.build.hashes).every(
        ([path, digest]) => path.startsWith("dist/") && isSha256(digest),
      ) &&
      receipt.build.treeSha256 === hashManifest(Object.entries(receipt.build.hashes)) &&
      receipt.build.hashes["dist/core.wasm"] === receipt.build?.distWasm?.sha256 &&
      isSha256(receipt.build?.cargoWasm?.sha256) &&
      receipt.build.cargoWasm.sha256 === receipt.build?.distWasm?.sha256 &&
      receipt.build.cargoWasm.sha256 === receipt.installedWasmSha256 &&
      isSha256(receipt.build?.nativeBinary?.sha256),
    "CO-B qualification build or packaged binary bindings are incomplete.",
  );
  requireCondition(
    typeof receipt.tarball === "string" && receipt.tarball.length > 0,
    "CO-B qualification is missing its tarball path.",
  );
  for (const field of REQUIRED_TOOLCHAIN_FIELDS) {
    const tool = receipt.toolchain?.[field];
    const lane = receipt.receipts?.find(({ id }) => id === `${field}-version`);
    requireCondition(
      tool &&
        typeof tool.stdout === "string" &&
        tool.stdout.length > 0 &&
        Array.isArray(tool.command) &&
        tool.command.length > 0 &&
        typeof tool.executablePath === "string" &&
        tool.executablePath.length > 0 &&
        isSha256(tool.executableSha256) &&
        lane?.exitCode === 0 &&
        JSON.stringify(tool.command) === JSON.stringify(lane.command) &&
        tool.stdout === (lane.stdout ?? "") &&
        (tool.stderr ?? "") === (lane.stderr ?? ""),
      `CO-B qualification toolchain identity is incomplete for ${field}.`,
    );
  }
  requireCondition(
    isSha256(receipt.tarballSha256) && receipt.directAndPackedSameWasm === true,
    "CO-B qualification package identities are incomplete.",
  );
  requireCondition(
    typeof receipt.package?.name === "string" &&
      typeof receipt.package?.version === "string" &&
      Array.isArray(receipt.package?.files) &&
      receipt.package.files.length > 0 &&
      receipt.package.manifestSha256 ===
        packageManifestSha256(receipt.package.name, receipt.package.version, receipt.package.files),
    "CO-B qualification package manifest digest is inconsistent.",
  );
  const packagePaths = new Set(receipt.package.files.map((entry) => entry.path));
  requireCondition(
    packagePaths.size === receipt.package.files.length &&
      packagePaths.size === REQUIRED_PACKAGE_FILES.length &&
      REQUIRED_PACKAGE_FILES.every((path) => packagePaths.has(path)),
    "CO-B qualified package inventory contains duplicate, missing or unexpected paths.",
  );
  const packageArtifacts = new Map(receipt.package.artifacts?.map((entry) => [entry.path, entry]));
  requireCondition(
    Array.isArray(receipt.package.artifacts) &&
      receipt.package.artifacts.length === receipt.package.files.length &&
      packageArtifacts.size === receipt.package.artifacts.length &&
      Object.keys(receipt.hashes ?? {}).filter((path) => path.startsWith(PACKAGE_ROOT)).length ===
        receipt.package.files.length,
    "CO-B qualification package artifact inventory is inconsistent.",
  );
  for (const { path, size, mode } of receipt.package.files) {
    const artifact = packageArtifacts.get(path);
    requireCondition(
      typeof path === "string" &&
        Number.isSafeInteger(size) &&
        size >= 0 &&
        Number.isSafeInteger(mode) &&
        artifact?.size === size &&
        artifact?.mode === mode &&
        isSha256(artifact?.sha256) &&
        isSha256(receipt.hashes?.[`${PACKAGE_ROOT}${path}`]) &&
        artifact.sha256 === receipt.hashes[`${PACKAGE_ROOT}${path}`],
      `CO-B qualification package artifact metadata is incomplete for ${path}.`,
    );
    const installedPath = installedHashKey(path);
    requireCondition(
      receipt.hashes[`${PACKAGE_ROOT}${path}`] === receipt.hashes[installedPath],
      `CO-B qualification packed bytes do not match installed bytes for ${path}.`,
    );
  }
  const lanes = new Map(receipt.receipts?.map((lane) => [lane.id, lane]));
  requireCondition(
    Array.isArray(receipt.receipts) &&
      lanes.size === receipt.receipts.length &&
      JSON.stringify([...lanes.keys()].sort()) ===
        JSON.stringify(REQUIRED_QUALIFICATION_LANES.slice().sort()),
    "CO-B qualification contains duplicate, missing or unexpected lane receipts.",
  );
  for (const id of REQUIRED_QUALIFICATION_LANES) {
    const lane = lanes.get(id);
    requireCondition(lane, `CO-B qualification omitted ${id}.`);
    requireCondition(lanePassed(lane), `CO-B qualification lane ${id} did not pass.`);
  }
  for (const id of [
    "node-packed-esm",
    "bun-packed-esm",
    "bun-direct-ts",
    "chrome-installed",
    "firefox-installed",
  ])
    assertLiteralLane(lanes.get(id), id);
  requireCondition(
    /preparedDatasetBrand/.test(lanes.get("installed-unsuppressed-negative-types")?.stdout ?? "") &&
      /compactSelectionBrand/.test(
        lanes.get("installed-unsuppressed-negative-types")?.stdout ?? "",
      ) &&
      /wasmModuleBrand/.test(lanes.get("installed-unsuppressed-negative-types")?.stdout ?? "") &&
      /read-only/.test(lanes.get("installed-unsuppressed-negative-types")?.stdout ?? "") &&
      /accession/.test(lanes.get("installed-unsuppressed-negative-types")?.stdout ?? ""),
    "CO-B qualification negative declaration lane lacks the required nominal/read-only failures.",
  );
  requireCondition(
    /dist\/src\/index\.d\.ts/.test(lanes.get("installed-positive-types")?.stdout ?? "") &&
      /src\/index\.ts/.test(lanes.get("installed-direct-source-types")?.stdout ?? ""),
    "CO-B qualification declaration lanes did not resolve the installed declaration and source entry points.",
  );
  requireCondition(
    receipt.receiptManifestSha256 ===
      hashManifest(receipt.receipts.map((lane) => [lane.id, receiptDigest(lane)])),
    "CO-B qualification lane-receipt manifest is inconsistent.",
  );
  requireCondition(
    receipt.host?.schemaVersion === "co-b-host-identity/v1" &&
      typeof receipt.host.hostname === "string" &&
      receipt.host.hostname.length > 0 &&
      typeof receipt.host.platform === "string" &&
      receipt.host.platform.length > 0 &&
      typeof receipt.host.release === "string" &&
      receipt.host.release.length > 0 &&
      typeof receipt.host.arch === "string" &&
      receipt.host.arch.length > 0 &&
      isSha256(receipt.host.machineIdSha256) &&
      typeof receipt.host.cpuModel === "string" &&
      receipt.host.cpuModel.length > 0 &&
      Number.isSafeInteger(receipt.host.logicalCpus) &&
      receipt.host.logicalCpus > 0 &&
      Number.isSafeInteger(receipt.host.totalMemoryBytes) &&
      receipt.host.totalMemoryBytes > 0,
    "CO-B qualification host identity is incomplete.",
  );
  requireCondition(
    isSha256(receipt.harness?.literalCorpusSha256) &&
      isSha256(receipt.harness?.completeTreeSha256) &&
      Array.isArray(receipt.harness?.files) &&
      JSON.stringify(receipt.harness.files) === JSON.stringify(Object.keys(receipt.hashes).sort()),
    "CO-B qualification harness identities are incomplete.",
  );
  for (const path of REQUIRED_HARNESS_FILES)
    requireCondition(
      isSha256(receipt.hashes?.[path]),
      `CO-B qualification complete harness tree is missing ${path}.`,
    );
  for (const path of REQUIRED_PACKAGE_FILES)
    requireCondition(
      isSha256(
        path.startsWith("dist/")
          ? receipt.hashes?.[`installed-dist/${path.slice("dist/".length)}`]
          : path.startsWith("src/")
            ? receipt.hashes?.[`direct-source/${path.slice("src/".length)}`]
            : path.startsWith("contract/")
              ? receipt.hashes?.[`installed-contract/${path.slice("contract/".length)}`]
              : path.startsWith("scripts/")
                ? receipt.hashes?.[`installed-scripts/${path.slice("scripts/".length)}`]
                : receipt.hashes?.[`installed-root/${path}`],
      ),
      `CO-B qualification package tree is missing the installed bytes for ${path}.`,
    );
  for (const path of REQUIRED_SOURCE_BUILD_FILES)
    requireCondition(
      isSha256(receipt.source?.hashes?.[path]),
      `CO-B qualification source/build inventory is missing ${path}.`,
    );
  requireCondition(
    JSON.stringify(Object.keys(receipt.source.hashes).sort()) ===
      JSON.stringify(REQUIRED_SOURCE_BUILD_FILES.slice().sort()) &&
      receipt.source.treeSha256 === hashManifest(Object.entries(receipt.source.hashes)) &&
      receipt.source.treeSha256 === receipt.source.commitTreeSha256,
    "CO-B qualification source/build tree digest is inconsistent.",
  );
  for (const field of ["cargoLockSha256", "npmLockSha256", "npmDependencyTreeSha256"])
    requireCondition(
      isSha256(receipt.dependencies?.[field]),
      `CO-B qualification dependency identity is incomplete for ${field}.`,
    );
  requireCondition(
    receipt.dependencies.cargoLockSha256 ===
      receipt.source.hashes["experiments/rust-wasm-core/Cargo.lock"] &&
      receipt.dependencies.npmLockSha256 ===
        receipt.source.hashes["experiments/rust-wasm-core/package-lock.json"],
    "CO-B qualification lockfile dependency identities are inconsistent.",
  );
  requireCondition(
    Array.isArray(receipt.dependencies?.cargoPackages) &&
      receipt.dependencies.cargoPackages.length > 0 &&
      receipt.dependencies.cargoPackages.every(
        ({ name, version, source, checksum }) =>
          typeof name === "string" &&
          typeof version === "string" &&
          (source === null || typeof source === "string") &&
          (checksum === null || isSha256(checksum)),
      ),
    "CO-B qualification Cargo dependency inventory is incomplete.",
  );
  requireCondition(
    JSON.stringify(receipt.dependencies.cargoPackages) ===
      JSON.stringify(
        receipt.rustBuildProvenance.cargoPackages.map(
          ({ name, version, source, checksum, executionTreeId }) => ({
            name,
            version,
            source,
            checksum,
            executionTreeId,
          }),
        ),
      ),
    "CO-B qualification Cargo dependency inventory does not match build provenance.",
  );
  const laneReceipts = new Map(receipt.receipts?.map((lane) => [lane.id, lane]));
  requireCondition(
    laneReceipts.get("git-status")?.exitCode === 0 &&
      receipt.source.cleanCommittedTree === true &&
      laneReceipts.get("git-status")?.stdout === "" &&
      laneReceipts.get("git-rev-parse")?.exitCode === 0 &&
      laneReceipts.get("git-rev-parse")?.stdout.trim() === receipt.source.commit,
    "CO-B qualification source-status receipts are inconsistent.",
  );
  requireCondition(
    laneReceipts.get("npm-dependency-tree")?.exitCode === 0 &&
      receipt.dependencies.npmDependencyTreeSha256 ===
        sha256(Buffer.from(laneReceipts.get("npm-dependency-tree")?.stdout ?? "")),
    "CO-B qualification npm dependency-tree receipt is inconsistent.",
  );
  const actualTree = hashManifest(
    Object.entries(receipt.hashes).filter(([path]) => !path.startsWith(PACKAGE_ROOT)),
  );
  const allowedHashKeys = [
    ...REQUIRED_HARNESS_FILES,
    ...receipt.package.files.map(({ path }) => installedHashKey(path)),
    ...receipt.package.files.map(({ path }) => `${PACKAGE_ROOT}${path}`),
  ];
  requireCondition(
    JSON.stringify(Object.keys(receipt.hashes).sort()) === JSON.stringify(allowedHashKeys.sort()) &&
      actualTree === receipt.harness.completeTreeSha256,
    "CO-B qualification complete harness tree digest is inconsistent.",
  );
  const actualLiterals = hashManifest(
    ["literals.mjs", "assert.mjs", "test/fixtures.mjs", "test/oracle.mjs"].map((path) => [
      path,
      receipt.hashes[path],
    ]),
  );
  requireCondition(
    actualLiterals === receipt.harness.literalCorpusSha256,
    "CO-B qualification literal corpus digest is inconsistent.",
  );
  const runtimeIdentities = new Map(
    receipt.runtimeIdentities?.map((runtime) => [runtime.id, runtime]),
  );
  requireCondition(
    Array.isArray(receipt.runtimeIdentities) &&
      receipt.runtimeIdentities.length === REQUIRED_RUNTIME_IDS.length &&
      runtimeIdentities.size === receipt.runtimeIdentities.length,
    "CO-B qualification runtime identity inventory is incomplete or duplicated.",
  );
  requireCondition(
    exactObjectKeys(receipt.runtimePolicy, [
      "chromeCommand",
      "chromeEffectiveExecutable",
      "firefoxCommand",
      "firefoxEffectiveExecutable",
    ]) &&
      [
        "chromeCommand",
        "chromeEffectiveExecutable",
        "firefoxCommand",
        "firefoxEffectiveExecutable",
      ].every(
        (field) =>
          typeof receipt.runtimePolicy[field] === "string" &&
          receipt.runtimePolicy[field].length > 0,
      ),
    "CO-B qualification runtime policy is incomplete.",
  );
  for (const id of REQUIRED_RUNTIME_IDS) {
    const runtime = runtimeIdentities.get(id);
    const laneId = {
      node: "node-packed-esm",
      bun: "bun-packed-esm",
      chrome: "chrome-installed",
      firefox: "firefox-installed",
    }[id];
    requireCondition(
      runtime &&
        typeof runtime.command === "string" &&
        runtime.command.length > 0 &&
        typeof runtime.launcherPath === "string" &&
        runtime.launcherPath.length > 0 &&
        isSha256(runtime.launcherSha256) &&
        ["script", "binary"].includes(runtime.launcherKind) &&
        typeof runtime.effectiveExecutablePath === "string" &&
        runtime.effectiveExecutablePath.length > 0 &&
        isSha256(runtime.effectiveExecutableSha256) &&
        runtime.effectiveExecutableKind === "binary" &&
        typeof runtime.version === "string" &&
        runtime.version.length > 0 &&
        lanes.get(laneId)?.command?.[0] === runtime.command &&
        runtime.command ===
          {
            node: receipt.toolchain.node.command[0],
            bun: receipt.toolchain.bun.command[0],
            chrome: receipt.runtimePolicy?.chromeCommand,
            firefox: receipt.runtimePolicy?.firefoxCommand,
          }[id] &&
        runtime.effectiveExecutablePath ===
          {
            node: receipt.toolchain.node.executablePath,
            bun: receipt.toolchain.bun.executablePath,
            chrome: receipt.runtimePolicy?.chromeEffectiveExecutable,
            firefox: receipt.runtimePolicy?.firefoxEffectiveExecutable,
          }[id] &&
        (id === "node" || id === "bun"
          ? runtime.launcherPath === receipt.toolchain[id].executablePath &&
            runtime.launcherSha256 === receipt.toolchain[id].executableSha256
          : true) &&
        (id === "node" || id === "bun"
          ? runtime.version === receipt.toolchain[id].stdout.trim() &&
            runtime.effectiveExecutableSha256 === receipt.toolchain[id].executableSha256
          : runtime.launcherKind === "script"
            ? runtime.effectiveExecutablePath !== runtime.launcherPath &&
              runtime.effectiveExecutableSha256 !== runtime.launcherSha256
            : true) &&
        runtime.laneId === laneId &&
        runtime.observedUserAgent === (lanes.get(laneId)?.userAgent ?? null) &&
        (id === "chrome" || id === "firefox"
          ? typeof runtime.observedUserAgent === "string" && runtime.observedUserAgent.length > 0
          : runtime.observedUserAgent === null),
      `CO-B qualification runtime identity is incomplete for ${id}.`,
    );
  }
  requireCondition(
    receipt.runtimeManifestSha256 === runtimeIdentityManifestSha256(receipt.runtimeIdentities),
    "CO-B qualification runtime identity manifest is inconsistent.",
  );
  return receipt;
}

export function assertSafariReceipt(receipt, qualification) {
  assertQualificationReceipt(qualification);
  requireCondition(
    receipt?.schemaVersion === SAFARI_RECEIPT_SCHEMA_VERSION,
    "Native Safari receipt has an unsupported schemaVersion.",
  );
  requireCondition(
    receipt.ok === true && receipt.nativeSafari === true,
    "Native Safari receipt does not record a passing actual Safari run.",
  );
  requireCondition(
    receipt.status === "pass" && receipt.finalMeasurement === false,
    "Native Safari receipt is not a completed non-decision qualification pass.",
  );
  requireCondition(
    typeof receipt.userAgent === "string" &&
      /Safari\//.test(receipt.userAgent) &&
      !/Chrome|Chromium|Firefox/.test(receipt.userAgent),
    "Native Safari receipt does not identify native Safari.",
  );
  for (const field of ["macosVersion", "safariVersion", "machine", "hardware", "powerState"])
    requireCondition(
      typeof receipt[field] === "string" && receipt[field].length > 0,
      `Native Safari receipt is missing ${field}.`,
    );
  requireCondition(
    receipt.tarballSha256 === qualification.tarballSha256 &&
      receipt.wasmSha256 === qualification.installedWasmSha256 &&
      receipt.literalCorpusSha256 === qualification.harness.literalCorpusSha256,
    "Native Safari receipt does not match the final qualified package, Wasm and literal corpus.",
  );
  requireCondition(
    typeof receipt.startedAt === "string" &&
      !Number.isNaN(Date.parse(receipt.startedAt)) &&
      typeof receipt.endedAt === "string" &&
      !Number.isNaN(Date.parse(receipt.endedAt)) &&
      Date.parse(receipt.endedAt) >= Date.parse(receipt.startedAt) &&
      Array.isArray(receipt.command) &&
      receipt.command.length > 0 &&
      typeof receipt.runtimeExecutablePath === "string" &&
      receipt.runtimeExecutablePath.length > 0 &&
      isSha256(receipt.runtimeExecutableSha256) &&
      typeof receipt.literalReceipt === "object" &&
      receipt.literalReceipt?.ok === true &&
      JSON.stringify(receipt.literalReceipt?.groups) === JSON.stringify(REQUIRED_LITERAL_GROUPS) &&
      isSha256(receipt.literalReceiptSha256) &&
      receipt.literalReceiptSha256 ===
        sha256(Buffer.from(JSON.stringify(receipt.literalReceipt))) &&
      exactObjectKeys(receipt.bindings, [
        "qualificationSchemaVersion",
        "qualificationReceiptSha256",
        "implementationCommit",
        "sourceTreeSha256",
        "tarballSha256",
        "wasmSha256",
        "literalCorpusSha256",
        "packageManifestSha256",
        "completeHarnessTreeSha256",
      ]),
    "Native Safari receipt execution evidence or exact binding inventory is incomplete.",
  );
  requireCondition(
    receipt.bindings?.qualificationSchemaVersion === qualification.schemaVersion &&
      isSha256(receipt.bindings?.qualificationReceiptSha256) &&
      receipt.bindings?.implementationCommit === qualification.source.commit &&
      receipt.bindings?.sourceTreeSha256 === qualification.source.treeSha256 &&
      receipt.bindings?.tarballSha256 === qualification.tarballSha256 &&
      receipt.bindings?.wasmSha256 === qualification.installedWasmSha256 &&
      receipt.bindings?.literalCorpusSha256 === qualification.harness.literalCorpusSha256 &&
      receipt.bindings?.packageManifestSha256 === qualification.package.manifestSha256 &&
      receipt.bindings?.completeHarnessTreeSha256 === qualification.harness.completeTreeSha256,
    "Native Safari receipt qualification bindings do not match.",
  );
  requireCondition(
    receipt.command[0] === receipt.runtimeExecutablePath,
    "Native Safari receipt command does not execute the bound Safari runtime.",
  );
  requireCondition(
    exactObjectKeys(receipt.memoryMethod, [
      "schemaVersion",
      "qualified",
      "measurement",
      "errorBound",
      "peakProtocol",
      "limitations",
    ]) &&
      receipt.memoryMethod.schemaVersion === "co-b-native-safari-memory-method/v1" &&
      receipt.memoryMethod.qualified === true &&
      ["measurement", "errorBound", "peakProtocol", "limitations"].every(
        (field) =>
          typeof receipt.memoryMethod[field] === "string" && receipt.memoryMethod[field].length > 0,
      ),
    "Native Safari receipt is missing its qualified browser/process memory method.",
  );
  return receipt;
}
