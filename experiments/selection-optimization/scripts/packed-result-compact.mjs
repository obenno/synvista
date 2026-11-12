import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2]);
const base = spawnSync(process.execPath, ["scripts/packed-result-arrays.mjs", out], {
  encoding: "utf8",
});
assert.equal(base.status, 0, base.stderr || base.stdout);
const accepted = JSON.parse(readFileSync(join(out, "result-arrays-accepted.json"), "utf8"));
const consumer = accepted.consumer;
const packageName = "@synvista-experiment/selection-optimization";
const replaceImport = (source) =>
  source.replaceAll('"../dist/index.js"', JSON.stringify(packageName));
writeFileSync(
  join(consumer, "test/result-compact.test.mjs"),
  replaceImport(readFileSync("test/result-compact.test.mjs", "utf8")).replace(
    'new URL("../dist/kernel.wasm", import.meta.url)',
    `new URL(import.meta.resolve("${packageName}/kernel.wasm"))`,
  ),
);
writeFileSync(
  join(consumer, "result-compact-types.ts"),
  replaceImport(readFileSync("test/result-compact-types.ts", "utf8")),
);
const config = JSON.parse(readFileSync(join(consumer, "tsconfig.json"), "utf8"));
config.include.push("result-compact-types.ts");
writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify(config));
const commands = [];
function run(command, args, cwd = consumer, expectSuccess = true) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  commands.push({
    command: [command, ...args],
    cwd,
    status: result.status,
    expectedFailure: !expectSuccess,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  writeFileSync(
    join(out, "result-compact-commands.json"),
    JSON.stringify(commands, null, 2) + "\n",
  );
  if (expectSuccess) assert.equal(result.status, 0, result.stderr || result.stdout);
  else {
    assert.notEqual(result.status, 0);
    assert.equal(result.signal, null);
  }
  return result;
}
run(process.execPath, ["--test", "test/result-compact.test.mjs"]);
run("tsc", ["-p", "tsconfig.json"]);
const positive = readFileSync(join(consumer, "result-compact-types.ts"), "utf8");
writeFileSync(
  join(consumer, "result-compact-types.ts"),
  positive.replace(/^\s*\/\/ @ts-expect-error.*$/gm, ""),
);
const negative = run("tsc", ["-p", "tsconfig.json"], consumer, false);
const diagnostics = [...negative.stdout.matchAll(/error TS(\d+):/g)].map((match) =>
  Number(match[1]),
);
assert.equal(diagnostics.length, 4, negative.stdout);
assert.deepEqual(diagnostics, [2339, 2740, 2339, 2554]);
writeFileSync(join(consumer, "result-compact-types.ts"), positive);
// Retain result-builder, snapshot and compact standalone declaration coverage too.
const snapshotPositive = readFileSync(join(consumer, "snapshot-types.ts"), "utf8");
writeFileSync(
  join(consumer, "snapshot-types.ts"),
  snapshotPositive.replace(/^\s*\/\/ @ts-expect-error.*$/gm, ""),
);
const snapshotNegative = run("tsc", ["-p", "tsconfig.json"], consumer, false);
const snapshotDiagnostics = [...snapshotNegative.stdout.matchAll(/error TS(\d+):/g)].map((match) =>
  Number(match[1]),
);
assert.equal(snapshotDiagnostics.length, 4, snapshotNegative.stdout);
assert.deepEqual(snapshotDiagnostics, [2322, 2322, 2375, 2540]);
writeFileSync(join(consumer, "snapshot-types.ts"), snapshotPositive);
run(
  process.execPath,
  [
    "scripts/replay-result-compact.mjs",
    join(consumer, "node_modules", packageName),
    join(out, "untimed-replay.json"),
  ],
  process.cwd(),
);
writeFileSync(
  join(out, "result-compact-accepted.json"),
  JSON.stringify(
    {
      ...accepted,
      commands: commands.length,
      strictCombinedNegative: {
        errorsWithoutDirectives: diagnostics.length,
        diagnosticCodes: diagnostics,
      },
      strictSnapshotNegative: {
        errorsWithoutDirectives: snapshotDiagnostics.length,
        diagnosticCodes: snapshotDiagnostics,
      },
      scope:
        "Actual offline installed eager/compact combination and untimed10k replay only; not a timing or final matrix receipt.",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(
  JSON.stringify({ accepted: true, tarballSha256: accepted.tarballSha256, consumer, timed: false }),
);
