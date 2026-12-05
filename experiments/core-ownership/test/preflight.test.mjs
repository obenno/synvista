import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const experiment = fileURLToPath(new URL("../", import.meta.url));
const cli = join(experiment, "scripts/preflight.mjs");
// SHA-256 standard test vector; expected bytes are independent of the verifier.
const abcSha256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

async function fixture(t) {
  const dir = await mkdtemp(join(experiment, ".local-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const manifest = {
    schemaVersion: 1,
    roots: { input: dir },
    artifacts: [{ id: "literal", root: "input", path: "literal.txt", sha256: abcSha256 }],
    sources: [],
  };
  const manifestPath = join(dir, "manifest.json");
  await writeFile(join(dir, "literal.txt"), "abc");
  await writeFile(manifestPath, JSON.stringify(manifest));
  return { dir, manifest, manifestPath };
}

function run(command, manifestPath, args = []) {
  const result = spawnSync(process.execPath, [cli, command, "--manifest", manifestPath, ...args], {
    encoding: "utf8",
  });
  assert.equal(result.error, undefined);
  assert.equal(result.stderr, "");
  return { status: result.status, receipt: JSON.parse(result.stdout) };
}

function git(dir, ...args) {
  const result = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

async function sourceFixture(t) {
  const input = await fixture(t);
  const repository = join(input.dir, "repository");
  await mkdir(repository);
  git(repository, "init", "--quiet");
  await writeFile(join(repository, "source.txt"), "abc");
  git(repository, "add", "source.txt");
  git(
    repository,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "literal source",
  );
  // Independent Git fixture identities, not verifier-generated expectations.
  const source = {
    id: "pinned-source",
    root: "repository",
    commit: git(repository, "rev-parse", "HEAD"),
    tree: git(repository, "rev-parse", "HEAD^{tree}"),
    paths: ["source.txt"],
    archiveSha256: "0".repeat(64),
  };
  const archive = spawnSync("git", [
    "-C",
    repository,
    "archive",
    "--format=tar",
    source.commit,
    "--",
    ...source.paths,
  ]);
  assert.equal(archive.status, 0);
  const digest = spawnSync("sha256sum", [], { input: archive.stdout, encoding: "utf8" });
  assert.equal(digest.status, 0);
  source.archiveSha256 = digest.stdout.split(" ")[0];
  input.manifest.roots.repository = repository;
  input.manifest.sources.push(source);
  await writeFile(input.manifestPath, JSON.stringify(input.manifest));
  return { ...input, repository, source };
}

test("verify identifies the supplied bytes without rewriting the artifact or expected hash", async (t) => {
  const { dir, manifestPath } = await fixture(t);
  const before = await readFile(manifestPath);
  const { status, receipt } = run("verify", manifestPath);
  assert.equal(status, 0);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.comparatorQualified, false);
  assert.deepEqual(receipt.checks[0], {
    id: "literal",
    kind: "artifact",
    status: "passed",
    code: "hash-verified",
    path: join(dir, "literal.txt"),
    expectedSha256: abcSha256,
    actualSha256: abcSha256,
    bytes: 3,
  });
  assert.deepEqual(await readFile(manifestPath), before);
  assert.equal(await readFile(join(dir, "literal.txt"), "utf8"), "abc");
});

test("a hash mismatch fails with expected and actual identities and does not reseal evidence", async (t) => {
  const { dir, manifestPath } = await fixture(t);
  const before = await readFile(manifestPath);
  await writeFile(join(dir, "literal.txt"), "");
  const { status, receipt } = run("verify", manifestPath);
  assert.equal(status, 1);
  assert.equal(receipt.ok, false);
  assert.equal(receipt.checks[0].code, "hash-mismatch");
  assert.equal(receipt.checks[0].expectedSha256, abcSha256);
  assert.equal(
    receipt.checks[0].actualSha256,
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  );
  assert.deepEqual(await readFile(manifestPath), before);
});

test("missing artifacts are reported in JSON alongside all other failed prerequisites", async (t) => {
  const { dir, manifest, manifestPath } = await fixture(t);
  manifest.artifacts.push({ ...manifest.artifacts[0], id: "absent", path: "absent.txt" });
  await writeFile(manifestPath, JSON.stringify(manifest));
  await writeFile(join(dir, "literal.txt"), "");
  const { status, receipt } = run("verify", manifestPath);
  assert.equal(status, 1);
  assert.deepEqual(
    receipt.checks.map(({ id, code, status }) => ({ id, code, status })),
    [
      { id: "literal", code: "hash-mismatch", status: "failed" },
      { id: "absent", code: "missing-artifact", status: "failed" },
    ],
  );
  assert.equal(receipt.checks[1].actualSha256, null);
});

test("an incomplete or ambiguous manifest cannot report successful verification", async (t) => {
  const { manifest, manifestPath } = await fixture(t);
  for (const mutate of [
    (value) => {
      value.artifacts = [];
    },
    (value) => {
      delete value.artifacts[0].sha256;
    },
    (value) => {
      value.artifacts.push({ ...value.artifacts[0] });
    },
    (value) => {
      value.artifacts[0].root = "unknown";
    },
    (value) => {
      value.artifacts[0].path = "../escape";
    },
    (value) => {
      value.schemaVersion = 99;
    },
  ]) {
    const invalid = structuredClone(manifest);
    mutate(invalid);
    await writeFile(manifestPath, JSON.stringify(invalid));
    const { status, receipt } = run("verify", manifestPath);
    assert.equal(status, 2);
    assert.equal(receipt.ok, false);
    assert.equal(receipt.checks[0].code, "invalid-manifest");
  }
  await writeFile(manifestPath, "{broken");
  assert.equal(run("verify", manifestPath).receipt.checks[0].code, "invalid-manifest");
  await rm(manifestPath);
  assert.equal(run("verify", manifestPath).receipt.checks[0].code, "missing-manifest");
});

test("source verification uses pinned Git objects, detects wrong trees and missing commits", async (t) => {
  const { repository, source, manifest, manifestPath } = await sourceFixture(t);
  await writeFile(join(repository, "source.txt"), "dirty worktree must not be read");
  const verified = run("verify", manifestPath);
  assert.equal(verified.status, 0);
  assert.equal(verified.receipt.checks[1].code, "source-pin-verified");
  assert.equal(verified.receipt.checks[1].actualTree, source.tree);
  source.tree = "0".repeat(40);
  await writeFile(manifestPath, JSON.stringify(manifest));
  assert.equal(run("verify", manifestPath).receipt.checks[1].code, "source-tree-mismatch");
  source.commit = "0".repeat(40);
  await writeFile(manifestPath, JSON.stringify(manifest));
  assert.equal(run("verify", manifestPath).receipt.checks[1].code, "missing-source-commit");
  source.commit = "HEAD";
  await writeFile(manifestPath, JSON.stringify(manifest));
  assert.equal(run("verify", manifestPath).receipt.checks[0].code, "invalid-manifest");
});

test("acquisition roots can move without changing pinned identities; invalid CLI options fail closed", async (t) => {
  const { dir, manifest, manifestPath } = await fixture(t);
  const moved = join(dir, "moved");
  await mkdir(moved);
  await writeFile(join(moved, "literal.txt"), "abc");
  await rm(join(dir, "literal.txt"));
  const before = await readFile(manifestPath);
  assert.equal(run("verify", manifestPath, ["--root", `input=${moved}`]).status, 0);
  assert.deepEqual(await readFile(manifestPath), before);
  for (const args of [
    ["--root", `unlisted=${moved}`],
    ["--update-hashes"],
    ["--root"],
    ["--root", "input="],
  ]) {
    const result = run("verify", manifestPath, args);
    assert.equal(result.status, 2);
    assert.equal(result.receipt.checks[0].code, "invalid-arguments");
  }
  assert.equal(run("reseal", manifestPath).receipt.checks[0].code, "invalid-arguments");
  // Default acquisition paths resolve relative to the manifest, not cwd.
  manifest.roots.input = "moved";
  await writeFile(manifestPath, JSON.stringify(manifest));
  assert.equal(run("verify", manifestPath).status, 0);
});

test("acquire writes verified copies to a fresh destination and refuses overwrites or mismatches", async (t) => {
  const { dir, manifestPath } = await fixture(t);
  const destination = join(dir, "acquired");
  await chmod(join(dir, "literal.txt"), 0o444);
  const acquired = run("acquire", manifestPath, ["--destination", destination]);
  assert.equal(acquired.status, 0);
  assert.equal(await readFile(join(destination, "artifacts/literal/literal.txt"), "utf8"), "abc");
  const saved = JSON.parse(await readFile(join(destination, "receipt.json"), "utf8"));
  assert.equal(saved.manifestSha256, acquired.receipt.manifestSha256);
  assert.equal(saved.comparatorQualified, false);
  assert.deepEqual(
    await readFile(join(destination, "manifest.json")),
    await readFile(manifestPath),
  );
  assert.equal(
    run("acquire", manifestPath, ["--destination", destination]).receipt.checks.at(-1).code,
    "destination-exists",
  );
  assert.equal(await readFile(join(destination, "artifacts/literal/literal.txt"), "utf8"), "abc");
  await chmod(join(dir, "literal.txt"), 0o644);
  await writeFile(join(dir, "literal.txt"), "changed");
  const failedDestination = join(dir, "failed");
  const failed = run("acquire", manifestPath, ["--destination", failedDestination]);
  assert.equal(failed.status, 1);
  assert.equal(failed.receipt.checks[0].code, "hash-mismatch");
  await assert.rejects(access(failedDestination));
  assert.equal(run("acquire", manifestPath).receipt.checks[0].code, "invalid-arguments");
});

test("source acquisition preserves exact archived source bytes and fails on a changed expected archive", async (t) => {
  const { dir, repository, source, manifest, manifestPath } = await sourceFixture(t);
  await writeFile(join(repository, "source.txt"), "uncommitted alteration");
  const destination = join(dir, "source-copy");
  const acquired = run("acquire", manifestPath, ["--destination", destination]);
  assert.equal(acquired.status, 0);
  const archivePath = join(destination, "sources/pinned-source.tar");
  const digest = spawnSync("sha256sum", [archivePath], { encoding: "utf8" });
  assert.equal(digest.stdout.split(" ")[0], source.archiveSha256);
  const extracted = spawnSync("tar", ["-xOf", archivePath, "source.txt"], { encoding: "utf8" });
  assert.equal(extracted.stdout, "abc");
  assert.equal(acquired.receipt.checks.at(-1).code, "hash-verified");
  source.archiveSha256 = "0".repeat(64);
  await writeFile(manifestPath, JSON.stringify(manifest));
  const failedDestination = join(dir, "wrong-source-copy");
  const failed = run("acquire", manifestPath, ["--destination", failedDestination]);
  assert.equal(failed.status, 1);
  assert.equal(failed.receipt.checks.at(-1).code, "source-archive-mismatch");
  await assert.rejects(access(join(failedDestination, "sources/pinned-source.tar")));
  source.paths = ["not-in-source"];
  await writeFile(manifestPath, JSON.stringify(manifest));
  assert.equal(run("verify", manifestPath).receipt.checks.at(-1).code, "missing-source-path");
});

test("preflight reports pending authority and unimplemented gates even when acquisition passes", async (t) => {
  const { dir, manifestPath } = await fixture(t);
  const ledgerPath = join(dir, "coverage.json");
  await writeFile(
    ledgerPath,
    JSON.stringify({
      schemaVersion: 1,
      scope: "prerequisite-only",
      gates: [
        {
          id: "structural-authority",
          status: "blocked",
          owner: "CO-A",
          requirement: "Resolve approved Zod and strict host-neutral declarations",
          spec: "#33 §2.1",
        },
        {
          id: "row-comparator",
          status: "pending",
          owner: "CO-A",
          requirement: "Implement full-contract row comparator",
          spec: "#34 acceptance 2",
        },
      ],
    }),
  );
  const { status, receipt } = run("preflight", manifestPath, ["--ledger", ledgerPath]);
  assert.equal(status, 1);
  assert.equal(receipt.ok, false);
  assert.equal(receipt.acquisitionVerified, true);
  assert.equal(receipt.comparatorQualified, false);
  assert.equal(receipt.status, "blocked");
  assert.deepEqual(receipt.failedPrerequisites, ["structural-authority", "row-comparator"]);
  assert.equal(receipt.checks.at(-2).status, "blocked");
  assert.equal(receipt.checks.at(-1).status, "pending");
  assert.equal(receipt.tooling.find(({ id }) => id === "node").status, "available");
  assert.match(receipt.tooling.find(({ id }) => id === "node").executableSha256, /^[a-f0-9]{64}$/);
  assert.equal(receipt.tooling.find(({ id }) => id === "node").qualification, "not-tested");
  assert.match(receipt.ledgerSha256, /^[a-f0-9]{64}$/);
});

test("qualification coverage only credits hash-verified receipts and preserves partial gates", async (t) => {
  const { dir, manifestPath } = await fixture(t);
  const ledgerPath = join(dir, "coverage.json");
  const ledger = {
    schemaVersion: 1,
    scope: "qualification-report",
    gates: [
      {
        id: "synthetic",
        status: "qualified",
        owner: "CO-A",
        spec: "#34",
        requirement: "Host-scoped corpus",
        evidence: [
          {
            path: "literal.txt",
            sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
          },
        ],
      },
      {
        id: "capacity",
        status: "partial",
        owner: "CO-A",
        spec: "#34",
        requirement: "1m unqualified",
      },
    ],
  };
  await writeFile(ledgerPath, JSON.stringify(ledger));
  let result = run("preflight", manifestPath, ["--ledger", ledgerPath]);
  assert.equal(result.status, 1);
  assert.deepEqual(result.receipt.failedPrerequisites, ["capacity"]);
  ledger.gates[0].evidence[0].sha256 = "0".repeat(64);
  await writeFile(ledgerPath, JSON.stringify(ledger));
  result = run("preflight", manifestPath, ["--ledger", ledgerPath]);
  assert.deepEqual(result.receipt.failedPrerequisites, ["synthetic", "capacity"]);
  assert.equal(result.receipt.comparatorQualified, false);
});
