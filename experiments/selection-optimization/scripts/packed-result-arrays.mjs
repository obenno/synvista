import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2]);
const base = spawnSync(process.execPath, ["scripts/packed-consumer.mjs", out], {
  encoding: "utf8",
});
assert.equal(base.status, 0, base.stderr || base.stdout);
const accepted = JSON.parse(readFileSync(join(out, "accepted.json"), "utf8"));
const consumer = accepted.consumer;
const packageName = "@synvista-experiment/selection-optimization";
const replaceImport = (source) =>
  source.replaceAll('"../dist/index.js"', JSON.stringify(packageName));
writeFileSync(
  join(consumer, "test/result-arrays.test.mjs"),
  replaceImport(readFileSync("test/result-arrays.test.mjs", "utf8")).replace(
    'new URL("../dist/kernel.wasm", import.meta.url)',
    `new URL(import.meta.resolve("${packageName}/kernel.wasm"))`,
  ),
);
writeFileSync(
  join(consumer, "check.ts"),
  replaceImport(readFileSync("test/result-array-types.ts", "utf8")),
);
const commands = [];
function run(command, args, expectSuccess = true) {
  const result = spawnSync(command, args, { cwd: consumer, encoding: "utf8" });
  commands.push({
    command: [command, ...args],
    cwd: consumer,
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  writeFileSync(join(out, "result-array-commands.json"), JSON.stringify(commands, null, 2) + "\n");
  if (expectSuccess) assert.equal(result.status, 0, result.stderr || result.stdout);
  else {
    assert.notEqual(result.status, 0);
    assert.equal(result.signal, null);
  }
  return result;
}
run(process.execPath, ["--test", "test/result-arrays.test.mjs"]);
run("tsc", ["-p", "tsconfig.json"]);
const positive = readFileSync(join(consumer, "check.ts"), "utf8");
writeFileSync(join(consumer, "check.ts"), positive.replace(/^\s*\/\/ @ts-expect-error.*$/gm, ""));
const negative = run("tsc", ["-p", "tsconfig.json"], false);
const diagnostics = [...negative.stdout.matchAll(/error TS(\d+):/g)].map((match) =>
  Number(match[1]),
);
assert.equal(diagnostics.length, 5, negative.stdout);
assert(diagnostics.includes(2379), negative.stdout); // exact-optional undefined
assert(diagnostics.includes(2322), negative.stdout); // unsupported builder
assert(diagnostics.includes(2353), negative.stdout); // unknown option
assert(diagnostics.includes(2542), negative.stdout); // readonly collection
assert(diagnostics.includes(2540), negative.stdout); // readonly row field
writeFileSync(join(consumer, "check.ts"), positive);
writeFileSync(
  join(out, "result-arrays-accepted.json"),
  JSON.stringify(
    {
      ...accepted,
      commands: commands.length,
      strictPositiveNegative: {
        errorsWithoutDirectives: diagnostics.length,
        diagnosticCodes: diagnostics,
      },
      scope:
        "Actual offline tarball install, both backends/result builders, complete rows and strict types. No browser/final matrix acceptance.",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify({ accepted: true, tarballSha256: accepted.tarballSha256, consumer }));
