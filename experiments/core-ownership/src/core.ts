import type {
  AnnotationFeature,
  DeepReadonly,
  FeatureRef,
  ReadonlyDataset,
  Region,
  Result,
  RegionRequestData,
  StoreOptionsData,
  DetailFactorData,
  PrepareOptionsData,
  DatasetSummary,
  RegionSelection,
  BlockSelection,
  Inspection,
  SelectionCounts,
} from "./types.js";
import { validateDataset, validateDatasetForPreparation } from "./validate.js";
import { deepFreeze, failure, success } from "./ownership.js";
import { fingerprint } from "./fingerprint.js";
import { tupleKey, type SemanticIndexes } from "./semantics.js";
import { structuralDiagnostics } from "./structure.js";
import { detachJson } from "./input.js";
import { numeric, adjacent, type Numeric, type Adjacency, type Backing } from "./numeric.js";
import { compactDataset } from "./compact.js";

export type Side = "query" | "subject";
export type Mode = "contained" | "overlap";
export type RegionRequest = RegionRequestData;
type Feature = DeepReadonly<AnnotationFeature>;
declare const preparedBrand: unique symbol;
export interface PreparedDataset {
  readonly [preparedBrand]: true;
  readonly datasetId: string;
  readonly revision: string;
  readonly fingerprint: string;
}
type IntervalIndex = { ordinals: Numeric; maxEnd: Numeric };
const ordinalVector = (length: number, backing: Backing): Numeric =>
  backing === "typed" ? new Uint32Array(length) : new Array<number>(length);
const groupedAdjacency = (
  rowCount: number,
  valueCount: number,
  rowForValue: (value: number) => number,
  backing: Backing,
): Adjacency => {
  const offsets = new Uint32Array(rowCount + 1);
  for (let value = 0; value < valueCount; value++) {
    const at = rowForValue(value) + 1;
    offsets[at] = offsets[at]! + 1;
  }
  for (let row = 0; row < rowCount; row++) offsets[row + 1] = offsets[row + 1]! + offsets[row]!;
  const ordinals = ordinalVector(valueCount, backing),
    cursor = offsets.slice(0, rowCount);
  for (let value = 0; value < valueCount; value++) {
    const row = rowForValue(value);
    ordinals[cursor[row]!] = value;
    cursor[row] = cursor[row]! + 1;
  }
  return {
    offsets: backing === "typed" ? offsets : Array.from(offsets),
    ordinals,
  };
};
const listAdjacency = (
  rowCount: number,
  lengthAt: (row: number) => number,
  valueAt: (row: number, index: number) => number,
  backing: Backing,
): Adjacency => {
  const offsets = new Uint32Array(rowCount + 1);
  for (let row = 0; row < rowCount; row++) offsets[row + 1] = offsets[row]! + lengthAt(row);
  const ordinals = ordinalVector(offsets[rowCount]!, backing);
  for (let row = 0; row < rowCount; row++)
    for (let index = 0, at = offsets[row]!; index < lengthAt(row); index++, at++)
      ordinals[at] = valueAt(row, index);
  return {
    offsets: backing === "typed" ? offsets : Array.from(offsets),
    ordinals,
  };
};
export type StoreOptions = StoreOptionsData;
export type DetailFactor = DetailFactorData;
export type PrepareOptions = PrepareOptionsData;
type StoredDataset = {
  data: ReadonlyDataset;
  snapshot: () => ReadonlyDataset;
  materializeRows?: (name: string, ordinals: Numeric) => readonly unknown[];
  materializeSelection?: (
    query: Numeric,
    subject: Numeric,
    pairs: Numeric,
    observations: Numeric,
  ) => Pick<RegionSelection, "queryFeatures" | "subjectFeatures" | "pairs" | "observations">;
  inventory: unknown;
  bounds?: State["bounds"];
};
type State = {
  data: ReadonlyDataset;
  compact: StoredDataset | null;
  construction: "descriptor" | "dense";
  features: Map<string, number>;
  blocks: Map<string, number>;
  sequences: Map<string, number>;
  summary: DatasetSummary;
  pairQuery: Numeric;
  pairSubject: Numeric;
  adjacency: Adjacency;
  pairObservations: Adjacency;
  blockMembers: Adjacency;
  membershipPairs: Numeric;
  membershipObservations: Adjacency;
  observationPairs: Numeric;
  stores: Required<StoreOptions>;
  bounds: {
    featureStart: Numeric;
    featureEnd: Numeric;
    queryStart: Numeric;
    queryEnd: Numeric;
    subjectStart: Numeric;
    subjectEnd: Numeric;
  };
  detail: {
    factor: DetailFactor;
    starts: Numeric | null;
    ends: Numeric | null;
    keys: [string, string][] | null;
    reused: boolean;
  };
  intervals: Record<Side, Map<string, IntervalIndex>>;
  featureRank: Record<Side, Uint32Array>;
};
const states = new WeakMap<PreparedDataset, State>();
const preparedKnown = new WeakSet<PreparedDataset>();
declare const selectionBrand: unique symbol;
export interface CompactSelection {
  readonly [selectionBrand]: true;
  readonly datasetId: string;
  readonly revision: string;
}
type Selection = {
  state: State;
  request: RegionRequest & { queryMode: Mode; subjectMode: Mode };
  query: Numeric;
  subject: Numeric;
  pairs: Numeric;
  observations: Numeric;
};
const selections = new WeakMap<CompactSelection, Selection>();
const blockSelections = new WeakMap<
  CompactSelection,
  { state: State; ordinal: number; memberships: Numeric; pairs: Numeric; observations: Numeric }
>();
const selectionKnown = new WeakSet<CompactSelection>();
function lookupState(handle: PreparedDataset): State | undefined {
  return states.get(handle);
}
export function internalState(handle: PreparedDataset): State | undefined {
  return lookupState(handle);
}

export function prepareDataset(
  input: unknown,
  options: PrepareOptions = {},
): Result<PreparedDataset> {
  return prepare(input, options);
}

// Private qualification seam for a snapshot validated in the same operation.
// Public callers still enter through prepareDataset and receive full detachment.
export function prepareValidatedDataset(
  data: ReadonlyDataset,
  options: PrepareOptions = {},
): Result<PreparedDataset> {
  const checkedOptions = validatePrepareOptions(options);
  if (!checkedOptions.ok) return checkedOptions;
  return prepareValidated(data, checkedOptions.value);
}

// Experimental adapter seam, deliberately absent from the host-neutral public exports.
// Store construction is charged to P; only the store view and indexes survive it.
export function prepareStoredDataset(
  input: unknown,
  createStore: (data: ReadonlyDataset) => StoredDataset,
  options: PrepareOptions = {},
): Result<PreparedDataset> {
  return prepare(input, options, createStore);
}

// Private persisted-adapter seam. The caller must supply a snapshot returned by
// validateDataset in the same operation. This avoids detaching and validating a
// second time after a trusted writer has reopened its own immutable files.
export function prepareValidatedStoredDataset(
  data: ReadonlyDataset,
  createStore: (data: ReadonlyDataset) => StoredDataset,
  options: PrepareOptions = {},
  semanticIndexes?: SemanticIndexes,
  canonicalFingerprint?: string,
): Result<PreparedDataset> {
  const checkedOptions = validatePrepareOptions(options);
  if (!checkedOptions.ok) return checkedOptions;
  return prepareValidated(
    data,
    checkedOptions.value,
    createStore,
    semanticIndexes,
    canonicalFingerprint,
  );
}

export function validatePrepareOptions(options: PrepareOptions): Result<PrepareOptions> {
  const optionCopy = detachJson(options);
  if (optionCopy.diagnostics.length)
    return deepFreeze({ ok: false, diagnostics: optionCopy.diagnostics });
  if (!optionCopy.value || typeof optionCopy.value !== "object" || Array.isArray(optionCopy.value))
    return failure("invalid-shape", "Expected preparation options.");
  const opts = optionCopy.value as PrepareOptions;
  const optionErrors = structuralDiagnostics(opts, "PrepareOptionsData");
  if (optionErrors.length) return deepFreeze({ ok: false, diagnostics: optionErrors });
  if (opts.ownership === "compact" && opts.detail)
    return failure(
      "invalid-options",
      "Nine-cell attribution retains rows; compact ownership is a separate comparison.",
    );
  return success(opts);
}

function prepare(
  input: unknown,
  options: PrepareOptions,
  createStore?: (data: ReadonlyDataset) => StoredDataset,
): Result<PreparedDataset> {
  const checkedOptions = validatePrepareOptions(options);
  if (!checkedOptions.ok) return checkedOptions;
  const opts = checkedOptions.value;
  const construction = opts.construction ?? "descriptor";
  const validated = validateDatasetForPreparation(input, construction);
  if (!validated.ok) return validated;
  return prepareValidated(validated.data, opts, createStore, validated.indexes);
}

function prepareValidated(
  data: ReadonlyDataset,
  opts: PrepareOptions,
  createStore?: (data: ReadonlyDataset) => StoredDataset,
  semanticIndexes?: SemanticIndexes,
  canonicalFingerprint?: string,
): Result<PreparedDataset> {
  const stores = {
    coordinates: "ordinary",
    indexes: "ordinary",
    adjacency: "ordinary",
    selections: "ordinary",
    ...opts.stores,
  } as Record<keyof StoreOptions, Backing>;
  const construction = opts.construction ?? "descriptor";
  // Construction already owns the fully validated canonical snapshot. Build
  // indexes/fingerprint from it once; decoding the stored view repeatedly during
  // sorting/adjacency construction creates avoidable transient rows. Only the
  // store view survives publication below; bounds still come from the store.
  const stored = createStore?.(data) ?? null;
  const bounds = stored?.bounds ?? {
    featureStart: numeric(
      data.features.map((f) => f.start),
      stores.coordinates,
    ),
    featureEnd: numeric(
      data.features.map((f) => f.end),
      stores.coordinates,
    ),
    queryStart: numeric(
      data.blocks.map((b) => b.query.start),
      stores.coordinates,
    ),
    queryEnd: numeric(
      data.blocks.map((b) => b.query.end),
      stores.coordinates,
    ),
    subjectStart: numeric(
      data.blocks.map((b) => b.subject.start),
      stores.coordinates,
    ),
    subjectEnd: numeric(
      data.blocks.map((b) => b.subject.end),
      stores.coordinates,
    ),
  };
  const factor = opts.detail ?? { coordinates: "rows", keys: "serialized" };
  const reused = factor.coordinates === stores.coordinates;
  const detail: State["detail"] = {
    factor,
    starts:
      factor.coordinates === "rows"
        ? null
        : reused
          ? bounds.featureStart
          : numeric(
              data.features.map((f) => f.start),
              factor.coordinates,
            ),
    ends:
      factor.coordinates === "rows"
        ? null
        : reused
          ? bounds.featureEnd
          : numeric(
              data.features.map((f) => f.end),
              factor.coordinates,
            ),
    keys:
      factor.keys === "cached"
        ? data.anchorPairs.map((p) => [
            tupleKey(p.query.annotationSetId, p.query.featureId),
            tupleKey(p.subject.annotationSetId, p.subject.featureId),
          ])
        : null,
    reused,
  };
  const features =
      semanticIndexes?.features ??
      new Map(data.features.map((r, i) => [tupleKey(r.annotationSetId, r.id), i])),
    blocks = semanticIndexes?.blocks ?? new Map(data.blocks.map((r, i) => [r.id, i])),
    pairs = semanticIndexes?.pairs ?? new Map(data.anchorPairs.map((r, i) => [r.id, i])),
    observations =
      semanticIndexes?.observations ?? new Map(data.observations.map((r, i) => [r.id, i])),
    sequences =
      semanticIndexes?.sequences ??
      new Map(data.sequences.map((r, i) => [tupleKey(r.assemblyId, r.id), i]));
  const membershipPairs = ordinalVector(data.memberships.length, stores.adjacency);
  data.memberships.forEach((membership, ordinal) => {
    membershipPairs[ordinal] = pairs.get(membership.pairId)!;
  });
  const membershipObservations = listAdjacency(
    data.memberships.length,
    (row) => data.memberships[row]!.observationIds.length,
    (row, index) => observations.get(data.memberships[row]!.observationIds[index]!)!,
    stores.adjacency,
  );
  observations.clear();
  const observationPairs = ordinalVector(data.observations.length, stores.adjacency);
  data.observations.forEach((observation, ordinal) => {
    observationPairs[ordinal] = pairs.get(observation.pairId)!;
  });
  const pairQueryOrdinals: Numeric = ordinalVector(data.anchorPairs.length, stores.adjacency),
    pairSubjectOrdinals: Numeric = ordinalVector(data.anchorPairs.length, stores.adjacency);
  data.anchorPairs.forEach((row, ordinal) => {
    const query = features.get(tupleKey(row.query.annotationSetId, row.query.featureId))!,
      subject = features.get(tupleKey(row.subject.annotationSetId, row.subject.featureId))!;
    pairQueryOrdinals[ordinal] = query;
    pairSubjectOrdinals[ordinal] = subject;
  });
  const pairAdjacency = groupedAdjacency(
      data.features.length,
      data.anchorPairs.length,
      (ordinal) => pairQueryOrdinals[ordinal]!,
      stores.adjacency,
    ),
    pairObservations = groupedAdjacency(
      data.anchorPairs.length,
      data.observations.length,
      (ordinal) => observationPairs[ordinal]!,
      stores.adjacency,
    ),
    blockMembers = groupedAdjacency(
      data.blocks.length,
      data.memberships.length,
      (ordinal) => blocks.get(data.memberships[ordinal]!.blockId)!,
      stores.adjacency,
    );
  pairs.clear();
  const intervals: State["intervals"] = { query: new Map(), subject: new Map() };
  const featureRank: State["featureRank"] = {
    query: new Uint32Array(data.features.length),
    subject: new Uint32Array(data.features.length),
  };
  for (const side of ["query", "subject"] as const) {
    const role = data.comparison[side];
    for (const id of role.sequenceIds) intervals[side].set(id, { ordinals: [], maxEnd: [] });
    data.features.forEach((f, i) => {
      if (f.annotationSetId === role.annotationSetId)
        (intervals[side].get(f.sequence.sequenceId)!.ordinals as number[]).push(i);
    });
    let rank = 0;
    for (const ix of intervals[side].values()) {
      ix.ordinals.sort((a, b) => {
        const x = data.features[a]!,
          y = data.features[b]!;
        return (
          bounds.featureStart[a]! - bounds.featureStart[b]! ||
          bounds.featureEnd[a]! - bounds.featureEnd[b]! ||
          (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)
        );
      });
      let max = 0;
      ix.ordinals.forEach((i) => {
        max = Math.max(max, bounds.featureEnd[i]!);
        (ix.maxEnd as number[]).push(max);
        featureRank[side][i] = rank++;
      });
      ix.ordinals = numeric(ix.ordinals as number[], stores.indexes, true);
      ix.maxEnd = numeric(ix.maxEnd as number[], stores.indexes);
    }
  }
  const handle = Object.freeze({
    datasetId: data.datasetId,
    revision: data.revision,
    fingerprint: canonicalFingerprint ?? fingerprint(data),
  }) as PreparedDataset;
  const compact =
    stored ?? (opts.ownership === "compact" ? compactDataset(data, stores.coordinates) : null);
  const summary = deepFreeze(buildSummary({ data, sequences, intervals, bounds }));
  states.set(handle, {
    data: compact?.data ?? data,
    compact,
    construction,
    features,
    blocks,
    sequences,
    summary,
    membershipPairs,
    membershipObservations,
    observationPairs,
    stores,
    bounds,
    detail,
    pairQuery: pairQueryOrdinals,
    pairSubject: pairSubjectOrdinals,
    adjacency: pairAdjacency,
    pairObservations,
    blockMembers,
    intervals,
    featureRank,
  });
  preparedKnown.add(handle);
  return success(handle);
}

const invalidPrepared = () => failure("invalid-prepared", "Handle is not a live prepared dataset.");
export function exportSnapshot(handle: PreparedDataset): Result<ReadonlyDataset> {
  const s = lookupState(handle);
  return s ? success(s.compact ? s.compact.snapshot() : s.data) : invalidPrepared();
}
export function lookupFeature(handle: PreparedDataset, ref: FeatureRef): Result<Feature> {
  const s = lookupState(handle);
  if (!s) return invalidPrepared();
  const detached = detachJson(ref);
  if (detached.diagnostics.length)
    return deepFreeze({ ok: false, diagnostics: detached.diagnostics });
  const errors = structuralDiagnostics(detached.value, "FeatureRef");
  if (errors.length) return deepFreeze({ ok: false, diagnostics: errors });
  const value = detached.value as FeatureRef;
  const ordinal = s.features.get(tupleKey(value.annotationSetId, value.featureId));
  return ordinal === undefined
    ? failure("unresolved-reference", "Feature does not exist.")
    : success(s.data.features[ordinal]!);
}
export function summarizeDataset(handle: PreparedDataset): Result<DatasetSummary> {
  const s = lookupState(handle);
  if (!s) return invalidPrepared();
  return success(s.summary);
}
function buildSummary(
  s: Pick<State, "data" | "sequences" | "intervals" | "bounds">,
): DatasetSummary {
  const d = s.data;
  const role = (side: Side) => {
    const comparison = d.comparison[side];
    return comparison.sequenceIds.map((sequenceId) => {
      const sequence = d.sequences[s.sequences.get(tupleKey(comparison.assemblyId, sequenceId))!]!;
      const ordinals = s.intervals[side].get(sequenceId)!.ordinals;
      let observedStart = Infinity,
        observedEnd = -Infinity;
      for (const i of ordinals) {
        observedStart = Math.min(observedStart, s.bounds.featureStart[i]!);
        observedEnd = Math.max(observedEnd, s.bounds.featureEnd[i]!);
      }
      return {
        sequence: { assemblyId: sequence.assemblyId, sequenceId },
        length: sequence.length,
        observedStart,
        observedEnd,
        dataStart: observedStart,
        dataEnd: observedEnd,
        featureCount: ordinals.length,
      };
    });
  };
  const rows = { query: role("query"), subject: role("subject") };
  const bySequence = {
    query: new Map(rows.query.map((r) => [r.sequence.sequenceId, r])),
    subject: new Map(rows.subject.map((r) => [r.sequence.sequenceId, r])),
  };
  const orientationCounts = { forward: 0, reverse: 0, unknown: 0 };
  const coverageCounts = { complete: 0, partial: 0, unavailable: 0 };
  d.blocks.forEach((block, i) => {
    orientationCounts[block.orientation]++;
    coverageCounts[block.membershipCoverage]++;
    for (const side of ["query", "subject"] as const) {
      const row = bySequence[side].get(block[side].sequence.sequenceId)!;
      row.dataStart = Math.min(row.dataStart, s.bounds[`${side}Start`][i]!);
      row.dataEnd = Math.max(row.dataEnd, s.bounds[`${side}End`][i]!);
    }
  });
  const finish = (side: Side) =>
    rows[side].map((row) => {
      const observedExtent =
        row.observedStart === Infinity ? null : { start: row.observedStart, end: row.observedEnd };
      const dataExtent =
        row.dataStart === Infinity ? null : { start: row.dataStart, end: row.dataEnd };
      return {
        sequence: row.sequence,
        length: row.length,
        observedExtent,
        dataExtent,
        featureCount: row.featureCount,
        displayDomain: row.length === null ? dataExtent : { start: 0, end: row.length },
        extentBasis:
          row.length !== null
            ? ("full-length" as const)
            : dataExtent
              ? ("data-extent" as const)
              : ("unavailable" as const),
      };
    });
  return {
    datasetId: d.datasetId,
    revision: d.revision,
    counts: {
      features: d.features.length,
      pairs: d.anchorPairs.length,
      observations: d.observations.length,
      blocks: d.blocks.length,
      memberships: d.memberships.length,
    },
    orientationCounts,
    coverageCounts,
    query: finish("query"),
    subject: finish("subject"),
  };
}
export function validateRequest(
  s: Pick<State, "data" | "sequences">,
  input: RegionRequest,
): Result<RegionRequest & { queryMode: Mode; subjectMode: Mode }> {
  const detached = detachJson(input);
  if (detached.diagnostics.length)
    return deepFreeze({ ok: false, diagnostics: detached.diagnostics });
  if (!detached.value || typeof detached.value !== "object" || Array.isArray(detached.value))
    return failure("invalid-shape", "Expected region request.");
  const request = detached.value as RegionRequest;
  const shapeErrors = structuralDiagnostics(request, "RegionRequestData");
  if (shapeErrors.length) return deepFreeze({ ok: false, diagnostics: shapeErrors });
  for (const side of ["query", "subject"] as const) {
    const r = request[side];
    if (r.start >= r.end)
      return failure("invalid-interval", "Region requires positive length.", [side, "end"]);
    const role = s.data.comparison[side];
    if (
      role.assemblyId !== r.sequence.assemblyId ||
      !role.sequenceIds.includes(r.sequence.sequenceId)
    )
      return failure("role-mismatch", "Region sequence is absent from the role.", [
        side,
        "sequence",
      ]);
    const sequence =
      s.data.sequences[s.sequences.get(tupleKey(r.sequence.assemblyId, r.sequence.sequenceId))!]!;
    if (sequence.length !== null && r.end > sequence.length)
      return failure("out-of-bounds", "Region exceeds known length.", [side, "end"]);
  }
  return success({
    ...request,
    queryMode: request.queryMode ?? "contained",
    subjectMode: request.subjectMode ?? "contained",
  });
}
function query(s: State, side: Side, r: Region, mode: Mode): number[] {
  const ix = s.intervals[side].get(r.sequence.sequenceId)!;
  let low = 0,
    high = ix.ordinals.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (s.bounds.featureStart[ix.ordinals[mid]!]! < r.end) low = mid + 1;
    else high = mid;
  }
  const hits: number[] = [];
  for (let i = low - 1; i >= 0; i--) {
    if (ix.maxEnd[i]! <= r.start) break;
    const ordinal = ix.ordinals[i]!,
      start = s.bounds.featureStart[ordinal]!,
      end = s.bounds.featureEnd[ordinal]!;
    if (mode === "contained" ? r.start <= start && end <= r.end : start < r.end && r.start < end)
      hits.push(ordinal);
  }
  return hits.reverse();
}
export function selectRegionHandle(
  handle: PreparedDataset,
  request: RegionRequest,
): Result<CompactSelection> {
  const s = lookupState(handle);
  if (!s) return invalidPrepared();
  const checked = validateRequest(s, request);
  if (!checked.ok) return checked;
  const r = checked.value,
    q = query(s, "query", r.query, r.queryMode),
    sub = query(s, "subject", r.subject, r.subjectMode);
  const subSet = new Set(sub),
    pairOrdinals: number[] = [];
  for (const i of q)
    for (const p of adjacent(s.adjacency, i))
      if (subSet.has(s.pairSubject[p]!)) pairOrdinals.push(p);
  pairOrdinals.sort((a, b) => a - b);
  const obs = pairOrdinals.flatMap((i) => adjacent(s.pairObservations, i)).sort((a, b) => a - b);
  const selected = Object.freeze({
    datasetId: handle.datasetId,
    revision: handle.revision,
  }) as CompactSelection;
  selections.set(selected, {
    state: s,
    request: r,
    query: numeric(q, s.stores.selections!, true),
    subject: numeric(sub, s.stores.selections!, true),
    pairs: numeric(pairOrdinals, s.stores.selections!, true),
    observations: numeric(obs, s.stores.selections!, true),
  });
  selectionKnown.add(selected);
  return success(selected);
}
const invalidSelection = () => failure("invalid-selection", "Selection is unknown or disposed.");
export function selectionCounts(handle: CompactSelection): Result<SelectionCounts> {
  const s = selections.get(handle);
  if (!s) return invalidSelection();
  return success({
    queryFeatures: s.query.length,
    subjectFeatures: s.subject.length,
    pairs: s.pairs.length,
    observations: s.observations.length,
  });
}
function materialize(
  s: Selection,
  query = s.query,
  subject = s.subject,
  pairs = s.pairs,
  observations = s.observations,
) {
  const d = s.state.data;
  const storedRows = s.state.compact?.materializeRows,
    storedSelection = s.state.compact?.materializeSelection;
  const collection = <T>(name: string, ordinals: Numeric): T[] =>
    storedRows
      ? (storedRows(name, ordinals) as T[])
      : Array.from(ordinals, (i) => (d[name as keyof ReadonlyDataset] as readonly T[])[i]!);
  const materialized = storedSelection?.(query, subject, pairs, observations);
  return {
    datasetId: d.datasetId,
    revision: d.revision,
    queryMode: s.request.queryMode,
    subjectMode: s.request.subjectMode,
    queryFeatures:
      materialized?.queryFeatures ??
      collection<ReadonlyDataset["features"][number]>("features", query),
    subjectFeatures:
      materialized?.subjectFeatures ??
      collection<ReadonlyDataset["features"][number]>("features", subject),
    pairs:
      materialized?.pairs ??
      collection<ReadonlyDataset["anchorPairs"][number]>("anchorPairs", pairs),
    observations:
      materialized?.observations ??
      collection<ReadonlyDataset["observations"][number]>("observations", observations),
  };
}
export function materializeSelection(handle: CompactSelection): Result<RegionSelection> {
  const s = selections.get(handle);
  return s ? success(materialize(s)) : invalidSelection();
}
export function inspectSelection(handle: CompactSelection): Result<Inspection> {
  const s = selections.get(handle);
  if (!s) return invalidSelection();
  const pairs = s.pairs.slice(0, 25),
    wanted = new Set(pairs);
  const observations: number[] = [];
  for (const i of s.observations) {
    if (wanted.has(s.state.observationPairs[i]!)) observations.push(i);
    if (observations.length === 50) break;
  }
  const truncation = {
    queryFeatures: s.query.length > 25,
    subjectFeatures: s.subject.length > 25,
    pairs: s.pairs.length > 25,
    observations: observations.length < s.observations.length,
  };
  return success({
    ...materialize(s, s.query.slice(0, 25), s.subject.slice(0, 25), pairs, observations),
    totals: {
      queryFeatures: s.query.length,
      subjectFeatures: s.subject.length,
      pairs: s.pairs.length,
      observations: s.observations.length,
    },
    truncated: Object.values(truncation).some(Boolean),
    truncation,
  });
}
export function disposePrepared(handle: PreparedDataset): Result<null> {
  if (!preparedKnown.has(handle)) return invalidPrepared();
  states.delete(handle);
  return success(null);
}
export function disposeSelection(handle: CompactSelection): Result<null> {
  if (!selectionKnown.has(handle)) return invalidSelection();
  selections.delete(handle);
  blockSelections.delete(handle);
  return success(null);
}
export function selectRegions(handle: PreparedDataset, request: RegionRequest) {
  const selected = selectRegionHandle(handle, request);
  if (!selected.ok) return selected;
  const result = materializeSelection(selected.value);
  disposeSelection(selected.value);
  return result;
}
export function countRegions(handle: PreparedDataset, request: RegionRequest) {
  const s = lookupState(handle);
  if (!s) return invalidPrepared();
  const checked = validateRequest(s, request);
  if (!checked.ok) return checked;
  const r = checked.value,
    q = query(s, "query", r.query, r.queryMode),
    sub = query(s, "subject", r.subject, r.subjectMode);
  const subjects = new Set(sub);
  let pairs = 0,
    observations = 0;
  for (const feature of q)
    for (let i = s.adjacency.offsets[feature]!; i < s.adjacency.offsets[feature + 1]!; i++) {
      const pair = s.adjacency.ordinals[i]!;
      if (!subjects.has(s.pairSubject[pair]!)) continue;
      pairs++;
      observations += s.pairObservations.offsets[pair + 1]! - s.pairObservations.offsets[pair]!;
    }
  return success({ queryFeatures: q.length, subjectFeatures: sub.length, pairs, observations });
}
export function buildRegionDetailTable(
  handle: PreparedDataset,
  request: RegionRequest,
  probe = false,
) {
  const selected = selectRegionHandle(handle, request);
  if (!selected.ok) return selected;
  const selection = selections.get(selected.value)!,
    s = selection.state,
    d = s.data,
    factor = s.detail.factor;
  const counters = {
    coordinateReads: { rows: 0, ordinary: 0, typed: 0 },
    keyReads: { serialized: 0, cached: 0, ordinal: 0 },
    serializations: 0,
    canonicalRowsRetained: !s.compact,
    columnsReused: s.detail.reused,
  };
  const feature = (i: number) => {
    if (probe) counters.coordinateReads[factor.coordinates] += 2;
    const f = d.features[i]!;
    return {
      annotationSetId: f.annotationSetId,
      id: f.id,
      sequence: f.sequence,
      start: factor.coordinates === "rows" ? f.start : s.detail.starts![i]!,
      end: factor.coordinates === "rows" ? f.end : s.detail.ends![i]!,
      kind: f.kind,
      strand: f.strand,
    };
  };
  const endpoint = (i: number, side: Side) => {
    if (probe) counters.keyReads[factor.keys]++;
    if (factor.keys === "ordinal") return (side === "query" ? s.pairQuery : s.pairSubject)[i]!;
    let key: string;
    if (factor.keys === "cached") key = s.detail.keys![i]![side === "query" ? 0 : 1];
    else {
      const ref = d.anchorPairs[i]![side];
      key = tupleKey(ref.annotationSetId, ref.featureId);
      if (probe) counters.serializations++;
    }
    return s.features.get(key)!;
  };
  const table = {
    datasetId: handle.datasetId,
    revision: handle.revision,
    queryFeatures: Array.from(selection.query, feature),
    subjectFeatures: Array.from(selection.subject, feature),
    pairs: Array.from(selection.pairs, (i) => ({
      id: d.anchorPairs[i]!.id,
      query: feature(endpoint(i, "query")),
      subject: feature(endpoint(i, "subject")),
      observationIds: adjacent(s.pairObservations, i).map((o) => d.observations[o]!.id),
    })),
    observations: Array.from(selection.observations, (i) => d.observations[i]!),
  };
  disposeSelection(selected.value);
  return success({ table, probe: probe ? counters : null });
}
export function selectBlockHandle(
  handle: PreparedDataset,
  blockId: string,
): Result<CompactSelection> {
  const s = lookupState(handle);
  if (!s) return invalidPrepared();
  const ordinal = s.blocks.get(blockId);
  if (ordinal === undefined)
    return failure("unresolved-reference", "Block does not exist.", ["blockId"]);
  const memberships = adjacent(s.blockMembers, ordinal);
  const pairOrdinals = memberships.map((i) => s.membershipPairs[i]!).sort((a, b) => a - b);
  const obs = [...new Set(memberships.flatMap((i) => adjacent(s.membershipObservations, i)))].sort(
    (a, b) => a - b,
  );
  const selected = Object.freeze({
    datasetId: handle.datasetId,
    revision: handle.revision,
  }) as CompactSelection;
  blockSelections.set(selected, {
    state: s,
    ordinal,
    memberships: numeric(memberships, s.stores.selections!, true),
    pairs: numeric(pairOrdinals, s.stores.selections!, true),
    observations: numeric(obs, s.stores.selections!, true),
  });
  selectionKnown.add(selected);
  return success(selected);
}
export function materializeBlockSelection(handle: CompactSelection): Result<BlockSelection> {
  const selection = blockSelections.get(handle);
  if (!selection) return invalidSelection();
  const s = selection.state,
    ordinal = selection.ordinal,
    block = s.data.blocks[ordinal]!;
  const membershipOrdinals = Array.from(selection.memberships),
    memberships = membershipOrdinals.map((i) => s.data.memberships[i]!),
    pairOrdinals = Array.from(selection.pairs),
    obs = Array.from(selection.observations);
  const endpoints = (side: Side, index: 0 | 1) =>
    [...new Set(pairOrdinals.map((i) => (index === 0 ? s.pairQuery : s.pairSubject)[i]!))]
      .sort((a, b) => s.featureRank[side][a]! - s.featureRank[side][b]!)
      .map((i) => s.data.features[i]!);
  const relation = (f: Feature, r: DeepReadonly<Region>) =>
    r.start <= f.start && f.end <= r.end
      ? "contained"
      : f.start < r.end && r.start < f.end
        ? "overlapping"
        : "outside";
  return success({
    datasetId: handle.datasetId,
    revision: handle.revision,
    block,
    membershipCoverage: block.membershipCoverage,
    memberships,
    pairs: pairOrdinals.map((i) => s.data.anchorPairs[i]!),
    observations: obs.map((i) => s.data.observations[i]!),
    queryFeatures: endpoints("query", 0),
    subjectFeatures: endpoints("subject", 1),
    relations: memberships.map((m, index) => {
      const p = s.membershipPairs[membershipOrdinals[index]!]!;
      return {
        pairId: m.pairId,
        query: relation(
          {
            ...s.data.features[s.pairQuery[p]!]!,
            start: s.bounds.featureStart[s.pairQuery[p]!]!,
            end: s.bounds.featureEnd[s.pairQuery[p]!]!,
          },
          {
            ...block.query,
            start: s.bounds.queryStart[ordinal]!,
            end: s.bounds.queryEnd[ordinal]!,
          },
        ),
        subject: relation(
          {
            ...s.data.features[s.pairSubject[p]!]!,
            start: s.bounds.featureStart[s.pairSubject[p]!]!,
            end: s.bounds.featureEnd[s.pairSubject[p]!]!,
          },
          {
            ...block.subject,
            start: s.bounds.subjectStart[ordinal]!,
            end: s.bounds.subjectEnd[ordinal]!,
          },
        ),
      };
    }),
  });
}
export function selectBlock(handle: PreparedDataset, blockId: string): Result<BlockSelection> {
  const selected = selectBlockHandle(handle, blockId);
  if (!selected.ok) return selected;
  const result = materializeBlockSelection(selected.value);
  disposeSelection(selected.value);
  return result;
}

export function allocationInventory(handle: PreparedDataset) {
  const s = lookupState(handle);
  if (!s) return invalidPrepared();
  const lengths = (values: Numeric[]) => values.reduce((n, v) => n + v.length, 0);
  return success({
    canonicalOwner: s.compact
      ? s.compact.bounds
        ? "apache-arrow"
        : "compact-token-store"
      : "rows",
    canonicalRowMirror: false,
    construction: s.construction,
    compact: s.compact?.inventory ?? null,
    demand: {
      counts: {
        featureOrdinalArrays: true,
        subjectSet: true,
        selectedPairOrObservationArrays: false,
        selectionHandle: false,
      },
      inspection: { featuresPerRole: 25, pairs: 25, observations: 50, fullOrdinalsRetained: true },
    },
    detail: {
      factor: s.detail.factor,
      columnsReused: s.detail.reused,
      addedCoordinateElements: s.detail.starts && !s.detail.reused ? s.detail.starts.length * 2 : 0,
      cachedEndpointKeys: s.detail.keys?.length ? s.detail.keys.length * 2 : 0,
    },
    stores: {
      coordinates: {
        backing: s.compact?.bounds ? "apache-arrow" : s.stores.coordinates,
        elementType: "Float64",
        length: lengths(Object.values(s.bounds)),
        owner: "prepared",
        consumers: ["P", "S", "Q", "I", "B", "R", "L"],
      },
      indexes: {
        backing: s.stores.indexes,
        elementType: "Float64 + Uint32",
        length: lengths(
          [...s.intervals.query.values(), ...s.intervals.subject.values()].flatMap((i) => [
            i.ordinals,
            i.maxEnd,
          ]),
        ),
        owner: "prepared",
        consumers: ["P", "Q", "I", "R"],
      },
      adjacency: {
        backing: s.stores.adjacency,
        elementType: "Uint32",
        length: lengths([
          s.pairQuery,
          s.pairSubject,
          s.membershipPairs,
          s.observationPairs,
          ...[s.adjacency, s.pairObservations, s.blockMembers, s.membershipObservations].flatMap(
            (a) => [a.offsets, a.ordinals],
          ),
        ]),
        owner: "prepared",
        consumers: ["P", "Q", "I", "B", "R"],
        membershipCitationOrdinals: s.membershipObservations.ordinals.length,
      },
      selections: {
        backing: s.stores.selections,
        elementType: "Uint32",
        owner: "selection",
        consumers: ["I", "B", "R"],
        length: "per selection",
        retention: "pins complete prepared store and indexes until selection disposal",
      },
    },
  });
}
