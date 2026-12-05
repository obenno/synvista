import type { Operations, StorageOperations, PersistedTable, PersistenceResult } from "./types.mjs";
export declare function createArrowCandidate(): StorageOperations & {
  persist(input: unknown): PersistenceResult;
  load(artifacts: readonly PersistedTable[]): ReturnType<Operations["prepareDataset"]>;
};
