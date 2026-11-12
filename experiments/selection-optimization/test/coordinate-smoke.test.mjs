import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

for (const mode of ["--trial", "--memory"])
  test(`coordinate ${mode} rejects stale measured bytes before timing or writing acceptance`, (t) => {
    const directory = mkdtempSync("/data/tmp/opencode/so-05-stale-");
    t.after(() => rmSync(directory, { recursive: true }));
    const manifest = join(directory, "manifest.json");
    const output = join(directory, "output.json");
    writeFileSync(manifest, JSON.stringify({ files: [] }));
    const args =
      mode === "--trial"
        ? [mode, output, "typescript", "0", manifest]
        : [mode, output, "typescript", "compact-batches-v1", "prepared-first", manifest];
    const result = spawnSync(process.execPath, ["scripts/coordinates-smoke.mjs", ...args], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Measured code changed before coordinate/);
    assert.equal(existsSync(output), false);
  });
