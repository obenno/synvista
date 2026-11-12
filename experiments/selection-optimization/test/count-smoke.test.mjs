import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

for (const mode of ["--trial", "--memory"]) {
  test(`count ${mode} refuses stale source before any workload or accepted output`, (t) => {
    const directory = mkdtempSync("/data/tmp/opencode/so-06-stale-");
    t.after(() => rmSync(directory, { recursive: true }));
    const input = join(directory, "manifest.json");
    const output = join(directory, "result.json");
    writeFileSync(input, JSON.stringify({ files: [], protocol: {} }));
    const tail = mode === "--trial" ? ["0"] : ["direct-count-v1", "prepared-first"];
    const rejected = spawnSync(
      process.execPath,
      ["scripts/count-smoke.mjs", mode, output, "typescript", ...tail, input],
      {
        cwd: fileURLToPath(new URL("..", import.meta.url)),
        encoding: "utf8",
      },
    );
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /Measured implementation changed before count/);
    assert.equal(existsSync(output), false);
  });
}
