import type * as Core from "../dist/index.js";
import type { CompletedOperations, Operations, StreamPage } from "./types.mjs";
export interface OPFSFile {
  readonly name: string;
  readonly rows: number;
  readonly collection: boolean;
  readonly auxiliary: boolean;
  readonly byteLength: number;
  readonly sha256: string;
}
export interface OPFSManifest {
  readonly version: 1;
  readonly format: "arrow" | "parquet";
  readonly directory: string;
  readonly files: readonly OPFSFile[];
  readonly certificate: Readonly<{
    readonly version: 1;
    readonly format: "arrow" | "parquet";
    readonly schemaVersion: "0.1.0";
    readonly validatorVersion: string;
    readonly indexVersion: string;
    readonly canonicalFingerprint: string;
    readonly files: readonly Readonly<Pick<OPFSFile, "name" | "byteLength" | "sha256">>[];
    readonly counts: Readonly<Record<string, number>>;
  }>;
}
export type OPFSCandidate = {
  [K in keyof CompletedOperations]: (
    ...args: Parameters<CompletedOperations[K]>
  ) => ReturnType<CompletedOperations[K]> | Awaited<ReturnType<CompletedOperations[K]>>;
} & {
  allocationInventory(
    handle: Core.PreparedDataset,
  ): Promise<Core.Result<unknown>> | Core.Result<unknown>;
  /** Dedicated worker only. Caller owns the returned persistent directory. */
  persistFiles(input: unknown): Promise<Core.Result<OPFSManifest>>;
  /** Hash-verified private copy; caller's directory is borrowed, never deleted. */
  loadFiles(manifest: OPFSManifest): Promise<ReturnType<Operations["prepareDataset"]>>;
  streamSelection?(
    handle: Core.CompactSelection,
    consume: (page: StreamPage) => void | Promise<void>,
  ): Promise<Core.Result<unknown>>;
};
export interface OPFSStage {
  readonly type: "start" | "complete" | "error";
  readonly name: string;
  readonly table: string | null;
  readonly operationId: number;
  readonly wallSeconds?: number;
}
export interface OPFSOptions {
  readonly onStage?: (event: OPFSStage) => void;
  readonly memoryBudget?: Readonly<{
    decodedCacheBytes?: number;
    indexBytes?: number;
    resultPageBytes?: number;
    inFlightBytes?: number;
    heapBytes?: number;
    arrowBufferBytes?: number;
    resultBytes?: number;
    duckdbMemoryBytes?: number;
    duckdbTempBytes?: number;
  }>;
}
export declare function createArrowOPFSCandidate(options?: OPFSOptions): OPFSCandidate;
export declare function createParquetOPFSCandidate(options?: OPFSOptions): OPFSCandidate;
