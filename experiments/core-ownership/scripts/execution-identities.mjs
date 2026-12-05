import { createReadStream } from "node:fs";
import { readdir, readlink, realpath, lstat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

export async function fileHash(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
export async function treeIdentities(root) {
  const files = {};
  async function walk(path, key) {
    const stat = await lstat(path);
    if (stat.isSymbolicLink()) files[key] = { symlink: await readlink(path) };
    else if (stat.isDirectory())
      for (const name of (await readdir(path)).sort())
        await walk(join(path, name), key ? `${key}/${name}` : name);
    else if (stat.isFile()) files[key] = { bytes: stat.size, sha256: await fileHash(path) };
    else throw new Error("Unsupported identity entry " + path);
  }
  await walk(root, "");
  return files;
}
export async function executionTools() {
  const root = fileURLToPath(new URL("../", import.meta.url)),
    repo = resolve(root, "../..");
  const npm = await realpath(execFileSync("which", ["npm"], { encoding: "utf8" }).trim());
  const paths = {
    npm: dirname(dirname(npm)),
    privateDependencies: join(root, "node_modules"),
    buildDependencies: join(repo, "node_modules"),
  };
  const trees = {};
  for (const [name, path] of Object.entries(paths))
    trees[name] = { path, files: await treeIdentities(path) };
  const binaries = {};
  for (const [name, path] of Object.entries({
    node: process.execPath,
    bun: execFileSync("which", ["bun"], { encoding: "utf8" }).trim(),
    chrome: "/opt/google/chrome/chrome",
    firefox: process.env.CO_FIREFOX ?? "/snap/firefox/current/usr/lib/firefox/firefox",
  })) {
    const resolved = await realpath(path);
    binaries[name] = { path: resolved, sha256: await fileHash(resolved) };
  }
  return {
    trees,
    binaries,
    scope:
      "all installed private/root tool dependency regular files and symlink targets, npm package tree, runtime/browser executables; OS libraries and host caches not exclusive",
  };
}
