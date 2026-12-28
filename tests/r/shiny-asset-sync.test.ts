import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, test } from "vitest";

const ROOT = process.cwd();
const SCRIPT = resolve(ROOT, "scripts/sync-shiny-assets.mjs");
const SOURCE_BUNDLE = resolve(ROOT, "packages/shiny/dist/bundle/synvista-shiny.js");
const COMMITTED_BUNDLE = resolve(ROOT, "r/inst/htmlwidgets/lib/synvista/synvista-shiny.js");

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("scripts/sync-shiny-assets.mjs", () => {
  test("copies exact bundle bytes to a target path and passes --check, rejecting drift or missing files", () => {
    const dir = mkdtempSync(join(tmpdir(), "synvista-sync-test-"));
    tempDirs.push(dir);
    const dest = join(dir, "lib", "synvista", "synvista-shiny.js");

    // Missing destination fails --check
    const missingCheck = spawnSync(
      process.execPath,
      [SCRIPT, "--check", "--no-build", "--dest", dest],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(missingCheck.status).not.toBe(0);

    // Sync copies exact bytes without rebuilding dist/ during parallel vitest runs
    execFileSync(process.execPath, [SCRIPT, "--no-build", "--dest", dest], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(readFileSync(dest)).toEqual(readFileSync(SOURCE_BUNDLE));

    // Clean --check passes (read-only by default without requiring --no-build)
    const okCheck = spawnSync(process.execPath, [SCRIPT, "--check", "--dest", dest], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(okCheck.status, okCheck.stderr).toBe(0);

    // Mutated byte fails --check
    writeFileSync(dest, `${readFileSync(dest, "utf8")}\n/* drift */\n`, "utf8");
    const driftCheck = spawnSync(
      process.execPath,
      [SCRIPT, "--check", "--no-build", "--dest", dest],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect(driftCheck.status).not.toBe(0);
    expect(`${driftCheck.stdout}\n${driftCheck.stderr}`).toMatch(/drift|mismatch/i);
  });

  test("committed r/inst/htmlwidgets/lib/synvista/synvista-shiny.js matches built @axonflux/synvista-shiny bundle", () => {
    const check = spawnSync(process.execPath, [SCRIPT, "--check", "--no-build"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(check.status, check.stderr).toBe(0);
    expect(readFileSync(COMMITTED_BUNDLE)).toEqual(readFileSync(SOURCE_BUNDLE));
  });
});
