import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
export const root = fileURLToPath(new URL("../../", import.meta.url));
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const jsonHash = (value) => sha(JSON.stringify(value));
export const read = (path) => JSON.parse(readFileSync(path, "utf8"));
export const write = (path, value) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
export function files(directory, prefix = "") {
  return readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(directory, entry.name),
        relative = prefix + entry.name;
      assert(!entry.isSymbolicLink(), `Unexpected symlink ${path}`);
      return entry.isDirectory()
        ? files(path, `${relative}/`)
        : [{ path: relative, bytes: lstatSync(path).size, sha256: sha(readFileSync(path)) }];
    });
}
export function command(out, name, cmd, args, cwd = root, expectedExit = 0) {
  const startedAt = new Date().toISOString(),
    start = performance.now();
  const result = spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  write(join(out, `${name}.json`), {
    command: [cmd, ...args],
    cwd,
    startedAt,
    endedAt: new Date().toISOString(),
    elapsedMs: performance.now() - start,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    expectedExit,
    env: {
      PATH: process.env.PATH,
      PLAYWRIGHT_MODULE: process.env.PLAYWRIGHT_MODULE ?? null,
      NODE_OPTIONS: process.env.NODE_OPTIONS ?? null,
      TMPDIR: process.env.TMPDIR ?? null,
    },
    stdout: result.stdout,
    stderr: result.stderr,
  });
  assert.equal(result.status, expectedExit, result.stderr || result.stdout);
  return result.stdout;
}
export function verifyArtifact(directory) {
  assert(existsSync(join(directory, "artifact.json")), "Missing installed artifact");
  const artifact = read(join(directory, "artifact.json"));
  assert.equal(sha(readFileSync(artifact.tarball)), artifact.tarballSha256, "Stale tarball");
  assert.equal(lstatSync(artifact.installed).isSymbolicLink(), false);
  assert.deepEqual(files(artifact.installed), artifact.members, "Installed artifact changed");
  for (const member of artifact.members) {
    if (member.path.startsWith("dist/"))
      assert.equal(
        sha(readFileSync(join(artifact.served, "pkg", member.path))),
        member.sha256,
        `Served ${member.path} changed`,
      );
  }
  for (const file of artifact.harness)
    assert.equal(
      sha(readFileSync(join(artifact.served, file.path))),
      file.sha256,
      `Harness ${file.path} changed`,
    );
  assert.equal(
    sha(readFileSync(join(artifact.consumer, "measurement-import.mjs"))),
    artifact.measurementImportSha256,
  );
  return artifact;
}
export function measuredFiles() {
  return ["src", "contract", "rust", "bench", "scripts", "dist"]
    .flatMap((dir) => files(join(root, dir)).map((f) => ({ ...f, path: `${dir}/${f.path}` })))
    .concat(
      [
        "package.json",
        "Cargo.toml",
        "Cargo.lock",
        "baseline.json",
        "generate-contract.py",
        "tsconfig.json",
        "tsconfig.tests.json",
        "../../tsconfig.base.json",
      ].map((path) => ({
        path,
        bytes: lstatSync(resolve(root, path)).size,
        sha256: sha(readFileSync(resolve(root, path))),
      })),
    );
}
