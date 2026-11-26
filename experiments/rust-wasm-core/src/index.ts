import type { CompactSelection, Core, PreparedDataset, ReadonlyDataset, Result } from "./types.js";
import { decodeWire, encodeJson, unpackWasmResponse, unsignedWasmPointer } from "./wire.js";
export type * from "./types.js";

export type WasmBytes = ArrayBuffer | ArrayBufferView<ArrayBufferLike>;
/** Host-neutral nominal type for an already compiled `WebAssembly.Module`. */
declare const wasmModuleBrand: unique symbol;
export interface WasmModule {
  readonly [wasmModuleBrand]: never;
}
export interface CoreRuntimeStats {
  readonly livePreparedHandles: number;
  readonly liveSelectionHandles: number;
  readonly canonicalRowMirrorsInJs: number;
  readonly uniqueRevisionOwners: number;
  readonly aggregateRetainedRevisionCopies: number;
  readonly liveCanonicalWireBytes: number;
  readonly liveCanonicalOwnedBytes: number;
  readonly liveLookupIndexKeyBytes: number;
  readonly liveLookupIndexMapBytes: number;
  readonly liveLookupIndexBytes: number;
  readonly liveCanonicalUniqueContainerNodes: number;
  readonly liveCanonicalContainerReferences: number;
  readonly liveCanonicalSharedContainerNodes: number;
  readonly liveCanonicalReusedContainerReferences: number;
  readonly liveTypedStoreBytes: number;
  readonly liveSelectionOrdinalElements: number;
  readonly liveSelectionOrdinalBytes: number;
  readonly estimatedLiveRustOwnedBytes: number;
  readonly rustAllocatorLiveBytes: number;
  readonly rustAllocatorPeakBytes: number;
  readonly rustAllocatorAllocationCalls: number;
  readonly rustAllocatorCumulativeAllocatedBytes: number;
  readonly nativeProcessRssBytes: number | null;
  readonly nativeProcessPeakRssBytes: number | null;
  readonly wasmCommittedBytes: number;
}

type WasmMemory = { buffer: ArrayBuffer };
type WasmInstance = { exports: Record<string, unknown> };
type WebAssemblyApi = {
  Module: {
    new (bytes: WasmBytes): WasmModule;
    [Symbol.hasInstance](value: unknown): boolean;
  };
  Instance: { [Symbol.hasInstance](value: unknown): boolean };
  instantiate(
    source: WasmBytes | WasmModule,
    imports: Record<string, Record<string, unknown>>,
  ): Promise<WasmInstance | { instance: WasmInstance }>;
};

const wasm = (globalThis as typeof globalThis & { WebAssembly: WebAssemblyApi }).WebAssembly;

/** Compiles bytes into the exact nominal module type accepted by `createCore()`. */
export function compileCoreModule(bytes: WasmBytes): WasmModule {
  return new wasm.Module(bytes);
}

type Exports = {
  memory: WasmMemory;
  alloc(length: number): number;
  dealloc(pointer: number, length: number): void;
  stage(pointer: number, length: number): number;
  execute(operation: number, stagedHandle: number): bigint;
  commit_staged(stagedHandle: number): number;
  discard_staged(stagedHandle: number): number;
  release_response(pointer: number, length: number): number;
  take_allocation_failure_bytes(): bigint;
};

const deepFreeze = <T>(value: T): T => {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
    Object.freeze(value);
  }
  return value;
};

const failure = (code: string, message: string): Result<never> =>
  deepFreeze({ ok: false, diagnostics: [{ code, severity: "error", path: [], message }] });

const decodeResponse = (bytes: Uint8Array): unknown => decodeWire(bytes);

const validatedExports = (instance: WasmInstance): Exports => {
  const exports = instance.exports;
  const memory = exports.memory as Partial<WasmMemory> | undefined;
  const buffer = memory?.buffer;
  if (
    !memory ||
    !buffer ||
    typeof buffer.byteLength !== "number" ||
    Object.prototype.toString.call(buffer) !== "[object ArrayBuffer]" ||
    typeof exports.alloc !== "function" ||
    typeof exports.dealloc !== "function" ||
    typeof exports.stage !== "function" ||
    typeof exports.execute !== "function" ||
    typeof exports.commit_staged !== "function" ||
    typeof exports.discard_staged !== "function" ||
    typeof exports.release_response !== "function" ||
    typeof exports.take_allocation_failure_bytes !== "function"
  )
    throw new Error(
      "Rust/Wasm module does not expose the required memory/alloc/dealloc/stage/execute/commit_staged/discard_staged/release_response/take_allocation_failure_bytes ABI.",
    );
  return exports as unknown as Exports;
};

async function instantiateCore(
  source: WasmBytes | WasmModule,
): Promise<Readonly<{ core: Core; memoryStats(): Result<CoreRuntimeStats> }>> {
  const instantiated =
    source instanceof wasm.Module
      ? await wasm.instantiate(source, {})
      : await wasm.instantiate(source, {});
  const instance = "instance" in instantiated ? instantiated.instance : instantiated;
  const exports = validatedExports(instance);
  const transportFailure = (message: string): Result<never> =>
    failure("transport-failure", message);
  const takeAllocationFailure = (): string => {
    try {
      const bytes = exports.take_allocation_failure_bytes();
      return bytes > 0n ? `; Rust allocator failed to reserve ${bytes} bytes` : "";
    } catch {
      return "";
    }
  };
  const release = (pointer: number, length: number): string | undefined => {
    try {
      exports.dealloc(pointer, length);
      return undefined;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  const request = (operation: number, value: unknown): unknown => {
    takeAllocationFailure();
    const encoded = encodeJson(value);
    if (encoded.diagnostics.length)
      return deepFreeze({ ok: false, diagnostics: encoded.diagnostics });
    const input = encoded.bytes!;
    let pointer: number | undefined;
    try {
      pointer = unsignedWasmPointer(exports.alloc(input.byteLength));
      new Uint8Array(exports.memory.buffer, pointer, input.byteLength).set(input);
    } catch (error) {
      const allocationFailure = takeAllocationFailure();
      const releaseError = pointer === undefined ? undefined : release(pointer, input.byteLength);
      return transportFailure(
        `Wasm input allocation/copy failed: ${
          error instanceof Error ? error.message : String(error)
        }${allocationFailure}${releaseError ? `; input release failed: ${releaseError}` : ""}`,
      );
    }
    let stagedHandle: number | undefined;
    let stageTrap: unknown;
    try {
      stagedHandle = unsignedWasmPointer(exports.stage(pointer, input.byteLength));
    } catch (error) {
      stageTrap = error;
    }
    const inputReleaseError = release(pointer, input.byteLength);
    pointer = undefined;
    if (stageTrap !== undefined)
      return transportFailure(
        `Rust/Wasm staging trapped: ${stageTrap instanceof Error ? stageTrap.message : String(stageTrap)}${takeAllocationFailure()}${
          inputReleaseError ? `; input release failed: ${inputReleaseError}` : ""
        }`,
      );
    if (inputReleaseError) {
      let stagedReleaseError: string | undefined;
      try {
        if (stagedHandle !== 0 && exports.discard_staged(stagedHandle!) !== 1)
          stagedReleaseError = "Rust/Wasm did not release the staged request.";
      } catch (error) {
        stagedReleaseError = error instanceof Error ? error.message : String(error);
      }
      return transportFailure(
        `Wasm input release failed: ${inputReleaseError}${
          stagedReleaseError ? `; staged request release failed: ${stagedReleaseError}` : ""
        }`,
      );
    }
    if (stagedHandle === 0)
      return transportFailure("Rust/Wasm staging failed: staged request capacity is exhausted.");
    if (stagedHandle === undefined)
      return transportFailure("Rust/Wasm staging failed without returning a request handle.");
    let packed: bigint;
    let trapped: unknown;
    try {
      packed = exports.execute(operation, stagedHandle);
    } catch (error) {
      trapped = error;
      packed = 0n;
    }
    if (trapped !== undefined) {
      let stagedReleaseError: string | undefined;
      try {
        if (exports.discard_staged(stagedHandle) !== 1)
          stagedReleaseError = "Rust/Wasm did not release the staged request.";
      } catch (error) {
        stagedReleaseError = error instanceof Error ? error.message : String(error);
      }
      return transportFailure(
        `Rust/Wasm trapped: ${trapped instanceof Error ? trapped.message : String(trapped)}${takeAllocationFailure()}${
          stagedReleaseError ? `; staged request release failed: ${stagedReleaseError}` : ""
        }`,
      );
    }
    const { pointer: resultPointer, length: resultLength } = unpackWasmResponse(packed);
    let result: unknown;
    const responseFailures: string[] = [];
    let responseInBounds = false;
    try {
      let invalidResponse = false;
      if (
        !Number.isSafeInteger(resultPointer) ||
        !Number.isSafeInteger(resultLength) ||
        resultPointer < 0 ||
        resultLength < 0 ||
        resultPointer + resultLength > exports.memory.buffer.byteLength
      ) {
        responseFailures.push("Rust/Wasm returned an invalid response allocation.");
        invalidResponse = true;
      }
      if (!invalidResponse) {
        responseInBounds = resultLength > 0;
        const output = new Uint8Array(resultLength);
        output.set(new Uint8Array(exports.memory.buffer, resultPointer, resultLength));
        result = deepFreeze(decodeResponse(output));
      }
    } catch (error) {
      responseFailures.push(
        `Rust/Wasm response decoding failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    if (responseInBounds) {
      try {
        if (exports.release_response(resultPointer, resultLength) !== 1)
          responseFailures.push(
            "Wasm response release failed: response is not a live Rust response allocation.",
          );
      } catch (error) {
        responseFailures.push(
          `Wasm response release failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (responseFailures.length) {
      let stagedReleaseError: string | undefined;
      try {
        if (exports.discard_staged(stagedHandle) !== 1)
          stagedReleaseError = "Rust/Wasm did not release the staged request.";
      } catch (error) {
        stagedReleaseError = error instanceof Error ? error.message : String(error);
      }
      if (stagedReleaseError)
        responseFailures.push(`Wasm staged request release failed: ${stagedReleaseError}`);
      return transportFailure(responseFailures.join("; "));
    }
    let commitError: string | undefined;
    try {
      if (exports.commit_staged(stagedHandle) !== 1)
        commitError = "Rust/Wasm did not commit the staged request.";
    } catch (error) {
      commitError = error instanceof Error ? error.message : String(error);
    }
    if (commitError) {
      let stagedReleaseError: string | undefined;
      try {
        if (exports.discard_staged(stagedHandle) !== 1)
          stagedReleaseError = "Rust/Wasm did not release the staged request.";
      } catch (error) {
        stagedReleaseError = error instanceof Error ? error.message : String(error);
      }
      return transportFailure(
        `Wasm staged request commit failed: ${commitError}${
          stagedReleaseError ? `; staged request release failed: ${stagedReleaseError}` : ""
        }`,
      );
    }
    return result;
  };
  const handles = new WeakMap<PreparedDataset, number>();
  const known = new WeakSet<PreparedDataset>();
  const selections = new WeakMap<CompactSelection, number>();
  const selectionKnown = new WeakSet<CompactSelection>();
  const preparedOperation = (
    operation: number,
    handle: PreparedDataset,
    argument: unknown = null,
  ) => {
    const ordinal = handles.get(handle);
    return ordinal === undefined
      ? failure("invalid-prepared", "Handle is not a live prepared dataset.")
      : request(operation, { handle: ordinal, argument });
  };
  const selectionOperation = (operation: number, handle: CompactSelection) => {
    const ordinal = selections.get(handle);
    return ordinal === undefined
      ? failure("invalid-selection", "Selection is unknown or disposed.")
      : request(operation, ordinal);
  };
  const acquireSelection = (
    operation: number,
    handle: PreparedDataset,
    argument: unknown,
  ): Result<CompactSelection> => {
    const result = preparedOperation(operation, handle, argument) as Result<{
      handle: number;
      datasetId: string;
      revision: string;
    }>;
    if (!result.ok) return result;
    const selection = Object.freeze({
      datasetId: result.value.datasetId,
      revision: result.value.revision,
    }) as CompactSelection;
    selections.set(selection, result.value.handle);
    selectionKnown.add(selection);
    return deepFreeze({ ok: true, value: selection, diagnostics: [] });
  };
  const core: Core = {
    validateDataset(input) {
      return request(0, input) as Result<ReadonlyDataset>;
    },
    prepareDataset(input, options = {}) {
      const features =
        input && typeof input === "object"
          ? Object.getOwnPropertyDescriptor(input, "features")?.value
          : undefined;
      if (Array.isArray(features) && features.length > 200_000)
        return failure(
          "resource-limit",
          "Qualification dataset/revision exceeds 200000 total canonical features.",
        );
      const result = request(1, { input, options }) as Result<PreparedDataset & { handle: number }>;
      if (!result.ok) return result;
      const handle = Object.freeze({
        datasetId: result.value.datasetId,
        revision: result.value.revision,
        fingerprint: result.value.fingerprint,
      }) as PreparedDataset;
      handles.set(handle, result.value.handle);
      known.add(handle);
      return deepFreeze({ ok: true, value: handle, diagnostics: [] });
    },
    exportSnapshot(handle) {
      const ordinal = handles.get(handle);
      return ordinal === undefined
        ? failure("invalid-prepared", "Handle is not a live prepared dataset.")
        : (request(2, ordinal) as Result<ReadonlyDataset>);
    },
    lookupFeature(handle, ref) {
      return preparedOperation(4, handle, ref) as ReturnType<Core["lookupFeature"]>;
    },
    summarizeDataset(handle) {
      return preparedOperation(5, handle) as ReturnType<Core["summarizeDataset"]>;
    },
    selectRegions(handle, regionRequest) {
      return preparedOperation(6, handle, regionRequest) as ReturnType<Core["selectRegions"]>;
    },
    countRegions(handle, regionRequest) {
      return preparedOperation(7, handle, regionRequest) as ReturnType<Core["countRegions"]>;
    },
    selectBlock(handle, blockId) {
      return preparedOperation(8, handle, blockId) as ReturnType<Core["selectBlock"]>;
    },
    selectRegionHandle(handle, regionRequest) {
      return acquireSelection(9, handle, regionRequest);
    },
    selectBlockHandle(handle, blockId) {
      return acquireSelection(10, handle, blockId);
    },
    selectionCounts(handle) {
      return selectionOperation(11, handle) as ReturnType<Core["selectionCounts"]>;
    },
    materializeSelection(handle) {
      return selectionOperation(12, handle) as ReturnType<Core["materializeSelection"]>;
    },
    materializeBlockSelection(handle) {
      return selectionOperation(13, handle) as ReturnType<Core["materializeBlockSelection"]>;
    },
    inspectSelection(handle) {
      return selectionOperation(15, handle) as ReturnType<Core["inspectSelection"]>;
    },
    buildRegionDetailTable(handle, regionRequest) {
      return preparedOperation(16, handle, regionRequest) as ReturnType<
        Core["buildRegionDetailTable"]
      >;
    },
    layoutParallel(handle, options) {
      return preparedOperation(17, handle, options) as ReturnType<Core["layoutParallel"]>;
    },
    allocationInventory(handle) {
      return preparedOperation(18, handle) as ReturnType<Core["allocationInventory"]>;
    },
    disposePrepared(handle) {
      if (!known.has(handle)) return failure("invalid-prepared", "Handle is not known.");
      const ordinal = handles.get(handle);
      const result = ordinal === undefined ? null : (request(3, ordinal) as Result<null>);
      if (result?.ok !== false || result.diagnostics[0]?.code !== "transport-failure")
        handles.delete(handle);
      return result ?? deepFreeze({ ok: true, value: null, diagnostics: [] });
    },
    disposeSelection(handle) {
      if (!selectionKnown.has(handle))
        return failure("invalid-selection", "Selection is unknown or disposed.");
      const ordinal = selections.get(handle);
      const result = ordinal === undefined ? null : (request(14, ordinal) as Result<null>);
      if (result?.ok !== false || result.diagnostics[0]?.code !== "transport-failure")
        selections.delete(handle);
      return result ?? deepFreeze({ ok: true, value: null, diagnostics: [] });
    },
  };
  return Object.freeze({
    core,
    memoryStats: () => request(19, null) as Result<CoreRuntimeStats>,
  });
}

export function createCore(source: WasmBytes | WasmModule): Promise<Core> {
  return instantiateCore(source).then(({ core }) => core);
}

export function createCoreWithStats(
  source: WasmBytes | WasmModule,
): Promise<Readonly<{ core: Core; memoryStats(): Result<CoreRuntimeStats> }>> {
  return instantiateCore(source);
}
