import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEVELOPMENT_SOURCE_MANIFEST_SCHEMA_VERSION,
  developmentSourceFiles,
  hashManifest,
  sha256,
  writeJsonWithFinalIntegrity,
} from "./freeze-contract.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const repository = resolve(root, "../..");
const output = resolve(process.argv[2] ?? "/data/tmp/opencode/co-b-development-source.json");
const git = (...args) => {
  const result = spawnSync("git", ["--no-replace-objects", ...args], {
    cwd: repository,
    encoding: "utf8",
    timeout: 30_000,
  });
  if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(" ")} failed`);
  return result.stdout.trimEnd();
};

const comparatorFiles = git("ls-files", "experiments/core-ownership").split("\n").filter(Boolean);
const sourceFiles = developmentSourceFiles(comparatorFiles);
const sourceHashes = Object.fromEntries(
  await Promise.all(
    sourceFiles.map(async (path) => [path, sha256(await readFile(resolve(repository, path)))]),
  ),
);
const allowedDirtyPaths = git("status", "--porcelain=v1")
  .split("\n")
  .filter(Boolean)
  .map((line) => line.slice(3))
  .map((path) => (path.includes(" -> ") ? path.split(" -> ").at(-1) : path))
  .sort();
const manifest = {
  schemaVersion: DEVELOPMENT_SOURCE_MANIFEST_SCHEMA_VERSION,
  createdAt: new Date().toISOString(),
  implementationCommit: git("rev-parse", "HEAD"),
  sourceHashes,
  sourceTreeSha256: hashManifest(Object.entries(sourceHashes)),
  allowedDirtyPaths,
  developmentOnly: true,
  finalMeasurement: false,
};
const assertSourceUnchanged = async () => {
  const finalCommit = git("rev-parse", "HEAD");
  const finalDirtyPaths = git("status", "--porcelain=v1")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3))
    .map((path) => (path.includes(" -> ") ? path.split(" -> ").at(-1) : path))
    .sort();
  const finalComparatorFiles = git("ls-files", "experiments/core-ownership")
    .split("\n")
    .filter(Boolean);
  const finalSourceFiles = developmentSourceFiles(finalComparatorFiles);
  const finalSourceHashes = Object.fromEntries(
    await Promise.all(
      finalSourceFiles.map(async (path) => [
        path,
        sha256(await readFile(resolve(repository, path))),
      ]),
    ),
  );
  if (
    finalCommit !== manifest.implementationCommit ||
    JSON.stringify(finalSourceFiles) !== JSON.stringify(sourceFiles) ||
    JSON.stringify(finalSourceHashes) !== JSON.stringify(sourceHashes) ||
    JSON.stringify(finalDirtyPaths) !== JSON.stringify(allowedDirtyPaths)
  )
    throw new Error("Development source changed while its manifest was being frozen.");
};
const written = await writeJsonWithFinalIntegrity(
  output,
  manifest,
  assertSourceUnchanged,
  "Development source manifest",
);
console.log(JSON.stringify({ output, sha256: written.sha256 }));
