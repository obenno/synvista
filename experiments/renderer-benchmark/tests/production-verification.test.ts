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

interface BenchmarkScriptModule {
  parseBenchmarkCliArgs(
    argv: readonly string[],
    env?: Record<string, string | undefined>,
  ): {
    help: boolean;
    mode?: string;
    outDir?: string;
    browsers?: string[];
    candidates?: string[];
    headed?: boolean;
    production?: boolean;
  };
  buildExploratoryPlan(input: {
    mode: string;
    browserName: string;
    candidates: readonly string[];
    activeBackendByCandidate?: Record<string, { supported: boolean; activeBackend: string | null }>;
    production?: boolean;
  }): {
    run: boolean;
    dotCounts: number[];
    panZoomFrameCount: number;
    candidates: string[];
  };
  verifyChartAccessibility(
    session: {
      evaluate: (fn: unknown, arg?: unknown) => Promise<unknown>;
      pressKey: (key: string) => Promise<void>;
    },
    options?: { production?: boolean },
  ): Promise<{ pass: boolean; failures: string[] }>;
}

interface NativeFunctionalModule {
  parseNativeFunctionalCliArgs(
    argv: readonly string[],
    env?: Record<string, string | undefined>,
  ): {
    help: boolean;
    browsers?: string[];
    outDir?: string;
    headed?: boolean;
  };
  summarizeNativeFunctionalReport(input: {
    browsers: Record<
      string,
      {
        ok: boolean;
        demo: { pass: boolean };
        packedConsumer: { pass: boolean };
        gpuRecoveryAndIsolation: { pass: boolean };
      }
    >;
    requestedBrowsers: readonly string[];
  }): {
    overallPass: boolean;
    passedBrowsers: string[];
    failedBrowsers: string[];
    failures: string[];
  };
  sealNativeFunctionalEvidence(
    outDir: string,
    report: Record<string, unknown>,
  ): Promise<{
    reportPath: string;
    completePath: string;
    reportSha256: string;
  }>;
  runNativeFunctionalBrowsers(input: {
    browsers: readonly string[];
    openBrowser: (browserName: string) => Promise<{
      ok: boolean;
      error?: string;
      blockedReason?: string;
      browserInfo?: Record<string, unknown> | null;
      close?: () => Promise<void>;
    }>;
    verifyBrowser: (
      session: {
        ok: boolean;
        browserInfo?: Record<string, unknown> | null;
        close?: () => Promise<void>;
      },
      browserName: string,
    ) => Promise<{
      demo: { pass: boolean; failures?: string[] };
      packedConsumer: { pass: boolean; failures?: string[] };
      gpuRecoveryAndIsolation: { pass: boolean; failures?: string[] };
    }>;
  }): Promise<{
    browserResults: Record<
      string,
      {
        ok: boolean;
        error?: string;
        demo: { pass: boolean };
        packedConsumer: { pass: boolean };
        gpuRecoveryAndIsolation: { pass: boolean };
      }
    >;
    summary: {
      overallPass: boolean;
      passedBrowsers: string[];
      failedBrowsers: string[];
      failures: string[];
    };
  }>;
}

describe("T13 production benchmark CLI & accessibility contracts", () => {
  it("parses --production flag cleanly without altering T08 defaults", async () => {
    const mod = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkScriptModule;

    const t08Default = mod.parseBenchmarkCliArgs([], { WAYLAND_DISPLAY: "wayland-0" });
    assert.equal(t08Default.production, false);
    assert.deepEqual(t08Default.candidates, [
      "canvas2d",
      "zrender-canvas",
      "pixi-webgl",
      "pixi-webgl-corrective",
      "pixi-webgpu",
    ]);

    const prodDefault = mod.parseBenchmarkCliArgs(["--production", "--mode", "quick"], {
      WAYLAND_DISPLAY: "wayland-0",
    });
    assert.equal(prodDefault.production, true);
    assert.deepEqual(prodDefault.candidates, ["pixi-webgl"]);

    const prodBoth = mod.parseBenchmarkCliArgs(
      ["--production", "--candidates", "pixi-webgl,canvas2d"],
      {},
    );
    assert.equal(prodBoth.production, true);
    assert.deepEqual(prodBoth.candidates, ["pixi-webgl", "canvas2d"]);

    assert.throws(
      () => mod.parseBenchmarkCliArgs(["--production", "--candidates", "pixi-webgl-corrective"]),
      /Invalid production candidate/,
    );
    assert.throws(
      () => mod.parseBenchmarkCliArgs(["--production", "--candidates", "zrender-canvas"]),
      /Invalid production candidate/,
    );
  });

  it("skips exploratory dots/pan-zoom in --production mode while preserving T08 exploratory plans", async () => {
    const mod = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkScriptModule;

    const prodPlan = mod.buildExploratoryPlan({
      mode: "full",
      browserName: "chrome",
      candidates: ["pixi-webgl"],
      activeBackendByCandidate: {
        "pixi-webgl": { supported: true, activeBackend: "pixi-webgl" },
      },
      production: true,
    });
    assert.equal(prodPlan.run, false);
    assert.deepEqual(prodPlan.dotCounts, []);
    assert.equal(prodPlan.panZoomFrameCount, 0);

    const t08Plan = mod.buildExploratoryPlan({
      mode: "full",
      browserName: "chrome",
      candidates: ["pixi-webgl-corrective"],
      activeBackendByCandidate: {
        "pixi-webgl-corrective": { supported: true, activeBackend: "pixi-webgl-corrective" },
      },
      production: false,
    });
    assert.equal(t08Plan.run, true);
    assert.deepEqual(t08Plan.dotCounts, [100_000, 1_000_000]);
  });

  it("checks production 'zero-based half-open' wording when production=true and preserves T08 wording when false", async () => {
    const mod = (await import(scriptUrl("benchmark.mjs"))) as BenchmarkScriptModule;

    const makeMockSession = (coordPhrase: string) => {
      let step = 0;
      return {
        async evaluate(_fn: unknown, act?: unknown) {
          step++;
          const focused = act === "focus-chart-0" || step >= 3;
          const selected = step === 3;
          return {
            chart0: {
              hasRoot: true,
              instanceId: "synvista-chart-1",
              regionAriaLabel: "Chart 0",
              selectId: "synvista-chart-1-block-list",
              selectAriaLabel: "Chart 0 block list",
              hasMatchingLabel: true,
              clearBtnId: "synvista-chart-1-clear",
              detailsId: "synvista-chart-1-details",
              statusId: "synvista-chart-1-status",
              optionCount: 2,
              eligibleBlockCount: 2,
              firstRibbonBlockId: "b1",
              datasetId: "ds-1",
              selectedValue: selected ? "b1" : "",
              controllerSelectionBlockId: selected ? "b1" : null,
              detailsText: selected
                ? [
                    "Dataset: ds-1 (revision r1)",
                    "Block: b1",
                    `Query (${coordPhrase}): aq:q1 [0, 10)`,
                    `Subject (${coordPhrase}): as:s1 [0, 10)`,
                    "Orientation: forward",
                    "Membership coverage: complete",
                  ].join("\n")
                : "No block selected.",
              state: "ready",
              selectFocused: focused,
            },
            chart1: {
              hasRoot: true,
              instanceId: "synvista-chart-2",
              regionAriaLabel: "Chart 1",
              selectId: "synvista-chart-2-block-list",
              selectAriaLabel: "Chart 1 block list",
              hasMatchingLabel: true,
              clearBtnId: "synvista-chart-2-clear",
              detailsId: "synvista-chart-2-details",
              statusId: "synvista-chart-2-status",
              optionCount: 2,
              eligibleBlockCount: 2,
              firstRibbonBlockId: "b1",
              datasetId: "ds-1",
              selectedValue: "",
              controllerSelectionBlockId: null,
              detailsText: "No block selected.",
              state: "ready",
              selectFocused: false,
            },
          };
        },
        async pressKey() {},
      };
    };

    const prodPass = await mod.verifyChartAccessibility(makeMockSession("zero-based half-open"), {
      production: true,
    });
    assert.equal(
      prodPass.pass,
      true,
      `Expected production a11y pass, got ${prodPass.failures.join(",")}`,
    );

    const prodFailOnLegacyText = await mod.verifyChartAccessibility(
      makeMockSession("0-based half-open"),
      { production: true },
    );
    assert.equal(prodFailOnLegacyText.pass, false);

    const t08Pass = await mod.verifyChartAccessibility(makeMockSession("0-based half-open"), {
      production: false,
    });
    assert.equal(t08Pass.pass, true);
  });
});

describe("T13 native branded browser functional verification helpers", () => {
  it("parses CLI arguments and rejects invalid browsers or unknown flags", async () => {
    const mod = (await import(scriptUrl("t13-native-functional.mjs"))) as NativeFunctionalModule;

    const defaults = mod.parseNativeFunctionalCliArgs([], { WAYLAND_DISPLAY: "wayland-0" });
    assert.equal(defaults.help, false);
    assert.deepEqual(defaults.browsers, ["chrome", "firefox"]);
    assert.equal(defaults.headed, true);

    const custom = mod.parseNativeFunctionalCliArgs(
      ["--browsers", "chrome", "--out", "/tmp/t13-func-out", "--headless"],
      {},
    );
    assert.deepEqual(custom.browsers, ["chrome"]);
    assert.equal(custom.outDir, path.resolve("/tmp/t13-func-out"));
    assert.equal(custom.headed, false);

    assert.throws(
      () => mod.parseNativeFunctionalCliArgs(["--browsers", "safari"]),
      /Invalid browser/,
    );
    assert.throws(() => mod.parseNativeFunctionalCliArgs(["--bogus"]), /Unknown CLI argument/);
  });

  it("summarizes results strictly and seals SHA-256 evidence files", async () => {
    const mod = (await import(scriptUrl("t13-native-functional.mjs"))) as NativeFunctionalModule;

    const passing = mod.summarizeNativeFunctionalReport({
      requestedBrowsers: ["chrome", "firefox"],
      browsers: {
        chrome: {
          ok: true,
          demo: { pass: true },
          packedConsumer: { pass: true },
          gpuRecoveryAndIsolation: { pass: true },
        },
        firefox: {
          ok: true,
          demo: { pass: true },
          packedConsumer: { pass: true },
          gpuRecoveryAndIsolation: { pass: true },
        },
      },
    });
    assert.equal(passing.overallPass, true);
    assert.deepEqual(passing.passedBrowsers, ["chrome", "firefox"]);
    assert.deepEqual(passing.failedBrowsers, []);

    const partialFail = mod.summarizeNativeFunctionalReport({
      requestedBrowsers: ["chrome", "firefox"],
      browsers: {
        chrome: {
          ok: true,
          demo: { pass: true },
          packedConsumer: { pass: true },
          gpuRecoveryAndIsolation: { pass: true },
        },
        firefox: {
          ok: true,
          demo: { pass: true },
          packedConsumer: { pass: false },
          gpuRecoveryAndIsolation: { pass: true },
        },
      },
    });
    assert.equal(partialFail.overallPass, false);
    assert.deepEqual(partialFail.passedBrowsers, ["chrome"]);
    assert.deepEqual(partialFail.failedBrowsers, ["firefox"]);
    assert.ok(partialFail.failures.some((f) => f.includes("firefox:packedConsumer")));

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-t13-seal-test-"));
    try {
      const sealed = await mod.sealNativeFunctionalEvidence(tmpDir, {
        schema: "synvista-t13-native-functional/1",
        overallPass: true,
      });
      const reportBytes = await fs.readFile(sealed.reportPath);
      const expectedSha = crypto.createHash("sha256").update(reportBytes).digest("hex");
      assert.equal(sealed.reportSha256, expectedSha);
      const complete = JSON.parse(await fs.readFile(sealed.completePath, "utf8")) as {
        fileSha256: Record<string, string>;
      };
      assert.equal(complete.fileSha256["report.json"], expectedSha);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("isolates uncaught per-browser exceptions, runs remaining browsers, closes sessions, and seals overallPass=false (B10)", async () => {
    const mod = (await import(scriptUrl("t13-native-functional.mjs"))) as NativeFunctionalModule;

    const visited: string[] = [];
    const closed: string[] = [];

    const { browserResults, summary } = await mod.runNativeFunctionalBrowsers({
      browsers: ["chrome", "firefox"],
      async openBrowser(browserName) {
        visited.push(`open:${browserName}`);
        return {
          ok: true,
          browserInfo: { name: browserName },
          async close() {
            closed.push(browserName);
          },
        };
      },
      async verifyBrowser(_session, browserName) {
        visited.push(`verify:${browserName}`);
        if (browserName === "chrome") {
          throw new Error("CDP Runtime.evaluate timed out");
        }
        return {
          demo: { pass: true, failures: [] },
          packedConsumer: { pass: true, failures: [] },
          gpuRecoveryAndIsolation: { pass: true, failures: [] },
        };
      },
    });

    assert.deepEqual(visited, ["open:chrome", "verify:chrome", "open:firefox", "verify:firefox"]);
    assert.deepEqual(closed, ["chrome", "firefox"]);
    assert.equal(browserResults.chrome?.ok, false);
    assert.match(browserResults.chrome?.error ?? "", /CDP Runtime\.evaluate timed out/);
    assert.equal(browserResults.firefox?.ok, true);
    assert.equal(summary.overallPass, false);
    assert.deepEqual(summary.failedBrowsers, ["chrome"]);
    assert.deepEqual(summary.passedBrowsers, ["firefox"]);

    // Verify openBrowser throwing is also isolated
    const openThrowRes = await mod.runNativeFunctionalBrowsers({
      browsers: ["chrome", "firefox"],
      async openBrowser(browserName) {
        if (browserName === "chrome") {
          throw new Error("Chrome launch crashed");
        }
        return {
          ok: true,
          browserInfo: { name: browserName },
          async close() {},
        };
      },
      async verifyBrowser() {
        return {
          demo: { pass: true, failures: [] },
          packedConsumer: { pass: true, failures: [] },
          gpuRecoveryAndIsolation: { pass: true, failures: [] },
        };
      },
    });
    assert.equal(openThrowRes.browserResults.chrome?.ok, false);
    assert.match(openThrowRes.browserResults.chrome?.error ?? "", /Chrome launch crashed/);
    assert.equal(openThrowRes.browserResults.firefox?.ok, true);
    assert.equal(openThrowRes.summary.overallPass, false);

    // Verify failure report still seals cleanly with overallPass=false
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-t13-b10-seal-"));
    try {
      const sealed = await mod.sealNativeFunctionalEvidence(tmpDir, {
        schema: "synvista-t13-native-functional/1",
        overallPass: summary.overallPass,
        summary,
        browsers: browserResults,
      });
      const written = JSON.parse(await fs.readFile(sealed.reportPath, "utf8")) as {
        overallPass: boolean;
        browsers: Record<string, { ok: boolean; error?: string }>;
      };
      assert.equal(written.overallPass, false);
      assert.equal(written.browsers.chrome?.ok, false);
      assert.equal(written.browsers.firefox?.ok, true);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
