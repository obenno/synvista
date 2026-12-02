import { admitDataset } from "../../core-ownership/consumers/benchmark-input.mjs";
import { check, unwrap } from "../../core-ownership/consumers/assert.mjs";
import { createRevisionRegistry } from "../../core-ownership/consumers/revisions.mjs";
import { actionSequence, viewports } from "../../core-ownership/consumers/sessions.mjs";

// The Interactive100 public trace, with the actual timed results held until release.
// No materialization beyond the requested DTOs, oracle, hashing or I/O here.
export function measureInteractive(core, data, requests, options, now = () => performance.now()) {
  admitDataset(data);
  check(data.blocks.length && requests.length, "Interactive100 requires blocks and requests");
  const visibleBlockIds = data.blocks.slice(0, 1000).map(({ id }) => id);
  const registry = createRevisionRegistry();
  const outputs = [],
    releasedSelections = [],
    actionEnds = [];
  let prepared;
  const hold = (task, value, argument) => outputs.push({ task, value, argument });
  const layout = () =>
    hold(
      "L",
      viewports.map((viewport) =>
        unwrap(core.layoutParallel(prepared, { ...viewport, visibleBlockIds })),
      ),
      visibleBlockIds,
    );
  const block = (index) => {
    const { id } = data.blocks[index % data.blocks.length];
    hold("B", unwrap(core.selectBlock(prepared, id)), id);
  };

  const prepareStart = now();
  let preparedAt, setupDone, actionsDone;
  try {
    prepared = unwrap(core.prepareDataset(data, options));
    preparedAt = now();
    check(registry.commit(prepared).ok, "Failed to register the prepared revision");
    hold("S", unwrap(core.summarizeDataset(prepared)));
    block(0);
    layout();
    setupDone = now();
    for (const [i, task] of actionSequence.entries()) {
      const request = requests[i % requests.length];
      if (task === "Q") hold(task, unwrap(core.countRegions(prepared, request)), request);
      else if (task === "I") {
        const selection = unwrap(core.selectRegionHandle(prepared, request));
        try {
          hold(task, unwrap(core.inspectSelection(selection)), request);
        } finally {
          unwrap(core.disposeSelection(selection));
          releasedSelections.push(selection);
        }
      } else if (task === "B") block(i);
      else if (task === "R") hold(task, unwrap(core.selectRegions(prepared, request)), request);
      else layout();
      actionEnds.push(now());
    }
    actionsDone = actionEnds.at(-1);
  } finally {
    try {
      if (prepared) unwrap(core.disposePrepared(prepared));
    } finally {
      registry.dispose();
    }
  }
  const releasedAt = now();
  return {
    prepared,
    outputs,
    releasedSelections,
    clocks: { prepareStart, preparedAt, setupDone, actionsDone, releasedAt, actionEnds },
  };
}
