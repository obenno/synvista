import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { release, version } from "./paths.mjs";

export const read = (path) => readFileSync(path, "utf8");
export const packages = ["core", "mcscan", "cli", "browser", "shiny", "mcp"];
export { version };
const archives = process.env.SYNVISTA_DOCS_ARCHIVES;

export function retained(name) {
  const file = resolve(archives, name);
  const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
  assert(
    read(join(archives, "SHA256SUMS")).split("\n").includes(`${digest}  ${name}`),
    `Checksum mismatch: ${name}`,
  );
  console.log(`Retained ${name} ${digest}`);
  return file;
}

// Keep the gallery and the quick starts outside the monorepo's module resolution tree.
export async function withConsumer(run) {
  // A custom guide version can exercise routing with fresh packs. Retained
  // artifacts must always describe the release in this checkout.
  if (archives) assert.equal(version, release, "Retained archives must match package.json");
  const rVersion = read("r/DESCRIPTION").match(/^Version: (\S+)\s*$/m)?.[1];
  assert.equal(rVersion, release, "r/DESCRIPTION must match package.json");
  for (const name of packages) {
    const path = `packages/${name}/package.json`;
    const manifest = JSON.parse(read(path));
    assert.equal(manifest.name, `@axonflux/synvista-${name}`, path);
    assert.equal(manifest.version, release, `${path} must match package.json`);
  }
  const cwd = mkdtempSync(join(tmpdir(), "synvista-guide-"));
  try {
    const packed = archives
      ? null
      : JSON.parse(
          execFileSync("npm", [
            "pack",
            "--workspaces",
            "--ignore-scripts",
            "--json",
            "--pack-destination",
            cwd,
          ]),
        );
    const dependencies = {};
    for (const name of packages) {
      const id = `@axonflux/synvista-${name}`;
      if (archives) {
        const file = `axonflux-synvista-${name}-${version}.tgz`;
        copyFileSync(retained(file), join(cwd, file));
        dependencies[id] = `file:${file}`;
        continue;
      }
      const entry = packed.find((p) => p.name === id);
      assert.equal(entry.version, release);
      dependencies[entry.name] = `file:${entry.filename}`;
      console.log(`${entry.name}@${entry.version} ${entry.integrity}`);
    }
    writeFileSync(
      join(cwd, "package.json"),
      JSON.stringify({ private: true, type: "module", dependencies }),
    );
    execFileSync(
      "npm",
      ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"],
      { cwd },
    );
    for (const name of Object.keys(dependencies))
      assert(lstatSync(join(cwd, "node_modules", name)).isDirectory());
    await run(cwd);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
