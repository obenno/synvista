import assert from "node:assert/strict";
import test from "node:test";
import {
  QUALIFICATION_SCHEMA_VERSION,
  PACKAGE_ROOT,
  REQUIRED_HARNESS_FILES,
  REQUIRED_PACKAGE_FILES,
  REQUIRED_LITERAL_GROUPS,
  REQUIRED_QUALIFICATION_LANES,
  REQUIRED_RUNTIME_IDS,
  REQUIRED_SOURCE_BUILD_FILES,
  SAFARI_RECEIPT_SCHEMA_VERSION,
  assertQualificationReceipt,
  assertSafariReceipt,
  hashManifest,
  packageManifestSha256,
  runtimeIdentityManifestSha256,
  sha256,
} from "../scripts/qualification-contract.mjs";
import {
  CARGO_BUILD_ENVIRONMENT_KEYS,
  RUST_BUILD_EXECUTION_TREE_IDS,
  RUST_BUILD_PROVENANCE_SCHEMA_VERSION,
  SCALE_REQUIRED_SOURCE_FILES,
  canonicalJsonSha256,
  cargoBuildEnvironmentManifestSha256,
  cargoExecutionTreeId,
  hashManifest as freezeHashManifest,
  nativeLinkManifestSha256,
  nativeLinkTraceToolManifestSha256,
  rustBuildProvenanceManifestSha256,
  treeIdentityManifestSha256,
} from "../scripts/freeze-contract.mjs";

const digest = (character) => character.repeat(64);

test("qualification contract re-exports the development-source validator used by host qualification", async () => {
  const contract = await import("../scripts/qualification-contract.mjs");
  assert.equal(typeof contract.assertDevelopmentSourceManifest, "function");
});

test("host qualifier contains platform-specific machine identity and portable native-link paths", async () => {
  const hostQualifier = await import("node:fs/promises").then(({ readFile }) =>
    readFile(new URL("../scripts/qualify-hosts.mjs", import.meta.url), "utf8"),
  );
  const buildProvenance = await import("node:fs/promises").then(({ readFile }) =>
    readFile(new URL("../scripts/rust-build-provenance.mjs", import.meta.url), "utf8"),
  );
  assert.match(hostQualifier, /darwin-IOPlatformUUID/);
  assert.doesNotMatch(hostQualifier, /platform\(\) === "linux" \? "\/etc\/machine-id"/);
  assert.match(buildProvenance, /-apple-darwin/);
  assert.match(buildProvenance, /apple-ld-t/);
  assert.match(buildProvenance, /xcrun/);
  assert.match(buildProvenance, /-print-prog-name=ld/);
});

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
const fileIdentity = (path, character, bytes = 1) => ({
  path,
  kind: "file",
  bytes,
  sha256: digest(character),
  target: null,
});
const fileIdentityDigest = (identity) => sha256(Buffer.from(JSON.stringify(identity)));
const qualification = () => {
  const serdePackageId = "registry+https://github.com/rust-lang/crates.io-index#serde@1.0.228";
  const hashes = Object.fromEntries(
    REQUIRED_HARNESS_FILES.map((path, index) => [path, digest((index % 10).toString())]),
  );
  for (const [index, path] of REQUIRED_PACKAGE_FILES.entries()) {
    const key = path.startsWith("dist/")
      ? `installed-dist/${path.slice("dist/".length)}`
      : path.startsWith("src/")
        ? `direct-source/${path.slice("src/".length)}`
        : path.startsWith("contract/")
          ? `installed-contract/${path.slice("contract/".length)}`
          : path.startsWith("scripts/")
            ? `installed-scripts/${path.slice("scripts/".length)}`
            : `installed-root/${path}`;
    hashes[key] = digest(((index + 3) % 10).toString());
  }
  const packageFiles = REQUIRED_PACKAGE_FILES.map((path, index) => ({
    path,
    size: index + 1,
    mode: path === "dist/core.wasm" ? 0o755 : 0o644,
  }));
  for (const { path } of packageFiles) {
    const installedKey = path.startsWith("dist/")
      ? `installed-dist/${path.slice("dist/".length)}`
      : path.startsWith("src/")
        ? `direct-source/${path.slice("src/".length)}`
        : path.startsWith("contract/")
          ? `installed-contract/${path.slice("contract/".length)}`
          : path.startsWith("scripts/")
            ? `installed-scripts/${path.slice("scripts/".length)}`
            : `installed-root/${path}`;
    hashes[`${PACKAGE_ROOT}${path}`] = hashes[installedKey];
  }
  const sourceHashes = Object.fromEntries(
    REQUIRED_SOURCE_BUILD_FILES.map((path, index) => [path, digest(((index + 7) % 10).toString())]),
  );
  const wasm = digest("a");
  const receipt = {
    schemaVersion: QUALIFICATION_SCHEMA_VERSION,
    status: "pass",
    source: {
      commit: "b".repeat(40),
      cleanCommittedTree: true,
      approvedDirtyPaths: [],
      hashes: sourceHashes,
      treeSha256: hashManifest(Object.entries(sourceHashes)),
      commitTreeSha256: hashManifest(Object.entries(sourceHashes)),
    },
    toolchain: Object.fromEntries(
      ["rustc", "cargo", "node", "npm", "bun"].map((name) => [
        name,
        {
          command: [name, "--version"],
          stdout: `${name} version`,
          stderr: "",
          executablePath: `/runtime/${name}`,
          executableSha256: digest(((name.length + 2) % 10).toString()),
        },
      ]),
    ),
    build: {
      cargoAndDistWasmSame: true,
      hashes: Object.fromEntries(
        [
          "dist/contract/generated.d.ts",
          "dist/contract/generated.js",
          "dist/core.wasm",
          "dist/src/index.d.ts",
          "dist/src/index.js",
          "dist/src/types.d.ts",
          "dist/src/types.js",
          "dist/src/wire.d.ts",
          "dist/src/wire.js",
        ].map((path, index) => [
          path,
          path === "dist/core.wasm" ? wasm : digest(String(index % 10)),
        ]),
      ),
      cargoWasm: { sha256: wasm },
      distWasm: { sha256: wasm },
      nativeBinary: { sha256: digest("c") },
    },
    tarball: "/evidence/rust-wasm-core.tgz",
    tarballSha256: digest("d"),
    installedWasmSha256: wasm,
    directAndPackedSameWasm: true,
    package: {
      name: "@synvista-experiment/rust-wasm-core",
      version: "0.0.0",
      manifestSha256: packageManifestSha256(
        "@synvista-experiment/rust-wasm-core",
        "0.0.0",
        packageFiles,
      ),
      files: packageFiles,
      artifacts: packageFiles.map(({ path, size, mode }) => ({
        path,
        size,
        mode,
        sha256: hashes[`${PACKAGE_ROOT}${path}`],
      })),
    },
    dependencies: {
      cargoLockSha256: digest("e"),
      cargoPackages: [
        {
          packageId: serdePackageId,
          name: "serde",
          version: "1.0.228",
          source: "registry+https://github.com/rust-lang/crates.io-index",
          checksum: digest("f"),
          manifestPath: "/cargo/registry/serde/Cargo.toml",
        },
      ],
      npmLockSha256: digest("1"),
      npmDependencyTreeSha256: digest("2"),
    },
    receipts: REQUIRED_QUALIFICATION_LANES.map((id) => {
      if (id === "git-status") return { id, exitCode: 0, stdout: "" };
      if (id === "git-rev-parse") return { id, exitCode: 0, stdout: `${"b".repeat(40)}\n` };
      if (id === "npm-dependency-tree") return { id, exitCode: 0, stdout: "npm-dependency-tree" };
      if (id === "installed-unsuppressed-negative-types")
        return {
          id,
          exitCode: 1,
          expectedErrorsObserved: true,
          stdout: "preparedDatasetBrand compactSelectionBrand wasmModuleBrand read-only accession",
        };
      if (id === "installed-positive-types")
        return { id, exitCode: 0, stdout: "/package/dist/src/index.d.ts\n" };
      if (id === "installed-direct-source-types")
        return { id, exitCode: 0, stdout: "/package/src/index.ts\n" };
      if (["node-packed-esm", "bun-packed-esm", "bun-direct-ts"].includes(id))
        return {
          id,
          exitCode: 0,
          stdout: `${JSON.stringify({ ok: true, groups: REQUIRED_LITERAL_GROUPS })}\n`,
        };
      if (["chrome-installed", "firefox-installed"].includes(id))
        return { id, ok: true, groups: REQUIRED_LITERAL_GROUPS };
      return { id, exitCode: 0 };
    }),
    host: {
      schemaVersion: "co-b-host-identity/v1",
      hostname: "host",
      platform: "linux",
      release: "kernel",
      arch: "x64",
      machineIdSha256: digest("3"),
      cpuModel: "cpu",
      logicalCpus: 8,
      totalMemoryBytes: 16 * 1024 * 1024 * 1024,
    },
    hashes,
    harness: {
      literalCorpusSha256: hashManifest(
        ["literals.mjs", "assert.mjs", "test/fixtures.mjs", "test/oracle.mjs"].map((path) => [
          path,
          hashes[path],
        ]),
      ),
      completeTreeSha256: hashManifest(
        Object.entries(hashes).filter(([path]) => !path.startsWith(PACKAGE_ROOT)),
      ),
      files: Object.keys(hashes).sort(),
    },
    runtimeIdentities: REQUIRED_RUNTIME_IDS.map((id, index) => ({
      id,
      laneId: {
        node: "node-packed-esm",
        bun: "bun-packed-esm",
        chrome: "chrome-installed",
        firefox: "firefox-installed",
      }[id],
      command: id,
      launcherPath: `/launcher/${id}`,
      launcherSha256: digest(((index + 4) % 10).toString()),
      launcherKind: id === "chrome" || id === "firefox" ? "script" : "binary",
      effectiveExecutablePath: `/runtime/${id}`,
      effectiveExecutableSha256: digest(((index + 5) % 10).toString()),
      effectiveExecutableKind: "binary",
      version: `${id}-version`,
      observedUserAgent: id === "chrome" || id === "firefox" ? `${id}-user-agent` : null,
    })),
    runtimePolicy: {
      chromeCommand: "google-chrome",
      chromeEffectiveExecutable: "/runtime/chrome",
      firefoxCommand: "firefox",
      firefoxEffectiveExecutable: "/runtime/firefox",
    },
  };
  receipt.dependencies.npmDependencyTreeSha256 = sha256(Buffer.from("npm-dependency-tree"));
  receipt.dependencies.cargoLockSha256 =
    receipt.source.hashes["experiments/rust-wasm-core/Cargo.lock"];
  receipt.dependencies.npmLockSha256 =
    receipt.source.hashes["experiments/rust-wasm-core/package-lock.json"];
  const cargoTreeId = cargoExecutionTreeId(receipt.dependencies.cargoPackages[0]);
  receipt.dependencies.cargoPackages[0].executionTreeId = cargoTreeId;
  const executionTrees = [
    ...RUST_BUILD_EXECUTION_TREE_IDS.map((id, index) => treeIdentity(id, index)),
    treeIdentity(cargoTreeId, RUST_BUILD_EXECUTION_TREE_IDS.length, {
      packageName: receipt.dependencies.cargoPackages[0].name,
      packageVersion: receipt.dependencies.cargoPackages[0].version,
      source: receipt.dependencies.cargoPackages[0].source,
    }),
  ];
  receipt.executionTrees = {
    scope: "Rust/Wasm host qualification execution trees",
    trees: executionTrees,
    manifestSha256: treeIdentityManifestSha256(executionTrees),
  };
  receipt.cargoBuildEnvironment = {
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
  receipt.cargoBuildEnvironment.manifestSha256 = cargoBuildEnvironmentManifestSha256(
    receipt.cargoBuildEnvironment,
  );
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
          packageId: "synvista-rust-wasm-core 0.0.0 (path+file:///repo)",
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
      buildScripts: [
        {
          packageId: receipt.dependencies.cargoPackages[0].packageId,
          linkedLibs: [],
          linkedPaths: [],
          cfgs: [],
          env: [],
          outDir: "target/wasm32-unknown-unknown/release/build/serde/out",
        },
      ],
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
          packageId: "synvista-rust-wasm-core 0.0.0 (path+file:///repo)",
          manifestPath: "/repo/Cargo.toml",
          target: {
            name: "native-core-check",
            kind: ["bin"],
            crateTypes: ["bin"],
          },
          profile: { optLevel: "3" },
          features: [],
          filenames: ["target/release/native-core-check"],
          executable: "target/release/native-core-check",
        },
      ],
      buildScripts: [
        {
          packageId: receipt.dependencies.cargoPackages[0].packageId,
          linkedLibs: [],
          linkedPaths: [],
          cfgs: [],
          env: [],
          outDir: "target/release/build/serde/out",
        },
      ],
    },
  ];
  const buildScriptRecords = builds.map((build, index) => {
    const files = [fileIdentity(`${build.buildScripts[0].outDir}/private.rs`, String(index + 3))];
    return {
      buildId: build.id,
      ...build.buildScripts[0],
      files,
      filesManifestSha256: freezeHashManifest(
        files.map((identity) => [identity.path, fileIdentityDigest(identity)]),
      ),
    };
  });
  const compilerProducts = [
    fileIdentity("target/wasm32-unknown-unknown/release/synvista_rust_wasm_core.wasm", "a"),
    fileIdentity("target/release/native-core-check", "c"),
  ];
  const distOutputs = Object.entries(receipt.build.hashes).map(([path, value], index) => ({
    path,
    kind: "file",
    bytes: index + 1,
    sha256: value,
    target: null,
  }));
  receipt.rustBuildProvenance = {
    schemaVersion: RUST_BUILD_PROVENANCE_SCHEMA_VERSION,
    cargoPackages: [
      {
        packageId: "synvista-rust-wasm-core 0.0.0 (path+file:///repo)",
        name: "synvista-rust-wasm-core",
        version: "0.0.0",
        source: null,
        checksum: null,
        manifestPath: "/repo/Cargo.toml",
        executionTreeId: null,
      },
      {
        packageId: "registry+https://github.com/rust-lang/crates.io-index#serde@1.0.228",
        name: "serde",
        version: "1.0.228",
        source: "registry+https://github.com/rust-lang/crates.io-index",
        checksum: digest("f"),
        manifestPath: "/cargo/registry/serde/Cargo.toml",
        executionTreeId: cargoTreeId,
      },
    ],
    executionTrees: receipt.executionTrees,
    cargoBuildEnvironment: receipt.cargoBuildEnvironment,
    builds,
    buildScripts: {
      records: buildScriptRecords,
      manifestSha256: freezeHashManifest(
        buildScriptRecords.map((record) => [
          `${record.buildId}:${record.packageId}`,
          sha256(Buffer.from(JSON.stringify(record))),
        ]),
      ),
    },
    compilerProducts: {
      products: compilerProducts,
      manifestSha256: freezeHashManifest(
        compilerProducts.map((identity) => [identity.path, fileIdentityDigest(identity)]),
      ),
    },
    distOutputs,
    distManifestSha256: freezeHashManifest(
      distOutputs.map((identity) => [identity.path, fileIdentityDigest(identity)]),
    ),
    nativeLink: {
      target: "x86_64-unknown-linux-gnu",
      linkArguments: ["cc", "-fuse-ld=lld", "-lc"],
      inputs: [
        {
          id: "linker-driver",
          path: "/usr/bin/cc",
          bytes: 1,
          sha256: digest("7"),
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
            sha256: digest("9"),
          },
        ],
      },
    },
  };
  receipt.rustBuildProvenance.nativeLink.traceTool.manifestSha256 =
    nativeLinkTraceToolManifestSha256(receipt.rustBuildProvenance.nativeLink.traceTool);
  receipt.rustBuildProvenance.nativeLink.manifestSha256 = nativeLinkManifestSha256(
    receipt.rustBuildProvenance.nativeLink,
  );
  receipt.rustBuildProvenance.manifestSha256 = rustBuildProvenanceManifestSha256(
    receipt.rustBuildProvenance,
  );
  receipt.build.rustBuildProvenanceManifestSha256 = receipt.rustBuildProvenance.manifestSha256;
  receipt.dependencies.cargoPackages = receipt.rustBuildProvenance.cargoPackages.map(
    ({ name, version, source, checksum, executionTreeId }) => ({
      name,
      version,
      source,
      checksum,
      executionTreeId,
    }),
  );
  receipt.build.treeSha256 = hashManifest(Object.entries(receipt.build.hashes));
  for (const field of ["rustc", "cargo", "node", "npm", "bun"]) {
    const lane = receipt.receipts.find(({ id }) => id === `${field}-version`);
    lane.command = receipt.toolchain[field].command;
    lane.stdout = receipt.toolchain[field].stdout;
    lane.stderr = receipt.toolchain[field].stderr;
  }
  receipt.receipts.find(({ id }) => id === "node-packed-esm").command = ["node"];
  receipt.receipts.find(({ id }) => id === "bun-packed-esm").command = ["bun"];
  receipt.receipts.find(({ id }) => id === "chrome-installed").command = ["google-chrome"];
  receipt.receipts.find(({ id }) => id === "firefox-installed").command = ["firefox"];
  receipt.receipts.find(({ id }) => id === "chrome-installed").userAgent = "chrome-user-agent";
  receipt.receipts.find(({ id }) => id === "firefox-installed").userAgent = "firefox-user-agent";
  receipt.runtimeIdentities.find(({ id }) => id === "node").command = "node";
  receipt.runtimeIdentities.find(({ id }) => id === "node").version = "node version";
  receipt.runtimeIdentities.find(({ id }) => id === "node").effectiveExecutablePath =
    receipt.toolchain.node.executablePath;
  receipt.runtimeIdentities.find(({ id }) => id === "node").effectiveExecutableSha256 =
    receipt.toolchain.node.executableSha256;
  receipt.runtimeIdentities.find(({ id }) => id === "node").launcherPath =
    receipt.toolchain.node.executablePath;
  receipt.runtimeIdentities.find(({ id }) => id === "node").launcherSha256 =
    receipt.toolchain.node.executableSha256;
  receipt.runtimeIdentities.find(({ id }) => id === "bun").command = "bun";
  receipt.runtimeIdentities.find(({ id }) => id === "bun").version = "bun version";
  receipt.runtimeIdentities.find(({ id }) => id === "bun").effectiveExecutablePath =
    receipt.toolchain.bun.executablePath;
  receipt.runtimeIdentities.find(({ id }) => id === "bun").effectiveExecutableSha256 =
    receipt.toolchain.bun.executableSha256;
  receipt.runtimeIdentities.find(({ id }) => id === "bun").launcherPath =
    receipt.toolchain.bun.executablePath;
  receipt.runtimeIdentities.find(({ id }) => id === "bun").launcherSha256 =
    receipt.toolchain.bun.executableSha256;
  receipt.runtimeIdentities.find(({ id }) => id === "chrome").command = "google-chrome";
  receipt.runtimeIdentities.find(({ id }) => id === "firefox").command = "firefox";
  receipt.receiptManifestSha256 = hashManifest(
    receipt.receipts.map((lane) => [lane.id, receiptDigest(lane)]),
  );
  receipt.runtimeManifestSha256 = runtimeIdentityManifestSha256(receipt.runtimeIdentities);
  return receipt;
};

test("host and scale receipts bind the identical source manifest", () => {
  assert.deepEqual(REQUIRED_SOURCE_BUILD_FILES, SCALE_REQUIRED_SOURCE_FILES);
  assert.equal(
    REQUIRED_SOURCE_BUILD_FILES.includes("experiments/core-ownership/consumers/generate.mjs"),
    true,
  );
  assert.equal(REQUIRED_PACKAGE_FILES.includes("scripts/freeze-development-source.mjs"), true);
});

test("qualification contract accepts only complete successful bound evidence", () => {
  assert.equal(assertQualificationReceipt(qualification()).status, "pass");

  const dirty = structuredClone(qualification());
  dirty.source.cleanCommittedTree = false;
  dirty.source.approvedDirtyPaths = ["experiments/rust-wasm-core/src/index.ts"];
  assert.throws(() => assertQualificationReceipt(dirty), /clean implementation commit/);

  const failed = structuredClone(qualification());
  failed.receipts.find((lane) => lane.id === "node-packed-esm").exitCode = 1;
  failed.receiptManifestSha256 = hashManifest(
    failed.receipts.map((lane) => [lane.id, receiptDigest(lane)]),
  );
  assert.throws(() => assertQualificationReceipt(failed), /node-packed-esm did not pass/);

  const incompleteHarness = structuredClone(qualification());
  delete incompleteHarness.hashes["test/oracle.mjs"];
  assert.throws(
    () => assertQualificationReceipt(incompleteHarness),
    /harness identities are incomplete|complete harness tree is missing test\/oracle\.mjs/,
  );

  const incompletePackage = structuredClone(qualification());
  incompletePackage.package.files = incompletePackage.package.files.filter(
    ({ path }) => path !== "dist/core.wasm",
  );
  incompletePackage.package.manifestSha256 = packageManifestSha256(
    incompletePackage.package.name,
    incompletePackage.package.version,
    incompletePackage.package.files,
  );
  assert.throws(
    () => assertQualificationReceipt(incompletePackage),
    /package inventory contains duplicate, missing or unexpected paths/,
  );

  const extraPackage = structuredClone(qualification());
  extraPackage.package.files.push({ path: "unexpected.txt", size: 1, mode: 0o644 });
  extraPackage.package.manifestSha256 = packageManifestSha256(
    extraPackage.package.name,
    extraPackage.package.version,
    extraPackage.package.files,
  );
  assert.throws(
    () => assertQualificationReceipt(extraPackage),
    /package inventory contains duplicate, missing or unexpected paths/,
  );

  const unhashedPackedFile = structuredClone(qualification());
  delete unhashedPackedFile.hashes[`${PACKAGE_ROOT}dist/core.wasm`];
  assert.throws(
    () => assertQualificationReceipt(unhashedPackedFile),
    /package artifact inventory is inconsistent/,
  );

  const staleManifest = structuredClone(qualification());
  staleManifest.package.files[0].size++;
  assert.throws(
    () => assertQualificationReceipt(staleManifest),
    /package manifest digest is inconsistent/,
  );

  const staleSource = structuredClone(qualification());
  staleSource.source.hashes["experiments/rust-wasm-core/rust/lib.rs"] = digest("9");
  assert.throws(
    () => assertQualificationReceipt(staleSource),
    /source\/build tree digest is inconsistent/,
  );

  const extraSource = structuredClone(qualification());
  extraSource.source.hashes["unbound-extra-source.ts"] = digest("8");
  extraSource.source.treeSha256 = hashManifest(Object.entries(extraSource.source.hashes));
  assert.throws(
    () => assertQualificationReceipt(extraSource),
    /source\/build tree digest is inconsistent/,
  );

  const fabricatedDependency = structuredClone(qualification());
  fabricatedDependency.receipts.find(({ id }) => id === "npm-dependency-tree").stdout = "different";
  fabricatedDependency.receiptManifestSha256 = hashManifest(
    fabricatedDependency.receipts.map((lane) => [lane.id, receiptDigest(lane)]),
  );
  assert.throws(
    () => assertQualificationReceipt(fabricatedDependency),
    /npm dependency-tree receipt is inconsistent/,
  );

  const missingCargoSource = structuredClone(qualification());
  const cargoSourceId = missingCargoSource.dependencies.cargoPackages.find(
    ({ source }) => source !== null,
  ).executionTreeId;
  missingCargoSource.rustBuildProvenance.executionTrees.trees =
    missingCargoSource.rustBuildProvenance.executionTrees.trees.filter(
      ({ id }) => id !== cargoSourceId,
    );
  missingCargoSource.rustBuildProvenance.executionTrees.manifestSha256 = treeIdentityManifestSha256(
    missingCargoSource.rustBuildProvenance.executionTrees.trees,
  );
  assert.throws(
    () => assertQualificationReceipt(missingCargoSource),
    /execution-tree inventory is incomplete or inconsistent/,
  );

  const retargetedToolchainTree = structuredClone(qualification());
  retargetedToolchainTree.rustBuildProvenance.executionTrees.trees.find(
    ({ id }) => id === "typescript",
  ).rootSymlinkTarget = "../replacement-typescript";
  assert.throws(
    () => assertQualificationReceipt(retargetedToolchainTree),
    /execution-tree inventory is incomplete or inconsistent/,
  );

  const staleBuildOutput = structuredClone(qualification());
  staleBuildOutput.build.hashes["dist/src/index.js"] = digest("8");
  assert.throws(
    () => assertQualificationReceipt(staleBuildOutput),
    /build or packaged binary bindings are incomplete/,
  );

  const unboundRustFlags = structuredClone(qualification());
  unboundRustFlags.rustBuildProvenance.cargoBuildEnvironment.environment.find(
    ({ name }) => name === "RUSTFLAGS",
  ).value = "-Ctarget-cpu=native";
  assert.throws(
    () => assertQualificationReceipt(unboundRustFlags),
    /Cargo build environment identity is incomplete or inconsistent/,
  );

  const unboundBuildScriptEnvironment = structuredClone(qualification());
  unboundBuildScriptEnvironment.rustBuildProvenance.cargoBuildEnvironment.environment.find(
    ({ name }) => name === "LIBC_BUILD_VERBOSE",
  ).value = "1";
  assert.throws(
    () => assertQualificationReceipt(unboundBuildScriptEnvironment),
    /Cargo build environment identity is incomplete or inconsistent/,
  );

  const unboundCargoConfig = structuredClone(qualification());
  unboundCargoConfig.rustBuildProvenance.cargoBuildEnvironment.configFiles[0].sha256 = digest("8");
  assert.throws(
    () => assertQualificationReceipt(unboundCargoConfig),
    /Cargo build environment identity is incomplete or inconsistent/,
  );

  const staleBuildScriptOutput = structuredClone(qualification());
  staleBuildScriptOutput.rustBuildProvenance.buildScripts.records[0].files[0].sha256 = digest("8");
  assert.throws(
    () => assertQualificationReceipt(staleBuildScriptOutput),
    /build-script output record is incomplete or inconsistent/,
  );

  const staleCompilerProduct = structuredClone(qualification());
  staleCompilerProduct.rustBuildProvenance.compilerProducts.products[0].sha256 = digest("8");
  assert.throws(
    () => assertQualificationReceipt(staleCompilerProduct),
    /compiler-product manifest is inconsistent/,
  );

  const staleNativeLinkInput = structuredClone(qualification());
  staleNativeLinkInput.rustBuildProvenance.nativeLink.inputs[0].sha256 = digest("8");
  assert.throws(
    () => assertQualificationReceipt(staleNativeLinkInput),
    /native linker\/system-input inventory is incomplete or inconsistent/,
  );

  const staleNativeLinkTraceTool = structuredClone(qualification());
  staleNativeLinkTraceTool.rustBuildProvenance.nativeLink.traceTool.sha256 = digest("6");
  assert.throws(
    () => assertQualificationReceipt(staleNativeLinkTraceTool),
    /native linker\/system-input inventory is incomplete or inconsistent/,
  );

  const staleNativeLinkCommand = structuredClone(qualification());
  staleNativeLinkCommand.rustBuildProvenance.nativeLink.linkArguments.push("-Wl,--build-id=none");
  assert.throws(
    () => assertQualificationReceipt(staleNativeLinkCommand),
    /native linker\/system-input inventory is incomplete or inconsistent/,
  );

  const staleDistOutput = structuredClone(qualification());
  staleDistOutput.rustBuildProvenance.distOutputs.find(
    ({ path }) => path === "dist/src/index.js",
  ).sha256 = digest("8");
  assert.throws(
    () => assertQualificationReceipt(staleDistOutput),
    /dist output manifest is inconsistent/,
  );

  const staleProvenanceBinding = structuredClone(qualification());
  staleProvenanceBinding.build.rustBuildProvenanceManifestSha256 = digest("8");
  assert.throws(
    () => assertQualificationReceipt(staleProvenanceBinding),
    /build or packaged binary bindings are incomplete/,
  );

  const forgedCleanStatus = structuredClone(qualification());
  forgedCleanStatus.receipts.find(({ id }) => id === "git-status").stdout = " M src/index.ts\n";
  forgedCleanStatus.receiptManifestSha256 = hashManifest(
    forgedCleanStatus.receipts.map((lane) => [lane.id, receiptDigest(lane)]),
  );
  assert.throws(
    () => assertQualificationReceipt(forgedCleanStatus),
    /source-status receipts are inconsistent/,
  );

  const launcherOnlyRuntime = structuredClone(qualification());
  delete launcherOnlyRuntime.runtimeIdentities.find(({ id }) => id === "firefox")
    .effectiveExecutableSha256;
  assert.throws(
    () => assertQualificationReceipt(launcherOnlyRuntime),
    /runtime identity is incomplete for firefox/,
  );

  const wrapperAsBrowserRuntime = structuredClone(qualification());
  const firefoxRuntime = wrapperAsBrowserRuntime.runtimeIdentities.find(
    ({ id }) => id === "firefox",
  );
  firefoxRuntime.effectiveExecutablePath = firefoxRuntime.launcherPath;
  firefoxRuntime.effectiveExecutableSha256 = firefoxRuntime.launcherSha256;
  wrapperAsBrowserRuntime.runtimePolicy.firefoxEffectiveExecutable = firefoxRuntime.launcherPath;
  wrapperAsBrowserRuntime.runtimeManifestSha256 = runtimeIdentityManifestSha256(
    wrapperAsBrowserRuntime.runtimeIdentities,
  );
  assert.throws(
    () => assertQualificationReceipt(wrapperAsBrowserRuntime),
    /runtime identity is incomplete for firefox/,
  );

  const swappedBrowserRuntime = structuredClone(qualification());
  swappedBrowserRuntime.runtimeIdentities.find(({ id }) => id === "firefox").observedUserAgent =
    "chrome-user-agent";
  assert.throws(
    () => assertQualificationReceipt(swappedBrowserRuntime),
    /runtime identity is incomplete for firefox/,
  );

  const duplicatePackageArtifact = structuredClone(qualification());
  duplicatePackageArtifact.package.artifacts.push(
    structuredClone(duplicatePackageArtifact.package.artifacts[0]),
  );
  assert.throws(
    () => assertQualificationReceipt(duplicatePackageArtifact),
    /package artifact inventory is inconsistent/,
  );

  const fabricatedLockIdentity = structuredClone(qualification());
  fabricatedLockIdentity.dependencies.cargoLockSha256 = digest("7");
  assert.throws(
    () => assertQualificationReceipt(fabricatedLockIdentity),
    /lockfile dependency identities are inconsistent/,
  );

  const extraHarnessHash = structuredClone(qualification());
  extraHarnessHash.hashes["unbound-harness.js"] = digest("6");
  extraHarnessHash.harness.files = Object.keys(extraHarnessHash.hashes).sort();
  extraHarnessHash.harness.completeTreeSha256 = hashManifest(
    Object.entries(extraHarnessHash.hashes).filter(([path]) => !path.startsWith(PACKAGE_ROOT)),
  );
  assert.throws(
    () => assertQualificationReceipt(extraHarnessHash),
    /complete harness tree digest is inconsistent/,
  );

  const forgedHarnessInventory = structuredClone(qualification());
  forgedHarnessInventory.harness.files.pop();
  assert.throws(
    () => assertQualificationReceipt(forgedHarnessInventory),
    /harness identities are incomplete/,
  );
});

test("Safari contract is bound to the exact qualification identities", () => {
  const qualified = qualification();
  const safari = {
    schemaVersion: SAFARI_RECEIPT_SCHEMA_VERSION,
    status: "pass",
    ok: true,
    finalMeasurement: false,
    nativeSafari: true,
    startedAt: "2026-11-25T00:00:00Z",
    endedAt: "2026-11-25T00:00:01Z",
    command: ["/Applications/Safari.app/Contents/MacOS/Safari", "browser.html"],
    runtimeExecutablePath: "/Applications/Safari.app/Contents/MacOS/Safari",
    runtimeExecutableSha256: digest("7"),
    macosVersion: "macOS",
    safariVersion: "Safari",
    machine: "host",
    hardware: "hardware",
    powerState: "AC",
    userAgent: "Mozilla/5.0 Version/18.0 Safari/605.1.15",
    tarballSha256: qualified.tarballSha256,
    wasmSha256: qualified.installedWasmSha256,
    literalCorpusSha256: qualified.harness.literalCorpusSha256,
    literalReceipt: { ok: true, groups: REQUIRED_LITERAL_GROUPS },
    bindings: {
      qualificationSchemaVersion: qualified.schemaVersion,
      qualificationReceiptSha256: digest("8"),
      implementationCommit: qualified.source.commit,
      sourceTreeSha256: qualified.source.treeSha256,
      tarballSha256: qualified.tarballSha256,
      wasmSha256: qualified.installedWasmSha256,
      literalCorpusSha256: qualified.harness.literalCorpusSha256,
      packageManifestSha256: qualified.package.manifestSha256,
      completeHarnessTreeSha256: qualified.harness.completeTreeSha256,
    },
    memoryMethod: {
      schemaVersion: "co-b-native-safari-memory-method/v1",
      qualified: true,
      measurement: "browser/process tree",
      errorBound: "recorded",
      peakProtocol: "sampled through completion",
      limitations: "shared pages are not exclusive",
    },
  };
  safari.literalReceiptSha256 = sha256(Buffer.from(JSON.stringify(safari.literalReceipt)));
  assert.equal(assertSafariReceipt(safari, qualified).nativeSafari, true);
  safari.bindings.completeHarnessTreeSha256 = digest("f");
  assert.throws(() => assertSafariReceipt(safari, qualified), /bindings do not match/);

  const missingExecution = structuredClone(safari);
  missingExecution.bindings.completeHarnessTreeSha256 = qualified.harness.completeTreeSha256;
  delete missingExecution.runtimeExecutableSha256;
  assert.throws(
    () => assertSafariReceipt(missingExecution, qualified),
    /execution evidence or exact binding inventory is incomplete/,
  );

  const mismatchedSafariCommand = structuredClone(safari);
  mismatchedSafariCommand.bindings.completeHarnessTreeSha256 = qualified.harness.completeTreeSha256;
  mismatchedSafariCommand.command[0] = "/usr/bin/open";
  assert.throws(
    () => assertSafariReceipt(mismatchedSafariCommand, qualified),
    /command does not execute the bound Safari runtime/,
  );

  const unqualifiedMemory = structuredClone(safari);
  unqualifiedMemory.bindings.completeHarnessTreeSha256 = qualified.harness.completeTreeSha256;
  unqualifiedMemory.memoryMethod.qualified = false;
  assert.throws(
    () => assertSafariReceipt(unqualifiedMemory, qualified),
    /qualified browser\/process memory method/,
  );
});
