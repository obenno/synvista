import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { candidates } from "../consumers/corpus.mjs";
import { qualifyRepresentative } from "../consumers/representative.mjs";
import { check } from "../consumers/assert.mjs";
import { assertFeatureCount } from "../consumers/benchmark-input.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const converterCommit = "adbbe5903cf93826e32f4952f631eeb1252f01aa";
const gitFile = (path) => {
  const run = spawnSync(
    "git",
    [
      "--no-replace-objects",
      "show",
      `${converterCommit}:experiments/core-ownership/biological/${path}`,
    ],
    { cwd: root },
  );
  check(run.status === 0, `missing pinned converter object ${path}`);
  return run.stdout;
};
const summary = JSON.parse(gitFile("summary.json"));
assertFeatureCount(summary.counts.features);
const source = resolve(summary.fullEvidenceDirectory);
const installed = join(root, ".local/installed-03");

if (process.argv[2] === "--worker") {
  const candidate = candidates.find((c) => c.id === process.argv[3]);
  check(candidate, "unknown representative candidate");
  const core = await import(
    pathToFileURL(join(installed, "node_modules/@synvista-experiment/core-ownership/dist/index.js"))
  );
  const data = JSON.parse(await readFile(join(source, "dataset.json"), "utf8"));
  const report = JSON.parse(await readFile(join(source, "report.json"), "utf8"));
  const digest = createHash("sha256");
  const output = qualifyRepresentative(core, data, report, candidate.options, (name, value) => {
    digest.update(name + "\n");
    digest.update(JSON.stringify(value));
    digest.update("\n");
  });
  console.log(
    JSON.stringify({
      ...output,
      candidate: candidate.id,
      options: candidate.options,
      completeOutputsSha256: digest.digest("hex"),
    }),
  );
} else {
  const destination = resolve(process.argv[2]);
  await mkdir(destination);
  const checkedInputs = [];
  for (const item of [
    { path: "manifest.json", sha256: summary.outputManifestSha256 },
    ...summary.outputs,
  ]) {
    const bytes = await readFile(join(source, item.path));
    check(hash(bytes) === item.sha256, `pinned representative input mismatch ${item.path}`);
    checkedInputs.push({ path: join(source, item.path), sha256: item.sha256, bytes: bytes.length });
  }
  const manifest = JSON.parse(await readFile(join(source, "manifest.json"), "utf8"));
  for (const file of manifest.converter.files) {
    check(hash(gitFile(file.path)) === file.sha256, `converter commit mismatch ${file.path}`);
    check(
      hash(await readFile(join(source, "converter", file.path))) === file.sha256,
      `converter evidence mismatch ${file.path}`,
    );
  }
  const installedReceipt = JSON.parse(
    await readFile(join(installed, "qualification.json"), "utf8"),
  );
  check(
    hash(await readFile(installedReceipt.tarball)) === installedReceipt.tarballSha256,
    "installed tarball changed",
  );
  const artifactHashes = {};
  for (const entry of await readdir(
    join(installed, "node_modules/@synvista-experiment/core-ownership/dist"),
  )) {
    const bytes = await readFile(
      join(installed, "node_modules/@synvista-experiment/core-ownership/dist", entry),
    );
    check(
      hash(bytes) === installedReceipt.hashes[`installed-dist/${entry}`],
      `installed artifact changed ${entry}`,
    );
    artifactHashes[`dist/${entry}`] = hash(bytes);
  }
  for (const name of [
    "scripts/qualify-representative.mjs",
    "consumers/representative.mjs",
    "consumers/assert.mjs",
    "test/oracle.mjs",
    "consumers/corpus.mjs",
    "consumers/literals.mjs",
    "consumers/revisions.mjs",
    "consumers/generate.mjs",
    "test/fixtures.mjs",
    "package-lock.json",
  ])
    artifactHashes[name] = hash(await readFile(join(root, name)));
  const results = [];
  for (const candidate of ["TS-reference", "TS-row-optimized", "TS-store-optimized"]) {
    const args = [
      ...(process.versions.bun ? [] : ["--max-old-space-size=3072"]),
      fileURLToPath(import.meta.url),
      "--worker",
      candidate,
    ];
    const run = spawnSync(process.execPath, args, {
      cwd: root,
      encoding: "utf8",
      timeout: 180000,
      maxBuffer: 2 * 1024 * 1024,
    });
    const result = {
      candidate,
      command: [process.execPath, ...args],
      status: run.status,
      signal: run.signal,
      error: run.error?.message ?? null,
      stdout: run.stdout,
      stderr: run.stderr,
    };
    if (run.status === 0) result.output = JSON.parse(run.stdout);
    results.push(result);
    await writeFile(
      join(destination, `${candidate}.json`),
      JSON.stringify(result, null, 2) + "\n",
      { flag: "wx" },
    );
  }
  const ok =
    results.every((r) => r.status === 0 && r.output.ok) &&
    new Set(results.map((r) => r.output?.completeOutputsSha256)).size === 1 &&
    new Set(results.map((r) => r.output?.fingerprint)).size === 1;
  const receipt = {
    scope:
      "Local ShinySyn/T03 representative correctness; three installed ESM configurations; no timing/adoption claim",
    converterCommit,
    converterBundleSha256: manifest.converter.bundleSha256,
    checkedInputs,
    installedQualification: {
      path: join(installed, "qualification.json"),
      sha256: hash(await readFile(join(installed, "qualification.json"))),
    },
    tarballSha256: installedReceipt.tarballSha256,
    artifactHashes,
    executable: process.execPath,
    executableSha256: hash(await readFile(process.execPath)),
    runtime: process.versions,
    results,
    ok,
    rawDataIncluded: false,
    browserRepresentativeQualified: false,
    integrationMergeRequired: true,
    finalMeasurement: false,
  };
  await writeFile(join(destination, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n", {
    flag: "wx",
  });
  console.log(JSON.stringify({ receipt: join(destination, "receipt.json"), ok }));
  if (!ok) process.exitCode = 1;
}
