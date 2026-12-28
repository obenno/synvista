import { isDeepStrictEqual } from "node:util";
import {
  prepareDataset,
  selectBlock,
  selectRegions,
  summarizeDataset,
} from "@axonflux/synvista-core";

export function value(result) {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

export function requireMatch(description, actual, expected) {
  if (!isDeepStrictEqual(actual, expected))
    throw new Error(`Reference reconciliation failed: ${description}`);
}

export function executed(assertionId, evidence, legacy, canonical, rationale) {
  return {
    evidenceClass: "executed-reference",
    assertionId,
    evidence,
    legacy,
    canonical,
    rationale,
  };
}

export function synthetic(assertionId, canonical, rationale) {
  return {
    evidenceClass: "synthetic",
    assertionId,
    legacy: null,
    evidence: "No executed legacy equivalence is claimed.",
    canonical,
    rationale,
  };
}

export function request(dataset, input) {
  return {
    query: {
      sequence: {
        assemblyId: dataset.comparison.query.assemblyId,
        sequenceId: input.macroQueryChr,
      },
      start: input.macroQueryStart,
      end: input.macroQueryEnd,
    },
    subject: {
      sequence: {
        assemblyId: dataset.comparison.subject.assemblyId,
        sequenceId: input.macroSubjectChr,
      },
      start: input.macroSubjectStart,
      end: input.macroSubjectEnd,
    },
  };
}

export const endpoints = ({ query, subject }) => [query.featureId, subject.featureId];
const interval = ({ sequence, start, end }) => [sequence.sequenceId, start, end];
export const blockBounds = ({ query, subject }) => [...interval(query), ...interval(subject)];
const capturedBoundFields = [
  "queryChr",
  "queryStart",
  "queryEnd",
  "subjectChr",
  "subjectStart",
  "subjectEnd",
];
export const capturedBounds = (ribbon, index) =>
  capturedBoundFields.map((field) => ribbon[field][index]);

export function pairedRows(legacy) {
  return legacy.q_Gene.flatMap((q, i) =>
    q === null || legacy.s_Gene[i] === null ? [] : [[q, legacy.s_Gene[i]]],
  );
}

const compactEvidence = (caseId, ...assertions) => ({
  recording: "compact",
  caseId,
  artifactId: "raw-results",
  assertions,
});
const widths = (track) => track.map(({ displayDomain }) => displayDomain.end - displayDomain.start);

export function compactLedger(datasets, diagnostics, raw, servedReplay) {
  const captured = Object.fromEntries(raw.map((record) => [record.id, record]));
  const scores = datasets["scores-overlap"].unfiltered;
  const scoreCapture = captured["scores-overlap"];
  const scorePrepared = value(prepareDataset(scores));
  const summary = summarizeDataset(scorePrepared);
  const findStep = (id, step) => captured[id].steps.find((record) => record.id === step);
  const region = (dataset, prepared, step) => selectRegions(prepared, request(dataset, step.input));
  const scoreRegion = value(region(scores, scorePrepared, findStep("scores-overlap", "all-off")));
  const scoreSelection = (id) => {
    const step = findStep("scores-overlap", id);
    const canonical = region(scores, scorePrepared, step);
    return {
      legacy: {
        query: step.result.microQueryRegion.gene,
        subject: step.result.microSubjectRegion.gene,
        pairs: pairedRows(step.result.microAnchors),
      },
      canonical: canonical.ok
        ? {
            query: canonical.value.queryFeatures.map(({ id }) => id),
            subject: canonical.value.subjectFeatures.map(({ id }) => id),
            pairs: canonical.value.pairs.map(endpoints),
          }
        : { codes: canonical.diagnostics.map(({ code }) => code) },
    };
  };
  const boundaries = Object.fromEntries(
    ["boundary", "tiny", "empty", "zero-width"].map((id) => [id, scoreSelection(id)]),
  );
  const numeric = datasets["numeric-ties"].unfiltered;
  const numericRegion = value(
    region(numeric, value(prepareDataset(numeric)), findStep("numeric-ties", "numeric-off")),
  );
  const eligible = datasets["eligible-reverse-unequal"].referenceFiltered;
  const eligibleBlock = eligible.blocks[0];
  const eligibleLegacy = captured["eligible-reverse-unequal"].macro;
  // This controlled input has one seed partition; verify its sequence/bounds independently of the displayed ID.
  for (const id of ["eligible-reverse-unequal", "eligible-zero-covariance"]) {
    const blocks = datasets[id].referenceFiltered.blocks;
    const { ribbon } = captured[id].macro;
    requireMatch(`${id}: a single verified ribbon`, [blocks.length, ribbon.blockID.length], [1, 1]);
    requireMatch(
      `${id}: captured sequences and bounds`,
      blockBounds(blocks[0]),
      capturedBounds(ribbon, 0),
    );
  }
  const degenerate = [
    "insufficient-orientation",
    "zero-query-variance",
    "zero-covariance",
    "eligible-zero-covariance",
  ];
  const bad = [
    "missing-references",
    "duplicate-identifiers",
    "invalid-coordinates",
    "missing-coordinate",
  ];
  const observed = (q, s) => {
    const pair = scores.anchorPairs.find(
      (pair) => pair.query.featureId === q && pair.subject.featureId === s,
    );
    return scores.observations
      .filter(({ pairId }) => pairId === pair.id)
      .map(({ sourceId, sourceRecord, scores, tags }) => ({
        source: summarySource.get(sourceId),
        row: sourceRecord,
        score: scores[0],
        tags,
      }));
  };
  const summarySource = new Map(scores.sources.map(({ id, label }) => [id, label]));
  const block = value(selectBlock(scorePrepared, scores.blocks[0].id));
  const tiny = block.pairs.find((p) => p.query.featureId === "qTiny");
  const replay = servedReplay.cases.find(({ id }) => id === "eligible-reverse-unequal");
  const eligibleSummary = summarizeDataset(value(prepareDataset(eligible)));
  return {
    "half-open-widths": executed(
      "half-open-widths",
      compactEvidence("scores-overlap", "inclusive-legacy-query-length", "unequal-subject-extent"),
      {
        queryWidths: scoreCapture.macro.queryChrInfo.chrLength,
        subjectWidths: scoreCapture.macro.subjectChrInfo.chrLength,
      },
      {
        queryWidths: widths(summary.query),
        subjectWidths: widths(summary.subject),
        lengths: [...summary.query, ...summary.subject].map(({ length }) => length),
      },
      "Keep BED endpoints unchanged; measure end minus start. Observed/data extent is not full sequence length.",
    ),
    "shared-row-scale": executed(
      "shared-row-scale",
      {
        ...compactEvidence(
          "eligible-reverse-unequal",
          "eligible-query-span",
          "eligible-subject-span",
        ),
        replay: {
          recording: "full",
          artifactId: "served-replay",
          assertions: ["unequal-query-rendered-width", "unequal-subject-rendered-width"],
        },
      },
      {
        rWidths: [
          eligibleLegacy.queryChrInfo.chrLength[0],
          eligibleLegacy.subjectChrInfo.chrLength[0],
        ],
        svgWidths: replay.rowWidths.map((row) => row[0].width),
      },
      {
        spans: [widths(eligibleSummary.query)[0], widths(eligibleSummary.subject)[0]],
        queryToSubjectWidthRatio: [
          widths(eligibleSummary.query)[0],
          widths(eligibleSummary.subject)[0],
        ],
        assertionScope:
          "T05 extent inputs; shared-scale geometry expectation for T08/T12, no canonical render executed",
      },
      "Use one scale across roles: equal genomic widths have equal rendered widths, and the shorter total occupies less space.",
    ),
    "explicit-cutoff": executed(
      "explicit-cutoff",
      compactEvidence("scores-overlap", "actual-cutoff-small-case"),
      { ribbons: scoreCapture.macro.ribbon.blockID.length, containedFeaturesPerSide: 30 },
      {
        blocks: scores.blocks.length,
        comparisonBlocks: datasets["scores-overlap"].referenceFiltered.blocks.length,
        excluded: diagnostics["scores-overlap"].filter.excluded.map(
          ({ blockId, queryCount, subjectCount, reason }) => ({
            blockId,
            queryCount,
            subjectCount,
            reason,
          }),
        ),
        allPairsRetained: datasets["scores-overlap"].referenceFiltered.anchorPairs.length,
      },
      "Default zero retains valid blocks; explicitly derive a 30-feature comparison without removing evidence or installing a product cutoff.",
    ),
    "ties-and-unmatched": executed(
      "ties-and-unmatched",
      compactEvidence("numeric-ties", "numeric-tie-first-order", "numeric-inferred-type"),
      {
        oneBestOff: pairedRows(findStep("numeric-ties", "numeric-off").result.microAnchors),
        oneBestOn: pairedRows(findStep("numeric-ties", "numeric-on").result.microAnchors),
        joinedWithNulls: findStep("numeric-ties", "numeric-off").result.microAnchors.q_Gene.length,
      },
      {
        pairs: numericRegion.pairs.map(endpoints),
        queryFeatures: numericRegion.queryFeatures.map(({ id }) => id),
        subjectFeatures: numericRegion.subjectFeatures.map(({ id }) => id),
      },
      "Select all qualifying ordered pairs and keep role features separately, including unmatched features; no fake null partners or reduction.",
    ),
    "source-scores": executed(
      "source-scores",
      compactEvidence(
        "scores-overlap",
        "mixed-score-inferred-type",
        "mixed-score-values",
        "all-off-query-join-order",
      ),
      {
        type: scoreCapture.scoreType,
        liftedScores: scoreCapture.loadedState.anchor_full.score,
        repeatedPairRows: pairedRows(
          findStep("scores-overlap", "all-off").result.microAnchors,
        ).filter(([q, s]) => q === "q1" && s === "s1").length,
      },
      {
        differingRepeated: observed("q1", "s1"),
        rawL: observed("q2", "s2"),
        seedOnly: observed("q3", "s3"),
        regionalPairs: scoreRegion.pairs.length,
        regionalObservations: scoreRegion.observations.length,
      },
      "Preserve source-specific scores and L tokens without interpreting or deduplicating physical observations.",
    ),
    "boundary-selection": executed(
      "boundary-selection",
      compactEvidence(
        "scores-overlap",
        "boundary-query-contained",
        "boundary-subject-contained",
        "tiny-positive-span",
        "empty-selection",
        "zero-width-selection",
      ),
      Object.fromEntries(Object.entries(boundaries).map(([id, { legacy }]) => [id, legacy])),
      Object.fromEntries(Object.entries(boundaries).map(([id, { canonical }]) => [id, canonical])),
      "Contained and touching have distinct meanings; one base is valid, a zero-width region is not, and unmatched features are independent of anchors.",
    ),
    "unknown-orientation": executed(
      "unknown-orientation",
      compactEvidence(
        degenerate,
        "insufficient-orientation-errors",
        "zero-query-variance-errors",
        "zero-covariance-executes-but-cutoff-removes",
        "eligible-zero-covariance-legacy-forward",
      ),
      degenerate.map((id) => ({
        id,
        outcome: captured[id].outcome,
        orientation: captured[id].macro?.ribbon.orientation ?? null,
        warnings: captured[id].warnings,
      })),
      degenerate.map((id) => ({
        id,
        orientation: datasets[id].unfiltered.blocks[0].orientation,
        reason: diagnostics[id].diagnostics.find(({ code }) => code === "unknown-orientation")
          .message,
      })),
      "Use exact centered rank covariance on distinct seed pairs; degenerate evidence is unknown rather than forward or an R handler failure.",
    ),
    "verified-reverse": executed(
      "verified-reverse",
      compactEvidence(
        "eligible-reverse-unequal",
        "eligible-reverse",
        "eligible-query-span",
        "eligible-subject-span",
      ),
      {
        orientation: eligibleLegacy.ribbon.orientation[0],
        blockID: eligibleLegacy.ribbon.blockID[0],
        spans: [eligibleLegacy.ribbon.aspan[0], eligibleLegacy.ribbon.bspan[0]],
      },
      {
        orientation: eligibleBlock.orientation,
        blockId: eligibleBlock.id,
        query: eligibleBlock.query,
        subject: eligibleBlock.subject,
        metrics: eligibleBlock.metrics.map(({ name, value }) => [name, value]),
      },
      "The single seed partition and actual ribbon match by sequence, bounds and contained-feature counts. Reverse orientation never swaps ascending endpoints.",
    ),
    "invalid-input": executed(
      "invalid-input",
      compactEvidence(
        bad,
        "missing-reference-omitted-from-region",
        "duplicate-join-multiplies-rows",
        "invalid-coordinates-preserved",
        "missing-coordinate-error",
      ),
      bad.map((id) => ({
        id,
        outcome: captured[id].outcome,
        warnings: captured[id].warnings,
        queryStarts: captured[id].steps[0]?.result?.microQueryRegion.start ?? null,
        joinedRows: captured[id].steps[0]?.result?.microAnchors.q_Gene.length ?? null,
      })),
      bad.map((id) => ({
        id,
        published: Object.hasOwn(datasets, id),
        evidence: diagnostics[id].diagnostics.filter(({ severity }) => severity === "error"),
      })),
      "Malformed bounds, missing endpoints, and duplicate feature IDs fail with physical-row evidence rather than producing a repaired dataset.",
    ),
    "outside-members": executed(
      "outside-members",
      compactEvidence("scores-overlap", "tiny-positive-span", "boundary-query-contained"),
      { boundarySelection: boundaries.boundary.legacy, outsidePair: boundaries.tiny.legacy.pairs },
      {
        block: { query: block.block.query, subject: block.block.subject },
        pair: endpoints(tiny),
        relation: block.relations.find(({ pairId }) => pairId === tiny.id),
        coverage: block.membershipCoverage,
      },
      "A supported lifted pair may lie outside both seed bounds; membership does not expand bounds or imply region containment.",
    ),
  };
}
