/** Additional independent reference, never imports candidate code. Original BigInt
 * reference stays unchanged. Nested exact-ID maps remove quadratic endpoint scans;
 * streaming BigInt FNV avoids large scalar/string temporary arrays. */
export function scalableConsumers(rows) {
  const digest = () => {
    let h = 2166136261n;
    return {
      feed(value) {
        const text = `${typeof value}:${Object.is(value, -0) ? "-0" : String(value)}`;
        for (let i = 0; i <= text.length; i++)
          h =
            ((h ^ BigInt(i === text.length ? 65536 : text.charCodeAt(i))) * 16777619n) &
            0xffffffffn;
      },
      value: () => Number(h),
    };
  };
  const header = (d) => {
    for (const v of [rows.datasetId, rows.revision, rows.queryMode, rows.subjectMode]) d.feed(v);
  };
  const feature = (d, r) => {
    for (const v of [
      r.annotationSetId,
      r.id,
      r.sequence.assemblyId,
      r.sequence.sequenceId,
      r.start,
      r.end,
      r.kind,
      r.strand,
      r.label,
    ])
      d.feed(v);
  };
  const pair = (d, r) => {
    for (const v of [
      r.id,
      r.query.annotationSetId,
      r.query.featureId,
      r.subject.annotationSetId,
      r.subject.featureId,
    ])
      d.feed(v);
  };
  const collections = [rows.queryFeatures, rows.subjectFeatures, rows.anchorPairs];
  const countDigest = digest();
  for (const collection of collections) countDigest.feed(collection.length);
  const count = {
    queryFeatures: collections[0].length,
    subjectFeatures: collections[1].length,
    anchorPairs: collections[2].length,
    checksum: countDigest.value(),
  };
  const inspectDigest = digest();
  header(inspectDigest);
  let state = 0x5eed1234;
  const positions = [],
    selected = [];
  for (let role = 0; role < 3; role++) {
    const collection = collections[role],
      indexes = [],
      records = [];
    inspectDigest.feed(collection.length);
    for (let i = 0; collection.length && i < 4; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const index = Math.floor(((state >>> 0) * collection.length) / 4294967296);
      indexes.push(index);
      records.push(collection[index]);
      inspectDigest.feed(index);
      (role === 2 ? pair : feature)(inspectDigest, collection[index]);
    }
    positions.push(indexes);
    selected.push(records);
  }
  const inspect = {
    positions: { query: positions[0], subject: positions[1], pairs: positions[2] },
    queryFeatures: selected[0],
    subjectFeatures: selected[1],
    anchorPairs: selected[2],
    checksum: inspectDigest.value(),
  };
  const coordinateDigest = digest();
  header(coordinateDigest);
  const maps = [],
    geometries = [];
  for (const collection of collections.slice(0, 2)) {
    const map = new Map(),
      geometry = new Float64Array(collection.length * 4);
    coordinateDigest.feed(collection.length);
    for (let i = 0; i < collection.length; i++) {
      const r = collection[i];
      let ids = map.get(r.annotationSetId);
      if (!ids) map.set(r.annotationSetId, (ids = new Map()));
      ids.set(r.id, i);
      const width = r.end - r.start;
      const values = [r.start, r.end, width, r.start + width / 2];
      for (let j = 0; j < 4; j++) {
        geometry[4 * i + j] = values[j];
        coordinateDigest.feed(values[j]);
      }
    }
    maps.push(map);
    geometries.push(geometry);
  }
  coordinateDigest.feed(collections[2].length);
  const pairEndpoints = new Uint32Array(count.anchorPairs * 2);
  const pairGeometry = new Float64Array(count.anchorPairs * 3);
  for (let i = 0; i < collections[2].length; i++) {
    const r = collections[2][i];
    const q = maps[0].get(r.query.annotationSetId)?.get(r.query.featureId);
    const s = maps[1].get(r.subject.annotationSetId)?.get(r.subject.featureId);
    if (q === undefined || s === undefined) throw new Error("Reference endpoint missing");
    pairEndpoints[2 * i] = q;
    pairEndpoints[2 * i + 1] = s;
    const a = geometries[0][q * 4 + 3],
      b = geometries[1][s * 4 + 3];
    pairGeometry[3 * i] = a;
    pairGeometry[3 * i + 1] = b;
    pairGeometry[3 * i + 2] = b - a;
    for (const v of [q, s, a, b, b - a]) coordinateDigest.feed(v);
  }
  const fullDigest = digest();
  header(fullDigest);
  for (let role = 0; role < 3; role++) {
    fullDigest.feed(collections[role].length);
    for (const row of collections[role]) (role === 2 ? pair : feature)(fullDigest, row);
  }
  return {
    count,
    inspect,
    coordinates: {
      query: geometries[0],
      subject: geometries[1],
      pairEndpoints,
      pairGeometry,
      outputBytes: 32 * (count.queryFeatures + count.subjectFeatures + count.anchorPairs),
      checksum: coordinateDigest.value(),
    },
    "full-rows": {
      rows,
      consumedRows: count.queryFeatures + count.subjectFeatures + count.anchorPairs,
      checksum: fullDigest.value(),
    },
  };
}
