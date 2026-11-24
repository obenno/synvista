import { structuralDiagnostics } from "../dist/structure.js";
import { createFingerprintWriter } from "../dist/fingerprint.js";
import { deepFreeze } from "../dist/ownership.js";
import { tableNames } from "../consumers/benchmark-input.mjs";
import { decode, encode, orderKey, sequenceKey } from "./encoding.mjs";

export const persistedValidatorVersion = "synvista-persisted-validator/1";
export const persistedIndexVersion = "synvista-persisted-index/2";

const shapeNames = Object.freeze({
  assemblies: "GenomeAssembly",
  sequences: "ReferenceSequence",
  annotationSets: "AnnotationSet",
  features: "AnnotationFeature",
  anchorPairs: "AnchorPair",
  observations: "AnchorObservation",
  blocks: "SyntenyBlock",
  memberships: "Membership",
  sources: "SourceArtifact",
  sourceGroups: "SourceGroup",
  sourceMappings: "SourceMapping",
  scoreDefinitions: "ScoreDefinition",
});

export const defaultPersistedMemoryBudget = deepFreeze({
  decodedCacheBytes: 16 * 1024 * 1024,
  indexBytes: 8 * 1024 * 1024,
  resultPageBytes: 4 * 1024 * 1024,
  inFlightBytes: 8 * 1024 * 1024,
  heapBytes: 64 * 1024 * 1024,
  arrowBufferBytes: 16 * 1024 * 1024,
  resultBytes: 4 * 1024 * 1024,
  duckdbMemoryBytes: 300 * 1024 * 1024,
  duckdbTempBytes: 1024 * 1024 * 1024,
});

export function persistedMemoryBudget(input = {}) {
  const out = { ...defaultPersistedMemoryBudget, ...input };
  for (const [name, value] of Object.entries(out))
    if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`Invalid ${name} budget`);
  return deepFreeze(out);
}

export function certificateFor(format, files, canonicalFingerprint, counts) {
  return deepFreeze({
    version: 1,
    format,
    schemaVersion: "0.1.0",
    validatorVersion: persistedValidatorVersion,
    indexVersion: persistedIndexVersion,
    canonicalFingerprint,
    files: files.map(({ name, byteLength, sha256 }) => ({ name, byteLength, sha256 })),
    counts: Object.fromEntries(Object.entries(counts)),
  });
}

export function assertCertificate(manifest, files) {
  const certificate = manifest?.certificate;
  if (
    certificate?.version !== 1 ||
    certificate.format !== manifest.format ||
    certificate.schemaVersion !== "0.1.0" ||
    certificate.validatorVersion !== persistedValidatorVersion ||
    certificate.indexVersion !== persistedIndexVersion ||
    !/^[a-f0-9]{64}$/.test(certificate.canonicalFingerprint ?? "") ||
    !Array.isArray(certificate.files) ||
    certificate.files.length !== files.length
  )
    throw new Error("Invalid persisted validation certificate");
  for (let i = 0; i < files.length; i++) {
    const actual = files[i],
      expected = certificate.files[i];
    if (
      expected?.name !== actual.name ||
      expected.byteLength !== actual.byteLength ||
      expected.sha256 !== actual.sha256
    )
      throw new Error("Persisted validation certificate file identity mismatch");
  }
  for (const name of tableNames) {
    const file = files.find((entry) => entry.name === name);
    if (!file || certificate.counts?.[name] !== file.rows)
      throw new Error("Persisted validation certificate row count mismatch");
  }
  return certificate;
}

const withPath = (diagnostic, table, ordinal) =>
  deepFreeze({ ...diagnostic, path: deepFreeze([table, ordinal, ...diagnostic.path]) });

export function validatePersistedRow(name, ordinal, payload, projections = {}) {
  if (projections.ordinal !== ordinal)
    throw new Error(`Persisted mapping mismatch: ${name} ordinal coverage`);
  const value = decode(payload);
  const shape = shapeNames[name];
  if (shape) {
    const errors = structuralDiagnostics(value, shape);
    if (errors.length)
      throw new Error(
        `Invalid persisted canonical payload: ${JSON.stringify(errors.map((error) => withPath(error, name, ordinal)))}`,
      );
  } else if (name === "schemaVersion") {
    if (value !== "0.1.0") throw new Error("Unsupported persisted schema version");
  } else if (name === "datasetId" || name === "revision") {
    if (typeof value !== "string" || !value.length) throw new Error(`Invalid persisted ${name}`);
  } else if (name === "coordinateSystem") {
    if (value !== "zero-based-half-open") throw new Error("Invalid persisted coordinate system");
  } else if (name === "comparison" || name === "provenance") {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      throw new Error(`Invalid persisted ${name}`);
  }
  if (name === "features") {
    if (
      projections.start !== value.start ||
      projections.end !== value.end ||
      projections.startneg !== (Object.is(value.start, -0) ? 1 : 0) ||
      projections.endneg !== (Object.is(value.end, -0) ? 1 : 0) ||
      projections.id !== orderKey(value.id) ||
      projections.annotationSetId !== orderKey(value.annotationSetId) ||
      projections.sequence !== sequenceKey(value.sequence)
    )
      throw new Error("Persisted mapping mismatch: features");
  }
  if (name === "blocks") {
    for (const side of ["query", "subject"])
      for (const field of ["start", "end"])
        if (
          projections[side + field] !== value[side][field] ||
          projections[side + field + "neg"] !== (Object.is(value[side][field], -0) ? 1 : 0)
        )
          throw new Error("Persisted mapping mismatch: blocks");
    if (
      projections.querysequence !== sequenceKey(value.query.sequence) ||
      projections.subjectsequence !== sequenceKey(value.subject.sequence) ||
      projections.id !== orderKey(value.id) ||
      projections.orientation !== orderKey(value.orientation) ||
      projections.membershipCoverage !== orderKey(value.membershipCoverage)
    )
      throw new Error("Persisted mapping mismatch: blocks");
  }
  return value;
}

export function validatePersistedCitation(ordinal, projections, counts) {
  if (
    projections.ordinal !== ordinal ||
    !Number.isSafeInteger(projections.membershipOrdinal) ||
    !Number.isSafeInteger(projections.observationOrdinal) ||
    projections.membershipOrdinal < 0 ||
    projections.membershipOrdinal >= counts.memberships ||
    projections.observationOrdinal < 0 ||
    projections.observationOrdinal >= counts.observations
  )
    throw new Error("Persisted mapping mismatch: citations");
}

export function createCanonicalFingerprintStream() {
  const writer = createFingerprintWriter();
  const names = tableNames.filter((name) => name !== "citations").sort();
  let table = -1,
    row = 0,
    collection = false,
    finished = false;
  writer.write("{");
  return {
    begin(name, isCollection) {
      if (finished || names[++table] !== name) throw new Error("Invalid canonical table order");
      if (table) writer.write(",");
      writer.value(name);
      writer.write(":");
      collection = isCollection;
      row = 0;
      if (collection) writer.write("[");
    },
    row(value) {
      if (finished) throw new Error("Fingerprint stream is finished");
      if (collection && row++) writer.write(",");
      writer.value(value);
    },
    end() {
      if (collection) writer.write("]");
    },
    digest() {
      if (table + 1 !== names.length) throw new Error("Incomplete canonical fingerprint stream");
      writer.write("}");
      finished = true;
      return writer.digest();
    },
    names,
  };
}

export function canonicalFingerprintFromRows(rowsByName) {
  const writer = createFingerprintWriter();
  writer.write("{");
  tableNames
    .filter((name) => name !== "citations")
    .sort()
    .forEach((name, i) => {
      if (i) writer.write(",");
      writer.value(name);
      writer.write(":");
      const rows = rowsByName.get(name) ?? [];
      if (rows[0]?.collection) {
        writer.write("[");
        rows.forEach((row, ordinal) => {
          if (ordinal) writer.write(",");
          writer.value(row.value);
        });
        writer.write("]");
      } else writer.value(rows[0]?.value);
    });
  writer.write("}");
  return writer.digest();
}

export function encodedByteLength(value) {
  return new TextEncoder().encode(encode(value)).byteLength;
}
