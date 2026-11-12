import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fixture, requests } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
// Transport only; numeric kernel parity remains checked against independent oracle.
import { validate, columns, queryArgs } from "../dist/input.js";

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: false });
const data = fixture(800, 991);
const context = validate(data);
const numeric = columns(context);
const reqs = ["sparse", "medium", "broad"].flatMap((kind) => requests(data, kind, 10));
writeFileSync(join(out, "data.bin"), Buffer.from(numeric.buffer));
writeFileSync(
  join(out, "queries.bin"),
  Buffer.from(new Float64Array(reqs.flatMap((r) => queryArgs(context, r))).buffer),
);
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
const counts = expected.map((row) => row.slice(0, 3));
const checksum = (rows) =>
  rows
    .flat()
    .reduce((hash, x) => BigInt.asUintN(64, hash * 31n + BigInt(x)), 0n)
    .toString();
const binary = new URL("../target/release/native-bench", import.meta.url).pathname;
const commands = [];
for (const mode of ["ordinals", "direct-count"]) {
  const args = [
    join(out, "data.bin"),
    String(data.features.length),
    String(data.anchorPairs.length),
    String(context.groupCount),
    join(out, "queries.bin"),
  ];
  if (mode === "direct-count") args.push("--count");
  for (const dump of [true, false]) {
    const flags = dump ? [...args, "--dump"] : args;
    const result = spawnSync(binary, flags, { encoding: "utf8" });
    commands.push({
      command: [binary, ...flags],
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    });
    writeFileSync(join(out, "commands.json"), JSON.stringify(commands, null, 2) + "\n");
    assert.equal(result.status, 0, result.stderr);
    const parsed = JSON.parse(result.stdout);
    if (dump) assert.deepEqual(parsed, mode === "direct-count" ? counts : expected);
    else {
      assert.equal(parsed.queryMs.length, reqs.length);
      assert.equal(parsed.checksum, checksum(mode === "direct-count" ? counts : expected));
      if (mode === "direct-count") assert.equal(parsed.mode, "direct-count");
      writeFileSync(join(out, `${mode}.json`), JSON.stringify(parsed, null, 2) + "\n", {
        flag: "wx",
      });
    }
  }
}
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
writeFileSync(
  join(out, "accepted.json"),
  JSON.stringify(
    {
      requests: reqs.length,
      nativeBinarySha256: sha(readFileSync(binary)),
      numericSha256: sha(readFileSync(join(out, "data.bin"))),
      queriesSha256: sha(readFileSync(join(out, "queries.bin"))),
      ordinalChecksum: checksum(expected),
      countChecksum: checksum(counts),
      scope:
        "Actual native count() mode plus retained ordinal mode, exact oracle parity; three warm-up passes then 30 individual numeric samples/mode, not JS completed-consumer latency. Run only under shared flock.",
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify({ accepted: true, requests: reqs.length, modes: 2 }));
