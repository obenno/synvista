import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { createProgressCollector, timingScope } from "./capacity-timing.mjs";
import { treeSample, resourceSummary } from "./resource-observer.mjs";

// Qualification guard, not an adoption budget or qualified peak instrument.
export const resourcePolicy = {
  rssCeilingBytes: 6 * 1024 ** 3,
  hostReserveBytes: 3 * 1024 ** 3,
  sampleMs: 100,
  timeoutMs: 300000,
  nodeOldSpaceMiB: 5120,
};

export async function runBounded(
  args,
  { cwd, executable = process.execPath, policy = resourcePolicy, environment = {}, signal } = {},
) {
  const available = async () =>
    Number((await readFile("/proc/meminfo", "utf8")).match(/^MemAvailable:\s+(\d+)/m)[1]) * 1024;
  const admission = {
    utc: new Date().toISOString(),
    availableBytes: await available(),
    requiredBytes: policy.hostReserveBytes + policy.rssCeilingBytes,
  };
  if (admission.availableBytes < admission.requiredBytes)
    return {
      status: null,
      signal: null,
      error: { message: "host-memory-preflight" },
      stdout: "",
      stderr: "",
      observedPeakBytes: 0,
      processWallSeconds: null,
      processWallScope: timingScope.processWall,
      phaseTiming: null,
      resourceObservation: resourceSummary([], null, admission),
    };
  return await new Promise((resolve) => {
    const progress = createProgressCollector();
    const samples = [];
    const start = performance.now();
    const child = spawn(executable, args, {
      cwd,
      detached: true,
      env: { ...process.env, ...environment, CO_CAPACITY_PROGRESS_FD: "3" },
      stdio: ["ignore", "pipe", "pipe", "pipe"],
    });
    const seconds = () => (performance.now() - start) / 1000;
    let stdout = "",
      stderr = "",
      error = null,
      observedPeakBytes = 0,
      lastObservedAliveProcessSeconds = null,
      sampling = false,
      closed = false,
      progressBytes = 0;
    const stop = (reason) => {
      if (!error && !closed) {
        error = { message: reason };
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
    };
    child.stdout?.on("data", (b) => {
      stdout += b;
      if (stdout.length > 4 * 1024 ** 2) stop("stdout ceiling");
    });
    child.stderr?.on("data", (b) => {
      stderr += b;
      if (stderr.length > 4 * 1024 ** 2) stop("stderr ceiling");
    });
    child.stdio[3]?.on("data", (b) => {
      progressBytes += b.length;
      if (progressBytes > 1024 ** 2) stop("progress ceiling");
      else progress.push(b.toString("utf8"), seconds());
    });
    child.on("error", (e) => {
      error = { message: String(e) };
    });
    const timer = setTimeout(() => stop("capacity timeout"), policy.timeoutMs);
    const abort = () => stop("campaign watchdog or external interruption");
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    let pendingSample = Promise.resolve();
    const sample = async () => {
      sampling = true;
      const sampleStartedSeconds = seconds();
      try {
        const processes = await treeSample(child.pid);
        const availableBytes = await available();
        if (closed) return;
        const rss = processes.find((p) => p.pid === child.pid)?.rssBytes ?? 0;
        samples.push({
          startedSeconds: sampleStartedSeconds,
          completedSeconds: seconds(),
          utc: new Date().toISOString(),
          availableBytes,
          processes,
        });
        if (rss > 0) lastObservedAliveProcessSeconds = sampleStartedSeconds;
        observedPeakBytes = Math.max(observedPeakBytes, rss);
        if (rss > policy.rssCeilingBytes) stop("RSS qualification ceiling");
        else if (availableBytes < policy.hostReserveBytes) stop("host memory reserve");
      } catch (e) {
        if (!closed)
          samples.push({
            startedSeconds: sampleStartedSeconds,
            completedSeconds: seconds(),
            error: String(e),
            processes: [],
          });
      } finally {
        sampling = false;
      }
    };
    const startSample = () => {
      if (!sampling && !closed && child.pid) pendingSample = sample();
    };
    const sampler = setInterval(startSample, policy.sampleMs);
    startSample();
    child.on("close", async (status, exitSignal) => {
      const processWallSeconds = seconds();
      closed = true;
      clearTimeout(timer);
      clearInterval(sampler);
      signal?.removeEventListener("abort", abort);
      await pendingSample;
      // A detached descendant may close inherited pipes and outlive the root.
      // The process group belongs exclusively to this attempt.
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        /* Already gone. */
      }
      resolve({
        status,
        signal: exitSignal,
        error,
        stdout,
        stderr,
        observedPeakBytes,
        resourceObservation: resourceSummary(samples, processWallSeconds, admission),
        processWallSeconds,
        processWallScope: timingScope.processWall,
        phaseTiming: progress.finish({
          successful: status === 0 && !error,
          lastObservedAliveProcessSeconds,
        }),
      });
    });
  });
}
