import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { lstat, mkdtemp, readFile, readdir, readlink, realpath, rm } from "node:fs/promises";
import { platform, tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CARGO_BUILD_ENVIRONMENT_KEYS,
  CARGO_CONFIG_RELATIVE_PATHS,
  RUST_BUILD_EXECUTION_TREE_IDS,
  assertRustBuildProvenance,
  cargoBuildEnvironmentManifestSha256,
  cargoExecutionTreeId,
  captureCargoPackageTreeIdentity,
  capturePackageTreeIdentity,
  captureTreeIdentity,
  executionTreeInventory,
  hashManifest,
  nativeLinkManifestSha256,
  nativeLinkTraceToolManifestSha256,
  RUST_BUILD_PROVENANCE_SCHEMA_VERSION,
  rustBuildProvenanceManifestSha256,
  sha256,
} from "./freeze-contract.mjs";

const defaultRoot = fileURLToPath(new URL("../", import.meta.url));
const BUILD_TARGETS = Object.freeze([
  Object.freeze({
    id: "wasm32-release-library",
    command: Object.freeze([
      "cargo",
      "build",
      "--offline",
      "--locked",
      "--release",
      "--target",
      "wasm32-unknown-unknown",
      "--lib",
      "--message-format=json-render-diagnostics",
    ]),
  }),
  Object.freeze({
    id: "native-release-runner",
    command: Object.freeze([
      "cargo",
      "build",
      "--offline",
      "--locked",
      "--release",
      "--bin",
      "native-core-check",
      "--message-format=json-render-diagnostics",
    ]),
  }),
]);
const NATIVE_LINK_TRACE_ARGUMENT = "-Wl,-t";
const LINUX_LINK_TRACE_TOOL = "strace";
const STRACE_FILE_PATTERN = /"(\/[^"\\]*(?:\\.[^"\\]*)*)"/g;

const hashFile = async (path) => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
};

const resolveExecutable = async (command) => {
  for (const candidate of isAbsolute(command)
    ? [command]
    : (process.env.PATH ?? "").split(delimiter).map((directory) => join(directory, command))) {
    try {
      return await realpath(candidate);
    } catch {
      // Try the next PATH entry.
    }
  }
  throw new Error(`Could not resolve executable ${command}`);
};

const run = (command, args, root, { timeout = 120_000, maxBuffer = 64 * 1024 * 1024 } = {}) => {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    timeout,
    maxBuffer,
  });
  if (result.status !== 0)
    throw new Error(
      `${command} ${args.join(" ")} failed: ${result.stderr || result.error?.message || result.status}`,
    );
  return result.stdout;
};

const shellWords = (line) =>
  line
    .match(/(?:[^\s"]+|"[^"]*")+/g)
    ?.map((word) => (word.startsWith('"') && word.endsWith('"') ? word.slice(1, -1) : word)) ?? [];

const cargoMetadata = (root) =>
  JSON.parse(run("cargo", ["metadata", "--offline", "--locked", "--format-version", "1"], root));

const cargoPackagesFromMetadata = async (root, metadata) => {
  const checksums = new Map();
  let current = null;
  for (const line of (await readFile(join(root, "Cargo.lock"), "utf8")).split("\n")) {
    if (line === "[[package]]") {
      if (current)
        checksums.set(
          `${current.name}\0${current.version}\0${current.source ?? ""}`,
          current.checksum ?? null,
        );
      current = {};
      continue;
    }
    const match = /^(name|version|source|checksum) = "(.*)"$/.exec(line);
    if (current && match) current[match[1]] = match[2];
  }
  if (current)
    checksums.set(
      `${current.name}\0${current.version}\0${current.source ?? ""}`,
      current.checksum ?? null,
    );
  return metadata.packages
    .map((pkg) => ({
      packageId: pkg.id,
      name: pkg.name,
      version: pkg.version,
      source: pkg.source ?? null,
      checksum: checksums.get(`${pkg.name}\0${pkg.version}\0${pkg.source ?? ""}`) ?? null,
      manifestPath: pkg.manifest_path,
      executionTreeId:
        pkg.source === null
          ? null
          : cargoExecutionTreeId({ name: pkg.name, version: pkg.version, source: pkg.source }),
    }))
    .sort((left, right) => left.packageId.localeCompare(right.packageId));
};

const captureExecutionTrees = async (root, cargoPackages) => {
  const npmExecutable = await resolveExecutable("npm");
  const npmRoot = resolve(npmExecutable, "../..");
  const rustSysroot = await realpath(run("rustc", ["--print", "sysroot"], root).trim());
  const typescriptRoot = await realpath(join(root, "node_modules/typescript"));
  const typescriptNativeExecutable = run(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `import(${JSON.stringify(new URL("../node_modules/typescript/lib/getExePath.js", import.meta.url).href)}).then((module)=>console.log(module.default()))`,
    ],
    root,
  ).trim();
  const trees = [
    await capturePackageTreeIdentity("npm-cli", npmRoot, "effective npm package tree"),
    await captureTreeIdentity("rust-toolchain", rustSysroot, {
      source:
        "complete effective rustup toolchain, including bundled linkers and native/wasm target sysroots",
    }),
    await capturePackageTreeIdentity(
      "typescript",
      typescriptRoot,
      "Rust/Wasm TypeScript bridge compiler",
    ),
    await capturePackageTreeIdentity(
      "typescript-native",
      resolve(await realpath(typescriptNativeExecutable), "../.."),
      "effective native TypeScript compiler",
    ),
  ];
  for (const pkg of cargoPackages) {
    if (pkg.source === null) continue;
    trees.push(
      await captureCargoPackageTreeIdentity(pkg.executionTreeId, dirname(pkg.manifestPath), pkg),
    );
  }
  const inventory = executionTreeInventory(
    trees,
    "Effective npm CLI, complete rustup toolchain, TypeScript compiler packages, and every resolved registry crate source tree used by the Rust/Wasm build.",
  );
  if (
    JSON.stringify(
      inventory.trees.slice(0, RUST_BUILD_EXECUTION_TREE_IDS.length).map(({ id }) => id),
    ) !== JSON.stringify(RUST_BUILD_EXECUTION_TREE_IDS)
  )
    throw new Error("Rust build execution-tree prefix changed unexpectedly");
  return inventory;
};

const captureCargoBuildEnvironment = async (root) => {
  const configCandidates = [];
  for (let directory = root; ;) {
    for (const relativePath of CARGO_CONFIG_RELATIVE_PATHS)
      configCandidates.push(join(directory, relativePath));
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  const cargoHome = process.env.CARGO_HOME
    ? resolve(process.env.CARGO_HOME)
    : join(process.env.HOME ?? "", ".cargo");
  for (const relativePath of ["config", "config.toml"])
    configCandidates.push(join(cargoHome, relativePath));
  const configFiles = [];
  for (const path of [...new Set(configCandidates)]) {
    try {
      const stat = await lstat(path);
      const rootSymlinkTarget = stat.isSymbolicLink() ? await readlink(path) : null;
      const realPath = await realpath(path);
      configFiles.push({
        path,
        realPath,
        rootSymlinkTarget,
        sha256: await hashFile(realPath),
      });
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      configFiles.push({ path, realPath: null, rootSymlinkTarget: null, sha256: null });
    }
  }
  const identity = {
    environment: CARGO_BUILD_ENVIRONMENT_KEYS.map((name) => ({
      name,
      value: process.env[name] ?? null,
    })),
    configFiles,
  };
  identity.manifestSha256 = cargoBuildEnvironmentManifestSha256(identity);
  return identity;
};

const normalizeCargoPath = (root, path) => {
  const relativePath = relative(root, path);
  if (relativePath === "" || relativePath.startsWith("..") || isAbsolute(relativePath))
    throw new Error(`Cargo emitted an output outside the experiment root: ${path}`);
  return relativePath.split("\\").join("/");
};

const parseCargoMessages = (root, target, stdout) => {
  const artifacts = [];
  const buildScripts = [];
  let buildFinished = null;
  for (const line of stdout.split("\n").filter(Boolean)) {
    const message = JSON.parse(line);
    if (message.reason === "compiler-artifact") {
      artifacts.push({
        packageId: message.package_id,
        manifestPath: message.manifest_path,
        target: {
          name: message.target.name,
          kind: message.target.kind,
          crateTypes: message.target.crate_types,
        },
        profile: message.profile,
        features: message.features,
        filenames: message.filenames.map((path) => normalizeCargoPath(root, path)).sort(),
        executable: message.executable ? normalizeCargoPath(root, message.executable) : null,
      });
    } else if (message.reason === "build-script-executed") {
      buildScripts.push({
        packageId: message.package_id,
        linkedLibs: message.linked_libs,
        linkedPaths: message.linked_paths,
        cfgs: message.cfgs,
        env: message.env,
        outDir: normalizeCargoPath(root, message.out_dir),
      });
    } else if (message.reason === "build-finished") {
      buildFinished = { success: message.success };
    }
  }
  if (buildFinished?.success !== true)
    throw new Error(`Cargo did not report a successful ${target.id} build`);
  return {
    id: target.id,
    command: target.command,
    artifacts: artifacts.sort((left, right) =>
      `${left.packageId}\0${left.target.name}\0${left.target.kind.join(",")}\0${left.target.crateTypes.join(",")}`.localeCompare(
        `${right.packageId}\0${right.target.name}\0${right.target.kind.join(",")}\0${right.target.crateTypes.join(",")}`,
      ),
    ),
    buildScripts: buildScripts.sort((left, right) => left.packageId.localeCompare(right.packageId)),
  };
};

const fileIdentity = async (root, path) => {
  const stat = await lstat(join(root, path));
  if (stat.isSymbolicLink())
    return {
      path,
      kind: "symlink",
      bytes: null,
      sha256: null,
      target: await readlink(join(root, path)),
    };
  if (!stat.isFile()) throw new Error(`Expected a regular build-product file: ${path}`);
  return {
    path,
    kind: "file",
    bytes: stat.size,
    sha256: await hashFile(join(root, path)),
    target: null,
  };
};
const fileIdentityDigest = (identity) => sha256(Buffer.from(JSON.stringify(identity)));

const captureBuildScriptOutputs = async (root, builds) => {
  const records = [];
  for (const build of builds)
    for (const script of build.buildScripts) {
      const base = dirname(script.outDir);
      const files = [];
      for (const name of ["output", "stderr", "run/stdout", "run/stderr"])
        try {
          files.push(await fileIdentity(root, `${base}/${name}`));
        } catch (error) {
          if (error?.code !== "ENOENT") throw error;
        }
      const walkOut = async (directory) => {
        for (const entry of (await readdir(join(root, directory), { withFileTypes: true })).sort(
          (left, right) => left.name.localeCompare(right.name),
        )) {
          const path = `${directory}/${entry.name}`;
          if (entry.isDirectory()) await walkOut(path);
          else files.push(await fileIdentity(root, path));
        }
      };
      await walkOut(script.outDir);
      records.push({
        buildId: build.id,
        packageId: script.packageId,
        outDir: script.outDir,
        linkedLibs: script.linkedLibs,
        linkedPaths: script.linkedPaths,
        cfgs: script.cfgs,
        env: script.env,
        files,
        filesManifestSha256: hashManifest(
          files.map((entry) => [entry.path, fileIdentityDigest(entry)]),
        ),
      });
    }
  return records.sort((left, right) =>
    `${left.buildId}\0${left.packageId}`.localeCompare(`${right.buildId}\0${right.packageId}`),
  );
};

const captureDistOutputs = async (root) => {
  const paths = [];
  const walk = async (directory, prefix) => {
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
      left.name.localeCompare(right.name),
    )) {
      const absolute = join(directory, entry.name);
      const path = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) await walk(absolute, path);
      else paths.push(path);
    }
  };
  await walk(join(root, "dist"), "dist");
  return Promise.all(paths.map((path) => fileIdentity(root, path)));
};

const captureCompilerProducts = async (root, builds) => {
  const paths = new Set();
  for (const build of builds)
    for (const artifact of build.artifacts) {
      for (const path of artifact.filenames) paths.add(path);
      if (artifact.executable) paths.add(artifact.executable);
    }
  const products = await Promise.all([...paths].sort().map((path) => fileIdentity(root, path)));
  return {
    products,
    manifestSha256: hashManifest(
      products.map((identity) => [identity.path, fileIdentityDigest(identity)]),
    ),
  };
};

const linuxDynamicDependencies = (path, root) => {
  const output = run("ldd", [path], root);
  const dependencies = [];
  for (const line of output.split("\n")) {
    const match = /(?:=>\s+)?(\/[^\s]+)\s+\(0x[0-9a-f]+\)/i.exec(line);
    if (match) dependencies.push(match[1]);
  }
  return dependencies;
};

const darwinDynamicDependencies = (path, root) => {
  const output = run("otool", ["-L", path], root);
  return [
    ...output
      .split("\n")
      .slice(1)
      .map((line) => line.trim().match(/^(\S+)\s+\(/)?.[1])
      .filter((dependency) => typeof dependency === "string" && isAbsolute(dependency)),
    "/usr/lib/dyld",
  ].filter((dependency) => existsSync(dependency));
};

const dynamicDependencies = (path, root) => {
  if (platform() === "linux") return linuxDynamicDependencies(path, root);
  if (platform() === "darwin") return darwinDynamicDependencies(path, root);
  throw new Error(`Native runtime dependency provenance is not implemented on ${platform()}`);
};

const normalizeLinkArgument = (argument, targetDirectory) => {
  if (!argument.startsWith(targetDirectory)) return argument;
  const relativeArgument = argument.slice(targetDirectory.length);
  const normalized = relativeArgument.replace(
    /^(\/release\/(?:deps|build\/[^/]+\/[^/]+\/out))\/rustc[^/]+\/raw-dylibs$/,
    "$1/<rustc-temporary>/raw-dylibs",
  );
  return `<native-link-probe>${normalized}`;
};

const captureNativeLinkCommand = async (root, targetDirectory) => {
  const stdout = run(
    "cargo",
    [
      "rustc",
      "--offline",
      "--locked",
      "--release",
      "--bin",
      "native-core-check",
      "--target-dir",
      targetDirectory,
      "--",
      "-C",
      "save-temps",
      "--print",
      "link-args",
    ],
    root,
    { timeout: 300_000 },
  );
  const rawLinkCommand = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1);
  const command = shellWords(rawLinkCommand ?? "");
  const environment = {};
  while (command.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(command[0])) {
    const assignment = command.shift();
    const separator = assignment.indexOf("=");
    environment[assignment.slice(0, separator)] = assignment.slice(separator + 1);
  }
  if (command.length === 0 || !command.includes("-o"))
    throw new Error("Could not capture the effective native Rust link command");
  return { command, environment };
};

const setLinkOutput = (command, output) => {
  const outputIndex = command.indexOf("-o");
  if (outputIndex === -1 || typeof command[outputIndex + 1] !== "string")
    throw new Error("Native Rust link command is missing its output path");
  command[outputIndex + 1] = output;
};

const collectRegularFiles = async (paths) => {
  const files = [];
  for (const path of paths)
    try {
      const stat = await lstat(path);
      if (stat.isFile()) files.push(path);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  return files;
};

const traceLinuxNativeLink = async (root, targetDirectory, command, environment, traceToolPath) => {
  if (command[0] !== "cc" || !command.includes("-fuse-ld=lld"))
    throw new Error("Could not capture the effective Linux Rust link command");
  const tracedOutput = join(targetDirectory, "native-core-check-link-trace");
  const straceOutput = join(targetDirectory, "native-core-check-link.strace");
  const tracedCommand = [...command];
  const outputIndex = tracedCommand.indexOf("-o");
  tracedCommand.splice(outputIndex, 0, NATIVE_LINK_TRACE_ARGUMENT);
  setLinkOutput(tracedCommand, tracedOutput);
  const trace = spawnSync(
    traceToolPath,
    ["-f", "-e", "trace=file", "-o", straceOutput, ...tracedCommand],
    {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...environment },
      timeout: 300_000,
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (trace.status !== 0)
    throw new Error(
      `Native link trace failed: ${trace.stderr || trace.error?.message || trace.status}`,
    );
  const tracedInputs = trace.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => isAbsolute(line))
    .map((line) => line.replace(/\([^/()]*\)$/, ""));
  const openedPaths = [];
  const straceText = await readFile(straceOutput, "utf8");
  for (const match of straceText.matchAll(STRACE_FILE_PATTERN))
    openedPaths.push(JSON.parse(`"${match[1]}"`));
  const openedInputs = await collectRegularFiles(openedPaths);
  if (tracedInputs.length === 0)
    throw new Error("Native link trace did not report any resolved input files");
  return {
    tracedOutput,
    linkArguments: tracedCommand.filter((argument) => argument !== NATIVE_LINK_TRACE_ARGUMENT),
    tracedInputs: [...new Set([...tracedInputs, ...openedInputs])]
      .filter(
        (path) =>
          !path.startsWith(targetDirectory) &&
          !path.startsWith("/proc/") &&
          !path.startsWith("/sys/"),
      )
      .sort(),
    traceTool: {
      id: LINUX_LINK_TRACE_TOOL,
      command: LINUX_LINK_TRACE_TOOL,
      path: traceToolPath,
    },
  };
};

const traceDarwinNativeLink = async (root, targetDirectory, command, environment, linkerPath) => {
  const tracedCommand = [...command];
  const outputIndex = tracedCommand.indexOf("-o");
  const tracedOutput = tracedCommand[outputIndex + 1];
  tracedCommand.splice(outputIndex, 0, NATIVE_LINK_TRACE_ARGUMENT);
  const trace = spawnSync(tracedCommand[0], tracedCommand.slice(1), {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...environment },
    timeout: 300_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (trace.status !== 0)
    throw new Error(
      `Native link trace failed: ${trace.stderr || trace.error?.message || trace.status}`,
    );
  const tracedInputs = await collectRegularFiles(
    `${trace.stdout ?? ""}\n${trace.stderr ?? ""}`
      .split("\n")
      .map((line) => line.trim().replace(/\([^/()]*\)$/, ""))
      .filter((line) => isAbsolute(line) && !line.startsWith(targetDirectory)),
  );
  if (tracedInputs.length === 0)
    throw new Error("Apple ld -t did not report any resolved input files");
  return {
    tracedOutput,
    linkArguments: tracedCommand.filter((argument) => argument !== NATIVE_LINK_TRACE_ARGUMENT),
    tracedInputs: [...new Set(tracedInputs)].sort(),
    traceTool: {
      id: "apple-ld-t",
      command: `${command[0]} ${NATIVE_LINK_TRACE_ARGUMENT}`,
      path: linkerPath,
    },
  };
};

const captureNativeLinkTrace = async ({ root, target, linkerPath, traceToolPath = null }) => {
  const targetDirectory = await mkdtemp(join(tmpdir(), "co-b-native-link-"));
  try {
    const { command, environment } = await captureNativeLinkCommand(root, targetDirectory);
    const builtBinary = join(targetDirectory, "release/native-core-check");
    const cargoBuiltBinarySha256 = await hashFile(builtBinary);
    const trace = target.endsWith("-linux-gnu")
      ? await traceLinuxNativeLink(root, targetDirectory, command, environment, traceToolPath)
      : target.endsWith("-apple-darwin")
        ? await traceDarwinNativeLink(root, targetDirectory, command, environment, linkerPath)
        : (() => {
            throw new Error(`Native linker provenance is not implemented for ${target}`);
          })();
    if ((await hashFile(trace.tracedOutput)) !== cargoBuiltBinarySha256)
      throw new Error("Traced native link output does not match its Cargo build output");
    return {
      linkArguments: trace.linkArguments.map((argument) =>
        normalizeLinkArgument(argument, targetDirectory),
      ),
      tracedInputs: trace.tracedInputs,
      traceTool: trace.traceTool,
    };
  } finally {
    await rm(targetDirectory, { recursive: true, force: true });
  }
};

const captureNativeLinkInputs = async (root) => {
  const rustSysroot = await realpath(run("rustc", ["--print", "sysroot"], root).trim());
  const target = run("rustc", ["--print", "host-tuple"], root).trim();
  if (!target.endsWith("-linux-gnu") && !target.endsWith("-apple-darwin"))
    throw new Error(`Native linker provenance is not implemented for ${target}`);
  const requested = [];
  let linkerDriver;
  let linkerPath;
  let traceToolPath = null;
  if (target.endsWith("-linux-gnu")) {
    linkerDriver = await realpath(await resolveExecutable(process.env.CC ?? "cc"));
    const collect2 = await realpath(run(linkerDriver, ["-print-prog-name=collect2"], root).trim());
    linkerPath = await realpath(join(rustSysroot, `lib/rustlib/${target}/bin/gcc-ld/ld.lld`));
    traceToolPath = await realpath(await resolveExecutable(LINUX_LINK_TRACE_TOOL));
    requested.push(
      ["linker-driver", linkerDriver],
      ["compiler-collect2", collect2],
      ["rust-bundled-linker", linkerPath],
    );
  } else {
    const xcrun = await realpath(await resolveExecutable("xcrun"));
    linkerDriver = await realpath(await resolveExecutable(process.env.CC ?? "cc"));
    linkerPath = await realpath(run("xcrun", ["--find", "ld"], root).trim());
    const driverLinker = await realpath(run(linkerDriver, ["-print-prog-name=ld"], root).trim());
    if (driverLinker !== linkerPath)
      throw new Error("The macOS compiler driver and xcrun resolve different Apple linkers");
    requested.push(
      ["developer-tool-resolver", xcrun],
      ["linker-driver", linkerDriver],
      ["apple-linker", linkerPath],
    );
  }
  const {
    linkArguments,
    tracedInputs,
    traceTool: traceToolIdentity,
  } = await captureNativeLinkTrace({ root, target, linkerPath, traceToolPath });
  for (const [index, path] of tracedInputs.entries())
    requested.push([`link-input:${String(index).padStart(3, "0")}`, await realpath(path)]);
  const nativeBinary = await realpath(join(root, "target/release/native-core-check"));
  for (const executable of [
    ...requested
      .filter(([id]) =>
        [
          "developer-tool-resolver",
          "linker-driver",
          "compiler-collect2",
          "rust-bundled-linker",
          "apple-linker",
        ].includes(id),
      )
      .map(([, path]) => path),
    nativeBinary,
  ])
    for (const dependency of dynamicDependencies(executable, root))
      requested.push([`runtime:${dependency}`, await realpath(dependency)]);
  const unique = new Map();
  for (const [id, path] of requested) unique.set(`${id}\0${path}`, { id, path });
  const inputs = [];
  for (const { id, path } of [...unique.values()].sort((left, right) =>
    `${left.id}\0${left.path}`.localeCompare(`${right.id}\0${right.path}`),
  )) {
    const stat = await lstat(path);
    inputs.push({ id, path, bytes: stat.size, sha256: await hashFile(path) });
  }
  const traceToolRuntimeInputs = [];
  for (const path of [
    ...new Set(
      await Promise.all(
        dynamicDependencies(traceToolIdentity.path, root).map((dependency) => realpath(dependency)),
      ),
    ),
  ].sort()) {
    const stat = await lstat(path);
    traceToolRuntimeInputs.push({ path, bytes: stat.size, sha256: await hashFile(path) });
  }
  const traceToolStat = await lstat(traceToolIdentity.path);
  const traceTool = {
    ...traceToolIdentity,
    bytes: traceToolStat.size,
    sha256: await hashFile(traceToolIdentity.path),
    runtimeInputs: traceToolRuntimeInputs,
  };
  traceTool.manifestSha256 = nativeLinkTraceToolManifestSha256(traceTool);
  const nativeLink = {
    target,
    linkArguments,
    inputs,
    traceTool,
  };
  nativeLink.manifestSha256 = nativeLinkManifestSha256(nativeLink);
  return nativeLink;
};

export async function captureRustBuildProvenance({ root = defaultRoot, build = true } = {}) {
  const absoluteRoot = resolve(root);
  const metadata = cargoMetadata(absoluteRoot);
  const cargoPackages = await cargoPackagesFromMetadata(absoluteRoot, metadata);
  const executionTrees = await captureExecutionTrees(absoluteRoot, cargoPackages);
  const cargoBuildEnvironment = await captureCargoBuildEnvironment(absoluteRoot);
  const builds = build
    ? BUILD_TARGETS.map((target) =>
        parseCargoMessages(
          absoluteRoot,
          target,
          run(target.command[0], target.command.slice(1), absoluteRoot, { timeout: 300_000 }),
        ),
      )
    : [];
  if (build) {
    const cargoWasm = join(
      absoluteRoot,
      "target/wasm32-unknown-unknown/release/synvista_rust_wasm_core.wasm",
    );
    const distWasm = join(absoluteRoot, "dist/core.wasm");
    if ((await hashFile(cargoWasm)) !== (await hashFile(distWasm)))
      throw new Error("Cargo Wasm output does not match dist/core.wasm");
  }
  const compilerProducts = build ? await captureCompilerProducts(absoluteRoot, builds) : null;
  const buildScriptOutputs = build ? await captureBuildScriptOutputs(absoluteRoot, builds) : [];
  const distOutputs = build ? await captureDistOutputs(absoluteRoot) : [];
  const nativeLink = build ? await captureNativeLinkInputs(absoluteRoot) : null;
  const provenance = {
    schemaVersion: RUST_BUILD_PROVENANCE_SCHEMA_VERSION,
    root: absoluteRoot,
    cargoPackages,
    executionTrees,
    cargoBuildEnvironment,
    builds,
    buildScripts: {
      records: buildScriptOutputs,
      manifestSha256: hashManifest(
        buildScriptOutputs.map((record) => [
          `${record.buildId}:${record.packageId}`,
          sha256(Buffer.from(JSON.stringify(record))),
        ]),
      ),
    },
    compilerProducts,
    distOutputs,
    distManifestSha256: hashManifest(
      distOutputs.map((identity) => [identity.path, fileIdentityDigest(identity)]),
    ),
    nativeLink,
  };
  provenance.manifestSha256 = rustBuildProvenanceManifestSha256(provenance);
  assertRustBuildProvenance(provenance);
  return provenance;
}

export async function verifyRustBuildProvenance(expected, options = {}) {
  assertRustBuildProvenance(expected);
  const observed = await captureRustBuildProvenance(options);
  if (JSON.stringify(observed) !== JSON.stringify(expected))
    throw new Error("Rust build provenance changed after admission");
  return observed;
}
