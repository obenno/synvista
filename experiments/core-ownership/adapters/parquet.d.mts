import type {
  CompletedOperations,
  Operations,
  PersistedTable,
  PersistenceResult,
  StreamPage,
} from "./types.mjs";
// Engine bridge is supplied by the separately named host adapter, outside core declarations.
export interface DatabaseFactory {
  (
    options?: Readonly<{
      memoryBytes?: number;
      spill?: boolean;
      tempRoot?: string;
      maxTempDirectoryBytes?: number;
      persistent?: boolean;
    }>,
  ): Promise<unknown>;
}
export declare function createParquetCandidate(
  openDatabase: DatabaseFactory,
): CompletedOperations & {
  persist(input: unknown): Promise<PersistenceResult>;
  load(artifacts: readonly PersistedTable[]): Promise<ReturnType<Operations["prepareDataset"]>>;
  streamSelection(
    handle: Parameters<Operations["selectionCounts"]>[0],
    consume: (page: StreamPage) => void | Promise<void>,
  ): Promise<ReturnType<Operations["selectionCounts"]>>;
};
