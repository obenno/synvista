export const seed = 0x51ab29;
export function random(initial = seed) {
  let state = initial >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}
export function fixture(count, initial = seed) {
  const rand = random(initial);
  const half = Math.floor(count / 2);
  const perSequence = Math.ceil(half / 4);
  const length = perSequence * 100 + 20000;
  const d = {
    fixtureProfile: "query-bench-1",
    schemaVersion: "0.1.0",
    datasetId: "synthetic",
    revision: String(initial),
    coordinateSystem: "zero-based-half-open",
    comparison: {},
    assemblies: [],
    sequences: [],
    annotationSets: [],
    features: [],
    anchorPairs: [],
    options: { seed: initial, nested: [null, true, { label: "δ\ud800" }] },
  };
  for (const side of ["query", "subject"]) {
    d.assemblies.push({ id: side, accession: null });
    d.annotationSets.push({ id: side, assemblyId: side, version: null });
    d.comparison[side] = {
      assemblyId: side,
      annotationSetId: side,
      sequenceIds: ["c2", "c0", "c3", "c1"],
    };
    for (let s = 0; s < 4; s++) d.sequences.push({ assemblyId: side, id: `c${s}`, length });
    for (let i = 0; i < half; i++) {
      const start = Math.floor(i / 4) * 100 + Math.floor(rand() * 20);
      const span = i % 997 === 0 ? 10000 : 1 + Math.floor(rand() * 90);
      d.features.push({
        annotationSetId: side,
        id: `f${i}`,
        sequence: { assemblyId: side, sequenceId: `c${i % 4}` },
        start,
        end: start + span,
        kind: "gene",
        strand: "unknown",
      });
    }
  }
  for (let i = 0; i < half; i++) {
    if (i % 11 === 0) continue; // Genuine unmatched features.
    d.anchorPairs.push({
      id: `p${i}`,
      query: { annotationSetId: "query", featureId: `f${i}` },
      subject: { annotationSetId: "subject", featureId: `f${i}` },
    });
    if (i % 17 === 0 && i + 4 < half)
      d.anchorPairs.push({
        id: `a${i}`,
        query: { annotationSetId: "query", featureId: `f${i}` },
        subject: { annotationSetId: "subject", featureId: `f${i + 4}` },
      });
  }
  // Input order deliberately differs from genomic order; pair order stays canonical.
  for (let i = d.features.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [d.features[i], d.features[j]] = [d.features[j], d.features[i]];
  }
  return d;
}
export function requests(d, kind, count = 120, initial = seed + 1) {
  const rand = random(initial);
  const length = d.sequences[0].length;
  const width =
    kind === "sparse"
      ? 2000
      : kind === "medium"
        ? Math.max(2000, Math.floor((length - 20000) * 0.01))
        : Math.floor((length - 20000) * 0.5);
  return Array.from({ length: count }, (_, i) => {
    const start = Math.floor(rand() * Math.max(1, length - 20000 - width));
    const seq = `c${i % 4}`;
    return {
      query: { sequence: { assemblyId: "query", sequenceId: seq }, start, end: start + width },
      subject: {
        sequence: { assemblyId: "subject", sequenceId: seq },
        start: start + 7,
        end: start + width + 7,
      },
      queryMode: i % 2 ? "overlap" : "contained",
      subjectMode: i % 3 ? "contained" : "overlap",
    };
  });
}
export function checksum(result) {
  let hash = 2166136261;
  const feed = (text) => {
    for (let i = 0; i < text.length; i++)
      hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
    hash = Math.imul(hash ^ 255, 16777619) >>> 0;
  };
  for (const rows of [result.queryFeatures, result.subjectFeatures, result.anchorPairs]) {
    feed(String(rows.length));
    for (const row of rows) feed(row.id);
  }
  return hash;
}
