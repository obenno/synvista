import {
  prepareDataset,
  selectBlock,
  selectRegions,
  summarizeDataset,
  type GeometrySide,
  type MicroGlyphKind,
  type MicroScaleMode,
  type OneBestHitRequest,
  type PreparedDataset,
  type Region,
  type RegionMode,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import type {
  DensityBrushChangeEvent,
  DensityBrushRange,
  DensityBrushWindow,
  DensityChart,
  DensityChartUpdateInput,
  DensityChartUpdateOptions,
} from "./density-types.js";
import type {
  MicroChart,
  MicroChartUpdateInput,
  MicroChartUpdateOptions,
  MicroFocusChangeEvent,
} from "./micro-types.js";
import type {
  BrowserDiagnostic,
  BrowserResult,
  CircularChart,
  ParallelChart,
  SelectionChangeEvent,
} from "./types.js";
import { fromCoreDiagnostic, makeDiagnostic } from "./validation.js";

/**
 * Public chart surface consumed by `linkMacroDensityMicro`.
 * Both `ParallelChart` and `CircularChart` satisfy this contract directly.
 */
export type LinkableMacroChart = Pick<
  ParallelChart | CircularChart,
  "on" | "getSelection" | "getStatus"
>;

/**
 * Public chart surface consumed by `linkDensityMicro` and `linkMacroDensityMicro`.
 * `DensityChart` satisfies this contract directly.
 */
export type LinkableDensityChart = Pick<
  DensityChart,
  "on" | "update" | "setBrushWindow" | "getBrushWindow" | "clearBrush" | "getStatus"
>;

/**
 * Public chart surface consumed by `linkDensityMicro` and `linkMacroDensityMicro`.
 * `MicroChart` satisfies this contract directly.
 */
export type LinkableMicroChart = Pick<MicroChart, "on" | "update" | "getStatus">;

export type LinkDatasetSource =
  SyntenyDataset | PreparedDataset | (() => SyntenyDataset | PreparedDataset);

export type LinkDiagnosticSource = "macro" | "density" | "micro" | "link";

export type LinkDiagnosticOperation =
  | "init"
  | "subscribe"
  | "set-dataset"
  | "macro-selection"
  | "density-update"
  | "density-brush"
  | "micro-update"
  | "micro-focus";

export interface LinkDiagnosticContext {
  readonly source: LinkDiagnosticSource;
  readonly operation: LinkDiagnosticOperation;
}

export type LinkDiagnosticHandler = (
  diagnostic: BrowserDiagnostic,
  context: LinkDiagnosticContext,
) => void;

export type DensityBrushClearBehavior = "full-domain" | "preserve";

export interface LinkDensityMicroOptions {
  readonly density: LinkableDensityChart;
  readonly micro: LinkableMicroChart;
  /** Canonical dataset, prepared dataset handle, or getter returning the active dataset. */
  readonly dataset: LinkDatasetSource;
  /** Interval inclusion rule forwarded to `micro.update` (`"contained"` | `"overlap"`). */
  readonly regionMode?: RegionMode;
  /** Track scaling mode forwarded to `micro.update` (`"independent"` | `"shared"`). */
  readonly scaleMode?: MicroScaleMode;
  /** Feature glyph kind forwarded to `micro.update` (`"arrow"` | `"rect"`). */
  readonly glyph?: MicroGlyphKind;
  /** Opt-in one-best-hit reduction forwarded to `micro.update` (`null` clears). */
  readonly oneBestHit?: OneBestHitRequest | null;
  /** Optional anchor pair ID subset filter forwarded to `micro.update` (`null` clears). */
  readonly pairIds?: readonly string[] | null;
  /** Optional explicit subject region override (`null` auto-derives from matched pairs). */
  readonly subjectRegion?: Region | null;
  /**
   * Behavior when the density brush is cleared (`window === null`):
   * - `"full-domain"` (default): updates `micro` to the full density chart domain.
   * - `"preserve"`: keeps the current `micro` interval unchanged.
   */
  readonly onBrushClear?: DensityBrushClearBehavior;
  /** Sync an already-active brush window on `density` immediately when linking (default: false). */
  readonly syncInitial?: boolean;
  /** Optional diagnostic forwarding callback for failed updates, lookups, or revision mismatches. */
  readonly onDiagnostic?: LinkDiagnosticHandler;
}

export type MacroSelectionMode = "block" | "region";

export interface InitialBrushContext {
  readonly datasetId: string;
  readonly revision: string;
  readonly blockId: string;
  readonly side: GeometrySide;
  readonly region: Region;
  readonly selectionMode: MacroSelectionMode;
  readonly pairIds: readonly string[];
}

export type InitialBrushStrategy =
  | { readonly kind: "full" }
  | { readonly kind: "none" }
  | {
      readonly kind: "fraction";
      /** Fraction of the selected density interval span in `(0, 1]` (default: 0.25). */
      readonly fraction?: number;
      /** Alignment inside the density interval (`"start"` | `"center"` | `"end"`, default: `"start"`). */
      readonly align?: "start" | "center" | "end";
    }
  | {
      readonly kind: "span";
      /** Desired initial brush width in base pairs (clamped to `[1, domainSpan]`). */
      readonly spanBp: number;
      /** Alignment inside the density interval (`"start"` | `"center"` | `"end"`, default: `"start"`). */
      readonly align?: "start" | "center" | "end";
    }
  | ((context: InitialBrushContext) => DensityBrushRange | null);

export type MacroDeselectBehavior = "clear-brush" | "reset-domain" | "preserve";

export interface LinkMacroDensityMicroOptions extends Omit<LinkDensityMicroOptions, "syncInitial"> {
  /** Either a `ParallelChart` or `CircularChart` (or any public `LinkableMacroChart`). */
  readonly macro: LinkableMacroChart;
  /**
   * How a selected macro block resolves anchor pairs:
   * - `"block"` (default): delegates to `@axonflux/synvista-core` `selectBlock` (block membership pairs).
   * - `"region"`: delegates to `@axonflux/synvista-core` `selectRegions` over the block's query & subject intervals.
   */
  readonly selectionMode?: MacroSelectionMode;
  /**
   * Target side displayed by the linked density chart (`"query"` | `"subject"`).
   * Defaults to `density.getStatus().side`.
   */
  readonly densitySide?: GeometrySide;
  /**
   * Initial density brush strategy applied after a macro block is selected.
   * Defaults to `{ kind: "full" }` so the selected block is immediately framed and brushed.
   */
  readonly initialBrush?: InitialBrushStrategy;
  /**
   * Whether to constrain `micro.subjectRegion` to the selected block's subject interval
   * instead of auto-deriving from matched pairs (default: false).
   */
  readonly constrainSubjectToBlock?: boolean;
  /**
   * Behavior when macro selection is cleared (`blockId === null`):
   * - `"clear-brush"` (default): clears density brush and removes active block pair filter from micro.
   * - `"reset-domain"`: resets density to full sequence extent (`region: null, pairIds: null`), clears brush, and resets micro.
   * - `"preserve"`: leaves density and micro visual state unchanged (still fences in-flight updates).
   */
  readonly onMacroDeselect?: MacroDeselectBehavior;
  /** Sync an already-active macro selection immediately when linking (default: false). */
  readonly syncInitial?: boolean;
}

export interface CrossViewLink {
  /** Whether this link has been disposed. */
  readonly disposed: boolean;
  /**
   * Replace the active dataset used by this link (for dataset-revision switches).
   * Cancels in-flight async updates from earlier revisions without disposing charts.
   */
  setDataset(dataset: SyntenyDataset | PreparedDataset): BrowserResult<PreparedDataset>;
  /**
   * Idempotently unsubscribe all chart listeners and cancel in-flight async updates.
   * Underlying charts are never disposed.
   */
  dispose(): void;
}

function isPreparedHandleCandidate(input: unknown): input is PreparedDataset {
  return (
    typeof input === "object" &&
    input !== null &&
    typeof (input as Record<string, unknown>).datasetId === "string" &&
    typeof (input as Record<string, unknown>).revision === "string" &&
    typeof (input as Record<string, unknown>).fingerprint === "string" &&
    !("schemaVersion" in input)
  );
}

function revisionKey(datasetId: string, revision: string): string {
  return `${datasetId}\0${revision}`;
}

interface ResolvedDatasetSuccess {
  readonly ok: true;
  readonly prepared: PreparedDataset;
  readonly diagnostics: readonly BrowserDiagnostic[];
}

interface ResolvedDatasetFailure {
  readonly ok: false;
  readonly diagnostics: readonly BrowserDiagnostic[];
}

function resolveDatasetInput(input: unknown): ResolvedDatasetSuccess | ResolvedDatasetFailure {
  if (isPreparedHandleCandidate(input)) {
    try {
      summarizeDataset(input);
      return { ok: true, prepared: input, diagnostics: [] };
    } catch {
      return {
        ok: false,
        diagnostics: [
          makeDiagnostic(
            "invalid-prepared",
            "error",
            ["dataset"],
            "Expected a PreparedDataset produced by prepareDataset().",
          ),
        ],
      };
    }
  }
  const prep = prepareDataset(input as SyntenyDataset);
  if (!prep.ok) {
    return { ok: false, diagnostics: prep.diagnostics.map(fromCoreDiagnostic) };
  }
  return {
    ok: true,
    prepared: prep.value,
    diagnostics: prep.diagnostics.map(fromCoreDiagnostic),
  };
}

function emitDiagnostics(
  handler: LinkDiagnosticHandler | undefined,
  diagnostics: readonly BrowserDiagnostic[],
  source: LinkDiagnosticSource,
  operation: LinkDiagnosticOperation,
): void {
  if (!handler || diagnostics.length === 0) return;
  const ctx: LinkDiagnosticContext = Object.freeze({ source, operation });
  for (const diag of diagnostics) {
    try {
      handler(diag, ctx);
    } catch {
      // Never let a user diagnostic callback break link state or emit unhandled rejections.
    }
  }
}

function isSupersededOnly(diagnostics: readonly BrowserDiagnostic[]): boolean {
  return diagnostics.length > 0 && diagnostics.every((diag) => diag.code === "superseded-update");
}

function sameBrushWindow(a: DensityBrushWindow | null, b: DensityBrushWindow | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    a.side === b.side &&
    a.sequence.assemblyId === b.sequence.assemblyId &&
    a.sequence.sequenceId === b.sequence.sequenceId &&
    a.start === b.start &&
    a.end === b.end
  );
}

interface DatasetTracker {
  resolveCurrent(): ResolvedDatasetSuccess | ResolvedDatasetFailure;
  setExplicit(dataset: SyntenyDataset | PreparedDataset): BrowserResult<PreparedDataset>;
}

function createDatasetTracker(
  initialSource: LinkDatasetSource,
  onRevisionChanged: () => void,
  onDiagnostic: LinkDiagnosticHandler | undefined,
): DatasetTracker {
  const revisionRegistry = new Map<string, string>();
  let source: LinkDatasetSource = initialSource;
  let lastRawInput: unknown = undefined;
  let cachedPrepared: PreparedDataset | null = null;

  const commitCandidate = (
    raw: unknown,
    operation: LinkDiagnosticOperation,
  ): ResolvedDatasetSuccess | ResolvedDatasetFailure => {
    if (cachedPrepared !== null && raw === lastRawInput) {
      return { ok: true, prepared: cachedPrepared, diagnostics: [] };
    }
    const resolved = resolveDatasetInput(raw);
    if (!resolved.ok) {
      emitDiagnostics(onDiagnostic, resolved.diagnostics, "link", operation);
      return resolved;
    }
    const key = revisionKey(resolved.prepared.datasetId, resolved.prepared.revision);
    const prevFp = revisionRegistry.get(key);
    if (prevFp !== undefined && prevFp !== resolved.prepared.fingerprint) {
      const diag = makeDiagnostic(
        "revision-fingerprint-mismatch",
        "error",
        ["dataset"],
        `Dataset (${resolved.prepared.datasetId}, ${resolved.prepared.revision}) was previously seen with a different content fingerprint.`,
      );
      emitDiagnostics(onDiagnostic, [diag], "link", operation);
      return { ok: false, diagnostics: [diag] };
    }
    const changed =
      cachedPrepared !== null &&
      (cachedPrepared.datasetId !== resolved.prepared.datasetId ||
        cachedPrepared.revision !== resolved.prepared.revision ||
        cachedPrepared.fingerprint !== resolved.prepared.fingerprint);
    revisionRegistry.set(key, resolved.prepared.fingerprint);
    lastRawInput = raw;
    cachedPrepared = resolved.prepared;
    if (changed) {
      onRevisionChanged();
    }
    return resolved;
  };

  if (typeof source !== "function") {
    commitCandidate(source, "init");
  }

  return {
    resolveCurrent() {
      if (typeof source === "function") {
        let raw: unknown;
        try {
          raw = source();
        } catch (err) {
          const diag = makeDiagnostic(
            "invalid-option",
            "error",
            ["dataset"],
            `Dataset getter threw: ${err instanceof Error ? err.message : String(err)}`,
          );
          emitDiagnostics(onDiagnostic, [diag], "link", "set-dataset");
          return { ok: false, diagnostics: [diag] };
        }
        return commitCandidate(raw, "set-dataset");
      }
      if (cachedPrepared !== null) {
        return { ok: true, prepared: cachedPrepared, diagnostics: [] };
      }
      return commitCandidate(source, "init");
    },

    setExplicit(dataset: SyntenyDataset | PreparedDataset): BrowserResult<PreparedDataset> {
      const resolved = commitCandidate(dataset, "set-dataset");
      if (!resolved.ok) {
        return { ok: false, diagnostics: Object.freeze([...resolved.diagnostics]) };
      }
      source = dataset;
      return {
        ok: true,
        value: resolved.prepared,
        diagnostics: Object.freeze([...resolved.diagnostics]),
      };
    },
  };
}

/**
 * Shared coordinator state used solely to compose `linkDensityMicro` inside
 * `linkMacroDensityMicro` (zero chart internals).
 */
interface SharedLinkCoordinator {
  nextGeneration(): number;
  getGeneration(): number;
  readonly tracker: DatasetTracker;
  isSyncingBrush(): boolean;
  runWithBrushGuard<T>(fn: () => T): T;
  isMacroDensityUpdateInFlight(): boolean;
  getEffectivePairIds(): readonly string[] | null | undefined;
  getEffectiveSubjectRegion(): Region | null | undefined;
  getEffectiveQueryRegion(): Region | null | undefined;
}

interface InternalDensityMicroLink extends CrossViewLink {
  pushMicroUpdate(
    prepared: PreparedDataset,
    side: GeometrySide,
    region: Region,
    myGen: number,
    overrides?: {
      readonly pairIds?: readonly string[] | null;
      readonly subjectRegion?: Region | null;
      readonly queryRegion?: Region | null;
    },
  ): void;
}

function createDensityMicroLink(
  options: LinkDensityMicroOptions,
  shared?: SharedLinkCoordinator,
): InternalDensityMicroLink {
  const { density, micro, onDiagnostic } = options;
  const onBrushClear: DensityBrushClearBehavior = options.onBrushClear ?? "full-domain";

  let disposed = false;
  let localGeneration = 0;
  let localSyncingBrushDepth = 0;
  const unsubscribers: Array<() => void> = [];

  const nextGeneration = (): number => (shared ? shared.nextGeneration() : ++localGeneration);
  const getGeneration = (): number => (shared ? shared.getGeneration() : localGeneration);
  const isSyncingBrush = (): boolean =>
    shared ? shared.isSyncingBrush() : localSyncingBrushDepth > 0;
  const runWithBrushGuard = <T>(fn: () => T): T => {
    if (shared) return shared.runWithBrushGuard(fn);
    localSyncingBrushDepth += 1;
    try {
      return fn();
    } finally {
      localSyncingBrushDepth -= 1;
    }
  };

  const tracker =
    shared?.tracker ??
    createDatasetTracker(
      options.dataset,
      () => {
        nextGeneration();
      },
      onDiagnostic,
    );

  const buildMicroUpdateInput = (
    prepared: PreparedDataset,
    side: GeometrySide,
    region: Region,
    overrides?: {
      readonly pairIds?: readonly string[] | null;
      readonly subjectRegion?: Region | null;
      readonly queryRegion?: Region | null;
    },
  ): MicroChartUpdateInput => {
    const microStatus = micro.getStatus();
    const needsDataset =
      microStatus.datasetId !== prepared.datasetId || microStatus.revision !== prepared.revision;

    const effectivePairIds =
      overrides && "pairIds" in overrides
        ? overrides.pairIds
        : shared
          ? shared.getEffectivePairIds()
          : options.pairIds;

    const effectiveSubjectRegion =
      overrides && "subjectRegion" in overrides
        ? overrides.subjectRegion
        : shared
          ? shared.getEffectiveSubjectRegion()
          : options.subjectRegion;

    const effectiveQueryRegion =
      overrides && "queryRegion" in overrides
        ? overrides.queryRegion
        : shared
          ? shared.getEffectiveQueryRegion()
          : undefined;

    const resolvedQueryRegion = effectiveQueryRegion ?? microStatus.queryRegion;
    const microOptions: MicroChartUpdateOptions = {
      ...(side === "query"
        ? {
            queryRegion: region,
            subjectRegion: effectiveSubjectRegion !== undefined ? effectiveSubjectRegion : null,
          }
        : {
            ...(resolvedQueryRegion ? { queryRegion: resolvedQueryRegion } : {}),
            subjectRegion: region,
          }),
      ...(options.regionMode !== undefined ? { regionMode: options.regionMode } : {}),
      ...(options.scaleMode !== undefined ? { scaleMode: options.scaleMode } : {}),
      ...(options.glyph !== undefined ? { glyph: options.glyph } : {}),
      ...(options.oneBestHit !== undefined ? { oneBestHit: options.oneBestHit } : {}),
      ...(effectivePairIds !== undefined ? { pairIds: effectivePairIds } : {}),
    };

    return needsDataset ? { dataset: prepared, options: microOptions } : { options: microOptions };
  };

  const pushMicroUpdate = (
    prepared: PreparedDataset,
    side: GeometrySide,
    region: Region,
    myGen: number,
    overrides?: {
      readonly pairIds?: readonly string[] | null;
      readonly subjectRegion?: Region | null;
      readonly queryRegion?: Region | null;
    },
  ): void => {
    if (disposed || myGen !== getGeneration()) return;
    const microStatus = micro.getStatus();
    if (microStatus.state === "disposed") return;

    const input = buildMicroUpdateInput(prepared, side, region, overrides);
    let promise: Promise<BrowserResult<unknown>>;
    try {
      promise = micro.update(input);
    } catch (err) {
      if (disposed || myGen !== getGeneration()) return;
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "render-failed",
            "error",
            ["micro"],
            `Linked micro.update() threw: ${err instanceof Error ? err.message : String(err)}`,
          ),
        ],
        "micro",
        "micro-update",
      );
      return;
    }

    void promise.then(
      (res) => {
        if (disposed || myGen !== getGeneration()) return;
        if (!res.ok && !isSupersededOnly(res.diagnostics)) {
          emitDiagnostics(onDiagnostic, res.diagnostics, "micro", "micro-update");
        }
      },
      (err: unknown) => {
        if (disposed || myGen !== getGeneration()) return;
        emitDiagnostics(
          onDiagnostic,
          [
            makeDiagnostic(
              "render-failed",
              "error",
              ["micro"],
              `Linked micro.update() rejected: ${err instanceof Error ? err.message : String(err)}`,
            ),
          ],
          "micro",
          "micro-update",
        );
      },
    );
  };

  const handleBrushChange = (event: DensityBrushChangeEvent): void => {
    if (disposed || isSyncingBrush()) return;

    // Suppress intermediate brush-reset notifications emitted while linkMacroDensityMicro
    // is updating density's domain before applying its initial brush atomically.
    if (
      shared?.isMacroDensityUpdateInFlight() &&
      event.window === null &&
      (event.reason === "region-changed" || event.reason === "dataset-replaced")
    ) {
      return;
    }

    const resolved = tracker.resolveCurrent();
    if (!resolved.ok) return;
    const prepared = resolved.prepared;

    if (event.datasetId !== prepared.datasetId || event.revision !== prepared.revision) {
      nextGeneration();
      if (event.window !== null || event.reason !== "dataset-replaced") {
        emitDiagnostics(
          onDiagnostic,
          [
            makeDiagnostic(
              "revision-fingerprint-mismatch",
              "warning",
              ["dataset"],
              `Density brushchange arrived for (${event.datasetId}, ${event.revision}) while link holds (${prepared.datasetId}, ${prepared.revision}).`,
            ),
          ],
          "density",
          "density-brush",
        );
      }
      return;
    }

    const myGen = nextGeneration();

    if (event.window === null) {
      if (onBrushClear === "preserve") return;
      const densityStatus = density.getStatus();
      if (
        densityStatus.state === "disposed" ||
        densityStatus.sequence === null ||
        densityStatus.domain === null
      ) {
        return;
      }
      const fullRegion: Region = {
        sequence: densityStatus.sequence,
        start: densityStatus.domain.start,
        end: densityStatus.domain.end,
      };
      pushMicroUpdate(prepared, densityStatus.side, fullRegion, myGen);
      return;
    }

    const brushedRegion: Region = {
      sequence: event.window.sequence,
      start: event.window.start,
      end: event.window.end,
    };
    pushMicroUpdate(prepared, event.window.side, brushedRegion, myGen);
  };

  const handleFocusChange = (event: MicroFocusChangeEvent): void => {
    if (disposed) return;

    const resolved = tracker.resolveCurrent();
    if (!resolved.ok) return;
    const prepared = resolved.prepared;

    if (event.datasetId !== prepared.datasetId || event.revision !== prepared.revision) {
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "revision-fingerprint-mismatch",
            "warning",
            ["dataset"],
            `Micro focuschange arrived for (${event.datasetId}, ${event.revision}) while link holds (${prepared.datasetId}, ${prepared.revision}).`,
          ),
        ],
        "micro",
        "micro-focus",
      );
      return;
    }

    const densityStatus = density.getStatus();
    if (
      densityStatus.state === "disposed" ||
      densityStatus.sequence === null ||
      densityStatus.domain === null
    ) {
      return;
    }

    const targetRegion = densityStatus.side === "query" ? event.queryRegion : event.subjectRegion;
    if (targetRegion === null) return;

    const sameSequence =
      targetRegion.sequence.assemblyId === densityStatus.sequence.assemblyId &&
      targetRegion.sequence.sequenceId === densityStatus.sequence.sequenceId;

    if (!sameSequence) {
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "role-mismatch",
            "warning",
            ["focus"],
            "Focused microsynteny feature lies on a different sequence than the linked density chart.",
          ),
        ],
        "density",
        "micro-focus",
      );
      if (density.getBrushWindow() !== null) {
        runWithBrushGuard(() => {
          nextGeneration();
          const res = density.clearBrush({ silent: true });
          if (!res.ok) {
            emitDiagnostics(onDiagnostic, res.diagnostics, "density", "density-brush");
          }
        });
      }
      return;
    }

    const clampedStart = Math.max(targetRegion.start, densityStatus.domain.start);
    const clampedEnd = Math.min(targetRegion.end, densityStatus.domain.end);
    if (clampedStart >= clampedEnd) {
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "out-of-bounds",
            "warning",
            ["focus"],
            "Focused microsynteny window does not overlap the linked density chart domain.",
          ),
        ],
        "density",
        "micro-focus",
      );
      if (density.getBrushWindow() !== null) {
        runWithBrushGuard(() => {
          nextGeneration();
          const res = density.clearBrush({ silent: true });
          if (!res.ok) {
            emitDiagnostics(onDiagnostic, res.diagnostics, "density", "density-brush");
          }
        });
      }
      return;
    }

    const nextWindow: DensityBrushWindow = {
      side: densityStatus.side,
      sequence: densityStatus.sequence,
      start: clampedStart,
      end: clampedEnd,
    };

    if (sameBrushWindow(density.getBrushWindow(), nextWindow)) {
      return;
    }

    runWithBrushGuard(() => {
      nextGeneration();
      const res = density.setBrushWindow(nextWindow, { silent: true });
      if (!res.ok) {
        emitDiagnostics(onDiagnostic, res.diagnostics, "density", "density-brush");
      }
    });
  };

  const cleanupSubscriptions = (): void => {
    while (unsubscribers.length > 0) {
      const unsub = unsubscribers.pop()!;
      try {
        unsub();
      } catch {
        // Ignore unsubscribe errors on already-disposed charts.
      }
    }
  };

  const brushSub = density.on("brushchange", handleBrushChange);
  if (!brushSub.ok) {
    emitDiagnostics(onDiagnostic, brushSub.diagnostics, "density", "subscribe");
    disposed = true;
  } else {
    unsubscribers.push(brushSub.value);
    const focusSub = micro.on("focuschange", handleFocusChange);
    if (!focusSub.ok) {
      emitDiagnostics(onDiagnostic, focusSub.diagnostics, "micro", "subscribe");
      cleanupSubscriptions();
      disposed = true;
    } else {
      unsubscribers.push(focusSub.value);
    }
  }

  if (!disposed && options.syncInitial === true) {
    const initialBrush = density.getBrushWindow();
    const densityStatus = density.getStatus();
    if (
      initialBrush !== null &&
      densityStatus.datasetId !== null &&
      densityStatus.revision !== null
    ) {
      handleBrushChange({
        datasetId: densityStatus.datasetId,
        revision: densityStatus.revision,
        window: initialBrush,
        reason: "api",
      });
    }
  }

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    nextGeneration();
    cleanupSubscriptions();
  };

  return {
    get disposed(): boolean {
      return disposed;
    },
    setDataset(dataset: SyntenyDataset | PreparedDataset): BrowserResult<PreparedDataset> {
      if (disposed) {
        return {
          ok: false,
          diagnostics: Object.freeze([
            makeDiagnostic(
              "disposed-instance",
              "error",
              [],
              "Cannot update dataset on a disposed cross-view link.",
            ),
          ]),
        };
      }
      const res = tracker.setExplicit(dataset);
      if (res.ok) {
        nextGeneration();
      }
      return res;
    },
    dispose,
    pushMicroUpdate,
  };
}

/**
 * Thin opt-in coordinator linking a `DensityChart` and `MicroChart` exclusively
 * through public chart methods and events.
 */
export function linkDensityMicro(options: LinkDensityMicroOptions): CrossViewLink {
  const internal = createDensityMicroLink(options);
  return {
    get disposed(): boolean {
      return internal.disposed;
    },
    setDataset(dataset: SyntenyDataset | PreparedDataset): BrowserResult<PreparedDataset> {
      return internal.setDataset(dataset);
    },
    dispose(): void {
      internal.dispose();
    },
  };
}

function anchorWindow(
  domainStart: number,
  domainEnd: number,
  widthBp: number,
  align: "start" | "center" | "end",
): DensityBrushRange {
  const span = domainEnd - domainStart;
  const clampedWidth = Math.max(1, Math.min(span, widthBp));
  if (align === "end") {
    return { start: domainEnd - clampedWidth, end: domainEnd };
  }
  if (align === "center") {
    const start = domainStart + Math.floor((span - clampedWidth) / 2);
    return { start, end: start + clampedWidth };
  }
  return { start: domainStart, end: domainStart + clampedWidth };
}

function resolveInitialBrushRange(
  strategy: InitialBrushStrategy | undefined,
  ctx: InitialBrushContext,
  onDiagnostic: LinkDiagnosticHandler | undefined,
): DensityBrushRange | null {
  const domainStart = ctx.region.start;
  const domainEnd = ctx.region.end;
  const span = domainEnd - domainStart;
  if (span <= 0) return null;

  if (strategy === undefined || (typeof strategy === "object" && strategy.kind === "full")) {
    return { start: domainStart, end: domainEnd };
  }

  if (typeof strategy === "function") {
    let result: DensityBrushRange | null;
    try {
      result = strategy(ctx);
    } catch (err) {
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "invalid-option",
            "error",
            ["initialBrush"],
            `initialBrush callback threw: ${err instanceof Error ? err.message : String(err)}`,
          ),
        ],
        "link",
        "density-brush",
      );
      return null;
    }
    if (result === null) return null;
    if (
      typeof result !== "object" ||
      typeof result.start !== "number" ||
      typeof result.end !== "number" ||
      !Number.isFinite(result.start) ||
      !Number.isFinite(result.end)
    ) {
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "invalid-interval",
            "error",
            ["initialBrush"],
            "initialBrush callback must return { start, end } with finite numbers or null.",
          ),
        ],
        "link",
        "density-brush",
      );
      return null;
    }
    const clampedStart = Math.max(domainStart, Math.min(domainEnd, Math.round(result.start)));
    const clampedEnd = Math.max(domainStart, Math.min(domainEnd, Math.round(result.end)));
    if (clampedStart >= clampedEnd) {
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "invalid-interval",
            "error",
            ["initialBrush"],
            "initialBrush callback returned an empty or inverted interval.",
          ),
        ],
        "link",
        "density-brush",
      );
      return null;
    }
    return { start: clampedStart, end: clampedEnd };
  }

  if (strategy.kind === "none") {
    return null;
  }

  if (strategy.kind === "fraction") {
    const rawFraction = strategy.fraction ?? 0.25;
    let fraction = rawFraction;
    if (
      typeof rawFraction !== "number" ||
      !Number.isFinite(rawFraction) ||
      rawFraction <= 0 ||
      rawFraction > 1
    ) {
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "invalid-option",
            "warning",
            ["initialBrush", "fraction"],
            "initialBrush.fraction must be in (0, 1]; falling back to 0.25.",
          ),
        ],
        "link",
        "density-brush",
      );
      fraction = 0.25;
    }
    const widthBp = Math.max(1, Math.round(span * fraction));
    return anchorWindow(domainStart, domainEnd, widthBp, strategy.align ?? "start");
  }

  if (strategy.kind === "span") {
    if (
      typeof strategy.spanBp !== "number" ||
      !Number.isFinite(strategy.spanBp) ||
      strategy.spanBp <= 0
    ) {
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "invalid-option",
            "warning",
            ["initialBrush", "spanBp"],
            "initialBrush.spanBp must be a positive finite number; falling back to full domain.",
          ),
        ],
        "link",
        "density-brush",
      );
      return { start: domainStart, end: domainEnd };
    }
    return anchorWindow(
      domainStart,
      domainEnd,
      Math.max(1, Math.round(strategy.spanBp)),
      strategy.align ?? "start",
    );
  }

  return { start: domainStart, end: domainEnd };
}

/**
 * Thin opt-in coordinator linking a macro chart (`ParallelChart` or `CircularChart`),
 * a `DensityChart`, and a `MicroChart` exclusively through public chart methods and events.
 */
export function linkMacroDensityMicro(options: LinkMacroDensityMicroOptions): CrossViewLink {
  const { macro, density, micro, onDiagnostic } = options;
  const selectionMode: MacroSelectionMode = options.selectionMode ?? "block";
  const onMacroDeselect: MacroDeselectBehavior = options.onMacroDeselect ?? "clear-brush";

  let disposed = false;
  let generation = 0;
  let syncingBrushDepth = 0;
  let macroDensityUpdateInFlight = 0;
  let activeMacroPairIds: readonly string[] | null = null;
  let activeMacroQueryRegion: Region | null = null;
  let activeMacroSubjectRegion: Region | null = null;
  let macroUnsub: (() => void) | null = null;

  const clearActiveMacroContext = (): void => {
    activeMacroPairIds = null;
    activeMacroQueryRegion = null;
    activeMacroSubjectRegion = null;
  };

  const tracker = createDatasetTracker(
    options.dataset,
    () => {
      generation += 1;
      clearActiveMacroContext();
    },
    onDiagnostic,
  );

  const sharedCoordinator: SharedLinkCoordinator = {
    nextGeneration: () => ++generation,
    getGeneration: () => generation,
    tracker,
    isSyncingBrush: () => syncingBrushDepth > 0,
    runWithBrushGuard<T>(fn: () => T): T {
      syncingBrushDepth += 1;
      try {
        return fn();
      } finally {
        syncingBrushDepth -= 1;
      }
    },
    isMacroDensityUpdateInFlight: () => macroDensityUpdateInFlight > 0,
    getEffectivePairIds: () => (activeMacroPairIds !== null ? activeMacroPairIds : options.pairIds),
    getEffectiveSubjectRegion: () =>
      options.subjectRegion !== undefined
        ? options.subjectRegion
        : options.constrainSubjectToBlock === true
          ? activeMacroSubjectRegion
          : null,
    getEffectiveQueryRegion: () => activeMacroQueryRegion,
  };

  const densityMicroLink = createDensityMicroLink(
    {
      density,
      micro,
      dataset: options.dataset,
      ...(options.regionMode !== undefined ? { regionMode: options.regionMode } : {}),
      ...(options.scaleMode !== undefined ? { scaleMode: options.scaleMode } : {}),
      ...(options.glyph !== undefined ? { glyph: options.glyph } : {}),
      ...(options.oneBestHit !== undefined ? { oneBestHit: options.oneBestHit } : {}),
      ...(options.pairIds !== undefined ? { pairIds: options.pairIds } : {}),
      ...(options.subjectRegion !== undefined ? { subjectRegion: options.subjectRegion } : {}),
      ...(options.onBrushClear !== undefined ? { onBrushClear: options.onBrushClear } : {}),
      syncInitial: false,
      ...(onDiagnostic !== undefined ? { onDiagnostic } : {}),
    },
    sharedCoordinator,
  );

  if (densityMicroLink.disposed) {
    disposed = true;
  }

  const handleMacroDeselect = async (
    event: SelectionChangeEvent,
    resolved: ResolvedDatasetSuccess | ResolvedDatasetFailure,
    myGen: number,
  ): Promise<void> => {
    clearActiveMacroContext();
    if (onMacroDeselect === "preserve") return;

    const densityStatusBefore = density.getStatus();
    if (densityStatusBefore.state !== "disposed") {
      sharedCoordinator.runWithBrushGuard(() => {
        const res = density.clearBrush({ silent: true });
        if (!res.ok) {
          emitDiagnostics(onDiagnostic, res.diagnostics, "density", "density-brush");
        }
      });
    }

    if (!resolved.ok) return;
    const prepared = resolved.prepared;

    // On dataset-replaced before link.setDataset(), brush is cleared and stale cross-revision
    // updates are avoided cleanly without emitting spurious errors.
    if (event.datasetId !== prepared.datasetId || event.revision !== prepared.revision) {
      if (event.reason !== "dataset-replaced") {
        emitDiagnostics(
          onDiagnostic,
          [
            makeDiagnostic(
              "revision-fingerprint-mismatch",
              "warning",
              ["dataset"],
              `Macro deselection arrived for (${event.datasetId}, ${event.revision}) while link holds (${prepared.datasetId}, ${prepared.revision}).`,
            ),
          ],
          "macro",
          "macro-selection",
        );
      }
      return;
    }

    if (onMacroDeselect === "reset-domain") {
      if (densityStatusBefore.state !== "disposed") {
        const needsDataset =
          densityStatusBefore.datasetId !== prepared.datasetId ||
          densityStatusBefore.revision !== prepared.revision;
        const resetOpts: DensityChartUpdateOptions = {
          region: null,
          pairedRegion: null,
          pairIds: options.pairIds !== undefined ? options.pairIds : null,
        };
        const resetInput: DensityChartUpdateInput = needsDataset
          ? { dataset: prepared, options: resetOpts }
          : { options: resetOpts };

        macroDensityUpdateInFlight += 1;
        let densityRes: BrowserResult<{
          readonly side: GeometrySide;
          readonly sequence: DensityBrushWindow["sequence"] | null;
          readonly domain: DensityBrushRange | null;
          readonly state: string;
        }>;
        try {
          densityRes = await density.update(resetInput);
        } catch (err) {
          if (disposed || myGen !== generation) return;
          emitDiagnostics(
            onDiagnostic,
            [
              makeDiagnostic(
                "render-failed",
                "error",
                ["density"],
                `Linked density.update() rejected on macro deselection: ${err instanceof Error ? err.message : String(err)}`,
              ),
            ],
            "density",
            "density-update",
          );
          return;
        } finally {
          macroDensityUpdateInFlight -= 1;
        }

        if (disposed || myGen !== generation) return;
        if (!densityRes.ok) {
          if (!isSupersededOnly(densityRes.diagnostics)) {
            emitDiagnostics(onDiagnostic, densityRes.diagnostics, "density", "density-update");
          }
          return;
        }

        const nextStatus = densityRes.value;
        if (nextStatus.sequence !== null && nextStatus.domain !== null) {
          densityMicroLink.pushMicroUpdate(
            prepared,
            nextStatus.side,
            {
              sequence: nextStatus.sequence,
              start: nextStatus.domain.start,
              end: nextStatus.domain.end,
            },
            myGen,
            {
              pairIds: options.pairIds !== undefined ? options.pairIds : null,
              subjectRegion: options.subjectRegion !== undefined ? options.subjectRegion : null,
            },
          );
        }
      }
      return;
    }

    // "clear-brush": keep density domain, drop active block pair filter on micro.
    const densityStatus = density.getStatus();
    if (
      densityStatus.state !== "disposed" &&
      densityStatus.sequence !== null &&
      densityStatus.domain !== null &&
      densityStatus.datasetId === prepared.datasetId &&
      densityStatus.revision === prepared.revision
    ) {
      densityMicroLink.pushMicroUpdate(
        prepared,
        densityStatus.side,
        {
          sequence: densityStatus.sequence,
          start: densityStatus.domain.start,
          end: densityStatus.domain.end,
        },
        myGen,
        {
          pairIds: options.pairIds !== undefined ? options.pairIds : null,
          subjectRegion: options.subjectRegion !== undefined ? options.subjectRegion : null,
        },
      );
    }
  };

  const handleMacroSelection = async (
    event: SelectionChangeEvent,
    resolved: ResolvedDatasetSuccess | ResolvedDatasetFailure,
    myGen: number,
  ): Promise<void> => {
    if (!resolved.ok) return;
    const prepared = resolved.prepared;

    if (event.datasetId !== prepared.datasetId || event.revision !== prepared.revision) {
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "revision-fingerprint-mismatch",
            "warning",
            ["dataset"],
            `Macro selectionchange arrived for (${event.datasetId}, ${event.revision}) while link holds (${prepared.datasetId}, ${prepared.revision}).`,
          ),
        ],
        "macro",
        "macro-selection",
      );
      return;
    }

    const blockId = event.blockId!;
    const blockSel = selectBlock(prepared, blockId);
    if (!blockSel.ok) {
      emitDiagnostics(
        onDiagnostic,
        blockSel.diagnostics.map(fromCoreDiagnostic),
        "macro",
        "macro-selection",
      );
      return;
    }

    const block = blockSel.value.block;
    let resolvedPairIds: readonly string[];

    if (selectionMode === "region") {
      const regionSel = selectRegions(prepared, {
        query: block.query,
        subject: block.subject,
        queryMode: options.regionMode ?? "contained",
        subjectMode: options.regionMode ?? "contained",
      });
      if (!regionSel.ok) {
        emitDiagnostics(
          onDiagnostic,
          regionSel.diagnostics.map(fromCoreDiagnostic),
          "macro",
          "macro-selection",
        );
        return;
      }
      resolvedPairIds = regionSel.value.pairs.map((p) => p.id);
    } else {
      resolvedPairIds = blockSel.value.pairs.map((p) => p.id);
    }

    if (options.pairIds !== undefined && options.pairIds !== null) {
      const allowed = new Set(options.pairIds);
      resolvedPairIds = resolvedPairIds.filter((id) => allowed.has(id));
    }

    const densityStatusBefore = density.getStatus();
    if (densityStatusBefore.state === "disposed") return;

    const densitySide: GeometrySide = options.densitySide ?? densityStatusBefore.side ?? "query";
    const densityRegion: Region = densitySide === "query" ? block.query : block.subject;
    const densityPairedRegion: Region = densitySide === "query" ? block.subject : block.query;

    const needsDensityDataset =
      densityStatusBefore.datasetId !== prepared.datasetId ||
      densityStatusBefore.revision !== prepared.revision;

    const densityUpdateOptions: DensityChartUpdateOptions = {
      side: densitySide,
      sequence: densityRegion.sequence,
      region: densityRegion,
      pairedRegion: densityPairedRegion,
      pairIds: resolvedPairIds,
      ...(options.regionMode !== undefined ? { regionMode: options.regionMode } : {}),
    };

    const densityInput: DensityChartUpdateInput = needsDensityDataset
      ? { dataset: prepared, options: densityUpdateOptions }
      : { options: densityUpdateOptions };

    macroDensityUpdateInFlight += 1;
    let densityRes: BrowserResult<unknown>;
    try {
      densityRes = await density.update(densityInput);
    } catch (err) {
      if (disposed || myGen !== generation) return;
      emitDiagnostics(
        onDiagnostic,
        [
          makeDiagnostic(
            "render-failed",
            "error",
            ["density"],
            `Linked density.update() rejected: ${err instanceof Error ? err.message : String(err)}`,
          ),
        ],
        "density",
        "density-update",
      );
      return;
    } finally {
      macroDensityUpdateInFlight -= 1;
    }

    // Fence stale completions after await!
    if (disposed || myGen !== generation) return;

    if (!densityRes.ok) {
      if (!isSupersededOnly(densityRes.diagnostics)) {
        emitDiagnostics(onDiagnostic, densityRes.diagnostics, "density", "density-update");
      }
      return;
    }

    activeMacroPairIds = resolvedPairIds;
    activeMacroQueryRegion = block.query;
    activeMacroSubjectRegion = block.subject;

    const initialBrushRange = resolveInitialBrushRange(
      options.initialBrush,
      {
        datasetId: prepared.datasetId,
        revision: prepared.revision,
        blockId,
        side: densitySide,
        region: densityRegion,
        selectionMode,
        pairIds: resolvedPairIds,
      },
      onDiagnostic,
    );

    if (disposed || myGen !== generation) return;

    sharedCoordinator.runWithBrushGuard(() => {
      if (initialBrushRange === null) {
        const clearRes = density.clearBrush({ silent: true });
        if (!clearRes.ok) {
          emitDiagnostics(onDiagnostic, clearRes.diagnostics, "density", "density-brush");
        }
      } else {
        const brushRes = density.setBrushWindow(
          {
            side: densitySide,
            sequence: densityRegion.sequence,
            start: initialBrushRange.start,
            end: initialBrushRange.end,
          },
          { silent: true },
        );
        if (!brushRes.ok) {
          emitDiagnostics(onDiagnostic, brushRes.diagnostics, "density", "density-brush");
        }
      }
    });

    if (disposed || myGen !== generation) return;

    const microTargetRegion: Region = initialBrushRange
      ? {
          sequence: densityRegion.sequence,
          start: initialBrushRange.start,
          end: initialBrushRange.end,
        }
      : densityRegion;

    const microSubjectOverride =
      options.subjectRegion !== undefined
        ? options.subjectRegion
        : options.constrainSubjectToBlock === true
          ? block.subject
          : null;

    densityMicroLink.pushMicroUpdate(prepared, densitySide, microTargetRegion, myGen, {
      pairIds: resolvedPairIds,
      subjectRegion: microSubjectOverride,
      ...(densitySide === "subject" ? { queryRegion: block.query } : {}),
    });
  };

  const onMacroSelectionChange = (event: SelectionChangeEvent): void => {
    if (disposed) return;
    // Resolve dataset BEFORE capturing myGen so any dynamic getter revision change
    // fences prior-revision work without fencing this new event.
    const resolved = tracker.resolveCurrent();
    const myGen = ++generation;
    if (event.blockId === null) {
      void handleMacroDeselect(event, resolved, myGen);
    } else {
      void handleMacroSelection(event, resolved, myGen);
    }
  };

  if (!disposed) {
    const sub = macro.on("selectionchange", onMacroSelectionChange);
    if (!sub.ok) {
      emitDiagnostics(onDiagnostic, sub.diagnostics, "macro", "subscribe");
      densityMicroLink.dispose();
      disposed = true;
    } else {
      macroUnsub = sub.value;
    }
  }

  if (!disposed && options.syncInitial === true) {
    const sel = macro.getSelection();
    if (sel !== null) {
      onMacroSelectionChange({
        datasetId: sel.datasetId,
        revision: sel.revision,
        blockId: sel.blockId,
        reason: "api",
      });
    }
  }

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    generation += 1;
    clearActiveMacroContext();
    if (macroUnsub) {
      try {
        macroUnsub();
      } catch {
        // Ignore unsubscribe errors on already-disposed macro chart.
      }
      macroUnsub = null;
    }
    densityMicroLink.dispose();
  };

  return {
    get disposed(): boolean {
      return disposed;
    },
    setDataset(dataset: SyntenyDataset | PreparedDataset): BrowserResult<PreparedDataset> {
      if (disposed) {
        return {
          ok: false,
          diagnostics: Object.freeze([
            makeDiagnostic(
              "disposed-instance",
              "error",
              [],
              "Cannot update dataset on a disposed cross-view link.",
            ),
          ]),
        };
      }
      const res = tracker.setExplicit(dataset);
      if (res.ok) {
        generation += 1;
        clearActiveMacroContext();
      }
      return res;
    },
    dispose,
  };
}
