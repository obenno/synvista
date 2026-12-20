import { realpath } from "node:fs/promises";
import { decodeUtf8, openVerifiedManifest } from "../../scripts/fixtures/files.mjs";
import pin from "../reference/source-pin.json" with { type: "json" };

// Exact manifest bytes from the accepted T03 integration (666f99e). The supplied
// directory only locates copies; neither its metadata nor its paths set the pin.
const manifestPins = {
  compact: "10363e98bbd1d9c5215bed1054d9c0238db8278fa93292c073097bfdc0d14a2e",
  full: "a704ede75db74657251bc9d0e8001909bc159f0ce7540f3e9d1a3609f6aff5ee",
};

export async function referenceRecording(directory, mode) {
  if (!Object.hasOwn(manifestPins, mode))
    throw new Error(`Unsupported T03 recording mode: ${String(mode)}.`);
  const root = await realpath(directory);
  const store = await openVerifiedManifest(root, root, {
    expectedSha256: manifestPins[mode],
    manifestMismatchMessage: (expected, actual) =>
      `T03 ${mode} manifest SHA-256 mismatch: expected ${expected}, got ${actual}. Restore the reviewed recording.`,
    missingExternalMessage: (id) =>
      `External artifact unavailable: ${id}. Retrieve explicitly: see fixtures/canonical/README.md for the approved-store command.`,
  });
  const { manifest, manifestSha256 } = store;
  if (
    manifest.evidenceClass !== "executed-reference" ||
    manifest.provenance.source.revision !== pin.revision ||
    manifest.provenance.capture.mode !== (mode === "full" ? "app-session" : "controlled-harness")
  )
    throw new Error(`Expected the pinned T03 ${mode} recording.`);

  return {
    manifest,
    json: (id) => store.json(id),
    async text(id) {
      const { entry, bytes } = await store.read(id);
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
        text: decodeUtf8(bytes),
        attribution: entry.attribution,
      };
    },
    verifyRemaining: () => store.verifyRemaining(),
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
        verifiedArtifacts: store.consumedArtifacts(),
      };
    },
  };
}
