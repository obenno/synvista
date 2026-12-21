import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

const script = "packages/core/scripts/schema.mjs";
const source = "packages/core/src/schema/dataset.ts";
const asset = "packages/core/schemas/dataset.schema.json";

function check(cwd: string, ...args: string[]) {
  return spawnSync(process.execPath, ["--experimental-strip-types", script, "--check", ...args], {
    cwd,
    encoding: "utf8",
  });
}

async function withExternalCopy(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "synvista-schema-"));
  try {
    await mkdir(join(root, "packages/core"), { recursive: true });
    for (const file of ["package.json", ".prettierrc.json", "tsconfig.base.json"])
      await cp(file, join(root, file));
    for (const item of [
      "package.json",
      "scripts",
      "src",
      "schemas",
      "tsconfig.json",
      "tsconfig.authoring.json",
    ]) {
      const path = `packages/core/${item}`;
      await cp(path, join(root, path), { recursive: true });
    }
    await symlink(join(process.cwd(), "node_modules"), join(root, "node_modules"), "dir");
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("schema check reports agreement with the current structural source", () => {
  const result = check(process.cwd());
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("23 structural Draft 2020-12 schemas");
});

test("schema check cannot turn into a write through an extra flag", () => {
  const result = check(process.cwd(), "--write");
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Usage:");
});

test("schema check rejects an orphan that would ship in the package", async () => {
  await withExternalCopy(async (root) => {
    const orphan = join(root, "packages/core/schemas/orphan.schema.json");
    await writeFile(orphan, "{}\n");
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Unexpected schema asset: schemas/orphan.schema.json");
    expect(await readFile(orphan, "utf8")).toBe("{}\n");
  });
}, 15_000);

test("schema check rejects a symlink in place of the package's schema directory", async () => {
  await withExternalCopy(async (root) => {
    const directory = join(root, "packages/core/schemas");
    const moved = join(root, "schema-target");
    await rename(directory, moved);
    await symlink(moved, directory, "dir");
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Expected a real schema directory: schemas");
  });
});

test.each([
  asset,
  "packages/core/schemas/region-request.schema.json",
  "packages/core/schemas/one-best-hit-request.schema.json",
  "packages/core/schemas/one-best-hit-reduction.schema.json",
  "packages/core/schemas/layout-options.schema.json",
  "packages/core/schemas/parallel-geometry.schema.json",
  "packages/core/schemas/circular-layout-options.schema.json",
  "packages/core/schemas/circular-geometry.schema.json",
  "packages/core/schemas/density-layout-options.schema.json",
  "packages/core/schemas/density-geometry.schema.json",
  "packages/core/schemas/micro-layout-options.schema.json",
  "packages/core/schemas/micro-geometry.schema.json",
  "packages/core/schemas/dotplot-layout-options.schema.json",
  "packages/core/schemas/dotplot-geometry.schema.json",
  "packages/core/src/generated.ts",
  "packages/core/src/schema/agreement.ts",
])("schema check detects drift in %s without rewriting it", async (path) => {
  await withExternalCopy(async (root) => {
    const destination = join(root, path);
    const drifted = "\n" + (await readFile(destination, "utf8"));
    await writeFile(destination, drifted);
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Generated drift:");
    expect(await readFile(destination, "utf8")).toBe(drifted);
  });
});

test.each([
  [
    "transform",
    "z.literal(schemaVersion)",
    "z.literal(schemaVersion).transform(x => x)",
    "Unrepresentable authority construct:",
  ],
  [
    "pipe-hidden transform",
    "z.literal(schemaVersion)",
    "z.literal(schemaVersion).transform(x => x).pipe(z.literal(schemaVersion))",
    "Unrepresentable authority construct: pipe",
  ],
  [
    "normalization",
    "idSchema = z.string().min(1)",
    "idSchema = z.string().min(1).trim()",
    "Unrepresentable authority check: overwrite",
  ],
  [
    "coercion",
    "idSchema = z.string().min(1)",
    "idSchema = z.coerce.string().min(1)",
    "Unrepresentable authority construct: string",
  ],
  [
    "custom refinement",
    "z.literal(schemaVersion)",
    "z.literal(schemaVersion).refine(() => false)",
    "Unrepresentable authority check: custom",
  ],
  [
    "type-only brand",
    "idSchema = z.string().min(1)",
    'idSchema = z.string().min(1).brand<"Id">()',
    "does not satisfy the constraint 'true'",
  ],
  [
    "default",
    "z.literal(schemaVersion)",
    "z.literal(schemaVersion).default(schemaVersion)",
    "Unrepresentable authority construct: default",
  ],
  [
    "unknown-key stripping",
    "const datasetSchema = z.strictObject(",
    "const datasetSchema = z.object(",
    "Canonical objects must be strict",
  ],
  [
    "current shape drift",
    "idSchema = z.string().min(1)",
    "idSchema = z.string().min(2)",
    "Generated drift:",
  ],
])("schema check refuses %s without editing the shipped schema", async (_case, from, to, error) => {
  await withExternalCopy(async (root) => {
    const path = join(root, source);
    const original = await readFile(path, "utf8");
    expect(original).toContain(from);
    await writeFile(path, original.replace(from, to));
    const schema = join(root, asset);
    const before = await readFile(schema, "utf8");
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.stderr + result.stdout).toContain(error);
    expect(await readFile(schema, "utf8")).toBe(before);
  });
});
