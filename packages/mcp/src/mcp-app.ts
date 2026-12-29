import {
  buildViewerControllerScript,
  buildViewerCss,
  escapeHtml,
  escapeInlineScript,
  escapeJsonForScript,
  loadBrowserBundle,
} from "./html.js";
import { SERVER_VERSION } from "./types.js";

export const MCP_APP_RESOURCE_URI = "ui://synvista/viewer.html";
export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";
export const MCP_APP_PROTOCOL_VERSION = "2026-01-26";

let cachedViewerHtml: string | null = null;

function buildMcpAppRuntimeScript(): string {
  const protocolVersionJson = escapeJsonForScript(MCP_APP_PROTOCOL_VERSION);
  const serverVersionJson = escapeJsonForScript(SERVER_VERSION);

  return `(function () {
  "use strict";
${buildViewerControllerScript()}

  var PROTOCOL_VERSION = ${protocolVersionJson};
  var APP_VERSION = ${serverVersionJson};
  var DEFAULT_DIMS = {
    parallel: { width: 1200, height: 480 },
    circular: { width: 760, height: 640 },
    density: { width: 1000, height: 220 },
    micro: { width: 1200, height: 420 },
    dotplot: { width: 760, height: 560 },
    linked: { width: 1200, height: 760 }
  };

  var titleEl = document.getElementById("synvista-title");
  var descEl = document.getElementById("synvista-desc");
  var datasetPillEl = document.getElementById("synvista-dataset-pill");
  var revisionPillEl = document.getElementById("synvista-revision-pill");
  var panelsEl = document.getElementById("synvista-panels");
  var emptyEl = document.getElementById("synvista-empty");

  var nextRpcId = 1;
  var pendingRpc = new Map();
  var initialized = false;
  var tornDown = false;
  var queuedToolResult = null;
  var renderGen = 0;
  var contextTimer = null;
  var pendingContextUpdate = null;
  var resizeRaf = null;
  var resizeObserver = null;
  var lastSentWidth = 0;
  var lastSentHeight = 0;

  function postToHost(message) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(message, "*");
    }
  }

  function sendNotification(method, params) {
    if (tornDown) return;
    postToHost({
      jsonrpc: "2.0",
      method: method,
      params: params === undefined ? {} : params
    });
  }

  function sendRequest(method, params, timeoutMs) {
    if (tornDown) {
      return Promise.reject(new Error("MCP App viewer has been torn down."));
    }
    var id = nextRpcId++;
    var ms = typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : 30000;
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        if (pendingRpc.has(id)) {
          pendingRpc.delete(id);
          reject(new Error("MCP App request timed out: " + method));
        }
      }, ms);
      pendingRpc.set(id, {
        resolve: resolve,
        reject: reject,
        timer: timer
      });
      postToHost({
        jsonrpc: "2.0",
        id: id,
        method: method,
        params: params === undefined ? {} : params
      });
    });
  }

  function rejectPendingRequests(reason) {
    pendingRpc.forEach(function (entry) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    });
    pendingRpc.clear();
  }

  function applyHostContext(ctx) {
    if (!ctx || typeof ctx !== "object") return;
    if (ctx.theme === "dark" || ctx.theme === "light") {
      document.documentElement.dataset.theme = ctx.theme;
    }
    if (ctx.styles && typeof ctx.styles === "object" && ctx.styles.variables && typeof ctx.styles.variables === "object") {
      var vars = ctx.styles.variables;
      var keys = Object.keys(vars);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var val = vars[key];
        if (key.indexOf("--") === 0 && typeof val === "string") {
          document.documentElement.style.setProperty(key, val);
        }
      }
    }
    if (ctx.safeAreaInsets && typeof ctx.safeAreaInsets === "object") {
      var insets = ctx.safeAreaInsets;
      var sides = [
        ["top", "paddingTop"],
        ["right", "paddingRight"],
        ["bottom", "paddingBottom"],
        ["left", "paddingLeft"]
      ];
      for (var j = 0; j < sides.length; j++) {
        var raw = insets[sides[j][0]];
        if (typeof raw === "number" && isFinite(raw) && raw >= 0) {
          document.body.style[sides[j][1]] = String(Math.round(raw)) + "px";
        }
      }
    }
  }

  function reportSizeNow() {
    if (!initialized || tornDown) return;
    var html = document.documentElement;
    var prevHeight = html.style.height;
    html.style.height = "max-content";
    var rect = html.getBoundingClientRect();
    var width = Math.ceil(Math.max(rect.width, html.scrollWidth));
    var height = Math.ceil(rect.height);
    html.style.height = prevHeight;
    if (width > 0 && height > 0 && (width !== lastSentWidth || height !== lastSentHeight)) {
      lastSentWidth = width;
      lastSentHeight = height;
      sendNotification("ui/notifications/size-changed", {
        width: width,
        height: height
      });
    }
  }

  function scheduleSizeReport() {
    if (!initialized || tornDown) return;
    if (resizeRaf !== null) return;
    var raf = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame
      : function (fn) { return setTimeout(fn, 16); };
    resizeRaf = raf(function () {
      resizeRaf = null;
      reportSizeNow();
    });
  }

  function startResizeObserver() {
    if (typeof ResizeObserver !== "function" || resizeObserver !== null || tornDown) {
      scheduleSizeReport();
      return;
    }
    resizeObserver = new ResizeObserver(function () {
      scheduleSizeReport();
    });
    resizeObserver.observe(document.documentElement);
    if (document.body) {
      resizeObserver.observe(document.body);
    }
    scheduleSizeReport();
  }

  function stopResizeObserver() {
    if (resizeRaf !== null) {
      if (typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(resizeRaf);
      } else {
        clearTimeout(resizeRaf);
      }
      resizeRaf = null;
    }
    if (resizeObserver !== null) {
      try { resizeObserver.disconnect(); } catch (_) {}
      resizeObserver = null;
    }
  }

  function scheduleModelContextUpdate(text, structuredContent) {
    if (!initialized || tornDown) return;
    pendingContextUpdate = {
      content: [{ type: "text", text: text }],
      structuredContent: structuredContent
    };
    if (contextTimer !== null) {
      clearTimeout(contextTimer);
    }
    contextTimer = setTimeout(function () {
      contextTimer = null;
      if (!pendingContextUpdate || !initialized || tornDown) return;
      var payload = pendingContextUpdate;
      pendingContextUpdate = null;
      void sendRequest("ui/update-model-context", payload).catch(function () {
        // Host may not support model context updates; swallow gracefully.
      });
    }, 150);
  }

  function formatRegion(region) {
    if (!region || !region.sequence) return "unknown";
    return String(region.sequence.sequenceId) + ":" + String(region.start) + "-" + String(region.end);
  }

  var controller = createSynvistaViewerController({
    onMacroSelectionChange: function (ev, ctx) {
      if (ev.reason === "dataset-replaced") return;
      var SV = globalThis.SynVistaBrowser;
      var blockDetails = null;
      if (ev.blockId && SV && ctx.prepared) {
        var sel = SV.selectBlock(ctx.prepared, ev.blockId);
        if (sel && sel.ok && sel.value && sel.value.block) {
          blockDetails = {
            orientation: sel.value.block.orientation,
            query: sel.value.block.query,
            subject: sel.value.block.subject
          };
        }
      }
      var text = ev.blockId
        ? "Selected synteny block " + ev.blockId + " in " + ctx.view + " view" +
          (blockDetails ? " (" + formatRegion(blockDetails.query) + " <-> " + formatRegion(blockDetails.subject) + ")" : "") +
          " on dataset " + ev.datasetId + "."
        : "Cleared synteny block selection in " + ctx.view + " view on dataset " + ev.datasetId + ".";
      scheduleModelContextUpdate(text, {
        source: "synvista-viewer",
        event: "selectionchange",
        view: ctx.view,
        datasetId: ev.datasetId,
        revision: ev.revision,
        blockId: ev.blockId,
        reason: ev.reason,
        block: blockDetails
      });
    },
    onDensityBrushChange: function (ev, ctx) {
      if (ev.reason === "dataset-replaced" || ev.reason === "region-changed") return;
      var win = ev.window;
      var text = win
        ? "Brushed density window " + formatRegion(win) + " (" + win.side + ", metric=" + ctx.metric + ") in " + ctx.view + " view on dataset " + ev.datasetId + "."
        : "Cleared density brush window (metric=" + ctx.metric + ") in " + ctx.view + " view on dataset " + ev.datasetId + ".";
      scheduleModelContextUpdate(text, {
        source: "synvista-viewer",
        event: "brushchange",
        view: ctx.view,
        datasetId: ev.datasetId,
        revision: ev.revision,
        metric: ctx.metric,
        window: win,
        reason: ev.reason
      });
    },
    onDensityMetricChange: function (info) {
      var text = "Switched density metric to " + info.metric + " in " + info.view + " view on dataset " + info.datasetId + ".";
      scheduleModelContextUpdate(text, {
        source: "synvista-viewer",
        event: "metricchange",
        view: info.view,
        datasetId: info.datasetId,
        revision: info.revision,
        metric: info.metric,
        window: info.brushWindow
      });
    },
    onMicroFocusChange: function (ev, ctx) {
      var text = "Focused feature " + ev.feature.annotationSetId + ":" + ev.feature.featureId +
        " (" + ev.side + ", query " + formatRegion(ev.queryRegion) + ") in " + ctx.view + " view on dataset " + ev.datasetId + ".";
      scheduleModelContextUpdate(text, {
        source: "synvista-viewer",
        event: "focuschange",
        view: ctx.view,
        datasetId: ev.datasetId,
        revision: ev.revision,
        feature: ev.feature,
        side: ev.side,
        queryRegion: ev.queryRegion,
        subjectRegion: ev.subjectRegion,
        reason: ev.reason
      });
    },
    onMicroSelectionChange: function (ev, ctx) {
      if (ev.reason === "dataset-replaced") return;
      var sel = ev.selection;
      var desc = "Cleared microsynteny selection";
      if (sel && sel.kind === "feature") {
        desc = "Selected microsynteny feature " + sel.feature.annotationSetId + ":" + sel.feature.featureId + " (" + sel.side + ")";
      } else if (sel && sel.kind === "pair") {
        desc = "Selected microsynteny anchor pair " + sel.pairId;
      }
      scheduleModelContextUpdate(desc + " in " + ctx.view + " view on dataset " + ev.datasetId + ".", {
        source: "synvista-viewer",
        event: "selectionchange",
        view: ctx.view,
        datasetId: ev.datasetId,
        revision: ev.revision,
        selection: sel,
        reason: ev.reason
      });
    },
    onDotplotViewportChange: function (ev, ctx) {
      if (ev.reason === "update") return;
      var text = (ev.isZoomed ? "Zoomed" : "Reset") + " dotplot viewport (" +
        ev.visiblePairCount + "/" + ev.totalFilteredPairs + " visible pairs) on dataset " + ev.datasetId + ".";
      scheduleModelContextUpdate(text, {
        source: "synvista-viewer",
        event: "viewportchange",
        view: ctx.view,
        datasetId: ev.datasetId,
        revision: ev.revision,
        xDomain: ev.xDomain,
        yDomain: ev.yDomain,
        isZoomed: ev.isZoomed,
        visiblePairCount: ev.visiblePairCount,
        totalFilteredPairs: ev.totalFilteredPairs,
        reason: ev.reason
      });
    },
    onLayoutChange: function (info) {
      var text = "Switched macrosynteny layout to " + info.view + " on dataset " + info.datasetId + ".";
      scheduleModelContextUpdate(text, {
        source: "synvista-viewer",
        event: "layoutchange",
        view: info.view,
        datasetId: info.datasetId,
        revision: info.revision,
        blockId: info.blockId
      });
      scheduleSizeReport();
    },
    onMounted: function () {
      scheduleSizeReport();
    }
  });
  controller.bindControls();

  function extractErrorText(result, fallback) {
    if (result && Array.isArray(result.content) && result.content.length > 0) {
      var first = result.content[0];
      if (first && typeof first.text === "string" && first.text.length > 0) {
        try {
          var parsed = JSON.parse(first.text);
          if (parsed && parsed.error && typeof parsed.error.message === "string") {
            return parsed.error.message;
          }
        } catch (_) {}
        return first.text;
      }
    }
    return fallback;
  }

  function updateHeader(titleText, descriptionText, datasetId, revision) {
    if (titleEl) titleEl.textContent = titleText;
    if (descEl) {
      if (descriptionText && descriptionText.trim().length > 0) {
        descEl.textContent = descriptionText;
        descEl.hidden = false;
      } else {
        descEl.textContent = "";
        descEl.hidden = true;
      }
    }
    if (datasetPillEl) {
      datasetPillEl.textContent = "Dataset: " + datasetId;
      datasetPillEl.hidden = false;
    }
    if (revisionPillEl) {
      revisionPillEl.textContent = "Revision: " + revision;
      revisionPillEl.hidden = false;
    }
  }

  async function handleToolResult(params) {
    if (tornDown) return;
    if (!initialized) {
      queuedToolResult = params;
      return;
    }
    var myGen = ++renderGen;
    controller.clearAlert();

    if (!params || typeof params !== "object") {
      controller.showAlert("Received empty tool result payload.");
      scheduleSizeReport();
      return;
    }
    if (params.isError === true) {
      controller.showAlert(extractErrorText(params, "Tool invocation returned an error."));
      scheduleSizeReport();
      return;
    }

    var sc = params.structuredContent && typeof params.structuredContent === "object"
      ? params.structuredContent
      : null;
    if (!sc) {
      controller.showAlert("Tool result is missing structuredContent for SynVista viewer.");
      scheduleSizeReport();
      return;
    }

    var viewerDesc = sc.viewer && typeof sc.viewer === "object" ? sc.viewer : sc;
    var artifact = sc.artifact && typeof sc.artifact === "object" ? sc.artifact : null;
    var view = viewerDesc.view || (artifact && artifact.view) || null;
    var datasetRef = sc.datasetRef;
    if (!view || !DEFAULT_DIMS[view]) {
      controller.showAlert("Unsupported or missing SynVista view in tool result.");
      scheduleSizeReport();
      return;
    }
    if (!datasetRef) {
      controller.showAlert("Tool result is missing datasetRef required to load dataset.");
      scheduleSizeReport();
      return;
    }

    if (emptyEl) {
      emptyEl.textContent = "Loading dataset for " + (controller.VIEW_LABELS[view] || view) + "...";
      emptyEl.hidden = false;
    }
    scheduleSizeReport();

    var fetchResult;
    try {
      fetchResult = await sendRequest("tools/call", {
        name: "fetch_app_dataset",
        arguments: { datasetRef: datasetRef }
      });
    } catch (err) {
      if (myGen !== renderGen || tornDown) return;
      controller.showAlert("Failed to fetch dataset from MCP server: " + (err && err.message ? err.message : String(err)));
      scheduleSizeReport();
      return;
    }

    if (myGen !== renderGen || tornDown) return;

    if (!fetchResult || fetchResult.isError === true) {
      controller.showAlert(extractErrorText(fetchResult, "fetch_app_dataset returned an error."));
      scheduleSizeReport();
      return;
    }

    var dataset = fetchResult.structuredContent && fetchResult.structuredContent.dataset
      ? fetchResult.structuredContent.dataset
      : null;
    if (!dataset || typeof dataset !== "object") {
      controller.showAlert("fetch_app_dataset response did not include a dataset payload.");
      scheduleSizeReport();
      return;
    }

    var SV = globalThis.SynVistaBrowser;
    if (!SV) {
      controller.showAlert("SynVistaBrowser runtime failed to load.");
      scheduleSizeReport();
      return;
    }
    var prep = SV.prepareDataset(dataset);
    if (!prep.ok) {
      var diagMsg = Array.isArray(prep.diagnostics) && prep.diagnostics[0] && prep.diagnostics[0].message
        ? prep.diagnostics[0].message
        : "Dataset failed canonical validation.";
      controller.showAlert(diagMsg);
      scheduleSizeReport();
      return;
    }

    var prepared = prep.value;
    var defaultDim = DEFAULT_DIMS[view];
    var width = typeof viewerDesc.width === "number" && isFinite(viewerDesc.width) && viewerDesc.width > 0
      ? viewerDesc.width
      : (artifact && typeof artifact.width === "number" ? artifact.width : defaultDim.width);
    var height = typeof viewerDesc.height === "number" && isFinite(viewerDesc.height) && viewerDesc.height > 0
      ? viewerDesc.height
      : (artifact && typeof artifact.height === "number" ? artifact.height : defaultDim.height);
    var titleText = typeof viewerDesc.title === "string" && viewerDesc.title.trim().length > 0
      ? viewerDesc.title
      : prepared.datasetId + " — " + (controller.VIEW_LABELS[view] || view);
    var descText = typeof viewerDesc.description === "string" ? viewerDesc.description : "";
    var backendPref = viewerDesc.backend === "canvas" ? "canvas" : "auto";
    var optionsObj = viewerDesc.options && typeof viewerDesc.options === "object" ? viewerDesc.options : {};

    updateHeader(titleText, descText, prepared.datasetId, prepared.revision);
    if (emptyEl) emptyEl.hidden = true;

    await controller.mountPayload(
      {
        dataset: dataset,
        prepared: prepared,
        view: view,
        width: width,
        height: height,
        title: titleText,
        description: descText,
        backend: backendPref,
        options: optionsObj,
        svgOptions: {
          title: titleText,
          description: descText || undefined
        }
      },
      panelsEl
    );

    if (myGen !== renderGen || tornDown) return;
    scheduleSizeReport();
  }

  function handleTeardown(id) {
    tornDown = true;
    renderGen += 1;
    if (contextTimer !== null) {
      clearTimeout(contextTimer);
      contextTimer = null;
    }
    pendingContextUpdate = null;
    stopResizeObserver();
    rejectPendingRequests("MCP App viewer torn down.");
    controller.clearInstructions();
    controller.disposeAll();
    if (panelsEl) panelsEl.replaceChildren();
    postToHost({
      jsonrpc: "2.0",
      id: id,
      result: {}
    });
  }

  window.addEventListener("message", function (event) {
    if (window.parent && window.parent !== window && event.source !== window.parent) {
      return;
    }
    var msg = event.data;
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
      return;
    }

    // Response to an app-initiated JSON-RPC request
    if (Object.prototype.hasOwnProperty.call(msg, "id") && typeof msg.method !== "string") {
      var entry = pendingRpc.get(msg.id);
      if (!entry) return;
      pendingRpc.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        entry.reject(new Error(msg.error.message || "JSON-RPC error " + String(msg.error.code)));
      } else {
        entry.resolve(msg.result);
      }
      return;
    }

    // Host-initiated JSON-RPC request
    if (typeof msg.method === "string" && Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined && msg.id !== null) {
      if (msg.method === "ui/resource-teardown") {
        handleTeardown(msg.id);
      } else {
        postToHost({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: "Method not found: " + msg.method }
        });
      }
      return;
    }

    // Host-initiated JSON-RPC notification
    if (typeof msg.method === "string") {
      if (msg.method === "ui/notifications/tool-result") {
        void handleToolResult(msg.params);
      } else if (msg.method === "ui/notifications/host-context-changed") {
        applyHostContext(msg.params);
        scheduleSizeReport();
      } else if (msg.method === "ui/notifications/tool-input") {
        if (emptyEl && !panelsEl.hasChildNodes()) {
          emptyEl.textContent = "Preparing SynVista chart...";
          emptyEl.hidden = false;
        }
      } else if (msg.method === "ui/notifications/tool-cancelled") {
        renderGen += 1;
        controller.clearInstructions();
        controller.disposeAll();
        if (emptyEl) {
          emptyEl.textContent = "Visualization request cancelled.";
          emptyEl.hidden = false;
        }
        scheduleSizeReport();
      }
    }
  });

  window.addEventListener("pagehide", function () {
    tornDown = true;
    if (contextTimer !== null) {
      clearTimeout(contextTimer);
      contextTimer = null;
    }
    stopResizeObserver();
    controller.disposeAll();
  });

  async function boot() {
    if (!window.parent || window.parent === window) {
      return;
    }
    try {
      var initResult = await sendRequest("ui/initialize", {
        protocolVersion: PROTOCOL_VERSION,
        appInfo: {
          name: "synvista-viewer",
          version: APP_VERSION
        },
        appCapabilities: {}
      });
      if (tornDown) return;
      if (initResult && initResult.hostContext) {
        applyHostContext(initResult.hostContext);
      }
      initialized = true;
      sendNotification("ui/notifications/initialized", {});
      startResizeObserver();
      if (queuedToolResult !== null) {
        var next = queuedToolResult;
        queuedToolResult = null;
        void handleToolResult(next);
      }
    } catch (err) {
      if (!tornDown) {
        controller.showAlert("MCP App host handshake failed: " + (err && err.message ? err.message : String(err)));
      }
    }
  }

  void boot();
})();`;
}

export function serializeMcpAppViewerHtml(): string {
  if (cachedViewerHtml !== null) {
    return cachedViewerHtml;
  }

  const bundleScript = escapeInlineScript(loadBrowserBundle());
  const runtimeScript = escapeInlineScript(buildMcpAppRuntimeScript());

  cachedViewerHtml = [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <title>${escapeHtml("SynVista Interactive Viewer")}</title>`,
    "  <style>",
    buildViewerCss({ embedded: true }),
    "  </style>",
    "</head>",
    "<body>",
    '  <main class="sv-shell">',
    '    <header class="sv-header">',
    '      <div class="sv-heading">',
    '        <h1 id="synvista-title">SynVista Interactive Viewer</h1>',
    '        <p class="sv-desc" id="synvista-desc" hidden></p>',
    "      </div>",
    '      <div class="sv-meta">',
    '        <span class="sv-pill" id="synvista-dataset-pill" hidden></span>',
    '        <span class="sv-pill" id="synvista-revision-pill" hidden></span>',
    '        <span class="sv-pill" id="synvista-backend">Backend: initializing</span>',
    "      </div>",
    "    </header>",
    '    <div id="synvista-alert" class="sv-alert" role="alert" hidden></div>',
    '    <p id="synvista-instructions" class="sv-instructions" role="note" aria-label="Interactive operation instructions" hidden></p>',
    '    <div id="synvista-empty" class="sv-empty">Waiting for SynVista tool result...</div>',
    '    <div id="synvista-panels"></div>',
    "  </main>",
    `  <script>${bundleScript}</script>`,
    `  <script>${runtimeScript}</script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");

  return cachedViewerHtml;
}
