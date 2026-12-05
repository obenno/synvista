// Derivative of reviewed T04 semantics.ts/references.ts at bdb61c7. MIT.
// Same eleven S1 invariant groups; diagnostics capped by the explicit CO resource contract.
import type { Diagnostic, Region, SyntenyDataset } from "./types.js";
import { diagnostic } from "./ownership.js";
import { resourceLimits, boundedDiagnostics } from "./limits.js";
export const tupleKey = (...ids: string[]): string => JSON.stringify(ids);

export type SemanticIndexes = {
  features: Map<string, number>;
  blocks: Map<string, number>;
  pairs: Map<string, number>;
  observations: Map<string, number>;
  sequences: Map<string, number>;
};

function validate(data: SyntenyDataset): {
  diagnostics: Diagnostic[];
  indexes: SemanticIndexes;
} {
  const errors: Diagnostic[] = [];
  const error = (code: string, path: (string | number)[], message: string) => {
    if (errors.length <= resourceLimits.diagnostics)
      errors.push(diagnostic(data, code, path, message));
  };
  function index<T>(collection: string, rows: T[], key: (row: T) => string, field = "id") {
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
  function resolve<T>(rows: T[], map: Map<string, number>, id: string, path: (string | number)[]) {
    const ordinal = map.get(id);
    if (ordinal === undefined)
      error("unresolved-reference", path, "Reference does not resolve in its namespace.");
    return ordinal === undefined ? undefined : rows[ordinal];
  }
  function unique(ids: string[], path: (string | number)[]) {
    const seen = new Set<string>();
    ids.forEach((id, i) => {
      if (seen.has(id)) error("duplicate-id", [...path, i], "Reference array must be unique.");
      seen.add(id);
    });
  }
  function sourceRefs(ids: string[], path: (string | number)[]) {
    unique(ids, path);
    ids.forEach((id, i) => resolve(data.sources, sources, id, [...path, i]));
  }
  function interval(r: Region, path: (string | number)[]) {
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
  for (const side of ["query", "subject"] as const) {
    const role = data.comparison[side],
      path = ["comparison", side];
    unique(role.sequenceIds, [...path, "sequenceIds"]);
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
    for (const side of ["query", "subject"] as const) {
      const role = data.comparison[side];
      if (
        role.annotationSetId === r.annotationSetId &&
        (role.assemblyId !== r.sequence.assemblyId ||
          !role.sequenceIds.includes(r.sequence.sequenceId))
      )
        error("role-mismatch", [...path, "sequence"], "Feature sequence is absent from its role.");
    }
  });
  data.blocks.forEach((r, i) => {
    sourceRefs(r.sourceIds, ["blocks", i, "sourceIds"]);
    r.metrics.forEach((m, j) => sourceRefs(m.sourceIds, ["blocks", i, "metrics", j, "sourceIds"]));
    for (const side of ["query", "subject"] as const) {
      interval(r[side], ["blocks", i, side]);
      const role = data.comparison[side];
      if (
        r[side].sequence.assemblyId !== role.assemblyId ||
        !role.sequenceIds.includes(r[side].sequence.sequenceId)
      )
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
    for (const side of ["query", "subject"] as const) {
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
  const mapped = new Map<string, Set<string>>();
  data.sourceMappings.forEach((r, i) => {
    const path = ["sourceMappings", i],
      key = tupleKey(r.sourceGroup.sourceId, r.sourceGroup.groupId);
    unique(r.blockIds, [...path, "blockIds"]);
    unique(r.basis.observationIds, [...path, "basis", "observationIds"]);
    resolve(data.sourceGroups, groups, key, [...path, "sourceGroup"]);
    r.blockIds.forEach((id, j) => resolve(data.blocks, blocks, id, [...path, "blockIds", j]));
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
        (!observation.sourceGroup ||
          tupleKey(observation.sourceGroup.sourceId, observation.sourceGroup.groupId) !== key)
      )
        error(
          "invalid-mapping",
          [...path, "basis", "observationIds", j],
          "Evidence from mapped source belongs to another group.",
        );
      return observation;
    });
    if (r.basis.kind === "shared-pairs") {
      const local = new Set(
        evidence
          .filter(
            (o) =>
              o?.sourceGroup && tupleKey(o.sourceGroup.sourceId, o.sourceGroup.groupId) === key,
          )
          .map((o) => o!.pairId),
      );
      const remote = new Set(
        evidence.filter((o) => o && o.sourceId !== r.sourceGroup.sourceId).map((o) => o!.pairId),
      );
      if (
        !local.size ||
        !remote.size ||
        [...local].some((id) => !remote.has(id)) ||
        [...remote].some((id) => !local.has(id))
      )
        error(
          "invalid-mapping",
          [...path, "basis", "observationIds"],
          "Shared-pairs evidence must match across distinct sources.",
        );
    }
    const targets = mapped.get(key) ?? new Set<string>();
    r.blockIds.forEach((id) => targets.add(id));
    mapped.set(key, targets);
  });
  data.memberships.forEach((r, i) => {
    const path = ["memberships", i];
    unique(r.observationIds, [...path, "observationIds"]);
    const block = resolve(data.blocks, blocks, r.blockId, [...path, "blockId"]),
      pair = resolve(data.anchorPairs, pairs, r.pairId, [...path, "pairId"]);
    if (block?.membershipCoverage === "unavailable")
      error("invalid-membership", [...path, "blockId"], "Unavailable coverage forbids membership.");
    if (block && pair)
      for (const side of ["query", "subject"] as const) {
        const featureOrdinal = features.get(
            tupleKey(pair[side].annotationSetId, pair[side].featureId),
          ),
          feature = featureOrdinal === undefined ? undefined : data.features[featureOrdinal];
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
    diagnostics: boundedDiagnostics(errors),
    indexes: { features, blocks, pairs, observations, sequences },
  };
}

export function validateSemantics(data: SyntenyDataset): Diagnostic[] {
  return validate(data).diagnostics;
}

export function validateSemanticsForPreparation(data: SyntenyDataset) {
  return validate(data);
}
