import {
  prepareDataset,
  reduceOneBestHit,
  selectRegions,
  type CircularArcAllocation,
  type DensityDisplayMode,
  type DensityMetric,
  type DotplotColorBy,
  type MicroGlyphKind,
  type MicroScaleMode,
  type PreparedDataset,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import {
  DEFAULT_CHART_COLORS,
  SHINYSYN_CHART_STYLE,
  createCircularChart,
  createDensityChart,
  createDotplotChart,
  createMicroChart,
  createParallelChart,
  downloadBlob,
  linkMacroDensityMicro,
  type ActiveBackend,
  type BackendPreference,
  type ChartStatus,
  type CircularChart,
  type CrossViewLink,
  type DensityChart,
  type DensityChartStatus,
  type DotplotChart,
  type DotplotChartStatus,
  type MicroChart,
  type MicroChartStatus,
  type ParallelChart,
} from "@axonflux/synvista-browser";
import { formatCoreDetailReport, formatVisibleAnchorsReport } from "./details.js";
import {
  DEMO_SCENES,
  createInvalidUpdateProbe,
  createNextRevisionDataset,
  getDefaultMicroQueryRegion,
  getDemoSceneById,
  getPrimaryScoreDefinitionId,
} from "./scenes.js";

type MacroMode = "parallel" | "circular";
type MacroStylePreset = "shinysyn" | "default";
type FilterMode = "all" | "first" | "empty";

const DEFAULT_MACRO_STYLE = Object.freeze({
  colors: DEFAULT_CHART_COLORS,
  trackHeight: 12,
  trackCornerRadius: 0,
  trackStrokeWidth: 1,
  trackOpacity: 1,
  opacity: 0.6,
  gap: 12,
});

function setBackendBadge(el: HTMLElement, backend: ActiveBackend): void {
  const label = backend ?? "none";
  el.textContent = label;
  el.setAttribute("data-backend", label);
}

function formatMacroStatusLine(mode: MacroMode, status: ChartStatus): string {
  return [
    `mode=${mode}`,
    `state=${status.state}`,
    `requested=${status.requestedBackend}`,
    `active=${status.activeBackend ?? "none"}`,
    `dataset=${status.datasetId ?? "none"}`,
    `rev=${status.revision ?? "none"}`,
    `eligible=${status.eligibleBlockCount}`,
    `empty=${status.emptyLabel ?? "none"}`,
  ].join(" | ");
}

function formatDensityStatusLine(
  status: DensityChartStatus,
  brush: { readonly start: number; readonly end: number } | null,
): string {
  const seq = status.sequence ? status.sequence.sequenceId : "none";
  const domain = status.domain ? `[${status.domain.start},${status.domain.end})` : "none";
  const brushText = brush ? `[${brush.start},${brush.end})` : "none";
  return [
    `state=${status.state}`,
    `metric=${status.metric}`,
    `display=${status.displayMode}`,
    `seq=${seq}${domain}`,
    `bins=${status.binCount}`,
    `total=${status.totalCount}`,
    `max per bin=${status.maxCount}`,
    `brush=${brushText}`,
  ].join(" | ");
}

function formatMicroStatusLine(status: MicroChartStatus, focusedFeatureId: string | null): string {
  const qText = status.queryRegion
    ? `${status.queryRegion.sequence.sequenceId}[${status.queryRegion.start},${status.queryRegion.end})`
    : "none";
  return [
    `state=${status.state}`,
    `scale=${status.scaleMode}`,
    `glyph=${status.glyph}`,
    `query=${qText}`,
    `subject=${status.subjectRegion ? `${status.subjectRegion.sequence.sequenceId}[${status.subjectRegion.start},${status.subjectRegion.end})` : "none"}`,
    `features=${status.queryFeatureCount}/${status.subjectFeatureCount}`,
    `ribbons=${status.ribbonCount}`,
    `zoom=${status.zoom.scale.toFixed(2)}x`,
    `focus=${focusedFeatureId ?? "none"}`,
    `empty=${status.emptyLabel ?? "none"}`,
  ].join(" | ");
}

function formatDotplotStatusLine(status: DotplotChartStatus): string {
  return [
    `state=${status.state}`,
    `colorBy=${status.colorBy}`,
    `zoomed=${String(status.isZoomed)}`,
    `visible=${status.visiblePairCount}/${status.totalFilteredPairs}`,
    `empty=${status.emptyLabel ?? "none"}`,
  ].join(" | ");
}

export class DemoWorkspace {
  // Global controls
  private readonly sceneSelect: HTMLSelectElement;
  private readonly backendSelect: HTMLSelectElement;
  private readonly revisionBtn: HTMLButtonElement;
  private readonly invalidBtn: HTMLButtonElement;
  private readonly sceneSummaryEl: HTMLElement;
  private readonly diagnosticsEl: HTMLElement;

  // Macro panel elements
  private readonly macroModeSelect: HTMLSelectElement;
  private readonly macroStyleSelect: HTMLSelectElement;
  private readonly macroArcSelect: HTMLSelectElement;
  private readonly macroFilterSelect: HTMLSelectElement;
  private readonly macroExportSvgBtn: HTMLButtonElement;
  private readonly macroExportPngBtn: HTMLButtonElement;
  private readonly macroBadgeEl: HTMLElement;
  private readonly macroStatusEl: HTMLElement;
  private readonly macroHostEl: HTMLElement;
  private readonly coreDetailsEl: HTMLElement;

  // Density panel elements
  private readonly densityMetricSelect: HTMLSelectElement;
  private readonly densityDisplaySelect: HTMLSelectElement;
  private readonly densitySnapCheckbox: HTMLInputElement;
  private readonly densityClearBrushBtn: HTMLButtonElement;
  private readonly densityExportSvgBtn: HTMLButtonElement;
  private readonly densityExportPngBtn: HTMLButtonElement;
  private readonly densityBadgeEl: HTMLElement;
  private readonly densityStatusEl: HTMLElement;
  private readonly densityHostEl: HTMLElement;

  // Micro panel elements
  private readonly microOneBestCheckbox: HTMLInputElement;
  private readonly microScaleSelect: HTMLSelectElement;
  private readonly microGlyphSelect: HTMLSelectElement;
  private readonly microZoomInBtn: HTMLButtonElement;
  private readonly microZoomOutBtn: HTMLButtonElement;
  private readonly microZoomResetBtn: HTMLButtonElement;
  private readonly microExportSvgBtn: HTMLButtonElement;
  private readonly microExportPngBtn: HTMLButtonElement;
  private readonly microBadgeEl: HTMLElement;
  private readonly microStatusEl: HTMLElement;
  private readonly microHostEl: HTMLElement;
  private readonly microAnchorListEl: HTMLElement;

  // Dotplot panel elements
  private readonly dotplotColorSelect: HTMLSelectElement;
  private readonly dotplotResetZoomBtn: HTMLButtonElement;
  private readonly dotplotExportSvgBtn: HTMLButtonElement;
  private readonly dotplotExportPngBtn: HTMLButtonElement;
  private readonly dotplotBadgeEl: HTMLElement;
  private readonly dotplotStatusEl: HTMLElement;
  private readonly dotplotHostEl: HTMLElement;
  private readonly dotplotAnchorsEl: HTMLElement;

  // Active charts & link
  private macroChart: ParallelChart | CircularChart | null = null;
  private densityChart: DensityChart | null = null;
  private microChart: MicroChart | null = null;
  private dotplotChart: DotplotChart | null = null;
  private link: CrossViewLink | null = null;

  // Monotonic mount fences
  private workspaceMountSeq = 0;
  private macroMountSeq = 0;
  private revisionApplySeq = 0;

  // Workspace state
  private currentSceneId = "arabidopsis-synteny";
  private currentDataset: SyntenyDataset;
  private currentPrepared: PreparedDataset | null = null;
  private readonly pendingPrepared = new Map<string, PreparedDataset>();
  private currentBackend: BackendPreference = "auto";
  private currentMacroMode: MacroMode = "parallel";
  private currentMacroStyle: MacroStylePreset = "shinysyn";
  private currentArcAllocation: CircularArcAllocation = "shared-scale";
  private currentFilter: FilterMode = "all";
  private currentDensityMetric: DensityMetric = "feature-count";
  private currentDensityDisplay: DensityDisplayMode = "heatmap";
  private currentDensitySnap = false;
  private currentOneBestHit = false;
  private currentMicroScale: MicroScaleMode = "independent";
  private currentMicroGlyph: MicroGlyphKind = "arrow";
  private currentDotplotColorBy: DotplotColorBy = "uniform";
  private revisionStep = 1;
  private readonly logLines: string[] = [];

  constructor(initialSceneId = "arabidopsis-synteny") {
    const initialScene = getDemoSceneById(initialSceneId) ?? DEMO_SCENES[0]!;
    this.currentSceneId = initialScene.id;
    this.currentDataset = initialScene.dataset;

    this.sceneSelect = this.requireDocEl<HTMLSelectElement>('[data-control="workspace-scene"]');
    this.backendSelect = this.requireDocEl<HTMLSelectElement>('[data-control="workspace-backend"]');
    this.revisionBtn = this.requireDocEl<HTMLButtonElement>('[data-control="workspace-revision"]');
    this.invalidBtn = this.requireDocEl<HTMLButtonElement>(
      '[data-control="workspace-invalid-update"]',
    );
    this.sceneSummaryEl = this.requireDocEl<HTMLElement>('[data-output="scene-summary"]');
    this.diagnosticsEl = this.requireDocEl<HTMLElement>('[data-output="workspace-diagnostics"]');

    const macroPanel = this.requireDocEl<HTMLElement>('[data-demo-panel="macro"]');
    this.macroModeSelect = this.requirePanelEl<HTMLSelectElement>(
      macroPanel,
      '[data-control="macro-mode"]',
    );
    this.macroStyleSelect = this.requirePanelEl<HTMLSelectElement>(
      macroPanel,
      '[data-control="macro-style"]',
    );
    this.macroArcSelect = this.requirePanelEl<HTMLSelectElement>(
      macroPanel,
      '[data-control="macro-arc-allocation"]',
    );
    this.macroFilterSelect = this.requirePanelEl<HTMLSelectElement>(
      macroPanel,
      '[data-control="macro-filter"]',
    );
    this.macroExportSvgBtn = this.requirePanelEl<HTMLButtonElement>(
      macroPanel,
      '[data-control="export-svg"]',
    );
    this.macroExportPngBtn = this.requirePanelEl<HTMLButtonElement>(
      macroPanel,
      '[data-control="export-png"]',
    );
    this.macroBadgeEl = this.requirePanelEl<HTMLElement>(
      macroPanel,
      '[data-output="backend-badge"]',
    );
    this.macroStatusEl = this.requirePanelEl<HTMLElement>(macroPanel, '[data-output="status"]');
    this.macroHostEl = this.requirePanelEl<HTMLElement>(macroPanel, '[data-output="chart-host"]');
    this.coreDetailsEl = this.requirePanelEl<HTMLElement>(
      macroPanel,
      '[data-output="core-details"]',
    );

    const densityPanel = this.requireDocEl<HTMLElement>('[data-demo-panel="density"]');
    this.densityMetricSelect = this.requirePanelEl<HTMLSelectElement>(
      densityPanel,
      '[data-control="density-metric"]',
    );
    this.densityDisplaySelect = this.requirePanelEl<HTMLSelectElement>(
      densityPanel,
      '[data-control="density-display"]',
    );
    this.densitySnapCheckbox = this.requirePanelEl<HTMLInputElement>(
      densityPanel,
      '[data-control="density-snap"]',
    );
    this.densityClearBrushBtn = this.requirePanelEl<HTMLButtonElement>(
      densityPanel,
      '[data-control="density-clear-brush"]',
    );
    this.densityExportSvgBtn = this.requirePanelEl<HTMLButtonElement>(
      densityPanel,
      '[data-control="export-svg"]',
    );
    this.densityExportPngBtn = this.requirePanelEl<HTMLButtonElement>(
      densityPanel,
      '[data-control="export-png"]',
    );
    this.densityBadgeEl = this.requirePanelEl<HTMLElement>(
      densityPanel,
      '[data-output="backend-badge"]',
    );
    this.densityStatusEl = this.requirePanelEl<HTMLElement>(densityPanel, '[data-output="status"]');
    this.densityHostEl = this.requirePanelEl<HTMLElement>(
      densityPanel,
      '[data-output="chart-host"]',
    );

    const microPanel = this.requireDocEl<HTMLElement>('[data-demo-panel="micro"]');
    this.microOneBestCheckbox = this.requirePanelEl<HTMLInputElement>(
      microPanel,
      '[data-control="micro-one-best-hit"]',
    );
    this.microScaleSelect = this.requirePanelEl<HTMLSelectElement>(
      microPanel,
      '[data-control="micro-scale-mode"]',
    );
    this.microGlyphSelect = this.requirePanelEl<HTMLSelectElement>(
      microPanel,
      '[data-control="micro-glyph"]',
    );
    this.microZoomInBtn = this.requirePanelEl<HTMLButtonElement>(
      microPanel,
      '[data-control="micro-zoom-in"]',
    );
    this.microZoomOutBtn = this.requirePanelEl<HTMLButtonElement>(
      microPanel,
      '[data-control="micro-zoom-out"]',
    );
    this.microZoomResetBtn = this.requirePanelEl<HTMLButtonElement>(
      microPanel,
      '[data-control="micro-zoom-reset"]',
    );
    this.microExportSvgBtn = this.requirePanelEl<HTMLButtonElement>(
      microPanel,
      '[data-control="export-svg"]',
    );
    this.microExportPngBtn = this.requirePanelEl<HTMLButtonElement>(
      microPanel,
      '[data-control="export-png"]',
    );
    this.microBadgeEl = this.requirePanelEl<HTMLElement>(
      microPanel,
      '[data-output="backend-badge"]',
    );
    this.microStatusEl = this.requirePanelEl<HTMLElement>(microPanel, '[data-output="status"]');
    this.microHostEl = this.requirePanelEl<HTMLElement>(microPanel, '[data-output="chart-host"]');
    this.microAnchorListEl = this.requirePanelEl<HTMLElement>(
      microPanel,
      '[data-output="micro-anchor-list"]',
    );

    const dotplotPanel = this.requireDocEl<HTMLElement>('[data-demo-panel="dotplot"]');
    this.dotplotColorSelect = this.requirePanelEl<HTMLSelectElement>(
      dotplotPanel,
      '[data-control="dotplot-color-by"]',
    );
    this.dotplotResetZoomBtn = this.requirePanelEl<HTMLButtonElement>(
      dotplotPanel,
      '[data-control="dotplot-reset-zoom"]',
    );
    this.dotplotExportSvgBtn = this.requirePanelEl<HTMLButtonElement>(
      dotplotPanel,
      '[data-control="export-svg"]',
    );
    this.dotplotExportPngBtn = this.requirePanelEl<HTMLButtonElement>(
      dotplotPanel,
      '[data-control="export-png"]',
    );
    this.dotplotBadgeEl = this.requirePanelEl<HTMLElement>(
      dotplotPanel,
      '[data-output="backend-badge"]',
    );
    this.dotplotStatusEl = this.requirePanelEl<HTMLElement>(dotplotPanel, '[data-output="status"]');
    this.dotplotHostEl = this.requirePanelEl<HTMLElement>(
      dotplotPanel,
      '[data-output="chart-host"]',
    );
    this.dotplotAnchorsEl = this.requirePanelEl<HTMLElement>(
      dotplotPanel,
      '[data-output="dotplot-anchors"]',
    );

    this.populateSceneOptions();
    this.sceneSelect.value = this.currentSceneId;
    this.syncScoreDependentControls();
    this.bindControls();
  }

  private requireDocEl<T extends Element>(selector: string): T {
    const el = document.querySelector<T>(selector);
    if (!el) throw new Error(`Missing demo element "${selector}".`);
    return el;
  }

  private requirePanelEl<T extends Element>(panel: HTMLElement, selector: string): T {
    const el = panel.querySelector<T>(selector);
    if (!el) throw new Error(`Missing panel element "${selector}".`);
    return el;
  }

  private populateSceneOptions(): void {
    this.sceneSelect.replaceChildren();
    for (const scene of DEMO_SCENES) {
      const opt = document.createElement("option");
      opt.value = scene.id;
      opt.textContent = `[${scene.category}] ${scene.label}`;
      this.sceneSelect.appendChild(opt);
    }
  }

  private pushLog(entry: string): void {
    this.logLines.unshift(entry);
    if (this.logLines.length > 20) {
      this.logLines.length = 20;
    }
    this.diagnosticsEl.textContent = this.logLines.join("\n");
  }

  private adoptPendingPrepared(datasetId: string | null, revision: string | null): void {
    if (!datasetId || !revision) return;
    const pending = this.pendingPrepared.get(`${datasetId}\0${revision}`);
    if (pending) {
      this.currentPrepared = pending;
    }
  }

  private getMacroStyleOptions() {
    return this.currentMacroStyle === "shinysyn" ? SHINYSYN_CHART_STYLE : DEFAULT_MACRO_STYLE;
  }

  private computeVisibleBlockIds(
    dataset: SyntenyDataset,
    filter: FilterMode = this.currentFilter,
  ): readonly string[] | null {
    if (filter === "all") return null;
    if (filter === "empty") return [];
    const first = dataset.blocks[0];
    return first ? [first.id] : [];
  }

  private getActiveOneBestHitOption() {
    if (!this.currentOneBestHit) return null;
    const scoreDefId = getPrimaryScoreDefinitionId(this.currentDataset);
    return scoreDefId ? { scoreDefinitionId: scoreDefId } : null;
  }

  private syncScoreDependentControls(): void {
    const scoreDefId = getPrimaryScoreDefinitionId(this.currentDataset);
    const hasScore = scoreDefId !== null;
    this.microOneBestCheckbox.disabled = !hasScore;
    if (!hasScore) {
      this.currentOneBestHit = false;
      this.microOneBestCheckbox.checked = false;
    }
    const scoreOpt =
      this.dotplotColorSelect.querySelector<HTMLOptionElement>('option[value="score"]');
    if (scoreOpt) {
      scoreOpt.disabled = !hasScore;
    }
    if (!hasScore && this.currentDotplotColorBy === "score") {
      this.currentDotplotColorBy = "uniform";
      this.dotplotColorSelect.value = "uniform";
    }
  }

  private refreshCoreDetails(): void {
    if (!this.currentPrepared) {
      this.coreDetailsEl.textContent = "No valid prepared dataset.";
      return;
    }
    const sel = this.macroChart ? this.macroChart.getSelection() : null;
    this.coreDetailsEl.textContent = formatCoreDetailReport(
      this.currentPrepared,
      sel ? sel.blockId : null,
    );
  }

  private refreshMacroDisplay(): void {
    if (!this.macroChart) {
      this.macroStatusEl.textContent = "state=unmounted";
      setBackendBadge(this.macroBadgeEl, null);
      return;
    }
    const status = this.macroChart.getStatus();
    this.macroStatusEl.textContent = formatMacroStatusLine(this.currentMacroMode, status);
    setBackendBadge(this.macroBadgeEl, status.activeBackend);
  }

  private refreshDensityDisplay(): void {
    if (!this.densityChart) {
      this.densityStatusEl.textContent = "state=unmounted";
      setBackendBadge(this.densityBadgeEl, null);
      return;
    }
    const status = this.densityChart.getStatus();
    const brush = this.densityChart.getBrushWindow();
    this.densityStatusEl.textContent = formatDensityStatusLine(status, brush);
    const focused = this.microChart?.getFocusedFeature();
    const focusRegion = this.microChart?.getStatus().queryRegion;
    if (
      focused &&
      focusRegion &&
      brush &&
      status.sequence?.assemblyId === focusRegion.sequence.assemblyId &&
      status.sequence.sequenceId === focusRegion.sequence.sequenceId &&
      (focusRegion.start < brush.start || focusRegion.end > brush.end)
    ) {
      this.densityStatusEl.textContent += ` · clipped from [${focusRegion.start},${focusRegion.end}) to the density domain. Micro retains the full focus.`;
    }
    setBackendBadge(this.densityBadgeEl, status.activeBackend);
  }

  private refreshMicroDisplay(): void {
    if (!this.microChart) {
      this.microStatusEl.textContent = "state=unmounted";
      setBackendBadge(this.microBadgeEl, null);
      this.microAnchorListEl.replaceChildren();
      return;
    }
    const status = this.microChart.getStatus();
    const focused = this.microChart.getFocusedFeature();
    this.microStatusEl.textContent = formatMicroStatusLine(status, focused?.featureId ?? null);
    setBackendBadge(this.microBadgeEl, status.activeBackend);
    this.refreshMicroAnchorList(status);
  }

  private refreshMicroAnchorList(status: MicroChartStatus): void {
    const prior = this.microAnchorListEl.contains(document.activeElement)
      ? document.activeElement?.getAttribute("data-pair-id")
      : null;
    this.microAnchorListEl.replaceChildren();
    if (!this.currentPrepared || !status.queryRegion || !status.subjectRegion) {
      const empty = document.createElement("span");
      empty.className = "anchor-empty";
      empty.textContent = "No anchor pairs in current microsynteny window.";
      this.microAnchorListEl.appendChild(empty);
      return;
    }

    const regionRes = selectRegions(this.currentPrepared, {
      query: status.queryRegion,
      subject: status.subjectRegion,
      queryMode: "contained",
      subjectMode: "contained",
    });
    if (!regionRes.ok || regionRes.value.pairs.length === 0) {
      const empty = document.createElement("span");
      empty.className = "anchor-empty";
      empty.textContent = "No anchor pairs in current microsynteny window.";
      this.microAnchorListEl.appendChild(empty);
      return;
    }

    let pairs = regionRes.value.pairs;
    const oneBest = this.getActiveOneBestHitOption();
    if (oneBest) {
      const reduced = reduceOneBestHit(this.currentPrepared, {
        ...oneBest,
        pairIds: pairs.map((p) => p.id),
      });
      if (reduced.ok) {
        const keep = new Set(reduced.value.retainedPairIds);
        pairs = pairs.filter((p) => keep.has(p.id));
      }
    }

    const bounded = pairs.slice(0, 24);
    if (pairs.length > bounded.length)
      this.microAnchorListEl.append(`First ${bounded.length} of ${pairs.length} pairs`);
    for (const pair of bounded) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "anchor-chip";
      btn.setAttribute("data-control", "center-anchor");
      btn.setAttribute("data-feature-id", pair.query.featureId);
      btn.setAttribute("data-pair-id", pair.id);
      btn.textContent = `${pair.query.featureId} ↔ ${pair.subject.featureId}`;
      btn.addEventListener("click", () => {
        if (!this.microChart) return;
        const focusRes = this.microChart.centerOnFeature(pair.query, {
          highlight: true,
          select: true,
        });
        if (focusRes.ok) {
          this.pushLog(`micro centerOnFeature -> ${pair.query.featureId}`);
        } else {
          this.pushLog(
            `micro centerOnFeature failed: ${focusRes.diagnostics.map((d) => d.code).join(", ")}`,
          );
        }
        this.refreshMicroDisplay();
        this.refreshDensityDisplay();
      });
      this.microAnchorListEl.appendChild(btn);
      if (prior === pair.id) btn.focus({ preventScroll: true });
    }
  }

  private refreshDotplotDisplay(): void {
    if (!this.dotplotChart) {
      this.dotplotStatusEl.textContent = "state=unmounted";
      setBackendBadge(this.dotplotBadgeEl, null);
      this.dotplotAnchorsEl.textContent = "Unmounted.";
      return;
    }
    const status = this.dotplotChart.getStatus();
    this.dotplotStatusEl.textContent = formatDotplotStatusLine(status);
    setBackendBadge(this.dotplotBadgeEl, status.activeBackend);
    const visibleRes = this.dotplotChart.queryVisiblePairs({ limit: 15 });
    if (visibleRes.ok) {
      this.dotplotAnchorsEl.textContent = formatVisibleAnchorsReport(visibleRes.value);
    } else {
      this.dotplotAnchorsEl.textContent = "No visible anchor pairs.";
    }
  }

  private disposeLink(): void {
    if (this.link) {
      this.link.dispose();
      this.link = null;
    }
  }

  private establishLink(syncInitial = false): void {
    this.disposeLink();
    if (!this.macroChart || !this.densityChart || !this.microChart || !this.currentPrepared) {
      return;
    }
    this.link = linkMacroDensityMicro({
      macro: this.macroChart,
      density: this.densityChart,
      micro: this.microChart,
      dataset: this.currentPrepared,
      oneBestHit: this.getActiveOneBestHitOption(),
      scaleMode: this.currentMicroScale,
      glyph: this.currentMicroGlyph,
      initialBrush: { kind: "full" },
      onMacroDeselect: "reset-domain",
      syncInitial,
      onDiagnostic: (diag, ctx) => {
        this.pushLog(`link[${ctx.source}/${ctx.operation}] ${diag.code}: ${diag.message}`);
      },
    });
  }

  private subscribeMacroChart(chart: ParallelChart | CircularChart): void {
    chart.on("selectionchange", (ev) => {
      this.adoptPendingPrepared(ev.datasetId, ev.revision);
      this.pushLog(
        `macro selectionchange reason=${ev.reason} block=${ev.blockId ?? "null"} rev=${ev.revision}`,
      );
      this.refreshCoreDetails();
      this.refreshMacroDisplay();
    });
    chart.on("statuschange", (ev) => {
      this.adoptPendingPrepared(ev.status.datasetId, ev.status.revision);
      this.refreshMacroDisplay();
    });
    chart.on("diagnostic", (diag) => {
      this.pushLog(`macro diagnostic [${diag.severity}] ${diag.code}: ${diag.message}`);
    });
  }

  private async mountMacroChart(
    prepared: PreparedDataset,
    preserveBlockId: string | null,
  ): Promise<boolean> {
    const mySeq = ++this.macroMountSeq;
    this.disposeLink();
    if (this.macroChart && this.macroChart.getStatus().state !== "disposed") {
      this.macroChart.dispose();
    }
    this.macroChart = null;
    this.macroArcSelect.disabled = this.currentMacroMode !== "circular";

    const styleOpts = this.getMacroStyleOptions();
    const visibleBlockIds = this.computeVisibleBlockIds(this.currentDataset);

    const res =
      this.currentMacroMode === "circular"
        ? await createCircularChart(this.macroHostEl, {
            ...styleOpts,
            dataset: prepared,
            label: "Macro Synteny (Circular)",
            height: 580,
            autoSize: true,
            arcAllocation: this.currentArcAllocation,
            visibleBlockIds,
            backend: this.currentBackend,
          })
        : await createParallelChart(this.macroHostEl, {
            ...styleOpts,
            dataset: prepared,
            label: "Macro Synteny (Parallel)",
            height: 360,
            autoSize: true,
            visibleBlockIds,
            backend: this.currentBackend,
          });

    if (mySeq !== this.macroMountSeq) {
      if (res.ok) res.value.dispose();
      return false;
    }

    if (!res.ok) {
      const diagText = res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ");
      this.macroStatusEl.textContent = `state=init-error | ${diagText}`;
      setBackendBadge(this.macroBadgeEl, null);
      this.pushLog(`macro create failed: ${diagText}`);
      return false;
    }

    this.macroChart = res.value;
    this.subscribeMacroChart(this.macroChart);
    if (preserveBlockId) {
      this.macroChart.selectBlock(preserveBlockId);
    }
    this.refreshMacroDisplay();
    this.refreshCoreDetails();
    return true;
  }

  async mount(): Promise<void> {
    const mySeq = ++this.workspaceMountSeq;
    ++this.revisionApplySeq;
    this.pendingPrepared.clear();
    this.disposeLink();
    for (const c of [this.macroChart, this.densityChart, this.microChart, this.dotplotChart]) {
      if (c && c.getStatus().state !== "disposed") {
        c.dispose();
      }
    }
    this.macroChart = null;
    this.densityChart = null;
    this.microChart = null;
    this.dotplotChart = null;

    const scene = getDemoSceneById(this.currentSceneId) ?? DEMO_SCENES[0]!;
    this.sceneSummaryEl.textContent = scene.summary;

    const preparedRes = prepareDataset(this.currentDataset);
    if (!preparedRes.ok) {
      this.currentPrepared = null;
      this.pushLog(
        `prepareDataset failed: ${preparedRes.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`,
      );
      this.refreshCoreDetails();
      return;
    }
    const prepared = preparedRes.value;
    this.currentPrepared = prepared;

    const defaultQueryRegion = getDefaultMicroQueryRegion(prepared);
    const scoreDefId = getPrimaryScoreDefinitionId(this.currentDataset);

    const [macroOk, densityRes, microRes, dotplotRes] = await Promise.all([
      this.mountMacroChart(prepared, null),
      createDensityChart(this.densityHostEl, {
        dataset: prepared,
        label: "1D Feature & Anchor Density",
        height: 135,
        autoSize: true,
        side: "query",
        ...(defaultQueryRegion ? { region: defaultQueryRegion } : {}),
        metric: this.currentDensityMetric,
        displayMode: this.currentDensityDisplay,
        snapToBins: this.currentDensitySnap,
        backend: this.currentBackend,
      }),
      defaultQueryRegion
        ? createMicroChart(this.microHostEl, {
            dataset: prepared,
            label: "Microsynteny Neighborhood",
            queryRegion: defaultQueryRegion,
            oneBestHit: this.getActiveOneBestHitOption(),
            scaleMode: this.currentMicroScale,
            glyph: this.currentMicroGlyph,
            height: 300,
            autoSize: true,
            backend: this.currentBackend,
          })
        : Promise.resolve(null),
      createDotplotChart(this.dotplotHostEl, {
        dataset: prepared,
        label: "Genome-Wide 2D Dotplot",
        height: 360,
        autoSize: true,
        colorBy: this.currentDotplotColorBy,
        ...(this.currentDotplotColorBy === "score" && scoreDefId
          ? { scoreDefinitionId: scoreDefId }
          : {}),
        backend: this.currentBackend,
      }),
    ]);

    if (mySeq !== this.workspaceMountSeq) {
      if (densityRes.ok) densityRes.value.dispose();
      if (microRes && microRes.ok) microRes.value.dispose();
      if (dotplotRes.ok) dotplotRes.value.dispose();
      return;
    }

    if (densityRes.ok) {
      this.densityChart = densityRes.value;
      this.densityChart.on("brushchange", (ev) => {
        this.pushLog(
          `density brushchange reason=${ev.reason} window=${ev.window ? `[${ev.window.start},${ev.window.end})` : "null"}`,
        );
        this.refreshDensityDisplay();
      });
      this.densityChart.on("statuschange", () => this.refreshDensityDisplay());
      this.densityChart.on("diagnostic", (d) =>
        this.pushLog(`density diagnostic [${d.severity}] ${d.code}: ${d.message}`),
      );
      this.refreshDensityDisplay();
    } else {
      this.densityStatusEl.textContent = `state=init-error | ${densityRes.diagnostics.map((d) => d.code).join(", ")}`;
      setBackendBadge(this.densityBadgeEl, null);
    }

    if (microRes && microRes.ok) {
      this.microChart = microRes.value;
      this.microChart.on("statuschange", () => {
        this.refreshMicroDisplay();
        this.refreshDensityDisplay();
      });
      this.microChart.on("zoomchange", () => this.refreshMicroDisplay());
      this.microChart.on("focuschange", (ev) => {
        this.pushLog(`micro focuschange feature=${ev.feature.featureId}`);
        this.refreshMicroDisplay();
        this.refreshDensityDisplay();
      });
      this.microChart.on("selectionchange", (ev) => {
        const label =
          ev.selection === null
            ? "null"
            : ev.selection.kind === "feature"
              ? `feature:${ev.selection.feature.featureId}`
              : `pair:${ev.selection.pairId}`;
        this.pushLog(`micro selectionchange reason=${ev.reason} target=${label}`);
      });
      this.microChart.on("diagnostic", (d) =>
        this.pushLog(`micro diagnostic [${d.severity}] ${d.code}: ${d.message}`),
      );
      this.refreshMicroDisplay();
    } else if (microRes) {
      this.microStatusEl.textContent = `state=init-error | ${microRes.diagnostics.map((d) => d.code).join(", ")}`;
      setBackendBadge(this.microBadgeEl, null);
    }

    if (dotplotRes.ok) {
      this.dotplotChart = dotplotRes.value;
      this.dotplotChart.on("viewportchange", (ev) => {
        this.pushLog(
          `dotplot viewportchange reason=${ev.reason} zoomed=${String(ev.isZoomed)} visible=${ev.visiblePairCount}/${ev.totalFilteredPairs}`,
        );
        this.refreshDotplotDisplay();
      });
      this.dotplotChart.on("statuschange", () => this.refreshDotplotDisplay());
      this.dotplotChart.on("diagnostic", (d) =>
        this.pushLog(`dotplot diagnostic [${d.severity}] ${d.code}: ${d.message}`),
      );
      this.refreshDotplotDisplay();
    } else {
      this.dotplotStatusEl.textContent = `state=init-error | ${dotplotRes.diagnostics.map((d) => d.code).join(", ")}`;
      setBackendBadge(this.dotplotBadgeEl, null);
    }

    if (macroOk) {
      this.establishLink(false);
    }

    this.pushLog(
      `mounted scene=${this.currentSceneId} backend=${this.currentBackend} macro=${this.currentMacroMode}`,
    );
  }

  /**
   * Switches canonical scenes by updating all four live charts in-place when already mounted,
   * avoiding unnecessary WebGL context churn across rapid scene transitions (especially on WebKit).
   */
  private async switchScene(): Promise<void> {
    if (
      !this.macroChart ||
      !this.densityChart ||
      !this.microChart ||
      !this.dotplotChart ||
      this.macroChart.getStatus().state === "disposed" ||
      this.densityChart.getStatus().state === "disposed" ||
      this.microChart.getStatus().state === "disposed" ||
      this.dotplotChart.getStatus().state === "disposed"
    ) {
      await this.mount();
      return;
    }

    const scene = getDemoSceneById(this.currentSceneId) ?? DEMO_SCENES[0]!;
    this.sceneSummaryEl.textContent = scene.summary;

    const preparedRes = prepareDataset(this.currentDataset);
    if (!preparedRes.ok) {
      this.currentPrepared = null;
      this.pushLog(
        `prepareDataset failed: ${preparedRes.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`,
      );
      this.refreshCoreDetails();
      return;
    }

    const prepared = preparedRes.value;
    const defaultQueryRegion = getDefaultMicroQueryRegion(prepared);
    if (!defaultQueryRegion) {
      await this.mount();
      return;
    }

    const mySeq = ++this.workspaceMountSeq;
    const macroSeq = this.macroMountSeq;
    ++this.revisionApplySeq;
    this.pendingPrepared.clear();
    this.disposeLink();
    this.currentPrepared = prepared;

    const visibleBlockIds = this.computeVisibleBlockIds(this.currentDataset);
    const scoreDefId = getPrimaryScoreDefinitionId(this.currentDataset);

    const macroUpdate =
      this.currentMacroMode === "circular"
        ? (this.macroChart as CircularChart).update({
            dataset: prepared,
            options: {
              ...this.getMacroStyleOptions(),
              arcAllocation: this.currentArcAllocation,
              visibleBlockIds,
            },
          })
        : (this.macroChart as ParallelChart).update({
            dataset: prepared,
            options: {
              ...this.getMacroStyleOptions(),
              visibleBlockIds,
            },
          });

    const densityUpdate = this.densityChart.update({
      dataset: prepared,
      options: {
        side: "query",
        sequence: null,
        region: defaultQueryRegion,
        pairedRegion: null,
        pairIds: null,
        metric: this.currentDensityMetric,
        displayMode: this.currentDensityDisplay,
        snapToBins: this.currentDensitySnap,
      },
    });

    const microUpdate = this.microChart.update({
      dataset: prepared,
      options: {
        queryRegion: defaultQueryRegion,
        subjectRegion: null,
        pairIds: null,
        oneBestHit: this.getActiveOneBestHitOption(),
        scaleMode: this.currentMicroScale,
        glyph: this.currentMicroGlyph,
      },
    });

    const dotplotUpdate = this.dotplotChart.update({
      dataset: prepared,
      options: {
        xDomain: null,
        yDomain: null,
        colorBy: this.currentDotplotColorBy,
        scoreDefinitionId: this.currentDotplotColorBy === "score" ? scoreDefId : null,
      },
    });

    const [macroRes] = await Promise.all([macroUpdate, densityUpdate, microUpdate, dotplotUpdate]);

    if (
      mySeq !== this.workspaceMountSeq ||
      macroSeq !== this.macroMountSeq ||
      !this.macroChart ||
      !this.densityChart ||
      !this.microChart ||
      !this.dotplotChart
    ) {
      return;
    }

    this.macroChart.clearSelection();
    this.densityChart.clearBrush({ silent: true });
    this.microChart.resetZoom();
    this.dotplotChart.resetZoom();

    if (macroRes.ok) {
      this.establishLink(false);
    }

    this.refreshMacroDisplay();
    this.refreshDensityDisplay();
    this.refreshMicroDisplay();
    this.refreshDotplotDisplay();
    this.refreshCoreDetails();

    this.pushLog(
      `switched scene=${this.currentSceneId} backend=${this.currentBackend} macro=${this.currentMacroMode}`,
    );
  }

  private exportChartSvg(
    chart: ParallelChart | CircularChart | DensityChart | MicroChart | DotplotChart | null,
    viewName: string,
  ): void {
    if (!chart) return;
    const res = chart.exportSvg({
      title: `SynVista ${viewName} (${this.currentDataset.datasetId})`,
    });
    if (!res.ok) {
      this.pushLog(
        `exportSvg(${viewName}) failed: ${res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`,
      );
      return;
    }
    const filename = `synvista-${this.currentDataset.datasetId}-${viewName}.svg`;
    const dl = downloadBlob(res.value.svg, filename, "image/svg+xml;charset=utf-8");
    if (!dl.ok) {
      this.pushLog(
        `downloadBlob(${filename}) failed: ${dl.diagnostics.map((d) => d.code).join(", ")}`,
      );
      return;
    }
    this.pushLog(`exported ${filename} (${res.value.svg.length} chars)`);
  }

  private async exportChartPng(
    chart: ParallelChart | CircularChart | DensityChart | MicroChart | DotplotChart | null,
    viewName: string,
  ): Promise<void> {
    if (!chart) return;
    const res = await chart.exportPng({ scale: 2 });
    if (!res.ok) {
      this.pushLog(
        `exportPng(${viewName}) failed: ${res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`,
      );
      return;
    }
    const filename = `synvista-${this.currentDataset.datasetId}-${viewName}.png`;
    const dl = downloadBlob(res.value.blob, filename, "image/png");
    if (!dl.ok) {
      this.pushLog(
        `downloadBlob(${filename}) failed: ${dl.diagnostics.map((d) => d.code).join(", ")}`,
      );
      return;
    }
    this.pushLog(
      `exported ${filename} (${res.value.width}x${res.value.height}px, ${res.value.blob.size} bytes)`,
    );
  }

  private bindControls(): void {
    // Global scene switch
    this.sceneSelect.addEventListener("change", () => {
      const nextScene = getDemoSceneById(this.sceneSelect.value);
      if (!nextScene) return;
      this.currentSceneId = nextScene.id;
      this.currentDataset = nextScene.dataset;
      this.revisionStep = 1;
      this.currentFilter = "all";
      this.macroFilterSelect.value = "all";
      this.syncScoreDependentControls();
      void this.switchScene();
    });

    // Global backend policy switch
    this.backendSelect.addEventListener("change", () => {
      this.currentBackend = this.backendSelect.value === "canvas" ? "canvas" : "auto";
      void this.mount();
    });

    // Apply next immutable revision across all charts & active link
    this.revisionBtn.addEventListener("click", () => {
      if (!this.macroChart || this.macroChart.getStatus().state === "disposed") return;
      const nextStep = this.revisionStep + 1;
      const baseScene = getDemoSceneById(this.currentSceneId) ?? DEMO_SCENES[0]!;
      const nextDataset = createNextRevisionDataset(baseScene.dataset, nextStep);
      const prep = prepareDataset(nextDataset);
      if (!prep.ok) {
        this.pushLog(`revision prepare failed: ${prep.diagnostics.map((d) => d.code).join(", ")}`);
        return;
      }
      const wsSeq = this.workspaceMountSeq;
      const macroSeq = this.macroMountSeq;
      const revSeq = ++this.revisionApplySeq;
      const pendingKey = `${prep.value.datasetId}\0${prep.value.revision}`;
      this.pendingPrepared.set(pendingKey, prep.value);

      const updates: Array<Promise<{ readonly ok: boolean }>> = [
        this.macroChart.update({ dataset: prep.value }),
      ];
      if (this.densityChart) updates.push(this.densityChart.update({ dataset: prep.value }));
      if (this.microChart) updates.push(this.microChart.update({ dataset: prep.value }));
      if (this.dotplotChart) updates.push(this.dotplotChart.update({ dataset: prep.value }));

      const cleanupPending = (): void => {
        if (this.pendingPrepared.get(pendingKey) === prep.value) {
          this.pendingPrepared.delete(pendingKey);
        }
      };

      void Promise.all(updates)
        .then((results) => {
          cleanupPending();
          if (
            wsSeq !== this.workspaceMountSeq ||
            macroSeq !== this.macroMountSeq ||
            revSeq !== this.revisionApplySeq
          ) {
            return;
          }
          if (results[0]?.ok) {
            this.revisionStep = nextStep;
            this.currentDataset = nextDataset;
            this.currentPrepared = prep.value;
            this.link?.setDataset(prep.value);
            this.pushLog(`revision updated -> ${prep.value.revision}`);
          }
          this.refreshMacroDisplay();
          this.refreshDensityDisplay();
          this.refreshMicroDisplay();
          this.refreshDotplotDisplay();
          this.refreshCoreDetails();
        })
        .catch((err) => {
          cleanupPending();
          if (
            wsSeq !== this.workspaceMountSeq ||
            macroSeq !== this.macroMountSeq ||
            revSeq !== this.revisionApplySeq
          ) {
            return;
          }
          this.pushLog(
            `revision update failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    });

    // Simulate invalid update on macro chart
    this.invalidBtn.addEventListener("click", () => {
      if (!this.macroChart || this.macroChart.getStatus().state === "disposed") return;
      const probe = createInvalidUpdateProbe();
      void this.macroChart.update(probe).then((res) => {
        if (!res.ok) {
          const summary = res.diagnostics.map((d) => `${d.code}: ${d.message}`).join(" | ");
          this.pushLog(`invalid update rejected (state preserved): ${summary}`);
        }
        this.refreshMacroDisplay();
        this.refreshCoreDetails();
      });
    });

    // Macro Parallel <-> Circular switcher
    this.macroModeSelect.addEventListener("change", () => {
      const nextMode: MacroMode =
        this.macroModeSelect.value === "circular" ? "circular" : "parallel";
      if (nextMode === this.currentMacroMode) return;
      this.currentMacroMode = nextMode;
      if (!this.currentPrepared) return;
      const prevSelected = this.macroChart?.getSelection()?.blockId ?? null;
      void this.mountMacroChart(this.currentPrepared, prevSelected).then((ok) => {
        if (ok) {
          this.establishLink(false);
          this.pushLog(`macro mode switched -> ${this.currentMacroMode}`);
        }
      });
    });

    // Macro SHINYSYN_CHART_STYLE <-> Default toggle
    this.macroStyleSelect.addEventListener("change", () => {
      const nextStyle: MacroStylePreset =
        this.macroStyleSelect.value === "default" ? "default" : "shinysyn";
      this.currentMacroStyle = nextStyle;
      if (!this.macroChart) return;
      const opts = this.getMacroStyleOptions();
      void this.macroChart.update({ options: opts }).then((res) => {
        if (res.ok) {
          this.pushLog(`macro style switched -> ${nextStyle}`);
        } else {
          this.pushLog(
            `macro style update rejected: ${res.diagnostics.map((d) => d.code).join(", ")}`,
          );
        }
        this.refreshMacroDisplay();
      });
    });

    // Circular arc allocation
    this.macroArcSelect.addEventListener("change", () => {
      const nextArc: CircularArcAllocation =
        this.macroArcSelect.value === "half-circle" ? "half-circle" : "shared-scale";
      this.currentArcAllocation = nextArc;
      if (this.currentMacroMode !== "circular" || !this.macroChart) return;
      const circ = this.macroChart as CircularChart;
      void circ.update({ options: { arcAllocation: nextArc } }).then((res) => {
        if (res.ok) this.pushLog(`circular arcAllocation -> ${nextArc}`);
        this.refreshMacroDisplay();
      });
    });

    // Macro visibleBlockIds filter
    this.macroFilterSelect.addEventListener("change", () => {
      const val = this.macroFilterSelect.value;
      const nextFilter: FilterMode = val === "first" || val === "empty" ? val : "all";
      if (!this.macroChart) {
        this.currentFilter = nextFilter;
        return;
      }
      const visibleBlockIds = this.computeVisibleBlockIds(this.currentDataset, nextFilter);
      void this.macroChart.update({ options: { visibleBlockIds } }).then((res) => {
        if (res.ok) {
          this.currentFilter = nextFilter;
        } else {
          this.macroFilterSelect.value = this.currentFilter;
        }
        this.refreshMacroDisplay();
        this.refreshCoreDetails();
      });
    });

    // Macro export buttons
    this.macroExportSvgBtn.addEventListener("click", () => {
      this.exportChartSvg(this.macroChart, this.currentMacroMode);
    });
    this.macroExportPngBtn.addEventListener("click", () => {
      void this.exportChartPng(this.macroChart, this.currentMacroMode);
    });

    // Density controls
    this.densityMetricSelect.addEventListener("change", () => {
      const nextMetric: DensityMetric =
        this.densityMetricSelect.value === "anchor-count" ? "anchor-count" : "feature-count";
      this.currentDensityMetric = nextMetric;
      if (!this.densityChart) return;
      void this.densityChart.update({ options: { metric: nextMetric } }).then(() => {
        this.refreshDensityDisplay();
      });
    });

    this.densityDisplaySelect.addEventListener("change", () => {
      const nextDisplay: DensityDisplayMode =
        this.densityDisplaySelect.value === "bars" ? "bars" : "heatmap";
      this.currentDensityDisplay = nextDisplay;
      if (!this.densityChart) return;
      void this.densityChart.update({ options: { displayMode: nextDisplay } }).then(() => {
        this.refreshDensityDisplay();
      });
    });

    this.densitySnapCheckbox.addEventListener("change", () => {
      this.currentDensitySnap = this.densitySnapCheckbox.checked;
      if (!this.densityChart) return;
      void this.densityChart
        .update({ options: { snapToBins: this.currentDensitySnap } })
        .then(() => this.refreshDensityDisplay());
    });

    this.densityClearBrushBtn.addEventListener("click", () => {
      if (!this.densityChart) return;
      this.densityChart.clearBrush();
      this.refreshDensityDisplay();
    });

    this.densityExportSvgBtn.addEventListener("click", () => {
      this.exportChartSvg(this.densityChart, "density");
    });
    this.densityExportPngBtn.addEventListener("click", () => {
      void this.exportChartPng(this.densityChart, "density");
    });

    // Micro controls
    this.microOneBestCheckbox.addEventListener("change", () => {
      this.currentOneBestHit = this.microOneBestCheckbox.checked;
      if (!this.microChart) return;
      const oneBestHit = this.getActiveOneBestHitOption();
      void this.microChart.update({ options: { oneBestHit } }).then((res) => {
        if (res.ok) {
          this.establishLink(false);
          this.pushLog(`micro oneBestHit -> ${this.currentOneBestHit ? "ON" : "OFF"}`);
        }
        this.refreshMicroDisplay();
      });
    });

    this.microScaleSelect.addEventListener("change", () => {
      const nextScale: MicroScaleMode =
        this.microScaleSelect.value === "shared" ? "shared" : "independent";
      this.currentMicroScale = nextScale;
      if (!this.microChart) return;
      void this.microChart.update({ options: { scaleMode: nextScale } }).then((res) => {
        if (res.ok) this.establishLink(false);
        this.refreshMicroDisplay();
      });
    });

    this.microGlyphSelect.addEventListener("change", () => {
      const nextGlyph: MicroGlyphKind = this.microGlyphSelect.value === "rect" ? "rect" : "arrow";
      this.currentMicroGlyph = nextGlyph;
      if (!this.microChart) return;
      void this.microChart.update({ options: { glyph: nextGlyph } }).then((res) => {
        if (res.ok) this.establishLink(false);
        this.refreshMicroDisplay();
      });
    });

    this.microZoomInBtn.addEventListener("click", () => {
      if (!this.microChart) return;
      const z = this.microChart.getZoom();
      this.microChart.setZoom({ scale: Math.min(z.maxScale, z.scale * 2) });
      this.refreshMicroDisplay();
    });

    this.microZoomOutBtn.addEventListener("click", () => {
      if (!this.microChart) return;
      const z = this.microChart.getZoom();
      this.microChart.setZoom({ scale: Math.max(z.minScale, z.scale / 2) });
      this.refreshMicroDisplay();
    });

    this.microZoomResetBtn.addEventListener("click", () => {
      if (!this.microChart) return;
      this.microChart.resetZoom();
      this.refreshMicroDisplay();
    });

    this.microExportSvgBtn.addEventListener("click", () => {
      this.exportChartSvg(this.microChart, "micro");
    });
    this.microExportPngBtn.addEventListener("click", () => {
      void this.exportChartPng(this.microChart, "micro");
    });

    // Dotplot controls
    this.dotplotColorSelect.addEventListener("change", () => {
      const val = this.dotplotColorSelect.value;
      const nextColorBy: DotplotColorBy =
        val === "orientation" || val === "score" ? val : "uniform";
      this.currentDotplotColorBy = nextColorBy;
      if (!this.dotplotChart) return;
      const scoreDefId = getPrimaryScoreDefinitionId(this.currentDataset);
      void this.dotplotChart
        .update({
          options: {
            colorBy: nextColorBy,
            scoreDefinitionId: nextColorBy === "score" ? scoreDefId : null,
          },
        })
        .then(() => this.refreshDotplotDisplay());
    });

    this.dotplotResetZoomBtn.addEventListener("click", () => {
      if (!this.dotplotChart) return;
      this.dotplotChart.resetZoom();
      this.refreshDotplotDisplay();
    });

    this.dotplotExportSvgBtn.addEventListener("click", () => {
      this.exportChartSvg(this.dotplotChart, "dotplot");
    });
    this.dotplotExportPngBtn.addEventListener("click", () => {
      void this.exportChartPng(this.dotplotChart, "dotplot");
    });
  }
}

if (typeof document !== "undefined" && document.querySelector('[data-demo-panel="macro"]')) {
  const workspace = new DemoWorkspace("arabidopsis-synteny");
  void workspace.mount();
}
