import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

test("the private workspace targets six public packages and one matching R widget", () => {
  const root = JSON.parse(read("package.json"));
  expect(root.private).toBe(true);
  const version = "0.1.0";
  expect(root.version).toBe(version);
  const packages = ["core", "browser", "mcscan", "shiny", "cli", "mcp"];
  expect(root.workspaces).toEqual(packages.map((name) => `packages/${name}`));
  const lock = JSON.parse(read("package-lock.json")).packages;
  for (const name of packages) {
    const directory = `packages/${name}`;
    const pkg = JSON.parse(read(`${directory}/package.json`));
    expect(pkg).toMatchObject({
      name: `@synvista/${name}`,
      version,
      license: "MIT",
      repository: { directory, url: "git+https://github.com/obenno/synvista.git" },
      publishConfig: { access: "public", tag: "latest", registry: "https://registry.npmjs.org/" },
    });
    expect(pkg.private).not.toBe(true);
    expect(lock[directory]).toMatchObject({ version, dependencies: pkg.dependencies });
    for (const [id, range] of Object.entries(pkg.dependencies)) {
      if (id.startsWith("@synvista/")) expect(range, `${name}: ${id}`).toBe(version);
    }
    expect(read(`${directory}/LICENSE`)).toBe(read("LICENSE"));
  }
  expect(read("r/DESCRIPTION").split("\n")).toContain(`Version: ${version}`);
  expect(read("r/inst/htmlwidgets/synvista.yaml").split("\n")).toContain(`    version: ${version}`);
  expect(read("r/NEWS.md").split("\n")[0]).toBe(`# synvista ${version}`);
});

test("the standalone widget carries every bundled dependency's redistribution notice", () => {
  const file = "packages/shiny/dist/bundle/synvista-shiny.js";
  const widget = read(file);
  const map = JSON.parse(read(`${file}.map`));
  const modules = new Set<string>();
  for (const path of map.sources as string[]) {
    const name = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path)?.[1];
    if (name) modules.add(name);
  }
  expect(modules.has("pixi.js")).toBe(true);
  for (const name of modules) {
    const dir = `node_modules/${name}`;
    const license = read(`${dir}/${name === "colord" ? "LICENSE.md" : "LICENSE"}`).trim();
    expect(widget.includes(license), `Missing ${name} license`).toBe(true);
  }
  expect(widget.includes(read("LICENSE").trim())).toBe(true);
  expect(widget.includes("//# sourceMappingURL=")).toBe(false);
});
