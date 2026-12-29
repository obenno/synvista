import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

test("the local rehearsal binds the simulated ref and limits R tar differences to Packaged time", () => {
  execFileSync(
    "python3",
    ["-B", "-m", "unittest", "discover", "-s", "tests", "-p", "test_rehearsal.py"],
    { stdio: "pipe" },
  );
});

test("a retained consumer rejects missing and changed tarballs before installation", () => {
  const dir = mkdtempSync(join(tmpdir(), "synvista-retained-"));
  try {
    const filename = "axonflux-synvista-core-0.2.2.tgz";
    const pack = { filename, sha256: "0".repeat(64) };
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({ version: "0.2.2", packages: { "@axonflux/synvista-core": pack } }),
    );
    function rejected(message: RegExp) {
      const result = spawnSync(
        process.execPath,
        ["scripts/check-packed.mjs", "--core-only", "--tarballs", dir],
        { encoding: "utf8", env: { ...process.env, npm_config_offline: "true" } },
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(message);
    }
    rejected(/ENOENT.*axonflux-synvista-core-0\.2\.2\.tgz/);
    writeFileSync(join(dir, filename), "changed");
    rejected(/@axonflux\/synvista-core: retained archive changed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the private workspace targets six public packages and one matching R widget", () => {
  const root = JSON.parse(read("package.json"));
  expect(root.private).toBe(true);
  const version = "0.2.2";
  expect(root.version).toBe(version);
  const packages = ["core", "browser", "mcscan", "shiny", "cli", "mcp"];
  expect(root.workspaces).toEqual(packages.map((name) => `packages/${name}`));
  const lock = JSON.parse(read("package-lock.json")).packages;
  for (const name of packages) {
    const directory = `packages/${name}`;
    const pkg = JSON.parse(read(`${directory}/package.json`));
    expect(pkg).toMatchObject({
      name: `@axonflux/synvista-${name}`,
      version,
      license: "MIT",
      repository: { directory, url: "git+https://github.com/obenno/synvista.git" },
      publishConfig: { access: "public", tag: "latest", registry: "https://registry.npmjs.org/" },
    });
    expect(pkg.private).not.toBe(true);
    expect(lock[directory]).toMatchObject({ version, dependencies: pkg.dependencies });
    for (const [id, range] of Object.entries(pkg.dependencies)) {
      if (id.startsWith("@axonflux/synvista-")) expect(range, `${name}: ${id}`).toBe(version);
    }
    expect(read(`${directory}/LICENSE`)).toBe(read("LICENSE"));
  }
  expect(read("r/DESCRIPTION").split("\n")).toContain(`Version: ${version}`);
  expect(read("r/inst/htmlwidgets/synvista.yaml").split("\n")).toContain(`    version: ${version}`);
  expect(read("r/NEWS.md").split("\n")[0]).toBe(`# synvista ${version}`);
});

test("the standalone widget and browser bundles carry every bundled dependency's redistribution notice", () => {
  for (const file of [
    "packages/shiny/dist/bundle/synvista-shiny.js",
    "packages/browser/dist/bundle/synvista-browser.js",
  ]) {
    const bundle = read(file);
    const map = JSON.parse(read(`${file}.map`));
    const modules = new Set<string>();
    for (const path of map.sources as string[]) {
      const name = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path)?.[1];
      if (name) modules.add(name);
    }
    expect(modules.has("pixi.js"), file).toBe(true);
    for (const name of modules) {
      const dir = `node_modules/${name}`;
      const license = read(`${dir}/${name === "colord" ? "LICENSE.md" : "LICENSE"}`).trim();
      expect(bundle.includes(license), `${file}: Missing ${name} license`).toBe(true);
    }
    expect(bundle.includes(read("LICENSE").trim()), file).toBe(true);
    expect(bundle.includes("//# sourceMappingURL="), file).toBe(false);
  }

  const browserBundle = read("packages/browser/dist/bundle/synvista-browser.js");
  const browserMap = read("packages/browser/dist/bundle/synvista-browser.js.map");
  for (const pkg of ["cli", "mcp"]) {
    expect(read(`packages/${pkg}/dist/assets/synvista-browser.js`)).toBe(browserBundle);
    expect(read(`packages/${pkg}/dist/assets/synvista-browser.js.map`)).toBe(browserMap);
  }
});
