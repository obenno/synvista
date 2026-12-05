import {
  generateDataset,
  generateRequests,
  inventory,
} from "../../core-ownership/consumers/generate.mjs";
import { browserIdentity } from "../../core-ownership/consumers/browser-identity.mjs";
import { check, equal, unwrap } from "../../core-ownership/consumers/assert.mjs";
import { measureInteractive } from "./chrome-brief-session.mjs";
import { verifyMeasuredOutputs, verifyReleasedHandle } from "./chrome-brief-verify.mjs";

const now = () => Math.round(performance.now() * 1000); // integer microseconds
async function loadCore({ module, wasm }) {
  const api = await import(module);
  if (!wasm) return api;
  const response = await fetch(wasm);
  check(response.ok, `Wasm fetch returned ${response.status}`);
  return api.createCore(await response.arrayBuffer());
}

const generationOptions = ({ seed, features }) => ({ seed, features, profile: "balanced" });
const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

async function observePreparation(lane) {
  const core = await loadCore(lane);
  await settle();
  await globalThis.sampleBrowser("module-ready");
  let data = generateDataset(generationOptions(lane));
  await globalThis.sampleBrowser("input-ready");
  const prepared = unwrap(core.prepareDataset(data, lane.options));
  data = null;
  await settle();
  await globalThis.sampleBrowser("prepared-settled");
  unwrap(core.disposePrepared(prepared));
  await settle();
  await globalThis.sampleBrowser("released-settled");
  equal(prepared.fingerprint, lane.input.fingerprint, "RSS lane input fingerprint");
  verifyReleasedHandle(core.summarizeDataset(prepared), "invalid-prepared");
  return { fingerprint: prepared.fingerprint };
}

globalThis.runBrief = async (lane) => {
  check(crossOriginIsolated, "Expected isolated timer origin");
  if (lane.scenario === "rss") return observePreparation(lane);
  const data = generateDataset(generationOptions(lane));
  const requests = generateRequests(data);
  const moduleStart = now();
  const core = await loadCore(lane);
  const moduleReady = now();
  const measured = measureInteractive(core, data, requests, lane.options, now);

  // Check the unchanged caller input and exact measured outputs beyond release.
  const input = {
    dataset: browserIdentity(data),
    requests: browserIdentity(requests),
    counts: inventory(data),
  };
  const { fingerprint, ...expectedInput } = lane.input;
  equal(input, expectedInput, "Canonical input and request identities");
  const verification = verifyMeasuredOutputs(core, data, requests, measured, fingerprint);
  return { clocks: { moduleStart, moduleReady, ...measured.clocks }, input, verification };
};
