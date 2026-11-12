/** Slow independent reference outputs: no implementation/consumer imports or private storage. */
export function expectedConsumers(rows) {
  function digest(values) {
    let hash = 2166136261n;
    for (const value of values) {
      const text = `${typeof value}:${Object.is(value, -0) ? "-0" : String(value)}`;
      for (let i = 0; i <= text.length; i++) {
        const unit = i === text.length ? 65536 : text.charCodeAt(i);
        hash = BigInt.asUintN(32, (hash ^ BigInt(unit)) * 16777619n);
      }
    }
    return Number(hash);
  }
  const header = [rows.datasetId, rows.revision, rows.queryMode, rows.subjectMode];
  const feature = (row) => [
    row.annotationSetId,
    row.id,
    row.sequence.assemblyId,
    row.sequence.sequenceId,
    row.start,
    row.end,
    row.kind,
    row.strand,
    row.label,
  ];
  const pair = (row) => [
    row.id,
    row.query.annotationSetId,
    row.query.featureId,
    row.subject.annotationSetId,
    row.subject.featureId,
  ];
  const counts = [rows.queryFeatures.length, rows.subjectFeatures.length, rows.anchorPairs.length];
  let state = 0x5eed1234;
  const inspectionInput = [...header];
  const positions = [];
  const inspected = [rows.queryFeatures, rows.subjectFeatures, rows.anchorPairs].map(
    (collection, role) => {
      const selected = [];
      positions.push(selected);
      inspectionInput.push(collection.length);
      const records = [];
      for (let i = 0; collection.length && i < 4; i++) {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        const index = Math.floor(((state >>> 0) * collection.length) / 2 ** 32);
        selected.push(index);
        records.push(collection[index]);
        inspectionInput.push(
          index,
          ...(role === 2 ? pair(collection[index]) : feature(collection[index])),
        );
      }
      return records;
    },
  );
  const geometry = (row) => [
    row.start,
    row.end,
    row.end - row.start,
    row.start + (row.end - row.start) / 2,
  ];
  const q = rows.queryFeatures.map(geometry);
  const s = rows.subjectFeatures.map(geometry);
  const endpoints = rows.anchorPairs.map((p) => [
    rows.queryFeatures.findIndex(
      (f) => f.annotationSetId === p.query.annotationSetId && f.id === p.query.featureId,
    ),
    rows.subjectFeatures.findIndex(
      (f) => f.annotationSetId === p.subject.annotationSetId && f.id === p.subject.featureId,
    ),
  ]);
  const links = endpoints.map(([qi, si]) => [q[qi][3], s[si][3], s[si][3] - q[qi][3]]);
  const coordinateInput = [
    ...header,
    q.length,
    ...q.flat(),
    s.length,
    ...s.flat(),
    endpoints.length,
  ];
  endpoints.forEach((endpoints, i) => coordinateInput.push(...endpoints, ...links[i]));
  return {
    count: {
      queryFeatures: counts[0],
      subjectFeatures: counts[1],
      anchorPairs: counts[2],
      checksum: digest(counts),
    },
    inspect: {
      positions: { query: positions[0], subject: positions[1], pairs: positions[2] },
      queryFeatures: inspected[0],
      subjectFeatures: inspected[1],
      anchorPairs: inspected[2],
      checksum: digest(inspectionInput),
    },
    coordinates: {
      query: new Float64Array(q.flat()),
      subject: new Float64Array(s.flat()),
      pairEndpoints: new Uint32Array(endpoints.flat()),
      pairGeometry: new Float64Array(links.flat()),
      outputBytes: (q.length + s.length) * 32 + endpoints.length * 32,
      checksum: digest(coordinateInput),
    },
    "full-rows": {
      rows,
      consumedRows: counts.reduce((a, b) => a + b, 0),
      checksum: digest([
        ...header,
        q.length,
        ...rows.queryFeatures.flatMap(feature),
        s.length,
        ...rows.subjectFeatures.flatMap(feature),
        endpoints.length,
        ...rows.anchorPairs.flatMap(pair),
      ]),
    },
  };
}
