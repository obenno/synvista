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
const region = (r) => (r ? `${r.sequence.sequenceId} ${span(r)}` : "No region");
function check(result) {
  if (!result.ok)
    throw new Error(result.diagnostics.map((d) => `${d.path.join(".")}: ${d.message}`).join(" · "));
  return result.value;
}

function setup(panel, chart) {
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
        problem.textContent = error.message;
      }
    };
    tools.append(control);
  }
  function report(text, ...events) {
    refresh = () => {
      output.textContent = text();
    };
    for (const event of events) chart.on(event, refresh);
    refresh();
  }
  switch (panel.id) {
    case "parallel":
    case "circular":
      button("Select reverse", () => chart.selectBlock("syn-block-reverse"));
      report(() => `Selected: ${chart.getSelection()?.blockId ?? "none"}`, "selectionchange");
      break;
    case "density":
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
      break;
    case "micro":
      report(
        () => {
          const s = chart.getStatus();
          return `${region(s.queryRegion)} · ${region(s.subjectRegion)} bp · ${s.ribbonCount} ribbons · ${s.zoom.scale}×`;
        },
        "zoomchange",
        "statuschange",
      );
      break;
    case "dotplot":
      button("Reset zoom", () => chart.resetZoom());
      report(() => {
        const { xDomain, yDomain } = chart.getViewport();
        const { pairIds } = check(chart.getVisiblePairIds());
        return `X ${span(xDomain)} · Y ${span(yDomain)} bp · ${pairIds.length} pairs: ${pairIds.join(", ")}`;
      }, "viewportchange");
  }
  button("Save SVG", () =>
    downloadBlob(check(chart.exportSvg()).svg, `${panel.id}.svg`, "image/svg+xml"),
  );
  button("Save PNG", async () =>
    downloadBlob(check(await chart.exportPng()).blob, `${panel.id}.png`),
  );
  return refresh;
}

const owners = [];
function close() {
  for (const owner of owners.reverse()) owner.dispose();
  owners.length = 0;
  for (const tools of plots.querySelectorAll(".tools")) tools.replaceChildren();
  plots.hidden = true;
  toggle.textContent = "Open example";
}

async function open() {
  toggle.disabled = true;
  plots.hidden = false;
  problem.textContent = "";
  try {
    const dataset = check(prepareDataset(await (await fetch("comparison.json")).json()));
    const queryRegion = {
      sequence: { assemblyId: "syn-query", sequenceId: "QChr1" },
      start: 0,
      end: 1200,
    };
    const factories = {
      parallel: createParallelChart,
      circular: createCircularChart,
      density: createDensityChart,
      micro: createMicroChart,
      dotplot: createDotplotChart,
    };
    const charts = {};
    for (const panel of plots.querySelectorAll(".plate")) {
      const key = panel.id;
      const options = { dataset, label: `${key} · synthetic comparison` };
      if (key === "micro") options.queryRegion = queryRegion;
      if (key === "density") options.region = queryRegion;
      if (key === "dotplot") options.colorBy = "orientation";
      const chart = check(await factories[key](panel.querySelector(".plot"), options));
      owners.push(chart);
      charts[key] = chart;
      const refresh = setup(panel, chart);
      if (key === "density") charts.refreshDensity = refresh;
    }
    if (plots.dataset.example === "linked") {
      // Link-applied brushes suppress brushchange to avoid a feedback loop.
      charts.micro.on("statuschange", charts.refreshDensity);
      charts.micro.on("focuschange", charts.refreshDensity);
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
            problem.textContent = d.message;
          },
        }),
      );
    }
    toggle.textContent = "Close example";
  } catch (error) {
    close();
    problem.textContent = error.message;
  } finally {
    toggle.disabled = false;
  }
}
toggle.onclick = () => (plots.hidden ? open() : close());
window.addEventListener("pagehide", close);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) open();
});
open();
