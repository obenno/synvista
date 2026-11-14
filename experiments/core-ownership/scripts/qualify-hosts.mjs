import { spawnSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { cp, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { join, resolve, extname, delimiter, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(process.argv[2] ?? join(root, ".local/installed-01"));
await mkdir(destination); // Exclusive evidence namespace; never overwrite.
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const receipts = [];
function run(id, command, args, cwd = destination) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const receipt = {
    id,
    command: [command, ...args],
    cwd,
    exitCode: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    signal: result.signal,
    error: result.error?.message ?? null,
  };
  receipts.push(receipt);
  return receipt;
}
const packed = run("pack", "npm", ["pack", "--json", "--pack-destination", destination], root);
if (packed.exitCode !== 0) throw new Error("Experimental pack failed");
const tarball = join(destination, JSON.parse(packed.stdout)[0].filename);
await writeFile(join(destination, "package.json"), '{"private":true,"type":"module"}\n');
const installed = run("independent-install", "npm", [
  "install",
  "--offline",
  "--ignore-scripts",
  "--no-audit",
  tarball,
]);
if (installed.exitCode !== 0) throw new Error("Independent installation failed");
await cp(join(root, "consumers"), join(destination, "consumers"), { recursive: true });
await mkdir(join(destination, "test"));
for (const file of ["fixtures.mjs", "oracle.mjs"])
  await cp(join(root, "test", file), join(destination, "test", file));
await writeFile(
  join(destination, "run.mjs"),
  'import * as core from "@synvista-experiment/core-ownership"; import {qualify} from "./consumers/corpus.mjs"; console.log(JSON.stringify(qualify(core)));\n',
);
await writeFile(
  join(destination, "run.ts"),
  'import * as core from "./node_modules/@synvista-experiment/core-ownership/src/index.ts"; import {qualify} from "./consumers/corpus.mjs"; console.log(JSON.stringify(qualify(core)));\n',
);
run("node-packed-esm", process.execPath, ["run.mjs"]);
run("bun-packed-esm", "bun", ["run", "run.mjs"]);
run("bun-direct-ts", "bun", ["run", "run.ts"]);
await writeFile(
  join(destination, "consumer.ts"),
  'import {prepareDataset, selectRegions, type GenomeAssembly, type JsonValue} from "@synvista-experiment/core-ownership"; const optional: GenomeAssembly = {id:"a",accession:null,label:undefined}; const json: JsonValue = {deep:[null,{x:true}]}; const result = prepareDataset(json); if(result.ok){ const id: string = result.value.datasetId; }\n',
);
await writeFile(
  join(destination, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      target: "ES2022",
      lib: ["ES2022"],
      types: [],
      module: "NodeNext",
      strict: true,
      exactOptionalPropertyTypes: true,
      skipLibCheck: false,
      noEmit: true,
    },
    files: ["consumer.ts"],
  }),
);
run("installed-positive-types", process.execPath, [
  join(root, "node_modules/typescript/bin/tsc"),
  "-p",
  "tsconfig.json",
  "--listFiles",
]);
await writeFile(
  join(destination, "consumer-negative.ts"),
  'import {type JsonValue, type GenomeAssembly, prepareDataset, exportSnapshot} from "@synvista-experiment/core-ownership"; const recursive: JsonValue = {nested:[()=>1]}; const required: GenomeAssembly = {id:"a"}; const p=prepareDataset({}); if(p.ok){const s=exportSnapshot(p.value);if(s.ok)s.value.features[0].start=1;}\n',
);
const typeConfig = JSON.parse(await readFile(join(destination, "tsconfig.json"), "utf8"));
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
  (negative.stdout.match(/error TS/g) ?? []).length === 3 &&
  /read-only/.test(negative.stdout) &&
  /accession/.test(negative.stdout);
await writeFile(
  join(destination, "tsconfig.source.json"),
  JSON.stringify({
    compilerOptions: { ...typeConfig.compilerOptions, noUncheckedIndexedAccess: true },
    include: ["node_modules/@synvista-experiment/core-ownership/src/**/*.ts"],
    exclude: [],
  }),
);
run("installed-direct-source-types", process.execPath, [
  join(root, "node_modules/typescript/bin/tsc"),
  "-p",
  "tsconfig.source.json",
  "--listFiles",
]);
const packageRoot = "/node_modules/@synvista-experiment/core-ownership/dist/index.js";
await writeFile(
  join(destination, "browser.html"),
  `<!doctype html><meta charset="utf-8"><title>CO qualification</title><script type="importmap">{"imports":{"@noble/hashes/":"/node_modules/@noble/hashes/"}}</script><script type="module">import * as core from "${packageRoot}"; import {qualify} from "/consumers/corpus.mjs"; let receipt; try { receipt=qualify(core); } catch(error){receipt={ok:false,error:String(error),stack:error.stack};} document.body.textContent=JSON.stringify(receipt); await fetch('/receipt'+location.search,{method:'POST',body:JSON.stringify({...receipt,userAgent:navigator.userAgent})});</script><body>Running full corpus</body>`,
);
const reports = new Map();
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/receipt") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const handler = reports.get(url.searchParams.get("runtime"));
    if (handler) handler(JSON.parse(body));
    res.end("received");
    return;
  }
  const path = resolve(destination, "." + decodeURIComponent(url.pathname));
  if (!path.startsWith(destination + "/")) {
    res.writeHead(403);
    res.end();
    return;
  }
  try {
    const bytes = await readFile(path);
    res.setHeader("Content-Type", extname(path) === ".html" ? "text/html" : "text/javascript");
    res.end(bytes);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
for (const [id, command, args] of [
  [
    "chrome-installed",
    "google-chrome",
    [
      "--headless",
      "--no-sandbox",
      "--disable-gpu",
      `--user-data-dir=${join(destination, "chrome-profile")}`,
    ],
  ],
  [
    "firefox-installed",
    process.env.CO_FIREFOX ?? "firefox",
    ["--headless", "--no-remote", "--profile", join(destination, "firefox-profile")],
  ],
]) {
  await mkdir(join(destination, id.startsWith("chrome") ? "chrome-profile" : "firefox-profile"));
  const url = `${origin}/browser.html?runtime=${id}`;
  const result = await new Promise((resolve) => {
    let settled = false,
      stdout = "",
      stderr = "";
    const child = spawn(command, [...args, url], {
      cwd: destination,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const finish = (receipt) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reports.delete(id);
      child.kill("SIGTERM");
      resolve({
        id,
        command: [command, ...args, url],
        cwd: destination,
        ...receipt,
        stdout,
        stderr,
      });
    };
    const timeout = setTimeout(() => finish({ ok: false, reason: "qualification-timeout" }), 60000);
    child.stdout.on("data", (b) => {
      stdout += b;
    });
    child.stderr.on("data", (b) => {
      stderr += b;
    });
    child.on("error", (error) => finish({ ok: false, reason: error.message }));
    child.on("exit", (code) => {
      if (!settled) finish({ ok: false, exitCode: code, reason: "browser-exited-before-receipt" });
    });
    reports.set(id, (receipt) => finish(receipt));
  });
  receipts.push(result);
}
await new Promise((resolve) => server.close(resolve));
const hashes = {};
async function hashTree(dir, prefix) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name),
      key = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await hashTree(path, key);
    else hashes[key] = sha256(await readFile(path));
  }
}
await hashTree(
  join(destination, "node_modules/@synvista-experiment/core-ownership/src"),
  "direct-source",
);
await hashTree(
  join(destination, "node_modules/@synvista-experiment/core-ownership/dist"),
  "installed-dist",
);
await hashTree(join(destination, "consumers"), "consumers");
await hashTree(join(destination, "test"), "test");
await hashTree(join(destination, "node_modules/@noble/hashes"), "dependency-noble");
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
])
  hashes[file] = sha256(await readFile(join(destination, file)));
const runtimeIdentities = [];
for (const [id, executable] of [
  ["node", process.execPath],
  ["bun", "bun"],
  ["chrome-launcher", "google-chrome"],
  ["chrome-binary", "/opt/google/chrome/chrome"],
  ["firefox", process.env.CO_FIREFOX ?? "firefox"],
]) {
  let path = null;
  for (const candidate of isAbsolute(executable)
    ? [executable]
    : (process.env.PATH ?? "").split(delimiter).map((dir) => join(dir, executable))) {
    try {
      path = await realpath(candidate);
      await readFile(path);
      break;
    } catch {
      path = null;
    }
  }
  const version = path
    ? spawnSync(path, ["--version"], { encoding: "utf8", timeout: 10000 })
    : null;
  runtimeIdentities.push({
    id,
    path,
    executableSha256: path ? sha256(await readFile(path)) : null,
    version: version?.stdout?.trim() ?? null,
    versionStderr: version?.stderr?.trim() ?? null,
    hashScope: "one executable/launcher, not entire installation",
  });
}
const receipt = {
  date: new Date().toISOString(),
  scope: "qualification only; no performance/adoption conclusion",
  tarball,
  tarballSha256: sha256(await readFile(tarball)),
  nodeExecutable: await realpath(process.execPath),
  nodeSha256: sha256(await readFile(process.execPath)),
  receipts,
  hashes,
  runtimeIdentities,
  loader: {
    package: "independent offline install; identical tarball for all packed lanes",
    directTs: "Bun loads installed tarball src/index.ts; same package dependency",
    browser: "loopback HTTP ESM with import map for pinned noble; fresh browser profiles",
    caches: "fresh runtime/process; no OS/cache/JIT cold claim, no forced GC",
    timing: "correctness corpus only, no measured adoption result",
  },
  sourceHeadAtRun: spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).stdout.trim(),
  sourceWorktreeAtRun: spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" })
    .stdout,
  nativeSafari: {
    status: "unavailable",
    reason: "Maintainer: no native Safari host available, November 13 2026",
  },
  finalMeasurement: false,
};
await writeFile(join(destination, "qualification.json"), JSON.stringify(receipt, null, 2) + "\n", {
  flag: "wx",
});
console.log(
  JSON.stringify({
    receipt: join(destination, "qualification.json"),
    lanes: receipts.map((r) => ({ id: r.id, exitCode: r.exitCode, ok: r.ok })),
  }),
);
const failed = receipts.some((r) =>
  r.id === "installed-unsuppressed-negative-types"
    ? !r.expectedErrorsObserved
    : r.exitCode !== undefined
      ? r.exitCode !== 0
      : r.ok !== true,
);
process.exitCode = failed ? 1 : 0;
