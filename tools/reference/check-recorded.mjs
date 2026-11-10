// Read-only compact capture assertion seam. Does not execute R or regenerate.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--fixture"))
    throw new Error(
      "Usage: node tools/reference/check-recorded.mjs [--fixture <compact-directory>]; read-only",
    );
  const directory = resolve(args[1] ?? "fixtures/reference/compact");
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
  const raw = JSON.parse(await readFile(join(directory, "raw/results.json"), "utf8"));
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
  const expectations = JSON.parse(await readFile(join(directory, "expected.json"), "utf8"));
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
      ("sha256" in assertion &&
        createHash("sha256").update(JSON.stringify(value)).digest("hex") !== assertion.sha256)
    )
      throw new Error(
        `expectation failed: ${assertion.id}; recorded evidence/expectations require review, never auto-refresh`,
      );
  }
  console.log(
    `Recorded reference: ${expectations.assertions.length} reviewed assertions passed (read-only; no new execution claimed).`,
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
