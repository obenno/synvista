import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: false });
const records = [];
function run(command, args, cwd = process.cwd(), expectedFailure = false) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  records.push({
    command: [command, ...args],
    cwd,
    status: result.status,
    expectedFailure,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  writeFileSync(join(out, "commands.json"), JSON.stringify(records, null, 2) + "\n");
  if (expectedFailure) assert.notEqual(result.status, 0);
  else assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}
const pack = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", out]))[0];
const tarball = join(out, pack.filename);
const consumer = mkdtempSync(join(out, "consumer-"));
writeFileSync(
  join(consumer, "package.json"),
  JSON.stringify({
    name: "so-05-independent-consumer",
    private: true,
    type: "module",
  }),
);
run(
  "npm",
  ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
  consumer,
);
for (const directory of ["bench", "test"]) mkdirSync(join(consumer, directory));
for (const file of [
  "bench/fixture.mjs",
  "bench/oracle.mjs",
  "bench/consumer-oracle.mjs",
  "test/completed-fixture.mjs",
])
  copyFileSync(file, join(consumer, file));
const tests = [
  "coordinates.test.mjs",
  "coordinate-consumer.test.mjs",
  "coordinate-parity.test.mjs",
  "completed.test.mjs",
];
for (const file of tests)
  writeFileSync(
    join(consumer, "test", file),
    readFileSync(join("test", file), "utf8")
      .replaceAll('"../dist/index.js"', '"@synvista-experiment/selection-optimization"')
      .replaceAll(
        'new URL("../dist/kernel.wasm", import.meta.url)',
        'new URL(import.meta.resolve("@synvista-experiment/selection-optimization/kernel.wasm"))',
      ),
  );
for (const file of [
  "coordinate-types.ts",
  "compact-types.ts",
  "compact-snapshot-types.ts",
  "consumer-types.ts",
])
  writeFileSync(
    join(consumer, file),
    readFileSync(join("test", file), "utf8").replaceAll(
      '"../dist/index.js"',
      '"@synvista-experiment/selection-optimization"',
    ),
  );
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
  include: [
    "coordinate-types.ts",
    "compact-types.ts",
    "compact-snapshot-types.ts",
    "consumer-types.ts",
  ],
};
writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify(config));
run(process.execPath, ["--test", ...tests.map((file) => `test/${file}`)], consumer);
run("tsc", ["-p", "tsconfig.json"], consumer);
writeFileSync(
  join(consumer, "negative.ts"),
  readFileSync(join(consumer, "coordinate-types.ts"), "utf8").replace(
    /^\s*\/\/ @ts-expect-error.*\n/gm,
    "",
  ),
);
writeFileSync(
  join(consumer, "tsconfig.negative.json"),
  JSON.stringify({ ...config, include: ["negative.ts"] }),
);
const negative = run("tsc", ["-p", "tsconfig.negative.json"], consumer, true);
assert.equal((negative.match(/error TS\d+:/g) ?? []).length, 8);
for (const pattern of [
  /read-only property/,
  /'buffer' does not exist/,
  /Type 'string' is not assignable/,
  /Float32Array/,
  /Float64Array/,
  /'pairs' is missing/,
  /'pairGeometry' is missing/,
  /'other' does not exist/,
])
  assert.match(negative, pattern);
writeFileSync(
  join(out, "accepted.json"),
  JSON.stringify(
    {
      tarball,
      tarballSha256: createHash("sha256").update(readFileSync(tarball)).digest("hex"),
      consumer,
      checks: records.length,
      scope:
        "Real offline installed package, public geometry/lifetime/atomicity tests on both backends/builders; strict declarations and eight unsuppressed negative errors. Browser qualification remains SO08.",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify({ accepted: true, tarball, consumer }));
