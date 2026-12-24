import { prepareDataset } from "@synvista/core";
import {
  createParallelChart,
  createCircularChart,
  createDensityChart,
  createMicroChart,
  createDotplotChart,
  downloadBlob,
} from "@synvista/browser";

const panel = document.querySelector(".plate");
const tools = panel.querySelector(".tools");
const plot = panel.querySelector(".plot");
const output = panel.querySelector("output");
const problem = panel.querySelector("#problem");
const key = panel.id;
const span = ({ start, end }) => `[${start},${end})`;
function check(result) {
  if (!result.ok)
    throw new Error(result.diagnostics.map((d) => `${d.path.join(".")}: ${d.message}`).join(" · "));
  return result.value;
}

function macro(create, title, id) {
  return {
    create,
    controls(chart, button, report) {
      button(title, () => chart.selectBlock(id));
      report(() => `Selected: ${chart.getSelection()?.blockId ?? "none"}`, "selectionchange");
    },
  };
}

const views = {
  parallel: macro(createParallelChart, "Select reverse", "inversion"),
  circular: macro(createCircularChart, "Trace Q1 → S2", "Q1-S2"),
  density: {
    create: createDensityChart,
    controls(chart, button, report) {
      button("Brush gap", () => chart.setBrushWindow({ start: 2_000_000, end: 2_700_000 }));
      report(() => {
        const brush = chart.getBrushWindow();
        const { binCount, maxCount } = chart.getStatus();
        return `Brush: ${brush ? span(brush) + " bp" : "none"} · ${binCount} bins · peak ${maxCount}`;
      }, "brushchange");
    },
  },
  micro: {
    create: createMicroChart,
    controls(chart, button, report) {
      button("Select D", () =>
        chart.selectFeature({ annotationSetId: "micro-query-genes", featureId: "D" }),
      );
      report(
        () => {
          const { ribbonCount, zoom } = chart.getStatus();
          const selected = chart.getSelection();
          const id = selected?.kind === "feature" ? selected.feature.featureId : selected?.pairId;
          return `Selected: ${id ?? "none"} · ${ribbonCount} ribbons · ${zoom.scale}×`;
        },
        "selectionchange",
        "zoomchange",
      );
    },
  },
  dotplot: {
    create: createDotplotChart,
    controls(chart, button, report) {
      const bounds = ({ start, end }) => `[${start},${end}]`;
      const domain = { start: 4_000_000, end: 5_000_000 };
      button("Isolate reverse", () => chart.setViewport({ xDomain: domain, yDomain: domain }));
      report(() => {
        const { xDomain, yDomain, visiblePairCount } = chart.getViewport();
        const ids =
          visiblePairCount && visiblePairCount <= 5
            ? `: ${check(chart.getVisiblePairIds()).pairIds.join(", ")}`
            : "";
        return `X ${bounds(xDomain)} · Y ${bounds(yDomain)} bp · ${visiblePairCount} pairs${ids}`;
      }, "viewportchange");
    },
  },
};

function setup(chart, run) {
  function button(title, action) {
    const control = document.createElement("button");
    control.textContent = title;
    control.onclick = async () => {
      try {
        problem.textContent = "";
        check(await action());
      } catch (error) {
        if (run === generation) problem.textContent = error.message;
      }
    };
    tools.append(control);
  }
  function report(text, ...events) {
    const refresh = () => {
      if (run !== generation) return;
      const { state, activeBackend } = chart.getStatus();
      output.textContent = `${text()} · ${state} (${activeBackend ?? "none"})`;
    };
    for (const event of [...events, "statuschange"]) chart.on(event, refresh);
    refresh();
  }
  views[key].controls(chart, button, report);
  button("Save SVG", () =>
    downloadBlob(check(chart.exportSvg()).svg, `${key}.svg`, "image/svg+xml"),
  );
  button("Save PNG", async () => {
    const { blob } = check(await chart.exportPng());
    if (run !== generation) return { ok: true };
    return downloadBlob(blob, `${key}.png`);
  });
}

let owner;
let generation = 0;
function dispose() {
  ++generation;
  owner?.dispose();
  owner = undefined;
  plot.replaceChildren();
  tools.replaceChildren();
  output.replaceChildren();
}

async function mount() {
  dispose();
  const run = generation;
  problem.textContent = "";
  output.textContent = "Loading plot…";
  try {
    const response = await fetch(`${key}.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const input = await response.json();
    if (run !== generation) return;
    const dataset = check(prepareDataset(input));
    // Give each asynchronous mount a separate host so a late renderer cannot replace its successor.
    const host = document.createElement("div");
    plot.append(host);
    const options = JSON.parse(panel.querySelector("#settings").textContent);
    const chart = check(await views[key].create(host, { dataset, ...options }));
    if (run !== generation) {
      chart.dispose();
      return;
    }
    owner = chart;
    setup(chart, run);
  } catch (error) {
    if (run !== generation) return;
    dispose();
    problem.textContent = `Could not load ${key}.json: ${error.message}. Reload to retry.`;
  }
}
window.addEventListener("pagehide", dispose);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) mount();
});
mount();
