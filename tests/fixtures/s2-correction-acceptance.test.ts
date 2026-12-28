import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  layoutParallel,
  prepareDataset,
  selectBlock,
  selectRegions,
  summarizeDataset,
  validateDataset,
  type SyntenyDataset,
} from "@axonflux/synvista-core";

const root = process.cwd();

const compactDatasets = JSON.parse(
  readFileSync(resolve(root, "fixtures/canonical/compact/datasets.json"), "utf8"),
) as Record<
  string,
  {
    unfiltered: SyntenyDataset;
    referenceFiltered: SyntenyDataset | null;
  }
>;

const expected = JSON.parse(
  readFileSync(resolve(root, "fixtures/canonical/expected.json"), "utf8"),
) as {
  assertions: {
    "half-open-widths": {
      canonical: {
        queryWidths: number[];
        subjectWidths: number[];
        lengths: (number | null)[];
      };
    };
    "shared-row-scale": {
      canonical: {
        spans: [number, number];
        queryToSubjectWidthRatio: [number, number];
      };
    };
    "explicit-cutoff": {
      canonical: {
        blocks: number;
        comparisonBlocks: number;
        allPairsRetained: number;
      };
    };
    "ties-and-unmatched": {
      canonical: {
        pairs: [string, string][];
        queryFeatures: string[];
        subjectFeatures: string[];
      };
    };
    "source-scores": {
      canonical: {
        regionalPairs: number;
        regionalObservations: number;
      };
    };
    "boundary-selection": {
      canonical: {
        boundary: { query: string[]; subject: string[]; pairs: [string, string][] };
        tiny: { query: string[]; subject: string[]; pairs: [string, string][] };
        empty: { query: string[]; subject: string[]; pairs: [string, string][] };
        "zero-width": { codes: string[] };
      };
    };
    "unknown-orientation": {
      canonical: Array<{ id: string; orientation: string; reason: string }>;
    };
    "verified-reverse": {
      canonical: {
        orientation: string;
        query: { start: number; end: number };
        subject: { start: number; end: number };
        metrics: [string, number][];
      };
    };
    "invalid-input": {
      canonical: Array<{ id: string; published: boolean }>;
    };
    "outside-members": {
      canonical: {
        pair: [string, string];
        relation: { query: string; subject: string };
        coverage: string;
        block: {
          query: { start: number; end: number };
          subject: { start: number; end: number };
        };
      };
    };
    "block-versus-region": {
      canonical: {
        declared: [string, string][];
        regional: [string, string][];
        regionalOnly: [string, string][];
        declaredOnly: [string, string][];
      };
    };
    "localized-evidence": {
      canonical: {
        partitions: [number, string, string][];
        coverage: string[];
        unassignedObservations: number;
      };
    };
    "different-annotations-self": {
      canonical: {
        pair: {
          query: { annotationSetId: string; featureId: string };
          subject: { annotationSetId: string; featureId: string };
        };
      };
    };
    "block-only": {
      canonical: {
        coverage: { complete: number; partial: number; unavailable: number };
        query: Array<{
          observedExtent: null;
          displayDomain: { start: number; end: number };
          extentBasis: string;
        }>;
        subject: Array<{
          observedExtent: null;
          displayDomain: { start: number; end: number };
          extentBasis: string;
        }>;
      };
    };
  };
};

const correctionLedger = JSON.parse(
  readFileSync(resolve(root, "fixtures/canonical/compact/correction-ledger.json"), "utf8"),
) as {
  entries: Record<string, { assertionId: string; evidenceClass: string; canonical: unknown }>;
};

const compactDiagnostics = JSON.parse(
  readFileSync(resolve(root, "fixtures/canonical/compact/diagnostics.json"), "utf8"),
) as Record<
  string,
  {
    outcome: string;
    diagnostics: Array<{ code: string; severity: string }>;
  }
>;

function prepareOrThrow(
  caseId: string,
  variant: "unfiltered" | "referenceFiltered" = "unfiltered",
) {
  const entry = compactDatasets[caseId];
  if (!entry) throw new Error(`Missing compact fixture case: ${caseId}`);
  const ds = entry[variant];
  if (!ds) throw new Error(`Missing variant ${variant} for case ${caseId}`);
  const validated = validateDataset(ds);
  expect(validated.ok).toBe(true);
  const prepared = prepareDataset(ds);
  if (!prepared.ok) {
    throw new Error(
      `prepareDataset failed for ${caseId}/${variant}: ${JSON.stringify(prepared.diagnostics)}`,
    );
  }
  return { dataset: ds, handle: prepared.value };
}

describe("S2 correction fixtures behavioral acceptance across core operations and parallel layout", () => {
  test("all 12 committed compact datasets validate, prepare, summarize, and lay out cleanly", () => {
    const caseIds = Object.keys(compactDatasets);
    expect(caseIds.length).toBe(12);
    for (const caseId of caseIds) {
      const { handle } = prepareOrThrow(caseId, "unfiltered");
      const summary = summarizeDataset(handle);
      const geom = layoutParallel(handle, { width: 800, height: 400 });
      expect(geom.ok).toBe(true);
      if (!geom.ok) continue;
      expect(geom.value.status).toBe("ready");
      expect(geom.value.ribbons.length).toBe(summary.counts.blocks);
    }
  });

  test("half-open-widths: preserves zero-based half-open widths and data-extent (not full length)", () => {
    const { handle } = prepareOrThrow("scores-overlap");
    const summary = summarizeDataset(handle);
    const exp = expected.assertions["half-open-widths"].canonical;

    expect(
      summary.query.map((s) =>
        s.displayDomain ? s.displayDomain.end - s.displayDomain.start : null,
      ),
    ).toEqual(exp.queryWidths);
    expect(
      summary.subject.map((s) =>
        s.displayDomain ? s.displayDomain.end - s.displayDomain.start : null,
      ),
    ).toEqual(exp.subjectWidths);
    expect([
      ...summary.query.map((s) => s.length),
      ...summary.subject.map((s) => s.length),
    ]).toEqual(exp.lengths);
    for (const seq of [...summary.query, ...summary.subject]) {
      expect(seq.extentBasis).toBe("data-extent");
    }
  });

  test("shared-row-scale & verified-reverse: eligible-reverse-unequal keeps exact 295:585 track ratio and reverse two-cubic contour", () => {
    const { handle } = prepareOrThrow("eligible-reverse-unequal");
    const summary = summarizeDataset(handle);
    const scaleExp = expected.assertions["shared-row-scale"].canonical;
    const revExp = expected.assertions["verified-reverse"].canonical;

    const qDom = summary.query[0]!.displayDomain!;
    const sDom = summary.subject[0]!.displayDomain!;
    expect([qDom.end - qDom.start, sDom.end - sDom.start]).toEqual(scaleExp.spans);

    const geom = layoutParallel(handle, { width: 800, height: 400 });
    expect(geom.ok).toBe(true);
    if (!geom.ok || geom.value.status !== "ready") return;

    const qTrack = geom.value.tracks.find((t) => t.side === "query")!;
    const sTrack = geom.value.tracks.find((t) => t.side === "subject")!;
    const expectedRatio =
      scaleExp.queryToSubjectWidthRatio[0] / scaleExp.queryToSubjectWidthRatio[1];
    expect(qTrack.width / sTrack.width).toBeCloseTo(expectedRatio, 10);
    // Left-aligned shared scale: shorter row is strictly narrower, never independently stretched.
    expect(qTrack.width).toBeLessThan(sTrack.width);
    expect(qTrack.x).toBe(sTrack.x);

    const ribbon = geom.value.ribbons[0]!;
    expect(ribbon.orientation).toBe(revExp.orientation);
    expect(ribbon.dashed).toBe(false);
    expect(ribbon.orientationLabel).toBeNull();
    // Reverse swaps bottom correspondence endpoints: M(q0, yq) -> C(..., s1, ys) -> L(s0, ys) -> C(..., q1, yq) -> Z
    const [m, c1, l, c2, z] = ribbon.commands;
    expect(m?.type).toBe("M");
    expect(c1?.type).toBe("C");
    expect(l?.type).toBe("L");
    expect(c2?.type).toBe("C");
    expect(z?.type).toBe("Z");
    if (m?.type === "M" && c1?.type === "C" && l?.type === "L" && c2?.type === "C") {
      expect(m.x).toBeLessThan(c2.x); // q0 < q1
      expect(c1.x).toBeGreaterThan(l.x); // s1 > s0 (crossed reverse contour)
    }

    const blockSel = selectBlock(handle, ribbon.blockId);
    expect(blockSel.ok).toBe(true);
    if (!blockSel.ok) return;
    expect(blockSel.value.block.query.start).toBe(revExp.query.start);
    expect(blockSel.value.block.query.end).toBe(revExp.query.end);
    expect(blockSel.value.block.subject.start).toBe(revExp.subject.start);
    expect(blockSel.value.block.subject.end).toBe(revExp.subject.end);
    expect(blockSel.value.block.metrics.map((metric) => [metric.name, metric.value])).toEqual(
      revExp.metrics,
    );
  });

  test("explicit-cutoff: unfiltered retains block and all pairs while referenceFiltered reports No blocks", () => {
    const exp = expected.assertions["explicit-cutoff"].canonical;
    const { handle: unfiltered } = prepareOrThrow("scores-overlap", "unfiltered");
    const { handle: filtered } = prepareOrThrow("scores-overlap", "referenceFiltered");

    const sumUnfiltered = summarizeDataset(unfiltered);
    expect(sumUnfiltered.counts.blocks).toBe(exp.blocks);
    expect(sumUnfiltered.counts.pairs).toBe(exp.allPairsRetained);

    const sumFiltered = summarizeDataset(filtered);
    expect(sumFiltered.counts.blocks).toBe(exp.comparisonBlocks);
    expect(sumFiltered.counts.pairs).toBe(exp.allPairsRetained);

    const geomFiltered = layoutParallel(filtered, { width: 800, height: 400 });
    expect(geomFiltered.ok).toBe(true);
    if (!geomFiltered.ok || geomFiltered.value.status !== "ready") return;
    expect(geomFiltered.value.ribbons).toEqual([]);
    expect(geomFiltered.value.emptyLabel).toBe("No blocks");
    expect(geomFiltered.value.tracks.length).toBeGreaterThan(0);
  });

  test("ties-and-unmatched: retains all tied pairs and unmatched features without one-best reduction", () => {
    const exp = expected.assertions["ties-and-unmatched"].canonical;
    const { handle } = prepareOrThrow("numeric-ties");
    const sel = selectRegions(handle, {
      query: { sequence: { assemblyId: "fixture-query", sequenceId: "Q1" }, start: 0, end: 1000 },
      subject: {
        sequence: { assemblyId: "fixture-subject", sequenceId: "S1" },
        start: 0,
        end: 1000,
      },
    });
    expect(sel.ok).toBe(true);
    if (!sel.ok) return;
    expect(sel.value.queryFeatures.map((f) => f.id)).toEqual(exp.queryFeatures);
    expect(sel.value.subjectFeatures.map((f) => f.id)).toEqual(exp.subjectFeatures);
    expect(sel.value.pairs.map((p) => [p.query.featureId, p.subject.featureId])).toEqual(exp.pairs);
  });

  test("source-scores, boundary-selection, and outside-members on scores-overlap", () => {
    const { dataset, handle } = prepareOrThrow("scores-overlap");
    const scoreExp = expected.assertions["source-scores"].canonical;
    const boundaryExp = expected.assertions["boundary-selection"].canonical;
    const outsideExp = expected.assertions["outside-members"].canonical;

    const fullRegion = selectRegions(handle, {
      query: { sequence: { assemblyId: "fixture-query", sequenceId: "Q1" }, start: 0, end: 1000 },
      subject: {
        sequence: { assemblyId: "fixture-subject", sequenceId: "S1" },
        start: 0,
        end: 1000,
      },
    });
    expect(fullRegion.ok).toBe(true);
    if (fullRegion.ok) {
      expect(fullRegion.value.pairs.length).toBe(scoreExp.regionalPairs);
      expect(fullRegion.value.observations.length).toBe(scoreExp.regionalObservations);
    }

    const boundarySel = selectRegions(handle, {
      query: { sequence: { assemblyId: "fixture-query", sequenceId: "Q1" }, start: 10, end: 40 },
      subject: {
        sequence: { assemblyId: "fixture-subject", sequenceId: "S1" },
        start: 20,
        end: 80,
      },
      queryMode: "contained",
      subjectMode: "contained",
    });
    expect(boundarySel.ok).toBe(true);
    if (boundarySel.ok) {
      expect(boundarySel.value.queryFeatures.map((f) => f.id)).toEqual(boundaryExp.boundary.query);
      expect(boundarySel.value.subjectFeatures.map((f) => f.id)).toEqual(
        boundaryExp.boundary.subject,
      );
      expect(boundarySel.value.pairs.map((p) => [p.query.featureId, p.subject.featureId])).toEqual(
        boundaryExp.boundary.pairs,
      );
    }

    const tinySel = selectRegions(handle, {
      query: { sequence: { assemblyId: "fixture-query", sequenceId: "Q1" }, start: 40, end: 41 },
      subject: {
        sequence: { assemblyId: "fixture-subject", sequenceId: "S1" },
        start: 80,
        end: 81,
      },
    });
    expect(tinySel.ok).toBe(true);
    if (tinySel.ok) {
      expect(tinySel.value.queryFeatures.map((f) => f.id)).toEqual(boundaryExp.tiny.query);
      expect(tinySel.value.subjectFeatures.map((f) => f.id)).toEqual(boundaryExp.tiny.subject);
      expect(tinySel.value.pairs.map((p) => [p.query.featureId, p.subject.featureId])).toEqual(
        boundaryExp.tiny.pairs,
      );
    }

    const emptySel = selectRegions(handle, {
      query: { sequence: { assemblyId: "fixture-query", sequenceId: "Q1" }, start: 41, end: 45 },
      subject: {
        sequence: { assemblyId: "fixture-subject", sequenceId: "S1" },
        start: 81,
        end: 85,
      },
    });
    expect(emptySel.ok).toBe(true);
    if (emptySel.ok) {
      expect(emptySel.value.queryFeatures).toEqual(boundaryExp.empty.query);
      expect(emptySel.value.subjectFeatures).toEqual(boundaryExp.empty.subject);
      expect(emptySel.value.pairs).toEqual(boundaryExp.empty.pairs);
    }

    const zeroWidth = selectRegions(handle, {
      query: { sequence: { assemblyId: "fixture-query", sequenceId: "Q1" }, start: 10, end: 10 },
      subject: {
        sequence: { assemblyId: "fixture-subject", sequenceId: "S1" },
        start: 20,
        end: 60,
      },
    });
    expect(zeroWidth.ok).toBe(false);
    expect(zeroWidth.diagnostics.map((d) => d.code)).toEqual(boundaryExp["zero-width"].codes);

    const blockSel = selectBlock(handle, dataset.blocks[0]!.id);
    expect(blockSel.ok).toBe(true);
    if (blockSel.ok) {
      expect(blockSel.value.membershipCoverage).toBe(outsideExp.coverage);
      expect(blockSel.value.block.query.start).toBe(outsideExp.block.query.start);
      expect(blockSel.value.block.query.end).toBe(outsideExp.block.query.end);
      expect(blockSel.value.block.subject.start).toBe(outsideExp.block.subject.start);
      expect(blockSel.value.block.subject.end).toBe(outsideExp.block.subject.end);
      const tinyPair = blockSel.value.pairs.find(
        (p) =>
          p.query.featureId === outsideExp.pair[0] && p.subject.featureId === outsideExp.pair[1],
      );
      expect(tinyPair).toBeDefined();
      const rel = blockSel.value.relations.find((r) => r.pairId === tinyPair?.id);
      expect(rel).toEqual({
        pairId: tinyPair!.id,
        query: outsideExp.relation.query,
        subject: outsideExp.relation.subject,
      });
    }
  });

  test("unknown-orientation cases emit dashed uncrossed envelope and 'orientation unknown' label", () => {
    for (const item of expected.assertions["unknown-orientation"].canonical) {
      const { handle } = prepareOrThrow(item.id);
      const geom = layoutParallel(handle, { width: 800, height: 400 });
      expect(geom.ok).toBe(true);
      if (!geom.ok || geom.value.status !== "ready") continue;
      expect(geom.value.ribbons.length).toBe(1);
      const ribbon = geom.value.ribbons[0]!;
      expect(ribbon.orientation).toBe("unknown");
      expect(ribbon.dashed).toBe(true);
      expect(ribbon.orientationLabel).toBe("orientation unknown");
    }
  });

  test("invalid-input cases are unpublished and carry structured conversion diagnostics", () => {
    for (const item of expected.assertions["invalid-input"].canonical) {
      expect(item.published).toBe(false);
      expect(compactDatasets[item.id]).toBeUndefined();
      const record = compactDiagnostics[item.id];
      expect(record).toBeDefined();
      expect(record!.outcome).toBe("rejected");
      expect(record!.diagnostics.some((d) => d.severity === "error")).toBe(true);
    }
  });

  test("block-versus-region and localized-evidence on scope-mapping distinguish declared vs regional membership", () => {
    const { dataset, handle } = prepareOrThrow("scope-mapping");
    const bvrExp = expected.assertions["block-versus-region"].canonical;
    const locExp = expected.assertions["localized-evidence"].canonical;

    expect(dataset.blocks.map((b) => b.membershipCoverage)).toEqual(locExp.coverage);
    expect(dataset.blocks.length).toBe(locExp.partitions.length);

    const block0 = dataset.blocks[0]!;
    const blockSel = selectBlock(handle, block0.id);
    expect(blockSel.ok).toBe(true);
    const regionSel = selectRegions(handle, {
      query: block0.query,
      subject: block0.subject,
    });
    expect(regionSel.ok).toBe(true);
    if (!blockSel.ok || !regionSel.ok) return;

    const declaredPairs = blockSel.value.pairs.map((p) => [p.query.featureId, p.subject.featureId]);
    const regionalPairs = regionSel.value.pairs.map((p) => [
      p.query.featureId,
      p.subject.featureId,
    ]);
    expect(declaredPairs).toEqual(bvrExp.declared);
    expect(regionalPairs).toEqual(bvrExp.regional);
    const declaredKeys = new Set(declaredPairs.map((p) => p.join("\0")));
    const regionalOnly = regionalPairs.filter((p) => !declaredKeys.has(p.join("\0")));
    expect(regionalOnly).toEqual(bvrExp.regionalOnly);
  });

  test("different-annotations-self preserves independently qualified query and subject annotation sets on one assembly", () => {
    const exp = expected.assertions["different-annotations-self"].canonical;
    const { dataset, handle } = prepareOrThrow("different-annotations-self");
    const blockSel = selectBlock(handle, dataset.blocks[0]!.id);
    expect(blockSel.ok).toBe(true);
    if (!blockSel.ok) return;
    expect(blockSel.value.pairs.length).toBe(1);
    expect(blockSel.value.pairs[0]!.query).toEqual(exp.pair.query);
    expect(blockSel.value.pairs[0]!.subject).toEqual(exp.pair.subject);
  });

  test("block-only derives data-extent display domains without features and keeps unavailable distinct from complete", () => {
    const exp = expected.assertions["block-only"].canonical;
    const { handle } = prepareOrThrow("block-only");
    const summary = summarizeDataset(handle);
    expect(summary.counts.features).toBe(0);
    expect(summary.counts.blocks).toBe(2);
    expect(summary.coverageCounts).toEqual(exp.coverage);
    expect(summary.query[0]!.observedExtent).toBe(exp.query[0]!.observedExtent);
    expect(summary.query[0]!.displayDomain).toEqual(exp.query[0]!.displayDomain);
    expect(summary.query[0]!.extentBasis).toBe(exp.query[0]!.extentBasis);
    expect(summary.subject[0]!.observedExtent).toBe(exp.subject[0]!.observedExtent);
    expect(summary.subject[0]!.displayDomain).toEqual(exp.subject[0]!.displayDomain);
    expect(summary.subject[0]!.extentBasis).toBe(exp.subject[0]!.extentBasis);

    const geom = layoutParallel(handle, { width: 800, height: 400 });
    expect(geom.ok).toBe(true);
    if (!geom.ok || geom.value.status !== "ready") return;
    expect(geom.value.ribbons.length).toBe(2);
    expect(geom.value.tracks.length).toBe(2);
  });

  test("correction ledger inventory matches expected assertions 1:1", () => {
    expect(Object.keys(correctionLedger.entries).sort()).toEqual(
      Object.keys(expected.assertions).sort(),
    );
  });
});
