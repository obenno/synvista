import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { createProgressCollector, timingScope } from "./capacity-timing.mjs";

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
  { cwd, executable = process.execPath, policy = resourcePolicy, environment = {} } = {},
) {
  const available = async () =>
    Number((await readFile("/proc/meminfo", "utf8")).match(/^MemAvailable:\s+(\d+)/m)[1]) * 1024;
  if ((await available()) < policy.hostReserveBytes + policy.rssCeilingBytes)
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
    };
  return await new Promise((resolve) => {
    const progress = createProgressCollector();
    const start = performance.now();
    const child = spawn(executable, args, {
      cwd,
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
        child.kill("SIGKILL");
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
    const sampler = setInterval(async () => {
      if (sampling) return;
      sampling = true;
      const sampleStartedSeconds = seconds();
      try {
        const status = await readFile(`/proc/${child.pid}/status`, "utf8");
        if (closed) return;
        const rss = Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0) * 1024;
        if (rss > 0) lastObservedAliveProcessSeconds = sampleStartedSeconds;
        observedPeakBytes = Math.max(observedPeakBytes, rss);
        if (rss > policy.rssCeilingBytes) stop("RSS qualification ceiling");
        else if ((await available()) < policy.hostReserveBytes) stop("host memory reserve");
      } catch {
        /* Process may have exited. */
      } finally {
        sampling = false;
      }
    }, policy.sampleMs);
    child.on("close", (status, signal) => {
      const processWallSeconds = seconds();
      closed = true;
      clearTimeout(timer);
      clearInterval(sampler);
      resolve({
        status,
        signal,
        error,
        stdout,
        stderr,
        observedPeakBytes,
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
