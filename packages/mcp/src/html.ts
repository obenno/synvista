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

export const VIEW_LABELS: Readonly<Record<StandaloneHtmlView, string>> = {
  parallel: "Parallel Macrosynteny",
  circular: "Circular Macrosynteny",
  density: "Synteny Density",
  micro: "Microsynteny",
  dotplot: "Synteny Dotplot",
  linked: "Linked Synteny Explorer",
};

const INTERACTION_INSTRUCTIONS_BASE: Readonly<Record<StandaloneHtmlView, string>> = {
  parallel:
    "Interactive controls: Hover ribbons to inspect synteny blocks; click a ribbon to select (click empty background to clear). Use Parallel / Circular to switch layout, or Save SVG / Save PNG to export.",
  circular:
    "Interactive controls: Hover chords to inspect synteny blocks; click a chord to select (click empty background to clear). Use Parallel / Circular to switch layout, or Save SVG / Save PNG to export.",
  density:
    "Interactive controls: Hover bins to inspect counts; drag across the track to brush a genomic window, drag inside the brush to pan, drag edges to resize, or click outside / Clear brush to reset. Switch Genes / Anchor pairs, or export with Save SVG / Save PNG.",
  micro:
    "Interactive controls: Hover genes or anchor ribbons to inspect details; click to select (click empty background to clear); scroll mouse wheel to zoom horizontally and drag horizontally to pan when zoomed. Export with Save SVG / Save PNG.",
  dotplot:
    "Interactive controls: Hover points to inspect anchor pairs; drag a 2D box to zoom (press Escape to cancel drag); double-click the plot or click Reset zoom to restore the full view. Export with Save SVG / Save PNG.",
  linked:
    "Interactive controls: Click a ribbon in Parallel Macrosynteny to focus Density and Microsynteny on that block; drag-brush in Synteny Density to zoom Microsynteny (use Genes / Anchor pairs or Clear brush); wheel-zoom, drag-pan, hover, or click features/anchors in Microsynteny. Export any panel with Save SVG / Save PNG.",
};

const INTERACTION_CONTROLS_NOTE: Readonly<Record<StandaloneHtmlView, string>> = {
  parallel: "Use the block picker below the plot to select overlapping blocks or clear selection.",
  circular: "Use the block picker below the plot to select overlapping blocks or clear selection.",
  density:
    "Use the keyboard brush controls below the plot (Arrow keys move, Shift+Arrow resizes end, Alt+Arrow resizes start, Home/End snap, Escape clears).",
  micro: "Use the item picker and zoom buttons below the plot for keyboard selection and zooming.",
  dotplot: "Use the coordinate bounds inputs below the plot to enter exact x/y ranges.",
  linked:
    "Inline chart control widgets are enabled beneath each panel for keyboard selection, brushing, and zooming.",
};

export function buildInteractionInstructions(
  view: StandaloneHtmlView,
  showControls = false,
): string {
  const base = INTERACTION_INSTRUCTIONS_BASE[view];
  return showControls ? `${base} ${INTERACTION_CONTROLS_NOTE[view]}` : base;
}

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

export function buildViewerCss(options?: {
  readonly maxWidth?: number;
  readonly embedded?: boolean;
}): string {
  const embedded = options?.embedded === true;
  const maxWidthRule =
    options?.maxWidth !== undefined
      ? `      max-width: ${Math.max(Math.round(options.maxWidth) + 48, 960)}px;`
      : "      max-width: 100%;";
  const shellPadding = embedded
    ? "      padding: 12px 14px 16px;"
    : "      padding: 16px 20px 28px;";

  return [
    "    :root {",
    "      color-scheme: light;",
    '      --sv-font: var(--font-sans, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);',
    "      --sv-bg: var(--color-background-primary, #f8fafc);",
    "      --sv-surface: var(--color-background-secondary, #ffffff);",
    "      --sv-border: var(--color-border-primary, #cbd5e1);",
    "      --sv-text: var(--color-text-primary, #0f172a);",
    "      --sv-muted: var(--color-text-secondary, #475569);",
    "      --sv-accent: #1d4ed8;",
    "      --sv-accent-bg: #eff6ff;",
    "      --sv-hover-bg: #f1f5f9;",
    "      --sv-hover-border: #94a3b8;",
    "    }",
    '    :root[data-theme="dark"] {',
    "      color-scheme: dark;",
    "      --sv-bg: var(--color-background-primary, #0f172a);",
    "      --sv-surface: var(--color-background-secondary, #1e293b);",
    "      --sv-border: var(--color-border-primary, #334155);",
    "      --sv-text: var(--color-text-primary, #f1f5f9);",
    "      --sv-muted: var(--color-text-secondary, #94a3b8);",
    "      --sv-accent: #60a5fa;",
    "      --sv-accent-bg: rgba(59, 130, 246, 0.16);",
    "      --sv-hover-bg: #334155;",
    "      --sv-hover-border: #64748b;",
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
    maxWidthRule,
    "      margin: 0 auto;",
    shellPadding,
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
    "    .sv-instructions {",
    "      margin: 0 0 12px;",
    "      padding: 8px 12px;",
    "      border-radius: 8px;",
    "      border: 1px solid var(--sv-border);",
    "      background: var(--sv-surface);",
    "      color: var(--sv-muted);",
    "      font-size: 0.85rem;",
    "      line-height: 1.45;",
    "    }",
    "    .sv-empty {",
    "      padding: 24px 16px;",
    "      text-align: center;",
    "      color: var(--sv-muted);",
    "      background: var(--sv-surface);",
    "      border: 1px dashed var(--sv-border);",
    "      border-radius: 10px;",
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
    "    .sv-btn:hover { border-color: var(--sv-hover-border); background: var(--sv-hover-bg); }",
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
  ].join("\n");
}

export function renderSinglePanelBody(view: Exclude<StandaloneHtmlView, "linked">): string {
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

export function renderLinkedPanelsBody(): string {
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

export function buildViewerControllerScript(): string {
  const instructionsBaseJson = escapeJsonForScript(INTERACTION_INSTRUCTIONS_BASE);
  const instructionsControlsJson = escapeJsonForScript(INTERACTION_CONTROLS_NOTE);

  return `function createSynvistaViewerController(hooks) {
  "use strict";
  hooks = hooks || {};

  var VIEW_LABELS = {
    parallel: "Parallel Macrosynteny",
    circular: "Circular Macrosynteny",
    density: "Synteny Density",
    micro: "Microsynteny",
    dotplot: "Synteny Dotplot",
    linked: "Linked Synteny Explorer"
  };

  var INTERACTION_INSTRUCTIONS_BASE = ${instructionsBaseJson};
  var INTERACTION_CONTROLS_NOTE = ${instructionsControlsJson};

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
  var instructionsEl = document.getElementById("synvista-instructions");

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

  function formatInteractionInstructions(view, showControls) {
    var base = INTERACTION_INSTRUCTIONS_BASE[view] || "";
    if (!base) return "";
    if (showControls && INTERACTION_CONTROLS_NOTE[view]) {
      return base + " " + INTERACTION_CONTROLS_NOTE[view];
    }
    return base;
  }

  function setInstructions(view, showControls) {
    if (!instructionsEl) return;
    var text = formatInteractionInstructions(view, showControls === true);
    instructionsEl.textContent = text;
    instructionsEl.hidden = text.length === 0;
  }

  function clearInstructions() {
    if (!instructionsEl) return;
    instructionsEl.textContent = "";
    instructionsEl.hidden = true;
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
    var viewLabelEl = document.getElementById("synvista-view-label");
    if (viewLabelEl) {
      viewLabelEl.textContent = layout === "circular" ? "Circular Macrosynteny" : "Parallel Macrosynteny";
    }
  }

  function makeBtn(label, attrs) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sv-btn";
    btn.textContent = label;
    var keys = Object.keys(attrs);
    for (var i = 0; i < keys.length; i++) {
      btn.setAttribute(keys[i], attrs[keys[i]]);
    }
    return btn;
  }

  function makeGroup(ariaLabel, buttons) {
    var grp = document.createElement("div");
    grp.className = "sv-group";
    grp.setAttribute("role", "group");
    grp.setAttribute("aria-label", ariaLabel);
    for (var i = 0; i < buttons.length; i++) {
      grp.appendChild(buttons[i]);
    }
    return grp;
  }

  function makePanelSection(panelKey, titleText, titleId, plotId, controlNodes) {
    var section = document.createElement("section");
    section.className = "sv-panel";
    section.setAttribute("data-panel-root", panelKey);

    var bar = document.createElement("div");
    bar.className = "sv-panel-bar";

    var title = document.createElement("span");
    title.className = "sv-panel-title";
    if (titleId) title.id = titleId;
    title.textContent = titleText;
    bar.appendChild(title);

    var controls = document.createElement("div");
    controls.className = "sv-controls";
    for (var i = 0; i < controlNodes.length; i++) {
      controls.appendChild(controlNodes[i]);
    }
    bar.appendChild(controls);
    section.appendChild(bar);

    var plot = document.createElement("div");
    plot.className = "plot";
    plot.id = plotId;
    section.appendChild(plot);

    return section;
  }

  function renderPanels(containerEl, view) {
    if (!containerEl) return;
    containerEl.replaceChildren();
    if (view === "linked") {
      containerEl.appendChild(
        makePanelSection("macro", "Parallel Macrosynteny", null, "synvista-chart-macro", [
          makeGroup("Export macrosynteny", [
            makeBtn("Save SVG", { "data-action": "export-svg", "data-panel": "macro" }),
            makeBtn("Save PNG", { "data-action": "export-png", "data-panel": "macro" })
          ])
        ])
      );
      containerEl.appendChild(
        makePanelSection("density", "Synteny Density", null, "synvista-chart-density", [
          makeGroup("Density metric", [
            makeBtn("Genes", { "data-action": "metric", "data-metric": "feature-count", "aria-pressed": "true" }),
            makeBtn("Anchor pairs", { "data-action": "metric", "data-metric": "anchor-count", "aria-pressed": "false" })
          ]),
          makeBtn("Clear brush", { "data-action": "clear-brush" }),
          makeGroup("Export density", [
            makeBtn("Save SVG", { "data-action": "export-svg", "data-panel": "density" }),
            makeBtn("Save PNG", { "data-action": "export-png", "data-panel": "density" })
          ])
        ])
      );
      containerEl.appendChild(
        makePanelSection("micro", "Microsynteny", null, "synvista-chart-micro", [
          makeGroup("Export microsynteny", [
            makeBtn("Save SVG", { "data-action": "export-svg", "data-panel": "micro" }),
            makeBtn("Save PNG", { "data-action": "export-png", "data-panel": "micro" })
          ])
        ])
      );
      return;
    }

    var controlNodes = [];
    if (view === "parallel" || view === "circular") {
      controlNodes.push(
        makeGroup("Macrosynteny layout", [
          makeBtn("Parallel", {
            "data-action": "layout",
            "data-layout": "parallel",
            "aria-pressed": view === "parallel" ? "true" : "false"
          }),
          makeBtn("Circular", {
            "data-action": "layout",
            "data-layout": "circular",
            "aria-pressed": view === "circular" ? "true" : "false"
          })
        ])
      );
    }
    if (view === "density") {
      controlNodes.push(
        makeGroup("Density metric", [
          makeBtn("Genes", { "data-action": "metric", "data-metric": "feature-count", "aria-pressed": "true" }),
          makeBtn("Anchor pairs", { "data-action": "metric", "data-metric": "anchor-count", "aria-pressed": "false" })
        ]),
        makeBtn("Clear brush", { "data-action": "clear-brush" })
      );
    }
    if (view === "dotplot") {
      controlNodes.push(makeBtn("Reset zoom", { "data-action": "reset-zoom" }));
    }
    controlNodes.push(
      makeGroup("Export figure", [
        makeBtn("Save SVG", { "data-action": "export-svg", "data-panel": "main" }),
        makeBtn("Save PNG", { "data-action": "export-png", "data-panel": "main" })
      ])
    );

    containerEl.appendChild(
      makePanelSection("main", VIEW_LABELS[view] || String(view), "synvista-view-label", "synvista-chart-main", controlNodes)
    );
  }

  var SV = globalThis.SynVistaBrowser;

  function deriveDefaultMicroQueryRegion(ds) {
    var summary = SV.summarizeDataset(ds);
    for (var i = 0; i < summary.query.length; i++) {
      var seq = summary.query[i];
      if (seq.displayDomain && seq.displayDomain.end > seq.displayDomain.start) {
        return {
          sequence: seq.sequence,
          start: seq.displayDomain.start,
          end: seq.displayDomain.end
        };
      }
    }
    return null;
  }

  var mountGen = 0;
  var charts = { main: null, macro: null, density: null, micro: null };
  var activeLink = null;
  var currentPayload = null;
  var prepared = null;
  var opts = {};
  var svgOpts = {};
  var backend = "auto";
  var datasetId = "synvista";
  var activeSingleView = "parallel";
  var activeMacroSelection = null;
  var currentDensityMetric = "feature-count";
  var isMounting = false;

  function disposeAll() {
    mountGen += 1;
    isMounting = false;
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
    if (!chart || !SV) return;
    clearAlert();
    try {
      var viewName = panelKey === "main" ? activeSingleView : panelKey;
      var res = chart.exportSvg(svgOpts);
      if (!res || !res.ok) {
        showAlert(formatDiag(res && res.diagnostics, "SVG export failed."));
        return;
      }
      var dl = SV.downloadBlob(
        res.value.svg,
        safeFilePart(datasetId) + "-" + viewName + ".svg",
        "image/svg+xml;charset=utf-8"
      );
      if (!dl || !dl.ok) {
        showAlert(formatDiag(dl && dl.diagnostics, "SVG download is unavailable in this environment."));
      }
    } catch (err) {
      showAlert("SVG export unavailable in this viewer: " + (err && err.message ? err.message : String(err)));
    }
  }

  async function exportPngFor(panelKey) {
    var chart = charts[panelKey];
    if (!chart || !SV) return;
    clearAlert();
    try {
      var viewName = panelKey === "main" ? activeSingleView : panelKey;
      var res = await chart.exportPng({ scale: 2 });
      if (!res || !res.ok) {
        showAlert(formatDiag(res && res.diagnostics, "PNG export failed."));
        return;
      }
      var dl = SV.downloadBlob(
        res.value.blob,
        safeFilePart(datasetId) + "-" + viewName + ".png",
        "image/png"
      );
      if (!dl || !dl.ok) {
        showAlert(formatDiag(dl && dl.diagnostics, "PNG download is unavailable in this environment."));
      }
    } catch (err) {
      showAlert("PNG export unavailable in this viewer: " + (err && err.message ? err.message : String(err)));
    }
  }

  async function mountSingle(view, selectedBlockId) {
    disposeAll();
    clearAlert();
    if (!SV || !prepared || !currentPayload) return false;
    var gen = mountGen;
    isMounting = true;
    var host = document.getElementById("synvista-chart-main");
    if (!host) {
      isMounting = false;
      showAlert("Missing chart container.");
      return false;
    }
    activeSingleView = view;
    setInstructions(view, opts.showControls === true);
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
        label: currentPayload.title || "Parallel macrosynteny",
        height: currentPayload.height,
        autoSize: true,
        backend: backend
      }));
    } else if (view === "circular") {
      res = await SV.createCircularChart(host, Object.assign(pick(opts, CIRCULAR_KEYS), {
        dataset: prepared,
        label: currentPayload.title || "Circular macrosynteny",
        height: currentPayload.height,
        autoSize: true,
        backend: backend
      }));
    } else if (view === "density") {
      res = await SV.createDensityChart(host, Object.assign(pick(opts, DENSITY_KEYS), {
        dataset: prepared,
        label: currentPayload.title || "Synteny density",
        height: currentPayload.height,
        metric: currentDensityMetric,
        autoSize: true,
        backend: backend
      }));
    } else if (view === "micro") {
      var microOpts = pick(opts, MICRO_KEYS);
      if (!microOpts.queryRegion) {
        var derived = deriveDefaultMicroQueryRegion(prepared);
        if (!derived) {
          isMounting = false;
          showAlert("Dataset has no query sequence with a positive displayDomain for microsynteny.");
          return false;
        }
        microOpts.queryRegion = derived;
      }
      res = await SV.createMicroChart(host, Object.assign(microOpts, {
        dataset: prepared,
        label: currentPayload.title || "Microsynteny",
        height: currentPayload.height,
        autoSize: true,
        backend: backend
      }));
    } else if (view === "dotplot") {
      res = await SV.createDotplotChart(host, Object.assign(pick(opts, DOTPLOT_KEYS), {
        dataset: prepared,
        label: currentPayload.title || "Synteny dotplot",
        height: currentPayload.height,
        autoSize: true,
        backend: backend
      }));
    } else {
      isMounting = false;
      showAlert("Unsupported view: " + String(view));
      return false;
    }

    if (gen !== mountGen) {
      if (res && res.ok) res.value.dispose();
      return false;
    }
    if (!res.ok) {
      isMounting = false;
      showAlert(formatDiag(res.diagnostics, "Chart initialization failed."));
      return false;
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

    if (view === "parallel" || view === "circular") {
      charts.main.on("selectionchange", function (ev) {
        if (isMounting) return;
        activeMacroSelection = ev.blockId || null;
        if (hooks.onMacroSelectionChange) {
          hooks.onMacroSelectionChange(ev, { view: activeSingleView, prepared: prepared });
        }
      });
    } else if (view === "density") {
      charts.main.on("brushchange", function (ev) {
        if (isMounting) return;
        if (hooks.onDensityBrushChange) {
          hooks.onDensityBrushChange(ev, { view: "density", metric: currentDensityMetric, prepared: prepared });
        }
      });
    } else if (view === "micro") {
      charts.main.on("focuschange", function (ev) {
        if (isMounting) return;
        if (hooks.onMicroFocusChange) {
          hooks.onMicroFocusChange(ev, { view: "micro", prepared: prepared });
        }
      });
      charts.main.on("selectionchange", function (ev) {
        if (isMounting) return;
        if (hooks.onMicroSelectionChange) {
          hooks.onMicroSelectionChange(ev, { view: "micro", prepared: prepared });
        }
      });
    } else if (view === "dotplot") {
      charts.main.on("viewportchange", function (ev) {
        if (isMounting) return;
        if (hooks.onDotplotViewportChange) {
          hooks.onDotplotViewportChange(ev, { view: "dotplot", prepared: prepared });
        }
      });
    }

    isMounting = false;
    if (hooks.onMounted) {
      hooks.onMounted({ view: activeSingleView, datasetId: prepared.datasetId, revision: prepared.revision });
    }
    return true;
  }

  async function mountLinked() {
    disposeAll();
    clearAlert();
    if (!SV || !prepared || !currentPayload) return false;
    var gen = mountGen;
    isMounting = true;
    var macroHost = document.getElementById("synvista-chart-macro");
    var densityHost = document.getElementById("synvista-chart-density");
    var microHost = document.getElementById("synvista-chart-micro");
    if (!macroHost || !densityHost || !microHost) {
      isMounting = false;
      showAlert("Missing linked chart containers.");
      return false;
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
          end: blkSel.value.block.query.end
        };
      }
    }
    if (!initialQueryRegion) {
      initialQueryRegion = deriveDefaultMicroQueryRegion(prepared);
    }
    if (!initialQueryRegion) {
      isMounting = false;
      showAlert("Dataset has no query sequence with a positive displayDomain for linked microsynteny.");
      return false;
    }

    var densitySide = opts.side === "subject" ? "subject" : "query";
    setInstructions("linked", opts.showControls === true);
    setMetricButtons(currentDensityMetric);

    var macroOpts = Object.assign(pick(opts, PARALLEL_KEYS), {
      dataset: prepared,
      label: "Parallel macrosynteny",
      height: 320,
      autoSize: true,
      backend: backend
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
      backend: backend
    });
    var microOpts = Object.assign(pick(opts, MICRO_KEYS), {
      dataset: prepared,
      label: "Microsynteny",
      height: 280,
      queryRegion: initialQueryRegion,
      autoSize: true,
      backend: backend
    });

    var results = await Promise.all([
      SV.createParallelChart(macroHost, macroOpts),
      SV.createDensityChart(densityHost, densityOpts),
      SV.createMicroChart(microHost, microOpts)
    ]);

    if (gen !== mountGen) {
      for (var i = 0; i < results.length; i++) {
        if (results[i] && results[i].ok) results[i].value.dispose();
      }
      return false;
    }

    for (var j = 0; j < results.length; j++) {
      if (!results[j].ok) {
        for (var k = 0; k < results.length; k++) {
          if (results[k] && results[k].ok) results[k].value.dispose();
        }
        isMounting = false;
        showAlert(formatDiag(results[j].diagnostics, "Linked chart initialization failed."));
        return false;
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
      }
    });

    if (initialBlockId) {
      var sel = charts.macro.selectBlock(initialBlockId);
      if (sel.ok) {
        activeMacroSelection = initialBlockId;
      }
    }

    charts.macro.on("selectionchange", function (ev) {
      if (isMounting) return;
      activeMacroSelection = ev.blockId || null;
      if (hooks.onMacroSelectionChange) {
        hooks.onMacroSelectionChange(ev, { view: "linked", prepared: prepared });
      }
    });
    charts.density.on("brushchange", function (ev) {
      if (isMounting) return;
      if (hooks.onDensityBrushChange) {
        hooks.onDensityBrushChange(ev, { view: "linked", metric: currentDensityMetric, prepared: prepared });
      }
    });
    charts.micro.on("focuschange", function (ev) {
      if (isMounting) return;
      if (hooks.onMicroFocusChange) {
        hooks.onMicroFocusChange(ev, { view: "linked", prepared: prepared });
      }
    });
    charts.micro.on("selectionchange", function (ev) {
      if (isMounting) return;
      if (hooks.onMicroSelectionChange) {
        hooks.onMicroSelectionChange(ev, { view: "linked", prepared: prepared });
      }
    });

    isMounting = false;
    if (hooks.onMounted) {
      hooks.onMounted({ view: "linked", datasetId: prepared.datasetId, revision: prepared.revision });
    }
    return true;
  }

  async function mountPayload(payload, panelContainer) {
    if (!SV) {
      showAlert("SynVistaBrowser runtime failed to load.");
      return false;
    }
    var nextPrepared = payload.prepared || null;
    if (!nextPrepared) {
      var prep = SV.prepareDataset(payload.dataset);
      if (!prep.ok) {
        showAlert(formatDiag(prep.diagnostics, "SynVista dataset failed validation."));
        return false;
      }
      nextPrepared = prep.value;
    }
    currentPayload = payload;
    prepared = nextPrepared;
    var rawOpts = payload.options && typeof payload.options === "object" ? payload.options : {};
    opts = Object.assign({}, rawOpts);
    if (typeof opts.showControls !== "boolean") {
      opts.showControls = false;
    }
    svgOpts = payload.svgOptions && typeof payload.svgOptions === "object" ? payload.svgOptions : {};
    backend = payload.backend === "canvas" ? "canvas" : "auto";
    datasetId = prepared.datasetId || "synvista";
    activeSingleView = payload.view === "linked" ? "linked" : payload.view;
    activeMacroSelection = typeof opts.selectedBlockId === "string" ? opts.selectedBlockId : null;
    currentDensityMetric = opts.metric === "anchor-count" ? "anchor-count" : "feature-count";

    if (panelContainer) {
      renderPanels(panelContainer, payload.view);
    }
    if (payload.view === "linked") {
      return mountLinked();
    }
    return mountSingle(activeSingleView, activeMacroSelection);
  }

  function remount() {
    if (!currentPayload || !prepared) return Promise.resolve(false);
    if (currentPayload.view === "linked") {
      return mountLinked();
    }
    return mountSingle(activeSingleView, activeMacroSelection);
  }

  function bindControls() {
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
          void mountSingle(nextLayout, activeMacroSelection).then(function (ok) {
            if (ok && prepared && hooks.onLayoutChange) {
              hooks.onLayoutChange({
                view: nextLayout,
                blockId: activeMacroSelection,
                datasetId: prepared.datasetId,
                revision: prepared.revision
              });
            }
          });
        }
      } else if (action === "metric") {
        var nextMetric = btn.getAttribute("data-metric");
        var densityChart = currentPayload && currentPayload.view === "linked" ? charts.density : charts.main;
        if ((nextMetric === "feature-count" || nextMetric === "anchor-count") && densityChart) {
          currentDensityMetric = nextMetric;
          setMetricButtons(nextMetric);
          void densityChart.update({ options: { metric: nextMetric } }).then(function (u) {
            if (u && !u.ok) {
              showAlert(formatDiag(u.diagnostics, "Failed to switch density metric."));
            } else if (prepared && hooks.onDensityMetricChange) {
              var brushWin = typeof densityChart.getBrushWindow === "function"
                ? densityChart.getBrushWindow()
                : null;
              hooks.onDensityMetricChange({
                view: currentPayload ? currentPayload.view : "density",
                metric: nextMetric,
                brushWindow: brushWin,
                datasetId: prepared.datasetId,
                revision: prepared.revision
              });
            }
          });
        }
      } else if (action === "clear-brush") {
        var dChart = currentPayload && currentPayload.view === "linked" ? charts.density : charts.main;
        if (dChart && typeof dChart.clearBrush === "function") {
          dChart.clearBrush();
        }
      } else if (action === "reset-zoom") {
        if (charts.main && typeof charts.main.resetZoom === "function") {
          charts.main.resetZoom();
        }
      }
    });
  }

  return {
    VIEW_LABELS: VIEW_LABELS,
    showAlert: showAlert,
    clearAlert: clearAlert,
    setInstructions: setInstructions,
    clearInstructions: clearInstructions,
    renderPanels: renderPanels,
    mountPayload: mountPayload,
    remount: remount,
    disposeAll: disposeAll,
    bindControls: bindControls
  };
}`;
}

function buildStandaloneRuntimeScript(): string {
  return `(function () {
  "use strict";
${buildViewerControllerScript()}

  var controller = createSynvistaViewerController();
  controller.bindControls();

  var payloadEl = document.getElementById("synvista-payload");
  var payload;
  try {
    payload = JSON.parse(payloadEl ? payloadEl.textContent || "{}" : "{}");
  } catch (err) {
    controller.showAlert("Failed to parse embedded SynVista payload: " + (err && err.message ? err.message : String(err)));
    return;
  }

  window.addEventListener("pagehide", function () {
    controller.disposeAll();
  });

  window.addEventListener("pageshow", function (ev) {
    if (ev && ev.persisted) {
      void controller.remount();
    }
  });

  void controller.mountPayload(payload);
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
  const resolvedOptions: Record<string, unknown> = { ...(input.options ?? {}) };
  if (typeof resolvedOptions.showControls !== "boolean") {
    resolvedOptions.showControls = false;
  }
  const instructionsText = buildInteractionInstructions(
    input.view,
    resolvedOptions.showControls === true,
  );

  const payload = {
    view: input.view,
    width: input.width,
    height: input.height,
    title: titleText,
    backend,
    options: resolvedOptions,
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
    buildViewerCss({ maxWidth: input.width, embedded: false }),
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
    `    <p id="synvista-instructions" class="sv-instructions" role="note" aria-label="Interactive operation instructions">${escapeHtml(instructionsText)}</p>`,
    bodyPanels,
    "  </main>",
    `  <script id="synvista-payload" type="application/json">${payloadJson}</script>`,
    `  <script>${bundleScript}</script>`,
    `  <script>${buildStandaloneRuntimeScript()}</script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
