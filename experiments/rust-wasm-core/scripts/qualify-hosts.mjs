import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { cp, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { basename, delimiter, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(process.argv[2] ?? join(root, ".local/qualification-01"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
await mkdir(destination);
const safariHandoff = process.env.CO_SAFARI_HANDOFF;
const safariReceiptInput = process.env.CO_SAFARI_RECEIPT_INPUT;
if (safariReceiptInput) {
  const source = resolve(safariReceiptInput);
  const supplied = JSON.parse(await readFile(source, "utf8"));
  const requiredStrings = ["macosVersion", "safariVersion", "machine", "hardware", "powerState"];
  for (const field of requiredStrings) {
    if (typeof supplied[field] !== "string" || supplied[field].length === 0)
      throw new Error(`Native Safari receipt is missing ${field}`);
  }
  if (
    supplied.ok !== true ||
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
  if (!supplied.memoryMethod || typeof supplied.memoryMethod !== "object")
    throw new Error("Native Safari receipt is missing its browser/process memory method");
  const receipt = {
    ...supplied,
    importedAt: new Date().toISOString(),
    source,
    sourceSha256: sha256(await readFile(source)),
    scope: "CO-B completed native Safari qualification receipt",
  };
  await writeFile(
    join(destination, "native-safari-receipt.json"),
    JSON.stringify(receipt, null, 2) + "\n",
    { flag: "wx" },
  );
  console.log(JSON.stringify(receipt));
  process.exit(0);
}
if (safariHandoff) {
  const source = resolve(safariHandoff);
  const target = join(destination, basename(source));
  await cp(source, target);
  const receipt = {
    date: new Date().toISOString(),
    scope: "CO-B native Safari handoff bundle; execute qualify:hosts on recorded macOS",
    source,
    copiedTarball: target,
    tarballSha256: sha256(await readFile(target)),
    command:
      "npm install --offline --ignore-scripts <tarball> && run the packed browser corpus in native Safari",
    requiredEvidence: [
      "macOS and Safari versions",
      "machine/hardware/power state",
      "native Safari user agent",
      "tarball and dist/core.wasm SHA-256",
      "complete independent literal corpus receipt",
      "literal corpus/source SHA-256",
      "browser/process memory method and limitations",
    ],
    prohibitedSubstitute: "Playwright WebKit or Linux WebKit",
    importCommand:
      "CO_SAFARI_RECEIPT_INPUT=<completed-receipt.json> npm run qualify:hosts -- <exclusive-directory>",
  };
  await writeFile(
    join(destination, "safari-handoff.json"),
    JSON.stringify(receipt, null, 2) + "\n",
    {
      flag: "wx",
    },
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

const packed = run("pack", "npm", ["pack", "--json", "--pack-destination", destination], root);
if (packed.exitCode !== 0) throw new Error("Rust/Wasm experiment pack failed");
const packMetadata = JSON.parse(packed.stdout)[0];
const tarball = join(destination, packMetadata.filename);
await writeFile(join(destination, "package.json"), '{"private":true,"type":"module"}\n');
const installed = run("independent-install", "npm", [
  "install",
  "--offline",
  "--ignore-scripts",
  "--no-audit",
  tarball,
]);
if (installed.exitCode !== 0) throw new Error("Independent package installation failed");
const installedPackageRoot = join(destination, "node_modules/@synvista-experiment/rust-wasm-core");
const packagedWasm = join(installedPackageRoot, "dist/core.wasm");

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
import {createCore} from "@synvista-experiment/rust-wasm-core";
import {qualifyLiterals} from "./literals.mjs";
const wasm=await readFile(new URL("./node_modules/@synvista-experiment/rust-wasm-core/dist/core.wasm",import.meta.url));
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
  `import {createCore,type GenomeAssembly,type JsonValue,type ReadonlyDataset,type WasmBytes} from "@synvista-experiment/rust-wasm-core";
const optional:GenomeAssembly={id:"a",accession:null,label:undefined};
const json:JsonValue={deep:[null,{x:true}]};
declare const bytes:WasmBytes;
void createCore(bytes).then(core=>{const result=core.validateDataset(json);if(result.ok){const snapshot:ReadonlyDataset=result.value;const id:string=snapshot.datasetId;void id;}});void optional;\n`,
);
await writeFile(
  join(destination, "consumer-negative.ts"),
  `import {type GenomeAssembly,type JsonValue,type ReadonlyDataset} from "@synvista-experiment/rust-wasm-core";
const recursive:JsonValue={nested:[()=>1]};
const required:GenomeAssembly={id:"a"};
declare const snapshot:ReadonlyDataset;snapshot.features[0].start=1;void recursive;void required;\n`,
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
run("installed-positive-types", process.execPath, [
  join(root, "node_modules/typescript/bin/tsc"),
  "-p",
  "tsconfig.json",
  "--listFiles",
]);
await writeFile(
  join(destination, "tsconfig.negative.json"),
  JSON.stringify({ ...typeConfig, files: ["consumer-negative.ts"] }),
);
const negative = run("installed-unsuppressed-negative-types", process.execPath, [
  join(root, "node_modules/typescript/bin/tsc"),
  "-p",
  "tsconfig.negative.json",
]);
negative.expectedErrorsObserved =
  negative.exitCode === 1 &&
  (negative.stdout.match(/error TS/g) ?? []).length >= 3 &&
  /read-only/.test(negative.stdout) &&
  /accession/.test(negative.stdout);
await writeFile(
  join(destination, "tsconfig.source.json"),
  JSON.stringify({
    compilerOptions: typeConfig.compilerOptions,
    include: ["node_modules/@synvista-experiment/rust-wasm-core/src/**/*.ts"],
    exclude: [],
  }),
);
run("installed-direct-source-types", process.execPath, [
  join(root, "node_modules/typescript/bin/tsc"),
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
    "google-chrome",
    ["--headless", "--no-sandbox", `--user-data-dir=${join(destination, "chrome-profile")}`],
  ],
  [
    "firefox-installed",
    process.env.CO_FIREFOX ?? "firefox",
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
])
  hashes[file] = sha256(await readFile(join(destination, file)));

const runtimeIdentities = [];
for (const [id, executable] of [
  ["node", process.execPath],
  ["bun", "bun"],
  ["chrome", "/opt/google/chrome/chrome"],
  ["firefox", process.env.CO_FIREFOX ?? "firefox"],
]) {
  let path = null;
  for (const candidate of isAbsolute(executable)
    ? [executable]
    : (process.env.PATH ?? "").split(delimiter).map((directory) => join(directory, executable))) {
    try {
      path = await realpath(candidate);
      await readFile(path);
      break;
    } catch {
      path = null;
    }
  }
  const version = path
    ? spawnSync(path, ["--version"], { encoding: "utf8", timeout: 10_000 })
    : null;
  runtimeIdentities.push({
    id,
    path,
    executableSha256: path ? sha256(await readFile(path)) : null,
    version: version?.stdout?.trim() ?? null,
    versionStderr: version?.stderr?.trim() ?? null,
  });
}

const receipt = {
  date: new Date().toISOString(),
  scope: "CO-B correctness/package/host qualification; no comparative performance conclusion",
  tarball,
  tarballSha256: sha256(await readFile(tarball)),
  packFiles: packMetadata.files.map(({ path, size }) => ({ path, size })),
  installedWasmSha256: hashes["installed-dist/core.wasm"],
  directAndPackedSameWasm: true,
  receipts,
  hashes,
  runtimeIdentities,
  loader: {
    package: "independent offline install; identical tarball for Node/Bun/browser packed lanes",
    directTs: "Bun loads the installed package's src/index.ts and the same dist/core.wasm bytes",
    browser: "loopback HTTP ESM and application/wasm; fresh browser profiles",
    caches: "fresh runtime/process; no OS-cache/JIT-cold claim; no forced GC",
  },
  nativeSafari: {
    status: "unavailable",
    reason: "No native macOS Safari host is available on this Linux execution host.",
    handoff: {
      command: `CO_SAFARI_HANDOFF=${tarball} npm run qualify:hosts -- <exclusive-directory>`,
      tarballSha256: sha256(await readFile(tarball)),
      wasmSha256: sha256(await readFile(packagedWasm)),
      warning: "Run on recorded macOS with native Safari; Linux WebKit is not evidence.",
    },
  },
  finalMeasurement: false,
};
await writeFile(join(destination, "qualification.json"), JSON.stringify(receipt, null, 2) + "\n", {
  flag: "wx",
});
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
const failed = receipts.some((receipt) =>
  receipt.id === "installed-unsuppressed-negative-types"
    ? !receipt.expectedErrorsObserved
    : receipt.ok !== undefined
      ? receipt.ok !== true
      : receipt.exitCode !== 0,
);
process.exitCode = failed ? 1 : 0;
