import assert from "node:assert/strict";
import test from "node:test";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { createPhaseTimer, createProgressCollector } from "../scripts/capacity-timing.mjs";
import { resourcePolicy, runBounded } from "../scripts/capacity-process.mjs";

test("phase completion awaits the actual async result", async () => {
  const events = [];
  const timer = createPhaseTimer((e) => events.push(e));
  let release;
  const value = { useful: true };
  const pending = timer.phase("prepare", "processing", () => new Promise((r) => (release = r)));
  assert.deepEqual(
    events.map((e) => e.type),
    ["worker-start", "phase-start"],
  );
  assert.throws(() => timer.finish(), /unfinished/);
  await assert.rejects(
    timer.phase("overlap", "overhead", () => {}),
    /overlapping/,
  );
  release(value);
  assert.equal(await pending, value);
  assert.equal(events.at(-1).type, "phase-complete");
  const totals = timer.finish();
  assert.equal(totals.phases.length, 1);
  assert.equal(totals.totalProcessingSeconds, totals.phases[0].wallSeconds);
  assert.ok(totals.workerBodyWallSeconds >= totals.totalProcessingSeconds);
  assert.ok(totals.unattributedWorkerSeconds >= 0);
});

test("rejected async phases cannot produce completed totals", async () => {
  const failedEvents = [];
  const failed = createPhaseTimer((e) => failedEvents.push(e));
  const error = new Error("async operation failure");
  await assert.rejects(
    failed.phase("prepare", "processing", async () => {
      throw error;
    }),
    (e) => e === error,
  );
  assert.equal(failedEvents.at(-1).type, "phase-error");
  assert.throws(() => failed.finish(), /unfinished/);
});

test("file subphases survive fd3 without double counting enclosing preparation", async () => {
  const events = [],
    timer = createPhaseTimer((e) => events.push(e));
  await timer.phase("prepare", "processing", async () => {
    timer.detail({ type: "start", name: "file-encode-compress-write" });
    await Promise.resolve();
    timer.detail({ type: "complete", name: "file-encode-compress-write", wallSeconds: 0.001 });
  });
  const totals = timer.finish(),
    collector = createProgressCollector();
  collector.push(events.map((e) => JSON.stringify(e)).join("\n") + "\n", 1);
  const result = collector.finish({ successful: true });
  assert.deepEqual(result.errors, []);
  assert.equal(result.totalProcessingSeconds, totals.phases[0].wallSeconds);
  assert.equal(result.fileDetails[1].parentPhase, "prepare");
  assert.equal(result.fileDetails[1].name, "file-encode-compress-write");
});

test("interrupted file read retains its stage and partial API totals remain null", () => {
  const c = createProgressCollector();
  c.push(
    partialProgress() +
      JSON.stringify({
        type: "file-start",
        name: "file-reopen-read-decode",
        parentPhase: "prepare",
        atSeconds: 5,
      }) +
      "\n",
    11,
  );
  const result = c.finish({ successful: false, lastObservedAliveProcessSeconds: 14 });
  assert.deepEqual(result.errors, []);
  assert.equal(result.fileDetails[0].name, "file-reopen-read-decode");
  assert.equal(result.interruptedPhase.name, "prepare");
  assert.equal(result.totalProcessingSeconds, null);
  assert.equal(result.workerBodyWallSeconds, null);
});

function partialProgress() {
  return (
    [
      { type: "worker-start", atSeconds: 0 },
      { type: "phase-start", name: "input", category: "overhead", startSeconds: 1, atSeconds: 1 },
      { type: "phase-complete", name: "input", atSeconds: 3 },
      {
        type: "phase-start",
        name: "prepare",
        category: "processing",
        startSeconds: 4,
        atSeconds: 4,
      },
    ]
      .map((e) => JSON.stringify(e))
      .join("\n") + "\n"
  );
}

test("fragmented progress preserves partial phases and a conservative interruption bound", () => {
  const completed = partialProgress();
  const collector = createProgressCollector();
  collector.push(completed.slice(0, 17), 10);
  collector.push(completed.slice(17), 11);
  const partial = collector.finish({ successful: false, lastObservedAliveProcessSeconds: 14 });
  assert.deepEqual(partial.errors, []);
  assert.equal(partial.completedCategoryWallSeconds.overhead, 2);
  assert.equal(partial.totalProcessingSeconds, null);
  assert.equal(partial.workerBodyWallSeconds, null);
  assert.equal(partial.interruptedPhase.name, "prepare");
  assert.equal(partial.interruptedPhase.elapsedSecondsLowerBound, 3);
});

test("interrupted progress without a live sample has a zero lower bound", () => {
  const noSample = createProgressCollector();
  noSample.push(partialProgress(), 11);
  assert.equal(noSample.finish({ successful: false }).interruptedPhase.elapsedSecondsLowerBound, 0);
});

test("rejection elapsed time ends at rejection rather than later live samples", () => {
  const rejected = createProgressCollector();
  rejected.push(
    partialProgress() +
      JSON.stringify({ type: "phase-error", name: "prepare", atSeconds: 6 }) +
      "\n",
    11,
  );
  const rejection = rejected.finish({ successful: false, lastObservedAliveProcessSeconds: 50 });
  assert.equal(rejection.interruptedPhase.state, "rejected");
  assert.equal(rejection.interruptedPhase.elapsedSecondsLowerBound, 2);
  assert.equal(rejection.totalProcessingSeconds, null);
});

test("truncated progress cannot claim a completed measurement", () => {
  const broken = createProgressCollector();
  broken.push(partialProgress() + '{"type":', 11);
  const result = broken.finish({ successful: true });
  assert.ok(result.errors.includes("Truncated progress record"));
  assert.equal(result.complete, false);
  assert.equal(result.totalProcessingSeconds, null);
});

test("worker completion during an active phase is rejected", () => {
  const outOfOrder = createProgressCollector();
  outOfOrder.push(
    partialProgress() + JSON.stringify({ type: "worker-complete", atSeconds: 5 }) + "\n",
    11,
  );
  assert.equal(outOfOrder.finish({ successful: true }).complete, false);
});

const fixture = fileURLToPath(new URL("./capacity-worker-fixture.mjs", import.meta.url));
const policy = {
  ...resourcePolicy,
  rssCeilingBytes: 512 * 1024 ** 2,
  hostReserveBytes: 0,
  sampleMs: 10,
  timeoutMs: 5000,
};

test("successful subprocess wall covers awaited worker work and agrees with fd3 progress", async () => {
  const start = performance.now();
  const run = await runBounded([fixture, "success"], { policy });
  assert.equal(run.status, 0);
  assert.ok(run.processWallSeconds > 0);
  assert.ok(run.processWallSeconds <= (performance.now() - start) / 1000);
  assert.deepEqual(run.phaseTiming.errors, []);
  const output = JSON.parse(run.stdout);
  assert.deepEqual(run.phaseTiming.completedPhases, output.timing.phases);
  assert.equal(run.phaseTiming.totalProcessingSeconds, output.timing.totalProcessingSeconds);
  assert.ok(run.processWallSeconds >= output.timing.workerBodyWallSeconds);
});

test("rejected subprocess retains completed overhead and failed-phase elapsed time", async () => {
  const run = await runBounded([fixture, "reject"], { policy });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /fixture operation rejected/);
  assert.ok(run.processWallSeconds > 0);
  assert.equal(run.phaseTiming.completedPhases[0].name, "completed");
  assert.equal(run.phaseTiming.interruptedPhase.state, "rejected");
  assert.equal(run.phaseTiming.totalProcessingSeconds, null);
  assert.equal(run.phaseTiming.workerBodyWallSeconds, null);
});

test("timeout retains process wall and interrupted phase lower bound", async () => {
  const run = await runBounded([fixture, "timeout"], { policy: { ...policy, timeoutMs: 700 } });
  assert.equal(run.error.message, "capacity timeout");
  assert.equal(run.signal, "SIGKILL");
  assert.ok(run.processWallSeconds >= 0.7);
  assert.deepEqual(run.phaseTiming.errors, []);
  assert.equal(run.phaseTiming.completedPhases[0].name, "completed");
  assert.equal(run.phaseTiming.interruptedPhase.name, "operation");
  assert.ok(run.phaseTiming.interruptedPhase.elapsedSecondsLowerBound > 0);
  assert.ok(run.phaseTiming.interruptedPhase.elapsedSecondsLowerBound < run.processWallSeconds);
  assert.equal(run.phaseTiming.totalProcessingSeconds, null);
});

test("RSS kill retains process wall and partial progress", async () => {
  const run = await runBounded([fixture, "rss"], {
    policy: { ...policy, rssCeilingBytes: 96 * 1024 ** 2 },
  });
  assert.equal(run.error.message, "RSS qualification ceiling");
  assert.equal(run.signal, "SIGKILL");
  assert.ok(run.processWallSeconds > 0);
  assert.equal(run.phaseTiming.completedPhases[0].name, "completed");
  assert.equal(run.phaseTiming.interruptedPhase.name, "operation");
  assert.equal(run.phaseTiming.workerBodyWallSeconds, null);
});

test(
  "actual V8 heap abort retains process wall and partial progress",
  { skip: process.versions.bun ? "V8-only fixture; Bun uses JavaScriptCore" : false },
  async () => {
    const run = await runBounded(["--max-old-space-size=16", fixture, "heap-abort"], { policy });
    assert.equal(run.signal, "SIGABRT");
    assert.match(run.stderr, /heap out of memory/);
    assert.ok(run.processWallSeconds > 0);
    assert.deepEqual(run.phaseTiming.errors, []);
    assert.equal(run.phaseTiming.completedPhases[0].name, "completed");
    assert.equal(run.phaseTiming.interruptedPhase.name, "operation");
    assert.equal(run.phaseTiming.totalProcessingSeconds, null);
  },
);

test("preflight skip reports null lifecycle and phase timings", async () => {
  const skipped = await runBounded([fixture, "success"], {
    policy: { ...policy, hostReserveBytes: Number.MAX_SAFE_INTEGER },
  });
  assert.equal(skipped.error.message, "host-memory-preflight");
  assert.equal(skipped.processWallSeconds, null);
  assert.equal(skipped.phaseTiming, null);
});

test("failed process spawn still reports parent lifecycle wall", async () => {
  const spawnFailure = await runBounded([], {
    executable: "/nonexistent-capacity-runtime",
    policy,
  });
  assert.match(spawnFailure.error.message, /ENOENT/);
  assert.ok(spawnFailure.processWallSeconds > 0);
});

test("outer campaign watchdog cancels its owned worker and retains partial evidence", async () => {
  const controller = new AbortController();
  controller.abort();
  const r = await runBounded([fixture, "timeout"], { policy, signal: controller.signal });
  assert.equal(r.error.message, "campaign watchdog or external interruption");
  assert.equal(r.signal, "SIGKILL");
  assert.equal(r.phaseTiming.totalProcessingSeconds, null);
});
