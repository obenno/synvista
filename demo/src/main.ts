import { prepareDataset, type PreparedDataset, type SyntenyDataset } from "@synvista/core";
import {
  createParallelChart,
  type BackendPreference,
  type ChartStatus,
  type ParallelChart,
} from "@synvista/browser";
import { formatCoreDetailReport } from "./details.js";
import {
  DEMO_SCENES,
  createInvalidUpdateProbe,
  createNextRevisionDataset,
  getDemoSceneById,
} from "./scenes.js";

type FilterMode = "all" | "first" | "empty";

interface DemoPanelConfig {
  readonly panelId: string;
  readonly label: string;
  readonly initialSceneId: string;
  readonly initialBackend: BackendPreference;
}

function formatStatusLine(status: ChartStatus): string {
  const emptyText = status.emptyLabel ?? "none";
  return [
    `state=${status.state}`,
    `requested=${status.requestedBackend}`,
    `active=${status.activeBackend ?? "none"}`,
    `dataset=${status.datasetId ?? "none"}`,
    `rev=${status.revision ?? "none"}`,
    `gen=${status.generation}`,
    `size=${status.width}x${status.height}@${status.dpr}x`,
    `eligible=${status.eligibleBlockCount}`,
    `empty=${emptyText}`,
  ].join(" | ");
}

function qualifiedSequenceKey(assemblyId: string, sequenceId: string): string {
  return `${assemblyId}\0${sequenceId}`;
}

function buildSequenceLabels(dataset: SyntenyDataset): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const seq of dataset.sequences) {
    if (seq.label) {
      labels[qualifiedSequenceKey(seq.assemblyId, seq.id)] = seq.label;
    }
  }
  return labels;
}

export class DemoChartPanel {
  private readonly root: HTMLElement;
  private readonly label: string;
  private readonly sceneSelect: HTMLSelectElement;
  private readonly backendSelect: HTMLSelectElement;
  private readonly filterSelect: HTMLSelectElement;
  private readonly revisionBtn: HTMLButtonElement;
  private readonly resizeBtn: HTMLButtonElement;
  private readonly invalidBtn: HTMLButtonElement;
  private readonly disposeBtn: HTMLButtonElement;
  private readonly sceneSummaryEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly frameEl: HTMLElement;
  private readonly chartHostEl: HTMLElement;
  private readonly coreDetailsEl: HTMLElement;
  private readonly diagnosticsEl: HTMLElement;

  private chart: ParallelChart | null = null;
  private mountSeq = 0;
  private readonly pendingPrepared = new Map<string, PreparedDataset>();
  private currentSceneId: string;
  private currentDataset: SyntenyDataset;
  private currentPrepared: PreparedDataset | null = null;
  private currentBackend: BackendPreference;
  private currentFilter: FilterMode = "all";
  private revisionStep = 1;
  private compactWidth = false;
  private readonly logLines: string[] = [];

  constructor(config: DemoPanelConfig) {
    const panel = document.querySelector<HTMLElement>(`[data-demo-panel="${config.panelId}"]`);
    if (!panel) {
      throw new Error(`Demo panel "${config.panelId}" not found.`);
    }
    this.root = panel;
    this.label = config.label;
    this.currentSceneId = config.initialSceneId;
    this.currentBackend = config.initialBackend;

    const initialScene = getDemoSceneById(config.initialSceneId) ?? DEMO_SCENES[0]!;
    this.currentDataset = initialScene.dataset;

    this.sceneSelect = this.requireEl<HTMLSelectElement>('[data-control="scene"]');
    this.backendSelect = this.requireEl<HTMLSelectElement>('[data-control="backend"]');
    this.filterSelect = this.requireEl<HTMLSelectElement>('[data-control="filter"]');
    this.revisionBtn = this.requireEl<HTMLButtonElement>('[data-control="revision"]');
    this.resizeBtn = this.requireEl<HTMLButtonElement>('[data-control="resize"]');
    this.invalidBtn = this.requireEl<HTMLButtonElement>('[data-control="invalid-update"]');
    this.disposeBtn = this.requireEl<HTMLButtonElement>('[data-control="dispose-toggle"]');
    this.sceneSummaryEl = this.requireEl<HTMLElement>('[data-output="scene-summary"]');
    this.statusEl = this.requireEl<HTMLElement>('[data-output="status"]');
    this.frameEl = this.requireEl<HTMLElement>('[data-output="chart-frame"]');
    this.chartHostEl = this.requireEl<HTMLElement>('[data-output="chart-host"]');
    this.coreDetailsEl = this.requireEl<HTMLElement>('[data-output="core-details"]');
    this.diagnosticsEl = this.requireEl<HTMLElement>('[data-output="diagnostics"]');

    this.populateSceneOptions();
    this.sceneSelect.value = this.currentSceneId;
    this.backendSelect.value = this.currentBackend;
    this.bindControls();
  }

  private requireEl<T extends Element>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing demo element "${selector}" in panel.`);
    }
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
    if (this.logLines.length > 14) {
      this.logLines.length = 14;
    }
    this.diagnosticsEl.textContent = this.logLines.join("\n");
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

  private adoptPendingPrepared(datasetId: string | null, revision: string | null): void {
    if (!datasetId || !revision) return;
    const key = `${datasetId}\0${revision}`;
    const pending = this.pendingPrepared.get(key);
    if (pending) {
      this.currentPrepared = pending;
    }
  }

  private refreshCoreDetails(): void {
    if (!this.currentPrepared) {
      this.coreDetailsEl.textContent = "No valid prepared dataset.";
      return;
    }
    const sel = this.chart ? this.chart.getSelection() : null;
    this.coreDetailsEl.textContent = formatCoreDetailReport(
      this.currentPrepared,
      sel ? sel.blockId : null,
    );
  }

  private syncStatusDisplay(): void {
    if (!this.chart) {
      this.statusEl.textContent = "state=unmounted";
      return;
    }
    this.statusEl.textContent = formatStatusLine(this.chart.getStatus());
  }

  private updateDisposeButtonLabel(): void {
    const disposed = !this.chart || this.chart.getStatus().state === "disposed";
    this.disposeBtn.textContent = disposed ? "Recreate Chart" : "Dispose Chart";
  }

  async mount(): Promise<void> {
    const mySeq = ++this.mountSeq;
    if (this.chart && this.chart.getStatus().state !== "disposed") {
      this.chart.dispose();
    }
    this.chart = null;

    const scene = getDemoSceneById(this.currentSceneId) ?? DEMO_SCENES[0]!;
    this.sceneSummaryEl.textContent = scene.summary;

    const preparedResult = prepareDataset(this.currentDataset);
    if (!preparedResult.ok) {
      this.currentPrepared = null;
      this.pushLog(
        `prepareDataset failed: ${preparedResult.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`,
      );
      this.refreshCoreDetails();
      return;
    }
    this.currentPrepared = preparedResult.value;

    const chartWidth = this.compactWidth ? 460 : 640;
    this.frameEl.style.maxWidth = `${chartWidth + 14}px`;
    this.chartHostEl.style.width = `${chartWidth}px`;

    const res = await createParallelChart(this.chartHostEl, {
      dataset: this.currentPrepared,
      label: this.label,
      height: 300,
      autoSize: true,
      visibleBlockIds: this.computeVisibleBlockIds(this.currentDataset),
      backend: this.currentBackend,
      sequenceLabels: buildSequenceLabels(this.currentDataset),
    });

    if (mySeq !== this.mountSeq) {
      if (res.ok) {
        res.value.dispose();
      }
      return;
    }

    if (!res.ok) {
      this.chart = null;
      const diagText = res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ");
      this.statusEl.textContent = `state=init-error | ${diagText}`;
      this.pushLog(`createParallelChart failed: ${diagText}`);
      this.updateDisposeButtonLabel();
      return;
    }

    this.chart = res.value;
    this.subscribeChart(this.chart);
    this.syncStatusDisplay();
    this.refreshCoreDetails();
    this.updateDisposeButtonLabel();

    if (res.diagnostics.length > 0) {
      for (const diag of res.diagnostics) {
        this.pushLog(`init-diagnostic [${diag.severity}] ${diag.code}: ${diag.message}`);
      }
    } else {
      const st = this.chart.getStatus();
      this.pushLog(
        `mounted instance=${st.instanceId} backend=${st.activeBackend ?? "none"} scene=${this.currentSceneId}`,
      );
    }
  }

  private subscribeChart(chart: ParallelChart): void {
    chart.on("selectionchange", (ev) => {
      this.adoptPendingPrepared(ev.datasetId, ev.revision);
      this.pushLog(
        `selectionchange reason=${ev.reason} block=${ev.blockId ?? "null"} rev=${ev.revision}`,
      );
      this.refreshCoreDetails();
    });
    chart.on("statuschange", (ev) => {
      this.adoptPendingPrepared(ev.status.datasetId, ev.status.revision);
      this.statusEl.textContent = formatStatusLine(ev.status);
      this.pushLog(
        `statuschange reason=${ev.reason} state=${ev.status.state} backend=${ev.status.activeBackend ?? "none"}`,
      );
    });
    chart.on("diagnostic", (diag) => {
      this.pushLog(`diagnostic [${diag.severity}] ${diag.code}: ${diag.message}`);
    });
  }

  private bindControls(): void {
    this.sceneSelect.addEventListener("change", () => {
      const nextScene = getDemoSceneById(this.sceneSelect.value);
      if (!nextScene) return;

      if (!this.chart || this.chart.getStatus().state === "disposed") {
        this.currentSceneId = nextScene.id;
        this.currentDataset = nextScene.dataset;
        this.revisionStep = 1;
        this.currentFilter = "all";
        this.filterSelect.value = "all";
        this.sceneSummaryEl.textContent = nextScene.summary;
        void this.mount();
        return;
      }

      const prep = prepareDataset(nextScene.dataset);
      if (!prep.ok) {
        this.sceneSelect.value = this.currentSceneId;
        this.pushLog(`scene prepare failed: ${prep.diagnostics.map((d) => d.code).join(", ")}`);
        return;
      }
      const pendingKey = `${prep.value.datasetId}\0${prep.value.revision}`;
      this.pendingPrepared.set(pendingKey, prep.value);
      void this.chart
        .update({
          dataset: prep.value,
          options: {
            visibleBlockIds: null,
            sequenceLabels: buildSequenceLabels(nextScene.dataset),
          },
        })
        .then((res) => {
          this.pendingPrepared.delete(pendingKey);
          if (res.ok) {
            this.currentSceneId = nextScene.id;
            this.currentDataset = nextScene.dataset;
            this.revisionStep = 1;
            this.currentFilter = "all";
            this.filterSelect.value = "all";
            this.sceneSummaryEl.textContent = nextScene.summary;
            this.currentPrepared = prep.value;
          } else {
            this.sceneSelect.value = this.currentSceneId;
            this.pushLog(
              `scene update rejected: ${res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`,
            );
          }
          this.syncStatusDisplay();
          this.refreshCoreDetails();
        });
    });

    this.backendSelect.addEventListener("change", () => {
      const nextBackend = this.backendSelect.value === "canvas" ? "canvas" : "auto";
      this.currentBackend = nextBackend;
      void this.mount();
    });

    this.filterSelect.addEventListener("change", () => {
      const val = this.filterSelect.value;
      const nextFilter: FilterMode = val === "first" || val === "empty" ? val : "all";
      if (!this.chart || this.chart.getStatus().state === "disposed") {
        this.currentFilter = nextFilter;
        return;
      }

      const visibleBlockIds = this.computeVisibleBlockIds(this.currentDataset, nextFilter);
      void this.chart.update({ options: { visibleBlockIds } }).then((res) => {
        if (res.ok) {
          this.currentFilter = nextFilter;
        } else {
          this.filterSelect.value = this.currentFilter;
          this.pushLog(
            `filter update rejected: ${res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`,
          );
        }
        this.syncStatusDisplay();
        this.refreshCoreDetails();
      });
    });

    this.revisionBtn.addEventListener("click", () => {
      if (!this.chart || this.chart.getStatus().state === "disposed") {
        this.pushLog("revision update ignored: chart is disposed");
        return;
      }
      const nextStep = this.revisionStep + 1;
      const baseScene = getDemoSceneById(this.currentSceneId) ?? DEMO_SCENES[0]!;
      const nextDataset = createNextRevisionDataset(baseScene.dataset, nextStep);
      const prep = prepareDataset(nextDataset);
      if (!prep.ok) {
        this.pushLog(`revision prepare failed: ${prep.diagnostics.map((d) => d.code).join(", ")}`);
        return;
      }
      const pendingKey = `${prep.value.datasetId}\0${prep.value.revision}`;
      this.pendingPrepared.set(pendingKey, prep.value);
      void this.chart.update({ dataset: prep.value }).then((res) => {
        this.pendingPrepared.delete(pendingKey);
        if (res.ok) {
          this.revisionStep = nextStep;
          this.currentDataset = nextDataset;
          this.currentPrepared = prep.value;
          this.pushLog(`revision updated -> ${prep.value.revision}`);
        } else {
          this.pushLog(
            `revision update rejected: ${res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`,
          );
        }
        this.syncStatusDisplay();
        this.refreshCoreDetails();
      });
    });

    this.resizeBtn.addEventListener("click", () => {
      if (!this.chart || this.chart.getStatus().state === "disposed") {
        this.pushLog("resize ignored: chart is disposed");
        return;
      }
      this.compactWidth = !this.compactWidth;
      const nextWidth = this.compactWidth ? 460 : 640;
      this.frameEl.style.maxWidth = `${nextWidth + 14}px`;
      this.chartHostEl.style.width = `${nextWidth}px`;
      const res = this.chart.resize();
      if (res.ok) {
        this.pushLog(`resized chart width=${res.value.width}px`);
      } else {
        this.pushLog(`resize failed: ${res.diagnostics.map((d) => d.code).join(", ")}`);
      }
      this.syncStatusDisplay();
      this.refreshCoreDetails();
    });

    this.invalidBtn.addEventListener("click", () => {
      if (!this.chart || this.chart.getStatus().state === "disposed") {
        this.pushLog("invalid update skipped: chart is disposed");
        return;
      }
      const probe = createInvalidUpdateProbe();
      void this.chart.update(probe).then((res) => {
        if (!res.ok) {
          const summary = res.diagnostics.map((d) => `${d.code}: ${d.message}`).join(" | ");
          this.pushLog(`invalid update rejected (state preserved): ${summary}`);
        }
        this.syncStatusDisplay();
        this.refreshCoreDetails();
      });
    });

    this.disposeBtn.addEventListener("click", () => {
      if (this.chart && this.chart.getStatus().state !== "disposed") {
        this.mountSeq++;
        this.chart.dispose();
        this.syncStatusDisplay();
        this.refreshCoreDetails();
        this.updateDisposeButtonLabel();
        this.pushLog(`disposed chart instance=${this.chart.instanceId}`);
      } else {
        void this.mount();
      }
    });
  }
}

async function bootstrapDemo(): Promise<void> {
  const panelA = new DemoChartPanel({
    panelId: "a",
    label: "Chart A — Primary Reference & S2 Fixtures",
    initialSceneId: "reference-reverse",
    initialBackend: "auto",
  });
  const panelB = new DemoChartPanel({
    panelId: "b",
    label: "Chart B — Independent Secondary Instance",
    initialSceneId: "synthetic-mixed",
    initialBackend: "canvas",
  });

  await Promise.all([panelA.mount(), panelB.mount()]);
}

if (typeof document !== "undefined" && document.querySelector('[data-demo-panel="a"]')) {
  void bootstrapDemo();
}
