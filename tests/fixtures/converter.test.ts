import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { prepareDataset, selectBlock, selectRegions } from "../../packages/core/src/index.js";
import { convertFixtureText } from "../../tools/fixtures/converter.ts";
import type { FixtureInput } from "../../tools/fixtures/converter.ts";

function text(id: string, text: string) {
  return {
    id,
    text,
    label: id,
    kind: "synthetic" as const,
    uri: null,
    producer: { name: null, version: null },
    attribution: "Authored for T05 tests",
    sha256: createHash("sha256").update(text).digest("hex"),
  };
}

const query =
  "Q1\t0\t10\ta\nQ1\t10\t20\tb\nQ1\t20\t30\tc\nQ2\t0\t10\td\nQ2\t10\t20\te\nQ3\t0\t1\tf\n";
const subject =
  "S1\t0\t10\tx\nS1\t10\t20\ty\nS1\t20\t30\tz\nS2\t0\t10\tu\nS2\t10\t20\tv\nS3\t0\t1\tw\n";

function input(seed: string, lifted: string): FixtureInput {
  return {
    datasetId: "mapping-synthetic",
    revision: "1",
    query: { bed: text("q.bed", query), assemblyId: "q", annotationSetId: "q-ann" },
    subject: { bed: text("s.bed", subject), assemblyId: "s", annotationSetId: "s-ann" },
    seed: text("seed", seed),
    lifted: [text("lifted", lifted)],
  };
}

function converted(config: FixtureInput) {
  const result = convertFixtureText(config);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const prepared = prepareDataset(result.dataset);
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.diagnostics));
  return { ...result, prepared: prepared.value };
}

test("shifted ordinals and a split seed group attach each lifted row to its qualified sequence partition", () => {
  const { dataset, prepared, diagnostics, report } = converted(
    input(
      "### empty\r\n\r\n### split\r\na\tx\t1\r\nb\ty\t2\r\nd\tu\t3\r\n",
      "### shifted\na\tx\t11\ne\tv\t5L\nf\tw\t6L\n",
    ),
  );
  expect(dataset.sourceGroups.map(({ ordinal, rawHeader }) => [ordinal, rawHeader])).toEqual([
    [1, "### empty"],
    [2, "### split"],
    [1, "### shifted"],
  ]);
  expect(
    dataset.blocks.map(({ query, subject }) => [
      query.sequence.sequenceId,
      subject.sequence.sequenceId,
    ]),
  ).toEqual([
    ["Q1", "S1"],
    ["Q2", "S2"],
  ]);
  const partition = selectBlock(prepared, dataset.blocks[1]!.id);
  if (!partition.ok) throw new Error(JSON.stringify(partition.diagnostics));
  expect(partition.value.pairs.map((p) => [p.query.featureId, p.subject.featureId])).toEqual([
    ["d", "u"],
    ["e", "v"],
  ]);
  expect(partition.value.membershipCoverage).toBe("complete");
  expect(dataset.sourceMappings.filter((m) => m.basis.kind === "shared-pairs")).toHaveLength(2);
  expect(diagnostics).toContainEqual(
    expect.objectContaining({ code: "unassigned-lifted-partition" }),
  );
  expect(dataset.observations).toHaveLength(6);
  expect(report.separators.map(({ row }) => row)).toEqual([1, 3, 1]);
  expect(report.splitSeedGroups.map(({ blockIds }) => blockIds)).toEqual([
    dataset.blocks.map(({ id }) => id),
  ]);
  expect(dataset.observations.map(({ sourceRecord }) => sourceRecord)).toEqual([
    "4",
    "5",
    "6",
    "2",
    "3",
    "4",
  ]);
  expect(report.featureRecords[0]).toMatchObject({
    annotationSetId: "q-ann",
    rows: [
      [1, "a"],
      [2, "b"],
      [3, "c"],
      [4, "d"],
      [5, "e"],
      [6, "f"],
    ],
  });
});

test("hash-prefixed feature IDs in tab-separated records stay in their declared source group", () => {
  const config = input("### group\n###\tx\t1\n### group\ty\t2\n", "");
  const { dataset, report } = converted({
    ...config,
    query: {
      ...config.query,
      bed: text("hash-ids.bed", "Q1\t0\t10\t###\nQ1\t10\t20\t### group\n"),
    },
  });
  expect(report.separators.map(({ row }) => row)).toEqual([1]);
  expect(
    dataset.anchorPairs.map(({ query, subject }) => [query.featureId, subject.featureId]),
  ).toEqual([
    ["###", "x"],
    ["### group", "y"],
  ]);
  expect(dataset.observations.map(({ sourceRecord }) => sourceRecord)).toEqual(["2", "3"]);
});

test("a malformed tab-separated hash row reports the physical line", () => {
  const raw = "###\tx";
  const result = convertFixtureText(input(`###\n${raw}\n`, ""));
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ severity: "error", code: "invalid-anchor", row: 2, raw }),
  );
});

test("ambiguous lifted groups mark only compatible blocks partial; missing sources respect declared scope", () => {
  const config = input(
    "### a\na\tx\t1\n### a repeats\na\tx\t2\n### b\nd\tu\t3\n",
    "### non-exclusive\na\tx\t10\nf\tw\t5L\n### empty\n",
  );
  const { dataset, diagnostics } = converted({
    ...config,
    evidenceAccount: {
      available: [
        { artifactId: "seed", scope: "all" },
        { artifactId: "lifted", scope: "all" },
      ],
      expectedMissing: [
        {
          label: "supplement",
          scope: [{ seedOrdinal: 3, querySequenceId: "Q2", subjectSequenceId: "S2" }],
        },
      ],
    },
  });
  expect(dataset.blocks.map((b) => b.membershipCoverage)).toEqual([
    "partial",
    "partial",
    "partial",
  ]);
  expect(diagnostics.find((d) => d.code === "ambiguous-lifted-group")?.blockIds).toEqual(
    dataset.blocks.slice(0, 2).map((b) => b.id),
  );
  expect(diagnostics.find((d) => d.code === "missing-evidence")?.blockIds).toEqual([
    dataset.blocks[2]?.id,
  ]);
  expect(dataset.sourceMappings.map((m) => m.basis.kind)).toEqual([
    "explicit",
    "explicit",
    "explicit",
  ]);
  expect(dataset.memberships.map((m) => m.observationIds.length)).toEqual([1, 1, 1]);
  expect(dataset.anchorPairs).toHaveLength(3);
  expect(dataset.observations).toHaveLength(5);
  expect(dataset.provenance.transformations[0]?.options.evidenceAccount).toMatchObject({
    expectedMissing: [{ label: "supplement" }],
  });
});

test("cutoff and role reorder preserve IDs, all evidence, and only surviving mapping targets", () => {
  const config = input(
    "### split\na\tx\t1\nb\ty\t2\nd\tu\t3\n",
    "### mapped\na\tx\t11\ne\tv\t5L\n",
  );
  const baseline = converted(config);
  const reordered = converted({
    ...config,
    query: { ...config.query, sequenceOrder: ["Q3", "Q2", "Q1"] },
  });
  const filtered = converted({ ...config, minimumContainedFeaturesPerSide: 2 });
  const retained = baseline.dataset.blocks[0]!.id;
  const excluded = baseline.dataset.blocks[1]!.id;
  expect(reordered.dataset.comparison.query.sequenceIds).toEqual(["Q3", "Q2", "Q1"]);
  expect(reordered.dataset.blocks).toEqual(baseline.dataset.blocks);
  expect(filtered.dataset.blocks.map(({ id }) => id)).toEqual([retained]);
  expect(filtered.dataset.sourceMappings.map(({ blockIds }) => blockIds)).toEqual([
    [retained],
    [retained],
  ]);
  expect(filtered.dataset.memberships.map((m) => m.blockId)).toEqual([retained, retained]);
  expect(filtered.dataset.anchorPairs).toEqual(baseline.dataset.anchorPairs);
  expect(filtered.dataset.observations).toEqual(baseline.dataset.observations);
  expect(filtered.dataset.features).toEqual(baseline.dataset.features);
  const replaced = converted({
    ...config,
    seed: text("seed", config.seed.text.replace("### split", "### new artifact")),
  });
  expect(replaced.dataset.blocks.map(({ id }) => id)).not.toContain(retained);
  expect(replaced.dataset.anchorPairs).toEqual(baseline.dataset.anchorPairs);
  expect(filtered.report.partitions).toContainEqual(
    expect.objectContaining({ blockId: excluded, eligible: false, queryCount: 1, subjectCount: 1 }),
  );
  expect(filtered.report.sourceMappings).toEqual(baseline.dataset.sourceMappings);
});

test("a supplied length has provenance, while a same-annotation self-comparison owns one copy of each row", () => {
  const config = input("###\na\ta\t1\nb\tb\t2\n", "");
  const same = {
    ...config.query,
    fullLengths: [{ sequenceId: "Q1", length: 40, source: "synthetic assembly metadata" }],
  };
  const { dataset } = converted({
    ...config,
    query: same,
    subject: { ...same, sequenceOrder: ["Q3", "Q2", "Q1"] },
  });
  expect(dataset.features).toHaveLength(6);
  expect(dataset.sequences.map((s) => s.length)).toEqual([40, null, null]);
  expect(dataset.blocks[0]?.metrics.slice(0, 2).map(({ value }) => value)).toEqual([2, 2]);
  expect(dataset.provenance.transformations[0]?.options.query).toMatchObject({
    fullLengths: same.fullLengths,
  });
});

test("conflicting assemblies for one annotation set return invalid-options with two seed pairs", () => {
  const raw = "a\tmissing\t3L";
  const config = input("###\na\ta\t1\nb\tb\t2\n", `###\n${raw}\n`);
  const result = convertFixtureText({
    ...config,
    subject: { ...config.query, assemblyId: "other" },
  });
  expect(result.ok).toBe(false);
  expect(result).not.toHaveProperty("dataset");
  expect(result.diagnostics).toContainEqual({
    severity: "error",
    code: "invalid-options",
    field: "subject.annotationSetId",
    message:
      "One annotation set must have the same assembly, BED source and feature kind in both roles.",
  });
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "unresolved-endpoint", field: "subject", row: 2, raw }),
  );
});

function groupCorrespondence(config: FixtureInput, liftedRow: number, seedRow: number) {
  const witness = ({ id, sha256 }: FixtureInput["seed"], row: number) => ({
    artifactId: id,
    sha256,
    row,
  });
  return text(
    "producer-lineage.jsonl",
    `${JSON.stringify({
      lifted: witness(config.lifted![0]!, liftedRow),
      seed: witness(config.seed, seedRow),
    })}\n`,
  );
}

test("independent artifact and row evidence resolves an otherwise ambiguous lifted group", () => {
  const config = input("### a\na\tx\t1\n### a again\na\tx\t2\n", "###\na\tx\t11\nb\ty\t5L\n");
  const mappingEvidence = groupCorrespondence(config, 2, 4);
  const result = converted({
    ...config,
    mappingEvidence,
    explicitMappings: [
      {
        artifactId: "lifted",
        liftedOrdinal: 1,
        seedOrdinal: 2,
        evidenceLine: 1,
        justification: "Synthetic producer's independently supplied group lineage.",
      },
    ],
  });
  expect(result.dataset.blocks.map((b) => b.membershipCoverage)).toEqual(["complete", "complete"]);
  expect(result.dataset.sourceMappings.at(-1)).toMatchObject({
    blockIds: [result.dataset.blocks[1]?.id],
    basis: { kind: "explicit", description: expect.stringContaining("producer-lineage.jsonl") },
  });
  const proof = new Set(result.dataset.sourceMappings.at(-1)?.basis.observationIds);
  expect(
    result.dataset.observations.filter(({ id }) => proof.has(id)).map((o) => o.scores[0]?.raw),
  ).toEqual(["2", "11"]);
  const source = result.dataset.sources.find(({ label }) => label === mappingEvidence.label);
  expect(source?.sha256).toBe(mappingEvidence.sha256);
  expect(result.report.options.mappingEvidenceSourceId).toBe(source?.id);
  for (const [i, block] of result.dataset.blocks.entries()) {
    const selection = selectBlock(result.prepared, block.id);
    if (!selection.ok) throw new Error(JSON.stringify(selection.diagnostics));
    expect(selection.value.pairs.map((p) => [p.query.featureId, p.subject.featureId])).toEqual(
      i === 0
        ? [["a", "x"]]
        : [
            ["a", "x"],
            ["b", "y"],
          ],
    );
  }
});

test("matching separator ordinals and free text cannot justify an explicit mapping", () => {
  const config = input("###\na\tx\t1\n###\nb\ty\t2\n", "###\nb\ty\t11\n");
  const declaration = {
    artifactId: "lifted",
    liftedOrdinal: 1,
    seedOrdinal: 1,
    justification: "Same separator ordinal",
  };
  const result = convertFixtureText({
    ...config,
    // @ts-expect-error Confirm that legacy/free-text-only calls fail even at runtime.
    explicitMappings: [declaration],
  });
  expect(result.ok).toBe(false);
  expect(result).not.toHaveProperty("dataset");
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid-options", field: "explicitMappings" }),
  );
});

test("even separately supplied evidence cannot override unanimous shared-pair evidence", () => {
  const config = input("###\na\tx\t1\n###\nb\ty\t2\n", "###\nb\ty\t11\n");
  const result = convertFixtureText({
    ...config,
    mappingEvidence: groupCorrespondence(config, 2, 2),
    explicitMappings: [
      {
        artifactId: "lifted",
        liftedOrdinal: 1,
        seedOrdinal: 1,
        evidenceLine: 1,
        justification: "Producer record",
      },
    ],
  });
  expect(result.ok).toBe(false);
  expect(result).not.toHaveProperty("dataset");
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-options",
      message: expect.stringContaining("contradicts unanimous shared-pair evidence"),
    }),
  );
});

test("a witnessed correspondence can resolve a lifted group with no shared pairs", () => {
  const config = input("###\na\tx\t1\n###\nd\tu\t2\n", "### empty\n###\nb\ty\t11L\n");
  const declaration = {
    artifactId: "lifted",
    liftedOrdinal: 2,
    seedOrdinal: 1,
    evidenceLine: 1,
    justification: "Producer record of recruitment from the first seed group",
  };
  const automatic = converted(config);
  expect(automatic.report.unassignedObservationIds).toHaveLength(1);
  expect(automatic.dataset.blocks.map((block) => block.membershipCoverage)).toEqual([
    "partial",
    "complete",
  ]);

  const result = converted({
    ...config,
    mappingEvidence: groupCorrespondence(config, 3, 2),
    explicitMappings: [declaration],
  });
  expect(result.report.unassignedObservationIds).toEqual([]);
  const selection = selectBlock(result.prepared, result.dataset.blocks[0]!.id);
  if (!selection.ok) throw new Error(JSON.stringify(selection.diagnostics));
  expect(selection.value.membershipCoverage).toBe("complete");
  expect(selection.value.pairs.map((p) => [p.query.featureId, p.subject.featureId])).toEqual([
    ["a", "x"],
    ["b", "y"],
  ]);
});

test.each(["stale hash", "row in a different group"])(
  "a correspondence with a %s cannot invent membership",
  (invalid) => {
    const config = input("###\na\tx\t1\n###\na\tx\t2\n", "###\nb\ty\t11L\n");
    const evidence = groupCorrespondence(config, 2, invalid === "stale hash" ? 2 : 4);
    const result = convertFixtureText({
      ...config,
      ...(invalid === "stale hash"
        ? { seed: text("seed", config.seed.text.replace("###", "### amended")) }
        : {}),
      mappingEvidence: evidence,
      explicitMappings: [
        {
          artifactId: "lifted",
          liftedOrdinal: 1,
          seedOrdinal: 1,
          evidenceLine: 1,
          justification: "Producer record",
        },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty("dataset");
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "invalid-options", field: "explicitMappings" }),
    );
  },
);

test("exact zero covariance stays unknown even with fractional mean ranks and tied coordinates", () => {
  const config = input("###\na\tx\t1\nb\ty\t1\na\tx\t2\nc\tx\t1\n", "");
  // The first two features tie on coordinates: their case-sensitive IDs fix the
  // query ranks. The subject ranks 0, 1, 0 have mean 1/3 and zero covariance.
  const q = text("tie-coordinates", "Q1\t0\t10\tb\nQ1\t0\t10\ta\nQ1\t10\t20\tc\n");
  const result = converted({ ...config, query: { ...config.query, bed: q } });
  expect(result.dataset.observations).toHaveLength(4);
  expect(result.dataset.blocks[0]?.orientation).toBe("unknown");
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "unknown-orientation",
      message: "zero-covariance",
    }),
  );
});

test("an empty lifted group and an unmatched sequence pair leave unrelated coverage complete", () => {
  const { dataset, diagnostics, report } = converted(
    input("###\na\tx\t1\n", "### empty\n### no shared pairs\nf\tw\t3L\n"),
  );
  expect(dataset.sourceGroups).toHaveLength(3);
  expect(dataset.blocks.map(({ membershipCoverage }) => membershipCoverage)).toEqual(["complete"]);
  expect(report.unassignedObservationIds).toHaveLength(1);
  expect(diagnostics.filter(({ code }) => code === "ambiguous-lifted-group")).toMatchObject([
    { blockIds: [], message: "No shared seed pairs." },
  ]);
});

test("conflicting lifted evidence is local to every observed compatible sequence pair and its declared scope", () => {
  const config = input(
    "###\na\tx\t1\n###\nd\tu\t2\n###\nb\tz\t3\n",
    "###\na\tx\t10\nd\tu\t11\nf\tw\t9L\n",
  );
  const completeScope = converted(config);
  expect(completeScope.dataset.blocks.map((b) => b.membershipCoverage)).toEqual([
    "partial",
    "partial",
    "partial",
  ]);
  const scoped = converted({
    ...config,
    evidenceAccount: {
      available: [
        { artifactId: "seed", scope: "all" },
        {
          artifactId: "lifted",
          scope: [
            { seedOrdinal: 2, querySequenceId: "Q2", subjectSequenceId: "S2" },
            { seedOrdinal: 3, querySequenceId: "Q1", subjectSequenceId: "S1" },
          ],
        },
      ],
      expectedMissing: [],
    },
  });
  expect(scoped.dataset.blocks.map((b) => b.membershipCoverage)).toEqual([
    "complete",
    "partial",
    "partial",
  ]);
  expect(scoped.report.unassignedObservationIds).toHaveLength(3);
  expect(scoped.dataset.sourceMappings.map(({ basis }) => basis.kind)).toEqual([
    "explicit",
    "explicit",
    "explicit",
  ]);
});

test("a conversion sequence order can reorder but cannot silently omit a BED sequence", () => {
  const config = input("###\na\tx\t1\n", "");
  const result = convertFixtureText({
    ...config,
    query: { ...config.query, sequenceOrder: ["Q1", "Q2"] },
  });
  expect(result.ok).toBe(false);
  expect(result).not.toHaveProperty("dataset");
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "invalid-options", field: "query.sequenceOrder" }),
  );
});

test("filtering out the directly witnessed partition preserves the surviving indirect proof", () => {
  const config = input(
    "### split\na\tx\t1\nd\tu\t2\ne\tv\t3\n",
    "### shares only the first partition\na\tx\t4\ne\tu\t5L\n",
  );
  const baseline = converted(config).dataset;
  const { dataset, prepared } = converted({ ...config, minimumContainedFeaturesPerSide: 2 });
  const block = dataset.blocks[0]!;
  expect(dataset.blocks.map(({ id }) => id)).toEqual([baseline.blocks[1]?.id]);
  const selection = selectBlock(prepared, block.id);
  if (!selection.ok) throw new Error(JSON.stringify(selection.diagnostics));
  expect(
    selection.value.pairs.map((pair) => [pair.query.featureId, pair.subject.featureId]),
  ).toEqual([
    ["d", "u"],
    ["e", "v"],
    ["e", "u"],
  ]);
  const shared = dataset.sourceMappings.find(({ basis }) => basis.kind === "shared-pairs");
  expect(shared?.blockIds).toEqual([block.id]);
  const proofs = dataset.observations.filter(({ id }) => shared?.basis.observationIds.includes(id));
  expect(proofs.map(({ sourceRecord, scores }) => [sourceRecord, scores[0]?.raw])).toEqual([
    ["2", "1"],
    ["2", "4"],
  ]);
});

test("identical bytes under different artifact IDs preserve two physical observations", () => {
  const anchors = "###\na\tx\t1\n";
  const { dataset, prepared } = converted(input(anchors, anchors));
  const selected = selectBlock(prepared, dataset.blocks[0]!.id);
  if (!selected.ok) throw new Error(JSON.stringify(selected.diagnostics));
  expect(selected.value.pairs).toHaveLength(1);
  expect(selected.value.observations.map(({ sourceRecord }) => sourceRecord)).toEqual(["2", "2"]);
  expect(new Set(selected.value.observations.map(({ sourceId }) => sourceId)).size).toBe(2);
  expect(new Set(selected.value.observations.map(({ id }) => id)).size).toBe(2);
});

test("one-base BED spans at zero remain selectable without including a touching neighbor", () => {
  const config = input("###\na\tx\t1\n", "");
  const { dataset, prepared } = converted({
    ...config,
    query: { ...config.query, bed: text("q1.bed", "Q1\t0\t1\ta\nQ1\t1\t2\tb\n") },
    subject: { ...config.subject, bed: text("s1.bed", "S1\t0\t1\tx\nS1\t1\t2\ty\n") },
  });
  const { query, subject } = dataset.blocks[0]!;
  const region = selectRegions(prepared, {
    query,
    subject,
    queryMode: "overlap",
    subjectMode: "overlap",
  });
  if (!region.ok) throw new Error(JSON.stringify(region.diagnostics));
  expect([query.start, query.end, subject.start, subject.end]).toEqual([0, 1, 0, 1]);
  expect(region.value.queryFeatures.map(({ id }) => id)).toEqual(["a"]);
  expect(region.value.subjectFeatures.map(({ id }) => id)).toEqual(["x"]);
});
