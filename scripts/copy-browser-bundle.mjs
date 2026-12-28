import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");
const sourceDir = resolve(repoRoot, "packages/browser/dist/bundle");
const bundleName = "synvista-browser.js";
const mapName = `${bundleName}.map`;

const destArg = process.argv[2];
if (!destArg) {
  console.error("Usage: node scripts/copy-browser-bundle.mjs <dest-dir>");
  process.exit(2);
}

const sourceBundle = resolve(sourceDir, bundleName);
const sourceMap = resolve(sourceDir, mapName);

if (!existsSync(sourceBundle) || !existsSync(sourceMap)) {
  console.error(
    `Missing built @axonflux/synvista-browser bundle at ${sourceDir}. Run "npm run build --workspace @axonflux/synvista-browser" first.`,
  );
  process.exit(1);
}

const jsContent = readFileSync(sourceBundle, "utf8");
if (jsContent.includes("//# sourceMappingURL=")) {
  console.error(`${sourceBundle} must not contain a sourceMappingURL comment.`);
  process.exit(1);
}

const parsedMap = JSON.parse(readFileSync(sourceMap, "utf8"));
if (
  parsedMap.sourceRoot ||
  !Array.isArray(parsedMap.sources) ||
  parsedMap.sources.some(
    (s) => typeof s !== "string" || !s.startsWith("../") || s.includes("\\") || s.includes(":"),
  )
) {
  console.error(`${sourceMap} contains invalid or non-relative source map entries.`);
  process.exit(1);
}

const destDir = resolve(process.cwd(), destArg);
mkdirSync(destDir, { recursive: true });
copyFileSync(sourceBundle, resolve(destDir, bundleName));
copyFileSync(sourceMap, resolve(destDir, mapName));
