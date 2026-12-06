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

function sha256Text(bufOrText) {
  return crypto.createHash("sha256").update(bufOrText).digest("hex");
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
        const tag = `${rep.browserName ?? "unknown"}:${rep.scenarioId}`;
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

      // Diagnostic fallback summary for reporting visibility when not scored
      const reportingRuns =
        scoredMainRuns.length > 0
          ? scoredMainRuns
          : runs.filter(
              (r) =>
                r.candidateId === candidateId &&
                (r.browserName ?? "chrome") === browserName &&
                r.scenarioId === "main-1000",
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

      // First usable display (30 fresh-instance samples, p95 + uncertainty <= 1000ms)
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
      } else {
        const diagFd = reportingRuns
          .filter((r) => typeof r.stageTimings?.firstUsableDisplayFromValidatedMs === "number")
          .map((r) => r.stageTimings.firstUsableDisplayFromValidatedMs);
        if (diagFd.length > 0) {
          firstDisplaySummary = summarizeSamples(diagFd, uncertaintyMs);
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

  return {
    evidenceDir: dir,
    auditedAtUtc: new Date().toISOString(),
    integrityVerified: true,
    planSha256: complete.fileSha256["plan.json"],
    fileSha256: complete.fileSha256,
    mode: plan.mode ?? "unknown",
    hardwareBaselineEligible,
    decisionStatus,
    recommendedCandidate,
    blockedReasons: [...new Set(blockedReasons)],
    budgets: S4_BUDGETS,
    candidates: candidateVerdicts,
    bundleImport,
    exploratorySummary: {
      dotRuns: Array.isArray(exploratory?.dots) ? exploratory.dots.length : 0,
      panZoomRuns: Array.isArray(exploratory?.panZoom) ? exploratory.panZoom.length : 0,
    },
  };
}

function fmtMs(val) {
  return typeof val === "number" && Number.isFinite(val) ? `${val.toFixed(1)} ms` : "n/a";
}

export function renderAuditMarkdown(audit) {
  const lines = [
    "# SynVista S4 Renderer Benchmark — Independent Readback Audit",
    "",
    `- **Decision Status**: \`${audit.decisionStatus}\``,
    `- **Recommended Candidate**: ${audit.recommendedCandidate ? `\`${audit.recommendedCandidate}\`` : "**None (no candidate qualifies yet)**"}`,
    `- **Integrity Verified**: \`${audit.integrityVerified}\` (plan SHA-256: \`${audit.planSha256}\`)`,
    `- **Hardware Baseline Eligible**: \`${audit.hardwareBaselineEligible}\``,
    `- **Budgets (p95 + uncertainty)**: First Display <= 1000 ms | Hover <= 50 ms | Pointer/Keyboard/API Select <= 100 ms`,
    "",
  ];

  if (audit.blockedReasons.length > 0) {
    lines.push("## Environment / Calibration Blockers", "");
    for (const reason of audit.blockedReasons) {
      lines.push(`- \`${reason}\``);
    }
    lines.push("");
  }

  lines.push(
    "## Candidate Decision Matrix",
    "",
    "| Candidate | Qualifies | Chrome 1st Display p95 | Chrome Hover worst-run p95 | Chrome Select worst p95 | Firefox 1st Display p95 | Firefox Hover worst-run p95 | Failed Gates |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |",
  );

  for (const [id, v] of Object.entries(audit.candidates)) {
    const ch = v.perBrowser.chrome ?? {};
    const ff = v.perBrowser.firefox ?? {};
    const chSel = [ch.pointerWorstRunP95Ms, ch.keyboardWorstRunP95Ms, ch.apiWorstRunP95Ms].filter(
      (x) => typeof x === "number",
    );
    const chSelMax = chSel.length > 0 ? Math.max(...chSel) : null;
    const gateSummary =
      v.failedGates.length === 0
        ? "none"
        : v.failedGates.slice(0, 4).join("; ") +
          (v.failedGates.length > 4 ? ` (+${v.failedGates.length - 4} more)` : "");
    lines.push(
      `| \`${id}\` | ${v.qualifies ? "PASS" : "FAIL"} | ${fmtMs(ch.firstDisplayPooledP95Ms)} | ${fmtMs(ch.hoverWorstRunP95Ms)} | ${fmtMs(chSelMax)} | ${fmtMs(ff.firstDisplayPooledP95Ms)} | ${fmtMs(ff.hoverWorstRunP95Ms)} | ${gateSummary} |`,
    );
  }

  lines.push("");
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
