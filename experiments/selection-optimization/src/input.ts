import { fixtureSchema } from "./contract.js";
import type { FeatureRef, Fixture, SequenceRef } from "./contract.js";
import { checkShape, detach, fail } from "./shape.js";
import type { SnapshotArrayBuilder } from "./shape.js";

export type Mode = "contained" | "overlap";
export interface Region {
  readonly sequence: SequenceRef;
  readonly start: number;
  readonly end: number;
}
export interface Request {
  readonly query: Region;
  readonly subject: Region;
  readonly queryMode?: Mode;
  readonly subjectMode?: Mode;
}
export interface Context {
  readonly snapshot: Fixture;
  readonly features: Map<string, Map<string, number>>;
  readonly sequences: Map<string, Map<string, { length: number | null }>>;
  readonly groups: readonly Map<string, number>[];
  readonly groupCount: number;
}
export function scoped<T>(map: Map<string, Map<string, T>>, a: string, b: string): T | undefined {
  return map.get(a)?.get(b);
}
function insert<T>(
  map: Map<string, Map<string, T>>,
  a: string,
  b: string,
  value: T,
  path: (string | number)[],
): void {
  let nested = map.get(a);
  if (!nested) {
    nested = new Map();
    map.set(a, nested);
  }
  if (nested.has(b)) fail("duplicate-id", path);
  nested.set(b, value);
}
function unique<T extends { readonly id: string }>(
  rows: readonly T[],
  name: string,
): Map<string, T> {
  const map = new Map<string, T>();
  rows.forEach((r, i) => {
    if (map.has(r.id)) fail("duplicate-id", [name, i, "id"]);
    map.set(r.id, r);
  });
  return map;
}
function interval(
  start: number,
  end: number,
  length: number | null,
  path: (string | number)[],
): void {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end)
    fail("invalid-interval", path);
  if (length !== null && end > length) fail("out-of-bounds", path);
}
/** Contract validation is shared intentionally: benchmark acceleration, not validator migration. */
export function validate(input: unknown, arrayBuilder: SnapshotArrayBuilder = "control"): Context {
  const owned = detach(input, arrayBuilder);
  if (
    owned &&
    typeof owned === "object" &&
    "schemaVersion" in owned &&
    owned.schemaVersion !== "0.1.0"
  )
    fail("unsupported-schema", ["schemaVersion"]);
  checkShape(owned, fixtureSchema);
  // This assertion follows the generated schema's exhaustive runtime check.
  const snapshot = owned as Fixture;
  if (snapshot.features.length > 1_000_000 || snapshot.anchorPairs.length > 2_000_000)
    fail("resource-limit", []);
  const assemblies = unique(snapshot.assemblies, "assemblies");
  const annotationSets = unique(snapshot.annotationSets, "annotationSets");
  const sequences = new Map<string, Map<string, { length: number | null }>>();
  snapshot.sequences.forEach((s, i) => {
    if (!assemblies.has(s.assemblyId)) fail("unresolved-reference", ["sequences", i]);
    insert(sequences, s.assemblyId, s.id, s, ["sequences", i, "id"]);
  });
  snapshot.annotationSets.forEach((a, i) => {
    if (!assemblies.has(a.assemblyId)) fail("unresolved-reference", ["annotationSets", i]);
  });
  const groups: Map<string, number>[] = [];
  let groupCount = 0;
  for (const side of ["query", "subject"] as const) {
    const role = snapshot.comparison[side];
    if (!assemblies.has(role.assemblyId) || !annotationSets.has(role.annotationSetId))
      fail("unresolved-reference", ["comparison", side]);
    if (annotationSets.get(role.annotationSetId)!.assemblyId !== role.assemblyId)
      fail("role-mismatch", ["comparison", side]);
    const map = new Map<string, number>();
    for (const seq of role.sequenceIds) {
      if (!scoped(sequences, role.assemblyId, seq))
        fail("unresolved-reference", ["comparison", side, "sequenceIds"]);
      if (map.has(seq)) fail("duplicate-id", ["comparison", side, "sequenceIds"]);
      map.set(seq, groupCount++);
    }
    groups.push(map);
  }
  if (groupCount > 100_000) fail("resource-limit", ["comparison"]);
  const features = new Map<string, Map<string, number>>();
  snapshot.features.forEach((f, i) => {
    insert(features, f.annotationSetId, f.id, i, ["features", i, "id"]);
    const set = annotationSets.get(f.annotationSetId);
    const seq = scoped(sequences, f.sequence.assemblyId, f.sequence.sequenceId);
    if (!set || !seq) fail("unresolved-reference", ["features", i]);
    if (set.assemblyId !== f.sequence.assemblyId) fail("role-mismatch", ["features", i]);
    interval(f.start, f.end, seq.length, ["features", i]);
    for (const [r, side] of (["query", "subject"] as const).entries()) {
      if (
        f.annotationSetId === snapshot.comparison[side].annotationSetId &&
        !groups[r]!.has(f.sequence.sequenceId)
      )
        fail("role-mismatch", ["features", i]);
    }
  });
  unique(snapshot.anchorPairs, "anchorPairs");
  const endpoints = new Map<number, Set<number>>();
  snapshot.anchorPairs.forEach((p, i) => {
    const q = scoped(features, p.query.annotationSetId, p.query.featureId);
    const s = scoped(features, p.subject.annotationSetId, p.subject.featureId);
    if (q === undefined || s === undefined) fail("unresolved-reference", ["anchorPairs", i]);
    if (
      p.query.annotationSetId !== snapshot.comparison.query.annotationSetId ||
      p.subject.annotationSetId !== snapshot.comparison.subject.annotationSetId
    )
      fail("role-mismatch", ["anchorPairs", i]);
    let set = endpoints.get(q);
    if (!set) {
      set = new Set();
      endpoints.set(q, set);
    }
    if (set.has(s)) fail("duplicate-pair", ["anchorPairs", i]);
    set.add(s);
  });
  return { snapshot, features, sequences, groups, groupCount };
}

/** Numeric transport: five f64 columns per feature, then two per pair. */
export function columns(c: Context): Float64Array {
  const { snapshot: d } = c;
  const ranks = new Map([...new Set(d.features.map((f) => f.id))].sort().map((id, i) => [id, i]));
  const output = new Float64Array(d.features.length * 5 + d.anchorPairs.length * 2);
  d.features.forEach((f, i) => {
    const o = i * 5;
    output[o] = f.start;
    output[o + 1] = f.end;
    output[o + 2] =
      f.annotationSetId === d.comparison.query.annotationSetId
        ? c.groups[0]!.get(f.sequence.sequenceId)!
        : -1;
    output[o + 3] =
      f.annotationSetId === d.comparison.subject.annotationSetId
        ? c.groups[1]!.get(f.sequence.sequenceId)!
        : -1;
    output[o + 4] = ranks.get(f.id)!;
  });
  d.anchorPairs.forEach((p, i) => {
    output[d.features.length * 5 + i * 2] = scoped(
      c.features,
      p.query.annotationSetId,
      p.query.featureId,
    )!;
    output[d.features.length * 5 + i * 2 + 1] = scoped(
      c.features,
      p.subject.annotationSetId,
      p.subject.featureId,
    )!;
  });
  return output;
}

export function queryArgs(c: Context, input: Request): number[] {
  const request = detach(input) as Request;
  if (
    !request ||
    typeof request !== "object" ||
    Object.keys(request).some((k) => !["query", "subject", "queryMode", "subjectMode"].includes(k))
  )
    fail("invalid-shape", []);
  const args: number[] = [];
  for (const [r, side] of (["query", "subject"] as const).entries()) {
    const region = request[side];
    if (
      !region ||
      typeof region !== "object" ||
      Object.keys(region).sort().join() !== "end,sequence,start" ||
      !region.sequence ||
      typeof region.sequence !== "object" ||
      Object.keys(region.sequence).sort().join() !== "assemblyId,sequenceId"
    )
      fail("invalid-shape", [side]);
    const role = c.snapshot.comparison[side];
    const group = c.groups[r]!.get(region.sequence.sequenceId);
    if (region.sequence.assemblyId !== role.assemblyId || group === undefined)
      fail("role-mismatch", [side]);
    const seq = scoped(c.sequences, role.assemblyId, region.sequence.sequenceId)!;
    interval(region.start, region.end, seq.length, [side]);
    const key = side === "query" ? "queryMode" : "subjectMode";
    const mode = Object.hasOwn(request, key) ? request[key] : "contained";
    if (mode !== "contained" && mode !== "overlap") fail("invalid-shape", [side, "mode"]);
    args.push(group, region.start, region.end, mode === "overlap" ? 1 : 0);
  }
  return args;
}
export function lookup(c: Context, ref: FeatureRef): number {
  const owned = detach(ref);
  if (
    !owned ||
    typeof owned !== "object" ||
    Object.keys(owned).sort().join() !== "annotationSetId,featureId" ||
    !("annotationSetId" in owned) ||
    !("featureId" in owned) ||
    typeof owned.annotationSetId !== "string" ||
    typeof owned.featureId !== "string" ||
    !owned.annotationSetId ||
    !owned.featureId
  )
    fail("invalid-shape", []);
  const index = scoped(c.features, owned.annotationSetId, owned.featureId);
  if (index === undefined) fail("unresolved-reference", []);
  return index;
}
