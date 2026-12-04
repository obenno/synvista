import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { root } from "../scripts/qualification/io.mjs";
import { browserRuntime, playwrightModule } from "../tooling/browser.mjs";
import { completeAttempt, runFinalMatrix } from "../tooling/final-runner.mjs";
import { buildAffectedFiles, diffMeasuredFiles } from "../tooling/freeze.mjs";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

function makeTrialFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "so-revised-runner-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const artifactDir = join(dir, "artifact");
  mkdirSync(artifactDir);
  const candidate = {
    id: "row-control",
    representation: "row",
    reuse: false,
    options: {
      snapshotArrayBuilder: "control",
      resultArrayBuilder: "control",
      numericSource: "rows",
    },
    tasks: ["count"],
    notApplicable: [],
  };
  const sampling = {
    requests: 1,
    warmup: 0,
    individual: 1,
    batches: 1,
    batchSizes: { sparse: 1, medium: 1, broad: 1 },
    diagnostic: 1,
    repeated: 1,
  };
  const expectedCount = { queryFeatures: 1, subjectFeatures: 1, anchorPairs: 1, checksum: 42 };
  const expectedChecksums = { count: 42 };
  const workloads = [
    {
      size: 10000,
      fixtureSha256: "frozen-fixture-sha",
      requestsSha256: "frozen-requests-sha",
      kinds: ["sparse", "medium", "broad"].map((kind) => ({
        kind,
        expected: [{ count: expectedCount, checksums: expectedChecksums }],
      })),
    },
  ];
  const spec = {
    label: "revised runner synthetic trial",
    mode: "trial",
    engine: "node",
    backend: "typescript",
    size: 10000,
    replica: 0,
    position: 0,
    candidate,
    sampling,
    coordinateBatchCapacity: 64,
  };
  const executableSha = sha(readFileSync(process.execPath));
  const protocol = {
    id: "so08-qualified-v1",
    status: "frozen",
    artifactDirectory: artifactDir,
    tarballSha256: "synthetic-tarball-sha",
    engines: ["node", "chromium", "firefox"],
    sizes: [10000, 100000, 1000000],
    replicas: 3,
    versions: { node: process.version },
    executables: { node: { path: process.execPath, sha256: executableSha } },
    workloads,
    schedule: [{ id: "trial-node-10000-typescript-0-row-control", spec }],
  };
  const protocolPath = join(dir, "protocol.json");
  writeFileSync(protocolPath, JSON.stringify(protocol, null, 2) + "\n");
  const protocolHash = sha(readFileSync(protocolPath));
  writeFileSync(`${protocolPath}.sha256`, `${protocolHash}\n`);

  function buildResult({
    executableSha256 = executableSha,
    fixtureSha256 = "frozen-fixture-sha",
    checksum = 42,
    specFile,
  }) {
    const references = ["sparse", "medium", "broad"].map((kind) => ({
      kind,
      outputs: [{ count: expectedCount, checksums: { count: checksum } }],
    }));
    const cells = ["sparse", "medium", "broad"].map((kind) => ({
      kind,
      task: "count",
      individual: [{ request: 0, queryPlusConsumerMs: 1.5, checksum }],
      batches: [{ operations: 1, elapsedMs: 1.5, checksums: [checksum] }],
      diagnostics: [{ request: 0, queryWallMs: 0.5, checksum }],
      repeatedExistingSelection: [{ consumerMs: 0.2, checksum }],
    }));
    return {
      spec,
      specSha256: sha(readFileSync(specFile)),
      runtime: {
        identity: {
          engine: "node",
          version: process.version,
          executableSha256,
        },
        result: {
          candidate,
          size: 10000,
          workloadIdentity: {
            fixtureSha256,
            requestsSha256: "frozen-requests-sha",
          },
          references,
          cells,
        },
      },
    };
  }

  return { dir, protocol, protocolPath, protocolHash, spec, buildResult };
}

test("revised runner does not write completed.json on failed identity verification and resumes cleanly", async (t) => {
  const fixture = makeTrialFixture(t);
  const out = join(fixture.dir, "out-identity");
  let calls = 0;
  const deps = {
    verifyProtocol: () => fixture.protocol,
    executeWorker: ({ specFile, resultFile }) => {
      calls++;
      const payload = fixture.buildResult({
        specFile,
        executableSha256:
          calls === 1 ? "wrong-executable-sha" : fixture.protocol.executables.node.sha256,
      });
      writeFileSync(resultFile, JSON.stringify(payload, null, 2) + "\n");
      return { argv: [process.execPath, "synthetic-worker"], command: { status: 0, signal: null } };
    },
  };

  await assert.rejects(
    () => runFinalMatrix(["--protocol", fixture.protocolPath, "--out", out], deps),
    /wrong-executable-sha/,
  );

  const attempt0 = join(out, "trial-node-10000-typescript-0-row-control");
  assert.equal(existsSync(attempt0), true);
  assert.equal(existsSync(join(attempt0, "result.json")), true);
  assert.equal(existsSync(join(attempt0, "completed.json")), false);
  assert.equal(existsSync(join(out, "runner.lock")), false);

  const accepted = await runFinalMatrix(
    ["--protocol", fixture.protocolPath, "--out", out, "--resume"],
    deps,
  );
  assert.equal(calls, 2);
  assert.equal(accepted.count, 1);
  assert.equal(existsSync(join(attempt0, "completed.json")), false);
  const attempt1 = `${attempt0}.attempt-1`;
  assert.equal(existsSync(join(attempt1, "completed.json")), true);

  // Subsequent resume reuses the verified completion without running the worker again.
  await runFinalMatrix(["--protocol", fixture.protocolPath, "--out", out, "--resume"], deps);
  assert.equal(calls, 2);
});

test("completeAttempt rejects frozen trial checksum mismatch before writing completed.json", (t) => {
  const fixture = makeTrialFixture(t);
  const attemptDir = join(fixture.dir, "attempt-checksum");
  mkdirSync(attemptDir);
  const specFile = join(attemptDir, "spec.json");
  writeFileSync(specFile, JSON.stringify(fixture.spec, null, 2) + "\n");
  writeFileSync(
    join(attemptDir, "result.json"),
    JSON.stringify(fixture.buildResult({ specFile, checksum: 999 }), null, 2) + "\n",
  );
  writeFileSync(join(attemptDir, "command.json"), JSON.stringify({ status: 0 }) + "\n");
  writeFileSync(join(attemptDir, "stdout.txt"), "");
  writeFileSync(join(attemptDir, "stderr.txt"), "");

  assert.throws(
    () =>
      completeAttempt(
        attemptDir,
        fixture.protocol.schedule[0],
        fixture.protocol,
        fixture.protocolHash,
      ),
    /999/,
  );
  assert.equal(existsSync(join(attemptDir, "completed.json")), false);
});

function createFakePlaywright({
  browserCloseError = null,
  onGoto = () => {},
  triggerResponse = null,
} = {}) {
  const state = {
    browserClosed: false,
    serverClosed: false,
    webClosed: false,
    listeners: new Map(),
  };
  const page = {
    on(event, handler) {
      state.listeners.set(event, handler);
    },
    async goto(url) {
      onGoto(url);
      if (triggerResponse) {
        const responseHandler = state.listeners.get("response");
        if (responseHandler) responseHandler(triggerResponse);
      }
    },
    async evaluate() {
      return { ua: "fake-ua", crossOriginIsolated: true, timeOrigin: 1 };
    },
  };
  const browser = {
    version: () => "1.0.0-fake",
    async newContext() {
      return {
        async newPage() {
          return page;
        },
      };
    },
    async close() {
      state.browserClosed = true;
      if (browserCloseError) throw browserCloseError;
    },
  };
  const server = {
    wsEndpoint: () => "ws://127.0.0.1:1234",
    process: () => ({ spawnfile: "/fake/browser", spawnargs: ["--headless"], pid: 4242 }),
    async close() {
      state.serverClosed = true;
    },
  };
  const playwright = {
    chromium: {
      async launchServer() {
        return server;
      },
      async connect() {
        return browser;
      },
    },
  };
  const serveDirectory = async () => ({
    url: "http://127.0.0.1:4321",
    async close() {
      state.webClosed = true;
    },
  });
  return { state, playwright, serveDirectory };
}

test("revised browserRuntime stops launchAndPageMs before hashing the browser executable", async () => {
  let clock = 100;
  const order = [];
  const { state, playwright, serveDirectory } = createFakePlaywright({
    onGoto() {
      order.push("goto");
      clock += 25;
    },
  });

  const receipt = await browserRuntime("chromium", "/unused", async () => "ok", {
    loadPlaywright: async () => playwright,
    serveDirectory,
    now: () => clock,
    hashExecutable(path) {
      order.push(`hash:${path}`);
      clock += 500;
      return "hashed-exec";
    },
  });

  assert.deepEqual(order, ["goto", "hash:/fake/browser"]);
  assert.equal(receipt.identity.launchAndPageMs, 25);
  assert.equal(receipt.identity.executableSha256, "hashed-exec");
  assert.equal(state.browserClosed, true);
  assert.equal(state.serverClosed, true);
  assert.equal(state.webClosed, true);
});

test("revised browserRuntime closes server and web even when browser.close() throws", async () => {
  const { state, playwright, serveDirectory } = createFakePlaywright({
    browserCloseError: new Error("browser close exploded"),
  });

  await assert.rejects(
    () =>
      browserRuntime("chromium", "/unused", async () => "ok", {
        loadPlaywright: async () => playwright,
        serveDirectory,
        hashExecutable: () => "hashed-exec",
      }),
    /browser close exploded/,
  );

  assert.equal(state.browserClosed, true);
  assert.equal(state.serverClosed, true);
  assert.equal(state.webClosed, true);
});

test("revised browserRuntime catches response.body() rejections without unhandledRejection", async (t) => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  t.after(() => process.off("unhandledRejection", onUnhandled));

  const failingResponse = {
    url: () => "http://127.0.0.1:4321/pkg/dist/index.js",
    status: () => 200,
    request: () => ({ resourceType: () => "script" }),
    async body() {
      throw new Error("protocol body unavailable");
    },
  };

  const { state, playwright, serveDirectory } = createFakePlaywright({
    triggerResponse: failingResponse,
  });

  let caught;
  try {
    await browserRuntime("chromium", "/unused", async () => "ok", {
      loadPlaywright: async () => playwright,
      serveDirectory,
      hashExecutable: () => "hashed-exec",
    });
  } catch (error) {
    caught = error;
  }

  await new Promise((resolveTick) => setImmediate(resolveTick));
  assert(caught, "browserRuntime must reject when response.body() fails");
  assert.deepEqual(unhandled, []);
  assert.equal(caught.runtimeReceipt.failures.length, 1);
  assert.match(caught.runtimeReceipt.failures[0].failure.errorText, /protocol body unavailable/);
  assert.equal(state.browserClosed, true);
  assert.equal(state.serverClosed, true);
  assert.equal(state.webClosed, true);
});

test("revised browserRuntime resolves default playwrightModule relative to repository root", () => {
  if (!process.env.PLAYWRIGHT_MODULE) {
    assert.equal(playwrightModule, resolve(root, "../../node_modules/playwright/index.mjs"));
  }
});

test("revised freeze diffMeasuredFiles handles newly added measured files without throwing", () => {
  const previous = [
    { path: "src/index.ts", bytes: 10, sha256: "aaa" },
    { path: "src/rows.ts", bytes: 20, sha256: "bbb" },
  ];
  const current = [
    { path: "src/index.ts", bytes: 10, sha256: "aaa" },
    { path: "src/rows.ts", bytes: 25, sha256: "ccc" },
    { path: "src/new-module.ts", bytes: 42, sha256: "ddd" },
  ];

  const changed = diffMeasuredFiles(current, previous);
  assert.deepEqual(
    changed.map((f) => f.path),
    ["src/rows.ts", "src/new-module.ts"],
  );

  const affected = buildAffectedFiles(current, previous);
  assert.deepEqual(affected, [
    {
      path: "src/rows.ts",
      previous: previous[1],
      frozen: current[1],
    },
    {
      path: "src/new-module.ts",
      previous: null,
      frozen: current[2],
    },
  ]);
});
