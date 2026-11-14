import assert from "node:assert/strict";
import test from "node:test";
import { runBounded, resourcePolicy } from "../scripts/capacity-process.mjs";
import { resourceSummary } from "../scripts/resource-observer.mjs";
import { fileURLToPath } from "node:url";
const fixture = fileURLToPath(new URL("./resource-tree-fixture.mjs", import.meta.url));
test("campaign cancellation settles a killed process and removes its abort listener", async () => {
  const controller = new AbortController();
  let adds = 0,
    removes = 0;
  const add = controller.signal.addEventListener.bind(controller.signal);
  const remove = controller.signal.removeEventListener.bind(controller.signal);
  controller.signal.addEventListener = (...args) => {
    adds++;
    return add(...args);
  };
  controller.signal.removeEventListener = (...args) => {
    removes++;
    return remove(...args);
  };
  const timer = setTimeout(() => controller.abort(), 200);
  try {
    const r = await runBounded(["-e", "setInterval(()=>{},1000)"], {
      signal: controller.signal,
      policy: { ...resourcePolicy, hostReserveBytes: 0, timeoutMs: 2000 },
    });
    assert.equal(r.error.message, "campaign watchdog or external interruption");
    assert.equal(r.signal, "SIGKILL");
    assert.equal(adds, 1);
    assert.equal(removes, 1);
    assert.ok(r.processWallSeconds < 2);
  } finally {
    clearTimeout(timer);
  }
});
test("raw samples distinguish worker threads from child processes, preserve failure CPU and cadence", async () => {
  const r = await runBounded([fixture, "timeout"], {
    policy: {
      ...resourcePolicy,
      hostReserveBytes: 0,
      rssCeilingBytes: 512 * 1024 ** 2,
      timeoutMs: 1400,
      sampleMs: 20,
    },
  });
  assert.equal(r.error.message, "capacity timeout");
  const obs = r.resourceObservation;
  assert.ok(obs.samples.some((s) => s.processes.length === 2));
  assert.ok(
    obs.samples.every((s) => new Set(s.processes.map((p) => p.pid)).size === s.processes.length),
  );
  assert.ok(obs.samples.some((s) => s.processes.some((p) => p.threads >= 8)));
  assert.ok(obs.sampledTreePeakBytes > r.observedPeakBytes);
  assert.ok(obs.failureCpuLowerBound.userSeconds > 0);
  assert.equal(
    obs.maxGapSeconds,
    Math.max(
      ...obs.samples.slice(1).map((s, i) => s.startedSeconds - obs.samples[i].startedSeconds),
    ),
  );
  assert.ok(obs.samples.every((s) => s.completedSeconds >= s.startedSeconds));
  assert.ok(obs.tailGapSeconds >= 0);
});
test("summary keeps PID reuse separate and never sums repeated cumulative counters", () => {
  const p = (pid, startTicks, userSeconds, rssBytes) => ({
    pid,
    startTicks,
    userSeconds,
    systemSeconds: 1,
    rssBytes,
  });
  const s = [
    { startedSeconds: 0.1, processes: [p(1, "a", 2, 10)] },
    { startedSeconds: 0.4, processes: [p(1, "a", 3, 20), p(2, "b", 4, 30)] },
    { startedSeconds: 0.5, processes: [p(1, "c", 1, 5)] },
  ];
  const o = resourceSummary(s, 0.7, {});
  assert.equal(o.sampledTreePeakBytes, 50);
  assert.deepEqual(o.failureCpuLowerBound, { userSeconds: 8, systemSeconds: 3 });
  assert.equal(o.exactPeakQualified, false);
  assert.equal(o.retainedMemoryQualified, false);
  assert.equal(resourceSummary([], null, {}).tailGapSeconds, null);
});
