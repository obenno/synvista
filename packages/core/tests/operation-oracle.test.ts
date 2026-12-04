import { expect, test } from "vitest";
import {
  prepareDataset,
  selectRegions,
  type AnnotationFeature,
  type Region,
  type RegionMode,
  type RegionRequest,
  type SyntenyDataset,
} from "../src/index.js";
import { emptyDataset } from "./datasets.js";

const max = Number.MAX_SAFE_INTEGER;
const high = max - 100;
const known = { assemblyId: "aq", sequenceId: "chr1" };
const draft = { assemblyId: "aq", sequenceId: "draft" };

function fixture(): SyntenyDataset {
  const data = emptyDataset();
  data.sequences[0]!.length = max;
  data.sequences.push({ assemblyId: "aq", id: "draft", length: null });
  data.annotationSets[1]!.assemblyId = "aq";
  data.comparison.query.sequenceIds = ["draft", "chr1"];
  data.comparison.subject = {
    assemblyId: "aq",
    annotationSetId: "ns",
    sequenceIds: ["chr1", "draft"],
  };
  const feature = (
    annotationSetId: string,
    id: string,
    sequence: Region["sequence"],
    start: number,
    end: number,
  ): AnnotationFeature => ({
    annotationSetId,
    id,
    sequence,
    start,
    end,
    kind: "gene",
    strand: "forward",
  });
  data.features = [
    feature("nq", "\ue000", known, high + 2, high + 9),
    feature("nq", "😀", known, high + 2, high + 9),
    feature("ns", "first", draft, 0, 1),
    feature("nq", "\ud800", known, high + 2, high + 9),
    feature("nq", "touches-left", known, high, high + 2),
    feature("nq", "long", known, 0, high + 61),
    feature("ns", "long", known, 0, high + 61),
    feature("ns", "touches-right", known, high + 61, high + 62),
    feature("nq", "last", known, max - 1, max),
    feature("nq", "first", draft, 0, 1),
    feature("ns", "unmatched", draft, 20, 25),
    feature("nq", "same-start-shorter", known, high + 2, high + 3),
  ];
  data.anchorPairs = [
    ["zero", "first", "first"],
    ["one", "😀", "long"],
    ["cross", "😀", "first"],
    ["two", "\ud800", "long"],
    ["without-observations", "\ue000", "long"],
  ].map(([id, query, subject]) => ({
    id: id!,
    query: { annotationSetId: "nq", featureId: query! },
    subject: { annotationSetId: "ns", featureId: subject! },
  }));
  data.observations = ["one", "two", "cross", "one", "zero", "two"].map((pairId, index) => ({
    id: `evidence-${index}`,
    pairId,
    sourceId: "manual",
    sourceGroup: null,
    sourceRecord: null,
    scores: [{ raw: `${index}L`, definitionId: null, numericValue: null }],
    tags: [],
  }));
  return data;
}

// Independent S1 scan adapted from ce43993:test/oracle.mjs. Only reads input rows.
function scan(data: SyntenyDataset, request: RegionRequest) {
  function collect(side: "query" | "subject") {
    const { sequence, start, end } = request[side];
    const mode = request[`${side}Mode`];
    return data.features
      .filter(
        (feature) =>
          feature.annotationSetId === data.comparison[side].annotationSetId &&
          feature.sequence.assemblyId === sequence.assemblyId &&
          feature.sequence.sequenceId === sequence.sequenceId &&
          (mode === "overlap"
            ? Math.min(feature.end, end) > Math.max(feature.start, start)
            : feature.start >= start && feature.end <= end),
      )
      .sort(
        (a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
  }
  const queryFeatures = collect("query");
  const subjectFeatures = collect("subject");
  const pairs = data.anchorPairs.filter(
    (pair) =>
      queryFeatures.some(
        ({ id, annotationSetId }) =>
          pair.query.featureId === id && pair.query.annotationSetId === annotationSetId,
      ) &&
      subjectFeatures.some(
        ({ id, annotationSetId }) =>
          pair.subject.featureId === id && pair.subject.annotationSetId === annotationSetId,
      ),
  );
  return {
    datasetId: data.datasetId,
    revision: data.revision,
    queryMode: request.queryMode ?? "contained",
    subjectMode: request.subjectMode ?? "contained",
    queryFeatures,
    subjectFeatures,
    pairs,
    observations: data.observations.filter((row) => pairs.some((pair) => row.pairId === pair.id)),
  };
}

test("region results match independent scans across sequences, half-open edges and the safe integer range", () => {
  const data = fixture();
  const prepared = prepareDataset(data);
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.diagnostics));
  const modes: readonly RegionMode[] = ["contained", "overlap"];
  const regions: readonly Region[] = [
    { sequence: draft, start: 0, end: 1 },
    { sequence: draft, start: 0, end: 25 },
    { sequence: draft, start: 40, end: max }, // Unknown length; beyond observed and data extents.
    { sequence: known, start: high, end: high + 2 },
    { sequence: known, start: high + 2, end: high + 61 },
    { sequence: known, start: high + 61, end: high + 70 },
    { sequence: known, start: max - 1, end: max },
  ];
  for (const query of regions)
    for (const subject of regions)
      for (const queryMode of modes)
        for (const subjectMode of modes) {
          const request = { query, subject, queryMode, subjectMode };
          expect(selectRegions(prepared.value, request), JSON.stringify(request)).toEqual({
            ok: true,
            value: scan(data, request),
            diagnostics: [],
          });
        }
});
