import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir, readlink, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const FREEZE_SCHEMA_VERSION = "co-c-freeze-b/v4";
export const TYPESCRIPT_COMPARATOR_SCHEMA_VERSION = "co-c-typescript-comparator/v1";
export const THRESHOLD_POLICY_SCHEMA_VERSION = "co-c-threshold-policy/v1";
export const SCALE_QUALIFICATION_SCHEMA_VERSION = "co-b-scale-qualification/v2";
export const SCALE_CELL_SCHEMA_VERSION = "co-b-scale-cell/v2";
export const SCALE_WORKER_SCHEMA_VERSION = "co-b-scale-worker/v2";
export const SCALE_INFEASIBILITY_SCHEMA_VERSION = "co-b-wasm32-infeasibility/v1";
export const SCALE_FEATURE_CAP = 200_000;
export const SCALE_CELL_TIMEOUT_MS = 2_700_000;
export const SCALE_DIAGNOSTIC_CELL = Object.freeze({
  features: 200_000,
  profile: "evidence-heavy",
  seed: 11,
  mode: "revisions10-retained",
});
export const SCALE_SELECTED_OPTIONS = Object.freeze({
  construction: "dense",
  ownership: "rows",
  stores: Object.freeze({
    coordinates: "typed",
    indexes: "typed",
    adjacency: "typed",
    selections: "typed",
  }),
});
export const SCALE_SIZES = Object.freeze([10_000, 100_000, 200_000]);
export const SCALE_PROFILES = Object.freeze(["balanced", "evidence-heavy"]);
export const SCALE_SEEDS = Object.freeze([11, 23, 37, 51, 71]);
export const SCALE_MODES = Object.freeze([
  "lifecycle",
  "shared-session",
  "overlap-history",
  "revisions10-retained",
  "cycles100",
]);
export const SCALE_REQUIRED_SOURCE_FILES = Object.freeze([
  "DEVELOPMENT.md",
  "experiments/rust-wasm-core/Cargo.toml",
  "experiments/rust-wasm-core/Cargo.lock",
  "experiments/rust-wasm-core/package.json",
  "experiments/rust-wasm-core/package-lock.json",
  "experiments/rust-wasm-core/contract/authority.json",
  "experiments/rust-wasm-core/contract/generated.ts",
  "experiments/rust-wasm-core/BOUNDARY.md",
  "experiments/rust-wasm-core/CO-C-FREEZE-B.md",
  "experiments/rust-wasm-core/QUALIFICATION.md",
  "experiments/rust-wasm-core/README.md",
  "experiments/rust-wasm-core/rust/lib.rs",
  "experiments/rust-wasm-core/rust/native.rs",
  "experiments/rust-wasm-core/scripts/build.mjs",
  "experiments/rust-wasm-core/scripts/freeze-development-source.mjs",
  "experiments/rust-wasm-core/scripts/freeze-b.mjs",
  "experiments/rust-wasm-core/scripts/freeze-contract.mjs",
  "experiments/rust-wasm-core/scripts/freeze-typescript-comparator.mjs",
  "experiments/rust-wasm-core/scripts/qualification-contract.mjs",
  "experiments/rust-wasm-core/scripts/qualify-hosts.mjs",
  "experiments/rust-wasm-core/scripts/qualify-scale.mjs",
  "experiments/rust-wasm-core/scripts/rust-build-provenance.mjs",
  "experiments/rust-wasm-core/scripts/sync-contract.mjs",
  "experiments/rust-wasm-core/src/index.ts",
  "experiments/rust-wasm-core/src/types.ts",
  "experiments/rust-wasm-core/src/wire.ts",
  "experiments/rust-wasm-core/test/freeze-contract.test.mjs",
  "experiments/rust-wasm-core/test/literals.test.mjs",
  "experiments/rust-wasm-core/test/native.test.mjs",
  "experiments/rust-wasm-core/test/operations.test.mjs",
  "experiments/rust-wasm-core/test/qualification-contract.test.mjs",
  "experiments/rust-wasm-core/test/support/native-core.mjs",
  "experiments/rust-wasm-core/test/transport.test.mjs",
  "experiments/rust-wasm-core/test/validation.test.mjs",
  "experiments/rust-wasm-core/tsconfig.json",
  "experiments/core-ownership/consumers/benchmark-input.mjs",
  "experiments/core-ownership/consumers/generate.mjs",
  "experiments/core-ownership/consumers/session-contract.mjs",
]);
export const SCALE_REQUIRED_BUILD_FILES = Object.freeze([
  "dist/core.wasm",
  "dist/contract/generated.js",
  "dist/src/index.js",
  "dist/src/wire.js",
]);
export const SCALE_REQUIRED_TOOLCHAIN_IDS = Object.freeze([
  "rustc",
  "cargo",
  "node",
  "npm",
  "typescript",
]);
export const RUST_BUILD_EXECUTION_TREE_IDS = Object.freeze([
  "npm-cli",
  "rust-toolchain",
  "typescript",
  "typescript-native",
]);
export const CARGO_BUILD_ENVIRONMENT_KEYS = Object.freeze([
  "AR",
  "CC",
  "CFLAGS",
  "CPPFLAGS",
  "CXX",
  "CXXFLAGS",
  "CARGO_BUILD_BUILD_DIR",
  "CARGO_BUILD_DEP_INFO_BASEDIR",
  "CARGO_BUILD_INCREMENTAL",
  "CARGO_BUILD_JOBS",
  "CARGO_BUILD_RUSTC",
  "CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER",
  "CARGO_BUILD_RUSTC_WRAPPER",
  "CARGO_BUILD_RUSTDOC",
  "CARGO_BUILD_RUSTDOCFLAGS",
  "CARGO_BUILD_RUSTFLAGS",
  "CARGO_BUILD_TARGET",
  "CARGO_BUILD_TARGET_DIR",
  "CARGO_ENCODED_RUSTFLAGS",
  "CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_CODEGEN_UNITS",
  "CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_DEBUG",
  "CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_DEBUG_ASSERTIONS",
  "CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_INCREMENTAL",
  "CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_OPT_LEVEL",
  "CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_OVERFLOW_CHECKS",
  "CARGO_PROFILE_RELEASE_CODEGEN_UNITS",
  "CARGO_PROFILE_RELEASE_DEBUG",
  "CARGO_PROFILE_RELEASE_DEBUG_ASSERTIONS",
  "CARGO_PROFILE_RELEASE_INCREMENTAL",
  "CARGO_PROFILE_RELEASE_LTO",
  "CARGO_PROFILE_RELEASE_OPT_LEVEL",
  "CARGO_PROFILE_RELEASE_OVERFLOW_CHECKS",
  "CARGO_PROFILE_RELEASE_PANIC",
  "CARGO_PROFILE_RELEASE_RPATH",
  "CARGO_PROFILE_RELEASE_SPLIT_DEBUGINFO",
  "CARGO_PROFILE_RELEASE_STRIP",
  "CARGO_TARGET_DIR",
  "CARGO_TARGET_AARCH64_APPLE_DARWIN_LINKER",
  "CARGO_TARGET_AARCH64_APPLE_DARWIN_RUSTFLAGS",
  "CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_LINKER",
  "CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS",
  "CARGO_TARGET_X86_64_APPLE_DARWIN_LINKER",
  "CARGO_TARGET_X86_64_APPLE_DARWIN_RUSTFLAGS",
  "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
  "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS",
  "CARGO_HOME",
  "CPATH",
  "C_INCLUDE_PATH",
  "CPLUS_INCLUDE_PATH",
  "DEVELOPER_DIR",
  "LD",
  "LDFLAGS",
  "LIBRARY_PATH",
  "MACOSX_DEPLOYMENT_TARGET",
  "OBJC_INCLUDE_PATH",
  "RANLIB",
  "RUSTC",
  "RUSTC_BOOTSTRAP",
  "RUSTC_WORKSPACE_WRAPPER",
  "RUSTC_WRAPPER",
  "RUSTFLAGS",
  "RUSTUP_TOOLCHAIN",
  "LIBC_BUILD_VERBOSE",
  "RUST_LIBC_UNSTABLE_FREEBSD_VERSION",
  "RUST_LIBC_UNSTABLE_GNU_FILE_OFFSET_BITS",
  "RUST_LIBC_UNSTABLE_GNU_TIME_BITS",
  "RUST_LIBC_UNSTABLE_MUSL_V1_2_3",
  "SDKROOT",
  "WIND_RELEASE_ID",
  "SOURCE_DATE_EPOCH",
]);
export const CARGO_CONFIG_RELATIVE_PATHS = Object.freeze([".cargo/config", ".cargo/config.toml"]);
export const TYPESCRIPT_COMPARATOR_BUILD_TREE_IDS = Object.freeze([
  "npm-cli",
  "typescript",
  "typescript-native",
  "prettier",
  "zod",
  "acorn",
  "astring",
  "noble-hashes-source",
]);
export const TYPESCRIPT_COMPARATOR_RUNTIME_TREE_IDS = Object.freeze(["noble-hashes-installed"]);
export const SCALE_OWNER_CHECKS = Object.freeze({
  lifecycle: Object.freeze([
    "oneUniqueRevisionWhileThreeHandles",
    "selectionPinnedAfterPreparedRelease",
    "logicalOwnersDisposed",
  ]),
  "shared-session": Object.freeze([
    "twoConsumersShareOneRevision",
    "lastConsumerPinsRevision",
    "logicalOwnersDisposed",
  ]),
  "overlap-history": Object.freeze([
    "twoDistinctRevisionOwners",
    "selectionsPinBothHistoricalRevisions",
    "releasingOldHistoryLeavesNewRevision",
    "logicalOwnersDisposed",
  ]),
  "revisions10-retained": Object.freeze([
    "overlapReachedTwoPreparedRevisions",
    "retainedHistoryBoundedToThree",
    "retainedRevisionOwnersBounded",
    "retainedOwnersReportedSeparately",
    "logicalOwnersDisposed",
  ]),
  cycles100: Object.freeze([
    "onePreparedOwnerDuringCycles",
    "allSelectionsDisposed",
    "logicalOwnersDisposed",
  ]),
});
export const SCALE_BINDING_KEYS = Object.freeze([
  "implementationCommit",
  "sourceTreeSha256",
  "rustBuildProvenanceManifestSha256",
  "wasmSha256",
  "nodeExecutablePath",
  "nodeExecutableSha256",
]);
export const RUST_BUILD_PROVENANCE_SCHEMA_VERSION = "co-b-rust-build-provenance/v1";
export const DEVELOPMENT_SOURCE_MANIFEST_SCHEMA_VERSION = "co-b-development-source-manifest/v1";
export function developmentSourceFiles(comparatorFiles) {
  requireCondition(
    Array.isArray(comparatorFiles) &&
      comparatorFiles.every(
        (path) =>
          typeof path === "string" &&
          path.startsWith("experiments/core-ownership/") &&
          path.length > 27,
      ),
    "Development source comparator inventory is invalid.",
  );
  return [...new Set([...SCALE_REQUIRED_SOURCE_FILES, ...comparatorFiles])].sort();
}
export const REQUIRED_THRESHOLD_FLOOR_KEYS = Object.freeze([
  "balanced10k",
  "balanced100k",
  "balanced200k",
  "evidenceHeavy10k",
  "evidenceHeavy100k",
  "evidenceHeavy200k",
  "representative",
]);
export const FREEZE_HOST_KEYS = Object.freeze([
  "bunPacked",
  "bunDirectTs",
  "nodePacked",
  "chrome",
  "firefox",
  "nativeSafari",
]);
export const FREEZE_MEMORY_METHOD_KEYS = Object.freeze([
  "processTreeRss",
  "managedMemory",
  "wasmAndRust",
  "nativeProcess",
]);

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
const hashFile = async (path) => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
};
const normalizedTreeIdentity = (identity) => ({
  id: identity.id,
  path: identity.path,
  realPath: identity.realPath,
  rootSymlinkTarget: identity.rootSymlinkTarget ?? null,
  packageName: identity.packageName ?? null,
  packageVersion: identity.packageVersion ?? null,
  source: identity.source ?? null,
  fileCount: identity.fileCount,
  directoryCount: identity.directoryCount,
  symlinkCount: identity.symlinkCount,
  totalBytes: identity.totalBytes,
  treeSha256: identity.treeSha256,
});
export const treeIdentitySha256 = (identity) =>
  sha256(Buffer.from(JSON.stringify(normalizedTreeIdentity(identity))));
export const treeIdentityManifestSha256 = (trees) =>
  hashManifest(trees.map((tree) => [tree.id, treeIdentitySha256(tree)]));
export async function captureTreeIdentity(
  id,
  path,
  { packageName = null, packageVersion = null, source = null } = {},
) {
  requireCondition(typeof id === "string" && id.length > 0, "Tree identity requires an id.");
  const rootStat = await lstat(path);
  const rootSymlinkTarget = rootStat.isSymbolicLink() ? await readlink(path) : null;
  const resolved = await realpath(path);
  const entries = [];
  let fileCount = 0;
  let directoryCount = 0;
  let symlinkCount = 0;
  let totalBytes = 0;
  const walk = async (absolute, relativePath) => {
    const stat = await lstat(absolute);
    if (stat.isSymbolicLink()) {
      const target = await readlink(absolute);
      symlinkCount++;
      entries.push([relativePath, `symlink\0${target}`]);
      return;
    }
    if (stat.isDirectory()) {
      directoryCount++;
      entries.push([relativePath, "directory"]);
      for (const entry of (await readdir(absolute, { withFileTypes: true })).sort((left, right) =>
        left.name.localeCompare(right.name),
      ))
        await walk(join(absolute, entry.name), `${relativePath}/${entry.name}`);
      return;
    }
    requireCondition(stat.isFile(), `Unsupported tree identity entry ${absolute}.`);
    const digest = await hashFile(absolute);
    fileCount++;
    totalBytes += stat.size;
    entries.push([relativePath, `file\0${stat.size}\0${digest}`]);
  };
  await walk(resolved, ".");
  return normalizedTreeIdentity({
    id,
    path,
    realPath: resolved,
    rootSymlinkTarget,
    packageName,
    packageVersion,
    source,
    fileCount,
    directoryCount,
    symlinkCount,
    totalBytes,
    treeSha256: hashManifest(entries),
  });
}
export async function capturePackageTreeIdentity(id, path, source = null) {
  const resolved = await realpath(path);
  const packageJson = JSON.parse(await readFile(join(resolved, "package.json"), "utf8"));
  requireCondition(
    typeof packageJson.name === "string" &&
      packageJson.name.length > 0 &&
      typeof packageJson.version === "string" &&
      packageJson.version.length > 0,
    `Package tree ${id} has an invalid package.json.`,
  );
  return captureTreeIdentity(id, path, {
    packageName: packageJson.name,
    packageVersion: packageJson.version,
    source,
  });
}
export async function captureCargoPackageTreeIdentity(id, path, cargoPackage) {
  requireCondition(
    cargoPackage &&
      typeof cargoPackage.name === "string" &&
      cargoPackage.name.length > 0 &&
      typeof cargoPackage.version === "string" &&
      cargoPackage.version.length > 0 &&
      typeof cargoPackage.source === "string" &&
      cargoPackage.source.length > 0,
    `Cargo package tree ${id} has an invalid package identity.`,
  );
  return captureTreeIdentity(id, path, {
    packageName: cargoPackage.name,
    packageVersion: cargoPackage.version,
    source: cargoPackage.source,
  });
}
export function executionTreeInventory(trees, scope) {
  return {
    scope,
    trees,
    manifestSha256: treeIdentityManifestSha256(trees),
  };
}
const buildEnvironmentDigest = (identity) =>
  sha256(
    Buffer.from(
      JSON.stringify({
        environment: identity.environment,
        configFiles: identity.configFiles,
      }),
    ),
  );
export function cargoBuildEnvironmentManifestSha256(identity) {
  return buildEnvironmentDigest(identity);
}
export function assertCargoBuildEnvironmentIdentity(identity, label) {
  requireCondition(
    identity &&
      Array.isArray(identity.environment) &&
      identity.environment.length === CARGO_BUILD_ENVIRONMENT_KEYS.length &&
      identity.environment.every(
        (entry, index) =>
          entry?.name === CARGO_BUILD_ENVIRONMENT_KEYS[index] &&
          (entry.value === null || typeof entry.value === "string"),
      ) &&
      Array.isArray(identity.configFiles) &&
      identity.configFiles.every(
        (entry) =>
          typeof entry.path === "string" &&
          entry.path.length > 0 &&
          (entry.realPath === null ||
            (typeof entry.realPath === "string" && entry.realPath.length > 0)) &&
          (entry.rootSymlinkTarget === null || typeof entry.rootSymlinkTarget === "string") &&
          (entry.sha256 === null || isSha256(entry.sha256)),
      ) &&
      new Set(identity.configFiles.map(({ path }) => path)).size === identity.configFiles.length &&
      identity.manifestSha256 === cargoBuildEnvironmentManifestSha256(identity),
    `${label} Cargo build environment identity is incomplete or inconsistent.`,
  );
  return identity;
}
export function assertExecutionTreeInventory(inventory, requiredIds, label) {
  const trees = new Map(inventory?.trees?.map((tree) => [tree.id, tree]));
  requireCondition(
    inventory &&
      typeof inventory.scope === "string" &&
      inventory.scope.length > 0 &&
      Array.isArray(inventory.trees) &&
      trees.size === inventory.trees.length &&
      JSON.stringify([...trees.keys()].sort()) === JSON.stringify(requiredIds.slice().sort()) &&
      inventory.manifestSha256 === treeIdentityManifestSha256(inventory.trees),
    `${label} execution-tree inventory is incomplete or inconsistent.`,
  );
  for (const [id, tree] of trees) {
    const expectedIdentitySha256 = treeIdentitySha256(tree);
    requireCondition(
      tree.id === id &&
        typeof tree.path === "string" &&
        tree.path.length > 0 &&
        typeof tree.realPath === "string" &&
        tree.realPath.length > 0 &&
        (tree.rootSymlinkTarget === null || typeof tree.rootSymlinkTarget === "string") &&
        (tree.packageName === null ||
          (typeof tree.packageName === "string" && tree.packageName.length > 0)) &&
        (tree.packageVersion === null ||
          (typeof tree.packageVersion === "string" && tree.packageVersion.length > 0)) &&
        (tree.source === null || typeof tree.source === "string") &&
        Number.isSafeInteger(tree.fileCount) &&
        tree.fileCount > 0 &&
        Number.isSafeInteger(tree.directoryCount) &&
        tree.directoryCount >= 0 &&
        Number.isSafeInteger(tree.symlinkCount) &&
        tree.symlinkCount >= 0 &&
        Number.isSafeInteger(tree.totalBytes) &&
        tree.totalBytes > 0 &&
        isSha256(tree.treeSha256) &&
        (tree.identitySha256 === undefined || tree.identitySha256 === expectedIdentitySha256),
      `${label} execution-tree identity is incomplete for ${id}.`,
    );
  }
  return inventory;
}
export const cargoExecutionTreeId = ({ name, version, source }) =>
  `cargo:${name}@${version}:${sha256(Buffer.from(source ?? "path"))}`;
const normalizedFileIdentity = (identity) => ({
  path: identity.path,
  kind: identity.kind,
  bytes: identity.bytes,
  sha256: identity.sha256,
  target: identity.target,
});
const fileIdentityDigest = (identity) =>
  sha256(Buffer.from(JSON.stringify(normalizedFileIdentity(identity))));
export const nativeLinkTraceToolManifestSha256 = (traceTool) =>
  sha256(
    Buffer.from(
      JSON.stringify({
        id: traceTool.id,
        command: traceTool.command,
        path: traceTool.path,
        bytes: traceTool.bytes,
        sha256: traceTool.sha256,
        runtimeInputs: traceTool.runtimeInputs,
      }),
    ),
  );
export const nativeLinkManifestSha256 = (nativeLink) =>
  sha256(
    Buffer.from(
      JSON.stringify({
        target: nativeLink.target,
        linkArguments: nativeLink.linkArguments,
        inputs: nativeLink.inputs,
        traceToolManifestSha256: nativeLink.traceTool?.manifestSha256,
      }),
    ),
  );
const nativeLinkInputIsValid = (input) =>
  typeof input?.id === "string" &&
  input.id.length > 0 &&
  typeof input.path === "string" &&
  input.path.length > 0 &&
  Number.isSafeInteger(input.bytes) &&
  input.bytes > 0 &&
  isSha256(input.sha256);
const nativeLinkRuntimeInputIsValid = (input) =>
  typeof input?.path === "string" &&
  input.path.length > 0 &&
  Number.isSafeInteger(input.bytes) &&
  input.bytes > 0 &&
  isSha256(input.sha256);
const nativeLinkPlatformContractIsValid = (nativeLink) => {
  const inputIds = new Set(nativeLink.inputs.map(({ id }) => id));
  const hasLinkInput = nativeLink.inputs.some(({ id }) => id.startsWith("link-input:"));
  if (nativeLink.target.endsWith("-linux-gnu"))
    return (
      nativeLink.traceTool.id === "strace" &&
      nativeLink.traceTool.runtimeInputs.length > 0 &&
      inputIds.has("linker-driver") &&
      inputIds.has("compiler-collect2") &&
      inputIds.has("rust-bundled-linker") &&
      hasLinkInput
    );
  if (nativeLink.target.endsWith("-apple-darwin"))
    return (
      nativeLink.traceTool.id === "apple-ld-t" &&
      inputIds.has("developer-tool-resolver") &&
      inputIds.has("linker-driver") &&
      inputIds.has("apple-linker") &&
      nativeLink.inputs.find(({ id }) => id === "apple-linker")?.path ===
        nativeLink.traceTool.path &&
      hasLinkInput
    );
  return false;
};
export function rustBuildProvenanceManifestSha256(provenance) {
  return sha256(
    Buffer.from(
      JSON.stringify({
        schemaVersion: provenance.schemaVersion,
        cargoPackages: provenance.cargoPackages,
        executionTreeManifestSha256: provenance.executionTrees?.manifestSha256,
        cargoBuildEnvironmentManifestSha256: provenance.cargoBuildEnvironment?.manifestSha256,
        builds: provenance.builds,
        buildScriptsManifestSha256: provenance.buildScripts?.manifestSha256,
        compilerProductsManifestSha256: provenance.compilerProducts?.manifestSha256,
        distManifestSha256: provenance.distManifestSha256,
        nativeLinkManifestSha256: provenance.nativeLink?.manifestSha256,
        nativeLinkTraceToolManifestSha256: provenance.nativeLink?.traceTool?.manifestSha256,
      }),
    ),
  );
}
export function assertRustBuildProvenance(provenance, label = "Rust build provenance") {
  requireCondition(
    provenance?.schemaVersion === RUST_BUILD_PROVENANCE_SCHEMA_VERSION,
    `${label} has an unsupported schemaVersion.`,
  );
  requireCondition(
    Array.isArray(provenance.cargoPackages) && provenance.cargoPackages.length > 0,
    `${label} Cargo package inventory is incomplete.`,
  );
  const cargoPackages = new Map();
  for (const pkg of provenance.cargoPackages) {
    requireCondition(
      pkg &&
        typeof pkg.packageId === "string" &&
        pkg.packageId.length > 0 &&
        typeof pkg.name === "string" &&
        pkg.name.length > 0 &&
        typeof pkg.version === "string" &&
        pkg.version.length > 0 &&
        (pkg.source === null || typeof pkg.source === "string") &&
        (pkg.checksum === null || isSha256(pkg.checksum)) &&
        typeof pkg.manifestPath === "string" &&
        pkg.manifestPath.length > 0 &&
        ((pkg.source === null && pkg.executionTreeId === null) ||
          (pkg.source !== null && pkg.executionTreeId === cargoExecutionTreeId(pkg))),
      `${label} Cargo package identity is incomplete.`,
    );
    requireCondition(!cargoPackages.has(pkg.packageId), `${label} duplicates a Cargo package.`);
    cargoPackages.set(pkg.packageId, pkg);
  }
  const requiredTreeIds = [
    ...RUST_BUILD_EXECUTION_TREE_IDS,
    ...provenance.cargoPackages
      .filter(({ source }) => source !== null)
      .map(({ executionTreeId }) => executionTreeId),
  ];
  assertExecutionTreeInventory(provenance.executionTrees, requiredTreeIds, label);
  assertCargoBuildEnvironmentIdentity(provenance.cargoBuildEnvironment, label);
  requireCondition(
    provenance.cargoPackages.every(
      (pkg) =>
        pkg.source === null ||
        provenance.executionTrees.trees.some(
          (tree) =>
            tree.id === pkg.executionTreeId &&
            tree.packageName === pkg.name &&
            tree.packageVersion === pkg.version &&
            tree.source === pkg.source,
        ),
    ),
    `${label} Cargo source trees are incomplete.`,
  );
  requireCondition(
    Array.isArray(provenance.builds) &&
      JSON.stringify(provenance.builds.map(({ id }) => id)) ===
        JSON.stringify(["wasm32-release-library", "native-release-runner"]),
    `${label} build target inventory is incomplete.`,
  );
  for (const build of provenance.builds) {
    requireCondition(
      Array.isArray(build.command) &&
        build.command[0] === "cargo" &&
        build.command.includes("--offline") &&
        build.command.includes("--locked") &&
        build.command.includes("--release") &&
        build.command.includes("--message-format=json-render-diagnostics") &&
        Array.isArray(build.artifacts) &&
        build.artifacts.length > 0 &&
        Array.isArray(build.buildScripts),
      `${label} build command or Cargo message inventory is incomplete.`,
    );
    for (const artifact of build.artifacts)
      requireCondition(
        cargoPackages.has(artifact.packageId) &&
          typeof artifact.manifestPath === "string" &&
          artifact.manifestPath.length > 0 &&
          artifact.target &&
          typeof artifact.target.name === "string" &&
          Array.isArray(artifact.target.kind) &&
          Array.isArray(artifact.target.crateTypes) &&
          artifact.profile &&
          Array.isArray(artifact.features) &&
          Array.isArray(artifact.filenames) &&
          artifact.filenames.every((path) => typeof path === "string" && path.length > 0) &&
          (artifact.executable === null || typeof artifact.executable === "string") &&
          artifact.fresh === undefined,
        `${label} compiler-artifact message is incomplete.`,
      );
    for (const script of build.buildScripts)
      requireCondition(
        cargoPackages.has(script.packageId) &&
          Array.isArray(script.linkedLibs) &&
          Array.isArray(script.linkedPaths) &&
          Array.isArray(script.cfgs) &&
          Array.isArray(script.env) &&
          typeof script.outDir === "string" &&
          script.outDir.length > 0,
        `${label} build-script message is incomplete.`,
      );
  }
  const requireFileIdentity = (identity, fileLabel) =>
    requireCondition(
      identity &&
        typeof identity.path === "string" &&
        identity.path.length > 0 &&
        ((identity.kind === "file" &&
          Number.isSafeInteger(identity.bytes) &&
          identity.bytes >= 0 &&
          isSha256(identity.sha256) &&
          identity.target === null) ||
          (identity.kind === "symlink" &&
            identity.bytes === null &&
            identity.sha256 === null &&
            typeof identity.target === "string")),
      `${label} ${fileLabel} identity is incomplete.`,
    );
  requireCondition(
    provenance.buildScripts && Array.isArray(provenance.buildScripts.records),
    `${label} build-script output inventory is incomplete.`,
  );
  for (const record of provenance.buildScripts.records) {
    const build = provenance.builds.find(({ id }) => id === record.buildId);
    requireCondition(
      build?.buildScripts.some(
        ({ packageId, outDir }) => packageId === record.packageId && outDir === record.outDir,
      ) &&
        Array.isArray(record.files) &&
        record.files.length > 0 &&
        record.files.every((identity) => {
          requireFileIdentity(identity, "build-script output");
          return true;
        }) &&
        record.filesManifestSha256 ===
          hashManifest(
            record.files.map((identity) => [identity.path, fileIdentityDigest(identity)]),
          ),
      `${label} build-script output record is incomplete or inconsistent.`,
    );
  }
  requireCondition(
    provenance.buildScripts.manifestSha256 ===
      hashManifest(
        provenance.buildScripts.records.map((record) => [
          `${record.buildId}:${record.packageId}`,
          sha256(Buffer.from(JSON.stringify(record))),
        ]),
      ),
    `${label} build-script output manifest is inconsistent.`,
  );
  requireCondition(
    provenance.compilerProducts &&
      Array.isArray(provenance.compilerProducts.products) &&
      provenance.compilerProducts.products.length > 0,
    `${label} compiler-product inventory is incomplete.`,
  );
  for (const identity of provenance.compilerProducts.products)
    requireFileIdentity(identity, "compiler product");
  requireCondition(
    provenance.compilerProducts.manifestSha256 ===
      hashManifest(
        provenance.compilerProducts.products.map((identity) => [
          identity.path,
          fileIdentityDigest(identity),
        ]),
      ),
    `${label} compiler-product manifest is inconsistent.`,
  );
  requireCondition(
    Array.isArray(provenance.distOutputs) && provenance.distOutputs.length > 0,
    `${label} dist output inventory is incomplete.`,
  );
  for (const identity of provenance.distOutputs) requireFileIdentity(identity, "dist output");
  requireCondition(
    provenance.distManifestSha256 ===
      hashManifest(
        provenance.distOutputs.map((identity) => [identity.path, fileIdentityDigest(identity)]),
      ),
    `${label} dist output manifest is inconsistent.`,
  );
  requireCondition(
    provenance.nativeLink &&
      typeof provenance.nativeLink.target === "string" &&
      provenance.nativeLink.target.length > 0 &&
      Array.isArray(provenance.nativeLink.linkArguments) &&
      provenance.nativeLink.linkArguments.length > 0 &&
      Array.isArray(provenance.nativeLink.inputs) &&
      provenance.nativeLink.inputs.length > 0 &&
      provenance.nativeLink.inputs.every(nativeLinkInputIsValid) &&
      new Set(provenance.nativeLink.inputs.map(({ id, path }) => `${id}\0${path}`)).size ===
        provenance.nativeLink.inputs.length &&
      provenance.nativeLink.traceTool &&
      typeof provenance.nativeLink.traceTool.id === "string" &&
      provenance.nativeLink.traceTool.id.length > 0 &&
      typeof provenance.nativeLink.traceTool.command === "string" &&
      provenance.nativeLink.traceTool.command.length > 0 &&
      typeof provenance.nativeLink.traceTool.path === "string" &&
      provenance.nativeLink.traceTool.path.length > 0 &&
      Number.isSafeInteger(provenance.nativeLink.traceTool.bytes) &&
      provenance.nativeLink.traceTool.bytes > 0 &&
      isSha256(provenance.nativeLink.traceTool.sha256) &&
      Array.isArray(provenance.nativeLink.traceTool.runtimeInputs) &&
      provenance.nativeLink.traceTool.runtimeInputs.every(nativeLinkRuntimeInputIsValid) &&
      new Set(provenance.nativeLink.traceTool.runtimeInputs.map(({ path }) => path)).size ===
        provenance.nativeLink.traceTool.runtimeInputs.length &&
      nativeLinkPlatformContractIsValid(provenance.nativeLink) &&
      provenance.nativeLink.traceTool.manifestSha256 ===
        nativeLinkTraceToolManifestSha256(provenance.nativeLink.traceTool) &&
      provenance.nativeLink.manifestSha256 === nativeLinkManifestSha256(provenance.nativeLink),
    `${label} native linker/system-input inventory is incomplete or inconsistent.`,
  );
  requireCondition(
    provenance.manifestSha256 === rustBuildProvenanceManifestSha256(provenance),
    `${label} manifest digest is inconsistent.`,
  );
  return provenance;
}
export async function writeJsonWithFinalIntegrity(output, value, verify, label = "Evidence") {
  requireCondition(typeof verify === "function", `${label} requires a final integrity verifier.`);
  const bytes = Buffer.from(JSON.stringify(value, null, 2) + "\n");
  await verify();
  let written = false;
  try {
    await writeFile(output, bytes, { flag: "wx" });
    written = true;
    await verify();
  } catch (error) {
    if (written) await rm(output, { force: true });
    throw error;
  }
  return { bytes: bytes.byteLength, sha256: sha256(bytes) };
}
export const writeTypeScriptComparatorReceipt = (output, value, verify) =>
  writeJsonWithFinalIntegrity(output, value, verify, "Selected TypeScript comparator receipt");
export const writeScaleQualificationReceipt = (output, value, verify) =>
  writeJsonWithFinalIntegrity(output, value, verify, "CO-B scale qualification summary");
export const writeScaleInfeasibilityReceipt = (output, value, verify) =>
  writeJsonWithFinalIntegrity(output, value, verify, "CO-B Wasm32 infeasibility handoff");
export const writeFreezeBReceipt = (output, value, verify) =>
  writeJsonWithFinalIntegrity(output, value, verify, "Freeze B receipt");
export function assertDevelopmentSourceManifest(receipt, implementationCommit, sourceHashes) {
  const requiredScaleHashes = Object.fromEntries(
    SCALE_REQUIRED_SOURCE_FILES.map((path) => [path, sourceHashes[path]]),
  );
  requireCondition(
    receipt?.schemaVersion === DEVELOPMENT_SOURCE_MANIFEST_SCHEMA_VERSION &&
      receipt.implementationCommit === implementationCommit &&
      receipt.developmentOnly === true &&
      receipt.finalMeasurement === false &&
      typeof receipt.createdAt === "string" &&
      !Number.isNaN(Date.parse(receipt.createdAt)) &&
      receipt.sourceHashes &&
      typeof receipt.sourceHashes === "object" &&
      !Array.isArray(receipt.sourceHashes) &&
      SCALE_REQUIRED_SOURCE_FILES.every((path) => isSha256(receipt.sourceHashes[path])) &&
      exactObjectKeys(requiredScaleHashes, SCALE_REQUIRED_SOURCE_FILES) &&
      JSON.stringify(receipt.sourceHashes) === JSON.stringify(sourceHashes) &&
      Array.isArray(receipt.allowedDirtyPaths) &&
      receipt.allowedDirtyPaths.every((path) => typeof path === "string" && path.length > 0) &&
      new Set(receipt.allowedDirtyPaths).size === receipt.allowedDirtyPaths.length &&
      receipt.sourceTreeSha256 === hashManifest(Object.entries(sourceHashes)),
    "Development source manifest does not match the current frozen source bytes.",
  );
  return receipt;
}
export function assertArtifactUnchanged(initial, current, label = "External artifact") {
  requireCondition(
    initial &&
      current &&
      typeof initial.path === "string" &&
      initial.path.length > 0 &&
      initial.path === current.path &&
      Number.isSafeInteger(initial.bytes) &&
      initial.bytes >= 0 &&
      initial.bytes === current.bytes &&
      isSha256(initial.sha256) &&
      initial.sha256 === current.sha256,
    `${label} changed during Freeze B validation.`,
  );
  return current;
}
export function assertArtifactsUnchanged(initial, current, label = "Artifact inventory") {
  requireCondition(
    Array.isArray(initial) &&
      Array.isArray(current) &&
      initial.length === current.length &&
      initial.every((artifact, index) => {
        const observed = current[index];
        return (
          artifact &&
          observed &&
          artifact.path === observed.path &&
          artifact.bytes === observed.bytes &&
          artifact.sha256 === observed.sha256
        );
      }),
    `${label} changed during validation.`,
  );
  return current;
}
const exactObjectKeys = (value, required) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  JSON.stringify(Object.keys(value).sort()) === JSON.stringify(required.slice().sort());
const requireApprovedReceipt = (receipt, schemaVersion, implementationCommit, label) => {
  requireCondition(
    receipt?.schemaVersion === schemaVersion &&
      receipt.ok === true &&
      receipt.preOutcome === true &&
      receipt.outcomeBlind === true &&
      receipt.outcomesObservedBeforeApproval === false &&
      receipt.implementationCommit === implementationCommit &&
      typeof receipt.approvedAt === "string" &&
      !Number.isNaN(Date.parse(receipt.approvedAt)) &&
      typeof receipt.approvedBy === "string" &&
      receipt.approvedBy.length > 0 &&
      receipt.approvedBy !== "implementation-author",
    `${label} is not an independently approved outcome-blind receipt bound to this implementation.`,
  );
};
const laneReceiptDigest = (lane) =>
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
      }),
    ),
  );
const comparatorRuntimeDigest = (runtime) =>
  sha256(
    Buffer.from(
      JSON.stringify({
        id: runtime.id,
        command: runtime.command,
        launcherPath: runtime.launcherPath,
        launcherSha256: runtime.launcherSha256,
        effectiveExecutablePath: runtime.effectiveExecutablePath,
        effectiveExecutableSha256: runtime.effectiveExecutableSha256,
        version: runtime.version,
        versionStderr: runtime.versionStderr ?? null,
        observedUserAgent: runtime.observedUserAgent ?? null,
      }),
    ),
  );
export const comparatorRuntimeManifestSha256 = (runtimes) =>
  hashManifest(runtimes.map((runtime) => [runtime.id, comparatorRuntimeDigest(runtime)]));
export function createLockedComparatorConsumerManifests({
  sourcePackage,
  sourceLock,
  tarballSpec,
  tarballIntegrity,
}) {
  requireCondition(
    sourcePackage &&
      typeof sourcePackage.name === "string" &&
      sourcePackage.name.length > 0 &&
      typeof sourcePackage.version === "string" &&
      sourcePackage.version.length > 0 &&
      sourcePackage.dependencies &&
      typeof sourcePackage.dependencies === "object" &&
      !Array.isArray(sourcePackage.dependencies),
    "Selected TypeScript comparator package manifest is invalid.",
  );
  requireCondition(
    sourceLock?.lockfileVersion === 3 &&
      sourceLock.packages &&
      typeof sourceLock.packages === "object" &&
      !Array.isArray(sourceLock.packages) &&
      sourceLock.packages[""]?.name === sourcePackage.name &&
      sourceLock.packages[""]?.version === sourcePackage.version &&
      JSON.stringify(sourceLock.packages[""].dependencies) ===
        JSON.stringify(sourcePackage.dependencies),
    "Selected TypeScript comparator lockfile does not match package.json.",
  );
  requireCondition(
    typeof tarballSpec === "string" &&
      tarballSpec.startsWith("file:./") &&
      typeof tarballIntegrity === "string" &&
      /^sha512-[A-Za-z0-9+/]+={0,2}$/.test(tarballIntegrity),
    "Selected TypeScript comparator tarball identity is invalid.",
  );
  const installedPackagePath = `node_modules/${sourcePackage.name}`;
  requireCondition(
    sourceLock.packages[installedPackagePath] === undefined,
    "Selected TypeScript comparator lockfile already contains the consumer package path.",
  );
  const packageJson = {
    name: "co-b-typescript-comparator-consumer",
    version: "0.0.0",
    private: true,
    type: "module",
    dependencies: {
      [sourcePackage.name]: tarballSpec,
    },
  };
  const packageLock = {
    name: packageJson.name,
    version: packageJson.version,
    lockfileVersion: sourceLock.lockfileVersion,
    requires: true,
    packages: {
      "": {
        name: packageJson.name,
        version: packageJson.version,
        dependencies: packageJson.dependencies,
      },
      [installedPackagePath]: {
        version: sourcePackage.version,
        resolved: tarballSpec,
        integrity: tarballIntegrity,
        dependencies: sourcePackage.dependencies,
        ...(sourcePackage.engines === undefined ? {} : { engines: sourcePackage.engines }),
      },
      ...Object.fromEntries(Object.entries(sourceLock.packages).filter(([path]) => path !== "")),
    },
  };
  return { packageJson, packageLock };
}
const canonicalJson = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    .join(",")}}`;
};
export const canonicalJsonSha256 = (value) => sha256(Buffer.from(canonicalJson(value)));

const requireCondition = (condition, message) => {
  if (!condition) throw new Error(message);
};

export function assertTypeScriptComparatorReceipt(receipt) {
  requireCondition(
    receipt?.schemaVersion === TYPESCRIPT_COMPARATOR_SCHEMA_VERSION,
    "TypeScript comparator has an unsupported schemaVersion.",
  );
  requireCondition(receipt.status === "pass", "TypeScript comparator is not qualified.");
  requireCondition(
    isGitCommit(receipt.sourceCommit) &&
      receipt.cleanCommittedTree === true &&
      Array.isArray(receipt.approvedDirtyPaths) &&
      receipt.approvedDirtyPaths.length === 0,
    "TypeScript comparator is not bound to one clean source commit.",
  );
  requireCondition(
    typeof receipt.tarball === "string" && receipt.tarball.length > 0,
    "TypeScript comparator is missing its tarball path.",
  );
  for (const field of [
    "tarballSha256",
    "packageManifestSha256",
    "packageLockSha256",
    "dependencyTreeSha256",
    "executableTreeSha256",
    "harnessTreeSha256",
    "sourceTreeSha256",
  ])
    requireCondition(isSha256(receipt[field]), `TypeScript comparator is missing ${field}.`);
  requireCondition(
    receipt.toolchain?.node &&
      Array.isArray(receipt.toolchain.node.command) &&
      typeof receipt.toolchain.node.version === "string" &&
      receipt.toolchain.node.version.length > 0 &&
      typeof receipt.toolchain.node.executablePath === "string" &&
      receipt.toolchain.node.executablePath.length > 0 &&
      isSha256(receipt.toolchain.node.executableSha256) &&
      receipt.toolchain?.npm &&
      Array.isArray(receipt.toolchain.npm.command) &&
      typeof receipt.toolchain.npm.version === "string" &&
      receipt.toolchain.npm.version.length > 0 &&
      typeof receipt.toolchain.npm.executablePath === "string" &&
      receipt.toolchain.npm.executablePath.length > 0 &&
      isSha256(receipt.toolchain.npm.executableSha256) &&
      receipt.toolchain?.typescript &&
      Array.isArray(receipt.toolchain.typescript.command) &&
      typeof receipt.toolchain.typescript.version === "string" &&
      receipt.toolchain.typescript.version.length > 0 &&
      typeof receipt.toolchain.typescript.executablePath === "string" &&
      receipt.toolchain.typescript.executablePath.length > 0 &&
      isSha256(receipt.toolchain.typescript.executableSha256),
    "TypeScript comparator toolchain identity is incomplete.",
  );
  requireCondition(
    Array.isArray(receipt.packageManifest) &&
      receipt.packageManifest.length > 0 &&
      receipt.packageManifest.every(
        ({ path, size, mode }) =>
          typeof path === "string" &&
          Number.isSafeInteger(size) &&
          size >= 0 &&
          Number.isSafeInteger(mode),
      ) &&
      receipt.packageManifestSha256 ===
        sha256(
          Buffer.from(
            JSON.stringify(
              receipt.packageManifest
                .map(({ path, size, mode }) => ({ path, size, mode }))
                .sort((left, right) => left.path.localeCompare(right.path)),
            ),
          ),
        ),
    "TypeScript comparator package manifest digest is inconsistent.",
  );
  requireCondition(
    receipt.packageManifest.every(({ path }) => isSha256(receipt.hashes?.[`package/${path}`])),
    "TypeScript comparator does not hash every packed package file.",
  );
  const packagePaths = receipt.packageManifest.map(({ path }) => path);
  requireCondition(
    new Set(packagePaths).size === packagePaths.length,
    "TypeScript comparator package manifest contains duplicate paths.",
  );
  requireCondition(
    Object.keys(receipt.hashes ?? {}).filter((path) => path.startsWith("package/")).length ===
      receipt.packageManifest.length,
    "TypeScript comparator packed package hash inventory is inconsistent.",
  );
  requireCondition(
    Array.isArray(receipt.artifacts) &&
      receipt.artifacts.length === Object.keys(receipt.hashes ?? {}).length &&
      receipt.artifacts.every(
        ({ path, sha256: digest }) =>
          typeof path === "string" && isSha256(digest) && receipt.hashes?.[path] === digest,
      ) &&
      new Set(receipt.artifacts.map(({ path }) => path)).size === receipt.artifacts.length,
    "TypeScript comparator artifact inventory is inconsistent.",
  );
  requireCondition(
    receipt.sameCampaignRequired === true && receipt.stage1TimingsReusable === false,
    "TypeScript comparator must be rerun in the matched Stage 2 campaign.",
  );
  requireCondition(
    receipt.selectedDesign === "TS-row-optimized" &&
      receipt.options?.construction === "dense" &&
      receipt.options?.ownership === "rows" &&
      ["coordinates", "indexes", "adjacency", "selections"].every(
        (key) => receipt.options?.stores?.[key] === "typed",
      ),
    "TypeScript comparator does not bind the selected storage configuration.",
  );
  requireCondition(
    receipt.generator?.path === "experiments/core-ownership/consumers/generate.mjs" &&
      isSha256(receipt.generator?.sha256) &&
      receipt.hashes?.["source/consumers/generate.mjs"] === receipt.generator.sha256,
    "TypeScript comparator generator identity is inconsistent.",
  );
  requireCondition(
    receipt.packageLockSha256 === receipt.hashes?.["source/package-lock.json"],
    "TypeScript comparator package-lock identity is inconsistent.",
  );
  requireCondition(
    isSha256(receipt.installedPackageJsonSha256) &&
      receipt.installedPackageJsonSha256 === receipt.hashes?.["installed/package.json"] &&
      isSha256(receipt.installedPackageTreeSha256) &&
      isSha256(receipt.independentConsumer?.packageJsonSha256) &&
      receipt.independentConsumer.packageJsonSha256 === receipt.hashes?.["consumer/package.json"] &&
      isSha256(receipt.independentConsumer?.packageLockSha256) &&
      receipt.independentConsumer.packageLockSha256 ===
        receipt.hashes?.["consumer/package-lock.json"],
    "TypeScript comparator installed-package identity is incomplete.",
  );
  const lanes = new Map(receipt.receipts?.map((lane) => [lane.id, lane]));
  const requiredLaneIds = [
    "git-status",
    "git-rev-parse",
    "node-version",
    "npm-version",
    "typescript-version",
    "fresh-build",
    "pack",
    "independent-install",
    "source-inventory",
    "dependency-tree",
    "node-installed-package",
  ];
  requireCondition(
    Array.isArray(receipt.receipts) &&
      lanes.size === receipt.receipts.length &&
      JSON.stringify([...lanes.keys()].sort()) === JSON.stringify(requiredLaneIds.slice().sort()),
    "TypeScript comparator contains duplicate, missing or unexpected lane receipts.",
  );
  for (const id of requiredLaneIds)
    requireCondition(
      lanes.get(id)?.exitCode === 0,
      `TypeScript comparator lane ${id} did not pass.`,
    );
  requireCondition(
    JSON.stringify(lanes.get("independent-install")?.command?.slice(0, 2)) ===
      JSON.stringify(["npm", "ci"]),
    "TypeScript comparator independent install must use the frozen consumer lockfile.",
  );
  requireCondition(
    receipt.cleanCommittedTree === true &&
      lanes.get("git-status")?.stdout === "" &&
      lanes.get("git-rev-parse")?.stdout.trim() === receipt.sourceCommit &&
      receipt.dependencyTreeSha256 ===
        sha256(Buffer.from(lanes.get("dependency-tree")?.stdout ?? "")),
    "TypeScript comparator source or dependency receipt is inconsistent.",
  );
  for (const [name, laneId] of [
    ["node", "node-version"],
    ["npm", "npm-version"],
    ["typescript", "typescript-version"],
  ]) {
    const tool = receipt.toolchain[name];
    const lane = lanes.get(laneId);
    requireCondition(
      JSON.stringify(tool.command) === JSON.stringify(lane.command) &&
        tool.version === `${lane.stdout ?? ""}${lane.stderr ?? ""}`.trim(),
      `TypeScript comparator toolchain receipt is inconsistent for ${name}.`,
    );
  }
  const nodeRuntime = receipt.runtimeIdentities?.find(({ id }) => id === "node");
  requireCondition(
    Array.isArray(receipt.runtimeIdentities) &&
      receipt.runtimeIdentities.length === 1 &&
      nodeRuntime?.command === receipt.toolchain.node.command[0] &&
      nodeRuntime?.launcherPath === receipt.toolchain.node.executablePath &&
      nodeRuntime?.launcherSha256 === receipt.toolchain.node.executableSha256 &&
      nodeRuntime?.effectiveExecutablePath === receipt.toolchain.node.executablePath &&
      nodeRuntime?.effectiveExecutableSha256 === receipt.toolchain.node.executableSha256 &&
      nodeRuntime?.version === receipt.toolchain.node.version &&
      nodeRuntime?.observedUserAgent === null &&
      receipt.runtimeManifestSha256 ===
        comparatorRuntimeManifestSha256(receipt.runtimeIdentities) &&
      lanes.get("node-installed-package")?.command?.[0] === nodeRuntime.command,
    "TypeScript comparator runtime identity is incomplete or inconsistent.",
  );
  requireCondition(
    receipt.receiptManifestSha256 ===
      hashManifest(receipt.receipts.map((lane) => [lane.id, laneReceiptDigest(lane)])),
    "TypeScript comparator lane-receipt manifest is inconsistent.",
  );
  const executableEntries = Object.entries(receipt.hashes).filter(
    ([path]) => path === "installed/package.json" || path.startsWith("installed-dist/"),
  );
  const harnessEntries = Object.entries(receipt.hashes).filter(
    ([path]) => path.startsWith("source/consumers/") || path.startsWith("source/test/"),
  );
  const sourceEntries = Object.entries(receipt.hashes).filter(([path]) =>
    path.startsWith("source/"),
  );
  const installedEntries = Object.entries(receipt.hashes).filter(([path]) =>
    path.startsWith("installed-"),
  );
  requireCondition(
    executableEntries.length > 0 &&
      harnessEntries.length > 0 &&
      sourceEntries.length > 0 &&
      installedEntries.length > 0 &&
      receipt.executableTreeSha256 === hashManifest(executableEntries) &&
      receipt.harnessTreeSha256 === hashManifest(harnessEntries) &&
      receipt.sourceTreeSha256 === hashManifest(sourceEntries) &&
      receipt.installedPackageTreeSha256 === hashManifest(installedEntries),
    "TypeScript comparator executable, harness, source or installed-package tree digest is inconsistent.",
  );
  requireCondition(
    Array.isArray(receipt.sourceInventory) &&
      receipt.sourceInventory.length === sourceEntries.length &&
      new Set(receipt.sourceInventory).size === receipt.sourceInventory.length &&
      JSON.stringify(receipt.sourceInventory.slice().sort()) ===
        JSON.stringify(sourceEntries.map(([path]) => path).sort()),
    "TypeScript comparator source inventory is inconsistent.",
  );
  requireCondition(
    receipt.sourceTreeSha256 === receipt.sourceCommitTreeSha256,
    "TypeScript comparator source bytes do not match the frozen source commit.",
  );
  assertExecutionTreeInventory(
    receipt.executionTrees?.build,
    TYPESCRIPT_COMPARATOR_BUILD_TREE_IDS,
    "TypeScript comparator build",
  );
  assertExecutionTreeInventory(
    receipt.executionTrees?.runtime,
    TYPESCRIPT_COMPARATOR_RUNTIME_TREE_IDS,
    "TypeScript comparator runtime",
  );
  const installedNoble = receipt.executionTrees.runtime.trees.find(
    ({ id }) => id === "noble-hashes-installed",
  );
  const sourceNoble = receipt.executionTrees.build.trees.find(
    ({ id }) => id === "noble-hashes-source",
  );
  requireCondition(
    installedNoble?.packageName === "@noble/hashes" &&
      sourceNoble?.packageName === "@noble/hashes" &&
      installedNoble.packageVersion === sourceNoble.packageVersion &&
      installedNoble.treeSha256 === sourceNoble.treeSha256 &&
      installedNoble.rootSymlinkTarget === null,
    "TypeScript comparator installed runtime dependency does not match the built source dependency bytes.",
  );
  return receipt;
}

export function assertScaleQualificationReceipt(receipt, implementationCommit, expected = {}) {
  requireCondition(
    receipt?.schemaVersion === SCALE_QUALIFICATION_SCHEMA_VERSION,
    "Scale qualification has an unsupported schemaVersion.",
  );
  requireCondition(receipt.status === "pass", "Scale qualification is not successful.");
  requireCondition(
    receipt.cleanCommittedTree === true &&
      Array.isArray(receipt.approvedDirtyPaths) &&
      receipt.approvedDirtyPaths.length === 0 &&
      receipt.implementationCommit === implementationCommit,
    "Scale qualification is not bound to the current clean implementation commit.",
  );
  requireCondition(
    receipt.source?.treeSha256 === hashManifest(Object.entries(receipt.source?.hashes ?? {})) &&
      JSON.stringify(Object.keys(receipt.source?.hashes ?? {}).sort()) ===
        JSON.stringify(SCALE_REQUIRED_SOURCE_FILES.slice().sort()),
    "Scale qualification source tree is incomplete or inconsistent.",
  );
  requireCondition(
    receipt.source.treeSha256 === receipt.source.commitTreeSha256,
    "Scale qualification source bytes do not match the frozen source commit.",
  );
  requireCondition(
    assertRustBuildProvenance(receipt.rustBuildProvenance, "Scale qualification") &&
      receipt.build?.rustBuildProvenanceManifestSha256 ===
        receipt.rustBuildProvenance.manifestSha256 &&
      receipt.build?.treeSha256 === hashManifest(Object.entries(receipt.build?.hashes ?? {})) &&
      JSON.stringify(Object.keys(receipt.build?.hashes ?? {}).sort()) ===
        JSON.stringify(SCALE_REQUIRED_BUILD_FILES.slice().sort()) &&
      Object.values(receipt.build?.hashes ?? {}).every((digest) => isSha256(digest)) &&
      SCALE_REQUIRED_BUILD_FILES.every(
        (path) =>
          receipt.rustBuildProvenance.distOutputs.find((entry) => entry.path === path)?.sha256 ===
          receipt.build.hashes[path],
      ) &&
      receipt.build?.wasmSha256 === receipt.build?.hashes?.["dist/core.wasm"] &&
      isSha256(receipt.build?.receiptSha256) &&
      receipt.build?.receipt === "build.json",
    "Scale qualification build identity is incomplete or inconsistent.",
  );
  const toolchain = new Map(receipt.toolchain?.map((tool) => [tool.id, tool]));
  requireCondition(
    Array.isArray(receipt.toolchain) &&
      receipt.toolchain.length === SCALE_REQUIRED_TOOLCHAIN_IDS.length &&
      toolchain.size === receipt.toolchain.length,
    "Scale qualification toolchain inventory is incomplete or duplicated.",
  );
  for (const id of SCALE_REQUIRED_TOOLCHAIN_IDS) {
    const tool = toolchain.get(id);
    requireCondition(
      tool &&
        Array.isArray(tool.command) &&
        tool.command.length > 0 &&
        tool.exitCode === 0 &&
        tool.signal === null &&
        tool.error === null &&
        typeof tool.version === "string" &&
        tool.version.length > 0 &&
        typeof tool.executablePath === "string" &&
        tool.executablePath.length > 0 &&
        isSha256(tool.executableSha256),
      `Scale qualification toolchain identity is incomplete for ${id}.`,
    );
  }
  const expectedBindings = {
    implementationCommit: receipt.implementationCommit,
    sourceTreeSha256: receipt.source.treeSha256,
    rustBuildProvenanceManifestSha256: receipt.rustBuildProvenance.manifestSha256,
    wasmSha256: receipt.build.wasmSha256,
    nodeExecutablePath: toolchain.get("node").executablePath,
    nodeExecutableSha256: toolchain.get("node").executableSha256,
  };
  requireCondition(
    JSON.stringify(receipt.build.bindings) === JSON.stringify(expectedBindings),
    "Scale qualification worker bindings are incomplete or inconsistent.",
  );
  requireCondition(
    receipt.build?.receiptBindingsSha256 === canonicalJsonSha256(expectedBindings),
    "Scale qualification build receipt is not bound to the admitted worker identities.",
  );
  if (expected.sourceTreeSha256)
    requireCondition(
      receipt.source.treeSha256 === expected.sourceTreeSha256,
      "Scale qualification source tree does not match the expected source.",
    );
  if (expected.wasmSha256)
    requireCondition(
      receipt.build.wasmSha256 === expected.wasmSha256,
      "Scale qualification Wasm does not match the expected build.",
    );
  if (expected.rustBuildProvenanceManifestSha256)
    requireCondition(
      receipt.rustBuildProvenance.manifestSha256 === expected.rustBuildProvenanceManifestSha256,
      "Scale qualification Rust build provenance does not match the qualified Rust/Wasm build.",
    );
  requireCondition(
    receipt.featureCap === SCALE_FEATURE_CAP,
    "Scale qualification feature cap changed.",
  );
  requireCondition(
    receipt.cellTimeoutMs === SCALE_CELL_TIMEOUT_MS,
    "Scale qualification cell timeout changed.",
  );
  requireCondition(
    receipt.sharedSelfComparisonCountedOnce === true &&
      receipt.retainedCopiesReportedSeparately === true,
    "Scale qualification copy-counting policy is incomplete.",
  );
  requireCondition(
    JSON.stringify(receipt.sizes) === JSON.stringify(SCALE_SIZES) &&
      JSON.stringify(receipt.profiles) === JSON.stringify(SCALE_PROFILES) &&
      JSON.stringify(receipt.seeds) === JSON.stringify(SCALE_SEEDS) &&
      JSON.stringify(receipt.modes) === JSON.stringify(SCALE_MODES),
    "Scale qualification matrix axes changed.",
  );
  requireCondition(
    JSON.stringify(receipt.selectedOptions) === JSON.stringify(SCALE_SELECTED_OPTIONS),
    "Scale qualification does not use the selected storage configuration.",
  );
  const expectedCells =
    SCALE_SIZES.length * SCALE_PROFILES.length * SCALE_SEEDS.length * SCALE_MODES.length;
  requireCondition(
    Array.isArray(receipt.cells) && receipt.cells.length === expectedCells,
    "Scale qualification matrix is incomplete.",
  );
  const observed = new Set();
  const expectedMatrix = [];
  for (const features of SCALE_SIZES)
    for (const profile of SCALE_PROFILES)
      for (const seed of SCALE_SEEDS)
        for (const mode of SCALE_MODES) expectedMatrix.push({ features, profile, seed, mode });
  for (const [index, cell] of receipt.cells.entries()) {
    requireCondition(cell.outcome === "pass", "Scale qualification contains a failed cell.");
    requireCondition(
      typeof cell.receipt === "string" && isSha256(cell.receiptSha256),
      "Scale qualification cell receipt identity is incomplete.",
    );
    const key = [cell.cell?.features, cell.cell?.profile, cell.cell?.seed, cell.cell?.mode].join(
      "/",
    );
    requireCondition(
      SCALE_SIZES.includes(cell.cell?.features) &&
        SCALE_PROFILES.includes(cell.cell?.profile) &&
        SCALE_SEEDS.includes(cell.cell?.seed) &&
        SCALE_MODES.includes(cell.cell?.mode),
      `Scale qualification contains an unexpected cell ${key}.`,
    );
    requireCondition(!observed.has(key), `Scale qualification duplicates ${key}.`);
    const expectedCell = expectedMatrix[index];
    const expectedReceipt = `${String(index + 1).padStart(3, "0")}-${expectedCell.features}-${expectedCell.profile}-${expectedCell.seed}-${expectedCell.mode}.json`;
    requireCondition(
      JSON.stringify(cell.cell) === JSON.stringify(expectedCell) &&
        cell.receipt === expectedReceipt,
      `Scale qualification cell order or filename changed at ${index + 1}.`,
    );
    observed.add(key);
  }
  for (const features of SCALE_SIZES)
    for (const profile of SCALE_PROFILES)
      for (const seed of SCALE_SEEDS)
        for (const mode of SCALE_MODES)
          requireCondition(
            observed.has([features, profile, seed, mode].join("/")),
            `Scale qualification is missing ${features}/${profile}/${seed}/${mode}.`,
          );
  requireCondition(
    receipt.cellsManifestSha256 ===
      hashManifest(receipt.cells.map(({ receipt: path, receiptSha256 }) => [path, receiptSha256])),
    "Scale qualification cell manifest digest is inconsistent.",
  );
  requireCondition(
    receipt.methods?.timing?.includes("no decision timing") &&
      receipt.methods?.nativeBrowserProcessTree?.includes("not measured"),
    "Scale qualification improperly claims decision timing or qualified browser memory.",
  );
  requireCondition(
    receipt.finalMeasurement === false,
    "Scale qualification must remain non-decision qualification evidence.",
  );
  return receipt;
}

const requiredMemoryStats = Object.freeze([
  "livePreparedHandles",
  "liveSelectionHandles",
  "canonicalRowMirrorsInJs",
  "uniqueRevisionOwners",
  "aggregateRetainedRevisionCopies",
  "liveCanonicalWireBytes",
  "liveCanonicalOwnedBytes",
  "liveLookupIndexKeyBytes",
  "liveLookupIndexMapBytes",
  "liveLookupIndexBytes",
  "liveCanonicalUniqueContainerNodes",
  "liveCanonicalContainerReferences",
  "liveCanonicalSharedContainerNodes",
  "liveCanonicalReusedContainerReferences",
  "liveTypedStoreBytes",
  "liveSelectionOrdinalElements",
  "liveSelectionOrdinalBytes",
  "estimatedLiveRustOwnedBytes",
  "rustAllocatorLiveBytes",
  "rustAllocatorPeakBytes",
  "rustAllocatorAllocationCalls",
  "rustAllocatorCumulativeAllocatedBytes",
  "wasmCommittedBytes",
]);
const requireMemoryStats = (stats, label) => {
  requireCondition(
    stats &&
      requiredMemoryStats.every((key) => Number.isSafeInteger(stats[key]) && stats[key] >= 0) &&
      stats.canonicalRowMirrorsInJs === 0 &&
      stats.aggregateRetainedRevisionCopies ===
        stats.livePreparedHandles + stats.liveSelectionHandles &&
      stats.uniqueRevisionOwners <= stats.aggregateRetainedRevisionCopies &&
      stats.liveCanonicalUniqueContainerNodes <= stats.liveCanonicalContainerReferences &&
      stats.liveCanonicalSharedContainerNodes <= stats.liveCanonicalUniqueContainerNodes &&
      stats.liveCanonicalReusedContainerReferences ===
        stats.liveCanonicalContainerReferences - stats.liveCanonicalUniqueContainerNodes &&
      stats.liveSelectionOrdinalBytes === stats.liveSelectionOrdinalElements * 4 &&
      stats.liveLookupIndexBytes ===
        stats.liveLookupIndexKeyBytes + stats.liveLookupIndexMapBytes &&
      stats.estimatedLiveRustOwnedBytes ===
        stats.liveCanonicalOwnedBytes +
          stats.liveLookupIndexBytes +
          stats.liveTypedStoreBytes +
          stats.liveSelectionOrdinalBytes,
    `Scale cell ${label} memory inventory is incomplete.`,
  );
};

const exactOwners = (stats, prepared, selections, owners, copies) =>
  stats.livePreparedHandles === prepared &&
  stats.liveSelectionHandles === selections &&
  stats.uniqueRevisionOwners === owners &&
  stats.aggregateRetainedRevisionCopies === copies;
const logicallyDisposed = (stats) =>
  exactOwners(stats, 0, 0, 0, 0) &&
  stats.liveCanonicalWireBytes === 0 &&
  stats.liveCanonicalOwnedBytes === 0 &&
  stats.liveLookupIndexKeyBytes === 0 &&
  stats.liveLookupIndexMapBytes === 0 &&
  stats.liveLookupIndexBytes === 0 &&
  stats.liveTypedStoreBytes === 0 &&
  stats.liveSelectionOrdinalElements === 0 &&
  stats.liveSelectionOrdinalBytes === 0 &&
  stats.estimatedLiveRustOwnedBytes === 0;
const sameJson = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const recomputeOwnerChecks = (mode, result) => {
  if (mode === "lifecycle")
    return {
      oneUniqueRevisionWhileThreeHandles: exactOwners(result.retained, 1, 2, 1, 3),
      selectionPinnedAfterPreparedRelease: exactOwners(result.afterPreparedRelease, 0, 2, 1, 2),
      logicalOwnersDisposed: logicallyDisposed(result.disposed),
    };
  if (mode === "shared-session")
    return {
      twoConsumersShareOneRevision: exactOwners(result.retained, 1, 3, 1, 4),
      lastConsumerPinsRevision: exactOwners(result.pinnedByConsumerA, 0, 1, 1, 1),
      logicalOwnersDisposed: logicallyDisposed(result.disposed),
    };
  if (mode === "overlap-history")
    return {
      twoDistinctRevisionOwners: exactOwners(result.overlap, 2, 2, 2, 4),
      selectionsPinBothHistoricalRevisions: exactOwners(result.historyPinned, 0, 2, 2, 2),
      releasingOldHistoryLeavesNewRevision: exactOwners(result.newOnly, 0, 1, 1, 1),
      logicalOwnersDisposed: logicallyDisposed(result.disposed),
    };
  if (mode === "revisions10-retained")
    return {
      overlapReachedTwoPreparedRevisions: result.maximumLivePreparedHandles === 2,
      retainedHistoryBoundedToThree:
        result.revisions === 10 &&
        result.retainedCompactSelections === 3 &&
        result.retainedMaterializedResults === 3 &&
        Array.isArray(result.retainedMaterializedCounts) &&
        result.retainedMaterializedCounts.length === 3,
      retainedRevisionOwnersBounded:
        Number.isSafeInteger(result.maximumUniqueRevisionOwners) &&
        result.maximumUniqueRevisionOwners <= 5 &&
        Number.isSafeInteger(result.maximumAggregateRetainedRevisionCopies) &&
        result.maximumAggregateRetainedRevisionCopies <= 7,
      retainedOwnersReportedSeparately: exactOwners(result.retained, 1, 3, 4, 4),
      logicalOwnersDisposed: logicallyDisposed(result.disposed),
    };
  return {
    onePreparedOwnerDuringCycles: result.cycles === 100 && exactOwners(result.retained, 1, 0, 1, 1),
    allSelectionsDisposed:
      result.committedBytes &&
      ["first", "last", "maximum"].every(
        (key) =>
          Number.isSafeInteger(result.committedBytes[key]) && result.committedBytes[key] >= 0,
      ) &&
      result.committedBytes.maximum >= result.committedBytes.first &&
      result.committedBytes.maximum >= result.committedBytes.last,
    logicalOwnersDisposed: logicallyDisposed(result.disposed),
  };
};

const assertScaleCellProcessEnvelope = (receipt, expectedCell, bindings) => {
  requireCondition(
    receipt?.schemaVersion === SCALE_CELL_SCHEMA_VERSION,
    "Scale cell has an unsupported schemaVersion.",
  );
  requireCondition(
    exactObjectKeys(bindings, SCALE_BINDING_KEYS) &&
      isGitCommit(bindings.implementationCommit) &&
      [
        "sourceTreeSha256",
        "rustBuildProvenanceManifestSha256",
        "wasmSha256",
        "nodeExecutableSha256",
      ].every((field) => isSha256(bindings[field])) &&
      typeof bindings.nodeExecutablePath === "string" &&
      bindings.nodeExecutablePath.length > 0,
    "Scale cell expected source/build bindings are incomplete.",
  );
  requireCondition(
    JSON.stringify(receipt.cell) === JSON.stringify(expectedCell),
    "Scale cell identity does not match its summary entry.",
  );
  requireCondition(
    typeof receipt.startedAt === "string" &&
      !Number.isNaN(Date.parse(receipt.startedAt)) &&
      typeof receipt.endedAt === "string" &&
      !Number.isNaN(Date.parse(receipt.endedAt)) &&
      Date.parse(receipt.endedAt) >= Date.parse(receipt.startedAt) &&
      Array.isArray(receipt.command) &&
      receipt.command.length === 9 &&
      receipt.command[0] === bindings.nodeExecutablePath &&
      receipt.command[1] === "--max-old-space-size=6144" &&
      typeof receipt.command[2] === "string" &&
      receipt.command[2].endsWith("/scripts/qualify-scale.mjs") &&
      JSON.stringify(receipt.command.slice(-6, -1)) ===
        JSON.stringify([
          "--worker",
          String(expectedCell.features),
          expectedCell.profile,
          String(expectedCell.seed),
          expectedCell.mode,
        ]) &&
      typeof receipt.command.at(-1) === "string" &&
      (() => {
        try {
          return JSON.stringify(JSON.parse(receipt.command.at(-1))) === JSON.stringify(bindings);
        } catch {
          return false;
        }
      })() &&
      receipt.runtime?.executablePath === bindings.nodeExecutablePath &&
      receipt.runtime?.executableSha256 === bindings.nodeExecutableSha256 &&
      (receipt.exitCode === null || Number.isSafeInteger(receipt.exitCode)) &&
      (receipt.signal === null || typeof receipt.signal === "string") &&
      typeof receipt.stdout === "string" &&
      typeof receipt.stderr === "string" &&
      (receipt.error === null || typeof receipt.error === "string") &&
      (receipt.errorCode === null || typeof receipt.errorCode === "string") &&
      (receipt.verificationError === undefined ||
        receipt.verificationError === null ||
        typeof receipt.verificationError === "string"),
    "Scale cell process receipt is incomplete or inconsistent.",
  );
  return receipt;
};

export function assertScaleCellReceipt(receipt, expectedCell, bindings) {
  assertScaleCellProcessEnvelope(receipt, expectedCell, bindings);
  requireCondition(
    receipt.outcome === "pass" && receipt.exitCode === 0 && receipt.signal === null,
    "Scale cell is not a successful completed process.",
  );
  requireCondition(
    receipt.failureClassification === null,
    "Scale cell success carries a contradictory failure classification.",
  );
  requireCondition(
    receipt.stderr === "" &&
      receipt.error === null &&
      receipt.errorCode === null &&
      (receipt.verificationError === undefined || receipt.verificationError === null),
    "Scale cell successful process receipt is incomplete or inconsistent.",
  );
  const output = receipt.output;
  requireCondition(
    output?.schemaVersion === SCALE_WORKER_SCHEMA_VERSION &&
      output.ok === true &&
      output.features === expectedCell.features &&
      output.profile === expectedCell.profile &&
      output.seed === expectedCell.seed &&
      output.mode === expectedCell.mode,
    "Scale cell worker output does not match its declared cell.",
  );
  requireCondition(
    output.runtime?.executablePath === bindings.nodeExecutablePath &&
      output.runtime?.executableSha256 === bindings.nodeExecutableSha256,
    "Scale cell worker runtime identity does not match the frozen binding.",
  );
  requireCondition(
    exactObjectKeys(output.bindings, Object.keys(bindings)) &&
      JSON.stringify(output.bindings) === JSON.stringify(bindings),
    "Scale cell build/source bindings do not match its qualification summary.",
  );
  const pairs = expectedCell.features * (expectedCell.profile === "balanced" ? 0.5 : 1.5);
  const expectedInventory = {
    assemblies: 1,
    sequences: 1,
    annotationSets: 2,
    features: expectedCell.features,
    anchorPairs: pairs,
    observations: pairs * (expectedCell.profile === "balanced" ? 2 : 4),
    blocks: expectedCell.features * (expectedCell.profile === "balanced" ? 0.01 : 0.02),
    memberships: expectedCell.features * (expectedCell.profile === "balanced" ? 0.6 : 2),
    sources: 2,
    sourceGroups: 2,
    sourceMappings: 2,
    scoreDefinitions: 1,
  };
  requireCondition(
    JSON.stringify(output.inventory) === JSON.stringify(expectedInventory) &&
      expectedCell.features <= SCALE_FEATURE_CAP &&
      output.callerCopies ===
        (expectedCell.mode === "overlap-history"
          ? 2
          : expectedCell.mode === "revisions10-retained"
            ? 10
            : 1) &&
      Number.isSafeInteger(output.callerJsonCodeUnits) &&
      output.callerJsonCodeUnits > 0 &&
      Number.isSafeInteger(output.callerJsonUtf8Bytes) &&
      output.callerJsonUtf8Bytes > 0 &&
      output.callerJsonUtf8Bytes >= output.callerJsonCodeUnits,
    "Scale cell input inventory or cap binding is invalid.",
  );
  const expectedOwnerChecks = SCALE_OWNER_CHECKS[expectedCell.mode];
  const recomputedOwnerChecks = recomputeOwnerChecks(expectedCell.mode, output.result);
  requireCondition(
    output.result?.ownerChecks &&
      JSON.stringify(Object.keys(output.result.ownerChecks)) ===
        JSON.stringify(expectedOwnerChecks) &&
      sameJson(output.result.ownerChecks, recomputedOwnerChecks) &&
      Object.values(recomputedOwnerChecks).every((value) => value === true),
    "Scale cell ownership/lifecycle checks did not all pass.",
  );
  const memoryFields = {
    lifecycle: ["before", "retained", "afterPreparedRelease", "disposed"],
    "shared-session": ["retained", "pinnedByConsumerA", "disposed"],
    "overlap-history": ["overlap", "historyPinned", "newOnly", "disposed"],
    "revisions10-retained": ["retained", "disposed"],
    cycles100: ["retained", "disposed"],
  }[expectedCell.mode];
  for (const field of memoryFields) requireMemoryStats(output.result[field], field);
  if (expectedCell.mode === "lifecycle")
    requireCondition(
      sameJson(output.result.regionCounts, output.result.retainedRegionCounts) &&
        sameJson(
          output.result.blockMaterializedCounts,
          output.result.retainedBlockMaterializedCounts,
        ),
      "Scale lifecycle retained outputs changed after prepared disposal.",
    );
  if (expectedCell.mode === "shared-session")
    requireCondition(
      sameJson(output.result.consumerACounts, output.result.retainedConsumerACounts),
      "Scale shared-session retained output changed after owner disposal.",
    );
  if (expectedCell.mode === "overlap-history")
    requireCondition(
      output.callerCopies === 2 &&
        output.result.callerJsonCodeUnitsPerRevision === output.callerJsonCodeUnits &&
        output.result.callerJsonUtf8BytesPerRevision === output.callerJsonUtf8Bytes &&
        sameJson(output.result.oldCounts, output.result.retainedOldCounts) &&
        sameJson(output.result.newCounts, output.result.retainedNewCounts),
      "Scale overlap-history retained outputs or caller-copy accounting are inconsistent.",
    );
  if (expectedCell.mode === "revisions10-retained")
    requireCondition(
      output.callerCopies === 10 &&
        output.result.callerJsonCodeUnitsPerRevision === output.callerJsonCodeUnits &&
        output.result.callerJsonUtf8BytesPerRevision === output.callerJsonUtf8Bytes,
      "Scale retained-history caller-copy accounting is inconsistent.",
    );
  requireCondition(
    output.processMemory &&
      ["rss", "heapTotal", "heapUsed", "external", "arrayBuffers"].every(
        (key) => Number.isSafeInteger(output.processMemory[key]) && output.processMemory[key] >= 0,
      ) &&
      typeof output.note === "string" &&
      output.note.includes("development qualification telemetry") &&
      receipt.stdout.trim() === JSON.stringify(output),
    "Scale cell output/process telemetry is inconsistent.",
  );
  return receipt;
}

export function classifyScaleCellFailure({
  outcome,
  error,
  errorCode,
  signal,
  stderr,
  verificationError,
}) {
  if (outcome === "pass") return null;
  if (verificationError) return "execution-or-verification-failure";
  if (errorCode === "ETIMEDOUT" || error?.code === "ETIMEDOUT" || signal === "SIGTERM")
    return "timeout";
  if (
    /Rust allocator failed to reserve [1-9][0-9]* bytes/.test(stderr ?? "") ||
    /Wasm input allocation\/copy failed:.*(?:out of memory|memory\.grow|failed to grow|Maximum memory size exceeded|Cannot enlarge memory)/is.test(
      stderr ?? "",
    )
  )
    return "wasm-capacity-or-allocation-trap";
  return "execution-or-verification-failure";
}

export function assertFailedScaleCellReceipt(receipt, expectedCell, bindings) {
  assertScaleCellProcessEnvelope(receipt, expectedCell, bindings);
  requireCondition(receipt.outcome === "fail", "Scale cell is not a failed process receipt.");
  const expectedClassification = classifyScaleCellFailure({
    outcome: receipt.outcome,
    errorCode: receipt.errorCode,
    signal: receipt.signal,
    stderr: receipt.stderr,
    verificationError: receipt.verificationError,
  });
  requireCondition(
    receipt.failureClassification === expectedClassification && expectedClassification !== null,
    "Scale cell failure classification is inconsistent with its process evidence.",
  );
  requireCondition(
    receipt.exitCode !== 0 ||
      receipt.signal !== null ||
      receipt.error !== null ||
      typeof receipt.verificationError === "string" ||
      receipt.output?.ok !== true,
    "Scale cell failure receipt contains no failing process or verification evidence.",
  );
  if (receipt.output !== null)
    requireCondition(
      receipt.output?.schemaVersion === SCALE_WORKER_SCHEMA_VERSION &&
        receipt.output.features === expectedCell.features &&
        receipt.output.profile === expectedCell.profile &&
        receipt.output.seed === expectedCell.seed &&
        receipt.output.mode === expectedCell.mode &&
        receipt.output.runtime?.executablePath === bindings.nodeExecutablePath &&
        receipt.output.runtime?.executableSha256 === bindings.nodeExecutableSha256 &&
        exactObjectKeys(receipt.output.bindings, Object.keys(bindings)) &&
        JSON.stringify(receipt.output.bindings) === JSON.stringify(bindings),
      "Scale cell failed worker output does not match its declared cell and bindings.",
    );
  return receipt;
}

export function finalizeScaleCellReceipt(receipt, expectedCell, bindings) {
  receipt.failureClassification = classifyScaleCellFailure({
    outcome: receipt.outcome,
    errorCode: receipt.errorCode,
    signal: receipt.signal,
    stderr: receipt.stderr,
  });
  let verificationError = null;
  try {
    if (receipt.outcome === "pass") assertScaleCellReceipt(receipt, expectedCell, bindings);
    else assertFailedScaleCellReceipt(receipt, expectedCell, bindings);
  } catch (error) {
    verificationError = error instanceof Error ? error.message : String(error);
    receipt.outcome = "fail";
  }
  receipt.verificationError = verificationError;
  receipt.failureClassification = classifyScaleCellFailure({
    outcome: receipt.outcome,
    errorCode: receipt.errorCode,
    signal: receipt.signal,
    stderr: receipt.stderr,
    verificationError,
  });
  return receipt;
}

const artifactIdentityIsValid = (artifact, path) =>
  artifact?.path === path &&
  Number.isSafeInteger(artifact.bytes) &&
  artifact.bytes > 0 &&
  isSha256(artifact.sha256);

export function assertScaleInfeasibilityReceipt(receipt, scaleQualification, cellReceipt) {
  requireCondition(
    receipt?.schemaVersion === SCALE_INFEASIBILITY_SCHEMA_VERSION,
    "Wasm32 infeasibility handoff has an unsupported schemaVersion.",
  );
  requireCondition(
    receipt.status === "blocked" &&
      receipt.scope === "CO-B/CO-C Stage 2 Wasm32 infeasibility handoff" &&
      receipt.finalMeasurement === false &&
      receipt.parityEquivalentSuccess === false &&
      receipt.freezeBAuthorized === false &&
      receipt.productionMigrationAuthorized === false,
    "Wasm32 infeasibility handoff overstates its acceptance scope.",
  );
  requireCondition(
    typeof receipt.createdAt === "string" &&
      !Number.isNaN(Date.parse(receipt.createdAt)) &&
      receipt.implementationCommit === scaleQualification?.implementationCommit &&
      receipt.cleanCommittedTree === true &&
      scaleQualification?.cleanCommittedTree === true &&
      Array.isArray(scaleQualification?.approvedDirtyPaths) &&
      scaleQualification.approvedDirtyPaths.length === 0 &&
      scaleQualification.status === "fail",
    "Wasm32 infeasibility handoff is not bound to one failed clean committed run.",
  );
  requireCondition(
    JSON.stringify(receipt.diagnosticCell) === JSON.stringify(SCALE_DIAGNOSTIC_CELL) &&
      JSON.stringify(scaleQualification.qualificationLimit) ===
        JSON.stringify({ kind: "cell", cell: SCALE_DIAGNOSTIC_CELL }) &&
      Array.isArray(scaleQualification.cells) &&
      scaleQualification.cells.length === 1 &&
      JSON.stringify(scaleQualification.cells[0].cell) === JSON.stringify(SCALE_DIAGNOSTIC_CELL) &&
      scaleQualification.cells[0].outcome === "fail",
    "Wasm32 infeasibility handoff does not bind the exact frozen diagnostic workload.",
  );
  requireCondition(
    receipt.featureCap === SCALE_FEATURE_CAP &&
      receipt.cellTimeoutMs === SCALE_CELL_TIMEOUT_MS &&
      JSON.stringify(receipt.selectedOptions) === JSON.stringify(SCALE_SELECTED_OPTIONS) &&
      receipt.workloadUnshortened === true &&
      receipt.nativeRustMaySubstitute === false,
    "Wasm32 infeasibility handoff changed the frozen cap, workload or substitution policy.",
  );
  const bindings = scaleQualification.build?.bindings;
  assertFailedScaleCellReceipt(cellReceipt, SCALE_DIAGNOSTIC_CELL, bindings);
  requireCondition(
    cellReceipt.failureClassification === "wasm-capacity-or-allocation-trap" &&
      receipt.failureClassification === cellReceipt.failureClassification &&
      receipt.exitCode === cellReceipt.exitCode &&
      receipt.signal === cellReceipt.signal &&
      receipt.errorCode === cellReceipt.errorCode &&
      receipt.error === cellReceipt.error &&
      receipt.stderrSha256 === sha256(Buffer.from(cellReceipt.stderr)),
    "Wasm32 infeasibility handoff is not supported by a classified allocation trap.",
  );
  requireCondition(
    receipt.sourceTreeSha256 === scaleQualification.source?.treeSha256 &&
      receipt.sourceCommitTreeSha256 === scaleQualification.source?.commitTreeSha256 &&
      receipt.sourceTreeSha256 === receipt.sourceCommitTreeSha256 &&
      receipt.wasmSha256 === scaleQualification.build?.wasmSha256 &&
      receipt.rustBuildProvenanceManifestSha256 ===
        scaleQualification.rustBuildProvenance?.manifestSha256 &&
      receipt.nodeExecutablePath === bindings?.nodeExecutablePath &&
      receipt.nodeExecutableSha256 === bindings?.nodeExecutableSha256,
    "Wasm32 infeasibility handoff source, build or runtime binding is inconsistent.",
  );
  requireCondition(
    artifactIdentityIsValid(receipt.artifacts?.summary, "scale-qualification.json") &&
      artifactIdentityIsValid(receipt.artifacts?.build, "build.json") &&
      artifactIdentityIsValid(receipt.artifacts?.cell, scaleQualification.cells[0].receipt) &&
      receipt.artifacts.summary.sha256 === receipt.summarySha256 &&
      receipt.artifacts.build.sha256 === scaleQualification.build.receiptSha256 &&
      receipt.artifacts.cell.sha256 === scaleQualification.cells[0].receiptSha256,
    "Wasm32 infeasibility handoff artifact inventory is incomplete or inconsistent.",
  );
  requireCondition(
    receipt.reproduction?.cwd === "experiments/rust-wasm-core" &&
      receipt.reproduction?.environment?.CO_B_SCALE_ONLY_CELL ===
        `${SCALE_DIAGNOSTIC_CELL.features}:${SCALE_DIAGNOSTIC_CELL.profile}:${SCALE_DIAGNOSTIC_CELL.seed}:${SCALE_DIAGNOSTIC_CELL.mode}` &&
      JSON.stringify(receipt.reproduction?.command) ===
        JSON.stringify(["npm", "run", "qualify:scale", "--", "<new-exclusive-directory>"]),
    "Wasm32 infeasibility handoff reproduction command is incomplete.",
  );
  return receipt;
}

export function assertMemoryMethodsReceipt(receipt, implementationCommit) {
  requireApprovedReceipt(
    receipt,
    "co-c-memory-methods/v1",
    implementationCommit,
    "Memory-method receipt",
  );
  requireCondition(
    exactObjectKeys(receipt.methods, FREEZE_MEMORY_METHOD_KEYS),
    "Memory methods have an incomplete or unexpected inventory.",
  );
  for (const key of FREEZE_MEMORY_METHOD_KEYS) {
    const method = receipt.methods[key];
    requireCondition(
      method &&
        typeof method === "object" &&
        !Array.isArray(method) &&
        method.qualified === true &&
        typeof method.measurement === "string" &&
        method.measurement.length > 0 &&
        typeof method.errorBound === "string" &&
        method.errorBound.length > 0 &&
        typeof method.peakProtocol === "string" &&
        method.peakProtocol.length > 0,
      `Memory-method receipt has an unqualified or incomplete ${key} method.`,
    );
  }
  requireCondition(
    receipt.methodsSha256 === canonicalJsonSha256(receipt.methods),
    "Memory-method receipt methods digest is inconsistent.",
  );
  return receipt;
}

export function assertHostPolicyReceipt(receipt, implementationCommit) {
  requireApprovedReceipt(
    receipt,
    "co-c-host-policy/v1",
    implementationCommit,
    "Host/machine policy receipt",
  );
  requireCondition(
    exactObjectKeys(receipt.hosts, FREEZE_HOST_KEYS),
    "Host policy hosts have an incomplete or unexpected inventory.",
  );
  for (const key of FREEZE_HOST_KEYS) {
    const host = receipt.hosts[key];
    requireCondition(
      host &&
        typeof host === "object" &&
        !Array.isArray(host) &&
        typeof host.runtime === "string" &&
        host.runtime.length > 0 &&
        typeof host.version === "string" &&
        host.version.length > 0 &&
        Array.isArray(host.flags) &&
        typeof host.machineId === "string" &&
        host.machineId.length > 0 &&
        typeof host.executablePath === "string" &&
        host.executablePath.length > 0 &&
        isSha256(host.executableSha256),
      `Host policy is missing ${key} runtime, flags, machine or executable binding.`,
    );
  }
  const floors = receipt.memoryAdoptionAbsoluteFloorBytesByInput;
  requireCondition(
    exactObjectKeys(floors, REQUIRED_THRESHOLD_FLOOR_KEYS) &&
      Object.values(floors).every((value) => Number.isSafeInteger(value) && value > 0),
    "Host policy lacks the exact positive input-specific memory floor inventory.",
  );
  for (const key of ["capacityBudgets", "representativeBudgets", "balanced200kBudgets"])
    requireCondition(
      receipt[key] && typeof receipt[key] === "object" && !Array.isArray(receipt[key]),
      `Host policy is missing ${key}.`,
    );
  const policy = {
    hosts: receipt.hosts,
    memoryAdoptionAbsoluteFloorBytesByInput: floors,
    capacityBudgets: receipt.capacityBudgets,
    representativeBudgets: receipt.representativeBudgets,
    balanced200kBudgets: receipt.balanced200kBudgets,
  };
  requireCondition(
    receipt.policySha256 === canonicalJsonSha256(policy),
    "Host policy digest is inconsistent.",
  );
  return receipt;
}

export function assertEffortEstimateReceipt(receipt, implementationCommit) {
  requireApprovedReceipt(
    receipt,
    "co-c-effort-estimate/v1",
    implementationCommit,
    "Effort estimate receipt",
  );
  requireCondition(
    Number.isFinite(receipt.estimatedPersonDays) &&
      receipt.estimatedPersonDays > 0 &&
      Array.isArray(receipt.assumptions) &&
      receipt.assumptions.length > 0 &&
      receipt.assumptions.every(
        (assumption) => typeof assumption === "string" && assumption.length > 0,
      ) &&
      receipt.estimateSha256 ===
        canonicalJsonSha256({
          estimatedPersonDays: receipt.estimatedPersonDays,
          assumptions: receipt.assumptions,
        }),
    "Effort estimate is incomplete or has an inconsistent digest.",
  );
  return receipt;
}

export function assertRepresentativeEvidence(
  manifest,
  approval,
  expectedRepresentative,
  artifactIdentities,
) {
  const expectedKeys = ["dataset", "report", "manifest", "approval"];
  requireCondition(
    exactObjectKeys(expectedRepresentative, expectedKeys) &&
      exactObjectKeys(artifactIdentities, expectedKeys),
    "Representative evidence has an incomplete or unexpected artifact inventory.",
  );
  for (const key of expectedKeys) {
    const expected = expectedRepresentative[key];
    const actual = artifactIdentities[key];
    requireCondition(
      expected &&
        actual &&
        typeof expected.path === "string" &&
        expected.path.length > 0 &&
        isSha256(expected.sha256) &&
        typeof actual.path === "string" &&
        actual.path.length > 0 &&
        isSha256(actual.sha256) &&
        actual.sha256 === expected.sha256 &&
        Number.isSafeInteger(actual.bytes) &&
        actual.bytes > 0 &&
        (expected.bytes === undefined || actual.bytes === expected.bytes),
      `Representative ${key} identity does not match the approved evidence.`,
    );
  }
  requireCondition(
    manifest?.schemaVersion === "co-c-representative-manifest/v1" &&
      manifest.status === "approved" &&
      manifest.dataset?.sha256 === expectedRepresentative.dataset.sha256 &&
      manifest.dataset?.bytes === expectedRepresentative.dataset.bytes &&
      manifest.report?.sha256 === expectedRepresentative.report.sha256 &&
      manifest.report?.bytes === expectedRepresentative.report.bytes &&
      manifest.maximumFeaturesPerDatasetRevision === SCALE_FEATURE_CAP &&
      manifest.counts?.features === 58_489,
    "Representative manifest content or cap binding is incomplete.",
  );
  requireCondition(
    approval?.schemaVersion === "co-c-representative-approval/v1" &&
      approval.status === "approved" &&
      approval.localStudyOnly === true &&
      approval.preOutcome === true &&
      approval.outcomeBlind === true &&
      approval.outcomesObservedBeforeApproval === false &&
      typeof approval.approvedAt === "string" &&
      !Number.isNaN(Date.parse(approval.approvedAt)) &&
      typeof approval.approvedBy === "string" &&
      approval.approvedBy.length > 0 &&
      approval.approvedBy !== "implementation-author" &&
      approval.manifestSha256 === expectedRepresentative.manifest.sha256 &&
      approval.datasetSha256 === expectedRepresentative.dataset.sha256 &&
      approval.reportSha256 === expectedRepresentative.report.sha256,
    "Representative approval content or artifact binding is incomplete.",
  );
  return { manifest, approval, artifacts: artifactIdentities };
}

export function assertScaleBuildReceipt(receipt, scaleQualification) {
  requireCondition(
    receipt?.exitCode === 0 &&
      receipt.signal === null &&
      receipt.error === null &&
      receipt.bindingsSha256 === canonicalJsonSha256(scaleQualification?.build?.bindings) &&
      scaleQualification?.build?.receiptBindingsSha256 ===
        canonicalJsonSha256(scaleQualification.build.bindings),
    "Scale qualification build receipt does not bind the admitted build/source/runtime identities.",
  );
  return receipt;
}

export function assertThresholdPolicyReceipt(receipt, implementationCommit) {
  requireCondition(
    receipt?.schemaVersion === THRESHOLD_POLICY_SCHEMA_VERSION,
    "Threshold policy has an unsupported schemaVersion.",
  );
  requireCondition(receipt.status === "approved", "Threshold policy is not approved.");
  requireCondition(
    receipt.preOutcome === true && receipt.outcomeBlind === true,
    "Threshold policy is not explicitly pre-outcome and outcome-blind.",
  );
  requireCondition(
    typeof receipt.approvedAt === "string" && !Number.isNaN(Date.parse(receipt.approvedAt)),
    "Threshold policy is missing an approval timestamp.",
  );
  requireCondition(
    typeof receipt.approvedBy === "string" && receipt.approvedBy.length > 0,
    "Threshold policy is missing an independent approver.",
  );
  requireCondition(
    receipt.approvedBy !== "implementation-author",
    "Threshold policy approval is not independent.",
  );
  requireCondition(
    receipt.policy && receipt.policySha256 === canonicalJsonSha256(receipt.policy),
    "Threshold policy content does not match policySha256.",
  );
  requireCondition(
    typeof receipt.approvalEvidencePath === "string" &&
      receipt.approvalEvidencePath.length > 0 &&
      isSha256(receipt.approvalEvidenceSha256) &&
      receipt.approvalEvidenceSha256 === receipt.provenance?.approvalEvidenceSha256,
    "Threshold policy approval evidence identity is incomplete or inconsistent.",
  );
  const policy = receipt.policy;
  requireCondition(
    policy.adjustedFamilyAlpha === 0.05 &&
      policy.rustSpeedAdoption?.adjustedLowerRelativeSaving === 0.2 &&
      policy.rustSpeedAdoption?.adjustedLowerAbsoluteSavingMs === 100 &&
      policy.rustSpeedAdoption?.session === "Interactive100" &&
      policy.rustMemoryAdoption?.adjustedLowerRelativeSaving === 0.25 &&
      policy.preparationBenefit?.adjustedLowerRelativeSaving === 0.2 &&
      policy.preparationBenefit?.absoluteSavingMs === 100 &&
      policy.taskBenefit?.adjustedLowerRelativeSaving === 0.2 &&
      policy.taskBenefit?.absoluteSavingMs === 1 &&
      policy.taskBenefit?.approvedSessionRelativeSaving === 0.1 &&
      policy.taskBenefit?.approvedSessionAbsoluteSavingMs === 100 &&
      policy.memoryBenefit100k?.adjustedLowerRelativeSaving === 0.2 &&
      policy.memoryBenefit100k?.absoluteSavingBytes === 32 * 1024 * 1024 &&
      policy.speedChoiceMemoryNonRegression?.relativeUpperRegression === 0.1 &&
      policy.speedChoiceMemoryNonRegression?.absoluteBytes === 16 * 1024 * 1024 &&
      policy.memoryChoiceLatencyNonRegression?.relativeUpperRegression === 0.1 &&
      policy.memoryChoiceLatencyNonRegression?.perActionAbsoluteMs === 1 &&
      policy.memoryChoiceLatencyNonRegression?.perSessionAbsoluteMs === 20,
    "Threshold policy does not contain the frozen Stage 2 criteria.",
  );
  const floors = policy.rustMemoryAdoption?.absoluteFloorBytesByInput;
  requireCondition(
    floors &&
      JSON.stringify(Object.keys(floors).sort()) ===
        JSON.stringify(REQUIRED_THRESHOLD_FLOOR_KEYS.slice().sort()) &&
      Object.values(floors).every((value) => Number.isSafeInteger(value) && value > 0),
    "Threshold policy lacks frozen positive input-specific memory floors.",
  );
  requireCondition(
    receipt.provenance &&
      receipt.provenanceSha256 === canonicalJsonSha256(receipt.provenance) &&
      receipt.provenance.schemaVersion === "co-c-threshold-approval-provenance/v1" &&
      receipt.provenance.approvedAt === receipt.approvedAt &&
      receipt.provenance.approvedBy === receipt.approvedBy &&
      receipt.provenance.preOutcome === receipt.preOutcome &&
      receipt.provenance.outcomeBlind === receipt.outcomeBlind &&
      receipt.provenance.outcomesObservedBeforeApproval ===
        receipt.outcomesObservedBeforeApproval &&
      receipt.provenance.implementationCommit === implementationCommit &&
      typeof receipt.provenance.approverRole === "string" &&
      receipt.provenance.approverRole.length > 0 &&
      isSha256(receipt.provenance.approvalEvidenceSha256),
    "Threshold policy approval provenance is incomplete or inconsistent.",
  );
  requireCondition(
    receipt.implementationCommit === implementationCommit,
    "Threshold policy provenance is not bound to the implementation commit.",
  );
  requireCondition(
    receipt.outcomesObservedBeforeApproval === false,
    "Threshold policy admits prior outcome visibility.",
  );
  return receipt;
}
