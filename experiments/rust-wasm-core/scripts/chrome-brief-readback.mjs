import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sha256 } from "./chrome-brief-inputs.mjs";
import { latencyMs, pairSchedule, readLatencyPairs, workloadPlan } from "./chrome-brief-plan.mjs";

const [dir] = process.argv.slice(2);
assert(dir && process.argv.length === 3, "Usage: chrome-brief-readback.mjs <evidence directory>");
const read = (name) => readFile(join(dir, name), "utf8");
const [planBytes, rawBytes, sealBytes] = await Promise.all(
  ["plan.json", "runs.jsonl", "complete.json"].map(read),
);
const plan = JSON.parse(planBytes);
const seal = JSON.parse(sealBytes);
const raw = rawBytes
  .trimEnd()
  .split("\n")
  .map((line) => JSON.parse(line));
assert.equal(plan.schema, "synvista-co-c-chrome-brief/1");
assert.equal(sha256(planBytes), seal.planSha256);
assert.equal(sha256(rawBytes), seal.runsSha256);
assert.equal(plan.source, seal.source);
assert.equal(typeof plan.smoke, "boolean");
assert.deepEqual(
  plan.workload,
  workloadPlan(plan.smoke),
  "Unexpected Interactive100 workload plan",
);
const schedule = plan.smoke ? pairSchedule().slice(0, 1) : pairSchedule();
assert.deepEqual(plan.latency, schedule);
assert.deepEqual(plan.rss, schedule.slice(0, 5));
const profiles = new Set();
let lastEnd = 0;
for (const row of raw) {
  assert.equal(row.planSha256, seal.planSha256);
  assert.equal(row.ok, true);
  assert(["latency", "rss"].includes(row.scenario));
  assert(row.endedMs > row.startedMs && row.startedMs >= lastEnd, "Lanes must execute serially");
  lastEnd = row.endedMs;
  assert.equal(row.browser.version, plan.chrome.version);
  assert.equal(row.browser.executable, plan.chrome.executable);
  assert(!profiles.has(row.browser.profile), "Reused Chrome profile");
  profiles.add(row.browser.profile);
  assert.deepEqual(
    row.requested,
    [
      ...Object.keys(plan.commonAssets),
      ...Object.keys(plan.candidates[row.candidate].qualifiedServedSha256),
    ].sort(),
  );
  const { fingerprint, ...input } = plan.inputs[row.seed];
  assert.equal(input.counts.features, plan.workload.features);
  if (row.scenario === "rss") assert.equal(row.fingerprint, fingerprint);
  else {
    assert.deepEqual(row.input, input);
    assert.equal(row.verification.fingerprint, fingerprint);
    assert.equal(row.verification.outputs, 103);
    assert.equal(row.verification.viewports, 12);
    assert.equal(row.verification.releasedSelections, 25);
    assert.equal(row.verification.preparedReleased, true);
  }
}
const latencyCount = 2 * plan.latency.length;
assert(raw.slice(0, latencyCount).every(({ scenario }) => scenario === "latency"));
assert(raw.slice(latencyCount).every(({ scenario }) => scenario === "rss"));
const latency = readLatencyPairs(plan.latency, raw.slice(0, latencyCount)).map(
  ({ ts, rust, ...pair }) => ({
    ...pair,
    ts: latencyMs(ts.clocks),
    rust: latencyMs(rust.clocks),
  }),
);

assert.equal(raw.length - latencyCount, 2 * plan.rss.length);
const CANONICAL_RSS_CHECKPOINTS = [
  "module-ready",
  "input-ready",
  "prepared-settled",
  "released-settled",
];
const isValidRssBytes = (value) => Number.isSafeInteger(value) && value > 0;
assert.deepEqual(
  plan.measurement?.rss?.checkpoints,
  CANONICAL_RSS_CHECKPOINTS,
  "Unexpected RSS checkpoint plan",
);
const rss = plan.rss.map(({ block, seed, order }, index) => {
  const pair = raw.slice(latencyCount + 2 * index, latencyCount + 2 * index + 2);
  const entries = pair.map((row, i) => {
    assert.deepEqual([row.block, row.seed, row.candidate], [block, seed, order[i]]);
    const scans = row.samples;
    assert(Array.isArray(scans) && scans.length > 0, "RSS lane is missing sample scans");
    for (const scan of scans) {
      assert(
        scan !== null && typeof scan === "object" && !Array.isArray(scan),
        "Malformed RSS sample scan",
      );
      assert(
        typeof scan.label === "string" &&
          Number.isFinite(scan.startMs) &&
          Number.isFinite(scan.endMs),
        "Malformed RSS sample metadata",
      );
    }
    const tagged = scans.filter(({ label }) => label !== "periodic");
    assert.deepEqual(
      tagged.map(({ label }) => label),
      CANONICAL_RSS_CHECKPOINTS,
      "Unexpected RSS checkpoint labels",
    );
    assert(
      scans.every(
        ({ startMs, endMs }, idx) => startMs >= (scans[idx - 1]?.endMs ?? 0) && endMs >= startMs,
      ),
      "Expected monotonic RSS sample timestamps",
    );
    const [module, input, prepared, released] = tagged;
    assert(
      tagged.every(({ rssBytes }) => isValidRssBytes(rssBytes)),
      "Invalid checkpoint RSS reading",
    );
    const window = scans.slice(scans.indexOf(input), scans.indexOf(prepared) + 1);
    const usableWindowBytes = [];
    let unusableScans = 0;
    for (const scan of window) {
      if (scan.rssBytes === null) {
        unusableScans += 1;
      } else {
        assert(isValidRssBytes(scan.rssBytes), "Invalid periodic RSS reading");
        usableWindowBytes.push(scan.rssBytes);
      }
    }
    assert(usableWindowBytes.length > 0, "RSS window has no usable readings");
    for (const scan of scans) {
      if (scan.label === "periodic" && scan.rssBytes !== null) {
        assert(isValidRssBytes(scan.rssBytes), "Invalid periodic RSS reading");
      }
    }
    const mib = (bytes) => bytes / 2 ** 20;
    return [
      row.candidate,
      {
        moduleReadyMiB: mib(module.rssBytes),
        inputReadyMiB: mib(input.rssBytes),
        preparedSettledMiB: mib(prepared.rssBytes),
        releasedSettledMiB: mib(released.rssBytes),
        windowMaximumMiB: mib(Math.max(...usableWindowBytes)),
        largestStartGapMs: Math.max(
          ...window.slice(1).map(({ startMs }, idx) => startMs - window[idx].startMs),
        ),
        unusableScans,
      },
    ];
  });
  return { block, seed, order, ...Object.fromEntries(entries) };
});

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

function summarize(pairs, fields) {
  return Object.fromEntries(
    fields.map((field) => {
      const ts = pairs.map((pair) => pair.ts[field]);
      const rust = pairs.map((pair) => pair.rust[field]);
      const difference = rust.map((value, i) => value - ts[i]);
      return [
        field,
        {
          tsMedian: median(ts),
          rustMedian: median(rust),
          pairedDifferenceMedian: median(difference),
          pairedDifferenceRange: [Math.min(...difference), Math.max(...difference)],
          pairedPercentMedian: ts.every((value) => value > 0)
            ? median(rust.map((value, i) => 100 * (value / ts[i] - 1)))
            : null,
          rustLower: difference.filter((value) => value < 0).length,
        },
      ];
    }),
  );
}

console.log(
  JSON.stringify(
    {
      smoke: plan.smoke,
      laneCount: raw.length,
      planSha256: seal.planSha256,
      latencyMs: summarize(latency, [
        "module",
        "prepare",
        "setup",
        "startup",
        "actions",
        "release",
        "total",
      ]),
      latencyPairs: latency,
      rssMiB: summarize(rss, [
        "moduleReadyMiB",
        "inputReadyMiB",
        "preparedSettledMiB",
        "windowMaximumMiB",
        "releasedSettledMiB",
      ]),
      rssPairs: rss,
    },
    null,
    2,
  ),
);
