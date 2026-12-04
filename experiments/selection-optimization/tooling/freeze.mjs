import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cpus, platform, release, totalmem } from "node:os";
import { fileURLToPath } from "node:url";
import { candidates } from "../bench/qualified-candidates.mjs";
import { workloadInput } from "../bench/qualified-workload.mjs";
import { oracle } from "../bench/oracle.mjs";
import { scalableConsumers } from "../bench/scalable-reference.mjs";
import {
  command,
  jsonHash,
  measuredFiles,
  read,
  sha,
  verifyArtifact,
  write,
} from "../scripts/qualification/io.mjs";

export function diffMeasuredFiles(currentFiles, previousFiles) {
  const previousByPath = new Map(previousFiles.map((file) => [file.path, file]));
  return currentFiles.filter((current) => {
    const previous = previousByPath.get(current.path);
    return !previous || jsonHash(current) !== jsonHash(previous);
  });
}

export function buildAffectedFiles(currentFiles, previousFiles) {
  const previousByPath = new Map(previousFiles.map((file) => [file.path, file]));
  return diffMeasuredFiles(currentFiles, previousFiles).map((current) => ({
    path: current.path,
    previous: previousByPath.get(current.path) ?? null,
    frozen: current,
  }));
}

export function runFreeze(args = process.argv.slice(2)) {
  assert.equal(args[0], "--artifact");
  assert.equal(args[2], "--pilot");
  assert.equal(args[4], "--out");
  assert.equal(args[6], "--previous");
  assert.equal(args.length, 8);
  const artifactDirectory = resolve(args[1]);
  const pilotDirectory = resolve(args[3]);
  const destination = resolve(args[5]);
  const previousFile = resolve(args[7]);
  const previous = read(previousFile);
  assert.equal(previous.id, "so08-qualified-v1");
  const artifact = verifyArtifact(artifactDirectory);
  const pilot = read(join(pilotDirectory, "accepted.json"));
  const accepted = read(join(artifactDirectory, "accepted.json"));
  assert(accepted.node && accepted.chromium && accepted.firefox);
  const pilotPlan = read(join(pilotDirectory, "plan.json"));
  assert.equal(sha(readFileSync(join(pilotDirectory, "plan.json"))), pilot.planSha256);
  const currentFiles = measuredFiles();
  const pilotFilePaths = pilotPlan.measuredFiles.map((f) => f.path);
  assert.deepEqual(
    currentFiles.map((f) => f.path),
    pilotFilePaths,
    "Pilot measured file set changed",
  );
  const pilotChanges = currentFiles.filter(
    (f, i) => jsonHash(f) !== jsonHash(pilotPlan.measuredFiles[i]),
  );
  assert.deepEqual(pilotChanges, [], "Freeze requires exact rerun pilot source bytes");
  assert.equal(
    artifact.tarballSha256,
    previous.tarballSha256,
    "Retain the original physical package",
  );
  const affectedFiles = buildAffectedFiles(currentFiles, previous.measuredFiles);
  assert.equal(pilot.trialRuntimes, 84);
  assert.equal(pilot.memoryRuntimes, 108);
  assert.equal(pilot.gatherRuntimes, 6);
  mkdirSync(dirname(destination), { recursive: true });
  const sampling = {
    requests: 4,
    warmup: 2,
    individual: 8,
    batches: 2,
    batchSizes: { sparse: 8, medium: 4, broad: 2 },
    diagnostic: 2,
    repeated: 4,
  };
  const workloads = [];
  for (const size of [10000, 100000, 1000000]) {
    const { input, workloads: kinds } = workloadInput(size, sampling.requests);
    workloads.push({
      size,
      fixtureSha256: jsonHash(input),
      requestsSha256: jsonHash(kinds),
      sparseMediumCoincide: JSON.stringify(kinds[0].requests) === JSON.stringify(kinds[1].requests),
      kinds: kinds.map((w) => ({
        ...w,
        expected: w.requests.map((r) => {
          const e = scalableConsumers(oracle(input, r));
          return {
            count: e.count,
            checksums: Object.fromEntries(
              ["count", "inspect", "coordinates", "full-rows"].map((t) => [t, e[t].checksum]),
            ),
            coordinateOutputBytes: e.coordinates.outputBytes,
            inspectionPositions: e.inspect.positions,
          };
        }),
      })),
    });
  }
  const schedule = [];
  for (const engine of ["node", "chromium", "firefox"])
    for (const size of [10000, 100000, 1000000])
      for (let replica = 0; replica < 3; replica++) {
        const backends = replica % 2 ? ["rust-wasm", "typescript"] : ["typescript", "rust-wasm"];
        for (const backend of backends) {
          const offset =
            (replica * 3 +
              (backend === "rust-wasm" ? 1 : 0) +
              [10000, 100000, 1000000].indexOf(size)) %
            candidates.length;
          const rotated = [...candidates.slice(offset), ...candidates.slice(0, offset)];
          const order = replica % 2 ? rotated.reverse() : rotated;
          for (const [position, candidate] of order.entries()) {
            const spec = {
              label: "SO09 final fresh-query completed consumers",
              mode: "trial",
              engine,
              backend,
              size,
              replica,
              position,
              candidate,
              sampling,
              coordinateBatchCapacity: 64,
            };
            schedule.push({
              id: `trial-${engine}-${size}-${backend}-${replica}-${candidate.id}`,
              spec,
            });
          }
        }
      }
  for (const engine of ["node", "chromium", "firefox"])
    for (const backend of ["typescript", "rust-wasm"])
      for (const candidate of candidates)
        for (const order of ["prepared-first", "selection-first"]) {
          const spec = {
            label: "SO09 isolated retention observations",
            mode: "memory",
            engine,
            backend,
            size: 10000,
            candidate,
            order,
            several: 4,
            coordinateBatchCapacity: 64,
          };
          schedule.push({ id: `memory-${engine}-${backend}-${candidate.id}-${order}`, spec });
        }
  for (const engine of ["node", "chromium", "firefox"])
    for (const size of [10000, 100000, 1000000])
      for (const backend of ["typescript", "rust-wasm"])
        for (let replica = 0; replica < 3; replica++) {
          const spec = {
            label: "SO09 secondary LOCAL equal-value numeric gather",
            mode: "gather",
            engine,
            backend,
            size,
            replica,
            candidate: candidates.find((c) => c.id === "compact-row"),
            sampling,
            coordinateBatchCapacity: 64,
          };
          schedule.push({ id: `gather-${engine}-${size}-${backend}-${replica}`, spec });
        }
  const versionDir = dirname(destination);
  assert.deepEqual(
    schedule,
    previous.schedule,
    "Final runtime/task/replica matrix must not change",
  );
  assert.deepEqual(
    workloads,
    previous.workloads,
    "Final deterministic requests/expected outputs unchanged",
  );
  const versions = Object.fromEntries(
    [
      ["node", process.execPath, ["--version"]],
      ["npm", "npm", ["--version"]],
      ["typescript", "tsc", ["--version"]],
      ["rustc", "rustc", ["-Vv"]],
      ["cargo", "cargo", ["-V"]],
    ].map(([name, cmd, argv]) => [
      name,
      command(versionDir, `freeze-version-${name}`, cmd, argv).trim(),
    ]),
  );
  const nextRevision = Number(previous.revision) + 1;
  const protocol = {
    id: "so08-qualified-v1",
    status: "frozen",
    revision: nextRevision,
    frozenAt: new Date().toISOString(),
    artifactDirectory,
    artifactManifestSha256: sha(readFileSync(join(artifactDirectory, "artifact.json"))),
    qualificationSha256: sha(readFileSync(join(artifactDirectory, "accepted.json"))),
    tarballSha256: artifact.tarballSha256,
    measuredFiles: currentFiles,
    revisions: [
      ...previous.revisions,
      {
        revision: nextRevision,
        previousProtocol: {
          path: previousFile,
          sha256: sha(readFileSync(previousFile)),
          revision: previous.revision,
        },
        affectedFiles,
        pilotToFreezeChanges: pilotChanges,
      },
    ],
    candidates,
    engines: ["node", "chromium", "firefox"],
    backends: ["typescript", "rust-wasm"],
    sizes: [10000, 100000, 1000000],
    replicas: 3,
    sampling,
    workloads,
    schedule,
    versions,
    executables: {
      node: { path: process.execPath, sha256: sha(readFileSync(process.execPath)) },
      ...Object.fromEntries(
        ["chromium", "firefox"].map((engine) => {
          const identity = read(join(artifactDirectory, `${engine}-qualification.json`)).identity;
          return [
            engine,
            { path: identity.executable, sha256: sha(readFileSync(identity.executable)) },
          ];
        }),
      ),
    },
    secondaryGather: previous.secondaryGather,
    browserQualification: {
      chromium: read(join(artifactDirectory, "chromium-qualification.json")).identity,
      firefox: read(join(artifactDirectory, "firefox-qualification.json")).identity,
    },
    pilot: {
      directory: pilotDirectory,
      acceptedSha256: sha(readFileSync(join(pilotDirectory, "accepted.json"))),
      planSha256: pilot.planSha256,
      label: pilot.label,
    },
    hardwareAtFreeze: {
      platform: platform(),
      release: release(),
      totalmem: totalmem(),
      cpus: cpus().map((c) => c.model),
    },
    consumerProtocol: "completed-rows-v1",
    consumerSourceSha256: sha(readFileSync(new URL("../src/consumers.ts", import.meta.url))),
    semantics: previous.semantics,
    timing: { ...previous.timing, estimators: pilotPlan.estimators },
    order: previous.order,
    memory: previous.memory,
    limits: previous.limits,
  };
  write(destination, protocol);
  writeFileSync(`${destination}.sha256`, sha(readFileSync(destination)) + "\n", { flag: "wx" });
  console.log(
    JSON.stringify({
      frozen: true,
      id: protocol.id,
      sha256: sha(readFileSync(destination)),
      runtimeCells: schedule.length,
    }),
  );
  return protocol;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runFreeze();
}
