import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { TextDecoder } from "node:util";
import { fixtureManifest } from "./manifest.mjs";

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export const decodeUtf8 = (bytes) => utf8Decoder.decode(bytes);

export const parseUtf8Json = (bytes) => JSON.parse(decodeUtf8(bytes));

function aliasedError(label, existing) {
  return Object.assign(
    new Error(`Hard-linked artifact alias: ${label} shares a file with ${existing}.`),
    {
      code: "aliased-artifact",
      existing,
    },
  );
}

export async function inspectFixtureFile(root, path) {
  const suffix = relative(root, path);
  if (isAbsolute(suffix) || suffix === ".." || suffix.startsWith(`..${sep}`))
    throw Object.assign(new Error("Path escapes the fixture root."), { code: "unsafe-path" });
  let current = root;
  let info;
  for (const component of suffix.split(sep)) {
    current = join(current, component);
    info = await lstat(current, { bigint: true });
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
  return `${info.dev}:${info.ino}`;
}

export async function readFixtureFile(root, path, options = {}) {
  const { aliases, aliasLabel, expectedSha256, label, mismatchMessage } = options;
  const identity = await inspectFixtureFile(root, path);
  if (aliases) {
    if (aliases.has(identity)) throw aliasedError(aliasLabel ?? path, aliases.get(identity));
    aliases.set(identity, aliasLabel ?? path);
  }
  const bytes = await readFile(path);
  const digest = sha256(bytes);
  if (expectedSha256 !== undefined && digest !== expectedSha256) {
    const message = mismatchMessage
      ? mismatchMessage(expectedSha256, digest)
      : `SHA-256 mismatch: ${label ?? aliasLabel ?? path}`;
    throw Object.assign(new Error(message), {
      code: "hash-mismatch",
      expected: expectedSha256,
      actual: digest,
    });
  }
  return { identity, bytes, sha256: digest };
}

export async function openVerifiedManifest(root, directory = root, options = {}) {
  const {
    expectedSha256,
    manifestMismatchMessage,
    inspectAllArtifacts = true,
    missingExternalMessage = (id) => `External artifact unavailable: ${id}.`,
  } = options;
  const aliases = new Map();
  const manifestPath = join(directory, "manifest.json");
  const manifestFile = await readFixtureFile(root, manifestPath, {
    aliases,
    aliasLabel: "manifest.json",
    expectedSha256,
    mismatchMessage:
      manifestMismatchMessage ??
      ((expected, actual) => `Manifest SHA-256 mismatch: expected ${expected}, got ${actual}.`),
  });
  const manifest = fixtureManifest.parse(parseUtf8Json(manifestFile.bytes));
  const entries = new Map(manifest.artifacts.map((entry) => [entry.id, entry]));
  const present = new Set();
  const missingExternal = (id) =>
    Object.assign(new Error(missingExternalMessage(id)), { code: "external-unavailable" });

  if (inspectAllArtifacts) {
    for (const entry of entries.values()) {
      let identity;
      try {
        identity = await inspectFixtureFile(root, join(directory, entry.path));
      } catch (error) {
        if (error.code === "ENOENT" && entry.retrieval) {
          if (!entry.retrieval.required) continue;
          throw missingExternal(entry.id);
        }
        throw error;
      }
      if (aliases.has(identity)) throw aliasedError(entry.id, aliases.get(identity));
      aliases.set(identity, entry.id);
      present.add(entry.id);
    }
  }

  const consumed = new Map();
  const verified = new Set();
  async function verifyEntry(entry) {
    try {
      const file = await readFixtureFile(root, join(directory, entry.path), {
        ...(inspectAllArtifacts ? {} : { aliases, aliasLabel: entry.id }),
        expectedSha256: entry.sha256,
        label: entry.id,
      });
      return file.bytes;
    } catch (error) {
      if (error.code === "ENOENT" && entry.retrieval) throw missingExternal(entry.id);
      throw error;
    }
  }

  async function read(id) {
    const entry = entries.get(id);
    if (!entry) throw new Error(`Missing declared artifact: ${id}`);
    if (inspectAllArtifacts && !present.has(id)) throw missingExternal(id);
    let pending = consumed.get(id);
    if (!pending) {
      pending = verifyEntry(entry).then(
        (bytes) => {
          verified.add(id);
          return bytes;
        },
        (error) => {
          consumed.delete(id);
          throw error;
        },
      );
      consumed.set(id, pending);
    }
    return { entry, bytes: await pending };
  }

  return {
    manifest,
    manifestSha256: manifestFile.sha256,
    read,
    async text(id) {
      return decodeUtf8((await read(id)).bytes);
    },
    async json(id) {
      return parseUtf8Json((await read(id)).bytes);
    },
    async verifyRemaining() {
      if (!inspectAllArtifacts)
        throw new Error("verifyRemaining() requires inspectAllArtifacts: true.");
      for (const id of present) if (!verified.has(id)) await verifyEntry(entries.get(id));
    },
    consumedArtifacts() {
      return manifest.artifacts.filter(({ id }) => verified.has(id));
    },
  };
}
