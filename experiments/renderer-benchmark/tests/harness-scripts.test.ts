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
    maxUncertaintyMs: number;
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
    assert.ok(passing.maxUncertaintyMs <= 20);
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
  buildChromeLaunchArgs(options: { headless: boolean }): {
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
  });
});

interface EnvManifestModule {
  isSoftwareRenderer(renderer: string | null | undefined): boolean;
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
      displayResolution: "1920x1080",
      displayRefreshHz: 60,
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

  for (const browserName of browsers) {
    for (const candidateId of candidates) {
      const ov = options.candidateOverrides?.[candidateId] ?? {};
      const firstDisplayBase = ov.firstDisplayMs ?? 250;

      // 30 fresh-instance first-display runs
      for (let i = 0; i < 30; i++) {
        runLines.push(
          JSON.stringify({
            planSha256,
            browserName,
            runId: `${browserName}-${candidateId}-fd-${i}`,
            timestampUtc: "2026-12-06T03:01:00.000Z",
            candidateId,
            scenarioId: "main-1000",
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

      // 5 independent interaction runs (200 hover, 100 pointer, 100 keyboard, 100 api)
      for (let r = 0; r < 5; r++) {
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
    results: candidates.map((candidateId) => ({
      candidateId,
      cycles: 100,
      leaked: false,
      initialCounts: { canvases: 0, listeners: 0, observers: 0 },
      finalCounts: { canvases: 0, listeners: 0, observers: 0 },
      heapSamplesBytes: [30_000_000, 30_100_000],
    })),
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
});
