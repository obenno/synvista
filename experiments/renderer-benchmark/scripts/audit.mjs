import crypto from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SIMPLICITY_ORDER = Object.freeze([
  "canvas2d",
  "zrender-canvas",
  "pixi-webgl",
  "pixi-webgl-corrective",
  "pixi-webgpu",
]);

export const S4_BUDGETS = Object.freeze({
  hoverP95Ms: 50,
  pointerSelectP95Ms: 100,
  keyboardSelectP95Ms: 100,
  apiSelectP95Ms: 100,
  firstDisplayP95Ms: 1000,
  minFirstDisplayRuns: 30,
  minInteractionRuns: 5,
  minHoverPerRun: 200,
  minSelectionsPerModalityPerRun: 100,
  minCleanupCycles: 100,
});

const REQUIRED_EVIDENCE_FILES = [
  "plan.json",
  "runs.jsonl",
  "correctness.json",
  "calibration.json",
  "bundle-import.json",
  "cleanup.json",
  "exploratory.json",
];

const REQUIRED_NATIVE_BROWSERS = ["chrome", "firefox"];

const STAGE_TIMING_FIELDS = Object.freeze([
  "validateDetachMs",
  "fingerprintMs",
  "indexBuildMs",
  "summaryMs",
  "layoutMs",
  "geometryPrepMs",
  "rendererInitMs",
  "drawSubmitMs",
  "semanticControlsMs",
  "presentationMs",
  "firstUsableDisplayFromValidatedMs",
  "firstUsableDisplayRawMs",
  "coldModuleLoadMs",
]);

function sha256Text(bufOrText) {
  return crypto.createHash("sha256").update(bufOrText).digest("hex");
}

function summarizeStageRuns(stageRuns) {
  const stages = {};
  for (const field of STAGE_TIMING_FIELDS) {
    const vals = stageRuns
      .map((r) => r.stageTimings?.[field])
      .filter((v) => typeof v === "number" && Number.isFinite(v));
    stages[field] = vals.length > 0 ? summarizeSamples(vals, null) : null;
  }
  return {
    runCount: stageRuns.length,
    stages,
  };
}

function summarizeInteractionField(interactionRuns, fieldName) {
  const pooled = [];
  for (const r of interactionRuns) {
    const dist = r[fieldName];
    if (Array.isArray(dist?.samplesMs)) {
      for (const v of dist.samplesMs) {
        if (typeof v === "number" && Number.isFinite(v)) {
          pooled.push(v);
        }
      }
    }
  }
  return pooled.length > 0 ? summarizeSamples(pooled, null) : null;
}

function buildCorrectnessSummary(correctnessReports, browsers, orderedCandidates, manifests) {
  const byBrowserCandidate = {};
  for (const browserName of browsers) {
    byBrowserCandidate[browserName] = {};
    for (const candidateId of orderedCandidates) {
      const reps = correctnessReports.filter(
        (r) => (r.browserName ?? browserName) === browserName && r.candidateId === candidateId,
      );
      const manifestCap = manifests[browserName]?.activeBackendByCandidate?.[candidateId] ?? null;
      const firstRep = reps[0] ?? null;
      const requestedBackend =
        firstRep?.requestedBackend ?? manifestCap?.requestedBackend ?? candidateId;
      const activeBackend =
        firstRep && firstRep.activeBackend !== undefined
          ? firstRep.activeBackend
          : manifestCap && manifestCap.activeBackend !== undefined
            ? manifestCap.activeBackend
            : null;
      const supported =
        firstRep && firstRep.supported !== undefined
          ? Boolean(firstRep.supported)
          : firstRep && firstRep.primarySupported !== undefined
            ? Boolean(firstRep.primarySupported)
            : manifestCap && manifestCap.supported !== undefined
              ? Boolean(manifestCap.supported)
              : null;
      const unsupportedReason =
        firstRep?.unsupportedReason ?? manifestCap?.unsupportedReason ?? null;
      const hardwareAccelerated =
        firstRep && firstRep.hardwareAccelerated !== undefined
          ? firstRep.hardwareAccelerated
          : (manifestCap?.hardwareAccelerated ?? null);

      let passedScenarios = 0;
      let exactPassCount = 0;
      let pickingPassCount = 0;
      let totalPickingProbes = 0;
      let totalPickingFailures = 0;
      let rasterPassCount = 0;
      let totalFailedNonEdgePixels = 0;
      let maxChannelError = 0;
      let totalInteriorWitnessFailures = 0;
      let totalSeamHoles = 0;
      let lifecyclePassCount = 0;
      let accessibilityPassCount = 0;

      const scenarios = [];
      for (const rep of reps) {
        if (rep.pass === true) passedScenarios += 1;
        if (rep.exactAssertionsPass === true) exactPassCount += 1;
        if (rep.pickingPass === true) pickingPassCount += 1;
        totalPickingProbes += typeof rep.pickingProbeCount === "number" ? rep.pickingProbeCount : 0;
        const pickFailCount = Array.isArray(rep.pickingFailures) ? rep.pickingFailures.length : 0;
        totalPickingFailures += pickFailCount;
        const rasterPass = rep.raster ? rep.raster.pass === true : true;
        if (rasterPass) rasterPassCount += 1;
        const failedPx =
          typeof rep.raster?.failedNonEdgePixels === "number" ? rep.raster.failedNonEdgePixels : 0;
        totalFailedNonEdgePixels += failedPx;
        if (typeof rep.raster?.maxChannelError === "number") {
          maxChannelError = Math.max(maxChannelError, rep.raster.maxChannelError);
        }
        const witnessFails =
          typeof rep.raster?.interiorWitnessFailures === "number"
            ? rep.raster.interiorWitnessFailures
            : 0;
        totalInteriorWitnessFailures += witnessFails;
        const seamHoles =
          typeof rep.raster?.seamHoleCount === "number" ? rep.raster.seamHoleCount : 0;
        totalSeamHoles += seamHoles;
        if (rep.lifecyclePass === true) lifecyclePassCount += 1;
        if (rep.accessibilityPass === true) accessibilityPassCount += 1;

        scenarios.push({
          scenarioId: rep.scenarioId,
          datasetId: rep.datasetId ?? null,
          blockCount: typeof rep.blockCount === "number" ? rep.blockCount : null,
          eligibleBlockCount:
            typeof rep.eligibleBlockCount === "number" ? rep.eligibleBlockCount : null,
          observationCount: typeof rep.observationCount === "number" ? rep.observationCount : null,
          requestedBackend: rep.requestedBackend ?? requestedBackend,
          activeBackend: rep.activeBackend !== undefined ? rep.activeBackend : activeBackend,
          supported:
            rep.supported !== undefined
              ? Boolean(rep.supported)
              : rep.primarySupported !== undefined
                ? Boolean(rep.primarySupported)
                : supported,
          pass: rep.pass === true,
          exactAssertionsPass: rep.exactAssertionsPass === true,
          pickingPass: rep.pickingPass === true,
          pickingProbeCount: typeof rep.pickingProbeCount === "number" ? rep.pickingProbeCount : 0,
          pickingFailureCount: pickFailCount,
          rasterPass,
          failedNonEdgePixels: failedPx,
          interiorWitnessFailures: witnessFails,
          seamHoleCount: seamHoles,
          lifecyclePass: rep.lifecyclePass === true,
          accessibilityPass: rep.accessibilityPass === true,
        });
      }

      byBrowserCandidate[browserName][candidateId] = {
        requestedBackend,
        activeBackend,
        supported,
        unsupportedReason,
        hardwareAccelerated,
        totalScenarios: reps.length,
        passedScenarios,
        exactPassCount,
        pickingPassCount,
        totalPickingProbes,
        totalPickingFailures,
        rasterPassCount,
        totalFailedNonEdgePixels,
        maxChannelError,
        totalInteriorWitnessFailures,
        totalSeamHoles,
        lifecyclePassCount,
        accessibilityPassCount,
        scenarios,
      };
    }
  }
  return { byBrowserCandidate };
}

function buildDiagnosticTimings(runs, browsers, orderedCandidates) {
  const byBrowserCandidate = {};
  for (const browserName of browsers) {
    byBrowserCandidate[browserName] = {};
    for (const candidateId of orderedCandidates) {
      const candRuns = runs.filter(
        (r) =>
          r.candidateId === candidateId &&
          (r.browserName ?? "chrome") === browserName &&
          r.lane !== "warmup",
      );
      const mainRuns = candRuns.filter((r) => r.scenarioId === "main-1000");
      const sharedFdRuns = mainRuns.filter(
        (r) => r.stageTimings && r.sharedPreparedDataset !== false,
      );
      const indepFdRuns = mainRuns.filter(
        (r) => r.stageTimings && r.sharedPreparedDataset === false,
      );
      const interactionRuns = mainRuns.filter(
        (r) =>
          r.hoverLatency ||
          r.pointerSelectLatency ||
          r.keyboardSelectLatency ||
          r.apiSelectLatency ||
          r.noopLatency,
      );

      let peakEstimatedGpuBytes = null;
      let peakHeapUsedBytes = null;
      for (const r of candRuns) {
        const gpuBytes = r.resourceCountsAfter?.estimatedGpuBytes;
        if (typeof gpuBytes === "number" && Number.isFinite(gpuBytes)) {
          peakEstimatedGpuBytes =
            peakEstimatedGpuBytes === null ? gpuBytes : Math.max(peakEstimatedGpuBytes, gpuBytes);
        }
        if (typeof r.heapUsedBytes === "number" && Number.isFinite(r.heapUsedBytes)) {
          peakHeapUsedBytes =
            peakHeapUsedBytes === null
              ? r.heapUsedBytes
              : Math.max(peakHeapUsedBytes, r.heapUsedBytes);
        }
      }

      byBrowserCandidate[browserName][candidateId] = {
        sharedFirstDisplay: summarizeStageRuns(sharedFdRuns),
        independentFirstDisplay: summarizeStageRuns(indepFdRuns),
        interactions: {
          runCount: interactionRuns.length,
          lanes: [...new Set(interactionRuns.map((r) => r.lane ?? "unknown"))],
          hover: summarizeInteractionField(interactionRuns, "hoverLatency"),
          pointerSelect: summarizeInteractionField(interactionRuns, "pointerSelectLatency"),
          keyboardSelect: summarizeInteractionField(interactionRuns, "keyboardSelectLatency"),
          apiSelect: summarizeInteractionField(interactionRuns, "apiSelectLatency"),
          noop: summarizeInteractionField(interactionRuns, "noopLatency"),
        },
        peakEstimatedGpuBytes,
        peakHeapUsedBytes,
      };
    }
  }
  return { byBrowserCandidate };
}

function normalizeCleanupResults(cleanupResults) {
  return cleanupResults.map((entry) => {
    const heaps = Array.isArray(entry.heapSamplesBytes)
      ? entry.heapSamplesBytes.filter((v) => typeof v === "number" && Number.isFinite(v))
      : [];
    const initialHeapBytes = heaps.length > 0 ? heaps[0] : null;
    const finalHeapBytes = heaps.length > 0 ? heaps[heaps.length - 1] : null;
    const heapDeltaBytes =
      initialHeapBytes !== null && finalHeapBytes !== null
        ? finalHeapBytes - initialHeapBytes
        : null;
    const estimatedGpuBytes =
      typeof entry.finalCounts?.estimatedGpuBytes === "number"
        ? entry.finalCounts.estimatedGpuBytes
        : null;

    return {
      browserName: entry.browserName ?? "unknown",
      candidateId: entry.candidateId,
      cycles: typeof entry.cycles === "number" ? entry.cycles : 0,
      leaked: entry.leaked !== false,
      initialCounts: entry.initialCounts ?? null,
      finalCounts: entry.finalCounts ?? null,
      initialHeapBytes,
      finalHeapBytes,
      heapDeltaBytes,
      estimatedGpuBytes,
      error: entry.error ?? null,
    };
  });
}

function buildExploratoryDetails(exploratory) {
  const dots = Array.isArray(exploratory?.dots)
    ? exploratory.dots.map((d) => ({
        browserName: d.browserName ?? "unknown",
        candidateId: d.candidateId,
        count: typeof d.count === "number" ? d.count : null,
        mode: d.mode ?? null,
        drawSubmitMs:
          typeof d.drawSubmitMs === "number" && Number.isFinite(d.drawSubmitMs)
            ? d.drawSubmitMs
            : null,
        activeBackend: d.capabilities?.activeBackend ?? null,
        supported:
          d.capabilities?.supported !== undefined ? Boolean(d.capabilities.supported) : null,
        error: d.error ?? null,
      }))
    : [];

  const panZoom = Array.isArray(exploratory?.panZoom)
    ? exploratory.panZoom.map((p) => {
        const summary =
          p.summary ??
          (Array.isArray(p.frameIntervalsMs) && p.frameIntervalsMs.length > 0
            ? summarizeSamples(p.frameIntervalsMs, null)
            : null);
        return {
          browserName: p.browserName ?? "unknown",
          candidateId: p.candidateId,
          mode: p.mode ?? null,
          frameCount:
            typeof p.frameCount === "number"
              ? p.frameCount
              : Array.isArray(p.frameIntervalsMs)
                ? p.frameIntervalsMs.length
                : (summary?.count ?? 0),
          summary,
          error: p.error ?? null,
        };
      })
    : [];

  const resizeUpdate = Array.isArray(exploratory?.resizeUpdate)
    ? exploratory.resizeUpdate.map((r) => ({
        browserName: r.browserName ?? "unknown",
        candidateId: r.candidateId,
        scenarioId: r.scenarioId ?? "main-1000",
        resizeSummary: r.resizeSummary ?? null,
        styleUpdateSummary: r.styleUpdateSummary ?? null,
        selectionUpdateSummary: r.selectionUpdateSummary ?? null,
        dataUpdateSummary: r.dataUpdateSummary ?? null,
        zeroSizeResumePass: r.zeroSizeResumePass ?? null,
        dprSwitchPass: r.dprSwitchPass ?? null,
        longTaskCount: r.longTaskCount ?? null,
        error: r.error ?? null,
      }))
    : [];

  return { dots, panZoom, resizeUpdate };
}

export function nearestRankPercentile(values, percentile) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error("nearestRankPercentile requires a non-empty array of finite numbers");
  }
  if (!Number.isFinite(percentile) || percentile <= 0 || percentile > 100) {
    throw new Error(`Invalid percentile: ${percentile}`);
  }
  const sorted = [];
  for (const v of values) {
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new Error(`Non-finite sample value encountered: ${String(v)}`);
    }
    sorted.push(v);
  }
  sorted.sort((a, b) => a - b);
  const rank = Math.ceil((percentile / 100) * sorted.length) - 1;
  const clamped = Math.max(0, Math.min(sorted.length - 1, rank));
  return sorted[clamped];
}

export function summarizeSamples(samplesMs, uncertaintyMs = null) {
  if (!Array.isArray(samplesMs) || samplesMs.length === 0) {
    throw new Error("summarizeSamples requires at least one finite sample");
  }
  const sorted = [];
  for (const v of samplesMs) {
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new Error(`Non-finite sample value encountered: ${String(v)}`);
    }
    sorted.push(v);
  }
  sorted.sort((a, b) => a - b);
  const rank = (p) => {
    const idx = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
  };
  return {
    count: sorted.length,
    p50Ms: rank(50),
    p95Ms: rank(95),
    maxMs: sorted[sorted.length - 1],
    uncertaintyMs: uncertaintyMs ?? null,
  };
}

export function rotateCandidates(candidates, runIndex) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return [];
  }
  const n = candidates.length;
  const shift = ((runIndex % n) + n) % n;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = candidates[(i + shift) % n];
  }
  return out;
}

function evaluateModalityRuns({
  runs,
  fieldName,
  minSamplesPerRun,
  budgetMs,
  uncertaintyMs,
  browserName,
  label,
  failedGates,
}) {
  if (runs.length < S4_BUDGETS.minInteractionRuns) {
    failedGates.push(
      `${browserName}:${label}:insufficient-runs(${runs.length}<${S4_BUDGETS.minInteractionRuns})`,
    );
  }

  const perRunSummaries = [];
  const pooledSamples = [];
  let worstRunP95Ms = null;

  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    const dist = run[fieldName];
    const samples = Array.isArray(dist?.samplesMs) ? dist.samplesMs : [];
    if (samples.length < minSamplesPerRun) {
      failedGates.push(
        `${browserName}:${label}:run-${i}-insufficient-samples(${samples.length}<${minSamplesPerRun})`,
      );
      continue;
    }
    const stats = summarizeSamples(samples, uncertaintyMs);
    perRunSummaries.push(stats);
    pooledSamples.push(...samples);
    if (worstRunP95Ms === null || stats.p95Ms > worstRunP95Ms) {
      worstRunP95Ms = stats.p95Ms;
    }
    const runUncertainty = uncertaintyMs ?? dist?.uncertaintyMs ?? 0;
    if (stats.p95Ms + runUncertainty > budgetMs) {
      failedGates.push(
        `${browserName}:${label}:run-${i}-budget-exceeded(${stats.p95Ms.toFixed(2)}+${runUncertainty.toFixed(2)}>${budgetMs})`,
      );
    }
  }

  const pooled = pooledSamples.length > 0 ? summarizeSamples(pooledSamples, uncertaintyMs) : null;
  if (pooled && uncertaintyMs !== null && pooled.p95Ms + uncertaintyMs > budgetMs) {
    failedGates.push(
      `${browserName}:${label}:pooled-budget-exceeded(${pooled.p95Ms.toFixed(2)}+${uncertaintyMs.toFixed(2)}>${budgetMs})`,
    );
  }

  return {
    perRunSummaries,
    pooled,
    worstRunP95Ms,
  };
}

export async function auditEvidenceDirectory(evidenceDir) {
  const dir = path.resolve(evidenceDir);
  let completeRaw;
  try {
    completeRaw = await readFile(path.join(dir, "complete.json"), "utf8");
  } catch (err) {
    throw new Error(`Missing complete.json in ${dir}: ${err.message}`);
  }
  const complete = JSON.parse(completeRaw);
  if (!complete?.fileSha256 || typeof complete.fileSha256 !== "object") {
    throw new Error("complete.json is missing fileSha256 map");
  }

  const loadedText = {};
  for (const filename of REQUIRED_EVIDENCE_FILES) {
    const expectedHash = complete.fileSha256[filename];
    if (typeof expectedHash !== "string" || !/^[a-f0-9]{64}$/.test(expectedHash)) {
      throw new Error(`complete.json is missing valid SHA-256 for required file: ${filename}`);
    }
    let rawBytes;
    try {
      rawBytes = await readFile(path.join(dir, filename));
    } catch (err) {
      throw new Error(`Missing required evidence file ${filename}: ${err.message}`);
    }
    const actualHash = sha256Text(rawBytes);
    if (actualHash !== expectedHash) {
      throw new Error(
        `SHA-256 mismatch for ${filename}: expected ${expectedHash}, actual ${actualHash}`,
      );
    }
    loadedText[filename] = rawBytes.toString("utf8");
  }

  if (complete.planSha256 && complete.planSha256 !== complete.fileSha256["plan.json"]) {
    throw new Error(
      `SHA-256 mismatch between complete.planSha256 (${complete.planSha256}) and plan.json (${complete.fileSha256["plan.json"]})`,
    );
  }

  const plan = JSON.parse(loadedText["plan.json"]);
  const correctness = JSON.parse(loadedText["correctness.json"]);
  const calibration = JSON.parse(loadedText["calibration.json"]);
  const bundleImport = JSON.parse(loadedText["bundle-import.json"]);
  const cleanup = JSON.parse(loadedText["cleanup.json"]);
  const exploratory = JSON.parse(loadedText["exploratory.json"]);

  const runLines = loadedText["runs.jsonl"]
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const runs = runLines.map((line, idx) => {
    const row = JSON.parse(line);
    if (row.planSha256 && row.planSha256 !== complete.fileSha256["plan.json"]) {
      throw new Error(
        `SHA-256 mismatch in runs.jsonl line ${idx + 1}: row.planSha256=${row.planSha256} != plan.json=${complete.fileSha256["plan.json"]}`,
      );
    }
    return row;
  });

  // 1. Environment & calibration checks on required native browsers (Chrome + Firefox)
  const blockedReasons = [];
  const manifests = plan.manifests ?? {};
  const calibrationByBrowser = calibration.byBrowser ?? {};

  for (const browserName of REQUIRED_NATIVE_BROWSERS) {
    const manifest = manifests[browserName];
    if (!manifest) {
      blockedReasons.push(`missing-environment-manifest:${browserName}`);
      continue;
    }
    if (manifest.browserChannel === "playwright-functional") {
      blockedReasons.push(`non-native-browser-channel:${browserName}:${manifest.browserChannel}`);
    }
    if (manifest.hardwareAccelerationVerified !== true) {
      blockedReasons.push(
        `hardware-acceleration-unverified:${browserName}:${(manifest.blockedReasons ?? []).join(",") || "unverified"}`,
      );
    }
    if (Array.isArray(manifest.blockedReasons) && manifest.blockedReasons.length > 0) {
      for (const reason of manifest.blockedReasons) {
        blockedReasons.push(`${browserName}:${reason}`);
      }
    }

    const cal = calibrationByBrowser[browserName];
    if (!cal || cal.pass !== true || typeof cal.maxUncertaintyMs !== "number") {
      blockedReasons.push(
        `calibration-failed-or-missing:${browserName}:${(cal?.blockedReasons ?? ["missing"]).join(",")}`,
      );
    }
  }

  const hardwareBaselineEligible = blockedReasons.length === 0;

  // 2. Per-candidate evaluation
  const planCandidates = Array.isArray(plan.candidates) ? plan.candidates : [...SIMPLICITY_ORDER];
  const orderedCandidates = [
    ...SIMPLICITY_ORDER.filter((id) => planCandidates.includes(id)),
    ...planCandidates.filter((id) => !SIMPLICITY_ORDER.includes(id)),
  ];

  const candidateVerdicts = {};
  const correctnessReports = Array.isArray(correctness.reports) ? correctness.reports : [];
  const cleanupResults = Array.isArray(cleanup.results) ? cleanup.results : [];

  for (const candidateId of orderedCandidates) {
    const failedGates = [];

    if (!hardwareBaselineEligible) {
      failedGates.push("environment-or-calibration-blocked");
    }

    if (bundleImport?.bareNodeImportPass !== true) {
      failedGates.push("bare-node-import-failed");
    }

    // Cleanup check
    const candCleanup = cleanupResults.filter((c) => c.candidateId === candidateId);
    if (candCleanup.length === 0) {
      failedGates.push("cleanup-missing");
    } else {
      for (const entry of candCleanup) {
        if (entry.leaked !== false) {
          failedGates.push("cleanup-resource-leak");
        }
        if (typeof entry.cycles !== "number" || entry.cycles < S4_BUDGETS.minCleanupCycles) {
          failedGates.push(
            `cleanup-insufficient-cycles(${entry.cycles ?? 0}<${S4_BUDGETS.minCleanupCycles})`,
          );
        }
      }
    }

    // Requested-vs-active backend truthfulness check (plan manifests + correctness reports)
    const manifestBrowsers = new Set([...REQUIRED_NATIVE_BROWSERS, ...Object.keys(manifests)]);
    for (const browserName of manifestBrowsers) {
      const cap = manifests[browserName]?.activeBackendByCandidate?.[candidateId];
      if (cap && (cap.supported === false || cap.activeBackend !== candidateId)) {
        failedGates.push(
          `${browserName}:requested-backend-unsupported(active=${cap.activeBackend ?? "null"})`,
        );
      }
    }

    // Correctness gates
    const candReports = correctnessReports.filter((r) => r.candidateId === candidateId);
    if (candReports.length === 0) {
      failedGates.push("correctness-missing");
    } else {
      for (const browserName of REQUIRED_NATIVE_BROWSERS) {
        const bReports = candReports.filter((r) => (r.browserName ?? browserName) === browserName);
        if (bReports.length === 0) {
          failedGates.push(`${browserName}:correctness-missing`);
        }
      }
      for (const rep of candReports) {
        const repBrowser = rep.browserName ?? "unknown";
        const tag = `${repBrowser}:${rep.scenarioId}`;
        const hasBackendField =
          rep.activeBackend !== undefined ||
          rep.supported !== undefined ||
          rep.primarySupported !== undefined;
        if (
          hasBackendField &&
          (rep.supported === false ||
            rep.primarySupported === false ||
            (rep.activeBackend !== undefined && rep.activeBackend !== candidateId))
        ) {
          failedGates.push(
            `${repBrowser}:requested-backend-unsupported(active=${rep.activeBackend ?? "null"})`,
          );
        }
        if (rep.pass !== true) failedGates.push(`${tag}:correctness-failed`);
        if (rep.exactAssertionsPass !== true) failedGates.push(`${tag}:exact-assertions-failed`);
        if (rep.pickingPass !== true) failedGates.push(`${tag}:picking-failed`);
        if (rep.raster && rep.raster.pass !== true) failedGates.push(`${tag}:raster-failed`);
        if (rep.lifecyclePass !== true) failedGates.push(`${tag}:lifecycle-failed`);
        if (rep.accessibilityPass !== true) failedGates.push(`${tag}:accessibility-failed`);
      }
    }

    // Timing metrics per browser (strictly main-1000 scored lane for baseline acceptance; also compute diagnostic summaries)
    const perBrowser = {};
    for (const browserName of REQUIRED_NATIVE_BROWSERS) {
      const cal = calibrationByBrowser[browserName];
      const uncertaintyMs =
        typeof cal?.maxUncertaintyMs === "number" && Number.isFinite(cal.maxUncertaintyMs)
          ? cal.maxUncertaintyMs
          : null;

      const scoredMainRuns = runs.filter(
        (r) =>
          r.candidateId === candidateId &&
          (r.browserName ?? "chrome") === browserName &&
          r.scenarioId === "main-1000" &&
          r.lane === "scored",
      );

      const firstDisplayRuns = scoredMainRuns.filter(
        (r) =>
          r.stageTimings && typeof r.stageTimings.firstUsableDisplayFromValidatedMs === "number",
      );
      const interactionRuns = scoredMainRuns.filter(
        (r) => r.hoverLatency && Array.isArray(r.hoverLatency.samplesMs),
      );

      // Check for errors or failed correctness on any scored run
      for (const run of scoredMainRuns) {
        if (run.correctnessPass !== true) {
          failedGates.push(`${browserName}:run-${run.runId}:correctness-failed`);
        }
        if (Array.isArray(run.errors) && run.errors.length > 0) {
          failedGates.push(`${browserName}:run-${run.runId}:runtime-errors`);
        }
      }

      // First usable display (strictly scored lane: 30 fresh-instance samples, p95 + uncertainty <= 1000ms)
      let firstDisplaySummary = null;
      if (firstDisplayRuns.length < S4_BUDGETS.minFirstDisplayRuns) {
        failedGates.push(
          `${browserName}:firstDisplay:insufficient-scored-runs(${firstDisplayRuns.length}<${S4_BUDGETS.minFirstDisplayRuns})`,
        );
      }
      const fdSamples = firstDisplayRuns.map(
        (r) => r.stageTimings.firstUsableDisplayFromValidatedMs,
      );
      if (fdSamples.length > 0) {
        firstDisplaySummary = summarizeSamples(fdSamples, uncertaintyMs);
        const effUncertainty = uncertaintyMs ?? 0;
        if (firstDisplaySummary.p95Ms + effUncertainty > S4_BUDGETS.firstDisplayP95Ms) {
          failedGates.push(
            `${browserName}:firstDisplay:budget-exceeded(${firstDisplaySummary.p95Ms.toFixed(2)}+${effUncertainty.toFixed(2)}>${S4_BUDGETS.firstDisplayP95Ms})`,
          );
        }
      }

      const hoverEval = evaluateModalityRuns({
        runs: interactionRuns,
        fieldName: "hoverLatency",
        minSamplesPerRun: S4_BUDGETS.minHoverPerRun,
        budgetMs: S4_BUDGETS.hoverP95Ms,
        uncertaintyMs,
        browserName,
        label: "hover",
        failedGates,
      });
      const pointerEval = evaluateModalityRuns({
        runs: interactionRuns,
        fieldName: "pointerSelectLatency",
        minSamplesPerRun: S4_BUDGETS.minSelectionsPerModalityPerRun,
        budgetMs: S4_BUDGETS.pointerSelectP95Ms,
        uncertaintyMs,
        browserName,
        label: "pointerSelect",
        failedGates,
      });
      const keyboardEval = evaluateModalityRuns({
        runs: interactionRuns,
        fieldName: "keyboardSelectLatency",
        minSamplesPerRun: S4_BUDGETS.minSelectionsPerModalityPerRun,
        budgetMs: S4_BUDGETS.keyboardSelectP95Ms,
        uncertaintyMs,
        browserName,
        label: "keyboardSelect",
        failedGates,
      });
      const apiEval = evaluateModalityRuns({
        runs: interactionRuns,
        fieldName: "apiSelectLatency",
        minSamplesPerRun: S4_BUDGETS.minSelectionsPerModalityPerRun,
        budgetMs: S4_BUDGETS.apiSelectP95Ms,
        uncertaintyMs,
        browserName,
        label: "apiSelect",
        failedGates,
      });

      perBrowser[browserName] = {
        scoredFirstDisplayCount: firstDisplayRuns.length,
        scoredInteractionRunCount: interactionRuns.length,
        firstDisplayPooledP50Ms: firstDisplaySummary?.p50Ms ?? null,
        firstDisplayPooledP95Ms: firstDisplaySummary?.p95Ms ?? null,
        firstDisplayMaxMs: firstDisplaySummary?.maxMs ?? null,
        hoverWorstRunP95Ms: hoverEval.worstRunP95Ms,
        hoverPooledP95Ms: hoverEval.pooled?.p95Ms ?? null,
        pointerWorstRunP95Ms: pointerEval.worstRunP95Ms,
        pointerPooledP95Ms: pointerEval.pooled?.p95Ms ?? null,
        keyboardWorstRunP95Ms: keyboardEval.worstRunP95Ms,
        keyboardPooledP95Ms: keyboardEval.pooled?.p95Ms ?? null,
        apiWorstRunP95Ms: apiEval.worstRunP95Ms,
        apiPooledP95Ms: apiEval.pooled?.p95Ms ?? null,
        uncertaintyMs,
      };
    }

    const dedupFailed = [...new Set(failedGates)];
    candidateVerdicts[candidateId] = {
      candidateId,
      qualifies: hardwareBaselineEligible && dedupFailed.length === 0,
      failedGates: dedupFailed,
      perBrowser,
    };
  }

  const recommendedCandidate = hardwareBaselineEligible
    ? (orderedCandidates.find((id) => candidateVerdicts[id]?.qualifies) ?? null)
    : null;

  const decisionStatus = !hardwareBaselineEligible
    ? "BLOCKED_ENVIRONMENT"
    : recommendedCandidate !== null
      ? "QUALIFIED"
      : "NO_CANDIDATE_QUALIFIES";

  const reportBrowsers = [
    ...new Set([
      ...REQUIRED_NATIVE_BROWSERS,
      ...(Array.isArray(plan.browsers) ? plan.browsers : []),
      ...Object.keys(manifests),
    ]),
  ];

  const correctnessSummary = buildCorrectnessSummary(
    correctnessReports,
    reportBrowsers,
    orderedCandidates,
    manifests,
  );
  const diagnosticTimings = buildDiagnosticTimings(runs, reportBrowsers, orderedCandidates);
  const normalizedCleanup = normalizeCleanupResults(cleanupResults);
  const exploratoryDetails = buildExploratoryDetails(exploratory);

  return {
    evidenceDir: dir,
    auditedAtUtc: new Date().toISOString(),
    integrityVerified: true,
    planSha256: complete.fileSha256["plan.json"],
    fileSha256: complete.fileSha256,
    mode: plan.mode ?? "unknown",
    planMetadata: {
      createdAtUtc: plan.createdAtUtc ?? null,
      headed: plan.headed ?? null,
      allowSoftwareDiagnostic: plan.allowSoftwareDiagnostic ?? null,
      browsers: reportBrowsers,
      candidates: orderedCandidates,
      fullReferenceAvailable: Boolean(plan.fullReferenceAvailable),
    },
    manifests,
    calibration: calibrationByBrowser,
    hardwareBaselineEligible,
    decisionStatus,
    recommendedCandidate,
    blockedReasons: [...new Set(blockedReasons)],
    budgets: S4_BUDGETS,
    candidates: candidateVerdicts,
    correctnessSummary,
    diagnosticTimings,
    cleanupResults: normalizedCleanup,
    bundleImport,
    exploratorySummary: {
      dotRuns: exploratoryDetails.dots.length,
      panZoomRuns: exploratoryDetails.panZoom.length,
    },
    exploratoryDetails,
  };
}

function fmtMs(val, digits = 1) {
  return typeof val === "number" && Number.isFinite(val) ? `${val.toFixed(digits)} ms` : "n/a";
}

function fmtNum(val, digits = 1) {
  return typeof val === "number" && Number.isFinite(val) ? val.toFixed(digits) : "n/a";
}

function fmtInt(val) {
  return typeof val === "number" && Number.isFinite(val)
    ? Math.round(val).toLocaleString("en-US")
    : "n/a";
}

function fmtBytes(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "n/a";
  const kib = bytes / 1024;
  return `${Math.round(bytes).toLocaleString("en-US")} B (${kib.toFixed(1)} KiB)`;
}

function fmtMiB(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "n/a";
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function fmtGiB(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "n/a";
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}

function fmtDistTriplet(dist) {
  if (!dist || typeof dist.p50Ms !== "number") return "n/a";
  return `${dist.p50Ms.toFixed(1)} / ${dist.p95Ms.toFixed(1)} / ${dist.maxMs.toFixed(1)} ms`;
}

function escapeMd(val) {
  if (val === null || val === undefined) return "n/a";
  return String(val).replaceAll("|", "\\|").replaceAll("\n", " ");
}

export function renderAuditMarkdown(audit) {
  const manifests = audit.manifests ?? {};
  const browsers = audit.planMetadata?.browsers ?? Object.keys(manifests);
  const orderedCandidates = audit.planMetadata?.candidates ?? Object.keys(audit.candidates ?? {});
  const primaryManifest =
    manifests.chrome ?? manifests.firefox ?? Object.values(manifests)[0] ?? null;
  const pixiVersion = primaryManifest?.libraryVersions?.pixiJs ?? "8.23.0";

  const lines = [
    "# SynVista T08 (S4) Renderer Benchmark Report",
    "",
    "## 1. Executive Status & Recommendation",
    "",
    `- **Decision Status**: \`${audit.decisionStatus}\``,
    `- **Recommended Candidate**: ${audit.recommendedCandidate ? `\`${audit.recommendedCandidate}\`` : "**None (no candidate qualifies yet)**"}`,
    `- **Governance & Scope**: **T09 owns production backend acceptance.** This T08 report is an independent readback audit over sealed evidence; **no targets were silently relaxed**, and diagnostic/software runs never confer S4 baseline qualification.`,
    `- **Integrity Verified**: \`${audit.integrityVerified}\` (mode: \`${audit.mode}\`, audited: \`${audit.auditedAtUtc}\`)`,
    `- **Hardware Baseline Eligible**: \`${audit.hardwareBaselineEligible}\``,
    `- **Frozen Plan SHA-256**: \`${audit.planSha256}\``,
    `- **S4 Budgets (p95 + uncertainty)**: First Display <= ${S4_BUDGETS.firstDisplayP95Ms} ms (${S4_BUDGETS.minFirstDisplayRuns} fresh-instance runs) | Hover <= ${S4_BUDGETS.hoverP95Ms} ms (${S4_BUDGETS.minInteractionRuns} runs × ${S4_BUDGETS.minHoverPerRun}) | Pointer/Keyboard/API Select <= ${S4_BUDGETS.pointerSelectP95Ms} ms (${S4_BUDGETS.minInteractionRuns} runs × ${S4_BUDGETS.minSelectionsPerModalityPerRun}) | Cleanup ${S4_BUDGETS.minCleanupCycles} cycles`,
    "",
  ];

  if (audit.blockedReasons.length > 0) {
    lines.push("### Active Environment / Calibration Blockers", "");
    for (const reason of audit.blockedReasons) {
      lines.push(`- \`${reason}\``);
    }
    lines.push("");
  }

  // 2. Frozen Environment & Protocol Manifest
  lines.push("## 2. Frozen Environment & Protocol Manifest", "");
  if (primaryManifest) {
    const refreshStr =
      typeof primaryManifest.displayRefreshHz === "number"
        ? `${primaryManifest.displayRefreshHz} Hz`
        : "n/a";
    lines.push(
      "### Host & Toolchain",
      "",
      "| Field | Value |",
      "| --- | --- |",
      `| OS / Release | ${escapeMd(primaryManifest.osRelease)} (\`${escapeMd(primaryManifest.osPlatform)}\`) |`,
      `| Kernel | \`${escapeMd(primaryManifest.kernelVersion)}\` |`,
      `| CPU / Cores | ${escapeMd(primaryManifest.cpuModel)} (${fmtInt(primaryManifest.cpuCores)} logical cores) |`,
      `| Memory (RAM) | ${fmtGiB(primaryManifest.totalMemoryBytes)} |`,
      `| GPU Device | ${escapeMd(primaryManifest.gpuDevice)} |`,
      `| GPU Driver / Mesa | ${escapeMd(primaryManifest.gpuDriver)} |`,
      `| Display / Refresh / DPR | ${escapeMd(primaryManifest.displayResolution)} / ${refreshStr} / DPR ${primaryManifest.dpr ?? "n/a"} |`,
      `| Power Mode | \`${escapeMd(primaryManifest.powerMode)}\` |`,
      `| Node / Git Commit | \`${escapeMd(primaryManifest.nodeVersion)}\` / \`${escapeMd(primaryManifest.gitCommit)}\` |`,
      `| Library Versions | \`@synvista/core@${escapeMd(primaryManifest.libraryVersions?.synvistaCore)}\`, \`zrender@${escapeMd(primaryManifest.libraryVersions?.zrender)}\`, \`pixi.js@${escapeMd(primaryManifest.libraryVersions?.pixiJs)}\` |`,
      `| Lockfile SHA-256 | \`${escapeMd(primaryManifest.lockfileSha256)}\` |`,
      `| Workload Catalog SHA-256 | \`${escapeMd(primaryManifest.workloadCatalogSha256)}\` |`,
      `| Core \`prepare.js\` SHA-256 | \`${escapeMd(primaryManifest.corePrepareSha256)}\` |`,
      "",
    );
  } else {
    lines.push("_No environment manifest recorded in plan.json._", "");
  }

  lines.push(
    "### Browser Inventory",
    "",
    "| Browser | Channel | Version | Binary Path | Launch Args | HW Accel Verified | Blocked Reasons |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const b of browsers) {
    const m = manifests[b];
    if (!m) {
      lines.push(`| \`${b}\` | missing | n/a | n/a | n/a | \`false\` | \`missing-manifest\` |`);
      continue;
    }
    const launchStr =
      Array.isArray(m.launchArgs) && m.launchArgs.length > 0 ? m.launchArgs.join(" ") : "(default)";
    const bReasons =
      Array.isArray(m.blockedReasons) && m.blockedReasons.length > 0
        ? m.blockedReasons.join("; ")
        : "none";
    lines.push(
      `| \`${b}\` | \`${escapeMd(m.browserChannel)}\` | \`${escapeMd(m.browserVersion)}\` | \`${escapeMd(m.browserBinaryPath)}\` | \`${escapeMd(launchStr)}\` | \`${Boolean(m.hardwareAccelerationVerified)}\` | ${escapeMd(bReasons)} |`,
    );
  }
  lines.push("");

  lines.push(
    "### Active Backend & Hardware Acceleration Status",
    "",
    "| Browser | Candidate | Requested Backend | Active Backend | Supported | HW Accelerated | WebGL Renderer / Unsupported Reason |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const b of browsers) {
    const capsMap = manifests[b]?.activeBackendByCandidate ?? {};
    for (const cid of orderedCandidates) {
      const cap = capsMap[cid];
      if (!cap) {
        lines.push(`| \`${b}\` | \`${cid}\` | \`${cid}\` | n/a | n/a | n/a | not probed |`);
        continue;
      }
      const detail = cap.webglRenderer ?? cap.unsupportedReason ?? "n/a";
      lines.push(
        `| \`${b}\` | \`${cid}\` | \`${escapeMd(cap.requestedBackend ?? cid)}\` | \`${escapeMd(cap.activeBackend ?? "null")}\` | \`${Boolean(cap.supported)}\` | \`${cap.hardwareAccelerated === null || cap.hardwareAccelerated === undefined ? "n/a" : String(cap.hardwareAccelerated)}\` | ${escapeMd(detail)} |`,
      );
    }
  }
  lines.push("");

  lines.push(
    "### Verified `complete.json` SHA-256 Inventory",
    "",
    "| Evidence File | Verified SHA-256 |",
    "| --- | --- |",
  );
  for (const [fname, digest] of Object.entries(audit.fileSha256 ?? {})) {
    lines.push(`| \`${escapeMd(fname)}\` | \`${escapeMd(digest)}\` |`);
  }
  lines.push("");

  // 3. Presentation Timing Calibration
  lines.push("## 3. Presentation Timing Calibration", "");
  const calByBrowser = audit.calibration ?? {};
  lines.push(
    "| Browser | Method | Compositor Evidence | Frame Interval | Slope | Max Uncertainty (±U) | Status | Blocked Reasons |",
    "| --- | --- | --- | ---: | ---: | ---: | --- | --- |",
  );
  for (const b of browsers) {
    const cal = calByBrowser[b];
    if (!cal) {
      lines.push(`| \`${b}\` | missing | \`false\` | n/a | n/a | n/a | FAIL | missing |`);
      continue;
    }
    const reasons =
      Array.isArray(cal.blockedReasons) && cal.blockedReasons.length > 0
        ? cal.blockedReasons.join("; ")
        : "none";
    lines.push(
      `| \`${b}\` | \`${escapeMd(cal.method)}\` | \`${Boolean(cal.hasCompositorEvidence)}\` | ${fmtMs(cal.frameIntervalMs, 2)} | ${fmtNum(cal.slope, 3)} | ${typeof cal.maxUncertaintyMs === "number" ? `±${cal.maxUncertaintyMs.toFixed(2)} ms` : "n/a"} | ${cal.pass ? "PASS" : "FAIL"} | ${escapeMd(reasons)} |`,
    );
  }
  lines.push("");

  lines.push(
    "### Calibration Delay Points",
    "",
    "| Browser | Target Delay | Measured Delay | Bias | Uncertainty (±U) | Samples | Pass | Trace Ref |",
    "| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |",
  );
  let hasCalRows = false;
  for (const b of browsers) {
    const results = calByBrowser[b]?.results ?? [];
    for (const r of results) {
      hasCalRows = true;
      lines.push(
        `| \`${b}\` | ${fmtMs(r.targetDelayMs)} | ${fmtMs(r.measuredDelayMs)} | ${fmtMs(r.biasMs)} | ${typeof r.uncertaintyMs === "number" ? `±${r.uncertaintyMs.toFixed(2)} ms` : "n/a"} | ${fmtInt(r.sampleCount)} | ${r.pass ? "PASS" : "FAIL"} | \`${escapeMd(r.traceRef ?? "none")}\` |`,
      );
    }
  }
  if (!hasCalRows) {
    lines.push("| n/a | n/a | n/a | n/a | n/a | 0 | FAIL | none |");
  }
  lines.push(
    "",
    "> **Firefox Presentation-Evidence Limitation**: Unprivileged Firefox WebDriver lacks compositor swap presentation timestamps (EventTiming is 8 ms quantized and rAF-only proxies do not prove display presentation). S4 scored acceptance on Firefox requires Gecko Profiler compositor markers or high-FPS optical capture.",
    "",
  );

  // 4. Correctness Admission Matrix
  lines.push("## 4. Correctness Admission Matrix", "");
  const corrByBC = audit.correctnessSummary?.byBrowserCandidate ?? {};
  lines.push(
    "| Browser | Candidate | Requested → Active Backend | Scenarios Passed | Exact | Picking (Fails/Probes) | Raster (Pass / Failed Non-Edge Px) | Lifecycle | Accessibility |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const b of browsers) {
    for (const cid of orderedCandidates) {
      const c = corrByBC[b]?.[cid];
      if (!c || c.totalScenarios === 0) {
        lines.push(
          `| \`${b}\` | \`${cid}\` | \`${cid}\` → n/a | 0/0 | 0/0 | 0/0 | 0/0 (0 px) | 0/0 | 0/0 |`,
        );
        continue;
      }
      const backendMatch =
        c.supported === false || (c.activeBackend !== null && c.activeBackend !== cid)
          ? `\`${cid}\` → \`${c.activeBackend ?? "null"}\` (UNSUPPORTED)`
          : `\`${cid}\` → \`${c.activeBackend ?? cid}\``;
      lines.push(
        `| \`${b}\` | \`${cid}\` | ${backendMatch} | ${c.passedScenarios}/${c.totalScenarios} | ${c.exactPassCount}/${c.totalScenarios} | ${c.totalPickingFailures}/${c.totalPickingProbes} | ${c.rasterPassCount}/${c.totalScenarios} (${fmtInt(c.totalFailedNonEdgePixels)} px) | ${c.lifecyclePassCount}/${c.totalScenarios} | ${c.accessibilityPassCount}/${c.totalScenarios} |`,
      );
    }
  }
  lines.push("");

  // Highlight raw pixi-webgl Earcut self-crossing failures vs pixi-webgl-corrective
  const pixiRawChrome = corrByBC.chrome?.["pixi-webgl"] ?? null;
  const pixiCorrChrome = corrByBC.chrome?.["pixi-webgl-corrective"] ?? null;
  if (pixiRawChrome || pixiCorrChrome) {
    lines.push("### PixiJS Earcut Self-Crossing Verification", "");
    if (pixiRawChrome) {
      const failedScenarios = pixiRawChrome.scenarios
        .filter((s) => s.failedNonEdgePixels > 0)
        .map((s) => `\`${s.scenarioId}\` (${fmtInt(s.failedNonEdgePixels)} px)`);
      lines.push(
        `- **Raw \`pixi-webgl\` (\`pixi.js@${pixiVersion}\`, Earcut)**: ${pixiRawChrome.rasterPassCount}/${pixiRawChrome.totalScenarios} raster passes, **${fmtInt(pixiRawChrome.totalFailedNonEdgePixels)} total failed non-edge pixels** (${fmtInt(pixiRawChrome.totalInteriorWitnessFailures)} interior witness failures)${failedScenarios.length > 0 ? ` across ${failedScenarios.join(", ")}` : ""}.`,
      );
    }
    if (pixiCorrChrome) {
      lines.push(
        `- **Corrective \`pixi-webgl-corrective\` (lobe decomposition)**: ${pixiCorrChrome.rasterPassCount}/${pixiCorrChrome.totalScenarios} raster passes, **${fmtInt(pixiCorrChrome.totalFailedNonEdgePixels)} total failed non-edge pixels** (${fmtInt(pixiCorrChrome.totalInteriorWitnessFailures)} interior witness failures, ${fmtInt(pixiCorrChrome.totalSeamHoles)} seam holes).`,
      );
    }
    lines.push("");
  }

  // Compact & Full Arabidopsis reference scenes
  const refRows = [];
  for (const b of browsers) {
    for (const cid of orderedCandidates) {
      const scenarios = corrByBC[b]?.[cid]?.scenarios ?? [];
      for (const s of scenarios) {
        if (s.scenarioId.startsWith("ref-compact-") || s.scenarioId.startsWith("ref-full-")) {
          refRows.push({ browserName: b, candidateId: cid, ...s });
        }
      }
    }
  }
  lines.push("### Compact & Full Arabidopsis Reference Scenes", "");
  if (refRows.length > 0) {
    lines.push(
      "| Browser | Candidate | Scenario | Dataset | Blocks / Eligible / Obs | Active Backend | Pass | Failed Non-Edge Px |",
      "| --- | --- | --- | --- | --- | --- | --- | ---: |",
    );
    for (const r of refRows) {
      const counts = `${fmtInt(r.blockCount)} / ${fmtInt(r.eligibleBlockCount)} / ${fmtInt(r.observationCount)}`;
      lines.push(
        `| \`${r.browserName}\` | \`${r.candidateId}\` | \`${r.scenarioId}\` | \`${escapeMd(r.datasetId)}\` | ${counts} | \`${escapeMd(r.activeBackend ?? "null")}\` | ${r.pass ? "PASS" : "FAIL"} | ${fmtInt(r.failedNonEdgePixels)} |`,
      );
    }
  } else {
    lines.push(
      "_No compact or full Arabidopsis reference scenarios were present in correctness.json._",
    );
  }
  lines.push("");

  // 5. Decision Matrix (Scored Baseline)
  lines.push("## 5. Decision Matrix (Scored Baseline)", "");
  if (!audit.hardwareBaselineEligible) {
    lines.push(
      "> **HARDWARE BASELINE BLOCKED**: All scored baseline timing columns below are strictly `n/a` because hardware acceleration and/or compositor presentation calibration were not verified on native desktop browsers.",
      "",
    );
  }
  lines.push(
    "| Candidate | Qualifies | Chrome 1st Display p95 | Chrome Hover worst-run p95 | Chrome Select worst p95 | Firefox 1st Display p95 | Firefox Hover worst-run p95 | Firefox Select worst p95 | Failed Gates |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
  );
  for (const [id, v] of Object.entries(audit.candidates ?? {})) {
    const ch = v.perBrowser.chrome ?? {};
    const ff = v.perBrowser.firefox ?? {};
    const maxSel = (bStats) => {
      const vals = [
        bStats.pointerWorstRunP95Ms,
        bStats.keyboardWorstRunP95Ms,
        bStats.apiWorstRunP95Ms,
      ].filter((x) => typeof x === "number");
      return vals.length > 0 ? Math.max(...vals) : null;
    };
    const showScored = (val) => (audit.hardwareBaselineEligible ? fmtMs(val) : "n/a");
    const gateSummary =
      v.failedGates.length === 0
        ? "none"
        : v.failedGates.slice(0, 4).join("; ") +
          (v.failedGates.length > 4 ? ` (+${v.failedGates.length - 4} more)` : "");
    lines.push(
      `| \`${id}\` | ${v.qualifies ? "PASS" : "FAIL"} | ${showScored(ch.firstDisplayPooledP95Ms)} | ${showScored(ch.hoverWorstRunP95Ms)} | ${showScored(maxSel(ch))} | ${showScored(ff.firstDisplayPooledP95Ms)} | ${showScored(ff.hoverWorstRunP95Ms)} | ${showScored(maxSel(ff))} | ${escapeMd(gateSummary)} |`,
    );
  }
  lines.push("");

  // 6. Diagnostic Timing Breakdown (Non-Scoring)
  lines.push(
    "## 6. Diagnostic Timing Breakdown (Non-Scoring)",
    "",
    "> **NON-SCORING DIAGNOSTIC DATA**: Values below reflect software/headless/quick diagnostic captures (or supplementary stage breakdowns) and are **never** used to pass S4 baseline acceptance.",
    "",
    "### Per-Stage First-Display Breakdown (`main-1000`, Shared Prepared Dataset, p50 ms)",
    "",
    `| Browser | Candidate | n | ${STAGE_TIMING_FIELDS.join(" | ")} |`,
    `| --- | --- | ---: | ${STAGE_TIMING_FIELDS.map(() => "---:").join(" | ")} |`,
  );
  const diagByBC = audit.diagnosticTimings?.byBrowserCandidate ?? {};
  for (const b of browsers) {
    for (const cid of orderedCandidates) {
      const shared = diagByBC[b]?.[cid]?.sharedFirstDisplay;
      const runCount = shared?.runCount ?? 0;
      const cells = STAGE_TIMING_FIELDS.map((field) => fmtNum(shared?.stages?.[field]?.p50Ms));
      lines.push(`| \`${b}\` | \`${cid}\` | ${runCount} | ${cells.join(" | ")} |`);
    }
  }
  lines.push("");

  lines.push(
    "### Shared vs Independent Preparation (`main-1000`, p50 ms)",
    "",
    "| Browser | Candidate | Shared Prep Sum | Indep Prep Sum | Shared From-Validated | Indep From-Validated | Shared Raw | Indep Raw | Duplicated Prep Delta |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  );
  const prepSumMs = (stageBlock) => {
    if (!stageBlock?.stages) return null;
    const keys = ["validateDetachMs", "fingerprintMs", "indexBuildMs", "summaryMs"];
    let total = 0;
    let found = 0;
    for (const k of keys) {
      const v = stageBlock.stages[k]?.p50Ms;
      if (typeof v === "number" && Number.isFinite(v)) {
        total += v;
        found += 1;
      }
    }
    return found > 0 ? total : null;
  };
  for (const b of browsers) {
    for (const cid of orderedCandidates) {
      const d = diagByBC[b]?.[cid];
      const shPrep = prepSumMs(d?.sharedFirstDisplay);
      const inPrep = prepSumMs(d?.independentFirstDisplay);
      const shFv = d?.sharedFirstDisplay?.stages?.firstUsableDisplayFromValidatedMs?.p50Ms ?? null;
      const inFv =
        d?.independentFirstDisplay?.stages?.firstUsableDisplayFromValidatedMs?.p50Ms ?? null;
      const shRaw = d?.sharedFirstDisplay?.stages?.firstUsableDisplayRawMs?.p50Ms ?? null;
      const inRaw = d?.independentFirstDisplay?.stages?.firstUsableDisplayRawMs?.p50Ms ?? null;
      const delta = typeof shRaw === "number" && typeof inRaw === "number" ? inRaw - shRaw : null;
      lines.push(
        `| \`${b}\` | \`${cid}\` | ${fmtMs(shPrep)} | ${fmtMs(inPrep)} | ${fmtMs(shFv)} | ${fmtMs(inFv)} | ${fmtMs(shRaw)} | ${fmtMs(inRaw)} | ${delta === null ? "n/a" : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} ms`} |`,
      );
    }
  }
  lines.push("");

  lines.push(
    "### Diagnostic Interaction Latencies (`main-1000`, p50 / p95 / max ms)",
    "",
    "| Browser | Candidate | Runs (Lanes) | Hover | Pointer Select | Keyboard Select | API Select | No-Op |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const b of browsers) {
    for (const cid of orderedCandidates) {
      const inter = diagByBC[b]?.[cid]?.interactions;
      const laneStr =
        inter && inter.lanes.length > 0 ? `${inter.runCount} (${inter.lanes.join(",")})` : "0";
      lines.push(
        `| \`${b}\` | \`${cid}\` | ${laneStr} | ${fmtDistTriplet(inter?.hover)} | ${fmtDistTriplet(inter?.pointerSelect)} | ${fmtDistTriplet(inter?.keyboardSelect)} | ${fmtDistTriplet(inter?.apiSelect)} | ${fmtDistTriplet(inter?.noop)} |`,
      );
    }
  }
  lines.push("");

  // 7. Resource Cleanup, Bundle Size & Bare Node Import
  lines.push("## 7. Resource Cleanup, Bundle Size & Bare Node Import", "");
  lines.push(
    "### 100-Cycle Create / Update / Dispose Leak Check",
    "",
    "| Browser | Candidate | Cycles | Leaked | Final Canvases / Listeners / Observers | Initial Heap | Final Heap | Heap Delta | Peak Est. GPU Bytes |",
    "| --- | --- | ---: | --- | --- | ---: | ---: | ---: | ---: |",
  );
  const cleanups = audit.cleanupResults ?? [];
  if (cleanups.length > 0) {
    for (const c of cleanups) {
      const fc = c.finalCounts;
      const countsStr = fc
        ? `${fc.canvases ?? "?"} / ${fc.listeners ?? "?"} / ${fc.observers ?? "?"}`
        : c.error
          ? `err: ${c.error}`
          : "n/a";
      const peakGpu =
        diagByBC[c.browserName]?.[c.candidateId]?.peakEstimatedGpuBytes ?? c.estimatedGpuBytes;
      const deltaStr =
        typeof c.heapDeltaBytes === "number"
          ? `${c.heapDeltaBytes >= 0 ? "+" : ""}${(c.heapDeltaBytes / (1024 * 1024)).toFixed(2)} MiB`
          : "n/a";
      lines.push(
        `| \`${c.browserName}\` | \`${c.candidateId}\` | ${fmtInt(c.cycles)} | ${c.leaked ? "LEAKED" : "CLEAN"} | ${escapeMd(countsStr)} | ${fmtMiB(c.initialHeapBytes)} | ${fmtMiB(c.finalHeapBytes)} | ${deltaStr} | ${fmtBytes(peakGpu)} |`,
      );
    }
  } else {
    lines.push("| n/a | n/a | 0 | MISSING | n/a | n/a | n/a | n/a | n/a |");
  }
  lines.push("");

  const bi = audit.bundleImport ?? {};
  lines.push(
    "### Bare Node ESM Import & Production Bundle Sizes",
    "",
    `- **Bare Node ESM Import**: ${bi.bareNodeImportPass === true ? "**PASS**" : "**FAIL**"} (\`${escapeMd(bi.bareNodeImportDetail ?? "n/a")}\`)`,
    `- **Total Production Bundle (\`dist-app\`)**: Raw ${fmtBytes(bi.totalRawBytes)} | Gzip ${fmtBytes(bi.totalGzipBytes)}`,
    "",
    "| Production Chunk / Asset | Raw Size | Gzip Size |",
    "| --- | ---: | ---: |",
  );
  const assetEntries = Object.entries(bi.assets ?? {}).sort(([a], [b]) => a.localeCompare(b));
  if (assetEntries.length > 0) {
    for (const [assetPath, sizes] of assetEntries) {
      lines.push(
        `| \`${escapeMd(assetPath)}\` | ${fmtBytes(sizes?.rawBytes)} | ${fmtBytes(sizes?.gzipBytes)} |`,
      );
    }
  } else {
    lines.push("| n/a | n/a | n/a |");
  }
  lines.push("");

  // 8. Exploratory Workloads (Non-Alpha)
  lines.push(
    "## 8. Exploratory Workloads (Non-Alpha)",
    "",
    "> **EXPLORATORY ONLY (Non-Alpha / Non-Scoring)**: Dot-cloud stress and pan/zoom frame intervals inform post-alpha roadmap design only and do not gate S4 acceptance.",
    "",
    "### Exploratory Dot Cloud Draw Submit",
    "",
    "| Browser | Candidate | Dot Count | Active Backend | Draw Submit | Status / Error |",
    "| --- | --- | ---: | --- | ---: | --- |",
  );
  const expDots = audit.exploratoryDetails?.dots ?? [];
  if (expDots.length > 0) {
    for (const d of expDots) {
      lines.push(
        `| \`${d.browserName}\` | \`${d.candidateId}\` | ${fmtInt(d.count)} | \`${escapeMd(d.activeBackend ?? "n/a")}\` | ${fmtMs(d.drawSubmitMs)} | ${d.error ? escapeMd(d.error) : "ok"} |`,
      );
    }
  } else {
    lines.push("| n/a | n/a | n/a | n/a | n/a | no exploratory dot runs recorded |");
  }
  lines.push("");

  lines.push(
    "### Exploratory Pan / Zoom Frame Intervals (`main-1000`)",
    "",
    "| Browser | Candidate | Frames | Frame Interval (p50 / p95 / max) | Status / Error |",
    "| --- | --- | ---: | ---: | --- |",
  );
  const expPz = audit.exploratoryDetails?.panZoom ?? [];
  if (expPz.length > 0) {
    for (const p of expPz) {
      lines.push(
        `| \`${p.browserName}\` | \`${p.candidateId}\` | ${fmtInt(p.frameCount)} | ${fmtDistTriplet(p.summary)} | ${p.error ? escapeMd(p.error) : "ok"} |`,
      );
    }
  } else {
    lines.push("| n/a | n/a | 0 | n/a | no exploratory pan/zoom runs recorded |");
  }
  lines.push("");

  // 9. Reproduction & Maintainer Hardware-Scoring Handoff
  lines.push(
    "## 9. Reproduction & Maintainer Hardware-Scoring Handoff",
    "",
    "### 1. Build Core, Benchmark Harness & Production SPA",
    "",
    "```bash",
    "npm run build --workspace @synvista/core",
    "(cd experiments/renderer-benchmark && npm run build)",
    "npx vite build --config experiments/renderer-benchmark/vite.config.mjs",
    "```",
    "",
    "### 2. Diagnostic Verification Capture (Headless / Software, Non-Scoring)",
    "",
    "```bash",
    "npm run benchmark -- --mode quick --headless --allow-software-diagnostic --browsers chrome,firefox --out .local/renderer-benchmark/diag-quick",
    "```",
    "",
    "### 3. Maintainer Hardware-Accelerated Scoring Run (Ryzen AI MAX+ 395 Desktop Session)",
    "",
    "Run inside a native desktop graphical session (`DISPLAY` or `WAYLAND_DISPLAY` set, Radeon 8060S Mesa driver active, native Chrome & Firefox installed, **without** `--allow-software-diagnostic`):",
    "",
    "```bash",
    "npm run benchmark -- --mode full --headed --browsers chrome,firefox --out .local/renderer-benchmark/hw-full",
    "```",
    "",
    "### 4. Independent Readback Audit & Report Generation",
    "",
    "```bash",
    "node experiments/renderer-benchmark/scripts/audit.mjs <evidenceDir> --write-report experiments/renderer-benchmark/REPORT.md",
    "```",
    "",
  );

  return lines.join("\n");
}

async function runCli() {
  const args = process.argv.slice(2);
  if (args.length < 1 || args.includes("--help") || args.includes("-h")) {
    console.error(
      "Usage: node experiments/renderer-benchmark/scripts/audit.mjs <evidenceDir> [--write-report <path>]",
    );
    process.exit(2);
  }
  const evidenceDir = args[0];
  let writeReportPath = null;
  const wrIdx = args.indexOf("--write-report");
  if (wrIdx !== -1 && args[wrIdx + 1]) {
    writeReportPath = args[wrIdx + 1];
  }

  const result = await auditEvidenceDirectory(evidenceDir);
  if (writeReportPath) {
    await writeFile(path.resolve(writeReportPath), renderAuditMarkdown(result), "utf8");
  }
  console.log(JSON.stringify(result, null, 2));
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
) {
  runCli().catch((err) => {
    console.error(`Audit failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
