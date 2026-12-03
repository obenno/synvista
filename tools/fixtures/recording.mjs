import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { TextDecoder } from "node:util";
import { fixtureManifest } from "../../scripts/fixtures/manifest.mjs";
import pin from "../reference/source-pin.json" with { type: "json" };

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const decode = (bytes) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);

export async function referenceRecording(directory, mode) {
  const root = await realpath(directory);
  async function load(path) {
    let target = root;
    let meta;
    for (const part of path.split("/")) {
      target = join(target, part);
      meta = await lstat(target);
      if (meta.isSymbolicLink()) throw new Error(`Symlink is not a recorded artifact: ${path}`);
    }
    if (!meta.isFile()) throw new Error(`Expected regular recorded artifact: ${path}`);
    return readFile(target);
  }

  const manifestBytes = await load("manifest.json");
  const manifest = fixtureManifest.parse(JSON.parse(decode(manifestBytes)));
  if (
    manifest.evidenceClass !== "executed-reference" ||
    manifest.provenance.source.revision !== pin.revision ||
    manifest.provenance.capture.mode !== (mode === "full" ? "app-session" : "controlled-harness")
  )
    throw new Error(`Expected the pinned T03 ${mode} recording.`);

  const entries = new Map(manifest.artifacts.map((entry) => [entry.id, entry]));
  const verified = new Map();
  async function read(id) {
    const entry = entries.get(id);
    if (!entry) throw new Error(`Missing declared artifact: ${id}`);
    if (!verified.has(id))
      verified.set(
        id,
        (async () => {
          let bytes;
          try {
            bytes = await load(entry.path);
          } catch (error) {
            if (error.code === "ENOENT" && entry.retrieval)
              throw new Error(
                `External artifact unavailable: ${id}. Retrieve explicitly: ${entry.retrieval.command}`,
              );
            throw error;
          }
          if (sha256(bytes) !== entry.sha256) throw new Error(`SHA-256 mismatch: ${id}`);
          return bytes;
        })(),
      );
    return { entry, bytes: await verified.get(id) };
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
    inventory() {
      return {
        fixtureId: manifest.fixtureId,
        evidenceClass: manifest.evidenceClass,
        manifestPath: `fixtures/reference/${mode}/manifest.json`,
        manifestSha256: sha256(manifestBytes),
        sourceRevision: manifest.provenance.source.revision,
        capture: {
          mode: manifest.provenance.capture.mode,
          capturedAt: manifest.provenance.capture.capturedAt,
        },
        verifiedArtifacts: manifest.artifacts.filter(({ id }) => verified.has(id)),
      };
    },
  };
}
