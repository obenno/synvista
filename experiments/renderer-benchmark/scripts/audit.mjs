import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sha256Buffer } from "./env-manifest.mjs";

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
  "parseMs",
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

function validateAndSortFinite(values, errMsg) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(errMsg);
  }
  const sorted = [];
  for (const v of values) {
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new Error(`Non-finite sample value encountered: ${String(v)}`);
    }
    sorted.push(v);
  }
  sorted.sort((a, b) => a - b);
  return sorted;
}

function summarizeStageRuns(stageRuns) {
  const stages = {};
  for (const field of STAGE_TIMING_FIELDS) {
    const vals = stageRuns
      .map((r) => r.stageTimings?.[field])
      .filter((v) => typeof v === "number" && Number.isFinite(v));
    stages[field] = vals.length > 0 ? summarizeSamples(vals, null) : null;
  }
  // Per-run prep sum p50 (sum of validateDetach + fingerprint + indexBuild + summary per run)
  const prepSums = [];
  for (const r of stageRuns) {
    const st = r.stageTimings;
    if (!st) continue;
    const parts = [st.validateDetachMs, st.fingerprintMs, st.indexBuildMs, st.summaryMs].filter(
      (v) => typeof v === "number" && Number.isFinite(v),
    );
    if (parts.length > 0) {
      prepSums.push(parts.reduce((a, b) => a + b, 0));
    }
  }
  const activeBackends = [
    ...new Set(stageRuns.map((r) => r.capabilities?.activeBackend).filter((v) => v !== undefined)),
  ];
  const anyFallback = stageRuns.some(
    (r) =>
      r.lane === "fallback" ||
      (r.capabilities &&
        (r.capabilities.supported === false || r.capabilities.activeBackend !== r.candidateId)),
  );
  return {
    runCount: stageRuns.length,
    stages,
    prepSumSummary: prepSums.length > 0 ? summarizeSamples(prepSums, null) : null,
    activeBackends,
    anyFallback,
  };
}

function summarizeNestedSemanticCommit(interactionRuns, modalityKey) {
  const pooled = [];
  for (const r of interactionRuns) {
    const dist = r.semanticCommitLatency?.[modalityKey];
    if (Array.isArray(dist?.samplesMs)) {
      for (const v of dist.samplesMs) {
        if (typeof v === "number" && Number.isFinite(v)) pooled.push(v);
      }
    }
  }
  return pooled.length > 0 ? summarizeSamples(pooled, null) : null;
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
        (r) => r.browserName === browserName && r.candidateId === candidateId,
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

        const pickDiag = rep.pickingDiagnostics ?? null;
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
          nativePickingDiscrepancies:
            typeof pickDiag?.nativeDiscrepancies === "number" ? pickDiag.nativeDiscrepancies : null,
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
  const matrixScenarios = [];
  const fallbackRuns = [];

  for (const browserName of browsers) {
    byBrowserCandidate[browserName] = {};
    for (const candidateId of orderedCandidates) {
      const candRuns = runs.filter(
        (r) =>
          r.candidateId === candidateId && r.browserName === browserName && r.lane !== "warmup",
      );
      const mainRuns = candRuns.filter((r) => r.scenarioId === "main-1000");
      const mainNonFallback = mainRuns.filter((r) => r.lane !== "fallback");
      const mainFallback = mainRuns.filter((r) => r.lane === "fallback");
      const fdPool = mainNonFallback.length > 0 ? mainNonFallback : mainRuns;

      const sharedFdRuns = fdPool.filter(
        (r) => r.stageTimings && r.sharedPreparedDataset !== false,
      );
      const indepFdRuns = fdPool.filter((r) => r.stageTimings && r.sharedPreparedDataset === false);
      const interactionRuns = fdPool.filter(
        (r) =>
          r.hoverLatency ||
          r.pointerSelectLatency ||
          r.keyboardSelectLatency ||
          r.apiSelectLatency ||
          r.noopLatency,
      );

      if (mainFallback.length > 0) {
        const fbFd = mainFallback.filter((r) => r.stageTimings);
        const fbInt = mainFallback.filter(
          (r) =>
            r.hoverLatency ||
            r.pointerSelectLatency ||
            r.keyboardSelectLatency ||
            r.apiSelectLatency,
        );
        fallbackRuns.push({
          browserName,
          candidateId,
          activeBackend: mainFallback[0]?.capabilities?.activeBackend ?? "canvas2d",
          firstDisplay: summarizeStageRuns(fbFd),
          interactions: {
            runCount: fbInt.length,
            hover: summarizeInteractionField(fbInt, "hoverLatency"),
            pointerSelect: summarizeInteractionField(fbInt, "pointerSelectLatency"),
            keyboardSelect: summarizeInteractionField(fbInt, "keyboardSelectLatency"),
            apiSelect: summarizeInteractionField(fbInt, "apiSelectLatency"),
          },
        });
      }

      // Collect non-main-1000 matrix scenarios grouped by (scenarioId, dpr)
      const nonMainByKey = new Map();
      for (const r of candRuns) {
        if (r.scenarioId === "main-1000" || !r.stageTimings) continue;
        const key = `${r.scenarioId}\0${r.dpr ?? 2}`;
        let list = nonMainByKey.get(key);
        if (!list) {
          list = [];
          nonMainByKey.set(key, list);
        }
        list.push(r);
      }
      for (const [key, group] of nonMainByKey.entries()) {
        const [scenarioId, dprStr] = key.split("\0");
        const sum = summarizeStageRuns(group);
        matrixScenarios.push({
          browserName,
          candidateId,
          scenarioId,
          dpr: Number(dprStr),
          runCount: group.length,
          activeBackend: group[0]?.capabilities?.activeBackend ?? null,
          anyFallback: sum.anyFallback,
          prepSumP50Ms: sum.prepSumSummary?.p50Ms ?? null,
          layoutP50Ms: sum.stages.layoutMs?.p50Ms ?? null,
          geometryPrepP50Ms: sum.stages.geometryPrepMs?.p50Ms ?? null,
          drawSubmitP50Ms: sum.stages.drawSubmitMs?.p50Ms ?? null,
          fromValidatedP50Ms: sum.stages.firstUsableDisplayFromValidatedMs?.p50Ms ?? null,
          rawP50Ms: sum.stages.firstUsableDisplayRawMs?.p50Ms ?? null,
        });
      }

      let peakEstimatedGpuBytes = null;
      let peakHeapUsedBytes = null;
      for (const r of mainRuns) {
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

      const anyInteractionFallback = interactionRuns.some(
        (r) =>
          r.lane === "fallback" ||
          (r.capabilities &&
            (r.capabilities.supported === false || r.capabilities.activeBackend !== candidateId)),
      );

      byBrowserCandidate[browserName][candidateId] = {
        sharedFirstDisplay: summarizeStageRuns(sharedFdRuns),
        independentFirstDisplay: summarizeStageRuns(indepFdRuns),
        interactions: {
          runCount: interactionRuns.length,
          lanes: [...new Set(interactionRuns.map((r) => r.lane ?? "unknown"))],
          anyFallback: anyInteractionFallback,
          hover: summarizeInteractionField(interactionRuns, "hoverLatency"),
          pointerSelect: summarizeInteractionField(interactionRuns, "pointerSelectLatency"),
          keyboardSelect: summarizeInteractionField(interactionRuns, "keyboardSelectLatency"),
          apiSelect: summarizeInteractionField(interactionRuns, "apiSelectLatency"),
          clear: summarizeInteractionField(interactionRuns, "clearLatency"),
          noop: summarizeInteractionField(interactionRuns, "noopLatency"),
          semanticCommit: {
            hover: summarizeNestedSemanticCommit(interactionRuns, "hover"),
            pointerSelect: summarizeNestedSemanticCommit(interactionRuns, "pointerSelect"),
            keyboardSelect: summarizeNestedSemanticCommit(interactionRuns, "keyboardSelect"),
            apiSelect: summarizeNestedSemanticCommit(interactionRuns, "apiSelect"),
          },
        },
        peakEstimatedGpuBytes,
        peakHeapUsedBytes,
      };
    }
  }
  return { byBrowserCandidate, matrixScenarios, fallbackRuns };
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
      scenarioId: entry.scenarioId ?? null,
      requestedBackend: entry.requestedBackend ?? entry.candidateId,
      activeBackend: entry.activeBackend !== undefined ? entry.activeBackend : null,
      supported: entry.supported !== undefined ? Boolean(entry.supported) : null,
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
        activeBackend: r.activeBackend ?? null,
        supported: r.supported !== undefined ? r.supported : null,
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
  if (!Number.isFinite(percentile) || percentile <= 0 || percentile > 100) {
    throw new Error(`Invalid percentile: ${percentile}`);
  }
  const sorted = validateAndSortFinite(
    values,
    "nearestRankPercentile requires a non-empty array of finite numbers",
  );
  const rank = Math.ceil((percentile / 100) * sorted.length) - 1;
  const clamped = Math.max(0, Math.min(sorted.length - 1, rank));
  return sorted[clamped];
}

export function summarizeSamples(samplesMs, uncertaintyMs = null) {
  const sorted = validateAndSortFinite(
    samplesMs,
    "summarizeSamples requires at least one finite sample",
  );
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
    const actualHash = sha256Buffer(rawBytes);
    if (actualHash !== expectedHash) {
      throw new Error(
        `SHA-256 mismatch for ${filename}: expected ${expectedHash}, actual ${actualHash}`,
      );
    }
    loadedText[filename] = rawBytes.toString("utf8");
  }

  // Verify EVERY additional sealed file in complete.fileSha256 (including calibration/*.json traces)
  for (const [relFile, expectedHash] of Object.entries(complete.fileSha256)) {
    if (REQUIRED_EVIDENCE_FILES.includes(relFile)) continue;
    if (typeof expectedHash !== "string" || !/^[a-f0-9]{64}$/.test(expectedHash)) {
      throw new Error(`complete.json has invalid SHA-256 for sealed file: ${relFile}`);
    }
    const absPath = path.resolve(dir, relFile);
    if (!absPath.startsWith(dir + path.sep)) {
      throw new Error(`Sealed file escapes evidence directory: ${relFile}`);
    }
    let rawBytes;
    try {
      rawBytes = await readFile(absPath);
    } catch (err) {
      throw new Error(`Missing sealed evidence file ${relFile}: ${err.message}`);
    }
    const actualHash = sha256Buffer(rawBytes);
    if (actualHash !== expectedHash) {
      throw new Error(
        `SHA-256 mismatch for ${relFile}: expected ${expectedHash}, actual ${actualHash}`,
      );
    }
  }

  if (
    typeof complete.planSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(complete.planSha256) ||
    complete.planSha256 !== complete.fileSha256["plan.json"]
  ) {
    throw new Error(
      `Missing or mismatched complete.planSha256 (${String(complete.planSha256)}) vs plan.json (${complete.fileSha256["plan.json"]})`,
    );
  }

  const plan = JSON.parse(loadedText["plan.json"]);
  const correctness = JSON.parse(loadedText["correctness.json"]);
  const calibration = JSON.parse(loadedText["calibration.json"]);
  const bundleImport = JSON.parse(loadedText["bundle-import.json"]);
  const cleanup = JSON.parse(loadedText["cleanup.json"]);
  const exploratory = JSON.parse(loadedText["exploratory.json"]);

  // Verify every referenced calibration/*.json traceRef is sealed in complete.fileSha256 and verified on disk
  for (const [bName, calEntry] of Object.entries(calibration?.byBrowser ?? {})) {
    for (const r of calEntry?.results ?? []) {
      if (typeof r?.traceRef === "string" && r.traceRef.length > 0) {
        const normalizedRef = r.traceRef.replaceAll("\\", "/");
        if (!Object.hasOwn(complete.fileSha256, normalizedRef)) {
          throw new Error(
            `Unsealed calibration traceRef "${normalizedRef}" (${bName}) is missing from complete.json fileSha256`,
          );
        }
      }
    }
  }

  const runLines = loadedText["runs.jsonl"]
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const runs = runLines.map((line, idx) => {
    const row = JSON.parse(line);
    if (typeof row.planSha256 !== "string" || row.planSha256 !== complete.fileSha256["plan.json"]) {
      throw new Error(
        `Missing or mismatched planSha256 in runs.jsonl line ${idx + 1}: row.planSha256=${String(row.planSha256)} != plan.json=${complete.fileSha256["plan.json"]}`,
      );
    }
    return row;
  });

  // 1. Environment, provenance & calibration checks on required native browsers (Chrome + Firefox)
  const blockedReasons = [];
  const manifests = plan.manifests ?? {};
  const calibrationByBrowser = calibration.byBrowser ?? {};

  for (const browserName of REQUIRED_NATIVE_BROWSERS) {
    const manifest = manifests[browserName];
    if (!manifest) {
      blockedReasons.push(`missing-environment-manifest:${browserName}`);
      continue;
    }
    if (
      manifest.gitDirty === true ||
      (typeof manifest.gitCommit === "string" && manifest.gitCommit.endsWith("-dirty"))
    ) {
      blockedReasons.push(`git-dirty-working-tree:${browserName}:${manifest.gitCommit ?? "dirty"}`);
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

    // Per-browser cleanup check across ALL REQUIRED_NATIVE_BROWSERS
    const candCleanup = cleanupResults.filter((c) => c.candidateId === candidateId);
    for (const browserName of REQUIRED_NATIVE_BROWSERS) {
      const bCleanup = candCleanup.filter((c) => c.browserName === browserName);
      if (bCleanup.length === 0) {
        failedGates.push(`${browserName}:cleanup-missing`);
      } else {
        for (const entry of bCleanup) {
          if (entry.leaked !== false) {
            failedGates.push(`${browserName}:cleanup-resource-leak`);
          }
          if (typeof entry.cycles !== "number" || entry.cycles < S4_BUDGETS.minCleanupCycles) {
            failedGates.push(
              `${browserName}:cleanup-insufficient-cycles(${entry.cycles ?? 0}<${S4_BUDGETS.minCleanupCycles})`,
            );
          }
          if (
            entry.supported === false ||
            (entry.activeBackend !== undefined &&
              entry.activeBackend !== null &&
              entry.activeBackend !== candidateId)
          ) {
            failedGates.push(
              `${browserName}:cleanup-backend-mismatch(active=${entry.activeBackend ?? "null"})`,
            );
          }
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

    // Correctness gates (strict browserName === matching, no ?? fallback)
    const candReports = correctnessReports.filter((r) => r.candidateId === candidateId);
    if (candReports.length === 0) {
      failedGates.push("correctness-missing");
    } else {
      for (const browserName of REQUIRED_NATIVE_BROWSERS) {
        const bReports = candReports.filter((r) => r.browserName === browserName);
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
        if (rep.rasterChart1 && rep.rasterChart1.pass !== true)
          failedGates.push(`${tag}:raster-chart1-failed`);
        if (rep.lifecyclePass !== true) failedGates.push(`${tag}:lifecycle-failed`);
        if (rep.accessibilityPass !== true) failedGates.push(`${tag}:accessibility-failed`);
      }
    }

    // Timing metrics per browser (strictly main-1000 scored lane for baseline acceptance)
    const perBrowser = {};
    for (const browserName of REQUIRED_NATIVE_BROWSERS) {
      const cal = calibrationByBrowser[browserName];
      const uncertaintyMs =
        typeof cal?.maxUncertaintyMs === "number" && Number.isFinite(cal.maxUncertaintyMs)
          ? cal.maxUncertaintyMs
          : null;

      const warmupRuns = runs.filter(
        (r) =>
          r.candidateId === candidateId &&
          r.browserName === browserName &&
          r.scenarioId === "main-1000" &&
          r.lane === "warmup",
      );

      const scoredMainRuns = runs.filter(
        (r) =>
          r.candidateId === candidateId &&
          r.browserName === browserName &&
          r.scenarioId === "main-1000" &&
          r.lane === "scored",
      );

      if (scoredMainRuns.length > 0 && warmupRuns.length < 5) {
        failedGates.push(`${browserName}:insufficient-warmups(${warmupRuns.length}<5)`);
      }

      // Check candidate rotation across scored first-display runs when >1 candidate is evaluated
      if (orderedCandidates.length > 1 && scoredMainRuns.length > 0) {
        const allBrowserScoredFd = runs.filter(
          (r) =>
            r.browserName === browserName &&
            r.scenarioId === "main-1000" &&
            r.lane === "scored" &&
            r.stageTimings &&
            typeof r.stageTimings.firstUsableDisplayFromValidatedMs === "number",
        );
        const batchSize = orderedCandidates.length;
        if (allBrowserScoredFd.length >= batchSize * 2) {
          const leaders = new Set();
          for (let bi = 0; bi + batchSize <= allBrowserScoredFd.length; bi += batchSize) {
            leaders.add(allBrowserScoredFd[bi].candidateId);
          }
          if (leaders.size < 2) {
            failedGates.push(`${browserName}:candidate-order-not-rotated`);
          }
        }
      }

      const firstDisplayRuns = scoredMainRuns.filter(
        (r) =>
          r.stageTimings && typeof r.stageTimings.firstUsableDisplayFromValidatedMs === "number",
      );
      const interactionRuns = scoredMainRuns.filter(
        (r) => r.hoverLatency && Array.isArray(r.hoverLatency.samplesMs),
      );

      // Strict checks on every scored run: sharedPreparedDataset, DPR 2, activeBackend truthfulness, correctness, errors
      let firstDisplayFailureCount = 0;
      for (const run of scoredMainRuns) {
        if (run.sharedPreparedDataset !== true) {
          failedGates.push(`${browserName}:run-${run.runId}:scored-not-shared-prepared`);
        }
        if (run.dpr !== undefined && run.dpr !== 2) {
          failedGates.push(`${browserName}:run-${run.runId}:main-1000-dpr-not-2(${run.dpr})`);
        }
        if (
          !run.capabilities ||
          run.capabilities.supported !== true ||
          run.capabilities.activeBackend !== candidateId
        ) {
          failedGates.push(
            `${browserName}:run-${run.runId}:scored-backend-mismatch(active=${run.capabilities?.activeBackend ?? "null"})`,
          );
        }
        if (run.correctnessPass !== true) {
          failedGates.push(`${browserName}:run-${run.runId}:correctness-failed`);
          if (run.stageTimings) firstDisplayFailureCount++;
        }
        if (Array.isArray(run.errors) && run.errors.length > 0) {
          failedGates.push(`${browserName}:run-${run.runId}:runtime-errors`);
          if (run.stageTimings) firstDisplayFailureCount++;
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
        warmupCount: warmupRuns.length,
        scoredFirstDisplayCount: firstDisplayRuns.length,
        firstDisplayFailureCount,
        scoredInteractionRunCount: interactionRuns.length,
        firstDisplayPooledP50Ms: firstDisplaySummary?.p50Ms ?? null,
        firstDisplayPooledP95Ms: firstDisplaySummary?.p95Ms ?? null,
        firstDisplayMaxMs: firstDisplaySummary?.maxMs ?? null,
        hoverWorstRunP95Ms: hoverEval.worstRunP95Ms,
        hoverPooled: hoverEval.pooled,
        hoverPooledP95Ms: hoverEval.pooled?.p95Ms ?? null,
        hoverPerRun: hoverEval.perRunSummaries,
        pointerWorstRunP95Ms: pointerEval.worstRunP95Ms,
        pointerPooled: pointerEval.pooled,
        pointerPooledP95Ms: pointerEval.pooled?.p95Ms ?? null,
        pointerPerRun: pointerEval.perRunSummaries,
        keyboardWorstRunP95Ms: keyboardEval.worstRunP95Ms,
        keyboardPooled: keyboardEval.pooled,
        keyboardPooledP95Ms: keyboardEval.pooled?.p95Ms ?? null,
        keyboardPerRun: keyboardEval.perRunSummaries,
        apiWorstRunP95Ms: apiEval.worstRunP95Ms,
        apiPooled: apiEval.pooled,
        apiPooledP95Ms: apiEval.pooled?.p95Ms ?? null,
        apiPerRun: apiEval.perRunSummaries,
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
      ...(typeof primaryManifest.virtualMonitor === "boolean"
        ? [
            `| Virtual Monitor | \`${primaryManifest.virtualMonitor}\`${primaryManifest.virtualMonitor ? " (headless Mutter virtual-monitor)" : ""} |`,
          ]
        : []),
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
  if (calByBrowser.firefox?.hasCompositorEvidence) {
    lines.push(
      "",
      `> **Firefox Compositor Presentation Evidence**: Verified via \`${escapeMd(calByBrowser.firefox.method)}\` (Gecko Profiler ROOT \`Compositor\` / \`Renderer\` presentation markers correlated with content-process \`UserTiming\` marks).`,
      "",
    );
  } else {
    lines.push(
      "",
      "> **Firefox Presentation-Evidence Limitation**: Unprivileged Firefox WebDriver lacks compositor swap presentation timestamps (EventTiming is 8 ms quantized and rAF-only proxies do not prove display presentation). S4 scored acceptance on Firefox requires Gecko Profiler compositor markers or high-FPS optical capture.",
      "",
    );
  }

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
      const isFallback =
        r.supported === false || (r.activeBackend !== null && r.activeBackend !== r.candidateId);
      const backendLabel = isFallback
        ? `\`${escapeMd(r.activeBackend ?? "null")}\` (fallback)`
        : `\`${escapeMd(r.activeBackend ?? r.candidateId)}\``;
      const passLabel = isFallback
        ? r.pass
          ? "FALLBACK PASS"
          : "FALLBACK FAIL"
        : r.pass
          ? "PASS"
          : "FAIL";
      lines.push(
        `| \`${r.browserName}\` | \`${r.candidateId}\` | \`${r.scenarioId}\` | \`${escapeMd(r.datasetId)}\` | ${counts} | ${backendLabel} | ${passLabel} | ${fmtInt(r.failedNonEdgePixels)} |`,
      );
    }
  } else {
    lines.push(
      "_No compact or full Arabidopsis reference scenarios were present in correctness.json._",
    );
  }
  lines.push("");

  // 5. Decision Matrix (Scored Baseline) — separate modalities + p95 + U + First Display max/failures
  lines.push("## 5. Decision Matrix (Scored Baseline)", "");
  if (!audit.hardwareBaselineEligible) {
    lines.push(
      "> **HARDWARE BASELINE BLOCKED**: All scored baseline timing columns below are strictly `n/a` because hardware acceleration, clean git provenance, and/or compositor presentation calibration were not verified on native desktop browsers.",
      "",
    );
  }
  const fmtP95PlusU = (val, unc) => {
    if (!audit.hardwareBaselineEligible || typeof val !== "number") return "n/a";
    if (typeof unc === "number" && Number.isFinite(unc)) {
      return `${val.toFixed(1)} (+${unc.toFixed(1)} = ${(val + unc).toFixed(1)}) ms`;
    }
    return `${val.toFixed(1)} ms`;
  };
  const fmtFdCell = (bStats) => {
    if (!audit.hardwareBaselineEligible || typeof bStats.firstDisplayPooledP95Ms !== "number") {
      return "n/a";
    }
    const p95Part = fmtP95PlusU(bStats.firstDisplayPooledP95Ms, bStats.uncertaintyMs);
    const maxPart = fmtMs(bStats.firstDisplayMaxMs);
    const fails = bStats.firstDisplayFailureCount ?? 0;
    return `${p95Part} / max ${maxPart} / fails ${fails}`;
  };

  lines.push(
    "| Candidate | Qualifies | Browser | 1st Display p95 (+U) / max / fails | Hover worst-run p95 (+U) | Pointer Select worst-run p95 (+U) | Keyboard Select worst-run p95 (+U) | API Select worst-run p95 (+U) | Failed Gates |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |",
  );
  for (const [id, v] of Object.entries(audit.candidates ?? {})) {
    const gateSummary =
      v.failedGates.length === 0
        ? "none"
        : v.failedGates.slice(0, 4).join("; ") +
          (v.failedGates.length > 4 ? ` (+${v.failedGates.length - 4} more)` : "");
    for (const bName of REQUIRED_NATIVE_BROWSERS) {
      const bStats = v.perBrowser[bName] ?? {};
      lines.push(
        `| \`${id}\` | ${v.qualifies ? "PASS" : "FAIL"} | \`${bName}\` | ${fmtFdCell(bStats)} | ${fmtP95PlusU(bStats.hoverWorstRunP95Ms, bStats.uncertaintyMs)} | ${fmtP95PlusU(bStats.pointerWorstRunP95Ms, bStats.uncertaintyMs)} | ${fmtP95PlusU(bStats.keyboardWorstRunP95Ms, bStats.uncertaintyMs)} | ${fmtP95PlusU(bStats.apiWorstRunP95Ms, bStats.uncertaintyMs)} | ${escapeMd(gateSummary)} |`,
      );
    }
  }
  lines.push("");

  // Per-run & pooled scored interaction breakdown when scored interaction runs exist
  const scoredPerRunRows = [];
  for (const [id, v] of Object.entries(audit.candidates ?? {})) {
    for (const bName of REQUIRED_NATIVE_BROWSERS) {
      const bStats = v.perBrowser[bName];
      if (!bStats || (bStats.scoredInteractionRunCount ?? 0) === 0) continue;
      for (const [modLabel, perRunKey, pooledKey] of [
        ["Hover", "hoverPerRun", "hoverPooled"],
        ["Pointer Select", "pointerPerRun", "pointerPooled"],
        ["Keyboard Select", "keyboardPerRun", "keyboardPooled"],
        ["API Select", "apiPerRun", "apiPooled"],
      ]) {
        const perRun = bStats[perRunKey] ?? [];
        const pooled = bStats[pooledKey] ?? null;
        if (perRun.length === 0 && !pooled) continue;
        const perRunStr = perRun
          .map(
            (r, idx) =>
              `r${idx}(n=${r.count}): ${r.p50Ms.toFixed(1)}/${r.p95Ms.toFixed(1)}/${r.maxMs.toFixed(1)}`,
          )
          .join("; ");
        scoredPerRunRows.push(
          `| \`${bName}\` | \`${id}\` | ${modLabel} | ${pooled ? `${fmtDistTriplet(pooled)} (n=${pooled.count})` : "n/a"} | ${escapeMd(perRunStr || "n/a")} |`,
        );
      }
    }
  }
  if (scoredPerRunRows.length > 0) {
    lines.push(
      "### Per-Run & Pooled Scored Interaction Distributions (`main-1000`, p50 / p95 / max ms)",
      "",
      "| Browser | Candidate | Modality | Pooled (p50 / p95 / max) | Per-Run (p50/p95/max ms) |",
      "| --- | --- | --- | ---: | --- |",
      ...scoredPerRunRows,
      "",
    );
  }

  // 6. Diagnostic Timing Breakdown (Non-Scoring)
  lines.push(
    "## 6. Diagnostic Timing Breakdown (Non-Scoring)",
    "",
    "> **NON-SCORING DIAGNOSTIC DATA**: Values below reflect software/headless/quick diagnostic captures (or supplementary stage breakdowns) and are **never** used to pass S4 baseline acceptance.",
    "",
    "### Per-Stage First-Display Breakdown (`main-1000`, Shared Prepared Dataset, p50 ms)",
    "",
    `| Browser | Candidate | Active Backend | n | ${STAGE_TIMING_FIELDS.join(" | ")} |`,
    `| --- | --- | --- | ---: | ${STAGE_TIMING_FIELDS.map(() => "---:").join(" | ")} |`,
  );
  const diagByBC = audit.diagnosticTimings?.byBrowserCandidate ?? {};
  for (const b of browsers) {
    for (const cid of orderedCandidates) {
      const shared = diagByBC[b]?.[cid]?.sharedFirstDisplay;
      const runCount = shared?.runCount ?? 0;
      const ab = shared?.activeBackends?.[0] ?? null;
      const backendStr = shared?.anyFallback
        ? `\`${escapeMd(ab ?? "canvas2d")}\` (fallback)`
        : `\`${escapeMd(ab ?? cid)}\``;
      const cells = STAGE_TIMING_FIELDS.map((field) => fmtNum(shared?.stages?.[field]?.p50Ms));
      lines.push(`| \`${b}\` | \`${cid}\` | ${backendStr} | ${runCount} | ${cells.join(" | ")} |`);
    }
  }
  lines.push("");

  lines.push(
    "### Shared vs Independent Preparation (`main-1000`, per-run p50 ms)",
    "",
    "| Browser | Candidate | Shared Prep Sum (p50) | Indep Prep Sum (p50) | Prep Delta (Indep − Shared) | Shared From-Validated | Indep From-Validated | Shared Raw | Indep Raw | Raw Presentation Delta |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const b of browsers) {
    for (const cid of orderedCandidates) {
      const d = diagByBC[b]?.[cid];
      const shPrep = d?.sharedFirstDisplay?.prepSumSummary?.p50Ms ?? null;
      const inPrep = d?.independentFirstDisplay?.prepSumSummary?.p50Ms ?? null;
      const prepDelta =
        typeof shPrep === "number" && typeof inPrep === "number" ? inPrep - shPrep : null;
      const shFv = d?.sharedFirstDisplay?.stages?.firstUsableDisplayFromValidatedMs?.p50Ms ?? null;
      const inFv =
        d?.independentFirstDisplay?.stages?.firstUsableDisplayFromValidatedMs?.p50Ms ?? null;
      const shRaw = d?.sharedFirstDisplay?.stages?.firstUsableDisplayRawMs?.p50Ms ?? null;
      const inRaw = d?.independentFirstDisplay?.stages?.firstUsableDisplayRawMs?.p50Ms ?? null;
      const rawDelta =
        typeof shRaw === "number" && typeof inRaw === "number" ? inRaw - shRaw : null;
      const candLabel = d?.sharedFirstDisplay?.anyFallback ? `\`${cid}\` (fallback)` : `\`${cid}\``;
      lines.push(
        `| \`${b}\` | ${candLabel} | ${fmtMs(shPrep)} | ${fmtMs(inPrep)} | ${prepDelta === null ? "n/a" : `${prepDelta >= 0 ? "+" : ""}${prepDelta.toFixed(1)} ms`} | ${fmtMs(shFv)} | ${fmtMs(inFv)} | ${fmtMs(shRaw)} | ${fmtMs(inRaw)} | ${rawDelta === null ? "n/a" : `${rawDelta >= 0 ? "+" : ""}${rawDelta.toFixed(1)} ms`} |`,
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
      const candLabel = inter?.anyFallback ? `\`${cid}\` (fallback)` : `\`${cid}\``;
      lines.push(
        `| \`${b}\` | ${candLabel} | ${laneStr} | ${fmtDistTriplet(inter?.hover)} | ${fmtDistTriplet(inter?.pointerSelect)} | ${fmtDistTriplet(inter?.keyboardSelect)} | ${fmtDistTriplet(inter?.apiSelect)} | ${fmtDistTriplet(inter?.noop)} |`,
      );
    }
  }
  lines.push("");

  // Separate Semantic Commit Latency table (when present)
  const semCommitRows = [];
  for (const b of browsers) {
    for (const cid of orderedCandidates) {
      const sc = diagByBC[b]?.[cid]?.interactions?.semanticCommit;
      if (!sc || (!sc.hover && !sc.pointerSelect && !sc.keyboardSelect && !sc.apiSelect)) continue;
      semCommitRows.push(
        `| \`${b}\` | \`${cid}\` | ${fmtDistTriplet(sc.hover)} | ${fmtDistTriplet(sc.pointerSelect)} | ${fmtDistTriplet(sc.keyboardSelect)} | ${fmtDistTriplet(sc.apiSelect)} |`,
      );
    }
  }
  if (semCommitRows.length > 0) {
    lines.push(
      "### Semantic Commit Latencies (Separate from Presentation, `main-1000`, p50 / p95 / max ms)",
      "",
      "| Browser | Candidate | Hover Commit | Pointer Commit | Keyboard Commit | API Commit |",
      "| --- | --- | ---: | ---: | ---: | ---: |",
      ...semCommitRows,
      "",
    );
  }

  // Degraded Canvas Fallback Timing section (S4)
  const fallbackRuns = audit.diagnosticTimings?.fallbackRuns ?? [];
  lines.push("### Degraded Canvas Fallback Timing (Reported Separately)", "");
  if (fallbackRuns.length > 0) {
    lines.push(
      "| Browser | Requested Candidate | Active Fallback Backend | 1st Display From-Validated (p50) | 1st Display Raw (p50) | Hover (p50/p95/max) | Pointer Select (p50/p95/max) |",
      "| --- | --- | --- | ---: | ---: | ---: | ---: |",
    );
    for (const fb of fallbackRuns) {
      lines.push(
        `| \`${fb.browserName}\` | \`${fb.candidateId}\` | \`${escapeMd(fb.activeBackend)}\` | ${fmtMs(fb.firstDisplay?.stages?.firstUsableDisplayFromValidatedMs?.p50Ms)} | ${fmtMs(fb.firstDisplay?.stages?.firstUsableDisplayRawMs?.p50Ms)} | ${fmtDistTriplet(fb.interactions?.hover)} | ${fmtDistTriplet(fb.interactions?.pointerSelect)} |`,
      );
    }
  } else {
    lines.push("_No degraded Canvas fallback timing runs recorded in this capture._");
  }
  lines.push("");

  // Non-main-1000 Scaling, Payload & S2 Reference Matrix (when present)
  const matrixRows = audit.diagnosticTimings?.matrixScenarios ?? [];
  if (matrixRows.length > 0) {
    lines.push(
      "### Scaling, Payload & S2 Reference Scenario Matrix (p50 ms)",
      "",
      "| Browser | Candidate | Scenario | DPR | n | Active Backend | Prep Sum | Layout | Geometry Prep | Draw Submit | From-Validated | Raw Display |",
      "| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    );
    for (const m of matrixRows) {
      const abLabel = m.anyFallback
        ? `\`${escapeMd(m.activeBackend ?? "canvas2d")}\` (fallback)`
        : `\`${escapeMd(m.activeBackend ?? m.candidateId)}\``;
      lines.push(
        `| \`${m.browserName}\` | \`${m.candidateId}\` | \`${m.scenarioId}\` | ${m.dpr} | ${m.runCount} | ${abLabel} | ${fmtMs(m.prepSumP50Ms)} | ${fmtMs(m.layoutP50Ms)} | ${fmtMs(m.geometryPrepP50Ms)} | ${fmtMs(m.drawSubmitP50Ms)} | ${fmtMs(m.fromValidatedP50Ms)} | ${fmtMs(m.rawP50Ms)} |`,
      );
    }
    lines.push("");
  }

  // Resize & Update Distributions + Main-Thread Long Tasks (S4)
  const resizeUpdateRows = audit.exploratoryDetails?.resizeUpdate ?? [];
  lines.push("### Resize & Update Distributions and Main-Thread Long Tasks (`main-1000`)", "");
  if (resizeUpdateRows.length > 0) {
    lines.push(
      "| Browser | Candidate | Resize (p50/p95/max) | Style Update (p50/p95/max) | Selection Update (p50/p95/max) | Data Update (p50/p95/max) | 0×0 Suspend/Resume | DPR 1→2→1 | Long Tasks |",
      "| --- | --- | ---: | ---: | ---: | ---: | --- | --- | ---: |",
    );
    for (const r of resizeUpdateRows) {
      const isFb =
        r.supported === false || (r.activeBackend !== null && r.activeBackend !== r.candidateId);
      const candLabel = isFb ? `\`${r.candidateId}\` (fallback)` : `\`${r.candidateId}\``;
      lines.push(
        `| \`${r.browserName}\` | ${candLabel} | ${fmtDistTriplet(r.resizeSummary)} | ${fmtDistTriplet(r.styleUpdateSummary)} | ${fmtDistTriplet(r.selectionUpdateSummary)} | ${fmtDistTriplet(r.dataUpdateSummary)} | ${r.zeroSizeResumePass === true ? "PASS" : r.zeroSizeResumePass === false ? "FAIL" : "n/a"} | ${r.dprSwitchPass === true ? "PASS" : r.dprSwitchPass === false ? "FAIL" : "n/a"} | ${fmtInt(r.longTaskCount)} |`,
      );
    }
  } else {
    lines.push("_No resize/update probe results recorded in exploratory.json._");
  }
  lines.push("");

  // 7. Resource Cleanup, Bundle Size & Bare Node Import
  lines.push("## 7. Resource Cleanup, Bundle Size & Bare Node Import", "");
  lines.push(
    "### 100-Cycle Create / Update / Dispose Leak Check",
    "",
    "| Browser | Candidate | Active Backend | Cycles | Leaked | Final Canvases / Listeners / Observers | Initial Heap | Final Heap | Heap Delta | Peak Est. GPU Bytes (main-1000) |",
    "| --- | --- | --- | ---: | --- | --- | ---: | ---: | ---: | ---: |",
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
      const isFb =
        c.supported === false || (c.activeBackend !== null && c.activeBackend !== c.candidateId);
      const backendStr = isFb
        ? `\`${escapeMd(c.activeBackend ?? "null")}\` (fallback)`
        : `\`${escapeMd(c.activeBackend ?? c.candidateId)}\``;
      const peakGpu =
        diagByBC[c.browserName]?.[c.candidateId]?.peakEstimatedGpuBytes ?? c.estimatedGpuBytes;
      const deltaStr =
        typeof c.heapDeltaBytes === "number"
          ? `${c.heapDeltaBytes >= 0 ? "+" : ""}${(c.heapDeltaBytes / (1024 * 1024)).toFixed(2)} MiB${c.heapDeltaBytes > 0 ? " (investigate)" : ""}`
          : "n/a";
      lines.push(
        `| \`${c.browserName}\` | \`${c.candidateId}\` | ${backendStr} | ${fmtInt(c.cycles)} | ${c.leaked ? "LEAKED" : "CLEAN"} | ${escapeMd(countsStr)} | ${fmtMiB(c.initialHeapBytes)} | ${fmtMiB(c.finalHeapBytes)} | ${deltaStr} | ${fmtBytes(peakGpu)} |`,
      );
    }
  } else {
    lines.push("| n/a | n/a | n/a | 0 | MISSING | n/a | n/a | n/a | n/a | n/a |");
  }
  lines.push("");

  const bi = audit.bundleImport ?? {};
  let bareImportSummary = escapeMd(bi.bareNodeImportDetail ?? "n/a");
  if (
    typeof bi.bareNodeImportDetail === "string" &&
    bi.bareNodeImportDetail.trim().startsWith("{")
  ) {
    try {
      const parsedBi = JSON.parse(bi.bareNodeImportDetail);
      const candCount = Array.isArray(parsedBi.candidatesChecked)
        ? parsedBi.candidatesChecked.length
        : 0;
      const prepHash =
        typeof parsedBi.corePrepareSha256 === "string"
          ? parsedBi.corePrepareSha256.slice(0, 12)
          : "n/a";
      bareImportSummary = `candidates=${candCount}, browserGlobalsUndefined=${Boolean(parsedBi.browserGlobalsUndefined)}, corePrepareSha256=${prepHash}…`;
    } catch {
      bareImportSummary = escapeMd(bi.bareNodeImportDetail.slice(0, 140));
    }
  }
  lines.push(
    "### Bare Node ESM Import & Production Bundle Sizes",
    "",
    `- **Bare Node ESM Import**: ${bi.bareNodeImportPass === true ? "**PASS**" : "**FAIL**"} (${bareImportSummary})`,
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
    "(cd experiments/renderer-benchmark && npm run build && npm run build:app)",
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
