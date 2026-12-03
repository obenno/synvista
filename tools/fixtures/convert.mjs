import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { validateDataset } from "@synvista/core";
import { inspectFixtureFile } from "../../scripts/fixtures/files.mjs";
import { fixtureManifest } from "../../scripts/fixtures/manifest.mjs";
import { convertFixtureText, version } from "./converter.ts";
import { compactLedger } from "./ledger.mjs";
import { fullAudit } from "./full-audit.mjs";
import { referenceRecording, sha256 } from "./recording.mjs";
import { syntheticCases } from "./synthetic.mjs";
import { readBed } from "./text.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const referenceDirectory = (mode) => join(root, "fixtures/reference", mode);
const canonicalDirectory = join(root, "fixtures/canonical");
const minimum = 30;
const rejectedCases = new Map([
  ["missing-references", "unresolved-endpoint"],
  ["duplicate-identifiers", "duplicate-id"],
  ["invalid-coordinates", "invalid-interval"],
  ["missing-coordinate", "invalid-interval"],
]);

function validate(dataset, name) {
  const checked = validateDataset(dataset);
  if (!checked.ok)
    throw new Error(`${name} failed S1 validation: ${JSON.stringify(checked.diagnostics)}`);
  return checked.value;
}

function derive(input, expectedError = undefined) {
  const { query, subject, seed, lifted } = input;
  const source = ({ text: _text, attribution: _attribution, ...metadata }) => metadata;
  const role = ({ bed, ...options }) => ({ ...options, bed: source(bed) });
  // The fixture writer owns snapshot revisions. Changing evidence or a biological
  // transformation option cannot silently reuse a previously written revision.
  input = {
    ...input,
    revision: `${input.revision}:${sha256(
      JSON.stringify({
        query: role(query),
        subject: role(subject),
        seed: source(seed),
        lifted: lifted.map(source),
        evidenceAccount: input.evidenceAccount ?? null,
        explicitMappings: input.explicitMappings ?? [],
        ...(input.mappingEvidence ? { mappingEvidence: source(input.mappingEvidence) } : {}),
      }),
    )}`,
  };
  const unfiltered = convertFixtureText(input);
  if (!unfiltered.ok) {
    if (!expectedError || !unfiltered.diagnostics.some(({ code }) => code === expectedError))
      throw new Error(
        `${input.datasetId} failed conversion: ${JSON.stringify(unfiltered.diagnostics)}`,
      );
    return {
      report: { outcome: "rejected", ...unfiltered.report, diagnostics: unfiltered.diagnostics },
    };
  }
  if (expectedError)
    throw new Error(`${input.datasetId} unexpectedly succeeded; expected ${expectedError}`);
  const filtered = convertFixtureText({ ...input, minimumContainedFeaturesPerSide: minimum });
  if (!filtered.ok)
    throw new Error(
      `${input.datasetId} failed filtered conversion: ${JSON.stringify(filtered.diagnostics)}`,
    );
  return {
    datasets: {
      unfiltered: validate(unfiltered.dataset, `${input.datasetId}/unfiltered`),
      referenceFiltered: validate(filtered.dataset, `${input.datasetId}/referenceFiltered`),
    },
    report: {
      outcome: "converted",
      ...unfiltered.report,
      diagnostics: unfiltered.diagnostics,
      filter: {
        minimumContainedFeaturesPerSide: minimum,
        excluded: filtered.report.partitions.filter((partition) => !partition.eligible),
      },
    },
  };
}

// Some controlled R cases displayed only a prefix/subset. Keep the recorded order
// first, followed by every omitted BED sequence in physical first-appearance order.
function role(bed, assemblyId, annotationSetId, capturedOrder) {
  const sequenceOrder = [
    ...new Set([...capturedOrder, ...readBed(bed, []).map((row) => row.sequenceId)]),
  ];
  return { bed, assemblyId, annotationSetId, sequenceOrder };
}

async function readSyntheticInput() {
  const manifestPath = join(canonicalDirectory, "manifest.json");
  const inputPath = join(canonicalDirectory, "synthetic-inputs.json");
  const manifestIdentity = await inspectFixtureFile(root, manifestPath);
  const inputIdentity = await inspectFixtureFile(root, inputPath);
  if (inputIdentity === manifestIdentity)
    throw new Error("Hard-linked artifact alias: synthetic-input");
  const manifest = fixtureManifest.parse(JSON.parse(await readFile(manifestPath, "utf8")));
  const entry = manifest.artifacts.find(({ id }) => id === "synthetic-input");
  if (entry?.kind !== "input" || entry.path !== "synthetic-inputs.json")
    throw new Error("Missing reviewed synthetic-input pin in fixtures/canonical/manifest.json.");
  const bytes = await readFile(inputPath);
  if (sha256(bytes) !== entry.sha256) throw new Error("SHA-256 mismatch: synthetic-input");
  return {
    inputs: JSON.parse(bytes),
    inventory: {
      path: "fixtures/canonical/synthetic-inputs.json",
      sha256: entry.sha256,
      evidenceClass: "synthetic",
    },
  };
}

async function runCompact(recording, replay) {
  const { inputs, inventory } = await readSyntheticInput();
  const cases = await recording.json("input-cases.json");
  const datasets = Object.create(null);
  const diagnostics = Object.create(null);
  for (const config of cases) {
    if (Object.hasOwn(diagnostics, config.id)) throw new Error(`Repeated case ID: ${config.id}`);
    const [query, subject, seed, lifted] = await Promise.all(
      [config.query, config.subject, config.seed, config.lifted].map((name) =>
        recording.text(`input-${name}`),
      ),
    );
    const sameAnnotation = query.id === subject.id;
    const result = derive(
      {
        datasetId: config.id,
        revision: version,
        query: role(query, "fixture-query", "fixture-query-bed", config.queryOrder),
        subject: role(
          subject,
          sameAnnotation ? "fixture-query" : "fixture-subject",
          sameAnnotation ? "fixture-query-bed" : "fixture-subject-bed",
          config.subjectOrder,
        ),
        seed,
        lifted: [lifted],
      },
      rejectedCases.get(config.id),
    );
    if (result.datasets) datasets[config.id] = result.datasets;
    diagnostics[config.id] = {
      ...result.report,
      capturedSequenceOrder: { query: config.queryOrder, subject: config.subjectOrder },
    };
  }
  const entries = compactLedger(
    datasets,
    diagnostics,
    await recording.json("raw-results"),
    await replay.json("served-replay"),
  );
  const synthetic = syntheticCases(inputs, inventory.sha256, derive, validate);
  return {
    documents: {
      "datasets.json": { ...datasets, ...synthetic.datasets },
      "diagnostics.json": { ...diagnostics, ...synthetic.diagnostics },
      "correction-ledger.json": { entries: { ...entries, ...synthetic.entries } },
    },
    localInputs: [inventory],
  };
}

async function runFull(recording) {
  const [query, subject, seed, lifted] = await Promise.all(
    [
      "input-Athaliana167.bed",
      "input-Alyrata384.bed",
      "input-Athaliana167.Alyrata384.anchors",
      "input-Athaliana167.Alyrata384.lifted.anchors",
    ].map((name) => recording.text(name)),
  );
  const context = recording.manifest.context;
  const datasetId = "arabidopsis-reference";
  const { datasets, report } = derive({
    datasetId,
    revision: version,
    query: role(
      query,
      context.query.assemblyId,
      context.query.annotationSetId,
      context.query.sequenceIds,
    ),
    subject: role(
      subject,
      context.subject.assemblyId,
      context.subject.annotationSetId,
      context.subject.sequenceIds,
    ),
    seed,
    lifted: [lifted],
  });
  const [app, rEvents, reconciliation] = await Promise.all(
    ["raw-results", "r-results", "reconciliation"].map((id) => recording.json(id)),
  );
  const { audit, entries } = fullAudit(datasets, report, app, rEvents, reconciliation);
  return {
    documents: {
      "datasets.json": { [datasetId]: datasets },
      "diagnostics.json": { [datasetId]: report },
      "correction-ledger.json": { entries },
    },
    localInputs: [],
    audit,
  };
}

async function publish(output, { documents, localInputs, audit }, references, mode) {
  // Each top-level case is separately readable; full runs avoid extra indentation
  // of tens of thousands of evidence rows. Hash exactly the bytes written.
  const files = Object.entries(documents).map(([name, data]) => [name, serialize(name, data)]);
  const inventory = {
    converter: { name: "fixture-text", version },
    mode,
    references,
    localInputs,
    outputs: Object.fromEntries(files.map(([name, bytes]) => [name, sha256(bytes)])),
  };
  if (audit) {
    const recorded = {
      converter: inventory.converter,
      sourceRevision: references[0].sourceRevision,
      capture: {
        fixtureId: references[0].fixtureId,
        capturedAt: references[0].capture.capturedAt,
        manifestSha256: references[0].manifestSha256,
        verifiedArtifacts: Object.fromEntries(
          references[0].verifiedArtifacts.map(({ id, sha256 }) => [id, sha256]),
        ),
      },
      outputSha256: { ...inventory.outputs },
      ...audit,
    };
    const bytes = serialize("audit.json", recorded);
    files.push(["audit.json", bytes]);
    inventory.outputs["audit.json"] = sha256(bytes);
  }
  await mkdir(output, { mode: 0o700 });
  try {
    for (const [name, bytes] of [
      ...files,
      ["inventory.json", `${JSON.stringify(inventory, null, 2)}\n`],
    ])
      await writeFile(join(output, name), bytes, { flag: "wx" });
  } catch (error) {
    await rm(output, { recursive: true });
    throw error;
  }
}

function serialize(name, document) {
  if (name !== "datasets.json") return `${JSON.stringify(document, null, 2)}\n`;
  const object = (entries, indent, encode) => {
    const padding = " ".repeat(indent);
    const fields = Object.entries(entries).map(
      ([field, value]) => `${padding}  ${JSON.stringify(field)}: ${encode(value)}`,
    );
    return `{\n${fields.join(",\n")}\n${padding}}`;
  };
  const encodeField = (value) => {
    if (!Array.isArray(value) || !value.length) return JSON.stringify(value);
    return `[\n${value.map((row) => `        ${JSON.stringify(row)}`).join(",\n")}\n      ]`;
  };
  return `${object(document, 0, (variants) => object(variants, 2, (dataset) => object(dataset, 4, encodeField)))}\n`;
}

async function main() {
  const { values } = parseArgs({
    options: {
      output: { type: "string" },
      reference: { type: "string" },
      full: { type: "boolean" },
    },
  });
  if (!values.output)
    throw new Error(
      "Usage: npm run fixtures:convert -- --output <new directory> [--full] [--reference <recording directory>]",
    );
  const mode = values.full ? "full" : "compact";
  const requested = resolve(values.output);
  const output = join(await realpath(dirname(requested)), basename(requested));
  const fromRepo = relative(root, output);
  if (values.full && !isAbsolute(fromRepo) && fromRepo !== ".." && !fromRepo.startsWith(`..${sep}`))
    throw new Error(
      "Full output must be outside the source worktree; redistribution rights are unknown.",
    );
  const recording = await referenceRecording(
    resolve(values.reference ?? referenceDirectory(mode)),
    mode,
  );
  const replay = values.full ? null : await referenceRecording(referenceDirectory("full"), "full");
  const documents = await (values.full ? runFull(recording) : runCompact(recording, replay));
  await recording.verifyRemaining();
  await replay?.verifyRemaining();
  await publish(
    output,
    documents,
    [recording.inventory(), ...(replay ? [replay.inventory()] : [])],
    mode,
  );
  console.log(`Converted ${mode} fixture(s); S1 validated every published dataset.`);
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
