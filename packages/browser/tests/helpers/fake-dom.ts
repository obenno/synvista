import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ParallelGeometry, SyntenyDataset } from "@synvista/core";
import type {
  CandidatePrepareContext,
  CandidateResourceHandle,
  RenderFrameState,
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
} from "../../src/renderer-types.js";

export interface FakeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export class FakeElement {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  parentNode: FakeElement | null = null;
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, string> = {};
  id = "";
  type = "";
  value = "";
  size = 0;
  width = 0;
  height = 0;
  private _textContent = "";
  private _rect: FakeRect = { left: 0, top: 0, width: 800, height: 400 };
  private _connected = true;
  private readonly listeners = new Map<string, Set<(ev: unknown) => void>>();
  readonly ctx2dCalls: Array<{ method: string; args: unknown[] }> = [];
  failCanvas2D = false;

  constructor(tagName: string, ownerDocument: FakeDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
  }

  get isConnected(): boolean {
    if (!this._connected) return false;
    return this.parentNode ? this.parentNode.isConnected : true;
  }

  setConnected(value: boolean): void {
    this._connected = value;
  }

  get textContent(): string {
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map((c) => c.textContent).join("");
  }

  set textContent(val: string) {
    this._textContent = val;
    this.children.length = 0;
  }

  get clientWidth(): number {
    return this._rect.width;
  }

  get clientHeight(): number {
    return this._rect.height;
  }

  setRect(rect: Partial<FakeRect>): void {
    this._rect = { ...this._rect, ...rect };
  }

  getBoundingClientRect(): FakeRect {
    return { ...this._rect };
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === "id") this.id = value;
    if (name === "value") this.value = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild<T extends FakeElement>(child: T): T {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild<T extends FakeElement>(child: T): T {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  replaceChildren(...nodes: FakeElement[]): void {
    for (const c of this.children) {
      c.parentNode = null;
    }
    this.children.length = 0;
    for (const n of nodes) {
      this.appendChild(n);
    }
  }

  remove(): void {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(type: string, ev: Record<string, unknown> = {}): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      fn({ type, target: this, preventDefault: () => {}, ...ev });
    }
  }

  listenerCount(type?: string): number {
    if (type !== undefined) return this.listeners.get(type)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  contains(other: FakeElement | null): boolean {
    let cur = other;
    while (cur !== null) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    const matches = (el: FakeElement): boolean => {
      if (selector.startsWith("#")) return el.id === selector.slice(1);
      if (selector.startsWith("[") && selector.endsWith("]")) {
        const inner = selector.slice(1, -1);
        const eq = inner.indexOf("=");
        if (eq < 0) return el.attributes.has(inner);
        const key = inner.slice(0, eq);
        const val = inner.slice(eq + 1).replace(/^"|"$/g, "");
        return el.getAttribute(key) === val;
      }
      return el.tagName === selector.toUpperCase();
    };
    const walk = (node: FakeElement): void => {
      for (const child of node.children) {
        if (matches(child)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  getContext(kind: string): Record<string, unknown> | null {
    if (kind !== "2d" || this.failCanvas2D || this.ownerDocument.failAllCanvas2D) {
      return null;
    }
    const calls = this.ctx2dCalls;
    const rec =
      (method: string) =>
      (...args: unknown[]) => {
        calls.push({ method, args });
      };
    return {
      globalAlpha: 1,
      fillStyle: "#000000",
      strokeStyle: "#000000",
      lineWidth: 1,
      font: "12px sans-serif",
      textAlign: "start",
      textBaseline: "alphabetic",
      setTransform: rec("setTransform"),
      clearRect: rec("clearRect"),
      fillRect: rec("fillRect"),
      strokeRect: rec("strokeRect"),
      save: rec("save"),
      restore: rec("restore"),
      translate: rec("translate"),
      scale: rec("scale"),
      rotate: rec("rotate"),
      beginPath: rec("beginPath"),
      rect: rec("rect"),
      roundRect: rec("roundRect"),
      clip: rec("clip"),
      fill: rec("fill"),
      stroke: rec("stroke"),
      fillText: rec("fillText"),
      setLineDash: rec("setLineDash"),
      moveTo: rec("moveTo"),
      lineTo: rec("lineTo"),
      arc: rec("arc"),
      arcTo: rec("arcTo"),
      quadraticCurveTo: rec("quadraticCurveTo"),
      bezierCurveTo: rec("bezierCurveTo"),
      closePath: rec("closePath"),
    };
  }

  toBlob(callback: (blob: Blob | null) => void, type = "image/png"): void {
    const payload = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    callback(new Blob([payload], { type }));
  }
}

export class FakeMediaQueryList {
  readonly media: string;
  matches = true;
  private readonly listeners = new Set<() => void>();

  constructor(media: string) {
    this.media = media;
  }

  addEventListener(_type: string, fn: () => void): void {
    this.listeners.add(fn);
  }

  removeEventListener(_type: string, fn: () => void): void {
    this.listeners.delete(fn);
  }

  trigger(): void {
    for (const fn of [...this.listeners]) fn();
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}

export class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly callback: (entries: Array<{ target: FakeElement }>) => void;
  readonly observed = new Set<FakeElement>();
  disconnected = false;

  constructor(callback: (entries: Array<{ target: FakeElement }>) => void) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(target: FakeElement): void {
    this.observed.add(target);
  }

  unobserve(target: FakeElement): void {
    this.observed.delete(target);
  }

  disconnect(): void {
    this.observed.clear();
    this.disconnected = true;
  }

  triggerFor(target: FakeElement): void {
    if (!this.disconnected && this.observed.has(target)) {
      this.callback([{ target }]);
    }
  }
}

export class FakeWindow {
  devicePixelRatio = 1;
  readonly mediaQueries: FakeMediaQueryList[] = [];
  readonly ResizeObserver = FakeResizeObserver;

  matchMedia(query: string): FakeMediaQueryList {
    const mql = new FakeMediaQueryList(query);
    this.mediaQueries.push(mql);
    return mql;
  }

  setDevicePixelRatio(nextDpr: number): void {
    this.devicePixelRatio = nextDpr;
    for (const mql of [...this.mediaQueries]) {
      mql.trigger();
    }
  }
}

export class FakeDocument {
  readonly defaultView = new FakeWindow();
  readonly head: FakeElement;
  readonly body: FakeElement;
  activeElement: FakeElement | null = null;
  failAllCanvas2D = false;

  constructor() {
    this.head = new FakeElement("head", this);
    this.body = new FakeElement("body", this);
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName, this);
  }

  querySelector(selector: string): FakeElement | null {
    return this.body.querySelector(selector);
  }
}

export function createFakeContainer(
  doc = new FakeDocument(),
  rect: Partial<FakeRect> = { width: 800, height: 400 },
): { doc: FakeDocument; container: FakeElement } {
  const container = doc.createElement("div");
  container.setRect(rect);
  doc.body.appendChild(container);
  return { doc, container };
}

export type CompactDatasetMap = Record<
  string,
  { unfiltered: SyntenyDataset; referenceFiltered: SyntenyDataset }
>;

let cachedCompactDatasets: CompactDatasetMap | null = null;

export function loadCompactDatasets(): CompactDatasetMap {
  if (!cachedCompactDatasets) {
    cachedCompactDatasets = JSON.parse(
      readFileSync(resolve(process.cwd(), "fixtures/canonical/compact/datasets.json"), "utf8"),
    ) as CompactDatasetMap;
  }
  return cachedCompactDatasets;
}

export function removeBlock(
  base: SyntenyDataset,
  revision: string,
  blockId: string,
): SyntenyDataset {
  const ds = structuredClone(base);
  ds.revision = revision;
  ds.blocks = ds.blocks.filter((b) => b.id !== blockId);
  ds.memberships = ds.memberships.filter((m) => m.blockId !== blockId);
  ds.sourceMappings = ds.sourceMappings
    .map((m) => ({ ...m, blockIds: m.blockIds.filter((id) => id !== blockId) }))
    .filter((m) => m.blockIds.length > 0);
  return ds;
}

export function makeOccludedDataset(
  datasetId = "occluded-parity-dataset",
  bottomId = "block-bottom-occluded",
  topId = "block-top-covering",
): SyntenyDataset {
  const base = structuredClone(loadCompactDatasets()["block-only"]!.unfiltered);
  base.datasetId = datasetId;
  base.revision = "rev-1";
  const template = base.blocks[0]!;
  const bottom = structuredClone(template);
  bottom.id = bottomId;
  bottom.orientation = "forward";
  bottom.membershipCoverage = "unavailable";

  const top = structuredClone(template);
  top.id = topId;
  top.orientation = "forward";
  top.membershipCoverage = "unavailable";

  base.blocks = [bottom, top];
  base.memberships = [];
  base.sourceMappings = [];
  return base;
}

export function createFailingAdapter<TGeometry = ParallelGeometry, TFrameState = RenderFrameState>(
  backendId: "pixi-webgl" | "canvas2d",
  reason = `Injected ${backendId} initialization failure.`,
): RendererAdapter<TGeometry, TFrameState> {
  return {
    backendId,
    async init(): Promise<RendererInitResult> {
      return { supported: false, activeBackend: null, reason };
    },
    async render(): Promise<void> {},
    resize(): void {},
    getCanvas(): HTMLCanvasElement | null {
      return null;
    },
    dispose(): void {},
  };
}

export interface MockWebGLController<TGeometry = ParallelGeometry, TFrameState = RenderFrameState> {
  readonly adapter: RendererAdapter<TGeometry, TFrameState>;
  readonly renderedFrames: Array<{ geometry: TGeometry; state: TFrameState }>;
  readonly renderedStates: TFrameState[];
  readonly resizedCalls: Array<{ width: number; height: number; dpr: number }>;
  disposed: boolean;
  failNextRender: string | null;
  onPrepare:
    ((ctx: CandidatePrepareContext<TGeometry>) => Promise<CandidateResourceHandle | void>) | null;
  onBeforeRender: ((state: TFrameState) => Promise<void>) | null;
  triggerLost(reason?: string): void;
}

export function createMockWebGLAdapter<
  TGeometry = ParallelGeometry,
  TFrameState = RenderFrameState,
>(doc: FakeDocument): MockWebGLController<TGeometry, TFrameState> {
  let canvas: FakeElement | null = null;
  let callbacks: RendererCallbacks | null = null;
  const renderedFrames: Array<{ geometry: TGeometry; state: TFrameState }> = [];
  const renderedStates: TFrameState[] = [];
  const resizedCalls: Array<{ width: number; height: number; dpr: number }> = [];

  const ctrl: MockWebGLController<TGeometry, TFrameState> = {
    renderedFrames,
    renderedStates,
    resizedCalls,
    disposed: false,
    failNextRender: null,
    onPrepare: null,
    onBeforeRender: null,
    triggerLost(reason = "Simulated WebGL context lost") {
      callbacks?.onContextLost(reason);
    },
    adapter: {
      backendId: "pixi-webgl",
      async init(host, size, dpr, cbs): Promise<RendererInitResult> {
        callbacks = cbs;
        canvas = doc.createElement("canvas");
        canvas.width = Math.max(1, Math.round(size.width * dpr));
        canvas.height = Math.max(1, Math.round(size.height * dpr));
        canvas.setRect({ left: 0, top: 0, width: size.width, height: size.height });
        (host as unknown as FakeElement).replaceChildren(canvas);
        return { supported: true, activeBackend: "pixi-webgl", reason: null };
      },
      async prepare(ctx): Promise<CandidateResourceHandle | void> {
        if (ctrl.onPrepare) {
          return ctrl.onPrepare(ctx);
        }
        return undefined;
      },
      async render(geometry, state): Promise<void> {
        if (ctrl.onBeforeRender) {
          await ctrl.onBeforeRender(state);
        }
        if (ctrl.failNextRender !== null) {
          const msg = ctrl.failNextRender;
          ctrl.failNextRender = null;
          throw new Error(msg);
        }
        renderedFrames.push({ geometry, state });
        renderedStates.push(state);
      },
      resize(width, height, dpr): void {
        resizedCalls.push({ width, height, dpr });
        if (canvas) {
          canvas.width = width > 0 ? Math.max(1, Math.round(width * dpr)) : 0;
          canvas.height = height > 0 ? Math.max(1, Math.round(height * dpr)) : 0;
          canvas.setRect({ width, height });
        }
      },
      getCanvas(): HTMLCanvasElement | null {
        return ctrl.disposed ? null : (canvas as unknown as HTMLCanvasElement);
      },
      dispose(): void {
        ctrl.disposed = true;
        if (canvas) {
          canvas.remove();
          canvas = null;
        }
      },
    },
  };
  return ctrl;
}
