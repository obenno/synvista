import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, readlink, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { treeSample } from "../../core-ownership/scripts/resource-observer.mjs";

export const chromeOptions = {
  host: "127.0.0.1",
  headless: true,
  chromiumSandbox: true,
  timeout: 30_000,
};
export const checkpoints = ["module-ready", "input-ready", "prepared-settled", "released-settled"];
export const intervalMs = 100;

export async function runBrowser({ chrome, scenario, lane, assets, qualifiedPaths }) {
  const requested = new Set();
  const server = createServer((request, response) => {
    const path = request.url;
    if (request.method !== "GET" || !assets.has(path)) return response.writeHead(404).end();
    requested.add(path);
    response.writeHead(200, {
      "Content-Type":
        path === "/"
          ? "text/html"
          : path.endsWith(".wasm")
            ? "application/wasm"
            : "text/javascript",
      "Cache-Control": "no-store",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    response.end(assets.get(path));
  });
  server.listen(0, "127.0.0.1");
  let chromeServer, timeout, stopSampling;
  try {
    await once(server, "listening");
    const url = `http://127.0.0.1:${server.address().port}/`;
    chromeServer = await chromium.launchServer({
      ...chromeOptions,
      executablePath: chrome.executable,
    });
    const child = chromeServer.process();
    const pid = child.pid;
    const executable = await readlink(`/proc/${pid}/exe`);
    assert.equal(await realpath(executable), chrome.executable);
    const command = (await readFile(`/proc/${pid}/cmdline`, "utf8")).split("\0").filter(Boolean);
    const profile = command.find((part) => part.startsWith("--user-data-dir="))?.split("=")[1];
    assert(profile, "Browser missing fresh-profile argument");
    const browser = await chromium.connect(chromeServer.wsEndpoint());
    const version = browser.version();
    assert.equal(version, chrome.version);
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const samples = [];
    const started = performance.now();
    let timerChain = Promise.resolve();
    if (scenario === "rss") {
      // Serialize scans, and hold the page at each explicit boundary until the scan finishes.
      const enqueue = (label, required = false) => {
        const pending = timerChain.then(async () => {
          const start = performance.now() - started;
          const processes = await treeSample(pid);
          const end = performance.now() - started;
          const rootSeen = processes.some((process) => process.pid === pid);
          if (required) assert(rootSeen, `Chrome root missing at ${label}`);
          samples.push({
            label,
            startMs: start,
            endMs: end,
            rssBytes: rootSeen
              ? processes.reduce((sum, process) => sum + process.rssBytes, 0)
              : null,
            processes: processes.length,
          });
        });
        timerChain = pending.catch(() => {});
        return pending;
      };
      let finished = false;
      let periodic;
      const samplePeriodically = async () => {
        while (!finished) {
          await delay(intervalMs);
          if (!finished) await enqueue("periodic");
        }
      };
      // Checkpoint calls come only from the benchmark page in this fresh browser.
      let next = 0;
      stopSampling = async () => {
        finished = true;
        await periodic;
        await timerChain;
      };
      await page.exposeFunction("sampleBrowser", async (label) => {
        assert.equal(label, checkpoints[next++], "Unexpected memory boundary");
        if (label === "prepared-settled") finished = true;
        await enqueue(label, true);
        if (label === "input-ready") periodic = samplePeriodically();
      });
    }
    await page.goto(url, { timeout: 20_000 });
    assert(
      await page.evaluate(() => typeof globalThis.runBrief === "function"),
      "Harness page failed to load",
    );
    const userAgent = await page.evaluate(() => navigator.userAgent);
    assert.match(userAgent, /Linux .*HeadlessChrome\//);
    const result = await Promise.race([
      page.evaluate((args) => globalThis.runBrief(args), { ...lane, scenario }),
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Browser lane timed out after 120 seconds")),
          120_000,
        );
      }),
    ]);
    if (stopSampling) {
      await stopSampling();
      assert.deepEqual(
        samples.filter(({ label }) => label !== "periodic").map(({ label }) => label),
        checkpoints,
      );
    }
    for (const path of qualifiedPaths)
      assert(requested.has(path), `Qualified asset was not requested: ${path}`);
    return {
      browser: { pid, version, executable, profile, userAgent, command },
      requested: [...requested].sort(),
      ...result,
      ...(stopSampling && { samples }),
    };
  } finally {
    clearTimeout(timeout);
    try {
      if (stopSampling) await stopSampling();
    } finally {
      try {
        if (chromeServer) await chromeServer.close();
      } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    }
  }
}
