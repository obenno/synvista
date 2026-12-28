#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SCRIPT_DIR, "..");
const SOURCE_BUNDLE = resolve(ROOT, "packages/shiny/dist/bundle/synvista-shiny.js");
const DEFAULT_DEST_BUNDLE = resolve(ROOT, "r/inst/htmlwidgets/lib/synvista/synvista-shiny.js");

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function parseArgs(argv) {
  let check = false;
  let buildFlag = null;
  let dest = DEFAULT_DEST_BUNDLE;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") {
      check = true;
    } else if (arg === "--no-build") {
      buildFlag = false;
    } else if (arg === "--build") {
      buildFlag = true;
    } else if (arg === "--dest") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("Missing path after --dest");
      }
      dest = resolve(ROOT, next);
      i += 1;
    } else if (arg === "--help" || arg === "-h") {
      process.stdout.write(
        "Usage: node scripts/sync-shiny-assets.mjs [--check] [--build|--no-build] [--dest <path>]\n",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  // --check is read-only by default unless --build is explicitly requested.
  const noBuild = buildFlag === null ? check : !buildFlag;
  return { check, noBuild, dest };
}

function buildShinyWorkspace() {
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(
    npmCmd,
    [
      "run",
      "build",
      "--workspace",
      "@axonflux/synvista-core",
      "--workspace",
      "@axonflux/synvista-browser",
      "--workspace",
      "@axonflux/synvista-shiny",
    ],
    { cwd: ROOT, stdio: "inherit" },
  );
  if (result.error) {
    process.stderr.write(`Failed to run "${npmCmd}": ${result.error.message}\n`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function main() {
  const { check, noBuild, dest } = parseArgs(process.argv.slice(2));

  if (!noBuild) {
    buildShinyWorkspace();
  }

  if (!existsSync(SOURCE_BUNDLE)) {
    process.stderr.write(
      `Missing built @axonflux/synvista-shiny bundle at ${relative(ROOT, SOURCE_BUNDLE)}. Run "npm run build" first.\n`,
    );
    process.exit(1);
  }

  const srcBytes = readFileSync(SOURCE_BUNDLE);
  const srcHash = sha256(srcBytes);

  if (check) {
    if (!existsSync(dest)) {
      process.stderr.write(
        `Asset sync drift: destination bundle is missing at ${relative(ROOT, dest)}. Run "npm run shiny:sync".\n`,
      );
      process.exit(1);
    }
    const destBytes = readFileSync(dest);
    const destHash = sha256(destBytes);
    if (!srcBytes.equals(destBytes)) {
      process.stderr.write(
        `Asset sync drift detected for ${relative(ROOT, dest)}:\n` +
          `  built  sha256=${srcHash} (${srcBytes.byteLength} bytes)\n` +
          `  synced sha256=${destHash} (${destBytes.byteLength} bytes)\n` +
          `Run "npm run shiny:sync" to update synced R htmlwidgets assets.\n`,
      );
      process.exit(1);
    }
    process.stdout.write(
      `OK: ${relative(ROOT, dest)} matches ${relative(ROOT, SOURCE_BUNDLE)} (sha256=${srcHash}, ${srcBytes.byteLength} bytes)\n`,
    );
    return;
  }

  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, srcBytes);
  process.stdout.write(
    `Synced ${relative(ROOT, SOURCE_BUNDLE)} -> ${relative(ROOT, dest)} (sha256=${srcHash}, ${srcBytes.byteLength} bytes)\n`,
  );
}

main();
