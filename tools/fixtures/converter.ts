import type {
  AnchorObservation,
  AnchorPair,
  AnnotationFeature,
  GroupRef,
  Membership,
  Region,
  SourceGroup,
  SourceMapping,
  SyntenyBlock,
  SyntenyDataset,
} from "../../packages/core/src/index.js";
import { fixtureId, readAnchors, readBed, rows, sourceRecord } from "./text.ts";
import type { ConversionDiagnostic, TextArtifact } from "./text.ts";

export const version = "1.0.0";
const sides = ["query", "subject"] as const;

export type RoleInput = {
  bed: TextArtifact;
  assemblyId: string;
  annotationSetId: string;
  featureKind?: string;
  sequenceOrder?: string[];
  fullLengths?: { sequenceId: string; length: number; source: string }[];
};

type PartitionWitness = { seedOrdinal: number; querySequenceId: string; subjectSequenceId: string };
type SeedPartitionReport = PartitionWitness & {
  blockId: string;
  sourceGroup: GroupRef;
  queryCount: number;
  subjectCount: number;
  eligible: boolean;
  reason: "minimum-contained-features-per-side" | null;
};
type SplitSeedGroup = { sourceGroup: GroupRef; blockIds: string[] };
type Scope = "all" | PartitionWitness[];
type EvidenceAccount = {
  available: { artifactId: string; scope: Scope }[];
  expectedMissing: { label: string; scope: Scope }[];
};
type ExplicitMapping = {
  artifactId: string;
  liftedOrdinal: number;
  seedOrdinal: number;
  evidenceLine: number;
  justification: string;
};

export type FixtureInput = {
  datasetId: string;
  revision: string;
  query: RoleInput;
  subject: RoleInput;
  seed: TextArtifact;
  lifted?: TextArtifact[];
  evidenceAccount?: EvidenceAccount;
  minimumContainedFeaturesPerSide?: number;
  explicitMappings?: ExplicitMapping[];
  mappingEvidence?: TextArtifact;
};

type PairEvidence = { pair: AnchorPair; query: AnnotationFeature; subject: AnnotationFeature };
type Evidence = { endpoints: PairEvidence; observation: AnchorObservation };
type GroupEvidence = {
  ref: { sourceId: string; groupId: string };
  ordinal: number;
  partitions: Map<string, Evidence[]>;
};
type SeedEvidenceIndex = Map<string, Map<GroupEvidence, string[]>>;
type DeclaredCorrespondence = {
  seed: GroupEvidence;
  seedArtifact: TextArtifact;
  liftedArtifact: TextArtifact;
  evidence: string;
  description: string;
};

function seqPair(query: Region["sequence"], subject: Region["sequence"]) {
  return JSON.stringify([
    query.assemblyId,
    query.sequenceId,
    subject.assemblyId,
    subject.sequenceId,
  ]);
}

function bounds(features: readonly AnnotationFeature[]): Region {
  let start = Infinity;
  let end = -Infinity;
  for (const feature of features) {
    start = Math.min(start, feature.start);
    end = Math.max(end, feature.end);
  }
  return { sequence: features[0]!.sequence, start, end };
}

function byPosition(a: AnnotationFeature, b: AnnotationFeature) {
  return a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function orientation(
  pairs: readonly PairEvidence[],
  query: readonly AnnotationFeature[],
  subject: readonly AnnotationFeature[],
) {
  if (pairs.length < 2) return { value: "unknown", reason: "insufficient-pairs" } as const;
  const qr = new Map(query.map(({ id }, i) => [id, BigInt(i)]));
  const sr = new Map(subject.map(({ id }, i) => [id, BigInt(i)]));
  let x = 0n;
  let y = 0n;
  let xy = 0n;
  let xx = 0n;
  for (const pair of pairs) {
    const q = qr.get(pair.query.id)!;
    const s = sr.get(pair.subject.id)!;
    x += q;
    y += s;
    xy += q * s;
    xx += q * q;
  }
  // Ranks are integers. The centered covariance numerator is exact, including at zero.
  const n = BigInt(pairs.length);
  if (n * xx === x * x) return { value: "unknown", reason: "zero-query-variance" } as const;
  const covariance = n * xy - x * y;
  if (covariance === 0n) return { value: "unknown", reason: "zero-covariance" } as const;
  return { value: covariance > 0n ? "forward" : "reverse", reason: null } as const;
}

function citedObservation(citation: unknown, artifact: TextArtifact, group: GroupEvidence) {
  if (citation === null || typeof citation !== "object") return undefined;
  const { artifactId, sha256, row } = citation as Record<string, unknown>;
  if (artifactId !== artifact.id || sha256 !== artifact.sha256 || !Number.isSafeInteger(row))
    return undefined;
  for (const partition of group.partitions.values()) {
    const match = partition.find(({ observation }) => observation.sourceRecord === String(row));
    if (match) return match.observation.id;
  }
  return undefined;
}

function externalProof(
  line: string,
  liftedArtifact: TextArtifact,
  liftedGroup: GroupEvidence,
  seedArtifact: TextArtifact,
  seedGroup: GroupEvidence,
) {
  let record: { lifted?: unknown; seed?: unknown } | null;
  try {
    record = JSON.parse(line);
  } catch {
    return undefined;
  }
  const lifted = citedObservation(record?.lifted, liftedArtifact, liftedGroup);
  const seed = citedObservation(record?.seed, seedArtifact, seedGroup);
  return lifted && seed ? [lifted, seed] : undefined;
}

function resolveLiftedGroup(
  group: GroupEvidence,
  seedByPair: SeedEvidenceIndex,
  declared: DeclaredCorrespondence | undefined,
) {
  const candidates = new Set<GroupEvidence>();
  const proof = new Map<string, Set<string>>();
  for (const [sequencePair, evidence] of group.partitions) {
    const ids = new Set<string>();
    for (const { observation } of evidence) {
      for (const [candidate, seedObservations] of seedByPair.get(observation.pairId) ?? []) {
        candidates.add(candidate);
        ids.add(observation.id);
        for (const id of seedObservations) ids.add(id);
      }
    }
    if (ids.size) proof.set(sequencePair, ids);
  }
  const unanimous = candidates.size === 1 ? candidates.values().next().value : undefined;
  if (declared) {
    const observationIds = externalProof(
      declared.evidence,
      declared.liftedArtifact,
      group,
      declared.seedArtifact,
      declared.seed,
    );
    if (!observationIds)
      return {
        kind: "invalid",
        message:
          "Mapping evidence must cite matching artifact hashes and physical observation rows in both declared groups.",
      } as const;
    if (unanimous && unanimous !== declared.seed)
      return {
        kind: "invalid",
        message: "Declared mapping contradicts unanimous shared-pair evidence.",
      } as const;
    const basis: SourceMapping["basis"] = {
      kind: "explicit",
      observationIds,
      description: declared.description,
    };
    return { kind: "verified", seed: declared.seed, basisFor: () => basis } as const;
  }
  if (!unanimous)
    return {
      kind: "ambiguous",
      message: candidates.size
        ? "Conflicting or non-exclusive seed evidence."
        : "No shared seed pairs.",
    } as const;
  function basisFor(sequencePair: string): SourceMapping["basis"] {
    const local = proof.get(sequencePair);
    return {
      kind: "shared-pairs",
      observationIds: local
        ? [...local]
        : [...new Set([...proof.values()].flatMap((ids) => [...ids]))],
      description: local
        ? "exclusive shared-pairs v1: local sequence witness"
        : "exclusive shared-pairs v1: verified group linked by the seed's explicit sequence-partition mapping",
    };
  }
  return { kind: "verified", seed: unanimous, basisFor } as const;
}

function roleOptions(role: RoleInput) {
  return {
    assemblyId: role.assemblyId,
    annotationSetId: role.annotationSetId,
    featureKind: role.featureKind ?? "unknown",
    sequenceOrder: role.sequenceOrder ?? null,
    bedSourceId: sourceRecord(role.bed).id,
    fullLengths: role.fullLengths ?? [],
  };
}

function invalidOption(field: string, message: string): ConversionDiagnostic {
  return { severity: "error", code: "invalid-options", field, message };
}

function indexRoles(input: Pick<FixtureInput, "query" | "subject">) {
  const diagnostics: ConversionDiagnostic[] = [];
  const optionError = (field: string, message: string) =>
    diagnostics.push(invalidOption(field, message));
  const features = new Map<string, AnnotationFeature>();
  const byRole = {
    query: new Map<string, AnnotationFeature>(),
    subject: new Map<string, AnnotationFeature>(),
  };
  const featureIndex = new Map<string, AnnotationFeature[]>();
  const sequenceRows = new Map<string, SyntenyDataset["sequences"][number]>();
  const annotationInputs = new Map<string, string>();
  const featureRows: { feature: AnnotationFeature; sourceId: string; row: number; raw: string }[] =
    [];
  const featureRecords: { sourceId: string; annotationSetId: string; rows: [number, string][] }[] =
    [];
  const comparison = {
    query: {
      assemblyId: input.query.assemblyId,
      annotationSetId: input.query.annotationSetId,
      sequenceIds: [] as string[],
    },
    subject: {
      assemblyId: input.subject.assemblyId,
      annotationSetId: input.subject.annotationSetId,
      sequenceIds: [] as string[],
    },
  };
  for (const side of sides) {
    const { bed, assemblyId, annotationSetId, featureKind, sequenceOrder, fullLengths } =
      input[side];
    if (!assemblyId || !annotationSetId || featureKind === "")
      optionError(
        side,
        "Assembly, annotation set, and an explicitly supplied feature kind must be nonempty.",
      );
    const bedSourceId = sourceRecord(bed).id;
    const signature = JSON.stringify([assemblyId, bedSourceId, featureKind ?? "unknown"]);
    const previous = annotationInputs.get(annotationSetId);
    if (previous !== undefined && previous !== signature)
      optionError(
        `${side}.annotationSetId`,
        "One annotation set must have the same assembly, BED source and feature kind in both roles.",
      );
    annotationInputs.set(annotationSetId, signature);
    const sequenceIds = new Set<string>();
    const declaredLengths = new Set<string>();
    for (const { sequenceId, length, source } of fullLengths ?? []) {
      const key = JSON.stringify([assemblyId, sequenceId]);
      const existing = sequenceRows.get(key)?.length;
      if (
        !sequenceId ||
        !Number.isSafeInteger(length) ||
        length <= 0 ||
        !source.trim() ||
        declaredLengths.has(sequenceId) ||
        (existing != null && existing !== length)
      ) {
        optionError(
          `${side}.fullLengths`,
          "Expected a unique positive length with a source; shared assembly lengths must agree.",
        );
        continue;
      }
      declaredLengths.add(sequenceId);
      sequenceRows.set(key, { id: sequenceId, assemblyId, length });
    }
    const bedRows = readBed(bed, diagnostics);
    if (previous === undefined)
      featureRecords.push({
        sourceId: bedSourceId,
        annotationSetId,
        rows: bedRows.map(({ row, id }) => [row, id]),
      });
    for (const { sequenceId, id, start, end, strand, row, raw } of bedRows) {
      const sequence = { assemblyId, sequenceId };
      const feature: AnnotationFeature = {
        annotationSetId,
        id,
        sequence,
        start,
        end,
        strand,
        kind: featureKind ?? "unknown",
      };
      const featureKey = JSON.stringify([annotationSetId, id]);
      if (!features.has(featureKey)) {
        features.set(featureKey, feature);
        featureRows.push({ feature, sourceId: bedSourceId, row, raw });
        const key = JSON.stringify([annotationSetId, assemblyId, sequenceId]);
        const track = featureIndex.get(key) ?? [];
        track.push(feature);
        featureIndex.set(key, track);
      }
      byRole[side].set(id, features.get(featureKey)!);
      sequenceIds.add(sequenceId);
      const key = JSON.stringify([assemblyId, sequenceId]);
      if (!sequenceRows.has(key))
        sequenceRows.set(key, { id: sequenceId, assemblyId, length: null });
    }
    comparison[side].sequenceIds = sequenceOrder ?? [
      ...new Set([...sequenceIds, ...declaredLengths]),
    ];
  }
  for (const side of sides) {
    const { assemblyId, sequenceIds } = comparison[side];
    const order = new Set(sequenceIds);
    if (
      order.size !== sequenceIds.length ||
      sequenceIds.some((id) => !sequenceRows.has(JSON.stringify([assemblyId, id]))) ||
      [...byRole[side].values()].some((feature) => !order.has(feature.sequence.sequenceId))
    )
      optionError(
        `${side}.sequenceOrder`,
        "Role order must list each annotated sequence and may include known sequences, without duplicates.",
      );
  }
  // Both roles can supply lengths on a shared assembly. Check after registering both.
  for (const { feature, sourceId, row, raw } of featureRows) {
    const { assemblyId, sequenceId } = feature.sequence;
    const length = sequenceRows.get(JSON.stringify([assemblyId, sequenceId]))?.length;
    if (length != null && feature.end > length)
      diagnostics.push({
        severity: "error",
        code: "out-of-bounds",
        message: "BED feature exceeds its supplied full sequence length.",
        sourceId,
        row,
        field: "end",
        raw,
      });
  }
  function contained(annotationSetId: string, region: Region) {
    const { assemblyId, sequenceId } = region.sequence;
    return (featureIndex.get(JSON.stringify([annotationSetId, assemblyId, sequenceId])) ?? [])
      .filter((f) => f.start >= region.start && f.end <= region.end)
      .sort(byPosition);
  }
  return { features, byRole, sequenceRows, featureRecords, comparison, contained, diagnostics };
}

function describeSources(artifacts: readonly TextArtifact[]) {
  const byId = new Map(
    artifacts.map((artifact) => {
      const source = sourceRecord(artifact);
      return [source.id, { ...source, attribution: artifact.attribution }];
    }),
  );
  return [...byId.values()];
}

function describeDerivation(
  partitions: SeedPartitionReport[],
  splitSeedGroups: SplitSeedGroup[],
  sourceMappings: SourceMapping[],
  observations: readonly AnchorObservation[],
  memberships: readonly Membership[],
) {
  const assigned = new Set(memberships.flatMap((membership) => membership.observationIds));
  return {
    partitions,
    splitSeedGroups,
    sourceMappings,
    unassignedObservationIds: observations
      .filter(({ id }) => !assigned.has(id))
      .map(({ id }) => id),
  };
}

export function convertFixtureText(input: FixtureInput) {
  const diagnostics: ConversionDiagnostic[] = [];
  const anchorArtifacts = [input.seed, ...(input.lifted ?? [])];
  const artifacts = [input.query.bed, input.subject.bed, ...anchorArtifacts];
  const mappingEvidence = input.mappingEvidence;
  const mappingEvidenceSourceId = mappingEvidence ? sourceRecord(mappingEvidence).id : undefined;
  const optionError = (field: string, message: string) =>
    diagnostics.push(invalidOption(field, message));
  if (mappingEvidence) {
    if (artifacts.some((artifact) => artifact.id === mappingEvidence.id))
      optionError("explicitMappings", "Mapping evidence must be a separate source artifact.");
    artifacts.push(mappingEvidence);
  }
  const sourceArtifacts = describeSources(artifacts);
  const sources = sourceArtifacts.map(({ attribution: _attribution, ...source }) => source);
  const anchorNames = new Map(anchorArtifacts.map((a) => [a.id, sourceRecord(a).id]));
  const evidenceAccount: EvidenceAccount = input.evidenceAccount ?? {
    available: [...anchorNames.keys()].map((artifactId) => ({ artifactId, scope: "all" })),
    expectedMissing: [],
  };
  const available = new Map(
    evidenceAccount.available.map((entry) => [entry.artifactId, entry.scope]),
  );
  const minimum = input.minimumContainedFeaturesPerSide ?? 0;
  if (!Number.isSafeInteger(minimum) || minimum < 0)
    optionError("minimumContainedFeaturesPerSide", "Expected a nonnegative safe integer.");
  if (
    new Set(anchorArtifacts.map((a) => sourceRecord(a).id)).size !== anchorNames.size ||
    available.size !== evidenceAccount.available.length ||
    available.size !== anchorNames.size ||
    [...anchorNames.keys()].some((name) => !available.has(name))
  )
    optionError(
      "evidenceAccount.available",
      "List each supplied anchor artifact exactly once with its declared scope.",
    );
  if (available.get(input.seed.id) !== "all")
    optionError(
      "evidenceAccount.available",
      "Seed evidence defines the derived blocks and must apply to all of them.",
    );
  const options = {
    query: roleOptions(input.query),
    subject: roleOptions(input.subject),
    minimumContainedFeaturesPerSide: minimum,
    explicitMappings: input.explicitMappings ?? [],
    ...(mappingEvidenceSourceId ? { mappingEvidenceSourceId } : {}),
    evidenceAccount: {
      available: evidenceAccount.available.map(({ artifactId, scope }) => ({
        artifactId,
        sourceId: anchorNames.get(artifactId) ?? null,
        scope,
      })),
      expectedMissing: evidenceAccount.expectedMissing,
    },
  };
  const {
    features,
    byRole,
    sequenceRows,
    featureRecords,
    comparison,
    contained,
    diagnostics: roleDiagnostics,
  } = indexRoles(input);
  for (const diagnostic of roleDiagnostics) diagnostics.push(diagnostic);

  const seedId = sourceRecord(input.seed).id;
  const pairs = new Map<string, AnchorPair>();
  const observations: AnchorObservation[] = [];
  const sourceGroups: SourceGroup[] = [];
  const separators: (GroupRef & { row: number })[] = [];
  const sourceMappings: SourceMapping[] = [];
  const blocks: SyntenyBlock[] = [];
  const supportByBlock = new Map<string, Map<string, Membership>>();
  function support(block: SyntenyBlock, evidence: Evidence[]) {
    const support = supportByBlock.get(block.id) ?? new Map<string, Membership>();
    supportByBlock.set(block.id, support);
    for (const { observation } of evidence) {
      const { pairId } = observation;
      const member = support.get(pairId) ?? { blockId: block.id, pairId, observationIds: [] };
      member.observationIds.push(observation.id);
      support.set(pairId, member);
    }
  }
  function readEvidence(artifact: TextArtifact): GroupEvidence[] {
    const { id: sourceId } = sourceRecord(artifact);
    return readAnchors(artifact, diagnostics).map((group) => {
      const groupId = fixtureId("group", artifact.id, artifact.sha256, group.ordinal);
      const ref = { sourceId, groupId };
      sourceGroups.push({
        sourceId,
        id: groupId,
        rawHeader: group.rawHeader,
        ordinal: group.ordinal,
      });
      separators.push({ ...ref, row: group.row });
      const partitions = new Map<string, Evidence[]>();
      for (const { queryId, subjectId, score, row, raw } of group.entries) {
        const query = byRole.query.get(queryId);
        const subject = byRole.subject.get(subjectId);
        if (!query || !subject) {
          for (const field of sides.filter(
            (side) => !byRole[side].has(side === "query" ? queryId : subjectId),
          ))
            diagnostics.push({
              severity: "error",
              code: "unresolved-endpoint",
              sourceId,
              row,
              raw,
              field,
              message: "Anchor endpoint does not resolve in its BED annotation set.",
            });
          continue;
        }
        const id = fixtureId(
          "pair",
          query.annotationSetId,
          query.id,
          subject.annotationSetId,
          subject.id,
        );
        const pair = {
          id,
          query: { annotationSetId: query.annotationSetId, featureId: query.id },
          subject: { annotationSetId: subject.annotationSetId, featureId: subject.id },
        };
        pairs.set(id, pair);
        const observation: AnchorObservation = {
          id: fixtureId("observation", artifact.id, artifact.sha256, row),
          pairId: id,
          sourceId,
          sourceGroup: ref,
          sourceRecord: String(row),
          tags: score.endsWith("L") ? ["L"] : [],
          scores: [{ raw: score, definitionId: null, numericValue: null }],
        };
        observations.push(observation);
        const key = seqPair(query.sequence, subject.sequence);
        const partition = partitions.get(key) ?? [];
        partition.push({ endpoints: { pair, query, subject }, observation });
        partitions.set(key, partition);
      }
      return { ref, ordinal: group.ordinal, partitions };
    });
  }
  const seedGroups = readEvidence(input.seed);
  const evidenceLines = mappingEvidence ? rows(mappingEvidence.text) : [];
  const explicit = new Map<string, ExplicitMapping>();
  for (const entry of options.explicitMappings) {
    const key = JSON.stringify([entry.artifactId, entry.liftedOrdinal]);
    if (
      explicit.has(key) ||
      entry.artifactId === input.seed.id ||
      typeof entry.justification !== "string" ||
      !entry.justification.trim() ||
      !Number.isSafeInteger(entry.liftedOrdinal) ||
      entry.liftedOrdinal < 1 ||
      !Number.isSafeInteger(entry.seedOrdinal) ||
      !seedGroups[entry.seedOrdinal - 1]?.partitions.size ||
      !Number.isSafeInteger(entry.evidenceLine) ||
      !evidenceLines[entry.evidenceLine - 1]?.raw
    ) {
      optionError(
        "explicitMappings",
        "Expected a unique lifted source group, a nonempty seed group, a separate mapping evidence line and a justification.",
      );
      continue;
    }
    explicit.set(key, entry);
  }
  const seedByPair: SeedEvidenceIndex = new Map();
  const partitionsBySeed = new Map<GroupEvidence, Map<string, SyntenyBlock>>();
  const blockWitnesses = new Map<string, PartitionWitness>();
  const partitionReport: SeedPartitionReport[] = [];
  const splitSeedGroups: SplitSeedGroup[] = [];
  for (const group of seedGroups) {
    const { ref: sourceGroup, partitions } = group;
    const { groupId } = sourceGroup;
    const targets = new Map<string, SyntenyBlock>();
    partitionsBySeed.set(group, targets);
    for (const [sequencePair, evidence] of partitions) {
      const distinct = [
        ...new Map(evidence.map(({ endpoints }) => [endpoints.pair.id, endpoints])).values(),
      ];
      const query = bounds(distinct.map((member) => member.query));
      const subject = bounds(distinct.map((member) => member.subject));
      const queryContained = contained(input.query.annotationSetId, query);
      const subjectContained = contained(input.subject.annotationSetId, subject);
      const direction = orientation(distinct, queryContained, subjectContained);
      const id = fixtureId(
        "block",
        input.seed.id,
        input.seed.sha256,
        group.ordinal,
        query.sequence.assemblyId,
        query.sequence.sequenceId,
        subject.sequence.assemblyId,
        subject.sequence.sequenceId,
      );
      if (direction.reason)
        diagnostics.push({
          severity: "warning",
          code: "unknown-orientation",
          message: direction.reason,
          sourceId: seedId,
          groupId,
          blockIds: [id],
        });
      const boundsSources = [
        ...new Set([sourceRecord(input.query.bed).id, sourceRecord(input.subject.bed).id, seedId]),
      ];
      const block: SyntenyBlock = {
        id,
        query,
        subject,
        orientation: direction.value,
        membershipCoverage: "complete",
        sourceIds: boundsSources.slice(),
        metrics: [
          {
            name: "query-contained-features",
            value: queryContained.length,
            sourceIds: boundsSources,
            description:
              "Count of query annotation features fully contained in the seed-derived interval.",
          },
          {
            name: "subject-contained-features",
            value: subjectContained.length,
            sourceIds: boundsSources,
            description:
              "Count of subject annotation features fully contained in the seed-derived interval.",
          },
          {
            name: "legacy-span-feature-geomean",
            value: Math.floor(Math.sqrt(queryContained.length * subjectContained.length)),
            sourceIds: boundsSources,
            description:
              "floor(sqrt(query-contained-features * subject-contained-features)), a display metric, not an alignment score.",
          },
        ],
      };
      blocks.push(block);
      blockWitnesses.set(id, {
        seedOrdinal: group.ordinal,
        querySequenceId: query.sequence.sequenceId,
        subjectSequenceId: subject.sequence.sequenceId,
      });
      const eligible = queryContained.length >= minimum && subjectContained.length >= minimum;
      partitionReport.push({
        blockId: id,
        sourceGroup,
        ...blockWitnesses.get(id)!,
        queryCount: queryContained.length,
        subjectCount: subjectContained.length,
        eligible,
        reason: eligible ? null : "minimum-contained-features-per-side",
      });
      targets.set(sequencePair, block);
      sourceMappings.push({
        id: fixtureId("mapping", groupId, id),
        sourceGroup,
        blockIds: [id],
        basis: {
          kind: "explicit",
          observationIds: evidence.map(({ observation }) => observation.id),
          description: "seed sequence partition v1",
        },
      });
      for (const { observation } of evidence) {
        const groups = seedByPair.get(observation.pairId) ?? new Map<GroupEvidence, string[]>();
        const ids = groups.get(group) ?? [];
        ids.push(observation.id);
        groups.set(group, ids);
        seedByPair.set(observation.pairId, groups);
      }
      support(block, evidence);
    }
    if (targets.size > 1)
      splitSeedGroups.push({ sourceGroup, blockIds: [...targets.values()].map(({ id }) => id) });
  }

  const scopeKey = ({ seedOrdinal, querySequenceId, subjectSequenceId }: PartitionWitness) =>
    JSON.stringify([seedOrdinal, querySequenceId, subjectSequenceId]);
  const blockByScope = new Map(
    blocks.map((block) => [scopeKey(blockWitnesses.get(block.id)!), block]),
  );
  function resolveScope(scope: Scope, field: string) {
    if (scope === "all") return new Set(blocks);
    const resolved = new Set<SyntenyBlock>();
    for (const ref of scope) {
      const block = blockByScope.get(scopeKey(ref));
      if (!block || resolved.has(block))
        optionError(field, `Missing or repeated seed partition ${scopeKey(ref)}.`);
      else resolved.add(block);
    }
    return resolved;
  }
  const scopes = new Map(
    [...available].map(([artifactId, scope]) => [artifactId, resolveScope(scope, artifactId)]),
  );
  const missing = new Set<string>();
  for (const { label, scope } of evidenceAccount.expectedMissing) {
    if (!label.trim() || missing.has(label))
      optionError(
        "evidenceAccount.expectedMissing",
        "Expected missing source labels must be nonblank and unique.",
      );
    missing.add(label);
    const affected = [...resolveScope(scope, label)];
    for (const block of affected) block.membershipCoverage = "partial";
    diagnostics.push({
      severity: "warning",
      code: "missing-evidence",
      field: label,
      blockIds: affected.map(({ id }) => id),
      message: "Designated source is unavailable in its declared scope.",
    });
  }

  const seen = new Set([seedId]);
  for (const artifact of input.lifted ?? []) {
    const { id: sourceId } = sourceRecord(artifact);
    if (seen.has(sourceId)) continue; // One physical observation when the same artifact serves both inputs.
    seen.add(sourceId);
    const scope = scopes.get(artifact.id);
    for (const group of readEvidence(artifact)) {
      if (!group.partitions.size) continue;
      const explicitKey = JSON.stringify([artifact.id, group.ordinal]);
      const declared = explicit.get(explicitKey);
      explicit.delete(explicitKey);
      const resolved = resolveLiftedGroup(
        group,
        seedByPair,
        declared && {
          seed: seedGroups[declared.seedOrdinal - 1]!,
          seedArtifact: input.seed,
          liftedArtifact: artifact,
          evidence: evidenceLines[declared.evidenceLine - 1]!.raw,
          description: `External group correspondence v1 (${mappingEvidenceSourceId}, line ${declared.evidenceLine}): ${declared.justification}`,
        },
      );
      const { groupId } = group.ref;
      if (resolved.kind === "invalid") {
        optionError("explicitMappings", resolved.message);
        continue;
      }
      if (resolved.kind === "ambiguous") {
        const affected = blocks.filter(
          (block) =>
            scope?.has(block) &&
            group.partitions.has(seqPair(block.query.sequence, block.subject.sequence)),
        );
        for (const block of affected) block.membershipCoverage = "partial";
        diagnostics.push({
          severity: "warning",
          code: "ambiguous-lifted-group",
          sourceId,
          groupId,
          blockIds: affected.map(({ id }) => id),
          message: resolved.message,
        });
        continue;
      }
      const targets = partitionsBySeed.get(resolved.seed)!;
      for (const [sequencePair, evidence] of group.partitions) {
        const block = targets.get(sequencePair);
        if (!block || !scope?.has(block)) {
          const { query, subject } = evidence[0]!.endpoints;
          diagnostics.push({
            severity: "warning",
            code: "unassigned-lifted-partition",
            sourceId,
            groupId,
            message: block
              ? "Matching seed partition lies outside this source's declared scope."
              : "Verified seed group has no matching sequence partition.",
            sequencePair: { query: query.sequence, subject: subject.sequence },
            ...(block ? { blockIds: [block.id] } : {}),
          });
          continue;
        }
        sourceMappings.push({
          id: fixtureId("mapping", groupId, block.id),
          sourceGroup: group.ref,
          blockIds: [block.id],
          basis: resolved.basisFor(sequencePair),
        });
        if (!block.sourceIds.includes(sourceId)) block.sourceIds.push(sourceId);
        if (
          declared &&
          mappingEvidenceSourceId &&
          !block.sourceIds.includes(mappingEvidenceSourceId)
        )
          block.sourceIds.push(mappingEvidenceSourceId);
        support(block, evidence);
      }
    }
  }
  if (explicit.size)
    optionError("explicitMappings", "The declared lifted source group is absent or empty.");

  const provenanceReport = { options, sourceArtifacts, featureRecords, separators };
  if (diagnostics.some((d) => d.severity === "error"))
    return { ok: false as const, diagnostics, report: provenanceReport };
  const kept = new Set(
    partitionReport.filter(({ eligible }) => eligible).map(({ blockId }) => blockId),
  );
  const memberships = [...supportByBlock.values()].flatMap((entries) => [...entries.values()]);
  const report = {
    ...provenanceReport,
    ...describeDerivation(
      partitionReport,
      splitSeedGroups,
      sourceMappings,
      observations,
      memberships,
    ),
  };
  const dataset: SyntenyDataset = {
    schemaVersion: "0.1.0",
    coordinateSystem: "zero-based-half-open",
    datasetId: input.datasetId,
    revision: fixtureId("revision", input.revision, minimum),
    comparison,
    assemblies: [...new Set(sides.map((side) => input[side].assemblyId))].map((id) => ({
      id,
      accession: null,
    })),
    annotationSets: [
      ...new Map(
        sides.map((side) => [
          input[side].annotationSetId,
          { id: input[side].annotationSetId, assemblyId: input[side].assemblyId, version: null },
        ]),
      ).values(),
    ],
    sequences: [...sequenceRows.values()],
    features: [...features.values()],
    anchorPairs: [...pairs.values()],
    observations,
    blocks: blocks.filter((b) => kept.has(b.id)),
    memberships: memberships.filter((m) => kept.has(m.blockId)),
    sources,
    sourceGroups,
    sourceMappings: sourceMappings.flatMap((m) => {
      const blockIds = m.blockIds.filter((id) => kept.has(id));
      return blockIds.length ? [{ ...m, blockIds }] : [];
    }),
    scoreDefinitions: [],
    provenance: {
      sourceIds: sources.map(({ id }) => id),
      transformations: [
        {
          name: "fixture-text",
          version,
          inputSourceIds: sources.map(({ id }) => id),
          options,
          description: "BED half-open coordinates and sequence-partitioned seed bounds.",
        },
      ],
    },
  };
  return { ok: true as const, dataset, diagnostics, report };
}
