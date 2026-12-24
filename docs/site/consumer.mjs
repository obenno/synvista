import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const read = (path) => readFileSync(path, "utf8");
export const packages = ["core", "mcscan", "cli", "browser", "shiny", "mcp"];
export const version = process.env.SYNVISTA_DOCS_VERSION ?? "0.1.0";
assert.match(version, /^\d+\.\d+\.\d+$/, "Expected SYNVISTA_DOCS_VERSION=x.y.z");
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
      const manifest = JSON.parse(read(`packages/${name}/package.json`));
      if (archives) {
        const file = `synvista-${name}-${version}.tgz`;
        copyFileSync(retained(file), join(cwd, file));
        dependencies[manifest.name] = `file:${file}`;
        continue;
      }
      const entry = packed.find((p) => p.name === `@synvista/${name}`);
      assert.equal(entry.version, manifest.version);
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
