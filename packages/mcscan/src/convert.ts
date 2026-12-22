import type {
  AnchorObservation,
  AnchorPair,
  AnnotationFeature,
  AnnotationSet,
  GenomeAssembly,
  GroupRef,
  JsonValue,
  Membership,
  ObservationScore,
  Region,
  ScoreDefinition,
  SourceArtifact,
  SourceGroup,
  SourceMapping,
  SyntenyBlock,
  SyntenyDataset,
} from "@synvista/core";
import { sha256Utf8 } from "./hash.js";
import { parseAnchors, parseBed, parseChromSizes, splitRows } from "./parsers.js";
import type {
  McscanConversionResult,
  McscanDiagnostic,
  McscanExplicitMapping,
  McscanInput,
  McscanTextSource,
  ScoreDefinitionInput,
  SequenceLengthInput,
} from "./types.js";

export const MCSCAN_CONVERTER_VERSION = "0.0.0";
const SIDES = ["query", "subject"] as const;
const SHA256_RE = /^[0-9a-fA-F]{64}$/;
const FINITE_NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function mcscanId(kind: string, ...parts: readonly (string | number)[]): string {
  return `${kind}:${JSON.stringify(parts)}`;
}

function invalidOption(field: string, message: string): McscanDiagnostic {
  return { severity: "error", code: "invalid-options", field, message };
}

interface ResolvedSource {
  readonly artifactId: string;
  readonly explicitId: boolean;
  readonly sourceId: string;
  readonly contentHash: string;
  readonly text: string;
  readonly record: SourceArtifact;
}

function resolveTextSource(
  input: McscanTextSource,
  defaultId: string,
  field: string,
  diagnostics: McscanDiagnostic[],
): ResolvedSource {
  const isString = typeof input === "string";
  const text = isString ? input : input.text;
  const computedHash = sha256Utf8(text);
  const explicitId = !isString && input.id !== undefined;
  const artifactId = isString ? defaultId : (input.id ?? defaultId);

  if (!artifactId) {
    diagnostics.push(invalidOption(field, "Source artifact ID must be nonempty."));
  }

  let declaredSha: string | null = computedHash;
  if (!isString && input.sha256 !== undefined) {
    if (input.sha256 === null) {
      declaredSha = null;
    } else if (!SHA256_RE.test(input.sha256)) {
      diagnostics.push(
        invalidOption(field, "Source artifact sha256 must be a 64-char hex string."),
      );
      declaredSha = computedHash;
    } else {
      declaredSha = input.sha256.toLowerCase();
    }
  }

  const contentHash = declaredSha ?? computedHash;
  const sourceId = mcscanId("source", artifactId || defaultId, contentHash);
  const kind = isString ? "manual" : (input.kind ?? "manual");
  const label = isString ? defaultId : (input.label ?? (artifactId || defaultId));
  const uri = isString ? null : (input.uri ?? null);
  const producer = {
    name: isString ? null : (input.producer?.name ?? null),
    version: isString ? null : (input.producer?.version ?? null),
  };

  return {
    artifactId: artifactId || defaultId,
    explicitId,
    sourceId,
    contentHash,
    text,
    record: {
      id: sourceId,
      kind,
      label,
      uri,
      sha256: declaredSha,
      producer,
    },
  };
}

function normalizeScoreDefinition(
  input: ScoreDefinitionInput | undefined,
  diagnostics: McscanDiagnostic[],
): ScoreDefinition | null {
  if (input === undefined) return null;
  if (!input.id || typeof input.id !== "string") {
    diagnostics.push(invalidOption("scoreDefinition.id", "Score definition ID must be nonempty."));
    return null;
  }
  if (
    input.direction !== "higher" &&
    input.direction !== "lower" &&
    input.direction !== "unspecified"
  ) {
    diagnostics.push(
      invalidOption(
        "scoreDefinition.direction",
        'Score definition direction must be "higher", "lower", or "unspecified".',
      ),
    );
    return null;
  }
  const name = input.name ?? input.id;
  if (!name) {
    diagnostics.push(
      invalidOption("scoreDefinition.name", "Score definition name must be nonempty."),
    );
    return null;
  }
  return {
    id: input.id,
    name,
    description: input.description ?? "",
    units: input.units ?? null,
    direction: input.direction,
  };
}

function parseObservationScore(
  rawScore: string,
  scoreDef: ScoreDefinition | null,
  sourceId: string,
  row: number,
  rawLine: string,
  diagnostics: McscanDiagnostic[],
): { readonly tags: string[]; readonly scores: ObservationScore[] } {
  const hasLiftedTag = rawScore.endsWith("L");
  const tags = hasLiftedTag ? ["L"] : [];
  if (scoreDef === null) {
    return {
      tags,
      scores: [{ raw: rawScore, definitionId: null, numericValue: null }],
    };
  }
  const trimmed = rawScore.trim();
  const numericToken = trimmed.endsWith("L") ? trimmed.slice(0, -1) : trimmed;
  if (FINITE_NUMBER_RE.test(numericToken)) {
    const parsed = Number(numericToken);
    if (Number.isFinite(parsed)) {
      return {
        tags,
        scores: [
          {
            raw: rawScore,
            definitionId: scoreDef.id,
            numericValue: parsed === 0 ? 0 : parsed,
          },
        ],
      };
    }
  }
  diagnostics.push({
    severity: "warning",
    code: "invalid-score",
    sourceId,
    row,
    field: "score",
    raw: rawLine,
    message: `Could not parse anchor score "${rawScore}" as a finite number for definition "${scoreDef.id}".`,
  });
  return {
    tags,
    scores: [{ raw: rawScore, definitionId: scoreDef.id, numericValue: null }],
  };
}

interface PairEvidence {
  readonly pair: AnchorPair;
  readonly query: AnnotationFeature;
  readonly subject: AnnotationFeature;
}

interface Evidence {
  readonly endpoints: PairEvidence;
  readonly observation: AnchorObservation;
}

interface GroupEvidence {
  readonly ref: GroupRef;
  readonly ordinal: number;
  readonly partitions: Map<string, Evidence[]>;
}

type SeedEvidenceIndex = Map<string, Map<GroupEvidence, string[]>>;

function seqPairKey(query: Region["sequence"], subject: Region["sequence"]): string {
  return JSON.stringify([
    query.assemblyId,
    query.sequenceId,
    subject.assemblyId,
    subject.sequenceId,
  ]);
}

function computeBounds(features: readonly AnnotationFeature[]): Region {
  let start = Infinity;
  let end = -Infinity;
  for (const feature of features) {
    if (feature.start < start) start = feature.start;
    if (feature.end > end) end = feature.end;
  }
  return { sequence: features[0]!.sequence, start, end };
}

function byPosition(a: AnnotationFeature, b: AnnotationFeature): number {
  return a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function computeOrientation(
  pairs: readonly PairEvidence[],
  queryContained: readonly AnnotationFeature[],
  subjectContained: readonly AnnotationFeature[],
): {
  readonly value: "forward" | "reverse" | "unknown";
  readonly reason: "insufficient-pairs" | "zero-query-variance" | "zero-covariance" | null;
} {
  if (pairs.length < 2) {
    return { value: "unknown", reason: "insufficient-pairs" };
  }
  const qr = new Map<string, bigint>(queryContained.map(({ id }, i) => [id, BigInt(i)]));
  const sr = new Map<string, bigint>(subjectContained.map(({ id }, i) => [id, BigInt(i)]));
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
  const n = BigInt(pairs.length);
  if (n * xx === x * x) {
    return { value: "unknown", reason: "zero-query-variance" };
  }
  const covariance = n * xy - x * y;
  if (covariance === 0n) {
    return { value: "unknown", reason: "zero-covariance" };
  }
  return { value: covariance > 0n ? "forward" : "reverse", reason: null };
}

function citedObservation(
  citation: unknown,
  artifactId: string,
  contentHash: string,
  group: GroupEvidence,
): string | undefined {
  if (citation === null || typeof citation !== "object") return undefined;
  const { artifactId: citedArtifact, sha256, row } = citation as Record<string, unknown>;
  if (citedArtifact !== artifactId || sha256 !== contentHash || !Number.isSafeInteger(row)) {
    return undefined;
  }
  for (const partition of group.partitions.values()) {
    const match = partition.find(({ observation }) => observation.sourceRecord === String(row));
    if (match) return match.observation.id;
  }
  return undefined;
}

function verifyExternalProof(
  line: string,
  liftedSource: ResolvedSource,
  liftedGroup: GroupEvidence,
  seedSource: ResolvedSource,
  seedGroup: GroupEvidence,
): string[] | undefined {
  let record: { lifted?: unknown; seed?: unknown } | null;
  try {
    record = JSON.parse(line) as { lifted?: unknown; seed?: unknown } | null;
  } catch {
    return undefined;
  }
  const lifted = citedObservation(
    record?.lifted,
    liftedSource.artifactId,
    liftedSource.contentHash,
    liftedGroup,
  );
  const seed = citedObservation(
    record?.seed,
    seedSource.artifactId,
    seedSource.contentHash,
    seedGroup,
  );
  return lifted && seed ? [lifted, seed] : undefined;
}

interface DeclaredCorrespondence {
  readonly seed: GroupEvidence;
  readonly seedSource: ResolvedSource;
  readonly liftedSource: ResolvedSource;
  readonly evidenceLineText?: string;
  readonly description: string;
}

function resolveLiftedGroup(
  group: GroupEvidence,
  seedByPair: SeedEvidenceIndex,
  declared: DeclaredCorrespondence | undefined,
):
  | { readonly kind: "invalid"; readonly message: string }
  | { readonly kind: "ambiguous"; readonly message: string }
  | {
      readonly kind: "verified";
      readonly seed: GroupEvidence;
      readonly basisFor: (sequencePair: string) => SourceMapping["basis"];
    } {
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
    let observationIds: string[] = [];
    if (declared.evidenceLineText !== undefined) {
      const verified = verifyExternalProof(
        declared.evidenceLineText,
        declared.liftedSource,
        group,
        declared.seedSource,
        declared.seed,
      );
      if (!verified) {
        return {
          kind: "invalid",
          message:
            "Mapping evidence must cite matching artifact hashes and physical observation rows in both declared groups.",
        };
      }
      observationIds = verified;
    }
    if (unanimous && unanimous !== declared.seed) {
      return {
        kind: "invalid",
        message: "Declared mapping contradicts unanimous shared-pair evidence.",
      };
    }
    const basis: SourceMapping["basis"] = {
      kind: "explicit",
      observationIds,
      description: declared.description,
    };
    return { kind: "verified", seed: declared.seed, basisFor: () => basis };
  }

  if (!unanimous) {
    return {
      kind: "ambiguous",
      message: candidates.size
        ? "Conflicting or non-exclusive seed evidence."
        : "No shared seed pairs.",
    };
  }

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

  return { kind: "verified", seed: unanimous, basisFor };
}

function normalizeFullLengthEntries(
  fullLengths: Readonly<Record<string, number>> | readonly SequenceLengthInput[] | undefined,
): SequenceLengthInput[] {
  if (!fullLengths) return [];
  if (Array.isArray(fullLengths)) {
    return [...fullLengths];
  }
  return Object.entries(fullLengths).map(([sequenceId, length]) => ({
    sequenceId,
    length,
    source: "fullLengths",
  }));
}

export function convertMcscan(input: McscanInput): McscanConversionResult {
  const diagnostics: McscanDiagnostic[] = [];

  if (!input.datasetId || typeof input.datasetId !== "string") {
    diagnostics.push(invalidOption("datasetId", "Dataset ID must be a nonempty string."));
  }
  if (input.revision !== undefined && !input.revision) {
    diagnostics.push(invalidOption("revision", "Explicit revision must be a nonempty string."));
  }

  const minimum = input.minimumContainedFeaturesPerSide ?? 0;
  if (!Number.isSafeInteger(minimum) || minimum < 0) {
    diagnostics.push(
      invalidOption("minimumContainedFeaturesPerSide", "Expected a nonnegative safe integer."),
    );
  }

  const scoreDef = normalizeScoreDefinition(input.scoreDefinition, diagnostics);

  const queryAnnotationSetId =
    input.query.annotationSetId ?? `${input.query.assemblyId}-annotation`;
  const subjectAnnotationSetId =
    input.subject.annotationSetId ?? `${input.subject.assemblyId}-annotation`;
  const roleAnnotationSetIds = {
    query: queryAnnotationSetId,
    subject: subjectAnnotationSetId,
  };

  const queryBed = resolveTextSource(input.query.bed, "query.bed", "query.bed", diagnostics);
  let subjectBed = resolveTextSource(input.subject.bed, "subject.bed", "subject.bed", diagnostics);

  // If both roles share an annotationSetId with identical implicit BED content, share the source.
  if (
    queryAnnotationSetId === subjectAnnotationSetId &&
    !queryBed.explicitId &&
    !subjectBed.explicitId &&
    queryBed.contentHash === subjectBed.contentHash
  ) {
    subjectBed = queryBed;
  }

  const roleBeds = { query: queryBed, subject: subjectBed };
  const roleChromSizes = {
    query: input.query.chromSizes
      ? resolveTextSource(
          input.query.chromSizes,
          "query.chrom.sizes",
          "query.chromSizes",
          diagnostics,
        )
      : undefined,
    subject: input.subject.chromSizes
      ? resolveTextSource(
          input.subject.chromSizes,
          "subject.chrom.sizes",
          "subject.chromSizes",
          diagnostics,
        )
      : undefined,
  };

  const seedSource = resolveTextSource(input.seed, "seed.anchors", "seed", diagnostics);
  const liftedSources = (input.lifted ?? []).map((src, idx) =>
    resolveTextSource(src, `lifted-${idx + 1}.anchors`, `lifted[${idx}]`, diagnostics),
  );
  const mappingEvidenceSource = input.mappingEvidence
    ? resolveTextSource(
        input.mappingEvidence,
        "mapping-evidence.jsonl",
        "mappingEvidence",
        diagnostics,
      )
    : undefined;

  const allSourcesList: ResolvedSource[] = [
    queryBed,
    subjectBed,
    ...(roleChromSizes.query ? [roleChromSizes.query] : []),
    ...(roleChromSizes.subject ? [roleChromSizes.subject] : []),
    seedSource,
    ...liftedSources,
  ];
  if (mappingEvidenceSource) {
    if (allSourcesList.some((s) => s.artifactId === mappingEvidenceSource.artifactId)) {
      diagnostics.push(
        invalidOption("mappingEvidence", "Mapping evidence must be a separate source artifact."),
      );
    }
    allSourcesList.push(mappingEvidenceSource);
  }

  const sourcesById = new Map<string, SourceArtifact>();
  for (const s of allSourcesList) {
    if (!sourcesById.has(s.sourceId)) {
      sourcesById.set(s.sourceId, s.record);
    }
  }
  const sources = [...sourcesById.values()];

  // Index roles, sequences, full lengths, and BED features.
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
  const comparison = {
    query: {
      assemblyId: input.query.assemblyId,
      annotationSetId: queryAnnotationSetId,
      sequenceIds: [] as string[],
    },
    subject: {
      assemblyId: input.subject.assemblyId,
      annotationSetId: subjectAnnotationSetId,
      sequenceIds: [] as string[],
    },
  };

  for (const side of SIDES) {
    const role = input[side];
    const annotationSetId = roleAnnotationSetIds[side];
    const bedSource = roleBeds[side];
    const chromSizesSource = roleChromSizes[side];
    const featureKind = role.featureKind ?? "unknown";

    if (!role.assemblyId || !annotationSetId || role.featureKind === "") {
      diagnostics.push(
        invalidOption(
          side,
          "Assembly ID, annotation set ID, and any supplied feature kind must be nonempty.",
        ),
      );
    }

    const signature = JSON.stringify([role.assemblyId, bedSource.sourceId, featureKind]);
    const previous = annotationInputs.get(annotationSetId);
    if (previous !== undefined && previous !== signature) {
      diagnostics.push(
        invalidOption(
          `${side}.annotationSetId`,
          "One annotation set must have the same assembly, BED source, and feature kind in both roles.",
        ),
      );
    }
    annotationInputs.set(annotationSetId, signature);

    const declaredLengths = new Set<string>();
    const registerLength = (
      sequenceId: string,
      length: number,
      field: string,
      allowSameRoleAgree = false,
    ) => {
      const key = JSON.stringify([role.assemblyId, sequenceId]);
      const existing = sequenceRows.get(key)?.length;
      if (
        !sequenceId ||
        !Number.isSafeInteger(length) ||
        length <= 0 ||
        (!allowSameRoleAgree && declaredLengths.has(sequenceId)) ||
        (existing != null && existing !== length)
      ) {
        diagnostics.push(
          invalidOption(
            field,
            `Expected a unique positive safe-integer sequence length for "${sequenceId}"; shared assembly lengths must agree.`,
          ),
        );
        return;
      }
      declaredLengths.add(sequenceId);
      sequenceRows.set(key, { id: sequenceId, assemblyId: role.assemblyId, length });
    };

    if (chromSizesSource) {
      const parsedSizes = parseChromSizes(chromSizesSource.text, {
        sourceId: chromSizesSource.sourceId,
        sourceLabel: chromSizesSource.record.label,
      });
      for (const diag of parsedSizes.diagnostics) diagnostics.push(diag);
      for (const entry of parsedSizes.lengths) {
        registerLength(entry.sequenceId, entry.length, `${side}.chromSizes`);
      }
    }

    const explicitFullLengths = normalizeFullLengthEntries(role.fullLengths);
    const seenExplicitFullLengths = new Set<string>();
    for (const entry of explicitFullLengths) {
      if (seenExplicitFullLengths.has(entry.sequenceId)) {
        diagnostics.push(
          invalidOption(
            `${side}.fullLengths`,
            `Duplicate sequence length entry for "${entry.sequenceId}".`,
          ),
        );
        continue;
      }
      if (entry.source !== undefined && !entry.source.trim()) {
        diagnostics.push(
          invalidOption(
            `${side}.fullLengths`,
            "Explicit sequence length source label must be nonblank when supplied.",
          ),
        );
        continue;
      }
      seenExplicitFullLengths.add(entry.sequenceId);
      registerLength(entry.sequenceId, entry.length, `${side}.fullLengths`, true);
    }

    const bedParsed = parseBed(bedSource.text, { sourceId: bedSource.sourceId });
    for (const diag of bedParsed.diagnostics) diagnostics.push(diag);

    const bedSequenceIds = new Set<string>();
    for (const rec of bedParsed.records) {
      const sequence = { assemblyId: role.assemblyId, sequenceId: rec.sequenceId };
      const feature: AnnotationFeature = {
        annotationSetId,
        id: rec.id,
        sequence,
        start: rec.start,
        end: rec.end,
        strand: rec.strand,
        kind: featureKind,
      };
      const featureKey = JSON.stringify([annotationSetId, rec.id]);
      if (!features.has(featureKey)) {
        features.set(featureKey, feature);
        featureRows.push({ feature, sourceId: bedSource.sourceId, row: rec.row, raw: rec.raw });
        const idxKey = JSON.stringify([annotationSetId, role.assemblyId, rec.sequenceId]);
        const track = featureIndex.get(idxKey) ?? [];
        track.push(feature);
        featureIndex.set(idxKey, track);
      }
      byRole[side].set(rec.id, features.get(featureKey)!);
      bedSequenceIds.add(rec.sequenceId);
      const seqKey = JSON.stringify([role.assemblyId, rec.sequenceId]);
      if (!sequenceRows.has(seqKey)) {
        sequenceRows.set(seqKey, { id: rec.sequenceId, assemblyId: role.assemblyId, length: null });
      }
    }

    comparison[side].sequenceIds = role.sequenceOrder
      ? [...role.sequenceOrder]
      : [...new Set([...bedSequenceIds, ...declaredLengths])];
  }

  for (const side of SIDES) {
    const { assemblyId, sequenceIds } = comparison[side];
    const order = new Set(sequenceIds);
    if (
      order.size !== sequenceIds.length ||
      sequenceIds.some((id) => !sequenceRows.has(JSON.stringify([assemblyId, id]))) ||
      [...byRole[side].values()].some((f) => !order.has(f.sequence.sequenceId))
    ) {
      diagnostics.push(
        invalidOption(
          `${side}.sequenceOrder`,
          "Role sequence order must list every annotated sequence and only known sequences, without duplicates.",
        ),
      );
    }
  }

  // Enforce supplied full-length bounds across both roles (including shared assemblies).
  for (const { feature, sourceId, row, raw } of featureRows) {
    const { assemblyId, sequenceId } = feature.sequence;
    const length = sequenceRows.get(JSON.stringify([assemblyId, sequenceId]))?.length;
    if (length != null && feature.end > length) {
      diagnostics.push({
        severity: "error",
        code: "out-of-bounds",
        message: `BED feature "${feature.id}" end (${feature.end}) exceeds supplied sequence length (${length}) on "${sequenceId}".`,
        sourceId,
        row,
        field: "end",
        raw,
      });
    }
  }

  function containedFeatures(annotationSetId: string, region: Region): AnnotationFeature[] {
    const { assemblyId, sequenceId } = region.sequence;
    return (featureIndex.get(JSON.stringify([annotationSetId, assemblyId, sequenceId])) ?? [])
      .filter((f) => f.start >= region.start && f.end <= region.end)
      .sort(byPosition);
  }

  // Parse seed and lifted anchors.
  const pairs = new Map<string, AnchorPair>();
  const observations: AnchorObservation[] = [];
  const sourceGroups: SourceGroup[] = [];
  const sourceMappings: SourceMapping[] = [];
  const blocks: SyntenyBlock[] = [];
  const supportByBlock = new Map<string, Map<string, Membership>>();

  function addSupport(block: SyntenyBlock, evidence: readonly Evidence[]) {
    const support = supportByBlock.get(block.id) ?? new Map<string, Membership>();
    supportByBlock.set(block.id, support);
    for (const { observation } of evidence) {
      const { pairId } = observation;
      const member = support.get(pairId) ?? { blockId: block.id, pairId, observationIds: [] };
      member.observationIds.push(observation.id);
      support.set(pairId, member);
    }
  }

  function readAnchorEvidence(source: ResolvedSource): GroupEvidence[] {
    const parsed = parseAnchors(source.text, { sourceId: source.sourceId });
    for (const diag of parsed.diagnostics) diagnostics.push(diag);

    return parsed.groups.map((group) => {
      const groupId = mcscanId("group", source.artifactId, source.contentHash, group.ordinal);
      const ref: GroupRef = { sourceId: source.sourceId, groupId };
      sourceGroups.push({
        sourceId: source.sourceId,
        id: groupId,
        rawHeader: group.rawHeader,
        ordinal: group.ordinal,
      });
      const partitions = new Map<string, Evidence[]>();
      for (const { queryId, subjectId, score, row, raw } of group.entries) {
        const query = byRole.query.get(queryId);
        const subject = byRole.subject.get(subjectId);
        if (!query || !subject) {
          if (!query) {
            diagnostics.push({
              severity: "error",
              code: "unresolved-endpoint",
              sourceId: source.sourceId,
              row,
              raw,
              field: "query",
              message: `Anchor query endpoint "${queryId}" does not resolve in the query BED annotation set.`,
            });
          }
          if (!subject) {
            diagnostics.push({
              severity: "error",
              code: "unresolved-endpoint",
              sourceId: source.sourceId,
              row,
              raw,
              field: "subject",
              message: `Anchor subject endpoint "${subjectId}" does not resolve in the subject BED annotation set.`,
            });
          }
          continue;
        }
        const pairId = mcscanId(
          "pair",
          query.annotationSetId,
          query.id,
          subject.annotationSetId,
          subject.id,
        );
        const pair: AnchorPair = {
          id: pairId,
          query: { annotationSetId: query.annotationSetId, featureId: query.id },
          subject: { annotationSetId: subject.annotationSetId, featureId: subject.id },
        };
        pairs.set(pairId, pair);

        const parsedScore = parseObservationScore(
          score,
          scoreDef,
          source.sourceId,
          row,
          raw,
          diagnostics,
        );
        const observation: AnchorObservation = {
          id: mcscanId("observation", source.artifactId, source.contentHash, row),
          pairId,
          sourceId: source.sourceId,
          sourceGroup: ref,
          sourceRecord: String(row),
          tags: parsedScore.tags,
          scores: parsedScore.scores,
        };
        observations.push(observation);

        const key = seqPairKey(query.sequence, subject.sequence);
        const partition = partitions.get(key) ?? [];
        partition.push({ endpoints: { pair, query, subject }, observation });
        partitions.set(key, partition);
      }
      return { ref, ordinal: group.ordinal, partitions };
    });
  }

  const seedGroups = readAnchorEvidence(seedSource);

  // Validate explicit mappings.
  const evidenceLines = mappingEvidenceSource ? splitRows(mappingEvidenceSource.text) : [];
  const explicitByKey = new Map<string, McscanExplicitMapping>();
  for (const entry of input.explicitMappings ?? []) {
    let targetSourceId: string | undefined;
    let targetInvalid = false;
    if (entry.liftedIndex !== undefined) {
      const lifted = Number.isSafeInteger(entry.liftedIndex)
        ? liftedSources[entry.liftedIndex]
        : undefined;
      if (!lifted || (entry.artifactId !== undefined && lifted.artifactId !== entry.artifactId)) {
        targetInvalid = true;
      } else {
        targetSourceId = lifted.sourceId;
      }
    } else if (entry.artifactId !== undefined) {
      const matches = liftedSources.filter((s) => s.artifactId === entry.artifactId);
      if (matches.length === 1) {
        targetSourceId = matches[0]!.sourceId;
      } else {
        targetInvalid = true;
      }
    } else if (liftedSources.length === 1) {
      targetSourceId = liftedSources[0]!.sourceId;
    }

    const key = JSON.stringify([targetSourceId ?? null, entry.liftedOrdinal]);
    const needsEvidenceLine = entry.evidenceLine !== undefined;
    if (
      targetInvalid ||
      !targetSourceId ||
      explicitByKey.has(key) ||
      targetSourceId === seedSource.sourceId ||
      typeof entry.justification !== "string" ||
      !entry.justification.trim() ||
      !Number.isSafeInteger(entry.liftedOrdinal) ||
      entry.liftedOrdinal < 1 ||
      !Number.isSafeInteger(entry.seedOrdinal) ||
      !seedGroups[entry.seedOrdinal - 1]?.partitions.size ||
      (needsEvidenceLine &&
        (!Number.isSafeInteger(entry.evidenceLine) || !evidenceLines[entry.evidenceLine! - 1]?.raw))
    ) {
      diagnostics.push(
        invalidOption(
          "explicitMappings",
          "Expected a unique lifted source group, a nonempty seed group, valid mapping evidence line (if supplied), and a nonblank justification.",
        ),
      );
      continue;
    }
    explicitByKey.set(key, entry);
  }

  // Derive seed blocks.
  const seedByPair: SeedEvidenceIndex = new Map();
  const partitionsBySeed = new Map<GroupEvidence, Map<string, SyntenyBlock>>();
  const eligibleBlockIds = new Set<string>();
  const boundsSources = [...new Set([queryBed.sourceId, subjectBed.sourceId, seedSource.sourceId])];

  for (const group of seedGroups) {
    const { ref: sourceGroup, partitions } = group;
    const { groupId } = sourceGroup;
    const targets = new Map<string, SyntenyBlock>();
    partitionsBySeed.set(group, targets);

    for (const [sequencePair, evidence] of partitions) {
      const distinct = [
        ...new Map(evidence.map(({ endpoints }) => [endpoints.pair.id, endpoints])).values(),
      ];
      const queryRegion = computeBounds(distinct.map((m) => m.query));
      const subjectRegion = computeBounds(distinct.map((m) => m.subject));
      const queryContained = containedFeatures(queryAnnotationSetId, queryRegion);
      const subjectContained = containedFeatures(subjectAnnotationSetId, subjectRegion);
      const direction = computeOrientation(distinct, queryContained, subjectContained);
      const blockId = mcscanId(
        "block",
        seedSource.artifactId,
        seedSource.contentHash,
        group.ordinal,
        queryRegion.sequence.assemblyId,
        queryRegion.sequence.sequenceId,
        subjectRegion.sequence.assemblyId,
        subjectRegion.sequence.sequenceId,
      );

      if (direction.reason !== null) {
        diagnostics.push({
          severity: "warning",
          code: "unknown-orientation",
          message: direction.reason,
          sourceId: seedSource.sourceId,
          groupId,
          blockIds: [blockId],
        });
      }

      const block: SyntenyBlock = {
        id: blockId,
        query: queryRegion,
        subject: subjectRegion,
        orientation: direction.value,
        membershipCoverage: "complete",
        sourceIds: boundsSources.slice(),
        metrics: [
          {
            name: "query-contained-features",
            value: queryContained.length,
            sourceIds: boundsSources.slice(),
            description:
              "Count of query annotation features fully contained in the seed-derived interval.",
          },
          {
            name: "subject-contained-features",
            value: subjectContained.length,
            sourceIds: boundsSources.slice(),
            description:
              "Count of subject annotation features fully contained in the seed-derived interval.",
          },
          {
            name: "legacy-span-feature-geomean",
            value: Math.floor(Math.sqrt(queryContained.length * subjectContained.length)),
            sourceIds: boundsSources.slice(),
            description:
              "floor(sqrt(query-contained-features * subject-contained-features)), a display metric, not an alignment score.",
          },
        ],
      };

      blocks.push(block);
      if (queryContained.length >= minimum && subjectContained.length >= minimum) {
        eligibleBlockIds.add(blockId);
      }
      targets.set(sequencePair, block);

      sourceMappings.push({
        id: mcscanId("mapping", groupId, blockId),
        sourceGroup,
        blockIds: [blockId],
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

      addSupport(block, evidence);
    }
  }

  // Resolve lifted anchor groups strictly via unanimous exclusive shared-pairs or explicitMappings.
  const seenAnchorSources = new Set<string>([seedSource.sourceId]);
  for (const liftedSource of liftedSources) {
    if (seenAnchorSources.has(liftedSource.sourceId)) continue;
    seenAnchorSources.add(liftedSource.sourceId);

    for (const group of readAnchorEvidence(liftedSource)) {
      if (!group.partitions.size) continue;
      const explicitKey = JSON.stringify([liftedSource.sourceId, group.ordinal]);
      const declared = explicitByKey.get(explicitKey);
      explicitByKey.delete(explicitKey);

      const resolved = resolveLiftedGroup(
        group,
        seedByPair,
        declared
          ? {
              seed: seedGroups[declared.seedOrdinal - 1]!,
              seedSource,
              liftedSource,
              ...(declared.evidenceLine !== undefined
                ? { evidenceLineText: evidenceLines[declared.evidenceLine - 1]!.raw }
                : {}),
              description:
                declared.evidenceLine !== undefined && mappingEvidenceSource
                  ? `External group correspondence v1 (${mappingEvidenceSource.sourceId}, line ${declared.evidenceLine}): ${declared.justification}`
                  : `Explicit group correspondence v1: ${declared.justification}`,
            }
          : undefined,
      );

      const { groupId } = group.ref;
      if (resolved.kind === "invalid") {
        diagnostics.push(invalidOption("explicitMappings", resolved.message));
        continue;
      }
      if (resolved.kind === "ambiguous") {
        const affected = blocks.filter((block) =>
          group.partitions.has(seqPairKey(block.query.sequence, block.subject.sequence)),
        );
        for (const block of affected) {
          block.membershipCoverage = "partial";
        }
        diagnostics.push({
          severity: "warning",
          code: "ambiguous-lifted-group",
          sourceId: liftedSource.sourceId,
          groupId,
          blockIds: affected.map(({ id }) => id),
          message: resolved.message,
        });
        continue;
      }

      const targets = partitionsBySeed.get(resolved.seed)!;
      for (const [sequencePair, evidence] of group.partitions) {
        const block = targets.get(sequencePair);
        if (!block) {
          const { query, subject } = evidence[0]!.endpoints;
          diagnostics.push({
            severity: "warning",
            code: "unassigned-lifted-partition",
            sourceId: liftedSource.sourceId,
            groupId,
            message: "Verified seed group has no matching sequence partition.",
            sequencePair: { query: query.sequence, subject: subject.sequence },
          });
          continue;
        }
        sourceMappings.push({
          id: mcscanId("mapping", groupId, block.id),
          sourceGroup: group.ref,
          blockIds: [block.id],
          basis: resolved.basisFor(sequencePair),
        });
        if (!block.sourceIds.includes(liftedSource.sourceId)) {
          block.sourceIds.push(liftedSource.sourceId);
        }
        if (
          declared &&
          declared.evidenceLine !== undefined &&
          mappingEvidenceSource &&
          !block.sourceIds.includes(mappingEvidenceSource.sourceId)
        ) {
          block.sourceIds.push(mappingEvidenceSource.sourceId);
        }
        addSupport(block, evidence);
      }
    }
  }

  if (explicitByKey.size > 0) {
    diagnostics.push(
      invalidOption("explicitMappings", "A declared lifted source group is absent or empty."),
    );
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, diagnostics };
  }

  const memberships = [...supportByBlock.values()]
    .flatMap((entries) => [...entries.values()])
    .filter((m) => eligibleBlockIds.has(m.blockId));

  const keptBlocks = blocks.filter((b) => eligibleBlockIds.has(b.id));
  const keptMappings = sourceMappings.flatMap((m) => {
    const blockIds = m.blockIds.filter((id) => eligibleBlockIds.has(id));
    return blockIds.length ? [{ ...m, blockIds }] : [];
  });

  const assembliesMap = new Map<string, GenomeAssembly>();
  for (const side of SIDES) {
    const role = input[side];
    if (!assembliesMap.has(role.assemblyId)) {
      assembliesMap.set(role.assemblyId, {
        id: role.assemblyId,
        ...(role.assemblyLabel !== undefined ? { label: role.assemblyLabel } : {}),
        accession: role.assemblyAccession ?? null,
      });
    }
  }

  const annotationSetsMap = new Map<string, AnnotationSet>();
  for (const side of SIDES) {
    const role = input[side];
    const id = roleAnnotationSetIds[side];
    if (!annotationSetsMap.has(id)) {
      annotationSetsMap.set(id, {
        id,
        assemblyId: role.assemblyId,
        ...(role.annotationSetLabel !== undefined ? { label: role.annotationSetLabel } : {}),
        version: role.annotationSetVersion ?? null,
      });
    }
  }

  const transformOptions: { [key: string]: JsonValue } = {
    minimumContainedFeaturesPerSide: minimum,
    scoreDefinitionId: scoreDef?.id ?? null,
    scoreDirection: scoreDef?.direction ?? null,
    explicitMappingCount: (input.explicitMappings ?? []).length,
  };

  const revision =
    input.revision ??
    `mcscan:${sha256Utf8(
      JSON.stringify({
        datasetId: input.datasetId,
        sourceIds: sources.map(({ id }) => id),
        comparison,
        minimum,
        scoreDefinition: scoreDef,
        explicitMappings: input.explicitMappings ?? [],
        sequenceLengths: [...sequenceRows.values()].map(({ assemblyId, id, length }) => ({
          assemblyId,
          id,
          length,
        })),
        featureKinds: {
          query: input.query.featureKind ?? "unknown",
          subject: input.subject.featureKind ?? "unknown",
        },
        assemblies: [...assembliesMap.values()],
        annotationSets: [...annotationSetsMap.values()],
      }),
    ).slice(0, 16)}`;

  const dataset: SyntenyDataset = {
    schemaVersion: "0.1.0",
    datasetId: input.datasetId,
    revision,
    coordinateSystem: "zero-based-half-open",
    comparison,
    assemblies: [...assembliesMap.values()],
    sequences: [...sequenceRows.values()],
    annotationSets: [...annotationSetsMap.values()],
    features: [...features.values()],
    anchorPairs: [...pairs.values()],
    observations,
    blocks: keptBlocks,
    memberships,
    sources,
    sourceGroups,
    sourceMappings: keptMappings,
    scoreDefinitions: scoreDef ? [scoreDef] : [],
    provenance: {
      sourceIds: sources.map(({ id }) => id),
      transformations: [
        {
          name: "@synvista/mcscan",
          version: MCSCAN_CONVERTER_VERSION,
          inputSourceIds: sources.map(({ id }) => id),
          options: transformOptions,
          description:
            "Host-neutral MCscan BED/anchors conversion with exact BigInt orientation and shared-pairs lifted-group mapping.",
        },
      ],
    },
  };

  return { ok: true, dataset, diagnostics };
}
