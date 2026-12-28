import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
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

const EXPECTED_CORE_EXAMPLES = [
  "examples/mixed-orientations.json",
  "examples/declared-vs-contained.json",
  "examples/linked-inversion.json",
  "examples/mcscan-query.bed",
  "examples/mcscan-subject.bed",
  "examples/mcscan-seed.anchors",
];

function assertCorePackInventory(pack) {
  const paths = new Set(pack.files.map((f) => f.path));
  for (const { path } of pack.files) {
    if (
      !/^(dist\/|src\/(?!schema\/)|schemas\/|examples\/|package\.json$|README\.md$|LICENSE$)/.test(
        path,
      )
    ) {
      throw new Error(`Unexpected file in @axonflux/synvista-core tarball: ${path}`);
    }
  }
  assertDistSourceMaps(pack, "@axonflux/synvista-core");
  for (const schemaPath of EXPECTED_CORE_SCHEMAS) {
    assert.ok(
      paths.has(schemaPath),
      `@axonflux/synvista-core: missing shipped schema ${schemaPath}`,
    );
  }
  for (const examplePath of EXPECTED_CORE_EXAMPLES) {
    assert.ok(
      paths.has(examplePath),
      `@axonflux/synvista-core: missing shipped example ${examplePath}`,
    );
  }
}

function assertStandardPackInventory(pack, pkgName, requiredPaths = []) {
  const paths = new Set(pack.files.map((f) => f.path));
  for (const { path } of pack.files) {
    if (!/^(dist\/|src\/|package\.json$|README\.md$|LICENSE$)/.test(path)) {
      throw new Error(`Unexpected file in ${pkgName} tarball: ${path}`);
    }
  }
  assertDistSourceMaps(pack, pkgName);
  for (const reqPath of requiredPaths) {
    assert.ok(paths.has(reqPath), `${pkgName}: missing required packed file ${reqPath}`);
  }
}

function assertBrowserPackInventory(pack) {
  assertStandardPackInventory(pack, "@axonflux/synvista-browser", [
    "dist/bundle/synvista-browser.js",
    "dist/bundle/synvista-browser.js.map",
  ]);
}

function assertMcscanPackInventory(pack) {
  assertStandardPackInventory(pack, "@axonflux/synvista-mcscan", [
    "dist/node.js",
    "dist/node.js.map",
    "dist/node.d.ts",
    "dist/node.d.ts.map",
  ]);
}

function assertShinyPackInventory(pack) {
  assertStandardPackInventory(pack, "@axonflux/synvista-shiny", [
    "dist/bundle/synvista-shiny.js",
    "dist/bundle/synvista-shiny.js.map",
  ]);
}

function assertCliPackInventory(pack) {
  assertStandardPackInventory(pack, "@axonflux/synvista-cli", [
    "dist/bin.js",
    "dist/bin.js.map",
    "dist/assets/synvista-browser.js",
    "dist/assets/synvista-browser.js.map",
  ]);
}

function assertMcpPackInventory(pack) {
  assertStandardPackInventory(pack, "@axonflux/synvista-mcp", [
    "dist/bin.js",
    "dist/bin.js.map",
    "dist/assets/synvista-browser.js",
    "dist/assets/synvista-browser.js.map",
  ]);
}

async function packWorkspace(pkgName, tarballsDir, assertInventory) {
  const [pack] = JSON.parse(
    runNpm(["pack", `--workspace=${pkgName}`, "--pack-destination", tarballsDir, "--json"], root),
  );
  assertInventory(pack);
  const tgz = join(tarballsDir, pack.filename);
  const hash = await sha256File(tgz);
  return { pack, tgz, hash };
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
 * Accepts optional pre-packed `{ coreTgz, browserTgz, shinyTgz, consumerDir }`; otherwise creates
 * a disposable temp workspace, packs workspaces, installs, typechecks, and Vite-builds.
 * @param {{ coreTgz?: string; browserTgz?: string; shinyTgz?: string; consumerDir?: string; prefix?: string }} [options]
 */
export async function buildPackedBrowserConsumer(options = {}) {
  const ownsWorkRoot =
    !options.coreTgz || !options.browserTgz || !options.shinyTgz || !options.consumerDir;
  const workRoot = ownsWorkRoot
    ? await mkdtemp(join(tmpdir(), options.prefix ?? "synvista-packed-browser-"))
    : null;
  const consumerDir = options.consumerDir ?? join(workRoot, "browser-bundler");
  let coreTgz = options.coreTgz;
  let browserTgz = options.browserTgz;
  let shinyTgz = options.shinyTgz;
  let tarballs = null;

  try {
    await mkdir(consumerDir, { recursive: true });
    if (!coreTgz || !browserTgz || !shinyTgz) {
      const tarballsDir = join(workRoot, "tarballs");
      await mkdir(tarballsDir, { recursive: true });
      const packedCore = coreTgz
        ? null
        : await packWorkspace("@axonflux/synvista-core", tarballsDir, assertCorePackInventory);
      const packedBrowser = browserTgz
        ? null
        : await packWorkspace(
            "@axonflux/synvista-browser",
            tarballsDir,
            assertBrowserPackInventory,
          );
      const packedShiny = shinyTgz
        ? null
        : await packWorkspace("@axonflux/synvista-shiny", tarballsDir, assertShinyPackInventory);
      coreTgz = coreTgz ?? packedCore.tgz;
      browserTgz = browserTgz ?? packedBrowser.tgz;
      shinyTgz = shinyTgz ?? packedShiny.tgz;
      tarballs = {
        core: packedCore
          ? { filename: packedCore.pack.filename, ...packedCore.hash }
          : await sha256File(coreTgz),
        browser: packedBrowser
          ? { filename: packedBrowser.pack.filename, ...packedBrowser.hash }
          : await sha256File(browserTgz),
        shiny: packedShiny
          ? { filename: packedShiny.pack.filename, ...packedShiny.hash }
          : await sha256File(shinyTgz),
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
            "@axonflux/synvista-core": `file:${coreTgz}`,
            "@axonflux/synvista-browser": `file:${browserTgz}`,
            "@axonflux/synvista-shiny": `file:${shinyTgz}`,
          },
          overrides: {
            "@axonflux/synvista-core": `file:${coreTgz}`,
            "@axonflux/synvista-browser": `file:${browserTgz}`,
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
    await assertRealInstalledDirs(consumerDir, [
      "@axonflux/synvista-core",
      "@axonflux/synvista-browser",
      "@axonflux/synvista-shiny",
    ]);
    // Ensure zod stays absent from browser + shiny runtime install.
    let zodPresent = false;
    try {
      await lstat(join(consumerDir, "node_modules/zod"));
      zodPresent = true;
    } catch {
      zodPresent = false;
    }
    assert.equal(zodPresent, false, "zod must not be installed in browser-bundler consumer");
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
    if (result.m4?.shinyOk !== true) {
      failures.push(
        `${label}: m4.shinyOk expected true (got ${JSON.stringify(result.m4 ?? null)})`,
      );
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
  const { values } = parseArgs({
    args: argv,
    options: { "core-only": { type: "boolean" }, tarballs: { type: "string" } },
  });
  const coreOnly = values["core-only"];
  const retained = values.tarballs === undefined ? null : resolve(values.tarballs);
  const manifest = retained
    ? JSON.parse(await readFile(join(retained, "manifest.json"), "utf8"))
    : null;
  async function acquire(name, inspect) {
    if (!retained) return packWorkspace(name, tarballsDir, inspect);
    const pack = manifest.packages[name];
    assert.equal(pack.filename, `${name.replace(/^@([^/]+)\//, "$1-")}-${manifest.version}.tgz`);
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
    const tgz = join(retained, pack.filename);
    const hash = await sha256File(tgz);
    assert.equal(hash.sha256, pack.sha256, `${name}: retained archive changed`);
    inspect(pack);
    return { pack, tgz, hash };
  }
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
    if (retained) {
      console.log(`Testing retained archives from ${manifest.commit}`);
    } else if (coreOnly) {
      runNpm(["run", "build", "--workspace=@axonflux/synvista-core", "--silent"], root);
    } else {
      runNpm(["run", "build", "--silent"], root);
    }

    const {
      pack: corePack,
      tgz: coreTgz,
      hash: coreHash,
    } = await acquire("@axonflux/synvista-core", assertCorePackInventory);

    console.log(
      `Environment: Node ${process.version}, npm ${npmVersion}, ${process.platform}/${process.arch}`,
    );
    console.log(
      `Tarball @axonflux/synvista-core:    ${corePack.filename} (${coreHash.bytes} bytes) sha256=${coreHash.sha256}`,
    );

    // 1. DOM-free NodeNext TypeScript & host-free runtime consumer for @axonflux/synvista-core
    await cp(join(root, "scripts/core-consumer"), nodeCoreDir, { recursive: true });
    await writeFile(
      join(nodeCoreDir, "package.json"),
      JSON.stringify(
        {
          private: true,
          type: "module",
          dependencies: {
            "@axonflux/synvista-core": `file:${coreTgz}`,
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
    await assertRealInstalledDirs(nodeCoreDir, ["@axonflux/synvista-core"]);
    runNode([tscBin, "-p", "tsconfig.json"], nodeCoreDir);
    runNode(["runtime.mjs"], nodeCoreDir);
    console.log(
      "Consumer 1 PASS: DOM-free NodeNext TypeScript + host-free @axonflux/synvista-core runtime.",
    );

    if (coreOnly) {
      return;
    }

    const packedBrowser = await acquire("@axonflux/synvista-browser", assertBrowserPackInventory);
    const packedMcscan = await acquire("@axonflux/synvista-mcscan", assertMcscanPackInventory);
    const packedShiny = await acquire("@axonflux/synvista-shiny", assertShinyPackInventory);
    const packedCli = await acquire("@axonflux/synvista-cli", assertCliPackInventory);
    const packedMcp = await acquire("@axonflux/synvista-mcp", assertMcpPackInventory);

    for (const [label, entry] of [
      ["@axonflux/synvista-browser", packedBrowser],
      ["@axonflux/synvista-mcscan ", packedMcscan],
      ["@axonflux/synvista-shiny  ", packedShiny],
      ["@axonflux/synvista-cli    ", packedCli],
      ["@axonflux/synvista-mcp    ", packedMcp],
    ]) {
      console.log(
        `Tarball ${label}: ${entry.pack.filename} (${entry.hash.bytes} bytes) sha256=${entry.hash.sha256}`,
      );
    }

    // 1b. Host-neutral DOM/Node-free TypeScript (skipLibCheck=false, types=[]) & runtime for @axonflux/synvista-core + @axonflux/synvista-mcscan
    const hostNeutralMcscanDir = join(workRoot, "host-neutral-mcscan");
    await mkdir(hostNeutralMcscanDir, { recursive: true });
    await cp(join(root, "scripts/packed-consumers/host-neutral-mcscan"), hostNeutralMcscanDir, {
      recursive: true,
    });
    await writeFile(
      join(hostNeutralMcscanDir, "package.json"),
      JSON.stringify(
        {
          private: true,
          type: "module",
          dependencies: {
            "@axonflux/synvista-core": `file:${coreTgz}`,
            "@axonflux/synvista-mcscan": `file:${packedMcscan.tgz}`,
          },
          overrides: {
            "@axonflux/synvista-core": `file:${coreTgz}`,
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
      hostNeutralMcscanDir,
    );
    await assertRealInstalledDirs(hostNeutralMcscanDir, [
      "@axonflux/synvista-core",
      "@axonflux/synvista-mcscan",
    ]);
    runNode([tscBin, "-p", "tsconfig.json"], hostNeutralMcscanDir);
    runNode(["runtime.mjs"], hostNeutralMcscanDir);
    console.log(
      "Consumer 1b PASS: Host-neutral NodeNext TS (skipLibCheck=false, types=[]) + runtime for @axonflux/synvista-core + @axonflux/synvista-mcscan.",
    );

    // 2. Bare Node ESM import of ALL 6 packages, recursive pixi.js .d.ts scan (browser + shiny),
    //    @axonflux/synvista-mcscan/node loader, synvista CLI bin, and synvista-mcp stdio JSON-RPC handshake.
    const nodeAllDir = join(workRoot, "node-all");
    await mkdir(nodeAllDir, { recursive: true });
    await cp(join(root, "scripts/packed-consumers/node-all"), nodeAllDir, { recursive: true });
    await writeFile(
      join(nodeAllDir, "package.json"),
      JSON.stringify(
        {
          private: true,
          type: "module",
          dependencies: {
            "@axonflux/synvista-core": `file:${coreTgz}`,
            "@axonflux/synvista-browser": `file:${packedBrowser.tgz}`,
            "@axonflux/synvista-mcscan": `file:${packedMcscan.tgz}`,
            "@axonflux/synvista-shiny": `file:${packedShiny.tgz}`,
            "@axonflux/synvista-cli": `file:${packedCli.tgz}`,
            "@axonflux/synvista-mcp": `file:${packedMcp.tgz}`,
          },
          overrides: {
            "@axonflux/synvista-core": `file:${coreTgz}`,
            "@axonflux/synvista-browser": `file:${packedBrowser.tgz}`,
            "@axonflux/synvista-mcscan": `file:${packedMcscan.tgz}`,
            "@axonflux/synvista-shiny": `file:${packedShiny.tgz}`,
            "@axonflux/synvista-cli": `file:${packedCli.tgz}`,
            "@axonflux/synvista-mcp": `file:${packedMcp.tgz}`,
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
      nodeAllDir,
    );
    await assertRealInstalledDirs(nodeAllDir, [
      "@axonflux/synvista-core",
      "@axonflux/synvista-browser",
      "@axonflux/synvista-mcscan",
      "@axonflux/synvista-shiny",
      "@axonflux/synvista-cli",
      "@axonflux/synvista-mcp",
    ]);
    runNode(["runtime.mjs"], nodeAllDir);
    console.log(
      "Consumer 2 PASS: All 6 packed packages in Node ESM + zero pixi .d.ts leaks (browser & shiny) + synvista CLI & synvista-mcp stdio bins.",
    );

    // 3. Browser bundler TypeScript consumer (@axonflux/synvista-core + @axonflux/synvista-browser + @axonflux/synvista-shiny)
    //    + Vite production build + Playwright verification (Chromium & Firefox)
    const browserBundlerDir = join(workRoot, "browser-bundler");
    const built = await buildPackedBrowserConsumer({
      coreTgz,
      browserTgz: packedBrowser.tgz,
      shinyTgz: packedShiny.tgz,
      consumerDir: browserBundlerDir,
    });
    const server = await startStaticServer(built.distDir);
    try {
      const engineReports = await verifyBrowserConsumerInPlaywright(server.url);
      console.log(
        `Consumer 3 PASS: Browser bundler TS (skipLibCheck=false, core+browser+shiny) + Vite build + Playwright [${engineReports.join(", ")}].`,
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
