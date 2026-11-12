import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

for (const mode of ["--trial", "--memory", "--gather"])
  test(`numeric ${mode} refuses stale bytes before timed work or acceptance`, () => {
    const directory = mkdtempSync("/data/tmp/opencode/so-07-stale-");
    const manifest = join(directory, "manifest.json");
    const output = join(directory, "output.json");
    writeFileSync(manifest, JSON.stringify({ files: [] }));
    const result = spawnSync(
      process.execPath,
      ["scripts/numeric-smoke.mjs", mode, output, "typescript", "rows", "0", manifest],
      {
        cwd: fileURLToPath(new URL("..", import.meta.url)),
        encoding: "utf8",
      },
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Measured code changed before numeric/);
    assert.equal(existsSync(output), false);
    // Preserve the tiny failed-protocol receipt; no cleanup during this ticket.
    writeFileSync(
      join(directory, "receipt.json"),
      JSON.stringify(
        { mode, status: result.status, stdout: result.stdout, stderr: result.stderr },
        null,
        2,
      ),
    );
  });
