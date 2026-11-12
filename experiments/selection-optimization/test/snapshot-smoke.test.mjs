import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
for (const mode of ["--trial", "--memory"])
  test(`snapshot ${mode} rejects stale code before timing or writing evidence`, () => {
    const directory = mkdtempSync("/data/tmp/opencode/so-03-stale-");
    try {
      const manifest = join(directory, "manifest.json");
      const output = join(directory, "result.json");
      writeFileSync(manifest, JSON.stringify({ files: [] }));
      const result = spawnSync(
        process.execPath,
        [
          "--expose-gc",
          "scripts/snapshot-smoke.mjs",
          mode,
          output,
          "typescript",
          "dense",
          "0",
          manifest,
        ],
        { cwd: root, encoding: "utf8" },
      );
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Measured code changed before trial/);
      assert.equal(existsSync(output), false);
    } finally {
      rmSync(directory, { recursive: true });
    }
  });
