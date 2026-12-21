// Derivative of reviewed T04 semantics.ts/references.ts at bdb61c7. MIT.
// Implements the eleven S1 invariant groups for an already checked snapshot.
import type {
  DeepReadonly,
  Diagnostic,
  FeatureRef,
  ReadonlyDataset,
  Region,
  SequenceRef,
} from "./types.js";
import { datasetDiagnostic } from "./results.js";
export const tupleKey = (...ids: string[]): string => JSON.stringify(ids);

function sequencePairKey(query: Readonly<SequenceRef>, subject: Readonly<SequenceRef>) {
  return tupleKey(query.assemblyId, query.sequenceId, subject.assemblyId, subject.sequenceId);
}

export const sides = ["query", "subject"] as const;

export type SemanticIndexes = {
  readonly features: ReadonlyMap<string, number>;
  readonly blocks: ReadonlyMap<string, number>;
  readonly pairs: ReadonlyMap<string, number>;
  readonly observations: ReadonlyMap<string, number>;
  readonly sequences: ReadonlyMap<string, number>;
  readonly sources: ReadonlyMap<string, number>;
  readonly scoreDefinitions: ReadonlyMap<string, number>;
};

export function validateSemantics(data: ReadonlyDataset): {
  diagnostics: Diagnostic[];
  indexes: SemanticIndexes;
} {
  const errors: Diagnostic[] = [];
  const error = (code: Diagnostic["code"], path: (string | number)[], message: string) => {
    errors.push(datasetDiagnostic(data, code, path, message));
  };
  function index<T>(collection: string, rows: readonly T[], key: (row: T) => string, field = "id") {
    const map = new Map<string, number>();
    rows.forEach((row, i) => {
      const id = key(row);
      if (map.has(id))
        error("duplicate-id", [collection, i, field], "Duplicate identifier in its namespace.");
      else map.set(id, i);
    });
    return map;
  }
  const assemblies = index("assemblies", data.assemblies, (r) => r.id);
  const sequences = index("sequences", data.sequences, (r) => tupleKey(r.assemblyId, r.id));
  const annotations = index("annotationSets", data.annotationSets, (r) => r.id);
  const features = index("features", data.features, (r) => tupleKey(r.annotationSetId, r.id));
  const pairs = index("anchorPairs", data.anchorPairs, (r) => r.id);
  const observations = index("observations", data.observations, (r) => r.id);
  const blocks = index("blocks", data.blocks, (r) => r.id);
  const sources = index("sources", data.sources, (r) => r.id);
  const groups = index("sourceGroups", data.sourceGroups, (r) => tupleKey(r.sourceId, r.id));
  index("sourceMappings", data.sourceMappings, (r) => r.id);
  const definitions = index("scoreDefinitions", data.scoreDefinitions, (r) => r.id);
  index("memberships", data.memberships, (r) => tupleKey(r.blockId, r.pairId), "pairId");
  function resolve<T>(
    rows: readonly T[],
    map: ReadonlyMap<string, number>,
    id: string,
    path: (string | number)[],
  ) {
    const ordinal = map.get(id);
    if (ordinal === undefined)
      error("unresolved-reference", path, "Reference does not resolve in its namespace.");
    return ordinal === undefined ? undefined : rows[ordinal];
  }
  function featureFor(ref: Readonly<FeatureRef>) {
    const ordinal = features.get(tupleKey(ref.annotationSetId, ref.featureId));
    return ordinal === undefined ? undefined : data.features[ordinal];
  }
  function unique(ids: readonly string[], path: (string | number)[]): ReadonlySet<string> {
    const seen = new Set<string>();
    ids.forEach((id, i) => {
      if (seen.has(id)) error("duplicate-id", [...path, i], "Reference array must be unique.");
      seen.add(id);
    });
    return seen;
  }
  function sourceRefs(ids: readonly string[], path: (string | number)[]) {
    unique(ids, path);
    ids.forEach((id, i) => resolve(data.sources, sources, id, [...path, i]));
  }
  function interval(r: DeepReadonly<Region>, path: (string | number)[]) {
    const sequence = resolve(
      data.sequences,
      sequences,
      tupleKey(r.sequence.assemblyId, r.sequence.sequenceId),
      [...path, "sequence"],
    );
    if (r.start >= r.end)
      error("invalid-interval", [...path, "end"], "Half-open spans require start < end.");
    if (sequence?.length !== null && sequence?.length !== undefined)
      for (const bound of ["start", "end"] as const)
        if (r[bound] > sequence.length)
          error("out-of-bounds", [...path, bound], "Coordinate exceeds known sequence length.");
  }
  data.sequences.forEach((r, i) =>
    resolve(data.assemblies, assemblies, r.assemblyId, ["sequences", i, "assemblyId"]),
  );
  data.annotationSets.forEach((r, i) =>
    resolve(data.assemblies, assemblies, r.assemblyId, ["annotationSets", i, "assemblyId"]),
  );
  function validateRole(side: (typeof sides)[number]) {
    const role = data.comparison[side],
      path = ["comparison", side];
    const sequenceIds = unique(role.sequenceIds, [...path, "sequenceIds"]);
    resolve(data.assemblies, assemblies, role.assemblyId, [...path, "assemblyId"]);
    const annotation = resolve(data.annotationSets, annotations, role.annotationSetId, [
      ...path,
      "annotationSetId",
    ]);
    if (annotation && annotation.assemblyId !== role.assemblyId)
      error(
        "role-mismatch",
        [...path, "annotationSetId"],
        "Role annotation belongs to another assembly.",
      );
    role.sequenceIds.forEach((id, i) =>
      resolve(data.sequences, sequences, tupleKey(role.assemblyId, id), [
        ...path,
        "sequenceIds",
        i,
      ]),
    );
    return sequenceIds;
  }
  const roleSequenceIds = { query: validateRole("query"), subject: validateRole("subject") };
  function isRoleSequence(side: (typeof sides)[number], sequence: Readonly<SequenceRef>) {
    return (
      sequence.assemblyId === data.comparison[side].assemblyId &&
      roleSequenceIds[side].has(sequence.sequenceId)
    );
  }
  data.features.forEach((r, i) => {
    const path = ["features", i];
    const annotation = resolve(data.annotationSets, annotations, r.annotationSetId, [
      ...path,
      "annotationSetId",
    ]);
    interval(r, path);
    if (annotation && annotation.assemblyId !== r.sequence.assemblyId)
      error(
        "role-mismatch",
        [...path, "sequence", "assemblyId"],
        "Feature assembly differs from annotation.",
      );
    for (const side of sides) {
      if (
        data.comparison[side].annotationSetId === r.annotationSetId &&
        !isRoleSequence(side, r.sequence)
      )
        error("role-mismatch", [...path, "sequence"], "Feature sequence is absent from its role.");
    }
  });
  data.blocks.forEach((r, i) => {
    sourceRefs(r.sourceIds, ["blocks", i, "sourceIds"]);
    r.metrics.forEach((m, j) => sourceRefs(m.sourceIds, ["blocks", i, "metrics", j, "sourceIds"]));
    for (const side of sides) {
      interval(r[side], ["blocks", i, side]);
      if (!isRoleSequence(side, r[side].sequence))
        error(
          "role-mismatch",
          ["blocks", i, side, "sequence"],
          "Block sequence is absent from its role.",
        );
    }
  });
  const endpoints = new Set<string>();
  data.anchorPairs.forEach((r, i) => {
    const key = tupleKey(
      r.query.annotationSetId,
      r.query.featureId,
      r.subject.annotationSetId,
      r.subject.featureId,
    );
    if (endpoints.has(key))
      error("duplicate-pair", ["anchorPairs", i], "Duplicate ordered qualified endpoints.");
    endpoints.add(key);
    for (const side of sides) {
      resolve(data.features, features, tupleKey(r[side].annotationSetId, r[side].featureId), [
        "anchorPairs",
        i,
        side,
      ]);
      if (r[side].annotationSetId !== data.comparison[side].annotationSetId)
        error(
          "role-mismatch",
          ["anchorPairs", i, side, "annotationSetId"],
          "Pair endpoint differs from role annotation.",
        );
    }
  });
  data.sourceGroups.forEach((r, i) =>
    resolve(data.sources, sources, r.sourceId, ["sourceGroups", i, "sourceId"]),
  );
  data.observations.forEach((r, i) => {
    resolve(data.anchorPairs, pairs, r.pairId, ["observations", i, "pairId"]);
    resolve(data.sources, sources, r.sourceId, ["observations", i, "sourceId"]);
    if (r.sourceGroup) {
      resolve(data.sourceGroups, groups, tupleKey(r.sourceGroup.sourceId, r.sourceGroup.groupId), [
        "observations",
        i,
        "sourceGroup",
      ]);
      if (r.sourceGroup.sourceId !== r.sourceId)
        error(
          "invalid-membership",
          ["observations", i, "sourceGroup", "sourceId"],
          "Group belongs to another source.",
        );
    }
    r.scores.forEach((score, j) => {
      const path = ["observations", i, "scores", j, "definitionId"];
      if (score.definitionId !== null)
        resolve(data.scoreDefinitions, definitions, score.definitionId, path);
      if (
        score.numericValue !== null &&
        (score.definitionId === null || !definitions.has(score.definitionId))
      )
        error("invalid-score", path, "Numeric interpretation requires a known definition.");
    });
  });
  sourceRefs(data.provenance.sourceIds, ["provenance", "sourceIds"]);
  data.provenance.transformations.forEach((r, i) =>
    sourceRefs(r.inputSourceIds, ["provenance", "transformations", i, "inputSourceIds"]),
  );
  // Index each group-to-block link before checking evidence. A true value
  // marks an explicit link that can support a split partition in any row order.
  const mapped = new Map<string, Map<string, boolean>>();
  for (const mapping of data.sourceMappings) {
    const key = tupleKey(mapping.sourceGroup.sourceId, mapping.sourceGroup.groupId);
    const targets = mapped.get(key) ?? new Map<string, boolean>();
    const explicit = mapping.basis.kind === "explicit";
    for (const id of mapping.blockIds) if (explicit || !targets.has(id)) targets.set(id, explicit);
    mapped.set(key, targets);
  }
  data.sourceMappings.forEach((r, i) => {
    const path = ["sourceMappings", i],
      key = tupleKey(r.sourceGroup.sourceId, r.sourceGroup.groupId);
    unique(r.blockIds, [...path, "blockIds"]);
    unique(r.basis.observationIds, [...path, "basis", "observationIds"]);
    resolve(data.sourceGroups, groups, key, [...path, "sourceGroup"]);
    const targets = r.blockIds.map((id, j) =>
      resolve(data.blocks, blocks, id, [...path, "blockIds", j]),
    );
    const evidence = r.basis.observationIds.map((id, j) => {
      const observation = resolve(data.observations, observations, id, [
        ...path,
        "basis",
        "observationIds",
        j,
      ]);
      if (
        observation &&
        observation.sourceId === r.sourceGroup.sourceId &&
        (observation.sourceGroup
          ? tupleKey(observation.sourceGroup.sourceId, observation.sourceGroup.groupId) !== key
          : r.basis.kind === "shared-pairs")
      )
        error(
          "invalid-mapping",
          [...path, "basis", "observationIds", j],
          observation.sourceGroup
            ? "Evidence from mapped source belongs to another group."
            : "Shared-pairs evidence from the mapped source must cite its group.",
        );
      return observation;
    });
    if (r.basis.kind === "explicit") {
      if (evidence.length === 0 && r.basis.description.trim() === "")
        error(
          "invalid-mapping",
          [...path, "basis", "description"],
          "An explicit mapping without observation citations must describe its provenance.",
        );
      return;
    }
    if (r.basis.description.trim() === "")
      error(
        "invalid-mapping",
        [...path, "basis", "description"],
        "Shared-pairs evidence must name its derivation rule.",
      );
    const local = new Set<string>();
    const remote = new Set<string>();
    const remoteGroups = new Set<string>();
    for (const o of evidence) {
      if (!o) continue;
      const group = o.sourceGroup;
      if (o.sourceId !== r.sourceGroup.sourceId) {
        remote.add(o.pairId);
        if (group?.sourceId === o.sourceId)
          remoteGroups.add(tupleKey(group.sourceId, group.groupId));
      } else if (group && tupleKey(group.sourceId, group.groupId) === key) local.add(o.pairId);
    }
    if (!local.size || local.size !== remote.size || [...local].some((id) => !remote.has(id))) {
      error(
        "invalid-mapping",
        [...path, "basis", "observationIds"],
        "Shared-pairs evidence must match across distinct sources.",
      );
      return;
    }

    const witnessedSequences = new Set<string>();
    for (const id of local) {
      const ordinal = pairs.get(id);
      if (ordinal === undefined) continue;
      const pair = data.anchorPairs[ordinal]!;
      const query = featureFor(pair.query)?.sequence;
      const subject = featureFor(pair.subject)?.sequence;
      if (query && subject) witnessedSequences.add(sequencePairKey(query, subject));
    }
    const citedGroups = [...remoteGroups];
    targets.forEach((block, j) => {
      if (
        block &&
        !witnessedSequences.has(sequencePairKey(block.query.sequence, block.subject.sequence)) &&
        !citedGroups.some((group) => mapped.get(group)?.get(block.id) === true)
      )
        error(
          "invalid-mapping",
          [...path, "blockIds", j],
          "Target needs a matching sequence pair or an explicit mapping from a cited remote group.",
        );
    });
  });
  data.memberships.forEach((r, i) => {
    const path = ["memberships", i];
    unique(r.observationIds, [...path, "observationIds"]);
    const block = resolve(data.blocks, blocks, r.blockId, [...path, "blockId"]),
      pair = resolve(data.anchorPairs, pairs, r.pairId, [...path, "pairId"]);
    if (block?.membershipCoverage === "unavailable")
      error("invalid-membership", [...path, "blockId"], "Unavailable coverage forbids membership.");
    if (block && pair)
      for (const side of sides) {
        const feature = featureFor(pair[side]);
        if (
          feature &&
          (feature.sequence.assemblyId !== block[side].sequence.assemblyId ||
            feature.sequence.sequenceId !== block[side].sequence.sequenceId)
        )
          error(
            "invalid-membership",
            [...path, "pairId"],
            "Member endpoint lies on another sequence.",
          );
      }
    r.observationIds.forEach((id, j) => {
      const o = resolve(data.observations, observations, id, [...path, "observationIds", j]);
      if (o && o.pairId !== r.pairId)
        error(
          "invalid-membership",
          [...path, "observationIds", j],
          "Observation describes another pair.",
        );
      if (
        o?.sourceGroup &&
        !mapped.get(tupleKey(o.sourceGroup.sourceId, o.sourceGroup.groupId))?.has(r.blockId)
      )
        error(
          "invalid-membership",
          [...path, "observationIds", j],
          "Grouped membership requires explicit mapping.",
        );
    });
  });
  return {
    diagnostics: errors,
    indexes: {
      features,
      blocks,
      pairs,
      observations,
      sequences,
      sources,
      scoreDefinitions: definitions,
    },
  };
}
