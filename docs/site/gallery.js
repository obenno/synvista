import { prepareDataset } from "@synvista/core";
import {
  createParallelChart,
  createCircularChart,
  createDensityChart,
  createMicroChart,
  createDotplotChart,
  linkMacroDensityMicro,
  downloadBlob,
} from "@synvista/browser";

const toggle = document.querySelector("#toggle");
const plots = document.querySelector("#plots");
const problem = document.querySelector("#problem");
const span = ({ start, end }) => `[${start},${end})`;
const bounds = ({ start, end }) => `[${start},${end}]`;
const region = (r) => (r ? `${r.sequence.sequenceId} ${span(r)}` : "No region");
function check(result) {
  if (!result.ok)
    throw new Error(result.diagnostics.map((d) => `${d.path.join(".")}: ${d.message}`).join(" · "));
  return result.value;
}

const queryRegion = {
  sequence: { assemblyId: "syn-query", sequenceId: "QChr1" },
  start: 0,
  end: 1200,
};

function macroControls(chart, button, report) {
  button("Select reverse", () => chart.selectBlock("syn-block-reverse"));
  report(() => `Selected: ${chart.getSelection()?.blockId ?? "none"}`, "selectionchange");
}

const views = {
  parallel: { create: createParallelChart, controls: macroControls },
  circular: { create: createCircularChart, controls: macroControls },
  density: {
    create: createDensityChart,
    options: { region: queryRegion },
    controls(chart, button, report) {
      if (plots.dataset.example === "density")
        button("Brush reverse span", () => chart.setBrushWindow({ start: 560, end: 1080 }));
      report(
        () => {
          const brush = chart.getBrushWindow();
          const s = chart.getStatus();
          return `Brush: ${brush ? span(brush) + " bp" : "none"} · ${s.binCount} bins · peak ${s.maxCount}`;
        },
        "brushchange",
        "statuschange",
      );
    },
  },
  micro: {
    create: createMicroChart,
    options: { queryRegion },
    controls(chart, _button, report) {
      report(
        () => {
          const s = chart.getStatus();
          return `${region(s.queryRegion)} · ${region(s.subjectRegion)} bp · ${s.ribbonCount} ribbons · ${s.zoom.scale}×`;
        },
        "zoomchange",
        "statuschange",
      );
    },
  },
  dotplot: {
    create: createDotplotChart,
    options: { colorBy: "orientation" },
    controls(chart, button, report) {
      button("Reset zoom", () => chart.resetZoom());
      report(() => {
        const { xDomain, yDomain } = chart.getViewport();
        const { pairIds } = check(chart.getVisiblePairIds());
        return `X ${bounds(xDomain)} · Y ${bounds(yDomain)} bp · ${pairIds.length} pairs: ${pairIds.join(", ")}`;
      }, "viewportchange");
    },
  },
};

function setup(panel, chart, controls, run) {
  const tools = panel.querySelector(".tools");
  const output = panel.querySelector("output");
  let refresh;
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
    refresh = () => {
      if (run === generation) output.textContent = text();
    };
    for (const event of events) chart.on(event, refresh);
    refresh();
  }
  controls(chart, button, report);
  button("Save SVG", () =>
    downloadBlob(check(chart.exportSvg()).svg, `${panel.id}.svg`, "image/svg+xml"),
  );
  button("Save PNG", async () =>
    downloadBlob(check(await chart.exportPng()).blob, `${panel.id}.png`),
  );
  return refresh;
}

const owners = [];
let generation = 0;
function close() {
  ++generation;
  for (const owner of owners.reverse()) owner.dispose();
  owners.length = 0;
  for (const tools of plots.querySelectorAll(".tools, output")) tools.replaceChildren();
  plots.hidden = true;
  toggle.disabled = false;
  toggle.textContent = "Open example";
}

async function open() {
  close();
  const run = generation;
  toggle.disabled = true;
  plots.hidden = false;
  problem.textContent = "";
  try {
    const input = await (await fetch("comparison.json")).json();
    if (run !== generation) return;
    const dataset = check(prepareDataset(input));
    const charts = {};
    const refresh = {};
    for (const panel of plots.querySelectorAll(".plate")) {
      const key = panel.id;
      const view = views[key];
      const options = { dataset, label: `${key} · synthetic comparison`, ...view.options };
      const chart = check(await view.create(panel.querySelector(".plot"), options));
      if (run !== generation) {
        chart.dispose();
        return;
      }
      owners.push(chart);
      charts[key] = chart;
      refresh[key] = setup(panel, chart, view.controls, run);
    }
    if (plots.dataset.example === "linked") {
      // Link-applied brushes suppress brushchange to avoid a feedback loop.
      charts.micro.on("statuschange", refresh.density);
      charts.micro.on("focuschange", refresh.density);
      owners.push(
        linkMacroDensityMicro({
          macro: charts.parallel,
          density: charts.density,
          micro: charts.micro,
          dataset,
          initialBrush: { kind: "full" },
          selectionMode: "block",
          constrainSubjectToBlock: true,
          onMacroDeselect: "reset-domain",
          onDiagnostic: (d) => {
            if (run === generation) problem.textContent = d.message;
          },
        }),
      );
    }
    toggle.textContent = "Close example";
    toggle.disabled = false;
  } catch (error) {
    if (run !== generation) return;
    close();
    problem.textContent = error.message;
  }
}
toggle.onclick = () => (plots.hidden ? open() : close());
window.addEventListener("pagehide", close);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) open();
});
open();
