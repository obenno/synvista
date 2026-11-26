import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { cp, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { arch, cpus, hostname, platform, release, totalmem } from "node:os";
import { basename, delimiter, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  QUALIFICATION_SCHEMA_VERSION,
  PACKAGE_ROOT,
  REQUIRED_HARNESS_FILES,
  REQUIRED_PACKAGE_FILES,
  REQUIRED_QUALIFICATION_LANES,
  REQUIRED_RUNTIME_IDS,
  REQUIRED_SOURCE_BUILD_FILES,
  SAFARI_RECEIPT_SCHEMA_VERSION,
  assertDevelopmentSourceManifest,
  assertQualificationReceipt,
  assertSafariReceipt,
  hashManifest,
  installedHashKey,
  packageManifestSha256,
  runtimeIdentityManifestSha256,
  sha256,
  writeHostQualificationReceipt,
  writeJsonWithFinalIntegrity,
} from "./qualification-contract.mjs";
import { captureRustBuildProvenance, verifyRustBuildProvenance } from "./rust-build-provenance.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const repository = resolve(root, "../..");
const destination = resolve(process.argv[2] ?? join(root, ".local/qualification-01"));
const tsc = join(repository, "node_modules/typescript/bin/tsc");
const npmCache = process.env.npm_config_cache ?? join(repository, ".local/npm-cache");
const chromeCommand = process.env.CO_CHROME ?? "google-chrome";
const firefoxCommand = process.env.CO_FIREFOX ?? "firefox";
const defaultChromeExecutable =
  platform() === "linux"
    ? "/opt/google/chrome/chrome"
    : platform() === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : null;
const defaultFirefoxExecutable =
  platform() === "linux"
    ? "/snap/firefox/current/usr/lib/firefox/firefox-bin"
    : platform() === "darwin"
      ? "/Applications/Firefox.app/Contents/MacOS/firefox"
      : null;
const allowedDirtyPaths = new Set(
  (process.env.CO_B_ALLOW_DIRTY_PATHS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);
const developmentSourceManifestPath = process.env.CO_B_DEVELOPMENT_SOURCE_MANIFEST
  ? resolve(process.env.CO_B_DEVELOPMENT_SOURCE_MANIFEST)
  : null;
const normalizedDirtyPaths = (stdout) =>
  stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3))
    .map((path) => (path.includes(" -> ") ? path.split(" -> ").at(-1) : path))
    .sort();
const hostMachineId = async () => {
  if (platform() === "linux") {
    for (const path of ["/etc/machine-id", "/var/lib/dbus/machine-id"])
      try {
        const value = (await readFile(path, "utf8")).trim();
        if (value.length > 0) return sha256(Buffer.from(`linux-machine-id\0${value}`));
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
    throw new Error("Could not identify the Linux qualification machine");
  }
  if (platform() === "darwin") {
    const hardwareUuid = spawnSync("ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], {
      encoding: "utf8",
      timeout: 10_000,
    });
    const match = /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(hardwareUuid.stdout ?? "");
    if (hardwareUuid.status !== 0 || !match)
      throw new Error("Could not identify the macOS qualification machine");
    return sha256(Buffer.from(`darwin-IOPlatformUUID\0${match[1]}`));
  }
  throw new Error(`CO-B host identity is not implemented on ${platform()}`);
};
await mkdir(destination);
const safariHandoff = process.env.CO_SAFARI_HANDOFF;
const safariReceiptInput = process.env.CO_SAFARI_RECEIPT_INPUT;
if (safariReceiptInput) {
  const source = resolve(safariReceiptInput);
  const sourceBytes = await readFile(source);
  const supplied = JSON.parse(sourceBytes.toString("utf8"));
  if (supplied.schemaVersion !== SAFARI_RECEIPT_SCHEMA_VERSION)
    throw new Error("Native Safari receipt has an unsupported schemaVersion");
  const requiredStrings = ["macosVersion", "safariVersion", "machine", "hardware", "powerState"];
  for (const field of requiredStrings) {
    if (typeof supplied[field] !== "string" || supplied[field].length === 0)
      throw new Error(`Native Safari receipt is missing ${field}`);
  }
  if (
    supplied.ok !== true ||
    supplied.status !== "pass" ||
    supplied.finalMeasurement !== false ||
    supplied.nativeSafari !== true ||
    typeof supplied.userAgent !== "string" ||
    !/Safari\//.test(supplied.userAgent) ||
    /Chrome|Chromium|Firefox/.test(supplied.userAgent)
  )
    throw new Error("Native Safari receipt does not prove a passing actual Safari run");
  for (const field of ["tarballSha256", "wasmSha256", "literalCorpusSha256"]) {
    if (!/^[0-9a-f]{64}$/.test(supplied[field] ?? ""))
      throw new Error(`Native Safari receipt has invalid ${field}`);
  }
  if (!supplied.bindings || typeof supplied.bindings !== "object")
    throw new Error("Native Safari receipt is missing qualification bindings");
  for (const field of [
    "qualificationSchemaVersion",
    "implementationCommit",
    "packageManifestSha256",
    "completeHarnessTreeSha256",
  ]) {
    if (typeof supplied.bindings[field] !== "string" || supplied.bindings[field].length === 0)
      throw new Error(`Native Safari receipt is missing bindings.${field}`);
  }
  if (!supplied.memoryMethod || typeof supplied.memoryMethod !== "object")
    throw new Error("Native Safari receipt is missing its browser/process memory method");
  const qualificationInput = process.env.CO_SAFARI_QUALIFICATION
    ? resolve(process.env.CO_SAFARI_QUALIFICATION)
    : null;
  if (!qualificationInput)
    throw new Error("Set CO_SAFARI_QUALIFICATION to the matching qualification.json");
  const qualificationBytes = await readFile(qualificationInput);
  const qualification = JSON.parse(qualificationBytes.toString("utf8"));
  const qualificationReceiptSha256 = sha256(qualificationBytes);
  if (supplied.bindings?.qualificationReceiptSha256 !== qualificationReceiptSha256)
    throw new Error("Native Safari receipt does not bind the exact qualification receipt bytes");
  assertSafariReceipt(supplied, qualification);
  const receipt = {
    ...supplied,
    importedAt: new Date().toISOString(),
    source,
    sourceSha256: sha256(sourceBytes),
    scope: "CO-B completed native Safari qualification receipt",
  };
  const assertSafariImportUnchanged = async () => {
    if (
      sha256(await readFile(source)) !== receipt.sourceSha256 ||
      sha256(await readFile(qualificationInput)) !== qualificationReceiptSha256
    )
      throw new Error("Native Safari import source changed during validation");
  };
  await writeJsonWithFinalIntegrity(
    join(destination, "native-safari-receipt.json"),
    receipt,
    assertSafariImportUnchanged,
    "Native Safari import receipt",
  );
  console.log(JSON.stringify(receipt));
  process.exit(0);
}
if (safariHandoff) {
  const source = resolve(safariHandoff);
  const sourceBytes = await readFile(source);
  const target = join(destination, basename(source));
  await cp(source, target);
  const qualificationInput = process.env.CO_SAFARI_QUALIFICATION
    ? resolve(process.env.CO_SAFARI_QUALIFICATION)
    : null;
  const qualificationBytes = qualificationInput ? await readFile(qualificationInput) : null;
  const qualification = qualificationBytes ? JSON.parse(qualificationBytes.toString("utf8")) : null;
  const receipt = {
    schemaVersion: "co-b-native-safari-handoff/v1",
    date: new Date().toISOString(),
    scope: "CO-B native Safari handoff bundle; execute qualify:hosts on recorded macOS",
    source,
    copiedTarball: target,
    tarballSha256: sha256(sourceBytes),
    qualification: qualificationInput
      ? {
          path: qualificationInput,
          sha256: sha256(qualificationBytes),
          schemaVersion: qualification?.schemaVersion ?? null,
          implementationCommit: qualification?.source?.commit ?? null,
          packageManifestSha256: qualification?.package?.manifestSha256 ?? null,
          completeHarnessTreeSha256: qualification?.harness?.completeTreeSha256 ?? null,
        }
      : null,
    command:
      "npm install --offline --ignore-scripts <tarball> && run the packed browser corpus in native Safari",
    requiredEvidence: [
      "macOS and Safari versions",
      "machine/hardware/power state",
      "native Safari user agent",
      "tarball and dist/core.wasm SHA-256",
      "complete independent literal corpus receipt",
      "literal corpus/source SHA-256",
      "qualification receipt SHA-256 and exact source/build/package bindings",
      "actual Safari runtime executable path/hash and command",
      "browser/process memory method and limitations",
    ],
    prohibitedSubstitute: "Playwright WebKit or Linux WebKit",
    importCommand:
      "CO_SAFARI_RECEIPT_INPUT=<completed-receipt.json> npm run qualify:hosts -- <exclusive-directory>",
  };
  const assertSafariHandoffUnchanged = async () => {
    if (
      sha256(await readFile(source)) !== receipt.tarballSha256 ||
      sha256(await readFile(target)) !== receipt.tarballSha256 ||
      (qualificationInput &&
        sha256(await readFile(qualificationInput)) !== receipt.qualification?.sha256)
    )
      throw new Error("Native Safari handoff source changed during validation");
  };
  await writeJsonWithFinalIntegrity(
    join(destination, "safari-handoff.json"),
    receipt,
    assertSafariHandoffUnchanged,
    "Native Safari handoff receipt",
  );
  console.log(JSON.stringify(receipt));
  process.exit(0);
}
const firefoxProfile = join(
  process.env.HOME ?? destination,
  "snap/firefox/common/.mozilla/firefox",
  `co-b-${process.pid}-${Date.now()}`,
);
const receipts = [];

function run(id, command, args, cwd = destination) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const receipt = {
    id,
    command: [command, ...args],
    cwd,
    exitCode: result.status,
    signal: result.signal,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error?.message ?? null,
  };
  receipts.push(receipt);
  return receipt;
}

async function resolveExecutable(command, effectiveExecutable = null) {
  let launcherPath = null;
  for (const candidate of isAbsolute(command)
    ? [command]
    : (process.env.PATH ?? "").split(delimiter).map((directory) => join(directory, command))) {
    try {
      launcherPath = await realpath(candidate);
      await readFile(launcherPath);
      break;
    } catch {
      launcherPath = null;
    }
  }
  let effectiveExecutablePath = null;
  try {
    effectiveExecutablePath = await realpath(effectiveExecutable ?? launcherPath);
    await readFile(effectiveExecutablePath);
  } catch {
    effectiveExecutablePath = null;
  }
  const launcherBytes = launcherPath ? await readFile(launcherPath) : null;
  const effectiveExecutableBytes = effectiveExecutablePath
    ? await readFile(effectiveExecutablePath)
    : null;
  const executableKind = (bytes) =>
    bytes?.subarray(0, 2).toString("utf8") === "#!" ? "script" : bytes ? "binary" : null;
  return {
    launcherPath,
    launcherSha256: launcherBytes ? sha256(launcherBytes) : null,
    launcherKind: executableKind(launcherBytes),
    effectiveExecutablePath,
    effectiveExecutableSha256: effectiveExecutableBytes ? sha256(effectiveExecutableBytes) : null,
    effectiveExecutableKind: executableKind(effectiveExecutableBytes),
  };
}

const buildOutputPaths = async () => {
  const paths = [];
  const walk = async (directory, prefix) => {
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
      left.name.localeCompare(right.name),
    )) {
      const path = join(directory, entry.name);
      const key = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) await walk(path, key);
      else if (entry.isFile()) paths.push(key);
      else throw new Error(`Unsupported build output entry ${key}`);
    }
  };
  await walk(join(root, "dist"), "dist");
  return paths;
};

const git = (...args) => run(`git-${args[0]}`, "git", ["--no-replace-objects", ...args], root);
const sourceStatus = git("status", "--porcelain=v1");
const dirtyPaths = normalizedDirtyPaths(sourceStatus.stdout);
const unapprovedDirtyPaths = dirtyPaths.filter((path) => !allowedDirtyPaths.has(path));
if (sourceStatus.exitCode !== 0 || unapprovedDirtyPaths.length > 0)
  throw new Error("CO-B qualification requires a clean committed source tree");
const sourceCommit = git("rev-parse", "HEAD");
if (sourceCommit.exitCode !== 0) throw new Error("CO-B qualification could not identify HEAD");
const rustcVersion = run("rustc-version", "rustc", ["--version", "--verbose"], root);
const cargoVersion = run("cargo-version", "cargo", ["--version", "--verbose"], root);
const nodeVersion = run("node-version", process.execPath, ["--version"], root);
const npmVersion = run("npm-version", "npm", ["--version"], root);
const bunVersion = run("bun-version", "bun", ["--version"], root);
const toolchainExecutables = {
  rustc: await resolveExecutable("rustc"),
  cargo: await resolveExecutable("cargo"),
  node: await resolveExecutable(process.execPath, process.execPath),
  npm: await resolveExecutable("npm"),
  bun: await resolveExecutable("bun"),
};
const npmDependencyTree = run(
  "npm-dependency-tree",
  "npm",
  ["ls", "--package-lock-only", "--all", "--json"],
  root,
);
if (npmDependencyTree.exitCode !== 0)
  throw new Error("Rust/Wasm npm dependency-tree inventory failed");
const cargoLock = await readFile(join(root, "Cargo.lock"));
const packageLock = await readFile(join(root, "package-lock.json"));
const build = run("fresh-build", "npm", ["run", "build", "--", "--fresh"], root);
if (build.exitCode !== 0) throw new Error("Rust/Wasm experiment fresh build failed");
const rustBuildProvenance = await captureRustBuildProvenance({ root, build: true });
const cargoPackages = rustBuildProvenance.cargoPackages.map(
  ({ name, version, source, checksum, executionTreeId }) => ({
    name,
    version,
    source,
    checksum,
    executionTreeId,
  }),
);
const builtOutputPaths = await buildOutputPaths();
const buildHashes = Object.fromEntries(
  await Promise.all(
    builtOutputPaths.map(async (path) => [path, sha256(await readFile(join(root, path)))]),
  ),
);
const builtWasm = join(root, "target/wasm32-unknown-unknown/release/synvista_rust_wasm_core.wasm");
const builtNative = join(root, "target/release/native-core-check");
const distWasm = join(root, "dist/core.wasm");
const builtWasmSha256 = sha256(await readFile(builtWasm));
const distWasmSha256 = sha256(await readFile(distWasm));
if (builtWasmSha256 !== distWasmSha256)
  throw new Error("Fresh Cargo Wasm output does not match dist/core.wasm");

const packed = run("pack", "npm", ["pack", "--json", "--pack-destination", destination], root);
if (packed.exitCode !== 0) throw new Error("Rust/Wasm experiment pack failed");
const packMetadata = JSON.parse(packed.stdout)[0];
const tarball = join(destination, packMetadata.filename);
await writeFile(join(destination, "package.json"), '{"private":true,"type":"module"}\n');
const installed = run("independent-install", "npm", [
  "install",
  "--offline",
  "--cache",
  npmCache,
  "--ignore-scripts",
  "--no-audit",
  "--omit=dev",
  tarball,
]);
if (installed.exitCode !== 0) throw new Error("Independent package installation failed");
const installedPackageRoot = join(destination, "node_modules/@synvista-experiment/rust-wasm-core");
const packagedWasm = join(installedPackageRoot, "dist/core.wasm");
const installedWasmSha256 = sha256(await readFile(packagedWasm));
if (installedWasmSha256 !== builtWasmSha256)
  throw new Error("Packed Wasm does not match the fresh Cargo build output");

await cp(join(root, "../core-ownership/consumers/literals.mjs"), join(destination, "literals.mjs"));
await cp(join(root, "../core-ownership/consumers/assert.mjs"), join(destination, "assert.mjs"));
await mkdir(join(destination, "test"));
for (const file of ["fixtures.mjs", "oracle.mjs"])
  await cp(join(root, "../core-ownership/test", file), join(destination, "test", file));
let literals = await readFile(join(destination, "literals.mjs"), "utf8");
literals = literals
  .replace('from "../test/fixtures.mjs"', 'from "./test/fixtures.mjs"')
  .replace('from "../test/oracle.mjs"', 'from "./test/oracle.mjs"')
  .replace('from "./assert.mjs"', 'from "./assert.mjs"');
await writeFile(join(destination, "literals.mjs"), literals);

const runner = `import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {createCore} from "@synvista-experiment/rust-wasm-core";
import {qualifyLiterals} from "./literals.mjs";
const require=createRequire(import.meta.url);
const wasm=await readFile(require.resolve("@synvista-experiment/rust-wasm-core/core.wasm"));
const receipt=qualifyLiterals(await createCore(wasm),{construction:"dense",stores:{coordinates:"typed",indexes:"typed",adjacency:"typed",selections:"typed"}});
console.log(JSON.stringify(receipt));\n`;
await writeFile(join(destination, "run.mjs"), runner);
await writeFile(
  join(destination, "run.ts"),
  runner.replace(
    'from "@synvista-experiment/rust-wasm-core"',
    'from "./node_modules/@synvista-experiment/rust-wasm-core/src/index.ts"',
  ),
);
run("node-packed-esm", process.execPath, ["run.mjs"]);
run("bun-packed-esm", "bun", ["run", "run.mjs"]);
run("bun-direct-ts", "bun", ["run", "run.ts"]);

await writeFile(
  join(destination, "consumer.ts"),
  `import {compileCoreModule,createCore,type GenomeAssembly,type JsonValue,type ReadonlyDataset,type WasmBytes,type WasmModule,type PreparedDataset,type CompactSelection,type RustAllocationInventory} from "@synvista-experiment/rust-wasm-core";
const optional:GenomeAssembly={id:"a",accession:null,label:undefined};
const json:JsonValue={deep:[null,{x:true}]};
declare const bytes:WasmBytes;
const module:WasmModule=compileCoreModule(bytes);
declare const prepared:PreparedDataset;
declare const selection:CompactSelection;
void createCore(module);void createCore(bytes).then(core=>{const result=core.validateDataset(json);if(result.ok){const snapshot:ReadonlyDataset=result.value;const id:string=snapshot.datasetId;void id;}const inventory=core.allocationInventory(prepared);if(inventory.ok){const exact:RustAllocationInventory=inventory.value;const backing:"typed"=exact.stores.coordinates.backing;void backing;}void core.disposeSelection(selection);});void optional;\n`,
);
await writeFile(
  join(destination, "consumer-negative.ts"),
  `import {type GenomeAssembly,type JsonValue,type ReadonlyDataset,type PreparedDataset,type CompactSelection,type WasmModule} from "@synvista-experiment/rust-wasm-core";
const recursive:JsonValue={nested:[()=>1]};
const required:GenomeAssembly={id:"a"};
const forgedPrepared:PreparedDataset={datasetId:"x",revision:"r",fingerprint:"f"};
const forgedSelection:CompactSelection={datasetId:"x",revision:"r"};
const forgedModule:WasmModule={};
declare const snapshot:ReadonlyDataset;snapshot.features[0].start=1;void recursive;void required;void forgedPrepared;void forgedSelection;void forgedModule;\n`,
);
const typeConfig = {
  compilerOptions: {
    target: "ES2022",
    lib: ["ES2022"],
    types: [],
    module: "NodeNext",
    moduleResolution: "NodeNext",
    strict: true,
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    skipLibCheck: false,
    noEmit: true,
  },
  files: ["consumer.ts"],
};
await writeFile(join(destination, "tsconfig.json"), JSON.stringify(typeConfig));
run("installed-positive-types", process.execPath, [tsc, "-p", "tsconfig.json", "--listFiles"]);
await writeFile(
  join(destination, "tsconfig.negative.json"),
  JSON.stringify({ ...typeConfig, files: ["consumer-negative.ts"] }),
);
const negative = run("installed-unsuppressed-negative-types", process.execPath, [
  tsc,
  "-p",
  "tsconfig.negative.json",
]);
negative.expectedErrorsObserved =
  negative.exitCode === 1 &&
  (negative.stdout.match(/error TS/g) ?? []).length >= 6 &&
  /read-only/.test(negative.stdout) &&
  /accession/.test(negative.stdout) &&
  /preparedDatasetBrand/.test(negative.stdout) &&
  /compactSelectionBrand/.test(negative.stdout) &&
  /wasmModuleBrand/.test(negative.stdout);
await writeFile(
  join(destination, "tsconfig.source.json"),
  JSON.stringify({
    compilerOptions: typeConfig.compilerOptions,
    include: ["node_modules/@synvista-experiment/rust-wasm-core/src/**/*.ts"],
    exclude: [],
  }),
);
run("installed-direct-source-types", process.execPath, [
  tsc,
  "-p",
  "tsconfig.source.json",
  "--listFiles",
]);

const packageRoot = "/node_modules/@synvista-experiment/rust-wasm-core";
await writeFile(
  join(destination, "browser.html"),
  `<!doctype html><meta charset="utf-8"><title>CO-B qualification</title><script type="module">
import {createCore} from "${packageRoot}/dist/src/index.js";
import {qualifyLiterals} from "/literals.mjs";
let receipt;try{const response=await fetch("${packageRoot}/dist/core.wasm");const bytes=await response.arrayBuffer();receipt=qualifyLiterals(await createCore(bytes),{construction:"dense",stores:{coordinates:"typed",indexes:"typed",adjacency:"typed",selections:"typed"}});}catch(error){receipt={ok:false,error:String(error),stack:error?.stack};}
document.body.textContent=JSON.stringify(receipt);await fetch("/receipt"+location.search,{method:"POST",body:JSON.stringify({...receipt,userAgent:navigator.userAgent})});</script><body>Running</body>`,
);
const reports = new Map();
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname === "/receipt") {
    let body = "";
    for await (const chunk of request) body += chunk;
    reports.get(url.searchParams.get("runtime"))?.(JSON.parse(body));
    response.end("received");
    return;
  }
  const path = resolve(destination, "." + decodeURIComponent(url.pathname));
  if (!path.startsWith(destination + "/")) {
    response.writeHead(403).end();
    return;
  }
  try {
    const bytes = await readFile(path);
    const contentType =
      extname(path) === ".html"
        ? "text/html"
        : extname(path) === ".wasm"
          ? "application/wasm"
          : "text/javascript";
    response.setHeader("Content-Type", contentType);
    response.end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
for (const [id, command, args] of [
  [
    "chrome-installed",
    chromeCommand,
    ["--headless", "--no-sandbox", `--user-data-dir=${join(destination, "chrome-profile")}`],
  ],
  [
    "firefox-installed",
    firefoxCommand,
    ["--headless", "--new-instance", "--no-remote", "--profile", firefoxProfile],
  ],
]) {
  await mkdir(id.startsWith("chrome") ? join(destination, "chrome-profile") : firefoxProfile, {
    recursive: true,
  });
  const url = `${origin}/browser.html?runtime=${id}`;
  const result = await new Promise((resolveResult) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    const child = spawn(command, [...args, url], {
      cwd: destination,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reports.delete(id);
      child.kill("SIGTERM");
      resolveResult({
        id,
        command: [command, ...args, url],
        cwd: destination,
        ...result,
        stdout,
        stderr,
      });
    };
    const timeout = setTimeout(
      () => finish({ ok: false, reason: "qualification-timeout" }),
      90_000,
    );
    child.stdout.on("data", (bytes) => (stdout += bytes));
    child.stderr.on("data", (bytes) => (stderr += bytes));
    child.on("error", (error) => finish({ ok: false, reason: error.message }));
    child.on("exit", (exitCode) => {
      if (!settled) finish({ ok: false, exitCode, reason: "browser-exited-before-receipt" });
    });
    reports.set(id, (receipt) => finish(receipt));
  });
  receipts.push(result);
}
await new Promise((resolve) => server.close(resolve));

const hashes = {};
async function hashTree(directory, prefix) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const key = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await hashTree(path, key);
    else hashes[key] = sha256(await readFile(path));
  }
}
await hashTree(join(installedPackageRoot, "dist"), "installed-dist");
await hashTree(join(installedPackageRoot, "src"), "direct-source");
await hashTree(join(installedPackageRoot, "contract"), "installed-contract");
await hashTree(join(installedPackageRoot, "scripts"), "installed-scripts");
for (const file of [
  "package.json",
  "BOUNDARY.md",
  "QUALIFICATION.md",
  "CO-C-FREEZE-B.md",
  "README.md",
  "LICENSE",
])
  hashes[`installed-root/${file}`] = sha256(await readFile(join(installedPackageRoot, file)));
for (const { path } of packMetadata.files)
  hashes[`${PACKAGE_ROOT}${path}`] = sha256(await readFile(join(installedPackageRoot, path)));
for (const file of [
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
])
  hashes[file] = sha256(await readFile(join(destination, file)));

const completeHarnessTreeSha256 = hashManifest(
  Object.entries(hashes).filter(([path]) => !path.startsWith(PACKAGE_ROOT)),
);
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

const runtimeIdentities = [];
const runtimeCommands = {
  node: process.execPath,
  bun: "bun",
  chrome: chromeCommand,
  firefox: firefoxCommand,
};
const configuredEffectiveExecutables = {
  chrome: process.env.CO_CHROME_EXECUTABLE ?? defaultChromeExecutable,
  firefox: process.env.CO_FIREFOX_EXECUTABLE ?? defaultFirefoxExecutable,
};
for (const id of REQUIRED_RUNTIME_IDS) {
  const command = runtimeCommands[id];
  const executable =
    id === "node" || id === "bun"
      ? toolchainExecutables[id]
      : await resolveExecutable(command, configuredEffectiveExecutables[id]);
  const version = executable.launcherPath
    ? spawnSync(command, ["--version"], { encoding: "utf8", timeout: 10_000 })
    : null;
  runtimeIdentities.push({
    id,
    laneId: {
      node: "node-packed-esm",
      bun: "bun-packed-esm",
      chrome: "chrome-installed",
      firefox: "firefox-installed",
    }[id],
    command,
    launcherPath: executable.launcherPath,
    launcherSha256: executable.launcherSha256,
    launcherKind: executable.launcherKind,
    effectiveExecutablePath: executable.effectiveExecutablePath,
    effectiveExecutableSha256: executable.effectiveExecutableSha256,
    effectiveExecutableKind: executable.effectiveExecutableKind,
    version: version ? `${version.stdout ?? ""}${version.stderr ?? ""}`.trim() : null,
    versionStderr: version?.stderr?.trim() ?? null,
    observedUserAgent:
      receipts.find(
        ({ id: laneId }) =>
          laneId ===
          {
            node: "node-packed-esm",
            bun: "bun-packed-esm",
            chrome: "chrome-installed",
            firefox: "firefox-installed",
          }[id],
      )?.userAgent ?? null,
  });
}
for (const id of REQUIRED_RUNTIME_IDS)
  if (!runtimeIdentities.some((runtime) => runtime.id === id))
    throw new Error(`Qualification omitted runtime identity ${id}`);

const ignoredExitLaneIds = new Set([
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
]);
const failed = receipts.some((receipt) =>
  receipt.id === "installed-unsuppressed-negative-types"
    ? !receipt.expectedErrorsObserved
    : ignoredExitLaneIds.has(receipt.id)
      ? receipt.exitCode !== 0
      : receipt.ok !== undefined
        ? receipt.ok !== true
        : receipt.exitCode !== 0,
);
if (failed) {
  const failure = {
    schemaVersion: "co-b-qualification-failure/v1",
    date: new Date().toISOString(),
    source: {
      commit: sourceCommit.stdout.trim(),
      cleanCommittedTree: dirtyPaths.length === 0,
      developmentOverride: dirtyPaths.length > 0,
      approvedDirtyPaths: dirtyPaths,
    },
    receipts,
    reason: "At least one required available-host/package/declaration lane failed.",
  };
  await writeFile(
    join(destination, "qualification-failure.json"),
    JSON.stringify(failure, null, 2) + "\n",
    {
      flag: "wx",
    },
  );
  console.error(JSON.stringify(failure));
  process.exit(1);
}

const packageManifest = {
  name: packMetadata.name,
  version: packMetadata.version,
  filename: packMetadata.filename,
  files: packMetadata.files.map(({ path, size, mode }) => ({ path, size, mode })),
};
const packagePaths = packageManifest.files.map(({ path }) => path).sort();
if (JSON.stringify(packagePaths) !== JSON.stringify(REQUIRED_PACKAGE_FILES.slice().sort()))
  throw new Error("Packed Rust/Wasm package inventory does not match the frozen exact file set");
const packageArtifacts = packageManifest.files.map(({ path, size, mode }) => ({
  path,
  size,
  mode,
  sha256: hashes[`${PACKAGE_ROOT}${path}`],
}));
const packageManifestDigest = packageManifestSha256(
  packageManifest.name,
  packageManifest.version,
  packageManifest.files,
);
const sourceHashes = Object.fromEntries(
  await Promise.all(
    REQUIRED_SOURCE_BUILD_FILES.map(async (path) => [
      path,
      sha256(await readFile(join(repository, path))),
    ]),
  ),
);
if (dirtyPaths.length > 0) {
  if (!developmentSourceManifestPath)
    throw new Error("Dirty host qualification requires CO_B_DEVELOPMENT_SOURCE_MANIFEST");
  const developmentSourceManifest = JSON.parse(
    await readFile(developmentSourceManifestPath, "utf8"),
  );
  assertDevelopmentSourceManifest(
    developmentSourceManifest,
    sourceCommit.stdout.trim(),
    developmentSourceManifest.sourceHashes,
  );
  if (
    !Object.entries(sourceHashes).every(
      ([path, value]) => developmentSourceManifest.sourceHashes[path] === value,
    )
  )
    throw new Error("Dirty host source does not match the frozen development manifest");
  if (JSON.stringify(dirtyPaths) !== JSON.stringify(developmentSourceManifest.allowedDirtyPaths))
    throw new Error("Dirty host path inventory changed after freezing");
}
const committedSourceHashEntries = [];
let committedSourceComplete = true;
for (const path of REQUIRED_SOURCE_BUILD_FILES) {
  const committed = spawnSync(
    "git",
    ["--no-replace-objects", "show", `${sourceCommit.stdout.trim()}:${path}`],
    { cwd: repository, encoding: null, timeout: 30_000, maxBuffer: 64 * 1024 * 1024 },
  );
  if (committed.status !== 0) {
    committedSourceComplete = false;
    break;
  }
  committedSourceHashEntries.push([path, sha256(committed.stdout)]);
}
if (!committedSourceComplete && dirtyPaths.length === 0)
  throw new Error("Clean qualification source is absent from HEAD");
const sourceCommitTreeSha256 = committedSourceComplete
  ? hashManifest(committedSourceHashEntries)
  : null;
const literalCorpusSha256 = hashManifest(
  ["literals.mjs", "assert.mjs", "test/fixtures.mjs", "test/oracle.mjs"].map((path) => [
    path,
    hashes[path],
  ]),
);
const requiredLaneIds = [...REQUIRED_QUALIFICATION_LANES];
for (const id of requiredLaneIds) {
  if (!receipts.some((lane) => lane.id === id)) throw new Error(`Qualification omitted ${id}`);
}
const receipt = {
  schemaVersion: QUALIFICATION_SCHEMA_VERSION,
  status: "pass",
  date: new Date().toISOString(),
  scope: "CO-B correctness/package/host qualification; no comparative performance conclusion",
  source: {
    commit: sourceCommit.stdout.trim(),
    cleanCommittedTree: dirtyPaths.length === 0,
    approvedDirtyPaths: dirtyPaths,
    hashes: sourceHashes,
    treeSha256: hashManifest(Object.entries(sourceHashes)),
    commitTreeSha256: sourceCommitTreeSha256,
  },
  toolchain: {
    rustc: {
      command: rustcVersion.command,
      stdout: rustcVersion.stdout,
      stderr: rustcVersion.stderr,
      executablePath: toolchainExecutables.rustc.effectiveExecutablePath,
      executableSha256: toolchainExecutables.rustc.effectiveExecutableSha256,
    },
    cargo: {
      command: cargoVersion.command,
      stdout: cargoVersion.stdout,
      stderr: cargoVersion.stderr,
      executablePath: toolchainExecutables.cargo.effectiveExecutablePath,
      executableSha256: toolchainExecutables.cargo.effectiveExecutableSha256,
    },
    node: {
      command: nodeVersion.command,
      stdout: nodeVersion.stdout,
      stderr: nodeVersion.stderr,
      executablePath: toolchainExecutables.node.effectiveExecutablePath,
      executableSha256: toolchainExecutables.node.effectiveExecutableSha256,
    },
    npm: {
      command: npmVersion.command,
      stdout: npmVersion.stdout,
      stderr: npmVersion.stderr,
      executablePath: toolchainExecutables.npm.effectiveExecutablePath,
      executableSha256: toolchainExecutables.npm.effectiveExecutableSha256,
    },
    bun: {
      command: bunVersion.command,
      stdout: bunVersion.stdout,
      stderr: bunVersion.stderr,
      executablePath: toolchainExecutables.bun.effectiveExecutablePath,
      executableSha256: toolchainExecutables.bun.effectiveExecutableSha256,
    },
  },
  build: {
    laneId: "fresh-build",
    rustBuildProvenanceManifestSha256: rustBuildProvenance.manifestSha256,
    hashes: buildHashes,
    treeSha256: hashManifest(Object.entries(buildHashes)),
    cargoWasm: { path: builtWasm, sha256: builtWasmSha256 },
    distWasm: { path: distWasm, sha256: distWasmSha256 },
    nativeBinary: {
      path: builtNative,
      sha256: sha256(await readFile(builtNative)),
    },
    cargoAndDistWasmSame: builtWasmSha256 === distWasmSha256,
  },
  tarball,
  tarballSha256: sha256(await readFile(tarball)),
  package: {
    ...packageManifest,
    artifacts: packageArtifacts,
    manifestSha256: packageManifestDigest,
  },
  dependencies: {
    cargoLockSha256: sha256(cargoLock),
    cargoPackages,
    npmLockSha256: sha256(packageLock),
    npmDependencyTreeSha256: sha256(Buffer.from(npmDependencyTree.stdout)),
  },
  rustBuildProvenance,
  installedWasmSha256,
  directAndPackedSameWasm: installedWasmSha256 === builtWasmSha256,
  receipts,
  receiptManifestSha256: hashManifest(receipts.map((lane) => [lane.id, receiptDigest(lane)])),
  requiredLaneIds,
  host: {
    schemaVersion: "co-b-host-identity/v1",
    hostname: hostname(),
    platform: platform(),
    release: release(),
    arch: arch(),
    machineIdSha256: await hostMachineId(),
    cpuModel: cpus()[0]?.model ?? "unknown",
    logicalCpus: cpus().length,
    totalMemoryBytes: totalmem(),
  },
  hashes,
  harness: {
    literalCorpusSha256,
    completeTreeSha256: completeHarnessTreeSha256,
    files: Object.keys(hashes).sort(),
  },
  runtimeIdentities,
  runtimeManifestSha256: runtimeIdentityManifestSha256(runtimeIdentities),
  runtimePolicy: {
    chromeCommand: runtimeCommands.chrome,
    chromeEffectiveExecutable: runtimeIdentities.find(({ id }) => id === "chrome")
      .effectiveExecutablePath,
    firefoxCommand: runtimeCommands.firefox,
    firefoxEffectiveExecutable: runtimeIdentities.find(({ id }) => id === "firefox")
      .effectiveExecutablePath,
  },
  loader: {
    package: "independent offline install; identical tarball for Node/Bun/browser packed lanes",
    directTs: "Bun loads the installed package's src/index.ts and the same dist/core.wasm bytes",
    browser: "loopback HTTP ESM and application/wasm; fresh browser profiles",
    caches: "fresh runtime/process; no OS-cache/JIT-cold claim; no forced GC",
  },
  nativeSafari: {
    status: "separate-required-lane",
    reason:
      platform() === "darwin"
        ? "The portable host qualifier does not substitute Chrome/Firefox execution for the separately bound native Safari receipt."
        : "No native macOS Safari host is available on this execution host.",
    handoff: {
      command: `CO_SAFARI_HANDOFF=${tarball} npm run qualify:hosts -- <exclusive-directory>`,
      tarballSha256: sha256(await readFile(tarball)),
      wasmSha256: sha256(await readFile(packagedWasm)),
      warning: "Run on recorded macOS with native Safari; Linux WebKit is not evidence.",
    },
  },
  finalMeasurement: false,
};
if (dirtyPaths.length > 0)
  receipt.developmentSourceManifest = {
    path: developmentSourceManifestPath,
    sha256: sha256(await readFile(developmentSourceManifestPath)),
  };
if (receipt.source.cleanCommittedTree) assertQualificationReceipt(receipt);
else receipt.status = "development-pass";
const assertQualificationUnchanged = async () => {
  const finalCommit = spawnSync("git", ["--no-replace-objects", "rev-parse", "HEAD"], {
    cwd: repository,
    encoding: "utf8",
  });
  const finalStatus = spawnSync("git", ["--no-replace-objects", "status", "--porcelain=v1"], {
    cwd: repository,
    encoding: "utf8",
  });
  for (const [id, runtime] of Object.entries(toolchainExecutables)) {
    const finalIdentity = await resolveExecutable(
      id === "node" ? process.execPath : id,
      runtime.effectiveExecutablePath,
    );
    if (
      finalIdentity.launcherPath !== runtime.launcherPath ||
      finalIdentity.launcherSha256 !== runtime.launcherSha256 ||
      finalIdentity.launcherKind !== runtime.launcherKind ||
      finalIdentity.effectiveExecutablePath !== runtime.effectiveExecutablePath ||
      finalIdentity.effectiveExecutableSha256 !== runtime.effectiveExecutableSha256 ||
      finalIdentity.effectiveExecutableKind !== runtime.effectiveExecutableKind
    )
      throw new Error(`Qualification toolchain ${id} changed during execution`);
  }
  for (const id of ["chrome", "firefox"]) {
    const initial = runtimeIdentities.find((runtime) => runtime.id === id);
    const finalIdentity = await resolveExecutable(
      runtimeCommands[id],
      configuredEffectiveExecutables[id],
    );
    if (
      finalIdentity.launcherPath !== initial.launcherPath ||
      finalIdentity.launcherSha256 !== initial.launcherSha256 ||
      finalIdentity.launcherKind !== initial.launcherKind ||
      finalIdentity.effectiveExecutablePath !== initial.effectiveExecutablePath ||
      finalIdentity.effectiveExecutableSha256 !== initial.effectiveExecutableSha256 ||
      finalIdentity.effectiveExecutableKind !== initial.effectiveExecutableKind
    )
      throw new Error(`Qualification runtime ${id} changed during execution`);
  }
  const finalSourceHashes = Object.fromEntries(
    await Promise.all(
      REQUIRED_SOURCE_BUILD_FILES.map(async (path) => [
        path,
        sha256(await readFile(join(repository, path))),
      ]),
    ),
  );
  const finalBuildOutputPaths = await buildOutputPaths();
  const finalBuildHashes = Object.fromEntries(
    await Promise.all(
      finalBuildOutputPaths.map(async (path) => [path, sha256(await readFile(join(root, path)))]),
    ),
  );
  const finalPackageHashes = Object.fromEntries(
    await Promise.all(
      packageManifest.files.map(async ({ path }) => [
        `${PACKAGE_ROOT}${path}`,
        sha256(await readFile(join(installedPackageRoot, path))),
      ]),
    ),
  );
  const finalInstalledPackageHashes = Object.fromEntries(
    await Promise.all(
      packageManifest.files.map(async ({ path }) => [
        installedHashKey(path),
        sha256(await readFile(join(installedPackageRoot, path))),
      ]),
    ),
  );
  const finalHarnessHashes = Object.fromEntries(
    await Promise.all(
      REQUIRED_HARNESS_FILES.map(async (path) => [
        path,
        sha256(await readFile(join(destination, path))),
      ]),
    ),
  );
  const finalHashes = {
    ...finalInstalledPackageHashes,
    ...finalPackageHashes,
    ...finalHarnessHashes,
  };
  const finalDevelopmentSourceManifestSha256 =
    dirtyPaths.length > 0 ? sha256(await readFile(developmentSourceManifestPath)) : null;
  const finalRustBuildProvenance = await verifyRustBuildProvenance(rustBuildProvenance, {
    root,
    build: true,
  });
  if (
    finalCommit.status !== 0 ||
    finalCommit.stdout.trim() !== receipt.source.commit ||
    finalStatus.status !== 0 ||
    JSON.stringify(normalizedDirtyPaths(finalStatus.stdout)) !== JSON.stringify(dirtyPaths) ||
    JSON.stringify(finalSourceHashes) !== JSON.stringify(sourceHashes) ||
    JSON.stringify(finalBuildHashes) !== JSON.stringify(buildHashes) ||
    JSON.stringify(
      Object.entries(finalHashes).sort(([left], [right]) => left.localeCompare(right)),
    ) !==
      JSON.stringify(Object.entries(hashes).sort(([left], [right]) => left.localeCompare(right))) ||
    (dirtyPaths.length > 0 &&
      finalDevelopmentSourceManifestSha256 !== receipt.developmentSourceManifest.sha256) ||
    JSON.stringify(finalRustBuildProvenance) !== JSON.stringify(rustBuildProvenance) ||
    sha256(await readFile(tarball)) !== receipt.tarballSha256 ||
    sha256(await readFile(packagedWasm)) !== receipt.installedWasmSha256
  )
    throw new Error("Qualification source or packaged artifacts changed during execution");
};
await writeHostQualificationReceipt(
  join(destination, "qualification.json"),
  receipt,
  assertQualificationUnchanged,
);
console.log(
  JSON.stringify({
    receipt: join(destination, "qualification.json"),
    lanes: receipts.map(({ id, exitCode, ok, expectedErrorsObserved }) => ({
      id,
      exitCode,
      ok,
      expectedErrorsObserved,
    })),
  }),
);
