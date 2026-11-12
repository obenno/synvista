import type { Selection } from "./rows.js";
import type { Feature, Pair } from "./contract.js";
import type { CompactSelection, SelectionCounts, SelectionDescription } from "./compact.js";
import { attempt, fail } from "./shape.js";
import type { Result } from "./shape.js";
import { checkedView, disjoint, slots } from "./coordinate-batch.js";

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
  return countReceipt(queryFeatures, subjectFeatures, anchorPairs);
}

/** Same useful checksum over the three direct-query totals; no retained selection. */
export function consumeDirectCount(counts: SelectionCounts): CountReceipt {
  return countReceipt(counts.queryFeatures, counts.subjectFeatures, counts.anchorPairs);
}

function countReceipt(
  queryFeatures: number,
  subjectFeatures: number,
  anchorPairs: number,
): CountReceipt {
  const hash = new Checksum();
  for (const count of [queryFeatures, subjectFeatures, anchorPairs]) hash.feed(count);
  return Object.freeze({ queryFeatures, subjectFeatures, anchorPairs, checksum: hash.value });
}

function header(hash: Checksum, selection: SelectionDescription): void {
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

// Keep the original row-control consumer body above intact for the same-run comparator.
function inspection(
  description: SelectionDescription,
  counts: SelectionCounts,
  queryAt: (position: number) => Feature,
  subjectAt: (position: number) => Feature,
  pairAt: (position: number) => Pair,
): InspectionReceipt {
  const hash = new Checksum();
  header(hash, description);
  let state = consumerProtocol.inspectionSeed;
  function inspect<T>(
    length: number,
    at: (position: number) => T,
    read: (hash: Checksum, row: T) => void,
  ) {
    const positions: number[] = [];
    const records: T[] = [];
    hash.feed(length);
    for (let i = 0; length && i < consumerProtocol.inspectionsPerCollection; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const position = Math.floor(((state >>> 0) / 4294967296) * length);
      const row = at(position);
      positions.push(position);
      records.push(row);
      hash.feed(position);
      read(hash, row);
    }
    return { positions: Object.freeze(positions), records: Object.freeze(records) };
  }
  const query = inspect(counts.queryFeatures, queryAt, feature);
  const subject = inspect(counts.subjectFeatures, subjectAt, feature);
  const pairs = inspect(counts.anchorPairs, pairAt, pair);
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

function required<T>(result: Result<T>): T {
  if (!result.ok) {
    const diagnostic = result.diagnostics[0]!;
    fail(diagnostic.code, diagnostic.path);
  }
  return result.value;
}

/** Same completed count checksum; creation already computed and retained ordinals. */
export function consumeCompactCount(selection: CompactSelection): Result<CountReceipt> {
  return attempt(() => {
    const counts = required(selection.counts());
    return countReceipt(counts.queryFeatures, counts.subjectFeatures, counts.anchorPairs);
  });
}

/** Resolve only the fixed seeded positions; never materialize complete role/pair arrays. */
export function consumeCompactInspection(selection: CompactSelection): Result<InspectionReceipt> {
  return attempt(() =>
    inspection(
      required(selection.describe()),
      required(selection.counts()),
      (position) => required(selection.featureAt("query", position)),
      (position) => required(selection.featureAt("subject", position)),
      (position) => required(selection.pairAt(position)),
    ),
  );
}

/** Explicit materialization plus complete attribute consumption, not handle creation alone. */
export function consumeCompactFullRows(selection: CompactSelection): Result<FullRowsReceipt> {
  return attempt(() => consumeFullRows(required(selection.materialize())));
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

/** Reusable raw [start,end]/[queryIndex,subjectIndex] batches; capacity may differ per role. */
export interface CoordinateWorkspace {
  readonly query: Float64Array;
  readonly subject: Float64Array;
  readonly pairEndpoints: Uint32Array;
}
/** Caller allocation is separate from useful geometry work. Only written prefixes change. */
export interface CoordinateOutput extends CoordinateWorkspace {
  readonly pairGeometry: Float64Array;
}

/** Reused-buffer row comparator. The original allocating SO01 consumer below stays intact. */
export function consumeRowCoordinatesInto(
  selection: Selection,
  output: CoordinateOutput,
): Result<CoordinateReceipt> {
  return attempt(() => {
    const keys = ["query", "subject", "pairEndpoints", "pairGeometry"];
    const destination = slots(output, keys, ["output"]);
    const writes = [
      selection.queryFeatures.length * 4,
      selection.subjectFeatures.length * 4,
      selection.anchorPairs.length * 2,
      selection.anchorPairs.length * 3,
    ];
    const out = destination.map((view, i) =>
      checkedView(view, i === 2 ? "Uint32Array" : "Float64Array", writes[i]!, ["output", keys[i]!]),
    );
    disjoint(
      out,
      keys.map((key) => ["output", key]),
    );
    const hash = new Checksum();
    header(hash, selection);
    function role(rows: readonly Feature[], output: Float64Array) {
      const positions = new Map<string, number>();
      hash.feed(rows.length);
      rows.forEach((row, index) => {
        const width = row.end - row.start;
        const midpoint = row.start + width / 2;
        output[index * 4] = row.start;
        output[index * 4 + 1] = row.end;
        output[index * 4 + 2] = width;
        output[index * 4 + 3] = midpoint;
        positions.set(key(row.annotationSetId, row.id), index);
        for (const value of [row.start, row.end, width, midpoint]) hash.feed(value);
      });
      return positions;
    }
    const query = out[0]!.view as Float64Array;
    const subject = out[1]!.view as Float64Array;
    const pairEndpoints = out[2]!.view as Uint32Array;
    const pairGeometry = out[3]!.view as Float64Array;
    const q = role(selection.queryFeatures, query);
    const s = role(selection.subjectFeatures, subject);
    hash.feed(selection.anchorPairs.length);
    selection.anchorPairs.forEach((row, index) => {
      const qi = q.get(key(row.query.annotationSetId, row.query.featureId));
      const si = s.get(key(row.subject.annotationSetId, row.subject.featureId));
      if (qi === undefined || si === undefined) throw new Error("Invalid selected pair endpoints");
      const qm = query[qi * 4 + 3]!;
      const sm = subject[si * 4 + 3]!;
      pairEndpoints[index * 2] = qi;
      pairEndpoints[index * 2 + 1] = si;
      pairGeometry[index * 3] = qm;
      pairGeometry[index * 3 + 1] = sm;
      pairGeometry[index * 3 + 2] = sm - qm;
      for (const value of [qi, si, qm, sm, sm - qm]) hash.feed(value);
    });
    return Object.freeze({
      query,
      subject,
      pairEndpoints,
      pairGeometry,
      outputBytes: writes.reduce((bytes, count, i) => bytes + count * (i === 2 ? 4 : 8), 0),
      checksum: hash.value,
    });
  });
}

/** Same completed-rows-v1 geometry/checksum, using bounded raw batches, never full row arrays. */
export function consumeCompactCoordinates(
  selection: CompactSelection,
  workspace: CoordinateWorkspace,
  output: CoordinateOutput,
): Result<CoordinateReceipt> {
  return attempt(() => {
    const description = required(selection.describe());
    const counts = required(selection.counts());
    const totals = [counts.queryFeatures, counts.subjectFeatures, counts.anchorPairs];
    const keys = ["query", "subject", "pairEndpoints"];
    const scratch = slots(workspace, keys, ["workspace"]);
    const destination = slots(output, [...keys, "pairGeometry"], ["output"]);
    const work = scratch.map((view, i) => {
      const path = ["workspace", keys[i]!];
      const expected = i === 2 ? "Uint32Array" : "Float64Array";
      const info = checkedView(view, expected, totals[i]! ? 2 : 0, path);
      return checkedView(
        view,
        expected,
        Math.min(totals[i]!, Math.floor(info.capacity / 2)) * 2,
        path,
      );
    });
    const writes = [totals[0]! * 4, totals[1]! * 4, totals[2]! * 2, totals[2]! * 3];
    const out = destination.map((view, i) =>
      checkedView(view, i === 2 ? "Uint32Array" : "Float64Array", writes[i]!, [
        "output",
        [...keys, "pairGeometry"][i]!,
      ]),
    );
    disjoint(
      [...work, ...out],
      [
        ...keys.map((key) => ["workspace", key]),
        ...[...keys, "pairGeometry"].map((key) => ["output", key]),
      ],
    );
    const q = work[0]!.view as Float64Array;
    const s = work[1]!.view as Float64Array;
    const p = work[2]!.view as Uint32Array;
    const query = out[0]!.view as Float64Array;
    const subject = out[1]!.view as Float64Array;
    const pairEndpoints = out[2]!.view as Uint32Array;
    const pairGeometry = out[3]!.view as Float64Array;
    const hash = new Checksum();
    header(hash, description);
    for (let role = 0; role < 2; role++) {
      const total = totals[role]!;
      const batchSize = Math.floor(work[role]!.capacity / 2);
      const bounds = role === 0 ? q : s;
      const geometry = role === 0 ? query : subject;
      hash.feed(total);
      for (let start = 0; start < total; start += batchSize) {
        const count = Math.min(batchSize, total - start);
        required(
          selection.extractCoordinates({
            query: { start: role === 0 ? start : 0, count: role === 0 ? count : 0, coordinates: q },
            subject: {
              start: role === 1 ? start : 0,
              count: role === 1 ? count : 0,
              coordinates: s,
            },
            pairs: { start: 0, count: 0, endpoints: p },
          }),
        );
        for (let i = 0; i < count; i++) {
          const begin = bounds[i * 2]!;
          const end = bounds[i * 2 + 1]!;
          const width = end - begin;
          const midpoint = begin + width / 2;
          const offset = (start + i) * 4;
          geometry[offset] = begin;
          geometry[offset + 1] = end;
          geometry[offset + 2] = width;
          geometry[offset + 3] = midpoint;
          for (const value of [begin, end, width, midpoint]) hash.feed(value);
        }
      }
    }
    hash.feed(totals[2]!);
    const batchSize = Math.floor(work[2]!.capacity / 2);
    for (let start = 0; start < totals[2]!; start += batchSize) {
      const count = Math.min(batchSize, totals[2]! - start);
      required(
        selection.extractCoordinates({
          query: { start: 0, count: 0, coordinates: q },
          subject: { start: 0, count: 0, coordinates: s },
          pairs: { start, count, endpoints: p },
        }),
      );
      for (let i = 0; i < count; i++) {
        const qi = p[i * 2]!;
        const si = p[i * 2 + 1]!;
        const qm = query[qi * 4 + 3]!;
        const sm = subject[si * 4 + 3]!;
        pairEndpoints[(start + i) * 2] = qi;
        pairEndpoints[(start + i) * 2 + 1] = si;
        pairGeometry[(start + i) * 3] = qm;
        pairGeometry[(start + i) * 3 + 1] = sm;
        pairGeometry[(start + i) * 3 + 2] = sm - qm;
        for (const value of [qi, si, qm, sm, sm - qm]) hash.feed(value);
      }
    }
    return Object.freeze({
      query,
      subject,
      pairEndpoints,
      pairGeometry,
      outputBytes: writes.reduce((bytes, count, i) => bytes + count * (i === 2 ? 4 : 8), 0),
      checksum: hash.value,
    });
  });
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
