import { readFileSync, statfsSync } from "node:fs";
import { cpus, freemem, loadavg, platform, release, totalmem } from "node:os";
import { nodeRuntime, runBrowser, verifyResult } from "./runtime.mjs";
import { verifyArtifact, read, sha, write } from "./io.mjs";
const [artifactDirectory, specFile, destination] = process.argv.slice(2);
const artifact = verifyArtifact(artifactDirectory),
  spec = read(specFile);
const host = () => ({
  at: new Date().toISOString(),
  platform: platform(),
  release: release(),
  cpus: cpus().map((c) => c.model),
  totalmem: totalmem(),
  freemem: freemem(),
  load: loadavg(),
  meminfo: readFileSync("/proc/meminfo", "utf8"),
  disk: statfsSync(artifactDirectory),
  resourceUsage: process.resourceUsage(),
});
const before = host();
try {
  const runtime =
    spec.engine === "node" ? await nodeRuntime(artifact, spec) : await runBrowser(artifact, spec);
  verifyResult(runtime, spec);
  verifyArtifact(artifactDirectory);
  write(destination, {
    spec,
    specSha256: sha(readFileSync(specFile)),
    before,
    after: host(),
    runtime,
  });
} catch (error) {
  write(`${destination}.failure.json`, {
    spec,
    error: String(error.stack ?? error),
    partial: error.runtimeReceipt ?? null,
  });
  throw error;
}
