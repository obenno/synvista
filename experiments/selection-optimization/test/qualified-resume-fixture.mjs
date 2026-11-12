// Filesystem contract fixture only: no real package or measured runtime.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { measuredFiles } from "../scripts/qualification/io.mjs";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const write = (path, data) => writeFileSync(path, JSON.stringify(data), { flag: "wx" });

export function resumeFixture() {
  const directory = mkdtempSync(
    `${process.env.SO08_TEST_ROOT ?? "/data/tmp/opencode"}/so08-namespace-`,
  );
  for (const name of ["artifact", "installed", "served", "consumer", "results"])
    mkdirSync(join(directory, name));
  writeFileSync(join(directory, "package.tgz"), "synthetic only");
  const importer = "throw Error('invalid resume must not execute a runtime');";
  writeFileSync(join(directory, "consumer/measurement-import.mjs"), importer);
  const artifact = {
    tarball: join(directory, "package.tgz"),
    tarballSha256: sha("synthetic only"),
    installed: join(directory, "installed"),
    served: join(directory, "served"),
    consumer: join(directory, "consumer"),
    members: [],
    harness: [],
    measurementImportSha256: sha(importer),
  };
  write(join(directory, "artifact/artifact.json"), artifact);
  write(join(directory, "artifact/accepted.json"), { node: true, chromium: true, firefox: true });
  const spec = {
    mode: "gather",
    engine: "node",
    backend: "typescript",
    size: 0,
    candidate: { id: "synthetic-only" },
    sampling: { individual: 0, batches: 0 },
  };
  const executable = { path: process.execPath, sha256: sha(readFileSync(process.execPath)) };
  const protocol = {
    id: "so08-qualified-v1",
    status: "frozen",
    measuredFiles: measuredFiles(),
    engines: ["node", "chromium", "firefox"],
    sizes: [10000, 100000, 1000000],
    replicas: 3,
    artifactDirectory: join(directory, "artifact"),
    artifactManifestSha256: sha(readFileSync(join(directory, "artifact/artifact.json"))),
    qualificationSha256: sha(readFileSync(join(directory, "artifact/accepted.json"))),
    tarballSha256: artifact.tarballSha256,
    executables: { node: executable },
    versions: { node: process.version },
    schedule: [
      { id: "earlier-missing", spec },
      { id: "later-damaged", spec },
      { id: "outside-labeled-pilot", spec },
    ],
  };
  const path = join(directory, "protocol.json");
  write(path, protocol);
  const protocolHash = sha(readFileSync(path));
  writeFileSync(`${path}.sha256`, protocolHash);
  const out = join(directory, "results");
  write(join(out, "identity.json"), {
    protocolHash,
    protocolId: protocol.id,
    artifactHash: artifact.tarballSha256,
    label: "SO08 runner qualification PILOT only",
    pilotLimit: 2,
  });
  function complete(name, item = protocol.schedule[1]) {
    const target = join(out, name);
    mkdirSync(target);
    write(join(target, "spec.json"), item.spec);
    write(join(target, "result.json"), {
      spec: item.spec,
      specSha256: sha(readFileSync(join(target, "spec.json"))),
      runtime: {
        identity: { engine: "node", version: process.version, executableSha256: executable.sha256 },
        result: {
          candidate: spec.candidate,
          size: 0,
          expectedSum: 0,
          cells: [
            { source: "rows", access: "sequential", individual: [], batches: [] },
            { source: "rows", access: "indexed", individual: [], batches: [] },
            { source: "columns", access: "sequential", individual: [], batches: [] },
            { source: "columns", access: "indexed", individual: [], batches: [] },
          ],
        },
      },
    });
    write(join(target, "command.json"), { syntheticOnly: true });
    writeFileSync(join(target, "stdout.txt"), "synthetic output preserved");
    writeFileSync(join(target, "stderr.txt"), "");
    write(join(target, "completed.json"), {
      protocolHash,
      item,
      files: ["spec.json", "result.json", "command.json", "stdout.txt", "stderr.txt"].map(
        (path) => ({
          path,
          sha256: sha(readFileSync(join(target, path))),
        }),
      ),
    });
    return target;
  }
  return { path, out, protocol, complete };
}
