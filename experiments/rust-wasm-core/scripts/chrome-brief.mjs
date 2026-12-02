import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { availableParallelism, cpus, loadavg, platform, release, tmpdir, totalmem } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  generateDataset,
  generateRequests,
  inventory,
} from "../../core-ownership/consumers/generate.mjs";
import { expectedFingerprint } from "../../core-ownership/consumers/replay.mjs";
import { chromeOptions, checkpoints, intervalMs, runBrowser } from "./chrome-brief-browser.mjs";
import { packedInputs, fileSha256, sha256 } from "./chrome-brief-inputs.mjs";
import { pairSchedule, readLatencyPairs, workloadPlan } from "./chrome-brief-plan.mjs";

const [receiptArg, receiptHash, outputArg, mode] = process.argv.slice(2);
assert(
  receiptArg &&
    /^[a-f0-9]{64}$/.test(receiptHash ?? "") &&
    outputArg &&
    [undefined, "--smoke"].includes(mode) &&
    process.argv.length <= 6,
  "Usage: chrome-brief.mjs <#35 receipt.json> <receipt SHA-256> <new evidence directory> [--smoke]",
);
assert.equal(platform(), "linux");
const smoke = mode === "--smoke";
const receiptPath = resolve(receiptArg);
const repo = await realpath(fileURLToPath(new URL("../../../", import.meta.url)));
const git = (...args) =>
  execFileSync("git", ["--no-replace-objects", ...args], { cwd: repo, encoding: "utf8" }).trim();
const source = git("rev-parse", "HEAD");
const integration = "bb777cfa576b05e307f740d64ea93d56b409353e"; // #35 qualification merge
git("merge-base", "--is-ancestor", integration, source);
const assertClean = () => {
  assert.equal(git("rev-parse", "HEAD"), source, "Harness source changed mid-run");
  if (!smoke)
    assert.equal(git("status", "--porcelain"), "", "Use a clean harness commit for comparison");
};
assertClean();
const destination = resolve(outputArg);
const output = join(await realpath(dirname(destination)), basename(destination));
const repoPath = relative(repo, output);
if (repoPath && repoPath !== ".." && !repoPath.startsWith("../")) {
  try {
    git("check-ignore", "--quiet", "--", `${repoPath}/`);
  } catch (error) {
    if (error.status !== 1) throw error;
    throw new Error("Evidence destination must be outside the checkout or Git-ignored");
  }
}
const playwright = JSON.parse(
  await readFile(new URL("../../../node_modules/playwright/package.json", import.meta.url), "utf8"),
).version;
const harnessPaths = [
  "rust-wasm-core/scripts/chrome-brief-page.mjs",
  "rust-wasm-core/scripts/chrome-brief-session.mjs",
  "rust-wasm-core/scripts/chrome-brief-verify.mjs",
  ...[
    "assert",
    "benchmark-input",
    "browser-identity",
    "capacity-oracle",
    "generate",
    "revisions",
    "session-contract",
    "sessions",
  ].map((file) => `core-ownership/consumers/${file}.mjs`),
  "core-ownership/test/oracle.mjs",
  "core-ownership/test/session-oracle.mjs",
];
const pagePath = `/${harnessPaths[0]}`;
const html = `<!doctype html><meta charset="utf-8"><title>SynVista CO-C Chrome</title>
<script type="importmap">{"imports":{"@noble/hashes/sha2.js":"/node_modules/@noble/hashes/sha2.js"}}</script>
<script type="module" src="${pagePath}"></script>`;
const assetInventory = (assets) =>
  Object.fromEntries([...assets].map(([path, body]) => [path, sha256(body)]));
const json = (value) => JSON.stringify(value, null, 2) + "\n";

await mkdir(output);
const scratch = await mkdtemp(join(tmpdir(), "synvista-co36-"));
let complete = false;
try {
  const { chrome, qualification, installCommand, archives } = await packedInputs(
    receiptPath,
    receiptHash,
    scratch,
  );
  git("merge-base", "--is-ancestor", qualification.source, source);
  git(
    "diff",
    "--exit-code",
    archives.ts.identity.source,
    source,
    "--",
    "experiments/core-ownership",
  );
  git(
    "diff",
    "--exit-code",
    archives.rust.identity.source,
    source,
    "--",
    ...["rust", "src", "contract", "Cargo.lock", "Cargo.toml"].map(
      (path) => `experiments/rust-wasm-core/${path}`,
    ),
  );

  const common = new Map([["/", Buffer.from(html)]]);
  for (const path of harnessPaths)
    common.set(`/${path}`, await readFile(join(repo, "experiments", path)));
  const latency = smoke ? pairSchedule().slice(0, 1) : pairSchedule();
  const rss = latency.slice(0, 5);
  const workload = workloadPlan(smoke);
  const { features } = workload;
  const identity = (value) => {
    const text = JSON.stringify(value);
    return { sha256: sha256(text), bytes: Buffer.byteLength(text) };
  };
  const inputs = Object.fromEntries(
    [...new Set(latency.map(({ seed }) => seed))].map((seed) => {
      const data = generateDataset({ seed, profile: "balanced", features });
      return [
        seed,
        {
          dataset: identity(data),
          requests: identity(generateRequests(data)),
          counts: inventory(data),
          fingerprint: expectedFingerprint(data),
        },
      ];
    }),
  );
  const plan = {
    schema: "synvista-co-c-chrome-brief/1",
    createdAt: new Date().toISOString(),
    source,
    integration,
    smoke,
    qualification,
    host: {
      platform: platform(),
      arch: process.arch,
      kernel: release(),
      distribution: /^PRETTY_NAME="(.*)"$/m.exec(await readFile("/etc/os-release", "utf8"))?.[1],
      cpu: cpus()[0].model,
      logicalCpus: availableParallelism(),
      memoryBytes: totalmem(),
      loadBefore: loadavg(),
      node: process.version,
      npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim(),
    },
    chrome: {
      ...chrome,
      playwright,
      options: chromeOptions,
      cache: "fresh process/profile; loopback no-store",
    },
    installCommand,
    candidates: Object.fromEntries(
      Object.entries(archives).map(([id, archive]) => [id, archive.identity]),
    ),
    commonAssets: assetInventory(common),
    workload,
    latency,
    rss,
    inputs,
    measurement: {
      unit: "browser performance.now rounded to microseconds",
      total: "candidate import start to prepared and registry release inclusive",
      summary:
        "median per backend, median paired Rust minus TS and median paired (Rust/TS-1), paired min/max",
      rss: {
        intervalMs,
        checkpoints,
        settleMs: 250,
        startWindow: "input-ready scan",
        endWindow: "prepared-settled scan",
      },
    },
  };
  assertClean();
  const planBytes = json(plan);
  const planSha256 = sha256(planBytes);
  await writeFile(join(output, "plan.json"), planBytes, { flag: "wx" });
  console.log(
    `Plan ${planSha256}; ${latency.length} latency and ${rss.length} RSS pairs${smoke ? " (smoke)" : ""}`,
  );
  const profiles = new Set();
  const raw = [];
  let chromeCommand;
  for (const [scenario, schedule] of Object.entries({ latency, rss }))
    for (const { block, seed, order } of schedule)
      for (const candidate of order) {
        const { identity, assets } = archives[candidate];
        const startedMs = performance.now();
        const meta = { planSha256, scenario, block, seed, candidate, startedMs };
        let row;
        try {
          const result = await runBrowser({
            chrome,
            scenario,
            scratch,
            assets: new Map([...common, ...assets]),
            qualifiedPaths: assets.keys(),
            lane: {
              features,
              seed,
              module: identity.module,
              wasm: identity.wasm,
              options: identity.options,
              input: inputs[seed],
            },
          });
          assert(!profiles.has(result.browser.profile), "Browser profile was reused");
          profiles.add(result.browser.profile);
          const command = result.browser.command.map((arg) =>
            arg.startsWith("--user-data-dir=") ? "--user-data-dir=<raw row profile>" : arg,
          );
          chromeCommand ??= command;
          assert.deepEqual(command, chromeCommand, "Chrome flags changed between lanes");
          delete result.browser.command;
          row = { ...meta, endedMs: performance.now(), ok: true, ...result };
        } catch (error) {
          await appendFile(
            join(output, "runs.jsonl"),
            JSON.stringify({ ...meta, endedMs: performance.now(), ok: false, error: error.stack }) +
              "\n",
          ).catch((writeError) => console.error("Could not record failed lane", writeError));
          throw error;
        }
        await appendFile(join(output, "runs.jsonl"), JSON.stringify(row) + "\n");
        if (scenario === "latency") raw.push(row);
        console.log(`${scenario} block ${block} seed ${seed} ${candidate}: verified`);
      }
  readLatencyPairs(latency, raw);
  assertClean();
  assert.equal(await fileSha256(receiptPath), receiptHash);
  assert.equal(await fileSha256(chrome.executable), chrome.sha256);
  for (const { identity } of Object.values(archives))
    assert.equal(await fileSha256(identity.tarball), identity.tarballSha256);
  await writeFile(
    join(output, "complete.json"),
    json({
      planSha256,
      runsSha256: await fileSha256(join(output, "runs.jsonl")),
      loadAfter: loadavg(),
      completedAt: new Date().toISOString(),
      source,
      chromeCommand,
    }),
    { flag: "wx" },
  );
  complete = true;
} finally {
  await rm(scratch, { recursive: true, force: true }).catch((error) => {
    if (complete) throw error;
    console.error("Could not remove benchmark scratch directory", error);
  });
}
