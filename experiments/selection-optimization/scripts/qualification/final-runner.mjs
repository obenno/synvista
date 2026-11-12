import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { read, write, root, sha, jsonHash, measuredFiles, verifyArtifact } from "./io.mjs";
import { verifyResult, resultOf } from "./runtime.mjs";

export function verifyProtocol(path) {
  const protocol = read(path);
  assert.equal(protocol.status, "frozen", "Frozen protocol required");
  assert.equal(protocol.id, "so08-qualified-v1");
  assert.equal(
    readFileSync(`${path}.sha256`, "utf8").trim(),
    sha(readFileSync(path)),
    "Protocol digest changed",
  );
  assert.deepEqual(
    measuredFiles(),
    protocol.measuredFiles,
    "Frozen measured source/artifact changed",
  );
  assert.deepEqual(protocol.engines, ["node", "chromium", "firefox"]);
  assert.deepEqual(protocol.sizes, [10000, 100000, 1000000]);
  assert.equal(protocol.replicas, 3);
  const artifact = verifyArtifact(protocol.artifactDirectory);
  assert.equal(
    sha(readFileSync(join(protocol.artifactDirectory, "artifact.json"))),
    protocol.artifactManifestSha256,
  );
  assert.equal(artifact.tarballSha256, protocol.tarballSha256);
  for (const executable of Object.values(protocol.executables))
    assert.equal(
      sha(readFileSync(executable.path)),
      executable.sha256,
      "Frozen executable changed",
    );
  const accepted = read(join(protocol.artifactDirectory, "accepted.json"));
  assert.equal(
    sha(readFileSync(join(protocol.artifactDirectory, "accepted.json"))),
    protocol.qualificationSha256,
  );
  assert(
    accepted.node && accepted.chromium && accepted.firefox,
    "Required installed engine qualification missing",
  );
  return protocol;
}
export function verifyCompleted(directory, item, protocol, protocolHash) {
  const receipt = read(join(directory, "completed.json"));
  assert.equal(receipt.protocolHash, protocolHash);
  assert.deepEqual(receipt.item, item);
  assert.deepEqual(
    receipt.files.map((f) => f.path),
    ["spec.json", "result.json", "command.json", "stdout.txt", "stderr.txt"],
  );
  for (const file of receipt.files)
    assert.equal(
      sha(readFileSync(join(directory, file.path))),
      file.sha256,
      `Resume file changed: ${file.path}`,
    );
  const raw = read(join(directory, "result.json"));
  assert.deepEqual(raw.spec, item.spec);
  assert.equal(raw.specSha256, jsonHashFile(join(directory, "spec.json")));
  verifyResult(raw.runtime, item.spec);
  if (item.spec.engine === "node")
    assert.equal(raw.runtime.identity.version, protocol.versions.node);
  else
    assert.equal(
      raw.runtime.identity.browserVersion,
      protocol.browserQualification[item.spec.engine].browserVersion,
    );
  assert.equal(
    raw.runtime.identity.executableSha256,
    protocol.executables[item.spec.engine].sha256,
  );
  if (item.spec.mode === "trial") {
    const result = resultOf(raw.runtime),
      workload = protocol.workloads.find((w) => w.size === item.spec.size);
    assert.deepEqual(result.workloadIdentity, {
      fixtureSha256: workload.fixtureSha256,
      requestsSha256: workload.requestsSha256,
    });
    for (const ref of result.references) {
      const expected = workload.kinds.find((w) => w.kind === ref.kind).expected;
      ref.outputs.forEach((out, i) => {
        assert.deepEqual(out.count, expected[i].count);
        for (const task of item.spec.candidate.tasks)
          assert.equal(out.checksums[task], expected[i].checksums[task]);
      });
    }
  }
  return receipt;
}
const jsonHashFile = (path) => sha(readFileSync(path));

export async function run(args) {
  const protocolFile = resolve(args[args.indexOf("--protocol") + 1]);
  const protocol = verifyProtocol(protocolFile),
    protocolHash = sha(readFileSync(protocolFile));
  if (args.includes("--verify")) {
    console.log(JSON.stringify({ verified: true, protocolHash, cells: protocol.schedule.length }));
    return;
  }
  assert(args.includes("--out"), "--out required");
  assert.equal(process.version, protocol.versions.node, "Frozen Node version changed");
  const out = resolve(args[args.indexOf("--out") + 1]),
    resume = args.includes("--resume");
  const pilotLimit = args.includes("--pilot-cells")
    ? Number(args[args.indexOf("--pilot-cells") + 1])
    : null;
  if (pilotLimit !== null)
    assert(
      Number.isSafeInteger(pilotLimit) && pilotLimit > 0 && pilotLimit < protocol.schedule.length,
      "Invalid labeled pilot limit",
    );
  const schedule = pilotLimit === null ? protocol.schedule : protocol.schedule.slice(0, pilotLimit);
  if (!resume) mkdirSync(out, { recursive: false });
  else assert(existsSync(out), "Resume directory missing");
  // O_EXCL locks one destination. Only remove this own live lock in finally;
  // hard-kill stale locks require explicit human investigation, never auto-steal.
  const lockPath = join(out, "runner.lock"),
    lock = openSync(lockPath, "wx");
  try {
    const identity = {
      protocolHash,
      protocolId: protocol.id,
      artifactHash: protocol.tarballSha256,
      label: pilotLimit === null ? "SO09 final matrix" : "SO08 runner qualification PILOT only",
      pilotLimit,
    };
    if (resume) assert.deepEqual(read(join(out, "identity.json")), identity);
    else write(join(out, "identity.json"), identity);
    // Validate ALL existing completions before executing any missing runtime.
    // In-order checks alone could run an earlier hole before finding later damage.
    const completedAttempts = new Map();
    if (resume)
      for (const item of schedule) {
        const directory = join(out, item.id);
        if (!existsSync(directory)) continue;
        for (let n = 0; ; n++) {
          const attempt = n ? `${directory}.attempt-${n}` : directory;
          if (!existsSync(attempt)) break;
          if (existsSync(join(attempt, "completed.json"))) {
            assert(!completedAttempts.has(item.id), "Multiple completed attempts for one cell");
            verifyCompleted(attempt, item, protocol, protocolHash);
            completedAttempts.set(item.id, attempt);
          }
        }
      }
    const done = [];
    for (const item of schedule) {
      verifyProtocol(protocolFile);
      const directory = join(out, item.id);
      if (existsSync(directory)) {
        assert(resume, "Duplicate result write refused");
        const completed = completedAttempts.get(item.id);
        if (completed) {
          verifyCompleted(completed, item, protocol, protocolHash);
          done.push(item.id);
          continue;
        }
        // Failed attempts are immutable. Resume in a new sibling attempt, and
        // retain exact attempt inventory; never overwrite partial streams.
      }
      let attemptDirectory = directory,
        attempt = 0;
      while (existsSync(attemptDirectory)) {
        attempt++;
        attemptDirectory = `${directory}.attempt-${attempt}`;
      }
      mkdirSync(attemptDirectory);
      const specFile = join(attemptDirectory, "spec.json");
      write(specFile, item.spec);
      const stdout = openSync(join(attemptDirectory, "stdout.txt"), "wx"),
        stderr = openSync(join(attemptDirectory, "stderr.txt"), "wx");
      const startedAt = new Date().toISOString(),
        start = performance.now();
      const argv = [
        "--expose-gc",
        "--max-old-space-size=8192",
        "scripts/qualification/worker.mjs",
        protocol.artifactDirectory,
        specFile,
        join(attemptDirectory, "result.json"),
      ];
      let command;
      try {
        command = spawnSync(process.execPath, argv, {
          cwd: root,
          stdio: ["ignore", stdout, stderr],
          env: process.env,
        });
      } finally {
        closeSync(stdout);
        closeSync(stderr);
      }
      write(join(attemptDirectory, "command.json"), {
        argv: [process.execPath, ...argv],
        cwd: root,
        startedAt,
        endedAt: new Date().toISOString(),
        elapsedMs: performance.now() - start,
        status: command.status,
        signal: command.signal,
        error: command.error?.message ?? null,
        env: {
          PATH: process.env.PATH,
          NODE_OPTIONS: process.env.NODE_OPTIONS ?? null,
          PLAYWRIGHT_MODULE: process.env.PLAYWRIGHT_MODULE ?? null,
        },
        protocolHash,
        item,
      });
      assert.equal(command.status, 0, `Trial failed; retained ${attemptDirectory}`);
      verifyProtocol(protocolFile);
      const raw = read(join(attemptDirectory, "result.json"));
      verifyResult(raw.runtime, item.spec);
      const files = ["spec.json", "result.json", "command.json", "stdout.txt", "stderr.txt"].map(
        (path) => ({ path, sha256: sha(readFileSync(join(attemptDirectory, path))) }),
      );
      write(join(attemptDirectory, "completed.json"), { protocolHash, item, files });
      verifyCompleted(attemptDirectory, item, protocol, protocolHash);
      done.push(item.id);
      console.log(
        JSON.stringify({ complete: item.id, attempt, remaining: schedule.length - done.length }),
      );
    }
    verifyProtocol(protocolFile);
    write(join(out, `accepted-${Date.now()}.json`), {
      protocolHash,
      completed: done,
      count: done.length,
      label: identity.label,
      finalMatrixComplete: pilotLimit === null,
      scope:
        pilotLimit === null
          ? "Final matrix completed, no automatic winner/production/GitHub acceptance."
          : "Runner qualification pilot only, final matrix NOT run.",
    });
  } finally {
    closeSync(lock);
    unlinkSync(lockPath);
  }
}
