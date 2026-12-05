import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { generateDataset, generateRequests } from "../../core-ownership/consumers/generate.mjs";
import { oracleSessionLayout } from "../../core-ownership/test/session-oracle.mjs";
import { pairSchedule } from "../scripts/chrome-brief-plan.mjs";

const evidence = new URL("../evidence/chrome-brief-2026-12-02/", import.meta.url);
const readbackScript = fileURLToPath(
  new URL("../scripts/chrome-brief-readback.mjs", import.meta.url),
);
const readback = (directory) =>
  spawnSync(process.execPath, [readbackScript, directory], { encoding: "utf8" });

async function readbackCopy(t, edit) {
  const dir = await mkdtemp(join(tmpdir(), "synvista-chrome-readback-"));
  t.after(() => rm(dir, { recursive: true }));
  const [planBytes, runsBytes, sealBytes] = await Promise.all(
    ["plan.json", "runs.jsonl", "complete.json"].map((file) =>
      readFile(new URL(file, evidence), "utf8"),
    ),
  );
  const plan = JSON.parse(planBytes);
  const rows = runsBytes
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  edit(plan, rows);

  // Keep the outer seal valid so rejection depends on the evidence contract.
  const sha256 = (text) => createHash("sha256").update(text).digest("hex");
  const planText = JSON.stringify(plan) + "\n";
  const planSha256 = sha256(planText);
  const runsText = rows.map((row) => JSON.stringify({ ...row, planSha256 }) + "\n").join("");
  const seal = { ...JSON.parse(sealBytes), planSha256, runsSha256: sha256(runsText) };
  await Promise.all([
    writeFile(join(dir, "plan.json"), planText),
    writeFile(join(dir, "runs.jsonl"), runsText),
    writeFile(join(dir, "complete.json"), JSON.stringify(seal) + "\n"),
  ]);
  return readback(dir);
}

test("each fixed seed runs once in each order, with ten serial pair slots", () => {
  assert.deepEqual(
    pairSchedule().map(({ seed, order }) => [seed, order[0]]),
    [
      [11, "ts"],
      [23, "rust"],
      [37, "ts"],
      [51, "rust"],
      [71, "ts"],
      [11, "rust"],
      [23, "ts"],
      [37, "rust"],
      [51, "ts"],
      [71, "rust"],
    ],
  );
  for (const { order } of pairSchedule()) assert.deepEqual([...order].sort(), ["rust", "ts"]);
  assert.equal(new Set(pairSchedule().map(({ block }) => block)).size, 10);
});

test("a failed compact-selection release invalidates the session and still releases preparation", async () => {
  const { measureInteractive } = await import("../scripts/chrome-brief-session.mjs");
  const data = generateDataset({ features: 200 });
  const ok = (value) => ({ ok: true, value });
  let preparedReleased = false;
  const core = {
    prepareDataset: () => ok({ datasetId: "fixture", revision: "r1", fingerprint: "fixture" }),
    summarizeDataset: () => ok({}),
    selectBlock: () => ok({}),
    layoutParallel: () => ok({}),
    countRegions: () => ok({}),
    selectRegionHandle: () => ok({}),
    inspectSelection: () => ok({}),
    disposeSelection: () => ({ ok: false, diagnostics: [{ code: "selection-release-failed" }] }),
    disposePrepared: () => {
      preparedReleased = true;
      return ok(undefined);
    },
  };
  assert.throws(
    () => measureInteractive(core, data, generateRequests(data)),
    /selection-release-failed/,
  );
  assert.equal(preparedReleased, true);
});

test("the full-output verifier accepts contract-sized pixel noise and rejects changed evidence", async () => {
  const { verifyUsefulOutput } = await import("../scripts/chrome-brief-verify.mjs");
  const data = generateDataset({ features: 200 });
  const visible = ["b0", "b1"];
  const layout = [
    oracleSessionLayout(data, { width: 1024, height: 400 }, visible),
    oracleSessionLayout(data, { width: 640, height: 320 }, visible),
  ];
  layout[0].ribbons[0].commands[0][1] += 5e-10;
  verifyUsefulOutput(data, "L", visible, layout);
  layout[0].ribbons[0].commands[0][1] += 5e-7;
  assert.throws(() => verifyUsefulOutput(data, "L", visible, layout), /commands/);

  const request = generateRequests(data)[0]; // Empty interval beyond the generated features.
  const empty = { queryFeatures: 0, subjectFeatures: 0, pairs: 0, observations: 0 };
  verifyUsefulOutput(data, "Q", request, empty);
  assert.throws(
    () => verifyUsefulOutput(data, "Q", request, { ...empty, observations: 1 }),
    /observations/,
  );
});

test("post-release verification rejects transport errors as disposal evidence", async () => {
  const { verifyMeasuredOutputs } = await import("../scripts/chrome-brief-verify.mjs");
  const data = generateDataset({ features: 200 });
  const fingerprint = "fixture-fingerprint";
  const measured = {
    prepared: { datasetId: data.datasetId, revision: data.revision, fingerprint },
    outputs: [],
    releasedSelections: Array.from({ length: 25 }, (_, id) => ({ id })),
  };
  const failure = (code) => () => ({ ok: false, diagnostics: [{ code }] });
  const core = {
    summarizeDataset: failure("invalid-prepared"),
    inspectSelection: failure("invalid-selection"),
  };
  assert.throws(
    () =>
      verifyMeasuredOutputs(
        { ...core, summarizeDataset: failure("transport-error") },
        data,
        [],
        measured,
        fingerprint,
      ),
    /Expected invalid-prepared after release/,
  );
  assert.throws(
    () =>
      verifyMeasuredOutputs(
        { ...core, inspectSelection: failure("transport-error") },
        data,
        [],
        measured,
        fingerprint,
      ),
    /Expected invalid-selection after release/,
  );
});

test("raw readback requires the planned order and the same verified exact public results", async () => {
  const { readLatencyPairs } = await import("../scripts/chrome-brief-plan.mjs");
  const plan = [{ block: 1, seed: 11, order: ["rust", "ts"] }];
  const common = {
    block: 1,
    seed: 11,
    ok: true,
    verification: {
      fingerprint: "same-input",
      exact: { sha256: "a".repeat(64), bytes: 500 },
      geometry: { sha256: "c".repeat(64), bytes: 300 },
    },
  };
  const rust = { ...common, candidate: "rust" };
  const ts = { ...common, candidate: "ts" };
  assert.deepEqual(readLatencyPairs(plan, [rust, ts]), [
    { block: 1, seed: 11, order: plan[0].order, rust, ts },
  ]);
  assert.throws(() => readLatencyPairs(plan, [ts, rust]), /planned order/);
  assert.throws(() => readLatencyPairs(plan, [rust]), /complete pairs/);
  assert.throws(
    () =>
      readLatencyPairs(plan, [
        rust,
        {
          ...ts,
          verification: { ...ts.verification, exact: { sha256: "b".repeat(64), bytes: 500 } },
        },
      ]),
    /exact results/,
  );
});

test("Git-only readback rejects matching but missing or malformed exact receipts", async (t) => {
  for (const receipt of [
    undefined,
    { sha256: "bad", bytes: 500 },
    { sha256: "a".repeat(64), bytes: 0 },
  ]) {
    const { status, stderr } = await readbackCopy(t, (_plan, rows) => {
      for (const row of rows.slice(0, 2)) row.verification.exact = receipt;
    });
    assert.equal(status, 1, stderr);
    assert.match(stderr, /Invalid exact output receipt/);
  }
});

test("Git-only readback requires a well-formed geometry receipt for each lane", async (t) => {
  for (const receipt of [
    undefined,
    { sha256: "bad", bytes: 500 },
    { sha256: "a".repeat(64), bytes: 0 },
  ]) {
    const { status, stderr } = await readbackCopy(t, (_plan, rows) => {
      rows[1].verification.geometry = receipt;
    });
    assert.equal(status, 1, stderr);
    assert.match(stderr, /Invalid geometry output receipt/);
  }

  // Readback consumes the receipt of the browser's tolerance check, not exact equality.
  const { status, stderr } = await readbackCopy(t, (_plan, rows) => {
    rows[1].verification.geometry = { sha256: "b".repeat(64), bytes: 6_000_000 };
  });
  assert.equal(status, 0, stderr);
});

test("Git-only readback rejects a changed operation order even with the same action mix", async (t) => {
  const { status, stderr } = await readbackCopy(t, (plan) => {
    plan.workload.actions = [...plan.workload.actions].reverse().join("");
  });
  assert.equal(status, 1, stderr);
  assert.match(stderr, /Unexpected Interactive100 workload plan/);
});

test("Git-only readback rejects malformed periodic RSS readings and altered checkpoint plans", async (t) => {
  for (const [label, mutate, expectedError] of [
    [
      "missing rssBytes",
      (_plan, rows) => {
        const rssRow = rows.find((row) => row.scenario === "rss");
        const periodic = rssRow.samples.find((scan) => scan.label === "periodic");
        delete periodic.rssBytes;
      },
      /Invalid periodic RSS reading/,
    ],
    [
      "string rssBytes",
      (_plan, rows) => {
        const rssRow = rows.find((row) => row.scenario === "rss");
        const periodic = rssRow.samples.find((scan) => scan.label === "periodic");
        periodic.rssBytes = "1048576";
      },
      /Invalid periodic RSS reading/,
    ],
    [
      "zero rssBytes",
      (_plan, rows) => {
        const rssRow = rows.find((row) => row.scenario === "rss");
        const periodic = rssRow.samples.find((scan) => scan.label === "periodic");
        periodic.rssBytes = 0;
      },
      /Invalid periodic RSS reading/,
    ],
    [
      "negative rssBytes",
      (_plan, rows) => {
        const rssRow = rows.find((row) => row.scenario === "rss");
        const periodic = rssRow.samples.find((scan) => scan.label === "periodic");
        periodic.rssBytes = -1024;
      },
      /Invalid periodic RSS reading/,
    ],
    [
      "non-integer rssBytes",
      (_plan, rows) => {
        const rssRow = rows.find((row) => row.scenario === "rss");
        const periodic = rssRow.samples.find((scan) => scan.label === "periodic");
        periodic.rssBytes = 1048576.5;
      },
      /Invalid periodic RSS reading/,
    ],
    [
      "non-object scan",
      (_plan, rows) => {
        const rssRow = rows.find((row) => row.scenario === "rss");
        const index = rssRow.samples.findIndex((scan) => scan.label === "periodic");
        rssRow.samples[index] = null;
      },
      /Malformed RSS sample scan/,
    ],
    [
      "altered checkpoint labels in plan and rows",
      (plan, rows) => {
        plan.measurement.rss.checkpoints = [
          "module-ready",
          "input-ready",
          "custom-checkpoint",
          "released-settled",
        ];
        for (const row of rows) {
          if (row.scenario !== "rss") continue;
          const scan = row.samples.find((sample) => sample.label === "prepared-settled");
          if (scan) scan.label = "custom-checkpoint";
        }
      },
      /Unexpected RSS checkpoint plan/,
    ],
  ]) {
    const { status, stderr } = await readbackCopy(t, mutate);
    assert.equal(status, 1, `${label}: ${stderr}`);
    assert.match(stderr, expectedError, label);
  }
});

test("Git-only readback accepts explicitly unavailable periodic rssBytes null and counts unusableScans", async (t) => {
  const { status, stderr, stdout } = await readbackCopy(t, (_plan, rows) => {
    const rssRow = rows.find((row) => row.scenario === "rss");
    const periodics = rssRow.samples.filter((scan) => scan.label === "periodic");
    assert(periodics.length >= 2);
    periodics[0].rssBytes = null;
    periodics[1].rssBytes = null;
  });
  assert.equal(status, 0, stderr);
  const result = JSON.parse(stdout);
  const firstPair = result.rssPairs[0];
  const firstCandidate = firstPair.order[0];
  assert.equal(firstPair[firstCandidate].unusableScans, 2);
  assert.equal(Number.isFinite(firstPair[firstCandidate].windowMaximumMiB), true);
  assert(firstPair[firstCandidate].windowMaximumMiB > 0);
});

test("Git-only readback reproduces the committed run's pair counts and headline medians", () => {
  const { status, stderr, stdout } = readback(fileURLToPath(evidence));
  assert.equal(status, 0, stderr);
  const result = JSON.parse(stdout);
  assert.equal(result.laneCount, 30);
  assert.equal(result.latencyPairs.length, 10);
  assert.equal(result.rssPairs.length, 5);
  assert.equal(result.latencyMs.total.tsMedian, 1867.23);
  assert.equal(result.latencyMs.total.rustMedian, 3802.3225);
});

test("readback distinguishes cold setup from completed actions and includes release in total", async () => {
  const { latencyMs } = await import("../scripts/chrome-brief-plan.mjs");
  const clocks = {
    moduleStart: 1000,
    moduleReady: 3000,
    prepareStart: 3500,
    preparedAt: 7500,
    setupDone: 9500,
    actionEnds: Array.from({ length: 100 }, (_, i) => 9500 + 100 * (i + 1)),
    actionsDone: 19500,
    releasedAt: 20500,
  };
  const { module, prepare, setup, startup, actions, release, total } = latencyMs(clocks);
  assert.deepEqual(
    [module, prepare, setup, startup, actions, release, total],
    [2, 4, 2, 8.5, 10, 1, 19.5],
  );
  assert.throws(() => latencyMs({ ...clocks, releasedAt: 19500 - 1 }), /monotonic/);
});
