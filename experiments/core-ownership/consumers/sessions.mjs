import { createRevisionRegistry } from "./revisions.mjs";
import { admitDataset } from "./benchmark-input.mjs";
import { sessionRevision } from "./session-contract.mjs";
const unwrap = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
};
export const actionSequence = [
  ...Array(40).fill("Q"),
  ...Array(25).fill("I"),
  ...Array(20).fill("B"),
  ...Array(10).fill("R"),
  ...Array(5).fill("L"),
];
export const viewports = [
  { width: 1024, height: 400 },
  { width: 640, height: 320 },
];

// Synchronous host harness. No complete-output hashing/serialization in timed work.
export function runSession(
  core,
  data,
  requests,
  name,
  options = {},
  now = () => performance.now(),
) {
  return executeSession(core, data, requests, name, options, now, null);
}

// Identical schedule and lifetimes, explicitly untimed. The observer receives
// complete demanded outputs; no verification/harness hashing enters runSession.
export function replaySession(core, data, requests, name, options, observe) {
  return executeSession(core, data, requests, name, options, () => 0, observe);
}

function executeSession(core, data, requests, name, options, now, observe) {
  admitDataset(data);
  if (
    !["Short", "Interactive100", "Reuse1000", "Revisions10", "Revisions10-retained"].includes(name)
  )
    throw new Error("Unknown session");
  let sink = null,
    completedOutputs = 0,
    actions = 0,
    revisions = 1;
  let livePrepared = 0,
    liveSelections = 0,
    maxPrepared = 0,
    maxSelections = 0;
  const actionsByConsumer = [0, 0];
  const hold = (value, task, prepared, argument) => {
    sink = value;
    completedOutputs++;
    observe?.({ type: "output", task, prepared, argument, value });
    return value;
  };
  const prepare = (input) => {
    const p = unwrap(core.prepareDataset(input, options));
    livePrepared++;
    maxPrepared = Math.max(maxPrepared, livePrepared);
    observe?.({ type: "prepare", input, prepared: p });
    return p;
  };
  const dispose = (p) => {
    unwrap(core.disposePrepared(p));
    livePrepared--;
  };
  const select = (p) => {
    const s = unwrap(core.selectRegionHandle(p, requests[0]));
    liveSelections++;
    maxSelections = Math.max(maxSelections, liveSelections);
    observe?.({ type: "selection", prepared: p, selection: s, request: requests[0] });
    return s;
  };
  const release = (s) => {
    unwrap(core.disposeSelection(s));
    liveSelections--;
  };
  const registry = createRevisionRegistry(),
    history = [];
  const visibleBlockIds = data.blocks.slice(0, 1000).map((b) => b.id);
  const layout = (p) =>
    hold(
      viewports.map((v) => unwrap(core.layoutParallel(p, { ...v, visibleBlockIds }))),
      "L",
      p,
      visibleBlockIds,
    );
  const block = (p, i = 0) =>
    hold(
      unwrap(core.selectBlock(p, data.blocks[i % data.blocks.length].id)),
      "B",
      p,
      data.blocks[i % data.blocks.length].id,
    );
  const setup = (p) => {
    hold(unwrap(core.summarizeDataset(p)), "S", p);
    block(p);
    layout(p);
  };
  function action(p, task, i, consumer = 0) {
    const request = requests[i % requests.length];
    actions++;
    actionsByConsumer[consumer]++;
    if (task === "Q") hold(unwrap(core.countRegions(p, request)), task, p, request);
    else if (task === "I") {
      const s = unwrap(core.selectRegionHandle(p, request));
      hold(unwrap(core.inspectSelection(s)), task, p, request);
      core.disposeSelection(s);
    } else if (task === "B") block(p, i);
    else if (task === "R") hold(unwrap(core.selectRegions(p, request)), task, p, request);
    else layout(p);
  }
  const start = now();
  let prepared = prepare(data);
  unwrap(registry.commit(prepared));
  setup(prepared);
  if (name === "Interactive100" || name === "Reuse1000") {
    for (let repeat = 0; repeat < (name === "Reuse1000" ? 10 : 1); repeat++)
      actionSequence.forEach((task, i) => action(prepared, task, i));
  } else if (name.startsWith("Revisions10")) {
    let consumers = [select(prepared), select(prepared)];
    for (let revision = 0; revision < 10; revision++) {
      if (revision) {
        const candidateData = sessionRevision(data, revision);
        const candidate = prepare(candidateData);
        unwrap(registry.commit(candidate));
        if (name.endsWith("retained")) {
          history.push({
            compact: consumers[0],
            materialized: unwrap(core.materializeSelection(consumers[1])),
          });
          release(consumers[1]);
          if (history.length > 3) release(history.shift().compact);
        } else consumers.forEach(release);
        dispose(prepared);
        if (observe)
          for (const item of history)
            observe({
              type: "retained",
              selection: item.compact,
              value: unwrap(core.materializeSelection(item.compact)),
              materialized: item.materialized,
            });
        prepared = candidate;
        consumers = [select(prepared), select(prepared)];
        revisions++;
      }
      for (let i = 0; i < 20; i++)
        action(prepared, ["Q", "I", "B", "R", "L"][i % 5], revision * 20 + i, i % 2);
    }
    consumers.forEach(release);
    history.forEach((item) => release(item.compact));
    history.length = 0;
  }
  dispose(prepared);
  registry.dispose();
  const sinkLiveAtTimerEnd = sink !== null;
  const elapsedMs = now() - start;
  sink = null;
  return {
    ok: true,
    name,
    elapsedMs,
    actions,
    actionsByConsumer,
    revisions,
    completedOutputs,
    maximumSinkEntries: 1,
    livePreparedAtEnd: livePrepared,
    liveSelectionsAtEnd: liveSelections,
    maximumLivePrepared: maxPrepared,
    maximumLiveSelections: maxSelections,
    sinkReleased: sink === null,
    sinkLiveAtTimerEnd,
    layoutBlocks: visibleBlockIds.length,
    hashingInsideTimer: false,
    startupIncluded: false,
    finalMeasurement: false,
    timed: observe === null,
  };
}
