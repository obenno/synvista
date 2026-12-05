import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve, join } from "node:path";
import { storageRuntimeHashes } from "./storage-identities.mjs";
import { executionTools } from "./execution-identities.mjs";

// Ancillary suites use the same complete source/build/runtime identities as the
// campaign. Dirty diagnostics are explicitly labelled and never campaign cells.
export async function qualificationSource() {
  const root = fileURLToPath(new URL("../", import.meta.url)),
    repo = resolve(root, "../..");
  const git = (...args) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8", maxBuffer: 32 * 1024 ** 2 });
  const sha = async (p) => {
    const h = createHash("sha256");
    for await (const b of createReadStream(p)) h.update(b);
    return h.digest("hex");
  };
  const hashes = {};
  for (const p of git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
    .split("\0")
    .filter(Boolean))
    hashes[p] = await sha(join(repo, p));
  const build = {};
  for (const e of await readdir(join(root, "dist"))) build[e] = await sha(join(root, "dist", e));
  const runtimes = {};
  for (const name of ["node", "bun"]) {
    const r = JSON.parse(
      execFileSync(
        name,
        [
          "-e",
          "console.log(JSON.stringify({execPath:process.execPath,versions:process.versions}))",
        ],
        { encoding: "utf8" },
      ),
    );
    runtimes[name] = { ...r, sha256: await sha(r.execPath) };
  }
  return {
    utc: new Date().toISOString(),
    head: git("rev-parse", "HEAD").trim(),
    status: git("status", "--porcelain"),
    hashes,
    build,
    runtimes,
    runtimeHashes: await storageRuntimeHashes(root),
    executionTools: await executionTools(),
    exclusiveHost: false,
  };
}
