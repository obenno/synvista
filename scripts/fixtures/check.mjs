import { createHash } from "node:crypto";
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fixtureManifest } from "./manifest.mjs";
import { TextDecoder } from "node:util";

const args = process.argv.slice(2);
let root;
let errors = 0;
let count = 0;
let unavailable = 0;
const fixtureIds = new Map();
const requireExternal = args.includes("--require-external");

function fail(code, location, message) {
  errors++;
  console.error(`[${code}] ${location}: ${message}`);
}

async function visit(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    fail(
      "unreadable-directory",
      directory,
      `${error.code}; restore the directory and read permissions.`,
    );
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink())
      fail(
        "unsafe-path",
        path,
        "Fixture trees must not contain symlinks; copy the actual artifact inside the fixture root.",
      );
    else if (entry.isDirectory() && entry.name !== ".external") await visit(path);
    else if (entry.name === "manifest.json") await check(path, directory);
  }
}

async function regularFile(path) {
  const suffix = relative(root, path);
  if (isAbsolute(suffix) || suffix === ".." || suffix.startsWith(`..${sep}`))
    throw Object.assign(new Error("Path escapes the fixture root."), { code: "unsafe-path" });
  let current = root;
  let info;
  for (const component of suffix.split(sep)) {
    current = join(current, component);
    info = await lstat(current);
    if (info.isSymbolicLink())
      throw Object.assign(
        new Error(
          "Artifact or ancestor is a symlink; copy the actual file inside the fixture root.",
        ),
        { code: "unsafe-path" },
      );
  }
  if (!info?.isFile())
    throw Object.assign(new Error("Artifact must be a regular file, not a directory or device."), {
      code: "not-file",
    });
  return { bytes: await readFile(path), identity: `${info.dev}:${info.ino}` };
}

async function check(path, directory) {
  count++;
  let manifestFile;
  let value;
  try {
    manifestFile = await regularFile(path);
  } catch (error) {
    fail("unreadable-manifest", path, `${error.code}: ${error.message}`);
    return;
  }
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifestFile.bytes));
  } catch {
    fail(
      "invalid-json",
      path,
      "Manifest must be valid JSON; restore or correct the reviewed file.",
    );
    return;
  }
  const parsed = fixtureManifest.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues)
      fail("invalid-manifest", `${path}:${issue.path.join(".")}`, issue.message);
    return;
  }
  if (fixtureIds.has(parsed.data.fixtureId))
    fail(
      "duplicate-fixture",
      path,
      `Fixture ID ${parsed.data.fixtureId} is already declared in ${fixtureIds.get(parsed.data.fixtureId)}; use a unique fixture identity.`,
    );
  else fixtureIds.set(parsed.data.fixtureId, path);
  const identities = new Map([[manifestFile.identity, "manifest.json"]]);
  for (const artifact of parsed.data.artifacts) {
    let bytes;
    try {
      const file = await regularFile(join(directory, artifact.path));
      bytes = file.bytes;
      if (identities.has(file.identity))
        fail(
          "aliased-artifact",
          `${path}:${artifact.path}`,
          `Shares a file with ${identities.get(file.identity)}; keep inputs and expected outputs independent (no hard links).`,
        );
      identities.set(file.identity, artifact.path);
    } catch (error) {
      if (error.code === "ENOENT" && artifact.retrieval) {
        unavailable++;
        const message = `Artifact unavailable; retrieve manually: ${artifact.retrieval.command}. Checks never execute retrieval commands.`;
        if (artifact.retrieval.required || requireExternal)
          fail("external-unavailable", `${path}:${artifact.path}`, message);
        else console.log(`[external-unavailable] ${path}:${artifact.path}: ${message}`);
        continue;
      }
      fail(
        error.code === "ENOENT"
          ? "missing-artifact"
          : error.code === "unsafe-path"
            ? "unsafe-path"
            : "unreadable-artifact",
        `${path}:${artifact.path}`,
        `${error.code}: ${error.message}. Restore the committed ${artifact.kind} artifact; checks never regenerate outputs.`,
      );
      continue;
    }
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual !== artifact.sha256)
      fail(
        "hash-mismatch",
        `${path}:${artifact.path}`,
        `expected ${artifact.sha256}; actual ${actual}. Restore the artifact or regenerate explicitly and review the diff.`,
      );
    else if (artifact.retrieval)
      console.log(`[external-verified] ${path}:${artifact.path}: SHA-256 verified.`);
    if (artifact.format === "json") {
      try {
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      } catch {
        fail(
          "invalid-json",
          `${path}:${artifact.path}`,
          "Declared JSON artifact is malformed even if its hash matches; correct it through explicit generation and review.",
        );
      }
    }
  }
}

const options = args.filter((arg) => arg !== "--require-external");
if (
  args.filter((arg) => arg === "--require-external").length > 1 ||
  (options.length !== 0 &&
    !(
      options.length === 2 &&
      options[0] === "--root" &&
      options[1] &&
      !options[1].startsWith("--")
    ))
) {
  fail(
    "usage",
    "fixtures:check",
    "Usage: npm run fixtures:check -- [--root <directory>] [--require-external]. This is read-only; update/regeneration flags are forbidden.",
  );
} else {
  const requestedRoot = resolve(options[1] ?? "fixtures");
  try {
    root = await realpath(requestedRoot);
    if (!(await lstat(root)).isDirectory()) throw new Error("Root must be a directory.");
  } catch (error) {
    fail(
      "invalid-root",
      requestedRoot,
      `${error.code ?? error.message}; supply an existing fixture directory via --root.`,
    );
  }
  if (!errors) {
    await visit(root);
    if (!count)
      fail(
        "no-manifests",
        root,
        "No manifest.json files found. Restore the compact committed fixture set; an empty check is not a pass.",
      );
  }
}
console.log(
  `Fixtures: ${count} manifest(s), ${errors} error(s), ${unavailable} unavailable external artifact(s). Integrity only; not biological validation.`,
);
process.exitCode = errors ? 1 : 0;
