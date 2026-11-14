import type {
  CompletedOperations,
  Operations,
  PersistedTable,
  PersistenceResult,
} from "./types.mjs";
// Engine bridge is supplied by the separately named host adapter, outside core declarations.
export interface DatabaseFactory {
  (): Promise<unknown>;
}
export declare function createParquetCandidate(
  openDatabase: DatabaseFactory,
): CompletedOperations & {
  persist(input: unknown): Promise<PersistenceResult>;
  load(artifacts: readonly PersistedTable[]): Promise<ReturnType<Operations["prepareDataset"]>>;
};
