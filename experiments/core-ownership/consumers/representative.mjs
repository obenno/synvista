import { check, equal, unwrap, pixel, scale } from "./assert.mjs";
import { oracleSummary, oracleRegions, oracleDetail } from "../test/oracle.mjs";
import { admitDataset } from "./benchmark-input.mjs";

// Public core operations against independently captured conversion evidence and
// row scans. No converter, candidate indexes, private core helpers or timings.
export function qualifyRepresentative(core, data, report, options = {}, observe = () => {}) {
  admitDataset(data);
  const prepared = unwrap(core.prepareDataset(data, options));
  const selections = [];
  try {
    const expectedSummary = oracleSummary(data);
    const summary = unwrap(core.summarizeDataset(prepared));
    equal(summary, expectedSummary, "representative summary scan");
    observe("summary", summary);
    let checkedRelations = 0;
    for (const block of data.blocks) {
      const result = unwrap(core.selectBlock(prepared, block.id));
      const members = data.memberships.filter((m) => m.blockId === block.id);
      const pairs = new Set(members.map((m) => m.pairId));
      const observations = new Set(members.flatMap((m) => m.observationIds));
      equal(result.block, block, "complete block row");
      equal(result.memberships, members, "complete declared memberships");
      equal(
        result.pairs,
        data.anchorPairs.filter((p) => pairs.has(p.id)),
        "canonical declared pairs",
      );
      equal(
        result.observations,
        data.observations.filter((o) => observations.has(o.id)),
        "all cited observations",
      );
      const expectedRelations = report.endpointRelations
        .filter((r) => r.blockId === block.id)
        .map(({ blockId: _blockId, ...relation }) => relation);
      equal(result.relations, expectedRelations, "recorded block relations");
      checkedRelations += result.relations.length;
      observe("block", result);
    }
    for (const witness of report.referenceComparison.halfOpenWidths) {
      const row = summary[witness.role].find((r) => r.sequence.sequenceId === witness.sequenceId);
      equal(
        row.dataExtent,
        { start: witness.start, end: witness.end },
        "recorded half-open extent",
      );
      equal(
        row.dataExtent.end - row.dataExtent.start,
        witness.canonicalWidth,
        "recorded half-open width",
      );
    }
    for (const witness of report.referenceComparison.macro) {
      const block = data.blocks.find((b) => b.id === witness.blockId);
      equal(block.orientation, witness.canonicalOrientation, "recorded macro orientation");
    }
    let retainedExpected;
    const regional = report.referenceComparison.regional;
    const requests = regional.length
      ? [...new Set(regional.flatMap((w) => w.matchedBlockIds))].map((id) =>
          data.blocks.find((b) => b.id === id),
        )
      : data.blocks.slice(0, 1);
    for (const block of requests) {
      const request = { query: block.query, subject: block.subject };
      const expected = oracleRegions(data, request);
      equal(
        unwrap(core.selectRegions(prepared, request)),
        expected,
        "representative independent region scan",
      );
      const counts = {
        queryFeatures: expected.queryFeatures.length,
        subjectFeatures: expected.subjectFeatures.length,
        pairs: expected.pairs.length,
        observations: expected.observations.length,
      };
      equal(unwrap(core.countRegions(prepared, request)), counts, "representative counts");
      const selected = unwrap(core.selectRegionHandle(prepared, request));
      selections.push(selected);
      const inspected = unwrap(core.inspectSelection(selected));
      equal(inspected.totals, counts, "representative inspection totals");
      equal(inspected.pairs, expected.pairs.slice(0, 25), "representative inspection pairs");
      equal(
        inspected.observations,
        expected.observations
          .filter((o) => expected.pairs.slice(0, 25).some((p) => p.id === o.pairId))
          .slice(0, 50),
        "representative inspection evidence",
      );
      for (const witness of regional.filter((w) => w.matchedBlockIds.includes(block.id))) {
        equal(
          counts,
          {
            queryFeatures: witness.canonicalFeatures.query,
            subjectFeatures: witness.canonicalFeatures.subject,
            pairs: witness.canonicalPairs,
            observations: witness.canonicalObservations,
          },
          "recorded regional counts",
        );
        const members = new Set(
          data.memberships.filter((m) => m.blockId === block.id).map((m) => m.pairId),
        );
        equal(
          expected.pairs.filter((p) => !members.has(p.id)).length,
          witness.regionalPairsNotDeclaredInMatchedBlocks,
          "recorded region versus declared membership",
        );
      }
      if (!retainedExpected) {
        retainedExpected = expected;
        const detail = unwrap(core.buildRegionDetailTable(prepared, request)).table;
        equal(detail, oracleDetail(data, request), "representative endpoint detail");
        observe("detail", detail);
      }
      observe("region", expected);
    }
    for (const feature of [data.features[0], data.features.at(-1)].filter(Boolean))
      equal(
        unwrap(
          core.lookupFeature(prepared, {
            annotationSetId: feature.annotationSetId,
            featureId: feature.id,
          }),
        ),
        feature,
        "representative lookup",
      );
    const geometry = unwrap(core.layoutParallel(prepared, { width: 1024, height: 400 }));
    const rows = {
      query: expectedSummary.query.filter((r) => r.displayDomain),
      subject: expectedSummary.subject.filter((r) => r.displayDomain),
    };
    const gaps = Math.max(rows.query.length, rows.subject.length) - 1;
    const gap = gaps > 0 && 12 * gaps >= 992 ? 992 / (2 * gaps) : 12;
    const totals = ["query", "subject"].map((side) =>
      rows[side].reduce((n, r) => n + r.displayDomain.end - r.displayDomain.start, 0),
    );
    check(
      totals.every(Number.isSafeInteger),
      "natural representative totals within independent safe-sum oracle",
    );
    const expectedScale = Math.min(
      ...["query", "subject"].map((side, i) =>
        rows[side].length ? (992 - gap * (rows[side].length - 1)) / totals[i] : Infinity,
      ),
    );
    scale(geometry.scale, expectedScale, Math.max(...totals), 992, "representative shared scale");
    const tracks = { query: new Map(), subject: new Map() };
    let trackIndex = 0;
    for (const side of ["query", "subject"]) {
      let x = 16;
      for (const row of rows[side]) {
        const track = geometry.tracks[trackIndex++],
          width = (row.displayDomain.end - row.displayDomain.start) * expectedScale;
        equal(track.domain, row.displayDomain, "representative exact domain");
        equal(track.sequence, row.sequence, "representative sequence order");
        equal(track.side, side, "representative role order");
        pixel(track.x, x, "representative track origin");
        pixel(track.width, width, "representative track width");
        tracks[side].set(row.sequence.sequenceId, { x, domain: row.displayDomain });
        x += width + gap;
      }
    }
    equal(geometry.tracks.length, trackIndex, "representative tracks");
    equal(
      geometry.ribbons.map((r) => r.blockId),
      data.blocks.map((b) => b.id),
      "representative canonical ribbon order",
    );
    for (let i = 0; i < data.blocks.length; i++) {
      const block = data.blocks[i],
        ribbon = geometry.ribbons[i];
      const position = (side, edge) => {
        const t = tracks[side].get(block[side].sequence.sequenceId);
        return t.x + (block[side][edge] - t.domain.start) * expectedScale;
      };
      const q0 = position("query", "start"),
        q1 = position("query", "end");
      const s0 = position("subject", "start"),
        s1 = position("subject", "end");
      const a = block.orientation === "reverse" ? s1 : s0,
        b = block.orientation === "reverse" ? s0 : s1;
      const expected = [
        ["M", q0, 44],
        ["C", q0, 184.4, a, 215.6, a, 356],
        ["L", b, 356],
        ["C", b, 215.6, q1, 184.4, q1, 44],
        ["Z"],
      ];
      equal(ribbon.orientation, block.orientation, "representative orientation");
      equal(ribbon.dashed, block.orientation === "unknown", "representative uncertainty");
      equal(
        ribbon.commands.map((c) => [c[0], c.length]),
        expected.map((c) => [c[0], c.length]),
        "representative contour topology",
      );
      expected.forEach((c, j) =>
        c.slice(1).forEach((v, k) => pixel(ribbon.commands[j][k + 1], v, "representative contour")),
      );
    }
    observe("geometry", geometry);
    const snapshot = unwrap(core.exportSnapshot(prepared));
    equal(snapshot, data, "complete representative snapshot");
    observe("snapshot", snapshot);
    core.disposePrepared(prepared);
    if (selections.length)
      equal(
        unwrap(core.materializeSelection(selections[0])),
        retainedExpected,
        "representative retained revision",
      );
    return {
      ok: true,
      fingerprint: prepared.fingerprint,
      counts: summary.counts,
      orientationCounts: summary.orientationCounts,
      checkedBlocks: data.blocks.length,
      checkedRelations,
      independentRegionRequests: requests.length,
      recordedRegionalWitnesses: regional.length,
      recordedMacroWitnesses: report.referenceComparison.macro.length,
      layout: {
        tracks: geometry.tracks.length,
        ribbons: geometry.ribbons.length,
        scale: geometry.scale,
      },
      fullSnapshotEqual: true,
      retainedSelectionEqual: true,
      finalMeasurement: false,
    };
  } finally {
    for (const selection of selections) core.disposeSelection(selection);
    core.disposePrepared(prepared);
  }
}
