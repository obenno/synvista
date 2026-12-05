import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  readlink,
  realpath,
  writeFile,
} from "node:fs/promises";
import { delimiter, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  TYPESCRIPT_COMPARATOR_SCHEMA_VERSION,
  TYPESCRIPT_COMPARATOR_BUILD_TREE_IDS,
  TYPESCRIPT_COMPARATOR_RUNTIME_TREE_IDS,
  assertDevelopmentSourceManifest,
  assertTypeScriptComparatorReceipt,
  capturePackageTreeIdentity,
  comparatorRuntimeManifestSha256,
  createLockedComparatorConsumerManifests,
  executionTreeInventory,
  isGitCommit,
  sha256,
  writeTypeScriptComparatorReceipt,
} from "./freeze-contract.mjs";

const rustRoot = fileURLToPath(new URL("../", import.meta.url));
const root = resolve(rustRoot, "../core-ownership");
const repository = resolve(root, "../..");
const npmCache = process.env.CO_B_NPM_CACHE
  ? resolve(process.env.CO_B_NPM_CACHE)
  : process.env.npm_config_cache
    ? resolve(process.env.npm_config_cache)
    : join(repository, ".local/npm-cache");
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
const destination = resolve(process.argv[2] ?? join(rustRoot, ".local/typescript-comparator-01"));
const developmentSourceManifestPath = process.env.CO_B_DEVELOPMENT_SOURCE_MANIFEST
  ? resolve(process.env.CO_B_DEVELOPMENT_SOURCE_MANIFEST)
  : null;
await mkdir(destination);
const resolveExecutable = async (command) => {
  for (const candidate of isAbsolute(command)
    ? [command]
    : (process.env.PATH ?? "").split(delimiter).map((directory) => join(directory, command))) {
    try {
      await readFile(candidate);
      return await realpath(candidate);
    } catch {
      // Keep searching PATH.
    }
  }
  return null;
};

const run = (id, command, args, cwd = root) => {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 300_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    id,
    command: [command, ...args],
    cwd,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error?.message ?? null,
  };
};
const requireCondition = (condition, message) => {
  if (!condition) throw new Error(message);
};
const createIndependentConsumer = async (tarball, metadata) => {
  const packageJson = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const sourceLock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
  const tarballName = metadata.filename;
  const localTarball = join(destination, tarballName);
  if (resolve(tarball) !== resolve(localTarball)) await copyFile(tarball, localTarball);
  const tarballBytes = await readFile(localTarball);
  const tarballIntegrity = `sha512-${createHash("sha512").update(tarballBytes).digest("base64")}`;
  const tarballSpec = `file:./${tarballName}`;
  const { packageJson: consumerPackage, packageLock: consumerLock } =
    createLockedComparatorConsumerManifests({
      sourcePackage: packageJson,
      sourceLock,
      tarballSpec,
      tarballIntegrity,
    });
  await writeFile(
    join(destination, "package.json"),
    `${JSON.stringify(consumerPackage, null, 2)}\n`,
    {
      flag: "wx",
    },
  );
  await writeFile(
    join(destination, "package-lock.json"),
    `${JSON.stringify(consumerLock, null, 2)}\n`,
    { flag: "wx" },
  );
  return {
    packageJsonSha256: sha256(await readFile(join(destination, "package.json"))),
    packageLockSha256: sha256(await readFile(join(destination, "package-lock.json"))),
  };
};
const resolveTypeScriptNativeRoot = async () => {
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `import(${JSON.stringify(new URL("../../core-ownership/node_modules/typescript/lib/getExePath.js", import.meta.url).href)}).then((module)=>console.log(module.default()))`,
    ],
    { cwd: root, encoding: "utf8", timeout: 30_000 },
  );
  requireCondition(
    result.status === 0 && result.stdout.trim(),
    result.stderr || "Could not identify the effective TypeScript compiler.",
  );
  return resolve(await realpath(result.stdout.trim()), "../..");
};
const sourcePackageRoot = async (name) => await realpath(join(root, "node_modules", name));
const captureComparatorExecutionTrees = async (installedRoot = null) => {
  const buildTrees = [
    await capturePackageTreeIdentity(
      "npm-cli",
      resolve(npmExecutable, "../.."),
      "effective npm package tree",
    ),
    await capturePackageTreeIdentity(
      "typescript",
      await sourcePackageRoot("typescript"),
      "selected comparator TypeScript package",
    ),
    await capturePackageTreeIdentity(
      "typescript-native",
      await resolveTypeScriptNativeRoot(),
      "effective native TypeScript compiler",
    ),
    await capturePackageTreeIdentity(
      "prettier",
      await sourcePackageRoot("prettier"),
      "schema generator formatter",
    ),
    await capturePackageTreeIdentity("zod", await sourcePackageRoot("zod"), "schema authority"),
    await capturePackageTreeIdentity(
      "acorn",
      await sourcePackageRoot("acorn"),
      "async corpus parser",
    ),
    await capturePackageTreeIdentity(
      "astring",
      await sourcePackageRoot("astring"),
      "async corpus emitter",
    ),
    await capturePackageTreeIdentity(
      "noble-hashes-source",
      await sourcePackageRoot("@noble/hashes"),
      "selected comparator runtime hash dependency used by the source build",
    ),
  ];
  requireCondition(
    JSON.stringify(buildTrees.map(({ id }) => id)) ===
      JSON.stringify(TYPESCRIPT_COMPARATOR_BUILD_TREE_IDS),
    "TypeScript comparator build execution-tree inventory changed unexpectedly.",
  );
  const executionTrees = {
    build: executionTreeInventory(
      buildTrees,
      "Effective npm, TypeScript, Prettier, Zod, Acorn, Astring and @noble/hashes package bytes used by the comparator build.",
    ),
    runtime: installedRoot
      ? executionTreeInventory(
          [
            await capturePackageTreeIdentity(
              "noble-hashes-installed",
              join(destination, "node_modules/@noble/hashes"),
              "independently installed selected comparator runtime dependency",
            ),
          ],
          "Runtime dependency bytes loaded by the independently installed comparator package.",
        )
      : null,
  };
  if (executionTrees.runtime)
    requireCondition(
      JSON.stringify(executionTrees.runtime.trees.map(({ id }) => id)) ===
        JSON.stringify(TYPESCRIPT_COMPARATOR_RUNTIME_TREE_IDS),
      "TypeScript comparator runtime execution-tree inventory changed unexpectedly.",
    );
  return executionTrees;
};
const git = (...args) =>
  run(`git-${args[0]}`, "git", ["--no-replace-objects", ...args], repository);
const status = git("status", "--porcelain=v1");
const dirtyPaths = normalizedDirtyPaths(status.stdout);
const unapprovedDirtyPaths = dirtyPaths.filter((path) => !allowedDirtyPaths.has(path));
requireCondition(
  status.exitCode === 0 && unapprovedDirtyPaths.length === 0,
  "Clean committed source is required.",
);
const commit = git("rev-parse", "HEAD");
requireCondition(
  commit.exitCode === 0 && isGitCommit(commit.stdout.trim()),
  "Could not identify HEAD.",
);
const nodeVersion = run("node-version", process.execPath, ["--version"], repository);
const npmVersion = run("npm-version", "npm", ["--version"], repository);
const typescriptExecutable = join(root, "node_modules/typescript/bin/tsc");
const typescriptVersion = run(
  "typescript-version",
  process.execPath,
  [typescriptExecutable, "--version"],
  repository,
);
requireCondition(
  nodeVersion.exitCode === 0 && npmVersion.exitCode === 0 && typescriptVersion.exitCode === 0,
  "Selected TypeScript comparator toolchain identity failed.",
);
const npmExecutable = await resolveExecutable("npm");
requireCondition(npmExecutable, "Selected TypeScript comparator could not locate npm.");
const nodeExecutable = await realpath(process.execPath);
const typescriptExecutablePath = await realpath(typescriptExecutable);
const executableIdentities = {
  node: {
    path: nodeExecutable,
    sha256: sha256(await readFile(nodeExecutable)),
  },
  npm: {
    path: npmExecutable,
    sha256: sha256(await readFile(npmExecutable)),
  },
  typescript: {
    path: typescriptExecutablePath,
    sha256: sha256(await readFile(typescriptExecutablePath)),
  },
};
const preBuildExecutionTrees = await captureComparatorExecutionTrees();
const build = run("fresh-build", "npm", ["run", "build"]);
requireCondition(build.exitCode === 0, "Selected TypeScript comparator build failed.");

const pack = run("pack", "npm", ["pack", "--json", "--pack-destination", destination]);
requireCondition(pack.exitCode === 0, "Selected TypeScript comparator pack failed.");
const metadata = JSON.parse(pack.stdout)[0];
const tarball = join(destination, metadata.filename);
const independentConsumer = await createIndependentConsumer(tarball, metadata);
const install = run(
  "independent-install",
  "npm",
  ["ci", "--offline", "--cache", npmCache, "--ignore-scripts", "--no-audit", "--omit=dev"],
  destination,
);
requireCondition(install.exitCode === 0, "Selected TypeScript comparator install failed.");

const installedRoot = join(destination, "node_modules/@synvista-experiment/core-ownership");
const installedPackage = JSON.parse(await readFile(join(installedRoot, "package.json"), "utf8"));
requireCondition(
  installedPackage.name === metadata.name && installedPackage.version === metadata.version,
  "Installed selected TypeScript package identity does not match the packed artifact.",
);
const installedPackageRun = run(
  "node-installed-package",
  process.execPath,
  [
    "--input-type=module",
    "--eval",
    'import("@synvista-experiment/core-ownership").then((module)=>{if(typeof module.prepareDataset!=="function"||typeof module.selectRegions!=="function")throw new Error("missing public core exports")})',
  ],
  destination,
);
requireCondition(
  installedPackageRun.exitCode === 0,
  "Installed selected TypeScript package did not execute under the frozen Node runtime.",
);
const executionTrees = await captureComparatorExecutionTrees(installedRoot);
requireCondition(
  JSON.stringify(executionTrees.build) === JSON.stringify(preBuildExecutionTrees.build),
  "Selected TypeScript build dependencies changed during build/install.",
);
const hashes = {};
hashes["consumer/package.json"] = independentConsumer.packageJsonSha256;
hashes["consumer/package-lock.json"] = independentConsumer.packageLockSha256;
async function hashTree(directory, prefix) {
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
    left.name.localeCompare(right.name),
  )) {
    const path = join(directory, entry.name);
    const key = `${prefix}/${entry.name}`;
    const stat = await lstat(path);
    if (stat.isSymbolicLink())
      hashes[key] = sha256(Buffer.from(`symlink\0${await readlink(path)}`));
    else if (stat.isDirectory()) await hashTree(path, key);
    else if (stat.isFile()) hashes[key] = sha256(await readFile(path));
    else throw new Error(`Unsupported installed package entry ${key}`);
  }
}
hashes["installed/package.json"] = sha256(await readFile(join(installedRoot, "package.json")));
await hashTree(join(installedRoot, "dist"), "installed-dist");
for (const directory of ["src", "schemas", "consumers"]) {
  const path = join(installedRoot, directory);
  try {
    await hashTree(path, `installed-${directory}`);
  } catch {
    // A directory omitted by the package manifest is caught by required identities below.
  }
}
for (const { path } of metadata.files)
  hashes[`package/${path}`] = sha256(await readFile(join(installedRoot, path)));

const sourceInventoryResult = run(
  "source-inventory",
  "git",
  ["--no-replace-objects", "ls-files", "experiments/core-ownership"],
  repository,
);
requireCondition(
  sourceInventoryResult.exitCode === 0,
  "Selected TypeScript source inventory failed.",
);
const sourceInventory = sourceInventoryResult.stdout
  .split("\n")
  .filter(Boolean)
  .map((path) => relative("experiments/core-ownership", path))
  .sort();
const committedSourceHashes = {};
for (const file of sourceInventory) {
  hashes[`source/${file}`] = sha256(await readFile(join(root, file)));
  const committed = spawnSync(
    "git",
    ["--no-replace-objects", "show", `${commit.stdout.trim()}:experiments/core-ownership/${file}`],
    { cwd: repository, encoding: null, timeout: 30_000, maxBuffer: 64 * 1024 * 1024 },
  );
  requireCondition(
    committed.status === 0,
    `Selected TypeScript source ${file} is absent from the frozen commit.`,
  );
  committedSourceHashes[`source/${file}`] = sha256(committed.stdout);
}
for (const required of [
  "package.json",
  "package-lock.json",
  "schemas/authority.json",
  "src/core.ts",
  "src/layout.ts",
  "consumers/generate.mjs",
  "consumers/benchmark-input.mjs",
  "consumers/session-contract.mjs",
  "consumers/sessions.mjs",
  "consumers/literals.mjs",
  "consumers/replay.mjs",
  "test/fixtures.mjs",
  "test/oracle.mjs",
  "CONTRACT.md",
  "STORES.md",
])
  requireCondition(
    sourceInventory.includes(required),
    `Selected TypeScript source inventory is missing ${required}.`,
  );

const dependencyTree = run(
  "dependency-tree",
  "npm",
  ["ls", "--package-lock-only", "--all", "--json"],
  root,
);
requireCondition(dependencyTree.exitCode === 0, "Selected TypeScript dependency tree failed.");
const packageLockSha256 = sha256(await readFile(join(root, "package-lock.json")));
const executableEntries = Object.entries(hashes).filter(
  ([path]) => path === "installed/package.json" || path.startsWith("installed-dist/"),
);
const installedEntries = Object.entries(hashes).filter(([path]) => path.startsWith("installed-"));
const harnessEntries = Object.entries(hashes).filter(
  ([path]) => path.startsWith("source/consumers/") || path.startsWith("source/test/"),
);
const sourceEntries = Object.entries(hashes).filter(([path]) => path.startsWith("source/"));
if (dirtyPaths.length > 0) {
  requireCondition(
    developmentSourceManifestPath,
    "Dirty comparator qualification requires CO_B_DEVELOPMENT_SOURCE_MANIFEST.",
  );
  const developmentSourceManifest = JSON.parse(
    await readFile(developmentSourceManifestPath, "utf8"),
  );
  const developmentSourceHashes = Object.fromEntries(
    Object.entries(developmentSourceManifest.sourceHashes ?? {}).filter(([path]) =>
      path.startsWith("experiments/core-ownership/"),
    ),
  );
  const comparatorSourceHashes = Object.fromEntries(
    sourceEntries.map(([path, value]) => [
      `experiments/core-ownership/${path.slice("source/".length)}`,
      value,
    ]),
  );
  assertDevelopmentSourceManifest(
    developmentSourceManifest,
    commit.stdout.trim(),
    developmentSourceManifest.sourceHashes,
  );
  requireCondition(
    Object.entries(comparatorSourceHashes).every(
      ([path, value]) => developmentSourceHashes[path] === value,
    ),
    "Dirty comparator source does not match the frozen development manifest.",
  );
  requireCondition(
    JSON.stringify(dirtyPaths) === JSON.stringify(developmentSourceManifest.allowedDirtyPaths),
    "Dirty comparator path inventory changed after freezing.",
  );
}
const hashManifest = (entries) =>
  sha256(
    Buffer.from(
      entries
        .slice()
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([path, digest]) => `${path}\0${digest}\n`)
        .join(""),
    ),
  );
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
const packageManifest = metadata.files
  .map(({ path, size, mode }) => ({ path, size, mode }))
  .sort((left, right) => left.path.localeCompare(right.path));
for (const path of [
  "dist/index.js",
  "dist/index.d.ts",
  "dist/core.js",
  "dist/core.d.ts",
  "dist/layout.js",
  "dist/layout.d.ts",
  "src/core.ts",
  "src/layout.ts",
  "schemas/authority.json",
  "consumers/benchmark-input.mjs",
  "package.json",
])
  requireCondition(
    packageManifest.some((entry) => entry.path === path),
    `Selected TypeScript package inventory is missing ${path}.`,
  );
requireCondition(executableEntries.length > 0, "Selected TypeScript executable tree is empty.");
requireCondition(harnessEntries.length > 0, "Selected TypeScript harness tree is empty.");
const receipt = {
  schemaVersion: TYPESCRIPT_COMPARATOR_SCHEMA_VERSION,
  status: dirtyPaths.length === 0 ? "pass" : "development-pass",
  frozenAt: new Date().toISOString(),
  sourceCommit: commit.stdout.trim(),
  cleanCommittedTree: dirtyPaths.length === 0,
  approvedDirtyPaths: dirtyPaths,
  toolchain: {
    node: {
      command: nodeVersion.command,
      version: `${nodeVersion.stdout}${nodeVersion.stderr}`.trim(),
      executablePath: nodeExecutable,
      executableSha256: executableIdentities.node.sha256,
    },
    npm: {
      command: npmVersion.command,
      version: `${npmVersion.stdout}${npmVersion.stderr}`.trim(),
      executablePath: npmExecutable,
      executableSha256: executableIdentities.npm.sha256,
    },
    typescript: {
      command: typescriptVersion.command,
      version: `${typescriptVersion.stdout}${typescriptVersion.stderr}`.trim(),
      executablePath: typescriptExecutablePath,
      executableSha256: executableIdentities.typescript.sha256,
    },
  },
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
  tarball,
  tarballSha256: sha256(await readFile(tarball)),
  packageManifest,
  packageManifestSha256: sha256(Buffer.from(JSON.stringify(packageManifest))),
  packageLockSha256,
  independentConsumer,
  dependencyTreeSha256: sha256(Buffer.from(dependencyTree.stdout)),
  executableTreeSha256: hashManifest(executableEntries),
  installedPackageJsonSha256: hashes["installed/package.json"],
  installedPackageTreeSha256: hashManifest(installedEntries),
  harnessTreeSha256: hashManifest(harnessEntries),
  sourceTreeSha256: hashManifest(sourceEntries),
  sourceCommitTreeSha256: hashManifest(Object.entries(committedSourceHashes)),
  sourceInventory: sourceEntries.map(([path]) => path).sort(),
  executionTrees,
  hashes,
  artifacts: Object.entries(hashes).map(([path, digest]) => ({ path, sha256: digest })),
  generator: {
    path: "experiments/core-ownership/consumers/generate.mjs",
    sha256: hashes["source/consumers/generate.mjs"],
  },
  receipts: [
    status,
    commit,
    nodeVersion,
    npmVersion,
    typescriptVersion,
    build,
    pack,
    install,
    installedPackageRun,
    sourceInventoryResult,
    dependencyTree,
  ],
  sameCampaignRequired: true,
  stage1TimingsReusable: false,
  scope: "Built and packed selected TypeScript comparator identity only; no Stage 2 outcome.",
};
if (dirtyPaths.length > 0)
  receipt.developmentSourceManifest = {
    path: developmentSourceManifestPath,
    sha256: sha256(await readFile(developmentSourceManifestPath)),
  };
receipt.runtimeIdentities = [
  {
    id: "node",
    command: process.execPath,
    launcherPath: nodeExecutable,
    launcherSha256: receipt.toolchain.node.executableSha256,
    effectiveExecutablePath: nodeExecutable,
    effectiveExecutableSha256: receipt.toolchain.node.executableSha256,
    version: receipt.toolchain.node.version,
    versionStderr: nodeVersion.stderr.trim() || null,
    observedUserAgent: null,
  },
];
receipt.runtimeManifestSha256 = comparatorRuntimeManifestSha256(receipt.runtimeIdentities);
receipt.receiptManifestSha256 = hashManifest(
  receipt.receipts.map((lane) => [lane.id, laneReceiptDigest(lane)]),
);
if (receipt.cleanCommittedTree) assertTypeScriptComparatorReceipt(receipt);
const assertComparatorUnchanged = async () => {
  const finalCommit = spawnSync("git", ["--no-replace-objects", "rev-parse", "HEAD"], {
    cwd: repository,
    encoding: "utf8",
  });
  const finalStatus = spawnSync("git", ["--no-replace-objects", "status", "--porcelain=v1"], {
    cwd: repository,
    encoding: "utf8",
  });
  const finalExecutableIdentities = {
    node: {
      path: await realpath(process.execPath),
      sha256: sha256(await readFile(await realpath(process.execPath))),
    },
    npm: {
      path: await resolveExecutable("npm"),
    },
    typescript: {
      path: await realpath(typescriptExecutable),
    },
  };
  requireCondition(
    finalExecutableIdentities.npm.path && finalExecutableIdentities.typescript.path,
    "Selected TypeScript comparator toolchain disappeared during freeze.",
  );
  finalExecutableIdentities.npm.sha256 = sha256(await readFile(finalExecutableIdentities.npm.path));
  finalExecutableIdentities.typescript.sha256 = sha256(
    await readFile(finalExecutableIdentities.typescript.path),
  );
  const finalSourceEntries = await Promise.all(
    sourceInventory.map(async (file) => [
      `source/${file}`,
      sha256(await readFile(join(root, file))),
    ]),
  );
  const finalSourceInventoryResult = spawnSync(
    "git",
    ["--no-replace-objects", "ls-files", "experiments/core-ownership"],
    { cwd: repository, encoding: "utf8", timeout: 30_000 },
  );
  const finalSourceInventory = (finalSourceInventoryResult.stdout ?? "")
    .split("\n")
    .filter(Boolean)
    .map((path) => relative("experiments/core-ownership", path))
    .sort();
  const finalInstalledEntries = [];
  const finalHashes = {};
  const collectTree = async (directory, prefix) => {
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
      left.name.localeCompare(right.name),
    )) {
      const path = join(directory, entry.name);
      const key = `${prefix}/${entry.name}`;
      const stat = await lstat(path);
      if (stat.isSymbolicLink())
        finalHashes[key] = sha256(Buffer.from(`symlink\0${await readlink(path)}`));
      else if (stat.isDirectory()) await collectTree(path, key);
      else if (stat.isFile()) finalHashes[key] = sha256(await readFile(path));
      else throw new Error(`Unsupported installed package entry ${key}`);
    }
  };
  finalHashes["installed/package.json"] = sha256(
    await readFile(join(installedRoot, "package.json")),
  );
  await collectTree(join(installedRoot, "dist"), "installed-dist");
  for (const directory of ["src", "schemas", "consumers"]) {
    try {
      await collectTree(join(installedRoot, directory), `installed-${directory}`);
    } catch {
      // The initial exact hash inventory below determines whether omission is admissible.
    }
  }
  for (const { path } of metadata.files)
    finalHashes[`package/${path}`] = sha256(await readFile(join(installedRoot, path)));
  finalInstalledEntries.push(...Object.entries(finalHashes));
  const finalPackageManifest = metadata.files
    .map(({ path, size, mode }) => ({ path, size, mode }))
    .sort((left, right) => left.path.localeCompare(right.path));
  const finalDevelopmentSourceManifestSha256 =
    dirtyPaths.length > 0 ? sha256(await readFile(developmentSourceManifestPath)) : null;
  const finalIndependentConsumer = {
    packageJsonSha256: sha256(await readFile(join(destination, "package.json"))),
    packageLockSha256: sha256(await readFile(join(destination, "package-lock.json"))),
  };
  const finalExecutionTrees = await captureComparatorExecutionTrees(installedRoot);
  requireCondition(
    finalCommit.status === 0 &&
      finalCommit.stdout.trim() === receipt.sourceCommit &&
      finalStatus.status === 0 &&
      JSON.stringify(normalizedDirtyPaths(finalStatus.stdout)) === JSON.stringify(dirtyPaths) &&
      finalSourceInventoryResult.status === 0 &&
      JSON.stringify(finalSourceInventory) === JSON.stringify(sourceInventory) &&
      JSON.stringify(finalExecutableIdentities) === JSON.stringify(executableIdentities) &&
      JSON.stringify(finalPackageManifest) === JSON.stringify(packageManifest) &&
      JSON.stringify(finalIndependentConsumer) === JSON.stringify(independentConsumer) &&
      JSON.stringify(finalExecutionTrees) === JSON.stringify(executionTrees) &&
      (dirtyPaths.length === 0 ||
        finalDevelopmentSourceManifestSha256 === receipt.developmentSourceManifest.sha256) &&
      JSON.stringify(Object.fromEntries(finalSourceEntries)) ===
        JSON.stringify(Object.fromEntries(sourceEntries)) &&
      JSON.stringify(Object.fromEntries(finalInstalledEntries)) ===
        JSON.stringify(
          Object.fromEntries(
            Object.entries(hashes).filter(
              ([path]) =>
                path === "installed/package.json" ||
                path.startsWith("installed-") ||
                path.startsWith("package/"),
            ),
          ),
        ) &&
      sha256(await readFile(tarball)) === receipt.tarballSha256,
    "Selected TypeScript comparator source or artifacts changed during freeze.",
  );
};
await writeTypeScriptComparatorReceipt(
  join(destination, "typescript-comparator.json"),
  receipt,
  assertComparatorUnchanged,
);
console.log(
  JSON.stringify({
    receipt: join(destination, "typescript-comparator.json"),
    sourceCommit: receipt.sourceCommit,
    tarballSha256: receipt.tarballSha256,
    executableTreeSha256: receipt.executableTreeSha256,
  }),
);
