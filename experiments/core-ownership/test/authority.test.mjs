import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const cwd = fileURLToPath(new URL("../", import.meta.url));

test("public DTOs satisfy the complete Zod operation authorities", async () => {
  const { authorities } = await import("../authoring/operations.ts");
  const c = await import("../dist/index.js");
  const { tiny, broad, unwrap } = await import("./fixtures.mjs");
  const p = unwrap(c.prepareDataset(tiny()));
  const selected = unwrap(c.selectRegionHandle(p, broad));
  for (const [name, value] of [
    ["SyntenyDataset", unwrap(c.exportSnapshot(p))],
    ["DatasetSummary", unwrap(c.summarizeDataset(p))],
    ["RegionSelection", unwrap(c.selectRegions(p, broad))],
    ["BlockSelection", unwrap(c.selectBlock(p, "b"))],
    ["Inspection", unwrap(c.inspectSelection(selected))],
    ["SelectionCounts", unwrap(c.countRegions(p, broad))],
    ["DetailTable", unwrap(c.buildRegionDetailTable(p, broad)).table],
    ["ParallelGeometry", unwrap(c.layoutParallel(p, { width: 344, height: 200 }))],
    ["ParallelGeometry", unwrap(c.layoutParallel(p, { width: 0, height: 0 }))],
    ["OperationFailure", c.validateDataset({})],
  ])
    assert.equal(authorities[name].safeParse(value).success, true, name);
  c.disposeSelection(selected);
  c.disposePrepared(p);
});
test("the approved Zod authority mechanically generates precise ES-only records and runtime shapes", () => {
  for (const args of [
    ["scripts/generate.mjs", "--check"],
    ["node_modules/typescript/bin/tsc", "-p", "tsconfig.json", "--noEmit"],
    ["node_modules/typescript/bin/tsc", "-p", "tsconfig.authoring.json"],
  ]) {
    const result = spawnSync(process.execPath, args, { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  }
});

test("generated output drift and unrepresentable hidden transforms fail instead of erasing authority", async (t) => {
  const dir = await mkdtemp(join(cwd, ".local-authority-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const name of ["scripts", "authoring", "src", "schemas"]) await mkdir(join(dir, name));
  await writeFile(join(dir, "package.json"), '{"type":"module"}');
  await symlink(join(cwd, "node_modules"), join(dir, "node_modules"));
  for (const name of [
    "scripts/generate.mjs",
    "authoring/dataset.ts",
    "authoring/operations.ts",
    "src/generated.ts",
    "schemas/authority.json",
    "authoring/agreement.ts",
  ])
    await writeFile(join(dir, name), await readFile(join(cwd, name)));
  const source = await readFile(join(dir, "authoring/dataset.ts"), "utf8");
  for (const expression of [
    "z.coerce.string()",
    "z.string().trim()",
    "z.string().refine(() => true)",
    "z.string().transform(v => v).pipe(z.string())",
    'z.string().default("inferred")',
  ]) {
    await writeFile(
      join(dir, "authoring/dataset.ts"),
      source.replace("z.string().min(1)", expression),
    );
    const result = spawnSync(process.execPath, ["scripts/generate.mjs", "--check"], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0, expression);
  }
  await writeFile(join(dir, "authoring/dataset.ts"), source);
  await writeFile(join(dir, "src/generated.ts"), "// stale generated artifacts\n");
  const result = spawnSync(process.execPath, ["scripts/generate.mjs", "--check"], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Generated drift/);
});
