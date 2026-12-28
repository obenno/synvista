import { summarizeDataset, type PreparedDataset, type Region } from "@axonflux/synvista-core";
import {
  createCircularChart,
  createDensityChart,
  createDotplotChart,
  createMicroChart,
  createParallelChart,
  downloadBlob,
  type BrowserResult,
  type ChartPngExportOptions,
  type ChartSvgExportOptions,
  type CircularChart,
  type CircularChartOptions,
  type CircularChartUpdateOptions,
  type DensityChart,
  type DensityChartOptions,
  type DensityChartUpdateOptions,
  type DensityPngExportOptions,
  type DensitySvgExportOptions,
  type DotplotChart,
  type DotplotChartOptions,
  type DotplotChartPngExportOptions,
  type DotplotChartSvgExportOptions,
  type DotplotChartUpdateOptions,
  type MicroChart,
  type MicroChartOptions,
  type MicroChartUpdateOptions,
  type ParallelChart,
  type ParallelChartOptions,
  type ParallelChartUpdateOptions,
} from "@axonflux/synvista-browser";
import { prepareSynvistaPayload } from "./columnar.js";
import { createWidgetAlert } from "./widget-alert.js";
import { widgetFields } from "./widget-fields.js";
import { validateLinkDeclarations, type SynvistaLinkRegistry } from "./linking-registry.js";
import {
  fromCoreOrBrowserDiagnostic,
  makeShinyDiagnostic,
  shinyFail,
  shinyOk,
  type AnySynvistaChart,
  type AnySynvistaChartStatus,
  type ShinyDiagnostic,
  type ShinyResult,
  type ShinyRuntimeLike,
  type SynvistaLinkDeclaration,
  type SynvistaProxyMessage,
  type SynvistaViewType,
  type SynvistaWidgetPayload,
} from "./types.js";

const VALID_VIEWS = new Set<SynvistaViewType>([
  "parallel",
  "circular",
  "density",
  "micro",
  "dotplot",
]);

type ChartAction = Exclude<SynvistaProxyMessage["action"], "update" | "exportPng" | "exportSvg">;
type FailureFamily = ChartAction | "render" | "proxy" | "export";

export interface SynvistaChartFactories {
  readonly createParallelChart: typeof createParallelChart;
  readonly createCircularChart: typeof createCircularChart;
  readonly createDensityChart: typeof createDensityChart;
  readonly createMicroChart: typeof createMicroChart;
  readonly createDotplotChart: typeof createDotplotChart;
  readonly downloadBlob: typeof downloadBlob;
}

export const DEFAULT_CHART_FACTORIES: SynvistaChartFactories = Object.freeze({
  createParallelChart,
  createCircularChart,
  createDensityChart,
  createMicroChart,
  createDotplotChart,
  downloadBlob,
});

export interface SynvistaWidgetControllerOptions {
  readonly id: string;
  readonly width?: number;
  readonly height?: number;
  readonly getShiny?: () => ShinyRuntimeLike | null;
  readonly factories?: Partial<SynvistaChartFactories>;
  readonly linkRegistry?: SynvistaLinkRegistry;
  readonly onDispose?: (id: string) => void;
}

export interface SynvistaWidgetController {
  readonly id: string;
  readonly disposed: boolean;
  renderValue(payload: SynvistaWidgetPayload): Promise<ShinyResult<AnySynvistaChartStatus>>;
  resize(width?: number, height?: number): Promise<ShinyResult<AnySynvistaChartStatus | null>>;
  handleProxy(message: SynvistaProxyMessage): Promise<ShinyResult<unknown>>;
  getChart(): AnySynvistaChart | null;
  getView(): SynvistaViewType | null;
  getDataset(): PreparedDataset | null;
  getStatus(): AnySynvistaChartStatus | null;
  dispose(): void;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function deriveDefaultMicroQueryRegion(prepared: PreparedDataset): Region | null {
  const summary = summarizeDataset(prepared);
  for (const seq of summary.query) {
    if (seq.displayDomain && seq.displayDomain.end > seq.displayDomain.start) {
      return {
        sequence: seq.sequence,
        start: seq.displayDomain.start,
        end: seq.displayDomain.end,
      };
    }
  }
  return null;
}

const utf8Encoder = new TextEncoder();

function utf8ByteLength(text: string): number {
  return utf8Encoder.encode(text).byteLength;
}

function stripUndefinedEntries(
  raw: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!isPlainRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function validateOptionsAndLinks(
  view: SynvistaViewType,
  envelope: {
    options?: unknown;
    links?: unknown;
  },
): ShinyDiagnostic[] {
  const { options: rawOptions, links: rawLinks } = envelope;
  const diags: ShinyDiagnostic[] = [];
  // These fields would otherwise be discarded before the browser sees them.
  for (const key of widgetFields[view]) {
    if (Object.hasOwn(envelope, key)) {
      diags.push(
        makeShinyDiagnostic(
          "invalid-option",
          "error",
          [key],
          `Move ${key} to options.${key} in the widget payload.`,
        ),
      );
    }
  }
  if (rawOptions !== undefined && !isPlainRecord(rawOptions)) {
    diags.push(
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        ["options"],
        "Widget options must be a plain object when provided.",
      ),
    );
  } else if (isPlainRecord(rawOptions)) {
    if (Object.hasOwn(rawOptions, "dataset")) {
      diags.push(
        makeShinyDiagnostic(
          "invalid-option",
          "error",
          ["options", "dataset"],
          "Move dataset to the top level of the widget payload, alongside options.",
        ),
      );
    }
    if (isPlainRecord(rawOptions.options)) {
      for (const key of Object.keys(rawOptions.options)) {
        if (widgetFields[view].has(key))
          diags.push(
            makeShinyDiagnostic(
              "invalid-option",
              "error",
              ["options", "options", key],
              `Remove the extra options wrapper. Use options.${key} in the widget payload.`,
            ),
          );
      }
    }
  }
  if (rawLinks !== undefined) diags.push(...validateLinkDeclarations(rawLinks));
  return diags;
}

function toStatusPayload(
  outputId: string,
  view: SynvistaViewType,
  status: AnySynvistaChartStatus,
  reason: string,
  extra?: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    outputId,
    view,
    state: status.state,
    activeBackend: status.activeBackend,
    requestedBackend: status.requestedBackend,
    datasetId: status.datasetId,
    revision: status.revision,
    generation: status.generation,
    width: status.width,
    height: status.height,
    dpr: status.dpr,
    emptyLabel: status.emptyLabel,
    reason,
    diagnostics: status.diagnostics,
    ...(extra ?? {}),
  };
}

export function createSynvistaWidget(
  container: HTMLElement,
  options: SynvistaWidgetControllerOptions,
): SynvistaWidgetController {
  const factories: SynvistaChartFactories = {
    ...DEFAULT_CHART_FACTORIES,
    ...(options.factories ?? {}),
  };
  const getShiny = options.getShiny ?? (() => null);
  const alert = createWidgetAlert(container);
  let failure: FailureFamily | null = null;
  let exportSequence = 0;
  function clearFailure() {
    failure = null;
    alert.clear();
  }

  let outputId = options.id;
  let pendingOutput: { generation: number; id: string } | null = null;
  let disposed = false;
  let mountGeneration = 0;
  let currentView: SynvistaViewType | null = null;
  let currentChart: AnySynvistaChart | null = null;
  let currentDataset: PreparedDataset | null = null;
  // Charts own their own registries. Keep only fingerprints across view changes.
  const revisions = new Map<string, string>();
  const revisionKey = (ds: PreparedDataset) => JSON.stringify([ds.datasetId, ds.revision]);
  function commitDataset(dataset: PreparedDataset) {
    currentDataset = dataset;
    revisions.set(revisionKey(dataset), dataset.fingerprint);
  }
  let pendingDataset: PreparedDataset | null = null;
  let unsubscribers: Array<() => void> = [];
  let boxHeight: number | undefined = isPositiveFinite(options.height) ? options.height : undefined;
  let explicitOptionWidth = false;
  let microQueryRegionAutoDerived = false;

  const emitShiny = (
    suffix: "select" | "brush" | "viewport" | "focus" | "status",
    value: Record<string, unknown>,
    priority?: "event" | "deferred",
  ): void => {
    if (disposed) return;
    // The browser emits the commit batch before update() resolves. Only route that
    // generation's new revision or update status to the proposed output.
    const id =
      pendingOutput?.generation === mountGeneration &&
      pendingDataset &&
      value.datasetId === pendingDataset.datasetId &&
      value.revision === pendingDataset.revision &&
      (value.reason === "update" ||
        value.datasetId !== currentDataset?.datasetId ||
        value.revision !== currentDataset?.revision)
        ? pendingOutput.id
        : outputId;
    if (!id) return;
    const shiny = getShiny();
    if (!shiny || typeof shiny.setInputValue !== "function") return;
    const payload = id === outputId ? value : { ...value, outputId: id };
    try {
      if (priority !== undefined) {
        shiny.setInputValue(`${id}_${suffix}`, payload, { priority });
      } else {
        shiny.setInputValue(`${id}_${suffix}`, payload);
      }
    } catch {
      // Never let a host Shiny callback throw back into chart listeners.
    }
  };

  const emitErrorStatus = (
    view: SynvistaViewType | null,
    reason: string,
    diagnostics: readonly ShinyDiagnostic[],
    family: FailureFamily = "render",
  ): ShinyResult<never> => {
    failure = family;
    alert.show(diagnostics);
    emitShiny(
      "status",
      {
        outputId,
        view,
        state: "error",
        reason,
        diagnostics,
      },
      "event",
    );
    return shinyFail(diagnostics);
  };

  function rejectProxy(diagnostics: readonly ShinyDiagnostic[]) {
    return emitErrorStatus(currentView, "proxy-failed", diagnostics, "proxy");
  }

  const clearSubscriptions = (): void => {
    while (unsubscribers.length > 0) {
      const unsub = unsubscribers.pop()!;
      try {
        unsub();
      } catch {
        // Ignore unsubscribe failures on disposed charts.
      }
    }
  };

  // Synchronous chart actions return failures to their caller. Shiny's custom
  // message handler cannot use that return value, so also notify the host.
  function finishAction(action: ChartAction, result: BrowserResult<unknown>): ShinyResult<unknown> {
    const diagnostics = result.diagnostics.map(fromCoreOrBrowserDiagnostic);
    if (!result.ok) {
      return emitErrorStatus(currentView, `${action}-failed`, diagnostics, action);
    }
    if ((failure === action || failure === "proxy") && currentView && currentChart) {
      clearFailure();
      emitShiny("status", toStatusPayload(outputId, currentView, currentChart.getStatus(), action));
    }
    return shinyOk(result.value, diagnostics);
  }

  const teardownChart = (): void => {
    clearSubscriptions();
    if (currentChart) {
      try {
        currentChart.dispose();
      } catch {
        // Ignore dispose errors on already-disposed charts.
      }
      currentChart = null;
    }
    currentView = null;
    microQueryRegionAutoDerived = false;
  };

  const subscribeChart = (view: SynvistaViewType, chart: AnySynvistaChart): void => {
    const addSub = (res: BrowserResult<() => void>): void => {
      if (res.ok) unsubscribers.push(res.value);
    };

    if (view === "parallel" || view === "circular") {
      const macro = chart as ParallelChart | CircularChart;
      addSub(
        macro.on("selectionchange", (ev) => {
          emitShiny(
            "select",
            {
              outputId,
              view,
              kind: "block",
              datasetId: ev.datasetId,
              revision: ev.revision,
              blockId: ev.blockId,
              reason: ev.reason,
            },
            "event",
          );
        }),
      );
      addSub(
        macro.on("statuschange", (ev) => {
          emitShiny("status", toStatusPayload(outputId, view, ev.status, ev.reason));
        }),
      );
      addSub(
        macro.on("diagnostic", (diag) => {
          emitShiny(
            "status",
            toStatusPayload(outputId, view, macro.getStatus(), "diagnostic", {
              diagnostics: [diag],
            }),
          );
        }),
      );
      return;
    }

    if (view === "density") {
      const density = chart as DensityChart;
      addSub(
        density.on("brushchange", (ev) => {
          emitShiny(
            "brush",
            {
              outputId,
              view,
              datasetId: ev.datasetId,
              revision: ev.revision,
              window: ev.window,
              reason: ev.reason,
            },
            "event",
          );
        }),
      );
      addSub(
        density.on("statuschange", (ev) => {
          emitShiny("status", toStatusPayload(outputId, view, ev.status, ev.reason));
        }),
      );
      addSub(
        density.on("diagnostic", (diag) => {
          emitShiny(
            "status",
            toStatusPayload(outputId, view, density.getStatus(), "diagnostic", {
              diagnostics: [diag],
            }),
          );
        }),
      );
      return;
    }

    if (view === "micro") {
      const micro = chart as MicroChart;
      addSub(
        micro.on("selectionchange", (ev) => {
          emitShiny(
            "select",
            {
              outputId,
              view,
              kind: ev.selection ? ev.selection.kind : null,
              datasetId: ev.datasetId,
              revision: ev.revision,
              selection: ev.selection,
              reason: ev.reason,
            },
            "event",
          );
        }),
      );
      addSub(
        micro.on("focuschange", (ev) => {
          emitShiny(
            "focus",
            {
              outputId,
              view,
              datasetId: ev.datasetId,
              revision: ev.revision,
              feature: ev.feature,
              side: ev.side,
              queryRegion: ev.queryRegion,
              subjectRegion: ev.subjectRegion,
              reason: ev.reason,
            },
            "event",
          );
        }),
      );
      addSub(
        micro.on("zoomchange", (ev) => {
          emitShiny(
            "viewport",
            {
              outputId,
              view,
              datasetId: ev.datasetId,
              revision: ev.revision,
              scale: ev.scale,
              translateX: ev.translateX,
              minScale: ev.minScale,
              maxScale: ev.maxScale,
              reason: ev.reason,
            },
            "event",
          );
        }),
      );
      addSub(
        micro.on("statuschange", (ev) => {
          emitShiny("status", toStatusPayload(outputId, view, ev.status, ev.reason));
        }),
      );
      addSub(
        micro.on("diagnostic", (diag) => {
          emitShiny(
            "status",
            toStatusPayload(outputId, view, micro.getStatus(), "diagnostic", {
              diagnostics: [diag],
            }),
          );
        }),
      );
      return;
    }

    // dotplot
    const dotplot = chart as DotplotChart;
    addSub(
      dotplot.on("viewportchange", (ev) => {
        emitShiny(
          "viewport",
          {
            outputId,
            view,
            datasetId: ev.datasetId,
            revision: ev.revision,
            xDomain: ev.xDomain,
            yDomain: ev.yDomain,
            isZoomed: ev.isZoomed,
            totalFilteredPairs: ev.totalFilteredPairs,
            visiblePairCount: ev.visiblePairCount,
            reason: ev.reason,
          },
          "event",
        );
      }),
    );
    addSub(
      dotplot.on("statuschange", (ev) => {
        emitShiny("status", toStatusPayload(outputId, view, ev.status, ev.reason));
      }),
    );
    addSub(
      dotplot.on("diagnostic", (diag) => {
        emitShiny(
          "status",
          toStatusPayload(outputId, view, dotplot.getStatus(), "diagnostic", {
            diagnostics: [diag],
          }),
        );
      }),
    );
  };

  const mountNewChart = async (
    view: SynvistaViewType,
    prepared: PreparedDataset,
    rawOptions: Readonly<Record<string, unknown>> | undefined,
  ): Promise<{
    readonly result: BrowserResult<AnySynvistaChart>;
    readonly microAutoDerived: boolean;
  }> => {
    const clean = stripUndefinedEntries(rawOptions);

    const baseOpts: Record<string, unknown> = {
      ...clean,
      dataset: prepared,
      label:
        typeof clean.label === "string" && clean.label.trim().length > 0
          ? clean.label
          : `SynVista ${view} chart`,
    };
    if (baseOpts.height === undefined && boxHeight !== undefined) {
      baseOpts.height = boxHeight;
    }

    switch (view) {
      case "parallel":
        return {
          result: await factories.createParallelChart(
            container,
            baseOpts as unknown as ParallelChartOptions,
          ),
          microAutoDerived: false,
        };
      case "circular":
        return {
          result: await factories.createCircularChart(
            container,
            baseOpts as unknown as CircularChartOptions,
          ),
          microAutoDerived: false,
        };
      case "density":
        return {
          result: await factories.createDensityChart(
            container,
            baseOpts as unknown as DensityChartOptions,
          ),
          microAutoDerived: false,
        };
      case "micro": {
        let microAutoDerived = false;
        if (baseOpts.queryRegion === undefined) {
          const fallback = deriveDefaultMicroQueryRegion(prepared);
          if (fallback !== null) {
            baseOpts.queryRegion = fallback;
            microAutoDerived = true;
          }
        }
        return {
          result: await factories.createMicroChart(
            container,
            baseOpts as unknown as MicroChartOptions,
          ),
          microAutoDerived,
        };
      }
      case "dotplot":
        return {
          result: await factories.createDotplotChart(
            container,
            baseOpts as unknown as DotplotChartOptions,
          ),
          microAutoDerived: false,
        };
    }
  };

  const updateExistingChart = async (
    view: SynvistaViewType,
    chart: AnySynvistaChart,
    prepared: PreparedDataset | undefined,
    rawOptions: Readonly<Record<string, unknown>> | undefined,
  ): Promise<{
    readonly result: BrowserResult<AnySynvistaChartStatus>;
    readonly nextMicroAutoDerived?: boolean;
  }> => {
    const clean = rawOptions !== undefined ? stripUndefinedEntries(rawOptions) : undefined;
    if (clean) {
      // Strip creation-only options when reusing an existing chart via renderValue/update.
      delete clean.backend;
      if (view === "density") {
        delete clean.initialBrush;
      }
    }
    const effectiveOptions: Record<string, unknown> = clean ? { ...clean } : {};
    let nextMicroAutoDerived: boolean | undefined;
    if (view === "micro") {
      if (clean?.queryRegion !== undefined) {
        nextMicroAutoDerived = false;
      } else if (prepared !== undefined && microQueryRegionAutoDerived) {
        const fallback = deriveDefaultMicroQueryRegion(prepared);
        if (fallback !== null) {
          effectiveOptions.queryRegion = fallback;
        }
        nextMicroAutoDerived = true;
      }
    }
    const input: { dataset?: PreparedDataset; options?: Record<string, unknown> } = {};
    if (prepared !== undefined) input.dataset = prepared;
    if (Object.keys(effectiveOptions).length > 0) input.options = effectiveOptions;

    if (prepared !== undefined) {
      pendingDataset = prepared;
    }
    try {
      let result: BrowserResult<AnySynvistaChartStatus>;
      switch (view) {
        case "parallel":
          result = await (chart as ParallelChart).update(
            input as { dataset?: PreparedDataset; options?: ParallelChartUpdateOptions },
          );
          break;
        case "circular":
          result = await (chart as CircularChart).update(
            input as { dataset?: PreparedDataset; options?: CircularChartUpdateOptions },
          );
          break;
        case "density":
          result = await (chart as DensityChart).update(
            input as { dataset?: PreparedDataset; options?: DensityChartUpdateOptions },
          );
          break;
        case "micro":
          result = await (chart as MicroChart).update(
            input as { dataset?: PreparedDataset; options?: MicroChartUpdateOptions },
          );
          break;
        case "dotplot":
          result = await (chart as DotplotChart).update(
            input as { dataset?: PreparedDataset; options?: DotplotChartUpdateOptions },
          );
          break;
      }
      return nextMicroAutoDerived !== undefined ? { result, nextMicroAutoDerived } : { result };
    } finally {
      if (prepared !== undefined && pendingDataset === prepared) {
        pendingDataset = null;
      }
    }
  };

  const applyRender = async (
    view: SynvistaViewType,
    prepared: PreparedDataset | undefined,
    rawOptions: Readonly<Record<string, unknown>> | undefined,
    links: readonly SynvistaLinkDeclaration[] | undefined,
    preserveOwnedLinks: boolean = false,
    nextOutputId: string = outputId,
  ): Promise<ShinyResult<AnySynvistaChartStatus>> => {
    if (prepared) {
      const previous = revisions.get(revisionKey(prepared));
      if (previous !== undefined && previous !== prepared.fingerprint) {
        const diagnostics = [
          makeShinyDiagnostic(
            "revision-fingerprint-mismatch",
            "error",
            ["dataset", "revision"],
            `Dataset "${prepared.datasetId}" already uses revision "${prepared.revision}" for different data. Supply a new revision for changed data.`,
          ),
        ];
        emitErrorStatus(currentView, "update-failed", diagnostics);
        return shinyFail(diagnostics);
      }
    }
    const myGen = ++mountGeneration;
    const width = rawOptions?.width;

    // Atomic same-view update when already mounted
    if (currentChart !== null && currentView === view) {
      if (nextOutputId !== outputId) pendingOutput = { generation: myGen, id: nextOutputId };
      const { result: updated, nextMicroAutoDerived } = await updateExistingChart(
        view,
        currentChart,
        prepared,
        rawOptions,
      );
      if (pendingOutput?.generation === myGen) pendingOutput = null;
      if (disposed || myGen !== mountGeneration) {
        return shinyFail([
          makeShinyDiagnostic(
            disposed ? "disposed-instance" : "superseded-update",
            "warning",
            [],
            disposed
              ? "Widget was disposed before update completed."
              : "Update superseded by a newer renderValue call.",
          ),
        ]);
      }
      if (!updated.ok) {
        const diags = updated.diagnostics.map(fromCoreOrBrowserDiagnostic);
        emitErrorStatus(view, "update-failed", diags);
        return shinyFail(diags);
      }
      outputId = nextOutputId;
      if (width !== undefined) explicitOptionWidth = isPositiveFinite(width);
      if (nextMicroAutoDerived !== undefined) {
        microQueryRegionAutoDerived = nextMicroAutoDerived;
      }
      if (prepared) {
        commitDataset(prepared);
        options.linkRegistry?.notifyWidgetDatasetUpdated(options.id, prepared);
      }
      if (options.linkRegistry && (!preserveOwnedLinks || links !== undefined)) {
        const linkRes = options.linkRegistry.replaceOwnedLinks(options.id, links ?? []);
        if (!linkRes.ok) {
          emitErrorStatus(view, "link-failed", linkRes.diagnostics);
          return linkRes;
        }
      }
      clearFailure();
      return shinyOk(updated.value, updated.diagnostics.map(fromCoreOrBrowserDiagnostic));
    }

    // Each viewport owns its root. Keep the committed chart live until its replacement is ready.
    const targetDataset = prepared ?? currentDataset;
    if (!targetDataset) {
      const diagnostics = [
        makeShinyDiagnostic(
          "invalid-payload",
          "error",
          ["dataset"],
          `Widget "${options.id}" has no mounted dataset; supply "dataset" for initial or cross-view update.`,
        ),
      ];
      emitErrorStatus(view, "invalid-payload", diagnostics);
      return shinyFail(diagnostics);
    }
    const { result: mounted, microAutoDerived } = await mountNewChart(
      view,
      targetDataset,
      rawOptions,
    );
    if (disposed || myGen !== mountGeneration) {
      if (mounted.ok) {
        try {
          mounted.value.dispose();
        } catch {
          // Ensure zero leaked chart resources on superseded/disposed mount.
        }
      }
      return shinyFail([
        makeShinyDiagnostic(
          disposed ? "disposed-instance" : "superseded-update",
          "warning",
          [],
          disposed
            ? "Widget was disposed before async chart mount completed."
            : "Chart mount superseded by a newer renderValue call.",
        ),
      ]);
    }

    if (!mounted.ok) {
      const diags = mounted.diagnostics.map(fromCoreOrBrowserDiagnostic);
      emitErrorStatus(view, "mount-failed", diags);
      return shinyFail(diags);
    }

    if (currentChart !== null) {
      options.linkRegistry?.unregisterWidget(options.id, { preserveOwnedLinks });
      teardownChart();
    }
    outputId = nextOutputId;
    explicitOptionWidth = isPositiveFinite(width);
    currentChart = mounted.value;
    currentView = view;
    commitDataset(targetDataset);
    microQueryRegionAutoDerived = view === "micro" ? microAutoDerived : false;
    subscribeChart(view, mounted.value);

    options.linkRegistry?.registerWidget({
      id: options.id,
      view,
      chart: mounted.value,
      dataset: targetDataset,
      getDataset: () => {
        if (pendingDataset && currentChart) {
          const st = currentChart.getStatus();
          if (
            st.datasetId === pendingDataset.datasetId &&
            st.revision === pendingDataset.revision
          ) {
            return pendingDataset;
          }
        }
        return currentDataset ?? targetDataset;
      },
    });
    if (links !== undefined && options.linkRegistry) {
      const linkRes = options.linkRegistry.replaceOwnedLinks(options.id, links);
      if (!linkRes.ok) {
        emitErrorStatus(view, "link-failed", linkRes.diagnostics);
        return linkRes;
      }
    }

    const status = mounted.value.getStatus();
    clearFailure();
    emitShiny("status", toStatusPayload(outputId, view, status, "mount"));
    return shinyOk(status, mounted.diagnostics.map(fromCoreOrBrowserDiagnostic));
  };

  return {
    get id(): string {
      return options.id;
    },

    get disposed(): boolean {
      return disposed;
    },

    async renderValue(
      payload: SynvistaWidgetPayload,
    ): Promise<ShinyResult<AnySynvistaChartStatus>> {
      if (disposed) {
        return shinyFail([
          makeShinyDiagnostic(
            "disposed-instance",
            "error",
            [],
            `Widget "${options.id}" has been disposed.`,
          ),
        ]);
      }

      if (!isPlainRecord(payload)) {
        const diags = [
          makeShinyDiagnostic(
            "invalid-payload",
            "error",
            [],
            "renderValue payload must be an object with view and dataset.",
          ),
        ];
        emitErrorStatus(currentView, "invalid-payload", diags);
        return shinyFail(diags);
      }

      if (typeof payload.view !== "string" || !VALID_VIEWS.has(payload.view as SynvistaViewType)) {
        const diags = [
          makeShinyDiagnostic(
            "unsupported-view",
            "error",
            ["view"],
            `Unsupported view "${String(payload.view)}"; expected one of parallel, circular, density, micro, dotplot.`,
          ),
        ];
        emitErrorStatus(currentView, "unsupported-view", diags);
        return shinyFail(diags);
      }

      const payloadFieldErrors = validateOptionsAndLinks(payload.view, payload);
      if (payloadFieldErrors.length > 0) {
        emitErrorStatus(currentView, "invalid-payload", payloadFieldErrors);
        return shinyFail(payloadFieldErrors);
      }

      const prep = prepareSynvistaPayload(payload.dataset);
      if (!prep.ok) {
        emitErrorStatus(payload.view as SynvistaViewType, "invalid-dataset", prep.diagnostics);
        return prep;
      }

      return applyRender(
        payload.view as SynvistaViewType,
        prep.value,
        payload.options,
        payload.links,
        false,
        typeof payload.outputId === "string" && payload.outputId.trim()
          ? payload.outputId.trim()
          : outputId,
      );
    },

    async resize(
      width?: number,
      height?: number,
    ): Promise<ShinyResult<AnySynvistaChartStatus | null>> {
      if (disposed) {
        return shinyFail([
          makeShinyDiagnostic(
            "disposed-instance",
            "error",
            [],
            `Widget "${options.id}" has been disposed.`,
          ),
        ]);
      }
      if (isPositiveFinite(height)) boxHeight = height;

      if (!currentChart || !currentView) {
        return shinyOk(null);
      }

      const currentStatus = currentChart.getStatus();
      const updateOpts: Record<string, unknown> = {};
      if (isPositiveFinite(height) && height !== currentStatus.height) {
        updateOpts.height = height;
      }
      if (explicitOptionWidth && isPositiveFinite(width) && width !== currentStatus.width) {
        updateOpts.width = width;
      }

      if (Object.keys(updateOpts).length > 0) {
        const chartRef = currentChart;
        const { result: updated } = await updateExistingChart(
          currentView,
          chartRef,
          undefined,
          updateOpts,
        );
        if (disposed || currentChart !== chartRef) {
          return shinyFail([
            makeShinyDiagnostic(
              disposed ? "disposed-instance" : "superseded-update",
              "warning",
              [],
              disposed
                ? "Widget was disposed before resize update completed."
                : "Resize update superseded by a newer renderValue call.",
            ),
          ]);
        }
        if (!updated.ok) {
          return shinyFail(updated.diagnostics.map(fromCoreOrBrowserDiagnostic));
        }
        return shinyOk(updated.value, updated.diagnostics.map(fromCoreOrBrowserDiagnostic));
      }

      const resized = currentChart.resize();
      if (!resized.ok) {
        return shinyFail(resized.diagnostics.map(fromCoreOrBrowserDiagnostic));
      }
      return shinyOk(resized.value, resized.diagnostics.map(fromCoreOrBrowserDiagnostic));
    },

    async handleProxy(message: SynvistaProxyMessage): Promise<ShinyResult<unknown>> {
      if (disposed) {
        return shinyFail([
          makeShinyDiagnostic(
            "disposed-instance",
            "error",
            [],
            `Widget "${options.id}" has been disposed.`,
          ),
        ]);
      }

      if (message.action === "update") {
        const nextView = message.view ?? currentView;
        if (!nextView || !VALID_VIEWS.has(nextView)) {
          return rejectProxy([
            makeShinyDiagnostic(
              "unsupported-view",
              "error",
              ["view"],
              `Choose a valid view for widget "${options.id}": ${[...VALID_VIEWS].join(", ")}.`,
            ),
          ]);
        }

        const proxyFieldErrors = validateOptionsAndLinks(nextView, message);
        if (proxyFieldErrors.length > 0) {
          const nestedOption = proxyFieldErrors.some(
            (d) => d.code === "invalid-option" && d.path[0] === "options",
          );
          return emitErrorStatus(
            nextView,
            nestedOption ? "update-failed" : "invalid-payload",
            proxyFieldErrors,
          );
        }

        let prepared: PreparedDataset | undefined;
        if (message.dataset !== undefined) {
          const prep = prepareSynvistaPayload(message.dataset);
          if (!prep.ok) {
            emitErrorStatus(nextView, "invalid-dataset", prep.diagnostics);
            return prep;
          }
          prepared = prep.value;
        }

        return applyRender(
          nextView,
          prepared,
          message.options,
          message.links,
          message.links === undefined,
        );
      }

      if (!currentChart || !currentView) {
        return rejectProxy([
          makeShinyDiagnostic(
            "invalid-proxy-message",
            "error",
            ["action"],
            `Widget "${options.id}" is not mounted yet. Supply view and dataset before "${message.action}".`,
          ),
        ]);
      }

      switch (message.action) {
        case "selectBlock": {
          if (currentView !== "parallel" && currentView !== "circular") {
            return rejectProxy([
              makeShinyDiagnostic(
                "unsupported-action",
                "error",
                ["action"],
                `Action "selectBlock" requires a "parallel" or "circular" view, got "${currentView}".`,
              ),
            ]);
          }
          const macro = currentChart as ParallelChart | CircularChart;
          const res =
            message.blockId === null ? macro.clearSelection() : macro.selectBlock(message.blockId);
          return finishAction(message.action, res);
        }

        case "setBrushWindow": {
          if (currentView !== "density") {
            return rejectProxy([
              makeShinyDiagnostic(
                "unsupported-action",
                "error",
                ["action"],
                `Action "setBrushWindow" requires a "density" view, got "${currentView}".`,
              ),
            ]);
          }
          const density = currentChart as DensityChart;
          const res = density.setBrushWindow(
            message.window,
            message.silent !== undefined ? { silent: message.silent } : undefined,
          );
          return finishAction(message.action, res);
        }

        case "clearBrush": {
          if (currentView !== "density") {
            return rejectProxy([
              makeShinyDiagnostic(
                "unsupported-action",
                "error",
                ["action"],
                `Action "clearBrush" requires a "density" view, got "${currentView}".`,
              ),
            ]);
          }
          const density = currentChart as DensityChart;
          const res = density.clearBrush(
            message.silent !== undefined ? { silent: message.silent } : undefined,
          );
          return finishAction(message.action, res);
        }

        case "centerOnFeature": {
          if (currentView !== "micro") {
            return rejectProxy([
              makeShinyDiagnostic(
                "unsupported-action",
                "error",
                ["action"],
                `Action "centerOnFeature" requires a "micro" view, got "${currentView}".`,
              ),
            ]);
          }
          const micro = currentChart as MicroChart;
          const res = micro.centerOnFeature(message.feature, message.options);
          return finishAction(message.action, res);
        }

        case "setViewport": {
          if (currentView !== "dotplot") {
            return rejectProxy([
              makeShinyDiagnostic(
                "unsupported-action",
                "error",
                ["action"],
                `Action "setViewport" requires a "dotplot" view, got "${currentView}".`,
              ),
            ]);
          }
          const dotplot = currentChart as DotplotChart;
          const res = dotplot.setViewport(message.viewport);
          return finishAction(message.action, res);
        }

        case "resetZoom": {
          if (currentView === "micro") {
            const res = (currentChart as MicroChart).resetZoom();
            return finishAction(message.action, res);
          }
          if (currentView === "dotplot") {
            const res = (currentChart as DotplotChart).resetZoom();
            return finishAction(message.action, res);
          }
          return rejectProxy([
            makeShinyDiagnostic(
              "unsupported-action",
              "error",
              ["action"],
              `Action "resetZoom" requires a "micro" or "dotplot" view, got "${currentView}".`,
            ),
          ]);
        }

        case "exportSvg": {
          ++exportSequence;
          const svgRes =
            currentView === "dotplot"
              ? (currentChart as DotplotChart).exportSvg(
                  message.options as DotplotChartSvgExportOptions | undefined,
                )
              : currentView === "density"
                ? (currentChart as DensityChart).exportSvg(
                    message.options as DensitySvgExportOptions | undefined,
                  )
                : (currentChart as ParallelChart | CircularChart | MicroChart).exportSvg(
                    message.options as ChartSvgExportOptions | undefined,
                  );

          if (!svgRes.ok) {
            const diags = svgRes.diagnostics.map(fromCoreOrBrowserDiagnostic);
            return emitErrorStatus(currentView, "export-failed", diags, "export");
          }

          const filename = message.filename ?? `${outputId}-${currentView}.svg`;
          let downloaded = false;
          if (message.download !== false) {
            const dl = factories.downloadBlob(svgRes.value.svg, filename, "image/svg+xml");
            if (!dl.ok) {
              const diags = dl.diagnostics.map(fromCoreOrBrowserDiagnostic);
              return emitErrorStatus(currentView, "export-failed", diags, "export");
            }
            downloaded = true;
          }
          if (failure === "export") clearFailure();
          emitShiny(
            "status",
            toStatusPayload(outputId, currentView, currentChart.getStatus(), "export-svg", {
              exportResult: {
                kind: "svg",
                filename,
                downloaded,
                width: svgRes.value.width,
                height: svgRes.value.height,
                bytes: utf8ByteLength(svgRes.value.svg),
              },
            }),
            "event",
          );
          return shinyOk(svgRes.value, svgRes.diagnostics.map(fromCoreOrBrowserDiagnostic));
        }

        case "exportPng": {
          const request = ++exportSequence;
          const chartRef = currentChart;
          const viewRef = currentView;
          const pngRes =
            viewRef === "dotplot"
              ? await (chartRef as DotplotChart).exportPng(
                  message.options as DotplotChartPngExportOptions | undefined,
                )
              : viewRef === "density"
                ? await (chartRef as DensityChart).exportPng(
                    message.options as DensityPngExportOptions | undefined,
                  )
                : await (chartRef as ParallelChart | CircularChart | MicroChart).exportPng(
                    message.options as ChartPngExportOptions | undefined,
                  );

          if (disposed || currentChart !== chartRef || currentView !== viewRef) {
            return shinyFail([
              makeShinyDiagnostic(
                disposed ? "disposed-instance" : "superseded-update",
                "warning",
                [],
                disposed
                  ? "Widget was disposed before PNG export completed."
                  : "PNG export superseded by a view switch or remount.",
              ),
            ]);
          }

          if (!pngRes.ok) {
            const diags = pngRes.diagnostics.map(fromCoreOrBrowserDiagnostic);
            if (request !== exportSequence) return shinyFail(diags);
            return emitErrorStatus(viewRef, "export-failed", diags, "export");
          }

          const filename = message.filename ?? `${outputId}-${viewRef}.png`;
          let downloaded = false;
          if (message.download !== false) {
            const dl = factories.downloadBlob(pngRes.value.blob, filename, "image/png");
            if (!dl.ok) {
              const diags = dl.diagnostics.map(fromCoreOrBrowserDiagnostic);
              if (request !== exportSequence) return shinyFail(diags);
              return emitErrorStatus(viewRef, "export-failed", diags, "export");
            }
            downloaded = true;
          }
          // Deliver each requested file, but only the latest export owns the feedback.
          const result = shinyOk(pngRes.value, pngRes.diagnostics.map(fromCoreOrBrowserDiagnostic));
          if (request !== exportSequence) return result;
          if (failure === "export") clearFailure();
          emitShiny(
            "status",
            toStatusPayload(outputId, viewRef, chartRef.getStatus(), "export-png", {
              exportResult: {
                kind: "png",
                filename,
                downloaded,
                width: pngRes.value.width,
                height: pngRes.value.height,
                scale: pngRes.value.scale,
                bytes: pngRes.value.blob.size,
              },
            }),
            "event",
          );
          return result;
        }

        default: {
          return rejectProxy([
            makeShinyDiagnostic(
              "unsupported-action",
              "error",
              ["action"],
              `Unsupported proxy action "${String((message as { action?: unknown }).action)}". Use update or a supported action for ${currentView}.`,
            ),
          ]);
        }
      }
    },

    getChart(): AnySynvistaChart | null {
      return currentChart;
    },

    getView(): SynvistaViewType | null {
      return currentView;
    },

    getDataset(): PreparedDataset | null {
      return currentDataset;
    },

    getStatus(): AnySynvistaChartStatus | null {
      return currentChart ? currentChart.getStatus() : null;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      alert.clear();
      mountGeneration += 1;
      options.linkRegistry?.unregisterWidget(options.id);
      teardownChart();
      currentDataset = null;
      revisions.clear();
      options.onDispose?.(options.id);
    },
  };
}
