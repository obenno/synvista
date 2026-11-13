import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

const nonempty = (value) => typeof value === "string" && value.length > 0;
const safePath = (value) =>
  nonempty(value) && !isAbsolute(value) && !value.split(/[\\/]/).includes("..");

function requireManifest(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { code: "invalid-manifest" });
}

function validateManifest(manifest) {
  requireManifest(manifest?.schemaVersion === 1, "Expected manifest schemaVersion 1");
  requireManifest(
    manifest.roots &&
      typeof manifest.roots === "object" &&
      !Array.isArray(manifest.roots) &&
      Object.values(manifest.roots).every(nonempty),
    "Expected named acquisition roots",
  );
  requireManifest(
    Array.isArray(manifest.artifacts) &&
      manifest.artifacts.length > 0 &&
      Array.isArray(manifest.sources),
    "Expected a nonempty artifact inventory and source list",
  );
  const ids = new Set();
  for (const item of [...manifest.artifacts, ...manifest.sources]) {
    requireManifest(
      item &&
        typeof item.id === "string" &&
        /^[a-z0-9][a-z0-9-]*$/.test(item.id) &&
        !ids.has(item.id),
      "Every input needs a unique safe id",
    );
    ids.add(item.id);
    requireManifest(Object.hasOwn(manifest.roots, item.root), `Unknown root for ${item.id}`);
  }
  for (const artifact of manifest.artifacts) {
    requireManifest(safePath(artifact.path), `Invalid path for ${artifact.id}`);
    requireManifest(
      typeof artifact.sha256 === "string" && /^[a-f0-9]{64}$/.test(artifact.sha256),
      `Missing or invalid expected SHA-256 for ${artifact.id}`,
    );
  }
  for (const source of manifest.sources) {
    requireManifest(
      /^[a-f0-9]{40}$/.test(source.commit) &&
        /^[a-f0-9]{40}$/.test(source.tree) &&
        /^[a-f0-9]{64}$/.test(source.archiveSha256) &&
        Array.isArray(source.paths) &&
        source.paths.length > 0 &&
        source.paths.every(safePath),
      `Source ${source.id} needs exact commit/tree/archive identities and selected paths`,
    );
  }
}

function git(repository, args) {
  return execFileSync("git", ["--no-replace-objects", "-C", repository, ...args], {
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
  });
}

function verifySource(source, repository) {
  const check = {
    id: source.id,
    kind: "source",
    status: "failed",
    repository,
    expectedCommit: source.commit,
    expectedTree: source.tree,
  };
  try {
    const actualCommit = git(repository, ["rev-parse", "--verify", `${source.commit}^{commit}`])
      .toString()
      .trim();
    const actualTree = git(repository, ["rev-parse", "--verify", `${source.commit}^{tree}`])
      .toString()
      .trim();
    const matched = actualCommit === source.commit && actualTree === source.tree;
    if (matched) {
      for (const path of source.paths) {
        try {
          git(repository, ["cat-file", "-e", `${source.commit}:${path}`]);
        } catch {
          return { ...check, code: "missing-source-path", path, actualCommit, actualTree };
        }
      }
    }
    return {
      ...check,
      status: matched ? "passed" : "failed",
      code: matched ? "source-pin-verified" : "source-tree-mismatch",
      actualCommit,
      actualTree,
    };
  } catch {
    return { ...check, code: "missing-source-commit", actualCommit: null, actualTree: null };
  }
}

async function verifyArtifact(artifact, path) {
  try {
    const bytes = await readFile(path);
    const actualSha256 = sha256(bytes);
    const matched = actualSha256 === artifact.sha256;
    return {
      id: artifact.id,
      kind: "artifact",
      status: matched ? "passed" : "failed",
      code: matched ? "hash-verified" : "hash-mismatch",
      path,
      expectedSha256: artifact.sha256,
      actualSha256,
      bytes: bytes.length,
    };
  } catch (error) {
    return {
      id: artifact.id,
      kind: "artifact",
      status: "failed",
      code: error.code === "ENOENT" ? "missing-artifact" : "unreadable-artifact",
      path,
      expectedSha256: artifact.sha256,
      actualSha256: null,
      error: error.code,
    };
  }
}

async function probeTool(id, executableName) {
  let path;
  for (const candidate of isAbsolute(executableName)
    ? [executableName]
    : (process.env.PATH ?? "")
        .split(delimiter)
        .filter(Boolean)
        .map((dir) => join(dir, executableName))) {
    try {
      await access(candidate, constants.X_OK);
      path = await realpath(candidate);
      break;
    } catch {
      /* Try the next PATH entry. */
    }
  }
  const base = { id, qualification: "not-tested", path: path ?? null };
  if (!path) return { ...base, status: "unavailable" };
  const result = spawnSync(path, ["--version"], {
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 65536,
  });
  let executableSha256 = null;
  try {
    executableSha256 = sha256(await readFile(path));
  } catch {
    /* Unavailable stays explicit. */
  }
  return {
    ...base,
    status: result.status === 0 ? "available" : "unavailable",
    version: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
    exitCode: result.status,
    executableSha256,
    hashScope: "resolved-executable-or-launcher-only",
  };
}

async function readLedger(path) {
  let bytes;
  try {
    bytes = await readFile(path);
  } catch (error) {
    return {
      checks: [
        {
          id: "coverage-ledger",
          status: "failed",
          code: "missing-ledger",
          path,
          error: error.code,
        },
      ],
      ledgerSha256: null,
    };
  }
  const ledgerSha256 = sha256(bytes);
  try {
    const ledger = JSON.parse(bytes);
    const ids = new Set();
    if (
      ledger.schemaVersion !== 1 ||
      !["prerequisite-only", "qualification-report"].includes(ledger.scope) ||
      !Array.isArray(ledger.gates) ||
      ledger.gates.length === 0
    )
      throw new Error("Expected nonempty prerequisite/qualification ledger");
    for (const gate of ledger.gates) {
      if (
        !nonempty(gate.id) ||
        ids.has(gate.id) ||
        !["pending", "blocked", "partial", "qualified", "not-applicable"].includes(gate.status) ||
        ![gate.owner, gate.requirement, gate.spec].every(nonempty)
      )
        throw new Error(
          "Every gate needs a unique id, declared status, owner, requirement and spec",
        );
      ids.add(gate.id);
    }
    const checks = [];
    for (const gate of ledger.gates) {
      if (["qualified", "not-applicable"].includes(gate.status)) {
        if (!Array.isArray(gate.evidence) || !gate.evidence.length)
          throw new Error("Credited gates require exact evidence identities");
        const evidenceChecks = [];
        for (const evidence of gate.evidence) {
          if (!nonempty(evidence.path) || !/^[a-f0-9]{64}$/.test(evidence.sha256))
            throw new Error("Malformed evidence identity");
          evidenceChecks.push(
            await verifyArtifact(
              { id: gate.id, ...evidence },
              resolve(dirname(path), evidence.path),
            ),
          );
        }
        checks.push({
          ...gate,
          status: evidenceChecks.every((e) => e.status === "passed") ? "passed" : "failed",
          kind: "qualification-gate",
          code: "recorded-evidence-check",
          evidenceChecks,
        });
      } else checks.push({ ...gate, kind: "qualification-gate", code: "unmet-gate" });
    }
    return {
      ledgerSha256,
      checks,
    };
  } catch (error) {
    return {
      ledgerSha256,
      checks: [
        {
          id: "coverage-ledger",
          status: "failed",
          code: "invalid-ledger",
          path,
          message: error.message,
        },
      ],
    };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args.shift();
  const invalidArguments = (message) => {
    throw Object.assign(new Error(message), { code: "invalid-arguments" });
  };
  if (!["verify", "acquire", "preflight"].includes(command))
    invalidArguments("Expected verify, acquire, or preflight");
  let manifestPath = fileURLToPath(new URL("../provenance.json", import.meta.url));
  let ledgerPath = fileURLToPath(new URL("../coverage.json", import.meta.url));
  let destination;
  const overrides = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = args.slice(i, i + 2);
    if (!nonempty(value) || value.startsWith("--")) invalidArguments(`Missing value for ${flag}`);
    if (flag === "--manifest") manifestPath = resolve(value);
    else if (flag === "--ledger" && command === "preflight") ledgerPath = resolve(value);
    else if (flag === "--destination" && command === "acquire") destination = resolve(value);
    else if (flag === "--root") {
      const separator = value.indexOf("=");
      const name = value.slice(0, separator);
      if (separator < 1 || separator === value.length - 1 || overrides.has(name))
        invalidArguments("Expected unique --root name=path");
      overrides.set(name, resolve(value.slice(separator + 1)));
    } else invalidArguments(`Unsupported option ${flag}`);
  }
  if (command === "acquire" && !destination)
    invalidArguments("acquire requires a new --destination path");
  let manifestBytes;
  try {
    manifestBytes = await readFile(manifestPath);
  } catch (error) {
    throw Object.assign(error, { code: "missing-manifest" });
  }
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes);
  } catch (error) {
    throw Object.assign(error, { code: "invalid-manifest" });
  }
  validateManifest(manifest);
  const roots = { ...manifest.roots };
  for (const [name, path] of overrides) {
    if (!Object.hasOwn(roots, name)) invalidArguments(`Unknown root ${name}`);
    roots[name] = path;
  }
  const checks = [];
  for (const artifact of manifest.artifacts) {
    const path = resolve(dirname(manifestPath), roots[artifact.root], artifact.path);
    checks.push(await verifyArtifact(artifact, path));
  }
  for (const source of manifest.sources) {
    checks.push(verifySource(source, resolve(dirname(manifestPath), roots[source.root])));
  }
  let acquired = false;
  if (command === "acquire" && checks.every((check) => check.status === "passed")) {
    try {
      await mkdir(destination);
      acquired = true;
      for (const artifact of manifest.artifacts) {
        const originalPath = resolve(dirname(manifestPath), roots[artifact.root], artifact.path);
        const copyPath = join(destination, "artifacts", artifact.id, basename(artifact.path));
        const bytes = await readFile(originalPath);
        if (sha256(bytes) !== artifact.sha256) {
          checks.push({
            id: artifact.id,
            status: "failed",
            code: "input-changed-during-acquisition",
          });
          break;
        }
        await mkdir(dirname(copyPath), { recursive: true });
        await writeFile(copyPath, bytes, { flag: "wx", mode: 0o444 });
        checks.push({ ...(await verifyArtifact(artifact, copyPath)), kind: "acquired-artifact" });
      }
      for (const source of manifest.sources) {
        if (checks.some((check) => check.status === "failed")) break;
        const repository = resolve(dirname(manifestPath), roots[source.root]);
        const bytes = git(repository, [
          "archive",
          "--format=tar",
          source.commit,
          "--",
          ...source.paths,
        ]);
        const actualSha256 = sha256(bytes);
        if (actualSha256 !== source.archiveSha256) {
          checks.push({
            id: source.id,
            kind: "acquired-source",
            status: "failed",
            code: "source-archive-mismatch",
            expectedSha256: source.archiveSha256,
            actualSha256,
          });
          break;
        }
        const path = join(destination, "sources", `${source.id}.tar`);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, bytes, { flag: "wx", mode: 0o444 });
        checks.push({
          ...(await verifyArtifact({ id: source.id, sha256: source.archiveSha256 }, path)),
          kind: "acquired-source",
        });
      }
      await writeFile(join(destination, "manifest.json"), manifestBytes, {
        flag: "wx",
        mode: 0o444,
      });
    } catch (error) {
      checks.push({
        id: "acquisition",
        status: "failed",
        code: error.code === "EEXIST" ? "destination-exists" : "acquisition-failed",
        error: error.code,
        message: error.message,
      });
    }
  }
  const acquisitionVerified = checks.every((check) => check.status === "passed");
  let ledgerSha256 = null;
  const tooling = [];
  if (command === "preflight") {
    const ledger = await readLedger(ledgerPath);
    ledgerSha256 = ledger.ledgerSha256;
    checks.push(...ledger.checks);
    for (const [id, executable] of [
      ["node", process.execPath],
      ["npm", "npm"],
      ["git", "git"],
      ["bun", "bun"],
      ["chrome", "google-chrome"],
      ["firefox", "firefox"],
    ]) {
      tooling.push(await probeTool(id, executable));
    }
    tooling.push({
      id: "native-safari",
      status: process.platform === "darwin" ? "not-probed" : "unavailable",
      qualification: "not-tested",
      reason: "Requires a separately recorded native macOS qualification host",
    });
  }
  const ok = checks.every((check) => check.status === "passed") && command !== "preflight";
  process.exitCode = ok ? 0 : 1;
  const receipt = {
    schemaVersion: 1,
    command,
    ok,
    status: ok ? "verified" : "blocked",
    acquisitionVerified,
    comparatorQualified: false,
    manifestSha256: sha256(manifestBytes),
    ledgerSha256,
    failedPrerequisites: checks
      .filter((check) => check.status !== "passed")
      .map((check) => check.id),
    tooling,
    environment: { platform: process.platform, arch: process.arch, node: process.version },
    checks,
  };
  if (acquired)
    await writeFile(join(destination, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n", {
      flag: "wx",
      mode: 0o444,
    });
  return receipt;
}

try {
  console.log(JSON.stringify(await main()));
} catch (error) {
  process.exitCode = 2;
  console.log(
    JSON.stringify({
      schemaVersion: 1,
      ok: false,
      comparatorQualified: false,
      checks: [
        {
          id: "manifest",
          status: "failed",
          code: error.code ?? "preflight-error",
          message: error.message,
        },
      ],
    }),
  );
}
