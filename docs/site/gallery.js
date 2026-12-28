import { prepareDataset, selectBlock } from "@axonflux/synvista-core";
import {
  createParallelChart,
  createCircularChart,
  createDensityChart,
  createMicroChart,
  createDotplotChart,
  downloadBlob,
  linkMacroDensityMicro,
} from "@axonflux/synvista-browser";

const panel = document.querySelector(".plate");
const sheets = panel.querySelectorAll(".sheet");
const linked = panel.dataset.source === "linked";
const problem = panel.querySelector("#problem");
const file = `${panel.dataset.source}.json`;
const layouts = panel.querySelectorAll("[data-layout]");
let layout = panel.querySelector('[data-layout][aria-pressed="true"]')?.dataset.layout;
const span = ({ start, end }) => `[${start},${end})`;
function check(result) {
  if (!result.ok)
    throw new Error(result.diagnostics.map((d) => `${d.path.join(".")}: ${d.message}`).join(" · "));
  return result.value;
}

function macro(create) {
  return {
    create,
    controls(chart, button, report) {
      const blocks = new Map();
      if (linked) {
        for (const id of ["gap", "inversion", "flank"]) {
          const choice = button(id[0].toUpperCase() + id.slice(1), () => chart.selectBlock(id));
          blocks.set(id, choice);
          choice.onkeydown = (event) => {
            if (event.key === "Escape") clear.click();
          };
        }
        const clear = button("Clear selection", () => chart.clearSelection());
      } else button("Select reverse", () => chart.selectBlock("inversion"));
      report(() => {
        const current = chart.getSelection()?.blockId;
        for (const [id, choice] of blocks)
          choice.setAttribute("aria-pressed", String(current === id));
        if (linked && current) {
          const { block, pairs } = check(selectBlock(prepared, current));
          return `Selected: ${current} · ${block.orientation} · Q ${span(block.query)} → S ${span(block.subject)} bp · ${pairs.length} pairs`;
        }
        return `Selected: ${current ?? "none"}`;
      }, "selectionchange");
    },
  };
}

const views = {
  parallel: macro(createParallelChart),
  circular: macro(createCircularChart),
  density: {
    create: createDensityChart,
    controls(chart, button, report) {
      const metricButton = (title, metric) =>
        button(title, () => chart.update({ options: { metric } }));
      const genes = metricButton("Genes", "feature-count");
      const pairs = metricButton("Anchor pairs", "anchor-count");
      const gap = (domain) => domain.start === 0 && domain.end === 4_800_000;
      const brushButton = button("Brush middle", () => {
        const { domain } = chart.getStatus();
        const { start, end } = domain;
        const quarter = (end - start) / 4;
        return chart.setBrushWindow(
          gap(domain)
            ? { start: 2_000_000, end: 2_700_000 }
            : { start: start + quarter, end: end - quarter },
        );
      });
      report(() => {
        const brush = chart.getBrushWindow();
        const { domain, totalCount, binCount, maxCount, metric } = chart.getStatus();
        if (!domain) return "Waiting for space";
        const countGenes = metric === "feature-count";
        genes.setAttribute("aria-pressed", String(countGenes));
        pairs.setAttribute("aria-pressed", String(!countGenes));
        brushButton.textContent = gap(domain) ? "Brush gap" : "Brush middle";
        return `Q ${span(domain)} bp · ${totalCount} ${countGenes ? "genes" : "anchor pairs"} · ${binCount} bins · peak ${maxCount} · Brush: ${brush ? span(brush) + " bp" : "none"}`;
      }, "brushchange");
    },
  },
  micro: {
    create: createMicroChart,
    controls(chart, button, report) {
      if (!linked)
        button("Select D", () =>
          chart.selectFeature({ annotationSetId: "micro-query-genes", featureId: "D" }),
        );
      report(
        () => {
          const { queryRegion, subjectRegion, queryFeatureCount, ribbonCount, zoom } =
            chart.getStatus();
          if (linked && queryRegion) {
            const subject = subjectRegion ? `S ${span(subjectRegion)} bp` : "no subject interval";
            return `Q ${span(queryRegion)} bp · ${queryFeatureCount} genes · ${ribbonCount} ribbons · ${subject} · ${zoom.scale}×`;
          }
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

function setup(sheet, key, chart, run) {
  const tools = sheet.querySelector(".tools");
  const output = sheet.querySelector("output");
  function button(title, action) {
    const control = document.createElement("button");
    control.textContent = title;
    control.onclick = async () => {
      if (run !== generation) return;
      try {
        problem.textContent = "";
        check(await action());
      } catch (error) {
        if (run === generation) problem.textContent = error.message;
      }
    };
    tools.append(control);
    return control;
  }
  function report(text, ...events) {
    const refresh = () => {
      if (run !== generation) return;
      const { state, activeBackend } = chart.getStatus();
      output.textContent = `${text()} · ${state} (${activeBackend ?? "none"})`;
    };
    for (const event of [...events, "statuschange"]) check(chart.on(event, refresh));
    refresh();
  }
  views[key].controls(chart, button, report);
  const svg = button("Save SVG", () =>
    downloadBlob(check(chart.exportSvg()).svg, `${key}.svg`, "image/svg+xml"),
  );
  const png = button("Save PNG", async () => {
    const { blob } = check(await chart.exportPng());
    if (run !== generation) return { ok: true };
    return downloadBlob(blob, `${key}.png`);
  });
  if (linked) {
    const exports = sheet.querySelector(".exports");
    const title = exports.dataset.title;
    svg.setAttribute("aria-label", `Save SVG for ${title}`);
    png.setAttribute("aria-label", `Save PNG for ${title}`);
    exports.append(svg, png);
  }
}

const charts = new Map();
let link;
let prepared;
let selected;
let generation = 0;
function dispose() {
  ++generation;
  link?.dispose();
  link = undefined;
  for (const chart of charts.values()) chart.dispose();
  charts.clear();
  for (const element of panel.querySelectorAll(".plot, .tools, .exports, .sheet>output"))
    element.replaceChildren();
}

async function mount() {
  dispose();
  const run = generation;
  problem.textContent = "";
  for (const sheet of sheets) sheet.querySelector("output").textContent = "Loading plot…";
  try {
    if (!prepared) {
      const response = await fetch(file);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const input = await response.json();
      if (run !== generation) return;
      prepared = check(prepareDataset(input));
    }
    for (const sheet of sheets) {
      const key = layout ?? sheet.dataset.sheet;
      // A late renderer must never replace its successor's host.
      const host = document.createElement("div");
      sheet.querySelector(".plot").append(host);
      const options = JSON.parse(panel.querySelector(`[data-settings="${key}"]`).textContent);
      if (key === "dotplot" && host.clientWidth > 0) {
        options.height = Math.min(options.height, Math.max(260, Math.round(host.clientWidth - 12)));
      }
      const chart = check(await views[key].create(host, { dataset: prepared, ...options }));
      if (run !== generation) {
        chart.dispose();
        return;
      }
      charts.set(key, chart);
    }
    if (linked) {
      const macro = charts.get("parallel");
      const density = charts.get("density");
      const micro = charts.get("micro");
      // The browser preserves zoom across updates. Show the entire new interval
      // when a reader picks another block or changes the brush.
      const resetDetail = () => {
        if (micro.getStatus().zoom.scale !== 1) check(micro.resetZoom());
      };
      check(macro.on("selectionchange", resetDetail));
      check(density.on("brushchange", resetDetail));
      link = linkMacroDensityMicro({
        dataset: prepared,
        macro,
        density,
        micro,
        ...JSON.parse(panel.querySelector("#link-settings").textContent),
        onDiagnostic(diagnostic) {
          if (run === generation && diagnostic.severity === "error")
            problem.textContent = diagnostic.message;
        },
      });
      check(macro.selectBlock(panel.dataset.block));
    } else if (selected) check(charts.get(layout).selectBlock(selected));
    for (const sheet of sheets) {
      const key = layout ?? sheet.dataset.sheet;
      setup(sheet, key, charts.get(key), run);
    }
  } catch (error) {
    if (run !== generation) return;
    dispose();
    problem.textContent = `Could not load ${file}: ${error.message}. Reload to retry.`;
  }
}
for (const control of layouts) {
  control.onclick = () => {
    if (layout === control.dataset.layout) return;
    if (charts.has(layout)) selected = charts.get(layout).getSelection()?.blockId;
    layout = control.dataset.layout;
    for (const choice of layouts) choice.setAttribute("aria-pressed", String(choice === control));
    mount();
  };
}
window.addEventListener("pagehide", () => {
  prepared = undefined;
  selected = undefined;
  dispose();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) mount();
});
mount();
