import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import test from "node:test";
import { fixture, requests } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";

test("native count mode returns actual count triples and retains exact ordinal dump mode", (t) => {
  const dir = mkdtempSync("/data/tmp/opencode/so-06-native-");
  t.after(() => rmSync(dir, { recursive: true }));
  // Two query features (one long), three subjects (one unmatched), three alternatives.
  const data = new Float64Array([
    -0, 1000, 0, -1, 0, 10, 11, 0, -1, 1, 10, 11, -1, 1, 0, 10, 11, -1, 1, 1, 10, 11, -1, 1, 2, 0,
    2, 0, 3, 1, 2,
  ]);
  const queries = new Float64Array([
    0, 10, 11, 1, 1, 10, 11, 0, 0, 10, 11, 0, 1, 10, 11, 0, 0, 11, 12, 0, 1, 11, 12, 1,
  ]);
  writeFileSync(`${dir}/data.bin`, Buffer.from(data.buffer));
  writeFileSync(`${dir}/queries.bin`, Buffer.from(queries.buffer));
  const args = [`${dir}/data.bin`, "5", "3", "2", `${dir}/queries.bin`];
  const run = (...flags) => {
    const result = spawnSync(
      new URL("../target/release/native-bench", import.meta.url).pathname,
      [...args, ...flags],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.deepEqual(run("--count", "--dump"), [
    [2, 3, 3],
    [1, 3, 1],
    [0, 0, 0],
  ]);
  assert.deepEqual(run("--dump"), [
    [2, 3, 3, 0, 1, 2, 3, 4, 0, 1, 2],
    [1, 3, 1, 1, 2, 3, 4, 2],
    [0, 0, 0],
  ]);
});

test("native direct-count and original ordinal dumps match independent seeded oracle on the same numeric fixture", (t) => {
  const data = fixture(800, 991);
  const reqs = ["sparse", "medium", "broad"].flatMap((kind) => requests(data, kind, 10));
  const groups = [data.comparison.query, data.comparison.subject].map((role) => role.sequenceIds);
  const ranks = [...new Set(data.features.map((f) => f.id))].sort();
  const encoded = data.features.flatMap((f) => [
    f.start,
    f.end,
    f.annotationSetId === data.comparison.query.annotationSetId
      ? groups[0].indexOf(f.sequence.sequenceId)
      : -1,
    f.annotationSetId === data.comparison.subject.annotationSetId
      ? groups[0].length + groups[1].indexOf(f.sequence.sequenceId)
      : -1,
    ranks.indexOf(f.id),
  ]);
  const ordinal = (ref) =>
    data.features.findIndex(
      (f) => f.annotationSetId === ref.annotationSetId && f.id === ref.featureId,
    );
  encoded.push(...data.anchorPairs.flatMap((p) => [ordinal(p.query), ordinal(p.subject)]));
  const args = reqs.flatMap((r) => [
    groups[0].indexOf(r.query.sequence.sequenceId),
    r.query.start,
    r.query.end,
    r.queryMode === "overlap" ? 1 : 0,
    groups[0].length + groups[1].indexOf(r.subject.sequence.sequenceId),
    r.subject.start,
    r.subject.end,
    r.subjectMode === "overlap" ? 1 : 0,
  ]);
  const directory = mkdtempSync("/data/tmp/opencode/so-06-native-oracle-");
  t.after(() => rmSync(directory, { recursive: true }));
  writeFileSync(`${directory}/data.bin`, Buffer.from(new Float64Array(encoded).buffer));
  writeFileSync(`${directory}/queries.bin`, Buffer.from(new Float64Array(args).buffer));
  const run = (flags) => {
    const result = spawnSync(
      new URL("../target/release/native-bench", import.meta.url).pathname,
      [
        `${directory}/data.bin`,
        String(data.features.length),
        String(data.anchorPairs.length),
        String(groups[0].length + groups[1].length),
        `${directory}/queries.bin`,
        ...flags,
      ],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const expected = reqs.map((r) => {
    const rows = oracle(data, r);
    return [
      rows.queryFeatures.length,
      rows.subjectFeatures.length,
      rows.anchorPairs.length,
      ...rows.queryFeatures.map((f) => data.features.indexOf(f)),
      ...rows.subjectFeatures.map((f) => data.features.indexOf(f)),
      ...rows.anchorPairs.map((p) => data.anchorPairs.indexOf(p)),
    ];
  });
  assert.deepEqual(run(["--dump"]), expected);
  assert.deepEqual(
    run(["--count", "--dump"]),
    expected.map((out) => out.slice(0, 3)),
  );
});
