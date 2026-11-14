// Intentionally unindexed independent S1 selection oracle. No core imports.
export function oracleRegions(data, request) {
  const collect = (side) =>
    data.features
      .filter(
        (f) =>
          f.annotationSetId === data.comparison[side].annotationSetId &&
          f.sequence.assemblyId === request[side].sequence.assemblyId &&
          f.sequence.sequenceId === request[side].sequence.sequenceId &&
          (request[`${side}Mode`] === "overlap"
            ? Math.max(f.start, request[side].start) < Math.min(f.end, request[side].end)
            : request[side].start <= f.start && f.end <= request[side].end),
      )
      .sort(
        (a, b) =>
          data.comparison[side].sequenceIds.indexOf(a.sequence.sequenceId) -
            data.comparison[side].sequenceIds.indexOf(b.sequence.sequenceId) ||
          a.start - b.start ||
          a.end - b.end ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
  const queryFeatures = collect("query"),
    subjectFeatures = collect("subject");
  // Input-only membership sets keep this full scan practical at capacity. Arrays
  // below borrow original rows; no candidate indexes or cloned canonical mirror.
  const endpoints = (rows) => {
    const sets = new Map();
    for (const f of rows) {
      if (!sets.has(f.annotationSetId)) sets.set(f.annotationSetId, new Set());
      sets.get(f.annotationSetId).add(f.id);
    }
    return sets;
  };
  const q = endpoints(queryFeatures),
    s = endpoints(subjectFeatures);
  const pairs = data.anchorPairs.filter(
    (p) =>
      q.get(p.query.annotationSetId)?.has(p.query.featureId) &&
      s.get(p.subject.annotationSetId)?.has(p.subject.featureId),
  );
  const pairIds = new Set(pairs.map((p) => p.id));
  return {
    datasetId: data.datasetId,
    revision: data.revision,
    queryMode: request.queryMode ?? "contained",
    subjectMode: request.subjectMode ?? "contained",
    queryFeatures,
    subjectFeatures,
    pairs,
    observations: data.observations.filter((o) => pairIds.has(o.pairId)),
  };
}

const ordered = (data, side, rows) =>
  [...rows].sort(
    (a, b) =>
      data.comparison[side].sequenceIds.indexOf(a.sequence.sequenceId) -
        data.comparison[side].sequenceIds.indexOf(b.sequence.sequenceId) ||
      a.start - b.start ||
      a.end - b.end ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
const endpoint = (data, ref) =>
  data.features.find((f) => f.annotationSetId === ref.annotationSetId && f.id === ref.featureId);

export function oracleBlock(data, id) {
  const block = data.blocks.find((b) => b.id === id);
  const memberships = data.memberships.filter((m) => m.blockId === id);
  const pairs = data.anchorPairs.filter((p) => memberships.some((m) => m.pairId === p.id));
  const observations = data.observations.filter((o) =>
    memberships.some((m) => m.observationIds.includes(o.id)),
  );
  const features = (side) =>
    ordered(
      data,
      side,
      data.features.filter((f) =>
        pairs.some(
          (p) => p[side].annotationSetId === f.annotationSetId && p[side].featureId === f.id,
        ),
      ),
    );
  const relation = (feature, region) =>
    feature.start >= region.start && feature.end <= region.end
      ? "contained"
      : Math.max(feature.start, region.start) < Math.min(feature.end, region.end)
        ? "overlapping"
        : "outside";
  return {
    datasetId: data.datasetId,
    revision: data.revision,
    block,
    membershipCoverage: block.membershipCoverage,
    memberships,
    pairs,
    observations,
    queryFeatures: features("query"),
    subjectFeatures: features("subject"),
    relations: memberships.map((m) => {
      const pair = data.anchorPairs.find((p) => p.id === m.pairId);
      return {
        pairId: pair.id,
        query: relation(endpoint(data, pair.query), block.query),
        subject: relation(endpoint(data, pair.subject), block.subject),
      };
    }),
  };
}

export function oracleSummary(data) {
  const span = (rows) =>
    rows.length
      ? rows.reduce(
          (e, r) => ({
            start: Math.min(e.start, r.start),
            end: Math.max(e.end, r.end),
          }),
          { start: Infinity, end: -Infinity },
        )
      : null;
  const role = (side) =>
    data.comparison[side].sequenceIds.map((sequenceId) => {
      const assemblyId = data.comparison[side].assemblyId;
      const sequence = data.sequences.find(
        (s) => s.assemblyId === assemblyId && s.id === sequenceId,
      );
      const features = data.features.filter(
        (f) =>
          f.annotationSetId === data.comparison[side].annotationSetId &&
          f.sequence.assemblyId === assemblyId &&
          f.sequence.sequenceId === sequenceId,
      );
      const blocks = data.blocks
        .map((b) => b[side])
        .filter(
          (r) => r.sequence.assemblyId === assemblyId && r.sequence.sequenceId === sequenceId,
        );
      const observedExtent = span(features),
        dataExtent = span([...features, ...blocks]);
      return {
        sequence: { assemblyId, sequenceId },
        length: sequence.length,
        observedExtent,
        dataExtent,
        displayDomain: sequence.length === null ? dataExtent : { start: 0, end: sequence.length },
        extentBasis:
          sequence.length !== null ? "full-length" : dataExtent ? "data-extent" : "unavailable",
        featureCount: features.length,
      };
    });
  const counts = (field, values) =>
    Object.fromEntries(values.map((v) => [v, data.blocks.filter((b) => b[field] === v).length]));
  return {
    datasetId: data.datasetId,
    revision: data.revision,
    counts: {
      features: data.features.length,
      pairs: data.anchorPairs.length,
      observations: data.observations.length,
      blocks: data.blocks.length,
      memberships: data.memberships.length,
    },
    orientationCounts: counts("orientation", ["forward", "reverse", "unknown"]),
    coverageCounts: counts("membershipCoverage", ["complete", "partial", "unavailable"]),
    query: role("query"),
    subject: role("subject"),
  };
}

export function oracleDetail(data, request) {
  const region = oracleRegions(data, request);
  const feature = ({ label: _label, ...row }) => row;
  return {
    datasetId: data.datasetId,
    revision: data.revision,
    queryFeatures: region.queryFeatures.map(feature),
    subjectFeatures: region.subjectFeatures.map(feature),
    pairs: region.pairs.map((p) => ({
      id: p.id,
      query: feature(endpoint(data, p.query)),
      subject: feature(endpoint(data, p.subject)),
      observationIds: data.observations.filter((o) => o.pairId === p.id).map((o) => o.id),
    })),
    observations: region.observations,
  };
}
