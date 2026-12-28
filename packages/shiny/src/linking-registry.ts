import type { PreparedDataset } from "@axonflux/synvista-core";
import {
  linkDensityMicro,
  linkMacroDensityMicro,
  type CrossViewLink,
  type InitialBrushStrategy,
  type LinkDensityMicroOptions,
  type LinkDiagnosticContext,
  type LinkMacroDensityMicroOptions,
  type LinkableDensityChart,
  type LinkableMacroChart,
  type LinkableMicroChart,
} from "@axonflux/synvista-browser";
import {
  fromCoreOrBrowserDiagnostic,
  makeShinyDiagnostic,
  shinyFail,
  shinyOk,
  type AnySynvistaChart,
  type DeclarativeDensityMicroOptions,
  type DeclarativeMacroDensityMicroOptions,
  type SerializedInitialBrushStrategy,
  type ShinyDiagnostic,
  type ShinyResult,
  type SynvistaLinkDeclaration,
  type SynvistaViewType,
} from "./types.js";

export interface RegisteredWidgetEntry {
  readonly id: string;
  readonly view: SynvistaViewType;
  readonly chart: AnySynvistaChart;
  readonly dataset: PreparedDataset;
  readonly getDataset?: () => PreparedDataset;
}

export type LinkRegistryStatus = "pending" | "active" | "error";

export interface LinkRegistryEntryInfo {
  readonly id: string;
  readonly kind: SynvistaLinkDeclaration["kind"];
  readonly status: LinkRegistryStatus;
  readonly ownerWidgetId: string | null;
}

export interface LinkRegistryOptions {
  readonly onDiagnostic?: (diagnostic: ShinyDiagnostic, linkId: string) => void;
}

export interface SynvistaLinkRegistry {
  registerWidget(entry: RegisteredWidgetEntry): void;
  notifyWidgetDatasetUpdated(widgetId: string, dataset: PreparedDataset): void;
  unregisterWidget(widgetId: string, options?: { readonly preserveOwnedLinks?: boolean }): void;
  registerLink(spec: SynvistaLinkDeclaration, ownerWidgetId?: string | null): ShinyResult<string>;
  replaceOwnedLinks(
    ownerWidgetId: string,
    specs: readonly SynvistaLinkDeclaration[],
  ): ShinyResult<readonly string[]>;
  unregisterLink(linkId: string): boolean;
  getLinkStatus(linkId: string): LinkRegistryStatus | null;
  listLinks(): readonly LinkRegistryEntryInfo[];
  dispose(): void;
}

function normalizeInitialBrush(
  raw: SerializedInitialBrushStrategy | undefined,
): InitialBrushStrategy | undefined {
  if (raw === undefined) return undefined;
  if (raw === "full") return { kind: "full" };
  if (raw === "none") return { kind: "none" };
  return raw;
}

function defaultLinkId(spec: SynvistaLinkDeclaration): string {
  if (spec.id && spec.id.trim().length > 0) return spec.id.trim();
  if (spec.kind === "density-micro") {
    return `density-micro:${spec.densityId}->${spec.microId}`;
  }
  return `macro-density-micro:${spec.macroId}->${spec.densityId}->${spec.microId}`;
}

function validateLinkSpec(spec: unknown): ShinyResult<SynvistaLinkDeclaration> {
  if (spec === null || typeof spec !== "object" || Array.isArray(spec)) {
    return shinyFail([
      makeShinyDiagnostic("link-error", "error", ["link"], "Link declaration must be an object."),
    ]);
  }
  const rec = spec as Record<string, unknown>;
  if (rec.id !== undefined && typeof rec.id !== "string") {
    return shinyFail([
      makeShinyDiagnostic("link-error", "error", ["id"], "Link id must be a string when provided."),
    ]);
  }
  if (
    rec.options !== undefined &&
    (rec.options === null || typeof rec.options !== "object" || Array.isArray(rec.options))
  ) {
    return shinyFail([
      makeShinyDiagnostic(
        "link-error",
        "error",
        ["options"],
        "Link options must be an object when provided.",
      ),
    ]);
  }
  if (rec.kind === "density-micro") {
    if (typeof rec.densityId !== "string" || rec.densityId.length === 0) {
      return shinyFail([
        makeShinyDiagnostic(
          "link-error",
          "error",
          ["densityId"],
          'density-micro link requires a non-empty "densityId".',
        ),
      ]);
    }
    if (typeof rec.microId !== "string" || rec.microId.length === 0) {
      return shinyFail([
        makeShinyDiagnostic(
          "link-error",
          "error",
          ["microId"],
          'density-micro link requires a non-empty "microId".',
        ),
      ]);
    }
    return shinyOk(spec as SynvistaLinkDeclaration);
  }
  if (rec.kind === "macro-density-micro") {
    if (typeof rec.macroId !== "string" || rec.macroId.length === 0) {
      return shinyFail([
        makeShinyDiagnostic(
          "link-error",
          "error",
          ["macroId"],
          'macro-density-micro link requires a non-empty "macroId".',
        ),
      ]);
    }
    if (typeof rec.densityId !== "string" || rec.densityId.length === 0) {
      return shinyFail([
        makeShinyDiagnostic(
          "link-error",
          "error",
          ["densityId"],
          'macro-density-micro link requires a non-empty "densityId".',
        ),
      ]);
    }
    if (typeof rec.microId !== "string" || rec.microId.length === 0) {
      return shinyFail([
        makeShinyDiagnostic(
          "link-error",
          "error",
          ["microId"],
          'macro-density-micro link requires a non-empty "microId".',
        ),
      ]);
    }
    return shinyOk(spec as SynvistaLinkDeclaration);
  }
  return shinyFail([
    makeShinyDiagnostic(
      "link-error",
      "error",
      ["kind"],
      `Unsupported link kind "${String(rec.kind)}"; expected "density-micro" or "macro-density-micro".`,
    ),
  ]);
}

export function validateLinkDeclarations(specs: unknown): ShinyDiagnostic[] {
  if (!Array.isArray(specs)) {
    return [
      makeShinyDiagnostic(
        "invalid-payload",
        "error",
        ["links"],
        "Widget links must be an array when provided.",
      ),
    ];
  }
  const errors: ShinyDiagnostic[] = [];
  for (const [index, spec] of specs.entries()) {
    const checked = validateLinkSpec(spec);
    if (!checked.ok) {
      for (const diag of checked.diagnostics) {
        errors.push(
          makeShinyDiagnostic(
            diag.code,
            diag.severity,
            ["links", index, ...diag.path],
            diag.message,
          ),
        );
      }
    }
  }
  return errors;
}

function buildDensityMicroOpts(
  opts: DeclarativeDensityMicroOptions | undefined,
): Omit<LinkDensityMicroOptions, "density" | "micro" | "dataset" | "onDiagnostic"> {
  if (!opts) return {};
  return {
    ...(opts.regionMode !== undefined ? { regionMode: opts.regionMode } : {}),
    ...(opts.scaleMode !== undefined ? { scaleMode: opts.scaleMode } : {}),
    ...(opts.glyph !== undefined ? { glyph: opts.glyph } : {}),
    ...(opts.oneBestHit !== undefined ? { oneBestHit: opts.oneBestHit } : {}),
    ...(opts.pairIds !== undefined ? { pairIds: opts.pairIds } : {}),
    ...(opts.subjectRegion !== undefined ? { subjectRegion: opts.subjectRegion } : {}),
    ...(opts.onBrushClear !== undefined ? { onBrushClear: opts.onBrushClear } : {}),
    ...(opts.syncInitial !== undefined ? { syncInitial: opts.syncInitial } : {}),
  };
}

function buildMacroDensityMicroOpts(
  opts: DeclarativeMacroDensityMicroOptions | undefined,
): Omit<LinkMacroDensityMicroOptions, "macro" | "density" | "micro" | "dataset" | "onDiagnostic"> {
  if (!opts) return {};
  const initialBrush = normalizeInitialBrush(opts.initialBrush);
  return {
    ...buildDensityMicroOpts(opts),
    ...(opts.selectionMode !== undefined ? { selectionMode: opts.selectionMode } : {}),
    ...(opts.densitySide !== undefined ? { densitySide: opts.densitySide } : {}),
    ...(initialBrush !== undefined ? { initialBrush } : {}),
    ...(opts.constrainSubjectToBlock !== undefined
      ? { constrainSubjectToBlock: opts.constrainSubjectToBlock }
      : {}),
    ...(opts.onMacroDeselect !== undefined ? { onMacroDeselect: opts.onMacroDeselect } : {}),
  };
}

interface ManagedLinkRecord {
  readonly id: string;
  readonly spec: SynvistaLinkDeclaration;
  readonly ownerWidgetId: string | null;
  status: LinkRegistryStatus;
  activeLink: CrossViewLink | null;
  boundCharts: readonly AnySynvistaChart[];
}

export function createLinkRegistry(options: LinkRegistryOptions = {}): SynvistaLinkRegistry {
  const widgets = new Map<string, RegisteredWidgetEntry>();
  const links = new Map<string, ManagedLinkRecord>();
  let disposed = false;

  const emitDiag = (diag: ShinyDiagnostic, linkId: string): void => {
    if (!options.onDiagnostic) return;
    try {
      options.onDiagnostic(diag, linkId);
    } catch {
      // Never let a diagnostic observer disrupt link lifecycle.
    }
  };

  const participantIds = (spec: SynvistaLinkDeclaration): readonly string[] =>
    spec.kind === "density-micro"
      ? [spec.densityId, spec.microId]
      : [spec.macroId, spec.densityId, spec.microId];

  const teardownActive = (rec: ManagedLinkRecord): void => {
    if (rec.activeLink) {
      try {
        rec.activeLink.dispose();
      } catch {
        // Ignore teardown errors on already-disposed links.
      }
      rec.activeLink = null;
      rec.boundCharts = [];
    }
  };

  const reconcileLink = (rec: ManagedLinkRecord): void => {
    if (disposed) return;

    if (rec.spec.kind === "density-micro") {
      const densityEntry = widgets.get(rec.spec.densityId);
      const microEntry = widgets.get(rec.spec.microId);

      if (!densityEntry || !microEntry) {
        teardownActive(rec);
        rec.status = "pending";
        return;
      }

      if (densityEntry.view !== "density") {
        teardownActive(rec);
        rec.status = "error";
        emitDiag(
          makeShinyDiagnostic(
            "link-error",
            "error",
            ["links", rec.id, "densityId"],
            `Widget "${rec.spec.densityId}" has view "${densityEntry.view}", expected "density".`,
          ),
          rec.id,
        );
        return;
      }
      if (microEntry.view !== "micro") {
        teardownActive(rec);
        rec.status = "error";
        emitDiag(
          makeShinyDiagnostic(
            "link-error",
            "error",
            ["links", rec.id, "microId"],
            `Widget "${rec.spec.microId}" has view "${microEntry.view}", expected "micro".`,
          ),
          rec.id,
        );
        return;
      }

      const sameCharts =
        rec.activeLink !== null &&
        !rec.activeLink.disposed &&
        rec.boundCharts.length === 2 &&
        rec.boundCharts[0] === densityEntry.chart &&
        rec.boundCharts[1] === microEntry.chart;

      if (sameCharts) {
        rec.status = "active";
        return;
      }

      teardownActive(rec);
      const densityId = rec.spec.densityId;
      const microId = rec.spec.microId;
      const resolveDataset = (): PreparedDataset => {
        const d = widgets.get(densityId);
        if (d) return d.getDataset ? d.getDataset() : d.dataset;
        const m = widgets.get(microId);
        if (m) return m.getDataset ? m.getDataset() : m.dataset;
        return densityEntry.dataset;
      };
      const link = linkDensityMicro({
        density: densityEntry.chart as LinkableDensityChart,
        micro: microEntry.chart as LinkableMicroChart,
        dataset: resolveDataset,
        ...buildDensityMicroOpts(rec.spec.options),
        onDiagnostic: (diag, _ctx: LinkDiagnosticContext) => {
          emitDiag(fromCoreOrBrowserDiagnostic(diag), rec.id);
        },
      });
      rec.activeLink = link;
      rec.boundCharts = [densityEntry.chart, microEntry.chart];
      rec.status = link.disposed ? "error" : "active";
      return;
    }

    // macro-density-micro
    const macroEntry = widgets.get(rec.spec.macroId);
    const densityEntry = widgets.get(rec.spec.densityId);
    const microEntry = widgets.get(rec.spec.microId);

    if (!macroEntry || !densityEntry || !microEntry) {
      teardownActive(rec);
      rec.status = "pending";
      return;
    }

    if (macroEntry.view !== "parallel" && macroEntry.view !== "circular") {
      teardownActive(rec);
      rec.status = "error";
      emitDiag(
        makeShinyDiagnostic(
          "link-error",
          "error",
          ["links", rec.id, "macroId"],
          `Widget "${rec.spec.macroId}" has view "${macroEntry.view}", expected "parallel" or "circular".`,
        ),
        rec.id,
      );
      return;
    }
    if (densityEntry.view !== "density") {
      teardownActive(rec);
      rec.status = "error";
      emitDiag(
        makeShinyDiagnostic(
          "link-error",
          "error",
          ["links", rec.id, "densityId"],
          `Widget "${rec.spec.densityId}" has view "${densityEntry.view}", expected "density".`,
        ),
        rec.id,
      );
      return;
    }
    if (microEntry.view !== "micro") {
      teardownActive(rec);
      rec.status = "error";
      emitDiag(
        makeShinyDiagnostic(
          "link-error",
          "error",
          ["links", rec.id, "microId"],
          `Widget "${rec.spec.microId}" has view "${microEntry.view}", expected "micro".`,
        ),
        rec.id,
      );
      return;
    }

    const sameCharts =
      rec.activeLink !== null &&
      !rec.activeLink.disposed &&
      rec.boundCharts.length === 3 &&
      rec.boundCharts[0] === macroEntry.chart &&
      rec.boundCharts[1] === densityEntry.chart &&
      rec.boundCharts[2] === microEntry.chart;

    if (sameCharts) {
      rec.status = "active";
      return;
    }

    teardownActive(rec);
    const macroId = rec.spec.macroId;
    const densityId = rec.spec.densityId;
    const microId = rec.spec.microId;
    const resolveDataset = (): PreparedDataset => {
      const mac = widgets.get(macroId);
      if (mac) return mac.getDataset ? mac.getDataset() : mac.dataset;
      const d = widgets.get(densityId);
      if (d) return d.getDataset ? d.getDataset() : d.dataset;
      const m = widgets.get(microId);
      if (m) return m.getDataset ? m.getDataset() : m.dataset;
      return macroEntry.dataset;
    };
    const link = linkMacroDensityMicro({
      macro: macroEntry.chart as LinkableMacroChart,
      density: densityEntry.chart as LinkableDensityChart,
      micro: microEntry.chart as LinkableMicroChart,
      dataset: resolveDataset,
      ...buildMacroDensityMicroOpts(rec.spec.options),
      onDiagnostic: (diag, _ctx: LinkDiagnosticContext) => {
        emitDiag(fromCoreOrBrowserDiagnostic(diag), rec.id);
      },
    });
    rec.activeLink = link;
    rec.boundCharts = [macroEntry.chart, densityEntry.chart, microEntry.chart];
    rec.status = link.disposed ? "error" : "active";
  };

  const reconcileForWidget = (widgetId: string): void => {
    for (const rec of links.values()) {
      if (participantIds(rec.spec).includes(widgetId)) {
        reconcileLink(rec);
      }
    }
  };

  const unregisterOwnedLinks = (ownerWidgetId: string): void => {
    for (const [id, rec] of [...links.entries()]) {
      if (rec.ownerWidgetId === ownerWidgetId) {
        teardownActive(rec);
        links.delete(id);
      }
    }
  };

  return {
    registerWidget(entry: RegisteredWidgetEntry): void {
      if (disposed) return;
      widgets.set(entry.id, entry);
      reconcileForWidget(entry.id);
    },

    notifyWidgetDatasetUpdated(widgetId: string, dataset: PreparedDataset): void {
      if (disposed) return;
      const existing = widgets.get(widgetId);
      if (!existing) return;
      widgets.set(widgetId, { ...existing, dataset });
      for (const rec of links.values()) {
        if (!participantIds(rec.spec).includes(widgetId)) continue;
        if (!rec.activeLink || rec.activeLink.disposed) {
          reconcileLink(rec);
        }
      }
    },

    unregisterWidget(widgetId: string, options?: { readonly preserveOwnedLinks?: boolean }): void {
      if (options?.preserveOwnedLinks !== true) {
        unregisterOwnedLinks(widgetId);
      }
      if (!widgets.delete(widgetId)) return;
      reconcileForWidget(widgetId);
    },

    registerLink(
      spec: SynvistaLinkDeclaration,
      ownerWidgetId: string | null = null,
    ): ShinyResult<string> {
      if (disposed) {
        return shinyFail([
          makeShinyDiagnostic(
            "disposed-instance",
            "error",
            ["links"],
            "Cannot register a link on a disposed SynVista link registry.",
          ),
        ]);
      }
      const checked = validateLinkSpec(spec);
      if (!checked.ok) return checked;

      const id = defaultLinkId(checked.value);
      const prev = links.get(id);
      if (prev) {
        teardownActive(prev);
        links.delete(id);
      }

      const rec: ManagedLinkRecord = {
        id,
        spec: checked.value,
        ownerWidgetId,
        status: "pending",
        activeLink: null,
        boundCharts: [],
      };
      links.set(id, rec);
      reconcileLink(rec);
      return shinyOk(id);
    },

    replaceOwnedLinks(
      ownerWidgetId: string,
      specs: readonly SynvistaLinkDeclaration[],
    ): ShinyResult<readonly string[]> {
      const errors = validateLinkDeclarations(specs);
      if (errors.length > 0) return shinyFail(errors);
      unregisterOwnedLinks(ownerWidgetId);
      const registeredIds: string[] = [];
      for (const spec of specs) {
        const res = this.registerLink(spec, ownerWidgetId);
        if (!res.ok) return res;
        registeredIds.push(res.value);
      }
      return shinyOk(registeredIds);
    },

    unregisterLink(linkId: string): boolean {
      const rec = links.get(linkId);
      if (!rec) return false;
      teardownActive(rec);
      return links.delete(linkId);
    },

    getLinkStatus(linkId: string): LinkRegistryStatus | null {
      return links.get(linkId)?.status ?? null;
    },

    listLinks(): readonly LinkRegistryEntryInfo[] {
      return [...links.values()].map((rec) => ({
        id: rec.id,
        kind: rec.spec.kind,
        status: rec.status,
        ownerWidgetId: rec.ownerWidgetId,
      }));
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const rec of links.values()) {
        teardownActive(rec);
      }
      links.clear();
      widgets.clear();
    },
  };
}
