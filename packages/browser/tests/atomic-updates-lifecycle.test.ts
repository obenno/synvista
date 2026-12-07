import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { prepareDataset, type ParallelGeometry, type SyntenyDataset } from "@synvista/core";
import { createParallelChartInternal } from "../src/chart.js";
import {
  createParallelChart,
  type BrowserDiagnostic,
  type SelectionChangeEvent,
  type StatusChangeEvent,
} from "../src/index.js";
import type {
  RenderFrameState,
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
} from "../src/renderer-types.js";
import {
  createFakeContainer,
  FakeDocument,
  FakeElement,
  FakeResizeObserver,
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

function createMockWebGLAdapter(doc: FakeDocument): {
  readonly adapter: RendererAdapter;
  readonly renderedFrames: Array<{ geometry: ParallelGeometry; state: RenderFrameState }>;
  disposed: boolean;
  failNextRender: string | null;
  pickReturn: string | null;
  triggerLost: (reason?: string) => void;
} {
  let canvas: FakeElement | null = null;
  let callbacks: RendererCallbacks | null = null;
  const renderedFrames: Array<{ geometry: ParallelGeometry; state: RenderFrameState }> = [];

  const ctrl = {
    renderedFrames,
    disposed: false,
    failNextRender: null as string | null,
    pickReturn: null as string | null,
    triggerLost(reason = "Simulated WebGL context loss") {
      callbacks?.onContextLost(reason);
    },
    adapter: {
      backendId: "pixi-webgl" as const,
      async init(
        host: HTMLElement,
        size: { width: number; height: number },
        dpr: number,
        cbs: RendererCallbacks,
      ): Promise<RendererInitResult> {
        callbacks = cbs;
        canvas = doc.createElement("canvas");
        canvas.width = Math.max(1, Math.round(size.width * dpr));
        canvas.height = Math.max(1, Math.round(size.height * dpr));
        canvas.setRect({ left: 0, top: 0, width: size.width, height: size.height });
        (host as unknown as FakeElement).replaceChildren(canvas);
        return { supported: true, activeBackend: "pixi-webgl", reason: null };
      },
      async render(geometry: ParallelGeometry, state: RenderFrameState): Promise<void> {
        if (ctrl.failNextRender !== null) {
          const msg = ctrl.failNextRender;
          ctrl.failNextRender = null;
          throw new Error(msg);
        }
        renderedFrames.push({ geometry, state });
      },
      resize(width: number, height: number, dpr: number): void {
        if (canvas) {
          canvas.width = width > 0 ? Math.max(1, Math.round(width * dpr)) : 0;
          canvas.height = height > 0 ? Math.max(1, Math.round(height * dpr)) : 0;
          canvas.setRect({ width, height });
        }
      },
      async pick(): Promise<string | null> {
        return ctrl.pickReturn;
      },
      getCanvas(): HTMLCanvasElement | null {
        return ctrl.disposed ? null : (canvas as unknown as HTMLCanvasElement);
      },
      getResourceCounts() {
        return {
          canvases: ctrl.disposed ? 0 : 1,
          listeners: ctrl.disposed ? 0 : 1,
          gpuBuffers: 0,
          disposed: ctrl.disposed,
        };
      },
      dispose(): void {
        ctrl.disposed = true;
        canvas?.remove();
        canvas = null;
      },
    },
  };
  return ctrl;
}

const compactDatasets = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixtures/canonical/compact/datasets.json"), "utf8"),
) as Record<string, { unfiltered: SyntenyDataset; referenceFiltered: SyntenyDataset }>;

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
        prepareCandidate: async (ctx) => {
          const gate = createDeferred<void>();
          gates.set(ctx.revision, gate);
          await gate.promise;
          return {
            release: () => {
              releasedRevs.push(ctx.revision);
            },
          };
        },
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
        prepareCandidate: async () => {
          await gate.promise;
        },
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

    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: rev1, label: "Precommit vs Postcommit Chart", backend: "auto" },
      {
        webglAdapterFactory: () => mockGl.adapter,
        prepareCandidate: async () => {
          if (failPrepare) {
            throw new Error("Simulated GPU staging buffer allocation failed");
          }
        },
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

  it("fences stale async picking and rendering across update, resize, and disposal, and settles pending updates with disposed-instance", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const rev2 = makeRevisionDataset(rev1, "rev-2");
    const rev3 = makeRevisionDataset(rev1, "rev-3");
    const block0 = rev1.blocks[0]!.id;
    const block1 = rev1.blocks[1]!.id;

    const mockGl = createMockWebGLAdapter(doc);
    mockGl.pickReturn = block0;

    let pickGate: ReturnType<typeof createDeferred<void>> | null = null;
    let renderGate: ReturnType<typeof createDeferred<void>> | null = null;
    let prepareGate: ReturnType<typeof createDeferred<void>> | null = null;
    const releasedOnDispose: string[] = [];

    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: rev1, label: "Fencing Chart", backend: "auto" },
      {
        webglAdapterFactory: () => mockGl.adapter,
        beforePick: async () => {
          if (pickGate) await pickGate.promise;
        },
        beforeRenderFrame: async () => {
          if (renderGate) await renderGate.promise;
        },
        prepareCandidate: async (ctx) => {
          if (prepareGate) {
            await prepareGate.promise;
            return {
              release: () => {
                releasedOnDispose.push(ctx.revision);
              },
            };
          }
          return undefined;
        },
      },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    // 1. Stale async pick started at gen 1, then resize advances gen -> late pick result is fenced!
    pickGate = createDeferred<void>();
    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    canvasHost.dispatchEvent("click", { clientX: 100, clientY: 100 });
    await Promise.resolve();

    container.setRect({ width: 640, height: 400 });
    expect(chart.resize().ok).toBe(true);
    expect(chart.getStatus().width).toBe(640);

    // Resolve stale pick -> must NOT select block0!
    pickGate.resolve();
    pickGate = null;
    await new Promise((r) => setTimeout(r, 10));
    expect(chart.getSelection()).toBeNull();

    // 2. Stale async render started at gen N, then update advances gen -> stale render is skipped!
    const framesBefore = mockGl.renderedFrames.length;
    renderGate = createDeferred<void>();
    expect(chart.selectBlock(block1).ok).toBe(true); // schedules render blocked on renderGate
    const staleRenderGate = renderGate;
    renderGate = null;

    // Commit rev2 while previous render is paused -> advances generation
    const upd2 = await chart.update({ dataset: rev2 });
    expect(upd2.ok).toBe(true);
    const framesAfterUpd2 = mockGl.renderedFrames.length;
    expect(framesAfterUpd2).toBeGreaterThan(framesBefore);

    // Release stale render gate -> MUST NOT paint a stale frame!
    staleRenderGate.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(mockGl.renderedFrames.length).toBe(framesAfterUpd2);

    // 3. Resize during pending update does not cancel the update and update commits with latest host width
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
        canvasAdapterFactory: () => {
          const fakeCanvas = doc.createElement("canvas");
          return {
            backendId: "canvas2d",
            async init(host) {
              (host as unknown as FakeElement).replaceChildren(fakeCanvas);
              return { supported: true, activeBackend: "canvas2d", reason: null };
            },
            async render() {
              if (failCanvasRender) {
                throw new Error("Post-commit Canvas 2D draw error");
              }
            },
            resize() {},
            async pick() {
              return null;
            },
            getCanvas: () => fakeCanvas as unknown as HTMLCanvasElement,
            getResourceCounts: () => ({
              canvases: 1,
              listeners: 0,
              gpuBuffers: 0,
              disposed: false,
            }),
            dispose() {
              fakeCanvas.remove();
            },
          };
        },
        prepareCandidate: async () => {
          if (!gateUsed) {
            gateUsed = true;
            await prepareGate.promise;
          }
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

  it("fences async pointer picks across overlapping pointermove/click picks and pointerleave within the same generation", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const block0 = rev1.blocks[0]!.id;
    const block1 = rev1.blocks[1]!.id;

    const mockGl = createMockWebGLAdapter(doc);
    const pickQueue: Array<{
      readonly gate: ReturnType<typeof createDeferred<void>>;
      readonly result: string | null;
    }> = [];
    let callIndex = 0;

    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      { dataset: rev1, label: "Pick Fencing Chart", backend: "auto" },
      {
        webglAdapterFactory: () => mockGl.adapter,
        beforePick: async () => {
          const entry = pickQueue[callIndex++];
          if (entry) {
            await entry.gate.promise;
            mockGl.pickReturn = entry.result;
          }
        },
      },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;
    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;

    // Case A: Overlapping hover picks — pick 1 (block0) resolves AFTER pick 2 (block1)
    const hover1Gate = createDeferred<void>();
    const hover2Gate = createDeferred<void>();
    pickQueue.push({ gate: hover1Gate, result: block0 }, { gate: hover2Gate, result: block1 });

    canvasHost.dispatchEvent("pointermove", { clientX: 100, clientY: 100 });
    canvasHost.dispatchEvent("pointermove", { clientX: 200, clientY: 100 });

    // Pick 2 resolves first -> hoveredBlockId becomes block1
    hover2Gate.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(mockGl.renderedFrames[mockGl.renderedFrames.length - 1]?.state.hoveredBlockId).toBe(
      block1,
    );
    const framesAfterHover2 = mockGl.renderedFrames.length;

    // Pick 1 resolves late -> fenced! Must NOT overwrite hoveredBlockId back to block0
    hover1Gate.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(mockGl.renderedFrames.length).toBe(framesAfterHover2);
    expect(mockGl.renderedFrames[mockGl.renderedFrames.length - 1]?.state.hoveredBlockId).toBe(
      block1,
    );

    // Clear hover via pointerleave before Case B
    canvasHost.dispatchEvent("pointerleave");
    await new Promise((r) => setTimeout(r, 10));
    expect(
      mockGl.renderedFrames[mockGl.renderedFrames.length - 1]?.state.hoveredBlockId,
    ).toBeNull();
    const framesAfterLeave = mockGl.renderedFrames.length;

    // Case B: pointerleave fires while a hover pick is in flight (hoveredBlockId is currently null)
    const hover3Gate = createDeferred<void>();
    pickQueue.push({ gate: hover3Gate, result: block0 });

    canvasHost.dispatchEvent("pointermove", { clientX: 100, clientY: 100 });
    await Promise.resolve();
    canvasHost.dispatchEvent("pointerleave");

    // In-flight hover pick resolves AFTER pointerleave -> fenced! Must stay null with no render
    hover3Gate.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(mockGl.renderedFrames.length).toBe(framesAfterLeave);
    expect(
      mockGl.renderedFrames[mockGl.renderedFrames.length - 1]?.state.hoveredBlockId,
    ).toBeNull();

    // Case C: Overlapping click picks — click 1 (block0) resolves AFTER click 2 (block1)
    const click1Gate = createDeferred<void>();
    const click2Gate = createDeferred<void>();
    pickQueue.push({ gate: click1Gate, result: block0 }, { gate: click2Gate, result: block1 });

    canvasHost.dispatchEvent("click", { clientX: 100, clientY: 100 });
    canvasHost.dispatchEvent("click", { clientX: 200, clientY: 100 });

    click2Gate.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(chart.getSelection()?.blockId).toBe(block1);

    // Click 1 resolves late -> fenced! Selection must stay block1 (neither reverted to block0 nor cleared)
    click1Gate.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(chart.getSelection()?.blockId).toBe(block1);

    chart.dispose();
  });
});
