import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export async function fileSha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function packedInputs(receiptPath, expectedSha256, scratch) {
  const bytes = await readFile(receiptPath);
  assert.equal(sha256(bytes), expectedSha256, "#35 handoff receipt SHA-256");
  const q = JSON.parse(bytes);
  assert.equal(q.scope, "CO-B Chrome/Linux synthetic correctness prerequisite for #36");
  assert.equal(q.status, "pass");
  assert.equal(q.platform, "linux");
  assert.equal(q.finalMeasurement, false);
  assert.equal(q.arch, process.arch);
  const archives = {};
  const policy = [
    "ci",
    "--offline",
    "--ignore-scripts",
    "--omit=dev",
    "--no-audit",
    "--bin-links=false",
  ];
  for (const candidate of ["ts", "rust"]) {
    const lane = q.lanes[candidate];
    assert.equal(lane.result.ok, true);
    assert.equal(lane.result.literal.ok, true);
    assert.equal(lane.result.supplement.ok, true);
    const referenceBytes = await readFile(lane.reference);
    const reference = JSON.parse(referenceBytes);
    const referenceSha256 = sha256(referenceBytes);
    if (candidate === "ts") {
      assert.equal(referenceSha256, q.references.ts[1]);
      assert.equal(reference.selectedDesign, "TS-row-optimized");
      assert.equal(reference.sourceCommit, q.frozen);
      assert.deepEqual(lane.result.opts, reference.options);
    } else {
      assert.deepEqual(reference, q.fixedRust);
      assert.equal(reference.sourceCommit, q.rustSourceCommit);
      assert.equal(lane.result.wasmSha256, reference.wasmSha256);
    }
    assert.equal(lane.tarballSha256, reference.tarballSha256);
    assert.equal(await fileSha256(lane.tarball), lane.tarballSha256);
    const root = join(scratch, candidate);
    await mkdir(root);
    for (const name of [basename(lane.tarball), "package.json", "package-lock.json"])
      await copyFile(join(dirname(lane.tarball), name), join(root, name));
    assert.equal(await fileSha256(join(root, basename(lane.tarball))), lane.tarballSha256);
    const consumerManifestSha256 = await fileSha256(join(root, "package.json"));
    const lockSha256 = await fileSha256(join(root, "package-lock.json"));
    assert.equal(consumerManifestSha256, lane.packageJsonSha256);
    assert.equal(
      lockSha256,
      reference.independentConsumer?.packageLockSha256 ?? reference.packageLockSha256,
    );
    execFileSync("npm", policy, { cwd: root, timeout: 120_000, stdio: "pipe" });

    for (const [file, hash] of Object.entries(lane.installedSha256))
      assert.equal(
        await fileSha256(join(root, lane.prefix, file)),
        hash,
        `${candidate} installed ${file}`,
      );
    const manifest = JSON.parse(await readFile(join(root, lane.prefix, "package.json"), "utf8"));
    const module = `${lane.prefix}/${manifest.exports["."].import.slice(2)}`;
    assert.equal(module, lane.module);
    const wasm =
      candidate === "rust" ? `${lane.prefix}/${manifest.exports["./core.wasm"].slice(2)}` : null;
    const assets = new Map();
    for (const [path, hash] of Object.entries(lane.servedFileSha256)) {
      if (!path.startsWith("/node_modules/")) continue;
      const asset = await readFile(join(root, path));
      assert.equal(sha256(asset), hash, `Chrome-qualified ${path}`);
      assets.set(path, asset);
    }
    assert(assets.has(module), "The packed entry was not qualified");
    if (wasm) assert.equal(sha256(assets.get(wasm)), reference.wasmSha256);
    archives[candidate] = {
      assets,
      identity: {
        tarball: lane.tarball,
        tarballSha256: lane.tarballSha256,
        source: reference.sourceCommit,
        reference: lane.reference,
        referenceSha256,
        consumerManifestSha256,
        lockSha256,
        module,
        wasm,
        options: lane.result.opts,
        nobleVersion: lane.runtimeDependency?.packageVersion ?? null,
        qualifiedServedSha256: Object.fromEntries(
          [...assets].map(([path, asset]) => [path, sha256(asset)]),
        ),
      },
    };
  }
  const { effectiveExecutable, version, sha256: executableSha256 } = q.lanes.ts;
  assert.equal(q.lanes.rust.effectiveExecutable, effectiveExecutable);
  assert.equal(q.lanes.rust.sha256, executableSha256);
  assert.equal(q.lanes.rust.version, version);
  const executable = await realpath(effectiveExecutable);
  assert.equal(await fileSha256(executable), executableSha256, "Actual Chrome executable SHA-256");
  assert.match(version, /^Google Chrome \d+\.\d+\.\d+\.\d+$/);
  assert.equal(
    execFileSync(executable, ["--version"], { encoding: "utf8", timeout: 10_000 }).trim(),
    version,
  );
  return {
    archives,
    installCommand: ["npm", ...policy],
    qualification: { path: receiptPath, sha256: expectedSha256, source: q.head },
    chrome: {
      executable,
      version: version.replace("Google Chrome ", ""),
      sha256: executableSha256,
    },
  };
}
