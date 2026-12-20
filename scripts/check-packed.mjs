import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox } from "@playwright/test";
import { build as viteBuild } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const tscBin = join(root, "node_modules/typescript/bin/tsc");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const EXPECTED_CORE_SCHEMAS = [
  "annotation-feature",
  "block-id",
  "block-selection",
  "circular-geometry",
  "circular-layout-options",
  "dataset",
  "dataset-reference",
  "dataset-summary",
  "density-geometry",
  "density-layout-options",
  "diagnostic",
  "dotplot-geometry",
  "dotplot-layout-options",
  "feature-ref",
  "layout-options",
  "micro-geometry",
  "micro-layout-options",
  "one-best-hit-reduction",
  "one-best-hit-request",
  "parallel-geometry",
  "region-request",
  "region-selection",
  "validation-result",
].map((name) => `schemas/${name}.schema.json`);

function runNpm(args, cwd) {
  return execFileSync("npm", args, { cwd, encoding: "utf8" });
}

function runNode(args, cwd) {
  execFileSync(process.execPath, args, { cwd, stdio: "inherit" });
}

async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return {
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

function assertDistSourceMaps(pack, pkgName) {
  const paths = new Set(pack.files.map((f) => f.path));
  assert.ok(paths.has("dist/index.js"), `${pkgName}: missing dist/index.js`);
  assert.ok(paths.has("dist/index.js.map"), `${pkgName}: missing dist/index.js.map`);
  assert.ok(paths.has("dist/index.d.ts"), `${pkgName}: missing dist/index.d.ts`);
  assert.ok(paths.has("dist/index.d.ts.map"), `${pkgName}: missing dist/index.d.ts.map`);

  for (const filePath of paths) {
    if (filePath.startsWith("dist/") && filePath.endsWith(".js")) {
      assert.ok(paths.has(`${filePath}.map`), `${pkgName}: missing source map for ${filePath}`);
    }
    if (filePath.startsWith("dist/") && filePath.endsWith(".d.ts")) {
      assert.ok(
        paths.has(`${filePath}.map`),
        `${pkgName}: missing declaration map for ${filePath}`,
      );
    }
  }
}

function assertCorePackInventory(pack) {
  const paths = new Set(pack.files.map((f) => f.path));
  for (const { path } of pack.files) {
    if (!/^(dist\/|src\/(?!schema\/)|schemas\/|package\.json$|README\.md$|LICENSE$)/.test(path)) {
      throw new Error(`Unexpected file in @synvista/core tarball: ${path}`);
    }
  }
  assertDistSourceMaps(pack, "@synvista/core");
  for (const schemaPath of EXPECTED_CORE_SCHEMAS) {
    assert.ok(paths.has(schemaPath), `@synvista/core: missing shipped schema ${schemaPath}`);
  }
}

function assertBrowserPackInventory(pack) {
  for (const { path } of pack.files) {
    if (!/^(dist\/|src\/|package\.json$|README\.md$|LICENSE$)/.test(path)) {
      throw new Error(`Unexpected file in @synvista/browser tarball: ${path}`);
    }
  }
  assertDistSourceMaps(pack, "@synvista/browser");
}

async function assertRealInstalledDirs(consumerDir, packages) {
  for (const pkg of packages) {
    const installedPath = join(consumerDir, "node_modules", ...pkg.split("/"));
    const stats = await lstat(installedPath);
    assert.equal(stats.isSymbolicLink(), false, `${pkg} in ${consumerDir} must not be a symlink`);
    assert.equal(
      stats.isDirectory(),
      true,
      `${pkg} in ${consumerDir} must be an installed directory`,
    );
  }
}

/**
 * Serve static files from `distDir` on `127.0.0.1:0` with strict root-boundary path checks.
 * @param {string} distDir
 * @returns {Promise<{ url: string; close: () => Promise<void> }>}
 */
export async function startStaticServer(distDir) {
  const rootResolved = resolve(distDir);
  const server = createServer(async (req, res) => {
    try {
      let reqPath;
      try {
        reqPath = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
      } catch {
        res.statusCode = 400;
        res.end("Bad Request");
        return;
      }
      const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
      const safePath = resolve(rootResolved, rel);
      if (safePath !== rootResolved && !safePath.startsWith(rootResolved + sep)) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
      }
      const data = await readFile(safePath);
      res.setHeader("Content-Type", MIME_TYPES[extname(safePath)] ?? "application/octet-stream");
      res.statusCode = 200;
      res.end(data);
    } catch {
      res.statusCode = 404;
      res.end("Not Found");
    }
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", () => resolveListen());
  });
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}/`,
    close: () => new Promise((resolveClose) => server.close(() => resolveClose())),
  };
}

/**
 * Build the independent browser-bundler consumer from packed `.tgz` tarballs.
 * Accepts optional pre-packed `{ coreTgz, browserTgz, consumerDir }`; otherwise creates
 * a disposable temp workspace, packs both workspaces, installs, typechecks, and Vite-builds.
 * @param {{ coreTgz?: string; browserTgz?: string; consumerDir?: string; prefix?: string }} [options]
 */
export async function buildPackedBrowserConsumer(options = {}) {
  const ownsWorkRoot = !options.coreTgz || !options.browserTgz || !options.consumerDir;
  const workRoot = ownsWorkRoot
    ? await mkdtemp(join(tmpdir(), options.prefix ?? "synvista-packed-browser-"))
    : null;
  const consumerDir = options.consumerDir ?? join(workRoot, "browser-bundler");
  let coreTgz = options.coreTgz;
  let browserTgz = options.browserTgz;
  let tarballs = null;

  try {
    await mkdir(consumerDir, { recursive: true });
    if (!coreTgz || !browserTgz) {
      const tarballsDir = join(workRoot, "tarballs");
      await mkdir(tarballsDir, { recursive: true });
      const [corePack] = JSON.parse(
        runNpm(
          ["pack", "--workspace=@synvista/core", "--pack-destination", tarballsDir, "--json"],
          root,
        ),
      );
      const [browserPack] = JSON.parse(
        runNpm(
          ["pack", "--workspace=@synvista/browser", "--pack-destination", tarballsDir, "--json"],
          root,
        ),
      );
      assertCorePackInventory(corePack);
      assertBrowserPackInventory(browserPack);
      coreTgz = join(tarballsDir, corePack.filename);
      browserTgz = join(tarballsDir, browserPack.filename);
      tarballs = {
        core: { filename: corePack.filename, ...(await sha256File(coreTgz)) },
        browser: { filename: browserPack.filename, ...(await sha256File(browserTgz)) },
      };
    }

    await cp(join(root, "scripts/packed-consumers/browser-bundler"), consumerDir, {
      recursive: true,
    });
    await writeFile(
      join(consumerDir, "package.json"),
      JSON.stringify(
        {
          private: true,
          type: "module",
          dependencies: {
            "@synvista/core": `file:${coreTgz}`,
            "@synvista/browser": `file:${browserTgz}`,
          },
          overrides: {
            "@synvista/core": `file:${coreTgz}`,
          },
        },
        null,
        2,
      ) + "\n",
    );
    runNpm(
      [
        "install",
        "--ignore-scripts",
        "--omit=dev",
        "--workspaces=false",
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
      ],
      consumerDir,
    );
    await assertRealInstalledDirs(consumerDir, ["@synvista/core", "@synvista/browser"]);
    runNode([tscBin, "-p", "tsconfig.json"], consumerDir);

    const distDir = join(consumerDir, "dist");
    await viteBuild({
      root: consumerDir,
      configFile: false,
      base: "./",
      build: {
        outDir: distDir,
        emptyOutDir: true,
      },
      logLevel: "silent",
    });

    return {
      distDir,
      tarballs,
      cleanup: async () => {
        if (workRoot) {
          await rm(workRoot, { recursive: true, force: true }).catch(() => {});
        }
      },
    };
  } catch (err) {
    if (workRoot) {
      await rm(workRoot, { recursive: true, force: true }).catch(() => {});
    }
    throw err;
  }
}

/**
 * Validate `window.__packedConsumerResult` returned by the packed browser-bundler consumer.
 * Returns a list of failure strings (and throws an AssertionError unless `throwOnFailure: false`).
 * @param {Record<string, any>} result
 * @param {{ label?: string; requireWebgl2?: boolean; throwOnFailure?: boolean }} [options]
 * @returns {string[]}
 */
export function assertPackedBrowserConsumerResult(result, options = {}) {
  const { label = "browser", requireWebgl2 = false, throwOnFailure = true } = options;
  const failures = [];

  if (!result || typeof result !== "object") {
    failures.push(`${label}: missing packed consumer result`);
  } else {
    if (result.ok !== true) {
      failures.push(`${label}: packed browser consumer failed: ${String(result.error)}`);
    }
    if (requireWebgl2 && result.webgl2Supported !== true) {
      failures.push(`${label}: webgl2Supported expected true`);
    }
    const expectWebgl = requireWebgl2 || Boolean(result.webgl2Supported);
    const expectedAutoBackend = expectWebgl ? "pixi-webgl" : "canvas2d";
    if (result.autoBackend !== expectedAutoBackend) {
      failures.push(
        `${label}: expected ${expectedAutoBackend} (webgl2Supported=${String(result.webgl2Supported)}, got ${String(result.autoBackend)})`,
      );
    }
    if (result.canvasBackend !== "canvas2d") {
      failures.push(`${label}: forced canvas backend must be canvas2d`);
    }
    if (result.autoWidthBeforeResize !== 600 || result.autoWidthAfterResize !== 480) {
      failures.push(
        `${label}: expected auto resize 600->480 (got ${String(result.autoWidthBeforeResize)}->${String(result.autoWidthAfterResize)})`,
      );
    }
    if (result.canvasWidthBeforeResize !== 600 || result.canvasWidthAfterResize !== 480) {
      failures.push(
        `${label}: expected canvas resize 600->480 (got ${String(result.canvasWidthBeforeResize)}->${String(result.canvasWidthAfterResize)})`,
      );
    }
    const expectedAutoEvents = JSON.stringify([
      { blockId: "blk-1", revision: "r1", reason: "api" },
      { blockId: "blk-1", revision: "r2", reason: "revision-refresh" },
    ]);
    const actualAutoEvents = JSON.stringify(
      (result.autoEvents ?? []).map((e) => ({
        blockId: e.blockId,
        revision: e.revision,
        reason: e.reason,
      })),
    );
    if (actualAutoEvents !== expectedAutoEvents) {
      failures.push(`${label}: unexpected auto chart events (${actualAutoEvents})`);
    }
    const expectedCanvasEvents = JSON.stringify([
      { blockId: "blk-2", revision: "r1", reason: "api" },
      { blockId: "blk-2", revision: "r2", reason: "revision-refresh" },
    ]);
    const actualCanvasEvents = JSON.stringify(
      (result.canvasEvents ?? []).map((e) => ({
        blockId: e.blockId,
        revision: e.revision,
        reason: e.reason,
      })),
    );
    if (actualCanvasEvents !== expectedCanvasEvents) {
      failures.push(`${label}: unexpected canvas chart events (${actualCanvasEvents})`);
    }
    if (result.chartAStateAfterDispose !== "disposed") {
      failures.push(`${label}: chartAStateAfterDispose=${String(result.chartAStateAfterDispose)}`);
    }
    if (result.chartBStateDuringADispose !== "ready") {
      failures.push(
        `${label}: chartBStateDuringADispose=${String(result.chartBStateDuringADispose)}`,
      );
    }
    if (result.chartBStateAfterDispose !== "disposed") {
      failures.push(`${label}: chartBStateAfterDispose=${String(result.chartBStateAfterDispose)}`);
    }
    if (result.summaryBlockCount !== 2) {
      failures.push(`${label}: summaryBlockCount=${String(result.summaryBlockCount)}`);
    }
    if (result.m3?.coreOk !== true) {
      failures.push(`${label}: m3.coreOk expected true (got ${String(result.m3?.coreOk)})`);
    }
    for (const view of ["parallel", "circular", "density", "micro", "dotplot"]) {
      const exportReport = result.m3?.exports?.[view];
      if (!exportReport || exportReport.svgOk !== true || exportReport.pngOk !== true) {
        failures.push(
          `${label}: m3.exports.${view} failed (${JSON.stringify(exportReport ?? null)})`,
        );
      }
    }
    if (result.m3?.circularBackend !== expectedAutoBackend) {
      failures.push(
        `${label}: m3.circularBackend expected ${expectedAutoBackend} (got ${String(result.m3?.circularBackend)})`,
      );
    }
    if (result.m3?.densityBackend !== expectedAutoBackend) {
      failures.push(
        `${label}: m3.densityBackend expected ${expectedAutoBackend} (got ${String(result.m3?.densityBackend)})`,
      );
    }
    if (result.m3?.microBackend !== expectedAutoBackend) {
      failures.push(
        `${label}: m3.microBackend expected ${expectedAutoBackend} (got ${String(result.m3?.microBackend)})`,
      );
    }
    if (result.m3?.dotplotBackend !== expectedAutoBackend) {
      failures.push(
        `${label}: m3.dotplotBackend expected ${expectedAutoBackend} (got ${String(result.m3?.dotplotBackend)})`,
      );
    }
    if (result.m3?.linkDensityMicroOk !== true) {
      failures.push(`${label}: m3.linkDensityMicroOk expected true`);
    }
    if (result.m3?.linkMacroDensityMicroOk !== true) {
      failures.push(`${label}: m3.linkMacroDensityMicroOk expected true`);
    }
    if (result.m3?.downloadBlobOk !== true) {
      failures.push(`${label}: m3.downloadBlobOk expected true`);
    }
    if (result.m3?.allDisposed !== true) {
      failures.push(`${label}: m3.allDisposed expected true`);
    }
  }

  if (throwOnFailure && failures.length > 0) {
    assert.fail(failures.join("; "));
  }
  return failures;
}

async function verifyBrowserConsumerInPlaywright(url) {
  const engineReports = [];
  for (const [name, engine] of [
    ["chromium", chromium],
    ["firefox", firefox],
  ]) {
    const browser = await engine.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const pageErrors = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));
      await page.goto(url);
      await page.waitForFunction(() => Boolean(window.__packedConsumerResult), undefined, {
        timeout: 20_000,
      });
      const result = await page.evaluate(() => window.__packedConsumerResult);
      assert.deepEqual(
        pageErrors,
        [],
        `${name}: unexpected pageerror(s): ${pageErrors.join("; ")}`,
      );
      assertPackedBrowserConsumerResult(result, {
        label: name,
        requireWebgl2: name === "chromium",
      });
      engineReports.push(`${name}(auto=${result.autoBackend}, canvas=${result.canvasBackend})`);
    } finally {
      await browser.close();
    }
  }
  return engineReports;
}

async function main(argv) {
  const coreOnly = argv.includes("--core-only");
  const workRoot = await mkdtemp(
    join(tmpdir(), coreOnly ? "synvista-packed-core-" : "synvista-packed-all-"),
  );
  const tarballsDir = join(workRoot, "tarballs");
  const nodeCoreDir = join(workRoot, "node-core");

  try {
    await Promise.all([
      mkdir(tarballsDir, { recursive: true }),
      mkdir(nodeCoreDir, { recursive: true }),
    ]);

    const npmVersion = runNpm(["--version"], root).trim();
    if (coreOnly) {
      runNpm(["run", "build", "--workspace=@synvista/core", "--silent"], root);
    } else {
      runNpm(["run", "build", "--silent"], root);
    }

    const [corePack] = JSON.parse(
      runNpm(
        ["pack", "--workspace=@synvista/core", "--pack-destination", tarballsDir, "--json"],
        root,
      ),
    );
    assertCorePackInventory(corePack);
    const coreTgz = join(tarballsDir, corePack.filename);
    const coreHash = await sha256File(coreTgz);

    console.log(
      `Environment: Node ${process.version}, npm ${npmVersion}, ${process.platform}/${process.arch}`,
    );
    console.log(
      `Tarball @synvista/core:    ${corePack.filename} (${coreHash.bytes} bytes) sha256=${coreHash.sha256}`,
    );

    // 1. DOM-free NodeNext TypeScript & host-free runtime consumer for @synvista/core
    await cp(join(root, "scripts/core-consumer"), nodeCoreDir, { recursive: true });
    await writeFile(
      join(nodeCoreDir, "package.json"),
      JSON.stringify(
        {
          private: true,
          type: "module",
          dependencies: {
            "@synvista/core": `file:${coreTgz}`,
          },
        },
        null,
        2,
      ) + "\n",
    );
    runNpm(
      [
        "install",
        "--ignore-scripts",
        "--omit=dev",
        "--workspaces=false",
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
      ],
      nodeCoreDir,
    );
    await assertRealInstalledDirs(nodeCoreDir, ["@synvista/core"]);
    runNode([tscBin, "-p", "tsconfig.json"], nodeCoreDir);
    runNode(["runtime.mjs"], nodeCoreDir);
    console.log(
      "Consumer 1 PASS: DOM-free NodeNext TypeScript + host-free @synvista/core runtime.",
    );

    if (coreOnly) {
      return;
    }

    const [browserPack] = JSON.parse(
      runNpm(
        ["pack", "--workspace=@synvista/browser", "--pack-destination", tarballsDir, "--json"],
        root,
      ),
    );
    assertBrowserPackInventory(browserPack);
    const browserTgz = join(tarballsDir, browserPack.filename);
    const browserHash = await sha256File(browserTgz);
    console.log(
      `Tarball @synvista/browser: ${browserPack.filename} (${browserHash.bytes} bytes) sha256=${browserHash.sha256}`,
    );

    // 2. Bare Node ESM import of BOTH @synvista/core and @synvista/browser without browser globals
    const nodeBothDir = join(workRoot, "node-both");
    await mkdir(nodeBothDir, { recursive: true });
    await cp(join(root, "scripts/packed-consumers/node-both"), nodeBothDir, { recursive: true });
    await writeFile(
      join(nodeBothDir, "package.json"),
      JSON.stringify(
        {
          private: true,
          type: "module",
          dependencies: {
            "@synvista/core": `file:${coreTgz}`,
            "@synvista/browser": `file:${browserTgz}`,
          },
          overrides: {
            "@synvista/core": `file:${coreTgz}`,
          },
        },
        null,
        2,
      ) + "\n",
    );
    runNpm(
      [
        "install",
        "--ignore-scripts",
        "--omit=dev",
        "--workspaces=false",
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
      ],
      nodeBothDir,
    );
    await assertRealInstalledDirs(nodeBothDir, ["@synvista/core", "@synvista/browser"]);
    runNode(["runtime.mjs"], nodeBothDir);
    console.log(
      "Consumer 2 PASS: Bare Node ESM import of @synvista/core + @synvista/browser without browser globals.",
    );

    // 3. Browser bundler TypeScript consumer + Vite production build + Playwright verification
    const browserBundlerDir = join(workRoot, "browser-bundler");
    const built = await buildPackedBrowserConsumer({
      coreTgz,
      browserTgz,
      consumerDir: browserBundlerDir,
    });
    const server = await startStaticServer(built.distDir);
    try {
      const engineReports = await verifyBrowserConsumerInPlaywright(server.url);
      console.log(
        `Consumer 3 PASS: Browser bundler TS (skipLibCheck=false) + Vite build + Playwright [${engineReports.join(", ")}].`,
      );
    } finally {
      await server.close();
    }
  } finally {
    await rm(workRoot, { recursive: true, force: true });
  }
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  await main(process.argv.slice(2));
}
