// Public-interface qualification, portable to installed Node/Bun/browser consumers.
// Expected literals come from the independent CO oracle plan; no candidate helper imports.
import { tiny, broad } from "../test/fixtures.mjs";
import { oracleRegions, oracleBlock, oracleSummary, oracleDetail } from "../test/oracle.mjs";
import { check, equal, unwrap, pixel, scale } from "./assert.mjs";

const plainScene = () => {
  const data = tiny();
  for (const key of [
    "features",
    "anchorPairs",
    "observations",
    "memberships",
    "blocks",
    "sourceMappings",
  ])
    data[key] = [];
  return data;
};
export function qualifyLiterals(core, options = {}) {
  // Reviewed T04 handwritten UTF-8 vector, MIT copyright 2026 obenno.
  // Independent Python hashlib + Node crypto digest pinned in oracle-plan.md.
  const canonicalBytes =
    '{"anchorPairs":[],"annotationSets":[{"assemblyId":"aq","id":"nq","version":null},{"assemblyId":"as","id":"ns","version":null}],"assemblies":[{"accession":null,"id":"aq"},{"accession":null,"id":"as"}],"blocks":[],"comparison":{"query":{"annotationSetId":"nq","assemblyId":"aq","sequenceIds":["chr1"]},"subject":{"annotationSetId":"ns","assemblyId":"as","sequenceIds":["chr1"]}},"coordinateSystem":"zero-based-half-open","datasetId":"example","features":[],"memberships":[],"observations":[],"provenance":{"sourceIds":["manual"],"transformations":[{"description":"unicode","inputSourceIds":[],"name":"x","options":{"10":"ten","2":"two","lone":"\\ud800","z":0,"𐀀":"𐀀","":"é"},"version":null}]},"revision":"r1","schemaVersion":"0.1.0","scoreDefinitions":[],"sequences":[{"assemblyId":"aq","id":"chr1","length":null},{"assemblyId":"as","id":"chr1","length":null}],"sourceGroups":[],"sourceMappings":[],"sources":[{"id":"manual","kind":"manual","label":"Hand supplied","producer":{"name":null,"version":null},"sha256":null,"uri":null}]}';
  const canonical = JSON.parse(canonicalBytes);
  canonical.provenance.transformations[0].options.z = -0;
  const fingerprint = unwrap(core.prepareDataset(canonical, options));
  equal(
    fingerprint.fingerprint,
    "6e93886cce9931049ceffc22820202d3fdc8f123ad87dc93fb52c2b20bdcaa6e",
    "independent literal SHA-256",
  );
  check(
    Object.is(unwrap(core.exportSnapshot(fingerprint)).provenance.transformations[0].options.z, -0),
    "fingerprint normalization preserves snapshot -0",
  );
  core.disposePrepared(fingerprint);
  const source = tiny(),
    p = unwrap(core.prepareDataset(source, options));
  equal(unwrap(core.summarizeDataset(p)), oracleSummary(source), "full independent summary");
  equal(unwrap(core.selectBlock(p, "b")), oracleBlock(source, "b"), "full independent block");
  equal(
    unwrap(core.buildRegionDetailTable(p, broad)).table,
    oracleDetail(source, broad),
    "full independent detail",
  );
  for (const bad of [
    { width: -1, height: 200 },
    { width: 100, height: 200, unexpected: 1 },
  ]) {
    const failure = core.layoutParallel(p, bad);
    check(
      !failure.ok &&
        Object.isFrozen(failure) &&
        Object.isFrozen(failure.diagnostics) &&
        Object.isFrozen(failure.diagnostics[0].path),
      "all layout diagnostics deeply immutable",
    );
  }
  const before = unwrap(core.selectRegions(p, broad));
  for (const request of [
    { ...broad, queryMode: null },
    { ...broad, query: { ...broad.query, end: 0 } },
  ])
    check(!core.selectRegions(p, request).ok, "invalid request rejects atomically");
  equal(unwrap(core.selectRegions(p, broad)), before, "recovery after invalid request");
  // Review-01: structural errors retain authority paths; semantic errors retain
  // API-specific codes after removing the redundant handwritten shape checks.
  for (const [result, code, path, message] of [
    [
      core.prepareDataset(source, { ownership: "other" }),
      "invalid-shape",
      ["ownership"],
      "Unexpected enum value.",
    ],
    [
      core.prepareDataset(source, { stores: { indexes: "other" } }),
      "invalid-shape",
      ["stores", "indexes"],
      "Unexpected enum value.",
    ],
    [
      core.prepareDataset(source, {
        ownership: "compact",
        detail: { coordinates: "rows", keys: "ordinal" },
      }),
      "invalid-options",
      [],
      "Nine-cell attribution retains rows; compact ownership is a separate comparison.",
    ],
    [
      core.selectRegions(p, { ...broad, queryMode: "other" }),
      "invalid-shape",
      ["queryMode"],
      "Unexpected enum value.",
    ],
    [
      core.countRegions(p, { ...broad, unexpected: true }),
      "invalid-shape",
      ["unexpected"],
      "Unknown field.",
    ],
    [
      core.selectRegions(p, { ...broad, query: { ...broad.query, end: 0 } }),
      "invalid-interval",
      ["query", "end"],
      "Region requires positive length.",
    ],
    [
      core.selectRegions(p, {
        ...broad,
        query: { ...broad.query, sequence: { assemblyId: "a", sequenceId: "missing" } },
      }),
      "role-mismatch",
      ["query", "sequence"],
      "Region sequence is absent from the role.",
    ],
    [
      core.layoutParallel(p, { width: -1, height: 200 }),
      "invalid-size",
      ["width"],
      "Dimensions/options must be finite nonnegative numbers.",
    ],
    [
      core.layoutParallel(p, { width: 232, height: 200, extra: true }),
      "invalid-shape",
      ["extra"],
      "Unknown field.",
    ],
    [
      core.layoutParallel(p, { width: 232, height: 200, visibleBlockIds: ["b", "b"] }),
      "invalid-filter",
      ["visibleBlockIds"],
      "Block filters require unique existing IDs.",
    ],
  ]) {
    equal(
      result,
      { ok: false, diagnostics: [{ code, severity: "error", path, message }] },
      "option diagnostic compatibility",
    );
    check(Object.isFrozen(result.diagnostics[0].path), "option diagnostics frozen");
  }
  // First reconstruction after owner release, sibling disposal, caller aliases/mutation.
  const retained = unwrap(core.selectRegionHandle(p, broad));
  const sibling = unwrap(core.selectRegionHandle(p, broad));
  const block = unwrap(core.selectBlockHandle(p, "b"));
  source.features[0].start = 999;
  source.observations[0].scores[0].raw = "mutated";
  source.provenance.transformations[0].options.nested.push("mutation");
  core.disposeSelection(sibling);
  core.disposeSelection(sibling);
  core.disposePrepared(p);
  core.disposePrepared(p);
  equal(unwrap(core.materializeSelection(retained)), before, "retained exact revision");
  equal(
    unwrap(core.materializeBlockSelection(block)),
    oracleBlock(tiny(), "b"),
    "first block reconstruction after disposal",
  );
  check(
    !core.materializeSelection(sibling).ok && !core.selectRegionHandle(p, broad).ok,
    "permanent disposal",
  );
  core.disposeSelection(retained);
  core.disposeSelection(block);
  check(
    Object.isFrozen(before.queryFeatures[0]) && Object.isFrozen(before.observations[0].scores),
    "returned values survive",
  );

  // Exact same-set self and swapped ordered pairs, independently scoped role counts.
  const self = plainScene();
  self.comparison.subject = { ...self.comparison.query };
  self.features = ["A", "B"].map((id, i) => ({ ...tiny().features[0], id, start: i, end: i + 1 }));
  self.anchorPairs = [
    ["self", "A", "A"],
    ["ab", "A", "B"],
    ["ba", "B", "A"],
  ].map(([id, q, s]) => ({
    id,
    query: { annotationSetId: "q", featureId: q },
    subject: { annotationSetId: "q", featureId: s },
  }));
  const sp = unwrap(core.prepareDataset(self, options)),
    request = { query: { ...broad.query, end: 2 }, subject: { ...broad.query, end: 2 } };
  equal(
    unwrap(core.selectRegions(sp, request)),
    oracleRegions(self, request),
    "exact self and swapped pairs",
  );
  equal(
    unwrap(core.countRegions(sp, request)),
    { queryFeatures: 2, subjectFeatures: 2, pairs: 3, observations: 0 },
    "self counts",
  );
  equal(unwrap(core.summarizeDataset(sp)), oracleSummary(self), "self summary");
  core.disposePrepared(sp);

  // Summary scalar accumulation must keep observed/data/full domains separate,
  // preserve signed zero, and leave empty role sequences unavailable.
  const extents = tiny();
  extents.features[1].start = -0;
  extents.blocks[0].query.end = 50;
  extents.sequences.push({ assemblyId: "a", id: "empty", length: null });
  extents.comparison.query.sequenceIds.push("empty");
  const ep = unwrap(core.prepareDataset(extents, options));
  const es = unwrap(core.summarizeDataset(ep));
  equal(es, oracleSummary(extents), "scalar summary preserves independent extents");
  equal(es.query[0].observedExtent, { start: -0, end: 14 }, "observed excludes blocks");
  equal(es.query[0].dataExtent, { start: -0, end: 50 }, "data includes blocks");
  equal(es.query[1].observedExtent, null, "empty observed");
  equal(es.query[1].dataExtent, null, "empty data");
  equal(es.query[1].displayDomain, null, "empty display");
  core.disposePrepared(ep);

  // Each uniqueness namespace and reference-array field is independently exercised.
  const duplicates = [
    "assemblies",
    "sequences",
    "annotationSets",
    "features",
    "anchorPairs",
    "observations",
    "blocks",
    "sources",
    "sourceGroups",
    "sourceMappings",
    "scoreDefinitions",
    "memberships",
  ];
  for (const collection of duplicates) {
    const data = tiny(),
      index = data[collection].length;
    data[collection].push(data[collection][0]);
    const result = core.validateDataset(data);
    check(!result.ok, `duplicate ${collection}`);
    const { message: _message, ...first } = result.diagnostics[0];
    equal(
      first,
      {
        code: "duplicate-id",
        severity: "error",
        path: [collection, index, collection === "memberships" ? "pairId" : "id"],
        record: {
          collection,
          index,
          ...(collection === "memberships" ? {} : { id: data[collection][0].id }),
        },
      },
      `duplicate ${collection} diagnostic`,
    );
  }
  const fields = [
    (d) => d.comparison.query.sequenceIds,
    (d) => d.blocks[0].sourceIds,
    (d) => d.blocks[0].metrics[0].sourceIds,
    (d) => d.memberships[0].observationIds,
    (d) => d.sourceMappings[0].blockIds,
    (d) => d.sourceMappings[0].basis.observationIds,
    (d) => d.provenance.sourceIds,
    (d) => d.provenance.transformations[0].inputSourceIds,
  ];
  for (const field of fields) {
    const data = tiny(),
      ids = field(data);
    ids.push(ids[0]);
    check(!core.validateDataset(data).ok, "duplicate reference array");
  }
  // Contradiction-free shared-pairs mappings compare pair sets, not raw scores.
  const mapped = tiny();
  mapped.sourceMappings[0].basis = {
    kind: "shared-pairs",
    observationIds: ["o1", "extra"],
    description: "same pair from seed and lift",
  };
  check(core.validateDataset(mapped).ok, "shared-pairs positive");
  mapped.sourceMappings[0].basis.observationIds.push("alternative");
  check(!core.validateDataset(mapped).ok, "shared-pairs unequal sets");
  const aliases = tiny(),
    object = Object.create(null);
  object.recursive = [null, true, "\udfff", { constructor: 1 }];
  aliases.provenance.transformations[0].options = { first: object, second: object };
  equal(
    unwrap(core.validateDataset(aliases)).provenance.transformations[0].options.first,
    object,
    "null prototype and DAG",
  );
  for (const coverage of ["complete", "partial", "unavailable"]) {
    const emptyMembers = tiny();
    emptyMembers.memberships = [];
    for (const b of emptyMembers.blocks) b.membershipCoverage = coverage;
    check(core.validateDataset(emptyMembers).ok, "zero memberships for each coverage");
  }

  // Consumer paging: a canonical observation of pair 26 must not enter page 1.
  for (const size of [0, 24, 25, 26]) {
    const data = plainScene();
    data.features = ["q", "s"].flatMap((annotationSetId) =>
      Array.from({ length: size }, (_, i) => ({
        ...tiny().features[0],
        annotationSetId,
        id: `f${i}`,
        start: i,
        end: i + 1,
      })),
    );
    data.anchorPairs = Array.from({ length: size }, (_, i) => ({
      id: `p${i}`,
      query: { annotationSetId: "q", featureId: `f${i}` },
      subject: { annotationSetId: "s", featureId: `f${i}` },
    }));
    data.observations = data.anchorPairs.flatMap((p, i) =>
      [0, 1].map((j) => ({
        ...tiny().observations[1],
        id: `o${i}-${j}`,
        pairId: p.id,
        sourceGroup: null,
      })),
    );
    if (size === 26) data.observations.unshift(data.observations.pop());
    const h = unwrap(core.prepareDataset(data, options)),
      r = { query: { ...broad.query, end: 30 }, subject: { ...broad.query, end: 30 } };
    const selected = unwrap(core.selectRegionHandle(h, r)),
      inspected = unwrap(core.inspectSelection(selected));
    equal(
      inspected.pairs.map((x) => x.id),
      data.anchorPairs.slice(0, 25).map((x) => x.id),
      "inspection pair page",
    );
    equal(
      inspected.observations.map((x) => x.id),
      data.observations
        .filter((o) => o.pairId !== "p25")
        .slice(0, 50)
        .map((o) => o.id),
      "inspection observation restriction",
    );
    equal(
      inspected.totals,
      { queryFeatures: size, subjectFeatures: size, pairs: size, observations: size * 2 },
      "exact inspection totals",
    );
    core.disposePrepared(h);
    core.disposeSelection(selected);
  }

  // Diagnostic D-1/D/D+1, with independent expected record/path data.
  for (const count of [999, 1000, 1001]) {
    const invalid = plainScene();
    invalid.features = Array.from({ length: count }, (_, i) => ({
      ...tiny().features[0],
      id: `bad${i}`,
      start: -1,
    }));
    const result = core.validateDataset(invalid);
    check(
      !result.ok && result.diagnostics.length === Math.min(count, 1000),
      "diagnostic cap length",
    );
    const normal = count > 1000 ? 999 : count;
    for (let i = 0; i < normal; i++) {
      const { message: _message, ...diagnostic } = result.diagnostics[i];
      equal(
        diagnostic,
        {
          code: "invalid-shape",
          severity: "error",
          path: ["features", i, "start"],
          record: { collection: "features", index: i, id: `bad${i}` },
        },
        "diagnostic cap prefix",
      );
    }
    if (count > 1000)
      equal(result.diagnostics.at(-1).code, "resource-limit", "diagnostic sentinel");
  }

  // G1: shared scale and exact topology in all three orientations.
  const g1 = plainScene();
  g1.sequences = [
    { assemblyId: "a", id: "chr", length: 100 },
    { assemblyId: "a", id: "second", length: 50 },
  ];
  g1.comparison.query.sequenceIds = ["chr", "second"];
  g1.blocks = ["forward", "reverse", "unknown"].map((orientation, i) => ({
    ...tiny().blocks[0],
    id: `g${i}`,
    query: { ...broad.query, start: 10, end: 20 },
    subject: { ...broad.subject, start: 30, end: 50 },
    orientation,
    membershipCoverage: "unavailable",
  }));
  const g1p = unwrap(core.prepareDataset(g1, options));
  const g = unwrap(core.layoutParallel(g1p, { width: 344, height: 200 }));
  scale(g.scale, 2, 150, 312, "G1 scale");
  equal(
    g.tracks.map((t) => [t.side, t.x, t.width, t.y, t.height]),
    [
      ["query", 16, 200, 32, 12],
      ["query", 228, 100, 32, 12],
      ["subject", 16, 200, 156, 12],
    ],
    "G1 tracks",
  );
  for (let i = 0; i < 3; i++) {
    const first = i === 1 ? 116 : 76,
      second = i === 1 ? 76 : 116;
    const expected = [
      ["M", 36, 44],
      ["C", 36, 94.4, first, 105.6, first, 156],
      ["L", second, 156],
      ["C", second, 105.6, 56, 94.4, 56, 44],
      ["Z"],
    ];
    equal(
      g.ribbons[i].commands.map((c) => [c[0], c.length]),
      expected.map((c) => [c[0], c.length]),
      "G1 topology",
    );
    for (let j = 0; j < expected.length; j++)
      for (let k = 1; k < expected[j].length; k++)
        pixel(g.ribbons[i].commands[j][k], expected[j][k], "G1 pixel");
    equal(g.ribbons[i].bounds, { x: 36, y: 44, width: 80, height: 112 }, "G1 contour bounds");
  }
  check(g.ribbons[2].dashed && g.ribbons[2].label === "orientation unknown", "G1 unknown");
  equal(
    unwrap(
      core.layoutParallel(g1p, { width: 344, height: 200, visibleBlockIds: ["g2", "g0"] }),
    ).ribbons.map((r) => r.blockId),
    ["g0", "g2"],
    "filter canonical order",
  );
  equal(
    unwrap(core.layoutParallel(g1p, { width: 344, height: 200, visibleBlockIds: [] })).tracks,
    g.tracks,
    "G5 filter domains",
  );
  for (const size of [
    { width: 32, height: 200 },
    { width: 344, height: 88 },
    { width: 0, height: 0 },
  ])
    equal(unwrap(core.layoutParallel(g1p, size)).status, "suspended", "G6 suspension");
  equal(unwrap(core.layoutParallel(g1p, { width: 344, height: 89 })).status, "ready", "G6 resume");
  core.disposePrepared(g1p);

  // G3 rational reference: total 3*M is deliberately not a safe integer.
  const m = Number.MAX_SAFE_INTEGER,
    g3 = plainScene();
  g3.sequences = ["chr", "two", "three"].map((id) => ({ assemblyId: "a", id, length: m }));
  g3.comparison.query.sequenceIds = ["chr", "two", "three"];
  const g3p = unwrap(core.prepareDataset(g3, options));
  const huge = unwrap(core.layoutParallel(g3p, { width: 356, height: 200 }));
  scale(huge.scale, 100 / m, Number(3n * BigInt(m)), 324, "G3 rational scale");
  for (let i = 0; i < 4; i++) {
    pixel(huge.tracks[i].width, 100, "G3 width");
    pixel(huge.tracks[i].x, [16, 128, 240, 16][i], "G3 origin");
  }
  core.disposePrepared(g3p);
  // G4 exact local origin, including the maximum safe coordinate.
  for (const origin of [0, 2 ** 32 + 1, 2 ** 40 + 1, m - 100]) {
    const data = plainScene();
    data.features = ["q", "s"].map((annotationSetId) => ({
      ...tiny().features[0],
      annotationSetId,
      start: origin,
      end: origin + 100,
    }));
    data.blocks = [
      {
        ...tiny().blocks[0],
        query: { ...broad.query, start: origin + 1, end: origin + 2 },
        subject: { ...broad.subject, start: origin + 1, end: origin + 2 },
        membershipCoverage: "unavailable",
      },
    ];
    const h = unwrap(core.prepareDataset(data, options)),
      layout = unwrap(core.layoutParallel(h, { width: 169, height: 200 }));
    scale(layout.scale, 1.37, 100, 137, "G4 scale");
    pixel(layout.ribbons[0].commands[0][1], 17.37, "G4 left");
    pixel(layout.ribbons[0].bounds.width, 1.37, "G4 width");
    equal(unwrap(core.exportSnapshot(h)), data, "G4 exact biological coordinates");
    core.disposePrepared(h);
  }
  // G7: coincident single-base blocks are not widened or discarded.
  const g7 = plainScene();
  g7.sequences[0].length = 1_000_000;
  g7.blocks = ["forward", "reverse", "unknown"].map((orientation, i) => ({
    ...tiny().blocks[0],
    id: `small${i}`,
    orientation,
    query: { ...broad.query, start: 0, end: 1 },
    subject: { ...broad.subject, start: 0, end: 1 },
    membershipCoverage: "unavailable",
  }));
  const g7p = unwrap(core.prepareDataset(g7, options)),
    small = unwrap(core.layoutParallel(g7p, { width: 132, height: 200 }));
  equal(
    small.ribbons.map((r) => r.blockId),
    ["small0", "small1", "small2"],
    "G7 order",
  );
  for (const ribbon of small.ribbons) pixel(ribbon.bounds.width, 0.0001, "G7 subpixel");
  core.disposePrepared(g7p);
  return {
    ok: true,
    groups: [
      "independent-full-values",
      "invalid-atomic",
      "lifecycle",
      "self",
      "diagnostic-boundaries",
      "G1",
      "G3",
      "G4",
      "G5",
      "G6",
      "G7",
    ],
  };
}
