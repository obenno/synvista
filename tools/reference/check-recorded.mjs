// Read-only compact capture assertion seam. Does not execute R or regenerate.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectFixtureFile } from "../../scripts/fixtures/files.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function checkAssertions(semantic, expectations) {
  if (!Array.isArray(expectations.assertions) || expectations.assertions.length === 0)
    throw new Error("reviewed expectations must contain assertions");
  for (const assertion of expectations.assertions) {
    if (!["equals", "sha256", "length"].some((key) => key in assertion))
      throw new Error(`assertion requires a comparison: ${assertion.id}`);
    let value = semantic;
    for (const key of assertion.path) value = value[key];
    if (
      ("equals" in assertion && !isDeepStrictEqual(value, assertion.equals)) ||
      ("length" in assertion && value.length !== assertion.length) ||
      ("sha256" in assertion && sha256(JSON.stringify(value)) !== assertion.sha256)
    )
      throw new Error(
        `expectation failed: ${assertion.id}; recorded evidence/expectations require review, never auto-refresh`,
      );
  }
  return expectations.assertions.length;
}

try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--fixture"))
    throw new Error(
      "Usage: node tools/reference/check-recorded.mjs [--fixture <compact-directory>]; read-only",
    );
  const directory = await realpath(args[1] ?? "fixtures/reference/compact");
  const integrity = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../../scripts/fixtures/check.mjs", import.meta.url)),
      "--root",
      directory,
    ],
    { encoding: "utf8" },
  );
  if (integrity.status !== 0) throw new Error(integrity.stdout + integrity.stderr);
  const manifestPath = join(directory, "manifest.json");
  await inspectFixtureFile(directory, manifestPath);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.provenance.capture?.mode !== "controlled-harness")
    throw new Error("Expected a compact controlled-harness recording.");
  async function readArtifact(id) {
    const artifact = manifest.artifacts.find((entry) => entry.id === id);
    const path = join(directory, artifact.path);
    await inspectFixtureFile(directory, path);
    const bytes = await readFile(path);
    if (sha256(bytes) !== artifact.sha256) throw new Error(`SHA-256 mismatch: ${id}`);
    return JSON.parse(bytes.toString("utf8"));
  }
  const raw = await readArtifact(manifest.provenance.capture.rawResultsArtifactId);
  const compact = raw.map((record) =>
    Object.fromEntries(
      [
        "id",
        "mode",
        "outcome",
        "scoreType",
        "loadedState",
        "macro",
        "steps",
        "errors",
        "warnings",
      ].map((key) => [key, record[key]]),
    ),
  );
  const semantic = { compact };
  let count = 0;
  for (const { artifactId } of manifest.expectations)
    count += checkAssertions(semantic, await readArtifact(artifactId));
  console.log(
    `Recorded reference: ${count} reviewed assertions passed (read-only; no new execution claimed).`,
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
