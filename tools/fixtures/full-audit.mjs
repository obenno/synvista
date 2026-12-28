import {
  prepareDataset,
  selectBlock,
  selectRegions,
  summarizeDataset,
} from "@axonflux/synvista-core";
import { verifyGroup23Click } from "./group23-click.ts";
import {
  blockBounds,
  capturedBounds,
  endpoints,
  executed,
  pairedRows,
  request,
  requireMatch,
  value,
} from "./ledger.mjs";

const signs = { forward: "+", reverse: "-", unknown: null };
const key = (pair) => JSON.stringify(pair);
const evidence = (artifactId, ...assertions) => ({ recording: "full", artifactId, assertions });

function verifyCapturedInput(dataset, source, capture, groups, observations) {
  const pairs = new Map(dataset.anchorPairs.map((pair) => [pair.id, pair]));
  const features = new Map(dataset.features.map((f) => [key([f.annotationSetId, f.id]), f]));
  const getFeature = ({ annotationSetId, featureId }) =>
    features.get(key([annotationSetId, featureId]));
  const join = capture.seedJoined;
  const lifted = capture.anchorFull;
  requireMatch("captured seed join count", join.blockID.length, observations.seed.length);
  requireMatch("captured lifted row count", lifted.q_Gene.length, observations.lifted.length);
  requireMatch("captured lifted score type", capture.scoreType, ["numeric"]);
  const verifiedRBlockIds = new Map();
  observations.seed.forEach((observation, i) => {
    const pair = pairs.get(observation.pairId);
    const { query, subject } = pair;
    const q = getFeature(query);
    const s = getFeature(subject);
    // Match the actual join for every physical seed observation. This establishes
    // the Shiny block ID ↔ seed source group relation for this sample only.
    const actual = [
      join.blockID[i],
      join.queryGene[i],
      join.subjectGene[i],
      ...capturedBounds(join, i),
    ];
    requireMatch(
      `captured seed observation ${source.seed.label}:${observation.sourceRecord}`,
      actual,
      [
        groups.get(observation.sourceGroup.groupId).ordinal,
        ...endpoints(pair),
        ...blockBounds({ query: q, subject: s }),
      ],
    );
    verifiedRBlockIds.set(observation.sourceGroup.groupId, join.blockID[i]);
  });
  observations.lifted.forEach((observation, i) => {
    // Check the execution's numeric projection. The canonical observation stays raw.
    requireMatch(
      `captured lifted observation ${source.lifted.label}:${observation.sourceRecord}`,
      [lifted.q_Gene[i], lifted.s_Gene[i], lifted.score[i]],
      [
        ...endpoints(pairs.get(observation.pairId)),
        Number(observation.scores[0].raw.replace(/L$/, "")),
      ],
    );
  });
  return verifiedRBlockIds;
}

function verifyRibbons(filtered, partitions, captured, verifiedRBlockIds) {
  const ribbon = captured.macro.ribbon;
  const groupFor = new Map(partitions.map((entry) => [entry.blockId, entry]));
  requireMatch(
    "eligible seed groups in actual R ribbon order",
    filtered.blocks.map((block) =>
      verifiedRBlockIds.get(groupFor.get(block.id).sourceGroup.groupId),
    ),
    ribbon.blockID,
  );
  requireMatch(
    "unchanged ribbons after actual sequence reorder",
    captured.reorderedMacro.ribbon,
    ribbon,
  );
  for (const [i, block] of filtered.blocks.entries()) {
    const partition = groupFor.get(block.id);
    requireMatch(
      `R ribbon coordinates for verified block ${partition.seedOrdinal}`,
      blockBounds(block),
      capturedBounds(ribbon, i),
    );
    requireMatch(
      `R feature-count metrics for block ${partition.seedOrdinal}`,
      block.metrics.map(({ value }) => value),
      [ribbon.aspan[i], ribbon.bspan[i], ribbon.score[i]],
    );
    requireMatch(
      `R orientation for verified block ${partition.seedOrdinal}`,
      signs[block.orientation],
      ribbon.orientation[i],
    );
  }
  return ribbon;
}

function summarizeOutside(blocks, prepared, groupByBlock, liftedSourceId, filtered) {
  const eligible = new Set(filtered.blocks.map(({ id }) => id));
  const notContainedRowsByLine = new Map();
  const groups = new Set();
  let strictOutside = 0;
  let filteredNotContained = 0;
  let filteredStrictOutside = 0;
  for (const block of blocks) {
    const selection = value(selectBlock(prepared, block.id));
    const relations = new Map(selection.relations.map((relation) => [relation.pairId, relation]));
    const pairs = new Map(selection.pairs.map((pair) => [pair.id, pair]));
    for (const observation of selection.observations) {
      if (observation.sourceId !== liftedSourceId) continue;
      const relation = relations.get(observation.pairId);
      if (relation.query === "contained" && relation.subject === "contained") continue;
      const seedOrdinal = groupByBlock.get(block.id);
      const strict = relation.query === "outside" || relation.subject === "outside";
      const row = Number(observation.sourceRecord);
      notContainedRowsByLine.set(row, {
        seedOrdinal,
        relation,
        pair: endpoints(pairs.get(observation.pairId)),
        rawScore: observation.scores[0].raw,
        bounds: blockBounds(block),
      });
      groups.add(seedOrdinal);
      if (strict) strictOutside++;
      if (eligible.has(block.id)) {
        filteredNotContained++;
        if (strict) filteredStrictOutside++;
      }
    }
  }
  return {
    notContainedRowsByLine,
    groups,
    strictOutside,
    filteredNotContained,
    filteredStrictOutside,
  };
}

function compareClicks(
  app,
  rEvents,
  reconciledClicks,
  dataset,
  prepared,
  blockByGroup,
  liftedObservationsFor,
  groups,
) {
  const compare = [];
  requireMatch("reconciled native click count", reconciledClicks.length, app.clicks.length);
  for (const [i, click] of app.clicks.entries()) {
    const { blockID, input, result, orientation, oneBestSubject, label } = click;
    const region = request(dataset, input);
    const block = blockByGroup.get(blockID);
    requireMatch(`native click ascending bounds ${label}`, blockBounds(region), blockBounds(block));
    requireMatch(`native click orientation ${label}`, orientation, signs[block.orientation]);
    if (
      !rEvents.some(
        (event) =>
          event.type === "plotSelectedMicroSynteny" &&
          event.oneBestSubject === oneBestSubject &&
          JSON.stringify(event.selectedInput) === JSON.stringify(input) &&
          JSON.stringify(event.payload) === JSON.stringify(result),
      )
    )
      throw new Error(`No matching R result for native click ${label}.`);

    const selection = value(selectBlock(prepared, block.id));
    const regional = value(selectRegions(prepared, region));
    const lifted = regional.pairs.filter(({ id }) => liftedObservationsFor(id).length > 0);
    const actual = pairedRows(result.microAnchors);
    const regionalLifted = lifted.map((pair) => key(endpoints(pair)));
    const regionalSet = new Set(regionalLifted);
    if (oneBestSubject)
      requireMatch(
        `captured one-best is a subset of canonical region (${label})`,
        actual.every((pair) => regionalSet.has(key(pair))),
        true,
      );
    else
      requireMatch(
        `captured unranked lifted pairs equal regional lifted pairs (${label})`,
        actual.map(key).sort(),
        regionalLifted.sort(),
      );
    requireMatch(
      `captured regional feature counts (${label})`,
      [result.microQueryRegion.gene.length, result.microSubjectRegion.gene.length],
      [regional.queryFeatures.length, regional.subjectFeatures.length],
    );

    const declared = new Set(selection.pairs.map(({ id }) => id));
    const regionalIds = new Set(regional.pairs.map(({ id }) => id));
    const regionalOnlyIds = [...regionalIds].filter((id) => !declared.has(id));
    const group23Rows = [];
    for (const pair of lifted) {
      const [query, subject] = endpoints(pair);
      for (const observation of liftedObservationsFor(pair.id)) {
        const group = groups.get(observation.sourceGroup.groupId).ordinal;
        if (group !== 23) continue;
        group23Rows.push({
          pairId: pair.id,
          query,
          subject,
          group,
          row: Number(observation.sourceRecord),
          rawScore: observation.scores[0].raw,
        });
      }
    }
    compare.push({
      label,
      blockID,
      oneBestSubject,
      orientation,
      block,
      region,
      ...verifyGroup23Click(click, reconciledClicks[i], actual, group23Rows, regionalOnlyIds),
      joinedRows: result.microAnchors.q_Gene.length,
      pairedRows: actual.length,
      queryFeatures: regional.queryFeatures.length,
      subjectFeatures: regional.subjectFeatures.length,
      blockPairs: declared.size,
      regionalPairs: regionalIds.size,
      regionalOnlyPairs: regionalOnlyIds.length,
      blockOnlyPairs: selection.pairs.filter((pair) => !regionalIds.has(pair.id)).length,
    });
  }
  return compare;
}

export function fullAudit(datasets, report, app, events, reconciliation) {
  const { unfiltered, referenceFiltered } = datasets;
  const capture = events[0];
  requireMatch("browser and R macro payloads", app.macro, capture.payload);
  requireMatch("browser and R reordered macro payloads", app.reorderedMacro, events.at(-1).payload);
  requireMatch(
    "original captured sequence choices",
    [app.order.query, app.order.subject],
    [unfiltered.comparison.query.sequenceIds, unfiltered.comparison.subject.sequenceIds],
  );

  const prepared = value(prepareDataset(unfiltered));
  const filtered = value(prepareDataset(referenceFiltered));
  const available = new Map(
    report.options.evidenceAccount.available.map((entry) => [entry.artifactId, entry.sourceId]),
  );
  const seedId = available.get("input-Athaliana167.Alyrata384.anchors");
  const liftedId = available.get("input-Athaliana167.Alyrata384.lifted.anchors");
  const source = Object.fromEntries(
    [
      ["seed", seedId],
      ["lifted", liftedId],
    ].map(([kind, id]) => [kind, unfiltered.sources.find((s) => s.id === id)]),
  );
  const observations = {
    seed: unfiltered.observations.filter(({ sourceId }) => sourceId === seedId),
    lifted: unfiltered.observations.filter(({ sourceId }) => sourceId === liftedId),
  };
  const groups = new Map(unfiltered.sourceGroups.map((g) => [g.id, g]));
  const verifiedRBlockIds = verifyCapturedInput(unfiltered, source, capture, groups, observations);
  const ribbon = verifyRibbons(referenceFiltered, report.partitions, app, verifiedRBlockIds);
  const groupByBlock = new Map(
    report.partitions.map(({ blockId, seedOrdinal }) => [blockId, seedOrdinal]),
  );
  const blockById = new Map(unfiltered.blocks.map((block) => [block.id, block]));
  const blockByGroup = new Map(
    report.partitions.map(({ sourceGroup, blockId }) => [
      verifiedRBlockIds.get(sourceGroup.groupId),
      blockById.get(blockId),
    ]),
  );
  requireMatch(
    "one sequence partition per seed group in the pinned sample",
    blockByGroup.size,
    unfiltered.blocks.length,
  );

  const byPair = new Map();
  for (const observation of unfiltered.observations) {
    const sources = byPair.get(observation.pairId) ?? new Map();
    const rows = sources.get(observation.sourceId) ?? [];
    rows.push(observation);
    sources.set(observation.sourceId, rows);
    byPair.set(observation.pairId, sources);
  }
  const liftedObservationsFor = (pairId) => byPair.get(pairId)?.get(liftedId) ?? [];
  const scores = (observations) => [...new Set(observations.map((o) => o.scores[0].raw))].sort();
  let sharedPairs = 0;
  let differingRawScorePairs = 0;
  let seedOnlyPairs = 0;
  for (const sources of byPair.values()) {
    const seedRows = sources.get(seedId);
    const liftedRows = sources.get(liftedId);
    if (seedRows && liftedRows) {
      sharedPairs++;
      if (JSON.stringify(scores(seedRows)) !== JSON.stringify(scores(liftedRows)))
        differingRawScorePairs++;
    } else if (seedRows) seedOnlyPairs++;
  }

  const mappings = unfiltered.sourceMappings.filter(
    ({ sourceGroup }) => sourceGroup.sourceId === liftedId,
  );
  const byObservation = new Map(unfiltered.observations.map((o) => [o.id, o]));
  requireMatch(
    "T03's independently reconciled lifted-group correspondences",
    mappings.map((mapping) => ({
      liftedGroup: groups.get(mapping.sourceGroup.groupId).ordinal,
      seedGroup: groupByBlock.get(mapping.blockIds[0]),
      sharedPairCount: new Set(
        mapping.basis.observationIds.map((id) => byObservation.get(id).pairId),
      ).size,
    })),
    reconciliation.sourceGroupVerification,
  );
  const outside = summarizeOutside(
    unfiltered.blocks,
    prepared,
    groupByBlock,
    liftedId,
    referenceFiltered,
  );
  const { notContainedRowsByLine } = outside;
  requireMatch(
    "physical rows of lifted members not fully contained",
    [...notContainedRowsByLine.keys()].sort((a, b) => a - b),
    reconciliation.outsideMembers.map(({ row }) => row).sort((a, b) => a - b),
  );
  for (const {
    row,
    seedGroup,
    queryNotContained,
    subjectNotContained,
    rawScore,
  } of reconciliation.outsideMembers) {
    const canonical = notContainedRowsByLine.get(row);
    requireMatch(
      `outside physical row ${row}`,
      [
        canonical.seedOrdinal,
        canonical.relation.query !== "contained",
        canonical.relation.subject !== "contained",
        canonical.rawScore,
      ],
      [seedGroup, queryNotContained, subjectNotContained, rawScore],
    );
  }
  const counts = {
    seedRows: observations.seed.length,
    liftedRows: observations.lifted.length,
    distinctPairs: unfiltered.anchorPairs.length,
    sharedPairs,
    differingRawScorePairs,
    seedOnlyPairs,
    recruitedLTokens: observations.lifted.filter(({ tags }) => tags.includes("L")).length,
    capturedRSeedJoinedRows: capture.seedJoined.blockID.length,
    capturedRSeedGroups: new Set(capture.seedJoined.blockID).size,
    verifiedLiftedGroups: mappings.length,
    outsideLiftedRows: notContainedRowsByLine.size,
    outsideGroups: outside.groups.size,
    actualMacroRibbons: ribbon.blockID.length,
  };
  requireMatch("S2 audited counts versus T03 reconciliation", counts, reconciliation.counts);

  const clicks = compareClicks(
    app,
    events,
    reconciliation.regional,
    referenceFiltered,
    filtered,
    blockByGroup,
    liftedObservationsFor,
    groups,
  );
  const off = clicks.find(({ label }) => label === "block22-off");
  const on = clicks.find(({ label }) => label === "block22-on");
  const countsWithoutIdentifiers = (click) => ({
    label: click.label,
    oneBestSubject: click.oneBestSubject,
    orientation: click.orientation,
    joinedRows: click.joinedRows,
    pairedRows: click.pairedRows,
    queryFeatures: click.queryFeatures,
    subjectFeatures: click.subjectFeatures,
    blockPairs: click.blockPairs,
    regionalPairs: click.regionalPairs,
    regionalOnlyPairs: click.regionalOnlyPairs,
    blockOnlyPairs: click.blockOnlyPairs,
    group23Legacy: click.group23Legacy,
    group23Canonical: click.group23Canonical,
  });
  const summary = summarizeDataset(prepared);
  const filteredSummary = summarizeDataset(filtered);
  const audit = {
    counts,
    beforeCutoff: {
      counts: summary.counts,
      orientation: summary.orientationCounts,
      coverage: summary.coverageCounts,
    },
    comparisonCutoff30: {
      counts: filteredSummary.counts,
      orientation: filteredSummary.orientationCounts,
      coverage: filteredSummary.coverageCounts,
    },
    outside: {
      strictOutside: outside.strictOutside,
      overlapOnly: counts.outsideLiftedRows - outside.strictOutside,
      filteredNotContained: outside.filteredNotContained,
      filteredStrictOutside: outside.filteredStrictOutside,
    },
    duplicates: {
      seed: observations.seed.length - sharedPairs - seedOnlyPairs,
      lifted: observations.lifted.length - (byPair.size - seedOnlyPairs),
    },
    clickComparisons: clicks.map(countsWithoutIdentifiers),
  };
  const entries = {
    "full-cutoff-and-orientation": executed(
      "full-cutoff-and-orientation",
      evidence(
        "raw-results",
        "actual-ribbon-count",
        "actual-forward-click",
        "actual-reverse-click",
      ),
      {
        ribbons: ribbon.blockID.length,
        directions: Object.fromEntries(
          ["+", "-"].map((dir) => [dir, ribbon.orientation.filter((s) => s === dir).length]),
        ),
      },
      {
        unfiltered: audit.beforeCutoff,
        comparison: audit.comparisonCutoff30,
        verifiedBy:
          "Every actual seed-join row, then per-ribbon sequence, bounds, contained counts and orientation",
      },
      "The reference cutoff is an explicit 30-contained-features comparison; original observations and features survive both views.",
    ),
    "full-block-versus-region": executed(
      "full-block-versus-region",
      {
        ...evidence("reconciliation", "block22-group23-off", "block22-group23-on"),
        browser: evidence("raw-results", "block22-off-joined-count", "block22-on-joined-count"),
      },
      {
        blockID: off.blockID,
        off: { joinedRows: off.joinedRows, pairedRows: off.pairedRows, group23: off.group23Legacy },
        on: { joinedRows: on.joinedRows, pairedRows: on.pairedRows, group23: on.group23Legacy },
      },
      {
        blockId: off.block.id,
        bounds: off.region,
        blockPairs: off.blockPairs,
        regionalPairs: off.regionalPairs,
        regionalOnlyPairs: off.regionalOnlyPairs,
        group23Regional: off.group23Canonical,
      },
      "In this input the 41 regional-only pairs come from group 23, which is hidden by the macro cutoff; one-best removes all but six from the captured group-23 results.",
    ),
    "full-outside-members": executed(
      "full-outside-members",
      evidence("reconciliation", "captured-and-source-counts", "outside-member-not-regional"),
      {
        notFullyContained: reconciliation.counts.outsideLiftedRows,
        firstClickPairPresent: reconciliation.regional.find(({ blockID }) => blockID === 1)
          .outsideRecruitedPairPresent,
      },
      {
        ...audit.outside,
        row120: notContainedRowsByLine.get(120),
        row38026: notContainedRowsByLine.get(38026),
      },
      "The historical 406 counts lifted rows with either endpoint not fully contained. Four still overlap on both sides; no seed bounds are widened.",
    ),
    "full-source-scores": executed(
      "full-source-scores",
      evidence("reconciliation", "full-sample-actual-score-type", "captured-and-source-counts"),
      {
        type: capture.scoreType,
        seedJoined: capture.seedJoined.blockID.length,
        liftedRows: capture.anchorFull.score.length,
      },
      { ...counts, numericInterpretation: null },
      "Reconcile physical row order against actual R, but retain differing raw score tokens and seed-only pairs in the canonical account.",
    ),
  };
  return { audit, entries };
}
