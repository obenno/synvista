import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  THRESHOLD_POLICY_SCHEMA_VERSION,
  CARGO_BUILD_ENVIRONMENT_KEYS,
  TYPESCRIPT_COMPARATOR_SCHEMA_VERSION,
  SCALE_MODES,
  SCALE_PROFILES,
  SCALE_CELL_SCHEMA_VERSION,
  SCALE_DIAGNOSTIC_CELL,
  SCALE_CELL_TIMEOUT_MS,
  SCALE_FEATURE_CAP,
  SCALE_QUALIFICATION_SCHEMA_VERSION,
  SCALE_SEEDS,
  SCALE_SELECTED_OPTIONS,
  SCALE_SIZES,
  SCALE_WORKER_SCHEMA_VERSION,
  SCALE_BINDING_KEYS,
  SCALE_OWNER_CHECKS,
  SCALE_REQUIRED_BUILD_FILES,
  SCALE_REQUIRED_SOURCE_FILES,
  SCALE_REQUIRED_TOOLCHAIN_IDS,
  RUST_BUILD_PROVENANCE_SCHEMA_VERSION,
  RUST_BUILD_EXECUTION_TREE_IDS,
  TYPESCRIPT_COMPARATOR_BUILD_TREE_IDS,
  TYPESCRIPT_COMPARATOR_RUNTIME_TREE_IDS,
  FREEZE_HOST_KEYS,
  FREEZE_MEMORY_METHOD_KEYS,
  REQUIRED_THRESHOLD_FLOOR_KEYS,
  assertArtifactUnchanged,
  assertArtifactsUnchanged,
  assertDevelopmentSourceManifest,
  assertEffortEstimateReceipt,
  assertHostPolicyReceipt,
  assertMemoryMethodsReceipt,
  assertRepresentativeEvidence,
  assertRustBuildProvenance,
  assertScaleBuildReceipt,
  assertScaleCellReceipt,
  assertFailedScaleCellReceipt,
  assertScaleInfeasibilityReceipt,
  assertScaleQualificationReceipt,
  assertThresholdPolicyReceipt,
  assertTypeScriptComparatorReceipt,
  classifyScaleCellFailure,
  canonicalJsonSha256,
  createLockedComparatorConsumerManifests,
  cargoBuildEnvironmentManifestSha256,
  captureCargoPackageTreeIdentity,
  comparatorRuntimeManifestSha256,
  developmentSourceFiles,
  finalizeScaleCellReceipt,
  hashManifest,
  nativeLinkManifestSha256,
  nativeLinkTraceToolManifestSha256,
  rustBuildProvenanceManifestSha256,
  sha256,
  treeIdentityManifestSha256,
  writeFreezeBReceipt,
  writeJsonWithFinalIntegrity,
  writeScaleQualificationReceipt,
  writeTypeScriptComparatorReceipt,
} from "../scripts/freeze-contract.mjs";
import { captureRustBuildProvenance } from "../scripts/rust-build-provenance.mjs";
import { writeHostQualificationReceipt } from "../scripts/qualification-contract.mjs";

const digest = (character) => character.repeat(64);
const treeIdentity = (
  id,
  index,
  { packageName = `package-${id}`, packageVersion = "1.0.0", source = "test source" } = {},
) => ({
  id,
  path: `/tree/${id}`,
  realPath: `/real/tree/${id}`,
  rootSymlinkTarget: null,
  packageName,
  packageVersion,
  source,
  fileCount: index + 1,
  directoryCount: 1,
  symlinkCount: 0,
  totalBytes: index + 10,
  treeSha256: digest(String((index + 1) % 10)),
});
const executionTreeInventoryFixture = (ids, scope, options = {}) => {
  const trees = ids.map((id, index) => treeIdentity(id, index, options[id]));
  return { scope, trees, manifestSha256: treeIdentityManifestSha256(trees) };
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
const provenanceFileIdentity = (path, character, bytes = 1) => ({
  path,
  kind: "file",
  bytes,
  sha256: digest(character),
  target: null,
});
const provenanceFileIdentityDigest = (identity) => sha256(Buffer.from(JSON.stringify(identity)));
const createRustBuildProvenanceFixture = ({
  cargoBuildEnvironment,
  executionTrees,
  distHashes,
}) => {
  const packageId = "synvista-rust-wasm-core 0.0.0 (path+file:///repo)";
  const builds = [
    {
      id: "wasm32-release-library",
      command: [
        "cargo",
        "build",
        "--offline",
        "--locked",
        "--release",
        "--target",
        "wasm32-unknown-unknown",
        "--lib",
        "--message-format=json-render-diagnostics",
      ],
      artifacts: [
        {
          packageId,
          manifestPath: "/repo/Cargo.toml",
          target: {
            name: "synvista_rust_wasm_core",
            kind: ["lib"],
            crateTypes: ["cdylib", "rlib"],
          },
          profile: { optLevel: "3" },
          features: [],
          filenames: ["target/wasm32-unknown-unknown/release/synvista_rust_wasm_core.wasm"],
          executable: null,
        },
      ],
      buildScripts: [],
    },
    {
      id: "native-release-runner",
      command: [
        "cargo",
        "build",
        "--offline",
        "--locked",
        "--release",
        "--bin",
        "native-core-check",
        "--message-format=json-render-diagnostics",
      ],
      artifacts: [
        {
          packageId,
          manifestPath: "/repo/Cargo.toml",
          target: { name: "native-core-check", kind: ["bin"], crateTypes: ["bin"] },
          profile: { optLevel: "3" },
          features: [],
          filenames: ["target/release/native-core-check"],
          executable: "target/release/native-core-check",
        },
      ],
      buildScripts: [],
    },
  ];
  const compilerProducts = [
    provenanceFileIdentity(
      "target/wasm32-unknown-unknown/release/synvista_rust_wasm_core.wasm",
      "7",
    ),
    provenanceFileIdentity("target/release/native-core-check", "8"),
  ];
  const distOutputs = Object.entries(distHashes).map(([path, value], index) => ({
    path,
    kind: "file",
    bytes: index + 1,
    sha256: value,
    target: null,
  }));
  const provenance = {
    schemaVersion: RUST_BUILD_PROVENANCE_SCHEMA_VERSION,
    cargoPackages: [
      {
        packageId,
        name: "synvista-rust-wasm-core",
        version: "0.0.0",
        source: null,
        checksum: null,
        manifestPath: "/repo/Cargo.toml",
        executionTreeId: null,
      },
    ],
    executionTrees,
    cargoBuildEnvironment,
    builds,
    buildScripts: {
      records: [],
      manifestSha256: hashManifest([]),
    },
    compilerProducts: {
      products: compilerProducts,
      manifestSha256: hashManifest(
        compilerProducts.map((identity) => [identity.path, provenanceFileIdentityDigest(identity)]),
      ),
    },
    distOutputs,
    distManifestSha256: hashManifest(
      distOutputs.map((identity) => [identity.path, provenanceFileIdentityDigest(identity)]),
    ),
    nativeLink: {
      target: "x86_64-unknown-linux-gnu",
      linkArguments: ["cc", "-fuse-ld=lld", "-lc"],
      inputs: [
        {
          id: "linker-driver",
          path: "/usr/bin/cc",
          bytes: 1,
          sha256: digest("9"),
        },
        {
          id: "compiler-collect2",
          path: "/usr/libexec/collect2",
          bytes: 1,
          sha256: digest("6"),
        },
        {
          id: "rust-bundled-linker",
          path: "/rust/bin/ld.lld",
          bytes: 1,
          sha256: digest("5"),
        },
        {
          id: "link-input:000",
          path: "/usr/lib/crt1.o",
          bytes: 1,
          sha256: digest("4"),
        },
      ],
      traceTool: {
        id: "strace",
        command: "strace",
        path: "/usr/bin/strace",
        bytes: 1,
        sha256: digest("8"),
        runtimeInputs: [
          {
            path: "/usr/lib/libc.so.6",
            bytes: 1,
            sha256: digest("7"),
          },
        ],
      },
    },
  };
  provenance.nativeLink.traceTool.manifestSha256 = nativeLinkTraceToolManifestSha256(
    provenance.nativeLink.traceTool,
  );
  provenance.nativeLink.manifestSha256 = nativeLinkManifestSha256(provenance.nativeLink);
  provenance.manifestSha256 = rustBuildProvenanceManifestSha256(provenance);
  return provenance;
};

const convertNativeLinkFixtureToDarwin = (provenance) => {
  provenance.nativeLink = {
    target: "aarch64-apple-darwin",
    linkArguments: ["cc", "-arch", "arm64", "-o", "native-core-check"],
    inputs: [
      {
        id: "developer-tool-resolver",
        path: "/usr/bin/xcrun",
        bytes: 1,
        sha256: digest("1"),
      },
      {
        id: "linker-driver",
        path: "/usr/bin/clang",
        bytes: 1,
        sha256: digest("2"),
      },
      {
        id: "apple-linker",
        path: "/Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/ld",
        bytes: 1,
        sha256: digest("3"),
      },
      {
        id: "link-input:000",
        path: "/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk/usr/lib/libSystem.tbd",
        bytes: 1,
        sha256: digest("4"),
      },
    ],
    traceTool: {
      id: "apple-ld-t",
      command: "cc -Wl,-t",
      path: "/Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/ld",
      bytes: 1,
      sha256: digest("3"),
      runtimeInputs: [],
    },
  };
  provenance.nativeLink.traceTool.manifestSha256 = nativeLinkTraceToolManifestSha256(
    provenance.nativeLink.traceTool,
  );
  provenance.nativeLink.manifestSha256 = nativeLinkManifestSha256(provenance.nativeLink);
  provenance.manifestSha256 = rustBuildProvenanceManifestSha256(provenance);
  return provenance;
};

test("Cargo package execution trees use Cargo metadata instead of package.json", async () => {
  const directory = await mkdtemp(join(tmpdir(), "co-b-cargo-tree-"));
  try {
    await mkdir(join(directory, "src"));
    await writeFile(join(directory, "Cargo.toml"), '[package]\nname="demo"\nversion="1.2.3"\n');
    await writeFile(join(directory, "src/lib.rs"), "pub fn demo() {}\n");
    const identity = await captureCargoPackageTreeIdentity("cargo:demo", directory, {
      name: "demo",
      version: "1.2.3",
      source: "registry+https://github.com/rust-lang/crates.io-index",
    });
    assert.equal(identity.packageName, "demo");
    assert.equal(identity.packageVersion, "1.2.3");
    assert.equal(identity.source, "registry+https://github.com/rust-lang/crates.io-index");
    assert.equal(identity.fileCount, 2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Rust build provenance recapture is independent of Cargo cache state", async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const first = await captureRustBuildProvenance({ root, build: true });
  const second = await captureRustBuildProvenance({ root, build: true });
  assert.deepEqual(second, first);
  assert.equal(
    first.builds.every((build) => build.artifacts.every((artifact) => !("fresh" in artifact))),
    true,
  );
});

test("Rust build provenance contract accepts exact Linux and Darwin native-link evidence", () => {
  const cargoBuildEnvironment = {
    environment: CARGO_BUILD_ENVIRONMENT_KEYS.map((name) => ({ name, value: null })),
    configFiles: [],
  };
  cargoBuildEnvironment.manifestSha256 = cargoBuildEnvironmentManifestSha256(cargoBuildEnvironment);
  const executionTrees = executionTreeInventoryFixture(
    RUST_BUILD_EXECUTION_TREE_IDS,
    "Rust/Wasm build execution trees",
  );
  const distHashes = Object.fromEntries(
    SCALE_REQUIRED_BUILD_FILES.map((path, index) => [path, digest(String(index + 1))]),
  );
  const linux = createRustBuildProvenanceFixture({
    cargoBuildEnvironment,
    executionTrees,
    distHashes,
  });
  assert.equal(assertRustBuildProvenance(linux).nativeLink.traceTool.id, "strace");

  const darwin = convertNativeLinkFixtureToDarwin(structuredClone(linux));
  assert.equal(assertRustBuildProvenance(darwin).nativeLink.traceTool.id, "apple-ld-t");

  const wrongTraceTool = structuredClone(darwin);
  wrongTraceTool.nativeLink.traceTool.id = "strace";
  wrongTraceTool.nativeLink.traceTool.manifestSha256 = nativeLinkTraceToolManifestSha256(
    wrongTraceTool.nativeLink.traceTool,
  );
  wrongTraceTool.nativeLink.manifestSha256 = nativeLinkManifestSha256(wrongTraceTool.nativeLink);
  wrongTraceTool.manifestSha256 = rustBuildProvenanceManifestSha256(wrongTraceTool);
  assert.throws(
    () => assertRustBuildProvenance(wrongTraceTool, "Darwin"),
    /native linker\/system-input inventory is incomplete or inconsistent/,
  );
});

test("final integrity writes remove receipts when the post-write recheck fails", async () => {
  const directory = await mkdtemp(join(tmpdir(), "co-b-final-integrity-"));
  const output = join(directory, "receipt.json");
  let checks = 0;
  await assert.rejects(
    writeJsonWithFinalIntegrity(
      output,
      { ok: true },
      async () => {
        checks++;
        if (checks === 2) throw new Error("source changed at final position");
      },
      "Test receipt",
    ),
    /source changed at final position/,
  );
  await assert.rejects(readFile(output), /ENOENT/);
  await rm(directory, { recursive: true, force: true });
});

test("final integrity writes preserve exact verified bytes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "co-b-final-integrity-"));
  const output = join(directory, "receipt.json");
  const written = await writeJsonWithFinalIntegrity(output, { ok: true }, async () => {});
  const bytes = await readFile(output);
  assert.equal(bytes.toString("utf8"), '{\n  "ok": true\n}\n');
  assert.equal(written.bytes, bytes.byteLength);
  assert.equal(written.sha256, sha256(bytes));
  await rm(directory, { recursive: true, force: true });
});

test("canonical evidence comparison ignores object insertion order only", () => {
  const left = [{ cell: { features: 10_000 }, outcome: "pass", receipt: "cell.json" }];
  const right = [{ receipt: "cell.json", outcome: "pass", cell: { features: 10_000 } }];
  assert.equal(canonicalJsonSha256(left), canonicalJsonSha256(right));
  assert.notEqual(
    canonicalJsonSha256(left),
    canonicalJsonSha256(right.slice().reverse().concat(right)),
  );
});

test("top-level evidence writers remove receipts after adversarial final-position drift", async () => {
  const writers = [
    ["TypeScript comparator", writeTypeScriptComparatorReceipt],
    ["host qualification", writeHostQualificationReceipt],
    ["scale qualification", writeScaleQualificationReceipt],
    ["Freeze B", writeFreezeBReceipt],
  ];
  for (const [name, writer] of writers) {
    const directory = await mkdtemp(join(tmpdir(), "co-b-script-final-integrity-"));
    const witness = join(directory, "witness.txt");
    const output = join(directory, "receipt.json");
    await writeFile(witness, "initial\n");
    const initialSha256 = sha256(await readFile(witness));
    let checks = 0;
    await assert.rejects(
      writer(output, { script: name }, async () => {
        checks++;
        if (sha256(await readFile(witness)) !== initialSha256)
          throw new Error(`${name} input changed at final position`);
        if (checks === 1) await writeFile(witness, "adversarial mutation\n");
      }),
      new RegExp(`${name} input changed at final position`),
    );
    assert.equal(checks, 2);
    await assert.rejects(readFile(output), /ENOENT/);
    await rm(directory, { recursive: true, force: true });
  }
});

test("top-level evidence scripts route final receipts through their named integrity writers", async () => {
  const bindings = [
    ["freeze-typescript-comparator.mjs", "writeTypeScriptComparatorReceipt"],
    ["qualify-hosts.mjs", "writeHostQualificationReceipt"],
    ["qualify-scale.mjs", "writeScaleQualificationReceipt"],
    ["freeze-b.mjs", "writeFreezeBReceipt"],
  ];
  for (const [script, writer] of bindings) {
    const source = await readFile(new URL(`../scripts/${script}`, import.meta.url), "utf8");
    assert.match(source, new RegExp(`await ${writer}\\(`));
  }
});

test("development source freeze preserves porcelain status columns", async () => {
  const source = await readFile(
    new URL("../scripts/freeze-development-source.mjs", import.meta.url),
    "utf8",
  );
  assert.match(source, /result\.stdout\.trimEnd\(\)/);
  assert.doesNotMatch(source, /result\.stdout\.trim\(\)/);
});

test("TypeScript comparator installs the tarball through a frozen consumer lockfile", async () => {
  const source = await readFile(
    new URL("../scripts/freeze-typescript-comparator.mjs", import.meta.url),
    "utf8",
  );
  assert.match(source, /const createIndependentConsumer = async/);
  assert.match(source, /"ci",\s*"--offline"/);
  assert.doesNotMatch(source, /"install",\s*"--offline"/);
  assert.match(source, /path === "installed\/package\.json"/);

  const sourcePackage = JSON.parse(
    await readFile(new URL("../../core-ownership/package.json", import.meta.url), "utf8"),
  );
  const sourceLock = JSON.parse(
    await readFile(new URL("../../core-ownership/package-lock.json", import.meta.url), "utf8"),
  );
  const { packageJson, packageLock } = createLockedComparatorConsumerManifests({
    sourcePackage,
    sourceLock,
    tarballSpec: "file:./synvista-experiment-core-ownership-0.0.0.tgz",
    tarballIntegrity: `sha512-${Buffer.from("tarball").toString("base64")}`,
  });
  assert.equal(
    packageJson.dependencies[sourcePackage.name],
    "file:./synvista-experiment-core-ownership-0.0.0.tgz",
  );
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(packageLock.packages).filter(
        ([path]) => path !== "" && path !== `node_modules/${sourcePackage.name}`,
      ),
    ),
    Object.fromEntries(Object.entries(sourceLock.packages).filter(([path]) => path !== "")),
  );
  assert.equal(
    packageLock.packages["node_modules/apache-arrow-ipc/node_modules/@types/node"].version,
    "25.9.9",
  );
  assert.equal(
    Object.values(packageLock.packages).some((entry) => entry?.version === "25.9.12"),
    false,
  );
});

test("development source manifest pins every scale source before partial qualification", () => {
  for (const path of [
    "DEVELOPMENT.md",
    "experiments/rust-wasm-core/BOUNDARY.md",
    "experiments/rust-wasm-core/CO-C-FREEZE-B.md",
    "experiments/rust-wasm-core/QUALIFICATION.md",
    "experiments/rust-wasm-core/README.md",
  ])
    assert.equal(SCALE_REQUIRED_SOURCE_FILES.includes(path), true);
  const commit = "a".repeat(40);
  const comparatorFiles = [
    "experiments/core-ownership/package.json",
    "experiments/core-ownership/src/core.ts",
  ];
  const sourceFiles = developmentSourceFiles(comparatorFiles);
  const sourceHashes = Object.fromEntries(
    sourceFiles.map((path, index) => [path, digest(String(index % 10))]),
  );
  const receipt = {
    schemaVersion: "co-b-development-source-manifest/v1",
    createdAt: "2026-11-25T00:00:00Z",
    implementationCommit: commit,
    sourceHashes,
    sourceTreeSha256: hashManifest(Object.entries(sourceHashes)),
    allowedDirtyPaths: ["experiments/rust-wasm-core/src/index.ts"],
    developmentOnly: true,
    finalMeasurement: false,
  };
  assert.equal(
    assertDevelopmentSourceManifest(receipt, commit, sourceHashes).developmentOnly,
    true,
  );
  const changedSource = { ...sourceHashes, [SCALE_REQUIRED_SOURCE_FILES[0]]: digest("f") };
  assert.throws(
    () => assertDevelopmentSourceManifest(receipt, commit, changedSource),
    /does not match the current frozen source bytes/,
  );
  const incompleteSource = structuredClone(receipt);
  delete incompleteSource.sourceHashes[SCALE_REQUIRED_SOURCE_FILES[0]];
  incompleteSource.sourceTreeSha256 = hashManifest(Object.entries(incompleteSource.sourceHashes));
  assert.throws(
    () => assertDevelopmentSourceManifest(incompleteSource, commit, incompleteSource.sourceHashes),
    /does not match the current frozen source bytes/,
  );
  const scaleOnlySource = Object.fromEntries(
    SCALE_REQUIRED_SOURCE_FILES.map((path) => [path, sourceHashes[path]]),
  );
  assert.throws(
    () => assertDevelopmentSourceManifest(receipt, commit, scaleOnlySource),
    /does not match the current frozen source bytes/,
  );
  assert.deepEqual(developmentSourceFiles(comparatorFiles.slice().reverse()), sourceFiles);
  assert.throws(
    () => developmentSourceFiles(["../outside-repository.ts"]),
    /comparator inventory is invalid/,
  );
  const duplicateDirtyPath = structuredClone(receipt);
  duplicateDirtyPath.allowedDirtyPaths.push(duplicateDirtyPath.allowedDirtyPaths[0]);
  assert.throws(
    () => assertDevelopmentSourceManifest(duplicateDirtyPath, commit, sourceHashes),
    /does not match the current frozen source bytes/,
  );
});

test("Freeze B detects external artifact changes during validation", () => {
  const initial = { path: "/evidence/receipt.json", bytes: 123, sha256: digest("a") };
  assert.deepEqual(assertArtifactUnchanged(initial, { ...initial }, "Receipt"), initial);
  assert.throws(
    () => assertArtifactUnchanged(initial, { ...initial, bytes: 124 }, "Receipt"),
    /Receipt changed during Freeze B validation/,
  );
  assert.throws(
    () => assertArtifactUnchanged(initial, { ...initial, sha256: digest("b") }, "Receipt"),
    /Receipt changed during Freeze B validation/,
  );
  assert.throws(
    () =>
      assertArtifactUnchanged(
        initial,
        { ...initial, path: "/evidence/replacement.json" },
        "Receipt",
      ),
    /Receipt changed during Freeze B validation/,
  );
});

test("Freeze B detects source artifact inventory changes during validation", () => {
  const initial = [
    { path: "rust/lib.rs", bytes: 10, sha256: digest("a") },
    { path: "src/index.ts", bytes: 20, sha256: digest("b") },
  ];
  assert.deepEqual(assertArtifactsUnchanged(initial, structuredClone(initial), "Sources"), initial);
  const changed = structuredClone(initial);
  changed[1].sha256 = digest("c");
  assert.throws(
    () => assertArtifactsUnchanged(initial, changed, "Sources"),
    /Sources changed during validation/,
  );
  assert.throws(
    () => assertArtifactsUnchanged(initial, initial.slice(0, 1), "Sources"),
    /Sources changed during validation/,
  );
});

test("scale failures distinguish timeouts from Wasm capacity traps", () => {
  assert.equal(classifyScaleCellFailure({ outcome: "pass" }), null);
  assert.equal(classifyScaleCellFailure({ outcome: "fail", errorCode: "ETIMEDOUT" }), "timeout");
  assert.equal(classifyScaleCellFailure({ outcome: "fail", signal: "SIGTERM" }), "timeout");
  assert.equal(
    classifyScaleCellFailure({
      outcome: "fail",
      stderr: "Rust/Wasm trapped: unreachable",
    }),
    "execution-or-verification-failure",
  );
  assert.equal(
    classifyScaleCellFailure({
      outcome: "fail",
      stderr: "Rust/Wasm trapped: unreachable; Rust allocator failed to reserve 65536 bytes",
    }),
    "wasm-capacity-or-allocation-trap",
  );
  assert.equal(
    classifyScaleCellFailure({
      outcome: "fail",
      stderr:
        "Wasm input allocation/copy failed: RangeError: WebAssembly.Memory.grow(): Maximum memory size exceeded",
    }),
    "wasm-capacity-or-allocation-trap",
  );
  assert.equal(
    classifyScaleCellFailure({
      outcome: "fail",
      stderr: "Rust/Wasm trapped: unreachable",
      verificationError: "failed envelope",
    }),
    "execution-or-verification-failure",
  );
  assert.equal(
    classifyScaleCellFailure({ outcome: "fail", stderr: "bad assertion" }),
    "execution-or-verification-failure",
  );
});

test("TypeScript comparator requires packed executable, dependency and harness identities", () => {
  const packageManifest = [{ path: "package.json", size: 10, mode: 0o644 }];
  const hashes = {
    "consumer/package.json": digest("5"),
    "consumer/package-lock.json": digest("6"),
    "installed/package.json": digest("2"),
    "package/package.json": digest("3"),
    "source/package-lock.json": digest("d"),
  };
  const receipt = {
    schemaVersion: TYPESCRIPT_COMPARATOR_SCHEMA_VERSION,
    status: "pass",
    sourceCommit: "a".repeat(40),
    cleanCommittedTree: true,
    approvedDirtyPaths: [],
    toolchain: {
      node: {
        command: ["node", "--version"],
        version: "node-version",
        executablePath: "/tool/node",
        executableSha256: digest("7"),
      },
      npm: {
        command: ["npm", "--version"],
        version: "npm-version",
        executablePath: "/tool/npm",
        executableSha256: digest("9"),
      },
      typescript: {
        command: ["node", "tsc", "--version"],
        version: "typescript-version",
        executablePath: "/tool/tsc",
        executableSha256: digest("8"),
      },
    },
    tarball: "/evidence/comparator.tgz",
    tarballSha256: digest("b"),
    independentConsumer: {
      packageJsonSha256: digest("5"),
      packageLockSha256: digest("6"),
    },
    packageManifest,
    packageManifestSha256: sha256(Buffer.from(JSON.stringify(packageManifest))),
    packageLockSha256: digest("d"),
    dependencyTreeSha256: digest("e"),
    executableTreeSha256: digest("f"),
    harnessTreeSha256: digest("1"),
    hashes,
    selectedDesign: "TS-row-optimized",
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
    generator: {
      path: "experiments/core-ownership/consumers/generate.mjs",
      sha256: digest("4"),
    },
    receipts: [
      { id: "git-status", exitCode: 0, stdout: "" },
      { id: "git-rev-parse", exitCode: 0, stdout: `${"a".repeat(40)}\n` },
      { id: "node-version", command: ["node", "--version"], exitCode: 0, stdout: "node-version" },
      { id: "npm-version", command: ["npm", "--version"], exitCode: 0, stdout: "npm-version" },
      {
        id: "typescript-version",
        command: ["node", "tsc", "--version"],
        exitCode: 0,
        stdout: "typescript-version",
      },
      { id: "fresh-build", exitCode: 0, stdout: "" },
      { id: "pack", exitCode: 0, stdout: "" },
      { id: "independent-install", command: ["npm", "ci"], exitCode: 0, stdout: "" },
      { id: "source-inventory", exitCode: 0, stdout: "" },
      { id: "dependency-tree", exitCode: 0, stdout: "dependency-tree" },
      { id: "node-installed-package", command: ["node"], exitCode: 0, stdout: "" },
    ],
    sameCampaignRequired: true,
    stage1TimingsReusable: false,
  };
  receipt.executionTrees = {
    build: executionTreeInventoryFixture(
      TYPESCRIPT_COMPARATOR_BUILD_TREE_IDS,
      "Comparator build execution trees",
      {
        "noble-hashes-source": {
          packageName: "@noble/hashes",
          packageVersion: "2.4.0",
          source: "selected comparator runtime hash dependency used by the source build",
        },
      },
    ),
    runtime: executionTreeInventoryFixture(
      TYPESCRIPT_COMPARATOR_RUNTIME_TREE_IDS,
      "Comparator runtime execution trees",
      {
        "noble-hashes-installed": {
          packageName: "@noble/hashes",
          packageVersion: "2.4.0",
          source: "independently installed selected comparator runtime dependency",
        },
      },
    ),
  };
  receipt.executionTrees.runtime.trees[0].treeSha256 = receipt.executionTrees.build.trees.find(
    ({ id }) => id === "noble-hashes-source",
  ).treeSha256;
  receipt.executionTrees.runtime.manifestSha256 = treeIdentityManifestSha256(
    receipt.executionTrees.runtime.trees,
  );
  receipt.hashes["source/consumers/generate.mjs"] = receipt.generator.sha256;
  receipt.hashes["installed-dist/index.js"] = digest("f");
  receipt.installedPackageJsonSha256 = receipt.hashes["installed/package.json"];
  receipt.executableTreeSha256 = hashManifest([
    ["installed/package.json", receipt.hashes["installed/package.json"]],
    ["installed-dist/index.js", receipt.hashes["installed-dist/index.js"]],
  ]);
  receipt.harnessTreeSha256 = sha256(
    Buffer.from("source/consumers/generate.mjs\0" + digest("4") + "\n"),
  );
  receipt.sourceTreeSha256 = sha256(
    Buffer.from(
      [
        ["source/consumers/generate.mjs", digest("4")],
        ["source/package-lock.json", digest("d")],
      ]
        .map(([path, value]) => `${path}\0${value}\n`)
        .join(""),
    ),
  );
  receipt.sourceCommitTreeSha256 = receipt.sourceTreeSha256;
  receipt.installedPackageTreeSha256 = hashManifest(
    Object.entries(receipt.hashes).filter(([path]) => path.startsWith("installed-")),
  );
  receipt.sourceInventory = ["source/consumers/generate.mjs", "source/package-lock.json"];
  receipt.dependencyTreeSha256 = sha256(Buffer.from("dependency-tree"));
  receipt.runtimeIdentities = [
    {
      id: "node",
      command: "node",
      launcherPath: "/tool/node",
      launcherSha256: digest("7"),
      effectiveExecutablePath: "/tool/node",
      effectiveExecutableSha256: digest("7"),
      version: "node-version",
      versionStderr: null,
      observedUserAgent: null,
    },
  ];
  receipt.runtimeManifestSha256 = comparatorRuntimeManifestSha256(receipt.runtimeIdentities);
  receipt.receiptManifestSha256 = hashManifest(
    receipt.receipts.map((lane) => [lane.id, laneReceiptDigest(lane)]),
  );
  receipt.artifacts = Object.entries(receipt.hashes).map(([path, digestValue]) => ({
    path,
    sha256: digestValue,
  }));
  assert.equal(assertTypeScriptComparatorReceipt(receipt).status, "pass");
  const dirty = { ...receipt, cleanCommittedTree: false, approvedDirtyPaths: ["source.ts"] };
  assert.throws(() => assertTypeScriptComparatorReceipt(dirty), /clean source commit/);
  const missingExecutable = { ...receipt };
  delete missingExecutable.executableTreeSha256;
  assert.throws(
    () => assertTypeScriptComparatorReceipt(missingExecutable),
    /missing executableTreeSha256/,
  );

  const staleHarness = structuredClone(receipt);
  staleHarness.hashes["source/consumers/generate.mjs"] = digest("5");
  staleHarness.artifacts.find(({ path }) => path === "source/consumers/generate.mjs").sha256 =
    digest("5");
  assert.throws(
    () => assertTypeScriptComparatorReceipt(staleHarness),
    /generator identity is inconsistent/,
  );

  const forgedCleanStatus = structuredClone(receipt);
  forgedCleanStatus.receipts.find(({ id }) => id === "git-status").stdout = " M source.ts\n";
  forgedCleanStatus.receiptManifestSha256 = hashManifest(
    forgedCleanStatus.receipts.map((lane) => [lane.id, laneReceiptDigest(lane)]),
  );
  assert.throws(
    () => assertTypeScriptComparatorReceipt(forgedCleanStatus),
    /source or dependency receipt is inconsistent/,
  );

  const extraPackedHash = structuredClone(receipt);
  extraPackedHash.hashes["package/unlisted.js"] = digest("6");
  extraPackedHash.artifacts = Object.entries(extraPackedHash.hashes).map(([path, digestValue]) => ({
    path,
    sha256: digestValue,
  }));
  assert.throws(
    () => assertTypeScriptComparatorReceipt(extraPackedHash),
    /packed package hash inventory is inconsistent/,
  );

  const forgedToolchain = structuredClone(receipt);
  forgedToolchain.toolchain.typescript.version = "different";
  assert.throws(
    () => assertTypeScriptComparatorReceipt(forgedToolchain),
    /toolchain receipt is inconsistent for typescript/,
  );

  const staleInstalledTree = structuredClone(receipt);
  staleInstalledTree.hashes["installed-dist/index.js"] = digest("0");
  staleInstalledTree.artifacts.find(({ path }) => path === "installed-dist/index.js").sha256 =
    digest("0");
  assert.throws(
    () => assertTypeScriptComparatorReceipt(staleInstalledTree),
    /installed-package tree digest is inconsistent/,
  );

  const staleConsumerLock = structuredClone(receipt);
  staleConsumerLock.hashes["consumer/package-lock.json"] = digest("0");
  staleConsumerLock.artifacts.find(({ path }) => path === "consumer/package-lock.json").sha256 =
    digest("0");
  assert.throws(
    () => assertTypeScriptComparatorReceipt(staleConsumerLock),
    /installed-package identity is incomplete/,
  );

  const unlockedInstall = structuredClone(receipt);
  unlockedInstall.receipts.find(({ id }) => id === "independent-install").command = [
    "npm",
    "install",
  ];
  unlockedInstall.receiptManifestSha256 = hashManifest(
    unlockedInstall.receipts.map((lane) => [lane.id, laneReceiptDigest(lane)]),
  );
  assert.throws(
    () => assertTypeScriptComparatorReceipt(unlockedInstall),
    /must use the frozen consumer lockfile/,
  );

  const swappedInstalledManifest = structuredClone(receipt);
  swappedInstalledManifest.hashes["installed/package.json"] = digest("0");
  swappedInstalledManifest.installedPackageJsonSha256 = digest("0");
  swappedInstalledManifest.artifacts.find(({ path }) => path === "installed/package.json").sha256 =
    digest("0");
  assert.throws(
    () => assertTypeScriptComparatorReceipt(swappedInstalledManifest),
    /executable, harness, source or installed-package tree digest is inconsistent/,
  );

  const missingBuildDependency = structuredClone(receipt);
  missingBuildDependency.executionTrees.build.trees.pop();
  missingBuildDependency.executionTrees.build.manifestSha256 = treeIdentityManifestSha256(
    missingBuildDependency.executionTrees.build.trees,
  );
  assert.throws(
    () => assertTypeScriptComparatorReceipt(missingBuildDependency),
    /build execution-tree inventory is incomplete or inconsistent/,
  );

  const substitutedInstalledDependency = structuredClone(receipt);
  substitutedInstalledDependency.executionTrees.runtime.trees[0].treeSha256 = digest("6");
  substitutedInstalledDependency.executionTrees.runtime.manifestSha256 = treeIdentityManifestSha256(
    substitutedInstalledDependency.executionTrees.runtime.trees,
  );
  assert.throws(
    () => assertTypeScriptComparatorReceipt(substitutedInstalledDependency),
    /installed runtime dependency does not match/,
  );

  const retargetedDependencyRoot = structuredClone(receipt);
  retargetedDependencyRoot.executionTrees.runtime.trees[0].rootSymlinkTarget = "../replacement";
  retargetedDependencyRoot.executionTrees.runtime.manifestSha256 = treeIdentityManifestSha256(
    retargetedDependencyRoot.executionTrees.runtime.trees,
  );
  assert.throws(
    () => assertTypeScriptComparatorReceipt(retargetedDependencyRoot),
    /installed runtime dependency does not match/,
  );
});

test("scale qualification requires the complete clean five-seed lifecycle matrix", () => {
  assert.equal(SCALE_FEATURE_CAP, 200_000);
  assert.equal(SCALE_CELL_TIMEOUT_MS, 2_700_000);
  assert.deepEqual(SCALE_SELECTED_OPTIONS, {
    construction: "dense",
    ownership: "rows",
    stores: {
      coordinates: "typed",
      indexes: "typed",
      adjacency: "typed",
      selections: "typed",
    },
  });
  assert.deepEqual(SCALE_BINDING_KEYS, [
    "implementationCommit",
    "sourceTreeSha256",
    "rustBuildProvenanceManifestSha256",
    "wasmSha256",
    "nodeExecutablePath",
    "nodeExecutableSha256",
  ]);
  const commit = "a".repeat(40);
  const executionTrees = executionTreeInventoryFixture(
    RUST_BUILD_EXECUTION_TREE_IDS,
    "Rust/Wasm scale build execution trees",
  );
  const cargoBuildEnvironment = {
    environment: CARGO_BUILD_ENVIRONMENT_KEYS.map((name) => ({ name, value: null })),
    configFiles: [
      {
        path: "/repo/.cargo/config.toml",
        realPath: null,
        rootSymlinkTarget: null,
        sha256: null,
      },
    ],
  };
  cargoBuildEnvironment.manifestSha256 = cargoBuildEnvironmentManifestSha256(cargoBuildEnvironment);
  const cells = [];
  for (const features of SCALE_SIZES)
    for (const profile of SCALE_PROFILES)
      for (const seed of SCALE_SEEDS)
        for (const mode of SCALE_MODES) {
          const key = `${String(cells.length + 1).padStart(3, "0")}-${features}-${profile}-${seed}-${mode}`;
          cells.push({
            cell: { features, profile, seed, mode },
            outcome: "pass",
            receipt: `${key}.json`,
            receiptSha256: digest(String(cells.length % 10)),
          });
        }
  const receipt = {
    schemaVersion: SCALE_QUALIFICATION_SCHEMA_VERSION,
    status: "pass",
    implementationCommit: commit,
    cleanCommittedTree: true,
    approvedDirtyPaths: [],
    toolchain: SCALE_REQUIRED_TOOLCHAIN_IDS.map((id, index) => ({
      id,
      command: [id, "--version"],
      exitCode: 0,
      signal: null,
      stdout: `${id}-version`,
      stderr: "",
      error: null,
      version: `${id}-version`,
      executablePath: `/tool/${id}`,
      executableSha256: digest(String((index + 4) % 10)),
    })),
    source: {
      hashes: Object.fromEntries(
        SCALE_REQUIRED_SOURCE_FILES.map((path, index) => [path, digest(String(index % 10))]),
      ),
    },
    build: {
      receipt: "build.json",
      receiptSha256: digest("a"),
      hashes: Object.fromEntries(
        SCALE_REQUIRED_BUILD_FILES.map((path, index) => [path, digest(String((index + 2) % 10))]),
      ),
    },
    featureCap: SCALE_FEATURE_CAP,
    cellTimeoutMs: SCALE_CELL_TIMEOUT_MS,
    sharedSelfComparisonCountedOnce: true,
    retainedCopiesReportedSeparately: true,
    selectedOptions: SCALE_SELECTED_OPTIONS,
    sizes: SCALE_SIZES,
    profiles: SCALE_PROFILES,
    seeds: SCALE_SEEDS,
    modes: SCALE_MODES,
    cells,
    methods: {
      timing: "no decision timing is collected",
      nativeBrowserProcessTree: "not measured by this script",
    },
    finalMeasurement: false,
  };
  receipt.source.treeSha256 = hashManifest(Object.entries(receipt.source.hashes));
  receipt.source.commitTreeSha256 = receipt.source.treeSha256;
  receipt.build.treeSha256 = hashManifest(Object.entries(receipt.build.hashes));
  receipt.build.wasmSha256 = receipt.build.hashes["dist/core.wasm"];
  receipt.rustBuildProvenance = createRustBuildProvenanceFixture({
    cargoBuildEnvironment,
    executionTrees,
    distHashes: receipt.build.hashes,
  });
  receipt.build.rustBuildProvenanceManifestSha256 = receipt.rustBuildProvenance.manifestSha256;
  receipt.build.bindings = {
    implementationCommit: commit,
    sourceTreeSha256: receipt.source.treeSha256,
    rustBuildProvenanceManifestSha256: receipt.rustBuildProvenance.manifestSha256,
    wasmSha256: receipt.build.wasmSha256,
    nodeExecutablePath: "/tool/node",
    nodeExecutableSha256: receipt.toolchain.find(({ id }) => id === "node").executableSha256,
  };
  receipt.build.receiptBindingsSha256 = canonicalJsonSha256(receipt.build.bindings);
  receipt.cellsManifestSha256 = hashManifest(
    receipt.cells.map(({ receipt: path, receiptSha256 }) => [path, receiptSha256]),
  );
  assert.equal(assertScaleQualificationReceipt(receipt, commit).status, "pass");
  const fabricated = structuredClone(receipt);
  fabricated.cells[0].cell = {
    features: 999,
    profile: "balanced",
    seed: 11,
    mode: "lifecycle",
  };
  assert.throws(() => assertScaleQualificationReceipt(fabricated, commit), /unexpected cell/);

  const reordered = structuredClone(receipt);
  [reordered.cells[0], reordered.cells[1]] = [reordered.cells[1], reordered.cells[0]];
  reordered.cellsManifestSha256 = hashManifest(
    reordered.cells.map(({ receipt: path, receiptSha256 }) => [path, receiptSha256]),
  );
  assert.throws(
    () => assertScaleQualificationReceipt(reordered, commit),
    /cell order or filename changed/,
  );

  const staleSource = structuredClone(receipt);
  staleSource.source.hashes[SCALE_REQUIRED_SOURCE_FILES[0]] = digest("f");
  assert.throws(
    () => assertScaleQualificationReceipt(staleSource, commit),
    /source tree is incomplete or inconsistent/,
  );

  const forgedFinalMeasurement = structuredClone(receipt);
  forgedFinalMeasurement.finalMeasurement = true;
  assert.throws(
    () => assertScaleQualificationReceipt(forgedFinalMeasurement, commit),
    /non-decision qualification evidence/,
  );

  const missingToolchain = structuredClone(receipt);
  missingToolchain.toolchain.pop();
  assert.throws(
    () => assertScaleQualificationReceipt(missingToolchain, commit),
    /toolchain inventory is incomplete/,
  );

  const dependencyDrift = structuredClone(receipt);
  dependencyDrift.rustBuildProvenance.executionTrees.trees[0].treeSha256 = digest("e");
  assert.throws(
    () => assertScaleQualificationReceipt(dependencyDrift, commit),
    /execution-tree inventory is incomplete or inconsistent/,
  );

  const cargoEnvironmentDrift = structuredClone(receipt);
  cargoEnvironmentDrift.rustBuildProvenance.cargoBuildEnvironment.environment.find(
    ({ name }) => name === "CARGO_ENCODED_RUSTFLAGS",
  ).value = "-Clto";
  assert.throws(
    () => assertScaleQualificationReceipt(cargoEnvironmentDrift, commit),
    /Cargo build environment identity is incomplete or inconsistent/,
  );

  const hostScaleBuildMismatch = structuredClone(receipt);
  assert.throws(
    () =>
      assertScaleQualificationReceipt(hostScaleBuildMismatch, commit, {
        rustBuildProvenanceManifestSha256: digest("f"),
      }),
    /Rust build provenance does not match the qualified Rust\/Wasm build/,
  );

  const buildOutputDrift = structuredClone(receipt);
  buildOutputDrift.build.hashes["dist/src/index.js"] = digest("e");
  assert.throws(
    () => assertScaleQualificationReceipt(buildOutputDrift, commit),
    /build identity is incomplete or inconsistent/,
  );

  const forgedWorkerBindings = structuredClone(receipt);
  forgedWorkerBindings.build.bindings.wasmSha256 = digest("f");
  assert.throws(
    () => assertScaleQualificationReceipt(forgedWorkerBindings, commit),
    /worker bindings are incomplete or inconsistent/,
  );

  receipt.cells.pop();
  assert.throws(() => assertScaleQualificationReceipt(receipt, commit), /matrix is incomplete/);
});

test("scale cell receipt binds worker identity, cap and owner checks", () => {
  const cell = { features: 10_000, profile: "balanced", seed: 11, mode: "lifecycle" };
  const bindings = {
    implementationCommit: "a".repeat(40),
    sourceTreeSha256: digest("b"),
    rustBuildProvenanceManifestSha256: digest("c"),
    wasmSha256: digest("d"),
    nodeExecutablePath: "node",
    nodeExecutableSha256: digest("e"),
  };
  const receipt = {
    schemaVersion: SCALE_CELL_SCHEMA_VERSION,
    cell,
    exitCode: 0,
    signal: null,
    startedAt: "2026-11-25T00:00:00Z",
    endedAt: "2026-11-25T00:00:01Z",
    command: [
      "node",
      "--max-old-space-size=6144",
      "/source/scripts/qualify-scale.mjs",
      "--worker",
      "10000",
      "balanced",
      "11",
      "lifecycle",
      JSON.stringify(bindings),
    ],
    stderr: "",
    error: null,
    errorCode: null,
    runtime: {
      executablePath: "node",
      executableSha256: digest("e"),
    },
    outcome: "pass",
    failureClassification: null,
    output: {
      schemaVersion: SCALE_WORKER_SCHEMA_VERSION,
      ok: true,
      ...cell,
      bindings,
      runtime: {
        executablePath: "node",
        executableSha256: digest("e"),
      },
      inventory: {
        assemblies: 1,
        sequences: 1,
        annotationSets: 2,
        features: 10_000,
        anchorPairs: 5_000,
        observations: 10_000,
        blocks: 100,
        memberships: 6_000,
        sources: 2,
        sourceGroups: 2,
        sourceMappings: 2,
        scoreDefinitions: 1,
      },
      callerCopies: 1,
      callerJsonCodeUnits: 1,
      callerJsonUtf8Bytes: 2,
      result: {
        before: {},
        retained: {},
        afterPreparedRelease: {},
        disposed: {},
        ownerChecks: Object.fromEntries(SCALE_OWNER_CHECKS.lifecycle.map((key) => [key, true])),
      },
      processMemory: { rss: 1, heapTotal: 1, heapUsed: 1, external: 1, arrayBuffers: 1 },
      note: "process.memoryUsage is development qualification telemetry",
    },
  };
  const stats = {
    livePreparedHandles: 0,
    liveSelectionHandles: 0,
    canonicalRowMirrorsInJs: 0,
    uniqueRevisionOwners: 0,
    aggregateRetainedRevisionCopies: 0,
    liveCanonicalWireBytes: 0,
    liveCanonicalOwnedBytes: 0,
    liveLookupIndexKeyBytes: 0,
    liveLookupIndexMapBytes: 0,
    liveLookupIndexBytes: 0,
    liveCanonicalUniqueContainerNodes: 0,
    liveCanonicalContainerReferences: 0,
    liveCanonicalSharedContainerNodes: 0,
    liveCanonicalReusedContainerReferences: 0,
    liveTypedStoreBytes: 0,
    liveSelectionOrdinalElements: 0,
    liveSelectionOrdinalBytes: 0,
    estimatedLiveRustOwnedBytes: 0,
    rustAllocatorLiveBytes: 0,
    rustAllocatorPeakBytes: 0,
    rustAllocatorAllocationCalls: 0,
    rustAllocatorCumulativeAllocatedBytes: 0,
    wasmCommittedBytes: 0,
  };
  for (const key of ["before", "retained", "afterPreparedRelease", "disposed"])
    receipt.output.result[key] = { ...stats };
  receipt.output.result.retained = {
    ...stats,
    livePreparedHandles: 1,
    liveSelectionHandles: 2,
    uniqueRevisionOwners: 1,
    aggregateRetainedRevisionCopies: 3,
  };
  receipt.output.result.afterPreparedRelease = {
    ...stats,
    liveSelectionHandles: 2,
    uniqueRevisionOwners: 1,
    aggregateRetainedRevisionCopies: 2,
  };
  receipt.output.result.regionCounts = { queryFeatures: 1 };
  receipt.output.result.retainedRegionCounts = { queryFeatures: 1 };
  receipt.output.result.blockMaterializedCounts = { pairs: 1, observations: 1, memberships: 1 };
  receipt.output.result.retainedBlockMaterializedCounts = {
    pairs: 1,
    observations: 1,
    memberships: 1,
  };
  receipt.stdout = `${JSON.stringify(receipt.output)}\n`;
  assert.equal(assertScaleCellReceipt(receipt, cell, receipt.output.bindings).outcome, "pass");
  const finalized = structuredClone(receipt);
  delete finalized.failureClassification;
  delete finalized.verificationError;
  assert.equal(
    finalizeScaleCellReceipt(finalized, cell, finalized.output.bindings).outcome,
    "pass",
  );
  assert.equal(finalized.failureClassification, null);
  assert.equal(finalized.verificationError, null);

  const failed = structuredClone(finalized);
  failed.outcome = "fail";
  failed.exitCode = 1;
  failed.stderr = "Rust/Wasm trapped: unreachable; Rust allocator failed to reserve 65536 bytes";
  failed.stdout = "";
  failed.output = null;
  failed.failureClassification = "wasm-capacity-or-allocation-trap";
  failed.verificationError = null;
  assert.equal(assertFailedScaleCellReceipt(failed, cell, receipt.output.bindings).outcome, "fail");
  const forgedFailed = structuredClone(failed);
  forgedFailed.command[forgedFailed.command.length - 1] = JSON.stringify({
    ...receipt.output.bindings,
    wasmSha256: digest("f"),
  });
  assert.throws(
    () => assertFailedScaleCellReceipt(forgedFailed, cell, receipt.output.bindings),
    /process receipt is incomplete or inconsistent/,
  );

  const selfRejected = structuredClone(finalized);
  selfRejected.output.result.ownerChecks.logicalOwnersDisposed = false;
  selfRejected.stdout = `${JSON.stringify(selfRejected.output)}\n`;
  delete selfRejected.failureClassification;
  delete selfRejected.verificationError;
  finalizeScaleCellReceipt(selfRejected, cell, selfRejected.output.bindings);
  assert.equal(selfRejected.outcome, "fail");
  assert.equal(selfRejected.failureClassification, "execution-or-verification-failure");
  assert.match(selfRejected.verificationError, /did not all pass/);

  const contradictoryClassification = structuredClone(receipt);
  contradictoryClassification.failureClassification = "timeout";
  assert.throws(
    () => assertScaleCellReceipt(contradictoryClassification, cell, receipt.output.bindings),
    /contradictory failure classification/,
  );

  const staleCommandBindings = structuredClone(receipt);
  staleCommandBindings.command[staleCommandBindings.command.length - 1] = JSON.stringify({
    ...receipt.output.bindings,
    wasmSha256: digest("f"),
  });
  assert.throws(
    () => assertScaleCellReceipt(staleCommandBindings, cell, receipt.output.bindings),
    /process receipt is incomplete or inconsistent/,
  );

  const staleBuildProvenanceBinding = structuredClone(receipt);
  staleBuildProvenanceBinding.output.bindings.rustBuildProvenanceManifestSha256 = digest("f");
  staleBuildProvenanceBinding.stdout = `${JSON.stringify(staleBuildProvenanceBinding.output)}\n`;
  assert.throws(
    () => assertScaleCellReceipt(staleBuildProvenanceBinding, cell, receipt.output.bindings),
    /build\/source bindings do not match/,
  );

  const staleWorkerRuntime = structuredClone(receipt);
  staleWorkerRuntime.output.runtime.executableSha256 = digest("f");
  staleWorkerRuntime.stdout = `${JSON.stringify(staleWorkerRuntime.output)}\n`;
  assert.throws(
    () => assertScaleCellReceipt(staleWorkerRuntime, cell, receipt.output.bindings),
    /worker runtime identity does not match/,
  );

  const invalidUtf8Metrics = structuredClone(receipt);
  invalidUtf8Metrics.output.callerJsonUtf8Bytes = 0;
  invalidUtf8Metrics.stdout = `${JSON.stringify(invalidUtf8Metrics.output)}\n`;
  assert.throws(
    () => assertScaleCellReceipt(invalidUtf8Metrics, cell, receipt.output.bindings),
    /input inventory or cap binding is invalid/,
  );

  const forgedOutput = structuredClone(receipt);
  forgedOutput.output.inventory.features = 9_999;
  forgedOutput.stdout = `${JSON.stringify(forgedOutput.output)}\n`;
  assert.throws(
    () => assertScaleCellReceipt(forgedOutput, cell, receipt.output.bindings),
    /input inventory or cap binding is invalid/,
  );

  const generatorContractDrift = structuredClone(receipt);
  generatorContractDrift.output.inventory.anchorPairs = 4_999;
  generatorContractDrift.stdout = `${JSON.stringify(generatorContractDrift.output)}\n`;
  assert.throws(
    () => assertScaleCellReceipt(generatorContractDrift, cell, receipt.output.bindings),
    /input inventory or cap binding is invalid/,
  );

  const selfVerificationFailure = structuredClone(receipt);
  selfVerificationFailure.verificationError = "forged worker output";
  assert.throws(
    () => assertScaleCellReceipt(selfVerificationFailure, cell, receipt.output.bindings),
    /process receipt is incomplete or inconsistent/,
  );

  receipt.output.result.ownerChecks.logicalOwnersDisposed = false;
  assert.throws(
    () => assertScaleCellReceipt(receipt, cell, receipt.output.bindings),
    /did not all pass/,
  );

  const fabricatedRawOwners = structuredClone(receipt);
  fabricatedRawOwners.output.result.ownerChecks.logicalOwnersDisposed = true;
  fabricatedRawOwners.output.result.retained.liveSelectionHandles = 1;
  fabricatedRawOwners.output.result.retained.aggregateRetainedRevisionCopies = 2;
  fabricatedRawOwners.stdout = `${JSON.stringify(fabricatedRawOwners.output)}\n`;
  assert.throws(
    () => assertScaleCellReceipt(fabricatedRawOwners, cell, fabricatedRawOwners.output.bindings),
    /did not all pass/,
  );

  const forgedOwnerChecks = structuredClone(receipt);
  forgedOwnerChecks.output.result.ownerChecks = { fabricated: true };
  forgedOwnerChecks.stdout = `${JSON.stringify(forgedOwnerChecks.output)}\n`;
  assert.throws(
    () => assertScaleCellReceipt(forgedOwnerChecks, cell, forgedOwnerChecks.output.bindings),
    /did not all pass/,
  );
});

test("Wasm32 infeasibility handoff binds one exact clean failed diagnostic", () => {
  const bindings = {
    implementationCommit: "a".repeat(40),
    sourceTreeSha256: digest("b"),
    rustBuildProvenanceManifestSha256: digest("c"),
    wasmSha256: digest("d"),
    nodeExecutablePath: "/tool/node",
    nodeExecutableSha256: digest("e"),
  };
  const cell = {
    schemaVersion: SCALE_CELL_SCHEMA_VERSION,
    startedAt: "2026-11-26T00:00:00Z",
    endedAt: "2026-11-26T00:01:00Z",
    cell: SCALE_DIAGNOSTIC_CELL,
    command: [
      bindings.nodeExecutablePath,
      "--max-old-space-size=6144",
      "/source/scripts/qualify-scale.mjs",
      "--worker",
      String(SCALE_DIAGNOSTIC_CELL.features),
      SCALE_DIAGNOSTIC_CELL.profile,
      String(SCALE_DIAGNOSTIC_CELL.seed),
      SCALE_DIAGNOSTIC_CELL.mode,
      JSON.stringify(bindings),
    ],
    runtime: {
      executablePath: bindings.nodeExecutablePath,
      executableSha256: bindings.nodeExecutableSha256,
    },
    exitCode: 1,
    signal: null,
    stdout: "",
    stderr: "Rust/Wasm trapped: unreachable; Rust allocator failed to reserve 65536 bytes",
    error: null,
    errorCode: null,
    output: null,
    outcome: "fail",
    failureClassification: "wasm-capacity-or-allocation-trap",
    verificationError: null,
  };
  const summary = {
    status: "fail",
    implementationCommit: bindings.implementationCommit,
    cleanCommittedTree: true,
    approvedDirtyPaths: [],
    qualificationLimit: { kind: "cell", cell: SCALE_DIAGNOSTIC_CELL },
    source: {
      treeSha256: bindings.sourceTreeSha256,
      commitTreeSha256: bindings.sourceTreeSha256,
    },
    build: {
      receipt: "build.json",
      receiptSha256: digest("1"),
      wasmSha256: bindings.wasmSha256,
      bindings,
    },
    rustBuildProvenance: { manifestSha256: bindings.rustBuildProvenanceManifestSha256 },
    cells: [
      {
        cell: SCALE_DIAGNOSTIC_CELL,
        outcome: "fail",
        receipt: "001-200000-evidence-heavy-11-revisions10-retained.json",
        receiptSha256: digest("2"),
      },
    ],
  };
  const handoff = {
    schemaVersion: "co-b-wasm32-infeasibility/v1",
    createdAt: "2026-11-26T00:02:00Z",
    status: "blocked",
    scope: "CO-B/CO-C Stage 2 Wasm32 infeasibility handoff",
    implementationCommit: bindings.implementationCommit,
    cleanCommittedTree: true,
    diagnosticCell: SCALE_DIAGNOSTIC_CELL,
    selectedOptions: SCALE_SELECTED_OPTIONS,
    featureCap: SCALE_FEATURE_CAP,
    cellTimeoutMs: SCALE_CELL_TIMEOUT_MS,
    workloadUnshortened: true,
    failureClassification: cell.failureClassification,
    exitCode: cell.exitCode,
    signal: cell.signal,
    errorCode: cell.errorCode,
    error: cell.error,
    stderrSha256: sha256(Buffer.from(cell.stderr)),
    sourceTreeSha256: summary.source.treeSha256,
    sourceCommitTreeSha256: summary.source.commitTreeSha256,
    rustBuildProvenanceManifestSha256: bindings.rustBuildProvenanceManifestSha256,
    wasmSha256: bindings.wasmSha256,
    nodeExecutablePath: bindings.nodeExecutablePath,
    nodeExecutableSha256: bindings.nodeExecutableSha256,
    summarySha256: digest("3"),
    artifacts: {
      summary: { path: "scale-qualification.json", bytes: 1, sha256: digest("3") },
      build: { path: "build.json", bytes: 1, sha256: summary.build.receiptSha256 },
      cell: {
        path: summary.cells[0].receipt,
        bytes: 1,
        sha256: summary.cells[0].receiptSha256,
      },
    },
    reproduction: {
      cwd: "experiments/rust-wasm-core",
      environment: {
        CO_B_SCALE_ONLY_CELL: "200000:evidence-heavy:11:revisions10-retained",
      },
      command: ["npm", "run", "qualify:scale", "--", "<new-exclusive-directory>"],
    },
    nativeRustMaySubstitute: false,
    parityEquivalentSuccess: false,
    freezeBAuthorized: false,
    productionMigrationAuthorized: false,
    finalMeasurement: false,
  };
  assert.equal(assertScaleInfeasibilityReceipt(handoff, summary, cell).status, "blocked");
  assert.equal("CO_B_DEVELOPMENT_SOURCE_MANIFEST" in handoff.reproduction.environment, false);
  const shortened = structuredClone(handoff);
  shortened.workloadUnshortened = false;
  assert.throws(
    () => assertScaleInfeasibilityReceipt(shortened, summary, cell),
    /changed the frozen cap, workload or substitution policy/,
  );
  const unclassified = structuredClone(cell);
  unclassified.failureClassification = "execution-or-verification-failure";
  assert.throws(
    () => assertScaleInfeasibilityReceipt(handoff, summary, unclassified),
    /failure classification is inconsistent/,
  );
});

test("threshold policy must prove independent outcome-blind pre-outcome approval", () => {
  const commit = digest("a");
  const receipt = {
    schemaVersion: THRESHOLD_POLICY_SCHEMA_VERSION,
    status: "approved",
    preOutcome: true,
    outcomeBlind: true,
    approvedAt: "2026-11-25T00:00:00Z",
    approvedBy: "independent-governance-reviewer",
    policySha256: digest("b"),
    provenanceSha256: digest("c"),
    implementationCommit: commit,
    outcomesObservedBeforeApproval: false,
    approvalEvidencePath: "/evidence/threshold-approval.json",
    approvalEvidenceSha256: digest("d"),
  };
  receipt.policy = {
    adjustedFamilyAlpha: 0.05,
    rustSpeedAdoption: {
      adjustedLowerRelativeSaving: 0.2,
      adjustedLowerAbsoluteSavingMs: 100,
      session: "Interactive100",
    },
    rustMemoryAdoption: {
      adjustedLowerRelativeSaving: 0.25,
      absoluteFloorBytesByInput: Object.fromEntries(
        [
          "balanced10k",
          "balanced100k",
          "balanced200k",
          "evidenceHeavy10k",
          "evidenceHeavy100k",
          "evidenceHeavy200k",
          "representative",
        ].map((key) => [key, 1]),
      ),
    },
    preparationBenefit: { adjustedLowerRelativeSaving: 0.2, absoluteSavingMs: 100 },
    taskBenefit: {
      adjustedLowerRelativeSaving: 0.2,
      absoluteSavingMs: 1,
      approvedSessionRelativeSaving: 0.1,
      approvedSessionAbsoluteSavingMs: 100,
    },
    memoryBenefit100k: {
      adjustedLowerRelativeSaving: 0.2,
      absoluteSavingBytes: 32 * 1024 * 1024,
    },
    speedChoiceMemoryNonRegression: {
      relativeUpperRegression: 0.1,
      absoluteBytes: 16 * 1024 * 1024,
    },
    memoryChoiceLatencyNonRegression: {
      relativeUpperRegression: 0.1,
      perActionAbsoluteMs: 1,
      perSessionAbsoluteMs: 20,
    },
  };
  receipt.policySha256 = canonicalJsonSha256(receipt.policy);
  receipt.provenance = {
    schemaVersion: "co-c-threshold-approval-provenance/v1",
    approvedAt: receipt.approvedAt,
    approvedBy: receipt.approvedBy,
    approverRole: "independent governance reviewer",
    preOutcome: true,
    outcomeBlind: true,
    outcomesObservedBeforeApproval: false,
    implementationCommit: commit,
    approvalEvidenceSha256: digest("d"),
  };
  receipt.provenanceSha256 = canonicalJsonSha256(receipt.provenance);
  assert.equal(assertThresholdPolicyReceipt(receipt, commit).status, "approved");
  receipt.outcomesObservedBeforeApproval = true;
  receipt.provenance.outcomesObservedBeforeApproval = true;
  receipt.provenanceSha256 = canonicalJsonSha256(receipt.provenance);
  assert.throws(() => assertThresholdPolicyReceipt(receipt, commit), /prior outcome visibility/);

  const forgedPolicy = structuredClone(receipt);
  forgedPolicy.outcomesObservedBeforeApproval = false;
  forgedPolicy.provenance.outcomesObservedBeforeApproval = false;
  forgedPolicy.policy.rustSpeedAdoption.adjustedLowerRelativeSaving = 0.01;
  forgedPolicy.policySha256 = canonicalJsonSha256(forgedPolicy.policy);
  forgedPolicy.provenanceSha256 = canonicalJsonSha256(forgedPolicy.provenance);
  assert.throws(
    () => assertThresholdPolicyReceipt(forgedPolicy, commit),
    /frozen Stage 2 criteria/,
  );
});

test("Freeze B external receipts require exact inventories and self-consistent digests", () => {
  const commit = "a".repeat(40);
  const approved = {
    ok: true,
    preOutcome: true,
    outcomeBlind: true,
    outcomesObservedBeforeApproval: false,
    implementationCommit: commit,
    approvedAt: "2026-11-25T00:00:00Z",
    approvedBy: "independent-governance-reviewer",
  };
  const methods = Object.fromEntries(
    FREEZE_MEMORY_METHOD_KEYS.map((key) => [
      key,
      {
        qualified: true,
        measurement: `${key} measurement`,
        errorBound: `${key} error bound`,
        peakProtocol: `${key} peak protocol`,
      },
    ]),
  );
  const memoryMethods = {
    ...approved,
    schemaVersion: "co-c-memory-methods/v1",
    methods,
    methodsSha256: canonicalJsonSha256(methods),
  };
  assert.equal(assertMemoryMethodsReceipt(memoryMethods, commit).ok, true);
  const extraMemoryMethod = structuredClone(memoryMethods);
  extraMemoryMethod.methods.fabricated = {
    qualified: true,
    measurement: "fabricated",
    errorBound: "fabricated",
    peakProtocol: "fabricated",
  };
  extraMemoryMethod.methodsSha256 = canonicalJsonSha256(extraMemoryMethod.methods);
  assert.throws(
    () => assertMemoryMethodsReceipt(extraMemoryMethod, commit),
    /incomplete or unexpected inventory/,
  );
  const forgedMethodsDigest = structuredClone(memoryMethods);
  forgedMethodsDigest.methods.processTreeRss.measurement = "changed";
  assert.throws(
    () => assertMemoryMethodsReceipt(forgedMethodsDigest, commit),
    /methods digest is inconsistent/,
  );

  const hosts = Object.fromEntries(
    FREEZE_HOST_KEYS.map((key, index) => [
      key,
      {
        runtime: key,
        version: `${key}-version`,
        flags: [],
        machineId: `machine-${index}`,
        executablePath: `/tool/${key}`,
        executableSha256: digest(String(index + 1)),
      },
    ]),
  );
  const floors = Object.fromEntries(REQUIRED_THRESHOLD_FLOOR_KEYS.map((key) => [key, 1]));
  const hostPolicy = {
    ...approved,
    schemaVersion: "co-c-host-policy/v1",
    hosts,
    memoryAdoptionAbsoluteFloorBytesByInput: floors,
    capacityBudgets: { maximumBytes: 1 },
    representativeBudgets: { maximumBytes: 1 },
    balanced200kBudgets: { maximumBytes: 1 },
  };
  hostPolicy.policySha256 = canonicalJsonSha256({
    hosts: hostPolicy.hosts,
    memoryAdoptionAbsoluteFloorBytesByInput: hostPolicy.memoryAdoptionAbsoluteFloorBytesByInput,
    capacityBudgets: hostPolicy.capacityBudgets,
    representativeBudgets: hostPolicy.representativeBudgets,
    balanced200kBudgets: hostPolicy.balanced200kBudgets,
  });
  assert.equal(assertHostPolicyReceipt(hostPolicy, commit).ok, true);
  const missingEvidenceHeavy10k = structuredClone(hostPolicy);
  delete missingEvidenceHeavy10k.memoryAdoptionAbsoluteFloorBytesByInput.evidenceHeavy10k;
  missingEvidenceHeavy10k.policySha256 = canonicalJsonSha256({
    hosts: missingEvidenceHeavy10k.hosts,
    memoryAdoptionAbsoluteFloorBytesByInput:
      missingEvidenceHeavy10k.memoryAdoptionAbsoluteFloorBytesByInput,
    capacityBudgets: missingEvidenceHeavy10k.capacityBudgets,
    representativeBudgets: missingEvidenceHeavy10k.representativeBudgets,
    balanced200kBudgets: missingEvidenceHeavy10k.balanced200kBudgets,
  });
  assert.throws(
    () => assertHostPolicyReceipt(missingEvidenceHeavy10k, commit),
    /exact positive input-specific memory floor inventory/,
  );
  const extraHost = structuredClone(hostPolicy);
  extraHost.hosts.fabricated = structuredClone(extraHost.hosts.nodePacked);
  extraHost.policySha256 = canonicalJsonSha256({
    hosts: extraHost.hosts,
    memoryAdoptionAbsoluteFloorBytesByInput: extraHost.memoryAdoptionAbsoluteFloorBytesByInput,
    capacityBudgets: extraHost.capacityBudgets,
    representativeBudgets: extraHost.representativeBudgets,
    balanced200kBudgets: extraHost.balanced200kBudgets,
  });
  assert.throws(
    () => assertHostPolicyReceipt(extraHost, commit),
    /incomplete or unexpected inventory/,
  );
  const forgedHostDigest = structuredClone(hostPolicy);
  forgedHostDigest.hosts.nodePacked.version = "changed";
  assert.throws(
    () => assertHostPolicyReceipt(forgedHostDigest, commit),
    /Host policy digest is inconsistent/,
  );

  const effortEstimate = {
    ...approved,
    schemaVersion: "co-c-effort-estimate/v1",
    estimatedPersonDays: 10,
    assumptions: ["same frozen scope"],
  };
  effortEstimate.estimateSha256 = canonicalJsonSha256({
    estimatedPersonDays: effortEstimate.estimatedPersonDays,
    assumptions: effortEstimate.assumptions,
  });
  assert.equal(assertEffortEstimateReceipt(effortEstimate, commit).ok, true);
  const forgedEstimate = structuredClone(effortEstimate);
  forgedEstimate.assumptions.push("changed after approval");
  assert.throws(() => assertEffortEstimateReceipt(forgedEstimate, commit), /inconsistent digest/);
});

test("Freeze B representative approval and scale-build bindings fail closed", () => {
  const expected = {
    dataset: { path: "dataset.json", bytes: 10, sha256: digest("1") },
    report: { path: "report.json", bytes: 20, sha256: digest("2") },
    manifest: { path: "manifest.json", sha256: digest("3") },
    approval: { path: "approval.json", sha256: digest("4") },
  };
  const artifacts = {
    dataset: { path: "/evidence/dataset.json", bytes: 10, sha256: digest("1") },
    report: { path: "/evidence/report.json", bytes: 20, sha256: digest("2") },
    manifest: { path: "/evidence/manifest.json", bytes: 30, sha256: digest("3") },
    approval: { path: "/evidence/approval.json", bytes: 40, sha256: digest("4") },
  };
  const manifest = {
    schemaVersion: "co-c-representative-manifest/v1",
    status: "approved",
    dataset: { sha256: digest("1"), bytes: 10 },
    report: { sha256: digest("2"), bytes: 20 },
    maximumFeaturesPerDatasetRevision: SCALE_FEATURE_CAP,
    counts: { features: 58_489 },
  };
  const approval = {
    schemaVersion: "co-c-representative-approval/v1",
    status: "approved",
    localStudyOnly: true,
    preOutcome: true,
    outcomeBlind: true,
    outcomesObservedBeforeApproval: false,
    approvedAt: "2026-11-25T00:00:00Z",
    approvedBy: "independent-data-reviewer",
    manifestSha256: digest("3"),
    datasetSha256: digest("1"),
    reportSha256: digest("2"),
  };
  assert.equal(
    assertRepresentativeEvidence(manifest, approval, expected, artifacts).approval,
    approval,
  );
  const unapproved = structuredClone(approval);
  unapproved.outcomesObservedBeforeApproval = true;
  assert.throws(
    () => assertRepresentativeEvidence(manifest, unapproved, expected, artifacts),
    /approval content or artifact binding is incomplete/,
  );
  const changedDataset = structuredClone(artifacts);
  changedDataset.dataset.sha256 = digest("5");
  assert.throws(
    () => assertRepresentativeEvidence(manifest, approval, expected, changedDataset),
    /dataset identity does not match/,
  );
  const extraArtifact = structuredClone(artifacts);
  extraArtifact.fabricated = { path: "/evidence/fabricated", bytes: 1, sha256: digest("6") };
  assert.throws(
    () => assertRepresentativeEvidence(manifest, approval, expected, extraArtifact),
    /incomplete or unexpected artifact inventory/,
  );

  const bindings = {
    implementationCommit: "a".repeat(40),
    sourceTreeSha256: digest("1"),
    rustBuildProvenanceManifestSha256: digest("2"),
    wasmSha256: digest("3"),
    nodeExecutablePath: "/tool/node",
    nodeExecutableSha256: digest("4"),
  };
  const scaleQualification = {
    build: {
      bindings,
      receiptBindingsSha256: canonicalJsonSha256(bindings),
    },
  };
  const buildReceipt = {
    exitCode: 0,
    signal: null,
    error: null,
    bindingsSha256: canonicalJsonSha256(bindings),
  };
  assert.equal(assertScaleBuildReceipt(buildReceipt, scaleQualification).exitCode, 0);
  const staleBuildReceipt = structuredClone(buildReceipt);
  staleBuildReceipt.bindingsSha256 = digest("5");
  assert.throws(
    () => assertScaleBuildReceipt(staleBuildReceipt, scaleQualification),
    /does not bind the admitted build\/source\/runtime identities/,
  );
  const forgedSummaryBinding = structuredClone(scaleQualification);
  forgedSummaryBinding.build.bindings.wasmSha256 = digest("6");
  assert.throws(
    () => assertScaleBuildReceipt(buildReceipt, forgedSummaryBinding),
    /does not bind the admitted build\/source\/runtime identities/,
  );
});
