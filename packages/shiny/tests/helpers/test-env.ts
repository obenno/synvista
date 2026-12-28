import type { SyntenyDataset } from "@axonflux/synvista-core";
import type { ShinyRuntimeLike } from "../../src/index.js";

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

  prepend(child: FakeElement): void {
    child.remove();
    child.parentNode = this;
    this.children.unshift(child);
  }

  appendChild<T extends FakeElement>(child: T): T {
    if (child.parentNode) child.parentNode.removeChild(child);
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
    for (const c of this.children) c.parentNode = null;
    this.children.length = 0;
    for (const n of nodes) this.appendChild(n);
  }

  remove(): void {
    if (this.parentNode) this.parentNode.removeChild(this);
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

  getContext(kind: string): Record<string, unknown> | null {
    if (kind !== "2d") return null;
    const noop = () => {};
    return {
      globalAlpha: 1,
      fillStyle: "#000000",
      strokeStyle: "#000000",
      lineWidth: 1,
      font: "12px sans-serif",
      textAlign: "start",
      textBaseline: "alphabetic",
      setTransform: noop,
      clearRect: noop,
      fillRect: noop,
      strokeRect: noop,
      save: noop,
      restore: noop,
      translate: noop,
      scale: noop,
      rotate: noop,
      beginPath: noop,
      rect: noop,
      roundRect: noop,
      clip: noop,
      fill: noop,
      stroke: noop,
      fillText: noop,
      setLineDash: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      arcTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      closePath: noop,
    };
  }

  toBlob(callback: (blob: Blob | null) => void, type = "image/png"): void {
    const pngSig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    callback(new Blob([pngSig], { type }));
  }
}

class FakeMediaQueryList {
  matches = true;
  addEventListener(): void {}
  removeEventListener(): void {}
}

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

export class FakeWindow {
  devicePixelRatio = 1;
  readonly ResizeObserver = FakeResizeObserver;
  matchMedia(): FakeMediaQueryList {
    return new FakeMediaQueryList();
  }
}

export class FakeDocument {
  readonly defaultView = new FakeWindow();
  readonly head: FakeElement;
  readonly body: FakeElement;
  activeElement: FakeElement | null = null;

  constructor() {
    this.head = new FakeElement("head", this);
    this.body = new FakeElement("body", this);
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName, this);
  }
}

export function createHostElement(
  id: string,
  rect: Partial<FakeRect> = { width: 800, height: 400 },
  doc = new FakeDocument(),
): { readonly doc: FakeDocument; readonly el: HTMLElement; readonly raw: FakeElement } {
  const raw = doc.createElement("div");
  raw.id = id;
  raw.setRect(rect);
  doc.body.appendChild(raw);
  return { doc, el: raw as unknown as HTMLElement, raw };
}

export interface RecordedShinyInput {
  readonly name: string;
  readonly value: unknown;
  readonly options?: { readonly priority?: "event" | "deferred" };
}

export interface FakeShinyController {
  readonly runtime: ShinyRuntimeLike;
  readonly inputs: RecordedShinyInput[];
  readonly handlers: Map<string, (message: unknown) => void>;
  sendCustomMessage(type: string, message: unknown): void;
  clearInputs(): void;
}

export function createFakeShiny(): FakeShinyController {
  const inputs: RecordedShinyInput[] = [];
  const handlers = new Map<string, (message: unknown) => void>();

  const runtime: ShinyRuntimeLike = {
    setInputValue(name, value, options) {
      inputs.push(options !== undefined ? { name, value, options } : { name, value });
    },
    addCustomMessageHandler(type, handler) {
      handlers.set(type, handler);
    },
  };

  return {
    runtime,
    inputs,
    handlers,
    sendCustomMessage(type, message) {
      const handler = handlers.get(type);
      if (!handler) throw new Error(`No custom message handler registered for "${type}".`);
      handler(message);
    },
    clearInputs() {
      inputs.length = 0;
    },
  };
}

export function makeTestDataset(opts?: {
  readonly datasetId?: string;
  readonly revision?: string;
}): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: opts?.datasetId ?? "shiny-test-ds",
    revision: opts?.revision ?? "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1", "Q2"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1", "S2"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", label: "Query Chr1", length: 20000 },
      { assemblyId: "aq", id: "Q2", label: "Query Chr2", length: 20000 },
      { assemblyId: "as", id: "S1", label: "Subject Chr1", length: 25000 },
      { assemblyId: "as", id: "S2", label: "Subject Chr2", length: 25000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "qf1",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 2000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "annq",
        id: "qf2",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 4000,
        end: 5000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "annq",
        id: "qf3",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 7000,
        end: 8000,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "annq",
        id: "qf4",
        sequence: { assemblyId: "aq", sequenceId: "Q2" },
        start: 2000,
        end: 3500,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf1",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 1200,
        end: 2400,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf2",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 4500,
        end: 5800,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf3",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 7500,
        end: 8800,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "anns",
        id: "sf4",
        sequence: { assemblyId: "as", sequenceId: "S2" },
        start: 3000,
        end: 4500,
        kind: "gene",
        strand: "forward",
      },
    ],
    anchorPairs: [
      {
        id: "p1",
        query: { annotationSetId: "annq", featureId: "qf1" },
        subject: { annotationSetId: "anns", featureId: "sf1" },
      },
      {
        id: "p2",
        query: { annotationSetId: "annq", featureId: "qf2" },
        subject: { annotationSetId: "anns", featureId: "sf2" },
      },
      {
        id: "p3",
        query: { annotationSetId: "annq", featureId: "qf3" },
        subject: { annotationSetId: "anns", featureId: "sf3" },
      },
      {
        id: "p4",
        query: { annotationSetId: "annq", featureId: "qf4" },
        subject: { annotationSetId: "anns", featureId: "sf4" },
      },
    ],
    observations: [
      {
        id: "o1",
        pairId: "p1",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "1",
        tags: [],
        scores: [{ raw: "90", definitionId: "score", numericValue: 90 }],
      },
      {
        id: "o2",
        pairId: "p2",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "2",
        tags: [],
        scores: [{ raw: "80", definitionId: "score", numericValue: 80 }],
      },
      {
        id: "o3",
        pairId: "p3",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "3",
        tags: [],
        scores: [{ raw: "70", definitionId: "score", numericValue: 70 }],
      },
      {
        id: "o4",
        pairId: "p4",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "4",
        tags: [],
        scores: [{ raw: "95", definitionId: "score", numericValue: 95 }],
      },
    ],
    blocks: [
      {
        id: "blk-1",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 12000 },
        membershipCoverage: "complete",
        orientation: "forward",
        sourceIds: ["src1"],
        metrics: [],
      },
      {
        id: "blk-2",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 0, end: 8000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S2" }, start: 0, end: 9000 },
        membershipCoverage: "complete",
        orientation: "reverse",
        sourceIds: ["src1"],
        metrics: [],
      },
    ],
    memberships: [
      { blockId: "blk-1", pairId: "p1", observationIds: ["o1"] },
      { blockId: "blk-1", pairId: "p2", observationIds: ["o2"] },
      { blockId: "blk-2", pairId: "p4", observationIds: ["o4"] },
    ],
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "Shiny Test Fixture",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      { id: "score", name: "score", description: "Score", units: null, direction: "higher" },
    ],
    provenance: { sourceIds: ["src1"], transformations: [] },
  };
}
