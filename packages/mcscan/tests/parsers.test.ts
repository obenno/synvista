import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { parseAnchors, parseBed, parseChromSizes, sha256Utf8 } from "../src/index.js";

describe("parseBed", () => {
  test("parses 4-, 5-, and 6-column BED rows and preserves #-prefixed IDs", () => {
    const bed = [
      "chr1\t0\t100\tgene1",
      "chr1\t150\t300\tgene2\t50",
      "#chr2\t10\t20\t#gene3\t0\t+",
      "chr2\t30\t40\t###gene4\t.\t-",
      "chr2\t50\t60\tgene5\t.\t.",
      "chr2\t70\t80\tgene6\t.\t?",
      "chr2\t90\t100\tgene7\t.\t",
      "",
    ].join("\n");

    const result = parseBed(bed, { sourceId: "bed-1" });
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.records).toEqual([
      {
        sequenceId: "chr1",
        id: "gene1",
        start: 0,
        end: 100,
        score: null,
        strand: "unknown",
        row: 1,
        raw: "chr1\t0\t100\tgene1",
      },
      {
        sequenceId: "chr1",
        id: "gene2",
        start: 150,
        end: 300,
        score: "50",
        strand: "unknown",
        row: 2,
        raw: "chr1\t150\t300\tgene2\t50",
      },
      {
        sequenceId: "#chr2",
        id: "#gene3",
        start: 10,
        end: 20,
        score: "0",
        strand: "forward",
        row: 3,
        raw: "#chr2\t10\t20\t#gene3\t0\t+",
      },
      {
        sequenceId: "chr2",
        id: "###gene4",
        start: 30,
        end: 40,
        score: ".",
        strand: "reverse",
        row: 4,
        raw: "chr2\t30\t40\t###gene4\t.\t-",
      },
      {
        sequenceId: "chr2",
        id: "gene5",
        start: 50,
        end: 60,
        score: ".",
        strand: "unknown",
        row: 5,
        raw: "chr2\t50\t60\tgene5\t.\t.",
      },
      {
        sequenceId: "chr2",
        id: "gene6",
        start: 70,
        end: 80,
        score: ".",
        strand: "unknown",
        row: 6,
        raw: "chr2\t70\t80\tgene6\t.\t?",
      },
      {
        sequenceId: "chr2",
        id: "gene7",
        start: 90,
        end: 100,
        score: ".",
        strand: "unknown",
        row: 7,
        raw: "chr2\t90\t100\tgene7\t.\t",
      },
    ]);
  });

  test("reports structured errors for invalid intervals, invalid strands, missing IDs, and duplicate IDs", () => {
    const bed = [
      "chr1\t10\t10\tzeroWidth",
      "chr1\t20\t10\tinverted",
      "chr1\t-1\t10\tnegative",
      "chr1\t1.5\t10\tfractional",
      "chr1\t0\t9007199254740992\tunsafeInt",
      "chr1\t0\t10\tbadStrand\t0\t*",
      "chr1\t0\t10\t",
      "chr1\t0\t10\tdup",
      "chr1\t20\t30\tdup",
    ].join("\r\n");

    const result = parseBed(bed, { sourceId: "bad-bed" });
    expect(result.ok).toBe(false);
    const byRow = new Map(result.diagnostics.map((d) => [d.row, d]));
    expect(byRow.get(1)?.code).toBe("invalid-interval");
    expect(byRow.get(2)?.code).toBe("invalid-interval");
    expect(byRow.get(3)?.code).toBe("invalid-interval");
    expect(byRow.get(4)?.code).toBe("invalid-interval");
    expect(byRow.get(5)?.code).toBe("invalid-interval");
    expect(byRow.get(6)?.code).toBe("invalid-bed");
    expect(byRow.get(6)?.field).toBe("strand");
    expect(byRow.get(7)?.code).toBe("invalid-bed");
    expect(byRow.get(9)?.code).toBe("duplicate-id");
    expect(
      result.diagnostics.every((d) => d.severity === "error" && d.sourceId === "bad-bed"),
    ).toBe(true);
  });
});

describe("parseAnchors", () => {
  test("parses ### groups, preserves #-prefixed and ###-prefixed IDs, and keeps raw score strings", () => {
    const anchors = [
      "###",
      "q1\ts1\t100",
      "#q2\t#s2\t7L",
      "###q3\t###s3\t1e-50",
      "### block 2 metadata",
      "q4\ts4\t42.5",
      "",
    ].join("\n");

    const result = parseAnchors(anchors, { sourceId: "seed-1" });
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.groups).toHaveLength(2);
    expect(result.groups[0]).toEqual({
      ordinal: 1,
      row: 1,
      rawHeader: "###",
      entries: [
        { queryId: "q1", subjectId: "s1", score: "100", row: 2, raw: "q1\ts1\t100" },
        { queryId: "#q2", subjectId: "#s2", score: "7L", row: 3, raw: "#q2\t#s2\t7L" },
        {
          queryId: "###q3",
          subjectId: "###s3",
          score: "1e-50",
          row: 4,
          raw: "###q3\t###s3\t1e-50",
        },
      ],
    });
    expect(result.groups[1]).toEqual({
      ordinal: 2,
      row: 5,
      rawHeader: "### block 2 metadata",
      entries: [{ queryId: "q4", subjectId: "s4", score: "42.5", row: 6, raw: "q4\ts4\t42.5" }],
    });
  });

  test("rejects anchor rows before ### and malformed rows", () => {
    const anchors = [
      "orphanQ\torphanS\t10",
      "###",
      "twoCols\tonly",
      "four\tcols\t10\textra",
      "q1\ts1\t   ",
      "\ts1\t10",
      "###notASeparator",
    ].join("\n");

    const result = parseAnchors(anchors, { sourceId: "bad-anchors" });
    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((d) => [d.row, d.code])).toEqual([
      [1, "invalid-anchor"],
      [3, "invalid-anchor"],
      [4, "invalid-anchor"],
      [5, "invalid-anchor"],
      [6, "invalid-anchor"],
      [7, "invalid-anchor"],
    ]);
    expect(result.diagnostics.every((d) => d.sourceId === "bad-anchors")).toBe(true);
  });
});

describe("parseChromSizes", () => {
  test("parses 2-column .chrom.sizes and 5-column .fai TSV preserving #-prefixed sequence IDs", () => {
    const fai = ["chr1\t50000\t6\t60\t61", "#chr2\t12000\t50840\t60\t61", "chr3\t900", ""].join(
      "\n",
    );

    const result = parseChromSizes(fai, { sourceId: "fai-1", sourceLabel: "genome.fa.fai" });
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.lengths).toEqual([
      { sequenceId: "chr1", length: 50000, source: "genome.fa.fai", row: 1 },
      { sequenceId: "#chr2", length: 12000, source: "genome.fa.fai", row: 2 },
      { sequenceId: "chr3", length: 900, source: "genome.fa.fai", row: 3 },
    ]);
  });

  test("rejects non-positive, non-integer, unsafe-integer, malformed, and duplicate sequence lengths", () => {
    const bad = [
      "chr1\t0",
      "chr2\t-100",
      "chr3\t12.5",
      "chr4\t9007199254740992",
      "singleColOnly",
      "\t1000",
      "chrOk\t1000",
      "chrOk\t2000",
    ].join("\n");

    const result = parseChromSizes(bad, { sourceId: "bad-sizes" });
    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((d) => [d.row, d.code])).toEqual([
      [1, "invalid-chrom-sizes"],
      [2, "invalid-chrom-sizes"],
      [3, "invalid-chrom-sizes"],
      [4, "invalid-chrom-sizes"],
      [5, "invalid-chrom-sizes"],
      [6, "invalid-chrom-sizes"],
      [8, "duplicate-id"],
    ]);
  });
});

describe("sha256Utf8", () => {
  test("matches Node TextEncoder UTF-8 replacement for trailing lone high surrogates and valid surrogate pairs", () => {
    const cases = ["\ud800", "prefix-\ud800", "\ud800abc", "\udc00", "ok-\ud83d\ude00-\udbff"];
    for (const input of cases) {
      const expected = createHash("sha256").update(new TextEncoder().encode(input)).digest("hex");
      expect(sha256Utf8(input)).toBe(expected);
    }
  });
});
