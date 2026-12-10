import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const benchRoot = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(benchRoot, "../..");

// 1. Assert clean bare Node environment with zero browser globals
const browserGlobalsUndefined =
  typeof globalThis.window === "undefined" &&
  typeof globalThis.document === "undefined" &&
  typeof globalThis.HTMLCanvasElement === "undefined" &&
  typeof globalThis.Path2D === "undefined";

assert.equal(
  browserGlobalsUndefined,
  true,
  "check-bare-import.mjs must run in bare Node without browser globals",
);

// 2. Import compiled @synvista/core, benchmark foundation, and candidate adapters
const coreMod = await import("@synvista/core");
assert.equal(typeof coreMod.prepareDataset, "function");
assert.equal(typeof coreMod.layoutParallel, "function");

const [workloadsMod, oracleMod, controllerMod] = await Promise.all([
  import(path.join(benchRoot, "dist/src/workloads.js")),
  import(path.join(benchRoot, "dist/src/oracle.js")),
  import(path.join(benchRoot, "dist/src/semantic-controller.js")),
]);
assert.equal(typeof workloadsMod.buildSyntheticDataset, "function");
assert.equal(typeof oracleMod.pickRibbonOracle, "function");
assert.equal(typeof controllerMod.createBenchmarkChartController, "function");

const candidatesMod = await import(path.join(benchRoot, "dist/src/candidates/index.js"));
assert.equal(Array.isArray(candidatesMod.ALL_CANDIDATES), true);
assert.equal(typeof candidatesMod.createRendererAdapter, "function");
assert.equal(typeof candidatesMod.decomposeRibbonToPolygons, "function");

for (const candidateId of candidatesMod.ALL_CANDIDATES) {
  const adapter = candidatesMod.createRendererAdapter(candidateId);
  assert.equal(adapter.candidateId, candidateId);
  const caps = await adapter.init(null, { width: 800, height: 400 }, 2);
  assert.equal(caps.supported, false);
  adapter.dispose();
  const counts = adapter.getResourceCounts();
  assert.equal(counts.disposed, true);
  assert.equal(counts.canvases, 0);
  assert.equal(counts.gpuBuffers, 0);
}

// Verify importing did NOT synthesize browser globals
assert.equal(typeof globalThis.window, "undefined");
assert.equal(typeof globalThis.document, "undefined");

// 3. Inspect dist-app/assets/ for exact raw & gzipped production bundle bytes per candidate chunk
const prepareJsPath = path.join(repoRoot, "packages/core/dist/prepare.js");
const corePrepareSha256 = crypto
  .createHash("sha256")
  .update(fs.readFileSync(prepareJsPath))
  .digest("hex");

const assetsDir = path.join(benchRoot, "dist-app/assets");
assert.equal(
  fs.existsSync(assetsDir),
  true,
  `Missing dist-app/assets directory at ${assetsDir}. Run Vite build first.`,
);

const chunks = {
  canvas2d: { rawBytes: 0, gzipBytes: 0, files: [] },
  "zrender-canvas": { rawBytes: 0, gzipBytes: 0, files: [] },
  "pixi-gpu": { rawBytes: 0, gzipBytes: 0, files: [] },
  "app-shell": { rawBytes: 0, gzipBytes: 0, files: [] },
};

let hashEmbedded = false;
const files = fs.readdirSync(assetsDir).sort();
for (const file of files) {
  const fullPath = path.join(assetsDir, file);
  const buf = fs.readFileSync(fullPath);
  const rawBytes = buf.byteLength;
  const gzipBytes = zlib.gzipSync(buf, { level: 9 }).byteLength;

  if (file.endsWith(".js") && buf.toString("utf8").includes(corePrepareSha256)) {
    hashEmbedded = true;
  }

  let bucket = "app-shell";
  if (file.startsWith("canvas2d-")) {
    bucket = "canvas2d";
  } else if (file.startsWith("zrender-canvas-")) {
    bucket = "zrender-canvas";
  } else if (file.startsWith("pixi-gpu-")) {
    bucket = "pixi-gpu";
  }

  chunks[bucket].rawBytes += rawBytes;
  chunks[bucket].gzipBytes += gzipBytes;
  chunks[bucket].files.push(file);
}

assert.equal(
  hashEmbedded,
  true,
  `Expected unmodified packages/core/dist/prepare.js SHA-256 (${corePrepareSha256}) embedded in dist-app/assets`,
);

const report = {
  bareImportPass: true,
  browserGlobalsUndefined,
  candidatesChecked: candidatesMod.ALL_CANDIDATES,
  corePrepareSha256,
  chunks,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
