import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  makeSafeGeckoProfilePath,
  parseChromePresentationTrace,
  parseFirefoxGeckoProfile,
} from "./browsers.mjs";

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function linearSlope(points) {
  if (points.length < 2) return null;
  const n = points.length;
  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of points) {
    sumX += x;
    sumY += y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let den = 0;
  for (const [x, y] of points) {
    const dx = x - meanX;
    num += dx * (y - meanY);
    den += dx * dx;
  }
  if (den <= 0) return null;
  return num / den;
}

export function evaluateCalibrationSamples({
  method,
  samplesByDelay,
  frameIntervalMs = 1000 / 60,
  hasCompositorEvidence,
  maxUncertaintyBudgetMs = 20,
  slopeTolerance = 0.15,
}) {
  const blockedReasons = [];
  if (!hasCompositorEvidence) {
    blockedReasons.push("no-compositor-presentation-evidence");
  }

  const sortedGroups = [...(samplesByDelay ?? [])].sort(
    (a, b) => a.targetDelayMs - b.targetDelayMs,
  );
  if (sortedGroups.length < 3) {
    blockedReasons.push("insufficient-calibration-delays");
  }

  const quantizationMs =
    0.5 * (Number.isFinite(frameIntervalMs) && frameIntervalMs > 0 ? frameIntervalMs : 1000 / 60);

  const perDelayStats = [];
  let maxUncertaintyMs = 0;

  for (const group of sortedGroups) {
    const valid = (group.samples ?? []).filter(
      (s) => typeof s?.measuredDelayMs === "number" && Number.isFinite(s.measuredDelayMs),
    );
    if (valid.length === 0) {
      blockedReasons.push(`missing-samples-for-delay-${group.targetDelayMs}ms`);
      maxUncertaintyMs = Number.POSITIVE_INFINITY;
      perDelayStats.push({
        targetDelayMs: group.targetDelayMs,
        measuredDelayMs: Number.NaN,
        biasMs: Number.NaN,
        uncertaintyMs: Number.POSITIVE_INFINITY,
        sampleCount: 0,
        traceRef: null,
        notes: ["No valid measured samples recorded"],
      });
      continue;
    }

    const vals = valid.map((s) => s.measuredDelayMs);
    const med = median(vals);
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const halfRange = (maxVal - minVal) / 2;
    const maxDevFromMedian = Math.max(...vals.map((v) => Math.abs(v - med)));
    const spreadBound = Math.max(halfRange, maxDevFromMedian);
    const uncertaintyMs = Number((spreadBound + quantizationMs).toFixed(3));
    const biasMs = Number((med - group.targetDelayMs).toFixed(3));
    maxUncertaintyMs = Math.max(maxUncertaintyMs, uncertaintyMs);

    perDelayStats.push({
      targetDelayMs: group.targetDelayMs,
      measuredDelayMs: Number(med.toFixed(3)),
      biasMs,
      uncertaintyMs,
      sampleCount: valid.length,
      traceRef: valid[0]?.traceRef ?? null,
      notes: [
        `quantization=±${quantizationMs.toFixed(2)}ms`,
        `spread=±${spreadBound.toFixed(2)}ms`,
        `range=[${minVal.toFixed(2)}, ${maxVal.toFixed(2)}]ms`,
      ],
    });
  }

  const finitePoints = perDelayStats
    .filter((d) => Number.isFinite(d.measuredDelayMs))
    .map((d) => [d.targetDelayMs, d.measuredDelayMs]);

  let monotonic = finitePoints.length >= 2;
  for (let i = 1; i < finitePoints.length; i++) {
    if (!(finitePoints[i][1] > finitePoints[i - 1][1])) {
      monotonic = false;
      break;
    }
  }
  if (!monotonic) {
    blockedReasons.push("non-monotonic-calibration-response");
  }

  const slope = linearSlope(finitePoints);
  if (slope === null || Math.abs(slope - 1) > slopeTolerance) {
    blockedReasons.push(
      `calibration-slope-out-of-tolerance:${slope === null ? "null" : slope.toFixed(3)}`,
    );
  }

  if (!Number.isFinite(maxUncertaintyMs) || maxUncertaintyMs > maxUncertaintyBudgetMs) {
    blockedReasons.push(
      `calibration-uncertainty-exceeds-${maxUncertaintyBudgetMs}ms:${maxUncertaintyMs}`,
    );
  }

  const overallPass = blockedReasons.length === 0;
  const results = perDelayStats.map((d) => ({
    method,
    targetDelayMs: d.targetDelayMs,
    measuredDelayMs: d.measuredDelayMs,
    biasMs: d.biasMs,
    uncertaintyMs: d.uncertaintyMs,
    sampleCount: d.sampleCount,
    pass:
      overallPass && Number.isFinite(d.uncertaintyMs) && d.uncertaintyMs <= maxUncertaintyBudgetMs,
    traceRef: d.traceRef,
    notes: hasCompositorEvidence ? d.notes : [...d.notes, "no-compositor-presentation-evidence"],
  }));

  return {
    pass: overallPass,
    slope: slope === null ? null : Number(slope.toFixed(4)),
    maxUncertaintyMs: Number.isFinite(maxUncertaintyMs)
      ? Number(maxUncertaintyMs.toFixed(3))
      : null,
    blockedReasons,
    results,
  };
}

export async function runCalibrationProtocol({
  session,
  browserName,
  outDir,
  delaysMs = [0, 50, 100],
  samplesPerDelay = 5,
  displayRefreshHz = null,
  appUrl = null,
  launchProfiledFirefoxSession = null,
}) {
  const calDir = path.join(outDir, "calibration");
  await mkdir(calDir, { recursive: true });

  const colors = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed"];
  const isChromeCdp =
    typeof session?.startTracing === "function" && typeof session?.stopTracing === "function";
  const useFirefoxGeckoProfiler =
    !isChromeCdp && typeof launchProfiledFirefoxSession === "function";
  const samplesByDelay = [];
  let totalSamples = 0;
  let compositorSamples = 0;
  let observedFrameIntervalMs =
    typeof displayRefreshHz === "number" && displayRefreshHz > 0
      ? 1000 / displayRefreshHz
      : 1000 / 60;

  if (useFirefoxGeckoProfiler) {
    const geckoProfilePath = await makeSafeGeckoProfilePath(outDir, `${browserName}-cal`);
    const profiledSession = await launchProfiledFirefoxSession({ geckoProfilePath });
    const pendingRuns = [];
    let profileJson = null;

    try {
      if (appUrl && typeof profiledSession.goto === "function") {
        await profiledSession.goto(appUrl);
      }

      // Warm up #calibration-canvas surface & compositor swapchain before timed trials
      await profiledSession.evaluate(
        async ({ delayMs, hex, suffix: markSuffix }) => {
          const extras = globalThis.__synvistaBenchExtras;
          if (extras && typeof extras.runCalibrationFlash === "function") {
            await extras.runCalibrationFlash(delayMs, hex, markSuffix);
            await new Promise((r) => setTimeout(r, 40));
          }
        },
        { delayMs: 0, hex: "#111827", suffix: "warmup" },
      );

      for (const targetDelayMs of delaysMs) {
        for (let i = 0; i < samplesPerDelay; i++) {
          totalSamples++;
          const colorHex = colors[(i + targetDelayMs) % colors.length];
          const suffix = `${targetDelayMs}-${i}`;
          const traceFilename = `${browserName}-delay-${targetDelayMs}-sample-${i}.json`;
          const traceRelPath = path.join("calibration", traceFilename);
          const traceAbsPath = path.join(outDir, traceRelPath);

          const flashResult = await profiledSession.evaluate(
            async ({ delayMs, hex, suffix: markSuffix }) => {
              const extras = globalThis.__synvistaBenchExtras;
              if (!extras || typeof extras.runCalibrationFlash !== "function") {
                throw new Error("__synvistaBenchExtras.runCalibrationFlash is not available");
              }
              const res = await extras.runCalibrationFlash(delayMs, hex, markSuffix);
              // Allow Wayland/WebRender compositor frame to present before next sample
              await new Promise((r) => setTimeout(r, 40));
              return res;
            },
            { delayMs: targetDelayMs, hex: colorHex, suffix },
          );

          pendingRuns.push({
            targetDelayMs,
            sampleIndex: i,
            suffix,
            traceRelPath,
            traceAbsPath,
            flashResult,
            markSpec: {
              key: suffix,
              startMark: `synvista:cal-input-${suffix}`,
              commitMark: `synvista:cal-commit-${suffix}`,
            },
          });
        }
      }

      profileJson = await profiledSession.closeAndReadGeckoProfile();
    } catch (err) {
      if (typeof profiledSession?.close === "function") {
        await profiledSession.close().catch(() => {});
      }
      throw err;
    }

    const parsed = parseFirefoxGeckoProfile(
      profileJson,
      pendingRuns.map((r) => r.markSpec),
      { displayRefreshHz, sequential: true },
    );
    observedFrameIntervalMs = parsed.frameIntervalMs;

    const samplesMap = new Map();
    for (const targetDelayMs of delaysMs) {
      samplesMap.set(targetDelayMs, []);
    }

    for (const run of pendingRuns) {
      const sampleParsed = parsed.results[run.suffix] ?? null;
      const hasSampleEvidence = Boolean(
        sampleParsed?.hasPresentationEvidence &&
        typeof sampleParsed.presentationMs === "number" &&
        Number.isFinite(sampleParsed.presentationMs),
      );
      const proxyMs =
        typeof run.flashResult?.rafAfterMs === "number" &&
        typeof run.flashResult?.inputMarkMs === "number"
          ? run.flashResult.rafAfterMs - run.flashResult.inputMarkMs
          : Number.NaN;

      await writeFile(
        run.traceAbsPath,
        JSON.stringify(
          {
            browserName,
            targetDelayMs: run.targetDelayMs,
            sampleIndex: run.sampleIndex,
            method: hasSampleEvidence
              ? "firefox-gecko-profiler-compositor"
              : "firefox-raf-proxy-no-compositor-trace",
            flashResult: run.flashResult,
            parsedSample: sampleParsed,
            frameIntervalMs: parsed.frameIntervalMs,
            compositorEventCount: parsed.compositorEventCount,
            vsyncCount: parsed.vsyncCount,
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      if (hasSampleEvidence) {
        compositorSamples++;
        samplesMap.get(run.targetDelayMs).push({
          measuredDelayMs: sampleParsed.presentationMs,
          semanticCommitMs: sampleParsed.commitMs,
          commitToPresentMs: sampleParsed.commitToPresentMs,
          traceRef: run.traceRelPath,
        });
      } else {
        samplesMap.get(run.targetDelayMs).push({
          measuredDelayMs: proxyMs,
          semanticCommitMs:
            typeof run.flashResult?.commitMarkMs === "number" &&
            typeof run.flashResult?.inputMarkMs === "number"
              ? run.flashResult.commitMarkMs - run.flashResult.inputMarkMs
              : null,
          commitToPresentMs: null,
          traceRef: run.traceRelPath,
        });
      }
    }

    for (const targetDelayMs of delaysMs) {
      samplesByDelay.push({ targetDelayMs, samples: samplesMap.get(targetDelayMs) ?? [] });
    }

    const hasCompositorEvidence = totalSamples > 0 && compositorSamples === totalSamples;
    const method = hasCompositorEvidence
      ? "firefox-gecko-profiler-compositor"
      : "firefox-raf-proxy-no-compositor-trace";

    return {
      browserName,
      method,
      hasCompositorEvidence,
      compositorSamples,
      totalSamples,
      frameIntervalMs: Number(observedFrameIntervalMs.toFixed(3)),
      ...evaluateCalibrationSamples({
        method,
        samplesByDelay,
        frameIntervalMs: observedFrameIntervalMs,
        hasCompositorEvidence,
      }),
    };
  }

  if (isChromeCdp) {
    // Warm up #calibration-canvas GPU swapchain AND CDP tracing IPC (discarded warmup)
    // so sample 0 does not incur first-frame layer promotion or first-trace startup jitter.
    for (let w = 0; w < 2; w++) {
      try {
        await session.startTracing();
        await session.evaluate(async (idx) => {
          const extras = globalThis.__synvistaBenchExtras;
          if (extras && typeof extras.runCalibrationFlash === "function") {
            await extras.runCalibrationFlash(0, "#111827", `warmup-${idx}`);
            await new Promise((r) => setTimeout(r, 40));
          }
        }, w);
        await session.stopTracing();
      } catch {
        // Ignore non-fatal warmup errors; scored trials report any real failure.
      }
    }
  }

  for (const targetDelayMs of delaysMs) {
    const samples = [];
    for (let i = 0; i < samplesPerDelay; i++) {
      totalSamples++;
      const colorHex = colors[(i + targetDelayMs) % colors.length];
      const traceFilename = `${browserName}-delay-${targetDelayMs}-sample-${i}.json`;
      const traceRelPath = path.join("calibration", traceFilename);
      const traceAbsPath = path.join(outDir, traceRelPath);

      if (isChromeCdp) {
        await session.startTracing();
        const flashResult = await session.evaluate(
          async ({ delayMs, hex }) => {
            const extras = globalThis.__synvistaBenchExtras;
            if (!extras || typeof extras.runCalibrationFlash !== "function") {
              throw new Error("__synvistaBenchExtras.runCalibrationFlash is not available");
            }
            const res = await extras.runCalibrationFlash(delayMs, hex);
            // Allow compositor frame to settle after rAF commit
            await new Promise((r) => setTimeout(r, 40));
            return res;
          },
          { delayMs: targetDelayMs, hex: colorHex },
        );
        const traceEvents = await session.stopTracing();
        const parsed = parseChromePresentationTrace(
          traceEvents,
          "synvista:cal-input",
          "synvista:cal-commit",
          { displayRefreshHz },
        );
        await writeFile(
          traceAbsPath,
          JSON.stringify(
            {
              browserName,
              targetDelayMs,
              sampleIndex: i,
              flashResult,
              parsed,
              eventCount: traceEvents.length,
              // Keep compact filtered presentation + user-timing events for reproducibility without multi-MB bloat
              relevantEvents: traceEvents.filter(
                (ev) =>
                  ev.name === "synvista:cal-input" ||
                  ev.name === "synvista:cal-commit" ||
                  /PipelineReporter|SubmitCompositorFrame|SwapBuffers|Presentation|DisplayCompositor|DrawAndSwap|DrawFrame/i.test(
                    ev.name ?? "",
                  ),
              ),
            },
            null,
            2,
          ) + "\n",
          "utf8",
        );

        observedFrameIntervalMs = parsed.frameIntervalMs;
        if (parsed.hasPresentationEvidence && parsed.presentationMs !== null) {
          compositorSamples++;
          samples.push({
            measuredDelayMs: parsed.presentationMs,
            semanticCommitMs: parsed.semanticCommitMs,
            commitToPresentMs: parsed.commitToPresentMs,
            traceRef: traceRelPath,
          });
        } else {
          // Proxy fallback recorded explicitly; hasCompositorEvidence requires ALL samples to have compositor evidence
          const proxyMs =
            typeof flashResult?.rafAfterMs === "number" &&
            typeof flashResult?.inputMarkMs === "number"
              ? flashResult.rafAfterMs - flashResult.inputMarkMs
              : Number.NaN;
          samples.push({
            measuredDelayMs: proxyMs,
            semanticCommitMs:
              typeof flashResult?.commitMarkMs === "number" &&
              typeof flashResult?.inputMarkMs === "number"
                ? flashResult.commitMarkMs - flashResult.inputMarkMs
                : null,
            commitToPresentMs: null,
            traceRef: traceRelPath,
          });
        }
      } else {
        // Firefox / WebDriver path: unprivileged JS EventTiming/rAF only (cannot claim compositor presentation evidence)
        const flashResult = await session.evaluate(
          async ({ delayMs, hex }) => {
            const extras = globalThis.__synvistaBenchExtras;
            if (!extras || typeof extras.runCalibrationFlash !== "function") {
              throw new Error("__synvistaBenchExtras.runCalibrationFlash is not available");
            }
            return await extras.runCalibrationFlash(delayMs, hex);
          },
          { delayMs: targetDelayMs, hex: colorHex },
        );
        const proxyMs =
          typeof flashResult?.rafAfterMs === "number" &&
          typeof flashResult?.inputMarkMs === "number"
            ? flashResult.rafAfterMs - flashResult.inputMarkMs
            : Number.NaN;
        await writeFile(
          traceAbsPath,
          JSON.stringify(
            {
              browserName,
              targetDelayMs,
              sampleIndex: i,
              method: "firefox-raf-proxy-no-compositor-trace",
              flashResult,
              proxyMs,
              limitation:
                "Unprivileged Firefox WebDriver lacks compositor swap presentation timestamps (EventTiming is 8ms quantized); requires Gecko Profiler or high-FPS capture for S4 scored acceptance.",
            },
            null,
            2,
          ) + "\n",
          "utf8",
        );
        samples.push({
          measuredDelayMs: proxyMs,
          semanticCommitMs:
            typeof flashResult?.commitMarkMs === "number" &&
            typeof flashResult?.inputMarkMs === "number"
              ? flashResult.commitMarkMs - flashResult.inputMarkMs
              : null,
          commitToPresentMs: null,
          traceRef: traceRelPath,
        });
      }
    }
    samplesByDelay.push({ targetDelayMs, samples });
  }

  const hasCompositorEvidence =
    isChromeCdp && totalSamples > 0 && compositorSamples === totalSamples;

  const method = isChromeCdp
    ? hasCompositorEvidence
      ? "chrome-cdp-compositor-trace"
      : "chrome-cdp-proxy-missing-compositor"
    : "firefox-raf-proxy-no-compositor-trace";

  return {
    browserName,
    method,
    hasCompositorEvidence,
    compositorSamples,
    totalSamples,
    frameIntervalMs: Number(observedFrameIntervalMs.toFixed(3)),
    ...evaluateCalibrationSamples({
      method,
      samplesByDelay,
      frameIntervalMs: observedFrameIntervalMs,
      hasCompositorEvidence,
    }),
  };
}
