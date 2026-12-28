#!/usr/bin/env node
/**
 * Portable M5-T05 Native Browser Qualification Server (Linux / Windows / macOS).
 *
 * Loads the exact published SynVista v0.1.0 browser bundle and example dataset
 * either from verified local release tarballs (`--tarballs <dir>`) or from a
 * clean temporary `npm install @synvista/core@0.1.0 @synvista/browser@0.1.0`.
 *
 * Usage:
 *   node tools/qualification/m5-t05/qualify.mjs [--tarballs <dir>] [--out <dir>] [--port <n>] [--shiny]
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../../..");

export const V010_EXPECTED_SHA256 = Object.freeze({
  "synvista-core-0.1.0.tgz": "013a80405f09ad94e3db3fbcf74785bc248543fa6451bbc8beb2da28b63d6a66",
  "synvista-browser-0.1.0.tgz": "c3b8160058776a207f1c2e46e5e3d3568c87e71b874ae849f81691d601237238",
  "synvista_0.1.0.tar.gz": "b3183a37bc241ff7c32673bbb5712040f056322a007a85aa4f6216d52aa7fe6c",
});

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function runCommand(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  });
}

function extractTarFile(tgzPath, innerPath) {
  const tarCmd = process.platform === "win32" ? "tar.exe" : "tar";
  return execFileSync(tarCmd, ["-xOzf", tgzPath, innerPath], {
    maxBuffer: 32 * 1024 * 1024,
  });
}

export async function loadV010Assets({ tarballsDir = null, version = "0.1.0" } = {}) {
  if (tarballsDir) {
    const resolved = path.resolve(tarballsDir);
    const coreTgz = path.join(resolved, `synvista-core-${version}.tgz`);
    const browserTgz = path.join(resolved, `synvista-browser-${version}.tgz`);
    if (!existsSync(coreTgz) || !existsSync(browserTgz)) {
      throw new Error(`Missing v${version} tarballs in ${resolved}`);
    }
    const coreHash = sha256(await readFile(coreTgz));
    const browserHash = sha256(await readFile(browserTgz));
    if (version === "0.1.0") {
      if (coreHash !== V010_EXPECTED_SHA256["synvista-core-0.1.0.tgz"]) {
        throw new Error(`@synvista/core tarball SHA-256 mismatch: ${coreHash}`);
      }
      if (browserHash !== V010_EXPECTED_SHA256["synvista-browser-0.1.0.tgz"]) {
        throw new Error(`@synvista/browser tarball SHA-256 mismatch: ${browserHash}`);
      }
    }
    const bundleBytes = extractTarFile(browserTgz, "package/dist/bundle/synvista-browser.js");
    const datasetBytes = extractTarFile(coreTgz, "package/examples/linked-inversion.json");
    return {
      source: "verified-release-tarballs",
      version,
      coreSha256: coreHash,
      browserSha256: browserHash,
      bundleSha256: sha256(bundleBytes),
      datasetSha256: sha256(datasetBytes),
      bundleBytes,
      datasetBytes,
      cleanup: async () => {},
    };
  }

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "synvista-m5-t05-npm-"));
  await writeFile(
    path.join(tempDir, "package.json"),
    JSON.stringify({ private: true, name: "synvista-m5-t05-consumer" }, null, 2),
  );
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  runCommand(
    npmCmd,
    [
      "install",
      "--no-audit",
      "--no-fund",
      "--ignore-scripts",
      `@synvista/core@${version}`,
      `@synvista/browser@${version}`,
    ],
    { cwd: tempDir, shell: process.platform === "win32" },
  );
  const corePkg = JSON.parse(
    await readFile(path.join(tempDir, "node_modules/@synvista/core/package.json"), "utf8"),
  );
  const browserPkg = JSON.parse(
    await readFile(path.join(tempDir, "node_modules/@synvista/browser/package.json"), "utf8"),
  );
  if (corePkg.version !== version || browserPkg.version !== version) {
    throw new Error(
      `Expected v${version}, installed core=${corePkg.version} browser=${browserPkg.version}`,
    );
  }
  const bundleBytes = await readFile(
    path.join(tempDir, "node_modules/@synvista/browser/dist/bundle/synvista-browser.js"),
  );
  const datasetBytes = await readFile(
    path.join(tempDir, "node_modules/@synvista/core/examples/linked-inversion.json"),
  );
  return {
    source: "public-npm-registry",
    version,
    coreSha256: null,
    browserSha256: null,
    bundleSha256: sha256(bundleBytes),
    datasetSha256: sha256(datasetBytes),
    bundleBytes,
    datasetBytes,
    cleanup: async () => rm(tempDir, { recursive: true, force: true }),
  };
}

export async function startQualificationServer({
  tarballsDir = null,
  outDir = path.join(process.cwd(), "m5-t05-reports"),
  port = 4179,
  shinyUrl = null,
} = {}) {
  const assets = await loadV010Assets({ tarballsDir });
  const htmlBytes = await readFile(path.join(THIS_DIR, "index.html"));
  await mkdir(outDir, { recursive: true });

  const envPayload = {
    candidate: {
      tag: "v0.1.0",
      commit: "c1d4d5789dc610f1d74d5be4a8f14ed062bf6e82",
      source: assets.source,
      version: assets.version,
      coreTarballSha256: assets.coreSha256,
      browserTarballSha256: assets.browserSha256,
      bundleSha256: assets.bundleSha256,
      datasetSha256: assets.datasetSha256,
    },
    host: {
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      version: typeof os.version === "function" ? os.version() : null,
      cpuModel: os.cpus()[0]?.model ?? null,
      cpuCores: os.cpus().length,
      totalMemoryBytes: os.totalmem(),
      nodeVersion: process.version,
    },
    shinyUrl,
  };

  let latestReport = null;
  const stepLog = [];
  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && (reqUrl.pathname === "/" || reqUrl.pathname === "/index.html")) {
      stepLog.push({ t: new Date().toISOString(), http: "GET /" });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(htmlBytes);
      return;
    }
    if (req.method === "GET" && reqUrl.pathname === "/synvista-browser.js") {
      stepLog.push({ t: new Date().toISOString(), http: "GET /synvista-browser.js" });
      res.writeHead(200, { "content-type": "application/javascript; charset=utf-8" });
      res.end(assets.bundleBytes);
      return;
    }
    if (req.method === "GET" && reqUrl.pathname === "/dataset.json") {
      stepLog.push({ t: new Date().toISOString(), http: "GET /dataset.json" });
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(assets.datasetBytes);
      return;
    }
    if (req.method === "GET" && reqUrl.pathname === "/api/env") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(envPayload));
      return;
    }
    if (req.method === "POST" && reqUrl.pathname === "/api/step") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      try {
        stepLog.push({
          t: new Date().toISOString(),
          ...JSON.parse(Buffer.concat(chunks).toString("utf8")),
        });
      } catch {}
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end('{"ok":true}');
      return;
    }
    if (req.method === "POST" && reqUrl.pathname === "/api/report") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks).toString("utf8");
      const report = JSON.parse(body);
      latestReport = report;
      const slug = (report.browser?.label || report.browser?.platform || process.platform)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const filename = `${process.platform}-${slug || "browser"}-${stamp}.json`;
      const savedPath = path.join(outDir, filename);
      await writeFile(savedPath, JSON.stringify(report, null, 2) + "\n", "utf8");
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, savedPath }));
      return;
    }
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const url = `http://127.0.0.1:${actualPort}/`;

  return {
    url,
    port: actualPort,
    envPayload,
    getStepLog: () => [...stepLog],
    clearStepLog: () => {
      stepLog.length = 0;
      latestReport = null;
    },
    getLatestReport: () => latestReport,
    close: async () => {
      await new Promise((r) => server.close(() => r()));
      await assets.cleanup();
    },
  };
}

function startOptionalShiny(shinyPort) {
  const appDir = path.join(REPO_ROOT, "tests/shiny-e2e");
  if (!existsSync(path.join(appDir, "app.R"))) {
    console.warn("Shiny app.R not found at tests/shiny-e2e/app.R; skipping --shiny.");
    return null;
  }
  const rCmd = process.env.SYNVISTA_RSCRIPT?.trim() || "Rscript";
  const child = spawn(
    rCmd,
    [
      "--vanilla",
      "-e",
      `shiny::runApp(${JSON.stringify(appDir)}, host='127.0.0.1', port=${shinyPort}L, launch.browser=FALSE)`,
    ],
    { stdio: "inherit" },
  );
  return {
    url: `http://127.0.0.1:${shinyPort}/`,
    stop: () => {
      try {
        child.kill();
      } catch {}
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { values } = parseArgs({
    options: {
      tarballs: { type: "string" },
      out: { type: "string" },
      port: { type: "string", default: "4179" },
      shiny: { type: "boolean", default: false },
      "shiny-port": { type: "string", default: "4180" },
    },
  });

  const shiny = values.shiny ? startOptionalShiny(Number(values["shiny-port"])) : null;
  const srv = await startQualificationServer({
    tarballsDir: values.tarballs || null,
    outDir: values.out ? path.resolve(values.out) : path.join(process.cwd(), "m5-t05-reports"),
    port: Number(values.port),
    shinyUrl: shiny?.url ?? null,
  });

  console.log(`\nSynVista v0.1.0 M5-T05 Qualification Harness running at:`);
  console.log(`  ${srv.url}`);
  console.log(`Source: ${srv.envPayload.candidate.source}`);
  console.log(`Bundle SHA-256: ${srv.envPayload.candidate.bundleSha256}`);
  if (shiny) {
    console.log(`Shiny Round-Trip App: ${shiny.url}`);
  }
  console.log(
    `\nOpen the URL in each native browser (Chrome, Firefox, Safari), run checks, complete manual checkboxes, and click "Save Report JSON".`,
  );
  console.log(`Press Ctrl+C to stop.\n`);

  const shutdown = async () => {
    shiny?.stop();
    await srv.close();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
