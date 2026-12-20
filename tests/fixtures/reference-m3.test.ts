import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const cli = fileURLToPath(new URL("../../tools/reference/check-recorded-m3.mjs", import.meta.url));
const fixture = fileURLToPath(new URL("../../fixtures/reference/m3", import.meta.url));
const compactManifest = fileURLToPath(
  new URL("../../fixtures/reference/compact/manifest.json", import.meta.url),
);
const fullManifest = fileURLToPath(
  new URL("../../fixtures/reference/full/manifest.json", import.meta.url),
);

test("sealed T03 compact and full manifests remain byte-unchanged", async () => {
  const compactSha = createHash("sha256")
    .update(await readFile(compactManifest))
    .digest("hex");
  const fullSha = createHash("sha256")
    .update(await readFile(fullManifest))
    .digest("hex");
  expect(compactSha).toBe("10363e98bbd1d9c5215bed1054d9c0238db8278fa93292c073097bfdc0d14a2e");
  expect(fullSha).toBe("a704ede75db74657251bc9d0e8001909bc159f0ce7540f3e9d1a3609f6aff5ee");
});

test("reviewed M3 executed reference and correction ledger pass offline without writes", async () => {
  const beforeExpected = await readFile(join(fixture, "expected.json"));
  const beforeLedger = await readFile(join(fixture, "correction-ledger.json"));
  const result = spawnSync(process.execPath, [cli, "--fixture", fixture], { encoding: "utf8" });
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stdout).toContain("49 reviewed assertions passed");
  expect(result.stdout).toContain("7 M3 intentional-correction ledger entries verified");
  expect(await readFile(join(fixture, "expected.json"))).toEqual(beforeExpected);
  expect(await readFile(join(fixture, "correction-ledger.json"))).toEqual(beforeLedger);
});

test("M3 recorded checker rejects hash-consistent tampering of post-zoom dotplot anchors", async () => {
  const directory = await mkdtemp(join(tmpdir(), "synvista-m3-tamper-"));
  try {
    await cp(fixture, directory, { recursive: true });
    const manifestPath = join(directory, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    for (const [id, rel] of [
      ["raw-results", "raw/results.json"],
      ["untapped-results", "raw/untapped-results.json"],
    ] as const) {
      const targetPath = join(directory, rel);
      const raw = JSON.parse(await readFile(targetPath, "utf8"));
      raw.dotplot.zoomedSelectedAnchors.queryGene[0] = "forged_gene";
      const bytes = JSON.stringify(raw) + "\n";
      const entry = manifest.artifacts.find((item: { id: string }) => item.id === id);
      entry.sha256 = createHash("sha256").update(bytes).digest("hex");
      await writeFile(targetPath, bytes);
    }
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    const result = spawnSync(process.execPath, [cli, "--fixture", directory], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/selected_anchors|expectation failed/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("M3 recorded checker rejects hash-consistent bool-vs-int coercion between R and browser", async () => {
  const directory = await mkdtemp(join(tmpdir(), "synvista-m3-coercion-"));
  try {
    await cp(fixture, directory, { recursive: true });
    const rPath = join(directory, "raw/r-results.json");
    const rRecords = JSON.parse(await readFile(rPath, "utf8"));
    const center = rRecords.find((item: { type: string }) => item.type === "center_microSynteny");
    center.rowsSelected = true;
    const bytes = JSON.stringify(rRecords) + "\n";
    const manifestPath = join(directory, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const entry = manifest.artifacts.find((item: { id: string }) => item.id === "r-results");
    entry.sha256 = createHash("sha256").update(bytes).digest("hex");
    await writeFile(rPath, bytes);
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    const result = spawnSync(process.execPath, [cli, "--fixture", directory], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain("center_microSynteny");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("M3 recorded checker rejects a correction ledger missing a required divergence", async () => {
  const directory = await mkdtemp(join(tmpdir(), "synvista-m3-ledger-"));
  try {
    await cp(fixture, directory, { recursive: true });
    const ledgerPath = join(directory, "correction-ledger.json");
    const ledger = JSON.parse(await readFile(ledgerPath, "utf8"));
    delete ledger.entries["shared-circular-base-pair-scale"];
    const bytes = JSON.stringify(ledger, null, 2) + "\n";
    const manifestPath = join(directory, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const entry = manifest.artifacts.find(
      (item: { id: string }) => item.id === "m3-correction-ledger",
    );
    entry.sha256 = createHash("sha256").update(bytes).digest("hex");
    await writeFile(ledgerPath, bytes);
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

    const result = spawnSync(process.execPath, [cli, "--fixture", directory], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain("shared-circular-base-pair-scale");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
