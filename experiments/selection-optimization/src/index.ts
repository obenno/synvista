import type { Feature, FeatureRef } from "./contract.js";
import { columns, lookup, queryArgs, validate } from "./input.js";
import type { Context, Request } from "./input.js";
import { TypeScriptKernel, WasmKernel } from "./kernel.js";
import type { Kernel } from "./kernel.js";
import { attempt, detach, fail } from "./shape.js";
import type { Result, SnapshotArrayBuilder } from "./shape.js";
import { materialize, profileMaterialize } from "./rows.js";
import type { ResultArrayBuilder, RowMaterializationProfile, Selection } from "./rows.js";
export type { ResultArrayBuilder, RowMaterializationProfile, Selection } from "./rows.js";
import { compact } from "./compact.js";
import type { CompactSelection, SelectionCounts, SelectionDescription } from "./compact.js";
export type {
  CoordinateBatch,
  FeatureCoordinateBatch,
  PairEndpointBatch,
  CoordinateBatchReceipt,
} from "./coordinate-batch.js";
export type {
  CompactSelection,
  SelectionCounts,
  SelectionDescription,
  SelectionRole,
} from "./compact.js";
export type { Fixture, Feature, Pair, FeatureRef, JsonValue } from "./contract.js";
export type { Request, Region, Mode } from "./input.js";
export type { Diagnostic, Result } from "./shape.js";
export {
  consumerProtocol,
  consumeCount,
  consumeDirectCount,
  consumeInspection,
  consumeCoordinates,
  consumeFullRows,
  consumeCompactCount,
  consumeCompactInspection,
  consumeCompactFullRows,
  consumeCompactCoordinates,
  consumeRowCoordinatesInto,
} from "./consumers.js";
export type {
  CountReceipt,
  InspectionReceipt,
  CoordinateReceipt,
  CoordinateWorkspace,
  CoordinateOutput,
  FullRowsReceipt,
} from "./consumers.js";
export interface PreparationMetrics {
  readonly validationMs: number;
  readonly columnsMs: number;
  readonly backendMs: number;
  readonly transferMs: number;
  readonly indexMs: number;
  readonly totalMs: number;
  readonly kernelBytes: number;
}
export interface PreparationOptions {
  readonly snapshotArrayBuilder?: SnapshotArrayBuilder;
  readonly resultArrayBuilder?: ResultArrayBuilder;
}
export interface QueryProfile extends RowMaterializationProfile {
  readonly requestMs: number;
  readonly computeMs: number;
  readonly copyMs: number;
  readonly materializeMs: number;
}
export interface CompactQueryProfile {
  readonly value: CompactSelection;
  readonly requestMs: number;
  readonly computeMs: number;
  readonly copyMs: number;
  readonly compactMs: number;
}
export interface RegionCounts extends SelectionDescription, SelectionCounts {}
export interface CountQueryProfile {
  readonly value: RegionCounts;
  readonly requestMs: number;
  /** Includes Wasm's fixed three-scalar read, not an ordinal copy. */
  readonly countMs: number;
  readonly resultMs: number;
}
function regionCounts(
  c: Context,
  args: readonly number[],
  counts: readonly [number, number, number],
): RegionCounts {
  return Object.freeze({
    datasetId: c.snapshot.datasetId,
    revision: c.snapshot.revision,
    queryMode: args[3] ? "overlap" : "contained",
    subjectMode: args[7] ? "overlap" : "contained",
    queryFeatures: counts[0],
    subjectFeatures: counts[1],
    anchorPairs: counts[2],
  });
}
export class Prepared {
  #context: Context | undefined;
  #kernel: Kernel | undefined;
  #resultArrayBuilder: ResultArrayBuilder;
  readonly metrics: PreparationMetrics;
  private constructor(
    context: Context,
    kernel: Kernel,
    metrics: PreparationMetrics,
    builder: ResultArrayBuilder,
  ) {
    this.#context = context;
    this.#kernel = kernel;
    this.#resultArrayBuilder = builder;
    this.metrics = Object.freeze(metrics);
  }
  static prepare(
    input: unknown,
    backend: "typescript" | WebAssembly.Module,
    options: PreparationOptions = {},
  ): Result<Prepared> {
    return attempt(() => {
      const start = performance.now();
      const ownedOptions = detach(options);
      if (!ownedOptions || typeof ownedOptions !== "object" || Array.isArray(ownedOptions))
        fail("invalid-shape", []);
      for (const key of Object.keys(ownedOptions))
        if (key !== "resultArrayBuilder" && key !== "snapshotArrayBuilder")
          fail("invalid-shape", [key]);
      const builder = Object.hasOwn(ownedOptions, "resultArrayBuilder")
        ? (ownedOptions as PreparationOptions).resultArrayBuilder
        : "control";
      if (builder !== "control" && builder !== "indexed-fill")
        fail("invalid-shape", ["resultArrayBuilder"]);
      const arrayBuilder = Object.hasOwn(ownedOptions, "snapshotArrayBuilder")
        ? (ownedOptions as PreparationOptions).snapshotArrayBuilder
        : "control";
      if (arrayBuilder !== "control" && arrayBuilder !== "dense")
        fail("invalid-shape", ["snapshotArrayBuilder"]);
      const c = validate(input, arrayBuilder);
      const validated = performance.now();
      const data = columns(c);
      const encoded = performance.now();
      const k =
        backend === "typescript"
          ? new TypeScriptKernel(
              data,
              c.snapshot.features.length,
              c.snapshot.anchorPairs.length,
              c.groupCount,
            )
          : new WasmKernel(
              backend,
              data,
              c.snapshot.features.length,
              c.snapshot.anchorPairs.length,
              c.groupCount,
            );
      const done = performance.now();
      return new Prepared(
        c,
        k,
        {
          validationMs: validated - start,
          columnsMs: encoded - validated,
          backendMs: done - encoded,
          transferMs: k instanceof WasmKernel ? k.transferMs : 0,
          indexMs: k instanceof WasmKernel ? k.buildMs : done - encoded,
          totalMs: done - start,
          kernelBytes: k.bytes(),
        },
        builder,
      );
    });
  }
  lookupFeature(ref: FeatureRef): Result<Feature> {
    return attempt(() => {
      const c = this.#live();
      return c.snapshot.features[lookup(c, ref)]!;
    });
  }
  #live(): Context {
    if (!this.#context) fail("disposed-instance", []);
    return this.#context;
  }
  selectRegions(request: Request): Result<Selection> {
    return attempt(() => {
      const c = this.#live();
      const args = queryArgs(c, request);
      return materialize(
        c.snapshot,
        args[3] ? "overlap" : "contained",
        args[7] ? "overlap" : "contained",
        this.#kernel!.query(args),
        this.#resultArrayBuilder,
      );
    });
  }
  selectCompact(request: Request): Result<CompactSelection> {
    return attempt(() => {
      const c = this.#live();
      const args = queryArgs(c, request);
      return compact(c.snapshot, args, this.#kernel!.query(args), this.#resultArrayBuilder);
    });
  }
  /** Indexed count traversal; no row arrays or output-sized ordinal result. */
  countRegions(request: Request): Result<RegionCounts> {
    return attempt(() => {
      const c = this.#live();
      const args = queryArgs(c, request);
      return regionCounts(c, args, this.#kernel!.count(args));
    });
  }
  /** Separate diagnostic pass; instrumentation is excluded from primary latency samples. */
  profileQuery(request: Request): Result<QueryProfile> {
    return attempt(() => {
      const start = performance.now();
      const c = this.#live();
      const args = queryArgs(c, request);
      const checked = performance.now();
      const timed = this.#kernel!.queryTimed(args);
      const copied = performance.now();
      const profiled = profileMaterialize(
        c.snapshot,
        args[3] ? "overlap" : "contained",
        args[7] ? "overlap" : "contained",
        timed.raw,
        this.#resultArrayBuilder,
      );
      return {
        ...profiled,
        requestMs: checked - start,
        computeMs: timed.computeMs,
        copyMs: timed.copyMs,
        materializeMs: performance.now() - copied,
      };
    });
  }
  /** Diagnostic pass only; separates request, kernel/copy, and compact-handle construction. */
  profileCompactQuery(request: Request): Result<CompactQueryProfile> {
    return attempt(() => {
      const start = performance.now();
      const c = this.#live();
      const args = queryArgs(c, request);
      const checked = performance.now();
      const timed = this.#kernel!.queryTimed(args);
      const copied = performance.now();
      const value = compact(c.snapshot, args, timed.raw, this.#resultArrayBuilder);
      return {
        value,
        requestMs: checked - start,
        computeMs: timed.computeMs,
        copyMs: timed.copyMs,
        compactMs: performance.now() - copied,
      };
    });
  }
  /** Diagnostic pass only; primary samples use countRegions plus the completed consumer. */
  profileCountQuery(request: Request): Result<CountQueryProfile> {
    return attempt(() => {
      const start = performance.now();
      const c = this.#live();
      const args = queryArgs(c, request);
      const checked = performance.now();
      const counts = this.#kernel!.count(args);
      const counted = performance.now();
      const value = regionCounts(c, args, counts);
      return {
        value,
        requestMs: checked - start,
        countMs: counted - checked,
        resultMs: performance.now() - counted,
      };
    });
  }
  memoryBytes(): number {
    this.#live();
    return this.#kernel!.bytes();
  }
  dispose(): void {
    this.#kernel?.dispose();
    this.#kernel = undefined;
    this.#context = undefined;
  }
}
export function prepareFixture(
  input: unknown,
  backend: "typescript" | WebAssembly.Module,
  options: PreparationOptions = {},
): Result<Prepared> {
  return Prepared.prepare(input, backend, options);
}
