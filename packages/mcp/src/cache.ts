import { createHash } from "node:crypto";
import {
  prepareDataset,
  type Diagnostic,
  type PreparedDataset,
  type ReadonlyDataset,
} from "@axonflux/synvista-core";
import {
  readUtf8WithinPolicy,
  statAndHashWithinPolicy,
  type PolicyError,
  type ResolvedFilesystemPolicy,
} from "./security.js";
import {
  DEFAULT_MAX_CACHE_ENTRIES,
  MAX_CACHE_ENTRIES_LIMIT,
  type CacheStats,
  type DatasetRef,
} from "./types.js";

export interface CachedInputFile {
  readonly realPath: string;
  readonly sha256: string;
}

export interface CachedDatasetEntry {
  readonly datasetRef: DatasetRef;
  readonly dataset: ReadonlyDataset;
  readonly prepared: PreparedDataset;
  readonly diagnostics: readonly Diagnostic[];
  readonly sourceKind: "file" | "mcscan";
  readonly realPath?: string;
  readonly inputFiles: readonly CachedInputFile[];
}

export type DatasetResolutionResult =
  | {
      readonly ok: true;
      readonly entry: CachedDatasetEntry;
      readonly cacheHit: boolean;
    }
  | {
      readonly ok: false;
      readonly code:
        | PolicyError["code"]
        | "invalid-input"
        | "invalid-json"
        | "validation-failed"
        | "unknown-dataset-ref"
        | "stale-dataset-ref";
      readonly message: string;
      readonly diagnostics?: readonly Diagnostic[];
    };

export type DatasetRefInput =
  string | { readonly refId: string; readonly fingerprint?: string | undefined };

function buildRefId(kind: "file" | "mcscan", keyMaterial: string): string {
  const digest = createHash("sha256").update(`${kind}\0${keyMaterial}`).digest("hex");
  return `ds_${digest.slice(0, 16)}`;
}

export class DatasetCache {
  readonly #maxEntries: number;
  readonly #entriesByRef = new Map<string, CachedDatasetEntry>();
  readonly #refByRealPath = new Map<string, string>();
  #hits = 0;
  #misses = 0;
  #invalidations = 0;
  #evictions = 0;

  constructor(maxEntries: number = DEFAULT_MAX_CACHE_ENTRIES) {
    if (
      !Number.isSafeInteger(maxEntries) ||
      maxEntries < 1 ||
      maxEntries > MAX_CACHE_ENTRIES_LIMIT
    ) {
      throw new RangeError(
        `maxCacheEntries must be an integer between 1 and ${MAX_CACHE_ENTRIES_LIMIT}.`,
      );
    }
    this.#maxEntries = maxEntries;
  }

  getStats(): CacheStats {
    return {
      size: this.#entriesByRef.size,
      maxEntries: this.#maxEntries,
      hits: this.#hits,
      misses: this.#misses,
      invalidations: this.#invalidations,
      evictions: this.#evictions,
    };
  }

  #touch(refId: string, entry: CachedDatasetEntry): void {
    this.#entriesByRef.delete(refId);
    this.#entriesByRef.set(refId, entry);
  }

  #deleteEntry(refId: string): void {
    const existing = this.#entriesByRef.get(refId);
    if (!existing) return;
    this.#entriesByRef.delete(refId);
    if (existing.realPath !== undefined && this.#refByRealPath.get(existing.realPath) === refId) {
      this.#refByRealPath.delete(existing.realPath);
    }
  }

  #insertEntry(entry: CachedDatasetEntry): void {
    const { refId } = entry.datasetRef;
    if (this.#entriesByRef.has(refId)) {
      this.#touch(refId, entry);
      if (entry.realPath !== undefined) {
        this.#refByRealPath.set(entry.realPath, refId);
      }
      return;
    }

    while (this.#entriesByRef.size >= this.#maxEntries) {
      const oldestKey = this.#entriesByRef.keys().next().value;
      if (oldestKey === undefined) break;
      this.#deleteEntry(oldestKey);
      this.#evictions++;
    }

    this.#entriesByRef.set(refId, entry);
    if (entry.realPath !== undefined) {
      this.#refByRealPath.set(entry.realPath, refId);
    }
  }

  putMcscanDataset(
    prepared: PreparedDataset,
    dataset: ReadonlyDataset,
    diagnostics: readonly Diagnostic[],
    contentKey: string,
    inputFiles: readonly CachedInputFile[] = [],
  ): { readonly entry: CachedDatasetEntry; readonly cacheHit: boolean } {
    const refId = buildRefId(
      "mcscan",
      `${prepared.fingerprint}\0${contentKey}\0${JSON.stringify(inputFiles)}`,
    );
    const existing = this.#entriesByRef.get(refId);
    if (existing) {
      this.#hits++;
      this.#touch(refId, existing);
      return { entry: existing, cacheHit: true };
    }
    this.#misses++;
    const entry: CachedDatasetEntry = {
      datasetRef: {
        refId,
        datasetId: prepared.datasetId,
        revision: prepared.revision,
        fingerprint: prepared.fingerprint,
      },
      dataset,
      prepared,
      diagnostics,
      sourceKind: "mcscan",
      inputFiles,
    };
    this.#insertEntry(entry);
    return { entry, cacheHit: false };
  }

  async resolveFromFile(
    policy: ResolvedFilesystemPolicy,
    datasetPath: string,
  ): Promise<DatasetResolutionResult> {
    const fileRes = await readUtf8WithinPolicy(policy, datasetPath);
    if (!fileRes.ok) {
      return {
        ok: false,
        code: fileRes.code,
        message: fileRes.message,
      };
    }

    const existingRefId = this.#refByRealPath.get(fileRes.realPath);
    if (existingRefId !== undefined) {
      const existing = this.#entriesByRef.get(existingRefId);
      if (existing && existing.inputFiles[0]?.sha256 === fileRes.sha256) {
        this.#hits++;
        this.#touch(existingRefId, existing);
        return { ok: true, entry: existing, cacheHit: true };
      }
      // Underlying file changed on disk: invalidate stale cached entry.
      this.#deleteEntry(existingRefId);
      this.#invalidations++;
    }

    this.#misses++;

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(fileRes.text);
    } catch (err) {
      return {
        ok: false,
        code: "invalid-json",
        message: `File "${datasetPath}" is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    const preparedRes = prepareDataset(parsedJson);
    if (!preparedRes.ok) {
      return {
        ok: false,
        code: "validation-failed",
        message: `Dataset "${datasetPath}" failed canonical 0.1.0 validation (${preparedRes.diagnostics.length} diagnostic(s)).`,
        diagnostics: preparedRes.diagnostics,
      };
    }

    const refId = buildRefId("file", `${fileRes.realPath}\0${fileRes.sha256}`);
    const entry: CachedDatasetEntry = {
      datasetRef: {
        refId,
        datasetId: preparedRes.value.datasetId,
        revision: preparedRes.value.revision,
        fingerprint: preparedRes.value.fingerprint,
      },
      dataset: parsedJson as ReadonlyDataset,
      prepared: preparedRes.value,
      diagnostics: preparedRes.diagnostics,
      sourceKind: "file",
      realPath: fileRes.realPath,
      inputFiles: [{ realPath: fileRes.realPath, sha256: fileRes.sha256 }],
    };

    this.#insertEntry(entry);
    return { ok: true, entry, cacheHit: false };
  }

  async resolveFromRef(
    policy: ResolvedFilesystemPolicy,
    refInput: DatasetRefInput,
  ): Promise<DatasetResolutionResult> {
    const refId = typeof refInput === "string" ? refInput : refInput.refId;
    const expectedFingerprint = typeof refInput === "string" ? undefined : refInput.fingerprint;

    const entry = this.#entriesByRef.get(refId);
    if (!entry) {
      return {
        ok: false,
        code: "unknown-dataset-ref",
        message: `Unknown or evicted datasetRef "${refId}". Reload the dataset via load_dataset or pass datasetPath.`,
      };
    }

    if (expectedFingerprint !== undefined && expectedFingerprint !== entry.datasetRef.fingerprint) {
      return {
        ok: false,
        code: "stale-dataset-ref",
        message: `Provided datasetRef fingerprint does not match cached dataset "${refId}".`,
      };
    }

    for (const file of entry.inputFiles) {
      const check = await statAndHashWithinPolicy(policy, file.realPath);
      // An eviction or invalidation can race the read, even followed by a reload of the same ref.
      if (this.#entriesByRef.get(refId) !== entry) {
        return {
          ok: false,
          code: "unknown-dataset-ref",
          message: `DatasetRef "${refId}" was evicted or replaced during verification. Reload the dataset.`,
        };
      }
      if (!check.ok || check.sha256 !== file.sha256) {
        this.#deleteEntry(refId);
        this.#invalidations++;
        return {
          ok: false,
          code: "stale-dataset-ref",
          message: `Cached datasetRef "${refId}" was invalidated because an input file changed or is no longer accessible. Run ${entry.sourceKind === "file" ? "load_dataset" : "convert_mcscan"} again.`,
        };
      }
    }

    this.#hits++;
    this.#touch(refId, entry);
    return { ok: true, entry, cacheHit: true };
  }

  async resolve(
    policy: ResolvedFilesystemPolicy,
    input: {
      readonly datasetPath?: string | undefined;
      readonly datasetRef?: DatasetRefInput | undefined;
    },
  ): Promise<DatasetResolutionResult> {
    const hasPath = input.datasetPath !== undefined;
    const hasRef = input.datasetRef !== undefined;
    if (hasPath === hasRef) {
      return {
        ok: false,
        code: "invalid-input",
        message: "Provide exactly one of datasetPath or datasetRef.",
      };
    }
    if (hasPath && input.datasetPath !== undefined) {
      return this.resolveFromFile(policy, input.datasetPath);
    }
    return this.resolveFromRef(policy, input.datasetRef!);
  }
}
