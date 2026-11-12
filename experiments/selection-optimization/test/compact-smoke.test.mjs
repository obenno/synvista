import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("compact measurement refuses a stale source manifest before running or accepting a timed workload", (t) => {
  const directory = mkdtempSync("/data/tmp/opencode/so-04-stale-");
  t.after(() => rmSync(directory, { recursive: true }));
  const input = join(directory, "manifest.json");
  const output = join(directory, "result.json");
  writeFileSync(input, JSON.stringify({ files: [], protocol: {} }));
  const rejected = spawnSync(
    process.execPath,
    ["scripts/compact-smoke.mjs", "--trial", output, "typescript", "0", input],
    {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
    },
  );
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /Measured implementation changed before compact trial/);
  assert.equal(existsSync(output), false);
});
