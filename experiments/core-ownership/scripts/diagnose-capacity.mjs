// Noncampaign bounded diagnostic. One named candidate, explicit source/dirty seal.
import { mkdir, writeFile, readFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { runBounded, resourcePolicy } from "./capacity-process.mjs";
const [dir, candidate, size, profile, seed = "11"] = process.argv.slice(2);
const destination = resolve(dir),
  root = fileURLToPath(new URL("../", import.meta.url));
await mkdir(destination);
const tmp = join(destination, "files");
await mkdir(tmp);
const paths = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { cwd: root },
)
  .toString()
  .split("\0")
  .filter(Boolean);
const hashes = {};
for (const p of paths)
  hashes[p] = createHash("sha256")
    .update(await readFile(join(root, p)))
    .digest("hex");
await writeFile(
  join(destination, "source.json"),
  JSON.stringify(
    {
      utc: new Date().toISOString(),
      head: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root }).toString().trim(),
      diff: execFileSync("git", ["diff"], { cwd: root }).toString(),
      hashes,
    },
    null,
    2,
  ),
);
const args = [
  `--max-old-space-size=${resourcePolicy.nodeOldSpaceMiB}`,
  join(root, "scripts/qualify-capacity.mjs"),
  "--worker",
  size,
  profile,
  candidate,
  seed,
];
const r = await runBounded(args, {
  cwd: root,
  environment: {
    TMPDIR: tmp,
    CO_STORAGE_TEMP_ROOT: tmp,
  },
});
const output = r.status === 0 && !r.error ? JSON.parse(r.stdout) : null;
const residualEntries = await readdir(tmp);
await writeFile(
  join(destination, "receipt.json"),
  JSON.stringify(
    {
      scope: "noncampaign bounded diagnostic; never merged into campaign",
      utc: new Date().toISOString(),
      command: [process.execPath, ...args],
      resourcePolicy,
      ...r,
      candidate,
      spec: {
        id: "noncampaign-diagnostic",
        runtime: "node",
        features: Number(size),
        profile,
        seed: Number(seed),
      },
      outcome:
        output?.ok && r.phaseTiming?.complete
          ? "pass"
          : r.error?.message === "host-memory-preflight"
            ? "skip"
            : "fail",
      output,
      residualEntries,
      residual: { files: residualEntries },
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    destination,
    status: r.status,
    error: r.error,
    wall: r.processWallSeconds,
    rss: r.observedPeakBytes,
  }),
);
