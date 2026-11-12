import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2]);
// Preserve the existing installed snapshot/result/compact tests and declarations.
const base = spawnSync(process.execPath, ["scripts/packed-result-compact.mjs", out], {
  encoding: "utf8",
});
assert.equal(base.status, 0, base.stderr || base.stdout);
const accepted = JSON.parse(readFileSync(join(out, "result-compact-accepted.json"), "utf8"));
const consumer = accepted.consumer;
const packageName = "@synvista-experiment/selection-optimization";
const replaceImport = (source) =>
  source.replaceAll('"../dist/index.js"', JSON.stringify(packageName));
writeFileSync(
  join(consumer, "test/counts.test.mjs"),
  replaceImport(readFileSync("test/counts.test.mjs", "utf8")).replace(
    'new URL("../dist/kernel.wasm", import.meta.url)',
    `new URL(import.meta.resolve("${packageName}/kernel.wasm"))`,
  ),
);
const positive = replaceImport(readFileSync("test/count-types.ts", "utf8"));
writeFileSync(join(consumer, "count-types.ts"), positive);
const config = JSON.parse(readFileSync(join(consumer, "tsconfig.json"), "utf8"));
config.include.push("count-types.ts");
writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify(config));
const commands = [];
function run(command, args, success = true) {
  const result = spawnSync(command, args, { cwd: consumer, encoding: "utf8" });
  commands.push({
    command: [command, ...args],
    cwd: consumer,
    status: result.status,
    expectedFailure: !success,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  writeFileSync(join(out, "count-commands.json"), JSON.stringify(commands, null, 2) + "\n");
  if (success) assert.equal(result.status, 0, result.stderr || result.stdout);
  else {
    assert.notEqual(result.status, 0);
    assert.equal(result.signal, null);
  }
  return result;
}
run(process.execPath, ["--test", "test/counts.test.mjs"]);
run("tsc", ["-p", "tsconfig.json"]);
writeFileSync(
  join(consumer, "count-types.ts"),
  positive.replace(/^\s*\/\/ @ts-expect-error.*$/gm, ""),
);
const negative = run("tsc", ["-p", "tsconfig.json"], false);
const codes = [...negative.stdout.matchAll(/error TS(\d+):/g)].map((m) => Number(m[1]));
assert.deepEqual(codes, [2540, 2540, 2339, 2339, 2322, 2379], negative.stdout);
for (const text of ["queryFeatures", "revision", "ordinals", "push", "null", "undefined"])
  assert(negative.stdout.includes(text), `Missing intended negative diagnostic: ${text}`);
writeFileSync(join(consumer, "count-types.ts"), positive);
// A separate no-directive/no-waiver positive source, not only expected-error compilation.
writeFileSync(
  join(consumer, "count-positive.ts"),
  `
import { prepareFixture, consumeDirectCount } from '${packageName}';
import type { Fixture, Request, RegionCounts, CountReceipt, Result } from '${packageName}';
declare const input: Fixture;
declare const request: Request;
declare const module: WebAssembly.Module;
const backends: readonly ('typescript' | WebAssembly.Module)[] = ['typescript', module];
for (const backend of backends) {
  const prepared = prepareFixture(input, backend, { snapshotArrayBuilder: 'dense', resultArrayBuilder: 'indexed-fill' });
  if (prepared.ok) {
    const counts: Result<RegionCounts> = prepared.value.countRegions(request);
    const profile = prepared.value.profileCountQuery(request);
    if (counts.ok && profile.ok) {
      const receipt: CountReceipt = consumeDirectCount(counts.value);
      const mode: 'contained' | 'overlap' = profile.value.value.queryMode;
      void [receipt, mode];
    }
  }
}
`,
);
const strict = { ...config, include: ["count-positive.ts"] };
writeFileSync(join(consumer, "tsconfig.count-positive.json"), JSON.stringify(strict));
run("tsc", ["-p", "tsconfig.count-positive.json"]);
writeFileSync(
  join(out, "counts-accepted.json"),
  JSON.stringify(
    {
      ...accepted,
      commands: commands.length,
      strictCountNegative: { errors: codes.length, codes },
      scope:
        "Actual offline installed Node public runtime, all independent option axes and strict types; no browser/final-matrix acceptance.",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify({ accepted: true, consumer, tarballSha256: accepted.tarballSha256 }));
