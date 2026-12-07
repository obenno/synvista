import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const benchRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(benchRoot, "../..");
const prepareJsPath = fs.realpathSync(path.join(repoRoot, "packages/core/dist/prepare.js"));
const coreEntryPath = fs.realpathSync(path.join(repoRoot, "packages/core/dist/index.js"));
const browserEntryPath = fs.realpathSync(path.join(repoRoot, "packages/browser/dist/index.js"));

const rawPrepareSource = fs.readFileSync(prepareJsPath, "utf8");
const corePrepareSha256 = crypto.createHash("sha256").update(rawPrepareSource).digest("hex");

function synvistaCorePrepareInstrumentation() {
  let transformed = false;

  return {
    name: "synvista-core-prepare-instrumentation",
    enforce: "pre",

    transform(code, id) {
      const cleanId = id.split("?")[0];
      let resolvedId;
      try {
        resolvedId = fs.realpathSync(cleanId);
      } catch {
        return null;
      }
      if (resolvedId !== prepareJsPath) {
        return null;
      }

      const actualHash = crypto.createHash("sha256").update(code).digest("hex");
      if (actualHash !== corePrepareSha256) {
        throw new Error(
          `packages/core/dist/prepare.js changed during build: expected ${corePrepareSha256}, got ${actualHash}`,
        );
      }

      const anchors = [
        { name: "checkDataset", re: /const checked = checkDataset\(input\);/ },
        { name: "checkedOkGuard", re: /if \(!checked\.ok\)\s+return checked;/ },
        { name: "fingerprint", re: /fingerprint\(data\)/ },
        {
          name: "buildOperationIndexes",
          re: /const operations = buildOperationIndexes\(data, indexes\);/,
        },
        { name: "buildSummary", re: /buildSummary\(data, operations\.roles\)/ },
      ];

      for (const anchor of anchors) {
        if (!anchor.re.test(code)) {
          throw new Error(
            `[synvista-core-prepare-instrumentation] Missing required anchor "${anchor.name}" in ${prepareJsPath}. Build aborted.`,
          );
        }
      }

      let out = code;
      out = out.replace(
        /if \(!checked\.ok\)\s+return checked;/,
        (match) => `${match}\n    globalThis.performance?.mark?.("synvista:validated-snapshot");`,
      );
      out = out.replace(
        /fingerprint\(data\)/,
        '((__fp) => (globalThis.performance?.mark?.("synvista:fingerprint-done"), __fp))(fingerprint(data))',
      );
      out = out.replace(
        /const operations = buildOperationIndexes\(data, indexes\);/,
        'const operations = buildOperationIndexes(data, indexes);\n    globalThis.performance?.mark?.("synvista:indexes-done");',
      );
      out = out.replace(
        /buildSummary\(data, operations\.roles\)/,
        '((__sum) => (globalThis.performance?.mark?.("synvista:summary-done"), __sum))(buildSummary(data, operations.roles))',
      );

      if (
        !out.includes("synvista:validated-snapshot") ||
        !out.includes("synvista:fingerprint-done") ||
        !out.includes("synvista:indexes-done") ||
        !out.includes("synvista:summary-done")
      ) {
        throw new Error(
          "[synvista-core-prepare-instrumentation] Failed to inject all expected performance marks.",
        );
      }

      transformed = true;
      return { code: out, map: null };
    },

    buildEnd(err) {
      if (!err && !transformed) {
        throw new Error(
          `[synvista-core-prepare-instrumentation] packages/core/dist/prepare.js (${prepareJsPath}) was never transformed!`,
        );
      }
    },
  };
}

export default {
  root: path.resolve(benchRoot, "src/app-production"),
  base: "./",
  define: {
    __SYNVISTA_CORE_PREPARE_SHA256__: JSON.stringify(corePrepareSha256),
  },
  plugins: [synvistaCorePrepareInstrumentation()],
  resolve: {
    preserveSymlinks: false,
    alias: {
      "@synvista/core": coreEntryPath,
      "@synvista/browser": browserEntryPath,
    },
  },
  build: {
    outDir: path.resolve(benchRoot, "dist-app-production"),
    emptyOutDir: true,
    modulePreload: false,
    target: "es2022",
    sourcemap: false,
    minify: true,
    rollupOptions: {
      input: path.resolve(benchRoot, "src/app-production/index.html"),
      output: {
        entryFileNames: "assets/app-production-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
        manualChunks(id) {
          const normalized = id.replaceAll("\\", "/");
          if (
            normalized.includes("/node_modules/pixi.js/") ||
            normalized.includes("/node_modules/earcut/") ||
            normalized.includes("/node_modules/eventemitter3/") ||
            normalized.includes("/node_modules/colord/") ||
            normalized.includes("/node_modules/@pixi/")
          ) {
            return "pixi-runtime";
          }
          if (normalized.includes("/packages/browser/dist/")) {
            return "synvista-browser";
          }
          return undefined;
        },
      },
    },
  },
};
