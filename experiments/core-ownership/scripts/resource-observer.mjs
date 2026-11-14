import { readFile, readdir, access } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const tickHz = Number(execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }));
export async function processSample(pid) {
  const [status, stat] = await Promise.all([
    readFile(`/proc/${pid}/status`, "utf8"),
    readFile(`/proc/${pid}/stat`, "utf8"),
  ]);
  const f = stat
    .slice(stat.lastIndexOf(")") + 2)
    .trim()
    .split(/\s+/);
  const kb = (name) =>
    Number(status.match(new RegExp(`^${name}:\\s+(\\d+)`, "m"))?.[1] ?? 0) * 1024;
  return {
    pid,
    parentPid: Number(f[1]),
    startTicks: f[19],
    state: f[0],
    rssBytes: kb("VmRSS"),
    highWaterBytes: kb("VmHWM"),
    swapBytes: kb("VmSwap"),
    minorFaults: Number(f[7]),
    majorFaults: Number(f[9]),
    threads: Number(status.match(/^Threads:\s+(\d+)/m)?.[1] ?? 0),
    userSeconds: Number(f[11]) / tickHz,
    systemSeconds: Number(f[12]) / tickHz,
    tickHz,
  };
}
export async function treeSample(pid) {
  const result = [],
    pending = [pid],
    seen = new Set();
  while (pending.length) {
    const next = pending.shift();
    if (seen.has(next)) continue;
    seen.add(next);
    try {
      result.push(await processSample(next));
      // Children may belong to any worker thread. Never add task/thread RSS.
      const tasks = await readdir(`/proc/${next}/task`);
      for (const tid of tasks) {
        const text = await readFile(`/proc/${next}/task/${tid}/children`, "utf8").catch(() => "");
        pending.push(...text.trim().split(/\s+/).filter(Boolean).map(Number));
      }
    } catch {
      /* Exit races remain an incomplete sample, not zero RSS. */
    }
  }
  return result;
}
export async function cgroupCapability() {
  const membership = await readFile("/proc/self/cgroup", "utf8");
  const path = join("/sys/fs/cgroup", membership.trim().split("::")[1] ?? "");
  const files = {};
  for (const f of [
    "cgroup.controllers",
    "cgroup.subtree_control",
    "memory.max",
    "memory.current",
    "memory.peak",
    "cpu.max",
  ])
    files[f] = await readFile(join(path, f), "utf8").catch(() => null);
  const writable = await access(path, constants.W_OK).then(
    () => true,
    () => false,
  );
  return {
    path,
    membership,
    writable,
    files,
    delegatedPrivateCgroup: false,
    reason: writable
      ? "Writable ancestor alone does not establish a private delegation; no unrelated tasks moved"
      : "Inherited cgroup is not writable; private unprivileged memory controller unavailable",
    scope: "cgroup memory includes page cache; distinct from process RSS; no exclusive-host claim",
  };
}

export function resourceSummary(samples, processWallSeconds, admission) {
  const gaps = samples.slice(1).map((s, i) => s.startedSeconds - samples[i].startedSeconds);
  const durations = samples
    .map((s) => s.completedSeconds - s.startedSeconds)
    .filter(Number.isFinite);
  const processes = new Map();
  for (const s of samples)
    for (const p of s.processes ?? []) {
      const key = `${p.pid}:${p.startTicks}`,
        prev = processes.get(key);
      if (!prev || p.userSeconds + p.systemSeconds >= prev.userSeconds + prev.systemSeconds)
        processes.set(key, p);
    }
  return {
    admission,
    samples,
    sampleCount: samples.length,
    sampleErrors: samples.filter((s) => s.error).length,
    maxSampleDurationSeconds: durations.length ? Math.max(...durations) : null,
    maxGapSeconds: gaps.length ? Math.max(...gaps) : null,
    initialGapSeconds: samples[0]?.startedSeconds ?? null,
    tailGapSeconds: samples.length ? processWallSeconds - samples.at(-1).startedSeconds : null,
    sampledTreePeakBytes: Math.max(
      0,
      ...samples.map((s) => (s.processes ?? []).reduce((n, p) => n + p.rssBytes, 0)),
    ),
    lastProcessCounters: [...processes.values()],
    failureCpuLowerBound: {
      userSeconds: [...processes.values()].reduce((n, p) => n + p.userSeconds, 0),
      systemSeconds: [...processes.values()].reduce((n, p) => n + p.systemSeconds, 0),
    },
    scope:
      "raw guard samples; RSS per process includes worker threads, descendants separately sampled; tree RSS may double-count shared pages; processes exiting between discovery/reads may be absent, not zero; never sum heap/external/Wasm/RSS; CPU failures sampled lower bounds",
    exactPeakQualified: false,
    retainedMemoryQualified: false,
    reason:
      "Shared host, uncontrolled caches/swap; sampler can miss peaks and termination tail; no private delegated memory controller",
  };
}
