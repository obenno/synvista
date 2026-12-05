import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
const root = fileURLToPath(new URL("../", import.meta.url));

test("public declarations are precise, deeply readonly and independent of host/Zod declarations", async (t) => {
  const dir = await mkdtemp(join(root, ".local-types-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const prefix =
    'import { prepareDataset, selectRegions, exportSnapshot, type SyntenyDataset, type JsonValue, type GenomeAssembly } from "../dist/index.js";\n';
  const path = join(dir, "consumer.ts");
  await writeFile(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        lib: ["ES2022"],
        types: [],
        module: "NodeNext",
        strict: true,
        exactOptionalPropertyTypes: true,
        skipLibCheck: false,
        noEmit: true,
      },
      files: ["consumer.ts"],
    }),
  );
  const compile = () =>
    spawnSync(
      process.execPath,
      [
        join(root, "node_modules/typescript/bin/tsc"),
        "-p",
        join(dir, "tsconfig.json"),
        "--listFiles",
      ],
      { encoding: "utf8" },
    );
  await writeFile(
    path,
    prefix +
      'const optional: GenomeAssembly = { id: "a", accession: null, label: undefined }; const recursive: JsonValue = { a: [null, { x: true }] }; const p = prepareDataset({}); if (p.ok) { const r = exportSnapshot(p.value); if (r.ok) { const id: string = r.value.features[0].id; } }',
  );
  const positive = compile();
  assert.equal(positive.status, 0, positive.stdout + positive.stderr);
  assert.doesNotMatch(positive.stdout, /node_modules\/zod|lib\.dom\.|@types\/node/);
  const negatives = [
    "const value: JsonValue = { nested: [() => 1] };",
    "const value: JsonValue = { nested: [undefined] };",
    'const value: GenomeAssembly = { id: "a" };',
    "const value: GenomeAssembly = { id: 1, accession: null };",
    "const p = prepareDataset({}); if (p.ok) { const r = exportSnapshot(p.value); if (r.ok) r.value.features[0].start = 9; }",
    'const p = prepareDataset({}); if (p.ok) { const r = selectRegions(p.value, { query: { sequence: {assemblyId: "a", sequenceId: "c"}, start: 0, end: 1 }, subject: { sequence: {assemblyId: "a", sequenceId: "c"}, start: 0, end: 1 } }); if (r.ok) r.value.queryFeatures.push({}); }',
  ];
  for (const negative of negatives) {
    await writeFile(path, prefix + negative);
    const result = compile();
    assert.notEqual(result.status, 0, negative);
    assert.match(result.stdout, /error TS/);
  }
});
