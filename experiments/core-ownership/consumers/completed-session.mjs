import { actionSequence, viewports } from "./sessions.mjs";
import { admitDataset } from "./benchmark-input.mjs";
import { createRevisionRegistry } from "./revisions.mjs";
import { unwrap } from "./assert.mjs";
import { sessionRevision } from "./session-contract.mjs";

export async function runCompletedSession(
  core,
  data,
  requests,
  name,
  options = {},
  observe = null,
  retainedRequest = requests[0],
) {
  admitDataset(data);
  if (
    !["Short", "Interactive100", "Reuse1000", "Revisions10", "Revisions10-retained"].includes(
      name,
    ) ||
    !requests.length
  )
    throw new Error("Invalid session/requests");
  let sink = null,
    actions = 0,
    completedOutputs = 0,
    revisions = 1;
  const actionsByConsumer = [0, 0];
  let maxPrepared = 0,
    maxSelections = 0,
    maxHistory = 0,
    historyObservations = 0,
    historyReleased = 0;
  const prepared = new Set(),
    selections = new Set(),
    history = [],
    registry = createRevisionRegistry();
  const visibleBlockIds = data.blocks.slice(0, 1000).map((b) => b.id);
  const hold = async (value, task, p, argument) => {
    sink = value;
    completedOutputs++;
    if (observe) await observe({ type: "output", task, prepared: p, argument, value });
  };
  const prepare = async (input) => {
    admitDataset(input);
    const p = unwrap(await core.prepareDataset(input, options));
    prepared.add(p);
    maxPrepared = Math.max(maxPrepared, prepared.size);
    if (observe) await observe({ type: "prepare", input, prepared: p });
    return p;
  };
  const dispose = async (p) => {
    unwrap(await core.disposePrepared(p));
    prepared.delete(p);
  };
  const select = async (p) => {
    const s = unwrap(await core.selectRegionHandle(p, retainedRequest));
    selections.add(s);
    maxSelections = Math.max(maxSelections, selections.size);
    if (observe)
      await observe({ type: "selection", prepared: p, selection: s, request: retainedRequest });
    return s;
  };
  const release = async (s) => {
    unwrap(await core.disposeSelection(s));
    selections.delete(s);
  };
  const releaseHistory = async (h) => {
    await release(h.selection);
    if (observe)
      await observe({ type: "retained-released", selection: h.selection, materialized: h.full });
    historyReleased++;
  };
  const layout = async (p) => {
    const result = [];
    for (const v of viewports)
      result.push(unwrap(await core.layoutParallel(p, { ...v, visibleBlockIds })));
    await hold(result, "L", p, visibleBlockIds);
  };
  const block = async (p, i = 0) => {
    if (data.blocks.length) {
      const id = data.blocks[i % data.blocks.length].id;
      await hold(unwrap(await core.selectBlock(p, id)), "B", p, id);
    }
  };
  const action = async (p, task, i, consumer = 0) => {
    actions++;
    actionsByConsumer[consumer]++;
    const r = requests[i % requests.length];
    if (task === "Q") await hold(unwrap(await core.countRegions(p, r)), task, p, r);
    else if (task === "I") {
      const s = unwrap(await core.selectRegionHandle(p, r));
      selections.add(s);
      maxSelections = Math.max(maxSelections, selections.size);
      try {
        await hold(unwrap(await core.inspectSelection(s)), task, p, r);
      } finally {
        await release(s);
      }
    } else if (task === "R") await hold(unwrap(await core.selectRegions(p, r)), task, p, r);
    else if (task === "B") await block(p, i);
    else await layout(p);
  };
  const start = performance.now();
  try {
    let p = await prepare(data);
    unwrapRegistry(registry.commit(p));
    await hold(unwrap(await core.summarizeDataset(p)), "S", p);
    await block(p);
    await layout(p);
    if (name === "Interactive100" || name === "Reuse1000")
      for (let repeat = 0; repeat < (name === "Reuse1000" ? 10 : 1); repeat++)
        for (const [i, task] of actionSequence.entries()) await action(p, task, i);
    if (name.startsWith("Revisions10")) {
      let consumers = [await select(p), await select(p)];
      for (let revision = 0; revision < 10; revision++) {
        if (revision) {
          const next = await prepare(sessionRevision(data, revision));
          unwrapRegistry(registry.commit(next));
          if (name.endsWith("retained")) {
            if (history.length === 3) await releaseHistory(history.shift());
            history.push({
              selection: consumers[0],
              full: unwrap(await core.materializeSelection(consumers[1])),
            });
            maxHistory = Math.max(maxHistory, history.length);
            await release(consumers[1]);
          } else for (const s of consumers) await release(s);
          await dispose(p);
          p = next;
          consumers = [await select(p), await select(p)];
          revisions++;
          for (const h of history) {
            historyObservations++;
            if (observe)
              await observe({
                type: "retained",
                selection: h.selection,
                value: unwrap(await core.materializeSelection(h.selection)),
                materialized: h.full,
              });
          }
        }
        for (let i = 0; i < 20; i++)
          await action(p, ["Q", "I", "B", "R", "L"][i % 5], revision * 20 + i, i % 2);
      }
    }
  } finally {
    let cleanupError;
    const cleanup = async (operation) => {
      try {
        await operation();
      } catch (e) {
        cleanupError ??= e;
      }
    };
    while (history.length) {
      const h = history.shift();
      await cleanup(() => releaseHistory(h));
    }
    for (const s of selections) await cleanup(() => release(s));
    for (const p of prepared) await cleanup(() => dispose(p));
    registry.dispose();
    if (cleanupError) throw cleanupError;
  }
  const sinkLiveAtTimerEnd = sink !== null,
    elapsedMs = performance.now() - start;
  sink = null;
  return {
    name,
    actions,
    actionsByConsumer,
    revisions,
    completedOutputs,
    elapsedMs,
    sinkLiveAtTimerEnd,
    maximumSinkEntries: 1,
    maximumLivePrepared: maxPrepared,
    maximumLiveSelections: maxSelections,
    maximumHistory: maxHistory,
    historyObservations,
    historyReleased,
    retainedRequest,
    livePreparedAtEnd: prepared.size,
    liveSelectionsAtEnd: selections.size,
    concurrency: 1,
    startupIncluded: false,
    finalMeasurement: false,
    timed: observe === null,
  };
}
function unwrapRegistry(result) {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
}
