export interface Kernel {
  query(args: readonly number[]): Uint32Array;
  count(args: readonly number[]): readonly [number, number, number];
  queryTimed(args: readonly number[]): { raw: Uint32Array; computeMs: number; copyMs: number };
  dispose(): void;
  bytes(): number;
}
interface Tree {
  ids: number[];
  max: Float64Array;
}

export class TypeScriptKernel implements Kernel {
  private readonly starts: Float64Array;
  private readonly ends: Float64Array;
  private readonly ranks: Uint32Array;
  private readonly trees: Tree[];
  private readonly offsets: Uint32Array;
  private readonly adjacency: Uint32Array;
  private readonly subjects: Uint32Array;
  private readonly marks: Uint32Array;
  private generation = 0;
  constructor(data: Float64Array, n: number, m: number, groups: number) {
    this.starts = new Float64Array(n);
    this.ends = new Float64Array(n);
    this.ranks = new Uint32Array(n);
    this.trees = Array.from({ length: groups }, () => ({ ids: [], max: new Float64Array(0) }));
    this.marks = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      this.starts[i] = data[5 * i]!;
      this.ends[i] = data[5 * i + 1]!;
      this.ranks[i] = data[5 * i + 4]!;
      for (const col of [2, 3]) {
        const g = data[5 * i + col]!;
        if (g >= 0) this.trees[g]!.ids.push(i);
      }
    }
    for (const tree of this.trees) {
      tree.ids.sort(
        (a, b) =>
          this.starts[a]! - this.starts[b]! ||
          this.ends[a]! - this.ends[b]! ||
          this.ranks[a]! - this.ranks[b]!,
      );
      tree.max = new Float64Array(tree.ids.length);
      const build = (lo: number, hi: number): number => {
        if (lo >= hi) return 0;
        const mid = (lo + hi) >>> 1;
        const end = Math.max(this.ends[tree.ids[mid]!]!, build(lo, mid), build(mid + 1, hi));
        tree.max[mid] = end;
        return end;
      };
      build(0, tree.ids.length);
    }
    this.offsets = new Uint32Array(n + 1);
    this.adjacency = new Uint32Array(m);
    this.subjects = new Uint32Array(m);
    for (let p = 0; p < m; p++) {
      const q = data[n * 5 + p * 2]!;
      this.offsets[q + 1] = this.offsets[q + 1]! + 1;
      this.subjects[p] = data[n * 5 + p * 2 + 1]!;
    }
    for (let i = 1; i <= n; i++) this.offsets[i] = this.offsets[i]! + this.offsets[i - 1]!;
    const cursor = this.offsets.slice();
    for (let p = 0; p < m; p++) {
      const q = data[n * 5 + p * 2]!;
      this.adjacency[cursor[q]!] = p;
      cursor[q] = cursor[q]! + 1;
    }
  }
  private select(group: number, start: number, end: number, overlap: number): number[] {
    const tree = this.trees[group]!;
    const selected: number[] = [];
    const walk = (lo: number, hi: number): void => {
      if (lo >= hi) return;
      const mid = (lo + hi) >>> 1;
      if (tree.max[mid]! <= start || this.starts[tree.ids[lo]!]! >= end) return;
      walk(lo, mid);
      const id = tree.ids[mid]!;
      if (
        overlap
          ? this.starts[id]! < end && this.ends[id]! > start
          : this.starts[id]! >= start && this.ends[id]! <= end
      )
        selected.push(id);
      walk(mid + 1, hi);
    };
    walk(0, tree.ids.length);
    return selected;
  }
  query(a: readonly number[]): Uint32Array {
    const q = this.select(a[0]!, a[1]!, a[2]!, a[3]!);
    const s = this.select(a[4]!, a[5]!, a[6]!, a[7]!);
    this.nextGeneration();
    for (const i of s) this.marks[i] = this.generation;
    const pairs: number[] = [];
    for (const i of q)
      for (let j = this.offsets[i]!; j < this.offsets[i + 1]!; j++) {
        const p = this.adjacency[j]!;
        if (this.marks[this.subjects[p]!] === this.generation) pairs.push(p);
      }
    pairs.sort((a, b) => a - b);
    const result = new Uint32Array(3 + q.length + s.length + pairs.length);
    result.set([q.length, s.length, pairs.length]);
    result.set(q, 3);
    result.set(s, 3 + q.length);
    result.set(pairs, 3 + q.length + s.length);
    return result;
  }
  private nextGeneration(): void {
    this.generation = (this.generation + 1) >>> 0;
    if (!this.generation) {
      this.marks.fill(0);
      this.generation = 1;
    }
  }
  count(a: readonly number[]): readonly [number, number, number] {
    this.nextGeneration();
    let queryFeatures = 0;
    let subjectFeatures = 0;
    let anchorPairs = 0;
    const visit = (offset: number, subject: boolean): void => {
      const tree = this.trees[a[offset]!]!;
      const start = a[offset + 1]!;
      const end = a[offset + 2]!;
      const overlap = a[offset + 3]!;
      const walk = (lo: number, hi: number): void => {
        if (lo >= hi) return;
        const mid = (lo + hi) >>> 1;
        if (tree.max[mid]! <= start || this.starts[tree.ids[lo]!]! >= end) return;
        walk(lo, mid);
        const id = tree.ids[mid]!;
        if (
          overlap
            ? this.starts[id]! < end && this.ends[id]! > start
            : this.starts[id]! >= start && this.ends[id]! <= end
        ) {
          if (subject) {
            subjectFeatures++;
            this.marks[id] = this.generation;
          } else {
            queryFeatures++;
            for (let j = this.offsets[id]!; j < this.offsets[id + 1]!; j++)
              if (this.marks[this.subjects[this.adjacency[j]!]!] === this.generation) anchorPairs++;
          }
        }
        walk(mid + 1, hi);
      };
      walk(0, tree.ids.length);
    };
    visit(4, true);
    visit(0, false);
    return [queryFeatures, subjectFeatures, anchorPairs];
  }
  bytes(): number {
    return (
      this.starts.byteLength +
      this.ends.byteLength +
      this.ranks.byteLength +
      this.marks.byteLength +
      this.offsets.byteLength +
      this.adjacency.byteLength +
      this.subjects.byteLength +
      this.trees.reduce((n, t) => n + t.max.byteLength + t.ids.length * 8, 0)
    );
  }
  queryTimed(args: readonly number[]) {
    const start = performance.now();
    const raw = this.query(args);
    return { raw, computeMs: performance.now() - start, copyMs: 0 };
  }
  dispose(): void {
    /* Wrapper drops the sole reference. */
  }
}

type Exports = {
  memory: WebAssembly.Memory;
  qb_input: (len: number) => number;
  qb_prepare: (n: number, m: number, groups: number) => number;
  qb_query: (...args: number[]) => number;
  qb_output: () => number;
  qb_count: (...args: number[]) => number;
  qb_counts: () => number;
  qb_dispose: () => void;
};
export class WasmKernel implements Kernel {
  private readonly exports: Exports;
  readonly transferMs: number;
  readonly buildMs: number;
  constructor(
    module: WebAssembly.Module,
    data: Float64Array,
    n: number,
    m: number,
    groups: number,
  ) {
    const instance = new WebAssembly.Instance(module, {});
    // Runtime-checked numeric ABI; never exposed to package consumers.
    for (const name of [
      "qb_input",
      "qb_prepare",
      "qb_query",
      "qb_output",
      "qb_count",
      "qb_counts",
      "qb_dispose",
    ])
      if (typeof instance.exports[name] !== "function") throw new Error(`Missing export ${name}`);
    if (!(instance.exports.memory instanceof WebAssembly.Memory)) throw new Error("Missing memory");
    this.exports = instance.exports as Exports;
    const start = performance.now();
    const ptr = this.exports.qb_input(data.length);
    new Float64Array(this.exports.memory.buffer, ptr, data.length).set(data);
    this.transferMs = performance.now() - start;
    const build = performance.now();
    if (this.exports.qb_prepare(n, m, groups) !== 1)
      throw new Error("Invalid internal numeric transport");
    this.buildMs = performance.now() - build;
  }
  query(args: readonly number[]): Uint32Array {
    const length = this.exports.qb_query(...args);
    if (length < 3) throw new Error("Invalid internal query");
    return new Uint32Array(this.exports.memory.buffer, this.exports.qb_output(), length).slice();
  }
  count(args: readonly number[]): readonly [number, number, number] {
    if (this.exports.qb_count(...args) !== 1) throw new Error("Invalid internal count query");
    const pointer = this.exports.qb_counts();
    // Acquire memory after the call; copy only scalars, never retain/expose a live view.
    const counts = new Uint32Array(this.exports.memory.buffer, pointer, 3);
    return [counts[0]!, counts[1]!, counts[2]!];
  }
  queryTimed(args: readonly number[]) {
    const start = performance.now();
    const length = this.exports.qb_query(...args);
    if (length < 3) throw new Error("Invalid internal query");
    const computed = performance.now();
    const raw = new Uint32Array(
      this.exports.memory.buffer,
      this.exports.qb_output(),
      length,
    ).slice();
    return { raw, computeMs: computed - start, copyMs: performance.now() - computed };
  }
  bytes(): number {
    return this.exports.memory.buffer.byteLength;
  }
  dispose(): void {
    this.exports.qb_dispose();
  }
}
