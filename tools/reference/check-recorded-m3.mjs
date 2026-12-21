// Read-only M3 recorded reference & correction-ledger verifier. Never executes R or writes files.
import { spawnSync } from "node:child_process";
import { realpath } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { openVerifiedManifest, sha256 } from "../../scripts/fixtures/files.mjs";

const REQUIRED_LEDGER_DIVERGENCES = [
  "half-open-genomic-intervals",
  "shared-circular-base-pair-scale",
  "explicit-one-best-hit-rules",
  "always-renderable-density-continuous-brush",
  "explicit-unknown-strand-and-orientation-styling",
  "compact-dotplot-viewport-payloads",
  "pure-vector-svg-export",
];

const canonicalJson = (value) => JSON.stringify(value);

function checkAssertions(semantic, expectations) {
  if (!Array.isArray(expectations.assertions) || expectations.assertions.length === 0) {
    throw new Error("reviewed expectations must contain assertions");
  }
  const ids = new Set();
  for (const assertion of expectations.assertions) {
    if (typeof assertion?.id !== "string" || !assertion.id.trim()) {
      throw new Error("reviewed expectation assertion must have a non-empty id");
    }
    if (!["equals", "sha256", "length"].some((key) => key in assertion)) {
      throw new Error(`assertion requires a comparison: ${assertion.id}`);
    }
    if (!Array.isArray(assertion.path)) {
      throw new Error(`expectation path failed: ${assertion.id}`);
    }
    let value = semantic;
    for (const key of assertion.path) {
      if (typeof key === "boolean") throw new Error(`boolean path index: ${assertion.id}`);
      value = value[key];
    }
    if (
      ("equals" in assertion && !isDeepStrictEqual(value, assertion.equals)) ||
      ("length" in assertion &&
        (typeof assertion.length !== "number" ||
          !Number.isInteger(assertion.length) ||
          value?.length !== assertion.length)) ||
      ("sha256" in assertion && sha256(canonicalJson(value)) !== assertion.sha256)
    ) {
      throw new Error(
        `expectation failed: ${assertion.id}; recorded M3 evidence/expectations require review, never auto-refresh`,
      );
    }
    ids.add(assertion.id);
  }
  return ids;
}

function checkRBrowserConsistency(rResults, browser) {
  const rMacros = rResults
    .filter((record) => record.type === "plotMacroSynteny")
    .map((record) => record.payload);
  if (canonicalJson(rMacros) !== canonicalJson([browser.circular.macro, browser.parallel.macro])) {
    throw new Error("raw M3 R/browser circular/parallel macro results differ");
  }

  const rMicros = rResults.filter((record) => record.type === "plotSelectedMicroSynteny");
  const rMicroPayloads = new Set(rMicros.map((record) => canonicalJson(record.payload)));
  for (const modeKey of ["circular", "parallel"]) {
    for (const step of browser[modeKey].clicks) {
      const stepResult = canonicalJson(step.result);
      if (!rMicroPayloads.has(stepResult)) {
        throw new Error(`browser microsynteny result unobserved in R (${modeKey}:${step.label})`);
      }
      const stepInput = canonicalJson(step.input);
      const stepOneBest = canonicalJson(step.oneBestSubject);
      const matched = rMicros.some(
        (record) =>
          canonicalJson(record.payload) === stepResult &&
          canonicalJson(record.selectedInput) === stepInput &&
          canonicalJson(record.oneBestSubject) === stepOneBest,
      );
      if (!matched) {
        throw new Error(
          `R microsynteny input/options mismatch browser click (${modeKey}:${step.label})`,
        );
      }
    }
  }

  if (!Array.isArray(browser.parityChecks) || browser.parityChecks.length === 0) {
    throw new Error("missing circular/parallel block-click parity checks");
  }
  for (const parity of browser.parityChecks) {
    if (canonicalJson(parity.circularInput) !== canonicalJson(parity.parallelInput)) {
      throw new Error(`circular/parallel block-click parity failed for block ${parity.blockID}`);
    }
  }

  const rCenters = rResults.filter((record) => record.type === "center_microSynteny");
  const centerMatched = rCenters.some(
    (record) =>
      canonicalJson(record.payload) === canonicalJson(browser.center.message) &&
      canonicalJson(record.rowsSelected) === canonicalJson(browser.center.rowsSelected),
  );
  if (!centerMatched) {
    throw new Error(
      "R center_microSynteny payload/row selection does not match browser observation",
    );
  }

  const rDots = rResults
    .filter((record) => record.type === "plotDotView")
    .map((record) => record.payload);
  if (rDots.length === 0 || canonicalJson(rDots[0]) !== canonicalJson(browser.dotplot.payload)) {
    throw new Error("raw M3 R/browser plotDotView payload differs");
  }

  const rAnchors = rResults
    .filter((record) => record.type === "selected_anchors")
    .map((record) => canonicalJson(record.payload));
  if (!rAnchors.includes(canonicalJson(browser.dotplot.initialSelectedAnchors))) {
    throw new Error("initial dotplot selected_anchors was not observed identically in R");
  }
  if (!rAnchors.includes(canonicalJson(browser.dotplot.zoomedSelectedAnchors))) {
    throw new Error("post-zoom dotplot selected_anchors was not observed identically in R");
  }
}

function checkCorrectionLedger(ledger, assertionIds, artifactIds) {
  if (!ledger || ledger.ledgerVersion !== 1 || ledger.milestone !== "M3") {
    throw new Error("M3 correction ledger must declare ledgerVersion 1 and milestone M3");
  }
  const entries = ledger.entries;
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
    throw new Error("M3 correction ledger must contain an entries object");
  }
  for (const key of REQUIRED_LEDGER_DIVERGENCES) {
    if (!Object.hasOwn(entries, key)) {
      throw new Error(`M3 correction ledger missing required divergence: ${key}`);
    }
  }
  for (const [key, entry] of Object.entries(entries)) {
    if (!entry || entry.id !== key) {
      throw new Error(`M3 correction ledger entry id mismatch: ${key}`);
    }
    if (entry.evidenceClass !== "executed-reference") {
      throw new Error(`M3 correction ledger entry must cite executed-reference: ${key}`);
    }
    if (typeof entry.rationale !== "string" || !entry.rationale.trim()) {
      throw new Error(`M3 correction ledger entry requires rationale: ${key}`);
    }
    if (!entry.legacy || typeof entry.legacy !== "object") {
      throw new Error(`M3 correction ledger entry requires legacy object: ${key}`);
    }
    if (!entry.synvista || typeof entry.synvista !== "object") {
      throw new Error(`M3 correction ledger entry requires synvista object: ${key}`);
    }
    const citedArtifacts = entry.evidence?.artifactIds;
    const citedAssertions = entry.evidence?.assertions;
    if (!Array.isArray(citedArtifacts) || citedArtifacts.length === 0) {
      throw new Error(`M3 correction ledger entry requires cited artifactIds: ${key}`);
    }
    if (!Array.isArray(citedAssertions) || citedAssertions.length === 0) {
      throw new Error(`M3 correction ledger entry requires cited assertions: ${key}`);
    }
    for (const artifactId of citedArtifacts) {
      if (!artifactIds.has(artifactId)) {
        throw new Error(`M3 correction ledger entry ${key} cites unknown artifact: ${artifactId}`);
      }
    }
    for (const assertionId of citedAssertions) {
      if (!assertionIds.has(assertionId)) {
        throw new Error(
          `M3 correction ledger entry ${key} cites unknown assertion: ${assertionId}`,
        );
      }
    }
  }
  return Object.keys(entries).length;
}

try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--fixture")) {
    throw new Error(
      "Usage: node tools/reference/check-recorded-m3.mjs [--fixture <m3-directory>]; read-only",
    );
  }
  const directory = await realpath(args[1] ?? "fixtures/reference/m3");
  const integrity = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../../scripts/fixtures/check.mjs", import.meta.url)),
      "--root",
      directory,
    ],
    { encoding: "utf8" },
  );
  if (integrity.status !== 0) throw new Error(integrity.stdout + integrity.stderr);

  const store = await openVerifiedManifest(directory, directory);
  const { manifest } = store;
  if (
    manifest.evidenceClass !== "executed-reference" ||
    manifest.provenance.capture?.mode !== "app-session"
  ) {
    throw new Error("Expected an executed-reference M3 app-session recording.");
  }

  const browser = await store.json(manifest.provenance.capture.rawResultsArtifactId);
  const rResults = await store.json("r-results");
  const untapped = await store.json("untapped-results");
  if (canonicalJson(browser) !== canonicalJson(untapped)) {
    throw new Error("Recorded M3 tapped and untapped browser results differ");
  }
  checkRBrowserConsistency(rResults, browser);

  const semantic = {
    m3: Object.fromEntries(
      [
        "mode",
        "order",
        "options",
        "circular",
        "parallel",
        "parityChecks",
        "density",
        "center",
        "dotplot",
        "errors",
      ].map((key) => [key, browser[key]]),
    ),
  };

  const assertionIds = new Set();
  for (const { artifactId } of manifest.expectations) {
    const ids = checkAssertions(semantic, await store.json(artifactId));
    for (const id of ids) assertionIds.add(id);
  }

  const ledgerArtifact = manifest.artifacts.find((item) => item.kind === "correction-ledger");
  if (!ledgerArtifact) {
    throw new Error("M3 manifest must include a correction-ledger artifact");
  }
  const artifactIds = new Set(manifest.artifacts.map((item) => item.id));
  const ledgerCount = checkCorrectionLedger(
    await store.json(ledgerArtifact.id),
    assertionIds,
    artifactIds,
  );

  console.log(
    `Recorded M3 reference: ${assertionIds.size} reviewed assertions passed; ${ledgerCount} M3 intentional-correction ledger entries verified (read-only).`,
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
