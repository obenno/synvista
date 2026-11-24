import type * as Core from "../dist/index.js";
import type {
  CompletedOperations,
  Operations,
  PersistenceResult,
  PersistedTable,
  StreamPage,
} from "./types.mjs";
export interface FileTable {
  readonly name: string;
  readonly rows: number;
  readonly collection: boolean;
  readonly auxiliary: boolean;
  readonly path: string;
  readonly byteLength: number;
  readonly sha256: string;
}
export interface FileManifest {
  readonly version: 1;
  readonly format: "arrow" | "parquet";
  readonly files: readonly FileTable[];
  readonly certificate: Readonly<{
    readonly version: 1;
    readonly format: "arrow" | "parquet";
    readonly schemaVersion: "0.1.0";
    readonly validatorVersion: string;
    readonly indexVersion: string;
    readonly canonicalFingerprint: string;
    readonly files: readonly Readonly<Pick<FileTable, "name" | "byteLength" | "sha256">>[];
    readonly counts: Readonly<Record<string, number>>;
  }>;
}
export interface FileOptions {
  readonly tempRoot?: string;
  readonly onStage?: (event: {
    readonly type: "start" | "complete" | "error";
    readonly name: string;
    readonly wallSeconds?: number;
  }) => void;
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
export type FileCandidate = {
  [K in keyof CompletedOperations]: (
    ...args: Parameters<CompletedOperations[K]>
  ) => ReturnType<CompletedOperations[K]> | Awaited<ReturnType<CompletedOperations[K]>>;
} & {
  allocationInventory(
    handle: Core.PreparedDataset,
  ): Promise<Core.Result<unknown>> | Core.Result<unknown>;
  persistFiles(input: unknown, newDirectory: string): Promise<Core.Result<FileManifest>>;
  loadFiles(manifest: FileManifest): Promise<ReturnType<Operations["prepareDataset"]>>;
  /** Legacy in-memory compatibility, not the benchmark path. */
  persist(input: unknown): Promise<PersistenceResult> | PersistenceResult;
  load(
    artifacts: readonly PersistedTable[],
  ): Promise<ReturnType<Operations["prepareDataset"]>> | ReturnType<Operations["prepareDataset"]>;
  streamSelection?(
    handle: Core.CompactSelection,
    consume: (page: StreamPage) => void | Promise<void>,
  ): Promise<Core.Result<unknown>>;
};
export declare function createArrowFileCandidate(options?: FileOptions): FileCandidate;
export declare function createPagedArrowFileCandidate(
  options?: FileOptions,
): Pick<
  FileCandidate,
  | "persistFiles"
  | "loadFiles"
  | "exportSnapshot"
  | "lookupFeature"
  | "selectRegionHandle"
  | "selectionCounts"
  | "materializeSelection"
  | "inspectSelection"
  | "selectRegions"
  | "countRegions"
  | "allocationInventory"
  | "disposePrepared"
  | "disposeSelection"
>;
export declare function createParquetFileCandidate(options?: FileOptions): FileCandidate;
