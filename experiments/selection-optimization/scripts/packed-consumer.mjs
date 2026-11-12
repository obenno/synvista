import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: false });
const records = [];
function run(command, args, cwd = process.cwd()) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  records.push({
    command: [command, ...args],
    cwd,
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  writeFileSync(join(out, "commands.json"), JSON.stringify(records, null, 2) + "\n");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}
const pack = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", out]))[0];
const tarball = join(out, pack.filename);
const consumer = mkdtempSync(join(out, "consumer-"));
writeFileSync(
  join(consumer, "package.json"),
  JSON.stringify({ name: "so-01-independent-consumer", private: true, type: "module" }),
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
writeFileSync(
  join(consumer, "check.ts"),
  readFileSync("test/consumer-types.ts", "utf8").replaceAll(
    '"../dist/index.js"',
    '"@synvista-experiment/selection-optimization"',
  ),
);
writeFileSync(
  join(consumer, "compact-check.ts"),
  readFileSync("test/compact-types.ts", "utf8").replaceAll(
    '"../dist/index.js"',
    '"@synvista-experiment/selection-optimization"',
  ),
);
writeFileSync(
  join(consumer, "negative.ts"),
  readFileSync(join(consumer, "compact-check.ts"), "utf8").replace(
    /^\s*\/\/ @ts-expect-error.*\n/gm,
    "",
  ),
);
for (const file of [
  "compact.test.mjs",
  "compact-parity.test.mjs",
  "compact-snapshot.test.mjs",
  "snapshot.test.mjs",
])
  writeFileSync(
    join(consumer, "test", file),
    readFileSync(join("test", file), "utf8")
      .replaceAll('"../dist/index.js"', '"@synvista-experiment/selection-optimization"')
      .replaceAll(
        'new URL("../dist/kernel.wasm", import.meta.url)',
        'new URL(import.meta.resolve("@synvista-experiment/selection-optimization/kernel.wasm"))',
      ),
  );
for (const file of ["compact-snapshot-types.ts", "snapshot-types.ts"])
  writeFileSync(
    join(consumer, file),
    readFileSync(join("test", file), "utf8").replaceAll(
      '"../dist/index.js"',
      '"@synvista-experiment/selection-optimization"',
    ),
  );
writeFileSync(
  join(consumer, "check.mjs"),
  `
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as api from '@synvista-experiment/selection-optimization';
import {completedFixture} from './test/completed-fixture.mjs';
import {oracle} from './bench/oracle.mjs';
import {expectedConsumers} from './bench/consumer-oracle.mjs';
const module = new WebAssembly.Module(readFileSync(new URL(import.meta.resolve('@synvista-experiment/selection-optimization/kernel.wasm'))));
const value = result => { if (!result.ok) assert.fail(JSON.stringify(result.diagnostics)); return result.value; };
for (const backend of ['typescript', module]) {
  const {data, request} = completedFixture();
  const prepared = value(api.prepareFixture(data, backend));
  const rows = value(prepared.selectRegions(request));
  const expected = expectedConsumers(oracle(data, request));
  assert.deepEqual(api.consumeCount(rows), expected.count);
  assert.deepEqual(api.consumeInspection(rows), expected.inspect);
  assert.deepEqual(api.consumeCoordinates(rows), expected.coordinates);
  assert.deepEqual(api.consumeFullRows(rows), expected['full-rows']);
  assert.equal(api.consumeFullRows(rows).checksum, 2965249994);
  assert.equal(api.consumeCoordinates(rows).checksum, 944682682);
  for (const mode of [null, undefined]) assert.equal(prepared.selectRegions({...request, queryMode: mode}).ok, false);
  prepared.dispose();
  assert.equal(api.consumeFullRows(rows).checksum, 2965249994);
}
console.log('Packed Node: both backends, four completed consumers, exact outputs and corrected modes passed');
`,
);
writeFileSync(
  join(consumer, "tsconfig.json"),
  JSON.stringify({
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
    include: ["check.ts", "compact-check.ts", "compact-snapshot-types.ts", "snapshot-types.ts"],
  }),
);
run(process.execPath, ["check.mjs"], consumer);
run(
  process.execPath,
  [
    "--test",
    "test/compact.test.mjs",
    "test/compact-parity.test.mjs",
    "test/compact-snapshot.test.mjs",
    "test/snapshot.test.mjs",
  ],
  consumer,
);
run("tsc", ["-p", "tsconfig.json"], consumer);
const negativeConfig = JSON.parse(readFileSync(join(consumer, "tsconfig.json"), "utf8"));
negativeConfig.include = ["negative.ts"];
writeFileSync(join(consumer, "tsconfig.negative.json"), JSON.stringify(negativeConfig));
const negative = spawnSync("tsc", ["-p", "tsconfig.negative.json"], {
  cwd: consumer,
  encoding: "utf8",
});
records.push({
  command: ["tsc", "-p", "tsconfig.negative.json"],
  cwd: consumer,
  expectedFailure: true,
  status: negative.status,
  stdout: negative.stdout,
  stderr: negative.stderr,
});
writeFileSync(join(out, "commands.json"), JSON.stringify(records, null, 2) + "\n");
assert.notEqual(negative.status, 0, negative.stdout || negative.stderr);
assert.match(negative.stdout, /Cannot assign to 'revision' because it is a read-only property/);
assert.match(negative.stdout, /not assignable to parameter of type 'SelectionRole'/);
assert.match(negative.stdout, /not assignable to parameter of type 'number'/);
assert.match(negative.stdout, /'ordinals' does not exist/);
assert.match(negative.stdout, /missing.*#private|#private.*missing/);
writeFileSync(
  join(out, "accepted.json"),
  JSON.stringify(
    {
      tarball,
      tarballSha256: createHash("sha256").update(readFileSync(tarball)).digest("hex"),
      consumer,
      checks: records.length,
      scope: "Independent installed Node/declaration smoke; browser matrix belongs to SO-08.",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify({ accepted: true, consumer, tarball }));
