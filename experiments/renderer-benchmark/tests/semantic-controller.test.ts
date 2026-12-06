import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { prepareDataset, type ParallelGeometry, type SyntenyDataset } from "@synvista/core";
import { pickRibbonOracle } from "../src/oracle.js";
import { createBenchmarkChartController } from "../src/semantic-controller.js";
import type {
  CandidateId,
  FailureInjectionHooks,
  RenderState,
  RendererAdapter,
  RendererCapabilities,
  ResourceCounts,
} from "../src/types.js";
import { buildSyntheticDataset, getScenarioSpec } from "../src/workloads.js";

function makeDeferred<T = void>(): {
  promise: Promise<T>;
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

class StubRendererAdapter implements RendererAdapter {
  readonly candidateId: CandidateId;
  initCalls = 0;
  renderCalls = 0;
  pickCalls = 0;
  resizeCalls = 0;
  disposeCalls = 0;
  lastGeometry: ParallelGeometry | null = null;
  lastRenderState: RenderState | null = null;
  lastPickCoords: { x: number; y: number } | null = null;
  lastResize: { width: number; height: number; dpr: number } | null = null;
  hooks: FailureInjectionHooks = {};
  nextInitDeferred: ReturnType<typeof makeDeferred<void>> | null = null;
  nextRenderDeferred: ReturnType<typeof makeDeferred<void>> | null = null;
  nextPickDeferred: ReturnType<typeof makeDeferred<string | null>> | null = null;
  private disposed = false;
  private initialized = false;

  constructor(candidateId: CandidateId) {
    this.candidateId = candidateId;
  }

  async init(
    _container: HTMLElement | null,
    _size: { width: number; height: number },
    _dpr: number,
    hooks?: FailureInjectionHooks,
  ): Promise<RendererCapabilities> {
    this.initCalls++;
    this.hooks = hooks ?? {};
    if (this.nextInitDeferred) {
      const d = this.nextInitDeferred;
      this.nextInitDeferred = null;
      await d.promise;
    }
    if (this.hooks.failInit) {
      throw new Error(`Injected init failure on ${this.candidateId}`);
    }
    if (this.candidateId === "canvas2d" && this.hooks.failCanvasFallback) {
      throw new Error("Injected secondary Canvas fallback failure");
    }
    this.initialized = true;
    return this.getCapabilities();
  }

  async render(geometry: ParallelGeometry, state: RenderState): Promise<void> {
    this.renderCalls++;
    if (this.nextRenderDeferred) {
      const d = this.nextRenderDeferred;
      this.nextRenderDeferred = null;
      await d.promise;
    } else if (this.hooks.delayRenderMs && this.hooks.delayRenderMs > 0) {
      await new Promise((r) => setTimeout(r, this.hooks.delayRenderMs));
    }
    this.lastGeometry = geometry;
    this.lastRenderState = state;
  }

  async pick(cssX: number, cssY: number): Promise<string | null> {
    this.pickCalls++;
    this.lastPickCoords = { x: cssX, y: cssY };
    if (this.nextPickDeferred) {
      const d = this.nextPickDeferred;
      this.nextPickDeferred = null;
      return d.promise;
    }
    if (this.hooks.delayPickMs && this.hooks.delayPickMs > 0) {
      await new Promise((r) => setTimeout(r, this.hooks.delayPickMs));
    }
    if (!this.lastGeometry || this.lastGeometry.status !== "ready") return null;
    return pickRibbonOracle(this.lastGeometry.ribbons, cssX, cssY, this.lastGeometry.hitTolerance);
  }

  async resize(width: number, height: number, dpr: number): Promise<void> {
    this.resizeCalls++;
    this.lastResize = { width, height, dpr };
  }

  async simulateContextLoss(): Promise<void> {
    // Controller drives context-loss transition
  }

  getCapabilities(): RendererCapabilities {
    return {
      candidateId: this.candidateId,
      requestedBackend: this.candidateId,
      activeBackend: this.initialized && !this.disposed ? this.candidateId : null,
      hardwareAccelerated: this.candidateId.startsWith("pixi"),
      webglRenderer: this.candidateId.startsWith("pixi") ? "Stub GPU" : null,
      webglVendor: this.candidateId.startsWith("pixi") ? "Stub Vendor" : null,
      webgpuAdapterInfo: null,
      supported: true,
      unsupportedReason: null,
    };
  }

  getResourceCounts(): ResourceCounts {
    return {
      canvases: this.initialized && !this.disposed ? 1 : 0,
      listeners: 0,
      observers: 0,
      gpuBuffers: this.initialized && !this.disposed && this.candidateId.startsWith("pixi") ? 2 : 0,
      textures: 0,
      graphicsObjects: this.lastGeometry && !this.disposed ? this.lastGeometry.ribbons.length : 0,
      estimatedGpuBytes: 0,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    this.disposeCalls++;
    this.disposed = true;
    this.initialized = false;
  }
}

// Minimal pure-Node mock DOM element/document to test accessible DOM generation & isolation without JSDOM
interface MockElement {
  tagName: string;
  id: string;
  textContent: string;
  value: string;
  type: string;
  size: number;
  disabled: boolean;
  attributes: Map<string, string>;
  children: MockElement[];
  parentNode: MockElement | null;
  listeners: Map<string, Array<(ev: unknown) => void>>;
  ownerDocument: MockDocument;
  focused: boolean;
  replaceChildrenCalls: number;
  rect: { left: number; top: number; width: number; height: number };
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | null;
  appendChild(child: MockElement): MockElement;
  removeChild(child: MockElement): MockElement;
  remove(): void;
  replaceChildren(...nodes: MockElement[]): void;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
  removeEventListener(type: string, fn: (ev: unknown) => void): void;
  dispatchEvent(ev: { type: string; key?: string; clientX?: number; clientY?: number }): void;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  querySelector(selector: string): MockElement | null;
  focus(): void;
}

class MockDocument {
  createElement(tag: string): MockElement {
    const doc = this;
    const el: MockElement = {
      tagName: tag.toUpperCase(),
      id: "",
      textContent: "",
      value: "",
      type: "",
      size: 0,
      disabled: false,
      attributes: new Map(),
      children: [],
      parentNode: null,
      listeners: new Map(),
      ownerDocument: doc,
      focused: false,
      replaceChildrenCalls: 0,
      rect: { left: 0, top: 0, width: 800, height: 400 },
      setAttribute(k, v) {
        this.attributes.set(k, v);
        if (k === "id") this.id = v;
      },
      getAttribute(k) {
        return this.attributes.get(k) ?? null;
      },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      remove() {
        this.parentNode?.removeChild(this);
      },
      replaceChildren(...nodes) {
        this.replaceChildrenCalls++;
        for (const c of this.children) c.parentNode = null;
        this.children = [];
        for (const n of nodes) this.appendChild(n);
      },
      addEventListener(type, fn) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      },
      removeEventListener(type, fn) {
        const list = this.listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatchEvent(ev) {
        const list = this.listeners.get(ev.type) ?? [];
        for (const fn of [...list]) fn(ev);
      },
      getBoundingClientRect() {
        return this.rect;
      },
      querySelector(selector: string) {
        const tag = selector.toUpperCase();
        for (const child of this.children) {
          const found = findElement(child, (e) => e.tagName === tag);
          if (found) return found;
        }
        return null;
      },
      focus() {
        this.focused = true;
      },
    };
    return el;
  }
}

function findElement(
  root: MockElement,
  predicate: (el: MockElement) => boolean,
): MockElement | null {
  if (predicate(root)) return root;
  for (const child of root.children) {
    const found = findElement(child, predicate);
    if (found) return found;
  }
  return null;
}

function makeSimpleDataset(
  datasetId: string,
  revision: string,
  blockIds: string[],
): SyntenyDataset {
  const srcId = `src-${datasetId}`;
  return {
    schemaVersion: "0.1.0",
    datasetId,
    revision,
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "asm-q", annotationSetId: "ann-q", sequenceIds: ["chrQ1"] },
      subject: { assemblyId: "asm-s", annotationSetId: "ann-s", sequenceIds: ["chrS1"] },
    },
    assemblies: [
      { id: "asm-q", accession: null },
      { id: "asm-s", accession: null },
    ],
    sequences: [
      { assemblyId: "asm-q", id: "chrQ1", length: 10_000 },
      { assemblyId: "asm-s", id: "chrS1", length: 10_000 },
    ],
    annotationSets: [
      { id: "ann-q", assemblyId: "asm-q", version: null },
      { id: "ann-s", assemblyId: "asm-s", version: null },
    ],
    features: [],
    anchorPairs: [],
    observations: [],
    blocks: blockIds.map((id, i) => ({
      id,
      query: {
        sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" },
        start: 100 + i * 1000,
        end: 800 + i * 1000,
      },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: 100 + i * 1000,
        end: 800 + i * 1000,
      },
      orientation: i % 3 === 0 ? "forward" : i % 3 === 1 ? "reverse" : "unknown",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    })),
    memberships: [],
    sources: [
      {
        id: srcId,
        kind: "synthetic",
        label: datasetId,
        uri: null,
        sha256: null,
        producer: { name: "test", version: "1" },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: [srcId], transformations: [] },
  };
}

describe("semantic-controller: creation, empty/block-only, two-instance isolation & DOM accessibility", () => {
  it("rejects invalid dataset or invalid options before attaching DOM", async () => {
    const doc = new MockDocument();
    const container = doc.createElement("div");

    const badDatasetRes = await createBenchmarkChartController(
      container as unknown as HTMLElement,
      {
        dataset: { broken: true } as unknown as SyntenyDataset,
        label: "Bad Chart",
        candidateId: "canvas2d",
        adapterFactory: (id) => new StubRendererAdapter(id),
      },
    );
    assert.equal(badDatasetRes.ok, false);
    assert.equal(container.children.length, 0);

    const ds = makeSimpleDataset("ds-1", "r1", ["b1"]);
    const badHeightRes = await createBenchmarkChartController(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Bad Size",
      width: 800,
      height: -10,
      candidateId: "canvas2d",
      adapterFactory: (id) => new StubRendererAdapter(id),
    });
    assert.equal(badHeightRes.ok, false);
    assert.equal(container.children.length, 0);
  });

  it("handles valid, empty-dataset, block-only-dataset, and zero-size suspend/resume", async () => {
    const emptyDs = buildSyntheticDataset(getScenarioSpec("empty-dataset"));
    const emptyRes = await createBenchmarkChartController(null, {
      dataset: emptyDs,
      label: "Empty Chart",
      candidateId: "canvas2d",
      adapterFactory: (id) => new StubRendererAdapter(id),
    });
    assert.equal(emptyRes.ok, true);
    assert.equal(emptyRes.value!.getStatus().state, "ready");
    assert.equal(emptyRes.value!.getStatus().emptyLabel, "No blocks");
    assert.equal(emptyRes.value!.getStatus().eligibleBlockCount, 0);
    emptyRes.value!.dispose();

    const blockOnlyDs = buildSyntheticDataset(getScenarioSpec("block-only-dataset"));
    const boRes = await createBenchmarkChartController(null, {
      dataset: blockOnlyDs,
      label: "Block Only",
      width: 0,
      height: 0,
      candidateId: "canvas2d",
      adapterFactory: (id) => new StubRendererAdapter(id),
    });
    assert.equal(boRes.ok, true);
    assert.equal(boRes.value!.getStatus().state, "suspended");
    // Resume on adequate resize without a new revision
    const resumed = await boRes.value!.resize(800, 400, 2);
    assert.equal(resumed.ok, true);
    assert.equal(boRes.value!.getStatus().state, "ready");
    assert.equal(boRes.value!.getStatus().eligibleBlockCount, 12);
    boRes.value!.dispose();
  });

  it("isolates two simultaneous chart instances, renders unique semantic controls, and allows disposal in either order", async () => {
    const doc = new MockDocument();
    const host0 = doc.createElement("div");
    const host1 = doc.createElement("div");
    const ds = makeSimpleDataset("shared-ds", "r1", ["b0", "b1", "b2"]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);

    const adapters: StubRendererAdapter[] = [];
    const c0Res = await createBenchmarkChartController(host0 as unknown as HTMLElement, {
      dataset: prep.value,
      label: "Chart Alpha",
      candidateId: "canvas2d",
      adapterFactory: (id) => {
        const a = new StubRendererAdapter(id);
        adapters.push(a);
        return a;
      },
    });
    const c1Res = await createBenchmarkChartController(host1 as unknown as HTMLElement, {
      dataset: prep.value,
      label: "Chart Beta",
      candidateId: "canvas2d",
      adapterFactory: (id) => {
        const a = new StubRendererAdapter(id);
        adapters.push(a);
        return a;
      },
    });
    assert.equal(c0Res.ok, true);
    assert.equal(c1Res.ok, true);
    const c0 = c0Res.value!;
    const c1 = c1Res.value!;

    // Unique DOM IDs & unknown orientation text rendered explicitly
    const sel0 = findElement(host0, (e) => e.tagName === "SELECT")!;
    const sel1 = findElement(host1, (e) => e.tagName === "SELECT")!;
    assert.ok(sel0 && sel1);
    assert.notEqual(sel0.id, sel1.id);
    // Option for b2 (unknown orientation) must explicitly say "orientation unknown"
    const unkOpt = sel0.children.find((o) => o.value === "b2")!;
    assert.ok(unkOpt.textContent.includes("orientation unknown"));
    assert.ok(unkOpt.textContent.includes("[2100, 2800)"));

    // Selecting on c0 does not affect c1 and does NOT steal focus
    const selRes = c0.selectBlock("b2", "api");
    assert.equal(selRes.ok, true);
    assert.equal(c0.getSelection()?.blockId, "b2");
    assert.equal(c1.getSelection(), null);
    assert.equal(sel0.value, "b2");
    assert.equal(sel0.focused, false);

    // Keyboard Escape on select clears selection with keyboard reason
    const c0Events: string[] = [];
    c0.on("selectionchange", (ev) => c0Events.push(`${ev.reason}:${ev.blockId}`));
    sel0.dispatchEvent({ type: "keydown", key: "Escape" });
    assert.equal(c0.getSelection(), null);
    assert.deepEqual(c0Events, ["keyboard:null"]);

    // Dispose c0 first -> c1 stays completely functional and its DOM stays intact!
    c0.dispose();
    assert.equal(host0.children.length, 0);
    assert.equal(host1.children.length, 1);
    assert.equal(c0.getStatus().state, "disposed");
    assert.equal(c0.getSelection(), null);
    assert.equal(c0.selectBlock("b0").ok, false);
    assert.equal(c0.selectBlock("b0").diagnostics[0]?.code, "disposed-instance");
    // Idempotent second dispose
    assert.equal(c0.dispose().ok, true);

    assert.equal(c1.selectBlock("b1", "api").ok, true);
    assert.equal(c1.getSelection()?.blockId, "b1");
    c1.dispose();
    assert.equal(host1.children.length, 0);

    // Dispose c1 first in a second pair -> c0 stays completely functional!
    const c0bRes = await createBenchmarkChartController(host0 as unknown as HTMLElement, {
      dataset: prep.value,
      label: "Chart Alpha 2",
      candidateId: "canvas2d",
      adapterFactory: (id) => new StubRendererAdapter(id),
    });
    const c1bRes = await createBenchmarkChartController(host1 as unknown as HTMLElement, {
      dataset: prep.value,
      label: "Chart Beta 2",
      candidateId: "canvas2d",
      adapterFactory: (id) => new StubRendererAdapter(id),
    });
    const c0b = c0bRes.value!;
    const c1b = c1bRes.value!;
    c1b.dispose();
    assert.equal(host1.children.length, 0);
    assert.equal(host0.children.length, 1);
    assert.equal(c0b.selectBlock("b0", "api").ok, true);
    // Invalid selection must NOT clear existing valid selection!
    const badSel = c0b.selectBlock("does-not-exist", "api");
    assert.equal(badSel.ok, false);
    assert.equal(c0b.getSelection()?.blockId, "b0");
    // Disposal from inside a listener takes immediate precedence and stops subsequent listeners
    let laterListenerCalled = false;
    c0b.on("selectionchange", () => {
      c0b.dispose();
    });
    c0b.on("selectionchange", () => {
      laterListenerCalled = true;
    });
    c0b.selectBlock("b1", "api");
    assert.equal(laterListenerCalled, false);
    assert.equal(c0b.getStatus().state, "disposed");
    assert.equal(host0.children.length, 0);
  });
});

describe("semantic-controller: updates, selection continuity, no-op, reentrancy, and async fencing", () => {
  it("enforces selection continuity (revision-refresh, filtered-out, block-removed, dataset-replaced) and no-op suppression", async () => {
    const adapter = new StubRendererAdapter("canvas2d");
    const ds1 = makeSimpleDataset("ds-A", "rev-1", ["b0", "b1", "b2"]);
    const res = await createBenchmarkChartController(null, {
      dataset: ds1,
      label: "Continuity",
      candidateId: "canvas2d",
      adapterFactory: () => adapter,
    });
    assert.equal(res.ok, true);
    const ctrl = res.value!;

    const events: string[] = [];
    ctrl.on("selectionchange", (e) =>
      events.push(`sel:${e.datasetId}:${e.revision}:${e.blockId}:${e.reason}`),
    );
    ctrl.on("statuschange", (e) => events.push(`status:${e.status.state}:${e.reason}`));

    // Select b1
    ctrl.selectBlock("b1", "api");
    // No-op re-select of b1 emits nothing
    const beforeNoopLen = events.length;
    ctrl.selectBlock("b1", "api");
    assert.equal(events.length, beforeNoopLen);

    // No-op update with identical dataset & options suppresses re-render & events
    const rendersBeforeNoop = adapter.renderCalls;
    const noopRes = await ctrl.update({ dataset: ds1 });
    assert.equal(noopRes.ok, true);
    assert.equal(adapter.renderCalls, rendersBeforeNoop);
    assert.equal(events.length, beforeNoopLen);

    // 1. Same dataset, new revision keeping b1 -> revision-refresh
    events.length = 0;
    const ds1Rev2 = makeSimpleDataset("ds-A", "rev-2", ["b0", "b1", "b2"]);
    const u1 = await ctrl.update({ dataset: ds1Rev2 });
    assert.equal(u1.ok, true);
    assert.equal(ctrl.getSelection()?.blockId, "b1");
    assert.equal(ctrl.getSelection()?.revision, "rev-2");
    assert.equal(events[0], "sel:ds-A:rev-2:b1:revision-refresh");
    assert.ok(events[1]?.startsWith("status:ready:"));

    // 2. Same dataset+revision with visibleBlockIds excluding b1 -> filtered-out
    events.length = 0;
    const u2 = await ctrl.update({ visibleBlockIds: ["b0", "b2"] });
    assert.equal(u2.ok, true);
    assert.equal(ctrl.getSelection(), null);
    assert.equal(events[0], "sel:ds-A:rev-2:null:filtered-out");

    // 3. Re-select b2, then update to rev-3 removing b2 -> block-removed
    ctrl.selectBlock("b2", "api");
    events.length = 0;
    const ds1Rev3 = makeSimpleDataset("ds-A", "rev-3", ["b0", "b1"]);
    const u3 = await ctrl.update({ dataset: ds1Rev3, visibleBlockIds: null });
    assert.equal(u3.ok, true);
    assert.equal(ctrl.getSelection(), null);
    assert.equal(events[0], "sel:ds-A:rev-3:null:block-removed");

    // 4. Select b0, then replace with different datasetId ds-B ALSO containing b0 -> dataset-replaced
    ctrl.selectBlock("b0", "api");
    events.length = 0;
    const dsB = makeSimpleDataset("ds-B", "rev-1", ["b0", "b1"]);
    const u4 = await ctrl.update({ dataset: dsB });
    assert.equal(u4.ok, true);
    assert.equal(ctrl.getSelection(), null);
    assert.equal(events[0], "sel:ds-B:rev-1:null:dataset-replaced");

    // 5. Invalid update (fingerprint mismatch for ds-A/rev-1 or invalid dataset) preserves committed ds-B
    const badDs = { broken: true } as unknown as SyntenyDataset;
    const badUpdate = await ctrl.update({ dataset: badDs });
    assert.equal(badUpdate.ok, false);
    assert.equal(ctrl.getStatus().datasetId, "ds-B");

    const conflictingRev = makeSimpleDataset("ds-A", "rev-1", ["b0"]); // different blocks, same ds-A/rev-1
    const conflictRes = await ctrl.update({ dataset: conflictingRev });
    assert.equal(conflictRes.ok, false);
    assert.equal(conflictRes.diagnostics[0]?.code, "revision-fingerprint-mismatch");
    assert.equal(ctrl.getStatus().datasetId, "ds-B");

    ctrl.dispose();
  });

  it("rejects reentrant mutations, isolates listener exceptions, and fences superseded/delayed async work", async () => {
    const adapter = new StubRendererAdapter("canvas2d");
    const ds1 = makeSimpleDataset("ds-race", "r1", ["b0", "b1"]);
    const res = await createBenchmarkChartController(null, {
      dataset: ds1,
      label: "Race",
      candidateId: "canvas2d",
      adapterFactory: () => adapter,
    });
    const ctrl = res.value!;

    // Reentrant mutation inside listener is rejected with reentrant-mutation; throwing listener is isolated
    let reentrantCode: string | undefined;
    let secondListenerRan = false;
    ctrl.on("selectionchange", () => {
      const r = ctrl.selectBlock("b1", "api");
      reentrantCode = r.diagnostics[0]?.code;
      throw new Error("Boom listener");
    });
    ctrl.on("selectionchange", () => {
      secondListenerRan = true;
    });
    const sel = ctrl.selectBlock("b0", "api");
    assert.equal(sel.ok, true);
    assert.equal(reentrantCode, "reentrant-mutation");
    assert.equal(secondListenerRan, true);
    assert.equal(ctrl.getSelection()?.blockId, "b0");

    // Delayed async pick is fenced when a newer update commits before pick resolves
    const pickDeferred = makeDeferred<string | null>();
    adapter.nextPickDeferred = pickDeferred;
    const staleClickPromise = ctrl.clickAt(100, 100);

    // Advance generation via update before pick resolves
    const ds2 = makeSimpleDataset("ds-race", "r2", ["b0", "b1"]);
    const upd = await ctrl.update({ dataset: ds2 });
    assert.equal(upd.ok, true);

    // Now resolve the stale pick with "b1" -> MUST be ignored!
    pickDeferred.resolve("b1");
    await staleClickPromise;
    assert.equal(ctrl.getSelection()?.blockId, "b0");

    // Superseded async update: start slow update 1 (delayed render), then immediately start update 2
    const slowRender = makeDeferred<void>();
    adapter.nextRenderDeferred = slowRender;
    const ds3 = makeSimpleDataset("ds-race", "r3", ["b0", "b1"]);
    const ds4 = makeSimpleDataset("ds-race", "r4", ["b0", "b1"]);
    const p1 = ctrl.update({ dataset: ds3 });
    const p2 = ctrl.update({ dataset: ds4 });
    slowRender.resolve();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.ok, false);
    assert.equal(r1.diagnostics[0]?.code, "superseded-update");
    assert.equal(r2.ok, true);
    assert.equal(ctrl.getStatus().revision, "r4");

    ctrl.dispose();
  });
});

describe("semantic-controller: GPU init failure, runtime context loss, and secondary Canvas failure", () => {
  it("falls back to Canvas 2D on GPU init failure while preserving dataset and usable controls", async () => {
    const ds = makeSimpleDataset("ds-gpu", "r1", ["b0", "b1"]);
    const res = await createBenchmarkChartController(null, {
      dataset: ds,
      label: "GPU Init Fallback",
      candidateId: "pixi-webgl",
      adapterFactory: (id) => new StubRendererAdapter(id),
      fallbackAdapterFactory: () => new StubRendererAdapter("canvas2d"),
      failureHooks: { failInit: true },
    });
    assert.equal(res.ok, true);
    const ctrl = res.value!;
    assert.equal(ctrl.getStatus().state, "ready");
    assert.equal(ctrl.getStatus().activeBackend, "canvas2d");
    assert.equal(ctrl.selectBlock("b1", "api").ok, true);
    assert.equal(ctrl.getSelection()?.blockId, "b1");
    ctrl.dispose();
  });

  it("handles runtime context loss -> Canvas 2D fallback without losing dataset/selection and without fabricating selectionchange", async () => {
    const ds = makeSimpleDataset("ds-loss", "r1", ["b0", "b1"]);
    const gpuAdapter = new StubRendererAdapter("pixi-webgl");
    const canvasAdapter = new StubRendererAdapter("canvas2d");

    const res = await createBenchmarkChartController(null, {
      dataset: ds,
      label: "Runtime Loss",
      candidateId: "pixi-webgl",
      adapterFactory: () => gpuAdapter,
      fallbackAdapterFactory: () => canvasAdapter,
    });
    const ctrl = res.value!;
    ctrl.selectBlock("b0", "api");

    const selectionEvents: string[] = [];
    const statusStates: string[] = [];
    ctrl.on("selectionchange", (e) => selectionEvents.push(`${e.reason}:${e.blockId}`));
    ctrl.on("statuschange", (e) => statusStates.push(e.status.state));

    // Delay fallback render so we can verify semantic selection works DURING recovering state!
    const fallbackRenderDeferred = makeDeferred<void>();
    canvasAdapter.nextRenderDeferred = fallbackRenderDeferred;

    const lossPromise = ctrl.simulateContextLoss();
    // Wait one microtask for recovering state to engage
    await Promise.resolve();
    assert.equal(ctrl.getStatus().state, "recovering");
    // Visual picking is disabled during recovery
    assert.equal(await ctrl.hoverAt(100, 100), null);
    // Semantic selection remains usable during recovery!
    assert.equal(ctrl.selectBlock("b1", "keyboard").ok, true);

    fallbackRenderDeferred.resolve();
    const lossRes = await lossPromise;
    assert.equal(lossRes.ok, true);
    assert.equal(ctrl.getStatus().state, "ready");
    assert.equal(ctrl.getStatus().activeBackend, "canvas2d");
    assert.equal(gpuAdapter.disposeCalls, 1);
    // Recovered drawing reflects newly selected block b1
    assert.equal(canvasAdapter.lastRenderState?.selectedBlockId, "b1");
    // Only our explicit keyboard selection emitted a selectionchange; recovery itself did not!
    assert.deepEqual(selectionEvents, ["keyboard:b1"]);
    assert.ok(statusStates.includes("recovering"));
    assert.equal(statusStates[statusStates.length - 1], "ready");
    ctrl.dispose();
  });

  it("enters render-error on secondary Canvas failure while retaining valid selection and usable semantic controls", async () => {
    const ds = makeSimpleDataset("ds-dual-fail", "r1", ["b0", "b1"]);
    const res = await createBenchmarkChartController(null, {
      dataset: ds,
      label: "Dual Fail",
      candidateId: "pixi-webgl",
      adapterFactory: (id) => new StubRendererAdapter(id),
      fallbackAdapterFactory: () => new StubRendererAdapter("canvas2d"),
      failureHooks: { failInit: true, failCanvasFallback: true },
    });
    assert.equal(res.ok, true);
    const ctrl = res.value!;
    assert.equal(ctrl.getStatus().state, "render-error");
    assert.equal(ctrl.getStatus().activeBackend, null);

    // Semantic controls remain completely functional via @synvista/core selectBlock
    const selRes = ctrl.selectBlock("b0", "keyboard");
    assert.equal(selRes.ok, true);
    assert.equal(ctrl.getSelection()?.blockId, "b0");
    assert.equal(ctrl.getSelectedBlockDetail()?.block.id, "b0");
    // Visual picking is disabled in render-error
    assert.equal(await ctrl.hoverAt(100, 100), null);
    ctrl.dispose();
  });

  it("measures layoutMs and semanticControlsMs independently during initialization", async () => {
    const ds = makeSimpleDataset("ds-timings", "r1", ["b0", "b1", "b2", "b3"]);
    let headlessTimings: { layoutMs: number; semanticControlsMs: number } | null = null;
    const rHeadless = await createBenchmarkChartController(null, {
      dataset: ds,
      label: "Headless Timings",
      candidateId: "canvas2d",
      adapterFactory: (id) => new StubRendererAdapter(id),
      onInitTimings: (t) => {
        headlessTimings = t;
      },
    });
    assert.equal(rHeadless.ok, true);
    assert.ok(headlessTimings !== null);
    const ht = headlessTimings as { layoutMs: number; semanticControlsMs: number };
    assert.ok(Number.isFinite(ht.layoutMs) && ht.layoutMs >= 0);
    // Without a DOM container, semanticControlsMs MUST be exactly 0 (never an artificial 50/50 split of layoutMs!)
    assert.equal(ht.semanticControlsMs, 0);
    rHeadless.value!.dispose();

    const doc = new MockDocument();
    const host = doc.createElement("div") as unknown as HTMLElement;
    let domTimings: { layoutMs: number; semanticControlsMs: number } | null = null;
    const rDom = await createBenchmarkChartController(host, {
      dataset: ds,
      label: "DOM Timings",
      candidateId: "canvas2d",
      adapterFactory: (id) => new StubRendererAdapter(id),
      onInitTimings: (t) => {
        domTimings = t;
      },
    });
    assert.equal(rDom.ok, true);
    assert.ok(domTimings !== null);
    const dt = domTimings as { layoutMs: number; semanticControlsMs: number };
    assert.ok(Number.isFinite(dt.layoutMs) && dt.layoutMs >= 0);
    assert.ok(Number.isFinite(dt.semanticControlsMs) && dt.semanticControlsMs >= 0);
    rDom.value!.dispose();
  });

  it("preserves selection and eligibleBlockIds on zero-size suspend, resizes adapter to 0x0, and resumes intact", async () => {
    const doc = new MockDocument();
    const host = doc.createElement("div");
    const ds = makeSimpleDataset("ds-suspend", "r1", ["b0", "b1", "b2"]);
    let adapter!: StubRendererAdapter;
    const res = await createBenchmarkChartController(host as unknown as HTMLElement, {
      dataset: ds,
      label: "Suspend Test",
      candidateId: "canvas2d",
      adapterFactory: (id) => {
        adapter = new StubRendererAdapter(id);
        return adapter;
      },
    });
    assert.equal(res.ok, true);
    const ctrl = res.value!;
    const selEvents: string[] = [];
    ctrl.on("selectionchange", (ev) => selEvents.push(`${ev.reason}:${ev.blockId}`));

    assert.equal(ctrl.selectBlock("b1", "api").ok, true);
    assert.deepEqual(selEvents, ["api:b1"]);

    // Resize to 0x0 -> suspended; MUST preserve selection and eligible blocks, emit NO filtered-out, AND call adapter.resize(0,0,dpr)
    const suspRes = await ctrl.resize(0, 0, 2);
    assert.equal(suspRes.ok, true);
    assert.equal(ctrl.getStatus().state, "suspended");
    assert.equal(ctrl.getSelection()?.blockId, "b1");
    assert.deepEqual(selEvents, ["api:b1"]);
    assert.deepEqual(adapter.lastResize, { width: 0, height: 0, dpr: 2 });

    // Semantic selection remains usable while suspended
    assert.equal(ctrl.selectBlock("b2", "keyboard").ok, true);
    assert.equal(ctrl.getSelection()?.blockId, "b2");

    // Resume to 800x400 -> selection survives without revision change
    const resumeRes = await ctrl.resize(800, 400, 2);
    assert.equal(resumeRes.ok, true);
    assert.equal(ctrl.getStatus().state, "ready");
    assert.equal(ctrl.getSelection()?.blockId, "b2");
    assert.deepEqual(adapter.lastResize, { width: 800, height: 400, dpr: 2 });
    ctrl.dispose();
  });

  it("skips <select> DOM rebuild on pure style/resize updates, awaits render in clickAt/flushPendingRender, and maps CSS-scaled DOM pointer events", async () => {
    const doc = new MockDocument();
    const host = doc.createElement("div");
    const ds = makeSimpleDataset("ds-dom-perf", "r1", ["b0", "b1", "b2"]);
    let adapter!: StubRendererAdapter;
    const res = await createBenchmarkChartController(host as unknown as HTMLElement, {
      dataset: ds,
      label: "DOM Perf & Pointer",
      width: 800,
      height: 400,
      candidateId: "canvas2d",
      adapterFactory: (id) => {
        adapter = new StubRendererAdapter(id);
        return adapter;
      },
    });
    assert.equal(res.ok, true);
    const ctrl = res.value!;
    const selectEl = findElement(host, (e) => e.tagName === "SELECT")!;
    const canvasHost = findElement(host, (e) => e.getAttribute("data-role") === "canvas-host")!;
    assert.equal(selectEl.replaceChildrenCalls, 1);

    // Pure style update & resize MUST NOT rebuild <select> DOM
    await ctrl.update({ style: { forwardFill: "#123456" } });
    await ctrl.resize(900, 450, 2);
    assert.equal(selectEl.replaceChildrenCalls, 1);

    // clickAt awaits async adapter.render()
    const renderDef = makeDeferred<void>();
    adapter.nextRenderDeferred = renderDef;
    const geom = ctrl.getGeometry()!;
    const targetRibbon = geom.ribbons[0]!;
    const hitX = targetRibbon.bounds.x + targetRibbon.bounds.width / 2;
    const hitY = targetRibbon.bounds.y + targetRibbon.bounds.height / 2;
    let clickSettled = false;
    const clickPromise = ctrl.clickAt(hitX, hitY).then((r) => {
      clickSettled = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(clickSettled, false, "clickAt must wait for pending async render");
    renderDef.resolve();
    const clickRes = await clickPromise;
    assert.equal(clickSettled, true);
    assert.equal(clickRes.ok, true);

    // CSS-scaled pointer event on canvasHost (0.5x scale: rect 450x225 for 900x450 logical size)
    canvasHost.rect = { left: 100, top: 50, width: 450, height: 225 };
    canvasHost.dispatchEvent({ type: "pointermove", clientX: 100 + 225, clientY: 50 + 112.5 });
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(adapter.lastPickCoords !== null);
    assert.ok(Math.abs(adapter.lastPickCoords!.x - 450) < 0.01);
    assert.ok(Math.abs(adapter.lastPickCoords!.y - 225) < 0.01);

    // flushPendingRender awaits render triggered by selectBlock
    const flushDef = makeDeferred<void>();
    adapter.nextRenderDeferred = flushDef;
    ctrl.selectBlock("b2", "api");
    let flushed = false;
    const flushPromise = ctrl.flushPendingRender().then(() => {
      flushed = true;
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(flushed, false);
    flushDef.resolve();
    await flushPromise;
    assert.equal(flushed, true);

    // Dispose cleans up canvasHost pointer listeners
    ctrl.dispose();
    assert.equal(canvasHost.listeners.get("pointermove")?.length ?? 0, 0);
    assert.equal(canvasHost.listeners.get("click")?.length ?? 0, 0);
  });

  it("disposes newly initialized adapter immediately if controller is disposed during async init", async () => {
    const ds = makeSimpleDataset("ds-race", "r1", ["b0"]);
    const initDef = makeDeferred<void>();
    const fallbackAdapter = new StubRendererAdapter("canvas2d");
    fallbackAdapter.nextInitDeferred = initDef;
    const primaryAdapter = new StubRendererAdapter("pixi-webgl");

    const res = await createBenchmarkChartController(null, {
      dataset: ds,
      label: "Dispose Race",
      candidateId: "pixi-webgl",
      adapterFactory: () => primaryAdapter,
      fallbackAdapterFactory: () => fallbackAdapter,
    });
    assert.equal(res.ok, true);
    const ctrl = res.value!;

    // Trigger context loss -> starts async fallbackAdapter.init()
    const lossPromise = ctrl.simulateContextLoss();
    await new Promise((r) => setTimeout(r, 10));
    // Dispose while fallbackAdapter.init() is still pending
    ctrl.dispose();
    initDef.resolve();
    await lossPromise;
    assert.equal(
      fallbackAdapter.disposeCalls,
      1,
      "Fallback adapter must be disposed immediately when init resolves after controller dispose",
    );
  });
});
