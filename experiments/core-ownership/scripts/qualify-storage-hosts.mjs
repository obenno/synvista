import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile, cp, realpath, readdir } from "node:fs/promises";
import { join, resolve, extname, delimiter, isAbsolute } from "node:path";
import { cpus, totalmem, release, arch } from "node:os";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(process.argv[2]);
await mkdir(destination);
const sha = (b) => createHash("sha256").update(b).digest("hex"),
  receipts = [];
const run = (id, command, args, cwd = destination) => {
  const r = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 3 * 300000 + 60000, // three candidates plus pack/calibration overhead
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, CO_PARQUET_EXTENSION: join(root, ".local/extensions/wasm_eh.wasm") },
  });
  const receipt = {
    id,
    command: [command, ...args],
    exit: r.status,
    signal: r.signal,
    error: r.error?.message ?? null,
    stdout: r.stdout,
    stderr: r.stderr,
  };
  receipts.push(receipt);
  return receipt;
};
const pack = run("pack", "npm", ["pack", "--json", "--pack-destination", destination], root);
if (pack.exit !== 0) throw new Error("Pack failed");
const tarball = join(destination, JSON.parse(pack.stdout)[0].filename);
await writeFile(join(destination, "package.json"), '{"private":true,"type":"module"}');
if (
  run("install", "npm", ["install", "--offline", "--ignore-scripts", "--no-audit", tarball])
    .exit !== 0
)
  throw new Error("Independent install failed");
await cp(join(root, "consumers"), join(destination, "consumers"), { recursive: true });
await mkdir(join(destination, "test"));
for (const f of ["fixtures.mjs", "oracle.mjs", "session-oracle.mjs"])
  await cp(join(root, "test", f), join(destination, "test", f));
await cp(join(root, ".local/extensions/v1.4.3"), join(destination, "extensions/v1.4.3"), {
  recursive: true,
});
const imports = `import * as core from '@synvista-experiment/core-ownership';
import {createArrowCandidate} from '@synvista-experiment/core-ownership/arrow';
import {createParquetCandidate} from '@synvista-experiment/core-ownership/parquet';
import {qualifyStorage} from './consumers/storage-corpus.mjs';
import {qualify} from './consumers/corpus.mjs';
import {calibrateStorage} from './consumers/storage-calibration.mjs';`;
await writeFile(
  join(destination, "run.mjs"),
  `${imports}\nimport {createArrowFileCandidate,createParquetFileCandidate} from '@synvista-experiment/core-ownership/storage-node';const arrow=createArrowFileCandidate(),parquet=createParquetFileCandidate();const corpus={rows:qualify(core),arrow:await qualifyStorage(arrow),parquet:await qualifyStorage(parquet)};const calibration={};for(const[id,candidate]of Object.entries({rows:core,arrow,parquet}))calibration[id]=await calibrateStorage(candidate,()=>({process:process.memoryUsage(),resourceUsage:process.resourceUsage(),scope:'main-process counters; worker RSS overlaps; no summation'}));console.log(JSON.stringify({runtime:process.versions,storage:'Node/Bun compressed OS file preparation; legacy byte compatibility calibration explicitly separate',corpus,calibration}));`,
);
await writeFile(
  join(destination, "run.ts"),
  (await readFile(join(destination, "run.mjs"), "utf8")).replace(
    "from '@synvista-experiment/core-ownership';",
    "from './node_modules/@synvista-experiment/core-ownership/src/index.ts';",
  ),
);
for (const [id, cmd, file] of [
  ["node-packed", "node", "run.mjs"],
  ["bun-packed", "bun", "run.mjs"],
  ["bun-direct-ts", "bun", "run.ts"],
])
  run(id, cmd, [file]);
const positive = `import {createArrowFileCandidate,createParquetFileCandidate} from '@synvista-experiment/core-ownership/storage-node';const a=createArrowFileCandidate();const p=createParquetFileCandidate();const r=await p.prepareDataset({});if(r.ok){const s=await p.exportSnapshot(r.value);if(s.ok){const n:number=s.value.features[0]!.start;}}const ar=await a.prepareDataset({});const persisted=await a.persistFiles({},'/new-directory');if(persisted.ok){await a.loadFiles(persisted.value);}`;
await writeFile(join(destination, "positive.ts"), positive);
await writeFile(
  join(destination, "negative.ts"),
  positive +
    `if(r.ok){const s=await p.exportSnapshot(r.value);if(s.ok)s.value.features[0]!.start=2;} const invalid: string = ar.ok;`,
);
for (const name of ["positive", "negative"]) {
  await writeFile(
    join(destination, `${name}.json`),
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
      files: [`${name}.ts`],
    }),
  );
  const r = run(`${name}-declarations`, process.execPath, [
    join(root, "node_modules/typescript/bin/tsc"),
    "-p",
    `${name}.json`,
  ]);
  r.expected =
    name === "positive"
      ? r.exit === 0
      : r.exit === 1 && (r.stdout.match(/error TS/g) ?? []).length === 2;
}
await writeFile(
  join(destination, "source.json"),
  JSON.stringify({
    compilerOptions: {
      target: "ES2022",
      lib: ["ES2022"],
      types: [],
      module: "NodeNext",
      strict: true,
      exactOptionalPropertyTypes: true,
      noUncheckedIndexedAccess: true,
      skipLibCheck: false,
      noEmit: true,
    },
    include: ["node_modules/@synvista-experiment/core-ownership/src/**/*.ts"],
    exclude: [],
  }),
);
run("source-declarations", process.execPath, [
  join(root, "node_modules/typescript/bin/tsc"),
  "-p",
  "source.json",
]);
const prefix = "/node_modules/@synvista-experiment/core-ownership";
const maps = {
  "@synvista-experiment/core-ownership": prefix + "/dist/index.js",
  "@synvista-experiment/core-ownership/arrow": prefix + "/adapters/arrow.mjs",
  "@synvista-experiment/core-ownership/parquet": prefix + "/adapters/parquet.mjs",
  "@synvista-experiment/core-ownership/duckdb-browser": prefix + "/adapters/duckdb-browser.mjs",
  "@noble/hashes/": "/node_modules/@noble/hashes/",
  "apache-arrow": "/node_modules/apache-arrow/Arrow.dom.mjs",
  "@duckdb/duckdb-wasm": "/node_modules/@duckdb/duckdb-wasm/dist/duckdb-browser.mjs",
  tslib: "/node_modules/tslib/tslib.es6.mjs",
  flatbuffers: "/node_modules/flatbuffers/mjs/flatbuffers.js",
};
await writeFile(
  join(destination, "browser.html"),
  `<!doctype html><meta charset="utf-8"><script type="importmap">${JSON.stringify({ imports: maps })}</script><script type="module" src="/browser.mjs"></script><body>Running qualification</body>`,
);
await writeFile(
  join(destination, "browser.mjs"),
  `${imports}\nimport {openDatabase} from '@synvista-experiment/core-ownership/duckdb-browser';let r;try{const arrow=createArrowCandidate(),parquet=createParquetCandidate(openDatabase);r={ok:true,rows:qualify(core),arrow:await qualifyStorage(arrow),parquet:await qualifyStorage(parquet),calibration:{}};for(const[id,candidate]of Object.entries({rows:core,arrow,parquet}))r.calibration[id]=await calibrateStorage(candidate,()=>performance.memory?{usedJSHeapSize:performance.memory.usedJSHeapSize,totalJSHeapSize:performance.memory.totalJSHeapSize,scope:'main renderer managed heap only; excludes worker/native/OS; approximate'}:{unavailable:true,reason:'no exposed JS heap counter'});}catch(e){r={ok:false,error:String(e),stack:e.stack};}document.body.textContent=JSON.stringify(r);await fetch('/receipt'+location.search,{method:'POST',body:JSON.stringify({...r,userAgent:navigator.userAgent})});`,
);
const handlers = new Map(),
  requests = [];
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  if (u.pathname === "/receipt") {
    let b = "";
    for await (const part of req) b += part;
    handlers.get(u.searchParams.get("host"))?.(JSON.parse(b));
    res.end("ok");
    return;
  }
  const p = resolve(destination, "." + decodeURIComponent(u.pathname));
  if (!p.startsWith(destination + "/")) {
    res.writeHead(403).end();
    return;
  }
  try {
    let bytes;
    try {
      bytes = await readFile(p);
    } catch (e) {
      if (!extname(p)) bytes = await readFile(p + ".js");
      else throw e;
    }
    res.setHeader(
      "Content-Type",
      extname(p) === ".wasm"
        ? "application/wasm"
        : extname(p) === ".html"
          ? "text/html"
          : "text/javascript",
    );
    res.end(bytes);
  } catch {
    requests.push(u.pathname);
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
try {
  for (const [id, exe, args] of process.argv.includes("--server-only")
    ? []
    : [
        [
          "chrome",
          "google-chrome",
          ["--headless", "--no-sandbox", `--user-data-dir=${join(destination, "chrome-profile")}`],
        ],
        [
          "firefox",
          process.env.CO_FIREFOX ?? "/snap/firefox/current/usr/lib/firefox/firefox",
          ["--headless", "--no-remote", "--profile", join(destination, "firefox-profile")],
        ],
      ]) {
    await mkdir(join(destination, `${id}-profile`));
    const url = `http://127.0.0.1:${server.address().port}/browser.html?host=${id}`;
    const r = await new Promise((resolve) => {
      let settled = false,
        stderr = "";
      const child = spawn(exe, [...args, url]);
      const timer = setTimeout(() => finish({ ok: false, error: "host timeout" }), 300000);
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        handlers.delete(id);
        child.kill("SIGTERM");
        resolve({ id, ...result, stderr, command: [exe, ...args, url] });
      };
      handlers.set(id, finish);
      child.stderr.on("data", (b) => (stderr += b));
      child.on("error", (e) => finish({ ok: false, error: String(e) }));
      child.on("exit", (code) => finish({ ok: false, error: `exit ${code}` }));
    });
    receipts.push(r);
  }
} finally {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
const hashes = {};
async function inventory(path, prefix) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const p = join(path, entry.name);
    if (entry.isDirectory()) await inventory(p, `${prefix}/${entry.name}`);
    else hashes[`${prefix}/${entry.name}`] = sha(await readFile(p));
  }
}
for (const part of ["src", "dist", "adapters"])
  await inventory(
    join(destination, "node_modules/@synvista-experiment/core-ownership", part),
    part,
  );
for (const part of ["consumers", "test"]) await inventory(join(destination, part), part);
await inventory(join(destination, "node_modules/@duckdb/duckdb-wasm/dist"), "duckdb-dist");
for (const dependency of [
  "apache-arrow",
  "apache-arrow-ipc",
  "lz4js",
  "json-with-bigint",
  "flatbuffers",
  "tslib",
])
  await inventory(join(destination, "node_modules", dependency), `dependencies/${dependency}`);
for (const file of [
  "package-lock.json",
  "run.mjs",
  "run.ts",
  "browser.mjs",
  "positive.ts",
  "negative.ts",
])
  hashes[file] = sha(await readFile(join(destination, file)));
hashes["qualification-runner"] = sha(await readFile(fileURLToPath(import.meta.url)));
await inventory(join(destination, "extensions"), "extensions");
const executables = [];
for (const name of [
  "node",
  "bun",
  "google-chrome",
  "/opt/google/chrome/chrome",
  process.env.CO_FIREFOX ?? "/snap/firefox/current/usr/lib/firefox/firefox",
]) {
  let found = false;
  for (const p of isAbsolute(name)
    ? [name]
    : (process.env.PATH ?? "").split(delimiter).map((dir) => join(dir, name))) {
    try {
      const path = await realpath(p),
        bytes = await readFile(path),
        v = spawnSync(path, ["--version"], { encoding: "utf8", timeout: 10000 });
      executables.push({
        name,
        path,
        sha256: sha(bytes),
        version: v.stdout.trim(),
        hashScope: "resolved executable; launcher and Chrome engine separately named",
      });
      found = true;
      break;
    } catch {
      /* Try PATH entry. */
    }
  }
  if (!found) executables.push({ name, status: "unavailable" });
}
const report = {
  date: new Date().toISOString(),
  receipts,
  missingRequests: requests,
  tarballSha256: sha(await readFile(tarball)),
  hashes,
  executables,
  machine: {
    arch: arch(),
    release: release(),
    cpus: cpus(),
    totalmem: totalmem(),
    meminfo: await readFile("/proc/meminfo", "utf8"),
    loadavg: await readFile("/proc/loadavg", "utf8"),
    power: "uncontrolled",
  },
  nativeSafari: {
    status: "unavailable",
    reason: "Linux execution host; native macOS host not provided",
  },
  browserDisk: {
    status: "separately-qualified",
    reason:
      "This runner covers installed Node/Bun/source/declarations and optional legacy browser compatibility. Actual compressed OPFS qualification uses qualify-opfs.mjs with separate receipts.",
  },
  fullMatrixQualified: false,
  finalMeasurement: false,
};
await writeFile(join(destination, "qualification.json"), JSON.stringify(report, null, 2));
console.log(
  JSON.stringify({
    destination,
    receipts: receipts.map((r) => ({ id: r.id, exit: r.exit, ok: r.ok, expected: r.expected })),
    missingRequests: requests,
  }),
);
if (
  receipts.some(
    (r) =>
      r.expected === false ||
      (r.expected === undefined && (r.exit !== undefined ? r.exit !== 0 : !r.ok)),
  )
)
  process.exitCode = 1;
