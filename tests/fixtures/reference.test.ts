import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const cli = fileURLToPath(new URL("../../tools/reference/check-recorded.mjs", import.meta.url));
const fixture = fileURLToPath(new URL("../../fixtures/reference/compact", import.meta.url));

test("reviewed compact executed evidence passes without R, network or expected-output writes", async () => {
  const before = await readFile(join(fixture, "expected.json"));
  const result = spawnSync(process.execPath, [cli, "--fixture", fixture], { encoding: "utf8" });
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("36 reviewed assertions passed");
  expect(await readFile(join(fixture, "expected.json"))).toEqual(before);
});

test("recorded compact R evidence rejects an invented partner even with consistent byte hashes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "synvista-captured-"));
  try {
    await cp(fixture, directory, { recursive: true });
    const path = join(directory, "raw/results.json");
    const results = JSON.parse(await readFile(path, "utf8"));
    results[0].steps[0].result.microAnchors.s_Gene[9] = "invented";
    const bytes = JSON.stringify(results);
    await writeFile(path, bytes);
    const manifestPath = join(directory, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.artifacts.find((artifact: { id: string }) => artifact.id === "raw-results").sha256 =
      createHash("sha256").update(bytes).digest("hex");
    await writeFile(manifestPath, JSON.stringify(manifest));

    const result = spawnSync(process.execPath, [cli, "--fixture", directory], { encoding: "utf8" });

    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain("expectation failed");
    expect(await readFile(join(directory, "expected.json"))).toEqual(
      await readFile(join(fixture, "expected.json")),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
