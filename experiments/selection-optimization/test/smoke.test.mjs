import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const temp = (label) => mkdtempSync(`/data/tmp/opencode/so-01-${label}-`);
test("measurement rejects a stale source manifest before accepting any trial", () => {
  const directory = temp("reject");
  try {
    const manifest = {
      files: [],
      protocol: {
        features: 0,
        fixtureSeed: 1,
        requestSeed: 2,
        kinds: ["sparse"],
        requestsPerKind: 1,
      },
      fixtureHash: "wrong",
      workloadHash: "wrong",
    };
    const input = join(directory, "manifest.json");
    const output = join(directory, "result.json");
    writeFileSync(input, JSON.stringify(manifest));
    const rejected = spawnSync(
      process.execPath,
      ["scripts/smoke.mjs", "--trial", output, "typescript", "0", input],
      {
        cwd: root,
        encoding: "utf8",
      },
    );
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /Measured implementation changed before trial/);
    assert.equal(existsSync(output), false);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("baseline acquisition rejects a changed seal before creating a derivative", () => {
  const directory = temp("seal");
  try {
    const scripts = join(directory, "scripts");
    mkdirSync(scripts);
    copyFileSync(join(root, "scripts/acquire-baseline.py"), join(scripts, "acquire-baseline.py"));
    const seal = join(directory, "changed-seal.json");
    writeFileSync(seal, "{}\n");
    writeFileSync(join(directory, "baseline.json"), JSON.stringify({ seal_path: seal }));
    const output = join(directory, "derivative");
    const rejected = spawnSync("python3", [join(scripts, "acquire-baseline.py"), "--out", output], {
      cwd: directory,
      encoding: "utf8",
    });
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /Baseline seal mismatch/);
    assert.equal(existsSync(output), false);
  } finally {
    rmSync(directory, { recursive: true });
  }
});
