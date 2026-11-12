import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: false });
const records = [];
function run(command, args, cwd = process.cwd(), failure = false) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  records.push({
    command: [command, ...args],
    cwd,
    status: result.status,
    expectedFailure: failure,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  writeFileSync(join(out, "commands.json"), JSON.stringify(records, null, 2) + "\n");
  if (failure) assert.notEqual(result.status, 0);
  else assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const pack = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", out]))[0];
const tarball = join(out, pack.filename);
const consumer = mkdtempSync(join(out, "consumer-"));
writeFileSync(
  join(consumer, "package.json"),
  JSON.stringify({ name: "so-07-installed-consumer", private: true, type: "module" }),
);
run(
  "npm",
  ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
  consumer,
);
const installed = join(consumer, "node_modules/@synvista-experiment/selection-optimization");
assert.equal(lstatSync(installed).isSymbolicLink(), false);
// Import-only package: resolve through a real ESM consumer, never require.resolve.
writeFileSync(
  join(consumer, "measurement-import.mjs"),
  `import * as api from "@synvista-experiment/selection-optimization";
export { api };
export const entry = import.meta.resolve("@synvista-experiment/selection-optimization");
export const wasm = import.meta.resolve("@synvista-experiment/selection-optimization/kernel.wasm");\n`,
);
const members = pack.files.map(({ path }) => {
  const bytes = readFileSync(path);
  const packaged = spawnSync("tar", ["-xOf", tarball, `package/${path}`]);
  assert.equal(packaged.status, 0, String(packaged.stderr));
  assert.deepEqual(packaged.stdout, bytes);
  assert.deepEqual(readFileSync(join(installed, path)), bytes);
  return { path, bytes: bytes.length, sha256: sha(bytes) };
});
writeFileSync(join(out, "artifact-members.json"), JSON.stringify(members, null, 2) + "\n");
for (const dir of ["bench", "test"]) mkdirSync(join(consumer, dir));
for (const file of [
  "bench/fixture.mjs",
  "bench/oracle.mjs",
  "bench/consumer-oracle.mjs",
  "test/completed-fixture.mjs",
])
  copyFileSync(file, join(consumer, file));
const rewrite = (text) =>
  text
    .replaceAll('"../dist/index.js"', '"@synvista-experiment/selection-optimization"')
    .replaceAll(
      'new URL("../dist/kernel.wasm", import.meta.url)',
      'new URL(import.meta.resolve("@synvista-experiment/selection-optimization/kernel.wasm"))',
    );
const tests = [
  "numeric-source.test.mjs",
  "coordinates.test.mjs",
  "coordinate-consumer.test.mjs",
  "coordinate-parity.test.mjs",
  "completed.test.mjs",
  "compact.test.mjs",
  "compact-parity.test.mjs",
  "compact-snapshot.test.mjs",
  "result-compact.test.mjs",
  "result-arrays.test.mjs",
  "snapshot.test.mjs",
  "request-mode.test.mjs",
];
for (const file of tests)
  writeFileSync(join(consumer, "test", file), rewrite(readFileSync(join("test", file), "utf8")));
run(process.execPath, ["--test", ...tests.map((file) => `test/${file}`)], consumer);
const config = {
  compilerOptions: {
    target: "ES2022",
    module: "NodeNext",
    moduleResolution: "NodeNext",
    lib: ["ES2022", "DOM"],
    types: [],
    strict: true,
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    skipLibCheck: false,
    noEmit: true,
  },
  include: ["positive.ts"],
};
writeFileSync(
  join(consumer, "positive.ts"),
  rewrite(readFileSync("test/numeric-source-types.ts", "utf8")),
);
assert.doesNotMatch(
  readFileSync(join(consumer, "positive.ts"), "utf8"),
  /@ts-(ignore|expect-error|nocheck)|\bany\b/,
);
writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify(config));
run("tsc", ["-p", "tsconfig.json"], consumer);
const cases = [
  [
    "import { prepareFixture }",
    'prepareFixture({}, "typescript", { numericSource: "column" });',
    2820,
    /not assignable/,
  ],
  [
    "import { Prepared }",
    'Prepared.prepare({}, "typescript", { numericSource: null });',
    2322,
    /null/,
  ],
  [
    "import { prepareFixture }",
    'prepareFixture({}, "typescript", { numericSource: undefined });',
    2379,
    /exactOptionalPropertyTypes/,
  ],
  [
    "import type { PreparationOptions }",
    'declare const options: PreparationOptions; options.numericSource = "rows";',
    2540,
    /read-only/,
  ],
  [
    "import type { PreparationMetrics }",
    "declare const metrics: PreparationMetrics; metrics.consumerColumnBytes = 0;",
    2540,
    /read-only/,
  ],
  [
    "import type { Prepared }",
    "declare const prepared: Prepared; prepared.numericColumns;",
    2339,
    /does not exist/,
  ],
  [
    "import type { CompactSelection }",
    "declare const selection: CompactSelection; selection.numericColumns;",
    2339,
    /does not exist/,
  ],
  ["import { NumericColumns }", "void NumericColumns;", 2305, /no exported member/],
];
for (const [i, [imports, statement]] of cases.entries())
  writeFileSync(
    join(consumer, `negative-${i}.ts`),
    `${imports} from "@synvista-experiment/selection-optimization";\n${statement}\n`,
  );
writeFileSync(
  join(consumer, "tsconfig.negative.json"),
  JSON.stringify({ ...config, include: cases.map((_, i) => `negative-${i}.ts`) }),
);
const negative = run("tsc", ["-p", "tsconfig.negative.json"], consumer, true);
const diagnostics = [
  ...negative.matchAll(/negative-(\d+)\.ts\((\d+),(\d+)\): error TS(\d+): ([^\n]*)/g),
];
assert.equal(diagnostics.length, cases.length, negative);
for (const [i, [, , code, pattern]] of cases.entries()) {
  const found = diagnostics.filter((d) => Number(d[1]) === i);
  assert.equal(found.length, 1, negative);
  assert.equal(Number(found[0][2]), i === 7 ? 1 : 2);
  assert.equal(Number(found[0][3]), [36, 38, 34, 52, 52, 44, 54, 10][i]);
  assert.equal(Number(found[0][4]), code);
  assert.match(found[0][5], pattern);
}
writeFileSync(
  join(out, "negative-locations.json"),
  JSON.stringify(
    diagnostics.map((d) => ({
      file: `negative-${d[1]}.ts`,
      line: +d[2],
      column: +d[3],
      code: +d[4],
      message: d[5],
    })),
    null,
    2,
  ) + "\n",
);
writeFileSync(
  join(consumer, "closed-exports.mjs"),
  `import assert from "node:assert/strict";
import * as api from "@synvista-experiment/selection-optimization";
assert.equal("NumericColumns" in api, false);
assert.equal("CoordinateAccess" in api, false);
for (const path of ["dist/numeric-columns.js", "dist/compact.js", "dist/coordinate-batch.js"])
  await assert.rejects(import("@synvista-experiment/selection-optimization/" + path), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
console.log("private numeric storage and implementation subpaths are not public exports");\n`,
);
run(process.execPath, ["closed-exports.mjs"], consumer);
writeFileSync(
  join(out, "accepted.json"),
  JSON.stringify(
    {
      tarball,
      tarballSha256: sha(readFileSync(tarball)),
      consumer,
      physicalPackage: installed,
      measurementImportSha256: sha(readFileSync(join(consumer, "measurement-import.mjs"))),
      members: members.length,
      tests,
      negativeErrors: cases.length,
      checks: records.length,
      scope:
        "Untimed real offline physical installation. Both backends/all numeric,snapshot,result axes at public seam; no browser or performance qualification.",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify({ accepted: true, tarball, consumer, members: members.length }));
