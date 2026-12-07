import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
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
};

const EXPECTED_CORE_SCHEMAS = [
  "annotation-feature",
  "block-id",
  "block-selection",
  "dataset",
  "dataset-reference",
  "dataset-summary",
  "diagnostic",
  "feature-ref",
  "layout-options",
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

async function startStaticServer(distDir) {
  const server = createServer(async (req, res) => {
    try {
      const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
      const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
      const safePath = normalize(join(distDir, rel));
      if (!safePath.startsWith(distDir)) {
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
      assert.equal(result.ok, true, `${name}: packed browser consumer failed: ${result.error}`);
      if (name === "chromium" || result.webgl2Supported) {
        assert.equal(
          result.autoBackend,
          "pixi-webgl",
          `${name}: expected pixi-webgl when WebGL2 is supported (webgl2Supported=${String(result.webgl2Supported)}, got ${String(result.autoBackend)})`,
        );
      } else {
        assert.equal(
          result.autoBackend,
          "canvas2d",
          `${name}: expected canvas2d fallback when WebGL2 is unavailable (got ${String(result.autoBackend)})`,
        );
      }
      assert.equal(
        result.canvasBackend,
        "canvas2d",
        `${name}: forced canvas backend must be canvas2d`,
      );
      assert.equal(
        result.autoWidthBeforeResize,
        600,
        `${name}: expected auto chart initial measured width 600`,
      );
      assert.equal(
        result.autoWidthAfterResize,
        480,
        `${name}: expected auto chart resized width 480`,
      );
      assert.equal(
        result.canvasWidthBeforeResize,
        600,
        `${name}: expected canvas chart initial measured width 600`,
      );
      assert.equal(
        result.canvasWidthAfterResize,
        480,
        `${name}: expected canvas chart resized width 480`,
      );
      assert.deepEqual(
        result.autoEvents.map((e) => ({
          blockId: e.blockId,
          revision: e.revision,
          reason: e.reason,
        })),
        [
          { blockId: "blk-1", revision: "r1", reason: "api" },
          { blockId: "blk-1", revision: "r2", reason: "revision-refresh" },
        ],
        `${name}: unexpected auto chart events`,
      );
      assert.deepEqual(
        result.canvasEvents.map((e) => ({
          blockId: e.blockId,
          revision: e.revision,
          reason: e.reason,
        })),
        [
          { blockId: "blk-2", revision: "r1", reason: "api" },
          { blockId: "blk-2", revision: "r2", reason: "revision-refresh" },
        ],
        `${name}: unexpected canvas chart events`,
      );
      assert.equal(result.chartAStateAfterDispose, "disposed");
      assert.equal(result.chartBStateDuringADispose, "ready");
      assert.equal(result.chartBStateAfterDispose, "disposed");
      assert.equal(result.summaryBlockCount, 2);
      engineReports.push(`${name}(auto=${result.autoBackend}, canvas=${result.canvasBackend})`);
    } finally {
      await browser.close();
    }
  }
  return engineReports;
}

const workRoot = await mkdtemp(join(tmpdir(), "synvista-packed-all-"));
const tarballsDir = join(workRoot, "tarballs");
const nodeCoreDir = join(workRoot, "node-core");
const nodeBothDir = join(workRoot, "node-both");
const browserBundlerDir = join(workRoot, "browser-bundler");

try {
  await Promise.all([
    mkdir(tarballsDir, { recursive: true }),
    mkdir(nodeCoreDir, { recursive: true }),
    mkdir(nodeBothDir, { recursive: true }),
    mkdir(browserBundlerDir, { recursive: true }),
  ]);

  const npmVersion = runNpm(["--version"], root).trim();
  runNpm(["run", "build", "--silent"], root);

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

  const coreTgz = join(tarballsDir, corePack.filename);
  const browserTgz = join(tarballsDir, browserPack.filename);
  const coreHash = await sha256File(coreTgz);
  const browserHash = await sha256File(browserTgz);

  console.log(
    `Environment: Node ${process.version}, npm ${npmVersion}, ${process.platform}/${process.arch}`,
  );
  console.log(
    `Tarball @synvista/core:    ${corePack.filename} (${coreHash.bytes} bytes) sha256=${coreHash.sha256}`,
  );
  console.log(
    `Tarball @synvista/browser: ${browserPack.filename} (${browserHash.bytes} bytes) sha256=${browserHash.sha256}`,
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
  console.log("Consumer 1 PASS: DOM-free NodeNext TypeScript + host-free @synvista/core runtime.");

  // 2. Bare Node ESM import of BOTH @synvista/core and @synvista/browser without browser globals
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
  await cp(join(root, "scripts/packed-consumers/browser-bundler"), browserBundlerDir, {
    recursive: true,
  });
  await writeFile(
    join(browserBundlerDir, "package.json"),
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
    browserBundlerDir,
  );
  await assertRealInstalledDirs(browserBundlerDir, ["@synvista/core", "@synvista/browser"]);
  runNode([tscBin, "-p", "tsconfig.json"], browserBundlerDir);

  await viteBuild({
    root: browserBundlerDir,
    configFile: false,
    base: "./",
    build: {
      outDir: join(browserBundlerDir, "dist"),
      emptyOutDir: true,
    },
    logLevel: "silent",
  });

  const server = await startStaticServer(join(browserBundlerDir, "dist"));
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
