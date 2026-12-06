import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(TEST_DIR, "../..");
const scriptUrl = (name: string): string =>
  pathToFileURL(path.join(PKG_ROOT, "scripts", name)).href;

interface AuditStatsModule {
  nearestRankPercentile(values: readonly number[], percentile: number): number;
  summarizeSamples(
    samplesMs: readonly number[],
    uncertaintyMs?: number | null,
  ): {
    count: number;
    p50Ms: number;
    p95Ms: number;
    maxMs: number;
    uncertaintyMs: number | null;
  };
  rotateCandidates<T>(candidates: readonly T[], runIndex: number): T[];
}

describe("audit stats and candidate rotation", () => {
  it("computes exact nearest-rank p95 (sorted[ceil(0.95*n)-1]), p50, and max for n=1, 20, 30, 100, 200", async () => {
    const mod = (await import(scriptUrl("audit.mjs"))) as AuditStatsModule;

    // n = 1 -> index 0
    assert.equal(mod.nearestRankPercentile([42], 95), 42);
    assert.equal(mod.nearestRankPercentile([42], 50), 42);

    // n = 20 -> ceil(0.95 * 20) - 1 = 19 - 1 = 18 -> 19th smallest value (1-based)
    const seq20 = Array.from({ length: 20 }, (_, i) => 20 - i); // unsorted 20..1
    assert.equal(mod.nearestRankPercentile(seq20, 95), 19);
    assert.equal(mod.nearestRankPercentile(seq20, 50), 10);

    // n = 30 -> ceil(0.95 * 30) - 1 = ceil(28.5) - 1 = 29 - 1 = 28 -> 29th smallest value
    const seq30 = Array.from({ length: 30 }, (_, i) => i + 1).reverse();
    assert.equal(mod.nearestRankPercentile(seq30, 95), 29);

    // n = 100 -> ceil(95) - 1 = 94 -> 95th smallest value
    const seq100 = Array.from({ length: 100 }, (_, i) => i + 1);
    assert.equal(mod.nearestRankPercentile(seq100, 95), 95);

    // n = 200 -> ceil(190) - 1 = 189 -> 190th smallest value
    const seq200 = Array.from({ length: 200 }, (_, i) => i + 1);
    assert.equal(mod.nearestRankPercentile(seq200, 95), 190);

    const summary = mod.summarizeSamples(seq30, 4.5);
    assert.deepEqual(summary, {
      count: 30,
      p50Ms: 15,
      p95Ms: 29,
      maxMs: 30,
      uncertaintyMs: 4.5,
    });

    assert.throws(() => mod.nearestRankPercentile([], 95));
  });

  it("rotates candidate order fairly across k runs so every candidate leads equally", async () => {
    const mod = (await import(scriptUrl("audit.mjs"))) as AuditStatsModule;
    const candidates = [
      "canvas2d",
      "zrender-canvas",
      "pixi-webgl",
      "pixi-webgl-corrective",
      "pixi-webgpu",
    ];
    const firstPositions: string[] = [];
    for (let k = 0; k < candidates.length; k++) {
      const rotated = mod.rotateCandidates(candidates, k);
      assert.equal(rotated.length, candidates.length);
      assert.deepEqual([...rotated].sort(), [...candidates].sort());
      firstPositions.push(rotated[0]!);
    }
    assert.deepEqual(firstPositions, candidates);
    // Wraps cleanly past length
    assert.deepEqual(mod.rotateCandidates(candidates, 5), candidates);
    assert.deepEqual(mod.rotateCandidates(candidates, 7), mod.rotateCandidates(candidates, 2));
  });
});

interface ChromeTraceEvent {
  name: string;
  cat: string;
  ph: string;
  ts: number;
  dur?: number;
  pid?: number;
  tid?: number;
  id?: string | number;
  id2?: { local?: string; global?: string };
  args?: Record<string, unknown>;
}

interface ParsedPresentationTrace {
  hasPresentationEvidence: boolean;
  semanticCommitMs: number | null;
  presentationMs: number | null;
  commitToPresentMs: number | null;
  presentationEventName: string | null;
  frameIntervalMs: number;
  quantizationUncertaintyMs: number;
  pairs: readonly {
    startTsUs: number;
    commitTsUs: number;
    presentTsUs: number | null;
    semanticCommitMs: number;
    presentationMs: number | null;
    commitToPresentMs: number | null;
    presentationEventName: string | null;
  }[];
}

interface BrowsersTraceModule {
  parseChromePresentationTrace(
    traceEvents: readonly ChromeTraceEvent[],
    startMarkName: string,
    commitMarkName: string,
    options?: { displayRefreshHz?: number | null },
  ): ParsedPresentationTrace;
  parseChromeStepPresentationTrace(
    traceEvents: readonly ChromeTraceEvent[],
    stepIds: readonly (string | number)[],
    options?: { displayRefreshHz?: number | null; markPrefix?: string },
  ): {
    hasPresentationEvidence: boolean;
    frameIntervalMs: number;
    quantizationUncertaintyMs: number;
    steps: readonly {
      stepId: string | number;
      startTsUs: number | null;
      commitTsUs: number | null;
      presentTsUs: number | null;
      semanticCommitMs: number | null;
      presentationMs: number | null;
      commitToPresentMs: number | null;
      presentationEventName: string | null;
    }[];
  };
  applyChromeMountPresentationTrace(
    stageTimings: {
      presentationMs: number | null;
      firstUsableDisplayFromValidatedMs: number | null;
      firstUsableDisplayRawMs: number | null;
      [key: string]: unknown;
    },
    traceEvents: readonly ChromeTraceEvent[],
    options?: { displayRefreshHz?: number | null },
  ): {
    presentationMs: number | null;
    firstUsableDisplayFromValidatedMs: number | null;
    firstUsableDisplayRawMs: number | null;
    hasPresentationEvidence: boolean;
  };
  parseFirefoxGeckoProfile(
    profileJson: unknown,
    markSpecs: ReadonlyArray<{
      key: string;
      startMark: string;
      commitMark: string;
      validatedMark?: string;
    }>,
    options?: { displayRefreshHz?: number | null; sequential?: boolean },
  ): {
    hasPresentationEvidence: boolean;
    frameIntervalMs: number;
    quantizationUncertaintyMs: number;
    compositorEventCount: number;
    results: Record<
      string,
      {
        presentationMs: number | null;
        commitToPresentMs: number | null;
        fromValidatedMs: number | null;
        commitMs: number | null;
        presentEndRootMs: number | null;
        matchedEventName: string | null;
        hasPresentationEvidence: boolean;
      }
    >;
  };
  applyFirefoxMountPresentationTrace(
    stageTimings: {
      presentationMs: number | null;
      firstUsableDisplayFromValidatedMs: number | null;
      firstUsableDisplayRawMs: number | null;
      chart1ValidateDetachMs?: number;
      [key: string]: unknown;
    },
    parsedSample: {
      presentationMs: number | null;
      commitToPresentMs: number | null;
      fromValidatedMs: number | null;
      hasPresentationEvidence: boolean;
    } | null,
  ): {
    presentationMs: number | null;
    firstUsableDisplayFromValidatedMs: number | null;
    firstUsableDisplayRawMs: number | null;
    hasPresentationEvidence: boolean;
  };
}

interface CalibrationModule {
  evaluateCalibrationSamples(input: {
    method: string;
    samplesByDelay: ReadonlyArray<{
      targetDelayMs: number;
      samples: ReadonlyArray<{
        measuredDelayMs: number;
        traceRef?: string | null;
      }>;
    }>;
    frameIntervalMs: number;
    hasCompositorEvidence: boolean;
  }): {
    pass: boolean;
    slope: number | null;
    maxUncertaintyMs: number | null;
    blockedReasons: readonly string[];
    results: readonly {
      method: string;
      targetDelayMs: number;
      measuredDelayMs: number;
      biasMs: number;
      uncertaintyMs: number;
      sampleCount: number;
      pass: boolean;
      traceRef: string | null;
      notes: readonly string[];
    }[];
  };
  runCalibrationProtocol(input: {
    session: {
      startTracing?: () => Promise<void>;
      stopTracing?: () => Promise<ChromeTraceEvent[]>;
      evaluate: <T>(fn: (...args: unknown[]) => T, arg?: unknown) => Promise<T>;
    };
    browserName: string;
    outDir: string;
    delaysMs?: number[];
    samplesPerDelay?: number;
    displayRefreshHz?: number | null;
    appUrl?: string;
    launchProfiledFirefoxSession?: (opts: { geckoProfilePath: string }) => Promise<{
      goto: (url: string) => Promise<void>;
      evaluate: <T>(fn: (...args: unknown[]) => T, arg?: unknown) => Promise<T>;
      closeAndReadGeckoProfile: () => Promise<unknown>;
      close?: () => Promise<void>;
    }>;
  }): Promise<{
    browserName: string;
    method: string;
    hasCompositorEvidence: boolean;
    compositorSamples: number;
    totalSamples: number;
    pass: boolean;
    slope: number | null;
    maxUncertaintyMs: number | null;
    blockedReasons: readonly string[];
    results: ReadonlyArray<{ traceRef: string | null }>;
  }>;
}

describe("Chrome CDP presentation trace parsing and calibration evaluation", () => {
  it("extracts real compositor presentation latency after commit mark and ignores earlier or dropped frames", async () => {
    const browsers = (await import(scriptUrl("browsers.mjs"))) as BrowsersTraceModule;

    // 60 Hz frame cadence = 16,667 us
    const traceEvents: ChromeTraceEvent[] = [
      // Earlier swap BEFORE commit mark (must be ignored)
      { name: "Display::DrawAndSwap", cat: "viz", ph: "X", ts: 990_000, dur: 500 },
      // Input mark at 1,000,000 us (1000 ms)
      { name: "synvista:cal-input", cat: "blink.user_timing", ph: "R", ts: 1_000_000 },
      // Commit mark 52.0 ms later -> 1,052,000 us
      { name: "synvista:cal-commit", cat: "blink.user_timing", ph: "R", ts: 1_052_000 },
      // Dropped PipelineReporter after commit (must NOT count as presentation)
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "X",
        ts: 1_053_000,
        dur: 3_000,
        args: { chrome_frame_reporter: { state: "STATE_DROPPED" } },
      },
      // Real presented SwapBuffers at 1,060,500 us (+60.5 ms from input, +8.5 ms after commit)
      { name: "SwapBuffers", cat: "gpu", ph: "X", ts: 1_060_000, dur: 500 },
      // Next SwapBuffers one 60Hz frame later for interval estimation
      { name: "SwapBuffers", cat: "gpu", ph: "X", ts: 1_076_667, dur: 500 },
    ];

    const parsed = browsers.parseChromePresentationTrace(
      traceEvents,
      "synvista:cal-input",
      "synvista:cal-commit",
      { displayRefreshHz: 60 },
    );

    assert.equal(parsed.hasPresentationEvidence, true);
    assert.equal(parsed.semanticCommitMs, 52);
    assert.equal(parsed.presentationMs, 60.5);
    assert.equal(parsed.commitToPresentMs, 8.5);
    assert.equal(parsed.presentationEventName, "SwapBuffers");
    assert.ok(Math.abs(parsed.frameIntervalMs - 16.667) < 0.2);
    assert.ok(Math.abs(parsed.quantizationUncertaintyMs - parsed.frameIntervalMs / 2) < 0.01);
    assert.equal(parsed.pairs.length, 1);
  });

  it("reports hasPresentationEvidence=false when only JS user timing / rAF events exist without compositor presentation", async () => {
    const browsers = (await import(scriptUrl("browsers.mjs"))) as BrowsersTraceModule;

    const jsOnlyTrace: ChromeTraceEvent[] = [
      { name: "synvista:action-start", cat: "blink.user_timing", ph: "R", ts: 2_000_000 },
      { name: "synvista:action-commit", cat: "blink.user_timing", ph: "R", ts: 2_004_000 },
      { name: "FireAnimationFrame", cat: "devtools.timeline", ph: "X", ts: 2_016_000, dur: 1_000 },
    ];

    const parsed = browsers.parseChromePresentationTrace(
      jsOnlyTrace,
      "synvista:action-start",
      "synvista:action-commit",
      { displayRefreshHz: 60 },
    );

    assert.equal(parsed.hasPresentationEvidence, false);
    assert.equal(parsed.semanticCommitMs, 4);
    assert.equal(parsed.presentationMs, null);
    assert.equal(parsed.presentationEventName, null);
  });

  it("correlates per-step unique action marks independently without leaking later-frame swaps to no-ops", async () => {
    const browsers = (await import(scriptUrl("browsers.mjs"))) as BrowsersTraceModule;

    const traceEvents: ChromeTraceEvent[] = [
      // Step 0: start 1000ms, commit 1002ms, swap ends 1012ms -> presentationMs = 12ms
      { name: "synvista:action-start-0", cat: "blink.user_timing", ph: "R", ts: 1_000_000 },
      { name: "synvista:action-commit-0", cat: "blink.user_timing", ph: "R", ts: 1_002_000 },
      { name: "SwapBuffers", cat: "gpu", ph: "X", ts: 1_011_500, dur: 500 },
      // Step 1 (no-op): start 1020ms, commit 1020.5ms, NO swap before step 2 commits!
      { name: "synvista:action-start-1", cat: "blink.user_timing", ph: "R", ts: 1_020_000 },
      { name: "synvista:action-commit-1", cat: "blink.user_timing", ph: "R", ts: 1_020_500 },
      // Step 2: start 1040ms, commit 1042ms, swap ends 1050ms -> presentationMs = 10ms
      { name: "synvista:action-start-2", cat: "blink.user_timing", ph: "R", ts: 1_040_000 },
      { name: "synvista:action-commit-2", cat: "blink.user_timing", ph: "R", ts: 1_042_000 },
      { name: "SwapBuffers", cat: "gpu", ph: "X", ts: 1_049_500, dur: 500 },
    ];

    const parsed = browsers.parseChromeStepPresentationTrace(traceEvents, [0, 1, 2], {
      displayRefreshHz: 60,
    });
    assert.equal(parsed.hasPresentationEvidence, true);
    assert.equal(parsed.steps.length, 3);
    assert.equal(parsed.steps[0]?.presentationMs, 12);
    assert.equal(parsed.steps[0]?.semanticCommitMs, 2);
    // Step 1 had no compositor presentation before step 2 committed -> null, NOT 30ms!
    assert.equal(parsed.steps[1]?.presentationMs, null);
    assert.equal(parsed.steps[1]?.semanticCommitMs, 0.5);
    assert.equal(parsed.steps[2]?.presentationMs, 10);
    assert.equal(parsed.steps[2]?.semanticCommitMs, 2);
  });

  it("derives presentationMs, firstUsableDisplayRawMs, and firstUsableDisplayFromValidatedMs from one consistent CDP timestamp", async () => {
    const browsers = (await import(scriptUrl("browsers.mjs"))) as BrowsersTraceModule;

    // Even if JS rAF reported smaller times (e.g. raw=105, fromVal=80), CDP presentTs=1115ms must update ALL THREE consistently
    const traceEvents: ChromeTraceEvent[] = [
      { name: "synvista:mount-start", cat: "blink.user_timing", ph: "R", ts: 1_000_000 },
      { name: "synvista:validated-snapshot", cat: "blink.user_timing", ph: "R", ts: 1_025_000 },
      // Second validated-snapshot (when sharedPreparedDataset=false) must NOT shrink fromValidated below first chart's snapshot
      { name: "synvista:validated-snapshot", cat: "blink.user_timing", ph: "R", ts: 1_060_000 },
      { name: "synvista:mount-commit", cat: "blink.user_timing", ph: "R", ts: 1_100_000 },
      { name: "SwapBuffers", cat: "gpu", ph: "X", ts: 1_114_500, dur: 500 },
    ];

    const updated = browsers.applyChromeMountPresentationTrace(
      {
        presentationMs: 5,
        firstUsableDisplayFromValidatedMs: 80,
        firstUsableDisplayRawMs: 105,
      },
      traceEvents,
      { displayRefreshHz: 60 },
    );

    assert.equal(updated.hasPresentationEvidence, true);
    assert.equal(updated.presentationMs, 15);
    assert.equal(updated.firstUsableDisplayRawMs, 115);
    assert.equal(updated.firstUsableDisplayFromValidatedMs, 90);
    assert.ok(
      updated.firstUsableDisplayRawMs! >= updated.firstUsableDisplayFromValidatedMs! &&
        updated.firstUsableDisplayFromValidatedMs! >= updated.presentationMs!,
    );
  });

  it("evaluates calibration slope, bias, uncertainty, and fails when compositor evidence is absent or slope/uncertainty violates tolerance", async () => {
    const cal = (await import(scriptUrl("calibration.mjs"))) as CalibrationModule;

    // Passing calibration: 0ms -> ~9ms, 50ms -> ~59ms, 100ms -> ~109ms (constant ~9ms pipeline latency, slope ~1.0, low spread)
    const passing = cal.evaluateCalibrationSamples({
      method: "chrome-cdp-trace",
      frameIntervalMs: 16.667,
      hasCompositorEvidence: true,
      samplesByDelay: [
        {
          targetDelayMs: 0,
          samples: [
            { measuredDelayMs: 8.5, traceRef: "cal/0-0.json" },
            { measuredDelayMs: 9.0, traceRef: "cal/0-1.json" },
            { measuredDelayMs: 9.5, traceRef: "cal/0-2.json" },
            { measuredDelayMs: 9.2, traceRef: "cal/0-3.json" },
            { measuredDelayMs: 8.8, traceRef: "cal/0-4.json" },
          ],
        },
        {
          targetDelayMs: 50,
          samples: [
            { measuredDelayMs: 58.6, traceRef: "cal/50-0.json" },
            { measuredDelayMs: 59.1, traceRef: "cal/50-1.json" },
            { measuredDelayMs: 59.4, traceRef: "cal/50-2.json" },
            { measuredDelayMs: 58.9, traceRef: "cal/50-3.json" },
            { measuredDelayMs: 59.0, traceRef: "cal/50-4.json" },
          ],
        },
        {
          targetDelayMs: 100,
          samples: [
            { measuredDelayMs: 108.7, traceRef: "cal/100-0.json" },
            { measuredDelayMs: 109.2, traceRef: "cal/100-1.json" },
            { measuredDelayMs: 109.5, traceRef: "cal/100-2.json" },
            { measuredDelayMs: 108.9, traceRef: "cal/100-3.json" },
            { measuredDelayMs: 109.1, traceRef: "cal/100-4.json" },
          ],
        },
      ],
    });

    assert.equal(passing.pass, true);
    assert.ok(passing.slope !== null && Math.abs(passing.slope - 1) < 0.05);
    assert.ok(passing.maxUncertaintyMs !== null && passing.maxUncertaintyMs <= 20);
    assert.equal(passing.results.length, 3);
    assert.equal(passing.blockedReasons.length, 0);

    // Failing calibration: missing compositor presentation evidence
    const noCompositor = cal.evaluateCalibrationSamples({
      method: "raf-proxy-only",
      frameIntervalMs: 16.667,
      hasCompositorEvidence: false,
      samplesByDelay: [
        { targetDelayMs: 0, samples: [{ measuredDelayMs: 8 }, { measuredDelayMs: 9 }] },
        { targetDelayMs: 50, samples: [{ measuredDelayMs: 58 }, { measuredDelayMs: 59 }] },
        { targetDelayMs: 100, samples: [{ measuredDelayMs: 108 }, { measuredDelayMs: 109 }] },
      ],
    });
    assert.equal(noCompositor.pass, false);
    assert.ok(noCompositor.blockedReasons.includes("no-compositor-presentation-evidence"));
    assert.ok(noCompositor.results.every((r) => r.pass === false));

    // Failing calibration: broken slope (does not track deliberate delay)
    const badSlope = cal.evaluateCalibrationSamples({
      method: "chrome-cdp-trace",
      frameIntervalMs: 16.667,
      hasCompositorEvidence: true,
      samplesByDelay: [
        { targetDelayMs: 0, samples: [{ measuredDelayMs: 10 }, { measuredDelayMs: 10 }] },
        { targetDelayMs: 50, samples: [{ measuredDelayMs: 12 }, { measuredDelayMs: 12 }] },
        { targetDelayMs: 100, samples: [{ measuredDelayMs: 15 }, { measuredDelayMs: 15 }] },
      ],
    });
    assert.equal(badSlope.pass, false);
  });

  it("pairs Chrome 156 PipelineReporter ph='b'/'e' with frame_reporter.state, ignores NO_UPDATE_DESIRED/DROPPED/in-flight/unpaired frames, and matches completed presentation end", async () => {
    const browsers = (await import(scriptUrl("browsers.mjs"))) as BrowsersTraceModule;

    // Realistic Chrome 156 trace modelled directly on captured evidence
    const rendererPid = 1887786;
    const browserUiPid = 1887670;
    const gpuPid = 1887710;
    const traceEvents: ChromeTraceEvent[] = [
      // Earlier in-flight frame that started and submitted BEFORE commitEv.ts, ending AFTER commitEv.ts (must NOT match!)
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "b",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_515_000,
        args: { frame_reporter: { state: "STATE_PRESENTED_ALL" } },
      },
      {
        name: "SubmitCompositorFrameToPresentationCompositorFrame",
        cat: "cc,benchmark",
        ph: "b",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_519_000,
      },
      // Input + commit marks in renderer process
      {
        name: "synvista:cal-input",
        cat: "blink.user_timing",
        ph: "I",
        pid: rendererPid,
        ts: 64_425_520_588,
      },
      {
        name: "synvista:cal-commit",
        cat: "blink.user_timing",
        ph: "I",
        pid: rendererPid,
        ts: 64_425_520_664,
      },
      // Earlier in-flight frame finishes AFTER commitEv.ts -> MUST BE IGNORED
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "e",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_521_200,
      },
      // Browser UI process PipelineReporter -> MUST BE IGNORED (different pid)
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "b",
        pid: browserUiPid,
        id2: { local: "0x3" },
        ts: 64_425_521_500,
        args: { frame_reporter: { state: "STATE_PRESENTED_ALL" } },
      },
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "e",
        pid: browserUiPid,
        id2: { local: "0x3" },
        ts: 64_425_522_000,
      },
      // STATE_NO_UPDATE_DESIRED after commit -> MUST BE IGNORED
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "b",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_522_100,
        args: { frame_reporter: { state: "STATE_NO_UPDATE_DESIRED" } },
      },
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "e",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_522_400,
      },
      // STATE_DROPPED after commit -> MUST BE IGNORED
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "b",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_522_500,
        args: { frame_reporter: { state: "STATE_DROPPED" } },
      },
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "e",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_522_700,
      },
      // Real presented renderer frame: ph="b" at 64425522876, submit at 64425524363, SwapBuffers at 64425525371, ph="e" at 64425525400
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "b",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_522_876,
        args: { frame_reporter: { state: "STATE_PRESENTED_ALL" } },
      },
      {
        name: "SubmitCompositorFrameToPresentationCompositorFrame",
        cat: "cc,benchmark",
        ph: "b",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_524_363,
      },
      {
        name: "SoftwareRenderer::SwapBuffers",
        cat: "viz",
        ph: "X",
        pid: gpuPid,
        ts: 64_425_525_371,
        dur: 2,
      },
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "e",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 64_425_525_400,
      },
    ];

    const parsed = browsers.parseChromePresentationTrace(
      traceEvents,
      "synvista:cal-input",
      "synvista:cal-commit",
      { displayRefreshHz: 60 },
    );
    assert.equal(parsed.hasPresentationEvidence, true);
    assert.equal(parsed.pairs[0]?.presentTsUs, 64_425_525_400);
    assert.ok(
      parsed.presentationMs !== null && Math.abs(parsed.presentationMs - 4.812) < 0.002,
      `Expected presentationMs ~4.812ms (ph='e'), got ${parsed.presentationMs}`,
    );

    // Unpaired ph="b" alone must NEVER count as presentation evidence!
    const unpairedOnly: ChromeTraceEvent[] = [
      {
        name: "synvista:cal-input",
        cat: "blink.user_timing",
        ph: "I",
        pid: rendererPid,
        ts: 10_000,
      },
      {
        name: "synvista:cal-commit",
        cat: "blink.user_timing",
        ph: "I",
        pid: rendererPid,
        ts: 11_000,
      },
      {
        name: "PipelineReporter",
        cat: "cc,benchmark",
        ph: "b",
        pid: rendererPid,
        id2: { local: "0x1" },
        ts: 12_000,
        args: { frame_reporter: { state: "STATE_PRESENTED_ALL" } },
      },
    ];
    const parsedUnpaired = browsers.parseChromePresentationTrace(
      unpairedOnly,
      "synvista:cal-input",
      "synvista:cal-commit",
    );
    assert.equal(parsedUnpaired.hasPresentationEvidence, false);
    assert.equal(parsedUnpaired.presentationMs, null);

    // Step trace must also reject in-flight ph="X" SwapBuffers started before commitEv.ts
    const stepTrace: ChromeTraceEvent[] = [
      {
        name: "synvista:action-start-0",
        cat: "blink.user_timing",
        ph: "I",
        pid: rendererPid,
        ts: 100_000,
      },
      // SwapBuffers started BEFORE commitEv.ts (101_000) and ends AFTER commitEv.ts -> MUST NOT match
      {
        name: "SoftwareRenderer::SwapBuffers",
        cat: "viz",
        ph: "X",
        pid: gpuPid,
        ts: 100_500,
        dur: 1_500,
      },
      {
        name: "synvista:action-commit-0",
        cat: "blink.user_timing",
        ph: "I",
        pid: rendererPid,
        ts: 101_000,
      },
      // Real SwapBuffers started AFTER commitEv.ts
      {
        name: "SoftwareRenderer::SwapBuffers",
        cat: "viz",
        ph: "X",
        pid: gpuPid,
        ts: 108_000,
        dur: 200,
      },
    ];
    const parsedStep = browsers.parseChromeStepPresentationTrace(stepTrace, [0]);
    assert.equal(parsedStep.hasPresentationEvidence, true);
    assert.equal(parsedStep.steps[0]?.presentTsUs, 108_200);
    assert.equal(parsedStep.steps[0]?.presentationMs, 8.2);
  });

  it("calibration sets maxUncertaintyMs=null on empty delay group and requires ALL samples to have compositor evidence", async () => {
    const cal = (await import(scriptUrl("calibration.mjs"))) as CalibrationModule;

    // Empty delay group must force maxUncertaintyMs non-finite (null) and fail
    const withEmptyGroup = cal.evaluateCalibrationSamples({
      method: "chrome-cdp-compositor-trace",
      frameIntervalMs: 16.667,
      hasCompositorEvidence: true,
      samplesByDelay: [
        { targetDelayMs: 0, samples: [{ measuredDelayMs: 8 }, { measuredDelayMs: 9 }] },
        { targetDelayMs: 50, samples: [] },
        { targetDelayMs: 100, samples: [{ measuredDelayMs: 108 }, { measuredDelayMs: 109 }] },
      ],
    });
    assert.equal(withEmptyGroup.pass, false);
    assert.equal(withEmptyGroup.maxUncertaintyMs, null);
    assert.ok(
      withEmptyGroup.blockedReasons.some((r) => r.includes("missing-samples-for-delay-50ms")),
    );
    assert.ok(
      withEmptyGroup.blockedReasons.some((r) => r.includes("calibration-uncertainty-exceeds")),
    );

    // Mixed compositor + proxy fallback in runCalibrationProtocol must keep hasCompositorEvidence=false
    const tmpOut = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-cal-mixed-"));
    try {
      let callCount = 0;
      const fakeSession = {
        async startTracing() {},
        async stopTracing(): Promise<ChromeTraceEvent[]> {
          callCount++;
          // Only sample 1 has a SwapBuffers event; samples 2..3 lack compositor presentation
          if (callCount === 1) {
            return [
              { name: "synvista:cal-input", cat: "blink.user_timing", ph: "I", ts: 1_000_000 },
              { name: "synvista:cal-commit", cat: "blink.user_timing", ph: "I", ts: 1_001_000 },
              { name: "SwapBuffers", cat: "gpu", ph: "X", ts: 1_008_000, dur: 200 },
            ];
          }
          return [
            { name: "synvista:cal-input", cat: "blink.user_timing", ph: "I", ts: 1_000_000 },
            { name: "synvista:cal-commit", cat: "blink.user_timing", ph: "I", ts: 1_001_000 },
          ];
        },
        async evaluate<T>(): Promise<T> {
          return { inputMarkMs: 10, commitMarkMs: 11, rafAfterMs: 18 } as unknown as T;
        },
      };
      const result = await cal.runCalibrationProtocol({
        session: fakeSession,
        browserName: "chrome",
        outDir: tmpOut,
        delaysMs: [0, 50, 100],
        samplesPerDelay: 1,
        displayRefreshHz: 60,
      });
      assert.equal(result.hasCompositorEvidence, false);
      assert.equal(result.pass, false);
      assert.equal(result.method, "chrome-cdp-proxy-missing-compositor");
    } finally {
      await fs.rm(tmpOut, { recursive: true, force: true });
    }
  });
});

interface BenchmarkServerHandle {
  url: string;
  port: number;
  assetInventory: Record<string, { sha256: string; bytes: number }>;
  close(): Promise<void>;
}

interface BrowsersServerModule {
  startBenchmarkServer(options: {
    distAppDir: string;
    fullRefDir?: string | null;
    compactDatasetsPath?: string | null;
  }): Promise<BenchmarkServerHandle>;
  buildChromeLaunchArgs(options: { headless: boolean; env?: Record<string, string | undefined> }): {
    ignoreDefaultArgs: readonly string[];
    args: readonly string[];
  };
}

describe("loopback benchmark server and browser launch flag hygiene", () => {
  it("serves static assets with Cache-Control: no-store, exact SHA-256 inventory, and /api/full-reference/:variant", async () => {
    const browsers = (await import(scriptUrl("browsers.mjs"))) as BrowsersServerModule;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-bench-srv-"));
    try {
      const distDir = path.join(tmpDir, "dist-app");
      const fullRefDir = path.join(tmpDir, "full-ref");
      await fs.mkdir(path.join(distDir, "assets"), { recursive: true });
      await fs.mkdir(fullRefDir, { recursive: true });

      const indexHtml = "<!doctype html><html><body>bench</body></html>";
      const appJs = "console.log('synvista-bench');";
      await fs.writeFile(path.join(distDir, "index.html"), indexHtml, "utf8");
      await fs.writeFile(path.join(distDir, "assets", "app.js"), appJs, "utf8");

      const fullDatasets = {
        "ath-aly": {
          referenceFiltered: { datasetId: "ath-aly", variant: "filtered", blocks: [1, 2] },
          unfiltered: { datasetId: "ath-aly", variant: "unfiltered", blocks: [1, 2, 3] },
        },
      };
      await fs.writeFile(
        path.join(fullRefDir, "datasets.json"),
        JSON.stringify(fullDatasets),
        "utf8",
      );

      const compactDatasetsPath = path.resolve(
        PKG_ROOT,
        "../../fixtures/canonical/compact/datasets.json",
      );
      const server = await browsers.startBenchmarkServer({
        distAppDir: distDir,
        fullRefDir,
        compactDatasetsPath,
      });
      try {
        assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
        const expectedHtmlSha = crypto.createHash("sha256").update(indexHtml).digest("hex");
        const expectedJsSha = crypto.createHash("sha256").update(appJs).digest("hex");
        assert.equal(server.assetInventory["/index.html"]?.sha256, expectedHtmlSha);
        assert.equal(server.assetInventory["/assets/app.js"]?.sha256, expectedJsSha);

        const rootRes = await fetch(server.url);
        assert.equal(rootRes.status, 200);
        assert.equal(rootRes.headers.get("cache-control"), "no-store");
        assert.equal(await rootRes.text(), indexHtml);

        const jsRes = await fetch(`${server.url}assets/app.js`);
        assert.equal(jsRes.status, 200);
        assert.equal(jsRes.headers.get("cache-control"), "no-store");
        assert.equal(await jsRes.text(), appJs);

        const missRes = await fetch(`${server.url}does-not-exist.js`);
        assert.equal(missRes.status, 404);

        const fullFilteredRes = await fetch(`${server.url}api/full-reference/referenceFiltered`);
        assert.equal(fullFilteredRes.status, 200);
        assert.equal(fullFilteredRes.headers.get("cache-control"), "no-store");
        const fullFiltered = (await fullFilteredRes.json()) as { variant: string };
        assert.equal(fullFiltered.variant, "filtered");

        const fullUnfilteredRes = await fetch(`${server.url}api/full-reference/unfiltered`);
        assert.equal(fullUnfilteredRes.status, 200);
        const fullUnfiltered = (await fullUnfilteredRes.json()) as { variant: string };
        assert.equal(fullUnfiltered.variant, "unfiltered");

        const badVariantRes = await fetch(`${server.url}api/full-reference/..%2Fsecret`);
        assert.equal(badVariantRes.status, 404);

        // Compact S2 reference fixtures endpoint
        const compactRevRes = await fetch(
          `${server.url}api/compact-reference/eligible-reverse-unequal/referenceFiltered`,
        );
        assert.equal(compactRevRes.status, 200);
        assert.equal(compactRevRes.headers.get("cache-control"), "no-store");
        const compactRev = (await compactRevRes.json()) as {
          datasetId: string;
          blocks: unknown[];
          observations: unknown[];
        };
        assert.equal(compactRev.datasetId, "eligible-reverse-unequal");
        assert.equal(compactRev.blocks.length, 1);
        assert.equal(compactRev.observations.length, 2);

        const compactScoresRes = await fetch(
          `${server.url}api/compact-reference/scores-overlap/unfiltered`,
        );
        assert.equal(compactScoresRes.status, 200);
        const compactScores = (await compactScoresRes.json()) as {
          datasetId: string;
          blocks: unknown[];
          observations: unknown[];
        };
        assert.equal(compactScores.datasetId, "scores-overlap");
        assert.equal(compactScores.blocks.length, 1);
        assert.equal(compactScores.observations.length, 11);

        const compactBlockOnlyRes = await fetch(
          `${server.url}api/compact-reference/block-only/unfiltered`,
        );
        assert.equal(compactBlockOnlyRes.status, 200);
        const compactBlockOnly = (await compactBlockOnlyRes.json()) as {
          datasetId: string;
          blocks: unknown[];
          observations: unknown[];
        };
        assert.equal(compactBlockOnly.datasetId, "block-only");
        assert.equal(compactBlockOnly.blocks.length, 2);
        assert.equal(compactBlockOnly.observations.length, 0);

        const badCompactRes = await fetch(
          `${server.url}api/compact-reference/__proto__/unfiltered`,
        );
        assert.equal(badCompactRes.status, 404);
      } finally {
        await server.close();
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("never passes experimental GPU-enabling flags and strips Playwright SwiftShader overrides in headed mode", async () => {
    const browsers = (await import(scriptUrl("browsers.mjs"))) as BrowsersServerModule;
    const headed = browsers.buildChromeLaunchArgs({ headless: false });
    const headless = browsers.buildChromeLaunchArgs({ headless: true });

    const forbiddenFlags = [
      "--enable-unsafe-webgpu",
      "--ignore-gpu-blocklist",
      "--enable-features=Vulkan",
      "--enable-gpu-rasterization",
      "--use-gl=",
      "--use-angle=",
    ];
    for (const cfg of [headed, headless]) {
      for (const flag of cfg.args) {
        for (const forbidden of forbiddenFlags) {
          assert.ok(!flag.startsWith(forbidden), `Forbidden experimental GPU flag passed: ${flag}`);
        }
      }
    }
    assert.ok(headed.ignoreDefaultArgs.includes("--use-angle=swiftshader-webgl"));
    assert.ok(headed.ignoreDefaultArgs.includes("--enable-unsafe-swiftshader"));
    assert.ok(headed.ignoreDefaultArgs.includes("--disable-gpu"));

    // Pure Wayland (WAYLAND_DISPLAY set, DISPLAY unset) adds --ozone-platform=wayland in headed mode only
    const waylandHeaded = browsers.buildChromeLaunchArgs({
      headless: false,
      env: { WAYLAND_DISPLAY: "wayland-0" },
    });
    assert.ok(waylandHeaded.args.includes("--ozone-platform=wayland"));
    const waylandHeadless = browsers.buildChromeLaunchArgs({
      headless: true,
      env: { WAYLAND_DISPLAY: "wayland-0" },
    });
    assert.ok(!waylandHeadless.args.includes("--ozone-platform=wayland"));
    const x11Headed = browsers.buildChromeLaunchArgs({
      headless: false,
      env: { DISPLAY: ":0", WAYLAND_DISPLAY: "wayland-0" },
    });
    assert.ok(!x11Headed.args.includes("--ozone-platform=wayland"));
  });
});

describe("Firefox Gecko Profiler v36 compositor presentation parsing", () => {
  it("aligns content-process UserTiming marks to ROOT clock, matches ContentPaint Payload Presented and paired Composite #1, computes Vsync interval, rejects pre-commit frames, and handles missing compositor markers", async () => {
    const browsers = (await import(scriptUrl("browsers.mjs"))) as BrowsersTraceModule;

    const schema = { name: 0, startTime: 1, endTime: 2, phase: 3, category: 4, data: 5 };
    const geckoProfile = {
      meta: { startTime: 10_000 },
      threads: [
        {
          name: "Compositor",
          stringTable: ["VsyncTimestamp", "ContentPaint Payload Presented", "CONTENT_FRAME_TIME"],
          markers: {
            schema,
            data: [
              // 60Hz Vsync timestamps (16.667ms cadence)
              [0, 1000.0, null, 0, 0, null],
              [0, 1016.667, null, 0, 0, null],
              [0, 1033.334, null, 0, 0, null],
              [0, 1050.001, null, 0, 0, null],
              // Pre-commit frame ending BEFORE mount-commit (1060ms) -> MUST BE IGNORED
              [1, 1005.0, 1020.0, 1, 0, null],
              // Pre-start frame starting BEFORE cal0 start (1200ms) -> MUST BE IGNORED for cal0
              [1, 1180.0, 1205.0, 1, 0, null],
              // Valid ContentPaint Payload Presented for mount-0: start 1040 >= 1000-1, end 1072 >= 1060
              [1, 1040.0, 1072.0, 1, 0, null],
              // Valid ContentPaint Payload Presented for cal-0: start 1200.5 >= 1200-1, end 1209.5 >= 1201
              [1, 1200.5, 1209.5, 1, 0, null],
            ],
          },
        },
        {
          name: "Renderer",
          stringTable: ["Composite #1"],
          markers: {
            schema,
            data: [
              // Paired phase=2/phase=3 Composite #1 for WebGL render (cal-webgl: start=1500, commit=1550)
              [0, 1552.0, null, 2, 0, null],
              [0, 1559.5, null, 3, 0, null],
              // Unpaired phase=2 begin at end -> must NOT match
              [0, 1800.0, null, 2, 0, null],
            ],
          },
        },
      ],
      processes: [
        {
          // Content process started 250ms AFTER root process -> procOffsetMs = +250
          meta: { startTime: 10_250 },
          threads: [
            {
              name: "GeckoMain",
              stringTable: ["UserTiming"],
              markers: {
                schema,
                data: [
                  // mount-0: start = 750+250 = 1000, validated = 770+250 = 1020, commit = 810+250 = 1060
                  [0, 750.0, null, 0, 0, { type: "UserTiming", name: "synvista:mount-start-0" }],
                  [
                    0,
                    770.0,
                    null,
                    0,
                    0,
                    { type: "UserTiming", name: "synvista:validated-snapshot" },
                  ],
                  [0, 810.0, null, 0, 0, { type: "UserTiming", name: "synvista:mount-commit-0" }],
                  // cal-0: start = 950+250 = 1200, commit = 951+250 = 1201
                  [0, 950.0, null, 0, 0, { type: "UserTiming", name: "synvista:cal-input-0-0" }],
                  [0, 951.0, null, 0, 0, { type: "UserTiming", name: "synvista:cal-commit-0-0" }],
                  // cal-webgl: start = 1250+250 = 1500, commit = 1300+250 = 1550
                  [0, 1250.0, null, 0, 0, { type: "UserTiming", name: "synvista:cal-input-50-0" }],
                  [0, 1300.0, null, 0, 0, { type: "UserTiming", name: "synvista:cal-commit-50-0" }],
                  // unpaired step: start = 1540+250 = 1790, commit = 1545+250 = 1795 (only unpaired phase=2 after)
                  [0, 1540.0, null, 0, 0, { type: "UserTiming", name: "synvista:action-start-9" }],
                  [0, 1545.0, null, 0, 0, { type: "UserTiming", name: "synvista:action-commit-9" }],
                ],
              },
            },
          ],
        },
      ],
    };

    const parsed = browsers.parseFirefoxGeckoProfile(geckoProfile, [
      {
        key: "mount-0",
        startMark: "synvista:mount-start-0",
        commitMark: "synvista:mount-commit-0",
        validatedMark: "synvista:validated-snapshot",
      },
      {
        key: "cal-0",
        startMark: "synvista:cal-input-0-0",
        commitMark: "synvista:cal-commit-0-0",
      },
      {
        key: "cal-webgl",
        startMark: "synvista:cal-input-50-0",
        commitMark: "synvista:cal-commit-50-0",
      },
      {
        key: "unpaired",
        startMark: "synvista:action-start-9",
        commitMark: "synvista:action-commit-9",
      },
    ]);

    assert.equal(parsed.hasPresentationEvidence, true);
    assert.ok(Math.abs(parsed.frameIntervalMs - 16.667) < 0.05);
    assert.equal(parsed.compositorEventCount, 5);

    const m0 = parsed.results["mount-0"]!;
    assert.equal(m0.hasPresentationEvidence, true);
    assert.equal(m0.matchedEventName, "ContentPaint Payload Presented");
    assert.equal(m0.presentEndRootMs, 1072);
    assert.equal(m0.commitMs, 60);
    assert.equal(m0.commitToPresentMs, 12);
    assert.equal(m0.presentationMs, 72);
    assert.equal(m0.fromValidatedMs, 52);

    const appliedMount = browsers.applyFirefoxMountPresentationTrace(
      {
        presentationMs: 1,
        firstUsableDisplayFromValidatedMs: 1,
        firstUsableDisplayRawMs: 1,
        chart1ValidateDetachMs: 2,
      },
      m0,
    );
    assert.equal(appliedMount.hasPresentationEvidence, true);
    assert.equal(appliedMount.presentationMs, 12);
    assert.equal(appliedMount.firstUsableDisplayRawMs, 72);
    assert.equal(appliedMount.firstUsableDisplayFromValidatedMs, 50);

    const c0 = parsed.results["cal-0"]!;
    assert.equal(c0.hasPresentationEvidence, true);
    assert.equal(c0.presentEndRootMs, 1209.5);
    assert.equal(c0.presentationMs, 9.5);

    const cw = parsed.results["cal-webgl"]!;
    assert.equal(cw.hasPresentationEvidence, true);
    assert.equal(cw.matchedEventName, "Composite #1");
    assert.equal(cw.presentEndRootMs, 1559.5);
    assert.equal(cw.presentationMs, 59.5);

    const unp = parsed.results["unpaired"]!;
    assert.equal(unp.hasPresentationEvidence, false);
    assert.equal(unp.presentationMs, null);

    // Profile with ZERO compositor/renderer markers (headless Firefox) -> hasPresentationEvidence=false
    const noCompProfile = {
      meta: { startTime: 10_000 },
      threads: [{ name: "Compositor", stringTable: [], markers: { schema, data: [] } }],
      processes: geckoProfile.processes,
    };
    const parsedEmpty = browsers.parseFirefoxGeckoProfile(noCompProfile, [
      { key: "cal-0", startMark: "synvista:cal-input-0-0", commitMark: "synvista:cal-commit-0-0" },
    ]);
    assert.equal(parsedEmpty.hasPresentationEvidence, false);
    assert.equal(parsedEmpty.compositorEventCount, 0);
    assert.equal(parsedEmpty.results["cal-0"]?.hasPresentationEvidence, false);
    assert.equal(parsedEmpty.results["cal-0"]?.presentationMs, null);
  });

  it("passes Firefox calibration with real Gecko Profiler compositor markers and fails honestly when markers are missing", async () => {
    const cal = (await import(scriptUrl("calibration.mjs"))) as CalibrationModule;
    const tmpOut = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-ff-cal-"));
    try {
      const schema = { name: 0, startTime: 1, endTime: 2, phase: 3, category: 4, data: 5 };
      const buildMockFirefoxCalibration = (includeCompositorMarkers: boolean) => {
        const recordedSuffixes: string[] = [];
        const userTimingRows: unknown[][] = [];
        const compRows: unknown[][] = [
          [0, 100.0, null, 0, 0, null],
          [0, 116.667, null, 0, 0, null],
          [0, 133.334, null, 0, 0, null],
        ];
        let clockMs = 1000;
        let launchCount = 0;

        const launchProfiledFirefoxSession = async ({
          geckoProfilePath,
        }: {
          geckoProfilePath: string;
        }) => {
          assert.ok(typeof geckoProfilePath === "string" && geckoProfilePath.length > 0);
          launchCount++;
          return {
            async goto() {},
            async evaluate<T>(_fn: unknown, arg?: unknown): Promise<T> {
              const { delayMs, suffix } = (arg ?? {}) as { delayMs: number; suffix: string };
              recordedSuffixes.push(suffix);
              const startMs = clockMs;
              const commitMs = startMs + delayMs + 0.5;
              const presentEndMs = commitMs + 8.5;
              clockMs = presentEndMs + 50;
              // Content process starts at rootStart + 100 -> subtract 100 for local clock
              userTimingRows.push([
                0,
                startMs - 100,
                null,
                0,
                0,
                { type: "UserTiming", name: `synvista:cal-input-${suffix}` },
              ]);
              userTimingRows.push([
                0,
                commitMs - 100,
                null,
                0,
                0,
                { type: "UserTiming", name: `synvista:cal-commit-${suffix}` },
              ]);
              if (includeCompositorMarkers) {
                compRows.push([1, commitMs, presentEndMs, 1, 0, null]);
              }
              return {
                inputMarkMs: startMs,
                commitMarkMs: commitMs,
                rafAfterMs: commitMs + 16,
              } as unknown as T;
            },
            async closeAndReadGeckoProfile() {
              return {
                meta: { startTime: 50_000 },
                threads: [
                  {
                    name: "Compositor",
                    stringTable: ["VsyncTimestamp", "ContentPaint Payload Presented"],
                    markers: { schema, data: compRows },
                  },
                ],
                processes: [
                  {
                    meta: { startTime: 50_100 },
                    threads: [
                      {
                        name: "GeckoMain",
                        stringTable: ["UserTiming"],
                        markers: { schema, data: userTimingRows },
                      },
                    ],
                  },
                ],
              };
            },
          };
        };

        return {
          launchProfiledFirefoxSession,
          getLaunchCount: () => launchCount,
          getRecordedSuffixes: () => recordedSuffixes,
        };
      };

      const passDir = path.join(tmpOut, "pass");
      const mockPass = buildMockFirefoxCalibration(true);
      const passRes = await cal.runCalibrationProtocol({
        session: {
          async evaluate<T>(): Promise<T> {
            throw new Error("Should use profiled Firefox session, not unprofiled session");
          },
        },
        browserName: "firefox",
        outDir: passDir,
        delaysMs: [0, 50, 100],
        samplesPerDelay: 3,
        displayRefreshHz: 60,
        appUrl: "http://127.0.0.1:4173/",
        launchProfiledFirefoxSession: mockPass.launchProfiledFirefoxSession,
      });

      assert.equal(
        mockPass.getLaunchCount(),
        1,
        "All calibration flashes must run in ONE profiled Firefox session",
      );
      assert.equal(mockPass.getRecordedSuffixes().filter((s) => s !== "warmup").length, 9);
      assert.equal(passRes.pass, true);
      assert.equal(passRes.hasCompositorEvidence, true);
      assert.equal(passRes.method, "firefox-gecko-profiler-compositor");
      assert.equal(passRes.compositorSamples, 9);
      assert.equal(passRes.totalSamples, 9);
      assert.ok(passRes.slope !== null && Math.abs(passRes.slope - 1) < 0.05);
      assert.ok(passRes.maxUncertaintyMs !== null && passRes.maxUncertaintyMs <= 20);
      // Trace files written for each sample
      const traceFiles = await fs.readdir(path.join(passDir, "calibration"));
      assert.equal(traceFiles.length, 9);

      // Missing compositor markers -> must FAIL honestly with firefox-raf-proxy-no-compositor-trace
      const failDir = path.join(tmpOut, "fail");
      const mockFail = buildMockFirefoxCalibration(false);
      const failRes = await cal.runCalibrationProtocol({
        session: {
          async evaluate<T>(): Promise<T> {
            throw new Error("Should use profiled Firefox session");
          },
        },
        browserName: "firefox",
        outDir: failDir,
        delaysMs: [0, 50, 100],
        samplesPerDelay: 3,
        displayRefreshHz: 60,
        appUrl: "http://127.0.0.1:4173/",
        launchProfiledFirefoxSession: mockFail.launchProfiledFirefoxSession,
      });
      assert.equal(failRes.pass, false);
      assert.equal(failRes.hasCompositorEvidence, false);
      assert.equal(failRes.method, "firefox-raf-proxy-no-compositor-trace");
      assert.ok(failRes.blockedReasons.includes("no-compositor-presentation-evidence"));
    } finally {
      await fs.rm(tmpOut, { recursive: true, force: true });
    }
  });
});

interface EnvManifestModule {
  isSoftwareRenderer(renderer: string | null | undefined): boolean;
  parseGdctlShow(stdout: string | null | undefined): {
    resolution: string;
    refreshHz: number | null;
    virtualMonitor: boolean;
    monitorId: string | null;
    vendor: string | null;
    product: string | null;
  };
  evaluateHardwareAcceleration(input: {
    displayEnv: { display: string; waylandDisplay: string };
    browserChannel: string;
    activeBackendByCandidate: Record<
      string,
      {
        supported: boolean;
        hardwareAccelerated: boolean | null;
        webglRenderer: string | null;
      }
    >;
  }): {
    hardwareAccelerationVerified: boolean;
    blockedReasons: readonly string[];
  };
  buildEnvironmentManifest(input: {
    repoRoot: string;
    benchmarkDir: string;
    dpr: number;
    browserInfo: {
      browserName: string;
      browserVersion: string;
      browserChannel: string;
      browserBinaryPath: string;
      launchArgs: readonly string[];
    };
    activeBackendByCandidate: Record<
      string,
      {
        candidateId: string;
        requestedBackend: string;
        activeBackend: string | null;
        hardwareAccelerated: boolean | null;
        webglRenderer: string | null;
        webglVendor: string | null;
        webgpuAdapterInfo: Record<string, unknown> | null;
        supported: boolean;
        unsupportedReason: string | null;
      }
    >;
    displayEnvOverride?: { display: string; waylandDisplay: string };
  }): Promise<{
    manifestVersion: string;
    gitCommit: string;
    lockfileSha256: string;
    workloadCatalogSha256: string;
    scenarioCatalogIds?: readonly string[];
    referenceInputHashes?: {
      compactDatasetsSha256?: string;
      fullReferenceManifestSha256?: string;
    };
    corePrepareSha256: string;
    hardwareAccelerationVerified: boolean;
    blockedReasons: readonly string[];
    libraryVersions: { synvistaCore: string; zrender: string; pixiJs: string };
  }>;
}

describe("environment manifest and strict hardware acceleration classification", () => {
  it("never misclassifies software rendering, empty display, null WebGL, or playwright-functional as hardware baseline", async () => {
    const envMod = (await import(scriptUrl("env-manifest.mjs"))) as EnvManifestModule;

    assert.equal(
      envMod.isSoftwareRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))"),
      true,
    );
    assert.equal(envMod.isSoftwareRenderer("llvmpipe (LLVM 19.1.0, 256 bits)"), true);
    assert.equal(
      envMod.isSoftwareRenderer("AMD Radeon 8060S Graphics (radeonsi, strix_halo, ACO)"),
      false,
    );

    // Case 1: Empty DISPLAY & WAYLAND_DISPLAY -> blocked
    const noDisplay = envMod.evaluateHardwareAcceleration({
      displayEnv: { display: "", waylandDisplay: "" },
      browserChannel: "native-chrome",
      activeBackendByCandidate: {
        "pixi-webgl": {
          supported: true,
          hardwareAccelerated: true,
          webglRenderer: "AMD Radeon 8060S Graphics (radeonsi, strix_halo, ACO)",
        },
      },
    });
    assert.equal(noDisplay.hardwareAccelerationVerified, false);
    assert.ok(noDisplay.blockedReasons.some((r) => r.includes("display")));

    // Case 2: SwiftShader even with DISPLAY set -> blocked
    const swiftShader = envMod.evaluateHardwareAcceleration({
      displayEnv: { display: ":0", waylandDisplay: "" },
      browserChannel: "native-chrome",
      activeBackendByCandidate: {
        "pixi-webgl": {
          supported: true,
          hardwareAccelerated: false,
          webglRenderer: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))",
        },
      },
    });
    assert.equal(swiftShader.hardwareAccelerationVerified, false);
    assert.ok(swiftShader.blockedReasons.some((r) => r.includes("software")));

    // Case 3: Null WebGL context -> blocked
    const nullWebgl = envMod.evaluateHardwareAcceleration({
      displayEnv: { display: ":0", waylandDisplay: "" },
      browserChannel: "native-firefox",
      activeBackendByCandidate: {
        "pixi-webgl": {
          supported: false,
          hardwareAccelerated: false,
          webglRenderer: null,
        },
      },
    });
    assert.equal(nullWebgl.hardwareAccelerationVerified, false);
    assert.ok(nullWebgl.blockedReasons.some((r) => r.includes("webgl")));

    // Case 4: Real desktop display + native channel + real hardware AMD Radeon 8060S -> verified
    const realHw = envMod.evaluateHardwareAcceleration({
      displayEnv: { display: ":0", waylandDisplay: "wayland-0" },
      browserChannel: "native-chrome",
      activeBackendByCandidate: {
        "pixi-webgl": {
          supported: true,
          hardwareAccelerated: true,
          webglRenderer: "ANGLE (AMD, AMD Radeon 8060S Graphics (radeonsi, strix_halo, ACO))",
        },
      },
    });
    assert.equal(realHw.hardwareAccelerationVerified, true);
    assert.equal(realHw.blockedReasons.length, 0);
  });

  it("collects real repo hashes, lockfile SHA-256, corePrepareSha256, and library versions", async () => {
    const envMod = (await import(scriptUrl("env-manifest.mjs"))) as EnvManifestModule;
    const repoRoot = path.resolve(PKG_ROOT, "../..");
    const manifest = await envMod.buildEnvironmentManifest({
      repoRoot,
      benchmarkDir: PKG_ROOT,
      dpr: 2,
      displayEnvOverride: { display: "", waylandDisplay: "" },
      browserInfo: {
        browserName: "chrome",
        browserVersion: "156.0.8078.47",
        browserChannel: "native-chrome",
        browserBinaryPath: "/opt/google/chrome/google-chrome",
        launchArgs: ["--headless"],
      },
      activeBackendByCandidate: {
        canvas2d: {
          candidateId: "canvas2d",
          requestedBackend: "canvas2d",
          activeBackend: "canvas2d",
          hardwareAccelerated: null,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: true,
          unsupportedReason: null,
        },
        "pixi-webgl": {
          candidateId: "pixi-webgl",
          requestedBackend: "pixi-webgl",
          activeBackend: "pixi-webgl",
          hardwareAccelerated: false,
          webglRenderer: "ANGLE (Google, SwiftShader)",
          webglVendor: "Google",
          webgpuAdapterInfo: null,
          supported: true,
          unsupportedReason: null,
        },
      },
    });
    assert.match(manifest.lockfileSha256, /^[a-f0-9]{64}$/);
    assert.match(manifest.workloadCatalogSha256, /^[a-f0-9]{64}$/);
    assert.match(manifest.corePrepareSha256, /^[a-f0-9]{64}$/);
    assert.equal(manifest.hardwareAccelerationVerified, false);
    assert.ok(manifest.blockedReasons.length >= 2);
    assert.equal(manifest.libraryVersions.zrender, "6.1.0");
    assert.equal(manifest.libraryVersions.pixiJs, "8.23.0");
    assert.ok(
      Array.isArray(manifest.scenarioCatalogIds) && manifest.scenarioCatalogIds.length >= 20,
      `Expected >=20 named scenario IDs, got ${manifest.scenarioCatalogIds?.length}`,
    );
    assert.match(manifest.referenceInputHashes?.compactDatasetsSha256 ?? "", /^[a-f0-9]{64}$/);
    assert.match(
      manifest.referenceInputHashes?.fullReferenceManifestSha256 ?? "",
      /^[a-f0-9]{64}$/,
    );
  });

  it("parses gdctl show output for Mutter virtual-monitor Meta-0 and physical monitors, and verifies pure-Wayland hardware Chrome+Firefox", async () => {
    const envMod = (await import(scriptUrl("env-manifest.mjs"))) as EnvManifestModule;

    const mutterVirtualOut = [
      "Monitors:",
      "└──Monitor Meta-0 (MetaVendor)",
      "   ├──Vendor: MetaVendor",
      "   ├──Product: MetaVirtualMonitor",
      "   ├──Current mode",
      "   │   └──1920x1200@60.000",
      "   └──Preferences:",
      "       └──Scale: 1",
    ].join("\n");

    const parsedVirtual = envMod.parseGdctlShow(mutterVirtualOut);
    assert.equal(parsedVirtual.resolution, "1920x1200 (Mutter virtual-monitor Meta-0)");
    assert.equal(parsedVirtual.refreshHz, 60);
    assert.equal(parsedVirtual.virtualMonitor, true);
    assert.equal(parsedVirtual.monitorId, "Meta-0");
    assert.equal(parsedVirtual.vendor, "MetaVendor");
    assert.equal(parsedVirtual.product, "MetaVirtualMonitor");

    const physicalOut = [
      "Monitors:",
      "└──Monitor DP-1 (Dell Inc.)",
      "   ├──Vendor: DEL",
      "   ├──Product: DELL U2723QE",
      "   ├──Current mode",
      "   │   └──2560x1440@120.000",
    ].join("\n");
    const parsedPhysical = envMod.parseGdctlShow(physicalOut);
    assert.equal(parsedPhysical.resolution, "2560x1440");
    assert.equal(parsedPhysical.refreshHz, 120);
    assert.equal(parsedPhysical.virtualMonitor, false);
    assert.equal(parsedPhysical.monitorId, "DP-1");

    const parsedEmpty = envMod.parseGdctlShow("");
    assert.equal(parsedEmpty.resolution, "unavailable");
    assert.equal(parsedEmpty.refreshHz, null);
    assert.equal(parsedEmpty.virtualMonitor, false);

    // Pure Wayland (DISPLAY unset, WAYLAND_DISPLAY="wayland-0") on Chrome + Firefox hardware WebGL2
    const chromeWayland = envMod.evaluateHardwareAcceleration({
      displayEnv: { display: "", waylandDisplay: "wayland-0" },
      browserChannel: "native-chrome",
      activeBackendByCandidate: {
        "pixi-webgl": {
          supported: true,
          hardwareAccelerated: true,
          webglRenderer:
            "ANGLE (AMD, Radeon 8060S Graphics (radeonsi strix_halo ACO), OpenGL ES 3.2)",
        },
      },
    });
    assert.equal(chromeWayland.hardwareAccelerationVerified, true);
    assert.deepEqual(chromeWayland.blockedReasons, []);

    const firefoxWayland = envMod.evaluateHardwareAcceleration({
      displayEnv: { display: "", waylandDisplay: "wayland-0" },
      browserChannel: "native-firefox",
      activeBackendByCandidate: {
        "pixi-webgl": {
          supported: true,
          hardwareAccelerated: true,
          webglRenderer: "Radeon R9 200 Series, or similar",
        },
      },
    });
    assert.equal(firefoxWayland.hardwareAccelerationVerified, true);
    assert.deepEqual(firefoxWayland.blockedReasons, []);
  });
});

interface AuditCandidateVerdict {
  candidateId: string;
  qualifies: boolean;
  failedGates: readonly string[];
  perBrowser: Record<
    string,
    {
      firstDisplayPooledP95Ms: number | null;
      hoverWorstRunP95Ms: number | null;
      pointerWorstRunP95Ms: number | null;
      keyboardWorstRunP95Ms: number | null;
      apiWorstRunP95Ms: number | null;
      uncertaintyMs: number | null;
    }
  >;
}

interface AuditResult {
  integrityVerified: boolean;
  hardwareBaselineEligible: boolean;
  decisionStatus: "QUALIFIED" | "NO_CANDIDATE_QUALIFIES" | "BLOCKED_ENVIRONMENT";
  recommendedCandidate: string | null;
  blockedReasons: readonly string[];
  candidates: Record<string, AuditCandidateVerdict>;
}

interface AuditFullModule extends AuditStatsModule {
  auditEvidenceDirectory(evidenceDir: string): Promise<AuditResult>;
  renderAuditMarkdown(result: AuditResult): string;
}

async function writeSyntheticEvidenceDir(
  dir: string,
  options: {
    hardwareVerified: boolean;
    uncertaintyMs?: number;
    candidateOverrides?: Record<
      string,
      {
        correctnessPass?: boolean;
        singleSlowHoverRun?: boolean;
        firstDisplayMs?: number;
      }
    >;
  },
): Promise<void> {
  const candidates = ["canvas2d", "zrender-canvas", "pixi-webgl-corrective"];
  const browsers = ["chrome", "firefox"];
  const uncertaintyMs = options.uncertaintyMs ?? 8.5;

  const manifests: Record<string, unknown> = {};
  for (const b of browsers) {
    manifests[b] = {
      manifestVersion: "synvista-s4-env/1",
      createdAtUtc: "2026-12-06T03:00:00.000Z",
      gitCommit: "c6720f6",
      gitDirty: false,
      lockfileSha256: "a".repeat(64),
      workloadCatalogSha256: "b".repeat(64),
      nodeVersion: "v24.19.0",
      osPlatform: "linux",
      osRelease: "Ubuntu 26.04.1 LTS",
      kernelVersion: "7.0.0-44-generic",
      cpuModel: "AMD RYZEN AI MAX+ 395",
      cpuCores: 32,
      totalMemoryBytes: 96_000_000_000,
      gpuDevice: "AMD Radeon 8060S Graphics",
      gpuDriver: "mesa 26.0.8",
      displayResolution: "1920x1200 (Mutter virtual-monitor Meta-0)",
      displayRefreshHz: 60,
      virtualMonitor: true,
      dpr: 2,
      powerMode: "performance",
      browserName: b,
      browserVersion: b === "chrome" ? "156.0.8078.47" : "161.0",
      browserChannel: b === "chrome" ? "native-chrome" : "native-firefox",
      browserBinaryPath:
        b === "chrome"
          ? "/opt/google/chrome/google-chrome"
          : "/snap/firefox/current/usr/lib/firefox/firefox",
      launchArgs: [],
      hardwareAccelerationVerified: options.hardwareVerified,
      activeBackendByCandidate: {},
      libraryVersions: { synvistaCore: "0.0.0", zrender: "6.1.0", pixiJs: "8.23.0" },
      protocol: {
        warmupRuns: 5,
        firstDisplayScoredRuns: 30,
        interactionRuns: 5,
        hoverTransitionsPerRun: 200,
        selectionsPerModalityPerRun: 100,
        lifecycleCycles: 100,
        nearestRankP95: true,
      },
      blockedReasons: options.hardwareVerified ? [] : ["software-webgl-renderer:SwiftShader"],
    };
  }

  const plan = {
    schema: "synvista-s4-benchmark-plan/1",
    createdAtUtc: "2026-12-06T03:00:00.000Z",
    mode: "full",
    browsers,
    candidates,
    manifests,
  };
  const planBytes = JSON.stringify(plan, null, 2) + "\n";
  const planSha256 = crypto.createHash("sha256").update(planBytes).digest("hex");

  const runLines: string[] = [];
  const lane = options.hardwareVerified ? "scored" : "diagnostic";
  const rotateOrder = (list: string[], idx: number): string[] => {
    const shift = idx % list.length;
    return [...list.slice(shift), ...list.slice(0, shift)];
  };

  for (const browserName of browsers) {
    // 5 warmup runs per candidate (rotated)
    for (let w = 0; w < 5; w++) {
      for (const candidateId of rotateOrder(candidates, w)) {
        runLines.push(
          JSON.stringify({
            planSha256,
            browserName,
            runId: `${browserName}-${candidateId}-warmup-${w}`,
            timestampUtc: "2026-12-06T03:00:30.000Z",
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            lane: "warmup",
            sharedPreparedDataset: true,
            capabilities: {
              candidateId,
              requestedBackend: candidateId,
              activeBackend: candidateId,
              hardwareAccelerated: options.hardwareVerified,
              webglRenderer: options.hardwareVerified ? "AMD Radeon 8060S" : "SwiftShader",
              webglVendor: "AMD",
              webgpuAdapterInfo: null,
              supported: true,
              unsupportedReason: null,
            },
            stageTimings: null,
            hoverLatency: null,
            pointerSelectLatency: null,
            keyboardSelectLatency: null,
            apiSelectLatency: null,
            noopLatency: null,
            resourceCountsAfter: null,
            longTaskCount: 0,
            heapUsedBytes: 48_000_000,
            correctnessPass: true,
            errors: [],
          }),
        );
      }
    }

    // 30 fresh-instance first-display runs (rotated candidate order)
    for (let i = 0; i < 30; i++) {
      for (const candidateId of rotateOrder(candidates, i)) {
        const ov = options.candidateOverrides?.[candidateId] ?? {};
        const firstDisplayBase = ov.firstDisplayMs ?? 250;
        runLines.push(
          JSON.stringify({
            planSha256,
            browserName,
            runId: `${browserName}-${candidateId}-fd-${i}`,
            timestampUtc: "2026-12-06T03:01:00.000Z",
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            lane,
            sharedPreparedDataset: true,
            capabilities: {
              candidateId,
              requestedBackend: candidateId,
              activeBackend: candidateId,
              hardwareAccelerated: options.hardwareVerified,
              webglRenderer: options.hardwareVerified ? "AMD Radeon 8060S" : "SwiftShader",
              webglVendor: "AMD",
              webgpuAdapterInfo: null,
              supported: true,
              unsupportedReason: null,
            },
            stageTimings: {
              parseMs: 5,
              validateDetachMs: 10,
              fingerprintMs: 8,
              indexBuildMs: 12,
              summaryMs: 3,
              layoutMs: 15,
              geometryPrepMs: 20,
              rendererInitMs: 10,
              drawSubmitMs: 18,
              semanticControlsMs: 12,
              presentationMs: firstDisplayBase + (i % 10),
              firstUsableDisplayFromValidatedMs: firstDisplayBase + (i % 10),
              firstUsableDisplayRawMs: firstDisplayBase + 15 + (i % 10),
              coldModuleLoadMs: 30,
            },
            hoverLatency: null,
            pointerSelectLatency: null,
            keyboardSelectLatency: null,
            apiSelectLatency: null,
            noopLatency: null,
            resourceCountsAfter: null,
            longTaskCount: 0,
            heapUsedBytes: 50_000_000,
            correctnessPass: ov.correctnessPass ?? true,
            errors: [],
          }),
        );
      }
    }

    // 5 independent interaction runs (rotated candidate order)
    for (let r = 0; r < 5; r++) {
      for (const candidateId of rotateOrder(candidates, r)) {
        const ov = options.candidateOverrides?.[candidateId] ?? {};
        // If singleSlowHoverRun is true, make ONLY run 4 have p95=45ms (45 + 8.5 = 53.5 > 50)
        // while runs 0..3 have 15ms (so pooled p95 across 1000 samples would still be ~15ms <= 50!)
        const hoverSamples = Array.from({ length: 200 }, (_, idx) => {
          if (ov.singleSlowHoverRun && r === 4 && idx >= 180) return 45;
          return 15 + (idx % 5);
        });
        const pointerSamples = Array.from({ length: 100 }, (_, idx) => 22 + (idx % 6));
        const keyboardSamples = Array.from({ length: 100 }, (_, idx) => 20 + (idx % 5));
        const apiSamples = Array.from({ length: 100 }, (_, idx) => 18 + (idx % 4));
        const noopSamples = Array.from({ length: 6 }, () => 1.5);

        runLines.push(
          JSON.stringify({
            planSha256,
            browserName,
            runId: `${browserName}-${candidateId}-int-${r}`,
            timestampUtc: "2026-12-06T03:02:00.000Z",
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            lane,
            sharedPreparedDataset: true,
            capabilities: {
              candidateId,
              requestedBackend: candidateId,
              activeBackend: candidateId,
              hardwareAccelerated: options.hardwareVerified,
              webglRenderer: options.hardwareVerified ? "AMD Radeon 8060S" : "SwiftShader",
              webglVendor: "AMD",
              webgpuAdapterInfo: null,
              supported: true,
              unsupportedReason: null,
            },
            stageTimings: null,
            hoverLatency: {
              count: hoverSamples.length,
              p50Ms: 17,
              p95Ms: 19,
              maxMs: 45,
              uncertaintyMs,
              samplesMs: hoverSamples,
            },
            pointerSelectLatency: {
              count: pointerSamples.length,
              p50Ms: 25,
              p95Ms: 27,
              maxMs: 27,
              uncertaintyMs,
              samplesMs: pointerSamples,
            },
            keyboardSelectLatency: {
              count: keyboardSamples.length,
              p50Ms: 22,
              p95Ms: 24,
              maxMs: 24,
              uncertaintyMs,
              samplesMs: keyboardSamples,
            },
            apiSelectLatency: {
              count: apiSamples.length,
              p50Ms: 20,
              p95Ms: 21,
              maxMs: 21,
              uncertaintyMs,
              samplesMs: apiSamples,
            },
            noopLatency: {
              count: noopSamples.length,
              p50Ms: 1.5,
              p95Ms: 1.5,
              maxMs: 1.5,
              uncertaintyMs,
              samplesMs: noopSamples,
            },
            resourceCountsAfter: {
              canvases: 2,
              listeners: 10,
              observers: 2,
              gpuBuffers: 0,
              textures: 0,
              graphicsObjects: 0,
              estimatedGpuBytes: 0,
              disposed: false,
            },
            longTaskCount: 0,
            heapUsedBytes: 52_000_000,
            correctnessPass: ov.correctnessPass ?? true,
            errors: [],
          }),
        );
      }
    }
  }

  const correctness = {
    reports: browsers.flatMap((browserName) =>
      candidates.map((candidateId) => {
        const pass = options.candidateOverrides?.[candidateId]?.correctnessPass ?? true;
        return {
          browserName,
          candidateId,
          scenarioId: "main-1000",
          pass,
          exactAssertionsPass: pass,
          pickingPass: pass,
          pickingProbeCount: 50,
          pickingFailures: [],
          raster: { pass, failedNonEdgePixels: pass ? 0 : 12 },
          lifecyclePass: pass,
          lifecycleFailures: pass ? [] : ["simulated-failure"],
          accessibilityPass: pass,
          accessibilityFailures: [],
          notes: [],
        };
      }),
    ),
  };

  const calibration = {
    byBrowser: Object.fromEntries(
      browsers.map((b) => [
        b,
        {
          browserName: b,
          method: `${b}-compositor-trace`,
          hasCompositorEvidence: true,
          pass: true,
          slope: 1.0,
          maxUncertaintyMs: uncertaintyMs,
          blockedReasons: [],
          results: [
            {
              method: `${b}-compositor-trace`,
              targetDelayMs: 0,
              measuredDelayMs: 9,
              biasMs: 9,
              uncertaintyMs,
              sampleCount: 5,
              pass: true,
              traceRef: null,
              notes: [],
            },
          ],
        },
      ]),
    ),
  };

  const bundleImport = {
    bareNodeImportPass: true,
    assets: { "index.js": { rawBytes: 120_000, gzipBytes: 35_000 } },
  };

  const cleanup = {
    results: browsers.flatMap((browserName) =>
      candidates.map((candidateId) => ({
        browserName,
        candidateId,
        requestedBackend: candidateId,
        activeBackend: candidateId,
        supported: true,
        cycles: 100,
        leaked: false,
        initialCounts: { canvases: 0, listeners: 0, observers: 0 },
        finalCounts: { canvases: 0, listeners: 0, observers: 0 },
        heapSamplesBytes: [30_000_000, 30_100_000],
      })),
    ),
  };

  const exploratory = { dots: [], panZoom: [] };

  const files: Record<string, string> = {
    "plan.json": planBytes,
    "runs.jsonl": runLines.join("\n") + "\n",
    "correctness.json": JSON.stringify(correctness, null, 2) + "\n",
    "calibration.json": JSON.stringify(calibration, null, 2) + "\n",
    "bundle-import.json": JSON.stringify(bundleImport, null, 2) + "\n",
    "cleanup.json": JSON.stringify(cleanup, null, 2) + "\n",
    "exploratory.json": JSON.stringify(exploratory, null, 2) + "\n",
  };

  const fileHashes: Record<string, string> = {};
  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), content, "utf8");
    fileHashes[name] = crypto.createHash("sha256").update(content).digest("hex");
  }

  const complete = {
    schema: "synvista-s4-benchmark-complete/1",
    completedAtUtc: "2026-12-06T03:05:00.000Z",
    planSha256,
    fileSha256: fileHashes,
  };
  await fs.writeFile(
    path.join(dir, "complete.json"),
    JSON.stringify(complete, null, 2) + "\n",
    "utf8",
  );
}

describe("independent readback auditor (audit.mjs)", () => {
  it("recommends the simplest passing candidate on valid hardware-verified evidence and falls through to next simplest if canvas2d fails", async () => {
    const auditMod = (await import(scriptUrl("audit.mjs"))) as AuditFullModule;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-audit-pass-"));
    try {
      const dirAllPass = path.join(tmpDir, "all-pass");
      await fs.mkdir(dirAllPass);
      await writeSyntheticEvidenceDir(dirAllPass, { hardwareVerified: true });

      const res1 = await auditMod.auditEvidenceDirectory(dirAllPass);
      assert.equal(res1.integrityVerified, true);
      assert.equal(res1.hardwareBaselineEligible, true);
      assert.equal(res1.decisionStatus, "QUALIFIED");
      assert.equal(res1.recommendedCandidate, "canvas2d");

      const md = auditMod.renderAuditMarkdown(res1);
      assert.ok(md.includes("canvas2d"));
      assert.ok(md.includes("QUALIFIED"));

      // Now fail canvas2d correctness -> must recommend zrender-canvas over pixi-webgl-corrective
      const dirFallback = path.join(tmpDir, "fallback-zrender");
      await fs.mkdir(dirFallback);
      await writeSyntheticEvidenceDir(dirFallback, {
        hardwareVerified: true,
        candidateOverrides: { canvas2d: { correctnessPass: false } },
      });
      const res2 = await auditMod.auditEvidenceDirectory(dirFallback);
      assert.equal(res2.decisionStatus, "QUALIFIED");
      assert.equal(res2.recommendedCandidate, "zrender-canvas");
      assert.equal(res2.candidates["canvas2d"]?.qualifies, false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects a candidate when ANY single scored run violates p95 + uncertainty <= budget even if pooled p95 passes", async () => {
    const auditMod = (await import(scriptUrl("audit.mjs"))) as AuditFullModule;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-audit-single-run-"));
    try {
      await writeSyntheticEvidenceDir(tmpDir, {
        hardwareVerified: true,
        uncertaintyMs: 8.5,
        candidateOverrides: {
          canvas2d: { singleSlowHoverRun: true },
        },
      });
      const res = await auditMod.auditEvidenceDirectory(tmpDir);
      assert.equal(res.candidates["canvas2d"]?.qualifies, false);
      assert.ok(
        res.candidates["canvas2d"]?.failedGates.some((g) => g.includes("hover")),
        `Expected hover budget failure, got: ${JSON.stringify(res.candidates["canvas2d"]?.failedGates)}`,
      );
      // zrender-canvas still passes, so it is recommended next
      assert.equal(res.recommendedCandidate, "zrender-canvas");
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("NEVER passes baseline acceptance when hardwareAccelerationVerified is false", async () => {
    const auditMod = (await import(scriptUrl("audit.mjs"))) as AuditFullModule;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-audit-sw-"));
    try {
      await writeSyntheticEvidenceDir(tmpDir, { hardwareVerified: false });
      const res = await auditMod.auditEvidenceDirectory(tmpDir);
      assert.equal(res.hardwareBaselineEligible, false);
      assert.equal(res.decisionStatus, "BLOCKED_ENVIRONMENT");
      assert.equal(res.recommendedCandidate, null);
      assert.ok(res.blockedReasons.length > 0);
      for (const verdict of Object.values(res.candidates)) {
        assert.equal(verdict.qualifies, false);
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("throws immediately on SHA-256 mismatch when runs.jsonl or plan.json is tampered", async () => {
    const auditMod = (await import(scriptUrl("audit.mjs"))) as AuditFullModule;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-audit-tamper-"));
    try {
      await writeSyntheticEvidenceDir(tmpDir, { hardwareVerified: true });
      await fs.appendFile(path.join(tmpDir, "runs.jsonl"), "\n", "utf8");
      await assert.rejects(() => auditMod.auditEvidenceDirectory(tmpDir), /SHA-256 mismatch/i);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("records explicit requested-backend-unsupported gate when activeBackend differs from candidateId or supported is false", async () => {
    const auditMod = (await import(scriptUrl("audit.mjs"))) as AuditFullModule;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-audit-backend-"));
    try {
      await writeSyntheticEvidenceDir(tmpDir, { hardwareVerified: true });

      // Mutate plan.json and correctness.json to simulate:
      // 1) canvas2d: valid native backend
      // 2) zrender-canvas: silent fallback to canvas2d on chrome (even with supported: true)
      // 3) pixi-webgl-corrective: headless firefox null WebGL (activeBackend: null, supported: false)
      const plan = JSON.parse(await fs.readFile(path.join(tmpDir, "plan.json"), "utf8")) as {
        manifests: Record<
          string,
          { activeBackendByCandidate: Record<string, Record<string, unknown>> }
        >;
      };
      plan.manifests["chrome"]!.activeBackendByCandidate = {
        canvas2d: {
          candidateId: "canvas2d",
          requestedBackend: "canvas2d",
          activeBackend: "canvas2d",
          supported: true,
          hardwareAccelerated: null,
          webglRenderer: null,
          unsupportedReason: null,
        },
        "zrender-canvas": {
          candidateId: "zrender-canvas",
          requestedBackend: "zrender-canvas",
          activeBackend: "canvas2d",
          supported: true,
          hardwareAccelerated: null,
          webglRenderer: null,
          unsupportedReason: "fallback-to-canvas2d",
        },
        "pixi-webgl-corrective": {
          candidateId: "pixi-webgl-corrective",
          requestedBackend: "pixi-webgl-corrective",
          activeBackend: "pixi-webgl-corrective",
          supported: true,
          hardwareAccelerated: true,
          webglRenderer: "AMD Radeon 8060S Graphics",
          unsupportedReason: null,
        },
      };
      plan.manifests["firefox"]!.activeBackendByCandidate = {
        canvas2d: {
          candidateId: "canvas2d",
          requestedBackend: "canvas2d",
          activeBackend: "canvas2d",
          supported: true,
          hardwareAccelerated: null,
          webglRenderer: null,
          unsupportedReason: null,
        },
        "zrender-canvas": {
          candidateId: "zrender-canvas",
          requestedBackend: "zrender-canvas",
          activeBackend: "zrender-canvas",
          supported: true,
          hardwareAccelerated: null,
          webglRenderer: null,
          unsupportedReason: null,
        },
        "pixi-webgl-corrective": {
          candidateId: "pixi-webgl-corrective",
          requestedBackend: "pixi-webgl-corrective",
          activeBackend: null,
          supported: false,
          hardwareAccelerated: false,
          webglRenderer: null,
          unsupportedReason: "WebGL context creation returned null",
        },
      };

      const correctness = JSON.parse(
        await fs.readFile(path.join(tmpDir, "correctness.json"), "utf8"),
      ) as { reports: Array<Record<string, unknown>> };
      for (const rep of correctness.reports) {
        if (rep["candidateId"] === "zrender-canvas" && rep["browserName"] === "chrome") {
          rep["requestedBackend"] = "zrender-canvas";
          rep["activeBackend"] = "canvas2d";
          rep["supported"] = false;
          rep["unsupportedReason"] = "fallback-to-canvas2d";
          rep["hardwareAccelerated"] = false;
        } else if (
          rep["candidateId"] === "pixi-webgl-corrective" &&
          rep["browserName"] === "firefox"
        ) {
          rep["requestedBackend"] = "pixi-webgl-corrective";
          rep["activeBackend"] = null;
          rep["supported"] = false;
          rep["unsupportedReason"] = "WebGL context creation returned null";
          rep["hardwareAccelerated"] = false;
        } else {
          rep["requestedBackend"] = rep["candidateId"];
          rep["activeBackend"] = rep["candidateId"];
          rep["supported"] = true;
          rep["unsupportedReason"] = null;
          rep["hardwareAccelerated"] = rep["candidateId"] === "pixi-webgl-corrective" ? true : null;
        }
      }

      const planBytes = JSON.stringify(plan, null, 2) + "\n";
      const planSha256 = crypto.createHash("sha256").update(planBytes).digest("hex");
      await fs.writeFile(path.join(tmpDir, "plan.json"), planBytes, "utf8");
      await fs.writeFile(
        path.join(tmpDir, "correctness.json"),
        JSON.stringify(correctness, null, 2) + "\n",
        "utf8",
      );

      // Update runs.jsonl planSha256 and reseal complete.json
      const runsRaw = await fs.readFile(path.join(tmpDir, "runs.jsonl"), "utf8");
      const updatedRuns =
        runsRaw
          .split("\n")
          .filter(Boolean)
          .map((line) => {
            const obj = JSON.parse(line) as Record<string, unknown>;
            obj["planSha256"] = planSha256;
            return JSON.stringify(obj);
          })
          .join("\n") + "\n";
      await fs.writeFile(path.join(tmpDir, "runs.jsonl"), updatedRuns, "utf8");

      const complete = JSON.parse(
        await fs.readFile(path.join(tmpDir, "complete.json"), "utf8"),
      ) as { planSha256: string; fileSha256: Record<string, string> };
      complete.planSha256 = planSha256;
      for (const fname of Object.keys(complete.fileSha256)) {
        const buf = await fs.readFile(path.join(tmpDir, fname));
        complete.fileSha256[fname] = crypto.createHash("sha256").update(buf).digest("hex");
      }
      await fs.writeFile(
        path.join(tmpDir, "complete.json"),
        JSON.stringify(complete, null, 2) + "\n",
        "utf8",
      );

      const res = await auditMod.auditEvidenceDirectory(tmpDir);
      assert.equal(res.candidates["canvas2d"]?.qualifies, true);

      assert.equal(res.candidates["zrender-canvas"]?.qualifies, false);
      assert.ok(
        res.candidates["zrender-canvas"]?.failedGates.includes(
          "chrome:requested-backend-unsupported(active=canvas2d)",
        ),
        `Expected chrome fallback gate, got: ${JSON.stringify(res.candidates["zrender-canvas"]?.failedGates)}`,
      );

      assert.equal(res.candidates["pixi-webgl-corrective"]?.qualifies, false);
      assert.ok(
        res.candidates["pixi-webgl-corrective"]?.failedGates.includes(
          "firefox:requested-backend-unsupported(active=null)",
        ),
        `Expected firefox null-backend gate, got: ${JSON.stringify(res.candidates["pixi-webgl-corrective"]?.failedGates)}`,
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("renders a complete T08 Markdown report with all 9 engineering sections and strict scored-vs-diagnostic separation", async () => {
    const auditMod = (await import(scriptUrl("audit.mjs"))) as AuditFullModule;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-audit-report-"));
    try {
      const candidates = [
        "canvas2d",
        "zrender-canvas",
        "pixi-webgl",
        "pixi-webgl-corrective",
        "pixi-webgpu",
      ];
      const browsers = ["chrome", "firefox"];
      const lockSha = "1".repeat(64);
      const workSha = "2".repeat(64);
      const corePrepSha = "3".repeat(64);

      const manifests: Record<string, unknown> = {
        chrome: {
          manifestVersion: "synvista-s4-env/1",
          createdAtUtc: "2026-12-06T04:00:00.000Z",
          gitCommit: "e245e53",
          lockfileSha256: lockSha,
          workloadCatalogSha256: workSha,
          corePrepareSha256: corePrepSha,
          nodeVersion: "v24.19.0",
          osPlatform: "linux",
          osRelease: "Ubuntu 26.04.1 LTS",
          kernelVersion: "7.0.0-44-generic",
          cpuModel: "AMD RYZEN AI MAX+ 395",
          cpuCores: 32,
          totalMemoryBytes: 96 * 1024 ** 3,
          gpuDevice: "AMD Radeon 8060S Graphics [1002:1586]",
          gpuDriver: "mesa 26.0.8",
          displayResolution: "none (headless/tty)",
          displayRefreshHz: null,
          dpr: 2,
          powerMode: "balanced",
          browserName: "chrome",
          browserVersion: "156.0.8078.47",
          browserChannel: "native-chrome",
          browserBinaryPath: "/opt/google/chrome/google-chrome",
          launchArgs: ["--headless=new", "--no-sandbox"],
          hardwareAccelerationVerified: false,
          activeBackendByCandidate: {
            canvas2d: {
              candidateId: "canvas2d",
              requestedBackend: "canvas2d",
              activeBackend: "canvas2d",
              supported: true,
              hardwareAccelerated: null,
              webglRenderer: null,
              unsupportedReason: null,
            },
            "zrender-canvas": {
              candidateId: "zrender-canvas",
              requestedBackend: "zrender-canvas",
              activeBackend: "zrender-canvas",
              supported: true,
              hardwareAccelerated: null,
              webglRenderer: null,
              unsupportedReason: null,
            },
            "pixi-webgl": {
              candidateId: "pixi-webgl",
              requestedBackend: "pixi-webgl",
              activeBackend: "pixi-webgl",
              supported: true,
              hardwareAccelerated: false,
              webglRenderer: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))",
              unsupportedReason: null,
            },
            "pixi-webgl-corrective": {
              candidateId: "pixi-webgl-corrective",
              requestedBackend: "pixi-webgl-corrective",
              activeBackend: "pixi-webgl-corrective",
              supported: true,
              hardwareAccelerated: false,
              webglRenderer: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))",
              unsupportedReason: null,
            },
            "pixi-webgpu": {
              candidateId: "pixi-webgpu",
              requestedBackend: "pixi-webgpu",
              activeBackend: "canvas2d",
              supported: false,
              hardwareAccelerated: false,
              webglRenderer: null,
              unsupportedReason: "WebGPU adapter unavailable",
            },
          },
          libraryVersions: { synvistaCore: "0.0.0", zrender: "6.1.0", pixiJs: "8.23.0" },
          protocol: {
            warmupRuns: 5,
            firstDisplayScoredRuns: 30,
            interactionRuns: 5,
            hoverTransitionsPerRun: 200,
            selectionsPerModalityPerRun: 100,
            lifecycleCycles: 100,
            nearestRankP95: true,
          },
          blockedReasons: [
            "no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty",
            "software-webgl-renderer:ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))",
          ],
        },
        firefox: {
          manifestVersion: "synvista-s4-env/1",
          createdAtUtc: "2026-12-06T04:00:00.000Z",
          gitCommit: "e245e53",
          lockfileSha256: lockSha,
          workloadCatalogSha256: workSha,
          corePrepareSha256: corePrepSha,
          nodeVersion: "v24.19.0",
          osPlatform: "linux",
          osRelease: "Ubuntu 26.04.1 LTS",
          kernelVersion: "7.0.0-44-generic",
          cpuModel: "AMD RYZEN AI MAX+ 395",
          cpuCores: 32,
          totalMemoryBytes: 96 * 1024 ** 3,
          gpuDevice: "AMD Radeon 8060S Graphics [1002:1586]",
          gpuDriver: "mesa 26.0.8",
          displayResolution: "none (headless/tty)",
          displayRefreshHz: null,
          dpr: 2,
          powerMode: "balanced",
          browserName: "firefox",
          browserVersion: "161.0",
          browserChannel: "native-firefox",
          browserBinaryPath: "/snap/firefox/current/usr/lib/firefox/firefox",
          launchArgs: ["-headless"],
          hardwareAccelerationVerified: false,
          activeBackendByCandidate: {
            canvas2d: {
              candidateId: "canvas2d",
              requestedBackend: "canvas2d",
              activeBackend: "canvas2d",
              supported: true,
              hardwareAccelerated: null,
              webglRenderer: null,
              unsupportedReason: null,
            },
            "zrender-canvas": {
              candidateId: "zrender-canvas",
              requestedBackend: "zrender-canvas",
              activeBackend: "zrender-canvas",
              supported: true,
              hardwareAccelerated: null,
              webglRenderer: null,
              unsupportedReason: null,
            },
            "pixi-webgl": {
              candidateId: "pixi-webgl",
              requestedBackend: "pixi-webgl",
              activeBackend: null,
              supported: false,
              hardwareAccelerated: false,
              webglRenderer: null,
              unsupportedReason: "WebGL context null in headless Firefox",
            },
            "pixi-webgl-corrective": {
              candidateId: "pixi-webgl-corrective",
              requestedBackend: "pixi-webgl-corrective",
              activeBackend: null,
              supported: false,
              hardwareAccelerated: false,
              webglRenderer: null,
              unsupportedReason: "WebGL context null in headless Firefox",
            },
            "pixi-webgpu": {
              candidateId: "pixi-webgpu",
              requestedBackend: "pixi-webgpu",
              activeBackend: null,
              supported: false,
              hardwareAccelerated: false,
              webglRenderer: null,
              unsupportedReason: "WebGPU unavailable in headless Firefox",
            },
          },
          libraryVersions: { synvistaCore: "0.0.0", zrender: "6.1.0", pixiJs: "8.23.0" },
          protocol: {
            warmupRuns: 5,
            firstDisplayScoredRuns: 30,
            interactionRuns: 5,
            hoverTransitionsPerRun: 200,
            selectionsPerModalityPerRun: 100,
            lifecycleCycles: 100,
            nearestRankP95: true,
          },
          blockedReasons: [
            "no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty",
            "webgl-context-null-or-unsupported",
          ],
        },
      };

      const plan = {
        schema: "synvista-s4-benchmark-plan/1",
        createdAtUtc: "2026-12-06T04:00:00.000Z",
        mode: "quick",
        headed: false,
        allowSoftwareDiagnostic: true,
        browsers,
        candidates,
        fullReferenceAvailable: true,
        manifests,
      };
      const planBytes = JSON.stringify(plan, null, 2) + "\n";
      const planSha256 = crypto.createHash("sha256").update(planBytes).digest("hex");

      const runLines: string[] = [];
      for (const browserName of browsers) {
        for (const candidateId of candidates) {
          // Shared diagnostic first-display run
          runLines.push(
            JSON.stringify({
              planSha256,
              browserName,
              runId: `${browserName}-${candidateId}-fd-shared-0`,
              timestampUtc: "2026-12-06T04:01:00.000Z",
              candidateId,
              scenarioId: "main-1000",
              lane: "diagnostic",
              sharedPreparedDataset: true,
              capabilities: {
                candidateId,
                requestedBackend: candidateId,
                activeBackend: candidateId === "pixi-webgpu" ? "canvas2d" : candidateId,
                supported: candidateId !== "pixi-webgpu",
                hardwareAccelerated: false,
              },
              stageTimings: {
                parseMs: 0,
                validateDetachMs: 11.2,
                fingerprintMs: 7.4,
                indexBuildMs: 9.8,
                summaryMs: 2.1,
                layoutMs: 14.5,
                geometryPrepMs: candidateId === "pixi-webgl-corrective" ? 18.6 : 4.2,
                rendererInitMs: 12.3,
                drawSubmitMs: 16.4,
                semanticControlsMs: 8.7,
                presentationMs: 13.5,
                firstUsableDisplayFromValidatedMs: 118.4,
                firstUsableDisplayRawMs: 129.6,
                coldModuleLoadMs: 24.5,
              },
              hoverLatency: null,
              pointerSelectLatency: null,
              keyboardSelectLatency: null,
              apiSelectLatency: null,
              noopLatency: null,
              resourceCountsAfter: {
                canvases: 2,
                listeners: 8,
                observers: 2,
                gpuBuffers: candidateId.startsWith("pixi") ? 12 : 0,
                textures: candidateId.startsWith("pixi") ? 4 : 0,
                graphicsObjects: 10,
                estimatedGpuBytes: candidateId.startsWith("pixi") ? 1_048_576 : 0,
                disposed: false,
              },
              heapUsedBytes: 42_000_000,
              correctnessPass: true,
              errors: [],
            }),
          );
          // Independent diagnostic first-display run
          runLines.push(
            JSON.stringify({
              planSha256,
              browserName,
              runId: `${browserName}-${candidateId}-fd-indep-0`,
              timestampUtc: "2026-12-06T04:01:05.000Z",
              candidateId,
              scenarioId: "main-1000",
              lane: "diagnostic",
              sharedPreparedDataset: false,
              capabilities: {
                candidateId,
                requestedBackend: candidateId,
                activeBackend: candidateId === "pixi-webgpu" ? "canvas2d" : candidateId,
                supported: candidateId !== "pixi-webgpu",
                hardwareAccelerated: false,
              },
              stageTimings: {
                parseMs: 0,
                validateDetachMs: 22.4,
                fingerprintMs: 14.8,
                indexBuildMs: 19.6,
                summaryMs: 4.2,
                layoutMs: 14.9,
                geometryPrepMs: candidateId === "pixi-webgl-corrective" ? 18.8 : 4.3,
                rendererInitMs: 12.1,
                drawSubmitMs: 16.2,
                semanticControlsMs: 8.9,
                presentationMs: 14.1,
                firstUsableDisplayFromValidatedMs: 158.9,
                firstUsableDisplayRawMs: 181.3,
                coldModuleLoadMs: 1.2,
              },
              hoverLatency: null,
              pointerSelectLatency: null,
              keyboardSelectLatency: null,
              apiSelectLatency: null,
              noopLatency: null,
              resourceCountsAfter: null,
              heapUsedBytes: 44_000_000,
              correctnessPass: true,
              errors: [],
            }),
          );
          // Diagnostic interaction run
          runLines.push(
            JSON.stringify({
              planSha256,
              browserName,
              runId: `${browserName}-${candidateId}-int-0`,
              timestampUtc: "2026-12-06T04:02:00.000Z",
              candidateId,
              scenarioId: "main-1000",
              lane: "diagnostic",
              sharedPreparedDataset: true,
              capabilities: {
                candidateId,
                requestedBackend: candidateId,
                activeBackend: candidateId === "pixi-webgpu" ? "canvas2d" : candidateId,
                supported: candidateId !== "pixi-webgpu",
                hardwareAccelerated: false,
              },
              stageTimings: null,
              hoverLatency: {
                count: 20,
                p50Ms: 12.5,
                p95Ms: 19.2,
                maxMs: 21.0,
                uncertaintyMs: 8.5,
                samplesMs: [12.5, 19.2, 21.0],
              },
              pointerSelectLatency: {
                count: 10,
                p50Ms: 15.1,
                p95Ms: 23.4,
                maxMs: 25.0,
                uncertaintyMs: 8.5,
                samplesMs: [15.1, 23.4, 25.0],
              },
              keyboardSelectLatency: {
                count: 10,
                p50Ms: 13.0,
                p95Ms: 20.1,
                maxMs: 22.0,
                uncertaintyMs: 8.5,
                samplesMs: [13.0, 20.1, 22.0],
              },
              apiSelectLatency: {
                count: 10,
                p50Ms: 11.4,
                p95Ms: 18.0,
                maxMs: 19.5,
                uncertaintyMs: 8.5,
                samplesMs: [11.4, 18.0, 19.5],
              },
              noopLatency: {
                count: 6,
                p50Ms: 0.4,
                p95Ms: 0.9,
                maxMs: 1.1,
                uncertaintyMs: 8.5,
                samplesMs: [0.4, 0.9, 1.1],
              },
              resourceCountsAfter: null,
              heapUsedBytes: 45_000_000,
              correctnessPass: true,
              errors: [],
            }),
          );
        }
      }

      const scenariosMeta = [
        {
          scenarioId: "ref-compact-eligible-reverse-unequal",
          datasetId: "eligible-reverse-unequal",
          blockCount: 1,
          eligibleBlockCount: 1,
          observationCount: 2,
        },
        {
          scenarioId: "main-1000",
          datasetId: "main-1000",
          blockCount: 1000,
          eligibleBlockCount: 1000,
          observationCount: 2000,
        },
        {
          scenarioId: "ref-full-filtered",
          datasetId: "ath-aly",
          blockCount: 72,
          eligibleBlockCount: 72,
          observationCount: 5120,
        },
        {
          scenarioId: "ref-full-unfiltered",
          datasetId: "ath-aly",
          blockCount: 140,
          eligibleBlockCount: 140,
          observationCount: 8420,
        },
      ];

      const correctnessReports = [];
      for (const browserName of browsers) {
        for (const candidateId of candidates) {
          const isRawPixiChrome = browserName === "chrome" && candidateId === "pixi-webgl";
          const cap = (
            manifests[browserName] as {
              activeBackendByCandidate: Record<
                string,
                {
                  requestedBackend: string;
                  activeBackend: string | null;
                  supported: boolean;
                  unsupportedReason: string | null;
                  hardwareAccelerated: boolean | null;
                }
              >;
            }
          ).activeBackendByCandidate[candidateId]!;
          for (const sc of scenariosMeta) {
            const failedPx = isRawPixiChrome && sc.scenarioId !== "ref-full-filtered" ? 1842 : 0;
            const rasterPass = failedPx === 0;
            correctnessReports.push({
              browserName,
              candidateId,
              scenarioId: sc.scenarioId,
              datasetId: sc.datasetId,
              blockCount: sc.blockCount,
              eligibleBlockCount: sc.eligibleBlockCount,
              observationCount: sc.observationCount,
              requestedBackend: cap.requestedBackend,
              activeBackend: cap.activeBackend,
              supported: cap.supported,
              primarySupported: cap.supported,
              unsupportedReason: cap.unsupportedReason,
              hardwareAccelerated: cap.hardwareAccelerated,
              pass: rasterPass,
              exactAssertionsPass: true,
              pickingPass: true,
              pickingProbeCount: 50,
              pickingFailures: [],
              raster: {
                pass: rasterPass,
                failedNonEdgePixels: failedPx,
                maxChannelError: rasterPass ? 0 : 196,
                interiorWitnessFailures: rasterPass ? 0 : 14,
                seamHoleCount: 0,
              },
              lifecyclePass: true,
              lifecycleFailures: [],
              accessibilityPass: true,
              accessibilityFailures: [],
              notes: [],
            });
          }
        }
      }

      const calibration = {
        byBrowser: {
          chrome: {
            browserName: "chrome",
            method: "chrome-cdp-compositor-trace",
            hasCompositorEvidence: true,
            frameIntervalMs: 16.667,
            pass: true,
            slope: 1.002,
            maxUncertaintyMs: 9.1,
            blockedReasons: [],
            results: [
              {
                method: "chrome-cdp-compositor-trace",
                targetDelayMs: 0,
                measuredDelayMs: 9.2,
                biasMs: 9.2,
                uncertaintyMs: 8.6,
                sampleCount: 3,
                pass: true,
                traceRef: "calibration/chrome-delay-0-sample-0.json",
                notes: [],
              },
              {
                method: "chrome-cdp-compositor-trace",
                targetDelayMs: 50,
                measuredDelayMs: 59.4,
                biasMs: 9.4,
                uncertaintyMs: 9.1,
                sampleCount: 3,
                pass: true,
                traceRef: "calibration/chrome-delay-50-sample-0.json",
                notes: [],
              },
            ],
          },
          firefox: {
            browserName: "firefox",
            method: "firefox-raf-proxy-no-compositor-trace",
            hasCompositorEvidence: false,
            frameIntervalMs: 16.667,
            pass: false,
            slope: 0.99,
            maxUncertaintyMs: 12.4,
            blockedReasons: ["no-compositor-presentation-evidence"],
            results: [
              {
                method: "firefox-raf-proxy-no-compositor-trace",
                targetDelayMs: 0,
                measuredDelayMs: 16.5,
                biasMs: 16.5,
                uncertaintyMs: 12.4,
                sampleCount: 3,
                pass: false,
                traceRef: "calibration/firefox-delay-0-sample-0.json",
                notes: ["no-compositor-presentation-evidence"],
              },
            ],
          },
        },
      };

      const bundleImport = {
        checkedAtUtc: "2026-12-06T04:00:01.000Z",
        totalRawBytes: 512_000,
        totalGzipBytes: 160_000,
        assets: {
          "assets/app-abc.js": { rawBytes: 64_000, gzipBytes: 20_000 },
          "assets/canvas2d-abc.js": { rawBytes: 12_000, gzipBytes: 4_000 },
          "assets/zrender-canvas-abc.js": { rawBytes: 136_000, gzipBytes: 44_000 },
          "assets/pixi-gpu-abc.js": { rawBytes: 300_000, gzipBytes: 92_000 },
        },
        bareNodeImportPass: true,
        bareNodeImportDetail: "bare-node-esm-ok:5-candidates",
      };

      const cleanup = {
        results: browsers.flatMap((browserName) =>
          candidates.map((candidateId) => ({
            browserName,
            candidateId,
            cycles: 100,
            leaked: false,
            initialCounts: {
              canvases: 0,
              listeners: 0,
              observers: 0,
              gpuBuffers: 0,
              textures: 0,
              estimatedGpuBytes: 0,
            },
            finalCounts: {
              canvases: 0,
              listeners: 0,
              observers: 0,
              gpuBuffers: 0,
              textures: 0,
              estimatedGpuBytes: 0,
            },
            heapSamplesBytes: [30_000_000, 31_200_000],
          })),
        ),
      };

      const exploratory = {
        dots: [
          {
            browserName: "chrome",
            candidateId: "canvas2d",
            count: 100_000,
            drawSubmitMs: 48.2,
            capabilities: { activeBackend: "canvas2d", supported: true },
          },
          {
            browserName: "chrome",
            candidateId: "pixi-webgl-corrective",
            count: 1_000_000,
            drawSubmitMs: 142.7,
            capabilities: { activeBackend: "pixi-webgl-corrective", supported: true },
          },
        ],
        panZoom: [
          {
            browserName: "chrome",
            candidateId: "canvas2d",
            frameCount: 20,
            summary: { count: 20, p50Ms: 16.7, p95Ms: 18.2, maxMs: 19.4, uncertaintyMs: null },
            frameIntervalsMs: [16.7, 18.2, 19.4],
          },
        ],
      };

      const files: Record<string, string> = {
        "plan.json": planBytes,
        "runs.jsonl": runLines.join("\n") + "\n",
        "correctness.json": JSON.stringify({ reports: correctnessReports }, null, 2) + "\n",
        "calibration.json": JSON.stringify(calibration, null, 2) + "\n",
        "bundle-import.json": JSON.stringify(bundleImport, null, 2) + "\n",
        "cleanup.json": JSON.stringify(cleanup, null, 2) + "\n",
        "exploratory.json": JSON.stringify(exploratory, null, 2) + "\n",
        "calibration/chrome-delay-0-sample-0.json": JSON.stringify({ ok: true }) + "\n",
        "calibration/chrome-delay-50-sample-0.json": JSON.stringify({ ok: true }) + "\n",
        "calibration/firefox-delay-0-sample-0.json": JSON.stringify({ ok: true }) + "\n",
      };
      await fs.mkdir(path.join(tmpDir, "calibration"), { recursive: true });
      const fileHashes: Record<string, string> = {};
      for (const [name, content] of Object.entries(files)) {
        await fs.writeFile(path.join(tmpDir, name), content, "utf8");
        fileHashes[name] = crypto.createHash("sha256").update(content).digest("hex");
      }
      await fs.writeFile(
        path.join(tmpDir, "complete.json"),
        JSON.stringify(
          {
            schema: "synvista-s4-benchmark-complete/1",
            completedAtUtc: "2026-12-06T04:05:00.000Z",
            planSha256,
            fileSha256: fileHashes,
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      const audit = await auditMod.auditEvidenceDirectory(tmpDir);
      const md = auditMod.renderAuditMarkdown(audit);

      // 1. Executive Status & Recommendation
      assert.match(md, /## .*Executive Status/i);
      assert.ok(md.includes("BLOCKED_ENVIRONMENT"));
      assert.ok(md.includes("T09"));
      assert.match(md, /no targets.*silently relaxed/i);

      // 2. Frozen Environment & Protocol Manifest
      assert.match(md, /## .*Frozen Environment/i);
      assert.ok(md.includes("Ubuntu 26.04.1 LTS"));
      assert.ok(md.includes("7.0.0-44-generic"));
      assert.ok(md.includes("AMD RYZEN AI MAX+ 395"));
      assert.ok(md.includes("mesa 26.0.8"));
      assert.ok(md.includes("/opt/google/chrome/google-chrome"));
      assert.ok(md.includes("/snap/firefox/current/usr/lib/firefox/firefox"));
      assert.ok(md.includes(lockSha));
      assert.ok(md.includes(workSha));
      assert.ok(md.includes(corePrepSha));
      assert.ok(md.includes(fileHashes["runs.jsonl"]!));

      // 3. Presentation Timing Calibration
      assert.match(md, /## .*Presentation Timing Calibration/i);
      assert.ok(md.includes("chrome-cdp-compositor-trace"));
      assert.ok(md.includes("calibration/chrome-delay-0-sample-0.json"));
      assert.match(md, /Firefox.*compositor|EventTiming/i);

      // 4. Correctness Admission Matrix
      assert.match(md, /## .*Correctness Admission Matrix/i);
      assert.ok(md.includes("8.23.0"));
      assert.match(md, /1,?842|5,?526/);
      assert.ok(md.includes("ref-full-filtered"));
      assert.ok(md.includes("ref-full-unfiltered"));
      assert.ok(md.includes("72"));
      assert.ok(md.includes("140"));

      // 5. Decision Matrix (Scored Baseline) — strictly n/a when hardware-blocked!
      assert.match(md, /## .*Decision Matrix \(Scored Baseline\)/i);
      const scoredSection = md.slice(
        md.search(/## .*Decision Matrix \(Scored Baseline\)/i),
        md.search(/## .*Diagnostic Timing Breakdown/i),
      );
      assert.ok(scoredSection.includes("n/a"));
      assert.ok(
        !scoredSection.includes("118.4 ms"),
        "Diagnostic first-display timing leaked into Scored Baseline Decision Matrix!",
      );

      // 6. Diagnostic Timing Breakdown (Non-Scoring)
      assert.match(md, /## .*Diagnostic Timing Breakdown \(Non-Scoring\)/i);
      assert.ok(md.includes("NON-SCORING"));
      for (const stage of [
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
      ]) {
        assert.ok(md.includes(stage), `Missing stage ${stage} in diagnostic breakdown`);
      }
      assert.match(md, /shared.*independent/i);
      assert.match(md, /no-op|noop/i);
      assert.ok(md.includes("118.4"));
      assert.ok(md.includes("158.9"));

      // 7. Resource Cleanup, Bundle Size & Bare Node Import
      assert.match(md, /## .*Resource Cleanup, Bundle Size & Bare Node Import/i);
      assert.ok(md.includes("bare-node-esm-ok:5-candidates"));
      assert.ok(md.includes("assets/pixi-gpu-abc.js"));
      assert.ok(md.includes("100"));

      // 8. Exploratory Workloads (Non-Alpha)
      assert.match(md, /## .*Exploratory Workloads \(Non-Alpha\)/i);
      assert.ok(md.includes("100,000") || md.includes("100000"));
      assert.ok(md.includes("1,000,000") || md.includes("1000000"));
      assert.ok(md.includes("48.2"));
      assert.ok(md.includes("142.7"));

      // 9. Reproduction & Maintainer Hardware-Scoring Handoff
      assert.match(md, /## .*Reproduction & Maintainer Hardware-Scoring Handoff/i);
      assert.ok(md.includes("--mode full"));
      assert.ok(md.includes("Ryzen AI MAX+ 395"));
      assert.ok(md.includes("audit.mjs"));
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

interface BenchmarkCliModule {
  parseBenchmarkCliArgs(
    argv: readonly string[],
    env?: Record<string, string | undefined>,
  ): {
    mode: "correctness" | "calibrate" | "quick" | "full";
    outDir: string;
    browsers: readonly string[];
    candidates: readonly string[];
    headed: boolean;
    allowSoftwareDiagnostic: boolean;
    fullRefDir: string | null;
  };
  resolveRunLane(input: {
    mode: string;
    hardwareAccelerationVerified: boolean;
    calibrationPass: boolean;
    requestedLane: "scored" | "warmup" | "diagnostic" | "fallback" | "exploratory";
  }): "scored" | "warmup" | "diagnostic" | "fallback" | "exploratory";
  writeImmutablePlan(outDir: string, plan: Record<string, unknown>): Promise<string>;
  verifyChartAccessibility(session: {
    evaluate: <T, A = unknown>(fn: (arg: A) => T | Promise<T>, arg?: A) => Promise<T>;
    pressKey: (key: string) => Promise<void>;
  }): Promise<{
    pass: boolean;
    failures: readonly string[];
  }>;
  buildCorrectnessScenarios(fullReferenceAvailable: boolean): readonly string[];
  runCorrectnessSuiteForCandidate(
    session: {
      goto(url: string): Promise<void>;
      evaluate<T, A = unknown>(fn: (arg: A) => T | Promise<T>, arg?: A): Promise<T>;
      pressKey(key: string): Promise<void>;
    },
    appUrl: string,
    browserName: string,
    candidateId: string,
    scenarios: readonly string[],
  ): Promise<
    readonly {
      browserName: string;
      candidateId: string;
      scenarioId: string;
      requestedBackend: string;
      activeBackend: string | null;
      supported: boolean;
      unsupportedReason: string | null;
      hardwareAccelerated: boolean | null;
      pass: boolean;
    }[]
  >;
  buildExploratoryPlan(input: {
    mode: string;
    browserName: string;
    candidates: readonly string[];
    activeBackendByCandidate?: Record<
      string,
      { supported?: boolean; activeBackend?: string | null }
    >;
  }): {
    run: boolean;
    dotCounts: readonly number[];
    panZoomFrameCount: number;
    candidates: readonly string[];
  };
}

describe("benchmark runner CLI parsing, immutable plan, and lane guardrails", () => {
  it("parses all S4 CLI flags and auto-detects headed vs headless from DISPLAY/WAYLAND_DISPLAY", async () => {
    const bench = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkCliModule;

    const defaultsNoDisplay = bench.parseBenchmarkCliArgs([], { DISPLAY: "", WAYLAND_DISPLAY: "" });
    assert.equal(defaultsNoDisplay.mode, "full");
    assert.equal(defaultsNoDisplay.headed, false);
    assert.deepEqual(defaultsNoDisplay.browsers, ["chrome", "firefox"]);
    assert.deepEqual(defaultsNoDisplay.candidates, [
      "canvas2d",
      "zrender-canvas",
      "pixi-webgl",
      "pixi-webgl-corrective",
      "pixi-webgpu",
    ]);

    const defaultsWithDisplay = bench.parseBenchmarkCliArgs([], {
      DISPLAY: ":0",
      WAYLAND_DISPLAY: "",
    });
    assert.equal(defaultsWithDisplay.headed, true);

    const custom = bench.parseBenchmarkCliArgs(
      [
        "--mode",
        "quick",
        "--out",
        "/tmp/custom-out",
        "--browsers",
        "chrome",
        "--candidates",
        "canvas2d,pixi-webgl-corrective",
        "--headless",
        "--allow-software-diagnostic",
        "--full-ref-dir",
        "/tmp/full-ref",
      ],
      { DISPLAY: ":0" },
    );
    assert.equal(custom.mode, "quick");
    assert.equal(custom.outDir, "/tmp/custom-out");
    assert.deepEqual(custom.browsers, ["chrome"]);
    assert.deepEqual(custom.candidates, ["canvas2d", "pixi-webgl-corrective"]);
    assert.equal(custom.headed, false);
    assert.equal(custom.allowSoftwareDiagnostic, true);
    assert.equal(custom.fullRefDir, "/tmp/full-ref");
  });

  it("NEVER assigns lane='scored' in quick mode, unverified hardware, or failed calibration", async () => {
    const bench = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkCliModule;

    assert.equal(
      bench.resolveRunLane({
        mode: "full",
        hardwareAccelerationVerified: true,
        calibrationPass: true,
        requestedLane: "scored",
      }),
      "scored",
    );
    assert.equal(
      bench.resolveRunLane({
        mode: "full",
        hardwareAccelerationVerified: false,
        calibrationPass: true,
        requestedLane: "scored",
      }),
      "diagnostic",
    );
    assert.equal(
      bench.resolveRunLane({
        mode: "quick",
        hardwareAccelerationVerified: true,
        calibrationPass: true,
        requestedLane: "scored",
      }),
      "diagnostic",
    );
    assert.equal(
      bench.resolveRunLane({
        mode: "full",
        hardwareAccelerationVerified: true,
        calibrationPass: false,
        requestedLane: "scored",
      }),
      "diagnostic",
    );
  });

  it("writes plan.json exclusively with flag='wx' and refuses to overwrite an existing plan", async () => {
    const bench = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkCliModule;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-plan-wx-"));
    try {
      const hash = await bench.writeImmutablePlan(tmpDir, { schema: "test", ok: true });
      assert.match(hash, /^[a-f0-9]{64}$/);
      await assert.rejects(
        () => bench.writeImmutablePlan(tmpDir, { schema: "test", ok: false }),
        /EEXIST/,
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("verifies dual-chart native <select> accessibility, chart isolation on ArrowDown, selectBlock details, and Escape clear", async () => {
    const bench = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkCliModule;

    // Simulate a stateful browser session where DOM inspection runs in phases
    const makeMockSession = (opts?: { leakToChart1?: boolean; ignoreEscape?: boolean }) => {
      let selected0 = "";
      let selected1 = "";
      let focused = false;
      const keysPressed: string[] = [];

      const snapshot = () => ({
        chart0: {
          hasRoot: true,
          instanceId: "bench-chart-0",
          regionAriaLabel: "Chart 0 (canvas2d / edge-cases)",
          selectId: "bench-chart-0-block-list",
          selectAriaLabel: "Chart 0 (canvas2d / edge-cases) block list",
          hasMatchingLabel: true,
          clearBtnId: "bench-chart-0-clear",
          detailsId: "bench-chart-0-details",
          statusId: "bench-chart-0-status",
          optionCount: 2,
          eligibleBlockCount: 2,
          firstRibbonBlockId: "blk-0",
          datasetId: "edge-cases",
          selectedValue: selected0,
          controllerSelectionBlockId: selected0 || null,
          detailsText: selected0
            ? [
                "Dataset: edge-cases (revision rev-1)",
                `Block: ${selected0}`,
                "Query (0-based half-open): asm-q:chrQ1 [0, 100)",
                "Subject (0-based half-open): asm-s:chrS1 [0, 100)",
                "Orientation: forward",
                "Membership coverage: unavailable",
              ].join("\n")
            : "No block selected. Coordinates are zero-based half-open [start, end).",
          state: "ready",
          selectFocused: focused,
        },
        chart1: {
          hasRoot: true,
          instanceId: "bench-chart-1",
          regionAriaLabel: "Chart 1 (canvas2d / edge-cases)",
          selectId: "bench-chart-1-block-list",
          selectAriaLabel: "Chart 1 (canvas2d / edge-cases) block list",
          hasMatchingLabel: true,
          clearBtnId: "bench-chart-1-clear",
          detailsId: "bench-chart-1-details",
          statusId: "bench-chart-1-status",
          optionCount: 2,
          eligibleBlockCount: 2,
          firstRibbonBlockId: "blk-0",
          datasetId: "edge-cases",
          selectedValue: selected1,
          controllerSelectionBlockId: selected1 || null,
          detailsText: selected1
            ? `Dataset: edge-cases\nBlock: ${selected1}`
            : "No block selected. Coordinates are zero-based half-open [start, end).",
          state: "ready",
          selectFocused: false,
        },
      });

      return {
        keysPressed,
        async evaluate<T, A = unknown>(_fn: (arg: A) => T | Promise<T>, arg?: A): Promise<T> {
          if (arg === "focus-chart-0") {
            focused = true;
          }
          return snapshot() as unknown as T;
        },
        async pressKey(key: string): Promise<void> {
          keysPressed.push(key);
          if (key === "ArrowDown" && focused) {
            selected0 = "blk-0";
            if (opts?.leakToChart1) selected1 = "blk-0";
          } else if (key === "Escape" && focused && !opts?.ignoreEscape) {
            selected0 = "";
          }
        },
      };
    };

    const goodSession = makeMockSession();
    const goodRes = await bench.verifyChartAccessibility(goodSession);
    assert.equal(goodRes.pass, true, JSON.stringify(goodRes.failures));
    assert.deepEqual(goodSession.keysPressed, ["ArrowDown", "Escape"]);

    const leakySession = makeMockSession({ leakToChart1: true });
    const leakyRes = await bench.verifyChartAccessibility(leakySession);
    assert.equal(leakyRes.pass, false);
    assert.ok(leakyRes.failures.some((f) => f.includes("chart-1")));

    const stuckSession = makeMockSession({ ignoreEscape: true });
    const stuckRes = await bench.verifyChartAccessibility(stuckSession);
    assert.equal(stuckRes.pass, false);
    assert.ok(stuckRes.failures.some((f) => f.includes("escape")));
  });

  it("includes all required S2 compact reference scenarios and appends full reference scenarios when available", async () => {
    const bench = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkCliModule;

    const withoutFull = bench.buildCorrectnessScenarios(false);
    assert.ok(withoutFull.includes("ref-compact-eligible-reverse-unequal"));
    assert.ok(withoutFull.includes("ref-compact-scores-overlap"));
    assert.ok(withoutFull.includes("ref-compact-block-only"));
    assert.ok(withoutFull.includes("main-1000"));
    assert.ok(!withoutFull.includes("ref-full-filtered"));
    assert.ok(!withoutFull.includes("ref-full-unfiltered"));

    const withFull = bench.buildCorrectnessScenarios(true);
    assert.ok(withFull.includes("ref-compact-block-only"));
    assert.ok(withFull.includes("ref-full-filtered"));
    assert.ok(withFull.includes("ref-full-unfiltered"));
  });

  it("preserves requestedBackend, activeBackend, supported, unsupportedReason, and hardwareAccelerated in correctness reports", async () => {
    const bench = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkCliModule;

    let callIndex = 0;
    const mockSession = {
      async goto(): Promise<void> {
        callIndex = 0;
      },
      async evaluate<T, A = unknown>(_fn: (arg: A) => T | Promise<T>, arg?: A): Promise<T> {
        callIndex += 1;
        if (callIndex === 1) {
          // mountScene + probes + raster
          return {
            mounted: {
              capabilities0: {
                candidateId: "pixi-webgpu",
                requestedBackend: "pixi-webgpu",
                activeBackend: "canvas2d",
                supported: false,
                unsupportedReason: "WebGPU adapter unavailable",
                hardwareAccelerated: false,
                webglRenderer: null,
                webglVendor: null,
                webgpuAdapterInfo: null,
              },
              status0: {
                activeBackend: "canvas2d",
                datasetId: "empty-dataset",
                eligibleBlockCount: 0,
              },
              status1: {
                activeBackend: "canvas2d",
                datasetId: "empty-dataset",
                eligibleBlockCount: 0,
              },
            },
            probeCount: 0,
            pickingFailures: [],
            raster0: { pass: true, failedNonEdgePixels: 0 },
            exactOk: true,
            datasetId: "empty-dataset",
            blockCount: 0,
            observationCount: 0,
            eligibleBlockCount: 0,
          } as unknown as T;
        }
        if (arg === "inspect") {
          return {
            chart0: {
              hasRoot: true,
              instanceId: "bench-chart-0",
              regionAriaLabel: "Chart 0",
              selectId: "s0",
              selectAriaLabel: "Chart 0 blocks",
              hasMatchingLabel: true,
              clearBtnId: "c0",
              detailsId: "d0",
              statusId: "st0",
              optionCount: 0,
              eligibleBlockCount: 0,
              firstRibbonBlockId: null,
              datasetId: "empty-dataset",
              selectedValue: "",
              controllerSelectionBlockId: null,
              detailsText: "No block selected.",
              state: "ready",
              selectFocused: false,
            },
            chart1: {
              hasRoot: true,
              instanceId: "bench-chart-1",
              regionAriaLabel: "Chart 1",
              selectId: "s1",
              selectAriaLabel: "Chart 1 blocks",
              hasMatchingLabel: true,
              clearBtnId: "c1",
              detailsId: "d1",
              statusId: "st1",
              optionCount: 0,
              eligibleBlockCount: 0,
              firstRibbonBlockId: null,
              datasetId: "empty-dataset",
              selectedValue: "",
              controllerSelectionBlockId: null,
              detailsText: "No block selected.",
              state: "ready",
              selectFocused: false,
            },
          } as unknown as T;
        }
        return undefined as unknown as T;
      },
      async pressKey(): Promise<void> {},
    };

    const reports = await bench.runCorrectnessSuiteForCandidate(
      mockSession,
      "http://127.0.0.1:4173/",
      "chrome",
      "pixi-webgpu",
      ["empty-dataset"],
    );
    assert.equal(reports.length, 1);
    const rep = reports[0]!;
    assert.equal(rep.requestedBackend, "pixi-webgpu");
    assert.equal(rep.activeBackend, "canvas2d");
    assert.equal(rep.supported, false);
    assert.equal(rep.unsupportedReason, "WebGPU adapter unavailable");
    assert.equal(rep.hardwareAccelerated, false);
  });

  it("plans compact exploratory runs (100k dots + 20 pan/zoom frames) on Chrome for supported candidates in quick mode and full 100k/1M + 60 frames in full mode", async () => {
    const bench = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkCliModule;
    const allCandidates = [
      "canvas2d",
      "zrender-canvas",
      "pixi-webgl",
      "pixi-webgl-corrective",
      "pixi-webgpu",
    ];
    const chromeCaps = {
      canvas2d: { supported: true, activeBackend: "canvas2d" },
      "zrender-canvas": { supported: true, activeBackend: "zrender-canvas" },
      "pixi-webgl": { supported: true, activeBackend: "pixi-webgl" },
      "pixi-webgl-corrective": { supported: true, activeBackend: "pixi-webgl-corrective" },
      "pixi-webgpu": { supported: false, activeBackend: "canvas2d" },
    };

    const quickChrome = bench.buildExploratoryPlan({
      mode: "quick",
      browserName: "chrome",
      candidates: allCandidates,
      activeBackendByCandidate: chromeCaps,
    });
    assert.equal(quickChrome.run, true);
    assert.deepEqual(quickChrome.dotCounts, [100_000]);
    assert.equal(quickChrome.panZoomFrameCount, 20);
    assert.deepEqual(quickChrome.candidates, [
      "canvas2d",
      "zrender-canvas",
      "pixi-webgl",
      "pixi-webgl-corrective",
    ]);

    const quickFirefox = bench.buildExploratoryPlan({
      mode: "quick",
      browserName: "firefox",
      candidates: allCandidates,
      activeBackendByCandidate: chromeCaps,
    });
    assert.equal(quickFirefox.run, false);
    assert.deepEqual(quickFirefox.dotCounts, []);
    assert.equal(quickFirefox.panZoomFrameCount, 0);

    const fullChrome = bench.buildExploratoryPlan({
      mode: "full",
      browserName: "chrome",
      candidates: allCandidates,
      activeBackendByCandidate: chromeCaps,
    });
    assert.equal(fullChrome.run, true);
    assert.deepEqual(fullChrome.dotCounts, [100_000, 1_000_000]);
    assert.equal(fullChrome.panZoomFrameCount, 60);
    assert.deepEqual(fullChrome.candidates, [
      "canvas2d",
      "zrender-canvas",
      "pixi-webgl",
      "pixi-webgl-corrective",
    ]);

    const correctnessMode = bench.buildExploratoryPlan({
      mode: "correctness",
      browserName: "chrome",
      candidates: allCandidates,
      activeBackendByCandidate: chromeCaps,
    });
    assert.equal(correctnessMode.run, false);
  });

  it("rejects invalid CLI --browsers/--candidates values and missing flag arguments", async () => {
    const bench = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkCliModule;
    assert.throws(() => bench.parseBenchmarkCliArgs(["--mode"]), /missing value/i);
    assert.throws(() => bench.parseBenchmarkCliArgs(["--browsers", "safari"]), /invalid.*browser/i);
    assert.throws(
      () => bench.parseBenchmarkCliArgs(["--candidates", "canvas2d,bogus-gpu"]),
      /invalid.*candidate/i,
    );
  });

  it("auditor gates on gitDirty, requires non-empty planSha256 & sealed calibration traces, checks per-browser cleanup, and renders S4 resize/matrix/fallback/modality sections", async () => {
    const auditMod = (await import(scriptUrl("audit.mjs"))) as AuditFullModule;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-audit-strict-"));
    try {
      // 1. Dirty git working tree MUST block hardwareBaselineEligible
      const dirtyDir = path.join(tmpDir, "dirty");
      await fs.mkdir(dirtyDir);
      await writeSyntheticEvidenceDir(dirtyDir, { hardwareVerified: true });
      const plan = JSON.parse(await fs.readFile(path.join(dirtyDir, "plan.json"), "utf8")) as {
        manifests: Record<string, { gitDirty: boolean; gitCommit: string }>;
      };
      plan.manifests["chrome"]!.gitDirty = true;
      plan.manifests["chrome"]!.gitCommit = "c6720f6-dirty";
      const dirtyPlanBytes = JSON.stringify(plan, null, 2) + "\n";
      const dirtyPlanSha = crypto.createHash("sha256").update(dirtyPlanBytes).digest("hex");
      await fs.writeFile(path.join(dirtyDir, "plan.json"), dirtyPlanBytes, "utf8");
      const runsFixed =
        (await fs.readFile(path.join(dirtyDir, "runs.jsonl"), "utf8"))
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.stringify({ ...JSON.parse(l), planSha256: dirtyPlanSha }))
          .join("\n") + "\n";
      await fs.writeFile(path.join(dirtyDir, "runs.jsonl"), runsFixed, "utf8");
      const comp = JSON.parse(await fs.readFile(path.join(dirtyDir, "complete.json"), "utf8")) as {
        planSha256: string;
        fileSha256: Record<string, string>;
      };
      comp.planSha256 = dirtyPlanSha;
      comp.fileSha256["plan.json"] = dirtyPlanSha;
      comp.fileSha256["runs.jsonl"] = crypto.createHash("sha256").update(runsFixed).digest("hex");
      await fs.writeFile(
        path.join(dirtyDir, "complete.json"),
        JSON.stringify(comp, null, 2) + "\n",
        "utf8",
      );

      const dirtyAudit = await auditMod.auditEvidenceDirectory(dirtyDir);
      assert.equal(dirtyAudit.hardwareBaselineEligible, false);
      assert.equal(dirtyAudit.decisionStatus, "BLOCKED_ENVIRONMENT");
      assert.ok(dirtyAudit.blockedReasons.some((r) => r.includes("git-dirty")));

      // 2. Omitted complete.planSha256 MUST throw (cannot bypass digest verification!)
      const noPlanShaDir = path.join(tmpDir, "no-plan-sha");
      await fs.mkdir(noPlanShaDir);
      await writeSyntheticEvidenceDir(noPlanShaDir, { hardwareVerified: true });
      const comp2 = JSON.parse(
        await fs.readFile(path.join(noPlanShaDir, "complete.json"), "utf8"),
      ) as Record<string, unknown>;
      delete comp2["planSha256"];
      await fs.writeFile(
        path.join(noPlanShaDir, "complete.json"),
        JSON.stringify(comp2, null, 2) + "\n",
        "utf8",
      );
      await assert.rejects(() => auditMod.auditEvidenceDirectory(noPlanShaDir), /planSha256/i);

      // 3. Unsealed calibration traceRef MUST throw!
      const unsealedCalDir = path.join(tmpDir, "unsealed-cal");
      await fs.mkdir(unsealedCalDir);
      await writeSyntheticEvidenceDir(unsealedCalDir, { hardwareVerified: true });
      const calObj = JSON.parse(
        await fs.readFile(path.join(unsealedCalDir, "calibration.json"), "utf8"),
      ) as { byBrowser: { chrome: { results: Array<{ traceRef: string | null }> } } };
      calObj.byBrowser.chrome.results[0]!.traceRef = "calibration/chrome-delay-0-sample-0.json";
      const calBytes = JSON.stringify(calObj, null, 2) + "\n";
      await fs.writeFile(path.join(unsealedCalDir, "calibration.json"), calBytes, "utf8");
      const comp3 = JSON.parse(
        await fs.readFile(path.join(unsealedCalDir, "complete.json"), "utf8"),
      ) as { fileSha256: Record<string, string> };
      comp3.fileSha256["calibration.json"] = crypto
        .createHash("sha256")
        .update(calBytes)
        .digest("hex");
      await fs.writeFile(
        path.join(unsealedCalDir, "complete.json"),
        JSON.stringify(comp3, null, 2) + "\n",
        "utf8",
      );
      await assert.rejects(() => auditMod.auditEvidenceDirectory(unsealedCalDir), /calibration/i);

      // 4. Rendered report includes separate Pointer/Keyboard/API columns, Resize & Update, and Peak Est. GPU Bytes (main-1000)
      const fullDir = path.join(tmpDir, "full-report");
      await fs.mkdir(fullDir);
      await writeSyntheticEvidenceDir(fullDir, { hardwareVerified: true });
      const fullAudit = await auditMod.auditEvidenceDirectory(fullDir);
      const md = auditMod.renderAuditMarkdown(fullAudit);
      assert.ok(
        md.includes("Pointer Select") &&
          md.includes("Keyboard Select") &&
          md.includes("API Select"),
      );
      assert.ok(md.includes("Resize & Update"));
      assert.ok(md.includes("Peak Est. GPU Bytes (main-1000)"));
      assert.ok(md.includes("Virtual Monitor") && md.includes("Mutter virtual-monitor"));
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
