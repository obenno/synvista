import { planDataset, assertSeed } from "./benchmark-input.mjs";
// Full-schema deterministic synthetic input. Never a substitute for approved biological data.
export function generateDataset({ features = 10000, profile = "balanced", seed = 11 } = {}) {
  planDataset(features, profile); // Before any dataset allocation.
  assertSeed(seed);
  if (
    !Number.isSafeInteger(features) ||
    features < 200 ||
    features % 100 ||
    !["balanced", "evidence-heavy"].includes(profile) ||
    !Number.isSafeInteger(seed)
  )
    throw new Error("Use a multiple of 100 features >=200, named profile and integer seed");
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const half = features / 2,
    pairCount = features * (profile === "balanced" ? 0.5 : 1.5),
    observationsPerPair = profile === "balanced" ? 2 : 4;
  const blockCount = features * (profile === "balanced" ? 0.01 : 0.02),
    membershipCount = features * (profile === "balanced" ? 0.6 : 2);
  const sequence = Object.freeze({ assemblyId: "synthetic", sequenceId: "chr" }),
    queryRefs = Array.from({ length: half }, (_, i) =>
      Object.freeze({ annotationSetId: "q", featureId: `f${i}` }),
    ),
    subjectRefs = Array.from({ length: half }, (_, i) =>
      Object.freeze({ annotationSetId: "s", featureId: `f${i}` }),
    ),
    sourceGroups = {
      seed: Object.freeze({ sourceId: "seed", groupId: "g" }),
      lift: Object.freeze({ sourceId: "lift", groupId: "g" }),
    },
    emptyTags = Object.freeze([]),
    liftTags = Array.from({ length: 7 }, (_, i) => Object.freeze(["L", `tag${i}`])),
    scores = {
      seed: Array.from({ length: 7 }, (_, i) =>
        Object.freeze([
          Object.freeze({ raw: String(10 + i), definitionId: "score", numericValue: 10 + i }),
        ]),
      ),
      lift: Array.from({ length: 7 }, (_, i) =>
        Object.freeze([
          Object.freeze({ raw: `${10 + i}L`, definitionId: null, numericValue: null }),
        ]),
      ),
    },
    blockSourceIds = Object.freeze(["seed", "lift"]),
    metricSourceIds = Object.freeze(["seed"]);
  const data = {
    schemaVersion: "0.1.0",
    datasetId: `${profile}-${features}-${seed}`,
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "synthetic", annotationSetId: "q", sequenceIds: ["chr"] },
      subject: { assemblyId: "synthetic", annotationSetId: "s", sequenceIds: ["chr"] },
    },
    assemblies: [{ id: "synthetic", accession: null }],
    sequences: [{ assemblyId: "synthetic", id: "chr", length: half * 20 + 1000 }],
    annotationSets: [
      { id: "q", assemblyId: "synthetic", version: null },
      { id: "s", assemblyId: "synthetic", version: null },
    ],
    features: [],
    anchorPairs: [],
    observations: [],
    blocks: [],
    memberships: [],
    sources: ["seed", "lift"].map((id) => ({
      id,
      kind: "synthetic",
      label: `Generator ${id}`,
      uri: null,
      sha256: null,
      producer: { name: "CO full-schema generator", version: "1" },
    })),
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      {
        id: "score",
        name: "synthetic-score",
        description: "Explicit synthetic evidence only",
        units: null,
        direction: "higher",
      },
    ],
    provenance: {
      sourceIds: ["seed", "lift"],
      transformations: [
        {
          name: "CO generator",
          version: "1",
          inputSourceIds: ["seed", "lift"],
          options: {
            seed,
            profile,
            features,
            nested: { strings: ["😀", "\ud800", "__proto__"], unknown: null },
          },
          description: "Deterministic full-schema synthetic; not biological evidence",
        },
      ],
    },
  };
  for (const annotationSetId of ["q", "s"])
    for (let i = 0; i < half; i++) {
      const start = i * 20,
        length = random() < 0.03 ? 1000 : 1 + Math.floor(random() * 35);
      data.features.push({
        annotationSetId,
        id: `f${i}`,
        sequence,
        start,
        end: start + length,
        kind: i % 3 ? "gene" : "transcript",
        strand: ["forward", "reverse", "unknown"][i % 3],
        ...(i % 7 === 0 ? { label: `feature ${i} ${"x".repeat(i % 31)}` } : {}),
      });
    }
  for (let i = 0; i < pairCount; i++) {
    data.anchorPairs.push({
      id: `p${i}`,
      query: queryRefs[i % half],
      subject: subjectRefs[((i % half) + Math.floor(i / half)) % half],
    });
    for (let o = 0; o < observationsPerPair; o++) {
      const sourceId = o % 2 ? "lift" : "seed";
      data.observations.push({
        id: `o${i}-${o}`,
        pairId: `p${i}`,
        sourceId,
        sourceGroup: sourceGroups[sourceId],
        sourceRecord: String(i),
        tags: o % 2 ? liftTags[i % 7] : emptyTags,
        scores: scores[sourceId][i % 7],
      });
    }
  }
  for (let i = 0; i < blockCount; i++) {
    const start = i * 20;
    data.blocks.push({
      id: `b${i}`,
      query: { sequence, start, end: start + 100 },
      subject: { sequence, start, end: start + 100 },
      orientation: ["forward", "reverse", "unknown"][i % 3],
      membershipCoverage: i % 2 ? "partial" : "complete",
      sourceIds: blockSourceIds,
      metrics: [
        {
          name: "generator-block",
          value: i,
          description: "Synthetic marker",
          sourceIds: metricSourceIds,
        },
      ],
    });
  }
  const membershipObservationIds = Array.from({ length: pairCount }, (_, p) =>
    Object.freeze([`o${p}-0`, `o${p}-1`]),
  );
  for (let i = 0; i < membershipCount; i++) {
    const p = i % pairCount,
      b = (i + Math.floor(i / pairCount)) % blockCount;
    data.memberships.push({
      blockId: `b${b}`,
      pairId: `p${p}`,
      observationIds: membershipObservationIds[p],
    });
  }
  const mappedBlockIds = Object.freeze(data.blocks.map((b) => b.id));
  for (const sourceId of ["seed", "lift"]) {
    data.sourceGroups.push({ sourceId, id: "g", rawHeader: "# synthetic group", ordinal: 1 });
    data.sourceMappings.push({
      id: `map-${sourceId}`,
      sourceGroup: sourceGroups[sourceId],
      blockIds: mappedBlockIds,
      basis: {
        kind: "explicit",
        observationIds: [],
        description:
          "Generator directly declares sequence-compatible memberships; bounds remain independent",
      },
    });
  }
  return data;
}
export function generateRequests(data) {
  const size = data.features.length / 2,
    length = data.sequences[0].length;
  return Array.from({ length: 120 }, (_, i) => {
    const band = i % 4,
      width = band === 0 ? 1 : Math.max(1, Math.floor(size * [0, 0.001, 0.01, 0.25][band])) * 20;
    const start =
      band === 0
        ? length - 150 + i
        : ((Math.floor(i / 4) * 37) % Math.max(1, size - Math.ceil(width / 20))) * 20;
    return {
      query: {
        sequence: { assemblyId: "synthetic", sequenceId: "chr" },
        start,
        end: Math.min(length, start + width),
      },
      subject: {
        sequence: { assemblyId: "synthetic", sequenceId: "chr" },
        start: Math.max(0, start - (i % 3)),
        end: Math.min(length, start + width + (i % 3)),
      },
      queryMode: Math.floor(i / 4) % 2 ? "overlap" : "contained",
      subjectMode: Math.floor(i / 8) % 2 ? "overlap" : "contained",
    };
  });
}
export function inventory(data) {
  return Object.fromEntries(
    Object.entries(data)
      .filter(([, value]) => Array.isArray(value))
      .map(([key, value]) => [key, value.length]),
  );
}
