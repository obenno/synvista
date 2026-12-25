// Deterministic teaching data. Each module has its own assemblies and annotations.
function comparison(view, label, queryLengths, subjectLengths) {
  const datasetId = `gallery-${view}`;
  const sourceIds = [datasetId];
  const role = (side, lengths) => ({
    assemblyId: `${view}-${side}`,
    annotationSetId: `${view}-${side}-genes`,
    sequenceIds: Object.keys(lengths),
  });
  const query = role("query", queryLengths);
  const subject = role("subject", subjectLengths);
  const roles = [query, subject];
  return {
    schemaVersion: "0.1.0",
    datasetId,
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: { query, subject },
    assemblies: roles.map(({ assemblyId }) => ({ id: assemblyId, accession: null })),
    sequences: roles.flatMap(({ assemblyId, sequenceIds }, i) =>
      sequenceIds.map((id) => ({
        assemblyId,
        id,
        length: (i ? subjectLengths : queryLengths)[id],
      })),
    ),
    annotationSets: roles.map(({ annotationSetId, assemblyId }) => ({
      id: annotationSetId,
      assemblyId,
      version: null,
    })),
    features: [],
    anchorPairs: [],
    observations: [],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: datasetId,
        kind: "synthetic",
        label,
        uri: null,
        sha256: null,
        producer: { name: "SynVista gallery", version: "1" },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds, transformations: [] },
  };
}

function span(role, sequenceId, start, end) {
  return { sequence: { assemblyId: role.assemblyId, sequenceId }, start, end };
}

function gene(data, role, id, region, strand) {
  const { annotationSetId } = role;
  data.features.push({ annotationSetId, id, ...region, kind: "gene", strand });
  return { annotationSetId, featureId: id };
}

function pair(data, id, query, subject, blockId) {
  const observationId = `obs-${id}`;
  data.anchorPairs.push({ id, query, subject });
  data.observations.push({
    id: observationId,
    pairId: id,
    sourceId: data.datasetId,
    sourceGroup: null,
    sourceRecord: id,
    tags: ["synthetic"],
    scores: [],
  });
  if (blockId) data.memberships.push({ blockId, pairId: id, observationIds: [observationId] });
}

// Supply ascending bounds (kb). Reverse both order and strand on an inverted segment.
function declareBlock(data, id, q, s, reverse = false) {
  const region = (role, [sequenceId, start, end]) =>
    span(role, sequenceId, start * 1000, end * 1000);
  const { query, subject } = data.comparison;
  const top = region(query, q);
  const bottom = region(subject, s);
  data.blocks.push({
    id,
    query: top,
    subject: bottom,
    membershipCoverage: "complete",
    orientation: reverse ? "reverse" : "forward",
    sourceIds: [data.datasetId],
    metrics: [],
  });
  return { top, bottom };
}

function block(data, id, q, s, count, reverse = false, halfWidth = 750) {
  const { query, subject } = data.comparison;
  const { top, bottom } = declareBlock(data, id, q, s, reverse);
  const locus = (track, i) => {
    const center = track.start + Math.round(((i + 0.5) * (track.end - track.start)) / count);
    return { sequence: track.sequence, start: center - halfWidth, end: center + halfWidth };
  };
  for (let i = 0; i < count; i++) {
    const key = `${id}-${i + 1}`;
    const strand = i % 2 ? "reverse" : "forward";
    const opposite = i % 2 ? "forward" : "reverse";
    pair(
      data,
      key,
      gene(data, query, `q-${key}`, locus(top, i), strand),
      gene(
        data,
        subject,
        `s-${key}`,
        locus(bottom, reverse ? count - 1 - i : i),
        reverse ? opposite : strand,
      ),
      id,
    );
  }
}

function parallel() {
  const data = comparison(
    "parallel",
    "An inversion between conserved flanks",
    { Q1: 12_000_000, Q2: 7_000_000 },
    { S1: 12_000_000, S2: 7_000_000 },
  );
  block(data, "left", ["Q1", 400, 3600], ["S1", 600, 4400], 6);
  block(data, "inversion", ["Q1", 4000, 8000], ["S1", 4800, 8800], 8, true);
  block(data, "right", ["Q1", 8500, 11500], ["S1", 9100, 11800], 5);
  block(data, "upper", ["Q2", 200, 1700], ["S2", 100, 1300], 3);
  block(data, "middle", ["Q2", 2400, 4800], ["S2", 1700, 4000], 4);
  block(data, "lower", ["Q2", 5300, 6800], ["S2", 4500, 6500], 3);
  return data;
}

function circular() {
  const data = comparison(
    "circular",
    "Two exchanged chromosome ends",
    { Q1: 9_000_000, Q2: 7_000_000, Q3: 5_000_000 },
    { S3: 5_000_000, S2: 7_000_000, S1: 9_000_000 },
  );
  block(data, "Q1-S1", ["Q1", 300, 5200], ["S1", 300, 5200], 9);
  block(data, "Q1-S2", ["Q1", 5500, 8800], ["S2", 3500, 6800], 7);
  block(data, "Q2-S2", ["Q2", 200, 3200], ["S2", 200, 3200], 6);
  block(data, "Q2-S1", ["Q2", 3500, 6800], ["S1", 5500, 8800], 7, true);
  block(data, "Q3-S3", ["Q3", 300, 4700], ["S3", 300, 4700], 8);
  return data;
}

function density() {
  const data = comparison(
    "density",
    "Anchor pairs across a chromosome with a central gap",
    { Q: 4_800_000 },
    { S: 4_800_000 },
  );
  addGap(data);
  return data;
}

function addGap(data, blockId) {
  const counts = [
    2, 4, 6, 5, 3, 4, 7, 11, 13, 18, 14, 11, 9, 6, 7, 4, 3, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 1, 2, 5,
    8, 9, 6, 3, 2, 1, 3, 7, 6, 9, 14, 16, 11, 8, 4, 3, 4, 2,
  ];
  const { query, subject } = data.comparison;
  counts.forEach((n, bin) => {
    // Retain annotations even in bins without anchor pairs.
    if (!n) {
      const start = bin * 100_000 + 50_000;
      gene(data, query, `unmatched-${bin}`, span(query, "Q", start, start + 2100), "forward");
    }
    for (let i = 0; i < n; i++) {
      const start = bin * 100_000 + Math.floor(((i + 0.5) * 100_000) / n);
      const strand = i % 2 ? "reverse" : "forward";
      const key = `${bin}-${i}`;
      pair(
        data,
        key,
        gene(data, query, `q${key}`, span(query, "Q", start, start + 2100), strand),
        gene(data, subject, `s${key}`, span(subject, "S", start + 100, start + 2050), strand),
        blockId,
      );
    }
  });
}

function linked() {
  const data = comparison(
    "linked",
    "Three blocks with a gap in anchor coverage and an inversion",
    { Q: 7_800_000 },
    { S: 7_800_000 },
  );
  const { query, subject } = data.comparison;
  declareBlock(data, "gap", ["Q", 0, 4800], ["S", 0, 4800]);
  addGap(data, "gap");

  // Start offsets in kb. Some genes share a 25 kb bin; some have no partner.
  const offsets = [
    8, 60, 77, 95, 185, 209, 271, 307, 360, 420, 453, 468, 485, 556, 610, 629, 661, 730, 813, 851,
    867, 904, 953, 969, 1025, 1070, 1102, 1170,
  ];
  declareBlock(data, "inversion", ["Q", 5000, 6200], ["S", 5000, 6200], true);
  offsets.forEach((offset, i) => {
    const start = 5_000_000 + offset * 1000;
    const strand = i % 2 ? "reverse" : "forward";
    const q = gene(data, query, `q${i + 1}`, span(query, "Q", start, start + 12_000), strand);
    if (i % 7 === 3) return;
    const end = 6_200_000 - offset * 1000;
    const s = gene(
      data,
      subject,
      `s${i + 1}`,
      span(subject, "S", end - 12_000, end),
      i % 2 ? "forward" : "reverse",
    );
    pair(data, `inv-${i + 1}`, q, s, "inversion");
  });
  block(data, "flank", ["Q", 6400, 7600], ["S", 6370, 7490], 18, false, 13_000);
  return data;
}

function micro() {
  const data = comparison(
    "micro",
    "Gene order around an unmatched annotation",
    { Q: 60_000 },
    { S: 60_000 },
  );
  const { query, subject } = data.comparison;
  // D has no subject counterpart. G and H have the opposite order and strands.
  for (const [id, q, s, length, strand, other = strand] of [
    ["A", 1500, 2000, 4300, "forward"],
    ["B", 7900, 8100, 5100, "reverse"],
    ["C", 16100, 14900, 3900, "forward"],
    ["D", 22300, null, 4500, "forward"],
    ["E", 29300, 22800, 5700, "reverse"],
    ["F", 37500, 32200, 4400, "forward"],
    ["G", 44300, 51800, 4900, "forward", "reverse"],
    ["H", 51900, 42700, 5300, "reverse", "forward"],
  ]) {
    const top = gene(data, query, id, span(query, "Q", q, q + length), strand);
    if (s !== null)
      pair(
        data,
        `pair-${id}`,
        top,
        gene(data, subject, id.toLowerCase(), span(subject, "S", s, s + length), other),
      );
  }
  return data;
}

function dotplot() {
  const data = comparison(
    "dotplot",
    "Two rising diagonals and an inverted segment",
    { Q1: 3_000_000, Q2: 3_000_000 },
    { S1: 3_000_000, S2: 3_000_000 },
  );
  block(data, "first", ["Q1", 100, 2800], ["S1", 100, 2800], 75);
  block(data, "before", ["Q2", 100, 900], ["S2", 100, 900], 20);
  block(data, "reverse", ["Q2", 1000, 2000], ["S2", 1000, 2000], 25, true);
  block(data, "after", ["Q2", 2100, 2900], ["S2", 2100, 2900], 20);
  return data;
}

export const datasets = { parallel, micro, linked, dotplot, circular, density };
