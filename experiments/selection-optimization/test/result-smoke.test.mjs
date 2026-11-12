import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("result-array measurement refuses stale measured code before running or accepting a trial", () => {
  const directory = mkdtempSync("/data/tmp/opencode/so-02-reject-");
  try {
    const manifest = join(directory, "manifest.json");
    const output = join(directory, "trial.json");
    writeFileSync(manifest, JSON.stringify({ files: [] }));
    const result = spawnSync(
      process.execPath,
      [
        "scripts/smoke-result-arrays.mjs",
        "--trial",
        output,
        "typescript",
        "control",
        "0",
        manifest,
      ],
      { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8" },
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Measured implementation changed before trial/);
    assert.equal(existsSync(output), false);
  } finally {
    rmSync(directory, { recursive: true });
  }
});
