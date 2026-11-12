import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: false });
const commands = [];
function run(command, args, cwd = process.cwd()) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  commands.push({
    command: [command, ...args],
    cwd,
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  writeFileSync(join(out, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
  assert.equal(result.status, 0, result.stderr || result.stdout);
}
run(process.execPath, ["scripts/packed-consumer.mjs", join(out, "base")]);
const base = JSON.parse(readFileSync(join(out, "base/accepted.json"), "utf8"));
const packageName = "@synvista-experiment/selection-optimization";
writeFileSync(
  join(base.consumer, "test/snapshot.test.mjs"),
  readFileSync("test/snapshot.test.mjs", "utf8")
    .replaceAll('"../dist/index.js"', JSON.stringify(packageName))
    .replaceAll(
      'new URL("../dist/kernel.wasm", import.meta.url)',
      `new URL(import.meta.resolve(${JSON.stringify(packageName + "/kernel.wasm")}))`,
    ),
);
writeFileSync(
  join(base.consumer, "snapshot-check.ts"),
  readFileSync("test/snapshot-types.ts", "utf8").replaceAll(
    '"../dist/index.js"',
    JSON.stringify(packageName),
  ),
);
const config = JSON.parse(readFileSync(join(base.consumer, "tsconfig.json"), "utf8"));
config.include.push("snapshot-check.ts");
writeFileSync(join(base.consumer, "tsconfig.json"), JSON.stringify(config, null, 2) + "\n");
run(process.execPath, ["--test", "test/snapshot.test.mjs"], base.consumer);
run("tsc", ["-p", "tsconfig.json"], base.consumer);
writeFileSync(
  join(out, "accepted.json"),
  JSON.stringify(
    {
      ...base,
      checks: commands.length,
      scope:
        "Actual installed tarball, snapshot behavior on both backends/builders, strict positive/negative declarations; browser matrix remains SO-08.",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(
  JSON.stringify({ accepted: true, tarballSha256: base.tarballSha256, consumer: base.consumer }),
);
