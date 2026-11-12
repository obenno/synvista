import type { Selection } from "./index.js";
import type { Feature, Pair } from "./contract.js";

export const consumerProtocol = Object.freeze({
  id: "completed-rows-v1",
  inspectionSeed: 0x5eed1234,
  inspectionsPerCollection: 4,
  coordinateUnits: "base-pairs",
  featureStride: 4,
  pairGeometryStride: 3,
  endpointIndexing: "zero-based-selection-local-per-role",
});

/** FNV-1a over typed scalar text in UTF-16 code units; 65536 separates scalars. */
class Checksum {
  value = 2166136261;
  feed(value: string | number | undefined): void {
    const text = `${typeof value}:${Object.is(value, -0) ? "-0" : String(value)}`;
    for (let i = 0; i < text.length; i++)
      this.value = Math.imul(this.value ^ text.charCodeAt(i), 16777619) >>> 0;
    this.value = Math.imul(this.value ^ 65536, 16777619) >>> 0;
  }
}

export interface CountReceipt {
  readonly queryFeatures: number;
  readonly subjectFeatures: number;
  readonly anchorPairs: number;
  readonly checksum: number;
}

/** Completed row-based count: selection has already materialized all record arrays. */
export function consumeCount(selection: Selection): CountReceipt {
  const queryFeatures = selection.queryFeatures.length;
  const subjectFeatures = selection.subjectFeatures.length;
  const anchorPairs = selection.anchorPairs.length;
  const hash = new Checksum();
  for (const count of [queryFeatures, subjectFeatures, anchorPairs]) hash.feed(count);
  return Object.freeze({ queryFeatures, subjectFeatures, anchorPairs, checksum: hash.value });
}

function header(hash: Checksum, selection: Selection): void {
  for (const value of [
    selection.datasetId,
    selection.revision,
    selection.queryMode,
    selection.subjectMode,
  ])
    hash.feed(value);
}
function feature(hash: Checksum, row: Feature): void {
  for (const value of [
    row.annotationSetId,
    row.id,
    row.sequence.assemblyId,
    row.sequence.sequenceId,
    row.start,
    row.end,
    row.kind,
    row.strand,
    row.label,
  ])
    hash.feed(value);
}
function pair(hash: Checksum, row: Pair): void {
  for (const value of [
    row.id,
    row.query.annotationSetId,
    row.query.featureId,
    row.subject.annotationSetId,
    row.subject.featureId,
  ])
    hash.feed(value);
}

export interface InspectionReceipt {
  readonly positions: {
    readonly query: readonly number[];
    readonly subject: readonly number[];
    readonly pairs: readonly number[];
  };
  readonly queryFeatures: readonly Feature[];
  readonly subjectFeatures: readonly Feature[];
  readonly anchorPairs: readonly Pair[];
  readonly checksum: number;
}

/** Four draws with replacement per nonempty collection, one reset xorshift32 stream. */
export function consumeInspection(selection: Selection): InspectionReceipt {
  const hash = new Checksum();
  header(hash, selection);
  let state = consumerProtocol.inspectionSeed;
  function inspect<T>(rows: readonly T[], read: (hash: Checksum, row: T) => void) {
    const positions: number[] = [];
    const records: T[] = [];
    hash.feed(rows.length);
    for (let i = 0; rows.length && i < consumerProtocol.inspectionsPerCollection; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const position = Math.floor(((state >>> 0) / 4294967296) * rows.length);
      const row = rows[position]!;
      positions.push(position);
      records.push(row);
      hash.feed(position);
      read(hash, row);
    }
    return { positions: Object.freeze(positions), records: Object.freeze(records) };
  }
  const query = inspect(selection.queryFeatures, feature);
  const subject = inspect(selection.subjectFeatures, feature);
  const pairs = inspect(selection.anchorPairs, pair);
  return Object.freeze({
    positions: Object.freeze({
      query: query.positions,
      subject: subject.positions,
      pairs: pairs.positions,
    }),
    queryFeatures: query.records,
    subjectFeatures: subject.records,
    anchorPairs: pairs.records,
    checksum: hash.value,
  });
}

export interface CoordinateReceipt {
  /** Caller-owned [start, end, width, midpoint] in base pairs, selected role order. */
  readonly query: Float64Array;
  readonly subject: Float64Array;
  /** Caller-owned [queryIndex, subjectIndex], canonical selected pair order. */
  readonly pairEndpoints: Uint32Array;
  /** Caller-owned [queryMidpoint, subjectMidpoint, subjectMinusQuery] in base pairs. */
  readonly pairGeometry: Float64Array;
  readonly outputBytes: number;
  readonly checksum: number;
}

const key = (annotationSetId: string, id: string): string => JSON.stringify([annotationSetId, id]);

/** Row-backed geometry preparation, not rendering. Every output buffer is newly owned. */
export function consumeCoordinates(selection: Selection): CoordinateReceipt {
  const hash = new Checksum();
  header(hash, selection);
  function role(rows: readonly Feature[]) {
    const output = new Float64Array(rows.length * consumerProtocol.featureStride);
    const positions = new Map<string, number>();
    hash.feed(rows.length);
    rows.forEach((row, index) => {
      const width = row.end - row.start;
      const midpoint = row.start + width / 2;
      output.set([row.start, row.end, width, midpoint], index * consumerProtocol.featureStride);
      positions.set(key(row.annotationSetId, row.id), index);
      for (const value of [row.start, row.end, width, midpoint]) hash.feed(value);
    });
    return { output, positions };
  }
  const query = role(selection.queryFeatures);
  const subject = role(selection.subjectFeatures);
  const pairEndpoints = new Uint32Array(selection.anchorPairs.length * 2);
  const pairGeometry = new Float64Array(
    selection.anchorPairs.length * consumerProtocol.pairGeometryStride,
  );
  hash.feed(selection.anchorPairs.length);
  selection.anchorPairs.forEach((row, index) => {
    const q = query.positions.get(key(row.query.annotationSetId, row.query.featureId));
    const s = subject.positions.get(key(row.subject.annotationSetId, row.subject.featureId));
    if (q === undefined || s === undefined) throw new Error("Invalid selected pair endpoints");
    const qm = query.output[q * consumerProtocol.featureStride + 3]!;
    const sm = subject.output[s * consumerProtocol.featureStride + 3]!;
    pairEndpoints.set([q, s], index * 2);
    pairGeometry.set([qm, sm, sm - qm], index * consumerProtocol.pairGeometryStride);
    for (const value of [q, s, qm, sm, sm - qm]) hash.feed(value);
  });
  return Object.freeze({
    query: query.output,
    subject: subject.output,
    pairEndpoints,
    pairGeometry,
    outputBytes:
      query.output.byteLength +
      subject.output.byteLength +
      pairEndpoints.byteLength +
      pairGeometry.byteLength,
    checksum: hash.value,
  });
}

export interface FullRowsReceipt {
  readonly rows: Selection;
  readonly consumedRows: number;
  readonly checksum: number;
}

/** The baseline already materializes: read all records, not just their IDs or lengths. */
export function consumeFullRows(selection: Selection): FullRowsReceipt {
  const hash = new Checksum();
  header(hash, selection);
  hash.feed(selection.queryFeatures.length);
  for (const row of selection.queryFeatures) feature(hash, row);
  hash.feed(selection.subjectFeatures.length);
  for (const row of selection.subjectFeatures) feature(hash, row);
  hash.feed(selection.anchorPairs.length);
  for (const row of selection.anchorPairs) pair(hash, row);
  return Object.freeze({
    rows: selection,
    consumedRows:
      selection.queryFeatures.length +
      selection.subjectFeatures.length +
      selection.anchorPairs.length,
    checksum: hash.value,
  });
}
