import { existsSync, readFileSync } from "node:fs";
import type { ReadonlyDataset } from "@axonflux/synvista-core";

export type StandaloneHtmlView =
  "parallel" | "circular" | "density" | "micro" | "dotplot" | "linked";

export type StandaloneHtmlBackend = "auto" | "canvas";

export interface StandaloneHtmlInput {
  readonly dataset: ReadonlyDataset;
  readonly view: StandaloneHtmlView;
  readonly width: number;
  readonly height: number;
  readonly title?: string;
  readonly description?: string;
  readonly backend?: StandaloneHtmlBackend;
  readonly options?: Readonly<Record<string, unknown>>;
  readonly svgOptions?: Readonly<Record<string, unknown>>;
}

const VIEW_LABELS: Readonly<Record<StandaloneHtmlView, string>> = {
  parallel: "Parallel Macrosynteny",
  circular: "Circular Macrosynteny",
  density: "Synteny Density",
  micro: "Microsynteny",
  dotplot: "Synteny Dotplot",
  linked: "Linked Synteny Explorer",
};

let cachedBrowserBundle: string | null = null;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function escapeInlineScript(script: string): string {
  return script.replace(/<\/(script)/gi, "<\\/$1");
}

export function loadBrowserBundle(): string {
  if (cachedBrowserBundle !== null) {
    return cachedBrowserBundle;
  }
  const candidates = [
    new URL("./assets/synvista-browser.js", import.meta.url),
    new URL("../dist/assets/synvista-browser.js", import.meta.url),
  ];
  for (const url of candidates) {
    if (existsSync(url)) {
      cachedBrowserBundle = readFileSync(url, "utf8");
      return cachedBrowserBundle;
    }
  }
  throw new Error(
    "Missing embedded SynVista browser bundle (dist/assets/synvista-browser.js). Rebuild the package before rendering standalone HTML.",
  );
}

function renderSinglePanelBody(view: Exclude<StandaloneHtmlView, "linked">): string {
  const controls: string[] = [];
  if (view === "parallel" || view === "circular") {
    controls.push(
      `<div class="sv-group" role="group" aria-label="Macrosynteny layout">` +
        `<button type="button" class="sv-btn" data-action="layout" data-layout="parallel" aria-pressed="${view === "parallel" ? "true" : "false"}">Parallel</button>` +
        `<button type="button" class="sv-btn" data-action="layout" data-layout="circular" aria-pressed="${view === "circular" ? "true" : "false"}">Circular</button>` +
        `</div>`,
    );
  }
  if (view === "density") {
    controls.push(
      `<div class="sv-group" role="group" aria-label="Density metric">` +
        `<button type="button" class="sv-btn" data-action="metric" data-metric="feature-count" aria-pressed="true">Genes</button>` +
        `<button type="button" class="sv-btn" data-action="metric" data-metric="anchor-count" aria-pressed="false">Anchor pairs</button>` +
        `</div>` +
        `<button type="button" class="sv-btn" data-action="clear-brush">Clear brush</button>`,
    );
  }
  if (view === "dotplot") {
    controls.push(
      `<button type="button" class="sv-btn" data-action="reset-zoom">Reset zoom</button>`,
    );
  }
  controls.push(
    `<div class="sv-group" role="group" aria-label="Export figure">` +
      `<button type="button" class="sv-btn" data-action="export-svg" data-panel="main">Save SVG</button>` +
      `<button type="button" class="sv-btn" data-action="export-png" data-panel="main">Save PNG</button>` +
      `</div>`,
  );

  return [
    `    <section class="sv-panel" data-panel-root="main">`,
    `      <div class="sv-panel-bar">`,
    `        <span class="sv-panel-title" id="synvista-view-label">${escapeHtml(VIEW_LABELS[view])}</span>`,
    `        <div class="sv-controls">${controls.join("")}</div>`,
    `      </div>`,
    `      <div class="plot" id="synvista-chart-main"></div>`,
    `    </section>`,
  ].join("\n");
}

function renderLinkedPanelsBody(): string {
  return [
    `    <section class="sv-panel" data-panel-root="macro">`,
    `      <div class="sv-panel-bar">`,
    `        <span class="sv-panel-title">Parallel Macrosynteny</span>`,
    `        <div class="sv-controls">`,
    `          <div class="sv-group" role="group" aria-label="Export macrosynteny">`,
    `            <button type="button" class="sv-btn" data-action="export-svg" data-panel="macro">Save SVG</button>`,
    `            <button type="button" class="sv-btn" data-action="export-png" data-panel="macro">Save PNG</button>`,
    `          </div>`,
    `        </div>`,
    `      </div>`,
    `      <div class="plot" id="synvista-chart-macro"></div>`,
    `    </section>`,
    `    <section class="sv-panel" data-panel-root="density">`,
    `      <div class="sv-panel-bar">`,
    `        <span class="sv-panel-title">Synteny Density</span>`,
    `        <div class="sv-controls">`,
    `          <div class="sv-group" role="group" aria-label="Density metric">`,
    `            <button type="button" class="sv-btn" data-action="metric" data-metric="feature-count" aria-pressed="true">Genes</button>`,
    `            <button type="button" class="sv-btn" data-action="metric" data-metric="anchor-count" aria-pressed="false">Anchor pairs</button>`,
    `          </div>`,
    `          <button type="button" class="sv-btn" data-action="clear-brush">Clear brush</button>`,
    `          <div class="sv-group" role="group" aria-label="Export density">`,
    `            <button type="button" class="sv-btn" data-action="export-svg" data-panel="density">Save SVG</button>`,
    `            <button type="button" class="sv-btn" data-action="export-png" data-panel="density">Save PNG</button>`,
    `          </div>`,
    `        </div>`,
    `      </div>`,
    `      <div class="plot" id="synvista-chart-density"></div>`,
    `    </section>`,
    `    <section class="sv-panel" data-panel-root="micro">`,
    `      <div class="sv-panel-bar">`,
    `        <span class="sv-panel-title">Microsynteny</span>`,
    `        <div class="sv-controls">`,
    `          <div class="sv-group" role="group" aria-label="Export microsynteny">`,
    `            <button type="button" class="sv-btn" data-action="export-svg" data-panel="micro">Save SVG</button>`,
    `            <button type="button" class="sv-btn" data-action="export-png" data-panel="micro">Save PNG</button>`,
    `          </div>`,
    `        </div>`,
    `      </div>`,
    `      <div class="plot" id="synvista-chart-micro"></div>`,
    `    </section>`,
  ].join("\n");
}

function buildRuntimeScript(): string {
  return `(function () {
  "use strict";

  var PARALLEL_KEYS = [
    "visibleBlockIds", "colors", "opacity", "horizontalPadding", "verticalPadding",
    "topPadding", "bottomPadding", "gap", "trackHeight", "trackCornerRadius",
    "trackStrokeWidth", "trackOpacity", "hitTolerance", "subpixelOutlineWidth", "sequenceLabels",
    "showControls", "showSummary", "showExtentBasis"
  ];
  var CIRCULAR_KEYS = [
    "arcAllocation", "padding", "ringThickness", "gapAngle", "roleGapAngle", "startAngle",
    "tickTargetCount", "visibleBlockIds", "querySequenceIds", "subjectSequenceIds", "colors",
    "opacity", "trackHeight", "gap", "trackCornerRadius", "trackStrokeWidth", "trackOpacity",
    "hitTolerance", "subpixelOutlineWidth", "sequenceLabels", "showControls", "showSummary",
    "showExtentBasis"
  ];
  var DENSITY_KEYS = [
    "side", "sequence", "region", "regionMode", "pairedRegion", "pairedRegionMode", "pairIds",
    "metric", "displayMode", "binning", "snapToBins", "initialBrush", "colors", "brushOpacity",
    "horizontalPadding", "topPadding", "bottomPadding", "axisHeight", "tickTargetCount",
    "barGap", "sequenceLabels", "showControls", "showSummary"
  ];
  var MICRO_KEYS = [
    "queryRegion", "subjectRegion", "regionMode", "pairIds", "oneBestHit", "scaleMode",
    "domainPaddingFraction", "glyph", "minArrowWidth", "trackHeight", "opacity", "hitTolerance",
    "subpixelOutlineWidth", "horizontalPadding", "topPadding", "bottomPadding", "tickTargetCount",
    "zoomExtent", "colors", "sequenceLabels", "showControls", "showSummary"
  ];
  var DOTPLOT_KEYS = [
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "pointRadius", "opacity",
    "hitTolerance", "xDomain", "yDomain", "querySequenceIds", "subjectSequenceIds", "sourceId",
    "tag", "blockIds", "inBlockOnly", "oneBestHit", "colorBy", "scoreDefinitionId", "scoreRange",
    "colors", "sequenceLabels", "showControls", "showSummary", "labelRotation"
  ];

  var alertEl = document.getElementById("synvista-alert");
  var backendEl = document.getElementById("synvista-backend");
  var viewLabelEl = document.getElementById("synvista-view-label");
  var payloadEl = document.getElementById("synvista-payload");

  function showAlert(message) {
    if (!alertEl) return;
    alertEl.textContent = String(message || "An unexpected SynVista error occurred.");
    alertEl.hidden = false;
  }

  function clearAlert() {
    if (!alertEl) return;
    alertEl.textContent = "";
    alertEl.hidden = true;
  }

  function formatDiag(diags, fallback) {
    if (Array.isArray(diags) && diags.length > 0 && diags[0] && diags[0].message) {
      return diags[0].message;
    }
    return fallback;
  }

  function pick(obj, keys) {
    var out = {};
    if (!obj || typeof obj !== "object") return out;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined) {
        out[k] = obj[k];
      }
    }
    return out;
  }

  function safeFilePart(value) {
    return String(value || "synvista")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "synvista";
  }

  function setBackendBadge(status) {
    if (!backendEl || !status) return;
    var active = status.activeBackend || status.requestedBackend || "auto";
    backendEl.textContent = "Backend: " + active;
  }

  function setMetricButtons(metric) {
    var buttons = document.querySelectorAll('button[data-action="metric"]');
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      btn.setAttribute("aria-pressed", btn.getAttribute("data-metric") === metric ? "true" : "false");
    }
  }

  function setLayoutButtons(layout) {
    var buttons = document.querySelectorAll('button[data-action="layout"]');
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      btn.setAttribute("aria-pressed", btn.getAttribute("data-layout") === layout ? "true" : "false");
    }
    if (viewLabelEl) {
      viewLabelEl.textContent = layout === "circular" ? "Circular Macrosynteny" : "Parallel Macrosynteny";
    }
  }

  var SV = globalThis.SynVistaBrowser;
  if (!SV) {
    showAlert("SynVistaBrowser runtime failed to load.");
    return;
  }

  var payload;
  try {
    payload = JSON.parse(payloadEl ? payloadEl.textContent || "{}" : "{}");
  } catch (err) {
    showAlert("Failed to parse embedded SynVista payload: " + (err && err.message ? err.message : String(err)));
    return;
  }

  var prep = SV.prepareDataset(payload.dataset);
  if (!prep.ok) {
    showAlert(formatDiag(prep.diagnostics, "Embedded SynVista dataset failed validation."));
    return;
  }
  var prepared = prep.value;
  var opts = payload.options && typeof payload.options === "object" ? payload.options : {};
  var svgOpts = payload.svgOptions && typeof payload.svgOptions === "object" ? payload.svgOptions : {};
  var backend = payload.backend === "canvas" ? "canvas" : "auto";
  var datasetId = prepared.datasetId || "synvista";

  function deriveDefaultMicroQueryRegion(ds) {
    var summary = SV.summarizeDataset(ds);
    for (var i = 0; i < summary.query.length; i++) {
      var seq = summary.query[i];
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

  var mountGen = 0;
  var charts = { main: null, macro: null, density: null, micro: null };
  var activeLink = null;
  var activeSingleView = payload.view;
  var activeMacroSelection = typeof opts.selectedBlockId === "string" ? opts.selectedBlockId : null;
  var currentDensityMetric = opts.metric === "anchor-count" ? "anchor-count" : "feature-count";

  function disposeAll() {
    mountGen += 1;
    if (activeLink) {
      try { activeLink.dispose(); } catch (_) {}
      activeLink = null;
    }
    var keys = ["main", "macro", "density", "micro"];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (charts[k]) {
        try { charts[k].dispose(); } catch (_) {}
        charts[k] = null;
      }
    }
    var ids = ["synvista-chart-main", "synvista-chart-macro", "synvista-chart-density", "synvista-chart-micro"];
    for (var j = 0; j < ids.length; j++) {
      var el = document.getElementById(ids[j]);
      if (el) el.replaceChildren();
    }
  }

  function exportSvgFor(panelKey) {
    var chart = charts[panelKey];
    if (!chart) return;
    clearAlert();
    var viewName = panelKey === "main" ? activeSingleView : panelKey;
    var res = chart.exportSvg(svgOpts);
    if (!res.ok) {
      showAlert(formatDiag(res.diagnostics, "SVG export failed."));
      return;
    }
    var dl = SV.downloadBlob(
      res.value.svg,
      safeFilePart(datasetId) + "-" + viewName + ".svg",
      "image/svg+xml;charset=utf-8"
    );
    if (!dl.ok) {
      showAlert(formatDiag(dl.diagnostics, "SVG download failed."));
    }
  }

  async function exportPngFor(panelKey) {
    var chart = charts[panelKey];
    if (!chart) return;
    clearAlert();
    var viewName = panelKey === "main" ? activeSingleView : panelKey;
    var res = await chart.exportPng({ scale: 2 });
    if (!res.ok) {
      showAlert(formatDiag(res.diagnostics, "PNG export failed."));
      return;
    }
    var dl = SV.downloadBlob(
      res.value.blob,
      safeFilePart(datasetId) + "-" + viewName + ".png",
      "image/png"
    );
    if (!dl.ok) {
      showAlert(formatDiag(dl.diagnostics, "PNG download failed."));
    }
  }

  async function mountSingle(view, selectedBlockId) {
    disposeAll();
    clearAlert();
    var gen = mountGen;
    var host = document.getElementById("synvista-chart-main");
    if (!host) {
      showAlert("Missing chart container.");
      return;
    }
    activeSingleView = view;
    if (view === "parallel" || view === "circular") {
      setLayoutButtons(view);
    }
    if (view === "density") {
      setMetricButtons(currentDensityMetric);
    }

    var res;
    if (view === "parallel") {
      res = await SV.createParallelChart(host, Object.assign(pick(opts, PARALLEL_KEYS), {
        dataset: prepared,
        label: payload.title || "Parallel macrosynteny",
        height: payload.height,
        autoSize: true,
        backend: backend,
      }));
    } else if (view === "circular") {
      res = await SV.createCircularChart(host, Object.assign(pick(opts, CIRCULAR_KEYS), {
        dataset: prepared,
        label: payload.title || "Circular macrosynteny",
        height: payload.height,
        autoSize: true,
        backend: backend,
      }));
    } else if (view === "density") {
      res = await SV.createDensityChart(host, Object.assign(pick(opts, DENSITY_KEYS), {
        dataset: prepared,
        label: payload.title || "Synteny density",
        height: payload.height,
        metric: currentDensityMetric,
        autoSize: true,
        backend: backend,
      }));
    } else if (view === "micro") {
      var microOpts = pick(opts, MICRO_KEYS);
      if (!microOpts.queryRegion) {
        var derived = deriveDefaultMicroQueryRegion(prepared);
        if (!derived) {
          showAlert("Dataset has no query sequence with a positive displayDomain for microsynteny.");
          return;
        }
        microOpts.queryRegion = derived;
      }
      res = await SV.createMicroChart(host, Object.assign(microOpts, {
        dataset: prepared,
        label: payload.title || "Microsynteny",
        height: payload.height,
        autoSize: true,
        backend: backend,
      }));
    } else if (view === "dotplot") {
      res = await SV.createDotplotChart(host, Object.assign(pick(opts, DOTPLOT_KEYS), {
        dataset: prepared,
        label: payload.title || "Synteny dotplot",
        height: payload.height,
        autoSize: true,
        backend: backend,
      }));
    } else {
      showAlert("Unsupported view: " + String(view));
      return;
    }

    if (gen !== mountGen) {
      if (res && res.ok) res.value.dispose();
      return;
    }
    if (!res.ok) {
      showAlert(formatDiag(res.diagnostics, "Chart initialization failed."));
      return;
    }

    charts.main = res.value;
    setBackendBadge(charts.main.getStatus());
    charts.main.on("statuschange", function (ev) {
      setBackendBadge(ev.status);
    });
    if ((view === "parallel" || view === "circular") && typeof selectedBlockId === "string" && selectedBlockId.length > 0) {
      var selRes = charts.main.selectBlock(selectedBlockId);
      if (selRes.ok) {
        activeMacroSelection = selectedBlockId;
      }
    }
  }

  async function mountLinked() {
    disposeAll();
    clearAlert();
    var gen = mountGen;
    var macroHost = document.getElementById("synvista-chart-macro");
    var densityHost = document.getElementById("synvista-chart-density");
    var microHost = document.getElementById("synvista-chart-micro");
    if (!macroHost || !densityHost || !microHost) {
      showAlert("Missing linked chart containers.");
      return;
    }

    var blocks = SV.listBlocks(prepared);
    var initialBlockId = activeMacroSelection || (blocks.length > 0 ? blocks[0].id : null);
    var initialQueryRegion = null;
    if (initialBlockId) {
      var blkSel = SV.selectBlock(prepared, initialBlockId);
      if (blkSel.ok) {
        initialQueryRegion = {
          sequence: blkSel.value.block.query.sequence,
          start: blkSel.value.block.query.start,
          end: blkSel.value.block.query.end,
        };
      }
    }
    if (!initialQueryRegion) {
      initialQueryRegion = deriveDefaultMicroQueryRegion(prepared);
    }
    if (!initialQueryRegion) {
      showAlert("Dataset has no query sequence with a positive displayDomain for linked microsynteny.");
      return;
    }

    var densitySide = opts.side === "subject" ? "subject" : "query";
    setMetricButtons(currentDensityMetric);

    var macroOpts = Object.assign(pick(opts, PARALLEL_KEYS), {
      dataset: prepared,
      label: "Parallel macrosynteny",
      height: 320,
      autoSize: true,
      backend: backend,
    });
    var densityOpts = Object.assign(pick(opts, DENSITY_KEYS), {
      dataset: prepared,
      label: "Synteny density",
      height: 120,
      side: densitySide,
      metric: currentDensityMetric,
      displayMode: opts.displayMode === "bars" ? "bars" : "heatmap",
      binning: opts.binning || { mode: "auto" },
      autoSize: true,
      backend: backend,
    });
    var microOpts = Object.assign(pick(opts, MICRO_KEYS), {
      dataset: prepared,
      label: "Microsynteny",
      height: 280,
      queryRegion: initialQueryRegion,
      autoSize: true,
      backend: backend,
    });

    var results = await Promise.all([
      SV.createParallelChart(macroHost, macroOpts),
      SV.createDensityChart(densityHost, densityOpts),
      SV.createMicroChart(microHost, microOpts),
    ]);

    if (gen !== mountGen) {
      for (var i = 0; i < results.length; i++) {
        if (results[i] && results[i].ok) results[i].value.dispose();
      }
      return;
    }

    for (var j = 0; j < results.length; j++) {
      if (!results[j].ok) {
        for (var k = 0; k < results.length; k++) {
          if (results[k] && results[k].ok) results[k].value.dispose();
        }
        showAlert(formatDiag(results[j].diagnostics, "Linked chart initialization failed."));
        return;
      }
    }

    charts.macro = results[0].value;
    charts.density = results[1].value;
    charts.micro = results[2].value;
    setBackendBadge(charts.macro.getStatus());
    charts.macro.on("statuschange", function (ev) {
      setBackendBadge(ev.status);
    });

    activeLink = SV.linkMacroDensityMicro({
      macro: charts.macro,
      density: charts.density,
      micro: charts.micro,
      dataset: prepared,
      densitySide: densitySide,
      onDiagnostic: function (diag) {
        showAlert(diag && diag.message ? diag.message : "Cross-view link diagnostic.");
      },
    });

    if (initialBlockId) {
      var sel = charts.macro.selectBlock(initialBlockId);
      if (sel.ok) {
        activeMacroSelection = initialBlockId;
      }
    }
  }

  function mount() {
    if (payload.view === "linked") {
      return mountLinked();
    }
    return mountSingle(activeSingleView, activeMacroSelection);
  }

  document.addEventListener("click", function (ev) {
    var target = ev.target;
    if (!target || typeof target.closest !== "function") return;
    var btn = target.closest("button[data-action]");
    if (!btn) return;
    var action = btn.getAttribute("data-action");
    if (action === "export-svg") {
      exportSvgFor(btn.getAttribute("data-panel") || "main");
    } else if (action === "export-png") {
      void exportPngFor(btn.getAttribute("data-panel") || "main");
    } else if (action === "layout") {
      var nextLayout = btn.getAttribute("data-layout");
      if ((nextLayout === "parallel" || nextLayout === "circular") && nextLayout !== activeSingleView) {
        var prevSel = charts.main && typeof charts.main.getSelection === "function"
          ? charts.main.getSelection()
          : null;
        activeMacroSelection = prevSel && prevSel.blockId ? prevSel.blockId : activeMacroSelection;
        void mountSingle(nextLayout, activeMacroSelection);
      }
    } else if (action === "metric") {
      var nextMetric = btn.getAttribute("data-metric");
      var densityChart = payload.view === "linked" ? charts.density : charts.main;
      if ((nextMetric === "feature-count" || nextMetric === "anchor-count") && densityChart) {
        currentDensityMetric = nextMetric;
        setMetricButtons(nextMetric);
        void densityChart.update({ options: { metric: nextMetric } }).then(function (u) {
          if (u && !u.ok) {
            showAlert(formatDiag(u.diagnostics, "Failed to switch density metric."));
          }
        });
      }
    } else if (action === "clear-brush") {
      var dChart = payload.view === "linked" ? charts.density : charts.main;
      if (dChart && typeof dChart.clearBrush === "function") {
        dChart.clearBrush();
      }
    } else if (action === "reset-zoom") {
      if (charts.main && typeof charts.main.resetZoom === "function") {
        charts.main.resetZoom();
      }
    }
  });

  window.addEventListener("pagehide", function () {
    disposeAll();
  });

  window.addEventListener("pageshow", function (ev) {
    if (ev && ev.persisted) {
      void mount();
    }
  });

  void mount();
})();`;
}

export function serializeStandaloneHtml(input: StandaloneHtmlInput): string {
  const titleText =
    input.title !== undefined && input.title.trim().length > 0
      ? input.title
      : `${input.dataset.datasetId} — ${VIEW_LABELS[input.view]}`;
  const descriptionText =
    input.description !== undefined && input.description.trim().length > 0
      ? input.description
      : undefined;
  const backend: StandaloneHtmlBackend = input.backend ?? "auto";
  const maxWidth = Math.max(Math.round(input.width) + 48, 960);

  const payload = {
    view: input.view,
    width: input.width,
    height: input.height,
    title: titleText,
    backend,
    options: input.options ?? {},
    svgOptions: input.svgOptions ?? {},
    dataset: input.dataset,
  };

  const bundleScript = escapeInlineScript(loadBrowserBundle());
  const payloadJson = escapeJsonForScript(payload);
  const bodyPanels =
    input.view === "linked" ? renderLinkedPanelsBody() : renderSinglePanelBody(input.view);

  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <title>${escapeHtml(titleText)}</title>`,
    "  <style>",
    "    :root {",
    "      color-scheme: light;",
    '      --sv-font: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;',
    "      --sv-bg: #f8fafc;",
    "      --sv-surface: #ffffff;",
    "      --sv-border: #cbd5e1;",
    "      --sv-text: #0f172a;",
    "      --sv-muted: #475569;",
    "      --sv-accent: #1d4ed8;",
    "      --sv-accent-bg: #eff6ff;",
    "    }",
    "    * { box-sizing: border-box; }",
    "    body {",
    "      margin: 0;",
    "      font-family: var(--sv-font);",
    "      background: var(--sv-bg);",
    "      color: var(--sv-text);",
    "      line-height: 1.45;",
    "    }",
    "    .sv-shell {",
    `      max-width: ${maxWidth}px;`,
    "      margin: 0 auto;",
    "      padding: 16px 20px 28px;",
    "    }",
    "    .sv-header {",
    "      display: flex;",
    "      flex-wrap: wrap;",
    "      align-items: baseline;",
    "      justify-content: space-between;",
    "      gap: 8px 16px;",
    "      margin-bottom: 12px;",
    "    }",
    "    .sv-heading h1 {",
    "      margin: 0;",
    "      font-size: 1.25rem;",
    "      font-weight: 650;",
    "    }",
    "    .sv-desc {",
    "      margin: 4px 0 0;",
    "      font-size: 0.9rem;",
    "      color: var(--sv-muted);",
    "    }",
    "    .sv-meta {",
    "      display: flex;",
    "      flex-wrap: wrap;",
    "      gap: 6px;",
    "      font-size: 0.8rem;",
    "      color: var(--sv-muted);",
    "    }",
    "    .sv-pill {",
    "      background: var(--sv-surface);",
    "      border: 1px solid var(--sv-border);",
    "      border-radius: 999px;",
    "      padding: 2px 10px;",
    "      white-space: nowrap;",
    "    }",
    "    .sv-alert {",
    "      margin: 0 0 12px;",
    "      padding: 10px 14px;",
    "      border-radius: 8px;",
    "      border: 1px solid #fca5a5;",
    "      background: #fef2f2;",
    "      color: #991b1b;",
    "      font-size: 0.9rem;",
    "    }",
    "    .sv-panel {",
    "      margin-bottom: 14px;",
    "    }",
    "    .sv-panel-bar {",
    "      display: flex;",
    "      flex-wrap: wrap;",
    "      align-items: center;",
    "      justify-content: space-between;",
    "      gap: 8px;",
    "      margin-bottom: 6px;",
    "    }",
    "    .sv-panel-title {",
    "      font-size: 0.9rem;",
    "      font-weight: 600;",
    "      color: var(--sv-muted);",
    "    }",
    "    .sv-controls {",
    "      display: flex;",
    "      flex-wrap: wrap;",
    "      align-items: center;",
    "      gap: 8px;",
    "    }",
    "    .sv-group {",
    "      display: inline-flex;",
    "      gap: 4px;",
    "    }",
    "    .sv-btn {",
    "      font: inherit;",
    "      font-size: 0.82rem;",
    "      font-weight: 550;",
    "      color: var(--sv-text);",
    "      background: var(--sv-surface);",
    "      border: 1px solid var(--sv-border);",
    "      border-radius: 6px;",
    "      padding: 4px 10px;",
    "      cursor: pointer;",
    "    }",
    "    .sv-btn:hover { border-color: #94a3b8; background: #f1f5f9; }",
    '    .sv-btn[aria-pressed="true"] {',
    "      color: var(--sv-accent);",
    "      background: var(--sv-accent-bg);",
    "      border-color: var(--sv-accent);",
    "    }",
    "    .plot {",
    "      width: 100%;",
    "      background: #ffffff;",
    "      border: 1px solid var(--sv-border);",
    "      border-radius: 10px;",
    "      padding: 8px;",
    "      overflow: hidden;",
    "    }",
    "  </style>",
    "</head>",
    "<body>",
    '  <main class="sv-shell">',
    '    <header class="sv-header">',
    '      <div class="sv-heading">',
    `        <h1>${escapeHtml(titleText)}</h1>`,
    ...(descriptionText !== undefined
      ? [`        <p class="sv-desc">${escapeHtml(descriptionText)}</p>`]
      : []),
    "      </div>",
    '      <div class="sv-meta">',
    `        <span class="sv-pill">Dataset: ${escapeHtml(input.dataset.datasetId)}</span>`,
    `        <span class="sv-pill">Revision: ${escapeHtml(input.dataset.revision)}</span>`,
    '        <span class="sv-pill" id="synvista-backend">Backend: initializing</span>',
    "      </div>",
    "    </header>",
    '    <div id="synvista-alert" class="sv-alert" role="alert" hidden></div>',
    bodyPanels,
    "  </main>",
    `  <script id="synvista-payload" type="application/json">${payloadJson}</script>`,
    `  <script>${bundleScript}</script>`,
    `  <script>${buildRuntimeScript()}</script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
