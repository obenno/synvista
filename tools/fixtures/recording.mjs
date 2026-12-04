import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { TextDecoder } from "node:util";
import { inspectFixtureFile } from "../../scripts/fixtures/files.mjs";
import { fixtureManifest } from "../../scripts/fixtures/manifest.mjs";
import pin from "../reference/source-pin.json" with { type: "json" };

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const decode = (bytes) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
// Exact manifest bytes from the accepted T03 integration (666f99e). The supplied
// directory only locates copies; neither its metadata nor its paths set the pin.
const manifestPins = {
  compact: "10363e98bbd1d9c5215bed1054d9c0238db8278fa93292c073097bfdc0d14a2e",
  full: "a704ede75db74657251bc9d0e8001909bc159f0ce7540f3e9d1a3609f6aff5ee",
};

export async function referenceRecording(directory, mode) {
  const root = await realpath(directory);
  const path = join(root, "manifest.json");
  const manifestIdentity = await inspectFixtureFile(root, path);
  const manifestBytes = await readFile(path);
  const manifestSha256 = sha256(manifestBytes);
  if (manifestSha256 !== manifestPins[mode])
    throw new Error(
      `T03 ${mode} manifest SHA-256 mismatch: expected ${manifestPins[mode]}, got ${manifestSha256}. Restore the reviewed recording.`,
    );
  const manifest = fixtureManifest.parse(JSON.parse(decode(manifestBytes)));
  if (
    manifest.evidenceClass !== "executed-reference" ||
    manifest.provenance.source.revision !== pin.revision ||
    manifest.provenance.capture.mode !== (mode === "full" ? "app-session" : "controlled-harness")
  )
    throw new Error(`Expected the pinned T03 ${mode} recording.`);

  const entries = new Map(manifest.artifacts.map((entry) => [entry.id, entry]));
  const identities = new Map([[manifestIdentity, "manifest.json"]]);
  const present = new Set();
  // Inspection covers all present copies, even when only one of them is consumed.
  // Missing optional externals do not prevent conversion unless read() needs them.
  for (const entry of entries.values()) {
    let identity;
    try {
      identity = await inspectFixtureFile(root, join(root, entry.path));
    } catch (error) {
      if (error.code === "ENOENT" && entry.retrieval) {
        if (!entry.retrieval.required) continue;
        throw missingExternal(entry.id);
      }
      throw error;
    }
    if (identities.has(identity))
      throw new Error(
        `Hard-linked artifact alias: ${entry.id} shares a file with ${identities.get(identity)}.`,
      );
    identities.set(identity, entry.id);
    present.add(entry.id);
  }

  const consumed = new Map();
  function missingExternal(id) {
    return new Error(
      `External artifact unavailable: ${id}. Retrieve explicitly: see fixtures/canonical/README.md for the approved-store command.`,
    );
  }
  async function verify(entry) {
    const bytes = await readFile(join(root, entry.path));
    if (sha256(bytes) !== entry.sha256) throw new Error(`SHA-256 mismatch: ${entry.id}`);
    return bytes;
  }
  async function read(id) {
    const entry = entries.get(id);
    if (!entry) throw new Error(`Missing declared artifact: ${id}`);
    if (!present.has(id)) throw missingExternal(id);
    if (!consumed.has(id)) consumed.set(id, verify(entry));
    return { entry, bytes: await consumed.get(id) };
  }
  return {
    manifest,
    async json(id) {
      return JSON.parse(decode((await read(id)).bytes));
    },
    async text(id) {
      const { entry, bytes } = await read(id);
      const label = entry.path.split("/").at(-1);
      if (mode === "full" && pin.files[`test_data/${label}`] !== entry.sha256)
        throw new Error(`Input does not match the pinned ShinySyn sample: ${id}`);
      return {
        id,
        kind: "file",
        label,
        uri: entry.retrieval?.uri ?? null,
        sha256: entry.sha256,
        producer: entry.producer,
        text: decode(bytes),
        attribution: entry.attribution,
      };
    },
    async verifyRemaining() {
      for (const id of present) if (!consumed.has(id)) await verify(entries.get(id));
    },
    inventory() {
      return {
        fixtureId: manifest.fixtureId,
        evidenceClass: manifest.evidenceClass,
        manifestPath: `fixtures/reference/${mode}/manifest.json`,
        manifestSha256,
        sourceRevision: manifest.provenance.source.revision,
        capture: {
          mode: manifest.provenance.capture.mode,
          capturedAt: manifest.provenance.capture.capturedAt,
        },
        verifiedArtifacts: manifest.artifacts.filter(({ id }) => consumed.has(id)),
      };
    },
  };
}
