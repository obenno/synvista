/** Deliberately independent literal filtering: no indexes, columns or kernel imports. */
export function oracle(d, request) {
  function select(side) {
    const role = d.comparison[side];
    const region = request[side];
    const mode = request[`${side}Mode`] ?? "contained";
    return d.features
      .filter(
        (f) =>
          f.annotationSetId === role.annotationSetId &&
          f.sequence.assemblyId === region.sequence.assemblyId &&
          f.sequence.sequenceId === region.sequence.sequenceId &&
          (mode === "contained"
            ? region.start <= f.start && f.end <= region.end
            : Math.max(f.start, region.start) < Math.min(f.end, region.end)),
      )
      .sort(
        (a, b) =>
          role.sequenceIds.indexOf(a.sequence.sequenceId) -
            role.sequenceIds.indexOf(b.sequence.sequenceId) ||
          a.start - b.start ||
          a.end - b.end ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
  }
  const queryFeatures = select("query");
  const subjectFeatures = select("subject");
  const q = new Set(queryFeatures.map((f) => JSON.stringify([f.annotationSetId, f.id])));
  const s = new Set(subjectFeatures.map((f) => JSON.stringify([f.annotationSetId, f.id])));
  return {
    datasetId: d.datasetId,
    revision: d.revision,
    queryMode: request.queryMode ?? "contained",
    subjectMode: request.subjectMode ?? "contained",
    queryFeatures,
    subjectFeatures,
    anchorPairs: d.anchorPairs.filter(
      (p) =>
        q.has(JSON.stringify([p.query.annotationSetId, p.query.featureId])) &&
        s.has(JSON.stringify([p.subject.annotationSetId, p.subject.featureId])),
    ),
  };
}
