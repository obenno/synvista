import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import test from "node:test";

const temporary = (name) =>
  mkdtempSync(`${process.env.SO08_TEST_ROOT ?? "/data/tmp/opencode"}/so08-${name}-`);

test("installed qualification CLI describes the frozen public consumer boundary", () => {
  const result = spawnSync(process.execPath, ["scripts/qualify-installed.mjs", "--help"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /offline.*Node.*Chromium.*Firefox/);
});

test("installed qualification CLI exposes hash-pinned retained tarballs without repacking", () => {
  const result = spawnSync(process.execPath, ["scripts/qualify-installed.mjs", "--help"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--tarball.*--sha256/);
});

test("a wrong retained tarball hash is refused before creating qualification output", () => {
  const directory = temporary("retained-hash");
  const tarball = `${directory}/package.tgz`;
  writeFileSync(tarball, "not the requested tarball");
  const result = spawnSync(
    process.execPath,
    [
      "scripts/qualify-installed.mjs",
      "--out",
      `${directory}/results`,
      "--tarball",
      tarball,
      "--sha256",
      "0".repeat(64),
    ],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Retained tarball hash mismatch/);
  assert.equal(existsSync(`${directory}/results`), false);
});

test("SO09 runner rejects unfrozen protocol before creating results", () => {
  const directory = temporary("unfrozen");
  const result = spawnSync(
    process.execPath,
    [
      "scripts/run-qualified.mjs",
      "--protocol",
      `${directory}/missing.json`,
      "--out",
      `${directory}/results`,
    ],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Frozen protocol required/);
  assert.equal(existsSync(`${directory}/results`), false);
});

test("SO09 refuses a digest-valid protocol with stale source without producing evidence", () => {
  const directory = temporary("stale-protocol");
  const path = `${directory}/protocol.json`;
  const bytes = JSON.stringify({ id: "so08-qualified-v1", status: "frozen", measuredFiles: [] });
  writeFileSync(path, bytes);
  writeFileSync(`${path}.sha256`, createHash("sha256").update(bytes).digest("hex"));
  const result = spawnSync(
    process.execPath,
    ["scripts/run-qualified.mjs", "--protocol", path, "--out", `${directory}/results`],
    { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Frozen measured source\/artifact changed/);
  assert.equal(existsSync(`${directory}/results`), false);
});

test("SO09 refuses a changed protocol digest before creating a result directory", () => {
  const directory = temporary("tampered-protocol");
  const path = `${directory}/protocol.json`;
  writeFileSync(path, JSON.stringify({ id: "so08-qualified-v1", status: "frozen" }));
  writeFileSync(`${path}.sha256`, "0".repeat(64));
  const result = spawnSync(
    process.execPath,
    ["scripts/run-qualified.mjs", "--protocol", path, "--out", `${directory}/results`],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Protocol digest changed/);
  assert.equal(existsSync(`${directory}/results`), false);
});

test("resume rejects a later damaged completion before running an earlier missing cell", async () => {
  const { measuredFiles } = await import("../scripts/qualification/io.mjs");
  const directory = temporary("resume-preflight");
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const write = (path, data) => writeFileSync(path, JSON.stringify(data));
  // Minimal filesystem contract fixture, NOT a qualified installed artifact.
  // No runtime may execute: the later receipt already proves resume is invalid.
  for (const name of ["artifact", "installed", "served", "consumer", "results"])
    mkdirSync(`${directory}/${name}`);
  writeFileSync(`${directory}/package.tgz`, "test-only identity");
  writeFileSync(`${directory}/consumer/measurement-import.mjs`, "throw Error('must not run');");
  const artifact = {
    tarball: `${directory}/package.tgz`,
    tarballSha256: sha("test-only identity"),
    installed: `${directory}/installed`,
    served: `${directory}/served`,
    consumer: `${directory}/consumer`,
    members: [],
    harness: [],
    measurementImportSha256: sha("throw Error('must not run');"),
  };
  write(`${directory}/artifact/artifact.json`, artifact);
  write(`${directory}/artifact/accepted.json`, { node: true, chromium: true, firefox: true });
  const protocol = {
    id: "so08-qualified-v1",
    status: "frozen",
    measuredFiles: measuredFiles(),
    engines: ["node", "chromium", "firefox"],
    sizes: [10000, 100000, 1000000],
    replicas: 3,
    artifactDirectory: `${directory}/artifact`,
    artifactManifestSha256: sha(readFileSync(`${directory}/artifact/artifact.json`)),
    qualificationSha256: sha(readFileSync(`${directory}/artifact/accepted.json`)),
    tarballSha256: artifact.tarballSha256,
    executables: { node: { path: process.execPath, sha256: sha(readFileSync(process.execPath)) } },
    versions: { node: process.version },
    schedule: [
      { id: "earlier-missing", spec: { engine: "node", backend: "typescript" } },
      { id: "later-damaged", spec: {} },
      { id: "outside-labeled-pilot", spec: {} },
    ],
  };
  const path = `${directory}/protocol.json`;
  write(path, protocol);
  const protocolHash = sha(readFileSync(path));
  writeFileSync(`${path}.sha256`, protocolHash);
  write(`${directory}/results/identity.json`, {
    protocolHash,
    protocolId: protocol.id,
    artifactHash: protocol.tarballSha256,
    label: "SO08 runner qualification PILOT only",
    pilotLimit: 2,
  });
  mkdirSync(`${directory}/results/later-damaged`);
  write(`${directory}/results/later-damaged/completed.json`, { protocolHash: "damaged" });
  const result = spawnSync(
    process.execPath,
    [
      "scripts/run-qualified.mjs",
      "--protocol",
      path,
      "--out",
      `${directory}/results`,
      "--pilot-cells",
      "2",
      "--resume",
    ],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /damaged/);
  assert.equal(existsSync(`${directory}/results/earlier-missing`), false);
  assert.equal(existsSync(`${directory}/results/runner.lock`), false);
  assert.equal(
    JSON.parse(readFileSync(`${directory}/results/later-damaged/completed.json`)).protocolHash,
    "damaged",
  );
});

test("independent installed qualification refuses a missing artifact before runtime work", () => {
  const directory = temporary("missing-artifact");
  const result = spawnSync(
    process.execPath,
    ["scripts/qualify-installed.mjs", "--verify", directory],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Missing installed artifact/);
});

test("installed runner exposes individual axes and explicitly applicable combinations", () => {
  const result = spawnSync(process.execPath, ["scripts/qualify-installed.mjs", "--describe"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const candidates = JSON.parse(result.stdout).candidates;
  assert.deepEqual(
    candidates.map((c) => c.id),
    [
      "row-control",
      "row-result",
      "row-snapshot",
      "row-reuse",
      "compact-row",
      "compact-columns",
      "direct-count",
      "row-dense-indexed",
      "compact-dense-indexed-columns",
    ],
  );
  assert.deepEqual(candidates.find((c) => c.id === "direct-count").tasks, ["count"]);
  assert.deepEqual(candidates.find((c) => c.id === "compact-columns").options, {
    snapshotArrayBuilder: "control",
    resultArrayBuilder: "control",
    numericSource: "columns",
  });
});

test("browser test host rejects signed-zero, absent-key and typed element mismatches", async () => {
  const browserAssert = (await import("../bench/browser-test-host.mjs")).default;
  assert.throws(() => browserAssert.deepEqual({ value: -0 }, { value: 0 }), /Object.value/);
  assert.throws(() => browserAssert.deepEqual({ value: undefined }, {}), /Not equal/);
  assert.throws(
    () => browserAssert.deepEqual(new Float64Array([-0]), new Float64Array([0])),
    /Typed element/,
  );
  assert.throws(() => browserAssert.deepEqual({ id: "\ud800" }, { id: "\ufffd" }), /Object.id/);
  browserAssert.deepEqual({ value: undefined, id: "\ud800" }, { value: undefined, id: "\ud800" });
});
