import { beforeEach, describe, expect, it } from "vitest";
import { layoutParallel, prepareDataset, type SyntenyDataset } from "@axonflux/synvista-core";
import { createCanvas2DAdapter } from "../src/backends/canvas2d.js";
import { createParallelChartInternal } from "../src/chart.js";
import { createRibbonHitIndex } from "../src/geometry-math.js";
import {
  createParallelChart,
  type BrowserDiagnostic,
  type SelectionChangeEvent,
  type StatusChangeEvent,
} from "../src/index.js";
import {
  createFakeContainer,
  createMockWebGLAdapter as createBaseMockWebGLAdapter,
  FakeDocument,
  FakeElement,
  FakeResizeObserver,
  loadCompactDatasets,
} from "./helpers/fake-dom.js";

function createDeferred<T = void>(): {
  readonly promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const createMockWebGLAdapter = (doc: FakeDocument) => createBaseMockWebGLAdapter(doc);

const compactDatasets = loadCompactDatasets();

function makeRevisionDataset(
  base: SyntenyDataset,
  revision: string,
  mutate?: (ds: SyntenyDataset) => void,
): SyntenyDataset {
  const copy = structuredClone(base);
  copy.revision = revision;
  mutate?.(copy);
  return copy;
}

describe("T11 Slice 1: Event ordering, reentrancy, listener error isolation, disposal, and compact frozen payloads", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("delivers selectionchange -> statuschange -> diagnostic in registration order after commit and before update() resolves", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const block0 = rev1.blocks[0]!.id;

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: rev1,
      label: "Order Chart",
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    expect(chart.selectBlock(block0).ok).toBe(true);

    const log: string[] = [];
    let observedStatusDiagsInStatusChange: readonly BrowserDiagnostic[] = [];

    chart.on("diagnostic", (d) => log.push(`diag-1:${d.code}`));
    chart.on("statuschange", (e) => {
      log.push(`status-1:${e.status.revision}:${e.status.state}:${e.reason}`);
      observedStatusDiagsInStatusChange = e.status.diagnostics;
      // Committed state is already visible inside listener
      expect(chart.getStatus().revision).toBe("rev-2");
      expect(chart.getSelection()?.revision).toBe("rev-2");
    });
    chart.on("selectionchange", (e) => {
      log.push(`sel-1:${e.reason}:${e.revision}:${String(e.blockId)}`);
      expect(chart.getStatus().revision).toBe("rev-2");
      expect(chart.getSelection()?.blockId).toBe(block0);
    });
    chart.on("selectionchange", (e) => {
      log.push(`sel-2:${e.reason}:${e.revision}:${String(e.blockId)}`);
    });
    chart.on("statuschange", (e) => {
      log.push(`status-2:${e.status.revision}:${e.status.state}`);
    });
    chart.on("diagnostic", (d) => log.push(`diag-2:${d.code}`));

    // Trigger revision refresh + insufficient-size warning in one update batch
    const rev2 = makeRevisionDataset(rev1, "rev-2");
    const updPromise = chart.update({ dataset: rev2, options: { width: 0 } });
    const res = await updPromise;
    log.push(`resolved:${String(res.ok)}`);

    expect(res.ok).toBe(true);
    expect(log).toEqual([
      `sel-1:revision-refresh:rev-2:${block0}`,
      `sel-2:revision-refresh:rev-2:${block0}`,
      "status-1:rev-2:suspended:update",
      "status-2:rev-2:suspended",
      "diag-1:insufficient-size",
      "diag-2:insufficient-size",
      "resolved:true",
    ]);
    // Status passed to statuschange already includes the committed insufficient-size warning
    expect(observedStatusDiagsInStatusChange.some((d) => d.code === "insufficient-size")).toBe(
      true,
    );

    chart.dispose();
  });

  it("isolates exceptions in selectionchange, statuschange, and diagnostic listeners without rolling back state, skipping siblings, or recursing", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const block0 = rev1.blocks[0]!.id;

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: rev1,
      label: "Error Isolation Chart",
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;
    expect(chart.selectBlock(block0).ok).toBe(true);

    const calls: string[] = [];
    const seenDiags: BrowserDiagnostic[] = [];

    chart.on("selectionchange", () => {
      calls.push("sel-throws");
      throw new Error("boom-selection");
    });
    chart.on("selectionchange", (ev) => {
      calls.push(`sel-sibling:${ev.reason}`);
    });

    chart.on("statuschange", () => {
      calls.push("status-throws");
      throw new Error("boom-status");
    });
    chart.on("statuschange", (ev) => {
      calls.push(`status-sibling:${ev.status.revision}`);
    });

    chart.on("diagnostic", (d) => {
      calls.push(`diag-throws:${d.code}`);
      seenDiags.push(d);
      throw new Error("boom-diagnostic");
    });
    chart.on("diagnostic", (d) => {
      calls.push(`diag-sibling:${d.code}`);
    });

    const rev2 = makeRevisionDataset(rev1, "rev-2");
    const res = await chart.update({ dataset: rev2 });
    expect(res.ok).toBe(true);

    // State was NOT rolled back
    expect(chart.getStatus().revision).toBe("rev-2");
    expect(chart.getSelection()).toEqual({
      datasetId: rev2.datasetId,
      revision: "rev-2",
      blockId: block0,
    });

    // Sibling listeners ran AND listener-error diagnostics reached diagnostic listeners in order without infinite recursion
    expect(calls).toEqual([
      "sel-throws",
      "sel-sibling:revision-refresh",
      "status-throws",
      "status-sibling:rev-2",
      "diag-throws:listener-error",
      "diag-sibling:listener-error",
      "diag-throws:listener-error",
      "diag-sibling:listener-error",
    ]);
    expect(seenDiags).toHaveLength(2);
    expect(seenDiags[0]!.message).toContain("boom-selection");
    expect(seenDiags[1]!.message).toContain("boom-status");

    chart.dispose();
  });

  it("rejects reentrant update, selectBlock, clearSelection, and resize inside any listener with reentrant-mutation and zero state change", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const block0 = rev1.blocks[0]!.id;
    const block1 = rev1.blocks[1]!.id;

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: rev1,
      label: "Reentrant Chart",
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const reentrantCodes: string[] = [];

    chart.on("selectionchange", () => {
      const r1 = chart.selectBlock(block1);
      if (!r1.ok) reentrantCodes.push(`sel:${r1.diagnostics[0]!.code}`);

      const r2 = chart.clearSelection();
      if (!r2.ok) reentrantCodes.push(`clear:${r2.diagnostics[0]!.code}`);

      const r3 = chart.resize();
      if (!r3.ok) reentrantCodes.push(`resize:${r3.diagnostics[0]!.code}`);

      void chart.update({ options: { opacity: 0.9 } }).then((r4) => {
        if (!r4.ok) reentrantCodes.push(`update:${r4.diagnostics[0]!.code}`);
      });
    });

    expect(chart.selectBlock(block0).ok).toBe(true);
    await Promise.resolve();

    expect(reentrantCodes).toEqual([
      "sel:reentrant-mutation",
      "clear:reentrant-mutation",
      "resize:reentrant-mutation",
      "update:reentrant-mutation",
    ]);
    // State unchanged from committed block0
    expect(chart.getSelection()?.blockId).toBe(block0);

    // Follow-up mutation AFTER notification succeeds normally
    expect(chart.selectBlock(block1).ok).toBe(true);
    expect(chart.getSelection()?.blockId).toBe(block1);

    chart.dispose();
  });

  it("handles unsubscribe during notification (including duplicate registrations) and immediate dispose() inside a listener", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const block0 = rev1.blocks[0]!.id;
    const block1 = rev1.blocks[1]!.id;

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: rev1,
      label: "Unsubscribe and Dispose Chart",
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // Duplicate registration of the same callback: unsubscribing first must leave second active
    let sharedCalls = 0;
    const sharedFn = (): void => {
      sharedCalls++;
    };
    const uShared1 = chart.on("selectionchange", sharedFn);
    const uShared2 = chart.on("selectionchange", sharedFn);
    expect(uShared1.ok && uShared2.ok).toBe(true);

    let removedSiblingCalled = false;
    let unsubSibling: () => void = () => {};
    let unsubSelf: () => void = () => {};

    const uSelf = chart.on("selectionchange", () => {
      unsubSelf();
      unsubSelf(); // idempotent
      unsubSibling();
      if (uShared1.ok) uShared1.value();
    });
    if (uSelf.ok) unsubSelf = uSelf.value;

    const uSibling = chart.on("selectionchange", () => {
      removedSiblingCalled = true;
    });
    if (uSibling.ok) unsubSibling = uSibling.value;

    expect(chart.selectBlock(block0).ok).toBe(true);
    expect(removedSiblingCalled).toBe(false);
    // sharedFn was called twice during this event (uShared1 ran before uSelf unsubscribed it)
    expect(sharedCalls).toBe(2);

    // Next selection: only uShared2 remains active
    expect(chart.selectBlock(block1).ok).toBe(true);
    expect(sharedCalls).toBe(3);

    // Now test dispose() from inside a selectionchange listener during update()
    const postDisposeEvents: string[] = [];
    chart.on("selectionchange", () => {
      postDisposeEvents.push("sel-disposes");
      chart.dispose();
    });
    chart.on("selectionchange", () => {
      postDisposeEvents.push("sel-after-dispose");
    });
    chart.on("statuschange", () => {
      postDisposeEvents.push("status-after-dispose");
    });
    chart.on("diagnostic", () => {
      postDisposeEvents.push("diag-after-dispose");
    });

    const rev2 = makeRevisionDataset(rev1, "rev-2");
    const updRes = await chart.update({ dataset: rev2, options: { width: 0 } });
    expect(updRes.ok).toBe(false);
    if (!updRes.ok) {
      expect(updRes.diagnostics[0]!.code).toBe("disposed-instance");
    }
    expect(postDisposeEvents).toEqual(["sel-disposes"]);
    expect(chart.getStatus().state).toBe("disposed");
    expect(chart.getSelection()).toBeNull();
  });

  it("emits frozen compact event payloads and rejects invalid on() arguments cleanly", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const block0 = rev1.blocks[0]!.id;

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: rev1,
      label: "Compact Frozen Chart",
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // Invalid on() event name and non-function listener return diagnostics instead of throwing
    const badEvent = chart.on("unknown" as never, () => {});
    expect(badEvent.ok).toBe(false);
    if (!badEvent.ok) {
      expect(badEvent.diagnostics[0]!.code).toBe("invalid-option");
    }
    const badFn = chart.on("selectionchange", null as never);
    expect(badFn.ok).toBe(false);
    if (!badFn.ok) {
      expect(badFn.diagnostics[0]!.code).toBe("invalid-option");
    }

    const selPayloads: SelectionChangeEvent[] = [];
    const statusPayloads: StatusChangeEvent[] = [];
    const diagPayloads: BrowserDiagnostic[] = [];
    chart.on("selectionchange", (e) => selPayloads.push(e));
    chart.on("statuschange", (e) => statusPayloads.push(e));
    chart.on("diagnostic", (d) => diagPayloads.push(d));

    expect(chart.selectBlock(block0).ok).toBe(true);
    const rev2 = makeRevisionDataset(rev1, "rev-2");
    expect((await chart.update({ dataset: rev2, options: { width: 0 } })).ok).toBe(true);

    expect(selPayloads.length).toBe(2);
    for (const ev of selPayloads) {
      expect(Object.isFrozen(ev)).toBe(true);
      expect(Object.keys(ev).sort()).toEqual(["blockId", "datasetId", "reason", "revision"]);
    }

    expect(statusPayloads.length).toBe(1);
    const stEv = statusPayloads[0]!;
    expect(Object.isFrozen(stEv)).toBe(true);
    expect(Object.isFrozen(stEv.status)).toBe(true);
    expect(Object.isFrozen(stEv.status.diagnostics)).toBe(true);

    expect(diagPayloads.length).toBeGreaterThanOrEqual(1);
    for (const d of diagPayloads) {
      expect(Object.isFrozen(d)).toBe(true);
      expect(Object.isFrozen(d.path)).toBe(true);
    }

    const selRef = chart.getSelection();
    expect(selRef).not.toBeNull();
    expect(Object.isFrozen(selRef)).toBe(true);
    expect(Object.keys(selRef!).sort()).toEqual(["blockId", "datasetId", "revision"]);

    chart.dispose();
  });
});

describe("T11 Slice 2: Chart-local revision registry, atomic update races, candidate failure, and stale fencing", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("enforces chart-local revision fingerprint registry, allows identical fingerprint, rejects mismatch, isolates instances, and clears on dispose", async () => {
    const doc = new FakeDocument();
    const { container: c1 } = createFakeContainer(doc);
    const { container: c2 } = createFakeContainer(doc);

    const ds1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const ds1MutatedSameRev = structuredClone(ds1);
    ds1MutatedSameRev.blocks[0]!.orientation =
      ds1MutatedSameRev.blocks[0]!.orientation === "forward" ? "reverse" : "forward";

    const block0 = ds1.blocks[0]!.id;

    const r1 = await createParallelChart(c1 as unknown as HTMLElement, {
      dataset: ds1,
      label: "Registry Chart 1",
      backend: "canvas",
    });
    const r2 = await createParallelChart(c2 as unknown as HTMLElement, {
      dataset: ds1MutatedSameRev,
      label: "Registry Chart 2",
      backend: "canvas",
    });
    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;

    const chart1 = r1.value;
    const chart2 = r2.value;
    expect(chart1.selectBlock(block0).ok).toBe(true);

    // Chart 1 rejects same (datasetId, revision) with a DIFFERENT fingerprint, preserving state
    const conflictRes = await chart1.update({ dataset: ds1MutatedSameRev });
    expect(conflictRes.ok).toBe(false);
    if (!conflictRes.ok) {
      expect(conflictRes.diagnostics[0]!.code).toBe("revision-fingerprint-mismatch");
    }
    expect(chart1.getSelection()?.blockId).toBe(block0);
    expect(chart1.getStatus().revision).toBe(ds1.revision);

    // Chart 1 allows same (datasetId, revision) with IDENTICAL fingerprint (e.g. style update alongside)
    const sameFpClone = structuredClone(ds1);
    const sameFpRes = await chart1.update({
      dataset: sameFpClone,
      options: { opacity: 0.8 },
    });
    expect(sameFpRes.ok).toBe(true);

    // Advance Chart 1 to rev-2, then try to reuse old (datasetId, ds1.revision) with conflicting fingerprint -> still rejected!
    const rev2 = makeRevisionDataset(ds1, "rev-2");
    expect((await chart1.update({ dataset: rev2 })).ok).toBe(true);
    const oldRevConflict = await chart1.update({ dataset: ds1MutatedSameRev });
    expect(oldRevConflict.ok).toBe(false);
    if (!oldRevConflict.ok) {
      expect(oldRevConflict.diagnostics[0]!.code).toBe("revision-fingerprint-mismatch");
    }
    expect(chart1.getStatus().revision).toBe("rev-2");

    // Chart 2 independently holds ds1MutatedSameRev without interference from Chart 1
    expect(chart2.getStatus().revision).toBe(ds1.revision);

    // Disposing Chart 1 clears its local registry; a fresh chart on c1 can accept ds1MutatedSameRev
    chart1.dispose();
    const freshRes = await createParallelChart(c1 as unknown as HTMLElement, {
      dataset: ds1MutatedSameRev,
      label: "Fresh Chart 1",
      backend: "canvas",
    });
    expect(freshRes.ok).toBe(true);
    if (freshRes.ok) freshRes.value.dispose();
    chart2.dispose();
  });

  it("supersedes older valid pending update releasing its candidate resources, while invalid updates never supersede pending valid work", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const rev2 = makeRevisionDataset(rev1, "rev-2");
    const rev3 = makeRevisionDataset(rev1, "rev-3");
    const block0 = rev1.blocks[0]!.id;

    const gates = new Map<string, ReturnType<typeof createDeferred<void>>>();
    const releasedRevs: string[] = [];

    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: rev1, label: "Race Chart", backend: "canvas" },
      {
        createCanvasAdapter: () => ({
          ...createCanvas2DAdapter(),
          prepare: async (ctx) => {
            const gate = createDeferred<void>();
            gates.set(ctx.revision, gate);
            await gate.promise;
            return {
              release: () => {
                releasedRevs.push(ctx.revision);
              },
            };
          },
        }),
      },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;
    expect(chart.selectBlock(block0).ok).toBe(true);

    // Start valid update 1 (rev-2), paused at candidate preparation
    const p1 = chart.update({ dataset: rev2 });
    await Promise.resolve();
    expect(gates.has("rev-2")).toBe(true);

    // Invalid updates arriving while rev-2 is pending MUST fail without superseding rev-2
    const invalidColor = await chart.update({ options: { colors: { forwardFill: "not-a-hex" } } });
    expect(invalidColor.ok).toBe(false);
    const invalidOptsNull = await chart.update({ options: null as never });
    expect(invalidOptsNull.ok).toBe(false);
    const invalidColorsNull = await chart.update({ options: { colors: null as never } });
    expect(invalidColorsNull.ok).toBe(false);
    const badRevConflict = structuredClone(rev1);
    badRevConflict.blocks[0]!.orientation =
      badRevConflict.blocks[0]!.orientation === "forward" ? "reverse" : "forward";
    const conflictRes = await chart.update({ dataset: badRevConflict });
    expect(conflictRes.ok).toBe(false);

    // Committed state still at rev1
    expect(chart.getStatus().revision).toBe(rev1.revision);

    // Now start valid update 2 (rev-3), which DOES supersede rev-2
    const p2 = chart.update({ dataset: rev3 });
    await Promise.resolve();
    expect(gates.has("rev-3")).toBe(true);

    // Finish rev-3 FIRST, then rev-2 (out-of-order completion!)
    gates.get("rev-3")!.resolve();
    const res2 = await p2;
    expect(res2.ok).toBe(true);
    expect(chart.getStatus().revision).toBe("rev-3");

    gates.get("rev-2")!.resolve();
    const res1 = await p1;
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.diagnostics[0]!.code).toBe("superseded-update");
    }
    // Superseded candidate resource was explicitly released and committed state stayed at rev-3
    expect(releasedRevs).toEqual(["rev-2"]);
    expect(chart.getStatus().revision).toBe("rev-3");

    chart.dispose();
  });

  it("evaluates selection continuity against the most recent committed user selection made while an update is pending", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const block0 = rev1.blocks[0]!.id;
    const block1 = rev1.blocks[1]!.id;

    // rev2 removes block0 (and its memberships/sourceMappings) but keeps block1
    const rev2 = makeRevisionDataset(rev1, "rev-2", (ds) => {
      ds.blocks = ds.blocks.filter((b) => b.id !== block0);
      ds.memberships = ds.memberships.filter((m) => m.blockId !== block0);
      ds.sourceMappings = ds.sourceMappings
        .map((m) => ({ ...m, blockIds: m.blockIds.filter((id) => id !== block0) }))
        .filter((m) => m.blockIds.length > 0);
    });

    const gate = createDeferred<void>();
    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: rev1, label: "Concurrent Selection Chart", backend: "canvas" },
      {
        createCanvasAdapter: () => ({
          ...createCanvas2DAdapter(),
          prepare: async () => {
            await gate.promise;
          },
        }),
      },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // Select block0 BEFORE starting update
    expect(chart.selectBlock(block0).ok).toBe(true);

    const selEvents: SelectionChangeEvent[] = [];
    chart.on("selectionchange", (ev) => selEvents.push(ev));

    // Begin pending update to rev2 (where block0 is removed, block1 exists)
    const updPromise = chart.update({ dataset: rev2 });
    await Promise.resolve();

    // While update is pending, user switches selection to block1!
    expect(chart.selectBlock(block1).ok).toBe(true);
    expect(selEvents).toHaveLength(1);
    expect(selEvents[0]).toEqual({
      datasetId: rev1.datasetId,
      revision: rev1.revision,
      blockId: block1,
      reason: "api",
    });

    // Now allow rev2 to commit -> MUST read latest selection (block1 -> revision-refresh), NOT stale block0 (block-removed)!
    gate.resolve();
    const updRes = await updPromise;
    expect(updRes.ok).toBe(true);
    expect(chart.getSelection()).toEqual({
      datasetId: rev2.datasetId,
      revision: "rev-2",
      blockId: block1,
    });
    expect(selEvents).toHaveLength(2);
    expect(selEvents[1]).toEqual({
      datasetId: rev2.datasetId,
      revision: "rev-2",
      blockId: block1,
      reason: "revision-refresh",
    });

    chart.dispose();
  });

  it("aborts precommit candidate-resource failure preserving prior state, while post-commit render failure never rolls back newly committed state", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const rev2 = makeRevisionDataset(rev1, "rev-2");
    const rev3 = makeRevisionDataset(rev1, "rev-3");
    const block0 = rev1.blocks[0]!.id;

    const mockGl = createMockWebGLAdapter(doc);
    let failPrepare = true;

    mockGl.onPrepare = async () => {
      if (failPrepare) {
        throw new Error("Simulated GPU staging buffer allocation failed");
      }
    };

    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: rev1, label: "Precommit vs Postcommit Chart", backend: "auto" },
      {
        createWebglAdapter: () => mockGl.adapter,
      },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;
    expect(chart.getStatus().activeBackend).toBe("pixi-webgl");
    expect(chart.selectBlock(block0).ok).toBe(true);

    const selEvents: SelectionChangeEvent[] = [];
    const statusEvents: StatusChangeEvent[] = [];
    chart.on("selectionchange", (e) => selEvents.push(e));
    chart.on("statuschange", (e) => statusEvents.push(e));

    // 1. Precommit candidate failure -> aborts update, preserves rev1 & block0, emits NO selectionchange/statuschange
    const preFailRes = await chart.update({ dataset: rev2 });
    expect(preFailRes.ok).toBe(false);
    if (!preFailRes.ok) {
      expect(preFailRes.diagnostics[0]!.code).toBe("candidate-prepare-failed");
    }
    expect(chart.getStatus().revision).toBe(rev1.revision);
    expect(chart.getSelection()?.blockId).toBe(block0);
    expect(selEvents).toHaveLength(0);
    expect(statusEvents).toHaveLength(0);

    // 2. Post-commit WebGL render failure -> semantic commit succeeds (rev3), NEVER rolls back, recovers to Canvas 2D!
    failPrepare = false;
    mockGl.failNextRender = "Simulated post-commit draw error";

    const postFailRes = await chart.update({ dataset: rev3 });
    expect(postFailRes.ok).toBe(true);
    expect(chart.getStatus().revision).toBe("rev-3");
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getStatus().activeBackend).toBe("canvas2d");
    expect(chart.getSelection()).toEqual({
      datasetId: rev3.datasetId,
      revision: "rev-3",
      blockId: block0,
    });
    // Exactly ONE revision-refresh from commit; Canvas recovery emitted NO extra selectionchange!
    expect(selEvents).toHaveLength(1);
    expect(selEvents[0]!.reason).toBe("revision-refresh");
    expect(statusEvents.map((e) => e.reason)).toEqual([
      "update",
      "context-loss",
      "recovered-to-canvas",
    ]);

    chart.dispose();
  });

  it("fences stale async render failures across updates and settles pending updates with disposed-instance", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const rev2 = makeRevisionDataset(rev1, "rev-2");
    const rev3 = makeRevisionDataset(rev1, "rev-3");
    const block1 = rev1.blocks[1]!.id;

    const mockGl = createMockWebGLAdapter(doc);

    let renderGate: ReturnType<typeof createDeferred<void>> | null = null;
    let prepareGate: ReturnType<typeof createDeferred<void>> | null = null;
    const releasedOnDispose: string[] = [];

    mockGl.onBeforeRender = async () => {
      if (renderGate) {
        const gate = renderGate;
        renderGate = null;
        await gate.promise;
      }
    };
    mockGl.onPrepare = async (ctx) => {
      if (prepareGate) {
        await prepareGate.promise;
        return {
          release: () => {
            releasedOnDispose.push(ctx.revision);
          },
        };
      }
      return undefined;
    };

    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: rev1, label: "Fencing Chart", backend: "auto" },
      {
        createWebglAdapter: () => mockGl.adapter,
      },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // 1. Stale async render started at gen 1, then update advances gen -> late gen-1 failure is fenced!
    const framesBefore = mockGl.renderedFrames.length;
    renderGate = createDeferred<void>();
    const staleRenderGate = renderGate;
    expect(chart.selectBlock(block1).ok).toBe(true); // schedules render blocked on staleRenderGate

    // Commit rev2 while previous render is paused -> advances generation and renders gen 2
    const upd2 = await chart.update({ dataset: rev2 });
    expect(upd2.ok).toBe(true);
    const framesAfterUpd2 = mockGl.renderedFrames.length;
    expect(framesAfterUpd2).toBeGreaterThan(framesBefore);

    // Reject stale gen-1 render -> fenced! Must NOT trigger context-loss recovery or render-error
    staleRenderGate.reject(new Error("Stale gen-1 draw error"));
    await new Promise((r) => setTimeout(r, 10));
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getStatus().activeBackend).toBe("pixi-webgl");
    expect(chart.getStatus().diagnostics.some((d) => d.code === "context-lost")).toBe(false);
    expect(mockGl.renderedFrames.length).toBe(framesAfterUpd2);

    // 2. Resize during pending update does not cancel the update; dispose settles with disposed-instance and releases candidate
    prepareGate = createDeferred<void>();
    const pendingRev3 = chart.update({ dataset: rev3 });
    await Promise.resolve();

    container.setRect({ width: 500, height: 400 });
    expect(chart.resize().ok).toBe(true);
    expect(chart.getStatus().width).toBe(500);

    // Dispose while pendingRev3 is still waiting -> settles with disposed-instance and releases candidate
    chart.dispose();
    prepareGate.resolve();
    const res3 = await pendingRev3;
    expect(res3.ok).toBe(false);
    if (!res3.ok) {
      expect(res3.diagnostics[0]!.code).toBe("disposed-instance");
    }
    expect(releasedOnDispose).toEqual(["rev-3"]);
  });

  it("preserves newly committed state in render-error on post-commit Canvas failure and applies latest resized host width when committing a pending update", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const rev2 = makeRevisionDataset(rev1, "rev-2");
    const rev3 = makeRevisionDataset(rev1, "rev-3");
    const block0 = rev1.blocks[0]!.id;
    const block1 = rev1.blocks[1]!.id;

    let failCanvasRender = false;
    const prepareGate = createDeferred<void>();
    let gateUsed = false;

    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: rev1, label: "PostCommit Canvas Fail Chart", backend: "canvas" },
      {
        createCanvasAdapter: () => {
          const fakeCanvas = doc.createElement("canvas");
          return {
            backendId: "canvas2d",
            async init(host) {
              (host as unknown as FakeElement).replaceChildren(fakeCanvas);
              return { supported: true, activeBackend: "canvas2d", reason: null };
            },
            async prepare() {
              if (!gateUsed) {
                gateUsed = true;
                await prepareGate.promise;
              }
            },
            async render() {
              if (failCanvasRender) {
                throw new Error("Post-commit Canvas 2D draw error");
              }
            },
            resize() {},
            getCanvas: () => fakeCanvas as unknown as HTMLCanvasElement,
            dispose() {
              fakeCanvas.remove();
            },
          };
        },
      },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;
    expect(chart.selectBlock(block0).ok).toBe(true);

    // Start pending update to rev2 while width is 800
    const pendingUpd2 = chart.update({ dataset: rev2 });
    await Promise.resolve();

    // Host resizes to 540 BEFORE rev2 commits
    container.setRect({ width: 540, height: 400 });
    expect(chart.resize().ok).toBe(true);
    expect(chart.getStatus().width).toBe(540);

    // Release rev2 -> commits with LATEST host width 540 (never overwrites with stale 800!)
    prepareGate.resolve();
    const res2 = await pendingUpd2;
    expect(res2.ok).toBe(true);
    expect(chart.getStatus().revision).toBe("rev-2");
    expect(chart.getStatus().width).toBe(540);
    expect(chart.getSelection()?.blockId).toBe(block0);

    // Now force post-commit Canvas 2D render failure on rev3 -> semantic commit MUST NOT roll back!
    failCanvasRender = true;
    const selEvents: SelectionChangeEvent[] = [];
    chart.on("selectionchange", (e) => selEvents.push(e));

    const res3 = await chart.update({ dataset: rev3 });
    expect(res3.ok).toBe(true);
    expect(chart.getStatus().state).toBe("render-error");
    expect(chart.getStatus().activeBackend).toBeNull();
    expect(chart.getStatus().revision).toBe("rev-3");
    expect(chart.getSelection()).toEqual({
      datasetId: rev3.datasetId,
      revision: "rev-3",
      blockId: block0,
    });
    expect(selEvents).toHaveLength(1);
    expect(selEvents[0]!.reason).toBe("revision-refresh");

    // Semantic controls remain usable in render-error
    expect(chart.selectBlock(block1).ok).toBe(true);
    expect(chart.getSelection()?.blockId).toBe(block1);

    chart.dispose();
  });

  it("preserves caller options.sequenceLabels across dataset-only updates and preserves raw dataset sequence labels across options-only updates", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const rev1 = structuredClone(compactDatasets["eligible-reverse-unequal"]!.unfiltered);
    const qSeq = rev1.sequences.find((s) => s.assemblyId === rev1.comparison.query.assemblyId)!;
    const sSeq = rev1.sequences.find((s) => s.assemblyId === rev1.comparison.subject.assemblyId)!;
    qSeq.label = "Raw Query Label";
    sSeq.label = "Raw Subject Label";

    const qKey = `${qSeq.assemblyId}\0${qSeq.id}`;
    const sKey = `${sSeq.assemblyId}\0${sSeq.id}`;

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: rev1,
      label: "Sequence Labels Continuity Chart",
      backend: "canvas",
      sequenceLabels: { [qKey]: "Caller Query Override" },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const summaryEl = container.querySelector('[data-role="semantic-summary"]')!;
    const trackLabelsEl = container.querySelector('[data-role="track-labels"]')!;
    expect(summaryEl.textContent).toContain("Caller Query Override");
    expect(summaryEl.textContent).toContain("Raw Subject Label");
    expect(trackLabelsEl.textContent).toContain("Caller Query Override");
    expect(trackLabelsEl.textContent).toContain("Raw Subject Label");

    // Direction 1: update({ dataset: preparedRev2 }) without options.sequenceLabels preserves caller override
    const rev2Raw = makeRevisionDataset(rev1, "rev-2");
    const prepRev2 = prepareDataset(rev2Raw);
    expect(prepRev2.ok).toBe(true);
    if (!prepRev2.ok) return;

    const updDatasetOnly = await chart.update({ dataset: prepRev2.value });
    expect(updDatasetOnly.ok).toBe(true);
    expect(summaryEl.textContent).toContain("Caller Query Override");
    expect(trackLabelsEl.textContent).toContain("Caller Query Override");

    // Direction 2: create with raw dataset labels, then update({ options: { sequenceLabels } }) without dataset preserves raw dataset labels as base
    chart.dispose();
    const { container: c2 } = createFakeContainer(doc, { width: 800, height: 400 });
    const created2 = await createParallelChart(c2 as unknown as HTMLElement, {
      dataset: rev1,
      label: "Dataset Base Labels Chart",
      backend: "canvas",
    });
    expect(created2.ok).toBe(true);
    if (!created2.ok) return;
    const chart2 = created2.value;

    const summary2 = c2.querySelector('[data-role="semantic-summary"]')!;
    const trackLabels2 = c2.querySelector('[data-role="track-labels"]')!;
    expect(summary2.textContent).toContain("Raw Query Label");
    expect(summary2.textContent).toContain("Raw Subject Label");

    const updOptionsOnly = await chart2.update({
      options: { sequenceLabels: { [qKey]: "Updated Query Override" } },
    });
    expect(updOptionsOnly.ok).toBe(true);
    expect(summary2.textContent).toContain("Updated Query Override");
    expect(summary2.textContent).toContain("Raw Subject Label");
    expect(trackLabels2.textContent).toContain("Updated Query Override");
    expect(trackLabels2.textContent).toContain("Raw Subject Label");

    // Clearing caller overrides with {} falls back cleanly to raw dataset labels
    const clearOverrides = await chart2.update({ options: { sequenceLabels: {} } });
    expect(clearOverrides.ok).toBe(true);
    expect(summary2.textContent).toContain("Raw Query Label");
    expect(summary2.textContent).toContain("Raw Subject Label");

    // Updating both dataset (raw) and overriding subject merges cleanly
    const rev3Raw = makeRevisionDataset(rev1, "rev-3");
    const updBoth = await chart2.update({
      dataset: rev3Raw,
      options: { sequenceLabels: { [sKey]: "Caller Subject Override" } },
    });
    expect(updBoth.ok).toBe(true);
    expect(summary2.textContent).toContain("Raw Query Label");
    expect(summary2.textContent).toContain("Caller Subject Override");

    chart2.dispose();
  });

  it("resolves pointer hover, pointerleave, click selection, and empty-space clear synchronously over committed geometry", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const prep = prepareDataset(rev1);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    const geom = layoutParallel(prep.value, { width: 800, height: 400 });
    expect(geom.ok).toBe(true);
    if (!geom.ok || geom.value.status !== "ready") return;

    const hitIndex = createRibbonHitIndex(geom.value);
    const hits = new Map<string, { clientX: number; clientY: number }>();
    for (const r of geom.value.ribbons) {
      const m = r.commands[0] as { type: "M"; x: number; y: number };
      const c = r.commands[3] as { type: "C"; x: number; y: number };
      const pt = { clientX: 0.5 * (m.x + c.x), clientY: m.y + 4 };
      const picked = hitIndex.pick(pt.clientX, pt.clientY, 2);
      if (picked !== null && !hits.has(picked)) {
        hits.set(picked, pt);
      }
    }
    const entries = [...hits.entries()];
    expect(entries.length).toBeGreaterThanOrEqual(2);
    const [id0, p0] = entries[0]!;
    const [id1, p1] = entries[1]!;

    const mockGl = createMockWebGLAdapter(doc);
    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: rev1, label: "Sync Pick Chart", backend: "auto" },
      {
        createWebglAdapter: () => mockGl.adapter,
      },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;
    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    const tooltipEl = container.querySelector('[data-role="hover-tooltip"]')!;
    expect(tooltipEl.style.display).toBe("none");

    // Hover transitions across ribbons, updates humanized hover tooltip, and clears on pointerleave
    const b0 = rev1.blocks.find((b) => b.id === id0)!;
    const b1 = rev1.blocks.find((b) => b.id === id1)!;
    canvasHost.dispatchEvent("pointermove", p0);
    await Promise.resolve();
    expect(mockGl.renderedFrames[mockGl.renderedFrames.length - 1]?.state.hoveredBlockId).toBe(id0);
    expect(tooltipEl.style.display).toBe("block");
    expect(tooltipEl.textContent).toContain(
      `${b0.query.sequence.sequenceId} → ${b0.subject.sequence.sequenceId}`,
    );
    expect(tooltipEl.textContent).toContain("Query:");
    expect(tooltipEl.textContent).toContain("Subject:");
    expect(tooltipEl.textContent).toContain("Members:");

    canvasHost.dispatchEvent("pointermove", p1);
    await Promise.resolve();
    expect(mockGl.renderedFrames[mockGl.renderedFrames.length - 1]?.state.hoveredBlockId).toBe(id1);
    expect(tooltipEl.style.display).toBe("block");
    expect(tooltipEl.textContent).toContain(
      `${b1.query.sequence.sequenceId} → ${b1.subject.sequence.sequenceId}`,
    );

    canvasHost.dispatchEvent("pointerleave");
    await Promise.resolve();
    expect(
      mockGl.renderedFrames[mockGl.renderedFrames.length - 1]?.state.hoveredBlockId,
    ).toBeNull();
    expect(tooltipEl.style.display).toBe("none");

    // Synchronous click selects immediately without waiting on microtasks
    canvasHost.dispatchEvent("click", p0);
    expect(chart.getSelection()?.blockId).toBe(id0);

    canvasHost.dispatchEvent("click", p1);
    expect(chart.getSelection()?.blockId).toBe(id1);

    // Click on empty background clears selection synchronously
    canvasHost.dispatchEvent("click", { clientX: 2, clientY: 2 });
    expect(chart.getSelection()).toBeNull();

    chart.dispose();
  });

  it("reads SequenceSummary.label from PreparedDataset without options.sequenceLabels, updates on revision change, and applies bare overrides", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const rev1Raw = structuredClone(compactDatasets["eligible-reverse-unequal"]!.unfiltered);
    const qSeq = rev1Raw.sequences.find(
      (s) => s.assemblyId === rev1Raw.comparison.query.assemblyId,
    )!;
    const sSeq = rev1Raw.sequences.find(
      (s) => s.assemblyId === rev1Raw.comparison.subject.assemblyId,
    )!;
    qSeq.label = "Prepared Query Chr1";
    sSeq.label = "Prepared Subject ChrA";

    const prep1 = prepareDataset(rev1Raw);
    expect(prep1.ok).toBe(true);
    if (!prep1.ok) return;

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: prep1.value,
      label: "Prepared Labels Chart",
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const summaryEl = container.querySelector('[data-role="semantic-summary"]')!;
    const trackLabelsEl = container.querySelector('[data-role="track-labels"]')!;
    expect(summaryEl.textContent).toContain("Prepared Query Chr1");
    expect(summaryEl.textContent).toContain("Prepared Subject ChrA");
    expect(trackLabelsEl.textContent).toContain("Prepared Query Chr1");
    expect(trackLabelsEl.textContent).toContain("Prepared Subject ChrA");

    // Revision update with changed PreparedDataset labels refreshes both summary and track-labels overlay
    const rev2Raw = makeRevisionDataset(rev1Raw, "rev-2");
    rev2Raw.sequences.find((s) => s.assemblyId === rev2Raw.comparison.query.assemblyId)!.label =
      "Prepared Query Rev2";
    rev2Raw.sequences.find((s) => s.assemblyId === rev2Raw.comparison.subject.assemblyId)!.label =
      "";
    const prep2 = prepareDataset(rev2Raw);
    expect(prep2.ok).toBe(true);
    if (!prep2.ok) return;

    const updRev = await chart.update({ dataset: prep2.value });
    expect(updRev.ok).toBe(true);
    expect(summaryEl.textContent).toContain("Prepared Query Rev2");
    expect(summaryEl.textContent).not.toContain("Prepared Query Chr1");
    expect(summaryEl.textContent).toContain(`${sSeq.id}:`);
    expect(trackLabelsEl.textContent).toContain("Prepared Query Rev2");
    expect(trackLabelsEl.textContent).not.toContain("Prepared Subject ChrA");
    expect(trackLabelsEl.textContent).toContain(sSeq.id);

    // Bare sequenceId caller override takes precedence over PreparedDataset label
    const updOverride = await chart.update({
      options: { sequenceLabels: { [qSeq.id]: "Bare Caller Override" } },
    });
    expect(updOverride.ok).toBe(true);
    expect(summaryEl.textContent).toContain("Bare Caller Override");
    expect(summaryEl.textContent).not.toContain("Prepared Query Rev2");
    expect(trackLabelsEl.textContent).toContain("Bare Caller Override");
    expect(trackLabelsEl.textContent).not.toContain("Prepared Query Rev2");

    // Re-passing an equivalent sequenceLabels override is suppressed as a no-op
    let statusEvents = 0;
    const unsub = chart.on("statuschange", () => {
      statusEvents++;
    });
    const genBeforeNoop = chart.getStatus().generation;
    const updNoop = await chart.update({
      options: { sequenceLabels: { [qSeq.id]: "Bare Caller Override" } },
    });
    expect(updNoop.ok).toBe(true);
    expect(chart.getStatus().generation).toBe(genBeforeNoop);
    expect(statusEvents).toBe(0);
    if (unsub.ok) unsub.value();

    // Simultaneous qualified + bare overrides: qualified wins over bare and SequenceSummary.label
    const qQualKey = `${qSeq.assemblyId}\0${qSeq.id}`;
    const updThreeTier = await chart.update({
      options: {
        sequenceLabels: {
          [qSeq.id]: "Bare Caller Override",
          [qQualKey]: "Qualified Caller Override",
        },
      },
    });
    expect(updThreeTier.ok).toBe(true);
    expect(summaryEl.textContent).toContain("Qualified Caller Override");
    expect(summaryEl.textContent).not.toContain("Bare Caller Override");
    expect(trackLabelsEl.textContent).toContain("Qualified Caller Override");
    expect(trackLabelsEl.textContent).not.toContain("Bare Caller Override");

    // Clearing caller overrides with {} restores PreparedDataset SequenceSummary.label
    const updClear = await chart.update({ options: { sequenceLabels: {} } });
    expect(updClear.ok).toBe(true);
    expect(summaryEl.textContent).toContain("Prepared Query Rev2");
    expect(trackLabelsEl.textContent).toContain("Prepared Query Rev2");

    chart.dispose();
  });

  it("resolves canonical eligible blocks and formatted select options from listBlocks while suspended at 0x0", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 0, height: 0 });
    const raw = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    expect(raw.blocks.length).toBeGreaterThanOrEqual(2);
    const prep = prepareDataset(raw);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const firstId = raw.blocks[0]!.id;
    const secondId = raw.blocks[1]!.id;

    // Pass visibleBlockIds in reverse order while suspended; canonical block order must win
    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: prep.value,
      label: "Suspended List Chart",
      backend: "canvas",
      height: 0,
      visibleBlockIds: [secondId, firstId],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    expect(chart.getStatus().state).toBe("suspended");
    expect(chart.getStatus().eligibleBlockCount).toBe(2);

    const selectEl = container.querySelector('[data-role="block-list"]')!;
    const optionValues = selectEl.children.map((opt) => opt.value);
    expect(optionValues).toEqual(["", firstId, secondId]);
    expect(selectEl.children[1]!.textContent).toContain(firstId);
    expect(selectEl.children[1]!.textContent).toContain("0-based half-open");
    expect(selectEl.children[1]!.textContent).toContain(
      `coverage: ${raw.blocks[0]!.membershipCoverage}`,
    );

    // Filtering while still suspended updates eligible blocks and select options accurately
    const updFilter = await chart.update({ options: { visibleBlockIds: [secondId] } });
    expect(updFilter.ok).toBe(true);
    expect(chart.getStatus().state).toBe("suspended");
    expect(chart.getStatus().eligibleBlockCount).toBe(1);
    expect(selectEl.children.map((opt) => opt.value)).toEqual(["", secondId]);
    expect(chart.selectBlock(firstId).ok).toBe(false);
    expect(chart.selectBlock(secondId).ok).toBe(true);
    expect(chart.getSelection()?.blockId).toBe(secondId);

    chart.dispose();
  });
});
