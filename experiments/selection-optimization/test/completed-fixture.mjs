import { fixture } from "../bench/fixture.mjs";

export function completedFixture() {
  const data = fixture(0);
  data.datasetId = "literal";
  data.revision = "r1";
  for (const [side, rows] of [
    [
      "query",
      [
        ["qU", 2, 3, "transcript", "reverse"],
        ["qB", 4, 8, "unknown", "unknown", ""],
        ["qA", -0, 10, "gene", "forward", "α"],
        ["qTouch", 10, 12, "gene", "unknown"],
      ],
    ],
    [
      "subject",
      [
        ["sB", 5, 9, "gene", "reverse", "δ\ud800"],
        ["sU", 1, 2, "transcript", "unknown"],
        ["sA", 0, 10, "gene", "forward"],
        ["sTouch", 10, 12, "gene", "unknown"],
      ],
    ],
  ])
    for (const [id, start, end, kind, strand, label] of rows)
      data.features.push({
        annotationSetId: side,
        id,
        sequence: { assemblyId: side, sequenceId: "c0" },
        start,
        end,
        kind,
        strand,
        ...(label === undefined ? {} : { label }),
      });
  for (const [id, query, subject] of [
    ["pAlt", "qA", "sB"],
    ["pMain", "qA", "sA"],
    ["pB", "qB", "sA"],
    ["pTouch", "qTouch", "sTouch"],
  ])
    data.anchorPairs.push({
      id,
      query: { annotationSetId: "query", featureId: query },
      subject: { annotationSetId: "subject", featureId: subject },
    });
  const region = (side) => ({
    sequence: { assemblyId: side, sequenceId: "c0" },
    start: 0,
    end: 10,
  });
  return { data, request: { query: region("query"), subject: region("subject") } };
}
